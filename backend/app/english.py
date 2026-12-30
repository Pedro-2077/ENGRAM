"""Módulo Inglês: textos lidos frase por frase (com tradução guardada) e Palavras.

As Palavras são cartões comuns (Flashcard com deck="en"): mesmo editor e mesma revisão das matérias.
A tradução de cada frase é feita uma vez (pela IA, em blocos de 20) ou vem do próprio texto, e fica salva.
"""
import io
import json
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy.exc import IntegrityError
from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, func, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from . import ai, profiles, review_guard, rich, schemas, srs
from . import media as media_mod
from .config import request_settings as settings
from .db import Base, get_db
from .models import EnAudio, EnCollection, EnDict, EnSentence, EnText, Flashcard, Materia, Source, User
from .routes import _card_out, ai_http
from .security import current_user

router = APIRouter(prefix="/api/en")

BLOCK = 20          # frases por chamada de tradução
WBLOCK = 5          # frases por chamada de "preparar as palavras do trecho" (resposta curta: rápida e sem corte)
MAX_SENT = 1500     # frases por texto
MAX_LEN = 400       # tamanho máximo de uma frase

# ---------- dividir o texto ----------
PT_W = set("que não nao uma ele ela eles elas do da dos das para com em os você voce mas como foi estava era tinha seu sua são sao está esta isso esse essa muito mais quando porque pelo pela já também ao se me nos lhe dele dela então entao disse homem mulher mesmo onde e o de no na nos nas um umas uns fez seus suas lhe numa num".split())
EN_W = set("the and to of was he she you his her with how did not but had who is it that this in on for they them were are be have what when said would could there their an at from so my your will just him me we do does after before because about".split())
ACC = re.compile(r"[ãõçáéíóúâêôàÃÕÇÁÉÍÓÚÂÊÔ]")
JUNK = re.compile(r"©|\||^\s*\d+\s*$|^\s*texto (linha a linha|para treinamento)(\s*\([^)]*\))?\s*:?\s*$|^\s*(page|página)\s*\d+"
                  r"|^\s*(?=[A-Za-z0-9+/]*\d)[A-Za-z0-9+/]{12,}={0,2}\s*$", re.I)  # o último: marca d'água em base64 no pé da página
# apostila com a mesma lição duas vezes: "linha a linha (sem notes)" e "(com notes)". A versão com notas repete as frases
# e mistura explicações, então sai inteira (até o "Texto para treinamento" ou o fim).
NOTES_SEC = re.compile(r"^[ \t]*texto linha a linha\s*\(\s*com notes?\s*\)[^\n]*\n.*?(?=^[ \t]*texto para treinamento|\Z)", re.I | re.M | re.S)


def _lang(line: str) -> str | None:
    words = re.findall(r"[a-zA-ZÀ-ÿ']+", line.lower())
    if not words:
        return None
    pt = sum(1 for w in words if w in PT_W) + 2 * len(ACC.findall(line))
    en = sum(1 for w in words if w in EN_W)
    if pt > en:
        return "pt"
    if en > pt:
        return "en"
    return None


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", t.lower()).strip()


def _split(text: str, after_quote: bool = True) -> list[str]:
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return []
    # corta depois de . ! ? (e aspas que fecham), mas não no meio de uma fala entre aspas
    parts: list[str] = []
    last = 0
    for m in re.finditer(r"[.!?…][\"”’)]*\s+(?=[\"“‘(]?[A-Z0-9])", text):
        chunk = text[last:m.end()]
        if chunk.count('"') % 2 == 1 or chunk.count("“") > chunk.count("”"):
            continue
        if not after_quote and re.search(r"[!?][\"”’]\s+$", chunk):
            continue  # "Can I sit?" Emma asks. -> a fala e quem fala ficam juntos
        parts.append(chunk.strip())
        last = m.end()
    parts.append(text[last:].strip())
    out: list[str] = []
    for p in parts:
        p = p.strip()
        while len(p) > MAX_LEN:  # frase longa demais: corta numa vírgula ou ponto e vírgula
            cut = max(p.rfind(", ", 0, MAX_LEN), p.rfind("; ", 0, MAX_LEN))
            cut = cut + 1 if cut > 80 else MAX_LEN
            out.append(p[:cut].strip())
            p = p[cut:].strip()
        if p:
            out.append(p)
    return out


NUM = re.compile(r"^\s*(\d{1,3})(?:[.)]\s+|\s{2,})(\S.*)$")


def _numbered(raw: str) -> list[tuple[str, str]] | None:
    """Formato "parágrafos numerados": 01, 02... em inglês e depois os mesmos números em português."""
    paras: list[list] = []  # [num, texto]
    cur = None
    for line in raw.split("\n"):
        m = NUM.match(line)
        if m:
            cur = [int(m.group(1)), m.group(2).strip()]
            paras.append(cur)
        elif cur is not None and line.strip() and line[:1].isspace() and not JUNK.search(line):
            cur[1] += " " + line.strip()
        else:
            cur = None
    if len(paras) < 4:
        return None
    first: dict[int, str] = {}
    second: dict[int, str] = {}
    for n, t in paras:
        t = re.sub(r"\s+", " ", t).strip()
        if n not in first:
            first[n] = t
        elif n not in second:
            second[n] = t
    both = [n for n in first if n in second]
    if len(both) < 2 or len(both) < len(first) * 0.6:
        return None
    en_side = sum(1 for n in both if _lang(first[n]) == "en")
    if en_side < len(both) * 0.6:
        return None
    out: list[tuple[str, str]] = []
    for n in sorted(first):
        en, pt = first[n], second.get(n, "")
        es, ps = _split(en), _split(pt) if pt else []
        if pt and len(es) != len(ps):
            es2, ps2 = _split(en, False), _split(pt, False)
            if len(es2) == len(ps2):
                es, ps = es2, ps2
        if pt and len(es) == len(ps):
            out += list(zip(es, ps))
        elif pt:
            out.append((en[:MAX_LEN * 2], pt[:MAX_LEN * 2]))  # quantidade de frases diferente: fica o parágrafo inteiro
        else:
            out += [(e, "") for e in es]
    return out[:MAX_SENT]


def _plausible(pairs: list[tuple[str, str]]) -> bool:
    """Tradução de verdade tem tamanho parecido com o inglês. Muitos pares desproporcionais = pareou errado."""
    with_pt = [(e, p) for e, p in pairs if p]
    if not with_pt:
        return True
    ok = sum(1 for e, p in with_pt if 0.5 <= len(p) / max(1, len(e)) <= 2.2)
    return ok >= len(with_pt) * 0.75


def _repeated(lines: list[str]) -> set[str]:
    """Linhas que se repetem no documento (cabeçalho, título e instrução de cada página)."""
    seen: dict[str, int] = {}
    for l in lines:
        k = l.strip()
        if k and len(k) < 140:
            seen[k] = seen.get(k, 0) + 1
    return {k for k, n in seen.items() if n >= 2}


def _sent_pairs(en: str, pt: str) -> list[tuple[str, str]]:
    es, ps = _split(en), _split(pt)
    if len(es) != len(ps):
        es2, ps2 = _split(en, False), _split(pt, False)
        if len(es2) == len(ps2):
            es, ps = es2, ps2
    if len(es) == len(ps):
        return list(zip(es, ps))
    return [(en[:MAX_LEN * 2], pt[:MAX_LEN * 2])]  # quantidade de frases diferente: fica o parágrafo inteiro


def _paragraphs(raw: str) -> tuple[list[tuple[str, str]], set[int]] | None:
    """Formato "parágrafos": a história em inglês e depois a tradução, parágrafo por parágrafo, na mesma ordem."""
    lines = raw.split("\n")
    rep = _repeated(lines)
    blocks: list[list[str]] = [[]]
    for l in lines:
        t = l.strip()
        if not t:
            if blocks[-1]:
                blocks.append([])
            continue
        if JUNK.search(t) or t in rep:
            continue
        blocks[-1].append(t)
    en_b: list[str] = []
    pt_b: list[str] = []
    for b in blocks:
        if not b:
            continue
        labs = {_lang(l) for l in b} - {None}
        if len(labs) > 1 and len(b) > 1:
            return None  # inglês e português no mesmo bloco: é outro formato (linha a linha)
        txt = " ".join(b)
        lab = _lang(txt)
        if len(txt.split()) < 6:
            continue  # título ou rótulo solto
        (pt_b if lab == "pt" else en_b).append(txt)
    if len(en_b) < 2 or len(en_b) != len(pt_b):
        return None
    out: list[tuple[str, str]] = []
    starts: set[int] = set()
    for en, pt in zip(en_b, pt_b):
        starts.add(len(out))
        out += _sent_pairs(en, pt)
    return (out[:MAX_SENT], starts) if _plausible(out) else None


def parse(raw: str) -> list[tuple[str, str]]:
    """Devolve [(inglês, tradução)]. Se o texto vier em pares "linha em inglês / linha em português"
    (como as apostilas de curso), usa essa tradução; a cópia só em inglês ("Texto para treinamento") fica de fora."""
    return parse_marked(raw)[0]


def _plain_starts(raw: str, sents: list[str]) -> set[int]:
    """Texto comum: a frase que abre cada bloco separado por linha em branco começa um parágrafo.
    Compara por contagem de palavras; se não bater certinho, não marca nada (o app organiza sozinho)."""
    blocks: list[int] = []
    cur = 0
    for l in raw.split("\n"):
        t = l.strip()
        if not t:
            if cur:
                blocks.append(cur)
                cur = 0
            continue
        if JUNK.search(t):
            continue
        cur += len(t.split())
    if cur:
        blocks.append(cur)
    if len(blocks) < 2 or sum(blocks) != sum(len(x.split()) for x in sents):
        return set()
    edges, acc = set(), 0
    for b in blocks:
        edges.add(acc)
        acc += b
    out: set[int] = set()
    pos = 0
    for i, x in enumerate(sents):
        if pos in edges:
            out.add(i)
        pos += len(x.split())
    return out


