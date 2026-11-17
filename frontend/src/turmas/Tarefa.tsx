import { useRef, useState } from "react";
import { api, submitTurmaWork, TItem, TItemDetail, TSubFile, TTopic, TWho } from "../api";
import { Confirm, Ico } from "../components";
import { useMe } from "../profile/me";
import { dueWhen, ITEM_UI, plural, StatusPill, TAv, TI, useEsc, when } from "./shared";

const MAX_MB = 25;
const MAX_FILES = 5;
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp3,.m4a,.wav,.ogg,.webm";
const bytes = (n: number) => (n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1).replace(".", ",") + " MB");

/** Abre um arquivo numa aba nova. A aba abre já no clique (senão o navegador bloqueia) e recebe o endereço depois. */
export function openWith(get: () => Promise<{ url: string }>, fail: (m: string) => void) {
  const w = window.open("about:blank", "_blank");
  if (w) w.opener = null;
  get().then((r) => { if (w) w.location.href = r.url; else window.location.href = r.url; }).catch((e) => { w?.close(); fail((e as Error).message); });
}

/** Chip do prazo na lista e no mural. Fica vermelho quando venceu sem entrega. */
export function DueChip({ due, late }: { due?: string | null; late?: boolean }) {
  if (!due) return <span className="tm-due mu">Sem prazo</span>;
  return <span className={"tm-due" + (late ? " late" : "")}><Ico d="M12 7v5l3 2 M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" s={13} />Entrega: {dueWhen(due)}</span>;
}

const two = (n: number) => String(n).padStart(2, "0");
const localInput = (d: Date) => d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "T" + two(d.getHours()) + ":" + two(d.getMinutes());
function endOfDay(plus: number) { const d = new Date(); d.setDate(d.getDate() + plus); d.setHours(23, 59, 0, 0); return d; }
function nextFriday() { const d = new Date(); const add = ((5 - d.getDay() + 7) % 7) || 7; return endOfDay(add); }

