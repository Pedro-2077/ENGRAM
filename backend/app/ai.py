"""Geração de resumo e flashcards a partir do texto de uma Fonte.

Cadeia de reserva: Gemini (principal) e NVIDIA (reserva), na ordem de Configurações.
Provedor "mock": conteúdo de exemplo, sem internet, para testar o app.
"""
import contextvars
import json
import random
import re

import httpx

from .config import request_settings as settings

PROMPT = """Você é um assistente de estudo. Leia o TEXTO DA FONTE abaixo e monte material de estudo em português do Brasil.

REGRAS:
- Use SOMENTE o que está no texto. Não invente nem acrescente informação de fora. Use os mesmos termos do texto.
- Divida em assuntos (de 2 a 8). Para cada assunto: "lines" com 2 a 4 linhas curtas e simples, "remember" com uma frase curta para lembrar, e "trap" com uma pegadinha provável de prova (ou "" se o texto não der base).
- Crie flashcards (de 8 a 30, conforme o tamanho do texto). Frente: pergunta curta e direta. Verso: resposta curta. Um conceito por cartão.
- Responda APENAS com JSON válido neste formato:
{"summary":[{"topic":"...","lines":["...","..."],"remember":"...","trap":"..."}],
 "flashcards":[{"topic":"...","front":"...","back":"..."}]}

TÍTULO DA FONTE: %s

TEXTO DA FONTE:
%s
"""


class AIError(Exception):
    """kind: limite | chave | conexao | ilegivel (falhas do provedor de IA) | outro (falha nossa/entrada)."""

    def __init__(self, message: str, kind: str = "outro"):
        super().__init__(message)
        self.kind = kind

    @property
    def provider(self) -> bool:
        return self.kind != "outro"


def generate_study_material(title: str, text: str) -> dict:
    text = text.strip()[: settings.max_source_chars]
    if len(text) < 80:
        raise AIError("O texto da Fonte é curto demais para gerar material.")
    if settings.ai_provider == "mock":
        return _mock(title, text)
    return _clean(_gemini(PROMPT % (title, text)))


GEMINI_WAIT = 45     # segundos esperando o Gemini antes de passar para a reserva
NVIDIA_WAIT = 60     # segundos por modelo da NVIDIA
FAST_WAIT = 25       # pedidos rápidos do Inglês: não vale esperar mais que isso por provedor
NVIDIA_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
NVIDIA_LABELS = {"nvidia/nemotron-3-super-120b-a12b": "Nemotron 3 Super 120B", "openai/gpt-oss-20b": "GPT-OSS 20B", "z-ai/glm-5.3": "GLM-5.3"}
NAMES = {"gemini": "Gemini", "nvidia": "NVIDIA"}

# Quem respondeu à última chamada desta requisição (a rota devolve isso no cabeçalho X-AI-Used).
RUN: contextvars.ContextVar = contextvars.ContextVar("ai_run", default=None)


def provider_name() -> str:
    chain = settings.ai_chain or ["gemini"]
    return " e ".join(NAMES[p] for p in chain)


def _note(**info) -> None:
    run = RUN.get()
    if run is not None:
        run.clear()
        run.update(info)


def _gemini(prompt: str, fast: bool = False) -> dict:
    """Roda a cadeia de reserva: tenta cada provedor ativo na ordem e devolve o JSON do primeiro que responder.
    fast=True: pedidos curtos do Inglês (palavras, tradução) — o Gemini responde sem "pensar" antes e espera menos."""
    chain = [p for p in settings.ai_chain if p in NAMES]
    if not chain:
        raise AIError("Nenhum provedor de IA está ativo. Coloque uma chave em Configurações.", "chave")
    fails: list[tuple[str, AIError]] = []
    for prov in chain:
        try:
            if prov == "gemini":
                data = _gemini_call(prompt, FAST_WAIT if fast else GEMINI_WAIT, fast)
                model = settings.gemini_model
            else:
                data, model = _nvidia_chain(prompt, FAST_WAIT if fast else NVIDIA_WAIT)
        except AIError as e:
            fails.append((prov, e))
            continue
        _note(provider=prov, name=NAMES[prov], model=_label(prov, model),
              switched=bool(fails), failed=[{"provider": NAMES[p], "kind": e.kind} for p, e in fails])
        return data
    _note()
    if len(fails) == 1:
        raise fails[0][1]
    err = AIError("Nenhum provedor de IA respondeu agora. Tentei cada um, na ordem:\n" +
                  "\n".join(f"{NAMES[p]}: {e}" for p, e in fails), fails[0][1].kind)
    err.provider_name = " e ".join(NAMES[p] for p, _ in fails)
    err.tried = [{"provider": NAMES[p], "kind": e.kind, "message": str(e)} for p, e in fails]
    raise err


def _label(prov: str, model: str) -> str:
    if prov == "nvidia":
        return NVIDIA_LABELS.get(model, model)
    return {"gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite"}.get(model, model)


def _nvidia_error(r, model: str) -> AIError:
    try:
        why = str(r.json().get("error", {}).get("message", "") or r.json().get("detail", ""))
    except (ValueError, AttributeError):
        why = r.text
    why = why[:300] + ("…" if len(why) > 300 else "")
    if r.status_code == 429:
        return AIError("Limite da NVIDIA atingido (até 40 pedidos por minuto). Espere um minuto.", "limite")
    if r.status_code in (401, 403):
        return AIError("A chave da NVIDIA foi recusada ou expirou." + (" " + why if why else ""), "chave")
    if r.status_code in (404, 400) and ("not found" in r.text.lower() or "does not exist" in r.text.lower() or r.status_code == 404):
        return AIError(f"O modelo {NVIDIA_LABELS.get(model, model)} não está disponível na NVIDIA.", "modelo")
    return AIError(f"A NVIDIA respondeu com erro {r.status_code}: {why}", "conexao")


def _json_from(raw: str) -> dict:
    s = _strip_fence(raw)
    try:
        return json.loads(s)
    except ValueError:
        a, b = s.find("{"), s.rfind("}")
        if a >= 0 and b > a:
            return json.loads(s[a:b + 1])
        raise


def _nvidia_raw(prompt: str, model: str, wait: int) -> str:
    if not settings.nvidia_api_key:
        raise AIError("Falta a chave da NVIDIA. Coloque a chave em Configurações.", "chave")
    body = {"model": model, "messages": [{"role": "user", "content": prompt}], "temperature": 0.3, "max_tokens": 8192}
    try:
        r = httpx.post(NVIDIA_URL, json=body, headers={"Authorization": "Bearer " + settings.nvidia_api_key}, timeout=wait)
    except httpx.HTTPError as e:
        raise AIError(f"A NVIDIA ({NVIDIA_LABELS.get(model, model)}) não respondeu em {wait} segundos ou ficou sem conexão.", "conexao")
    if r.status_code != 200:
        raise _nvidia_error(r, model)
    try:
        return str(r.json()["choices"][0]["message"]["content"] or "")
    except (KeyError, IndexError, ValueError, TypeError):
        raise AIError(f"A NVIDIA ({NVIDIA_LABELS.get(model, model)}) devolveu uma resposta que não deu para ler.", "ilegivel")


def _nvidia_call(prompt: str, model: str, wait: int) -> dict:
    raw = _nvidia_raw(prompt, model, wait)
    try:
        return _json_from(raw)
    except (ValueError, TypeError):
        raise AIError(f"A NVIDIA ({NVIDIA_LABELS.get(model, model)}) devolveu uma resposta que não deu para ler.", "ilegivel")


