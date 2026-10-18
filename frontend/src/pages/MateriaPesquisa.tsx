import { useEffect, useRef, useState } from "react";
import { api, MateriaDetail, PesqMsg, PesqSite } from "../api";
import { Fail, toFail } from "../aiError";
import { Confirm, Dots, FailBox, Ico, IC, plural } from "../components";

const SUGS = ["Qual a diferença entre mitose e meiose?", "Principais causas da Primeira Guerra Mundial"];
const TRUST: Record<string, string> = { alta: "confiança alta", media: "confiança média", baixa: "confiança baixa" };
const TRUST_CLS: Record<string, string> = { alta: "ok", media: "wn", baixa: "dg" };

type Dlg = null | { kind: "one"; msg: PesqMsg; q: string } | { kind: "all" } | { kind: "cards"; msg: PesqMsg; q: string } | { kind: "clear" };

/** Pesquisa livre: pergunta à internet, mostra os sites e deixa guardar como Fonte. */
export function Pesquisa({ m, onSaved }: { m: MateriaDetail; onSaved: (msg: string) => void }) {
  const id = m.id;
  const [msgs, setMsgs] = useState<PesqMsg[] | null>(null);
  const [q, setQ] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [fail, setFail] = useState<Fail | null>(null);
  const [hErr, setHErr] = useState("");
  const [info, setInfo] = useState(false);
  const [open, setOpen] = useState("");
  const [dlg, setDlg] = useState<Dlg>(null);
  const [name, setName] = useState("");
  const [mark, setMark] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dErr, setDErr] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const inRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMsgs(null); api.pesquisaHistory(id).then(setMsgs).catch((e) => setHErr(e.message)); }, [id]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs?.length, pending, fail]);

  const list = msgs ?? [];
  const asked = list.filter((x) => x.role === "me").length;
  const waiting = pending !== null;
  const qOf = (msg: PesqMsg) => { const i = list.findIndex((x) => x.id === msg.id); for (let k = i - 1; k >= 0; k--) if (list[k].role === "me") return list[k].text; return ""; };

  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setInfo(false); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [info]);
  const topMenu = asked > 0 ? [
    { label: "Salvar a conversa inteira como Fonte...", sub: "Copia as perguntas e respostas, sem usar IA", onClick: () => openAll() },
    { label: "Nova conversa...", sub: "Apaga as perguntas e respostas e pede confirmação", onClick: () => setDlg({ kind: "clear" }) },
  ] : [];

  async function ask(question: string) {
    setFail(null); setPending(question); setQ("");
    try {
      const a = await api.pesquisaAsk(id, question);
      const mine: PesqMsg = { id: -Date.now(), role: "me", text: question, sites: [], web: true, used: null, created_at: new Date().toISOString() };
      setMsgs((x) => [...(x ?? []), mine, a]);
    } catch (e) { setFail(toFail(e)); setQ(question); } finally { setPending(null); }
  }
  function stamp() { return new Date().toLocaleDateString("pt-BR"); }
  function openOne(msg: PesqMsg) { const qq = qOf(msg); setName(qq.length > 60 ? qq.slice(0, 58) + "…" : qq); setMark(true); setDErr(""); setDlg({ kind: "one", msg, q: qq }); }
  function openAll() { const first = list.find((x) => x.role === "me")?.text ?? "Pesquisa"; setName("Pesquisa livre · " + (first.length > 40 ? first.slice(0, 38) + "…" : first) + " · " + stamp()); setMark(false); setDErr(""); setDlg({ kind: "all" }); }
  async function doSave() {
    if (!dlg || (dlg.kind !== "one" && dlg.kind !== "all")) return;
    setBusy(true); setDErr("");
    try {
      await api.pesquisaSave(id, { message_id: dlg.kind === "one" ? dlg.msg.id : null, title: name.trim(), selected: mark });
      setDlg(null); onSaved(dlg.kind === "one" ? "Resposta salva como Fonte." : "Conversa salva como Fonte.");
    } catch (e) { setDErr((e as Error).message); } finally { setBusy(false); }
  }
  async function doCards() {
    if (!dlg || dlg.kind !== "cards") return;
    setBusy(true); setDErr("");
    try {
      const r = await api.pesquisaCards(id, dlg.msg.id);
      setDlg(null); onSaved(`${plural(r.count, "cartão criado", "cartões criados")}. A resposta foi salva como Fonte.`);
    } catch (e) { setDErr(toFail(e).ai ? (toFail(e).msg || "A IA não respondeu.") : (e as Error).message); } finally { setBusy(false); }
  }
  async function doClear() {
    setBusy(true);
    try { await api.pesquisaClear(id); setMsgs([]); setDlg(null); setFail(null); } catch (e) { setHErr((e as Error).message); setDlg(null); } finally { setBusy(false); }
  }

  const canSend = !waiting && q.trim().length >= 2;
  const answers = list.filter((x) => x.role === "ia").length;

  const answer = (t: PesqMsg) => {
    const u = t.used;
    const failedNames = u ? u.failed.map((f) => f.provider).join(" e ") : "";
    const nv = u?.provider === "nvidia";
    const sitesOpen = open === String(t.id);
    return (
      <div key={t.id} className="mw-ia">
        {!t.web && <span className="mono" style={{ color: "var(--wn)" }}>SEM PESQUISA NA WEB</span>}
        {!t.web && (
          <div className="failbox warn" role="note">
            <span className="mono" style={{ color: "var(--wn)" }}>ATENÇÃO</span>
            <p>{failedNames ? `O ${failedNames} ${u?.failed[0]?.kind === "limite" ? "estava sem cota" : "não respondeu"}, então ` : ""}{nv ? "a NVIDIA" : "o modelo"} respondeu só com o que já sabe. Pode estar desatualizado e não há sites para conferir. Pesquise de novo mais tarde para ter as fontes.</p>
          </div>
        )}
        <div className="tx">{t.text}</div>
        <div className="pq-foot">
          {t.sites.length > 0 && (
            <button className="pq-sites" aria-expanded={sitesOpen} onClick={() => setOpen(sitesOpen ? "" : String(t.id))}>
              <Ico d={IC.web} s={14} /> {plural(t.sites.length, "site", "sites")} <span aria-hidden="true">{sitesOpen ? "▾" : "›"}</span>
            </button>
          )}
          {u && <span className={"selo" + (!t.web ? " sw" : "")}>{u.model}{nv ? " (NVIDIA)" : ""}{!t.web ? " · sem pesquisa na web" : ""}</span>}
          <span className="mw-grow" />
          <RowMenu items={[
            { label: t.web ? "Salvar como Fonte..." : "Salvar como Fonte (sem origem)...", sub: "Guarda a pergunta, a resposta e os sites. Não usa IA", onClick: () => openOne(t) },
            { label: "Gerar cartões desta resposta...", sub: "Usa 1 chamada da sua cota de IA", onClick: () => { setDErr(""); setDlg({ kind: "cards", msg: t, q: qOf(t) }); } },
          ]} />
        </div>
        {sitesOpen && (
          <div className="stack" style={{ gap: 6 }}>
            {t.sites.map((x: PesqSite, k) => (
              <a key={k} className="pq-site" href={x.url} target="_blank" rel="noopener noreferrer">
                <b>{x.title || x.domain}</b>
                <span className="mu">{x.domain}{x.type ? " · " + x.type : ""}</span>
                <span className={"badge " + (TRUST_CLS[x.trust] || "wn")}>{TRUST[x.trust] || x.trust}</span>
              </a>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="pq">
      <div style={{ position: "relative" }}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", alignItems: "center" }}>
          <div className="row" style={{ gap: 6, flexWrap: "nowrap", minWidth: 0 }}>
            <h1>Pergunte à internet</h1>
            <button className="infob" aria-label="Como funciona a Pesquisa livre" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
          </div>
          <Dots boxed label="Mais ações" items={topMenu} />
        </div>
        {info && (
          <div className="pop" role="dialog" aria-label="Como funciona a Pesquisa livre">
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>Como funciona</strong><button className="more" aria-label="Fechar" onClick={() => setInfo(false)}><Ico d={IC.x} s={16} /></button></div>
            <div className="pi"><b>Diferente do Tutor</b><span>O Tutor responde só com as fontes que você marcou. Aqui a resposta vem da internet e mostra os sites usados. O que for útil, você guarda como Fonte.</span></div>
            <div className="pi"><b>Confiança dos sites</b><span>É uma estimativa pelo tipo do site: alta para ensino, governo e enciclopédias, média para sites e blogs, baixa para fóruns. Confira o que for importante.</span></div>
            <div className="pi"><b>Se o Gemini não responder</b><span>Depois de 45 segundos o Engram tenta a NVIDIA sozinho. A NVIDIA responde sem pesquisa na web, e a resposta vem avisada.</span></div>
          </div>
        )}
      </div>
      {msgs === null && !hErr && <p className="mu">Carregando...</p>}
      {hErr && <p className="err" role="alert">{hErr}</p>}
      {msgs && list.length === 0 && !waiting && (
        <div className="stack" style={{ gap: 14, alignItems: "center", textAlign: "center", paddingTop: 12 }}>
          <span style={{ color: "var(--act)" }}><Ico d={IC.web} s={30} /></span>
          <p className="mu">Experimente perguntar:</p>
          <div className="mw-sugs">{SUGS.map((x) => <button key={x} className="chip" onClick={() => { setQ(x); inRef.current?.focus(); }}>{x}</button>)}</div>
        </div>
      )}
      <div className="pq-msgs" aria-live="polite">
        {list.map((t) => t.role === "me" ? <div key={t.id} className="mw-me">{t.text}</div> : answer(t))}
        {pending && (
          <>
            <div className="mw-me">{pending}</div>
            <div className="mw-ia"><div className="stack" style={{ gap: 8, minWidth: 240 }} role="status"><p><strong>Pesquisando na web...</strong></p><div className="bar"><i /></div><p className="mu" style={{ fontSize: 13 }}>Pode levar até 1 minuto. Se o Gemini demorar mais de 45 segundos, o Engram tenta a NVIDIA sozinho. Sua pergunta fica salva.</p></div></div>
          </>
        )}
        {fail && (
          <div className="stack" style={{ gap: 8 }}>
            <FailBox fail={fail} kept="Sua pergunta continua na caixa abaixo." />
            <div><button className="btn2" disabled={waiting || q.trim().length < 2} onClick={() => ask(q.trim())}>Tentar de novo</button></div>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="pq-comp">
        <div className="mw-comp">
          <input ref={inRef} className="mw-in" value={q} disabled={waiting} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && canSend) ask(q.trim()); }}
            placeholder={waiting ? "Aguarde a resposta..." : "Pergunte à internet"} aria-label="Pergunta à internet" />
          <div className="mw-crow">
            <span className="mu" style={{ fontSize: 12.5 }}>Busca na internet · não usa as fontes marcadas</span>
            <span className="mw-grow" />
            <button className="mw-send" disabled={!canSend} onClick={() => ask(q.trim())} aria-label="Enviar pergunta"><Ico d={IC.send} s={18} /></button>
          </div>
        </div>
      </div>

      {dlg && (dlg.kind === "one" || dlg.kind === "all") && (
        <div className="overlay" onClick={() => !busy && setDlg(null)}>
          <div className="dialog panel stack" role="dialog" aria-modal="true" aria-labelledby="pq-t" onClick={(e) => e.stopPropagation()}>
            <h2 id="pq-t">{dlg.kind === "one" ? "Salvar esta resposta como Fonte" : "Salvar a conversa inteira como Fonte"}</h2>
            <p className="mu" style={{ lineHeight: 1.5 }}>{dlg.kind === "one" ? "Guarda a pergunta, a resposta e os sites, palavra por palavra." : `Guarda ${plural(asked, "pergunta", "perguntas")} e ${plural(answers, "resposta", "respostas")}, palavra por palavra, com os sites de cada uma.`} Não usa IA. Depois você pode abrir a Fonte e pedir "Organizar com IA".</p>
            <label className="stack" style={{ gap: 6 }}><span className="mono">NOME DA FONTE</span><input className="field" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} autoFocus /></label>
            <div className="crow">
              <div style={{ minWidth: 0 }}><strong>Marcar para o Tutor usar</strong><small>{mark ? "O Tutor passa a usar esta Fonte nas respostas." : "Fica guardada, mas o Tutor não a usa até você marcar."}</small></div>
              <div className="ctl"><button className={"swt" + (mark ? " on" : "")} role="switch" aria-checked={mark} aria-label="Marcar para o Tutor usar" onClick={() => setMark(!mark)} /></div>
            </div>
            {(dlg.kind === "all" ? list.some((x) => x.role === "ia" && !x.web) : !dlg.msg.web) && <p className="mu" style={{ fontSize: 13 }}>{dlg.kind === "all" ? "Há respostas sem origem na web." : "Esta resposta não veio da web."} Elas ficam marcadas como "sem origem" na Fonte.</p>}
            {dErr && <p className="err" role="alert">{dErr}</p>}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn" disabled={busy} onClick={() => setDlg(null)}>Cancelar</button>
              <button className="btn2" disabled={busy || name.trim().length < 1} onClick={doSave}>{busy ? "Salvando..." : "Salvar Fonte"}</button>
            </div>
          </div>
        </div>
      )}
      {dlg?.kind === "cards" && <Confirm title="Gerar cartões desta resposta?" danger={false} busy={busy} cta="Gerar cartões" onCancel={() => setDlg(null)} onConfirm={doCards}
        body={<><p>Cria de 3 a 6 cartões novos a partir desta resposta. Os {m.sources.reduce((a, s) => a + s.card_count, 0)} cartões que você já tem não mudam.</p>{dErr && <p className="err" role="alert" style={{ marginTop: 8 }}>{dErr}</p>}</>}
        note="Usa 1 chamada da sua cota de IA. A resposta é salva como Fonte antes." />}
      {dlg?.kind === "clear" && <Confirm title="Começar uma nova conversa?" busy={busy} cta="Apagar conversa" onCancel={() => setDlg(null)} onConfirm={doClear}
        body={`Você perde ${asked === 1 ? "a pergunta e a resposta" : `as ${asked} perguntas e respostas`} desta conversa. As Fontes que você já salvou continuam.`}
        note="Não dá para desfazer. Apagar não usa a cota de IA." />}
    </div>
  );
}

function RowMenu({ items }: { items: { label: string; sub?: string; onClick: () => void }[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".menu, .more")) setOpen(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [open]);
  return (
    <div style={{ position: "relative", flex: "0 0 auto" }}>
      <button className="more" aria-label="Mais ações da resposta" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>
      {open && <div className="menu up" role="menu">{items.map((it, k) => <button key={k} role="menuitem" onClick={() => { setOpen(false); it.onClick(); }}>{it.label}{it.sub && <small>{it.sub}</small>}</button>)}</div>}
    </div>
  );
}
