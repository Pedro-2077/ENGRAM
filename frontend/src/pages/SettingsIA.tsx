import { useEffect, useRef, useState } from "react";
import { AIFail, AiCfg, Prov, api } from "../api";
import { go } from "../router";
import { Confirm, Dots, Ico, IC } from "../components";

const EXT = "M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5";
const SPIN = "M12 3a9 9 0 1 0 9 9";
const UP = "M6 15l6-6 6 6";
const DOWN = "M6 9l6 6 6-6";
const RIGHT = "M9 6l6 6-6 6";

type Err = { title: string; body: string };
export type Totals = { cards: number; questions: number; sources: number } | null;

export const INFO: Record<Prov, { n: string; art: string; Art: string; de: string; from: string; pre: string; url: string; site: string; steps: [string, string]; limit: string; us: string; where: string; sub: string; aboutKey: string }> = {
  gemini: {
    n: "Gemini", art: "o", Art: "O", de: "DO", from: "do Google", pre: "AIza", url: "https://aistudio.google.com/apikey", site: "aistudio.google.com/apikey",
    steps: ["Abra o Google AI Studio e entre com a sua conta Google.", "Clique em Criar chave de API (Create API key)."],
    limit: "Ou o limite gratuito acabou, ou este modelo não tem cota grátis na sua chave. Se foi o limite, ele costuma voltar no dia seguinte. Enquanto isso, o Engram usa o próximo provedor da ordem.",
    us: "ao Gemini, do Google", where: "no Google AI Studio", sub: "Gemini 3.5 Flash-Lite · grátis com limite por dia",
    aboutKey: "É grátis e tem um limite por dia. Quando o limite acabar, o Engram avisa e passa para o próximo provedor.",
  },
  nvidia: {
    n: "NVIDIA", art: "a", Art: "A", de: "DA", from: "da NVIDIA", pre: "nvapi-", url: "https://build.nvidia.com/settings/api-keys", site: "build.nvidia.com/settings/api-keys",
    steps: ["Abra o NVIDIA Build e entre ou crie a conta. A tela pede para aceitar os termos do Developer Program.", 'Clique em Generate API Key, dê um nome (por exemplo "Engram") e escolha a validade.'],
    limit: "O limite de 40 pedidos por minuto foi atingido. Espere um minuto. Enquanto isso, o Engram usa o próximo provedor da ordem.",
    us: "à NVIDIA, uma empresa dos EUA", where: "no NVIDIA Build", sub: "Nemotron 3 Super 120B, GPT-OSS 20B e GLM-5.3 · até 40 pedidos por minuto",
    aboutKey: "É grátis, sem cartão, e vale até 40 pedidos por minuto. A chave tem validade: quando expirar, crie outra. Ela só aparece uma vez, na hora de criar.",
  },
};

const MODEL_INFO: Record<string, string> = {
  "nvidia/nemotron-3-super-120b-a12b": "Maior e mais completo. De 8 a 16 segundos nos testes.",
  "openai/gpt-oss-20b": "Menor e mais rápido, de 6 a 12 segundos. Erra mais em textos difíceis.",
  "z-ai/glm-5.3": "Mais lento e instável, de 9 a 41 segundos. Só como último recurso.",
};

export function explain(e: unknown, p: Prov): Err {
  const I = INFO[p];
  if (e instanceof AIFail) {
    if (e.kind === "chave") return { title: `${I.Art} ${I.n} recusou esta chave`, body: `Confira se a chave foi copiada inteira, sem espaços no começo ou no fim. Se ela foi apagada ou expirou ${I.where}, crie outra.` };
    if (e.kind === "modelo") return { title: "Este modelo não está disponível para a sua conta", body: p === "gemini" ? "O Google parou de liberar os modelos 2.5 para contas novas. Escolha outro em Avançado → Modelo (o Gemini 3.5 Flash-Lite é o recomendado) e teste de novo." : e.message };
    if (e.kind === "conexao" && /respondeu com erro/.test(e.message)) return { title: `${I.Art} ${I.n} respondeu com um erro`, body: e.message + `\nIsso veio ${I.from}, não do Engram.` };
    if (e.kind === "conexao" && /não respondeu em|Timeout/.test(e.message)) return { title: `${I.Art} ${I.n} demorou demais para responder`, body: "Pode ser alta demanda agora. Tente de novo daqui a pouco. Isso não é problema da sua chave." };
    if (e.kind === "conexao") return { title: `Não deu para falar com ${I.art} ${I.n}`, body: `${I.Art} ${I.n} não respondeu: sem internet, ou o serviço ${I.from} está fora do ar agora. Isso não é problema da sua chave.` };
    return { title: `${I.Art} ${I.n} respondeu de um jeito inesperado`, body: e.message };
  }
  return { title: "O Engram não conseguiu falar com o servidor", body: (e as Error).message };
}