def _nvidia_text_chain(prompt: str) -> tuple[str, str]:
    """Como _nvidia_chain, mas devolve texto livre (sem JSON)."""
    models = settings.nvidia_models or list(NVIDIA_LABELS)
    first: AIError | None = None
    for m in models:
        try:
            txt = _nvidia_raw(prompt, m, NVIDIA_WAIT).strip()
            if not txt:
                raise AIError(f"A NVIDIA ({NVIDIA_LABELS.get(m, m)}) devolveu uma resposta vazia.", "ilegivel")
            return txt, m
        except AIError as e:
            first = first or e
            if e.kind in ("chave", "limite"):
                raise
    raise first  # type: ignore[misc]


def _nvidia_chain(prompt: str, wait: int = NVIDIA_WAIT) -> tuple[dict, str]:
    """Tenta os modelos da NVIDIA ligados, na ordem. Devolve (dados, modelo que respondeu).
    Com espera curta (pedidos rápidos), tenta só os 2 primeiros para não deixar a pessoa esperando minutos."""
    models = settings.nvidia_models or list(NVIDIA_LABELS)
    if wait < NVIDIA_WAIT:
        models = models[:2]
    first: AIError | None = None
    for m in models:
        try:
            return _nvidia_call(prompt, m, wait), m
        except AIError as e:
            first = first or e
            if e.kind in ("chave", "limite"):   # chave e limite valem para a conta toda: não adianta tentar os outros modelos
                raise
    raise first  # type: ignore[misc]