def parse_marked(raw: str) -> tuple[list[tuple[str, str]], set[int]]:
    """Como parse(), e também os números das frases que começam um parágrafo (vazio quando o texto não tem como saber)."""
    raw = (raw or "").replace("\r", "").replace("\x00", "")
    if re.search(r"texto linha a linha\s*\(\s*sem notes?\s*\)", raw, re.I):
        raw = NOTES_SEC.sub("", raw)
    num = _numbered(raw)
    if num and _plausible(num):
        return num, set()
    par = _paragraphs(raw)
    if par:
        return par
    lines = [l.strip() for l in raw.split("\n")]
    lines = [l for l in lines if l and not JUNK.search(l)]
    # rótulo de cada linha; linha ambígua segue a anterior
    runs: list[list] = []
    prev = None
    for l in lines:
        lab = _lang(l) or prev or "en"
        if runs and runs[-1][0] == lab:
            runs[-1][1] += " " + l
        else:
            runs.append([lab, l])
        prev = lab
    pairs: list[tuple[str, str]] = []
    loose: list[str] = []
    i = 0
    while i < len(runs):
        lab, txt = runs[i]
        if lab == "en" and i + 1 < len(runs) and runs[i + 1][0] == "pt":
            pairs.append((txt.strip(), runs[i + 1][1].strip()))
            i += 2
            continue
        if lab == "en":
            loose.append(txt)
        i += 1
    if len(pairs) >= 3 and len(pairs) >= len(runs) * 0.3 and _plausible(pairs):
        known = _norm(" ".join(e for e, _ in pairs))
        out = list(pairs)
        for txt in loose:
            ws = _norm(txt).split()
            if ws and sum(1 for w in ws if f" {w} " in f" {known} ") / len(ws) > 0.8:
                continue  # é a repetição do texto que já veio em pares
            out += [(s, "") for s in _split(txt)]
        return [(e[:MAX_LEN * 2], p[:MAX_LEN * 2]) for e, p in out][:MAX_SENT], set()
    # texto comum: junta tudo e divide em frases
    body = " ".join(l for l in lines)
    sents = _split(body)[:MAX_SENT]
    return [(s, "") for s in sents], _plain_starts(raw, sents)


def has_pt(raw: str) -> bool:
    """O documento tem bastante português (então provavelmente traz a tradução)?"""
    words = re.findall(r"[a-zA-ZÀ-ÿ']+", (raw or "").lower())
    pt = sum(1 for w in words if w in PT_W or ACC.search(w))
    en = sum(1 for w in words if w in EN_W)
    return pt >= 8 and pt / max(1, pt + en) >= 0.2


def doc_title(raw: str) -> str:
    """Título do próprio documento: primeira linha curta em inglês, sem pontuação final e sem ser só maiúsculas."""
    for l in (raw or "").split("\n")[:25]:
        t = l.strip()
        if not t or JUNK.search(t) or NUM.match(l) or len(t) > 70 or t.upper() == t or t[-1] in ".,;:!?\"”":
            continue
        if 1 <= len(t.split()) <= 9 and _lang(t) != "pt":
            return t
    return ""


def summary_of(pairs: list[tuple[str, str]], raw: str) -> dict:
    found = sum(1 for _, p in pairs if p)
    return dict(n=len(pairs), found=found, suspicious=has_pt(raw) and found < len(pairs) * 0.5,
                preview=[{"en": e, "pt": p} for e, p in pairs[:8]])


# ---------- IA ----------
TRANSLATE = """Traduza do inglês para o português do Brasil as frases numeradas abaixo, que são trechos seguidos de um mesmo texto.
Traduza de forma natural e fiel ao sentido no contexto (não palavra por palavra). Mantenha a pontuação e as aspas.
Responda APENAS com JSON: {"t": ["tradução da frase 1", "tradução da frase 2", ...]} com exatamente %d itens, na mesma ordem.

%s"""
LOOKUP = """Explique, em português do Brasil, o significado da palavra ou expressão em inglês "%s" NESTA frase:
"%s"
Responda APENAS com JSON: {"word": "a palavra como está no dicionário", "ipa": "pronúncia em IPA, ex.: /ˈfɑːr.mər/", "pos": "classe gramatical em português, ex.: SUBSTANTIVO, VERBO, ADJETIVO, EXPRESSÃO", "meaning": "tradução curta, 1 a 4 palavras, separadas por vírgula", "context": "uma frase curta dizendo o sentido neste trecho"}"""

PREP = """Você ajuda um brasileiro a ler um texto em inglês. Abaixo estão frases numeradas de um mesmo texto.
Para CADA frase, liste TODAS as palavras em inglês dela, sem repetir dentro da mesma frase (números podem ficar de fora), com o sentido NESTA frase.
Cada palavra é um objeto: {"p": "palavra como aparece na frase", "d": "forma de dicionário", "i": "pronúncia IPA, ex.: /pɑːrk/", "c": "CLASSE em português, ex.: SUBSTANTIVO, VERBO, ADJETIVO", "t": "tradução curta, 1 a 4 palavras", "x": "sentido neste trecho, no máximo 10 palavras"}.
Para palavras BÁSICAS (artigos, preposições, pronomes, conjunções, verbos auxiliares: the, a, and, to, of, was, he, it...) e para estas palavras que a pessoa já conhece: %s
use só {"p": "palavra", "t": "tradução curta no sentido desta frase"}.
%s
Responda APENAS com JSON: {"s": [{"n": 1, %s"w": [{...}, {...}]}, ...]} com exatamente %d itens, na ordem.

%s"""


ORGANIZE = """O documento abaixo é um texto em inglês que já vem com a tradução em português, num formato qualquer
(linha a linha, parágrafos numerados, colunas, inglês numa página e português em outra...).
Sua tarefa é SÓ ORGANIZAR: junte cada frase em inglês com a tradução dela que está no documento, na ordem do texto.
REGRAS:
- NÃO traduza nada e NÃO invente: copie o inglês e o português exatamente como estão no documento.
- Uma frase por item (pode juntar duas frases curtas se a tradução estiver junta).
- Ignore títulos, cabeçalhos, rodapés, numeração, dicas e instruções de estudo.
- Se uma frase em inglês não tiver tradução no documento, use "" no português.
Responda APENAS com JSON: {"pairs": [{"en": "...", "pt": "..."}]}

DOCUMENTO:
%s"""
ORG_LIMIT = 30000


def _squash(t: str) -> str:
    return re.sub(r"[^a-z0-9à-ÿ]+", "", (t or "").lower().replace("’", "'"))


def organize(raw: str) -> list[tuple[str, str]]:
    """A IA junta inglês + tradução que já estão no documento. O que não existir no documento é descartado."""
    raw = (raw or "").replace("\r", "").replace("\x00", "")
    if settings.ai_provider == "mock":
        return parse(raw)
    data = ai._gemini(ORGANIZE % raw[:ORG_LIMIT])
    items = data.get("pairs") if isinstance(data, dict) else None
    if not isinstance(items, list):
        raise ai.AIError("A IA devolveu a organização fora do formato. Tente de novo.", "ilegivel")
    doc = _squash(raw)
    out: list[tuple[str, str]] = []
    for it in items:
        if not isinstance(it, dict):
            continue
        en, pt = ai._s(it.get("en")), ai._s(it.get("pt"))
        if not en or _squash(en) not in doc:
            continue  # frase que não está no documento: a IA inventou ou mudou
        if pt and _squash(pt) not in doc:
            pt = ""
        out.append((re.sub(r"\s+", " ", en)[:MAX_LEN * 2], re.sub(r"\s+", " ", pt)[:MAX_LEN * 2]))
    if len(out) < 2:
        raise ai.AIError("A IA não conseguiu organizar este documento. Você pode adicionar como está.", "ilegivel")
    return out[:MAX_SENT]


def _translate(items: list[str]) -> list[str]:
    if settings.ai_provider == "mock":
        return ["(tradução) " + s for s in items]
    lst = "\n".join(f"{i + 1}. {s}" for i, s in enumerate(items))
    data = ai._gemini(TRANSLATE % (len(items), lst), fast=True)
    t = data.get("t") if isinstance(data, dict) else None
    if not isinstance(t, list) or len(t) != len(items):
        raise ai.AIError("A IA devolveu a tradução fora do formato. Tente de novo.", "ilegivel")
    return [ai._s(x)[:MAX_LEN * 2] for x in t]


def _lookup(word: str, sentence: str) -> dict:
    if settings.ai_provider == "mock":
        return {"word": word, "ipa": "", "pos": "PALAVRA", "meaning": "(significado de " + word + ")", "context": "Exemplo de teste."}
    d = ai._gemini(LOOKUP % (word, sentence), fast=True)
    if not isinstance(d, dict) or not ai._s(d.get("meaning")):
        raise ai.AIError("A IA não explicou a palavra. Tente de novo.", "ilegivel")
    return {"word": ai._s(d.get("word"))[:80] or word, "ipa": ai._s(d.get("ipa"))[:60], "pos": ai._s(d.get("pos")).upper()[:30],
            "meaning": ai._s(d.get("meaning"))[:120], "context": ai._s(d.get("context"))[:240]}


# ---------- saídas ----------
def _own_text(db: Session, user: User, tid: int) -> EnText:
    t = db.get(EnText, tid)
    if not t or t.user_id != user.id:
        raise HTTPException(404, "Texto não encontrado.")
    return t


def _own_sentence(db: Session, user: User, sid: int) -> tuple[EnSentence, EnText]:
    s = db.get(EnSentence, sid)
    t = db.get(EnText, s.text_id) if s else None
    if not s or not t or t.user_id != user.id:
        raise HTTPException(404, "Frase não encontrada.")
    return s, t


