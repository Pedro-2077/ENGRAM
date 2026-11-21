import { useEffect, useRef, useState } from "react";
import { api, ItemType, LinkPreview, Materia, TItem, TItemDetail, TItems, TTopic, uploadTurmaFile } from "../api";
import { Confirm, Dots, Ico } from "../components";
import { ITEM_UI, ItemIcon, StatusPill, TI, useEsc, when } from "./shared";
import { DueChip, MyWork, openWith, TarefaDetalhe } from "./Tarefa";
import { FILE_NOT_SAVED, isSaved, openSaved, turmaKey } from "../downloads";
import { DlMark } from "../DlButton";
import { isOffline, notify, useNet } from "../offline";

const MAX_MB = 25;
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp3,.m4a,.wav,.ogg,.webm";
const LINK_OK = /^https?:\/\/\S+\.\S+/;
const bytes = (n: number) => (n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1).replace(".", ",") + " MB");

/** Abre um material em outra aba. A aba é aberta já no clique (senão o navegador bloqueia) e recebe o endereço depois. */
function openItem(tid: number, iid: number, fail: (m: string) => void) {
  if (isSaved(turmaKey(iid))) { void openSaved(iid); return; } // baixado: abre do aparelho (com ou sem internet)
  if (isOffline()) { notify(FILE_NOT_SAVED); return; }
  openWith(() => api.turmaItemOpen(tid, iid), fail);
}

/** Miniatura desenhada do arquivo (a miniatura real fica para depois). */
function Thumb({ type, video }: { type: ItemType; video?: boolean }) {
  if (type === "pdf") return <span className="tm-th pg" aria-hidden="true"><b /><i /><i /><i className="s" /><i /><i className="s" /></span>;
  if (type === "doc") return <span className="tm-th pg doc" aria-hidden="true"><b /><i /><i /><i className="s" /><i /><i /><i className="s" /></span>;
  if (type === "ppt") return <span className="tm-th ppt" aria-hidden="true"><b /><i /><i className="s" /></span>;
  if (type === "link") return <span className={"tm-th vid" + (video ? "" : " web")} aria-hidden="true"><Ico d={video ? TI.play : ITEM_UI.link.d} s={22} /></span>;
  return <span className="tm-th nat" style={{ background: ITEM_UI[type]?.bg }} aria-hidden="true"><Ico d={ITEM_UI[type]?.d || ITEM_UI.pdf.d} s={22} /></span>;
}