def _gemini_call(prompt: str, wait: int = 120, fast: bool = False) -> dict:
    if not settings.gemini_api_key:
        raise AIError("Falta a chave do Gemini. Coloque a chave em Configurações.", "chave")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.3},
    }
    m = (settings.gemini_model or "").lower()
    if fast and "2.5" in m and "flash" in m:
        body["generationConfig"]["thinkingConfig"] = {"thinkingBudget": 0}  # sem "pensar": bem mais rápido para respostas simples
    try:
        r = httpx.post(url, json=body, headers={"x-goog-api-key": settings.gemini_api_key}, timeout=wait)
    except httpx.HTTPError as e:
        raise AIError(f"O Gemini não respondeu em {wait} segundos ou ficou sem conexão.", "conexao")
    if r.status_code == 404:
        raise AIError(f"O modelo {settings.gemini_model} não está disponível para a sua conta. Escolha outro em Configurações.", "modelo")
    if r.status_code == 429:
        raise AIError("Limite gratuito do Gemini atingido. Espere um pouco e tente de novo.", "limite")
    if r.status_code in (400, 403) and "API key" in r.text:
        raise AIError("A chave do Gemini foi recusada.", "chave")
    if r.status_code == 503:
        raise AIError("O Gemini está com alta demanda agora.", "conexao")
    if r.status_code != 200:
        raise AIError(f"O Gemini respondeu com erro {r.status_code}.", "conexao")
    try:
        raw = r.json()["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(_strip_fence(raw))
    except (KeyError, IndexError, ValueError):
        raise AIError("O Gemini devolveu uma resposta que não deu para ler.", "ilegivel")


ALIGN = """Ouça o áudio em inglês. Ele lê esta frase, palavra por palavra:
%s

Para cada palavra numerada, diga em que segundo do áudio ela COMEÇA (número com 2 casas decimais, crescente).
Se não ouvir uma palavra, use null. Não transcreva nada além disso.
Responda APENAS com JSON: {"starts":[0.12, 0.45, ...]} com exatamente %d números."""


def align_audio(data: bytes, mime: str, words: list[str]) -> list:
    """Marca onde cada palavra começa no áudio (1 chamada). Só o Gemini ouve áudio; a NVIDIA não."""
    if "gemini" not in (settings.ai_chain or []) or not settings.gemini_api_key:
        raise AIError("O seu provedor de IA não ouve áudio: só o Gemini faz isso. As marcas automáticas continuam e você pode ajustar tocando na palavra.", "modelo")
    import base64
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    prompt = ALIGN % (" ".join(f"{i}:{w}" for i, w in enumerate(words)), len(words))
    body = {"contents": [{"parts": [{"inline_data": {"mime_type": mime, "data": base64.b64encode(data).decode()}}, {"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0}}
    try:
        r = httpx.post(url, json=body, headers={"x-goog-api-key": settings.gemini_api_key}, timeout=GEMINI_WAIT)
    except httpx.HTTPError:
        raise AIError(f"O Gemini não respondeu em {GEMINI_WAIT} segundos ou ficou sem conexão.", "conexao")
    if r.status_code == 429:
        raise AIError("Limite gratuito do Gemini atingido. Espere um pouco e tente de novo.", "limite")
    if r.status_code in (400, 403) and "API key" in r.text:
        raise AIError("A chave do Gemini foi recusada.", "chave")
    if r.status_code == 400:
        raise AIError(f"O modelo {settings.gemini_model} não aceitou este áudio.", "modelo")
    if r.status_code != 200:
        raise AIError(f"O Gemini respondeu com erro {r.status_code}.", "conexao")
    try:
        raw = r.json()["candidates"][0]["content"]["parts"][0]["text"]
        starts = json.loads(_strip_fence(raw))["starts"]
    except (KeyError, IndexError, ValueError, TypeError):
        raise AIError("O Gemini devolveu as marcas fora do formato. Tente de novo.", "ilegivel")
    _note(provider="gemini", name="Gemini", model=_label("gemini", settings.gemini_model), switched=False, failed=[])
    return starts if isinstance(starts, list) else []


def ping(key: str, model: str, provider: str = "gemini") -> None:
    """Testa uma chave com uma chamada mínima. Levanta AIError(kind) se o provedor recusar ou não responder."""
    if provider == "nvidia":
        body = {"model": model, "messages": [{"role": "user", "content": "Responda só: ok"}], "max_tokens": 8}
        try:
            r = httpx.post(NVIDIA_URL, json=body, headers={"Authorization": "Bearer " + key}, timeout=60)
        except httpx.HTTPError as e:
            raise AIError("A NVIDIA não respondeu (sem conexão ou demorou demais): " + type(e).__name__, "conexao")
        if r.status_code == 200:
            return
        raise _nvidia_error(r, model)
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {"contents": [{"parts": [{"text": "Responda só: ok"}]}], "generationConfig": {"temperature": 0}}
    try:
        r = httpx.post(url, json=body, headers={"x-goog-api-key": key}, timeout=60)
    except httpx.HTTPError as e:
        raise AIError("O Gemini não respondeu (sem conexão ou demorou demais): " + type(e).__name__, "conexao")
    if r.status_code == 200:
        return
    try:
        why = str(r.json().get("error", {}).get("message", ""))
    except ValueError:
        why = r.text
    why = why[:300] + ("…" if len(why) > 300 else "")
    if r.status_code == 404:
        raise AIError(f"O modelo {model} não está disponível para a sua conta.", "modelo")
    if r.status_code == 429:
        raise AIError("Limite gratuito do Gemini atingido.", "limite")
    if r.status_code in (401, 403) or (r.status_code == 400 and "API key" in r.text):
        raise AIError("A chave do Gemini foi recusada." + (" " + why if why else ""), "chave")
    raise AIError(f"O Gemini respondeu com erro {r.status_code}: {why}", "conexao")


def _strip_fence(s: str) -> str:
    s = s.strip()
    s = re.sub(r"^```(?:json)?\s*", "", s)
    return re.sub(r"\s*```$", "", s)


def _s(v) -> str:
    return v.strip() if isinstance(v, str) else ""


def _clean(data: dict) -> dict:
    summary, cards = [], []
    for it in data.get("summary", []) if isinstance(data, dict) else []:
        if not isinstance(it, dict):
            continue
        lines = [_s(x) for x in it.get("lines", []) if _s(x)]
        if _s(it.get("topic")) and lines:
            summary.append({"topic": _s(it["topic"]), "lines": lines[:4], "remember": _s(it.get("remember")), "trap": _s(it.get("trap"))})
    for it in data.get("flashcards", []) if isinstance(data, dict) else []:
        if isinstance(it, dict) and _s(it.get("front")) and _s(it.get("back")):
            cards.append({"topic": _s(it.get("topic")), "front": _s(it["front"]), "back": _s(it["back"])})
    if not summary and not cards:
        raise AIError("A IA não devolveu material aproveitável. Tente de novo.", "ilegivel")
    return {"summary": summary, "flashcards": cards}


def _mock(title: str, text: str) -> dict:
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if len(p.strip()) > 30] or [text]
    summary, cards = [], []
    for i, p in enumerate(paras[:6]):
        sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", p) if s.strip()]
        topic = " ".join(sents[0].split()[:5]).rstrip(".,:;") if sents else f"Assunto {i + 1}"
        summary.append({"topic": topic, "lines": sents[:3] or [p[:160]], "remember": sents[0][:140], "trap": ""})
        for s in sents[:3]:
            words = s.split()
            if len(words) >= 6:
                cards.append({"topic": topic, "front": f"Complete: {' '.join(words[:4])} ...", "back": s})
    if not cards:
        cards.append({"topic": title, "front": f"Do que trata: {title}?", "back": paras[0][:200]})
    return {"summary": summary, "flashcards": cards}


QPROMPT = """Você é um professor criando questões de múltipla escolha em português do Brasil.

REGRAS:
- Use SOMENTE o que está no TEXTO DA FONTE. Não cobre nada que não esteja nele. Use os mesmos termos do texto.
- Crie de 6 a 20 questões (conforme o tamanho do texto), de dificuldades variadas.
- Cada questão tem exatamente 4 alternativas, só uma correta, e as erradas devem ser plausíveis.
- "explanation": uma ou duas frases dizendo por que a correta está certa.
- Responda APENAS com JSON válido neste formato:
{"questions":[{"topic":"...","stem":"...","options":["...","...","...","..."],"correct":0,"explanation":"..."}]}
(em "correct", o índice 0 a 3 da alternativa certa)

TÍTULO DA FONTE: %s

TEXTO DA FONTE:
%s
"""


def generate_questions(title: str, text: str) -> list[dict]:
    text = text.strip()[: settings.max_source_chars]
    if len(text) < 80:
        raise AIError("O texto da Fonte é curto demais para gerar questões.")
    if settings.ai_provider == "mock":
        raw = _mock_questions(title, text)
    else:
        data = _gemini(QPROMPT % (title, text))
        raw = data.get("questions", []) if isinstance(data, dict) else []
    out = _clean_questions(raw)
    if not out:
        raise AIError("A IA não devolveu questões aproveitáveis. Tente de novo.", "ilegivel")
    return out


def _clean_questions(raw) -> list[dict]:
    out = []
    for q in raw if isinstance(raw, list) else []:
        if not isinstance(q, dict):
            continue
        opts = [_s(o) for o in q.get("options", [])] if isinstance(q.get("options"), list) else []
        c = q.get("correct")
        if not _s(q.get("stem")) or len(opts) != 4 or not all(opts) or len(set(opts)) != 4:
            continue
        if not isinstance(c, int) or isinstance(c, bool) or not 0 <= c < 4:
            continue
        # embaralha para a certa não cair sempre na mesma letra
        order = list(range(4))
        random.shuffle(order)
        out.append({"topic": _s(q.get("topic")), "stem": _s(q["stem"]), "options": [opts[i] for i in order],
                    "correct": order.index(c), "explanation": _s(q.get("explanation"))})
    return out


def _mock_questions(title: str, text: str) -> list[dict]:
    sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip().split()) >= 6]
    qs = []
    for i, s in enumerate(sents[:8]):
        others = [x for j, x in enumerate(sents) if j != i][:3]
        while len(others) < 3:
            others.append(f"Nenhuma das anteriores ({len(others) + 1})")
        words = s.split()
        qs.append({"topic": title, "stem": f"Qual frase está de acordo com a Fonte: {' '.join(words[:3])} ...?",
                   "options": [s] + others, "correct": 0, "explanation": "Está no texto da Fonte."})
    return qs


# ---------- dissertativas, correção e tutor ----------
EPROMPT = """Você é um professor criando questões dissertativas curtas em português do Brasil.

REGRAS:
- Use SOMENTE o que está no TEXTO DA FONTE. Use os mesmos termos do texto.
- Crie de 3 a 8 questões (conforme o tamanho do texto), cada uma sobre um assunto diferente, que se responda em 3 a 6 linhas.
- "criteria": de 2 a 4 pontos que a resposta precisa ter, cada um curto (ex.: "Citou o bloco de controle do processo").
- "model": resposta-modelo em UM texto só, enxuto, fácil de entender e lembrar, só com o que está na Fonte.
- Responda APENAS com JSON válido:
{"essays":[{"topic":"...","prompt":"...","criteria":["...","..."],"model":"..."}]}

TÍTULO DA FONTE: %s

TEXTO DA FONTE:
%s
"""

GPROMPT = """Você é um professor corrigindo a resposta de um aluno, em português do Brasil. Seja justo e direto.

REGRAS:
- Corrija SOMENTE com base no TEXTO DA FONTE e nos critérios. O que o aluno escreveu e NÃO está na Fonte vai em "outside" (não desconte nota por isso, só avise).
- "score": nota de 0 a %s, em passos de 0,1, proporcional aos critérios atendidos.
- "headline": uma frase curta com o veredito. "comment": 1 a 2 frases dizendo o que acertou e o que faltou.
- "criteria": para cada critério da lista, na mesma ordem, {"t": texto do critério, "ok": true/false, "note": 1 frase curta}.
- "flashcard": se faltou algum ponto, {"front":"pergunta curta","back":"resposta curta"} sobre o ponto que faltou, só com a Fonte; senão null.
- Responda APENAS com JSON válido:
{"score":0.0,"headline":"...","comment":"...","criteria":[{"t":"...","ok":true,"note":"..."}],"outside":["..."],"flashcard":{"front":"...","back":"..."}}

PERGUNTA: %s
CRITÉRIOS: %s
RESPOSTA-MODELO: %s
RESPOSTA DO ALUNO: %s

TEXTO DA FONTE:
%s
"""

TPROMPT = """Você é um tutor de estudo. Responda em português do Brasil, de forma curta e simples (no máximo 5 linhas).

REGRAS:
- Responda SOMENTE com o que está no TEXTO DA FONTE. Se a resposta não estiver no texto, diga que isso não está na Fonte e deixe "found" false.
- "src": uma citação CURTA e EXATA (copiada do texto) do trecho de onde tirou a resposta. Vazio se não achou.
- Responda APENAS com JSON válido: {"answer":"...","src":"...","found":true}

PERGUNTA DO ALUNO: %s

TEXTO DA FONTE:
%s
"""


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def generate_essays(title: str, text: str) -> list[dict]:
    text = text.strip()[: settings.max_source_chars]
    if len(text) < 80:
        raise AIError("O texto da Fonte é curto demais para gerar dissertativas.")
    if settings.ai_provider == "mock":
        raw = _mock_essays(title, text)
    else:
        data = _gemini(EPROMPT % (title, text))
        raw = data.get("essays", []) if isinstance(data, dict) else []
    out = []
    for e in raw if isinstance(raw, list) else []:
        if not isinstance(e, dict):
            continue
        crit = [_s(c) for c in e.get("criteria", []) if _s(c)] if isinstance(e.get("criteria"), list) else []
        if _s(e.get("prompt")) and _s(e.get("model")) and crit:
            out.append({"topic": _s(e.get("topic")), "prompt": _s(e["prompt"]), "criteria": crit[:4], "model": _s(e["model"])})
    if not out:
        raise AIError("A IA não devolveu dissertativas aproveitáveis. Tente de novo.", "ilegivel")
    return out


def _mock_essays(title: str, text: str) -> list[dict]:
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if len(p.strip()) > 40][:4]
    out = []
    for i, p in enumerate(paras):
        sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", p) if s.strip()]
        out.append({"topic": title, "prompt": f"Explique com suas palavras o que a Fonte diz sobre: {' '.join(p.split()[:4])} ...",
                    "criteria": sents[:3], "model": p})
    return out


def grade_essay(essay: dict, answer: str, source_text: str) -> dict:
    points = essay["points"]
    if settings.ai_provider == "mock":
        raw = _mock_grade(essay, answer)
    else:
        crit_txt = "; ".join(f"{i + 1}) {c}" for i, c in enumerate(essay["criteria"]))
        pts = str(points).replace(".", ",")
        raw = _gemini(GPROMPT % (pts, essay["prompt"], crit_txt, essay["model"], answer,
                                 source_text.strip()[: settings.max_source_chars]))
    if not isinstance(raw, dict):
        raise AIError("A correção veio num formato que não consegui ler. Tente de novo.", "ilegivel")
    crit = []
    got = raw.get("criteria") if isinstance(raw.get("criteria"), list) else []
    for i, c in enumerate(essay["criteria"]):
        g = got[i] if i < len(got) and isinstance(got[i], dict) else {}
        crit.append({"t": c, "ok": bool(g.get("ok")), "note": _s(g.get("note"))})
    try:
        score = float(raw.get("score"))
    except (TypeError, ValueError):
        score = points * sum(c["ok"] for c in crit) / max(len(crit), 1)
    score = round(min(max(score, 0.0), points), 1)
    fc = raw.get("flashcard")
    if not (isinstance(fc, dict) and _s(fc.get("front")) and _s(fc.get("back"))):
        fc = None
    return {"score": score, "headline": _s(raw.get("headline")) or "Resposta corrigida", "comment": _s(raw.get("comment")),
            "criteria": crit, "outside": [_s(x) for x in raw.get("outside", []) if _s(x)][:4] if isinstance(raw.get("outside"), list) else [],
            "flashcard": {"front": _s(fc["front"]), "back": _s(fc["back"])} if fc else None}


def _mock_grade(essay: dict, answer: str) -> dict:
    words = set(re.findall(r"\w{4,}", _norm(answer)))
    crit, miss = [], None
    for c in essay["criteria"]:
        cw = set(re.findall(r"\w{4,}", _norm(c)))
        ok = bool(cw) and len(cw & words) / len(cw) >= 0.4
        crit.append({"t": c, "ok": ok, "note": "Está na sua resposta." if ok else "Não apareceu na sua resposta."})
        if not ok and miss is None:
            miss = c
    hit = sum(c["ok"] for c in crit)
    return {"score": essay["points"] * hit / max(len(crit), 1),
            "headline": "Boa resposta" if hit == len(crit) else "Faltou algum ponto",
            "comment": f"Você cobriu {hit} de {len(crit)} pontos.", "criteria": crit, "outside": [],
            "flashcard": {"front": "Complete o ponto que faltou", "back": miss} if miss else None}


def tutor_answer(question: str, text: str) -> dict:
    text = text.strip()[: settings.max_source_chars]
    if settings.ai_provider == "mock":
        qw = set(re.findall(r"\w{4,}", _norm(question)))
        best, score = "", 0
        for s in re.split(r"(?<=[.!?])\s+", text):
            sc = len(qw & set(re.findall(r"\w{4,}", _norm(s))))
            if sc > score:
                best, score = s.strip(), sc
        raw = {"answer": best, "src": best, "found": True} if best else {"answer": "Isso não está na sua Fonte.", "src": "", "found": False}
    else:
        raw = _gemini(TPROMPT % (question, text))
    if not isinstance(raw, dict) or not _s(raw.get("answer")):
        raise AIError("O tutor não conseguiu responder. Tente de novo.", "ilegivel")
    src = _s(raw.get("src"))
    if src and _norm(src) not in _norm(text):
        src = ""  # não mostra citação que não está de fato na Fonte
    found = bool(raw.get("found", True))
    return {"answer": _s(raw["answer"]), "src": src, "found": found}


# ---------- pesquisa de tema na web ----------
RPROMPT = """Pesquise na web sobre o tema abaixo e escreva um texto de estudo em português do Brasil.

REGRAS:
- Use SOMENTE o que você encontrou na pesquisa. Não invente nada.
- Parágrafos curtos e claros, cobrindo os pontos principais do tema.
- Seja objetivo: no máximo cerca de 600 palavras.

TEMA: %s
"""

_FORUMS = ("reddit.", "stackoverflow.", "stackexchange.", "quora.", "forum", "answers.yahoo", "gutefrage", "medium.com/@")
_HIGH = (".edu", ".gov", "wikipedia.org", "wikimedia.org", "docs.", "developer.", "scielo.", "britannica.", "khanacademy.", ".ac.", "nih.gov", "cambridge.org", "ieee.org", "acm.org", "usp.br", "unicamp.br", "ufrj.br", "ufmg.br", "puc-rio.br", ".edu.br", ".gov.br", "mit.edu", "oracle.com/", "microsoft.com", "python.org")


def _classify(domain: str) -> tuple[str, str]:
    d = domain.lower()
    if any(k in d for k in _FORUMS):
        return "Fórum", "baixa"
    if any(k in d for k in _HIGH):
        kind = "Enciclopédia" if ("wikipedia" in d or "britannica" in d) else "Documentação ou ensino"
        return kind, "alta"
    return "Site ou blog", "media"


def _gemini_search(prompt: str, wait: int = 120) -> dict:
    if not settings.gemini_api_key:
        raise AIError("A pesquisa na web só funciona com o Gemini. Coloque a chave do Gemini em Configurações.", "chave")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    body = {"contents": [{"parts": [{"text": prompt}]}], "tools": [{"google_search": {}}],
            "generationConfig": {"temperature": 0.3}}
    try:
        r = httpx.post(url, json=body, headers={"x-goog-api-key": settings.gemini_api_key}, timeout=wait)
    except httpx.HTTPError as e:
        raise AIError(f"O Gemini não respondeu em {wait} segundos ou ficou sem conexão.", "conexao")
    if r.status_code == 404:
        raise AIError(f"O modelo {settings.gemini_model} não está disponível para a sua conta. Escolha outro em Configurações.", "modelo")
    if r.status_code == 429:
        raise AIError("Limite gratuito do Gemini atingido (a pesquisa na web tem limite diário menor). Tente mais tarde.", "limite")
    if r.status_code in (400, 403) and "API key" in r.text:
        raise AIError("A chave do Gemini foi recusada.", "chave")
    if r.status_code == 503:
        raise AIError("O Gemini está com alta demanda agora.", "conexao")
    if r.status_code != 200:
        raise AIError(f"O Gemini respondeu com erro {r.status_code}.", "conexao")
    try:
        return r.json()["candidates"][0]
    except (KeyError, IndexError, ValueError):
        raise AIError("O Gemini devolveu uma resposta que não deu para ler.", "ilegivel")


def strip_md(t: str) -> str:
    """Remove marcações markdown soltas (**negrito**, *itálico*, # títulos, `código`, bullets)."""
    t = re.sub(r"\*\*(.+?)\*\*", r"\1", t, flags=re.S)
    t = re.sub(r"__(.+?)__", r"\1", t, flags=re.S)
    t = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"\1", t, flags=re.S)
    t = re.sub(r"`+([^`]*)`+", r"\1", t)
    t = re.sub(r"^\s{0,3}#{1,6}\s*", "", t, flags=re.M)
    t = re.sub(r"^\s*[*\-•]\s+", "", t, flags=re.M)
    t = t.replace("**", "").replace("*", "")
    return re.sub(r"[ \t]{2,}", " ", t).strip()


def research_topic(topic: str) -> list[dict]:
    topic = topic.strip()
    if settings.ai_provider == "mock":
        return _mock_research(topic)
    cand = _gemini_search(RPROMPT % topic)
    meta = cand.get("groundingMetadata") or {}
    chunks = meta.get("groundingChunks") or []
    bucket: dict[int, list[str]] = {}
    for sup in meta.get("groundingSupports") or []:
        txt = _s((sup.get("segment") or {}).get("text"))
        for idx in sup.get("groundingChunkIndices") or []:
            if txt and isinstance(idx, int) and 0 <= idx < len(chunks) and txt not in bucket.setdefault(idx, []):
                bucket[idx].append(txt)
    out, seen = [], set()
    for idx, parts in bucket.items():
        web = (chunks[idx] or {}).get("web") or {}
        uri, title = _s(web.get("uri")), _s(web.get("title"))
        if not uri or uri in seen:
            continue
        seen.add(uri)
        kind, trust = _classify(title or uri)
        out.append({"title": title or uri, "url": uri, "domain": title, "text": strip_md(" ".join(parts)),
                    "type": kind, "trust": trust, "on": trust != "baixa"})
    if not out:
        raise AIError("Não achei fontes na web para esse tema. Tente descrever de outro jeito.")
    out.sort(key=lambda x: {"alta": 0, "media": 1, "baixa": 2}[x["trust"]])
    return out[:15]


def _mock_research(topic: str) -> list[dict]:
    base = [("pt.wikipedia.org", f"{topic} é um assunto estudado em várias áreas. Esta é uma explicação de exemplo, feita sem internet para testar o app."),
            ("blog.exemplo.com", f"Um blog explica {topic} com exemplos do dia a dia, de forma simples e direta, só para teste do app."),
            ("forum.exemplo.com", f"Num fórum, alguém discute dúvidas comuns sobre {topic}. Conteúdo de exemplo, menos confiável.")]
    out = []
    for dom, txt in base:
        kind, trust = _classify(dom)
        out.append({"title": dom, "url": "https://" + dom, "domain": dom, "text": txt, "type": kind, "trust": trust, "on": trust != "baixa"})
    return out


# ---------- matérias: várias fontes de uma vez, com citação ----------
def build_context(srcs: list[tuple[str, str]]) -> tuple[str, bool]:
    """srcs = [(título, texto)]. Junta tudo marcando [FONTE n]. Se passar do limite, cada fonte
    ganha uma parte justa (as curtas ficam inteiras). Devolve (texto, houve_corte)."""
    budget = settings.max_source_chars
    texts = [t.strip() for _, t in srcs]
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
    take = [0] * len(texts)
    left, remaining = budget, len(texts)
    for i in order:
        fair = left // remaining
        take[i] = min(len(texts[i]), fair)
        left -= take[i]
        remaining -= 1
    parts = [f"[FONTE {i + 1}: {srcs[i][0]}]\n{texts[i][:take[i]]}" for i in range(len(texts))]
    return "\n\n".join(parts), any(take[i] < len(texts[i]) for i in range(len(texts)))


def _nums(v, n: int) -> list[int]:
    """Números de fonte (1..n) devolvidos pela IA, sem repetir e só os que existem."""
    out = []
    for x in v if isinstance(v, list) else []:
        if isinstance(x, int) and not isinstance(x, bool) and 1 <= x <= n and x not in out:
            out.append(x)
    return out


def _quote_ok(quote: str, srcs: list[tuple[str, str]], nums: list[int]) -> bool:
    q = _norm(quote)
    return bool(q) and any(q in _norm(srcs[k - 1][1]) for k in (nums or range(1, len(srcs) + 1)))


MSTUDY = """Você é um assistente de estudo. Abaixo há VÁRIAS FONTES numeradas ([FONTE 1], [FONTE 2]...). Junte tudo num único material de estudo em português do Brasil.

REGRAS:
- Use SOMENTE o que está nas fontes. Não invente nem acrescente informação de fora. Use os mesmos termos delas.
- O que se repete entre as fontes aparece UMA vez só.
- "overview": uma visão geral de 2 a 3 frases.
- "topics": de 3 a 10 assuntos, do mais básico ao mais avançado. Cada um: "lines" com 2 a 4 linhas curtas e simples, "remember" com uma frase curta para lembrar, "trap" com uma pegadinha provável de prova (ou "" se não houver base) e "src" com os números das fontes de onde veio.
- "flashcards": de 10 a 40, conforme o tamanho. Frente: pergunta curta e direta. Verso: resposta curta. Um conceito por cartão. "src" com os números das fontes.
- Sem markdown (nada de asteriscos ou #).
- Responda APENAS com JSON válido:
{"overview":"...","topics":[{"topic":"...","lines":["..."],"remember":"...","trap":"...","src":[1]}],"flashcards":[{"topic":"...","front":"...","back":"...","src":[1,2]}]}

FONTES:
%s
"""

MQPROMPT = """Você é um professor criando questões de múltipla escolha em português do Brasil. Abaixo há VÁRIAS FONTES numeradas.

REGRAS:
- Use SOMENTE o que está nas fontes. Não cobre nada que não esteja nelas. Use os mesmos termos.
- %s. Nível: %s. Misture assuntos de várias fontes quando der.
- Cada questão tem exatamente 4 alternativas, só uma correta, e as erradas devem ser plausíveis.
- "explanation": uma ou duas frases dizendo por que a correta está certa.
- "src": números das fontes de onde saiu. "cite": trecho CURTO e EXATO, copiado de uma dessas fontes, que prova a resposta.
- Sem markdown.
- Responda APENAS com JSON válido:
{"questions":[{"topic":"...","stem":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","src":[1],"cite":"..."}]}

FONTES:
%s
"""

MEPROMPT = """Você é um professor criando UMA questão dissertativa curta em português do Brasil. Abaixo há VÁRIAS FONTES numeradas.

REGRAS:
- Use SOMENTE o que está nas fontes e os mesmos termos delas. Escolha um assunto que junte mais de uma fonte, se der. %s
- A pergunta se responde em 3 a 6 linhas.
- "criteria": de 2 a 4 pontos que a resposta precisa ter, cada um {"t": texto curto, "src": [números das fontes]}.
- "model": resposta-modelo em UM texto só, enxuto, fácil de entender e lembrar, só com o que está nas fontes.
- "src": números das fontes que a pergunta cobre. Sem markdown.
- Responda APENAS com JSON válido:
{"topic":"...","prompt":"...","criteria":[{"t":"...","src":[1]}],"model":"...","src":[1,2]}

FONTES:
%s
"""

MTPROMPT = """Você é um tutor de estudo. Responda em português do Brasil, de forma curta e simples (no máximo 6 linhas, sem markdown). Abaixo há VÁRIAS FONTES numeradas.

REGRAS:
- Responda SOMENTE com o que está nas fontes. Se a resposta não estiver nelas, diga que isso não está nas fontes marcadas e deixe "found" false.
- "cites": de 1 a 3 citações, cada uma {"n": número da fonte, "quote": trecho CURTO e EXATO copiado dela}. Vazio se não achou.
- Responda APENAS com JSON válido: {"answer":"...","cites":[{"n":1,"quote":"..."}],"found":true}

CONVERSA ATÉ AGORA (opcional):
%s

PERGUNTA DO ALUNO: %s

FONTES:
%s
"""

LEVELS = {"facil": "fácil", "medio": "médio", "dificil": "difícil", "misto": "variado (fácil, médio e difícil)"}


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip().split()) >= 5]


