import { useEffect, useRef, useState } from "react";
import { EnSentence } from "../api";
import { toFail } from "../aiError";
import { Ico, IC } from "../components";
import { marksApi, SMarks } from "./marksApi";

export const BOLD = "M7 5h6a3.5 3.5 0 0 1 0 7H7z M7 12h7a3.5 3.5 0 0 1 0 7H7z";
export const HLIC = "M9 11l-6 6v3h3l6-6 M14 6l4 4 M12.5 7.5l4 4-7 7-4-4z";
const LINK = "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1";
const BOOKM = "M6 3h12v18l-6-4-6 4z";
const SPIN = "M12 3a9 9 0 1 0 9 9";
const SPARK = "M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4z M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z";
const BAD = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 8v5 M12 16v.01";

const clean = (w: string) => w.replace(/^[^A-Za-zÀ-ÿ0-9']+|[^A-Za-zÀ-ÿ0-9']+$/g, "");
type Sel = { a: number; b: number };

/** Aba Destaques do Editar texto: o que a pessoa marcou nesta frase (negrito e expressões), para marcar, desmarcar e corrigir. */
export function HighlightsPanel({ s, mk, onMk, say, onFind }: { s: EnSentence; mk: SMarks; onMk: (m: SMarks) => void; say: (msg: string) => void; onFind: () => void }) {
  const [sel, setSel] = useState<Sel | null>(null);
  const [busy, setBusy] = useState<{ txt: string; a: number; b: number } | null>(null);
  const [err, setErr] = useState<{ msg: string; a: number; b: number } | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [st, setSt] = useState<Record<string, "saving" | "saved" | "err">>({});
  const tmr = useRef<Record<string, number>>({});
  useEffect(() => { setSel(null); setBusy(null); setErr(null); setDraft({}); setSt({}); }, [s.id]);
  useEffect(() => () => { Object.values(tmr.current).forEach((t) => window.clearTimeout(t)); }, []);

  const W = s.en.split(/\s+/).filter(Boolean);
  const P = s.pt.split(/\s+/).filter(Boolean);
  const bold = new Set(mk.bold);
  const exOf = (k: number) => mk.ex.find((e) => k >= e.a && k <= e.b);
  const span = (a: number, b: number) => W.slice(a, b + 1).map(clean).join(" ");
  const ptOf = (a: number, b: number) => {
    const js = Array.from(new Set(s.terms.filter((t) => t.e.some((k) => k >= a && k <= b)).flatMap((t) => t.p))).sort((x, y) => x - y);
    return js.map((j) => clean(P[j] || "")).filter(Boolean).join(" ");
  };

  const tap = (k: number) => {
    if (busy) return;
    if (sel && sel.a === sel.b && sel.a !== k) { setSel({ a: Math.min(sel.a, k), b: Math.max(sel.a, k) }); return; }
    if (sel && sel.a === k && sel.b === k) { setSel(null); return; }
    const ex = exOf(k);
    if (ex && !sel) { setSel({ a: ex.a, b: ex.b }); return; }
    setSel({ a: k, b: k });
  };

  const toggleBold = async (a: number, b: number) => {
    try { const m = await marksApi.bold(s.id, a, b); onMk(m); setSel(null); say(m.bold.includes(a) ? "Em negrito no inglês e no português" : "Negrito tirado"); }
    catch (e) { say("Não deu para marcar: " + (e as Error).message); }
  };
  const markEx = async (a: number, b: number) => {
    setSel(null); setErr(null); setBusy({ txt: span(a, b), a, b });
    try { const m = await marksApi.expr(s.id, a, b); onMk(m); say("Expressão salva em Palavras"); }
    catch (e) { setErr({ msg: toFail(e).msg || (e as Error).message, a, b }); }
    finally { setBusy(null); }
  };
  const unmarkEx = async (a: number, b: number) => {
    try { onMk(await marksApi.exprOff(s.id, a, b)); setSel(null); say("Expressão desmarcada · continua em Palavras"); }
    catch (e) { say("Não deu para desmarcar: " + (e as Error).message); }
  };
  const saveMeaning = async (a: number, b: number, v: string) => {
    const key = a + "-" + b;
    window.clearTimeout(tmr.current[key]);
    const cur = mk.ex.find((e) => e.a === a && e.b === b);
    if (!cur || !v.trim() || v.trim() === cur.meaning) return;
    setSt((x) => ({ ...x, [key]: "saving" }));
    try { onMk(await marksApi.exprEdit(s.id, a, b, v.trim())); setSt((x) => ({ ...x, [key]: "saved" })); }
    catch { setSt((x) => ({ ...x, [key]: "err" })); }
  };
  const typeMeaning = (a: number, b: number, v: string) => {
    const key = a + "-" + b;
    setDraft((d) => ({ ...d, [key]: v }));
    window.clearTimeout(tmr.current[key]);
    tmr.current[key] = window.setTimeout(() => saveMeaning(a, b, v), 800);
  };

  // negrito em trechos seguidos
  const runs: Sel[] = [];
  Array.from(bold).sort((x, y) => x - y).forEach((k) => { const r = runs[runs.length - 1]; if (r && r.b === k - 1) r.b = k; else runs.push({ a: k, b: k }); });
  let allB = false, isEx = false;
  if (sel) { allB = true; for (let k = sel.a; k <= sel.b; k++) if (!bold.has(k)) allB = false; isEx = !!mk.ex.find((e) => e.a === sel.a && e.b === sel.b); }
  const none = !runs.length && !mk.ex.length;

  return (
    <div className="hd">
      <div className="row hd-top"><p className="mono hd-lbl">INGLÊS</p><button type="button" className="btn2 hd-find" onClick={onFind} title="A IA sugere expressões no texto todo e você confirma cada uma · usa o limite da IA"><Ico d={SPARK} s={14} />Achar expressões com IA</button></div>
      <div className="hd-chips" lang="en">
        {W.map((w, k) => (
          <button key={k} type="button" className={"hd-chip" + (bold.has(k) ? " b" : "") + (exOf(k) ? " x" : "") + (sel && k >= sel.a && k <= sel.b ? " sel" : "")} aria-pressed={!!sel && k >= sel.a && k <= sel.b} onClick={() => tap(k)}>{w}</button>
        ))}
      </div>
      {sel && (
        <div className="hd-bar" role="group" aria-label="Trecho escolhido">
          <span className="hd-bt"><b lang="en">{span(sel.a, sel.b)}</b>{sel.a === sel.b && !isEx && <small className="mu">Toque em outra palavra para pegar o trecho</small>}</span>
          <button type="button" className={"btn2 xw-a" + (allB ? " on" : "")} onClick={() => toggleBold(sel.a, sel.b)}><Ico d={BOLD} s={15} />{allB ? "Tirar negrito" : "Negrito"}</button>
          {isEx
            ? <button type="button" className="btn2 xw-a on" onClick={() => unmarkEx(sel.a, sel.b)}><Ico d={LINK} s={15} />Desmarcar expressão</button>
            : <button type="button" className="btn2 xw-a" disabled={sel.a === sel.b} title={sel.a === sel.b ? "Uma expressão tem pelo menos duas palavras" : undefined} onClick={() => markEx(sel.a, sel.b)}><Ico d={LINK} s={15} />É uma expressão</button>}
          <button type="button" className="more" aria-label="Cancelar" onClick={() => setSel(null)}><Ico d={IC.x} s={15} /></button>
        </div>
      )}
      {busy && <p className="en-ld mu hd-busy" role="status"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={15} /></span>Buscando o sentido de <b lang="en">{busy.txt}</b>...</p>}
      {err && <div className="en-er" role="alert"><Ico d={BAD} s={16} /><div>Não deu para marcar a expressão. {err.msg}</div><button className="btn2" onClick={() => markEx(err.a, err.b)}>Tentar de novo</button></div>}
      {runs.length > 0 && <>
        <p className="mono hd-lbl">NEGRITO · {runs.length}</p>
        <div className="hd-box">{runs.map((r) => (
          <div key={r.a} className="hd-it"><span className="hd-k b">B</span>
            <span className="hd-iw"><b className="hd-bw" lang="en">{span(r.a, r.b)}</b>{ptOf(r.a, r.b) && <span className="mu">↔ {ptOf(r.a, r.b)}</span>}</span>
            <button type="button" className="more" aria-label="Tirar negrito" title="Tirar negrito" onClick={() => toggleBold(r.a, r.b)}><Ico d={IC.x} s={14} /></button>
          </div>))}
        </div>
      </>}
      {mk.ex.length > 0 && <>
        <p className="mono hd-lbl">EXPRESSÕES · {mk.ex.length}</p>
        <div className="hd-box">{mk.ex.map((e) => {
          const key = e.a + "-" + e.b, v = draft[key] ?? e.meaning, ss = st[key];
          return (
            <div key={key} className="hd-it hd-xi"><span className="hd-k x"><Ico d={LINK} s={12} /></span>
              <span className="hd-iw col"><b className="hd-xw" lang="en">{e.text}</b>
                <label className="hd-ml"><span className="mu">Sentido</span>
                  <input className="field hd-in" value={v} maxLength={300} aria-label={"Sentido de " + e.text} onChange={(ev) => typeMeaning(e.a, e.b, ev.target.value)} onBlur={(ev) => saveMeaning(e.a, e.b, ev.target.value)} onKeyDown={(ev) => { if (ev.key === "Enter") (ev.target as HTMLInputElement).blur(); }} />
                </label>
                <small className={"mu hd-sv" + (ss === "err" ? " er" : "")}>{ss === "saving" ? "Salvando..." : ss === "err" ? "Não salvou. Toque fora do campo para tentar de novo." : <><Ico d={BOOKM} s={12} />{ss === "saved" ? "Salvo, também em Palavras" : "Está nas suas Palavras"}</>}</small>
              </span>
              <button type="button" className="more" aria-label="Desmarcar expressão" title="Desmarcar expressão" onClick={() => unmarkEx(e.a, e.b)}><Ico d={IC.x} s={14} /></button>
            </div>
          );
        })}</div>
      </>}
      {none && !busy && <div className="hd-empty"><Ico d={HLIC} s={22} /><b>Nada marcado nesta frase</b><span className="mu">Toque nas palavras acima, ou marque enquanto lê tocando numa palavra.</span></div>}
    </div>
  );
}
