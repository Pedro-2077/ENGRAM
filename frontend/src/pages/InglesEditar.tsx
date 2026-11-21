import { useEffect, useRef, useState } from "react";
import { isOffline, pendingEdit, usePending } from "../offline";
import { UP_ICON, UpChip } from "../OfflineBits";
import { api, EnSentence, EnText, MediaRef } from "../api";
import { Confirm, Ico, IC } from "../components";
import { go } from "../router";
import { AudioField } from "../cards/AudioField";
import { AudioPanel, SuggestConfirm, TermsPanel, useMapper } from "../en/MapSentence";
import { BOLD, HighlightsPanel, HLIC } from "../en/Highlights";
import { marksApi, NO_MARKS, SMarks } from "../en/marksApi";
import { FindDlg, FindSt } from "./InglesTexto";

const DOC = "M5 6h14 M5 11h14 M5 16h9";
const LINK = "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1";
const MIC = "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3";
const WARN = "M12 3 2 20h20z M12 10v4 M12 17v.01";
const JOIN = "M12 4v10 M7.5 9.5 12 14l4.5-4.5 M5 19h14";
const PLUS = "M12 5v14 M5 12h14";
const INFO = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5.5 M12 7.6v.4";
const WHY = {
  frase: "O texto, a tradução e o seu áudio desta frase.",
  termos: "Ligue cada palavra em inglês à tradução dela. No leitor, tocar numa palavra acende o par.",
  audio: "Diz onde cada palavra começa no seu áudio. No leitor, a palavra acende enquanto toca, e tocar nela leva o áudio até ali.",
  des: "O que você marcou nesta frase, lendo ou aqui. Toque numa palavra e depois em outra para pegar o trecho.",
};
const has = (t: (number | null)[]) => t.some((x) => x !== null && x !== undefined);

// "Como fica no leitor": um exemplo pequeno que funciona
const PE = ["Every", "morning,", "Emma", "walks", "to", "a", "small", "park."];
const PP = ["Todas", "as", "manhãs,", "Emma", "caminha", "até", "um", "pequeno", "parque."];
const PT = [{ e: [0, 1], p: [0, 1, 2] }, { e: [3, 4], p: [4, 5] }, { e: [6, 7], p: [7, 8] }];
function HowItLooks({ kind }: { kind: "termos" | "audio" }) {
  const [w, setW] = useState(-1);
  const [k, setK] = useState(-1);
  const t = useRef<number>(0);
  useEffect(() => () => window.clearInterval(t.current), []);
  const run = (from: number) => {
    window.clearInterval(t.current); setK(from);
    t.current = window.setInterval(() => setK((x) => { if (x + 1 >= PE.length) { window.clearInterval(t.current); return -1; } return x + 1; }), 420);
  };
  const act = w >= 0 ? PT.findIndex((x) => x.e.includes(w)) : -1;
  return (
    <div className="ex-pv" role="region" aria-label="Como fica no leitor">
      <div className="row" style={{ justifyContent: "space-between" }}><span className="mono">COMO FICA NO LEITOR</span>
        {kind === "audio" && <button type="button" className="btn2 ex-pvb" onClick={() => run(0)}><Ico d={IC.play} s={14} />{k >= 0 ? "Tocando..." : "Ouvir"}</button>}</div>
      <div className="ex-pvs" lang="en">{PE.map((x, i) => {
        const c = PT.findIndex((p) => p.e.includes(i));
        const cls = "pv-w" + (c >= 0 ? " mp m" + (c + 1) : "") + (kind === "termos" && c === act ? " act" : "") + (kind === "audio" && k >= 0 ? (i < k ? " said" : i === k ? " cur" : "") : "");
        return <button key={i} type="button" className={cls} onClick={() => (kind === "termos" ? setW(i) : run(i))}>{x}</button>;
      })}</div>
      {kind === "termos" && <div className="ex-pvt">{PP.map((x, j) => <span key={j} className={"pv-p" + (act >= 0 && PT[act].p.includes(j) ? " act m" + (act + 1) : "")}>{x}</span>)}</div>}
      <p className="mu ex-pvh">{kind === "termos" ? "Toque numa palavra em inglês: o par acende na tradução." : "Toque em Ouvir, ou numa palavra para o áudio começar dela."}</p>
    </div>
  );
}

