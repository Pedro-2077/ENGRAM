import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, EnSentence, EnText, EnWord } from "../api";
import { Fail, toFail } from "../aiError";
import { Confirm, Dots, Ico, IC } from "../components";
import { go } from "../router";
import { SpeakEn, stopSpeak } from "../en/speak";
import { Player, usePlayer } from "../en/player";
import { autoAlign } from "../en/align";
import { mmss } from "../cards/CardMedia";
import { cardsApi, NEW_CARD, RATE_LABELS, SCard } from "../en/cardsApi";
import { ExSug, marksApi, NO_MARKS, SMarks, TrPref, trPref } from "../en/marksApi";
import { TERM_COLORS } from "../en/MapSentence";

const SPK = "M4 10v4h4l5 4V6L8 10z M16.5 9a4 4 0 0 1 0 6 M19 6.5a7.5 7.5 0 0 1 0 11";
const BOOKM = "M6 3h12v18l-6-4-6 4z";
const CHECK = "M5 12.5l4.5 4.5L19 7.5";
const BAD = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 8v5 M12 16v.01";
const SPIN = "M12 3a9 9 0 1 0 9 9";
const SPARK = "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z";
const RATES: [number, string][] = [[1, "1x"], [0.75, "0,75x"], [0.5, "0,5x"]];
const RKEY = "engram.en.rate";

/** Revisão no leitor: só as frases que venceram (de um ou vários textos), na mesma tela de leitura. */
export type RevCtx = { ids: number[]; pos: number; total: number; title: string; tr: TrPref; setTr: (t: TrPref) => void; onRated: (sid: number, r: number) => void; onEnd: () => void; onBack: () => void };
type Rng = { a: number; b: number; busy?: boolean; err?: string };
type FindSt = { st: "ask" | "load" | "list" | "err"; sugs: ExSug[]; res: Record<string, "y" | "n" | "busy">; err?: string };
const BOLD = "M7 5h6a3.5 3.5 0 0 1 0 7H7z M7 12h7a3.5 3.5 0 0 1 0 7H7z";
const LINK = "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1";
const EYE = "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
const EYEOFF = "M3 3l18 18 M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2 M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6";
const FOLD = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z";
/** caixinha cinza em volta de um trecho seguido: começo (s) e fim (e) de cada pedaço */
const runCls = (set: Set<number>, k: number) => (set.has(k) ? " hl" + (set.has(k - 1) ? "" : " s") + (set.has(k + 1) ? "" : " e") : "");
type WordPop = { sid: number; word: string; idx: number; data: EnWord | null; err: string; saving: boolean; saved: boolean; wait?: boolean; xBusy?: boolean; xErr?: boolean; hid?: boolean };
const WB = 5; // frases por trecho preparado de uma vez (igual ao servidor)
type Diff = { t: string; k: "ok" | "bad" | "fix" | "miss" }[];

const norm = (w: string) => w.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, "");

/** Compara o que a pessoa escreveu com a frase (pontuação e maiúsculas não contam). */
export function compare(typed: string, target: string): { diff: Diff; ok: number; total: number; wrong: number; missing: number } {
  const T = target.split(/\s+/).filter(Boolean);
  const U = typed.split(/\s+/).filter((w) => norm(w));
  const a = T.map(norm), b = U.map(norm);
  const n = a.length, m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] && a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const diff: Diff = [];
  let i = 0, j = 0, ok = 0, wrong = 0, missing = 0;
  const extra: string[] = [];
  const flush = (target?: string) => {
    if (target !== undefined) {
      if (extra.length) { diff.push({ t: extra.join(" "), k: "bad" }); diff.push({ t: target, k: "fix" }); wrong++; extra.length = 0; }
      else { diff.push({ t: target, k: "miss" }); missing++; }
    } else if (extra.length) { diff.push({ t: extra.join(" "), k: "bad" }); extra.length = 0; }
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] && a[i] === b[j]) { flush(); diff.push({ t: T[i], k: "ok" }); ok++; i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { extra.push(U[j]); j++; }
    else if (i < n) { if (!a[i]) { diff.push({ t: T[i], k: "ok" }); i++; continue; } flush(T[i]); i++; }
  }
  flush();
  const total = a.filter(Boolean).length;
  return { diff, ok, total, wrong, missing };
}

