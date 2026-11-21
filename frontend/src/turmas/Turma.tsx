import { DlButton } from "../DlButton";
import { turmaKey } from "../downloads";
import { ReactNode, useEffect, useState } from "react";
import { api, TItem, TItems, TPerson, TTopic, TurmaDetail } from "../api";
import { Confirm, Dots, Ico } from "../components";
import { go } from "../router";
import { NewTarefa } from "./Tarefa";
import { AddMaterial, Itens, MoveDialog, TopicDialog } from "./Itens";
import { Mural } from "./Mural";
import { BigCode, CoverFields, KIND_LABEL, ITEM_UI, PeoplePicker, PeopleTabs, Pat, Pick, Prev, ROLE_LABEL, ShareBox, StrangerNote, TCOLORS, TAv, TI, pessoas, useEsc, useInvite, useToast } from "./shared";

type Ask = { title: string; body: string; cta: string; go: () => Promise<void> } | null;

/** Página de uma turma (parte 1: capa, código ao vivo, pessoas, pedidos e convites). */
export function Turma({ id }: { id: number }) {
  const [t, setT] = useState<TurmaDetail | null>(null);
  const [err, setErr] = useState("");
  const [dlg, setDlg] = useState<"" | "inv" | "cover" | "rename" | "mat" | "atv" | "topic" | "move">("");
  const [itemsData, setItemsData] = useState<TItems | null>(null);
  const [itemsErr, setItemsErr] = useState("");
  const [editTp, setEditTp] = useState<TTopic | null>(null);
  const [moving, setMoving] = useState<TItem | null>(null);
  const [crOpen, setCrOpen] = useState(false);
  const [invTab, setInvTab] = useState<"F" | "S" | "C">("F");
  const [tab, setTabState] = useState<"mural" | "atividades" | "pessoas">("mural");
  const [sel, setSel] = useState<number | null>(null);
  const [big, setBig] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);
  const [busy, setBusy] = useState(false);
  const [toast, say] = useToast();

  const setTab = (x: "mural" | "atividades" | "pessoas") => { setSel(null); setTabState(x); };
  const showItem = (id: number) => { setSel(id); setTabState("atividades"); };
  const role = t?.role;
  const lead = role === "dono" || role === "lider";
  const owner = role === "dono";
  const share = useInvite(lead ? id : null);

  useEffect(() => { setT(null); setErr(""); api.turma(id).then(setT).catch((e) => setErr((e as Error).message)); }, [id]);
  useEffect(() => { // pedidos novos aparecem sozinhos para quem lidera
    if (!lead) return;
    const h = window.setInterval(() => { if (!document.hidden) api.turma(id).then(setT).catch(() => {}); }, 20000);
    return () => window.clearInterval(h);
  }, [id, lead]);

  const loadItems = () => api.turmaItems(id).then((d) => { setItemsData(d); setItemsErr(""); }).catch((e) => setItemsErr((e as Error).message));
  useEffect(() => { setItemsData(null); }, [id]);
  useEffect(() => { if (tab === "atividades" && sel === null) loadItems(); /* eslint-disable-next-line */ }, [tab, sel, id]);
  useEffect(() => {
    if (!crOpen) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".tm-crm, .tm-crb")) setCrOpen(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setCrOpen(false); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [crOpen]);

  const run = async (f: () => Promise<TurmaDetail>, ok?: string) => {
    try { setT(await f()); if (ok) say(ok); } catch (e) { say((e as Error).message); }
  };
  const confirm = async () => {
    if (!ask) return;
    setBusy(true);
    try { await ask.go(); } catch (e) { say((e as Error).message); }
    setBusy(false); setAsk(null);
  };

  if (err) return (
    <div className="ex-page tm-page">
      <button type="button" className="lk ex-bk" onClick={() => go("/turmas")}><Ico d={TI.back} s={16} />Turmas</button>
      <p className="err" role="alert">{err}</p>
    </div>
  );
  if (!t) return <div className="ex-page tm-page"><p className="mu ex-empty" role="status">Carregando a turma...</p></div>;

  const menu = [
    ...(lead ? [{ label: "Mostrar código na tela", sub: "para a aula presencial", onClick: () => setBig(true) },
                { label: "Convidar pessoas...", onClick: () => { setInvTab("F"); setDlg("inv"); } }] : []),
    ...(owner ? [{ label: "Renomear...", onClick: () => setDlg("rename") },
                 { label: "Trocar a capa...", onClick: () => setDlg("cover") },
                 { label: "Apagar turma...", danger: true, onClick: () => setAsk({
                   title: "Apagar “" + t.name + "”?",
                   body: "A turma some para todo mundo: " + pessoas(t.n) + " perde" + (t.n === 1 ? "" : "m") + " o acesso e a lista de pessoas é apagada. Não dá para desfazer.",
                   cta: "Apagar turma", go: async () => { await api.turmaDelete(t.id); go("/turmas"); } }) }] : []),
    ...(!owner ? [{ label: "Sair da turma...", danger: true, onClick: () => setAsk({
      title: "Sair de “" + t.name + "”?", body: "Você deixa de ver a turma. Para voltar, precisa de um código, de um link ou de um convite.",
      cta: "Sair da turma", go: async () => { await api.turmaLeave(t.id); go("/turmas"); } }) }] : []),
  ];

  const personRow = (p: TPerson, act?: ReactNode) => (
    <div className="ex-li tm-pr" role="listitem" key={p.id}>
      <TAv a={p.avatar} name={p.name} />
      <span className="ex-lt" style={{ cursor: "default" }}>
        <span className="ex-ltt">{p.name}{p.me && <span className="mu" style={{ fontWeight: 400 }}>(você)</span>}{(p.role !== "membro" || !!p.label) && <span className="badge lead">{p.label || ROLE_LABEL[p.role]}</span>}</span>
        <span className="mu ex-meta">@{p.username}</span>
      </span>
      {act}
    </div>
  );
  const canMenu = (p: TPerson) => lead && !p.me && p.role !== "dono" && (owner || p.role === "membro");
  const personMenu = (p: TPerson) => canMenu(p) ? (
    <Dots label={"Mais ações de " + p.name} items={[
      { label: p.role === "lider" ? "Tirar de líder" : "Tornar líder", onClick: () => run(() => api.turmaRole(t.id, p.id, p.role === "lider" ? "membro" : "lider"), p.role === "lider" ? p.name + " agora é membro" : p.name + " agora é líder") },
      { label: "Remover da turma...", danger: true, onClick: () => setAsk({
        title: "Remover " + p.name + " da turma?", body: p.name + " perde o acesso à turma. Pode voltar com um código, um link ou um convite.", cta: "Remover",
        go: async () => { setT(await api.turmaRemove(t.id, p.id)); say(p.name + " saiu da turma"); } }) },
    ]} />
  ) : null;

  return (
    <div className="ex-page tm-page tm-in">
      <button type="button" className="lk ex-bk" onClick={() => go("/turmas")}><Ico d={TI.back} s={16} />Turmas</button>
      <div className="tm-hw">
        <div className="tm-hero" style={{ background: TCOLORS[t.color] }}>
          <Pat n={t.pat} />
          <div className="tm-hx">
            <h1 className="tm-ht">{t.name}</h1>
            <p className="tm-hs">{KIND_LABEL[t.kind]} · {pessoas(t.n)} · você é {ROLE_LABEL[t.role].toLowerCase()}</p>
            {lead && <button type="button" className="tm-hc" onClick={() => setBig(true)} aria-label="Mostrar o código na tela"><Ico d={TI.key} s={14} />Código {share.inv ? share.inv.code : "···-···"}<Ico d={TI.screen} s={14} /></button>}
          </div>
        </div>
        <DlButton kind="tur" id={t.id} name={t.name} hero keys={itemsData ? itemsData.items.filter((i) => i.kind === "mat" && i.type !== "link").map((i) => turmaKey(i.id)) : undefined} />
        <span className="tm-hm"><Dots label="Mais ações da turma" items={menu} /></span>
      </div>

      <div className="tm-bar">
        <div className="tabs tm-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "mural"} className={tab === "mural" ? "on" : ""} onClick={() => setTab("mural")}>Mural</button>
          <button role="tab" aria-selected={tab === "atividades"} className={tab === "atividades" ? "on" : ""} onClick={() => setTab("atividades")}>Atividades</button>
          <button role="tab" aria-selected={tab === "pessoas"} className={tab === "pessoas" ? "on" : ""} onClick={() => setTab("pessoas")}>Pessoas · {t.n}</button>
        </div>
        {tab === "atividades" && lead && sel === null && (
          <span className="ex-mw">
            <button type="button" className="btn en-add tm-crb" aria-label="Criar atividade, material ou tema" aria-haspopup="menu" aria-expanded={crOpen} onClick={() => setCrOpen(!crOpen)}><Ico d={TI.plus} s={16} /><span className="cm-bl">Criar</span></button>
            {crOpen && (
              <div className="menu ex-menu tm-crm" role="menu">
                <button role="menuitem" onClick={() => { setCrOpen(false); setDlg("atv"); }}><Ico d={ITEM_UI.tarefa.d} s={16} />Atividade<span className="mu">tarefa com entrega e prazo</span></button>
                <button role="menuitem" onClick={() => { setCrOpen(false); setDlg("mat"); }}><Ico d={TI.file} s={16} />Material<span className="mu">arquivo ou link</span></button>
                <button role="menuitem" onClick={() => { setCrOpen(false); setEditTp(null); setDlg("topic"); }}><Ico d={TI.folder} s={16} />Tema<span className="mu">para agrupar os materiais</span></button>
              </div>
            )}
          </span>
        )}
        {tab === "pessoas" && lead && <button type="button" className="btn en-add" aria-label="Convidar pessoas" onClick={() => { setInvTab("F"); setDlg("inv"); }}><Ico d={TI.plus} s={16} /><span className="cm-bl">Convidar</span></button>}
      </div>

      {tab === "mural" && <Mural tid={t.id} lead={lead} say={say} openItem={showItem} />}
      {tab === "atividades" && <Itens tid={t.id} data={itemsData} err={itemsErr} lead={lead} owner={owner} sel={sel} setSel={setSel} refresh={loadItems} say={say} editTopic={(x) => { setEditTp(x); setDlg("topic"); }} moveItem={(x) => { setMoving(x); setDlg("move"); }} />}

      {tab === "pessoas" && <div className="stack" style={{ gap: 14 }}>
        {t.requests.length > 0 && <>
          <span className="mono ex-sec">PEDIDOS PARA ENTRAR · {t.requests.length}</span>
          <div className="ex-ol tm-req" role="list">
            {t.requests.map((p) => personRow(p, (
              <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                <button type="button" className="btn2 tm-sm" onClick={() => run(() => api.turmaRequest(t.id, p.id, "reject"), "Pedido recusado")}>Recusar</button>
                <button type="button" className="btn tm-sm" onClick={() => run(() => api.turmaRequest(t.id, p.id, "accept"), p.name + " entrou na turma")}>Aceitar</button>
              </span>
            )))}
          </div>
        </>}
        {t.invites.length > 0 && <>
          <span className="mono ex-sec">CONVITES ENVIADOS · {t.invites.length}</span>
          <div className="ex-ol" role="list">{t.invites.map((p) => personRow(p, <span className="badge">Aguardando resposta</span>))}</div>
        </>}
        <span className="mono ex-sec">LÍDERES · {t.leaders.length}</span>
        <div className="ex-ol" role="list">{t.leaders.map((p) => personRow(p, personMenu(p)))}</div>
        {t.members.length > 0 && <>
          <span className="mono ex-sec">MEMBROS · {t.members.length}</span>
          <div className="ex-ol" role="list">{t.members.map((p) => personRow(p, personMenu(p)))}</div>
        </>}
        {t.members.length === 0 && lead && <p className="mu ex-empty">Ninguém além de líderes por aqui ainda. Convide pessoas, mostre o código na aula ou mande o link.</p>}
      </div>}

      {dlg === "inv" && <Invite t={t} bigOpen={big} tab={invTab} setTab={setInvTab} share={share} say={say} onBig={() => setBig(true)}
        onClose={() => setDlg("")} onAdded={(d) => { setT(d); setDlg(""); const e = d.invited ?? 0, n = d.sent ?? 0; say(n && !e ? (n === 1 ? "Convite enviado. A pessoa entra quando aceitar." : n + " convites enviados. Entram quando aceitarem.") : n ? e + (e === 1 ? " pessoa entrou e " : " pessoas entraram e ") + n + (n === 1 ? " convite foi enviado" : " convites foram enviados") : e === 1 ? "Pessoa adicionada" : e + " pessoas adicionadas"); }}
        onApprove={(v) => setT((c) => (c ? { ...c, approve: v } : c))} />}
      {dlg === "atv" && <NewTarefa tid={t.id} topics={itemsData?.topics || []} onClose={() => setDlg("")} onDone={() => { setDlg(""); loadItems(); say("Atividade criada"); }} />}
      {dlg === "mat" && <AddMaterial tid={t.id} topics={itemsData?.topics || []} onClose={() => setDlg("")} onDone={(n) => { setDlg(""); loadItems(); say(n === 1 ? "Material adicionado" : n + " materiais adicionados"); }} />}
      {dlg === "topic" && <TopicDialog tid={t.id} edit={editTp} onClose={() => setDlg("")} onDone={(m) => { setDlg(""); loadItems(); say(m); }} />}
      {dlg === "move" && moving && <MoveDialog tid={t.id} item={moving} topics={itemsData?.topics || []} onClose={() => setDlg("")} onDone={() => { setDlg(""); loadItems(); say("Item movido"); }} />}
      {dlg === "cover" && <Cover t={t} onClose={() => setDlg("")} onSaved={(d) => { setT(d); setDlg(""); say("Capa salva"); }} />}
      {dlg === "rename" && <Rename t={t} onClose={() => setDlg("")} onSaved={(d) => { setT(d); setDlg(""); say("Turma renomeada"); }} />}
      {ask && <Confirm title={ask.title} body={ask.body} cta={ask.cta} busy={busy} onCancel={() => !busy && setAsk(null)} onConfirm={confirm} />}
      {big && <BigCode name={t.name} s={share} onClose={() => setBig(false)} />}
      {toast}
    </div>
  );
}