def materia_study(srcs: list[tuple[str, str]]) -> dict:
    if sum(len(t.strip()) for _, t in srcs) < 80:
        raise AIError("O texto das fontes marcadas é curto demais para gerar material.")
    n = len(srcs)
    if settings.ai_provider == "mock":
        raw = _mock_mstudy(srcs)
    else:
        ctx, _ = build_context(srcs)
        raw = _gemini(MSTUDY % ctx)
    topics, cards = [], []
    for it in raw.get("topics", []) if isinstance(raw, dict) else []:
        if not isinstance(it, dict):
            continue
        lines = [_s(x) for x in it.get("lines", []) if _s(x)] if isinstance(it.get("lines"), list) else []
        if _s(it.get("topic")) and lines:
            topics.append({"topic": _s(it["topic"]), "lines": lines[:4], "remember": _s(it.get("remember")),
                           "trap": _s(it.get("trap")), "src": _nums(it.get("src"), n)})
    for it in raw.get("flashcards", []) if isinstance(raw, dict) else []:
        if isinstance(it, dict) and _s(it.get("front")) and _s(it.get("back")):
            cards.append({"topic": _s(it.get("topic")), "front": _s(it["front"]), "back": _s(it["back"]), "src": _nums(it.get("src"), n)})
    if not topics and not cards:
        raise AIError("A IA não devolveu material aproveitável. Tente de novo.", "ilegivel")
    overview = _s(raw.get("overview")) if isinstance(raw, dict) else ""
    return {"overview": overview, "topics": topics, "flashcards": cards}