export function when(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const hm = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const same = d.toDateString() === new Date().toDateString();
  return same ? "hoje às " + hm : d.toLocaleDateString("pt-BR") + " às " + hm;
}

function Spin() { return <span className="spin"><Ico d={SPIN} s={16} /></span>; }

const A = (p: Prov) => INFO[p];

/** Passo a passo para criar a chave grátis (usado na tela e no diálogo). */
function HowTo({ prov, where }: { prov: Prov; where: string }) {
  const I = INFO[prov];
  return (
    <div className="ia-how">
      <div className="ia-hws"><span className="ia-hsn mono">1</span><span>{I.steps[0]} <a className="lkb" style={{ padding: "0 0 0 4px", display: "inline-flex" }} href={I.url} target="_blank" rel="noreferrer">{I.site} <Ico d={EXT} s={14} /></a></span></div>
      <div className="ia-hws"><span className="ia-hsn mono">2</span><span>{I.steps[1]}</span></div>
      <div className="ia-hws"><span className="ia-hsn mono">3</span><span>Copie a chave, que começa com <strong style={{ fontFamily: "var(--fm)" }}>{I.pre}</strong>, e cole {where}.</span></div>
      <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{I.aboutKey}</p>
    </div>
  );
}

/** Diálogo para colar, trocar e testar a chave de um provedor. */
function KeyDialog({ prov, cfg, onCancel, onSaved }: { prov: Prov; cfg: AiCfg; onCancel: () => void; onSaved: (c: AiCfg) => void }) {
  const I = INFO[prov];
  const P = cfg.providers[prov];
  const [text, setText] = useState("");
  const [eye, setEye] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Err | null>(null);
  const [help, setHelp] = useState(false);
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => { inp.current?.focus(); }, []);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [busy, onCancel]);
  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); setErr(null);
    try { onSaved(await api.aiSaveKey(prov, text.trim())); } catch (e) { setErr(explain(e, prov)); setBusy(false); }
  };
  const paste = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { setText(t.trim()); setErr(null); } } catch { inp.current?.focus(); }
  };
  const de = I.from === "do Google" ? "do" : "da";
  return (
    <div className="overlay" onClick={() => { if (!busy) onCancel(); }}>
      <div className="dialog panel stack ia-dlg" role="dialog" aria-modal="true" aria-labelledby="ia-kt" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
          <h2 id="ia-kt">{P.has_key ? "Trocar chave" : "Chave"} {de} {I.n}</h2>
          <button className="more" aria-label="Fechar" disabled={busy} onClick={onCancel}><Ico d={IC.x} s={18} /></button>
        </div>
        <div className="ia-kfld">
          <input ref={inp} aria-label={`Chave ${de} ${I.n}`} type={eye ? "text" : "password"} value={text} placeholder={`Cole aqui (começa com ${I.pre})`} autoComplete="off" spellCheck={false}
            onChange={(e) => { setText(e.target.value); setErr(null); }} onKeyDown={(e) => { if (e.key === "Enter") save(); }} />
          <button onClick={() => setEye(!eye)}>{eye ? "Ocultar" : "Mostrar"}</button>
          <button onClick={paste}>Colar</button>
        </div>
        <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>A chave fica só neste computador, no banco do Engram, e nunca é mostrada inteira de novo.{P.has_key ? " Se o teste falhar, a chave anterior continua valendo." : ""}</p>
        {busy && <div className="row" role="status" aria-live="polite" style={{ gap: 10, flexWrap: "nowrap" }}><Spin /><span>Testando a chave {de} {I.n}... Leva alguns segundos.</span></div>}
        {err && !busy && (
          <div className="failbox" role="alert">
            <span className="mono" style={{ color: "var(--dg)" }}>{I.n.toUpperCase()} · NÃO DEU CERTO</span>
            <strong>{err.title}</strong><p style={{ whiteSpace: "pre-line" }}>{err.body}</p>
            <p className="ok" style={{ fontSize: 12.5 }}>{P.has_key ? "Nada mudou: a chave anterior continua valendo." : "Nada foi salvo."}</p>
          </div>
        )}
        <div className="stack" style={{ gap: 6 }}>
          <button className="lkb" aria-expanded={help} onClick={() => setHelp(!help)}>Como criar a chave grátis <span className="mu" style={{ fontWeight: 400 }}>(cerca de 2 minutos)</span></button>
          {help && <HowTo prov={prov} where="no campo acima" />}
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn2" disabled={busy} onClick={onCancel}>Cancelar</button>
          <button className="btn" disabled={!text.trim() || busy} onClick={save}>{busy ? <><Spin /> Testando...</> : "Salvar e testar"}</button>
        </div>
      </div>
    </div>
  );
}