type Filter = "all" | "nopt" | "noaud" | "noterms" | "des";
type Save = "" | "saving" | "saved" | "err";
const FILTERS: [Filter, string, (s: EnSentence) => boolean][] = [
  ["all", "Todas", () => true],
  ["nopt", "Sem tradução", (s) => !s.pt],
  ["noaud", "Sem áudio", (s) => !s.aud],
  ["noterms", "Sem termos", (s) => !!s.pt && !s.terms.length],
  ["des", "Com destaques", () => false], // usa as marcas (negrito e expressões), ver flOf
];

function useMq(q: string) {
  const [v, setV] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const f = () => setV(mq.matches); mq.addEventListener("change", f); return () => mq.removeEventListener("change", f); }, [q]);
  return v;
}

/** Editar texto: todas as frases numa tela. À esquerda a lista, à direita a frase escolhida (no celular, lista e depois a frase). Salva sozinho. */
export function InglesEditar({ id, idx, des }: { id: number; idx: number; des?: boolean }) {
  usePending(); // etiqueta "Esperando para subir" e o "Salvo neste aparelho"
  const mob = useMq("(max-width: 600px)");
  const [text, setText] = useState<EnText | null>(null);
  const [sents, setSents] = useState<EnSentence[] | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState(idx);
  const [mv, setMv] = useState<"list" | "det">("det");
  const [filter, setFilter] = useState<Filter>("all");
  const [tab, setTab] = useState<"frase" | "termos" | "audio" | "des">(des ? "des" : "frase");
  const [marks, setMarks] = useState<Record<string, SMarks>>({});
  const [find, setFind] = useState<FindSt | null>(null);
  const [en, setEn] = useState("");
  const [pt, setPt] = useState("");
  const [audBusy, setAudBusy] = useState(false);
  const [save, setSave] = useState<Save>("");
  const [saveErr, setSaveErr] = useState("");
  const [menu, setMenu] = useState(-1);
  const [split, setSplit] = useState<{ ge: number; gp: number } | null>(null);
  const [del, setDel] = useState<EnSentence | null>(null);
  const [add, setAdd] = useState<number | null>(null); // posição da frase nova
  const [nen, setNen] = useState("");
  const [npt, setNpt] = useState("");
  const [addE, setAddE] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ msg: string; undo: boolean } | null>(null);
  const [how, setHow] = useState(false);
  const timer = useRef<number>(0);
  const mapTimer = useRef<number>(0);
  const toastT = useRef<number>(0);

  const load = () => {
    setErr("");
    api.enText(id).then((r) => { setText(r.text); setSents(r.sentences); setSel(Math.max(0, Math.min(r.sentences.length - 1, idx))); })
      .catch((e) => setErr((e as Error).message || "Não deu para abrir o texto."));
    marksApi.ofText(id).then(setMarks).catch(() => {});
  };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const n = sents?.length || 0;
  const s = sents && n ? sents[Math.min(sel, n - 1)] : null;
  const blank: EnSentence = { id: 0, idx: 0, en: "", pt: "", pt_src: "", aud: "", aud_id: "", terms: [], times: [] };
  const m = useMapper(s || blank);

  // rascunho da frase escolhida
  useEffect(() => { if (s) { setEn(s.en); setPt(s.pt); } }, [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const put = (x: EnSentence) => setSents((ss) => ss && ss.map((y) => (y.id === x.id ? x : y)));
  const mark = (st: Save, msg = "") => { setSave(st); setSaveErr(msg); };

  // ---------- salvar sozinho ----------
  const saveText = async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (!s) return true;
    const b: { en?: string; pt?: string } = {};
    const e1 = en.replace(/\s+/g, " ").trim(), p1 = pt.replace(/\s+/g, " ").trim();
    if (e1 !== s.en) { if (!e1) { mark("err", "A frase em inglês não pode ficar vazia."); return false; } b.en = e1; }
    if (p1 !== s.pt) b.pt = p1;
    if (!Object.keys(b).length) return true;
    mark("saving");
    try { put(await api.enEditSentence(s.id, b)); mark("saved"); return true; }
    catch (e) { mark("err", (e as Error).message); return false; }
  };
  const saveMap = async (): Promise<boolean> => {
    window.clearTimeout(mapTimer.current);
    if (!s || !m.dirty || m.running) return true;
    mark("saving");
    try { put(await m.save()); mark("saved"); return true; }
    catch (e) { mark("err", (e as Error).message); return false; }
  };
  const flush = async () => (await saveText()) && (await saveMap());

  useEffect(() => {
    if (!s || (en === s.en && pt === s.pt)) return;
    mark("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(saveText, 800);
    return () => window.clearTimeout(timer.current);
  }, [en, pt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!s || !m.dirty || m.running) return;
    window.clearTimeout(mapTimer.current);
    mapTimer.current = window.setTimeout(saveMap, 700);
    return () => window.clearTimeout(mapTimer.current);
  }, [JSON.stringify(m.terms), JSON.stringify(m.times), m.running]); // eslint-disable-line react-hooks/exhaustive-deps

  const setAud = async (v?: MediaRef) => {
    if (!s) return;
    mark("saving");
    try { put(await api.enEditSentence(s.id, { aud: v?.id || "" })); mark("saved"); } catch (e) { mark("err", (e as Error).message); }
  };

  // ---------- navegar ----------
  const goTo = async (i: number) => {
    if (!sents || i < 0 || i >= n) return;
    await flush();
    setSel(i); setMenu(-1); setSplit(null); setAdd(null); setMv("det"); setHow(false);
    if (save !== "err") setSave("");
  };
  const toTab = async (t: typeof tab) => { if (t !== "frase") await saveText(); setTab(t); setHow(false); };
  const toReader = async () => {
    await flush();
    try { await api.enPatch(id, { pos: Math.min(sel, n - 1) }); } catch { /* volta mesmo assim */ }
    go(`/ingles/texto/${id}`);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("textarea, input, [contenteditable]") || del || split || add !== null || document.querySelector(".overlay")) return;
      if (e.key === "ArrowDown") { e.preventDefault(); goTo(sel + 1); }
      if (e.key === "ArrowUp") { e.preventDefault(); goTo(sel - 1); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
  useEffect(() => {
    if (menu < 0) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".ex-mw")) setMenu(-1); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [menu]);
  useEffect(() => () => { window.clearTimeout(toastT.current); }, []);

  // ---------- juntar, dividir, apagar (com Desfazer) ----------
  const say = (msg: string, undo = false) => { window.clearTimeout(toastT.current); setToast({ msg, undo }); toastT.current = window.setTimeout(() => setToast(null), undo ? 6000 : 2500); };
  const apply = (r: { text: EnText; sentences: EnSentence[] }, focus: number) => {
    window.clearTimeout(timer.current); window.clearTimeout(mapTimer.current);
    const k = Math.max(0, Math.min(r.sentences.length - 1, focus));
    setText(r.text); setSents(r.sentences); setSel(k); setSplit(null); setAdd(null); setMenu(-1);
    setEn(r.sentences[k]?.en || ""); setPt(r.sentences[k]?.pt || ""); // as frases mudaram: o rascunho recomeça delas
  };
  const structural = async (f: () => Promise<{ text: EnText; sentences: EnSentence[] }>, msg: string, focus: number) => {
    if (busy) return;
    await flush();
    setBusy(true);
    try { apply(await f(), focus); say(msg, true); } catch (e) { say("Não deu: " + (e as Error).message); } finally { setBusy(false); setDel(null); }
  };
  const undo = async () => {
    setToast(null);
    try { const r = await api.enUndo(id); apply(r, sel); say("Desfeito"); } catch (e) { say("Não deu para desfazer: " + (e as Error).message); }
  };
  const join = (i: number) => sents && structural(() => api.enMerge(sents[i].id), `Frases ${i + 1} e ${i + 2} juntadas`, i);
  const openSplit = async (i: number) => {
    if (!sents) return;
    await goTo(i);
    const w = sents[i].en.split(/\s+/).filter(Boolean), p = sents[i].pt.split(/\s+/).filter(Boolean);
    if (w.length < 2) { say("A frase precisa ter pelo menos duas palavras para dividir."); return; }
    setSplit({ ge: Math.max(0, Math.floor(w.length / 2) - 1), gp: Math.max(0, Math.floor(p.length / 2) - 1) });
  };

  const openAdd = async (at: number) => {
    if (!sents) return;
    await flush();
    setMenu(-1); setSplit(null); setHow(false); setNen(""); setNpt(""); setAddE(false);
    setSel(Math.max(0, Math.min(n - 1, at === 0 ? 0 : at - 1))); setAdd(at); setMv("det");
  };
  const doAdd = () => {
    if (add === null) return;
    if (!nen.trim()) { setAddE(true); return; }
    const at = add;
    structural(() => api.enInsert(id, at, nen, npt), `Frase ${at + 1} adicionada`, at);
  };

  if (err) return (
    <div className="ex-page"><div className="en-er" role="alert"><Ico d={IC.x} s={16} /><div><b>Não deu para abrir o texto.</b><br /><span className="mu">{err}</span></div><button className="btn2" onClick={load}>Tentar de novo</button></div></div>
  );
  if (!text || !sents || !s) return (
    <div className="ex-page"><p className="mu" role="status">Carregando o texto...</p></div>
  );

  const counts = { aud: sents.filter((x) => x.aud).length, terms: sents.filter((x) => x.terms.length).length, nopt: sents.filter((x) => !x.pt).length };
  const summary = `${n} frases · ${counts.aud} com áudio · ${counts.terms} com termos` + (counts.nopt ? ` · ${counts.nopt} sem tradução` : "");
  const mkOf = (x: EnSentence) => marks[String(x.id)] || NO_MARKS;
  const nMk = (x: EnSentence) => { const m = mkOf(x); let runs = 0; m.bold.slice().sort((a, b) => a - b).forEach((k, j, arr) => { if (j === 0 || arr[j - 1] !== k - 1) runs++; }); return { b: runs, x: m.ex.length }; };
  const flOf = (k: Filter) => (k === "des" ? (x: EnSentence) => { const c = nMk(x); return c.b + c.x > 0; } : FILTERS.find((f) => f[0] === k)![2]);
  const fl = flOf(filter);
  const shown = sents.map((x, i) => ({ x, i })).filter(({ x }) => fl(x));
  const ew = s.en.split(/\s+/).filter(Boolean), pw = s.pt.split(/\s+/).filter(Boolean);
  const isDet = !mob || mv === "det";
  const upSel = isOffline() || pendingEdit("sent", s.id); // sem internet: fica no aparelho e sobe depois
  const saveTxt = save === "saving" ? "Salvando..." : upSel && save !== "err" ? "Salvo neste aparelho" : save === "saved" ? "✓ Salvo" : save === "err" ? "Não salvou" : "Salva sozinho";
  const svCls = "ex-sv" + (upSel && save !== "err" && save !== "saving" ? " up" : save === "saved" ? " ok" : save === "err" ? " er" : "");
  const svIc = upSel && save !== "err" && save !== "saving" ? <Ico d={UP_ICON} s={14} /> : null;

  const list = (
    <div className="ex-list" role="list">
      {shown.map(({ x, i }) => (
        <div key={x.id} className="ex-rw" role="listitem">
          <div className={"ex-r" + (i === sel && !(mob && mv === "list") ? " sel" : "")}>
            <button type="button" className="ex-main" aria-current={i === sel} onClick={() => goTo(i)}>
              <span className="ex-n">{i + 1}</span>
              <span className="ex-tx"><span className="ex-en" lang="en">{x.en}</span>
                {x.pt ? <span className="ex-pt">{x.pt}</span> : <span className="ex-pt warn"><Ico d={WARN} s={12} />Sem tradução</span>}
                {pendingEdit("sent", x.id) && <span className="ex-upc"><UpChip /></span>}</span>
              <span className="ex-ic">{x.aud && <span className="ex-b" tabIndex={0} aria-label={has(x.times) ? "Tem áudio seu, com as palavras marcadas" : "Tem áudio seu"} data-tip={has(x.times) ? "Tem áudio seu, com as palavras marcadas" : "Tem áudio seu (palavras ainda não conferidas)"}><Ico d={MIC} s={13} /></span>}{x.terms.length > 0 && <span className="ex-b" tabIndex={0} data-tip={`${x.terms.length} ${x.terms.length === 1 ? "palavra ligada" : "palavras ligadas"} à tradução`} aria-label={`${x.terms.length} palavras ligadas`}><Ico d={LINK} s={13} />{x.terms.length}</span>}{(() => { const c = nMk(x); return <>{c.b > 0 && <span className="ex-b hdb" tabIndex={0} data-tip={c.b === 1 ? "1 negrito" : c.b + " negritos"} aria-label={c.b + " negritos"}><Ico d={BOLD} s={12} />{c.b}</span>}{c.x > 0 && <span className="ex-b hdx" tabIndex={0} data-tip={c.x === 1 ? "1 expressão" : c.x + " expressões"} aria-label={c.x + " expressões"}><Ico d={HLIC} s={12} />{c.x}</span>}</>; })()}</span>
            </button>
            <span className="ex-mw">
              <button type="button" className="more ex-more" aria-label={`Mais ações da frase ${i + 1}`} aria-haspopup="menu" aria-expanded={menu === i} disabled={busy} onClick={() => setMenu(menu === i ? -1 : i)}>⋯</button>
              {menu === i && (
                <div className="menu ex-menu" role="menu">
                  {i === 0 && <button role="menuitem" onClick={() => openAdd(0)}>Nova frase acima</button>}
                  <button role="menuitem" onClick={() => openAdd(i + 1)}>Nova frase abaixo<span className="mu">para uma que faltou</span></button>
                  {i < n - 1 && <button role="menuitem" onClick={() => join(i)}>Juntar com a de baixo<span className="mu">vira uma frase só</span></button>}
                  <button role="menuitem" onClick={() => { setMenu(-1); openSplit(i); }}>Dividir em duas...</button>
                  <button role="menuitem" className="dg" disabled={n <= 1} onClick={() => { setMenu(-1); setDel(x); }}>Apagar frase...</button>
                </div>
              )}
            </span>
          </div>
          {!mob && filter === "all" && i < n - 1 && <div className="ex-gap"><button type="button" className="ex-join" disabled={busy} onClick={() => join(i)}><Ico d={JOIN} s={13} />Juntar com a de baixo</button><button type="button" className="ex-join" disabled={busy} onClick={() => openAdd(i + 1)}><Ico d={PLUS} s={13} />Frase nova aqui</button></div>}
        </div>
      ))}
      {filter === "all" && <button type="button" className="ex-addend" disabled={busy} onClick={() => openAdd(n)}><Ico d={PLUS} s={14} />Nova frase no fim</button>}
      {!shown.length && <p className="mu ex-empty">Nenhuma frase aqui. Tudo certo neste filtro.</p>}
    </div>
  );

  const gaps = (words: string[], at: number, set: (k: number) => void, lang: string) => (
    <div className="en-split" lang={lang}>
      {words.map((w, k) => (
        <span key={k} style={{ display: "contents" }}><span className="w">{w}</span>
          {k < words.length - 1 && <button type="button" className={"gp" + (k === at ? " on" : "")} aria-label={`Dividir depois de "${w}"`} aria-pressed={k === at} onClick={() => set(k)}><i /></button>}</span>
      ))}
    </div>
  );

  const detail = (
    <section className="panel ex-det" aria-label="Frase escolhida">
      {mob && <div className="ex-mh"><button type="button" className="lk ex-bk" onClick={async () => { await flush(); setMv("list"); setSplit(null); setAdd(null); }}><Ico d={IC.chL} s={16} />Todas as frases</button><span className={svCls} role="status">{svIc}{saveTxt}</span></div>}
      {add === null && <div className="ex-dh">
        <button type="button" className="more boxed" aria-label="Frase anterior" disabled={sel === 0 || m.running} onClick={() => goTo(sel - 1)}><Ico d={IC.chL} s={18} /></button>
        <span className="mono">FRASE {sel + 1} DE {n}</span>
        <button type="button" className="more boxed" aria-label="Próxima frase" disabled={sel >= n - 1 || m.running} onClick={() => goTo(sel + 1)}><Ico d={IC.chR} s={18} /></button>
        {!mob && <span className={svCls} role="status">{svIc}{saveTxt}</span>}
      </div>}
      {save === "err" && saveErr && <div className="en-er" role="alert"><Ico d={WARN} s={16} /><div>{saveErr}</div><button className="btn2" onClick={flush}>Tentar de novo</button></div>}
      {add !== null ? (
        <div className="stack ex-add" style={{ gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Nova frase</h2>
          <div className="en-pv"><span className="mono">VAI FICAR</span><ol>
            {add > 0 && <li className="ctx"><span className="e" lang="en">{add}. {sents[add - 1].en}</span></li>}
            <li className="nw"><span className="e" lang="en">{add + 1}. {nen.trim() || <i>a frase nova</i>}</span>{npt.trim() && <span className="p">{npt.trim()}</span>}</li>
            {add < n && <li className="ctx"><span className="e" lang="en">{add + 2}. {sents[add].en}</span></li>}
          </ol></div>
          <label className="cm-lbl"><span>Inglês</span><textarea className={"field en-ta" + (addE ? " bad" : "")} rows={2} lang="en" autoFocus value={nen} aria-invalid={addE}
            onChange={(e) => { setNen(e.target.value); if (e.target.value.trim()) setAddE(false); }} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) doAdd(); }} />
            {addE && <span className="hnt2">Escreva a frase em inglês.</span>}</label>
          <label className="cm-lbl"><span>Tradução <span className="cm-opt">(opcional)</span></span><textarea className="field en-ta" rows={2} value={npt} placeholder="Escreva a tradução ou deixe vazio" onChange={(e) => setNpt(e.target.value)} /></label>
          <p className="mu" style={{ margin: 0, fontSize: 13 }}>Depois de adicionar, você coloca o áudio, liga as palavras e marca destaques, como nas outras frases.</p>
          <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn2" disabled={busy} onClick={() => setAdd(null)}>Cancelar</button>
            <button type="button" className="btn" disabled={busy} onClick={doAdd}>{busy ? "Adicionando..." : "Adicionar frase"}</button>
          </div>
        </div>
      ) : split ? (
        <div className="stack" style={{ gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Dividir frase</h2>
          <p className="mu" style={{ margin: 0, fontSize: 13.5 }}>Toque entre as palavras onde a primeira parte termina{pw.length > 1 ? ", no inglês e na tradução" : ""}.</p>
          <span className="mono">INGLÊS</span>
          {gaps(ew, split.ge, (k) => setSplit({ ...split, ge: k }), "en")}
          {pw.length > 1 && <><span className="mono">TRADUÇÃO</span>{gaps(pw, split.gp, (k) => setSplit({ ...split, gp: k }), "pt")}</>}
          <div className="en-pv"><span className="mono">VAI FICAR</span><ol>
            <li><span className="e" lang="en">{ew.slice(0, split.ge + 1).join(" ")}</span>{pw.length > 0 && <span className="p">{pw.length > 1 ? pw.slice(0, split.gp + 1).join(" ") : s.pt}</span>}</li>
            <li><span className="e" lang="en">{ew.slice(split.ge + 1).join(" ")}</span>{pw.length > 1 ? <span className="p">{pw.slice(split.gp + 1).join(" ")}</span> : <span className="p no">sem tradução</span>}</li>
          </ol></div>
          {s.aud && <p className="mu" style={{ margin: 0, fontSize: 13 }}>O áudio desta frase sai ao dividir, porque ele era da frase inteira. Depois você coloca um áudio em cada parte.</p>}
          <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn2" disabled={busy} onClick={() => setSplit(null)}>Voltar</button>
            <button type="button" className="btn" disabled={busy} onClick={() => structural(() => api.enSplit(s.id, split.ge + 1, pw.length > 1 ? split.gp + 1 : null), "Frase dividida em duas", sel)}>{busy ? "Dividindo..." : "Dividir"}</button>
          </div>
        </div>
      ) : (
        <>
          <div className="tabs en-mtabs en-t3" role="tablist">
            <button role="tab" aria-selected={tab === "frase"} className={tab === "frase" ? "on" : ""} disabled={m.running} onClick={() => toTab("frase")}><Ico d={DOC} s={15} /> Frase</button>
            <button role="tab" aria-selected={tab === "termos"} className={tab === "termos" ? "on" : ""} disabled={m.running || audBusy} onClick={() => toTab("termos")}><Ico d={LINK} s={15} /> <span className="lg">Ligar palavras</span><span className="sm">Palavras</span>{!!s.pt && !s.terms.length && <i className="ex-dot" aria-label="falta ligar" />}</button>
            <button role="tab" aria-selected={tab === "audio"} className={tab === "audio" ? "on" : ""} disabled={audBusy} onClick={() => toTab("audio")}><Ico d={MIC} s={15} /> <span className="lg">Palavra no áudio</span><span className="sm">Áudio</span>{!!s.aud && !has(s.times) && <i className="ex-dot" aria-label="falta conferir" />}</button>
            <button role="tab" aria-selected={tab === "des"} className={tab === "des" ? "on" : ""} disabled={m.running || audBusy} onClick={() => toTab("des")}><Ico d={HLIC} s={15} /> <span className="lg">Destaques</span><span className="sm">Destaques</span>{(() => { const c = nMk(s); return c.b + c.x > 0 ? <span className="ex-tn">{c.b + c.x}</span> : null; })()}</button>
          </div>
          <div className="ex-why"><p>{WHY[tab]}</p>{tab !== "frase" && tab !== "des" && <button type="button" className="infob ex-ib" aria-label="Como fica no leitor" aria-expanded={how} onClick={() => setHow(!how)}><Ico d={INFO} s={18} /></button>}</div>
          {how && tab !== "frase" && tab !== "des" && <HowItLooks key={tab} kind={tab} />}
          {tab === "frase" ? (
            <>
              <label className="cm-lbl"><span>Inglês</span><textarea className="field en-ta" rows={2} lang="en" value={en} onChange={(e) => setEn(e.target.value)} onBlur={saveText} /></label>
              <label className="cm-lbl"><span>Tradução <span className="cm-opt">(opcional)</span></span><textarea className="field en-ta" rows={2} value={pt} placeholder="Escreva a tradução ou deixe vazio" onChange={(e) => setPt(e.target.value)} onBlur={saveText} /></label>
              <div className="cm-lbl"><span>Áudio da frase <span className="cm-opt">(opcional)</span></span>
                <AudioField key={s.id} value={s.aud ? { id: s.aud_id, url: s.aud } : undefined} onChange={setAud} onBusy={setAudBusy} hint="Sem áudio, o Ouvir usa a voz automática." />
              </div>
              <p className="mu" style={{ fontSize: 13, margin: 0 }}>Mudar as palavras em inglês desfaz os termos e as marcas do áudio desta frase. As palavras guardadas não mudam.</p>
            </>
          ) : tab === "termos" ? <TermsPanel m={m} /> : tab === "des" ? <HighlightsPanel s={s} mk={mkOf(s)} onMk={(mm) => setMarks((x) => ({ ...x, [String(s.id)]: mm }))} say={(t) => say(t)} onFind={() => setFind({ st: "ask", sugs: [], res: {} })} /> : <AudioPanel m={m} onFrase={() => setTab("frase")} />}
        </>
      )}
    </section>
  );

  return (
    <div className="ex-page">
      <div className="ex-top">
        <div className="row" style={{ gap: 4, flexWrap: "nowrap", minWidth: 0 }}>
          <button type="button" className="more" aria-label="Voltar para a leitura" onClick={toReader}><Ico d={IC.back} s={20} /></button>
          <div style={{ minWidth: 0 }}><h1 className="ex-h1">Editar texto</h1><p className="mu ex-sub">{text.title} · {summary}</p></div>
        </div>
        <button type="button" className="btn2 ex-back" onClick={toReader}>Voltar para leitura</button>
      </div>
      {!(mob && isDet) && (
        <div className="ex-flt" role="group" aria-label="Filtrar frases">
          {FILTERS.map(([k, label]) => <button key={k} type="button" className={"ex-f" + (filter === k ? " on" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} <b>{sents.filter(flOf(k)).length}</b></button>)}
        </div>
      )}
      {mob ? (isDet ? detail : list) : <div className="ex-grid"><div className="ex-col">{list}</div>{detail}</div>}
      {del && (
        <div onClick={(e) => e.stopPropagation()}>
          <Confirm title="Apagar esta frase?" cta="Apagar frase" busy={busy} note="Dá para desfazer logo depois."
            body={<><p className="cm-q">“{del.en}”</p><p style={{ marginTop: 8 }}>Você perde a frase, a tradução{del.aud ? " e o áudio" : ""} dela. As outras frases e as palavras guardadas não mudam.</p></>}
            onCancel={() => setDel(null)} onConfirm={() => structural(() => api.enDelSentence(del.id), `Frase ${del.idx + 1} apagada`, Math.max(0, del.idx - 1))} />
        </div>
      )}
      <SuggestConfirm m={m} />
      {toast && <div className="ex-toast" role="status"><span>{toast.msg}</span>{toast.undo && <button type="button" className="lk" onClick={undo}>Desfazer</button>}</div>}
      {find && sents && <FindDlg f={find} setF={setFind} tid={id} sents={sents} onMarked={(sid, mm) => setMarks((x) => ({ ...x, [String(sid)]: mm }))} />}
    </div>
  );
}