MSUM = MSTUDY.replace('- "flashcards": de 10 a 40, conforme o tamanho. Frente: pergunta curta e direta. Verso: resposta curta. Um conceito por cartão. "src" com os números das fontes.\n', '').replace(',"flashcards":[{"topic":"...","front":"...","back":"...","src":[1,2]}]', '')

MCARDS = """Você é um assistente de estudo. Abaixo há VÁRIAS FONTES numeradas ([FONTE 1], [FONTE 2]...). Crie cartões de estudo (flashcards) em português do Brasil.

REGRAS:
- Use SOMENTE o que está nas fontes. Não invente nem acrescente informação de fora. Use os mesmos termos delas.
- %s, cobrindo assuntos diferentes. Um conceito por cartão.
- Frente: pergunta curta e direta. Verso: resposta curta.
- "src": números das fontes de onde saiu.
- Sem markdown (nada de asteriscos ou #).
- Responda APENAS com JSON válido:
{"flashcards":[{"topic":"...","front":"...","back":"...","src":[1]}]}

FONTES:
%s
"""


def materia_summary(srcs: list[tuple[str, str]]) -> dict:
    """Só o resumo (visão geral + assuntos). Os cartões são feitos à parte."""
    if sum(len(t.strip()) for _, t in srcs) < 80:
        raise AIError("O texto das fontes marcadas é curto demais para gerar o resumo.")
    n = len(srcs)
    if settings.ai_provider == "mock":
        raw = _mock_mstudy(srcs)
    else:
        ctx, _ = build_context(srcs)
        raw = _gemini(MSUM % ctx)
    topics = []
    for it in raw.get("topics", []) if isinstance(raw, dict) else []:
        if not isinstance(it, dict):
            continue
        lines = [_s(x) for x in it.get("lines", []) if _s(x)] if isinstance(it.get("lines"), list) else []
        if _s(it.get("topic")) and lines:
            topics.append({"topic": _s(it["topic"]), "lines": lines[:4], "remember": _s(it.get("remember")),
                           "trap": _s(it.get("trap")), "src": _nums(it.get("src"), n)})
    if not topics:
        raise AIError("A IA não devolveu um resumo aproveitável. Tente de novo.", "ilegivel")
    return {"overview": _s(raw.get("overview")), "topics": topics}


