import { useEffect, useRef, useState } from "react";
import { api, EnAudio, EnCollection, EnText, uploadLesson } from "../api";
import { Dots, Ico, IC } from "../components";
import { fmt, lesson, LessonItem, useLesson } from "./lesson";
import { AUD_NOT_SAVED, DlInfo, isSaved, mediaKey } from "../downloads";
import { DlMark } from "../DlButton";
import { isOffline, notify, useNet } from "../offline";

export const PLAY = "M8 5v14l11-7z";
const PAUSE = "M7 6h3v12H7z M14 6h3v12h-3z";
const NEXT = "M6 5v14l9-7z M17 5v14";
const BACK5 = "M3 12a9 9 0 1 0 3-6.7 M3 4v5h5";
export const WAVE = "M3 12h2 M7 8v8 M11 5v14 M15 9v6 M19 11v2";
export const LINK = "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1";
const CHECK = "M5 12.5l4.5 4.5L19 7.5";
const UP = "M12 19V5 M6 11l6-6 6 6";
const DN = "M12 5v14 M6 13l6 6 6-6";
const SPIN = "M12 3a9 9 0 1 0 9 9";

const natural = (a: string, b: string) => a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
export const colName = (cols: EnCollection[], id: number | null) => (id ? cols.find((c) => c.id === id)?.name || "Coleção" : "Sem coleção");
export const asQueue = (l: EnAudio[], cols: EnCollection[]): LessonItem[] => l.map((a) => ({ ...a, group: colName(cols, a.collection_id) }));

function useEsc(fn: () => void, off = false) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !off) fn(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
}

/** Sem internet, a fila só leva os áudios baixados. */
export function playable<T extends { url: string }>(q: T[]): T[] { return isOffline() ? q.filter((x) => isSaved(mediaKey(x.url))) : q; }
/** "Ouvir tudo": sem internet toca só os baixados; se nenhum, avisa. */
export function playAll(q: LessonItem[]) {
  const p = playable(q);
  if (!p.length) { notify(AUD_NOT_SAVED); return; }
  lesson.play(p, 0);
}

/** Uma linha de áudio: tocar/pausar, nome, duração, texto ligado e onde parou. */
export function AudRow({ a, queue, order, menu, dl }: {
  a: EnAudio; queue: LessonItem[];
  order?: { first: boolean; last: boolean; up: () => void; down: () => void };
  menu: { label: string; sub?: string; danger?: boolean; onClick: () => void }[];
  dl?: DlInfo;
}) {
  useNet();
  const ls = useLesson();
  const key = mediaKey(a.url);
  const saved = isSaved(key);
  const blocked = isOffline() && !saved; // sem internet e não baixado: não dá para tocar
  const isCur = !!ls && ls.q[ls.i]?.id === a.id;
  const playing = isCur && ls!.on;
  const pos = isCur ? ls!.t : a.pos;
  const dur = (isCur && ls!.d) || a.dur;
  const heard = a.done || (!!dur && pos >= dur - 1);
  const play = () => {
    if (isCur) { lesson.toggle(); return; }
    if (blocked) { notify(AUD_NOT_SAVED); return; }
    const q = playable(queue);
    const i = q.findIndex((x) => x.id === a.id);
    lesson.play(q, Math.max(0, i));
  };
  const m = dl ? dl.mark(key) : "";
  return (
    <div className="ex-li ap-row" role="listitem">
      <button type="button" className={"ap-pl" + (isCur ? " on" : "") + (blocked ? " dimx" : "")} aria-label={(playing ? "Pausar " : "Tocar ") + a.name} onClick={play}>
        {isCur && ls!.loading ? <span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span> : <Ico d={playing ? PAUSE : PLAY} s={16} />}
      </button>
      <span className="ex-lt ap-lt">
        <span className="ex-ltt">{a.name}{heard && <span className="badge ok"><Ico d={CHECK} s={12} />Ouvido</span>}</span>
        <span className="mu ex-meta">
          {dur ? fmt(dur) : "--:--"} · {a.text_id ? <span className="ap-ln"><Ico d={LINK} s={12} />{a.text_title}</span> : "sem texto ligado"}
          {pos > 1 && (!dur || pos < dur - 1) && <> · parou em {fmt(pos)}</>}
          {dl && <DlMark m={m} pct={dl.live?.curPct} size={dl.state === "nd" ? a.size : undefined} fresh={dl.state === "new" && !saved && !m} />}
        </span>
      </span>
      {order && (
        <span className="ex-ord">
          <button type="button" className="more" aria-label={`Subir ${a.name}`} disabled={order.first} onClick={order.up}><Ico d={UP} s={15} /></button>
          <button type="button" className="more" aria-label={`Descer ${a.name}`} disabled={order.last} onClick={order.down}><Ico d={DN} s={15} /></button>
        </span>
      )}
      <Dots label={"Mais ações de " + a.name} items={menu} />
    </div>
  );
}

