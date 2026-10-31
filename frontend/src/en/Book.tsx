import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, EnSentence, EnText, EnWord } from "../api";
import { Ico, IC } from "../components";
import { useLesson } from "./lesson";

const CHEV = "M6 9l6 6 6-6";
const SPIN = "M12 3a9 9 0 1 0 9 9";
const FS_MIN = 17, FS_MAX = 27;

/** Igual ao backend (_wkey): a palavra como é guardada no dicionário. */
const wkey = (w: string) => w.toLowerCase().replace(/[^a-z'\- ]/g, "").trim();
const isFin = (t: EnText) => t.n > 0 && t.seen >= t.n - 1;
const isNew = (t: EnText) => !(t.opened || t.seen > 0 || t.pos > 0);

type Pop = { pos: string; sid: number; word: string; key: string; tk: string; data: (EnWord & { found?: boolean }) | null; err: string; wait: boolean };

/** Parágrafos: usa as marcas do texto; sem marcas (texto antigo, PDF em linhas), junta de 4 em 4 frases e abre parágrafo novo em fala. */
function paragraphs(ss: EnSentence[]): { ps: EnSentence[][]; marked: boolean } {
  const marked = ss.filter((s) => s.par).length >= 2;
  const ps: EnSentence[][] = [];
  ss.forEach((s, i) => {
    const last = ps[ps.length - 1];
    const speech = /^["“‘]/.test(s.en.trim());
    const start = !last || (marked ? !!s.par : last.length >= 4 || (speech && last.length >= 1)) || (marked && i === 0);
    if (start) ps.push([s]); else last.push(s);
  });
  return { ps, marked };
}

function stored<T extends string | number>(k: string, d: T, ok: (v: string) => boolean): T {
  try { const v = localStorage.getItem(k); if (v !== null && ok(v)) return (typeof d === "number" ? Number(v) : v) as T; } catch { /* sem armazenamento */ }
  return d;
}
function keep(k: string, v: string | number) { try { localStorage.setItem(k, String(v)); } catch { /* sem armazenamento */ } }

/** Aba "Só inglês" da coleção: o inglês dos textos corrido, como num livro. Não usa tradução nem IA; só o significado ao tocar numa palavra. */
export function Book({ texts, say, onPatched, onList }: { texts: EnText[]; say: (m: string) => void; onPatched: (t: EnText) => void; onList: () => void }) {
  const first = useMemo(() => (texts.find((t) => !isFin(t)) || texts[0])?.id ?? 0, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [cur, setCur] = useState(first);
  const [data, setData] = useState<{ text: EnText; sentences: EnSentence[] } | null>(null);
  const [err, setErr] = useState("");
  const [mk, setMk] = useState(-1);               // parágrafo onde você parou
  const [fs, setFs] = useState<number>(() => stored("engram.book.fs", 21, (v) => Number(v) >= FS_MIN && Number(v) <= FS_MAX));
  const [th, setTh] = useState<string>(() => stored("engram.book.th", "dark", (v) => v === "dark" || v === "paper"));
  const [menu, setMenu] = useState<"" | "ch" | "aa" | "i">("");
  const [pop, setPop] = useState<Pop | null>(null);
  const [seen, setSeen] = useState<Record<string, { sid: number; word: string }>>({}); // textId:palavra -> onde foi consultada
  const [sent, setSent] = useState<Record<number, boolean>>({});
  const [sending, setSending] = useState(false);
  const [pct, setPct] = useState(0);
  const sc = useRef<HTMLDivElement>(null);
  const tok = useRef(0);
  const saved = useRef({ id: 0, pos: -1 });
  const timer = useRef<number>();
  const quiet = useRef(0);
  const ls = useLesson();

  const text = data?.text;
  const ss = data?.sentences || [];
  const { ps, marked } = useMemo(() => paragraphs(ss), [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback((id: number) => {
    setErr(""); setData(null); setPop(null); setMenu("");
    const my = ++tok.current;
    api.enText(id).then((d) => {
      if (my !== tok.current) return;
      const n = d.sentences.length;
      const fin = isFin(d.text);
      const at = !fin && d.text.pos > 0 ? Math.min(d.text.pos, n - 1) : 0;
      const g = paragraphs(d.sentences).ps;
      const pi = g.findIndex((p) => p.some((s) => s.idx === at));
      saved.current = { id, pos: at };
      setMk(pi > 0 ? pi : -1);
      setData(d);
    }).catch((e) => { if (my === tok.current) setErr((e as Error).message || "Não deu para abrir o texto."); });
  }, []);
  useEffect(() => { if (cur) load(cur); }, [cur, load]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // abre onde você parou
  useLayoutEffect(() => {
    const el = sc.current;
    if (!el || !data) return;
    const m = el.querySelector<HTMLElement>(".lv-mk");
    el.scrollTop = m ? Math.max(0, m.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 36) : 0;
    quiet.current = Date.now() + 500; // o ajuste de abrir no ponto em que parou não conta como rolar
    const m2 = el.scrollHeight - el.clientHeight;
    setPct(m2 > 0 ? Math.round((el.scrollTop / m2) * 100) : 0);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  // fecha menus e o cartão da palavra ao tocar fora
  useEffect(() => {
    if (!menu && !pop) return;
    const h = (ev: PointerEvent) => {
      const t = ev.target as Element;
      if (menu && !t.closest(".lv-pop, .lv-mb")) setMenu("");
      if (pop && !t.closest(".lv-wc, .lv-w")) setPop(null);
    };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") { setMenu(""); setPop(null); } };
    document.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [menu, pop]);

  const savePos = (idx: number) => {
    if (!text || saved.current.id !== text.id || saved.current.pos === idx) return;
    saved.current = { id: text.id, pos: idx };
    api.enPatch(text.id, { pos: idx }).then(onPatched).catch(() => { /* tenta de novo no próximo rolar */ });
  };
  function onScroll() {
    const el = sc.current;
    if (!el || !text) return;
    const m = el.scrollHeight - el.clientHeight;
    const f = m > 0 ? el.scrollTop / m : 0;
    setPct(Math.round(f * 100));
    if (Date.now() < quiet.current) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { // onde você parou: a primeira frase que aparece no topo
      const top = el.getBoundingClientRect().top - 2;
      let idx = 0;
      if (f > 0.985) idx = Math.max(0, ss.length - 1);
      else for (const s of el.querySelectorAll<HTMLElement>("[data-i]")) { if (s.getBoundingClientRect().bottom > top) { idx = Number(s.dataset.i); break; } }
      savePos(idx);
    }, 700);
  }

  const lookup = async (s: EnSentence, tk: string, pos: string) => {
    const key = wkey(tk);
    const word = tk.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "") || key;
    const my = ++tok.current;
    setPop({ pos, sid: s.id, word, key, tk, data: null, err: "", wait: false });
    const upd = (p: Partial<Pop>) => setPop((x) => (x && x.pos === pos && my === tok.current ? { ...x, ...p } : x));
    const got = (d: EnWord) => { upd({ data: d }); if (text) setSeen((m) => ({ ...m, [text.id + ":" + key]: { sid: s.id, word } })); };
    try {
      const k = await api.enWordPeek(s.id, word);
      if (k.found) { got(k); return; }
    } catch { /* sem o dicionário: busca a palavra */ }
    upd({ wait: true });
    try { got(await api.enWord(s.id, word)); } catch (e) { upd({ err: (e as Error).message || "Não deu para buscar a palavra." }); }
  };
  const tap = (s: EnSentence, tk: string, pos: string) => {
    if (!wkey(tk)) return;
    if (pop && pop.pos === pos) { setPop(null); return; }
    lookup(s, tk, pos);
  };
  const retry = () => { if (!pop) return; const s = ss.find((x) => x.id === pop.sid); if (s) lookup(s, pop.tk, pop.pos); };

  const mine = Object.keys(seen).filter((k) => text && k.startsWith(text.id + ":")).map((k) => ({ key: k, ...seen[k] }));
  const send = async () => {
    if (!mine.length || sending) return;
    setSending(true);
    let ok = 0;
    try { for (const m of mine) { await api.enSaveWord(m.sid, m.word); ok++; } setSent((x) => ({ ...x, [text!.id]: true })); say(ok + (ok === 1 ? " palavra mandada" : " palavras mandadas") + " para Palavras"); }
    catch (e) { say((ok ? ok + " mandadas; " : "") + "não deu para mandar todas: " + (e as Error).message); }
    setSending(false);
  };

  const idx = texts.findIndex((t) => t.id === cur);
  const nx = idx >= 0 ? texts[idx + 1] : undefined;
  const goNext = async () => {
    if (!nx || !text) return;
    try { onPatched(await api.enPatch(text.id, { pos: Math.max(0, ss.length - 1) })); } catch { /* o próximo abre mesmo assim */ }
    setCur(nx.id);
  };
  const status = (t: EnText) => (isFin(t) ? "Lido até o fim" : isNew(t) ? "Não começado" : "Em andamento");
  const size = (d: number) => { const v = Math.max(FS_MIN, Math.min(FS_MAX, fs + d)); setFs(v); keep("engram.book.fs", v); };
  const theme = (v: string) => { setTh(v); keep("engram.book.th", v); };

  if (!texts.length) return <p className="mu ex-empty">Nenhum texto aqui ainda. Adicione textos para ler.</p>;
  const cls = "lv" + (th === "paper" ? " paper" : "");
  return (
    <div className={cls} style={{ ["--lvfs" as string]: fs }}>
      <div className="lv-bar">
        <span className="lv-mb">
          <button type="button" className="btn2 lv-chb" aria-haspopup="menu" aria-expanded={menu === "ch"} aria-label="Escolher o texto" onClick={() => setMenu(menu === "ch" ? "" : "ch")}>Texto {idx + 1} de {texts.length}<Ico d={CHEV} s={14} /></button>
          {menu === "ch" && (
            <div className="menu ex-menu lv-pop lv-chm" role="menu">
              {texts.map((t) => (
                <button key={t.id} role="menuitem" className={t.id === cur ? "on" : ""} onClick={() => { setMenu(""); if (t.id !== cur) setCur(t.id); }}><b>{t.title}</b><span className="mu">{status(t)}</span></button>
              ))}
            </div>
          )}
        </span>
        <div className="en-pg" role="progressbar" aria-label="Quanto do texto você leu" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: pct + "%" }} /></div>
        <span className="mono">Lido {pct}%</span>
        <span className="lv-mb">
          <button type="button" className="more lv-aa" aria-label="Tamanho e fundo da leitura" aria-expanded={menu === "aa"} onClick={() => setMenu(menu === "aa" ? "" : "aa")}>Aa</button>
          {menu === "aa" && (
            <div className="menu ex-menu lv-pop lv-menu" role="menu">
              <div className="lv-r"><span className="mu">Tamanho</span><span className="spd"><button type="button" disabled={fs <= FS_MIN} onClick={() => size(-2)}>A−</button><button type="button" disabled={fs >= FS_MAX} onClick={() => size(2)}>A+</button></span></div>
              <div className="lv-r"><span className="mu">Fundo</span><span className="spd"><button type="button" className={th !== "paper" ? "on" : ""} onClick={() => theme("dark")}>Escuro</button><button type="button" className={th === "paper" ? "on" : ""} onClick={() => theme("paper")}>Papel</button></span></div>
            </div>
          )}
        </span>
        <span className="lv-mb">
          <button type="button" className="infob" aria-label="Sobre o modo Só inglês" aria-expanded={menu === "i"} onClick={() => setMenu(menu === "i" ? "" : "i")}><Ico d={IC.info} s={20} /></button>
          {menu === "i" && (
            <div className="menu ex-menu lv-pop lv-info" role="dialog">
              <p style={{ margin: 0 }}><b>Só o inglês, como num livro.</b> Toque numa palavra para ver o significado. Onde você parar fica guardado sozinho.</p>
              {text && !marked && <p className="mu" style={{ margin: 0 }}>Este texto não tem parágrafos marcados, então o app os organizou sozinho.</p>}
            </div>
          )}
        </span>
      </div>

      <div className="lv-sc tab" ref={sc} onScroll={onScroll}>
        <article className="lv-sheet" lang="en">
          {err ? (
            <div className="stack" style={{ gap: 12, fontFamily: "var(--ff)" }}>
              <div className="en-er" role="alert"><Ico d={IC.info} s={18} /><div><b>Não deu para abrir o texto.</b><br /><span className="mu">{err}</span></div></div>
              <div className="row" style={{ gap: 8 }}><button type="button" className="btn" onClick={() => load(cur)}>Tentar de novo</button></div>
            </div>
          ) : !data ? (
            <div role="status" aria-label="Abrindo o texto"><span className="sk" style={{ width: "46%", height: 26 }} /><span className="sk" /><span className="sk" /><span className="sk" style={{ width: "72%" }} /></div>
          ) : (
            <>
              <h2 className="lv-title">{text!.title}</h2>
              {ps.map((p, pi) => (
                <div key={pi}>
                  {pi === mk && <p className="lv-mk"><i />Você parou aqui<i /></p>}
                  <p className="lv-p">
                    {p.map((s) => (
                      <span key={s.id} data-i={s.idx}>{s.en.split(" ").map((tk, k) => {
                        const pos = s.idx + "-" + k;
                        const sn = !!wkey(tk) && !!seen[text!.id + ":" + wkey(tk)];
                        return wkey(tk)
                          ? <span key={k}><button type="button" className={"lv-w" + (sn ? " seen" : "") + (pop && pop.pos === pos ? " on" : "")} onClick={() => tap(s, tk, pos)}>{tk}</button>{" "}</span>
                          : <span key={k}>{tk} </span>;
                      })}</span>
                    ))}
                  </p>
                </div>
              ))}
              <div className="lv-end">
                <span className="mono">FIM DO TEXTO</span>
                {mine.length ? (
                  <>
                    <h3>Você consultou {mine.length} {mine.length === 1 ? "palavra" : "palavras"}</h3>
                    <div className="lv-chips">{mine.map((m) => <span key={m.key} className="lv-chip">{m.word}</span>)}</div>
                    <div className="row" style={{ gap: 8 }}><button type="button" className="btn2" disabled={!!sent[text!.id] || sending} onClick={send}>{sent[text!.id] ? "Mandadas para Palavras ✓" : sending ? "Mandando..." : `Mandar ${mine.length} para Palavras`}</button></div>
                  </>
                ) : (
                  <>
                    <h3>Você leu sem consultar nenhuma palavra</h3>
                    <p className="mu" style={{ margin: 0, fontSize: 13 }}>Quando você tocar numa palavra, ela aparece aqui no fim para mandar para Palavras.</p>
                  </>
                )}
                <div className="row" style={{ gap: 8, marginTop: 6 }}>
                  {nx ? <button type="button" className="btn" onClick={goNext}>Próximo: {nx.title} ›</button> : <button type="button" className="btn" onClick={onList}>Ver os textos</button>}
                  <button type="button" className="lk" onClick={() => { if (sc.current) sc.current.scrollTop = 0; }}>Ler de novo</button>
                </div>
              </div>
            </>
          )}
        </article>
      </div>

      {pop && (
        <div className={"lv-wc" + (ls ? " up" : "")} role="dialog" aria-label={"Significado de " + pop.word}>
          <div className="wph"><b className="wword" lang="en">{pop.data?.word || pop.word}</b>{pop.data?.pos && <span className="badge">{pop.data.pos}</span>}<span style={{ flex: 1 }} /><button type="button" className="tb" aria-label="Fechar" onClick={() => setPop(null)}><Ico d={IC.x} s={14} /></button></div>
          {pop.err ? (
            <div className="en-er" role="alert" style={{ padding: "8px 10px" }}><Ico d={IC.info} s={16} /><div>{pop.err}</div><button type="button" className="btn2" onClick={retry}>Tentar de novo</button></div>
          ) : !pop.data ? (
            <>
              <p className="en-ld mu"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span>Buscando o significado...</p>
              {pop.wait && <p className="mu" style={{ margin: 0, fontSize: 12 }}>Esta palavra ainda não estava no seu dicionário: busco só ela.</p>}
            </>
          ) : (
            <p className="wm">{pop.data.meaning}</p>
          )}
        </div>
      )}
    </div>
  );
}