def materia_cards(srcs: list[tuple[str, str]], count: int) -> list[dict]:
    """Só cartões novos, a partir das fontes marcadas. count 0 = a IA decide (10 a 40)."""
    if sum(len(t.strip()) for _, t in srcs) < 80:
        raise AIError("O texto das fontes marcadas é curto demais para gerar cartões.")
    n = len(srcs)
    if settings.ai_provider == "mock":
        raw = _mock_mstudy(srcs)
    else:
        ctx, _ = build_context(srcs)
        raw = _gemini(MCARDS % ("Crie exatamente %d cartões" % count if count else "Crie de 10 a 40 cartões, conforme o tamanho das fontes", ctx))
    cards = []
    for it in raw.get("flashcards", []) if isinstance(raw, dict) else []:
        if isinstance(it, dict) and _s(it.get("front")) and _s(it.get("back")):
            cards.append({"topic": _s(it.get("topic")), "front": _s(it["front"]), "back": _s(it["back"]), "src": _nums(it.get("src"), n)})
    if not cards:
        raise AIError("A IA não devolveu cartões aproveitáveis. Tente de novo.", "ilegivel")
    return cards[:count] if count else cards[:40]


def _mock_mstudy(srcs: list[tuple[str, str]]) -> dict:
    topics, cards = [], []
    for i, (title, text) in enumerate(srcs):
        sents = _sentences(text)[:3] or [text.strip()[:160]]
        topic = " ".join(sents[0].split()[:5]).rstrip(".,:;")
        topics.append({"topic": topic, "lines": sents, "remember": sents[0][:140], "trap": "", "src": [i + 1]})
        for s in sents:
            w = s.split()
            if len(w) >= 6:
                cards.append({"topic": topic, "front": f"Complete: {' '.join(w[:4])} ...", "back": s, "src": [i + 1]})
    return {"overview": "Resumo de exemplo feito sem internet, juntando " + str(len(srcs)) + " fontes.", "topics": topics, "flashcards": cards}


def materia_questions(srcs: list[tuple[str, str]], level: str, count: int) -> list[dict]:
    if sum(len(t.strip()) for _, t in srcs) < 80:
        raise AIError("O texto das fontes marcadas é curto demais para gerar questões.")
    n = len(srcs)
    if settings.ai_provider == "mock":
        raw = _mock_mquestions(srcs, count or 12)
    else:
        ctx, _ = build_context(srcs)
        data = _gemini(MQPROMPT % (("Crie exatamente %d questões" % count) if count else "Crie de 10 a 30 questões, conforme o tamanho das fontes", LEVELS.get(level, LEVELS["misto"]), ctx))
        raw = data.get("questions", []) if isinstance(data, dict) else []
    out = []
    for q, base in zip(_clean_questions(raw), [x for x in raw if isinstance(x, dict) and _valid_q(x)]):
        nums = _nums(base.get("src"), n)
        cite = _s(base.get("cite"))
        q["src"] = nums
        q["cite"] = cite if _quote_ok(cite, srcs, nums) else ""
        out.append(q)
    if not out:
        raise AIError("A IA não devolveu questões aproveitáveis. Tente de novo.", "ilegivel")
    return out[:count] if count else out[:30]


def _valid_q(q: dict) -> bool:
    opts = [_s(o) for o in q.get("options", [])] if isinstance(q.get("options"), list) else []
    c = q.get("correct")
    return bool(_s(q.get("stem"))) and len(opts) == 4 and all(opts) and len(set(opts)) == 4 and isinstance(c, int) and not isinstance(c, bool) and 0 <= c < 4


