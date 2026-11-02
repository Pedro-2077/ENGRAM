import { useEffect, useState } from "react";
import { api, TurmaCard, TurmaDetail, TurmaKind, TurmaPreview } from "../api";
import { Ico } from "../components";
import { go } from "../router";
import { BigCode, KINDS, KIND_LABEL, CoverFields, PeoplePicker, PeopleTabs, Pat, Pick, Prev, ROLE_LABEL, ShareBox, StrangerNote, TCOLORS, TAv, TI, pessoas, useEsc, useInvite, useToast } from "./shared";

/** Lista de turmas + criar + entrar com código ou link. `token` vem do link de convite (#/t/...). */
export function Turmas({ token }: { token?: string }) {
  const [list, setList] = useState<TurmaCard[] | null>(null);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState(false);
  const [dlg, setDlg] = useState<"" | "new" | "join">(token ? "join" : "");
  const [toast, say] = useToast();

  const load = () => api.turmas().then((l) => { setList(l); setErr(""); }).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [info]);

  const closeJoin = () => { setDlg(""); if (token) go("/turmas"); };

  return (
    <div className="ex-page tm-page">
      <div style={{ position: "relative" }}>
        <div className="cm-top">
          <div style={{ minWidth: 0 }}>
            <p className="mono">TURMAS</p>
            <div className="row" style={{ gap: 6, flexWrap: "nowrap", marginTop: 6 }}>
              <h1>Turmas</h1>
              <button type="button" className="infob" aria-label="Como funcionam as turmas" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={TI.info} s={20} /></button>
            </div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
            <button type="button" className="btn2 en-add" aria-label="Entrar com código" onClick={() => setDlg("join")}><Ico d={TI.key} s={16} /><span className="cm-bl">Entrar com código</span></button>
            <button type="button" className="btn en-add" aria-label="Criar turma" onClick={() => setDlg("new")}><Ico d={TI.plus} s={16} /><span className="cm-bl">Turma</span></button>
          </div>
        </div>
        {info && (
          <div className="pop" style={{ top: 84 }} role="dialog" aria-label="Como funcionam as turmas">
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>Como funciona</strong><button className="more" aria-label="Fechar" onClick={() => setInfo(false)}><Ico d={TI.x} s={16} /></button></div>
            <div className="pi"><b>Turma</b><span>Um grupo de estudo: matéria da faculdade, curso, idioma.</span></div>
            <div className="pi"><b>Entrar</b><span>Por convite de um líder, pelo link da turma ou pelo código que ele mostra na aula.</span></div>
          </div>
        )}
      </div>

      {err && <p className="err" role="alert">{err}</p>}
      {!list && !err && <p className="mu ex-empty" role="status">Carregando as turmas...</p>}
      {list && list.length === 0 && (
        <div className="ex-hint"><Ico d={TI.people} s={18} /><span><b>Estude junto com a sua turma.</b> <span className="mu">Crie uma turma ou entre com o código do professor.</span></span><button type="button" className="btn2" onClick={() => setDlg("new")}>Criar turma</button></div>
      )}
      {list && list.length > 0 && (
        <div className="tm-grid">
          {list.map((t) => {
            const wait = t.status === "pendente";
            const inv = t.status === "convidado";
            const reply = async (a: "aceitar" | "recusar") => {
              try { await api.turmaInviteReply(t.id, a); say(a === "aceitar" ? "Você entrou em “" + t.name + "”" : "Convite recusado"); load(); } catch (e) { say((e as Error).message); load(); }
            };
            return (
              <div className="tm-card" key={t.id}>
                <button type="button" className="tm-cov" style={{ background: TCOLORS[t.color] }} onClick={() => go("/turmas/" + t.id)} disabled={wait || inv} aria-label={"Abrir " + t.name}>
                  <Pat n={t.pat} /><span className="tm-ct">{t.name}</span><span className="tm-cs">{KIND_LABEL[t.kind]} · {t.leader.me ? "você" : t.leader.name}</span>
                </button>
                <span className="tm-cav"><TAv a={t.leader.avatar} name={t.leader.name} cls="lg2" /></span>
                <div className="tm-cb">
                  {inv && <p className="tm-last"><Ico d={TI.mega} s={13} /><span><b>{t.by}</b> convidou você para esta turma.</span></p>}
                  {!wait && !inv && <p className="tm-last"><Ico d={TI.mega} s={13} /><span className={t.last ? "" : "mu"}>{t.last || "Nenhum aviso ainda"}</span></p>}
                  {wait && <p className="mu" style={{ fontSize: 13, margin: 0 }}>Um líder precisa aceitar seu pedido. Você recebe um aviso quando entrar.</p>}
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8 }}>
                    {inv ? <>
                      <span className="mu" style={{ fontSize: 12 }}>{pessoas(t.n)}</span>
                      <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><button type="button" className="btn2 tm-sm" onClick={() => reply("recusar")}>Recusar</button><button type="button" className="btn tm-sm" onClick={() => reply("aceitar")}>Aceitar</button></span>
                    </> : wait ? <span className="badge">Aguardando aprovação</span> : <>
                      <span className="mu" style={{ fontSize: 12 }}>{pessoas(t.n)} · você é {ROLE_LABEL[t.role].toLowerCase()}</span>
                      <button type="button" className="btn ex-cont" onClick={() => go("/turmas/" + t.id)}>Abrir ›</button>
                    </>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {dlg === "new" && <NewTurma onClose={() => setDlg("")} onOpen={(t) => { setDlg(""); go("/turmas/" + t.id); }} onCreated={load} />}
      {dlg === "join" && <Join token={token} onClose={closeJoin} onDone={(r) => {
        setDlg("");
        if (token) go("/turmas");
        if (r.status === "ativo") go("/turmas/" + r.id); else { say("Pedido enviado. Você entra quando um líder aceitar."); load(); }
      }} />}
      {toast}
    </div>
  );
}

// ---------- Entrar com código ou link ----------
const LINK_RE = /\/t\/([A-Za-z0-9]+)/;
function parseJoin(v: string): { code?: string; token?: string; ok: boolean } {
  const m = v.match(LINK_RE);
  if (m) return { token: m[1].toLowerCase(), ok: true };
  const c = v.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return { code: c, ok: c.length === 6 };
}

function Join({ token, onClose, onDone }: { token?: string; onClose: () => void; onDone: (r: { id: number; status: "ativo" | "pendente" }) => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(!!token);
  const [err, setErr] = useState("");
  const [found, setFound] = useState<{ p: TurmaPreview; q: { code?: string; token?: string } } | null>(null);
  useEsc(onClose, busy);

  const find = async (q: { code?: string; token?: string }) => {
    setBusy(true); setErr("");
    try { setFound({ p: await api.turmaLookup(q), q }); } catch (e) { setErr((e as Error).message); setFound(null); }
    setBusy(false);
  };
  useEffect(() => { if (token) find({ token: token.toLowerCase() }); /* eslint-disable-next-line */ }, []);

  const pj = parseJoin(v);
  const asLink = LINK_RE.test(v) || v.startsWith("http");
  const ask = async () => {
    if (!found) return;
    setBusy(true); setErr("");
    try { onDone(await api.turmaJoin(found.q)); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Entrar com código" onClick={(e) => e.stopPropagation()}>
        <h2>Entrar com código</h2>
        {!found && (token && busy ? <p className="mu tm-small" role="status">Procurando a turma...</p> : <>
          <p className="mu tm-small" style={{ marginTop: -6 }}>Digite o código que o professor mostrou ou cole o link da turma.</p>
          <input className={"field tm-jin" + (asLink ? " lk" : "")} placeholder="K7Q-2MX" value={v} autoFocus autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-label="Código da turma"
            onChange={(e) => { setV(e.target.value); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter" && pj.ok && !busy) find(pj); }} />
          {err && <p className="err" role="alert">{err}</p>}
          <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={!pj.ok || busy} onClick={() => find(pj)}>{busy ? "Procurando..." : "Procurar"}</button></div>
        </>)}
        {!found && token && !busy && err && <div className="cm-btns"><button type="button" className="btn" onClick={onClose}>Fechar</button></div>}
        {found && <>
          <div className="panel tm-jcard">
            <span className="tm-jic" style={{ background: TCOLORS[found.p.color] }}><Ico d={TI.people} s={22} /></span>
            <span><b>{found.p.name}</b><br /><span className="mu">{KIND_LABEL[found.p.kind]} · {pessoas(found.p.n)} · líder: {found.p.leader}</span></span>
          </div>
          <p className="mu tm-small">{found.p.state === "ativo" ? "Você já está nessa turma." : found.p.state === "convidado" ? "Um líder convidou você para esta turma." : found.p.state === "pendente" ? "Seu pedido já foi enviado. Você entra quando um líder aceitar." : found.p.approve ? "Esta turma aprova quem entra: um líder precisa aceitar seu pedido." : "Você entra na hora."}</p>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="cm-btns">
            <button type="button" className="btn2" onClick={() => (token ? onClose() : (setFound(null), setErr("")))} disabled={busy}>{token ? "Cancelar" : "Voltar"}</button>
            {found.p.state === "" && <button type="button" className="btn" onClick={ask} disabled={busy}>{busy ? "Enviando..." : found.p.approve ? "Pedir para entrar" : "Entrar"}</button>}
            {found.p.state === "convidado" && <button type="button" className="btn" onClick={ask} disabled={busy}>{busy ? "Entrando..." : "Aceitar convite"}</button>}
            {found.p.state === "ativo" && <button type="button" className="btn" onClick={ask}>Abrir a turma</button>}
            {found.p.state === "pendente" && <button type="button" className="btn" onClick={onClose}>Fechar</button>}
          </div>
        </>}
      </div>
    </div>
  );
}

// ---------- Criar turma ----------
function NewTurma({ onClose, onOpen, onCreated }: { onClose: () => void; onOpen: (t: TurmaDetail) => void; onCreated: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<TurmaKind>("materia");
  const [color, setColor] = useState(0);
  const [pat, setPat] = useState(0);
  const [tab, setTab] = useState<"F" | "S">("F");
  const [picked, setPicked] = useState<Record<number, Pick>>({});
  const [made, setMade] = useState<TurmaDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [big, setBig] = useState(false);
  const [toast, say] = useToast();
  const share = useInvite(made ? made.id : null);
  useEsc(onClose, busy || big);

  const np = Object.keys(picked).length;
  const toggle = (p: Pick) => setPicked((c) => { const n = { ...c }; if (n[p.id]) delete n[p.id]; else n[p.id] = p; return n; });
  const create = async (withPeople: boolean) => {
    setBusy(true); setErr("");
    try {
      const t = await api.turmaCreate({ name: name.trim(), kind, color, pat, invite: withPeople ? Object.keys(picked).map(Number) : [] });
      setMade(t); setStep(3); onCreated();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  return (<>
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Criar turma" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
          <h2>{step === 3 ? "Pronto!" : step === 2 ? "Quem vai participar?" : "Nova turma"}</h2>
          {step < 3 && <span className="mono tm-step">{step} de 2</span>}
        </div>

        {step === 1 && <>
          <Prev name={name} kind={kind} color={color} pat={pat} />
          <label className="cm-lbl"><span>Nome</span><input className="field" autoFocus placeholder="Ex.: Banco de Dados · 5º período" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) setStep(2); }} /></label>
          <div className="cm-lbl"><span>Tipo</span>
            <div className="tm-chips">{KINDS.map((k) => <button key={k.id} type="button" className={"tm-chip" + (kind === k.id ? " on" : "")} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</button>)}</div>
          </div>
          <CoverFields color={color} pat={pat} onColor={setColor} onPat={setPat} />
          <div className="cm-btns"><button type="button" className="btn2" onClick={onClose}>Cancelar</button><button type="button" className="btn" disabled={!name.trim()} onClick={() => setStep(2)}>Próximo</button></div>
        </>}

        {step === 2 && <>
          <p className="mu tm-small" style={{ marginTop: -6 }}>Escolha quem já entra. Dá para convidar mais depois.</p>
          <PeopleTabs tab={tab} setTab={(t) => setTab(t as "F" | "S")} />
          <PeoplePicker tab={tab} picked={picked} toggle={toggle} />
          <StrangerNote picked={picked} />
          {err && <p className="err" role="alert">{err}</p>}
          <div className="cm-btns">
            <button type="button" className="btn2" disabled={busy} onClick={() => create(false)}>Pular</button>
            <button type="button" className="btn" disabled={busy} onClick={() => create(true)}>{busy ? "Criando..." : np ? "Criar com " + pessoas(np) : "Criar turma"}</button>
          </div>
        </>}

        {step === 3 && made && <>
          <div className="en-found"><Ico d={TI.check} s={16} /><span><b>Turma criada{made.invited ? " e " + made.invited + (made.invited === 1 ? " pessoa adicionada" : " pessoas adicionadas") : ""}{made.sent ? (made.invited ? " · " : " e ") + made.sent + (made.sent === 1 ? " convite enviado" : " convites enviados") : ""}</b><br /><span className="mu">{made.sent ? "Quem não é seu amigo entra quando aceitar o convite." : "Quem foi adicionado já vê a turma na lista dele."}</span></span></div>
          <ShareBox id={made.id} s={share} onBig={() => setBig(true)} say={say} />
          <div className="cm-btns"><button type="button" className="btn" onClick={() => onOpen(made)}>Abrir a turma</button></div>
        </>}
      </div>
      {toast}
    </div>
    {big && made && <BigCode name={made.name} s={share} onClose={() => setBig(false)} />}
  </>);
}