/** Tocador fixo embaixo da tela. */
export function LessonBar() {
  const ls = useLesson();
  const pg = useRef<HTMLDivElement>(null);
  useEffect(() => { document.body.classList.toggle("has-ap", !!ls); return () => document.body.classList.remove("has-ap"); }, [ls]);
  if (!ls) return null;
  const a = ls.q[ls.i];
  if (!a) return null;
  const d = ls.d || a.dur;
  const sub = [a.group, a.text_title, ls.q.length > 1 ? `${ls.i + 1} de ${ls.q.length} na fila` : ""].filter(Boolean).join(" · ");
  const seek = (e: React.MouseEvent) => { const r = pg.current!.getBoundingClientRect(); lesson.seek((e.clientX - r.left) / r.width); };
  return (
    <div className="ap-dock">
      <div className="ap-bar" role="region" aria-label="Tocando agora">
        <button type="button" className="ap-big" aria-label={ls.on ? "Pausar" : "Tocar"} onClick={() => (ls.err ? lesson.retry() : lesson.toggle())}>
          {ls.loading && !ls.err ? <span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={18} /></span> : <Ico d={ls.on ? PAUSE : PLAY} s={18} />}
        </button>
        <div className="ap-tx">
          <b>{a.name}</b>
          {ls.err ? <span className="ap-err" role="alert">{ls.err} <button type="button" className="lk" onClick={() => lesson.retry()}>Tentar de novo</button></span> : <span className="mu">{sub}</span>}
          <div className="ap-pg" ref={pg} onClick={seek} role="slider" aria-label="Posição do áudio" aria-valuemin={0} aria-valuemax={Math.round(d)} aria-valuenow={Math.round(ls.t)} tabIndex={0}
            onKeyDown={(e) => { if (e.key === "ArrowLeft") lesson.back(); if (e.key === "ArrowRight" && d) lesson.seek(Math.min(1, (ls.t + 5) / d)); }}>
            <i style={{ width: (d ? Math.min(100, (ls.t / d) * 100) : 0) + "%" }} />
          </div>
        </div>
        <span className="mono ap-t">{fmt(ls.t)} / {d ? fmt(d) : "--:--"}</span>
        <button type="button" className="more" aria-label="Voltar 5 segundos" title="Voltar 5 segundos" onClick={() => lesson.back()}><Ico d={BACK5} s={17} /></button>
        <button type="button" className="spk ap-rate" aria-label="Velocidade" title="Velocidade" onClick={() => lesson.rate()}>{ls.rate === 1 ? "1x" : "0,75x"}</button>
        <button type="button" className="more" aria-label="Próximo da fila" title="Próximo da fila" disabled={ls.i + 1 >= ls.q.length} onClick={() => lesson.next()}><Ico d={NEXT} s={17} /></button>
        <button type="button" className="more" aria-label="Fechar o tocador" title="Fechar o tocador" onClick={() => lesson.close()}><Ico d={IC.x} s={16} /></button>
      </div>
    </div>
  );
}