def _mock_mquestions(srcs: list[tuple[str, str]], count: int) -> list[dict]:
    pool = [(i + 1, s) for i, (_, t) in enumerate(srcs) for s in _sentences(t)]
    qs = []
    for k, (i, s) in enumerate(pool[:count]):
        others = [x for j, (_, x) in enumerate(pool) if j != k][:3]
        while len(others) < 3:
            others.append(f"Nenhuma das anteriores ({len(others) + 1})")
        w = s.split()
        qs.append({"topic": srcs[i - 1][0], "stem": f"Qual frase está de acordo com as fontes: {' '.join(w[:3])} ...?",
                   "options": [s] + others, "correct": 0, "explanation": "Está no texto da fonte.", "src": [i], "cite": s})
    return qs


def materia_essay(srcs: list[tuple[str, str]], avoid: str = "") -> dict:
    if sum(len(t.strip()) for _, t in srcs) < 80:
        raise AIError("O texto das fontes marcadas é curto demais para gerar a dissertativa.")
    n = len(srcs)
    if settings.ai_provider == "mock":
        raw = _mock_messay(srcs)
    else:
        ctx, _ = build_context(srcs)
        raw = _gemini(MEPROMPT % (("Não repita esta pergunta: " + avoid) if avoid else "", ctx))
    if not isinstance(raw, dict) or not _s(raw.get("prompt")) or not _s(raw.get("model")):
        raise AIError("A IA não devolveu uma dissertativa aproveitável. Tente de novo.", "ilegivel")
    crit, crit_src = [], []
    for c in raw.get("criteria", []) if isinstance(raw.get("criteria"), list) else []:
        if isinstance(c, dict) and _s(c.get("t")):
            crit.append(_s(c["t"]))
            crit_src.append(_nums(c.get("src"), n))
        elif isinstance(c, str) and _s(c):
            crit.append(_s(c))
            crit_src.append([])
    if not crit:
        raise AIError("A IA não devolveu uma dissertativa aproveitável. Tente de novo.", "ilegivel")
    return {"topic": _s(raw.get("topic")), "prompt": _s(raw["prompt"]), "model": _s(raw["model"]), "criteria": crit[:4],
            "crit_src": crit_src[:4], "src": _nums(raw.get("src"), n)}


MENPROMPT = """Você é um professor criando questões dissertativas curtas em português do Brasil. Abaixo há VÁRIAS FONTES numeradas.

REGRAS:
- Use SOMENTE o que está nas fontes e os mesmos termos delas. Cada pergunta trata de um assunto diferente.
- %s
- Cada pergunta se responde em 3 a 6 linhas.
- "criteria": de 2 a 4 pontos que a resposta precisa ter, cada um {"t": texto curto, "src": [números das fontes]}.
- "model": resposta-modelo em UM texto só, enxuto, fácil de entender e lembrar, só com o que está nas fontes.
- "src": números das fontes que a pergunta cobre. Sem markdown.
%s
- Responda APENAS com JSON válido:
{"essays":[{"topic":"...","prompt":"...","criteria":[{"t":"...","src":[1]}],"model":"...","src":[1,2]}]}

FONTES:
%s
"""


def _clean_essay(raw: dict, n: int) -> dict | None:
    if not isinstance(raw, dict) or not _s(raw.get("prompt")) or not _s(raw.get("model")):
        return None
    crit, crit_src = [], []
    for c in raw.get("criteria", []) if isinstance(raw.get("criteria"), list) else []:
        if isinstance(c, dict) and _s(c.get("t")):
            crit.append(_s(c["t"]))
            crit_src.append(_nums(c.get("src"), n))
        elif isinstance(c, str) and _s(c):
            crit.append(_s(c))
            crit_src.append([])
    if not crit:
        return None
    return {"topic": _s(raw.get("topic")), "prompt": _s(raw["prompt"]), "model": _s(raw["model"]), "criteria": crit[:4],
            "crit_src": crit_src[:4], "src": _nums(raw.get("src"), n)}


def materia_essays(srcs: list[tuple[str, str]], count: int, avoid: list[str]) -> list[dict]:
    """Várias dissertativas de uma vez. count 0 = a IA decide (de 3 a 8). Só devolve; quem chama acrescenta."""
    if sum(len(t.strip()) for _, t in srcs) < 80:
        raise AIError("O texto das fontes marcadas é curto demais para gerar dissertativas.")
    n = len(srcs)
    if settings.ai_provider == "mock":
        sents = [(i + 1, s) for i, (_, t) in enumerate(srcs) for s in _sentences(t)] or [(1, srcs[0][1][:120])]
        want = count or 4
        raw = []
        for k in range(want):
            pick = sents[k * 3:k * 3 + 3] or sents[:3]
            raw.append({"topic": srcs[pick[0][0] - 1][0], "prompt": "Explique com suas palavras o que as fontes dizem sobre: " + " ".join(pick[0][1].split()[:4]) + f" ... ({k + 1})",
                        "criteria": [{"t": s, "src": [i]} for i, s in pick], "model": " ".join(s for _, s in pick), "src": sorted({i for i, _ in pick})})
    else:
        ctx, _ = build_context(srcs)
        how = ("Crie exatamente %d perguntas." % count) if count else "Crie de 3 a 8 perguntas, conforme o tamanho das fontes."
        no = ("- Não repita nem parafraseie estas perguntas que já existem: " + " | ".join(a[:160] for a in avoid[:20])) if avoid else ""
        data = _gemini(MENPROMPT % (how, no, ctx))
        raw = data.get("essays", []) if isinstance(data, dict) else []
    out = [x for x in (_clean_essay(r, n) for r in raw) if x]
    if not out:
        raise AIError("A IA não devolveu dissertativas aproveitáveis. Tente de novo.", "ilegivel")
    return out[:count] if count else out[:8]


def _mock_messay(srcs: list[tuple[str, str]]) -> dict:
    allp = [(i + 1, s) for i, (_, t) in enumerate(srcs) for s in _sentences(t)]
    pick = allp[:3] or [(1, srcs[0][1][:120])]
    return {"topic": srcs[0][0], "prompt": "Explique com suas palavras o que as fontes dizem sobre: " + " ".join(pick[0][1].split()[:4]) + " ...",
            "criteria": [{"t": s, "src": [i]} for i, s in pick], "model": " ".join(s for _, s in pick), "src": sorted({i for i, _ in pick})}


def materia_tutor(question: str, srcs: list[tuple[str, str]], history: list[tuple[str, str]]) -> dict:
    n = len(srcs)
    if settings.ai_provider == "mock":
        qw = set(re.findall(r"\w{4,}", _norm(question)))
        best, score, bi = "", 0, 0
        for i, (_, t) in enumerate(srcs):
            for s in re.split(r"(?<=[.!?])\s+", t.strip()):
                sc = len(qw & set(re.findall(r"\w{4,}", _norm(s))))
                if sc > score:
                    best, score, bi = s.strip(), sc, i + 1
        raw = ({"answer": best, "cites": [{"n": bi, "quote": best}], "found": True} if best
               else {"answer": "Isso não está nas fontes marcadas.", "cites": [], "found": False})
    else:
        ctx, _ = build_context(srcs)
        hist = "\n".join(("Aluno: " if r == "me" else "Tutor: ") + t for r, t in history[-6:]) or "(início)"
        raw = _gemini(MTPROMPT % (hist, question, ctx))
    if not isinstance(raw, dict) or not _s(raw.get("answer")):
        raise AIError("O tutor não conseguiu responder. Tente de novo.", "ilegivel")
    cites = []
    for c in raw.get("cites", []) if isinstance(raw.get("cites"), list) else []:
        if isinstance(c, dict) and isinstance(c.get("n"), int) and 1 <= c["n"] <= n and _quote_ok(_s(c.get("quote")), srcs, [c["n"]]):
            cites.append({"n": c["n"], "quote": _s(c["quote"])})
    return {"answer": _s(raw["answer"]), "cites": cites[:3], "found": bool(raw.get("found", True))}