export function SettingsIA() {
  const [cfg, setCfg] = useState<AiCfg | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [totals, setTotals] = useState<Totals>(null);
  const [adv, setAdv] = useState(false);
  const [info, setInfo] = useState(false);
  const [help, setHelp] = useState<Prov | "">("");
  const [dlg, setDlg] = useState<{ k: "key" | "rem"; p: Prov } | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [testing, setTesting] = useState<Prov | "">("");
  const [errs, setErrs] = useState<Partial<Record<Prov, Err>>>({});
  const [toast, setToast] = useState("");
  const [saveErr, setSaveErr] = useState("");
  const tt = useRef<number | undefined>(undefined);

  const load = async () => {
    setLoadErr("");
    try {
      const [c, s] = await Promise.all([api.aiCfg(), api.stats().catch(() => null)]);
      setCfg(c);
      if (s) setTotals({ cards: s.total_cards, questions: s.questions_total, sources: s.sources });
    } catch (e) { setLoadErr((e as Error).message); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => () => window.clearTimeout(tt.current), []);
  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setInfo(false); };
    document.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [info]);

  const flash = (t: string) => { setToast(t); window.clearTimeout(tt.current); tt.current = window.setTimeout(() => setToast(""), 3500); };

  const back = (
    <button className="ud2 more" aria-label="Voltar para Configurações" onClick={() => go("/config")}><Ico d={IC.back} s={20} /></button>
  );

  if (loadErr) return (
    <div className="rdset">
      <div className="panel stack" style={{ borderColor: "var(--dg)" }}>
        <h2>Não deu para abrir a Inteligência artificial</h2>
        <p className="mu" style={{ lineHeight: 1.55 }}>{loadErr}</p>
        <div className="row"><button className="btn" onClick={load}>Tentar de novo</button><button className="btn2" onClick={() => go("/config")}>Voltar</button></div>
      </div>
    </div>
  );
  if (!cfg) return (
    <div className="rdset" role="status" aria-live="polite">
      <div className="sk" style={{ width: 300, height: 34 }} /><div className="sk" style={{ height: 76 }} /><div className="sk" style={{ height: 76 }} />
      <p className="mu" style={{ textAlign: "center", fontSize: 13 }}>Abrindo a Inteligência artificial...</p>
    </div>
  );

  const mock = cfg.mock;
  const choose = async (c: Parameters<typeof api.aiChoice>[0]) => {
    try { setCfg(await api.aiChoice(c)); setSaveErr(""); } catch (e) { setSaveErr((e as Error).message); }
  };
  const move = (i: number, d: number) => {
    const o = cfg.order.slice(); const t = o[i]; o[i] = o[i + d]; o[i + d] = t;
    choose({ order: o });
  };
  const nv = cfg.nvidia_models;
  const moveNv = (i: number, d: number) => {
    const o = nv.map((m) => m.id); const t = o[i]; o[i] = o[i + d]; o[i + d] = t;
    choose({ nvidia_order: o });
  };
  const toggleNv = (id: string) => {
    const on: Record<string, boolean> = {};
    nv.forEach((m) => { on[m.id] = m.id === id ? !m.on : m.on; });
    if (!Object.values(on).some(Boolean)) return;
    choose({ nvidia_on: on });
  };
  const test = async (p: Prov) => {
    if (testing) return;
    setTesting(p); setErrs((e) => ({ ...e, [p]: undefined }));
    try {
      const c = await api.aiTest(p); setCfg(c);
      if (c.providers[p].status === "ok") flash(`${A(p).Art} ${A(p).n} respondeu ao teste.`);
    } catch (e) { setErrs((x) => ({ ...x, [p]: explain(e, p) })); }
    setTesting("");
  };
  const remove = async (p: Prov) => {
    setDelBusy(true);
    try { setCfg(await api.aiRemoveKey(p)); setDlg(null); setHelp(""); setErrs((e) => ({ ...e, [p]: undefined })); flash(`Chave ${A(p).from === "do Google" ? "do" : "da"} ${A(p).n} removida.`); }
    catch (e) { setErrs((x) => ({ ...x, [p]: explain(e, p) })); setDlg(null); }
    setDelBusy(false);
  };

  const active = cfg.order.filter((p) => cfg.providers[p].has_key && cfg.enabled[p]);
  const idle = cfg.order.find((p) => !active.includes(p));
  const chainTxt =
    active.length >= 2 ? `Ordem de uso: ${active.map((p) => A(p).n).join(" → ")}. Se ${A(active[0]).art} ${A(active[0]).n} falhar por limite, alta demanda ou demora (mais de 45 segundos), o Engram tenta ${A(active[1]).art} ${A(active[1]).n} sozinho. Você vê qual respondeu em cada resultado. Use as setas para mudar a ordem.`
    : active.length === 1 ? `Só ${A(active[0]).art} ${A(active[0]).n} está ativo, então não há reserva.${idle ? ` Coloque a chave ${A(idle).de === "DO" ? "do" : "da"} ${A(idle).n} para o Engram ter para onde ir quando houver limite ou alta demanda.` : ""}`
    : "Nenhum provedor ativo: os botões de IA não funcionam até você colocar uma chave.";
  const priv = active.map((p) => A(p).us);
  const privTxt = priv.length === 0 ? "Sem nenhum provedor ativo, nada é enviado."
    : priv.length === 1 ? `Quando você usa um botão de IA, o texto das fontes marcadas é enviado ${priv[0]}.`
    : `Quando você usa um botão de IA, o texto das fontes marcadas é enviado ${priv[0]} e, se ${A(active[0]).art === "o" ? "ele" : "ela"} falhar, ${priv[1]}.`;
  const firstNv = nv.find((m) => m.on)?.label || nv[0].label;
  const geminiModel = cfg.providers.gemini.models?.find((m) => m.id === cfg.providers.gemini.model);

  const badgeOf = (p: Prov): [string, string] => {
    const P = cfg.providers[p];
    return testing === p ? ["", "Testando..."] : errs[p] ? ["bad", "Falhou"] : !P.has_key ? ["", "Sem chave"] : P.status === "limite" ? ["bad", "Sem cota agora"] : P.status === "ok" ? ["ok", "Funcionando"] : ["", "Ainda não testada"];
  };
  const problems = cfg.order.filter((p) => cfg.providers[p].has_key && (errs[p] || cfg.providers[p].status === "limite") && testing !== p);
  const rem = dlg?.k === "rem" ? dlg.p : null;
  const remOthers = rem ? cfg.order.filter((p) => p !== rem && cfg.providers[p].has_key && cfg.enabled[p]) : [];

  return (
    <div className="rdset">
      <div style={{ position: "relative" }}>
        <div className="row" style={{ flexWrap: "nowrap", alignItems: "center", gap: 6 }}>
          {back}
          <h1 style={{ whiteSpace: "nowrap" }}>Inteligência artificial</h1>
          <button className="infob" aria-label="Como funciona a IA" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
        </div>
        {info && (
          <div className="pop" role="dialog" aria-label="Como funciona a IA">
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>Como funciona a IA</strong><button className="more" aria-label="Fechar" onClick={() => setInfo(false)}><Ico d={IC.x} s={16} /></button></div>
            <div className="pi"><b>Ordem de uso</b><span>{chainTxt}</span></div>
            <div className="pi"><b>Chaves grátis</b><span>Cada chave é sua e fica só neste computador. O uso grátis da NVIDIA é para teste e desenvolvimento, e as regras podem mudar: serve bem como reserva para estudar, mas não envie material confidencial.</span></div>
            <div className="pi"><b>Privacidade</b><span>{privTxt} Suas fontes, cartões e notas ficam salvos só no banco do Engram, neste computador.</span></div>
          </div>
        )}
      </div>

      {mock && <div className="failbox warn" role="status"><span className="mono" style={{ color: "var(--wn)" }}>MODO EXEMPLO LIGADO</span><p style={{ lineHeight: 1.5, fontSize: 14 }}>O app gera conteúdo de mentira e não está usando nenhum provedor agora. Desligue em Avançado.</p></div>}

      <div className="stack" style={{ gap: 8 }}>
        {cfg.order.map((p, i) => {
          const I = A(p); const P = cfg.providers[p]; const has = P.has_key; const on = has && cfg.enabled[p]; const [bc, bt] = badgeOf(p);
          const needs = has && (P.status === "limite" || !!errs[p]) && testing !== p;
          return (
            <div key={p} className="ia-pw">
              <div className={"ia-pc" + (on ? "" : " off")}>
                <span className="nb mono">{i + 1}</span>
                <div className="tx">
                  <b><span>{I.n}<small>· {i === 0 ? "Principal" : "Reserva"}</small></span><span className={"ia-bdg " + bc}>{bt}</span></b>
                  <span className="ky">{I.sub}</span>
                  <button className="lkb" style={{ padding: "4px 0" }} aria-expanded={help === p} onClick={() => setHelp(help === p ? "" : p)}>Como criar a chave grátis</button>
                </div>
                <div className="ac">
                  <span className="sp2" />
                  <button className="ia-ard" aria-label="Subir na ordem" disabled={i === 0} onClick={() => move(i, -1)}><Ico d={UP} s={16} /></button>
                  <button className="ia-ard" aria-label="Descer na ordem" disabled={i === cfg.order.length - 1} onClick={() => move(i, 1)}><Ico d={DOWN} s={16} /></button>
                  {!has && <button className="btn2" onClick={() => setDlg({ k: "key", p })}>Adicionar chave</button>}
                  {needs && <button className="btn2" disabled={!!testing} onClick={() => test(p)}>Testar</button>}
                  {has && <button className={"swt" + (on ? " on" : "")} role="switch" aria-checked={on} aria-label={`Usar ${I.art} ${I.n} na troca automática`} onClick={() => choose({ enabled: { [p]: !cfg.enabled[p] } })} />}
                  {has && <Dots label={`Mais ações ${I.from === "do Google" ? "do" : "da"} ${I.n}`} items={[
                    { label: "Testar chave", sub: "Faz uma chamada curta", onClick: () => test(p) },
                    { label: "Trocar chave", onClick: () => setDlg({ k: "key", p }) },
                    { label: "Remover chave...", sub: "Apaga a chave deste computador", danger: true, onClick: () => setDlg({ k: "rem", p }) },
                  ]} />}
                </div>
              </div>
              {help === p && (
                <div className="ia-hwrap">
                  <HowTo prov={p} where="em Adicionar chave ou Trocar chave" />
                  <div><button className="lkb" onClick={() => setHelp("")}>Fechar</button></div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {problems.map((p) => {
        const I = A(p); const P = cfg.providers[p]; const e = errs[p];
        const other = cfg.order.find((o) => o !== p && cfg.providers[o].has_key && cfg.enabled[o]);
        return (
          <div key={p} className="failbox" role="alert">
            <span className="mono" style={{ color: "var(--dg)" }}>{I.n.toUpperCase()} {e ? "NÃO RESPONDEU" : "SEM COTA AGORA"}</span>
            <strong>{e ? e.title : `${I.Art} ${I.n} aceitou a chave, mas não deu cota agora`}</strong>
            <p style={{ whiteSpace: "pre-line", lineHeight: 1.5 }}>{e ? e.body : I.limit}</p>
            {other && <p className="mu" style={{ fontSize: 13 }}>{A(other).Art} {A(other).n} atende no lugar{P.has_key ? "" : ""}.</p>}
            <div className="row" style={{ gap: 12 }}>
              <button className="lkb" disabled={!!testing} onClick={() => test(p)}>Testar de novo</button>
              <button className="lkb" onClick={() => setDlg({ k: "key", p })}>Trocar chave</button>
            </div>
          </div>
        );
      })}
      {saveErr && <p style={{ color: "var(--dg)", fontSize: 13 }} role="alert">{saveErr}</p>}

      <button className="ia-adv" aria-expanded={adv} onClick={() => setAdv(!adv)}>
        <span><strong>Avançado</strong><small>{mock ? "Modo exemplo ligado · " : ""}Modelos e Modo exemplo · {geminiModel?.label || cfg.providers.gemini.model}</small></span>
        <Ico d={RIGHT} s={18} />
      </button>
      {adv && (
        <div className="ia-apan">
          <div className="ia-apc">
            <h3>Modelo do Gemini</h3>
            <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-label="Modelo do Gemini">
              {cfg.providers.gemini.models?.map((m) => (
                <button key={m.id} className={"mopt" + (cfg.providers.gemini.model === m.id ? " on" : "")} role="radio" aria-checked={cfg.providers.gemini.model === m.id} onClick={() => choose({ gemini_model: m.id })}>
                  <span className="r" />
                  <span><strong>{m.label}</strong>{m.id === "gemini-3.5-flash-lite" && <span className="ia-bdg ok" style={{ marginLeft: 6 }}>Recomendado</span>}
                    <small>{m.id === "gemini-3.5-flash-lite" ? "Leve e rápido, estável. Boa qualidade para estudar." : "Modelo antigo: o Google só mantém para quem já usava."}</small></span>
                </button>
              ))}
            </div>
          </div>
          <div className="ia-apc">
            <h3>Modelos da NVIDIA, na ordem em que são tentados</h3>
            <div>
              {nv.map((m, i) => (
                <div key={m.id} className={"ia-mrow" + (m.on ? "" : " off")}>
                  <div className="tx"><strong>{m.label}</strong>{m.id === "nvidia/nemotron-3-super-120b-a12b" && <span className="ia-bdg ok" style={{ marginLeft: 6 }}>Recomendado</span>}<small>{MODEL_INFO[m.id]}</small></div>
                  <button className="ia-ard" aria-label="Subir na ordem" disabled={i === 0} onClick={() => moveNv(i, -1)}><Ico d={UP} s={16} /></button>
                  <button className="ia-ard" aria-label="Descer na ordem" disabled={i === nv.length - 1} onClick={() => moveNv(i, 1)}><Ico d={DOWN} s={16} /></button>
                  <button className={"swt" + (m.on ? " on" : "")} role="switch" aria-checked={m.on} aria-label={`Usar ${m.label}`} onClick={() => toggleNv(m.id)} />
                </div>
              ))}
            </div>
            <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>A NVIDIA tenta o primeiro modelo ligado ({firstNv}). Se ele falhar ou demorar mais de 60 segundos, tenta o próximo. Pelo menos um fica sempre ligado.</p>
          </div>
          <div className="ia-apc">
            <h3>Modo exemplo</h3>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", alignItems: "flex-start" }}>
              <div style={{ minWidth: 0 }}><p style={{ fontWeight: 600 }}>Usar conteúdo de mentira</p><p className="mu" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 2 }}>Sem internet. Serve só para testar o app, não para estudar. A mudança vale na hora e o que já foi gerado não muda.</p></div>
              <button className={"swt" + (mock ? " on" : "")} role="switch" aria-checked={mock} aria-label="Modo exemplo" onClick={() => choose({ mock: !mock })} />
            </div>
          </div>
        </div>
      )}

      {dlg?.k === "key" && <KeyDialog prov={dlg.p} cfg={cfg} onCancel={() => setDlg(null)} onSaved={(c) => { setCfg(c); setErrs((e) => ({ ...e, [dlg.p]: undefined })); flash(`Chave ${A(dlg.p).from === "do Google" ? "do" : "da"} ${A(dlg.p).n} salva e funcionando.`); setDlg(null); setHelp(""); }} />}
      {rem && (
        <Confirm title={`Remover a chave ${A(rem).from === "do Google" ? "do" : "da"} ${A(rem).n}?`} cta="Remover chave" busy={delBusy} onCancel={() => setDlg(null)} onConfirm={() => remove(rem)}
          body={<div className="stack" style={{ gap: 10 }}>
            <p>Você perde a chave {A(rem).from === "do Google" ? "do" : "da"} {A(rem).n} salva aqui (<span style={{ fontFamily: "var(--fm)" }}>{cfg.providers[rem].key_masked.slice(0, 4)}••••{cfg.providers[rem].key_masked.slice(-4)}</span>). Enquanto não colocar outra, {remOthers.length ? `o Engram usa só ${A(remOthers[0]).art} ${A(remOthers[0]).n}, sem reserva. Os botões de IA seguem funcionando com ${A(remOthers[0]).art === "o" ? "ele" : "ela"}.` : "os botões de IA ficam sem funcionar: Tutor, gerar Resumo, Cartões, Questões e Dissertativas, e organizar texto com IA."}</p>
            <p>Continuam do jeito que estão: {totals ? `seus ${totals.cards} cartões, ${totals.questions} questões geradas e ${totals.sources} fontes` : "seus cartões, questões e fontes"}. Revisar cartões também segue funcionando.</p>
          </div>}
          note={rem === "nvidia" ? "A chave continua valendo no NVIDIA Build até expirar, mas lá ela só aparece uma vez. Para voltar, crie outra." : "A chave continua valendo no Google AI Studio. Para usar a mesma de novo, copie-a de lá."} />
      )}
      {toast && <div className="cm-toast" role="status" style={{ top: "auto", bottom: 90 }}>{toast}</div>}
    </div>
  );
}