/** Aba Atividades: itens agrupados por tema, cada um abre e fecha (como o Classroom). */
export function Itens({ tid, data, err, lead, owner, sel, setSel, refresh, say, editTopic, moveItem }: {
  tid: number; data: TItems | null; err: string; lead: boolean; owner: boolean; sel: number | null; setSel: (id: number | null) => void;
  refresh: () => void; say: (m: string) => void; editTopic: (t: TTopic) => void; moveItem: (it: TItem) => void;
}) {
  useNet();
  const [tf, setTf] = useState("all");
  const [kf, setKf] = useState<"all" | "atv" | "mat">("all");
  const [mine, setMine] = useState(false);
  const [acOpen, setAcOpen] = useState<Record<number, boolean>>({});
  const [tpOff, setTpOff] = useState<Record<number, boolean>>({});
  const [ask, setAsk] = useState<{ title: string; body: string; cta: string; go: () => Promise<void> } | null>(null);
  const [busy, setBusy] = useState(false);

  if (sel !== null) return <Detalhe tid={tid} iid={sel} lead={lead} owner={owner} back={() => setSel(null)} say={say} />;
  if (err && !data) return <p className="err" role="alert">{err}</p>;
  if (!data) return <p className="mu ex-empty" role="status">Carregando os materiais...</p>;

  const { topics, items: every } = data;
  const items = every.filter((x) => kf === "all" || x.kind === kf);
  const hasAtv = every.some((x) => x.kind === "atv");
  const filter = tf === "all" || topics.some((t) => String(t.id) === tf) ? tf : "all";
  type Group = { topic: TTopic | null; rows: TItem[] };
  const all: Group[] = [{ topic: null, rows: items.filter((x) => x.topic_id === null) }, ...topics.map((t): Group => ({ topic: t, rows: items.filter((x) => x.topic_id === t.id) }))];
  const groups = all
    .filter((g) => (filter === "all" ? true : g.topic !== null && String(g.topic.id) === filter))
    .filter((g) => (g.topic === null ? g.rows.length > 0 : g.rows.length > 0 || lead || filter !== "all"));
  const anyOpen = topics.some((t) => !tpOff[t.id]) || Object.values(acOpen).some(Boolean);
  const collapse = () => { if (anyOpen) { setTpOff(Object.fromEntries(topics.map((t) => [t.id, true]))); setAcOpen({}); } else setTpOff({}); };
  const confirm = async () => {
    if (!ask) return;
    setBusy(true);
    try { await ask.go(); } catch (e) { say((e as Error).message); }
    setBusy(false); setAsk(null);
  };

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row tm-fr">
        {topics.length > 0 && (
          <label className="tm-tsel"><span className="mu">Tema</span>
            <select className="field" value={filter} onChange={(e) => setTf(e.target.value)} aria-label="Filtro de temas">
              <option value="all">Todos os temas</option>
              {topics.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
            </select>
          </label>
        )}
        {every.length > 0 && hasAtv && (
          <label className="tm-tsel"><span className="mu">Mostrar</span>
            <select className="field" value={kf} onChange={(e) => setKf(e.target.value as "all" | "atv" | "mat")} aria-label="Filtro de tipo">
              <option value="all">Tudo</option><option value="atv">Atividades</option><option value="mat">Materiais</option>
            </select>
          </label>
        )}
        <span style={{ flex: 1 }} />
        {!lead && hasAtv && <button type="button" className="btn2 tm-sm" onClick={() => setMine(true)}><Ico d={ITEM_UI.tarefa.d} s={15} /><span>Seus trabalhos</span></button>}
        {items.length > 0 && <button type="button" className="btn2 tm-sm" onClick={collapse} aria-label={anyOpen ? "Recolher tudo" : "Expandir tudo"}><Ico d="M7 15l5-5 5 5" s={15} /><span className="tm-lbl">{anyOpen ? "Recolher tudo" : "Expandir tudo"}</span></button>}
      </div>

      {groups.map(({ topic, rows }) => {
        const open = topic === null || !tpOff[topic.id];
        return (
          <section className="tm-sec" key={topic ? topic.id : "none"}>
            {topic && (
              <div className="tm-sech">
                <button type="button" className="tm-sbt" aria-expanded={open} onClick={() => setTpOff((o) => ({ ...o, [topic.id]: open }))}>
                  <h3>{topic.name}</h3><span className="mu tm-sn2">{rows.length === 1 ? "1 item" : rows.length + " itens"}</span><span className="tm-chev"><Ico d="M6 9l6 6 6-6" s={20} /></span>
                </button>
                {lead && <Dots label={"Mais ações do tema " + topic.name} items={[
                  { label: "Renomear tema...", onClick: () => editTopic(topic) },
                  { label: "Apagar tema...", sub: "os itens ficam sem tema", danger: true, onClick: () => setAsk({
                    title: "Apagar o tema “" + topic.name + "”?", body: "Os itens deste tema ficam sem tema. Nada é apagado da turma.", cta: "Apagar tema",
                    go: async () => { await api.turmaTopicDelete(tid, topic.id); if (tf === String(topic.id)) setTf("all"); say("Tema apagado"); refresh(); } }) },
                ]} />}
              </div>
            )}
            {open && (
              <div className="tm-acl">
                {rows.map((x) => {
                  const exp = !!acOpen[x.id];
                  const atv = x.kind === "atv";
                  const menu = [
                    { label: "Mover para tema...", onClick: () => moveItem(x) },
                    ...(x.mine || owner ? [{ label: atv ? "Apagar atividade..." : "Tirar da turma...", danger: true, onClick: () => setAsk(atv ? {
                      title: "Apagar a atividade “" + x.title + "”?", body: "A atividade some da turma e do mural, e as entregas dos alunos são apagadas. Não dá para desfazer.", cta: "Apagar atividade",
                      go: async () => { await api.turmaItemDelete(tid, x.id); say("Atividade apagada"); refresh(); } } : {
                      title: "Tirar “" + x.title + "” da turma?", body: "A turma deixa de ver este material e o cartão dele some do mural. Quem já estudou o PDF guarda o que fez na própria matéria.", cta: "Tirar da turma",
                      go: async () => { await api.turmaItemDelete(tid, x.id); say("Material tirado da turma"); refresh(); } }) }] : []),
                  ];
                  return (
                    <div className={"tm-ac" + (exp ? " open" : "")} key={x.id}>
                      <div className="tm-ach">
                        <button type="button" className="tm-acb" aria-expanded={exp} onClick={() => setAcOpen((o) => ({ ...o, [x.id]: !exp }))}>
                          <ItemIcon type={x.type} />
                          <span className="tm-actw"><span className="tm-act">{x.title}</span><span className="tm-acs">{x.meta} · {when(x.at)}{x.kind === "mat" && isSaved(turmaKey(x.id)) && <DlMark m="ok" />}</span></span>
                          {atv && <span className="tm-acd"><DueChip due={x.due} late={x.my?.status === "late"} />{x.my ? <StatusPill s={x.my.status} /> : x.stats && <span className="badge tm-pill">{x.stats.done} de {x.stats.total} entregaram</span>}</span>}
                          <span className="tm-acm">{atv ? "Postada: " : "Item postado: "}{when(x.at)}</span>
                          <span className="tm-chev"><Ico d="M6 9l6 6 6-6" s={18} /></span>
                        </button>
                        {lead && <Dots label="Mais ações do item" items={menu} />}
                      </div>
                      {exp && (
                        <div className="tm-acx">
                          {atv ? (x.inst ? <p className="tm-ptx2 tm-inst">{x.inst}</p> : <p className="mu tm-small">Sem instruções.</p>) : <div className="tm-fc"><span className="tm-fct"><b>{x.title}</b><span className="mu">{ITEM_UI[x.type]?.label} · {x.meta.split(" · ").slice(1).join(" · ")}</span></span><Thumb type={x.type} video={/youtu|vimeo/i.test(x.meta)} /></div>}
                          <div className="tm-acf"><span className="mu tm-small">por {x.who.name}{x.mine ? " (você)" : ""}</span><span style={{ flex: 1 }} /><button type="button" className="btn2 tm-sm" onClick={() => setSel(x.id)}>{atv ? "Ver atividade" : "Ver material"}</button></div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {rows.length === 0 && <p className="mu ex-empty">Nada neste tema ainda.</p>}
              </div>
            )}
          </section>
        );
      })}
      {every.length === 0 && topics.length === 0 && <p className="mu ex-empty">Nada aqui ainda.{lead ? " Use o Criar para adicionar uma atividade, um material ou um tema." : " As atividades e os materiais dos líderes aparecem aqui."}</p>}
      {every.length > 0 && items.length === 0 && <p className="mu ex-empty">Nada desse tipo ainda.</p>}
      {mine && <MyWork items={every} onClose={() => setMine(false)} onOpen={(id) => { setMine(false); setSel(id); }} />}

      {ask && <Confirm title={ask.title} body={ask.body} cta={ask.cta} busy={busy} onCancel={() => !busy && setAsk(null)} onConfirm={confirm} />}
    </div>
  );
}

// ---------- detalhe ----------
function Detalhe({ tid, iid, lead, owner, back, say }: { tid: number; iid: number; lead: boolean; owner: boolean; back: () => void; say: (m: string) => void }) {
  const [d, setD] = useState<TItemDetail | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [study, setStudy] = useState(false);
  const atv = d?.kind === "atv";
  useEffect(() => { setD(null); setErr(""); api.turmaItem(tid, iid).then(setD).catch((e) => setErr((e as Error).message)); }, [tid, iid]);

  const backBtn = <button type="button" className="lk ex-bk" onClick={back}><Ico d={TI.back} s={16} />Atividades</button>;
  if (err) return <div className="tm-det">{backBtn}<p className="err" role="alert">{err}</p></div>;
  if (!d) return <div className="tm-det">{backBtn}<p className="mu ex-empty" role="status">Carregando...</p></div>;

  const canRemove = lead && (d.mine || owner);
  const remove = async () => {
    setBusy(true);
    try { await api.turmaItemDelete(tid, d.id); say(d.kind === "atv" ? "Atividade apagada" : "Material tirado da turma"); back(); } catch (e) { say((e as Error).message); setBusy(false); setAsk(false); }
  };
  const open = () => openItem(tid, d.id, say);

  return (
    <div className="tm-det">
      {backBtn}
      <div className="tm-dh">
        <ItemIcon type={d.type} big />
        <div><h2 className="tm-dt">{d.title}</h2><p className="mu tm-dm">{ITEM_UI[d.type]?.label} · por {d.who.name}{d.mine ? " (você)" : ""} · {when(d.at)}</p></div>
        {canRemove && <Dots label={atv ? "Mais ações da atividade" : "Mais ações do material"} items={[{ label: atv ? "Apagar atividade..." : "Tirar da turma...", danger: true, onClick: () => setAsk(true) }]} />}
      </div>

      {d.kind === "atv" ? <TarefaDetalhe tid={tid} d={d} setD={setD} lead={lead} say={say} /> : d.type === "link" ? (
        <button type="button" className="tm-lnk" onClick={open}>
          <span className={"tm-lth" + (d.video ? " video" : "")}><Ico d={d.video ? TI.play : ITEM_UI.link.d} s={26} /></span>
          <span><b>{d.title}</b><span className="mu">{d.domain}{d.video ? " · vídeo" : ""}</span></span>
        </button>
      ) : (
        <div className="panel tm-file">
          <div className="tm-att"><Ico d={ITEM_UI[d.type]?.d || ITEM_UI.pdf.d} s={16} /><span>{d.name} · {bytes(d.size || 0)}</span></div>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button type="button" className={d.type === "pdf" ? "btn2" : "btn"} onClick={open}>{["pdf", "img", "aud"].includes(d.type) ? "Abrir" : "Baixar"}</button>
            {d.type === "pdf" && <button type="button" className="btn" onClick={() => setStudy(true)}><Ico d={TI.book} s={15} /> Estudar com o Engram</button>}
          </div>
          {d.type === "pdf" && <p className="mu tm-small">“Estudar com o Engram” põe o PDF numa matéria sua: aí dá para gerar resumo, cartões e questões.</p>}
        </div>
      )}

      {ask && <Confirm title={atv ? "Apagar a atividade “" + d.title + "”?" : "Tirar “" + d.title + "” da turma?"}
        body={atv ? "A atividade some da turma e do mural, e as entregas dos alunos são apagadas. Não dá para desfazer." : "A turma deixa de ver este material e o cartão dele some do mural. Quem já estudou o PDF guarda o que fez na própria matéria."}
        cta={atv ? "Apagar atividade" : "Tirar da turma"} busy={busy} onCancel={() => !busy && setAsk(false)} onConfirm={remove} />}
      {study && <StudyDialog tid={tid} iid={d.id} onClose={() => setStudy(false)} say={say} />}
    </div>
  );
}

// ---------- Estudar com o Engram: em qual matéria? ----------
function StudyDialog({ tid, iid, turmaName, onClose, say }: { tid: number; iid: number; turmaName?: string; onClose: () => void; say: (m: string) => void }) {
  const [list, setList] = useState<Materia[] | null>(null);
  const [sel, setSel] = useState<string>("");
  const [name, setName] = useState(turmaName || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  useEffect(() => { api.materias().then((l) => { setList(l); setSel((s) => s || "new"); }).catch((e) => { setErr((e as Error).message); setList([]); setSel("new"); }); }, []);
  useEffect(() => { // nome sugerido: o da turma
    api.turma(tid).then((t) => { setName((n) => n || t.name); setList((l) => { const m = l?.find((x) => x.name.toLowerCase() === t.name.toLowerCase()); if (m) setSel(String(m.id)); return l; }); }).catch(() => {});
  }, [tid]);
  const isNew = sel === "new";
  const go = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api.turmaItemStudy(tid, iid, isNew ? { name: name.trim() } : { materia_id: Number(sel) });
      say(r.added ? "PDF colocado na matéria “" + r.materia + "” como fonte" : "Esse PDF já era fonte da matéria “" + r.materia + "”");
      onClose();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Estudar com o Engram" onClick={(e) => e.stopPropagation()}>
        <h2>Estudar com o Engram</h2>
        <p className="mu tm-small" style={{ marginTop: -6 }}>O PDF vira uma <b>fonte</b> numa matéria sua. Depois você usa o estúdio inteiro nela: Tutor, resumo, cartões e questões, com a sua IA. O que você gerar é só seu, não da turma.</p>
        <div className="cm-lbl"><span>Em qual matéria?</span>
          {!list ? <p className="mu tm-small" role="status">Carregando suas matérias...</p> : (
            <div className="ex-pick">
              {list.map((m) => (
                <label className="ex-pk" key={m.id}><input type="radio" name="stm" checked={sel === String(m.id)} onChange={() => setSel(String(m.id))} /><span><b>{m.name}</b><span className="mu">{m.source_count === 1 ? "1 fonte" : m.source_count + " fontes"} · {m.card_count === 1 ? "1 cartão" : m.card_count + " cartões"}</span></span></label>
              ))}
              <label className="ex-pk"><input type="radio" name="stm" checked={isNew} onChange={() => setSel("new")} /><span><b>Nova matéria</b><span className="mu">criar uma matéria para esta turma</span></span></label>
            </div>
          )}
        </div>
        {isNew && <label className="cm-lbl"><span>Nome da matéria nova</span><input className="field" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={busy || !list || (isNew && !name.trim())} onClick={go}>{busy ? "Colocando..." : "Colocar como fonte"}</button></div>
      </div>
    </div>
  );
}

// ---------- janelas de tema ----------
export function TopicDialog({ tid, edit, onClose, onDone }: { tid: number; edit: TTopic | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [name, setName] = useState(edit?.name || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true); setErr("");
    try { if (edit) await api.turmaTopicRename(tid, edit.id, name.trim()); else await api.turmaTopicCreate(tid, name.trim()); onDone(edit ? "Tema renomeado" : "Tema criado"); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Tema" onClick={(e) => e.stopPropagation()}>
        <h2>{edit ? "Renomear tema" : "Novo tema"}</h2>
        <label className="cm-lbl"><span>Nome do tema</span><input className="field" autoFocus maxLength={80} placeholder="Ex.: Material de apoio" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} /></label>
        <p className="mu tm-small">Temas agrupam atividades e materiais na aba Atividades, como pastas.</p>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={busy || !name.trim()} onClick={save}>{busy ? "Salvando..." : edit ? "Salvar" : "Criar tema"}</button></div>
      </div>
    </div>
  );
}

export function MoveDialog({ tid, item, topics, onClose, onDone }: { tid: number; item: TItem; topics: TTopic[]; onClose: () => void; onDone: () => void }) {
  const [sel, setSel] = useState<number | null>(item.topic_id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const go = async () => { setBusy(true); setErr(""); try { await api.turmaItemMove(tid, item.id, sel); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Mover para tema" onClick={(e) => e.stopPropagation()}>
        <h2>Mover para tema</h2>
        <p className="mu tm-small" style={{ marginTop: -6 }}>{item.title}</p>
        <div className="ex-pick">
          {[{ id: null as number | null, name: "Sem tema" }, ...topics].map((o) => (
            <label className="ex-pk" key={String(o.id)}><input type="radio" name="mvt" checked={sel === o.id} onChange={() => setSel(o.id)} /><span><b>{o.name}</b></span></label>
          ))}
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={busy} onClick={go}>{busy ? "Movendo..." : "Mover"}</button></div>
      </div>
    </div>
  );
}

// ---------- adicionar material ----------
export function AddMaterial({ tid, topics, onClose, onDone }: { tid: number; topics: TTopic[]; onClose: () => void; onDone: (n: number) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [prev, setPrev] = useState<LinkPreview | null>(null);
  const [prevBusy, setPrevBusy] = useState(false);
  const [topic, setTopic] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  useEsc(onClose, busy);

  const lk = link.trim();
  const linkOk = LINK_OK.test(lk);
  useEffect(() => {
    setPrev(null);
    if (!linkOk) { setPrevBusy(false); return; }
    let live = true;
    setPrevBusy(true);
    const h = window.setTimeout(() => {
      api.turmaLinkPreview(lk).then((p) => { if (live) { setPrev(p); setPrevBusy(false); } }).catch(() => { if (live) setPrevBusy(false); });
    }, 500);
    return () => { live = false; window.clearTimeout(h); };
  }, [lk, linkOk]);

  const onFile = (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_MB * 1048576) { setErr("O arquivo passa do limite de " + MAX_MB + " MB."); return; }
    setErr(""); setFile(f);
  };
  const none = !file && !linkOk;
  const add = async () => {
    setBusy(true); setErr(""); setPct(0);
    const tp = topic ? Number(topic) : null;
    let n = 0;
    try {
      if (file) { await uploadTurmaFile(tid, file, msg, tp, setPct); n++; }
      if (linkOk) { await api.turmaItemLink(tid, { url: lk, title: prev?.title || "", message: n ? "" : msg, topic_id: tp }); n++; }
      onDone(n);
    } catch (e) { setErr((e as Error).message); setBusy(false); if (n) onDone(n); }
  };

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Adicionar material" onClick={(e) => e.stopPropagation()}>
        <h2>Adicionar material</h2>
        {!file
          ? <button type="button" className="tm-drop" onClick={() => pick.current?.click()} disabled={busy}><Ico d={TI.upload} s={22} /><b>Escolher arquivo</b><span className="mu">PDF, imagem, Word, PowerPoint, planilha ou áudio · até {MAX_MB} MB</span></button>
          : <div className="tm-att"><Ico d={TI.upload} s={16} /><span>{file.name} · {bytes(file.size)}</span><button type="button" className="more" aria-label="Tirar arquivo" disabled={busy} onClick={() => setFile(null)}><Ico d={TI.x} s={14} /></button></div>}
        <input ref={pick} type="file" accept={ACCEPT} hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <label className="cm-lbl"><span>Ou cole um link</span><input className="field" placeholder="https://..." value={link} disabled={busy} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setLink(e.target.value)} /></label>
        {linkOk && (prevBusy ? <p className="mu tm-small" role="status">Buscando a prévia do link...</p> : prev && (
          <div className="tm-lnk sm"><span className={"tm-lth" + (prev.video ? " video" : "")}><Ico d={prev.video ? TI.play : ITEM_UI.link.d} s={18} /></span><span><b>{prev.title}</b><span className="mu">{prev.domain}{prev.video ? " · vídeo" : ""}</span></span></div>
        ))}
        {topics.length > 0 && (
          <label className="cm-lbl"><span>Tema <span className="cm-opt">(opcional)</span></span>
            <select className="field" value={topic} disabled={busy} onChange={(e) => setTopic(e.target.value)}>
              <option value="">Sem tema</option>
              {topics.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
            </select>
          </label>
        )}
        <label className="cm-lbl"><span>Mensagem no mural <span className="cm-opt">(opcional)</span></span><input className="field" placeholder="Ex.: comecem por aqui" maxLength={2000} value={msg} disabled={busy} onChange={(e) => setMsg(e.target.value)} /></label>
        <p className="mu tm-small">Todo mundo da turma pode abrir o material. Ele aparece no mural.</p>
        {busy && file && <div className="en-pg" aria-label="Enviando"><i style={{ width: Math.round(pct * 100) + "%" }} /></div>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={none || busy} onClick={add}>{busy ? "Enviando..." : "Adicionar"}</button></div>
      </div>
    </div>
  );
}