# ---------- texto da fonte organizado (só para leitura) ----------
ORGANIZE_LIMIT = 20000
ORGANIZE_PROMPT = """Você organiza o texto de um PDF para leitura, em português do Brasil.

REGRAS:
- Use SOMENTE o que está no texto. Não invente, não resuma, não acrescente nada de fora. Mantenha os mesmos termos.
- Junte linhas quebradas no meio da frase. Remova números de página e rodapés que se repetem.
- Crie títulos curtos quando houver mudança de assunto e use listas quando o texto for uma lista.
- Responda APENAS com JSON válido neste formato: {"blocks":[{"t":"h","x":"título"},{"t":"p","x":"parágrafo"},{"t":"ul","items":["item","item"]}]}

TEXTO:
%s
"""


def organize_text(text: str) -> list[dict]:
    text = text.strip()[:ORGANIZE_LIMIT]
    if len(text) < 40:
        raise AIError("O texto da fonte é curto demais para organizar.")
    if settings.ai_provider == "mock":
        return _mock_organize(text)
    return _clean_blocks(_gemini(ORGANIZE_PROMPT % text))


def _clean_blocks(data) -> list[dict]:
    out = []
    for b in data.get("blocks", []) if isinstance(data, dict) else []:
        if not isinstance(b, dict):
            continue
        t = b.get("t")
        if t in ("h", "p") and _s(b.get("x")):
            out.append({"t": t, "x": _s(b["x"])})
        elif t == "ul":
            items = [_s(i) for i in b.get("items", []) if _s(i)]
            if items:
                out.append({"t": "ul", "items": items})
    if not out:
        raise AIError("A IA não devolveu um texto organizado aproveitável. Tente de novo.", "ilegivel")
    return out


def _mock_organize(text: str) -> list[dict]:
    paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    return [{"t": "p", "x": p} for p in paras[:60]] or [{"t": "p", "x": text[:500]}]


# ---------- pesquisa livre (internet) ----------
FSPROMPT = """Você é um assistente de estudo que pesquisa na internet, em português do Brasil.

REGRAS:
- Responda direto à pergunta, de forma clara e correta. Texto corrido em parágrafos curtos, sem markdown, sem listas com asteriscos e sem títulos.
- Se a pergunta continuar a conversa, use o histórico para entender do que se trata.
- Não invente. Se não achar algo confiável, diga isso.

HISTÓRICO:
%s

PERGUNTA: %s
"""


def _search_sites(cand: dict) -> list[dict]:
    meta = cand.get("groundingMetadata") or {}
    out, seen = [], set()
    for ch in meta.get("groundingChunks") or []:
        web = (ch or {}).get("web") or {}
        uri, title = _s(web.get("uri")), _s(web.get("title"))
        if not uri or uri in seen:
            continue
        seen.add(uri)
        kind, trust = _classify(title or uri)
        out.append({"title": title or uri, "url": uri, "domain": title, "type": kind, "trust": trust})
    out.sort(key=lambda x: {"alta": 0, "media": 1, "baixa": 2}[x["trust"]])
    return out[:10]


def free_search(question: str, history: list[tuple[str, str]]) -> dict:
    """Pergunta livre à internet. Gemini pesquisa na web; se falhar, a NVIDIA responde sem web.
    Devolve {answer, sites, web, provider, model, switched, failed}."""
    question = question.strip()
    if settings.ai_provider == "mock":
        return {"answer": f"Resposta de exemplo sobre: {question}. Isto foi feito sem internet, só para testar o app.",
                "sites": [{"title": "pt.wikipedia.org", "url": "https://pt.wikipedia.org", "domain": "pt.wikipedia.org", "type": "Enciclopédia", "trust": "alta"},
                          {"title": "forum.exemplo.com", "url": "https://forum.exemplo.com", "domain": "forum.exemplo.com", "type": "Fórum", "trust": "baixa"}],
                "web": True, "provider": "gemini", "model": "Modo exemplo", "switched": False, "failed": []}
    hist = "\n".join(("Aluno: " if r == "me" else "Assistente: ") + t[:600] for r, t in history[-6:]) or "(início)"
    prompt = FSPROMPT % (hist, question)
    chain = [p for p in settings.ai_chain if p in NAMES]
    if not chain:
        raise AIError("Nenhum provedor de IA está ativo. Coloque uma chave em Configurações.", "chave")
    order = (["gemini"] if "gemini" in chain else []) + (["nvidia"] if "nvidia" in chain else [])
    fails: list[tuple[str, AIError]] = []
    for prov in order:
        try:
            if prov == "gemini":
                cand = _gemini_search(prompt, GEMINI_WAIT)
                parts = (cand.get("content") or {}).get("parts") or []
                text = strip_md("".join(_s(p.get("text")) for p in parts if isinstance(p, dict)))
                if not text:
                    raise AIError("O Gemini devolveu uma resposta que não deu para ler.", "ilegivel")
                res = {"answer": text, "sites": _search_sites(cand), "web": True, "model": _label("gemini", settings.gemini_model)}
            else:
                text, m = _nvidia_text_chain(prompt)
                res = {"answer": strip_md(text), "sites": [], "web": False, "model": _label("nvidia", m)}
        except AIError as e:
            fails.append((prov, e))
            continue
        res.update(provider=prov, switched=bool(fails), failed=[{"provider": NAMES[p], "kind": e.kind} for p, e in fails])
        _note(provider=prov, name=NAMES[prov], model=res["model"], switched=res["switched"], failed=res["failed"], web=res["web"])
        return res
    _note()
    if len(fails) == 1:
        raise fails[0][1]
    err = AIError("Nenhum provedor de IA respondeu agora. Tentei cada um, na ordem:\n" +
                  "\n".join(f"{NAMES[p]}: {e}" for p, e in fails), fails[0][1].kind)
    err.provider_name = " e ".join(NAMES[p] for p, _ in fails)
    err.tried = [{"provider": NAMES[p], "kind": e.kind, "message": str(e)} for p, e in fails]
    raise err


CPROMPT = """Você é um assistente de estudo. Leia o TEXTO abaixo e crie de 3 a 6 flashcards em português do Brasil.

REGRAS:
- Use SOMENTE o que está no texto. Frente: pergunta curta e direta. Verso: resposta curta. Um conceito por cartão.
- Responda APENAS com JSON válido: {"flashcards":[{"topic":"...","front":"...","back":"..."}]}

TÍTULO: %s

TEXTO:
%s
"""


def generate_cards(title: str, text: str) -> list[dict]:
    """De 3 a 6 cartões a partir de um texto curto (resposta da pesquisa livre)."""
    text = text.strip()[:20000]
    if settings.ai_provider == "mock":
        sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 20][:4] or [text[:120]]
        return [{"topic": title[:60], "front": "O que diz este trecho? (" + str(i + 1) + ")", "back": s} for i, s in enumerate(sents)]
    data = _gemini(CPROMPT % (title, text))
    cards = []
    for it in data.get("flashcards", []) if isinstance(data, dict) else []:
        if isinstance(it, dict) and _s(it.get("front")) and _s(it.get("back")):
            cards.append({"topic": _s(it.get("topic")), "front": _s(it["front"]), "back": _s(it["back"])})
    if not cards:
        raise AIError("A IA não devolveu cartões aproveitáveis. Tente de novo.", "ilegivel")
    return cards[:6]
