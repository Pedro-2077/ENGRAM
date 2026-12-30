import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as PEvt } from "react";
import { api, EnBookS, EnCollection, EnText, EnWord } from "../api";
import { go } from "../router";
import { nextCol } from "./next";
import { Ico, IC } from "../components";
import { useLesson } from "./lesson";

const CHEV = "M6 9l6 6 6-6";
const SPIN = "M12 3a9 9 0 1 0 9 9";
const ARL = "M15 6l-6 6 6 6";
const ARR = "M9 6l6 6-6 6";
const FS_MIN = 17, FS_MAX = 27, GAP = 40, PHRASE_MAX = 12;

/** Igual ao backend (_wkey): a palavra como é guardada no dicionário. */
const wkey = (w: string) => w.toLowerCase().replace(/[^a-z'\- ]/g, "").trim();
const norm = (w: string) => w.toLowerCase().replace(/[^a-z' ]/g, "").replace(/\s+/g, " ").trim();
const isFin = (t: EnText) => t.n > 0 && t.seen >= t.n - 1;
const isNew = (t: EnText) => !(t.opened || t.seen > 0 || t.pos > 0);

type Chap = { text: EnText; ss: EnBookS[]; ps: EnBookS[][]; marked: boolean };
type Card =
  | { k: "word"; pos: string; sid: number; tid: number; word: string; key: string; data: (EnWord & { found?: boolean }) | null; err: string; wait: boolean }
  | { k: "full" | "multi" | "part" | "big"; txt: string; sids: number[]; pt: string; note: string; load: boolean; err: string; mapped: boolean };

/** Parágrafos: usa as marcas do texto; sem marcas, junta de 4 em 4 frases e abre parágrafo novo em fala. */
function paragraphs(ss: EnBookS[]): { ps: EnBookS[][]; marked: boolean } {
  const marked = ss.filter((s) => s.par).length >= 2;
  const ps: EnBookS[][] = [];
  ss.forEach((s) => {
    const last = ps[ps.length - 1];
    const speech = /^["“‘]/.test(s.en.trim());
    const start = !last || (marked ? s.par : last.length >= 4 || (speech && last.length >= 1));
    if (start) ps.push([s]); else last.push(s);
  });
  return { ps, marked };
}

function stored<T extends string | number>(k: string, d: T, ok: (v: string) => boolean): T {
  try { const v = localStorage.getItem(k); if (v !== null && ok(v)) return (typeof d === "number" ? Number(v) : v) as T; } catch { /* sem armazenamento */ }
  return d;
}
function keep(k: string, v: string | number) { try { localStorage.setItem(k, String(v)); } catch { /* sem armazenamento */ } }

/** Aba "Só inglês" da coleção: o inglês de todos os textos corrido como um livro (capítulos), em rolagem ou em páginas.
 *  A tradução vem desligada: ligada, mostra o que já está salvo e só pede à IA o que falta. */
export function Book({ cid, texts, say, onPatched }: { cid: number; texts: EnText[]; say: (m: string) => void; onPatched: (t: EnText) => void }) {
  const [chs, setChs] = useState<Chap[] | null>(null);
  const [err, setErr] = useState("");
  const [nc, setNc] = useState<EnCollection | null>(null);
  useEffect(() => { nextCol(cid).then(setNc).catch(() => {}); }, [cid]);
  const [start, setStart] = useState<{ ci: number; idx: number; mk: number } | null>(null);
  const [lay, setLay] = useState<string>(() => stored("engram.book.lay", "scroll", (v) => v === "scroll" || v === "pages"));
  const [fs, setFs] = useState<number>(() => stored("engram.book.fs", 21, (v) => Number(v) >= FS_MIN && Number(v) <= FS_MAX));
  const [th, setTh] = useState<string>(() => stored("engram.book.th", "dark", (v) => v === "dark" || v === "paper"));
  const [tr, setTr] = useState<string>(() => stored("engram.book.tr", "off", (v) => v === "on" || v === "off"));
  const [menu, setMenu] = useState<"" | "ch" | "aa">("");
  const [card, setCard] = useState<Card | null>(null);
  const [seen, setSeen] = useState<Record<string, { sid: number; text: string; word: boolean }>>({});
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [pts, setPts] = useState<Record<number, string>>({}); // traduções que chegaram agora
  const [pct, setPct] = useState(0);
  const [pg, setPg] = useState({ i: 0, S: 1, per: 2, ch: 0 });
  const sc = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const vp = useRef<HTMLDivElement>(null);
  const cols = useRef<HTMLDivElement>(null);
  const tok = useRef(0);
  const timer = useRef<number>();
  const quiet = useRef(0);
  const last = useRef<Record<number, number>>({});
  const done = useRef<Set<number>>(new Set());
  const anchor = useRef<{ tid: number; idx: number } | null>(null);
  const ls = useLesson();
  const on = tr === "on";

  const sid2 = useMemo(() => { const m: Record<number, { ci: number; s: EnBookS }> = {}; (chs || []).forEach((c, ci) => c.ss.forEach((s) => { m[s.id] = { ci, s }; })); return m; }, [chs]);
  const ptOf = (id: number) => pts[id] ?? sid2[id]?.s.pt ?? "";

  const load = useCallback(() => {
    setErr(""); setChs(null); setCard(null);
    api.enBook(cid).then((d) => {
      const cs: Chap[] = d.chapters.map((c) => ({ text: c.text, ss: c.sentences, ...paragraphs(c.sentences) }));
      const ci = Math.max(0, cs.findIndex((c) => !isFin(c.text)));
      const t = cs[ci]?.text;
      const idx = t && !isFin(t) && t.pos > 0 ? Math.min(t.pos, t.n - 1) : 0;
      const pi = cs[ci] ? cs[ci].ps.findIndex((p) => p.some((s) => s.idx === idx)) : -1;
      cs.forEach((c) => { last.current[c.text.id] = c.text.pos; });
      done.current = new Set();
      setStart({ ci, idx, mk: idx > 0 && pi > 0 ? pi : -1 });
      setChs(cs);
    }).catch((e) => setErr((e as Error).message || "Não deu para abrir o livro."));
  }, [cid]);
  useEffect(() => { load(); return () => window.clearTimeout(timer.current); }, [load]);

  // ---- páginas: mede, vai para uma frase, vira ----
  const step = () => (vp.current ? vp.current.clientWidth + GAP : 1);
  const measure = useCallback(() => {
    const c = cols.current, v = vp.current;
    if (!c || !v) return;
    const W = v.clientWidth, per = W > 640 ? 2 : 1;
    const S = Math.max(1, Math.round((c.scrollWidth + GAP) / (W + GAP)));
    setPg((p) => ({ ...p, S, per, i: Math.min(p.i, S - 1) }));
  }, []);
  const sentEl = (root: HTMLElement | null, tid: number, idx: number) => root?.querySelector<HTMLElement>(`[data-s="${tid}.${idx}"]`) || null;
  const goStart = useCallback(() => {
    if (!chs || !start) return;
    const root = lay === "pages" ? cols.current : sheet.current;
    if (!root) return;
    quiet.current = Date.now() + 900;
    if (anchor.current) { // trocou de modo ou de tamanho: fica na mesma frase
      const a = anchor.current; anchor.current = null;
      const el = sentEl(root, a.tid, a.idx);
      if (el && lay === "pages") { measure(); setPg((p) => ({ ...p, i: Math.floor(el.offsetLeft / step()) })); return; }
      if (el && sc.current) { sc.current.scrollTop = Math.max(0, el.getBoundingClientRect().top - sc.current.getBoundingClientRect().top + sc.current.scrollTop - 12); return; }
    }
    const t = chs[start.ci]?.text;
    if (!t) return;
    const target = start.mk >= 0 ? root.querySelector<HTMLElement>(".lv-mk") : root.querySelector<HTMLElement>(`[data-ch="${t.id}"]`);
    if (lay === "pages") {
      measure();
      setPg((p) => ({ ...p, i: target ? Math.floor(target.offsetLeft / step()) : 0 }));
    } else if (sc.current && target) {
      sc.current.scrollTop = Math.max(0, target.getBoundingClientRect().top - sc.current.getBoundingClientRect().top + sc.current.scrollTop - (start.mk >= 0 ? 36 : 12));
    } else if (sc.current) sc.current.scrollTop = 0;
  }, [chs, start, lay, measure]);
  useLayoutEffect(() => { goStart(); }, [goStart, fs]);
  useLayoutEffect(() => { if (lay === "pages") measure(); }, [lay, fs, chs, measure]);
  useEffect(() => {
    if (lay !== "pages") return;
    const h = () => measure();
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, [lay, measure]);
  useLayoutEffect(() => { // capítulo da página e porcentagem
    if (lay !== "pages" || !cols.current) return;
    const st = step();
    let ch = 0;
    cols.current.querySelectorAll<HTMLElement>("[data-ch]").forEach((s, k) => { if (s.offsetLeft <= pg.i * st + 2) ch = k; });
    setPg((p) => (p.ch === ch ? p : { ...p, ch }));
  }, [lay, pg.i, pg.S, chs]);

  // ---- onde você parou ----
  const topSentence = (): { tid: number; idx: number } | null => {
    let el: HTMLElement | null = null;
    if (lay === "pages") {
      const st = step();
      for (const s of cols.current?.querySelectorAll<HTMLElement>(".lv-s") || []) { if (s.offsetLeft >= pg.i * st - 2) { el = s; break; } }
    } else if (sc.current) {
      const top = sc.current.getBoundingClientRect().top - 2;
      for (const s of sheet.current?.querySelectorAll<HTMLElement>(".lv-s") || []) { if (s.getBoundingClientRect().bottom > top) { el = s; break; } }
    }
    if (!el) return null;
    const [t, i] = (el.dataset.s || "").split(".").map(Number);
    return Number.isFinite(t) ? { tid: t, idx: i } : null;
  };
  const patch = (tid: number, pos: number) => {
    if (last.current[tid] === pos) return;
    last.current[tid] = pos;
    api.enPatch(tid, { pos }).then(onPatched).catch(() => { /* tenta de novo no próximo rolar */ });
  };
  const track = (atEnd: boolean) => {
    if (!chs) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const t = atEnd ? { tid: chs[chs.length - 1].text.id, idx: chs[chs.length - 1].ss.length - 1 } : topSentence();
      if (!t) return;
      const ci = chs.findIndex((c) => c.text.id === t.tid);
      chs.forEach((c, k) => { if (k < ci && !done.current.has(k) && !isFin(c.text)) { done.current.add(k); patch(c.text.id, Math.max(0, c.ss.length - 1)); } });
      patch(t.tid, t.idx);
    }, 700);
  };
  const onScroll = () => {
    const el = sc.current;
    if (!el) return;
    const m = el.scrollHeight - el.clientHeight;
    const f = m > 0 ? el.scrollTop / m : 1;
    setPct(Math.round(f * 100));
    if (Date.now() < quiet.current) return;
    track(f > 0.985);
  };
  useEffect(() => { if (lay === "scroll" && chs) { const el = sc.current; if (el) { const m = el.scrollHeight - el.clientHeight; setPct(m > 0 ? Math.round((el.scrollTop / m) * 100) : 100); } } }, [chs, lay, fs]);
  const turn = (d: number) => { const i = Math.max(0, Math.min(pg.S - 1, pg.i + d)); setPg((p) => ({ ...p, i })); setCard(null); quiet.current = 0; };
  useEffect(() => { if (lay === "pages" && chs && Date.now() >= quiet.current) track(pg.i >= pg.S - 1); }, [pg.i]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- fecha menus e cartão ao tocar fora ----
  useEffect(() => {
    if (!menu && !card) return;
    const h = (ev: PointerEvent) => {
      const t = ev.target as Element;
      if (menu && !t.closest(".lv-pop, .lv-mb")) setMenu("");
      if (card && !t.closest(".lv-wc, .lv-w, .lv-s")) setCard(null);
    };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") { setMenu(""); close(); } };
    document.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [menu, card]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { try { window.getSelection()?.removeAllRanges(); } catch { /* sem seleção */ } tok.current++; setCard(null); };

  // ---- toque numa palavra ----
  const tapWord = async (w: HTMLElement) => {
    const s = sid2[Number(w.dataset.sid)];
    if (!s) return;
    const tk = w.textContent || "";
    const key = wkey(tk);
    if (!key) return;
    const pos = w.dataset.sid + "." + w.dataset.k;
    if (card && card.k === "word" && card.pos === pos) { close(); return; }
    const tid = chs![s.ci].text.id;
    const word = tk.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "") || key;
    const my = ++tok.current;
    setCard({ k: "word", pos, sid: s.s.id, tid, word, key, data: null, err: "", wait: false });
    const upd = (p: Partial<Extract<Card, { k: "word" }>>) => setCard((x) => (x && x.k === "word" && x.pos === pos && my === tok.current ? { ...x, ...p } : x));
    const got = (d: EnWord) => { upd({ data: d }); setSeen((m) => ({ ...m, [tid + ":" + key]: { sid: s.s.id, text: word, word: true } })); };
    try { const k = await api.enWordPeek(s.s.id, word); if (k.found) { got(k); return; } } catch { /* sem o dicionário: busca a palavra */ }
    upd({ wait: true });
    try { got(await api.enWord(s.s.id, word)); } catch (e) { upd({ err: (e as Error).message || "Não deu para buscar a palavra." }); }
  };
  const retryWord = () => { const c = card; if (!c || c.k !== "word") return; const el = (lay === "pages" ? cols.current : sheet.current)?.querySelector<HTMLElement>(`.lv-w[data-sid="${c.sid}"][data-k="${c.pos.split(".")[1]}"]`); setCard(null); if (el) tapWord(el); };

  // ---- seleção de um trecho (sempre em palavras inteiras) ----
  const onUp = () => {
    if (!on || !chs) return;
    const root = lay === "pages" ? cols.current : sheet.current;
    const sl = window.getSelection();
    if (!root || !sl || sl.isCollapsed || !sl.rangeCount) return;
    const rg = sl.getRangeAt(0);
    const ws = Array.from(root.querySelectorAll<HTMLElement>(".lv-w")).filter((w) => rg.intersectsNode(w));
    if (!ws.length) return;
    if (ws.length === 1) { sl.removeAllRanges(); tapWord(ws[0]); return; }
    const r2 = document.createRange();
    r2.setStartBefore(ws[0]); r2.setEndAfter(ws[ws.length - 1]);
    sl.removeAllRanges(); sl.addRange(r2);
    const txt = ws.map((w) => w.textContent || "").join(" ").replace(/\s+/g, " ").trim();
    const all = Array.from(root.querySelectorAll<HTMLElement>(".lv-s"));
    const i0 = all.indexOf(ws[0].closest(".lv-s") as HTMLElement), i1 = all.indexOf(ws[ws.length - 1].closest(".lv-s") as HTMLElement);
    if (i0 < 0 || i1 < 0) return;
    const sids = all.slice(i0, i1 + 1).map((x) => Number(x.dataset.sid));
    const whole = norm(sids.map((id) => sid2[id]?.s.en || "").join(" ")) === norm(txt);
    const kind = whole ? "full" : sids.length > 1 ? "multi" : ws.length > PHRASE_MAX ? "big" : "part";
    const base = { txt, sids, pt: "", note: "", load: false, err: "", mapped: false };
    if (kind !== "part") { tok.current++; setCard({ k: kind, ...base }); return; }
    // um trecho dentro de uma frase: mapeamento da frase, senão tradução guardada ou 1 chamada
    const s = sid2[sids[0]].s;
    const idxs = ws.map((w) => Number(w.dataset.k)).sort((a, b) => a - b);
    // junta os grupos ligados que ficam inteiros dentro do trecho; se cobrirem todas as palavras, monta a tradução sem IA
    const sel = new Set(idxs);
    const inside = (s.terms || []).filter((t) => t.e.length > 0 && t.e.every((v) => sel.has(v)));
    const covered = new Set(inside.flatMap((t) => t.e));
    const pIdx = [...new Set(inside.flatMap((t) => t.p))].sort((a, b) => a - b);
    const pw = (s.pt || "").split(/\s+/);
    if (s.pt && inside.length && idxs.every((v) => covered.has(v)) && pIdx.length && pIdx.every((j) => pw[j] !== undefined)) {
      tok.current++;
      setCard({ k: "part", ...base, pt: pIdx.map((j) => pw[j]).join(" "), mapped: true, note: "Do mapeamento desta frase, sem pedir à IA." });
      return;
    }
    const my = ++tok.current;
    setCard({ k: "part", ...base, load: true });
    api.enPhrase(s.id, txt).then((r) => {
      if (my !== tok.current) return;
      setCard({ k: "part", ...base, pt: r.pt, note: r.cached ? "Já estava guardado nesta frase, sem pedir à IA." : "Traduzido agora, com a frase como contexto. Guardado nesta frase." });
      setSeen((m) => ({ ...m, ["ph:" + s.id + ":" + norm(txt)]: { sid: s.id, text: txt, word: false } }));
    }).catch((e) => { if (my === tok.current) setCard({ k: "part", ...base, err: (e as Error).message || "Não deu para traduzir o trecho." }); });
  };
  useEffect(() => { // no celular a seleção termina nas alças: espera um instante
    if (!on || !window.matchMedia("(pointer: coarse)").matches) return;
    let t: number | undefined;
    const h = () => { window.clearTimeout(t); t = window.setTimeout(onUp, 450); };
    document.addEventListener("selectionchange", h);
    return () => { document.removeEventListener("selectionchange", h); window.clearTimeout(t); };
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const onPointerUp = (e: PEvt) => {
    if (!on) return;
    const sl = window.getSelection();
    if (sl && !sl.isCollapsed) { onUp(); return; }
    const w = (e.target as HTMLElement).closest<HTMLElement>(".lv-w");
    if (w) tapWord(w);
  };
  const translateMissing = async (ids: number[]) => {
    const need = new Map<number, number>(); // texto -> uma frase dele que falta
    ids.forEach((id) => { const x = sid2[id]; if (x && !ptOf(id)) { const t = chs![x.ci].text.id; if (!need.has(t)) need.set(t, x.s.idx); } });
    if (!need.size) return;
    const my = ++tok.current;
    setCard((c) => (c && c.k !== "word" ? { ...c, load: true, err: "" } : c));
    try {
      for (const [t, i] of need) {
        const rows = await api.enTranslate(t, i);
        setPts((m) => { const n = { ...m }; rows.forEach((r) => { if (r.pt) n[r.id] = r.pt; }); return n; });
      }
      if (my === tok.current) setCard((c) => (c && c.k !== "word" ? { ...c, load: false } : c));
    } catch (e) { if (my === tok.current) setCard((c) => (c && c.k !== "word" ? { ...c, load: false, err: (e as Error).message || "Não deu para traduzir." } : c)); }
  };

  const items = Object.keys(seen).map((k) => seen[k]);
  const send = async () => {
    if (!items.length || sending) return;
    setSending(true);
    let ok = 0;
    try { for (const it of items) { await api.enSaveWord(it.sid, it.text); ok++; } setSent(true); say(ok + (ok === 1 ? " item mandado" : " itens mandados") + " para Palavras"); }
    catch (e) { say((ok ? ok + " mandados; " : "") + "não deu para mandar todos: " + (e as Error).message); }
    setSending(false);
  };

  const jump = (ci: number) => {
    setMenu(""); setCard(null);
    window.setTimeout(() => {
      const root = lay === "pages" ? cols.current : sheet.current;
      const el = root?.querySelector<HTMLElement>(`[data-ch="${chs![ci].text.id}"]`);
      if (!el) return;
      quiet.current = 0;
      if (lay === "pages") setPg((p) => ({ ...p, i: Math.floor(el.offsetLeft / step()) }));
      else if (sc.current) sc.current.scrollTop = Math.max(0, el.getBoundingClientRect().top - sc.current.getBoundingClientRect().top + sc.current.scrollTop - 12);
    }, 30);
  };
  const toTop = () => { quiet.current = 0; if (lay === "pages") setPg((p) => ({ ...p, i: 0 })); else if (sc.current) sc.current.scrollTop = 0; };
  const size = (d: number) => { anchor.current = topSentence(); const v = Math.max(FS_MIN, Math.min(FS_MAX, fs + d)); setFs(v); keep("engram.book.fs", v); };
  const theme = (v: string) => { setTh(v); keep("engram.book.th", v); };
  const trans = (v: string) => { setTr(v); keep("engram.book.tr", v); setMenu(""); if (v === "off") close(); };
  const layout = (v: string) => { if (v !== lay) anchor.current = topSentence(); setLay(v); keep("engram.book.lay", v); setMenu(""); setCard(null); };
  const status = (c: Chap) => { const t = texts.find((x) => x.id === c.text.id) || c.text; return isFin(t) ? "Lido até o fim" : isNew(t) ? "Não começado" : "Em andamento"; };

  if (err) return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="en-er" role="alert"><Ico d={IC.info} s={18} /><div><b>Não deu para abrir o livro.</b><br /><span className="mu">{err}</span></div></div>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" onClick={load}>Tentar de novo</button></div>
    </div>
  );
  if (chs && !chs.length) return <p className="mu ex-empty">Nenhum texto aqui ainda. Adicione textos para ler.</p>;

  const chapters = (chs || []).map((c, ci) => (
    <section key={c.text.id} className="lv-ch" data-ch={c.text.id}>
      <p className="mono lv-cn">CAPÍTULO {ci + 1} DE {chs!.length}</p>
      <h2 className="lv-title">{c.text.title}</h2>
      {c.ps.map((p, pi) => (
        <div key={pi}>
          {start && start.ci === ci && start.mk === pi && <p className="lv-mk"><i />Você parou aqui<i /></p>}
          <p className="lv-p">
            {p.map((s) => (
              <span key={s.id} className="lv-s" data-s={c.text.id + "." + s.idx} data-sid={s.id}>
                {s.en.split(" ").map((tk, k) => {
                  const key = wkey(tk);
                  const sn = on && !!key && !!seen[c.text.id + ":" + key];
                  return key
                    ? <span key={k}><span className={"lv-w" + (sn ? " seen" : "") + (card && card.k === "word" && card.pos === s.id + "." + k ? " on" : "")} data-sid={s.id} data-k={k}>{tk}</span>{" "}</span>
                    : <span key={k}>{tk} </span>;
                })}
              </span>
            ))}
          </p>
        </div>
      ))}
    </section>
  ));
  const end = (
    <div className="lv-end">
      <span className="mono">FIM DO LIVRO</span>
      {nc && <button type="button" className="btn" style={{ alignSelf: "center" }} onClick={() => { try { sessionStorage.setItem("engram.ctab", "b"); } catch { /* sem armazenamento */ } go("/ingles/colecao/" + nc.id); }}>Próxima coleção: {nc.name} ›</button>}
      {on && (items.length ? (
        <>
          <h3>Você consultou {items.length} {items.length === 1 ? "item" : "itens"}</h3>
          <div className="lv-chips">{items.map((m, i) => <span key={i} className="lv-chip">{m.text.length > 26 ? m.text.slice(0, 24) + "…" : m.text}</span>)}</div>
          <div className="row" style={{ gap: 8 }}><button type="button" className="btn2" disabled={sent || sending} onClick={send}>{sent ? "Mandados para Palavras ✓" : sending ? "Mandando..." : `Mandar ${items.length} para Palavras`}</button></div>
        </>
      ) : (
        <>
          <h3>Você leu sem consultar nada</h3>
          <p className="mu" style={{ margin: 0, fontSize: 13 }}>Quando você tocar numa palavra ou selecionar um trecho, ele aparece aqui no fim para mandar para Palavras.</p>
        </>
      ))}
      <div className="row" style={{ gap: 8, marginTop: 6 }}><button type="button" className="lk" onClick={toTop}>Ler de novo</button></div>
    </div>
  );

  // ---- o que o cartão mostra ----
  let cv: { title: string; badge: string; main: string; ctx: string; note: string; btn: boolean; load: boolean; err: string; loadT: string } | null = null;
  if (card && on) {
    if (card.k === "word") {
      cv = { title: card.data?.word || card.word, badge: card.data?.pos || "", main: card.data?.meaning || "", ctx: "", note: card.wait && !card.data && !card.err ? "Esta palavra ainda não estava no seu dicionário: busco só ela." : "", btn: false, load: !card.data && !card.err, err: card.err, loadT: "Buscando o significado..." };
    } else {
      const miss = card.sids.filter((id) => !ptOf(id));
      const title = card.txt.length > 60 ? card.txt.slice(0, 58) + "…" : card.txt;
      if (card.k === "big") cv = { title, badge: "", main: "", ctx: "", note: `Selecione um trecho menor (até ${PHRASE_MAX} palavras) ou a frase inteira.`, btn: false, load: false, err: "", loadT: "" };
      else if (card.k === "part") cv = { title, badge: "TRECHO", main: card.pt, ctx: ptOf(card.sids[0]) ? "Frase inteira: " + ptOf(card.sids[0]) : "", note: card.note, btn: false, load: card.load, err: card.err, loadT: "Buscando a tradução..." };
      else cv = { title, badge: card.sids.length > 1 ? "FRASES" : "FRASE", main: miss.length ? "" : card.sids.map(ptOf).join(" "), ctx: "", note: miss.length ? "Esta frase ainda não foi traduzida." : (card.k === "multi" ? "O trecho passa por mais de uma frase, então mostro as frases inteiras. " : "") + "Tradução já salva, sem pedir à IA.", btn: miss.length > 0 && !card.load, load: card.load, err: card.err, loadT: "Traduzindo as frases deste bloco..." };
    }
  }

  const per = pg.per, first = pg.i * per + 1, lastP = Math.min(pg.S * per, first + per - 1);
  const lbl = lay === "pages" ? "Pág. " + first + " de " + pg.S * per : "Lido " + pct + "%";
  const bar = lay === "pages" ? Math.round(((pg.i + 1) / Math.max(1, pg.S)) * 100) : pct;
  return (
    <div className={"lv" + (th === "paper" ? " paper" : "") + (on ? "" : " lv-notr")} style={{ ["--lvfs" as string]: fs }}>
      <div className="lv-bar">
        <span className="lv-mb">
          <button type="button" className="btn2 lv-chb" aria-haspopup="menu" aria-expanded={menu === "ch"} aria-label="Índice do livro" onClick={() => setMenu(menu === "ch" ? "" : "ch")}>Índice<Ico d={CHEV} s={14} /></button>
          {menu === "ch" && chs && (
            <div className="menu ex-menu lv-pop lv-chm" role="menu">
              {chs.map((c, i) => (
                <button key={c.text.id} role="menuitem" onClick={() => jump(i)}><b>{i + 1}. {c.text.title}</b><span className="mu">{status(c)}</span></button>
              ))}
            </div>
          )}
        </span>
        <div className="en-pg" role="progressbar" aria-label="Quanto do livro você leu" aria-valuenow={bar} aria-valuemin={0} aria-valuemax={100}><i style={{ width: bar + "%" }} /></div>
        <span className="mono">{lbl}</span>
        <span className="spd lv-lay" role="group" aria-label="Como ler">
          <button type="button" className={lay === "scroll" ? "on" : ""} onClick={() => layout("scroll")}>Rolar</button>
          <button type="button" className={lay === "pages" ? "on" : ""} onClick={() => layout("pages")}>Páginas</button>
        </span>
        <span className="lv-mb">
          <button type="button" className="more lv-aa" aria-label="Ajustes da leitura" aria-expanded={menu === "aa"} onClick={() => setMenu(menu === "aa" ? "" : "aa")}>Aa</button>
          {menu === "aa" && (
            <div className="menu ex-menu lv-pop lv-menu" role="menu">
              <div className="lv-r"><span className="mu">Tamanho</span><span className="spd"><button type="button" disabled={fs <= FS_MIN} onClick={() => size(-2)}>A−</button><button type="button" disabled={fs >= FS_MAX} onClick={() => size(2)}>A+</button></span></div>
              <div className="lv-r"><span className="mu">Fundo</span><span className="spd"><button type="button" className={th !== "paper" ? "on" : ""} onClick={() => theme("dark")}>Escuro</button><button type="button" className={th === "paper" ? "on" : ""} onClick={() => theme("paper")}>Papel</button></span></div>
              <div className="lv-r"><span className="mu">Tradução</span><span className="spd"><button type="button" className={on ? "on" : ""} onClick={() => trans("on")}>Ligada</button><button type="button" className={!on ? "on" : ""} onClick={() => trans("off")}>Desligada</button></span></div>
            </div>
          )}
        </span>
      </div>

      {!chs ? (
        <div className="lv-sc tab"><div className="lv-sheet" role="status" aria-label="Abrindo o livro"><span className="sk" style={{ width: "46%", height: 26 }} /><span className="sk" /><span className="sk" /><span className="sk" style={{ width: "72%" }} /></div></div>
      ) : lay === "scroll" ? (
        <div className="lv-sc tab" ref={sc} onScroll={onScroll}>
          <article className="lv-sheet" lang="en" ref={sheet} onPointerUp={onPointerUp}>{chapters}{end}</article>
        </div>
      ) : (
        <div className="lv-pgw">
          <button type="button" className="lv-edge l" aria-label="Página anterior" disabled={pg.i <= 0} onClick={() => turn(-1)}><Ico d={ARL} s={22} /></button>
          <div className="lv-vp" lang="en" ref={vp} onPointerUp={onPointerUp}>
            <div className="lv-cols" ref={cols} style={{ transform: `translateX(calc(${pg.i} * (-100% - ${GAP}px)))` }}>{chapters}{end}</div>
          </div>
          <button type="button" className="lv-edge r" aria-label="Próxima página" disabled={pg.i >= pg.S - 1} onClick={() => turn(1)}><Ico d={ARR} s={22} /></button>
          <p className="lv-ft mono"><span>{chs[pg.ch]?.text.title || ""}</span><span>{per > 1 && first !== lastP ? `Páginas ${first}–${lastP}` : `Página ${first}`} de {pg.S * per}</span></p>
        </div>
      )}

      {card && on && cv && (
        <div className={"lv-wc" + (ls ? " up" : "")} role="dialog" aria-label="Significado">
          <div className="wph"><b className="wword" lang="en">{cv.title}</b>{cv.badge && <span className="badge">{cv.badge}</span>}<span style={{ flex: 1 }} /><button type="button" className="tb" aria-label="Fechar" onClick={close}><Ico d={IC.x} s={14} /></button></div>
          {cv.err ? (
            <div className="en-er" role="alert" style={{ padding: "8px 10px" }}><Ico d={IC.info} s={16} /><div>{cv.err}</div>
              <button type="button" className="btn2" onClick={() => { if (card.k === "word") retryWord(); else if (card.k === "part") { const t = card.txt, sid = card.sids[0]; setCard(null); api.enPhrase(sid, t).then((r) => setCard({ k: "part", txt: t, sids: [sid], pt: r.pt, note: r.cached ? "Já estava guardado nesta frase, sem pedir à IA." : "Traduzido agora, com a frase como contexto. Guardado nesta frase.", load: false, err: "", mapped: false })).catch((e) => setCard({ k: "part", txt: t, sids: [sid], pt: "", note: "", load: false, err: (e as Error).message, mapped: false })); } else translateMissing(card.sids); }}>Tentar de novo</button></div>
          ) : cv.load ? (
            <>
              <p className="en-ld mu"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span>{cv.loadT}</p>
              {cv.note && <p className="mu lv-note">{cv.note}</p>}
            </>
          ) : (
            <>
              {cv.main && <p className="wm">{cv.main}</p>}
              {cv.ctx && <p className="mu lv-ctx">{cv.ctx}</p>}
              {cv.btn && <div className="row"><button type="button" className="btn2" onClick={() => translateMissing(card.k !== "word" ? card.sids : [])}>Traduzir</button></div>}
              {cv.note && <p className="mu lv-note">{cv.note}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