// ---------- nova atividade ----------
export function NewTarefa({ tid, topics, onClose, onDone }: { tid: number; topics: TTopic[]; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [inst, setInst] = useState("");
  const [chip, setChip] = useState<"none" | "tom" | "fri" | "pick">("none");
  const [pick, setPick] = useState(localInput(endOfDay(3)));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const due = (): Date | null => (chip === "tom" ? endOfDay(1) : chip === "fri" ? nextFriday() : chip === "pick" ? new Date(pick) : null);
  const d = due();
  const bad = chip === "pick" && (isNaN(new Date(pick).getTime()) || new Date(pick).getTime() <= Date.now());
  const go = async () => {
    setBusy(true); setErr("");
    try { await api.turmaTarefa(tid, { title: title.trim(), inst: inst.trim(), due: d ? d.toISOString() : null, topic_id: topic ? Number(topic) : null }); onDone(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const chips: { id: typeof chip; label: string }[] = [{ id: "none", label: "Sem prazo" }, { id: "tom", label: "Amanhã 23:59" }, { id: "fri", label: "Sexta 23:59" }, { id: "pick", label: "Escolher data" }];
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Nova atividade" onClick={(e) => e.stopPropagation()}>
        <h2>Nova atividade</h2>
        <div className="cm-lbl"><span>Tipo</span>
          <div className="tm-types">
            <span className="tm-ty on"><Ico d={ITEM_UI.tarefa.d} s={16} />Tarefa</span>
            {["Questionário", "Revisão", "Leitura"].map((n) => <span className="tm-ty off" key={n} aria-disabled="true">{n}<small>em breve</small></span>)}
          </div>
        </div>
        <label className="cm-lbl"><span>Título</span><input className="field" autoFocus maxLength={200} placeholder="Ex.: Lista 3 - Normalização" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        {topics.length > 0 && (
          <label className="cm-lbl"><span>Tema <span className="cm-opt">(opcional)</span></span>
            <select className="field" value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">Sem tema</option>
              {topics.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
            </select>
          </label>
        )}
        <label className="cm-lbl"><span>Instruções <span className="cm-opt">(opcional)</span></span><textarea className="field" rows={3} maxLength={4000} placeholder="O que os alunos devem fazer e entregar" value={inst} onChange={(e) => setInst(e.target.value)} /></label>
        <div className="cm-lbl"><span>Prazo</span>
          <div className="tm-chips" role="radiogroup" aria-label="Prazo">
            {chips.map((c) => <button type="button" role="radio" aria-checked={chip === c.id} className={"tm-chip" + (chip === c.id ? " on" : "")} key={c.id} onClick={() => setChip(c.id)}>{c.label}</button>)}
          </div>
          {chip === "pick" && <input className="field" type="datetime-local" aria-label="Data e hora do prazo" min={localInput(new Date())} value={pick} onChange={(e) => setPick(e.target.value)} />}
          {chip === "pick" && bad && <span className="err" role="alert">Escolha uma data e hora no futuro.</span>}
        </div>
        <p className="mu tm-small">Aparece no mural e na lista da turma.</p>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={busy || !title.trim() || bad} onClick={go}>{busy ? "Criando..." : "Criar atividade"}</button></div>
      </div>
    </div>
  );
}

// ---------- Seus trabalhos (aluno) ----------
export function MyWork({ items, onClose, onOpen }: { items: TItem[]; onClose: () => void; onOpen: (id: number) => void }) {
  const [tab, setTab] = useState<"pend" | "late" | "sent">("pend");
  useEsc(onClose);
  const atv = items.filter((x) => x.kind === "atv" && x.my);
  const of = (t: typeof tab) => atv.filter((x) => (t === "sent" ? x.my!.status === "sent" || x.my!.status === "sent_late" : x.my!.status === t));
  const rows = of(tab);
  const empty = { pend: "Nada pendente. Bom trabalho!", late: "Nada atrasado.", sent: "Nada entregue ainda." }[tab];
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Seus trabalhos" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><h2>Seus trabalhos</h2><button type="button" className="more" aria-label="Fechar" onClick={onClose}><Ico d={TI.x} s={16} /></button></div>
        <div className="tabs" role="tablist">
          {([["pend", "Pendentes"], ["late", "Atrasadas"], ["sent", "Entregues"]] as const).map(([id, l]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{l} · {of(id).length}</button>
          ))}
        </div>
        <div className="tm-mw">
          {rows.map((x) => (
            <button type="button" className="tm-mwr" key={x.id} onClick={() => onOpen(x.id)}>
              <span className="tm-mwt"><b>{x.title}</b><DueChip due={x.due} late={x.my!.status === "late"} /></span>
              <StatusPill s={x.my!.status} />
            </button>
          ))}
          {rows.length === 0 && <p className="mu ex-empty">{empty}</p>}
        </div>
      </div>
    </div>
  );
}

// ---------- detalhe da atividade ----------
function FileRow({ f, open }: { f: TSubFile; open?: () => void }) {
  const inner = <><Ico d={ITEM_UI[f.type]?.d || ITEM_UI.pdf.d} s={16} /><span>{f.name} · {bytes(f.size)}</span></>;
  return open ? <button type="button" className="tm-att tm-attb" onClick={open}>{inner}</button> : <div className="tm-att">{inner}</div>;
}

export function TarefaDetalhe({ tid, d, setD, lead, say }: { tid: number; d: TItemDetail; setD: (x: TItemDetail) => void; lead: boolean; say: (m: string) => void }) {
  const late = !!d.due && new Date(d.due).getTime() < Date.now();
  return (
    <>
      <div className="tm-tdue"><DueChip due={d.due} late={late && !lead && d.my?.status === "late"} />{late && <span className="mu tm-small">Prazo encerrado</span>}</div>
      <div className="tm-tcols">
        <div className="panel tm-tinst"><span className="mono ex-sec">INSTRUÇÕES</span>{d.inst ? <p className="tm-ptx2">{d.inst}</p> : <p className="mu">Sem instruções.</p>}</div>
        {lead ? <Entregas tid={tid} d={d} say={say} /> : d.my && <SeuTrabalho tid={tid} d={d} setD={setD} say={say} />}
      </div>
    </>
  );
}

function SeuTrabalho({ tid, d, setD, say }: { tid: number; d: TItemDetail; setD: (x: TItemDetail) => void; say: (m: string) => void }) {
  const { me } = useMe();
  const my = d.my!;
  const sent = my.status === "sent" || my.status === "sent_late";
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState("");
  const [ask, setAsk] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const addFiles = (l: FileList | null) => {
    if (!l) return;
    const add = Array.from(l);
    if (add.some((f) => f.size > MAX_MB * 1048576)) { setErr("Um arquivo passa do limite de " + MAX_MB + " MB."); return; }
    if (files.length + add.length > MAX_FILES) { setErr("Dá para entregar até " + MAX_FILES + " arquivos."); return; }
    setErr(""); setFiles([...files, ...add]);
  };
  const send = async () => {
    setBusy(true); setErr(""); setPct(0);
    try { const r = await submitTurmaWork(tid, d.id, text.trim(), files, setPct); setD({ ...d, my: r }); say("Trabalho entregue"); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const cancel = async () => {
    setBusy(true);
    try { const r = await api.turmaSubCancel(tid, d.id); setD({ ...d, my: r }); setText(""); setFiles([]); say("Entrega cancelada"); } catch (e) { say((e as Error).message); }
    setBusy(false); setAsk(false);
  };
  return (
    <div className="panel tm-work">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><h3 style={{ margin: 0 }}>Seu trabalho</h3><StatusPill s={my.status} /></div>
      {sent ? (
        <>
          {my.files.map((f) => <FileRow key={f.n} f={f} open={() => openWith(() => api.turmaSubOpen(tid, d.id, me?.id ?? 0, f.n), say)} />)}
          {my.text && <p className="tm-ptx2">{my.text}</p>}
          <p className="mu tm-small">Entregue {when(my.at || "")}. O líder já pode ver.</p>
          <button type="button" className="btn2" disabled={busy} onClick={() => setAsk(true)}>Cancelar entrega</button>
          {ask && <Confirm title="Cancelar a entrega?" body="O que você entregou é apagado e a atividade volta a ficar pendente. Você pode entregar de novo." cta="Cancelar entrega" busy={busy} onCancel={() => !busy && setAsk(false)} onConfirm={cancel} />}
        </>
      ) : (
        <>
          {my.status === "late" && <p className="mu tm-small">O prazo acabou, mas você ainda pode entregar. Vai aparecer como entregue com atraso.</p>}
          {files.map((f, i) => (
            <div className="tm-att" key={i}><Ico d={TI.upload} s={16} /><span>{f.name} · {bytes(f.size)}</span><button type="button" className="more" aria-label={"Tirar " + f.name} disabled={busy} onClick={() => setFiles(files.filter((_, j) => j !== i))}><Ico d={TI.x} s={14} /></button></div>
          ))}
          {files.length < MAX_FILES && <button type="button" className="btn2" disabled={busy} onClick={() => pick.current?.click()}><Ico d={TI.plus} s={15} /> Adicionar arquivo</button>}
          <input ref={pick} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          <textarea className="field" rows={3} maxLength={5000} placeholder="Escreva um texto (opcional)" aria-label="Texto da entrega" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
          {busy && files.length > 0 && <div className="en-pg" aria-label="Enviando"><i style={{ width: Math.round(pct * 100) + "%" }} /></div>}
          {err && <p className="err" role="alert">{err}</p>}
          <button type="button" className="btn" disabled={busy || (!text.trim() && files.length === 0)} onClick={send}>{busy ? "Entregando..." : "Entregar"}</button>
        </>
      )}
    </div>
  );
}

function Entregas({ tid, d, say }: { tid: number; d: TItemDetail; say: (m: string) => void }) {
  const subs = d.subs || [];
  const [open, setOpen] = useState<number | null>(null);
  const done = subs.filter((x) => x.at).length;
  const person = (w: TWho) => <><TAv a={w.avatar} name={w.name} /><span className="tm-en-n">{w.name}</span></>;
  return (
    <div className="panel tm-work">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><h3 style={{ margin: 0 }}>Entregas</h3><span className="mu">{done} de {subs.length} entregaram</span></div>
      {subs.length === 0 && <p className="mu">Ninguém além dos líderes na turma ainda.</p>}
      <div className="tm-en">
        {subs.map((x) => {
          const can = !!x.at;
          const exp = open === x.who.id;
          return (
            <div className={"tm-enr" + (exp ? " open" : "")} key={x.who.id}>
              <button type="button" className="tm-enb" disabled={!can} aria-expanded={can ? exp : undefined} onClick={() => setOpen(exp ? null : x.who.id)}>
                {person(x.who)}<StatusPill s={x.status} />{can && <span className="tm-chev"><Ico d="M6 9l6 6 6-6" s={16} /></span>}
              </button>
              {exp && (
                <div className="tm-enx">
                  <span className="mu tm-small">Entregue {when(x.at || "")} · {plural(x.files.length, "arquivo", "arquivos")}</span>
                  {x.files.map((f) => <FileRow key={f.n} f={f} open={() => openWith(() => api.turmaSubOpen(tid, d.id, x.who.id, f.n), say)} />)}
                  {x.text && <p className="tm-ptx2">{x.text}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