// ---------- Convidar ----------
function Invite({ t, tab, setTab, share, say, onBig, bigOpen, onClose, onAdded, onApprove }: {
  t: TurmaDetail; bigOpen: boolean; tab: "F" | "S" | "C"; setTab: (x: "F" | "S" | "C") => void; share: ReturnType<typeof useInvite>; say: (m: string) => void; onBig: () => void;
  onClose: () => void; onAdded: (d: TurmaDetail) => void; onApprove: (v: boolean) => void;
}) {
  const [picked, setPicked] = useState<Record<number, Pick>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy || bigOpen);
  const np = Object.keys(picked).length;
  const inIds = new Set([...t.leaders, ...t.members].map((p) => p.id));
  const toggle = (p: Pick) => setPicked((c) => { const n = { ...c }; if (n[p.id]) delete n[p.id]; else n[p.id] = p; return n; });
  const send = async () => {
    setBusy(true); setErr("");
    try { onAdded(await api.turmaAdd(t.id, Object.keys(picked).map(Number))); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Convidar pessoas" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><h2 style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Convidar para {t.name}</h2><button type="button" className="more" aria-label="Fechar" onClick={onClose}><Ico d={TI.x} s={16} /></button></div>
        <PeopleTabs tab={tab} setTab={setTab} extra />
        {tab !== "C" && <PeoplePicker tab={tab} picked={picked} toggle={toggle} inIds={inIds} />}
        {tab !== "C" && <StrangerNote picked={picked} />}
        {tab === "C" && <ShareBox id={t.id} s={share} onBig={onBig} say={say} onApprove={onApprove} />}
        {tab !== "C" && <>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={!np || busy} onClick={send}>{busy ? "Convidando..." : np ? "Convidar " + pessoas(np) : "Convidar"}</button></div>
        </>}
      </div>
    </div>
  );
}