/** Um texto do Inglês: Ler (frase por frase, voz, tradução, tocar na palavra) e Ouvir e escrever. */
export function InglesTexto({ id, rv }: { id: number; rv?: RevCtx }) {
  const [text, setText] = useState<EnText | null>(null);
  const [sents, setSents] = useState<EnSentence[] | null>(null);
  const [err, setErr] = useState("");
  const [i, setI] = useState(0);
  const [tab, setTab] = useState<"ler" | "ouvir">("ler");
  const [shown, setShown] = useState(false);
  const [trBusy, setTrBusy] = useState(false);
  const [trFail, setTrFail] = useState<Fail | null>(null);
  const [trMenu, setTrMenu] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [pop, setPop] = useState<WordPop | null>(null);
  const [rate, setRate] = useState<number>(() => { try { return Number(localStorage.getItem(RKEY)) || 1; } catch { return 1; } });
  const [spMenu, setSpMenu] = useState(false);
  const [actTerm, setActTerm] = useState(-1);
  const [typed, setTyped] = useState("");
  const [res, setRes] = useState<ReturnType<typeof compare> | null>(null);
  const [done, setDone] = useState(false);
  // cada frase é um cartão de revisão (Errei / Difícil / Bom / Fácil), como nos cartões das matérias
  const [cards, setCards] = useState<Record<string, SCard>>({});
  const [srsOn, setSrsOn] = useState(false);
  const [sess, setSess] = useState<Record<number, number>>({});
  const [del, setDel] = useState(false);
  const [toast, setToast] = useState("");
  // marcas: negrito (roxo, sempre aparece) e expressões (verde-água, só com a tradução aberta)
  const [marks, setMarks] = useState<Record<string, SMarks>>({});
  const [rng, setRng] = useState<Rng | null>(null);
  const [find, setFind] = useState<FindSt | null>(null);
  const [trSel, setTrSel] = useState(false);
  // Tradução escondida/aberta: decide se tocar na palavra mostra o significado (a frase inteira só no Mostrar tradução). A mesma escolha vale na leitura e na revisão.
  const [trLocal, setTrLocal] = useState<TrPref>(() => trPref.get() || "hidden");
  const trMode: TrPref = rv ? rv.tr : trLocal;
  const setTrMode = (t: TrPref) => { if (rv) rv.setTr(t); else { trPref.set(t); setTrLocal(t); } };
  const [chg, setChg] = useState(false); // frase já marcada: a pessoa tocou em Trocar
  // palavras do trecho: 1 chamada a cada 10 frases, só quando a pessoa toca numa palavra ou pede a tradução
  const [prepUi, setPrepUi] = useState<{ b: number; st: "load" | "err" } | null>(null);
  const prepRef = useRef<Map<number, Promise<EnSentence[] | null>>>(new Map());
  const tapped = useRef(false); // a pessoa já tocou em palavras neste texto: vale adiantar o próximo trecho
  const tRef = useRef<number>();
  const saveRef = useRef<number>();
  const say = (t: string) => { setToast(t); window.clearTimeout(tRef.current); tRef.current = window.setTimeout(() => setToast(""), 3000); };

  const load = useCallback(() => {
    setErr("");
    api.enText(id).then((r) => { setText(r.text); setSents(r.sentences); setI(rv ? 0 : r.text.pos); }).catch((e) => setErr(e.message || "Não deu para abrir o texto."));
    marksApi.ofText(id).then(setMarks).catch(() => {});
    cardsApi.ofText(id).then((c) => { setCards(c); setSrsOn(true); }).catch(() => setSrsOn(false));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { stopSpeak(); window.clearTimeout(tRef.current); window.clearTimeout(saveRef.current); }, []);
  useEffect(() => { try { localStorage.setItem(RKEY, String(rate)); } catch { /* */ } }, [rate]);

  // na revisão, só as frases que venceram, na ordem da fila
  const list = useMemo(() => (sents ? (rv ? rv.ids.map((x) => sents.find((y) => y.id === x)).filter((x): x is EnSentence => !!x) : sents) : null), [sents, rv?.ids.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = list?.[i];
  const n = list?.length || 0;
  // sem marcas salvas, o app marca sozinho pelas pausas do áudio (fica só na memória) para tocar na palavra levar o áudio até ela
  const [autoT, setAutoT] = useState<Record<string, (number | null)[]>>({});
  const autoKey = s && s.aud ? s.aud + "|" + s.en : "";
  useEffect(() => {
    if (!s || !s.aud || s.times.some((x) => x !== null) || autoT[autoKey]) return;
    let live = true;
    autoAlign(s.aud, s.en.split(/\s+/).filter(Boolean)).then((r) => { if (live) setAutoT((m) => ({ ...m, [autoKey]: r.times })); }).catch(() => {});
    return () => { live = false; };
  }, [autoKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const plTimes = s ? (s.times.some((x) => x !== null) ? s.times : autoT[autoKey] || []) : [];
  const pl = usePlayer(s?.en || "", s?.aud || "", rate, plTimes);
  const speaking = pl.on;

  // trocar de frase: limpa o que era da frase anterior e guarda onde parou
  const moveTo = (k: number) => {
    if (!sents) return;
    const j = Math.max(0, Math.min(n - 1, k));
    pl.stop(); setSpMenu(false); setActTerm(-1);
    setI(j); setShown(false); setChg(false); setTrFail(null); setTrMenu(false); setEdit(null); setPop(null); setRng(null); setTyped(""); setRes(null); setDone(false);
    if (rv) return; // na revisão não mexe em onde a pessoa parou de ler
    window.clearTimeout(saveRef.current);
    saveRef.current = window.setTimeout(() => { api.enPatch(id, { pos: j }).then((t) => setText(t)).catch(() => {}); }, 400);
  };
  const next = () => {
    if (i >= n - 1) { pl.stop(); if (rv) { rv.onEnd(); return; } setDone(true); api.enPatch(id, { pos: n - 1 }).then(setText).catch(() => {}); }
    else moveTo(i + 1);
  };

  const speak = (_t?: string) => pl.toggle();

  const cardOf = (sid?: number): SCard => (sid && cards[String(sid)]) || NEW_CARD;
  /** frase já marcada (nesta vez, ou antes e ainda não venceu): mostra só "Você marcou · Trocar" no lugar dos 4 botões */
  const isMarked = (sid?: number) => !!sid && (sess[sid] !== undefined || (!rv && cardOf(sid).last >= 0 && cardOf(sid).back !== "agora" && !!cardOf(sid).back));
  const rateIt = (r: number) => {
    if (!s) return;
    const sid = s.id;
    const again = isMarked(sid);
    setSess((m) => ({ ...m, [sid]: r }));
    rv?.onRated(sid, r);
    cardsApi.rate(sid, r).then((c) => setCards((m) => ({ ...m, [String(sid)]: c }))).catch((e) => say("Não deu para salvar como foi: " + (e as Error).message));
    if (again) { setChg(false); say("Nota trocada para " + RATE_LABELS[r] + " · não soma dias"); return; }
    next();
  };

  const ensurePrep = (idx: number): Promise<EnSentence[] | null> => {
    const b = Math.floor(idx / WB);
    const block = (sents || []).filter((x) => Math.floor(x.idx / WB) === b);
    if (block.length && block.every((x) => x.prep)) return Promise.resolve(block);
    const cur = prepRef.current.get(b);
    if (cur) return cur;
    setPrepUi({ b, st: "load" });
    const pr = api.enPrepare(id, idx).then((upd) => {
      setSents((ss) => ss && ss.map((x) => upd.find((u) => u.id === x.id) || x));
      setPrepUi((u) => (u && u.b === b ? null : u));
      prepRef.current.delete(b);
      return upd;
    }).catch(() => {
      prepRef.current.delete(b);
      setPrepUi({ b, st: "err" });
      return null;
    });
    prepRef.current.set(b, pr);
    return pr;
  };
  // perto do fim de um trecho já preparado, adianta o próximo (só se a pessoa está tocando nas palavras)
  useEffect(() => {
    if (!s || !sents || !tapped.current || !s.prep || s.idx % WB < WB - 3) return;
    const nx = (Math.floor(s.idx / WB) + 1) * WB;
    const next = sents.find((x) => x.idx === nx);
    if (next && !next.prep && !prepRef.current.has(nx / WB) && !(prepUi && prepUi.b === nx / WB)) ensurePrep(nx);
  }, [s?.id, s?.prep]); // eslint-disable-line react-hooks/exhaustive-deps
  const prepFailed = (idx: number) => !!prepUi && prepUi.st === "err" && prepUi.b === Math.floor(idx / WB);

  const showTr = async () => {
    if (!s) return;
    setShown(true); setTrFail(null);
    if (!s.prep && !prepFailed(s.idx)) {
      if (s.pt) { ensurePrep(s.idx); return; }
      setTrBusy(true);
      const upd = await ensurePrep(s.idx);
      const me = upd?.find((u) => u.id === s.id);
      if (me?.pt) { setTrBusy(false); return; }
    }
    if (s.pt) return;
    setTrBusy(true);
    try {
      const upd = await api.enTranslate(id, s.idx);
      setSents((ss) => ss && ss.map((x) => upd.find((u) => u.id === x.id) || x));
    } catch (e) { setTrFail(toFail(e)); } finally { setTrBusy(false); }
  };
  const retranslate = async () => {
    if (!s) return;
    setTrMenu(false); setTrBusy(true); setTrFail(null);
    try { const u = await api.enRetranslate(s.id); setSents((ss) => ss && ss.map((x) => (x.id === u.id ? u : x))); } catch (e) { setTrFail(toFail(e)); } finally { setTrBusy(false); }
  };
  const saveEdit = async () => {
    if (!s || !edit?.trim()) return;
    setEditBusy(true);
    try { const u = await api.enEditPt(s.id, edit.trim()); setSents((ss) => ss && ss.map((x) => (x.id === u.id ? u : x))); setEdit(null); say("Tradução salva"); } catch (e) { say("Não deu para salvar: " + (e as Error).message); } finally { setEditBusy(false); }
  };

  const openWord = async (word: string, idx = -1) => {
    if (!s) return;
    if (pop && (idx >= 0 ? pop.idx === idx : pop.word.toLowerCase() === word.toLowerCase())) { setPop(null); return; }
    startWord(word, idx);
  };
  const startWord = async (word: string, idx = -1) => {
    if (!s) return;
    // Tradução escondida: o significado só aparece depois do Mostrar tradução (e não gasta IA antes disso)
    if (tab === "ler" && trMode === "hidden" && !shown) { setPop({ sid: s.id, word, idx, data: null, err: "", saving: false, saved: false, hid: true }); return; }
    tapped.current = true;
    const p: WordPop = { sid: s.id, word, idx, data: null, err: "", saving: false, saved: false };
    setPop(p);
    // já salvo (nesta frase ou no dicionário)? mostra na hora, sem IA e sem esperar o trecho
    try {
      const k = await api.enWordPeek(s.id, word);
      if (k.found) { setPop((x) => (x && x.word === word ? { ...x, data: k, saved: k.saved } : x)); return; }
    } catch { /* segue para buscar */ }
    // o trecho ainda não está pronto: começa a preparar por trás, mas não espera — busca só esta palavra agora
    if (!s.prep && !prepFailed(s.idx)) ensurePrep(s.idx);
    try {
      const d = await api.enWord(s.id, word);
      setPop((x) => (x && x.word === word ? { ...x, data: d, saved: d.saved } : x));
    } catch (e) { setPop((x) => (x && x.word === word ? { ...x, err: toFail(e).msg || (e as Error).message } : x)); }
  };
  // a pessoa abriu a tradução com uma palavra escondida aberta: agora mostra o significado
  useEffect(() => { if (shown && pop?.hid) startWord(pop.word, pop.idx); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const explain = async () => {
    if (!pop) return;
    const w = pop.word;
    setPop({ ...pop, xBusy: true, xErr: false });
    try { const d = await api.enExplain(pop.sid, w); setPop((x) => (x && x.word === w ? { ...x, data: d, xBusy: false } : x)); }
    catch { setPop((x) => (x && x.word === w ? { ...x, xBusy: false, xErr: true } : x)); }
  };
  const saveWord = async () => {
    if (!pop) return;
    setPop({ ...pop, saving: true });
    try {
      const r = await api.enSaveWord(pop.sid, pop.word);
      setPop((x) => x && { ...x, saving: false, saved: true });
      if (r.existed) say("Essa palavra já estava em Palavras");
    } catch (e) { setPop((x) => x && { ...x, saving: false }); say("Não deu para guardar: " + (e as Error).message); }
  };

  const confer = () => { if (s) setRes(compare(typed, s.en)); };
  const reveal = () => { if (s) setRes(compare("", s.en)); };

  // Ler: como na revisão de cartões, o áudio que a pessoa colocou toca uma vez sozinho quando a frase aparece
  useEffect(() => {
    if (tab !== "ler" || !s?.aud || done) return;
    const h = window.setTimeout(() => pl.play(), 300);
    return () => window.clearTimeout(h);
  }, [tab, s?.id, s?.aud]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ouvir e escrever: a frase toca sozinha quando aparece
  useEffect(() => {
    if (tab !== "ouvir" || !s || res || done) return;
    const h = window.setTimeout(() => pl.play(), 250);
    return () => window.clearTimeout(h);
  }, [tab, s?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!s || done || del || find) return;
      const el = e.target as HTMLElement;
      if (el && (["INPUT", "TEXTAREA"].includes(el.tagName) || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); moveTo(i - 1); }
      else if (e.key === " ") { e.preventDefault(); speak(s.en); }
      else if ((e.key === "t" || e.key === "T") && tab === "ler") { e.preventDefault(); if (shown) setShown(false); else showTr(); }
      else if (srsOn && shown && tab === "ler" && (!isMarked(s.id) || chg) && ["1", "2", "3", "4"].includes(e.key)) { e.preventDefault(); rateIt(Number(e.key) - 1); }
      else if (e.key === "Escape") { setPop(null); setRng(null); setTrMenu(false); setSpMenu(false); setTrSel(false); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });
  useEffect(() => {
    if (!pop && !trMenu && !spMenu && !rng && !trSel) return;
    const h = (ev: PointerEvent) => { const t = ev.target as Element; if (!t.closest(".wpop, .ew, .pw, .xe, .en-menu, .en-trm, .en-spw, .xr-tw, .cm-toast")) { setPop(null); setRng(null); setTrMenu(false); setSpMenu(false); setTrSel(false); } };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [pop, trMenu, spMenu, rng, trSel]);

  // palavras da frase (as mesmas posições usadas no mapeamento): prefixo, palavra e pontuação
  const tokens = useMemo(() => (s ? s.en.split(/\s+/).filter(Boolean).map((w) => { const m = w.match(/^([^A-Za-zÀ-ÿ0-9']*)(.*?)([^A-Za-zÀ-ÿ0-9']*)$/); return m && m[2] ? { a: m[1], w: m[2], b: m[3] } : { a: "", w, b: "" }; }) : []), [s]);
  const termOf = (i: number) => (s ? s.terms.findIndex((t) => t.e.includes(i)) : -1);
  const mk = (s && marks[String(s.id)]) || NO_MARKS;
  const bold = new Set(mk.bold);
  const trVisible = shown && !!s?.pt;
  const exAt = (k: number) => (trVisible ? mk.ex.find((e) => k >= e.a && k <= e.b) : undefined);
  const setMk = (sid: number, m: SMarks) => setMarks((x) => ({ ...x, [String(sid)]: m }));
  const toggleBold = async (a: number, b: number) => {
    if (!s) return;
    const sid = s.id;
    try { const m = await marksApi.bold(sid, a, b); setMk(sid, m); const on = m.bold.includes(a); say(on ? "Em negrito no inglês e no português" : "Negrito tirado"); }
    catch (e) { say("Não deu para marcar: " + (e as Error).message); }
  };
  const markEx = async () => {
    if (!s || !rng) return;
    if (rng.a === rng.b) { say("Uma expressão tem pelo menos duas palavras: toque em outra palavra para pegar o trecho"); return; }
    const sid = s.id, r0 = rng;
    setRng({ ...r0, busy: true, err: "" });
    try { const m = await marksApi.expr(sid, r0.a, r0.b); setMk(sid, m); setRng({ a: r0.a, b: r0.b }); say("Expressão salva em Palavras, com esta frase de exemplo"); }
    catch (e) { setRng({ ...r0, busy: false, err: toFail(e).msg || (e as Error).message }); }
  };
  const unmarkEx = async (a: number, b: number) => {
    if (!s) return;
    const sid = s.id;
    try { setMk(sid, await marksApi.exprOff(sid, a, b)); setRng(null); say("Expressão desmarcada"); } catch (e) { say("Não deu para desmarcar: " + (e as Error).message); }
  };
  const tapWord = (i: number, w: string) => {
    // tocou numa expressão (com a tradução aberta): pega o trecho todo
    const ex = tab === "ler" ? exAt(i) : undefined;
    if (ex) { pl.playWord(ex.a); setPop(null); setActTerm(-1); setRng({ a: ex.a, b: ex.b }); return; }
    // já tem uma palavra aberta e tocou em outra: pega o trecho entre as duas (para negrito ou expressão)
    if (tab === "ler" && pop && pop.idx >= 0 && pop.idx !== i && !rng) {
      setRng({ a: Math.min(pop.idx, i), b: Math.max(pop.idx, i) }); setPop(null); setActTerm(-1); return;
    }
    if (rng) { setRng(null); }
    const playing = pl.on;
    pl.playWord(i); // o áudio começa dessa palavra e continua até o fim
    setActTerm(termOf(i));
    if (playing && pop && pop.idx === i) return; // tocando e já aberta: só leva o áudio
    openWord(w, i); // o significado troca para a palavra nova
  };

  if (err) {
    return (
      <div className="en-page">
        <div className="panel stack" style={{ borderColor: "var(--dg)", gap: 12 }} role="alert">
          <h2>Não deu para abrir o texto</h2>
          <p className="mu" style={{ lineHeight: 1.55 }}>{err}</p>
          <div className="row"><button className="btn" onClick={load}>Tentar de novo</button><button className="btn2" onClick={() => go("/ingles")}>Voltar para Inglês</button></div>
        </div>
      </div>
    );
  }
  if (!text || !sents) {
    return (
      <div className="en-page" aria-busy="true">
        <div className="sk" style={{ width: 260, height: 34 }} /><div className="sk" style={{ height: 52 }} /><div className="sk" style={{ height: 6 }} />
        <div className="sk" style={{ height: 220 }} />
      </div>
    );
  }
  if (!s) return <div className="en-page"><p className="mu">{rv ? "As frases desta revisão não estão mais neste texto." : "Este texto não tem frases."}</p>{rv && <button className="btn" onClick={rv.onEnd}>Continuar</button>}</div>;

  const pct = Math.round(((i + 1) / n) * 100);
  const tag = s.pt_src === "ia" ? <span className="badge" title="Traduzido pela IA">IA</span> : s.pt ? <span className="badge ok" title={s.pt_src === "voce" ? "Tradução editada por você" : "Tradução que veio no texto"}>Do texto</span> : null;

  const home = text.collection_id ? `/ingles/colecao/${text.collection_id}` : "/ingles"; // volta para onde a pessoa veio: a coleção do texto ou o Inglês
  const findItem = { label: "Achar expressões neste texto", sub: "a IA sugere, você confirma · usa o limite da IA", onClick: () => { pl.stop(); setFind({ st: "ask", sugs: [], res: {} }); } };
  const header = (
    <div className="cm-top">
      <div className="row" style={{ gap: 4, flexWrap: "nowrap", minWidth: 0 }}>
        <button className="more" aria-label={rv ? "Sair da revisão" : text.collection_id ? "Voltar para a coleção" : "Voltar para Inglês"} onClick={() => { pl.stop(); if (rv) rv.onBack(); else go(home); }}><Ico d={IC.back} s={20} /></button>
        <h1 className="en-h1">{rv ? rv.title : text.title}</h1>
      </div>
      <Dots label="Mais ações do texto" items={rv ? [findItem] : [
        { label: "Editar texto", sub: "ver e corrigir todas as frases", onClick: () => { pl.stop(); go(`/ingles/texto/${id}/editar/${i}`); } },
        { label: "Voltar ao começo", onClick: () => moveTo(0) },
        findItem,
        { label: "Tirar do Inglês...", danger: true, onClick: () => setDel(true) },
      ]} />
    </div>
  );
  const speed = (
    <span className="en-spw" style={{ position: "relative", display: "inline-flex" }}>
      <button type="button" className="spk en-rt" aria-label={"Velocidade: " + RATES.find((x) => x[0] === rate)?.[1]} aria-haspopup="menu" aria-expanded={spMenu} onClick={() => setSpMenu(!spMenu)}>{RATES.find((x) => x[0] === rate)?.[1] || "1x"}<Ico d="M6 9l6 6 6-6" s={12} /></button>
      {spMenu && (
        <div className="menu en-spm" role="menu" aria-label="Velocidade">
          {RATES.map(([r, l]) => <button key={r} role="menuitemradio" aria-checked={rate === r} className={rate === r ? "on" : ""} onClick={() => { setRate(r); setSpMenu(false); }}>{l}{r === 1 ? <span className="mu">normal</span> : r === 0.5 ? <span className="mu">bem devagar</span> : null}</button>)}
        </div>
      )}
    </span>
  );
  const controls = (
    <>
      <div className="en-ctl">
        <button type="button" className={"spk" + (speaking ? " on" : "")} aria-pressed={speaking} onClick={() => pl.toggle()}><Ico d={speaking ? "M7 6h3v12H7z M14 6h3v12h-3z" : SPK} s={15} />{speaking ? "Pausar" : "Ouvir"}</button>
        <button type="button" className="spk en-b5" aria-label="Voltar 5 segundos" title="Voltar 5 segundos" onClick={() => pl.back5()}><Ico d="M3 12a9 9 0 1 0 3-6.7 M3 4v5h5" s={15} /><span>5</span></button>
        {speed}
        {pl.own && <span className="badge en-own" title="Áudio que você colocou nesta frase"><Ico d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3" s={12} />Seu áudio</span>}
      </div>
      <Timeline p={pl} />
      {s && prepUi && prepUi.b === Math.floor(s.idx / WB) && (prepUi.st === "load"
        ? <p className="en-prep" role="status"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={13} /></span>Preparando as palavras deste trecho (frases {prepUi.b * WB + 1} a {Math.min(n, prepUi.b * WB + WB)})...</p>
        : <div className="en-prep er" role="alert"><span>Não deu para preparar as palavras deste trecho. Tocar numa palavra busca só ela.</span><button type="button" className="lk" onClick={() => ensurePrep(s.idx)}>Tentar de novo</button></div>)}
      {pl.blocked && <p className="nbh">O navegador não tocou o som sozinho. Toque em Ouvir.</p>}
    </>
  );

  // o que está em destaque agora (caixinha cinza): o trecho escolhido, a palavra aberta ou o par do mapeamento
  const hlEn = new Set<number>(rng ? Array.from({ length: rng.b - rng.a + 1 }, (_, k) => rng.a + k) : actTerm >= 0 && s.terms[actTerm] ? s.terms[actTerm].e : pop && pop.idx >= 0 ? [pop.idx] : []);
  const hlPt = new Set<number>(s.terms.filter((t) => t.e.some((k) => hlEn.has(k))).flatMap((t) => t.p));
  // o destaque é exatamente um par do Ligar palavras? acende na cor dele (no inglês e no português); senão fica cinza
  const hlTerms = s.terms.map((t, k) => (t.e.some((x) => hlEn.has(x)) ? k : -1)).filter((k) => k >= 0);
  const hlOne = hlTerms.length === 1 && s.terms[hlTerms[0]].e.every((x) => hlEn.has(x)) && Array.from(hlEn).every((x) => s.terms[hlTerms[0]].e.includes(x)) ? hlTerms[0] : -1;
  const pcCls = (on: boolean) => (on && hlOne >= 0 ? " pc m" + (hlOne % TERM_COLORS + 1) : "");
  const ptBold = new Set<number>(s.terms.filter((t) => t.e.some((k) => bold.has(k))).flatMap((t) => t.p));
  const ptEx = new Set<number>(trVisible ? s.terms.filter((t) => t.e.some((k) => !!exAt(k))).flatMap((t) => t.p) : []);
  const tapPt = (j: number) => {
    const t = s.terms.find((x) => x.p.includes(j));
    if (!t || !t.e.length) { say("Esta palavra não está ligada a nenhuma do inglês"); return; }
    const a = Math.min(...t.e), b = Math.max(...t.e);
    if (a === b && !exAt(a)) { setRng(null); tapWord(a, tokens[a]?.w || ""); return; }
    const ex = exAt(a);
    setPop(null); setActTerm(-1); setRng(ex ? { a: ex.a, b: ex.b } : { a, b });
  };
  const rngText = rng ? tokens.slice(rng.a, rng.b + 1).map((t) => t.w).join(" ") : "";
  const rngEx = rng ? mk.ex.find((e) => e.a === rng.a && e.b === rng.b) : undefined;
  const rngBold = rng ? Array.from({ length: rng.b - rng.a + 1 }, (_, k) => rng.a + k).every((k) => bold.has(k)) : false;

  let card;
  const sessVals = Object.values(sess);
  if (done && srsOn && sessVals.length) {
    const cnt = [0, 1, 2, 3].map((r) => sessVals.filter((x) => x === r).length);
    const hard = Object.entries(sess).filter(([, r]) => r <= 1).map(([k]) => Number(k));
    card = (
      <div className="panel stack en-done" style={{ textAlign: "center", alignItems: "center", padding: 32, gap: 12 }}>
        <span className="en-dok"><Ico d={CHECK} s={26} /></span>
        <h1>Texto concluído</h1>
        <p className="mu">Você disse como foi {sessVals.length === 1 ? "1 frase" : sessVals.length + " frases"} de “{text.title}”.</p>
        <div className="en-sum">{cnt.map((c, r) => <div key={r} className={"r" + r}><b>{c}</b><span>{RATE_LABELS[r]}</span></div>)}</div>
        <p className="mu en-sumn">{cnt[0] ? `${cnt[0] === 1 ? "1 frase volta" : cnt[0] + " frases voltam"} daqui a 10 minutos; as outras, nos próximos dias.` : "As frases voltam nos próximos dias, as difíceis primeiro."}</p>
        <div className="row" style={{ justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
          {hard.length > 0 && <button className="btn2" onClick={() => go(`/ingles/revisar/${id}/${hard.join(",")}`)}>Revisar as difíceis agora · {hard.length}</button>}
          <button className="btn" onClick={() => go(home)}>{text.collection_id ? "Voltar para a coleção" : "Voltar para Inglês"}</button>
        </div>
      </div>
    );
  } else if (done) {
    card = (
      <div className="panel stack" style={{ textAlign: "center", alignItems: "center", padding: 32, gap: 12 }}>
        <span className="mono">FIM DO TEXTO</span>
        <h1>Muito bem</h1>
        <p className="mu">Você chegou ao fim de “{text.title}”. As palavras que guardou estão em Palavras.</p>
        <div className="row" style={{ justifyContent: "center" }}>
          <button className="btn2" onClick={() => moveTo(0)}>Ler de novo</button>
          <button className="btn" onClick={() => go(home)}>{text.collection_id ? "Voltar para a coleção" : "Voltar para Inglês"}</button>
        </div>
      </div>
    );
  } else if (tab === "ler") {
    card = (
      <div className="panel card-face en-card" style={{ position: "relative" }}>
        <button className="more boxed en-edit" aria-label="Editar esta frase" title="Editar esta frase" onClick={() => { pl.stop(); setPop(null); go(`/ingles/texto/${id}/editar/${i}`); }}><Ico d={IC.ed} s={17} /></button>
        {rv && <span className="en-src"><Ico d={FOLD} s={13} />{text.title} · frase {s.idx + 1}</span>}
        <div className="en-sent" lang="en">
          {tokens.map((t, k) => {
            const cls = "ew" + (bold.has(k) ? " eb" : "") + (exAt(k) ? " ex" : "") + runCls(hlEn, k) + pcCls(hlEn.has(k))
              + (pl.on && pl.word >= 0 ? (k < pl.word ? " said" : k === pl.word ? " cur" : "") : "");
            return <span key={k}>{k > 0 ? " " : ""}{t.a}<span className={cls} role="button" tabIndex={0} onClick={() => tapWord(k, t.w)} onKeyDown={(e) => { if (e.key === "Enter") tapWord(k, t.w); }}>{t.w}</span>{t.b}</span>;
          })}
        </div>
        {pop && (
          <div className="wpop" role="dialog" aria-label={"Significado de " + pop.word}>
            <div className="wph"><b className="wword" lang="en">{pop.data?.word || pop.word}</b>{pl.own && pop.idx >= 0
              ? <button type="button" className="spk en-spk" aria-label="Ouvir a palavra no seu áudio" title="Ouvir no seu áudio" onClick={(e) => { e.stopPropagation(); pl.playSpan(pop.idx); }}><Ico d={SPK} s={15} /></button>
              : <SpeakEn text={pop.data?.word || pop.word} small label="Ouvir a palavra" />}<span style={{ flex: 1 }} /><button type="button" className="tb" aria-label="Fechar" onClick={() => setPop(null)}><Ico d={IC.x} s={14} /></button></div>
            {pop.hid ? (
              <p className="mu wm-hid">Significado escondido. Ele aparece quando você toca em Mostrar tradução.</p>
            ) : pop.err ? (
              <div className="en-er" role="alert" style={{ padding: "8px 10px" }}><Ico d={BAD} s={16} /><div>{pop.err}</div><button className="btn2" onClick={() => { const w = pop.word, k = pop.idx; setPop(null); window.setTimeout(() => openWord(w, k), 0); }}>Tentar de novo</button></div>
            ) : !pop.data ? (
              <p className="en-ld mu"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span>{pop.wait ? "Quase pronto, preparando o trecho..." : "Buscando o significado..."}</p>
            ) : (
              <>
                {(pop.data.ipa || pop.data.pos || pop.data.dict) && <span className="mono">{[pop.data.ipa, pop.data.pos, pop.data.dict ? "DO SEU DICIONÁRIO" : ""].filter(Boolean).join(" · ")}</span>}
                <p className="wm">{pop.data.meaning}</p>
                {pop.data.context ? <p className="mu" style={{ margin: 0, fontSize: 12.5 }}>{pop.data.context}</p>
                  : pop.xBusy ? <p className="en-ld mu" style={{ fontSize: 12.5 }}><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={14} /></span>Explicando nesta frase...</p>
                  : pop.xErr ? <div className="en-xe" role="alert"><span>A IA não explicou agora.</span><button type="button" className="lk" onClick={explain}>Tentar de novo</button></div>
                  : <button type="button" className="lk en-xl" onClick={explain}><Ico d={SPARK} s={13} />Explicar nesta frase</button>}
                {pop.saved
                  ? <div className="wok"><Ico d={CHECK} s={16} />Guardada em Palavras · entra na revisão</div>
                  : <button className="btn2 block wsave" disabled={pop.saving} onClick={saveWord}><Ico d={BOOKM} s={16} />{pop.saving ? "Guardando..." : "Guardar em Palavras"}</button>}
              </>
            )}
            {pop.idx >= 0 && (
              <>
                <p className="mu xw-hint">Toque em outra palavra da frase para pegar o trecho todo.</p>
                <div className="xw-acts">
                  <button type="button" className={"btn2 xw-a" + (bold.has(pop.idx) ? " on" : "")} onClick={() => toggleBold(pop.idx, pop.idx)}><Ico d={BOLD} s={15} />{bold.has(pop.idx) ? "Tirar negrito" : "Negrito"}</button>
                  <button type="button" className="btn2 xw-a" onClick={() => say("Uma expressão tem pelo menos duas palavras: toque em outra palavra para pegar o trecho")}><Ico d={LINK} s={15} />É uma expressão</button>
                </div>
              </>
            )}
          </div>
        )}
        {rng && (
          <div className="wpop xw-rng" role="dialog" aria-label={"Trecho " + rngText}>
            <div className="wph"><b className="wword" lang="en">{rngEx ? rngEx.text : rngText}</b>{rngEx && <span className="xw-chip">expressão</span>}<span style={{ flex: 1 }} /><button type="button" className="tb" aria-label="Fechar" onClick={() => setRng(null)}><Ico d={IC.x} s={14} /></button></div>
            {rng.busy ? <p className="en-ld mu"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span>Buscando o sentido da expressão...</p>
              : rng.err ? <div className="en-er" role="alert" style={{ padding: "8px 10px" }}><Ico d={BAD} s={16} /><div>{rng.err}</div><button className="btn2" onClick={markEx}>Tentar de novo</button></div>
              : rngEx && trMode === "hidden" && !shown ? <p className="mu wm-hid">Significado escondido. Ele aparece quando você toca em Mostrar tradução.</p>
              : rngEx ? <><p className="wm">{rngEx.meaning}</p><p className="mu xw-hint"><Ico d={BOOKM} s={13} />Está nas suas Palavras, com esta frase de exemplo.</p></>
              : <p className="mu xw-hint">Trecho escolhido. Marque como expressão se ele tiver um sentido próprio, como <i>come up with</i>.</p>}
            {!rng.busy && (
              <div className="xw-acts">
                <button type="button" className={"btn2 xw-a" + (rngBold ? " on" : "")} onClick={() => toggleBold(rng.a, rng.b)}><Ico d={BOLD} s={15} />{rngBold ? "Tirar negrito" : "Negrito"}</button>
                {rngEx
                  ? <button type="button" className="btn2 xw-a on" onClick={() => unmarkEx(rngEx.a, rngEx.b)}><Ico d={LINK} s={15} />Desmarcar expressão</button>
                  : <button type="button" className="btn2 xw-a" onClick={markEx}><Ico d={LINK} s={15} />É uma expressão</button>}
              </div>
            )}
          </div>
        )}
        {controls}
        <div className="en-trw">
          {!shown ? (
            srsOn ? null : <button className="btn2 block" onClick={showTr}>Mostrar tradução</button>
          ) : trBusy ? (
            <p className="en-ld mu"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span>{s.pt ? "Traduzindo de novo..." : `Traduzindo este trecho (frases ${Math.floor(s.idx / 20) * 20 + 1} a ${Math.min(n, Math.floor(s.idx / 20) * 20 + 20)})...`}</p>
          ) : trFail ? (
            <div className="en-er" role="alert"><Ico d={BAD} s={16} /><div><b>Não deu para traduzir agora.</b><br /><span className="mu">{trFail.msg} O texto e a voz continuam funcionando.</span></div><button className="btn2" onClick={s.pt ? retranslate : showTr}>Tentar de novo</button></div>
          ) : edit !== null ? (
            <div className="stack" style={{ gap: 8 }}>
              <span className="mono">EDITAR TRADUÇÃO</span>
              <textarea className="field en-ta" rows={2} autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} />
              <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}><button className="btn2" onClick={() => setEdit(null)} disabled={editBusy}>Cancelar</button><button className="btn" disabled={editBusy || !edit.trim()} onClick={saveEdit}>{editBusy ? "Salvando..." : "Salvar"}</button></div>
            </div>
          ) : s.pt ? (
            <div className="en-trb">
              <p className="en-tr">{s.pt.split(/\s+/).filter(Boolean).map((w, j) => {
                const ptSet = new Set(Array.from(hlPt));
                return <span key={j}>{j > 0 ? " " : ""}<span className={"pw" + (ptBold.has(j) ? " eb" : "") + (ptEx.has(j) ? " ex" : "") + runCls(ptSet, j) + pcCls(ptSet.has(j))} role="button" tabIndex={0} onClick={() => tapPt(j)} onKeyDown={(e) => { if (e.key === "Enter") tapPt(j); }}>{w}</span></span>;
              })}</p>
              {trVisible && mk.ex.length > 0 && <div className="xe-l">{mk.ex.map((e) => <button key={e.a + "-" + e.b} type="button" className={"xe" + (rng && rng.a === e.a && rng.b === e.b ? " on" : "")} onClick={() => { setPop(null); setActTerm(-1); setRng({ a: e.a, b: e.b }); }}><span className="xe-k">EXPRESSÃO</span><b>{e.text}</b><span className="mu">{e.meaning}</span></button>)}</div>}
              <div className="en-trm">
                {tag}
                <span style={{ position: "relative", display: "inline-flex" }}>
                  <button className="more" aria-label="Ações da tradução" aria-haspopup="menu" aria-expanded={trMenu} onClick={() => setTrMenu(!trMenu)}>⋯</button>
                  {trMenu && (
                    <div className="menu en-menu" role="menu">
                      <button role="menuitem" onClick={() => { setTrMenu(false); setEdit(s.pt); }}>Editar tradução</button>
                      <button role="menuitem" onClick={retranslate}>Traduzir de novo<span className="mu">usa 1 chamada da IA</span></button>
                    </div>
                  )}
                </span>
              </div>
            </div>
          ) : null}
          {srsOn && isMarked(s.id) && !chg && <p className="en-was"><Ico d={CHECK} s={13} /><span>Você marcou <b className={"r" + (sess[s.id] ?? cardOf(s.id).last)}>{RATE_LABELS[sess[s.id] ?? cardOf(s.id).last]}</b> · {cardOf(s.id).back === "agora" ? "já está na revisão de hoje" : "volta em " + (cardOf(s.id).back || cardOf(s.id).intervals[String(sess[s.id])])}</span><button type="button" className="lk en-chg" onClick={() => { setChg(true); if (!shown) showTr(); }}>Trocar</button></p>}
        </div>
      </div>
    );
  } else {
    const r = res;
    card = (
      <div className="panel card-face en-card">
        {!r ? (
          <>
            <div className="en-lis">
              <button type="button" className="en-play" aria-label={speaking ? "Parar" : "Ouvir a frase"} onClick={() => speak(s.en)}><Ico d={speaking ? "M7 6h3v12H7z M14 6h3v12h-3z" : IC.play} s={26} /></button>
              <div className="stack" style={{ gap: 6, minWidth: 0, flex: 1 }}><b>Ouça e escreva o que entendeu</b>
                <div className="en-ctl"><button type="button" className="spk en-b5" aria-label="Voltar 5 segundos" title="Voltar 5 segundos" onClick={() => pl.back5()}><Ico d="M3 12a9 9 0 1 0 3-6.7 M3 4v5h5" s={15} /><span>5</span></button>{speed}{pl.own && <span className="badge en-own"><Ico d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3" s={12} />Seu áudio</span>}</div>
              </div>
            </div>
            <Timeline p={pl} />
            <textarea className="field en-in" rows={3} lang="en" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Escreva aqui o que você ouviu" aria-label="O que você ouviu" value={typed}
              onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (typed.trim()) confer(); } }} />
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8 }}>
              <button className="btn2" onClick={reveal}>Não sei, mostrar</button>
              <button className="btn" disabled={!typed.trim()} onClick={confer}>Conferir</button>
            </div>
          </>
        ) : (
          <>
            <div className="en-res">
              <span className={"ring" + (r.ok === r.total ? " ok" : r.ok / Math.max(1, r.total) >= 0.6 ? "" : " lo")}>{r.ok}/{r.total}</span>
              <div><b>{r.ok === r.total ? "Perfeito" : r.ok / Math.max(1, r.total) >= 0.6 ? "Quase tudo certo" : r.ok === 0 ? "Vamos de novo" : "Dá para melhorar"}</b><br />
                <span className="mu" style={{ fontSize: 13 }}>{r.ok} de {r.total} palavras.{r.wrong ? ` Errou ${r.wrong}.` : ""}{r.missing ? ` Faltou ${r.missing}.` : ""}</span></div>
            </div>
            <p className="en-dw" lang="en">{r.diff.map((d, k) => <span key={k}><span className={"dw " + d.k}>{d.t}</span>{" "}</span>)}</p>
            {r.diff.some((d) => d.k !== "ok") && <div className="en-leg mu">{r.diff.some((d) => d.k === "bad") && <span><i className="dw bad">riscada</i> você escreveu</span>}{r.diff.some((d) => d.k === "fix") && <span><i className="dw fix">verde</i> o certo</span>}{r.diff.some((d) => d.k === "miss") && <span><i className="dw miss">sublinhada</i> faltou</span>}</div>}
            {s.pt && <p className="en-tr" style={{ fontSize: 16 }}>{s.pt}</p>}
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8 }}>
              <button className="btn2" onClick={() => { setRes(null); setTyped(""); pl.play(); }}>Tentar de novo</button>
              <button className="btn" onClick={next}>{i >= n - 1 ? "Concluir" : "Próxima frase"}</button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="en-page stack" style={{ gap: 18 }}>
      {header}
      <div className="study-wrap">
        {!rv && <div className="tabs" role="tablist" aria-label="Modo">
          <button role="tab" aria-selected={tab === "ler"} className={tab === "ler" ? "on" : ""} onClick={() => { setTab("ler"); setRes(null); setTyped(""); pl.stop(); }}>Ler</button>
          <button role="tab" aria-selected={tab === "ouvir"} className={tab === "ouvir" ? "on" : ""} onClick={() => { setTab("ouvir"); setPop(null); setRng(null); setShown(false); pl.stop(); }}>Ouvir e escrever</button>
        </div>}
        <div className="row xr-top" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
          <span className="mono">{rv ? `FRASE ${rv.pos + i + 1} DE ${rv.total}` : `FRASE ${i + 1} DE ${n}`}</span>
          {tab === "ler" && (
            <span className="xr-tw">
              <button type="button" className="xr-tb" aria-haspopup="menu" aria-expanded={trSel} onClick={() => setTrSel(!trSel)}><Ico d={trMode === "open" ? EYE : EYEOFF} s={14} />Tradução: <b>{trMode === "open" ? "aberta" : "escondida"}</b><Ico d="M6 9l6 6 6-6" s={13} /></button>
              {trSel && (
                <div className="menu xr-menu" role="menu" aria-label="Tradução">
                  <button role="menuitemradio" aria-checked={trMode === "hidden"} className={trMode === "hidden" ? "on" : ""} onClick={() => { setTrMode("hidden"); setTrSel(false); if (!shown) setPop(null); say("Palavras sem significado ao tocar"); }}><Ico d={EYEOFF} s={15} /><span><b>Escondida</b><small>Tocar na palavra não mostra o significado</small></span></button>
                  <button role="menuitemradio" aria-checked={trMode === "open"} className={trMode === "open" ? "on" : ""} onClick={() => { setTrMode("open"); setTrSel(false); if (pop?.hid) startWord(pop.word, pop.idx); say("Palavras com significado ao tocar"); }}><Ico d={EYE} s={15} /><span><b>Aberta</b><small>Tocar na palavra mostra o significado</small></span></button>
                  <p className="xr-mnote">A frase inteira só aparece traduzida no Mostrar tradução. Vale na leitura e na revisão.</p>
                </div>
              )}
            </span>
          )}
        </div>
        {(() => { const v = rv ? Math.round(((rv.pos + i + (shown ? 1 : 0)) / Math.max(1, rv.total)) * 100) : pct; return <div className="progress" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}><i style={{ width: v + "%" }} /></div>; })()}
        {card}
        {!done && tab === "ler" && srsOn && (!shown ? (
          <div className="en-nav">
            <button className="btn2" aria-label="Frase anterior" disabled={i === 0} onClick={() => moveTo(i - 1)}><Ico d={IC.chL} s={18} /><span className="lb">Anterior</span></button>
            <button className="btn en-showtr" onClick={showTr}>Mostrar tradução</button>
          </div>
        ) : isMarked(s.id) && !chg ? (
          <div className="en-nav">
            <button className="btn2" aria-label="Frase anterior" disabled={i === 0} onClick={() => moveTo(i - 1)}><Ico d={IC.chL} s={18} /><span className="lb">Anterior</span></button>
            <button className="btn en-showtr" onClick={next}>{i >= n - 1 ? (rv ? "Continuar" : "Terminar texto") : "Próxima frase"}</button>
          </div>
        ) : (
          <>
            <div className="rate">
              {[0, 1, 2, 3].map((r) => <button key={r} className={"r" + r} onClick={() => rateIt(r)}>{RATE_LABELS[r]}<small>{cardOf(s.id).intervals[String(r)]}</small></button>)}
            </div>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
              <button className="lk en-prv" disabled={i === 0} onClick={() => moveTo(i - 1)}><Ico d={IC.chL} s={14} />Anterior</button>
              {chg && isMarked(s.id) ? <button className="lk en-keep" onClick={() => setChg(false)}>Manter {RATE_LABELS[sess[s.id] ?? cardOf(s.id).last]}</button> : <span className="mu en-q">Como foi entender esta frase?</span>}
            </div>
          </>
        ))}
        {!done && !(tab === "ouvir" && res) && !(tab === "ler" && srsOn) && (
          <div className="en-nav">
            <button className="btn2" aria-label="Frase anterior" disabled={i === 0} onClick={() => moveTo(i - 1)}><Ico d={IC.chL} s={18} /><span className="lb">Anterior</span></button>
            <button className="btn" aria-label={i >= n - 1 ? "Concluir o texto" : "Próxima frase"} onClick={next}><span className="lb">{i >= n - 1 ? "Concluir" : "Próxima"}</span><Ico d={IC.chR} s={18} /></button>
          </div>
        )}
        {!done && <p className="mu en-hint">{tab === "ler" ? "Toque numa palavra (no inglês ou no português) para ver o significado, deixar em negrito ou marcar como expressão." : "Atalhos: espaço ouve de novo, Enter confere. Pontuação e maiúsculas não contam."}</p>}
      </div>
      {del && (
        <Confirm title="Tirar este texto do Inglês?" cta="Tirar do Inglês" note="Não dá para desfazer."
          body={<><p className="cm-q">“{text.title}”</p><p style={{ marginTop: 8 }}>Você perde onde parou e as traduções deste texto. As palavras que você guardou continuam em Palavras{text.kind === "fonte" ? ", e a fonte continua na matéria" : ""}.</p></>}
          onCancel={() => setDel(false)}
          onConfirm={async () => { try { await api.enDelete(id); go(home); } catch (e) { setDel(false); say("Não deu para tirar: " + (e as Error).message); } }} />
      )}
      {find && <FindDlg f={find} setF={setFind} tid={id} sents={sents} onMarked={(sid, m) => setMk(sid, m)} />}
      {toast && <div className="cm-toast" role="status">{toast}</div>}
    </div>
  );
}

/** "Achar expressões neste texto": a IA sugere, a pessoa confirma ou descarta cada uma. Usa 1 pedido do limite da IA. */
function FindDlg({ f, setF, tid, sents, onMarked }: { f: FindSt; setF: (f: FindSt | null) => void; tid: number; sents: EnSentence[]; onMarked: (sid: number, m: SMarks) => void }) {
  const run = () => {
    setF({ ...f, st: "load" });
    marksApi.find(tid).then((sugs) => setF({ st: "list", sugs, res: {} })).catch((e) => setF({ ...f, st: "err", err: toFail(e).msg || (e as Error).message }));
  };
  const key = (g: ExSug) => g.sid + ":" + g.a + "-" + g.b;
  const yes = async (g: ExSug) => {
    setF({ ...f, res: { ...f.res, [key(g)]: "busy" } });
    try { const m = await marksApi.expr(g.sid, g.a, g.b, g.meaning); onMarked(g.sid, m); setF({ ...f, res: { ...f.res, [key(g)]: "y" } }); }
    catch { setF({ ...f, res: { ...f.res, [key(g)]: undefined as unknown as "n" } }); }
  };
  const close = () => setF(null);
  return (
    <div className="overlay" onClick={() => f.st !== "load" && close()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-label="Achar expressões" onClick={(e) => e.stopPropagation()}>
        {f.st === "ask" && <>
          <h2>Achar expressões neste texto?</h2>
          <p className="mu" style={{ margin: 0, lineHeight: 1.5 }}>A IA lê as {sents.length} frases e sugere as expressões (como <i>come up with</i>). Nada é marcado sem você confirmar.</p>
          <p className="xo-warn"><Ico d={BAD} s={14} />Usa 1 pedido do seu limite da IA.</p>
          <div className="cm-btns"><button className="btn2" onClick={close}>Cancelar</button><button className="btn" onClick={run}><Ico d={SPARK} s={15} />Achar expressões</button></div>
        </>}
        {f.st === "load" && <><h2>Procurando expressões...</h2><p className="en-ld mu"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span>Lendo as frases do texto</p></>}
        {f.st === "err" && <>
          <h2>Não deu para procurar agora</h2>
          <div className="en-er" role="alert"><Ico d={BAD} s={16} /><div>{f.err}</div></div>
          <div className="cm-btns"><button className="btn2" onClick={close}>Fechar</button><button className="btn" onClick={run}>Tentar de novo</button></div>
        </>}
        {f.st === "list" && <>
          <h2>{f.sugs.length ? `A IA achou ${f.sugs.length === 1 ? "1 expressão" : f.sugs.length + " expressões"}` : "Nenhuma expressão nova"}</h2>
          <p className="mu" style={{ margin: 0 }}>{f.sugs.length ? "Confirme as que quer marcar. As confirmadas vão para Palavras com a frase de exemplo." : "A IA não achou expressões que ainda não estejam marcadas neste texto."}</p>
          {f.sugs.length > 0 && <div className="xo-sug">{f.sugs.map((g) => {
            const st = f.res[key(g)];
            return (
              <div key={key(g)} className={"xo-sg" + (st === "y" ? " yes" : st === "n" ? " no" : "")}>
                <span className="xo-st"><b>{g.text}</b><small>{g.meaning} · <i>frase {g.idx + 1}</i></small></span>
                {!st ? <><button className="more" aria-label="Descartar" onClick={() => setF({ ...f, res: { ...f.res, [key(g)]: "n" } })}><Ico d={IC.x} s={15} /></button><button className="btn2 xo-yes" onClick={() => yes(g)}><Ico d={CHECK} s={14} />Marcar</button></>
                  : st === "busy" ? <span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={15} /></span>
                  : <span className="xo-dn">{st === "y" ? "Marcada" : "Descartada"}</span>}
              </div>
            );
          })}</div>}
          <div className="cm-btns"><button className="btn" onClick={close}>Pronto</button></div>
        </>}
      </div>
    </div>
  );
}

/** Linha do tempo do áudio da frase (igual à da revisão de cartões). */
export function Timeline({ p }: { p: Player }) {
  const fin = Number.isFinite(p.d) && p.d > 0;
  const w = fin ? Math.min(100, (p.t / p.d) * 100) : 0;
  const seek = (e: React.MouseEvent<HTMLSpanElement>) => { const r = e.currentTarget.getBoundingClientRect(); p.seek((e.clientX - r.left) / r.width); };
  const key = (e: React.KeyboardEvent) => {
    if (!fin) return;
    if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); p.seek(Math.min(1, (p.t + 2) / p.d)); }
    if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); p.seek(Math.max(0, (p.t - 2) / p.d)); }
  };
  return (
    <div className="tl">
      <span>{mmss(p.t)}</span>
      <span className="tr" role="slider" tabIndex={0} aria-label="Ir para um ponto do áudio" aria-valuemin={0} aria-valuemax={Math.round(p.d || 0)} aria-valuenow={Math.round(p.t)} aria-valuetext={mmss(p.t)} onClick={seek} onKeyDown={key}>
        <i style={{ width: w + "%" }} /><b style={{ left: w + "%" }} />
      </span>
      <span>{fin ? mmss(Math.ceil(p.d)) : "0:00"}</span>
    </div>
  );
}