class EnSentCard(Base):
    """Cada frase do Inglês funciona como um cartão de revisão (Errei / Difícil / Bom / Fácil), com a mesma regra dos cartões."""
    __tablename__ = "en_sent_cards"
    __table_args__ = (UniqueConstraint("user_id", "sentence_id", name="uq_en_sent_card"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    sentence_id: Mapped[int] = mapped_column(ForeignKey("en_sentences.id", ondelete="CASCADE"), index=True)
    text_id: Mapped[int] = mapped_column(ForeignKey("en_texts.id", ondelete="CASCADE"), index=True)
    ease: Mapped[float] = mapped_column(Float, default=2.5)
    interval_days: Mapped[int] = mapped_column(Integer, default=0)
    reps: Mapped[int] = mapped_column(Integer, default=0)
    lapses: Mapped[int] = mapped_column(Integer, default=0)
    last_rating: Mapped[int] = mapped_column(Integer, default=-1)
    due: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)
    last_review: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


def _sc_out(c: "EnSentCard | None", u=None) -> dict:
    """Como a frase está na revisão: tempos dos 4 botões e a última nota."""
    blank = EnSentCard(ease=2.5, interval_days=0, reps=0, lapses=0)
    iv = srs.preview_intervals(review_guard.preview_base(c, u) or blank)
    out = dict(intervals={str(k): v for k, v in iv.items()}, last=-1, back="")
    if c and c.last_rating >= 0:
        out["last"] = c.last_rating
        out["back"] = _back_lbl(c)
    return out


def _back_lbl(c: "EnSentCard") -> str:
    due = c.due if c.due.tzinfo else c.due.replace(tzinfo=timezone.utc)
    d = due - datetime.now(timezone.utc)
    if d <= timedelta(0):
        return "agora"
    if d < timedelta(hours=1):
        return f"{max(1, round(d.total_seconds() / 60))} min"
    if d < timedelta(hours=20):
        return f"{round(d.total_seconds() / 3600)} h"
    return f"{max(1, round(d.total_seconds() / 86400))} d"


def _due_n(db: Session, user_id: int, tid: int | None = None) -> int:
    q = select(func.count()).select_from(EnSentCard).join(EnSentence, EnSentence.id == EnSentCard.sentence_id).where(
        EnSentCard.user_id == user_id, EnSentCard.due <= datetime.now(timezone.utc))
    if tid is not None:
        q = q.where(EnSentCard.text_id == tid)
    return db.scalar(q) or 0


def _rev_today(db: Session, user_id: int, tid: int) -> tuple[int, int]:
    """Revisão de hoje das frases de um texto: (faltam, feitas).

    Faltam = vencidas agora + as que você errou e estão esperando os 10 min para voltar.
    Feitas = revisadas hoje e que já foram para outro dia.
    """
    now = datetime.now(timezone.utc)
    start = datetime.combine(profiles.today(), datetime.min.time(), tzinfo=profiles.TZ).astimezone(timezone.utc)
    w = (EnSentCard.user_id == user_id, EnSentCard.text_id == tid)
    n = lambda *c: db.scalar(select(func.count()).select_from(EnSentCard).join(EnSentence, EnSentence.id == EnSentCard.sentence_id).where(*w, *c)) or 0  # noqa: E731
    late = n(EnSentCard.due <= now)
    wait = n(EnSentCard.due > now, EnSentCard.interval_days == 0, EnSentCard.last_review >= start)
    done = n(EnSentCard.due > now, EnSentCard.interval_days > 0, EnSentCard.last_review >= start)
    return late + wait, done


def _text_out(db: Session, t: EnText) -> dict:
    rows = db.execute(select(EnSentence.en, EnSentence.aud).where(EnSentence.text_id == t.id)).all()
    n = len(rows)
    src = db.get(Source, t.source_id) if t.source_id else None
    mat = db.get(Materia, src.materia_id) if src and src.materia_id else None
    ens = [e for e, _ in rows]
    words = db.scalar(select(func.count()).select_from(Flashcard).where(Flashcard.user_id == t.user_id, Flashcard.deck == "en", Flashcard.topic.in_([e[:255] for e in ens]))) if ens else 0
    return dict(id=t.id, title=t.title, kind=t.kind, n=n, pos=min(t.pos, max(0, n - 1)), seen=t.seen,
                source_id=t.source_id, materia=mat.name if mat else "", created_at=t.created_at, opened=t.opened_at is not None,
                opened_at=t.opened_at, aud_n=sum(1 for _, a in rows if a), words_n=words or 0, collection_id=t.collection_id, ord=t.ord or 0,
                lesson=_lesson(db, t), due_n=_due_n(db, t.user_id, t.id), rev=_rev_today(db, t.user_id, t.id),
                rated_n=db.scalar(select(func.count()).select_from(EnSentCard).where(EnSentCard.user_id == t.user_id, EnSentCard.text_id == t.id)) or 0)


def _lesson(db: Session, t: EnText) -> dict | None:
    """Áudio da lição ligado a este texto (para o "Ouvir a lição inteira")."""
    a = db.scalar(select(EnAudio).where(EnAudio.text_id == t.id, EnAudio.user_id == t.user_id).order_by(EnAudio.id).limit(1))
    return _aud_out(db, a) if a else None


def _map(s: EnSentence) -> dict:
    try:
        d = json.loads(s.map_json or "{}")
        return d if isinstance(d, dict) else {}
    except ValueError:
        return {}


def _sent_out(s: EnSentence) -> dict:
    m = _map(s)
    return dict(id=s.id, idx=s.idx, en=s.en, pt=s.pt, pt_src=s.pt_src, aud=media_mod.url(s.aud) if s.aud else "", aud_id=s.aud or "",
                terms=m.get("terms") or [], times=m.get("times") or [], prep=_words(s).get("__prep") == PREP_V, par=bool(s.par))


def _rows(db: Session, t: EnText) -> list[EnSentence]:
    return list(db.scalars(select(EnSentence).where(EnSentence.text_id == t.id).order_by(EnSentence.idx)).all())


def _reindex(db: Session, t: EnText) -> list[EnSentence]:
    rows = _rows(db, t)
    for i, r in enumerate(rows):
        r.idx = i
    t.pos = max(0, min(t.pos, len(rows) - 1))
    t.seen = max(0, min(t.seen, len(rows) - 1))
    return rows


def _make(db: Session, user: User, title: str, raw: str, kind: str, source_id: int | None = None,
          given: list[tuple[str, str]] | None = None) -> tuple[EnText, int]:
    starts: set[int] = set()
    if given:
        pairs = given
    else:
        pairs, starts = parse_marked(raw)
    if not pairs:
        raise HTTPException(400, "Não achei frases em inglês nesse texto.")
    t = EnText(user_id=user.id, title=(title.strip() or "Texto em inglês")[:255], kind=kind, source_id=source_id)
    db.add(t)
    db.flush()
    found = 0
    for i, (en, pt) in enumerate(pairs):
        db.add(EnSentence(text_id=t.id, idx=i, en=en, pt=pt, pt_src="texto" if pt else "", par=i in starts))
        found += 1 if pt else 0
    return t, found


# ---------- rotas: textos ----------
class TextIn(BaseModel):
    title: str = Field("", max_length=255)
    text: str = Field(min_length=1, max_length=400_000)
    kind: str = "colado"
    pairs: list[list[str]] | None = None  # já organizados pela IA (conferidos de novo aqui)
    collection_id: int | None = None


class OrgIn(BaseModel):
    text: str = Field(min_length=1, max_length=400_000)


class TextPatch(BaseModel):
    title: str | None = Field(None, max_length=255)
    pos: int | None = None
    collection_id: int | None = None  # 0 = tirar da coleção


class FromSources(BaseModel):
    ids: list[int]
    collection_id: int | None = None


@router.get("/summary")
def summary(db: Session = Depends(get_db), user: User = Depends(current_user)):
    now = datetime.now(timezone.utc)
    cnt = lambda m, *w: db.scalar(select(func.count()).select_from(m).where(*w)) or 0
    return dict(texts=cnt(EnText, EnText.user_id == user.id),
                words=cnt(Flashcard, Flashcard.user_id == user.id, Flashcard.deck == "en"),
                due=cnt(Flashcard, Flashcard.user_id == user.id, Flashcard.deck == "en", Flashcard.due <= now))


# ---------- coleções ----------
def _own_col(db: Session, user: User, cid: int) -> EnCollection:
    c = db.get(EnCollection, cid)
    if not c or c.user_id != user.id:
        raise HTTPException(404, "Coleção não encontrada.")
    return c


def _put_in(db: Session, user: User, t: EnText, cid: int) -> None:
    """Põe o texto no fim da coleção."""
    c = _own_col(db, user, cid)
    if t.collection_id == c.id:
        return
    last = db.scalar(select(func.max(EnText.ord)).where(EnText.collection_id == c.id))
    t.collection_id, t.ord = c.id, (last + 1 if last is not None else 0)
    db.flush()


def _natural(s: str) -> list:
    return [int(x) if x.isdigit() else x.lower() for x in re.split(r"(\d+)", s or "")]


def _col_out(c: EnCollection) -> dict:
    return dict(id=c.id, name=c.name, color=c.color)


class ColIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    text_ids: list[int] = []


class ColPatch(BaseModel):
    name: str | None = Field(None, max_length=120)
    order: list[int] | None = None  # ids dos textos, na ordem das lições


@router.get("/collections")
def collections(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return [_col_out(c) for c in db.scalars(select(EnCollection).where(EnCollection.user_id == user.id).order_by(EnCollection.id)).all()]


@router.post("/collections")
def collection_create(body: ColIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Dê um nome para a coleção.")
    n = db.scalar(select(func.count()).select_from(EnCollection).where(EnCollection.user_id == user.id)) or 0
    c = EnCollection(user_id=user.id, name=name[:120], color=n % 6)
    db.add(c)
    db.flush()
    picked = [t for t in (db.get(EnText, tid) for tid in body.text_ids[:200]) if t and t.user_id == user.id]
    for t in sorted(picked, key=lambda x: _natural(x.title)):  # "Lição 2" antes de "Lição 10"
        _put_in(db, user, t, c.id)
    db.commit()
    return _col_out(c)


@router.get("/collections/{cid}/book")
def collection_book(cid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """A coleção inteira para o modo "Só inglês": cada texto com suas frases (inglês, tradução salva, marca de parágrafo, termos mapeados).
    Não marca os textos como abertos: ler como livro não muda o "Novo"."""
    c = _own_col(db, user, cid)
    ts = db.scalars(select(EnText).where(EnText.collection_id == c.id, EnText.user_id == user.id).order_by(EnText.ord, EnText.id)).all()
    out = []
    for t in ts:
        rows = _rows(db, t)
        out.append(dict(text=_text_out(db, t), sentences=[dict(id=r.id, idx=r.idx, en=r.en, pt=r.pt, par=bool(r.par), terms=_map(r).get("terms") or []) for r in rows]))
    return dict(chapters=out)


@router.patch("/collections/{cid}")
def collection_patch(cid: int, body: ColPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    c = _own_col(db, user, cid)
    if body.name is not None and body.name.strip():
        c.name = body.name.strip()[:120]
    if body.order is not None:
        mine = {t.id: t for t in db.scalars(select(EnText).where(EnText.collection_id == c.id)).all()}
        k = 0
        for tid in body.order:
            if tid in mine:
                mine.pop(tid).ord = k
                k += 1
        for t in sorted(mine.values(), key=lambda x: x.ord):  # os que não vieram na lista ficam no fim
            t.ord = k
            k += 1
    db.commit()
    return _col_out(c)


@router.delete("/collections/{cid}", status_code=204)
def collection_delete(cid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Apaga só a coleção: os textos dela ficam soltos, com o progresso."""
    c = _own_col(db, user, cid)
    for t in db.scalars(select(EnText).where(EnText.collection_id == c.id)).all():
        t.collection_id, t.ord = None, 0
    for a in db.scalars(select(EnAudio).where(EnAudio.collection_id == c.id).order_by(EnAudio.ord)).all():
        _aud_put(db, user, a, None)
    db.delete(c)
    db.commit()


# ---------- áudios das lições ----------
AUD_MAX = 80 * 1024 * 1024  # uma lição de 10 min em mp3 tem ~10 MB; 80 MB cobre áudios longos e WAV curtos


def _own_aud(db: Session, user: User, aid: int) -> EnAudio:
    a = db.get(EnAudio, aid)
    if not a or a.user_id != user.id:
        raise HTTPException(404, "Áudio não encontrado.")
    return a


def _aud_put(db: Session, user: User, a: EnAudio, cid: int | None) -> None:
    """Põe o áudio no fim da coleção (None = sem coleção)."""
    last = db.scalar(select(func.max(EnAudio.ord)).where(EnAudio.user_id == user.id, EnAudio.id != a.id,
                                                          EnAudio.collection_id == cid if cid else EnAudio.collection_id.is_(None)))
    a.collection_id, a.ord = cid, (last + 1 if last is not None else 0)
    db.flush()


def _aud_text(db: Session, user: User, tid: int | None) -> int | None:
    if not tid:
        return None
    return _own_text(db, user, tid).id


def _aud_out(db: Session, a: EnAudio) -> dict:
    t = db.get(EnText, a.text_id) if a.text_id else None
    m = db.get(media_mod.Media, a.media_id)
    return dict(id=a.id, name=a.name, url=media_mod.url(a.media_id), size=m.size if m else 0, collection_id=a.collection_id, text_id=t.id if t else None,
                text_title=t.title if t else "", ord=a.ord or 0, dur=a.dur or 0, pos=a.pos or 0, done=bool(a.done))


class AudPatch(BaseModel):
    name: str | None = Field(None, max_length=255)
    collection_id: int | None = None  # 0 = sem coleção
    text_id: int | None = None        # 0 = sem texto ligado
    pos: float | None = None
    done: bool | None = None
    dur: float | None = None


class AudOrder(BaseModel):
    collection_id: int = 0  # 0 = os soltos
    ids: list[int]


@router.get("/audios")
def audios(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.scalars(select(EnAudio).where(EnAudio.user_id == user.id).order_by(EnAudio.collection_id, EnAudio.ord, EnAudio.id)).all()
    return [_aud_out(db, a) for a in rows]


@router.post("/audios")
async def audio_create(file: UploadFile = File(...), name: str = Form(""), collection_id: int = Form(0), text_id: int = Form(0),
                       dur: float = Form(0), db: Session = Depends(get_db), user: User = Depends(current_user)):
    cid = _own_col(db, user, collection_id).id if collection_id else None
    tid = _aud_text(db, user, text_id)
    data = await file.read(AUD_MAX + 1)
    if len(data) > AUD_MAX:
        raise HTTPException(413, f"O arquivo passa do limite de {AUD_MAX // (1024 * 1024)} MB.")
    ext = media_mod.sniff(data[:64])
    if not ext or media_mod.TYPES[ext][0] != "aud":
        raise HTTPException(415, "Use um áudio MP3, M4A, WAV, OGG ou WEBM.")
    mid = media_mod.secrets.token_hex(16)
    media_mod.save(mid, ext, data)
    db.add(media_mod.Media(id=mid, user_id=user.id, kind="aud", ext=ext, size=len(data)))
    db.flush()
    base = re.sub(r"\.[A-Za-z0-9]{2,4}$", "", file.filename or "").replace("_", " ").strip()
    a = EnAudio(user_id=user.id, media_id=mid, name=(name.strip() or base or "Áudio da lição")[:255], text_id=tid,
                dur=max(0.0, min(dur, 24 * 3600)))
    db.add(a)
    db.flush()
    _aud_put(db, user, a, cid)
    db.commit()
    return _aud_out(db, a)


@router.patch("/audios/{aid}")
def audio_patch(aid: int, body: AudPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    a = _own_aud(db, user, aid)
    if body.name is not None and body.name.strip():
        a.name = body.name.strip()[:255]
    if body.collection_id is not None:
        cid = _own_col(db, user, body.collection_id).id if body.collection_id else None
        if cid != a.collection_id:
            _aud_put(db, user, a, cid)
            t = db.get(EnText, a.text_id) if a.text_id else None
            if t and t.collection_id != cid:
                a.text_id = None  # o texto ficou na outra coleção
    if body.text_id is not None:
        a.text_id = _aud_text(db, user, body.text_id)
    if body.dur is not None and body.dur > 0:
        a.dur = min(body.dur, 24 * 3600)
    if body.pos is not None:
        a.pos = max(0.0, min(body.pos, a.dur or body.pos))
    if body.done is not None:
        a.done = a.done or body.done
    db.commit()
    return _aud_out(db, a)


@router.post("/audios/order")
def audio_order(body: AudOrder, db: Session = Depends(get_db), user: User = Depends(current_user)):
    cid = _own_col(db, user, body.collection_id).id if body.collection_id else None
    mine = {a.id: a for a in db.scalars(select(EnAudio).where(EnAudio.user_id == user.id,
                                                             EnAudio.collection_id == cid if cid else EnAudio.collection_id.is_(None))).all()}
    k = 0
    for aid in body.ids:
        if aid in mine:
            mine.pop(aid).ord = k
            k += 1
    for a in sorted(mine.values(), key=lambda x: x.ord):
        a.ord = k
        k += 1
    db.commit()
    return {"ok": True}


@router.delete("/audios/{aid}", status_code=204)
def audio_delete(aid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    a = _own_aud(db, user, aid)
    mid = a.media_id
    db.delete(a)
    db.commit()
    media_mod.drop_unused(db, {mid})


class RateIn(BaseModel):
    rating: int = Field(ge=0, le=3)
    at: datetime | None = None  # feita sem internet: a hora do aparelho
    op: str = Field("", max_length=40)  # id da revisão sem internet, para não contar duas vezes


@router.get("/texts/{tid}/cards")
def text_cards(tid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Estado de revisão de cada frase do texto: {id da frase: {intervals, last, back}}."""
    t = _own_text(db, user, tid)
    have = {c.sentence_id: c for c in db.scalars(select(EnSentCard).where(EnSentCard.user_id == user.id, EnSentCard.text_id == t.id)).all()}
    um = review_guard.undo_map(db, "s", [c.id for c in have.values()])
    return {str(s.id): _sc_out(c, um.get(c.id) if c else None) for s in _rows(db, t) for c in [have.get(s.id)]}


@router.post("/sentences/{sid}/rate")
def sentence_rate(sid: int, body: RateIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Errei / Difícil / Bom / Fácil numa frase: mesma regra dos cartões (Errei volta em 10 min)."""
    s, t = _own_sentence(db, user, sid)
    c = db.scalar(select(EnSentCard).where(EnSentCard.user_id == user.id, EnSentCard.sentence_id == s.id))
    if not c:
        c = EnSentCard(user_id=user.id, sentence_id=s.id, text_id=t.id, ease=2.5, interval_days=0, reps=0, lapses=0)
        db.add(c)
    c.text_id = t.id
    db.flush()  # a frase nova precisa de id para guardar como estava
    if review_guard.seen_op(db, user.id, body.op):  # o aparelho reenviou uma revisão que já tinha chegado
        db.commit()
        return dict(sid=s.id, **_sc_out(c, db.get(review_guard.SrsUndo, ("s", c.id))))
    at = review_guard.when(c, body.at)
    review_guard.rate(db, "s", c, body.rating, body.at)  # clicar de novo troca a nota, não soma dias
    c.last_rating = body.rating
    profiles.touch_day(db, user.id, at)  # revisar frase também conta na sequência (no dia em que revisou)
    db.commit()
    return dict(sid=s.id, **_sc_out(c, db.get(review_guard.SrsUndo, ("s", c.id))))


@router.get("/review")
def review_due(limit: int = 100, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Frases para revisar agora, de todos os textos, as mais atrasadas primeiro."""
    now = datetime.now(timezone.utc)
    rows = db.execute(select(EnSentCard, EnSentence, EnText).join(EnSentence, EnSentence.id == EnSentCard.sentence_id)
                      .join(EnText, EnText.id == EnSentence.text_id)
                      .where(EnSentCard.user_id == user.id, EnText.user_id == user.id, EnSentCard.due <= now)
                      .order_by(EnSentCard.due).limit(max(1, min(limit, 300)))).all()
    later = db.scalar(select(func.min(EnSentCard.due)).where(EnSentCard.user_id == user.id, EnSentCard.due > now))
    return dict(items=[dict(sentence=_sent_out(s), text_id=t.id, text_title=t.title, card=_sc_out(c)) for c, s, t in rows],
                next=later)


@router.get("/review/count")
def review_count(db: Session = Depends(get_db), user: User = Depends(current_user)):
    now = datetime.now(timezone.utc)
    rows = db.execute(select(EnText.id, EnText.title, func.count()).select_from(EnSentCard)
                      .join(EnSentence, EnSentence.id == EnSentCard.sentence_id).join(EnText, EnText.id == EnSentence.text_id)
                      .where(EnSentCard.user_id == user.id, EnText.user_id == user.id, EnSentCard.due <= now)
                      .group_by(EnText.id, EnText.title)).all()
    return dict(due=sum(n for _, _, n in rows), texts=[dict(id=i, title=tt, n=n) for i, tt, n in rows])


@router.get("/texts")
def texts(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.scalars(select(EnText).where(EnText.user_id == user.id).order_by(EnText.opened_at.desc().nullslast(), EnText.id.desc())).all()
    return [_text_out(db, t) for t in rows]


@router.post("/texts")
def text_create(body: TextIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    given = None
    if body.pairs:
        doc = _squash(body.text)
        given = [(e[:MAX_LEN * 2], (p if p and _squash(p) in doc else "")[:MAX_LEN * 2])
                 for e, p, *_ in [(x + ["", ""])[:2] for x in body.pairs] if e.strip() and _squash(e) in doc][:MAX_SENT]
    t, found = _make(db, user, body.title, body.text, "pdf" if body.kind == "pdf" else "colado", given=given)
    if body.collection_id:
        _put_in(db, user, t, body.collection_id)
    db.commit()
    return dict(text=_text_out(db, t), found=found)


def _page_text(p) -> str:
    """Modo "layout" mantém as quebras de linha (precisa delas para achar os pares inglês/português).
    Alguns PDFs guardam a página inteira dentro de um "form XObject", que o modo layout não abre:
    aí lê cada um deles como se fosse uma página. Se ainda assim vier vazio, usa a leitura simples."""
    try:
        t = p.extract_text(extraction_mode="layout") or ""
        if t.strip():
            return t
        t = _xobject_text(p)
        if t.strip():
            return t
    except Exception:
        pass
    return p.extract_text() or ""


def _xobject_text(p) -> str:
    from pypdf import PageObject
    from pypdf.generic import NameObject, StreamObject

    out = []
    xo = (p.get("/Resources") or {}).get("/XObject") or {}
    for v in xo.values():
        x = v.get_object()
        if x.get("/Subtype") != "/Form":
            continue
        tmp = PageObject.create_blank_page(width=float(p.mediabox.width), height=float(p.mediabox.height))
        s = StreamObject()
        s.set_data(x.get_data())
        tmp[NameObject("/Contents")] = s
        tmp[NameObject("/Resources")] = x.get("/Resources") or p.get("/Resources")
        out.append(tmp.extract_text(extraction_mode="layout") or "")
    return "\n".join(out)


@router.post("/parse-pdf")
async def parse_pdf(file: UploadFile = File(...), user: User = Depends(current_user)):
    """Lê o PDF e mostra o que vai entrar (quantas frases, se veio tradução) antes de adicionar."""
    data = await file.read()
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(413, "Arquivo grande demais (máximo 25 MB).")
    name = file.filename or "texto.pdf"
    if not name.lower().endswith(".pdf"):
        raise HTTPException(400, "Use um arquivo PDF.")
    try:
        reader = PdfReader(io.BytesIO(data))
        pages = len(reader.pages)
        text = "\n\n".join(_page_text(p) for p in reader.pages).replace("\x00", "")
    except Exception:
        raise HTTPException(400, "Não consegui ler esse PDF.")
    pairs = parse(text)
    if not pairs:
        raise HTTPException(400, "Não achei texto nesse PDF. PDFs só com imagem ainda não são lidos.")
    title = doc_title(text) or re.sub(r"[_]+", " ", name.rsplit(".", 1)[0]).strip()
    return dict(title=title[:255], text=text, pages=pages, file=name, **summary_of(pairs, text))


@router.post("/organize")
def organize_route(body: OrgIn, user: User = Depends(current_user)):
    """A IA só junta o inglês com a tradução que já está no documento (1 chamada). Não traduz."""
    try:
        pairs = organize(body.text)
    except ai.AIError as e:
        raise ai_http(e)
    d = summary_of(pairs, body.text)
    d["pairs"] = [[e, p] for e, p in pairs]
    return d


@router.get("/sources")
def sources(db: Session = Depends(get_db), user: User = Depends(current_user)):
    used = set(db.scalars(select(EnText.source_id).where(EnText.user_id == user.id, EnText.source_id.isnot(None))).all())
    out = []
    for m in db.scalars(select(Materia).where(Materia.user_id == user.id).order_by(Materia.name)).all():
        srcs = db.scalars(select(Source).where(Source.materia_id == m.id).order_by(Source.id)).all()
        if srcs:
            out.append(dict(materia=m.name, sources=[dict(id=s.id, title=s.title, used=s.id in used, english=_is_en(s.text)) for s in srcs]))
    return out


def _is_en(text: str) -> bool:
    sample = (text or "")[:3000]
    ws = re.findall(r"[a-zA-Z']+", sample.lower())
    return bool(ws) and sum(1 for w in ws if w in EN_W) / len(ws) > 0.12


@router.post("/texts/from-sources")
def from_sources(body: FromSources, db: Session = Depends(get_db), user: User = Depends(current_user)):
    used = set(db.scalars(select(EnText.source_id).where(EnText.user_id == user.id, EnText.source_id.isnot(None))).all())
    made = []
    for sid in body.ids[:50]:
        s = db.get(Source, sid)
        if not s or s.user_id != user.id or sid in used:
            continue
        t, _ = _make(db, user, s.title, s.text, "fonte", s.id)
        if body.collection_id:
            _put_in(db, user, t, body.collection_id)
        made.append(t)
    if not made:
        raise HTTPException(400, "Escolha pelo menos uma fonte que ainda não está no Inglês.")
    db.commit()
    return [_text_out(db, t) for t in made]


@router.get("/texts/{tid}")
def text_detail(tid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = _own_text(db, user, tid)
    t.opened_at = datetime.now(timezone.utc)
    db.commit()
    rows = db.scalars(select(EnSentence).where(EnSentence.text_id == t.id).order_by(EnSentence.idx)).all()
    return dict(text=_text_out(db, t), sentences=[_sent_out(s) for s in rows])


@router.patch("/texts/{tid}")
def text_patch(tid: int, body: TextPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = _own_text(db, user, tid)
    if body.title is not None and body.title.strip():
        t.title = body.title.strip()[:255]
    if body.pos is not None:
        n = db.scalar(select(func.count()).select_from(EnSentence).where(EnSentence.text_id == t.id)) or 0
        t.pos = max(0, min(body.pos, n - 1))
        t.seen = max(t.seen, t.pos)
    if body.collection_id is not None:
        if body.collection_id:
            _put_in(db, user, t, body.collection_id)
        else:
            t.collection_id, t.ord = None, 0
    db.commit()
    return _text_out(db, t)


@router.delete("/texts/{tid}", status_code=204)
def text_delete(tid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = _own_text(db, user, tid)
    auds = {a for (a,) in db.execute(select(EnSentence.aud).where(EnSentence.text_id == t.id, EnSentence.aud != ""))} | _snap_auds(t)
    db.query(EnSentCard).filter(EnSentCard.text_id == t.id).delete()
    db.query(EnMark).filter(EnMark.text_id == t.id).delete()
    db.query(EnSentence).filter(EnSentence.text_id == t.id).delete()
    for a in db.scalars(select(EnAudio).where(EnAudio.text_id == t.id)).all():
        a.text_id = None  # o áudio da lição continua, só sem texto ligado
    db.delete(t)
    db.commit()
    media_mod.drop_unused(db, auds)


class TrIn(BaseModel):
    idx: int = 0


@router.post("/texts/{tid}/translate")
def translate(tid: int, body: TrIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Traduz o bloco de 20 frases onde está a frase pedida (só as que ainda não têm tradução)."""
    t = _own_text(db, user, tid)
    start = max(0, body.idx) // BLOCK * BLOCK
    rows = db.scalars(select(EnSentence).where(EnSentence.text_id == t.id, EnSentence.idx >= start, EnSentence.idx < start + BLOCK).order_by(EnSentence.idx)).all()
    todo = [s for s in rows if not s.pt]
    if todo:
        try:
            out = _translate([s.en for s in todo])
        except ai.AIError as e:
            raise ai_http(e)
        for s, pt in zip(todo, out):
            s.pt, s.pt_src = pt, "ia"
        db.commit()
    return [_sent_out(s) for s in rows]


def _words(s: EnSentence) -> dict:
    try:
        d = json.loads(s.words_json or "{}")
        return d if isinstance(d, dict) else {}
    except ValueError:
        return {}


def _dict_get(db: Session, user: User, keys: set[str]) -> dict[str, EnDict]:
    if not keys:
        return {}
    out, gone = {}, False
    for d in db.scalars(select(EnDict).where(EnDict.user_id == user.id, EnDict.key.in_(list(keys)))).all():
        if _bad({"word": d.word}):
            db.delete(d)  # guardada com os campos trocados: busca de novo
            gone = True
        else:
            out[d.key] = d
    if gone:
        db.flush()  # apaga antes de guardar a nova (senão bate na regra de uma palavra por pessoa)
    return out


def _dict_put(db: Session, user: User, k: str, e: dict, have: dict[str, EnDict]) -> None:
    """Guarda a palavra no dicionário da pessoa (o primeiro significado fica; completa pronúncia e classe se faltarem)."""
    d = have.get(k)
    if d is None:
        try:
            with db.begin_nested():  # outra busca pode ter guardado a mesma palavra ao mesmo tempo
                d = EnDict(user_id=user.id, key=k[:80], word=(e.get("word") or k)[:80], ipa=(e.get("ipa") or "")[:60], pos=(e.get("pos") or "")[:30], meaning=(e.get("meaning") or "")[:120])
                db.add(d)
        except IntegrityError:
            d = db.scalar(select(EnDict).where(EnDict.user_id == user.id, EnDict.key == k[:80]))
        if d is not None:
            have[k] = d
        return
    if e.get("context"):  # explicação completa: completa o que faltava (uma palavra básica guardada só com a tradução ganha o resto)
        if not d.pos:
            d.meaning = (e.get("meaning") or d.meaning)[:120]
            d.word = (e.get("word") or d.word or k)[:80]
        d.ipa = d.ipa or (e.get("ipa") or "")[:60]
        d.pos = d.pos or (e.get("pos") or "")[:30]


PREP_V = 2  # versão do preparo (a 1 lia as palavras pela posição e às vezes trocava os campos)
_IPA = re.compile(r"^/.*/$")


def _pw(w) -> dict | None:
    """Uma palavra da resposta do preparo, como objeto. Aceita também lista, corrigindo quando a IA pulou a forma de dicionário."""
    if isinstance(w, dict):
        g = lambda *ks: next((ai._s(w.get(k)) for k in ks if w.get(k)), "")
        return {"p": g("p", "palavra"), "d": g("d"), "i": g("i", "ipa"), "c": g("c", "pos"), "t": g("t", "meaning"), "x": g("x", "context")}
    if isinstance(w, list) and len(w) >= 2:
        v = [ai._s(x) for x in w]
        if len(v) > 1 and _IPA.match(v[1]):
            v = [v[0], v[0]] + v[1:]
        v = (v + [""] * 6)[:6]
        return {"p": v[0], "d": v[1], "i": v[2], "c": v[3], "t": v[4], "x": v[5]}
    return None


def _bad(e: dict) -> bool:
    """Entrada com campos trocados (a palavra virou a pronúncia)."""
    return bool(_IPA.match((e.get("word") or "").strip()))


def _prep_ai(rows: list[EnSentence], known: list[str]) -> list[dict]:
    need_pt = any(not r.pt for r in rows)
    if settings.ai_provider == "mock":
        out = []
        for r in rows:
            ws = []
            for tok in r.en.split():
                k = _wkey(tok)
                if not k:
                    continue
                if len(k) <= 3 or k in known:
                    ws.append({"p": tok, "t": "(" + k + ")"})
                else:
                    ws.append({"p": tok, "d": k, "i": "", "c": "PALAVRA", "t": "(significado de " + k + ")", "x": "Exemplo de teste."})
            out.append({"n": len(out) + 1, "pt": "(tradução) " + r.en, "w": ws})
        return out
    lines = []
    for i, r in enumerate(rows):
        lines.append(f"{i + 1}. {r.en}" + (f"\n   (tradução: {r.pt})" if r.pt else "\n   (sem tradução: traduza)"))
    extra = 'Nas frases "sem tradução", traduza a frase inteira para o português do Brasil, de forma natural, no campo "pt" (nas outras, "pt": "").' if need_pt else ""
    data = ai._gemini(fast=True, prompt=PREP % (", ".join(known[:150]) or "(nenhuma)", extra, '"pt": "", ' if need_pt else "", len(rows), "\n".join(lines)))
    items = data.get("s") if isinstance(data, dict) else None
    if not isinstance(items, list):
        raise ai.AIError("A IA devolveu as palavras fora do formato. Tente de novo.", "ilegivel")
    return items


@router.post("/texts/{tid}/prepare")
def prepare(tid: int, body: TrIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Prepara as palavras do trecho de 10 frases onde está a frase pedida (1 chamada): significado de cada palavra no
    sentido da frase, guardado na frase e no dicionário da pessoa. Traduz junto as frases que ainda não têm tradução."""
    t = _own_text(db, user, tid)
    start = max(0, body.idx) // WBLOCK * WBLOCK
    rows = db.scalars(select(EnSentence).where(EnSentence.text_id == t.id, EnSentence.idx >= start, EnSentence.idx < start + WBLOCK).order_by(EnSentence.idx)).all()
    todo = [r for r in rows if _words(r).get("__prep") != PREP_V]
    if todo:
        keys = {_wkey(tok) for r in todo for tok in r.en.split()} - {""}
        have = _dict_get(db, user, keys)
        try:
            items = _prep_ai(todo, sorted(have))
        except ai.AIError as e:
            raise ai_http(e)
        got = 0
        for i, r in enumerate(todo):
            it = next((x for x in items if isinstance(x, dict) and x.get("n") == i + 1), None)
            if it is None and i < len(items) and isinstance(items[i], dict):
                it = items[i]
            if not it:
                continue
            mine = {_wkey(tok) for tok in r.en.split()} - {""}
            cache = _words(r)
            for w in it.get("w") or []:
                w = _pw(w)
                if not w:
                    continue
                k = _wkey(w["p"]) if _wkey(w["p"]) in mine else _wkey(w["d"])
                if k not in mine or not w["t"]:
                    continue
                if cache.get(k, {}).get("context") and not _bad(cache[k]):
                    continue  # já tem uma explicação completa desta frase
                if w["c"] or w["x"]:
                    e = {"word": (w["d"] or w["p"] or k)[:80], "ipa": w["i"][:60], "pos": w["c"].upper()[:30], "meaning": w["t"][:120], "context": w["x"][:240]}
                    _dict_put(db, user, k, e, have)
                else:
                    d = have.get(k)
                    e = {"word": (d.word if d else "") or k, "ipa": d.ipa if d else "", "pos": d.pos if d else "", "meaning": w["t"][:120], "context": "", "dict": bool(d)}
                    if not d:
                        _dict_put(db, user, k, e, have)
                cache[k] = e
                got += 1
            pt = ai._s(it.get("pt"))
            if not r.pt and pt:
                r.pt, r.pt_src = pt[:MAX_LEN * 2], "ia"
            cache["__prep"] = PREP_V
            r.words_json = json.dumps(cache, ensure_ascii=False)
        if not got:
            db.rollback()
            raise ai_http(ai.AIError("A IA não explicou as palavras deste trecho. Tente de novo.", "ilegivel"))
        db.commit()
    return [_sent_out(r) for r in rows]


class SentPatch(BaseModel):
    en: str | None = Field(None, max_length=2000)
    pt: str | None = Field(None, max_length=2000)
    aud: str | None = Field(None, max_length=32)  # "" tira o áudio


@router.patch("/sentences/{sid}")
def sentence_edit(sid: int, body: SentPatch, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Corrige o inglês, a tradução e/ou o áudio da frase."""
    s, _ = _own_sentence(db, user, sid)
    review_guard.edited(s, request)
    old_aud = s.aud
    if body.en is not None:
        en = re.sub(r"\s+", " ", body.en).strip()
        if not en:
            raise HTTPException(422, "A frase em inglês não pode ficar vazia.")
        if en != s.en:
            s.en, s.words_json, s.map_json = en, "{}", "{}"  # as palavras mudaram: o mapeamento não vale mais
    if body.pt is not None:
        pt = re.sub(r"\s+", " ", body.pt).strip()
        if pt != s.pt:
            s.pt, s.pt_src = pt, ("voce" if pt else "")
            m = _map(s)
            if m.get("terms"):
                m["terms"] = []
                s.map_json = json.dumps(m)
    if body.aud is not None:
        s.aud = media_mod.check(db, user, {"aud_f": body.aud}).get("aud_f", "") if body.aud else ""
        if s.aud != old_aud:
            m = _map(s)
            if m.get("times"):
                m["times"] = []  # as marcas de tempo eram do áudio anterior
                s.map_json = json.dumps(m)
    db.commit()
    if old_aud and old_aud != s.aud:
        media_mod.drop_unused(db, {old_aud})
    return _sent_out(s)


class MapIn(BaseModel):
    terms: list[dict] = []
    times: list[float | None] = []


def _clean_terms(raw: list, ne: int, np_: int) -> list[dict]:
    out, used_e, used_p = [], set(), set()
    for t in raw[:60]:
        if not isinstance(t, dict):
            continue
        e = sorted({i for i in t.get("e", []) if isinstance(i, int) and 0 <= i < ne} - used_e)
        p = sorted({i for i in t.get("p", []) if isinstance(i, int) and 0 <= i < np_} - used_p)
        if e and p:
            out.append({"e": e, "p": p})
            used_e |= set(e)
            used_p |= set(p)
    return out


@router.put("/sentences/{sid}/map")
def sentence_map(sid: int, body: MapIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Guarda o mapeamento: termos inglês ↔ português e o tempo de cada palavra no áudio da frase."""
    s, _ = _own_sentence(db, user, sid)
    ne, np_ = len(s.en.split()), len(s.pt.split())
    terms = _clean_terms(body.terms, ne, np_)
    times: list = []
    if s.aud and body.times:
        times = [round(float(x), 2) if isinstance(x, (int, float)) and 0 <= x < 7200 else None for x in body.times[:ne]]
        times += [None] * (ne - len(times))
        if not any(x is not None for x in times):
            times = []
    s.map_json = json.dumps({"terms": terms, "times": times})
    db.commit()
    return _sent_out(s)


SUGGEST = """Ligue os termos da frase em inglês aos termos correspondentes da tradução em português.
As palavras estão numeradas a partir de 0. Um termo pode ter uma ou várias palavras (expressões, verbos com preposição etc.).
Não ligue palavras que não têm correspondente. Cada palavra entra em no máximo um termo.
Responda APENAS com JSON: {"terms": [{"e": [números das palavras em inglês], "p": [números das palavras em português]}]}

INGLÊS: %s
PORTUGUÊS: %s"""


@router.post("/sentences/{sid}/suggest-map")
def sentence_suggest(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """A IA sugere os termos (1 chamada). Não salva: a pessoa confere e salva."""
    s, _ = _own_sentence(db, user, sid)
    ew, pw = s.en.split(), s.pt.split()
    if not pw:
        raise HTTPException(400, "A frase precisa ter tradução para ligar os termos.")
    if settings.ai_provider == "mock":
        n = min(len(ew), len(pw))
        raw = [{"e": [i], "p": [i]} for i in range(0, n, 2)]
    else:
        try:
            data = ai._gemini(SUGGEST % (" ".join(f"{i}:{w}" for i, w in enumerate(ew)), " ".join(f"{i}:{w}" for i, w in enumerate(pw))))
        except ai.AIError as e:
            raise ai_http(e)
        raw = data.get("terms") if isinstance(data, dict) else None
        if not isinstance(raw, list):
            raise ai_http(ai.AIError("A IA devolveu os termos fora do formato. Tente de novo.", "ilegivel"))
    return {"terms": _clean_terms(raw, len(ew), len(pw))}


def clean_times(raw, n: int, dur: float | None = None) -> list:
    """Marcas do áudio: n números crescentes (ou null), dentro do áudio."""
    out: list = []
    last = -1.0
    for k in range(n):
        v = raw[k] if isinstance(raw, list) and k < len(raw) else None
        try:
            v = None if v is None else round(float(v), 2)
        except (TypeError, ValueError):
            v = None
        if v is not None and (v < 0 or v <= last or (dur and v > dur + 0.5)):
            v = None
        if v is not None:
            last = v
        out.append(v)
    return out


@router.post("/sentences/{sid}/align-ai")
def sentence_align_ai(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """A IA ouve o áudio da frase e marca onde cada palavra começa (1 chamada). Não salva: a pessoa confere e salva."""
    from .models import Media
    s, _ = _own_sentence(db, user, sid)
    m = db.get(Media, s.aud) if s.aud else None
    audio = media_mod.storage.store.get(media_mod.key(m)) if m else None
    if not audio:
        raise HTTPException(400, "A frase não tem áudio seu para marcar.")
    ew = s.en.split()
    if settings.ai_provider == "mock":
        raw = [round(0.1 + k * 0.3, 2) for k in range(len(ew))]
    else:
        try:
            raw = ai.align_audio(audio, media_mod.TYPES[m.ext][1], ew)
        except ai.AIError as e:
            raise ai_http(e)
    times = clean_times(raw, len(ew))
    if not any(t is not None for t in times):
        raise ai_http(ai.AIError("A IA não conseguiu achar as palavras neste áudio.", "ilegivel"))
    return {"times": times}


def _snap_auds(t: EnText) -> set[str]:
    try:
        return {r.get("aud") for r in json.loads(t.undo_json or "{}").get("rows", []) if r.get("aud")}
    except (ValueError, AttributeError):
        return set()


def _keep_undo(db: Session, t: EnText) -> set[str]:
    """Guarda as frases como estão agora, para o Desfazer. Devolve os áudios do Desfazer anterior (podem ficar sem uso)."""
    old = _snap_auds(t)
    rows = _rows(db, t)
    t.undo_json = json.dumps({"rows": [dict(en=r.en, pt=r.pt, pt_src=r.pt_src, words_json=r.words_json, aud=r.aud, map_json=r.map_json, par=bool(r.par)) for r in rows]}, ensure_ascii=False)
    return old


@router.post("/texts/{tid}/undo")
def text_undo(tid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Desfaz o último juntar, dividir ou apagar frase deste texto."""
    t = _own_text(db, user, tid)
    try:
        rows = json.loads(t.undo_json or "{}").get("rows") or []
    except ValueError:
        rows = []
    if not rows:
        raise HTTPException(400, "Não tem nada para desfazer.")
    now_auds = {r.aud for r in _rows(db, t) if r.aud}
    db.query(EnSentence).filter(EnSentence.text_id == t.id).delete()
    for i, r in enumerate(rows):
        db.add(EnSentence(text_id=t.id, idx=i, en=r.get("en", ""), pt=r.get("pt", ""), pt_src=r.get("pt_src", ""), words_json=r.get("words_json") or "{}",
                          aud=r.get("aud", ""), map_json=r.get("map_json") or "{}", par=bool(r.get("par"))))
    t.undo_json = ""
    db.flush()
    out = _reindex(db, t)
    db.commit()
    media_mod.drop_unused(db, now_auds)
    return dict(text=_text_out(db, t), sentences=[_sent_out(r) for r in out])


@router.post("/sentences/{sid}/merge")
def sentence_merge(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Junta a frase com a próxima (inglês com inglês, tradução com tradução). Fica o áudio da primeira."""
    s, t = _own_sentence(db, user, sid)
    nxt = db.scalar(select(EnSentence).where(EnSentence.text_id == t.id, EnSentence.idx == s.idx + 1))
    if not nxt:
        raise HTTPException(400, "Esta é a última frase: não tem próxima para juntar.")
    stale = _keep_undo(db, t)
    s.en = (s.en + " " + nxt.en).strip()
    s.pt = (s.pt + " " + nxt.pt).strip() if (s.pt or nxt.pt) else ""
    s.pt_src = "voce" if s.pt else ""
    both = _words(s).get("__prep") == PREP_V and _words(nxt).get("__prep") == PREP_V
    merged = {**_words(nxt), **_words(s)}
    merged.pop("__prep", None)
    if both:
        merged["__prep"] = PREP_V
    s.words_json = json.dumps(merged, ensure_ascii=False)
    s.map_json = "{}"
    if not s.aud and nxt.aud:
        s.aud = nxt.aud
    db.delete(nxt)
    db.flush()
    rows = _reindex(db, t)
    db.commit()
    media_mod.drop_unused(db, stale)
    return dict(text=_text_out(db, t), sentences=[_sent_out(r) for r in rows])


class SplitIn(BaseModel):
    en_at: int = Field(ge=1)          # quantas palavras ficam na primeira parte (inglês)
    pt_at: int | None = Field(None, ge=1)


@router.post("/sentences/{sid}/split")
def sentence_split(sid: int, body: SplitIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Divide a frase em duas. O áudio da frase sai (ele era da frase inteira)."""
    s, t = _own_sentence(db, user, sid)
    ew, pw = s.en.split(), s.pt.split()
    if body.en_at >= len(ew):
        raise HTTPException(422, "Escolha um ponto no meio da frase em inglês.")
    if pw and (body.pt_at is None or body.pt_at >= len(pw)):
        raise HTTPException(422, "Escolha também o ponto no meio da tradução.")
    stale = _keep_undo(db, t)
    for r in db.scalars(select(EnSentence).where(EnSentence.text_id == t.id, EnSentence.idx > s.idx)).all():
        r.idx += 1
    second = EnSentence(text_id=t.id, idx=s.idx + 1, en=" ".join(ew[body.en_at:]), pt=" ".join(pw[body.pt_at:]) if pw else "",
                        pt_src=s.pt_src if pw else "")
    s.en = " ".join(ew[:body.en_at])
    if pw:
        s.pt = " ".join(pw[:body.pt_at])
    old_aud, s.aud = s.aud, ""
    s.words_json, s.map_json = "{}", "{}"
    db.add(second)
    db.flush()
    rows = _reindex(db, t)
    db.commit()
    media_mod.drop_unused(db, stale | ({old_aud} if old_aud else set()))
    return dict(text=_text_out(db, t), sentences=[_sent_out(r) for r in rows])


class InsertIn(BaseModel):
    at: int = Field(ge=0)             # posição da frase nova (0 = antes da primeira)
    en: str = Field(max_length=2000)
    pt: str = Field("", max_length=2000)


@router.post("/texts/{tid}/sentences")
def sentence_insert(tid: int, body: InsertIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Põe uma frase nova no texto (uma que o PDF pulou, por exemplo). Dá para desfazer."""
    t = _own_text(db, user, tid)
    en = re.sub(r"\s+", " ", body.en).strip()
    pt = re.sub(r"\s+", " ", body.pt).strip()
    if not en:
        raise HTTPException(422, "Escreva a frase em inglês.")
    rows = _rows(db, t)
    at = min(body.at, len(rows))
    stale = _keep_undo(db, t)
    for r in rows[at:]:
        r.idx += 1
    first = at == 0 and rows
    db.add(EnSentence(text_id=t.id, idx=at, en=en, pt=pt, pt_src="voce" if pt else "", words_json="{}", aud="", map_json="{}",
                      par=bool(rows[0].par) if first else False))
    if first:
        rows[0].par = False
    db.flush()
    out = _reindex(db, t)
    db.commit()
    media_mod.drop_unused(db, stale)
    return dict(text=_text_out(db, t), sentences=[_sent_out(r) for r in out])


@router.delete("/sentences/{sid}")
def sentence_delete(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s, t = _own_sentence(db, user, sid)
    if db.scalar(select(func.count()).select_from(EnSentence).where(EnSentence.text_id == t.id)) <= 1:
        raise HTTPException(400, "O texto precisa ter pelo menos uma frase. Para tirar tudo, tire o texto do Inglês.")
    stale = _keep_undo(db, t)
    old_aud = s.aud
    if s.par:
        nxt = db.scalar(select(EnSentence).where(EnSentence.text_id == t.id, EnSentence.idx == s.idx + 1))
        if nxt:
            nxt.par = True
    db.delete(s)
    db.flush()
    rows = _reindex(db, t)
    db.commit()
    media_mod.drop_unused(db, stale | ({old_aud} if old_aud else set()))
    return dict(text=_text_out(db, t), sentences=[_sent_out(r) for r in rows])


@router.post("/sentences/{sid}/retranslate")
def sentence_retranslate(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s, t = _own_sentence(db, user, sid)
    try:
        s.pt = _translate([s.en])[0]
    except ai.AIError as e:
        raise ai_http(e)
    s.pt_src = "ia"
    db.commit()
    return _sent_out(s)


class WordIn(BaseModel):
    word: str = Field(min_length=1, max_length=200)
    peek: bool = False  # só o que já está salvo (na frase ou no dicionário), sem chamar a IA


def _wkey(w: str) -> str:
    return re.sub(r"[^a-z'\- ]", "", w.lower()).strip()


@router.post("/sentences/{sid}/word")
def word_lookup(sid: int, body: WordIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Significado da palavra: o que já está nesta frase, senão o do dicionário da pessoa (sem IA), senão 1 chamada."""
    s, _ = _own_sentence(db, user, sid)
    k = _wkey(body.word)
    if not k:
        raise HTTPException(400, "Escolha uma palavra.")
    cache = _words(s)
    if k not in cache or _bad(cache[k]):
        have = _dict_get(db, user, {k})
        d = have.get(k)
        if d:
            cache[k] = {"word": d.word or k, "ipa": d.ipa, "pos": d.pos, "meaning": d.meaning, "context": "", "dict": True}
        elif body.peek:
            return {"found": False}
        else:
            try:
                cache[k] = _lookup(k, s.en)
            except ai.AIError as e:
                raise ai_http(e)
            _dict_put(db, user, k, cache[k], have)
        s.words_json = json.dumps(cache, ensure_ascii=False)
        db.commit()
    return _word_out(db, user, cache[k], k)


PHRASE = """Traduza para o português do Brasil o trecho em inglês "%s", que aparece NESTA frase:
"%s"
Responda APENAS com JSON: {"pt": "tradução natural do trecho, como ele é usado nesta frase"}"""
PHRASE_PT = """A frase em inglês abaixo já tem uma tradução para o português.
Frase: "%s"
Tradução: "%s"
Diga qual pedaço da TRADUÇÃO corresponde ao trecho em inglês "%s". Use as mesmas palavras da tradução, sem inventar outra.
Se o trecho não tiver um pedaço claro na tradução, traduza o trecho de forma natural, como ele é usado nesta frase.
Responda APENAS com JSON: {"pt": "o pedaço da tradução que corresponde ao trecho"}"""
PHRASE_MAX = 12


def _phrase_tr(text: str, sentence: str, pt_sentence: str = "") -> str:
    """Com a tradução da frase já guardada, a IA só recorta o pedaço certo dela (mesmas palavras); sem ela, traduz o trecho."""
    if settings.ai_provider == "mock":
        return "(tradução de " + text + ")"
    prompt = PHRASE_PT % (sentence, pt_sentence, text) if pt_sentence.strip() else PHRASE % (text, sentence)
    d = ai._gemini(prompt, fast=True)
    pt = ai._s(d.get("pt")) if isinstance(d, dict) else ""
    if not pt:
        raise ai.AIError("A IA não traduziu o trecho. Tente de novo.", "ilegivel")
    return pt[:300]


class PhraseIn(BaseModel):
    text: str = Field(min_length=1, max_length=200)
    peek: bool = False


@router.post("/sentences/{sid}/phrase")
def phrase_lookup(sid: int, body: PhraseIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Tradução de um trecho de uma frase (2 a 12 palavras). Fica guardada na própria frase: a segunda vez não chama a IA."""
    s, _ = _own_sentence(db, user, sid)
    k = re.sub(r"\s+", " ", _wkey(body.text)).strip()
    n = len(k.split())
    if n < 2:
        raise HTTPException(400, "Escolha um trecho com duas palavras ou mais.")
    if n > PHRASE_MAX:
        raise HTTPException(422, "Escolha um trecho menor (até %d palavras) ou a frase inteira." % PHRASE_MAX)
    cache = _words(s)
    key = "ph:" + k[:150]
    text = re.sub(r"\s+", " ", body.text).strip()
    if isinstance(cache.get(key), dict) and cache[key].get("pt"):
        return dict(pt=cache[key]["pt"], cached=True, text=text)
    if body.peek:
        return dict(found=False)
    try:
        pt = _phrase_tr(text, s.en, s.pt or "")
    except ai.AIError as e:
        raise ai_http(e)
    cache[key] = {"pt": pt, "text": text}
    s.words_json = json.dumps(cache, ensure_ascii=False)
    db.commit()
    return dict(pt=pt, cached=False, text=text)


@router.post("/sentences/{sid}/explain")
def word_explain(sid: int, body: WordIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Explicar nesta frase: 1 chamada com o sentido da palavra neste trecho. Fica guardado na frase."""
    s, _ = _own_sentence(db, user, sid)
    k = _wkey(body.word)
    if not k:
        raise HTTPException(400, "Escolha uma palavra.")
    try:
        e = _lookup(k, s.en)
    except ai.AIError as ex:
        raise ai_http(ex)
    cache = _words(s)
    cache[k] = e
    have = _dict_get(db, user, {k})
    _dict_put(db, user, k, e, have)
    s.words_json = json.dumps(cache, ensure_ascii=False)
    db.commit()
    return _word_out(db, user, e, k)


def _word_out(db: Session, user: User, e: dict, k: str) -> dict:
    d = {"word": e.get("word") or k, "ipa": e.get("ipa", ""), "pos": e.get("pos", ""), "meaning": e.get("meaning", ""),
         "context": e.get("context", ""), "dict": bool(e.get("dict"))}
    d["saved"] = _find_word(db, user, d["word"]) is not None
    d["found"] = True
    return d


def _find_word(db: Session, user: User, word: str) -> Flashcard | None:
    w = word.strip().lower()
    return db.scalar(select(Flashcard).where(Flashcard.user_id == user.id, Flashcard.deck == "en", func.lower(Flashcard.front) == w).limit(1))


@router.post("/sentences/{sid}/save-word")
def word_save(sid: int, body: WordIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Guarda em Palavras a palavra já explicada nesta frase (vira um cartão com a frase de exemplo)."""
    s, _ = _own_sentence(db, user, sid)
    k = _wkey(body.word)
    cache = json.loads(s.words_json or "{}")
    info = cache.get(k) or cache.get("ph:" + re.sub(r"\s+", " ", k).strip())
    if not isinstance(info, dict) or not info:
        raise HTTPException(400, "Toque na palavra primeiro para ver o significado.")
    word = info.get("word") or info.get("text") or k
    old = _find_word(db, user, word)
    if old:
        return dict(card=_card_out(old, "Inglês"), existed=True)
    c = Flashcard(user_id=user.id, deck="en", origin="texto", front=word, back=info.get("meaning") or info.get("pt") or "", topic=s.en[:255])
    db.add(c)
    db.commit()
    db.refresh(c)
    return dict(card=_card_out(c, "Inglês"), existed=False)


# ---------- rotas: palavras (cartões do Inglês) ----------
@router.get("/words", response_model=list[schemas.CardOut])
def words(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.scalars(select(Flashcard).where(Flashcard.user_id == user.id, Flashcard.deck == "en").order_by(Flashcard.id.desc())).all()
    return [_card_out(c, "Inglês") for c in rows]


@router.post("/words", response_model=schemas.CardOut)
def word_create(body: schemas.CardIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    from .materias import _has, _side, _card_clean
    front, fh = _side(body.front, body.front_html)
    back, bh = _side(body.back, body.back_html)
    md = media_mod.check(db, user, body.media or {})
    if not _has(front, md, "f") or not _has(back, md, "b"):
        raise HTTPException(422, "Preencha a palavra e o significado.")
    c = Flashcard(user_id=user.id, deck="en", origin="manual", front=front, back=back, front_html=fh, back_html=bh,
                  media_json=json.dumps(md), topic=_card_clean(body.topic, 255))
    db.add(c)
    db.commit()
    db.refresh(c)
    return _card_out(c, "Inglês")


# ---------- marcas nas frases: negrito (o que você quer fixar) e expressões ----------
class EnMark(Base):
    """Marca numa frase, pelas posições das palavras do inglês (as mesmas do mapeamento).

    kind "b" = negrito (uma palavra); kind "x" = expressão (trecho de a até b, com o sentido).
    O português acompanha pelo mapeamento: não guardamos posições dele.
    """
    __tablename__ = "en_marks"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    sentence_id: Mapped[int] = mapped_column(ForeignKey("en_sentences.id", ondelete="CASCADE"), index=True)
    text_id: Mapped[int] = mapped_column(ForeignKey("en_texts.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(1))
    a: Mapped[int] = mapped_column(Integer)
    b: Mapped[int] = mapped_column(Integer)
    meaning: Mapped[str] = mapped_column(Text, default="")


def _ntok(en: str) -> int:
    return len([w for w in en.split() if w])


def _marks_of(db: Session, user_id: int, sents: list[EnSentence]) -> dict:
    """{sid: {"bold": [posições], "ex": [{a, b, text, meaning}]}}, só com marcas que ainda cabem na frase."""
    by = {s.id: s for s in sents}
    out: dict = {}
    if not by:
        return out
    for m in db.scalars(select(EnMark).where(EnMark.user_id == user_id, EnMark.sentence_id.in_(list(by))).order_by(EnMark.a)).all():
        s = by[m.sentence_id]
        toks = [w for w in s.en.split() if w]
        if m.a < 0 or m.b >= len(toks) or m.a > m.b:
            continue  # a frase foi editada e a marca não cabe mais
        d = out.setdefault(str(s.id), {"bold": [], "ex": []})
        if m.kind == "b":
            d["bold"].append(m.a)
        else:
            d["ex"].append({"a": m.a, "b": m.b, "text": _clean_span(toks[m.a:m.b + 1]), "meaning": m.meaning})
    return out


def _clean_span(toks: list[str]) -> str:
    return re.sub(r"^[^\w']+|[^\w']+$", "", " ".join(toks)).strip()


@router.get("/texts/{tid}/marks")
def text_marks(tid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = _own_text(db, user, tid)
    return _marks_of(db, user.id, _rows(db, t))


class SpanIn(BaseModel):
    a: int = Field(ge=0)
    b: int = Field(ge=0)
    meaning: str = Field("", max_length=300)


def _span_ok(s: EnSentence, body: SpanIn) -> None:
    if body.a > body.b or body.b >= _ntok(s.en):
        raise HTTPException(422, "Esse trecho não existe nesta frase.")


@router.post("/sentences/{sid}/bold")
def sentence_bold(sid: int, body: SpanIn, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Liga ou desliga o negrito no trecho: se tudo já está em negrito, tira; senão, põe em todas as palavras."""
    s, t = _own_sentence(db, user, sid)
    review_guard.edited(s, request)
    _span_ok(s, body)
    have = {m.a: m for m in db.scalars(select(EnMark).where(EnMark.sentence_id == s.id, EnMark.user_id == user.id, EnMark.kind == "b")).all()}
    span = range(body.a, body.b + 1)
    if all(k in have for k in span):
        for k in span:
            db.delete(have[k])
    else:
        for k in span:
            if k not in have:
                db.add(EnMark(user_id=user.id, sentence_id=s.id, text_id=t.id, kind="b", a=k, b=k))
    db.commit()
    return _marks_of(db, user.id, [s]).get(str(s.id), {"bold": [], "ex": []})


@router.post("/sentences/{sid}/expression")
def sentence_expression(sid: int, body: SpanIn, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Marca o trecho como expressão. O sentido vem do que já foi buscado no trecho ou, se não tiver, da IA (com a tradução da frase)."""
    s, t = _own_sentence(db, user, sid)
    review_guard.edited(s, request)
    _span_ok(s, body)
    if body.a == body.b:
        raise HTTPException(422, "Uma expressão tem pelo menos duas palavras: toque em outra palavra para pegar o trecho.")
    toks = [w for w in s.en.split() if w]
    text = _clean_span(toks[body.a:body.b + 1])
    meaning = body.meaning.strip()
    if not meaning:
        cache = _words(s)
        key = "ph:" + re.sub(r"\s+", " ", _wkey(text)).strip()[:150]
        if isinstance(cache.get(key), dict) and cache[key].get("pt"):
            meaning = cache[key]["pt"]
        else:
            try:
                meaning = _phrase_tr(text, s.en, s.pt or "")
            except ai.AIError as e:
                raise ai_http(e)
            cache[key] = {"pt": meaning, "text": text}
            s.words_json = json.dumps(cache, ensure_ascii=False)
    # uma expressão por trecho: tira as que se cruzam com este
    for m in db.scalars(select(EnMark).where(EnMark.sentence_id == s.id, EnMark.user_id == user.id, EnMark.kind == "x")).all():
        if not (m.b < body.a or m.a > body.b):
            db.delete(m)
    # Só marca na frase: NÃO cria palavra em Palavras (as Palavras só entram quando você guarda ou cria uma).
    db.add(EnMark(user_id=user.id, sentence_id=s.id, text_id=t.id, kind="x", a=body.a, b=body.b, meaning=meaning[:300]))
    db.commit()
    return _marks_of(db, user.id, [s]).get(str(s.id), {"bold": [], "ex": []})


@router.patch("/sentences/{sid}/expression")
def sentence_expression_edit(sid: int, body: SpanIn, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Corrige o sentido de uma expressão já marcada (aba Destaques do Editar texto). Se ela tiver um cartão antigo em Palavras, ele acompanha."""
    s, _ = _own_sentence(db, user, sid)
    review_guard.edited(s, request)
    m = db.scalar(select(EnMark).where(EnMark.sentence_id == s.id, EnMark.user_id == user.id, EnMark.kind == "x", EnMark.a == body.a, EnMark.b == body.b))
    if m is None:
        raise HTTPException(404, "Essa expressão não está mais marcada nesta frase.")
    meaning = body.meaning.strip()
    if not meaning:
        raise HTTPException(422, "Escreva o sentido da expressão.")
    old = m.meaning
    m.meaning = meaning[:300]
    toks = [w for w in s.en.split() if w]
    c = _find_word(db, user, _clean_span(toks[m.a:m.b + 1]))
    if c is not None and c.origin == "expressao" and (c.back or "") == (old or ""):
        c.back = m.meaning
    db.commit()
    return _marks_of(db, user.id, [s]).get(str(s.id), {"bold": [], "ex": []})


@router.delete("/sentences/{sid}/expression")
def sentence_expression_off(sid: int, a: int, b: int, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Desmarca a expressão."""
    s, _ = _own_sentence(db, user, sid)
    review_guard.edited(s, request)
    db.query(EnMark).filter(EnMark.sentence_id == s.id, EnMark.user_id == user.id, EnMark.kind == "x", EnMark.a == a, EnMark.b == b).delete()
    db.commit()
    return _marks_of(db, user.id, [s]).get(str(s.id), {"bold": [], "ex": []})


FIND_EX = """Você é professor de inglês para brasileiros. Abaixo estão frases numeradas de um texto em inglês, com a tradução quando existir.
Encontre EXPRESSÕES: trechos de 2 a 6 palavras seguidas cujo sentido não é a soma das palavras (phrasal verbs como "come up with",
idioms como "in the end", "once upon a time", colocações fixas). Não inclua palavras soltas nem combinações comuns e literais.
Responda só JSON: {"items": [{"i": número da frase, "text": "o trecho exatamente como está na frase", "pt": "sentido curto em português"}]}
No máximo 12 itens.
Frases:
%s"""


@router.post("/texts/{tid}/find-expressions")
def find_expressions(tid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """A IA sugere expressões do texto. Nada é marcado: a pessoa confirma cada uma (aí usa /expression com o sentido)."""
    t = _own_text(db, user, tid)
    rows = _rows(db, t)
    if not rows:
        return []
    marked = {(m.sentence_id, m.a, m.b) for m in db.scalars(select(EnMark).where(EnMark.text_id == t.id, EnMark.user_id == user.id, EnMark.kind == "x")).all()}
    if settings.ai_provider == "mock":
        items = [{"i": 0, "text": " ".join([w for w in rows[0].en.split() if w][:2]), "pt": "(sentido da expressão)"}]
    else:
        lst = "\n".join(f"{k}. {r.en}" + (f"  ||  {r.pt}" if r.pt else "") for k, r in enumerate(rows[:120]))
        try:
            d = ai._gemini(FIND_EX % lst)
        except ai.AIError as e:
            raise ai_http(e)
        items = d.get("items") if isinstance(d, dict) and isinstance(d.get("items"), list) else []
    out = []
    norm = lambda w: re.sub(r"[^\w']+", "", w.lower())  # noqa: E731
    for it in items[:12]:
        try:
            k = int(it.get("i"))
        except (TypeError, ValueError):
            continue
        if not (0 <= k < len(rows)):
            continue
        r = rows[k]
        toks = [w for w in r.en.split() if w]
        want = [norm(w) for w in str(it.get("text") or "").split() if norm(w)]
        if len(want) < 2:
            continue
        nt = [norm(w) for w in toks]
        a = next((j for j in range(len(nt) - len(want) + 1) if nt[j:j + len(want)] == want), -1)
        if a < 0:
            continue  # a IA inventou um trecho que não está na frase
        b = a + len(want) - 1
        if (r.id, a, b) in marked:
            continue
        out.append(dict(sid=r.id, idx=r.idx, a=a, b=b, text=_clean_span(toks[a:b + 1]), meaning=ai._s(it.get("pt"))[:300] or ""))
    return out