// ---------- Trocar a capa ----------
function Cover({ t, onClose, onSaved }: { t: TurmaDetail; onClose: () => void; onSaved: (d: TurmaDetail) => void }) {
  const [color, setColor] = useState(t.color);
  const [pat, setPat] = useState(t.pat);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const save = async () => { setBusy(true); setErr(""); try { onSaved(await api.turmaPatch(t.id, { color, pat })); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Capa da turma" onClick={(e) => e.stopPropagation()}>
        <h2>Capa da turma</h2>
        <Prev name={t.name} kind={t.kind} color={color} pat={pat} />
        <CoverFields color={color} pat={pat} onColor={setColor} onPat={setPat} />
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" onClick={save} disabled={busy}>{busy ? "Salvando..." : "Salvar capa"}</button></div>
      </div>
    </div>
  );
}

// ---------- Renomear ----------
function Rename({ t, onClose, onSaved }: { t: TurmaDetail; onClose: () => void; onSaved: (d: TurmaDetail) => void }) {
  const [v, setV] = useState(t.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const save = async () => { if (!v.trim()) return; setBusy(true); setErr(""); try { onSaved(await api.turmaPatch(t.id, { name: v.trim() })); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-labelledby="tmr-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="tmr-t">Renomear turma</h2>
        <label className="cm-lbl"><span>Nome</span><input className="field" autoFocus value={v} maxLength={80} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={busy || !v.trim()} onClick={save}>{busy ? "Salvando..." : "Salvar"}</button></div>
      </div>
    </div>
  );
}