/** Nome a partir do arquivo: "Licao_004.mp3" → "Lição 004". */
const nameOf = (f: string) => {
  const s = f.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().replace(/\blicao\b/i, "Lição").replace(/\blicoes\b/i, "Lições");
  return s ? s[0].toUpperCase() + s.slice(1) : "";
};
const nums = (s: string) => (s.match(/\d+/g) || []).map(Number);
const mb = (n: number) => (n / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " MB";

function durOf(f: File): Promise<number> {
  return new Promise((res) => {
    const u = URL.createObjectURL(f);
    const a = new Audio();
    const done = (v: number) => { URL.revokeObjectURL(u); res(Number.isFinite(v) ? v : 0); };
    a.preload = "metadata";
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    window.setTimeout(() => done(a.duration || 0), 8000);
    a.src = u;
  });
}

export function AddAudio({ cols, texts, inCol, onClose, onDone }: { cols: EnCollection[]; texts: EnText[]; inCol: number; onClose: () => void; onDone: (a: EnAudio) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [dur, setDur] = useState(0);
  const [name, setName] = useState("");
  const [col, setCol] = useState(String(inCol || 0));
  const [tid, setTid] = useState("0");
  const [prog, setProg] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const fileIn = useRef<HTMLInputElement>(null);
  const busy = prog !== null;
  useEsc(onClose, busy);
  useEffect(() => { fileIn.current?.click(); }, []);

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    setErr("");
    if (f.size > 80 * 1048576) { setErr("Esse arquivo passa de 80 MB. Use um MP3 ou M4A."); return; }
    setFile(f); setDur(0); setName((n) => (n && file && n !== nameOf(file.name) ? n : nameOf(f.name)));
    setDur(await durOf(f));
  };
  const cid = Number(col) || 0;
  const opts = texts.filter((t) => (t.collection_id || 0) === cid).sort((a, b) => (cid ? a.ord - b.ord : natural(a.title, b.title)));
  const n = file ? nums(file.name.replace(/\.[a-z0-9]{2,4}$/i, "")) : [];
  const sug = n.length ? opts.find((t) => nums(t.title).includes(n[n.length - 1])) : undefined;
  const send = async () => {
    if (!file) return;
    setProg(0); setErr("");
    try { onDone(await uploadLesson(file, { name: name.trim() || nameOf(file.name), collection_id: cid, text_id: Number(tid) || 0, dur }, setProg)); }
    catch (e) { setErr((e as Error).message); setProg(null); }
  };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="aud-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="aud-t">Adicionar áudio</h2>
        <input ref={fileIn} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.webm" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
        {file ? (
          <div className="en-file"><Ico d={WAVE} s={18} /><span><b>{file.name}</b><br /><span className="mu">{mb(file.size)}{dur ? " · " + fmt(dur) : ""}</span></span>
            <button className="more" aria-label="Trocar arquivo" disabled={busy} onClick={() => fileIn.current?.click()}><Ico d={IC.x} s={16} /></button></div>
        ) : (
          <button type="button" className="en-opt" onClick={() => fileIn.current?.click()}><Ico d={WAVE} s={20} /><span><b>Escolher o arquivo de áudio</b><br /><span className="mu">MP3, M4A, WAV, OGG ou WEBM, até 80 MB</span></span></button>
        )}
        {file && (
          <>
            <label className="cm-lbl"><span>Nome</span><input className="field" value={name} maxLength={255} disabled={busy} onChange={(e) => setName(e.target.value)} /></label>
            <label className="cm-lbl"><span>Coleção <span className="cm-opt">(opcional)</span></span>
              <select className="field" value={col} disabled={busy} onChange={(e) => { setCol(e.target.value); setTid("0"); }}>
                <option value="0">Sem coleção</option>
                {cols.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
              </select>
            </label>
            <label className="cm-lbl"><span>Ligar ao texto da lição <span className="cm-opt">(opcional)</span></span>
              <select className="field" value={tid} disabled={busy} onChange={(e) => setTid(e.target.value)}>
                <option value="0">Nenhum texto</option>
                {opts.map((t) => <option key={t.id} value={String(t.id)}>{t.title}</option>)}
              </select>
            </label>
            {sug && tid !== String(sug.id) && !busy && <p className="ex-sug2"><Ico d={LINK} s={14} /><span>Pelo número do arquivo, parece ser: <b>{sug.title}</b></span><button type="button" className="lk" onClick={() => setTid(String(sug.id))}>Ligar</button></p>}
          </>
        )}
        {busy && <div className="stack" style={{ gap: 6 }} role="status" aria-live="polite"><span className="mu" style={{ fontSize: 13 }}>{prog! < 1 ? `Enviando... ${Math.round(prog! * 100)}%` : "Salvando..."}</span><div className="en-pg"><i style={{ width: Math.round(prog! * 100) + "%" }} /></div></div>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button className="btn" disabled={!file || busy} onClick={send}>{busy ? "Enviando..." : "Adicionar"}</button></div>
      </div>
    </div>
  );
}

export function LinkDlg({ a, texts, onClose, onDone }: { a: EnAudio; texts: EnText[]; onClose: () => void; onDone: (a: EnAudio) => void }) {
  const opts = texts.filter((t) => (t.collection_id || 0) === (a.collection_id || 0)).sort((x, y) => (a.collection_id ? x.ord - y.ord : natural(x.title, y.title)));
  const [to, setTo] = useState(a.text_id || 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const save = async () => { setBusy(true); setErr(""); try { onDone(await api.enAudPatch(a.id, { text_id: to })); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-label="Ligar a um texto" onClick={(e) => e.stopPropagation()}>
        <h2>Ligar “{a.name}” a um texto</h2>
        <p className="mu" style={{ margin: 0, fontSize: 13 }}>Na lista de áudios aparece a qual texto ele pertence.</p>
        <div className="ex-pick" role="radiogroup">
          {opts.map((t) => <label key={t.id} className="ex-pk"><input type="radio" name="lk" checked={to === t.id} onChange={() => setTo(t.id)} /><span><b>{t.title}</b></span></label>)}
          <label className="ex-pk"><input type="radio" name="lk" checked={!to} onChange={() => setTo(0)} /><span><b>Nenhum texto</b><span className="mu">fica só na lista de áudios</span></span></label>
        </div>
        {!opts.length && <p className="mu" style={{ margin: 0, fontSize: 13 }}>{a.collection_id ? "Esta coleção ainda não tem textos." : "Não há textos soltos. Para ligar a um texto de uma coleção, mova o áudio para ela."}</p>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button className="btn" disabled={busy || to === (a.text_id || 0)} onClick={save}>{busy ? "Salvando..." : "Salvar"}</button></div>
      </div>
    </div>
  );
}

export function AudMove({ a, cols, onClose, onDone }: { a: EnAudio; cols: EnCollection[]; onClose: () => void; onDone: (a: EnAudio) => void }) {
  const opts = cols.filter((c) => c.id !== a.collection_id);
  const [to, setTo] = useState<number>(opts.length ? opts[0].id : 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const save = async () => { setBusy(true); setErr(""); try { onDone(await api.enAudPatch(a.id, { collection_id: to })); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-label="Mover áudio" onClick={(e) => e.stopPropagation()}>
        <h2>Mover “{a.name}”</h2>
        <div className="ex-pick" role="radiogroup">
          {opts.map((c) => <label key={c.id} className="ex-pk"><input type="radio" name="am" checked={to === c.id} onChange={() => setTo(c.id)} /><span><b>{c.name}</b></span></label>)}
          {a.collection_id && <label className="ex-pk"><input type="radio" name="am" checked={to === 0} onChange={() => setTo(0)} /><span><b>Sem coleção</b></span></label>}
        </div>
        {a.text_id && <p className="mu" style={{ margin: 0, fontSize: 13 }}>O áudio deixa de estar ligado a “{a.text_title}”, porque o texto fica na outra coleção.</p>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button className="btn" disabled={busy || (!opts.length && !a.collection_id)} onClick={save}>{busy ? "Movendo..." : "Mover"}</button></div>
      </div>
    </div>
  );
}

export function AudRename({ a, onClose, onDone }: { a: EnAudio; onClose: () => void; onDone: (a: EnAudio) => void }) {
  const [v, setV] = useState(a.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const save = async () => { if (!v.trim()) return; setBusy(true); setErr(""); try { onDone(await api.enAudPatch(a.id, { name: v.trim() })); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-label="Renomear áudio" onClick={(e) => e.stopPropagation()}>
        <h2>Renomear áudio</h2>
        <label className="cm-lbl"><span>Nome</span><input className="field" autoFocus value={v} maxLength={255} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button className="btn" disabled={busy || !v.trim()} onClick={save}>{busy ? "Salvando..." : "Salvar"}</button></div>
      </div>
    </div>
  );
}
