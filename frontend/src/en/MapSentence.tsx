import { useEffect, useMemo, useRef, useState } from "react";
import { api, EnSentence, EnTerm } from "../api";
import { Fail, toFail } from "../aiError";
import { Confirm, Ico, IC } from "../components";
import { autoAlign } from "./align";

const LINK = "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1";
const SPK = "M4 10v4h4l5 4V6L8 10z M16.5 9a4 4 0 0 1 0 6 M19 6.5a7.5 7.5 0 0 1 0 11";
const SPARK = "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z";
const CHECK = "M5 12.5l4.5 4.5L19 7.5";
const WAVE = "M3 12h2 M7 8v8 M11 5v14 M15 9v6 M19 11v2";
const PAUSE = "M7 6h3v12H7z M14 6h3v12h-3z";
const BAD = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 8v5 M12 16v.01";
export const TERM_COLORS = 6;
const clean = (w: string) => w.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, "") || w;

type Src = "salvo" | "auto" | "ia";
const has = (t: (number | null)[] | undefined) => !!t && t.some((x) => x !== null && x !== undefined);
const fmt = (x: number) => { const m = Math.floor(x / 60), r = x - m * 60; return m + ":" + (r < 10 ? "0" : "") + r.toFixed(1).replace(".", ","); };

export type Mapper = ReturnType<typeof useMapper>;

/** Estado do mapeamento da frase (termos inglês ↔ português e marcas do áudio). Fica no editor para não perder ao trocar de aba. */
export function useMapper(s: EnSentence) {
  const ew = useMemo(() => s.en.split(/\s+/).filter(Boolean), [s.en]);
  const pw = useMemo(() => s.pt.split(/\s+/).filter(Boolean), [s.pt]);
  const [terms, setTerms] = useState<EnTerm[]>(s.terms || []);
  const [selE, setSelE] = useState<number[]>([]);
  const [selP, setSelP] = useState<number[]>([]);
  const [sug, setSug] = useState(false);
  const [sugBusy, setSugBusy] = useState(false);
  const [sugFail, setSugFail] = useState<Fail | null>(null);
  const [times, setTimes] = useState<(number | null)[]>(s.times || []);
  const [src, setSrc] = useState<Src | null>(has(s.times) ? "salvo" : null);
  const [aLoad, setALoad] = useState(false);
  const [aFail, setAFail] = useState("");
  const [dur, setDur] = useState(0);
  const [cur, setCur] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [adj, setAdj] = useState(-1);
  const [iaq, setIaq] = useState(false);
  const [iaBusy, setIaBusy] = useState(false);
  const [iaFail, setIaFail] = useState<Fail | null>(null);
  const [err, setErr] = useState("");
  const audio = useMemo(() => (s.aud ? new Audio(s.aud) : null), [s.aud]);
  const stopAt = useRef<number | null>(null);
  const timesRef = useRef(times); timesRef.current = times;

  // outra frase (ou a frase foi salva com texto novo): o mapeamento recomeça a partir dela.
  // Feito já na renderização, e não num efeito depois: senão, por um instante, os termos da frase
  // anterior apontavam para palavras que não existem na nova e a tela caía (ficava toda preta).
  const key = s.id + "\u0001" + s.en + "\u0001" + s.pt + "\u0001" + (s.aud || "");
  const [lastKey, setLastKey] = useState(key);
  if (lastKey !== key) {
    setLastKey(key);
    setTerms(s.terms || []); setTimes(s.times || []); setSelE([]); setSelP([]); setCur(-1); setAdj(-1);
    setSrc(has(s.times) ? "salvo" : null); setAFail(""); setIaFail(null);
  }

  const colorE = (i: number) => terms.findIndex((t) => t.e.includes(i));
  const colorP = (j: number) => terms.findIndex((t) => t.p.includes(j));

  // ---------- áudio ----------
  useEffect(() => {
    if (!audio) return;
    const du = () => { if (Number.isFinite(audio.duration)) setDur(audio.duration); };
    const lm = () => {
      if (!Number.isFinite(audio.duration)) { const f = () => { audio.removeEventListener("timeupdate", f); audio.currentTime = 0; du(); }; audio.addEventListener("timeupdate", f); audio.currentTime = 1e7; } else du();
    };
    const tu = () => {
      if (stopAt.current !== null && audio.currentTime >= stopAt.current) { stopAt.current = null; audio.pause(); }
      let k = -1; timesRef.current.forEach((x, i) => { if (x !== null && x <= audio.currentTime + 0.05) k = i; }); setCur(k);
    };
    const pl = () => setPlaying(true), pa = () => { setPlaying(false); setCur(-1); };
    audio.preload = "metadata";
    audio.addEventListener("loadedmetadata", lm); audio.addEventListener("durationchange", du); audio.addEventListener("timeupdate", tu);
    audio.addEventListener("play", pl); audio.addEventListener("pause", pa); audio.addEventListener("ended", pa);
    return () => {
      audio.pause();
      audio.removeEventListener("loadedmetadata", lm); audio.removeEventListener("durationchange", du); audio.removeEventListener("timeupdate", tu);
      audio.removeEventListener("play", pl); audio.removeEventListener("pause", pa); audio.removeEventListener("ended", pa);
    };
  }, [audio]);
  const playFrom = (a: number, b: number | null) => {
    if (!audio) return;
    window.dispatchEvent(new Event("engram-audio"));
    audio.playbackRate = 1; audio.currentTime = Math.max(0, a); stopAt.current = b;
    audio.play().catch(() => setErr("O navegador não deixou tocar o áudio. Toque de novo."));
  };
  const listen = () => { if (playing) { audio?.pause(); return; } setErr(""); playFrom(0, null); };
  // marca sozinho (sem IA) quando a aba abre e ainda não tem marcas
  const auto = async () => {
    if (!s.aud || aLoad) return;
    setALoad(true); setAFail(""); setAdj(-1);
    try { const r = await autoAlign(s.aud, ew); setTimes(r.times); if (r.dur && !dur) setDur(r.dur); setSrc("auto"); }
    catch { setAFail("Não deu para ler este áudio aqui. Tente de novo ou marque com IA."); }
    finally { setALoad(false); }
  };
  const ensure = () => { if (audio && !has(times) && !aLoad && !aFail) auto(); };
  // toca só a palavra k
  const nextOf = (k: number, ts = times) => { for (let j = k + 1; j < ts.length; j++) { const x = ts[j]; if (x !== null) return x; } return null; };
  const playWord = (k: number, ts = times) => { const x = ts[k]; if (x === null || x === undefined) return; const b = nextOf(k, ts); playFrom(x - 0.03, b === null ? x + 0.8 : Math.max(x + 0.2, b)); };
  // ajustar a palavra k um pouquinho mais cedo (-1) ou mais tarde (+1)
  const nudge = (k: number, dir: number) => {
    const x = times[k]; if (x === null || x === undefined) return;
    let prev: number | null = null; for (let j = k - 1; j >= 0; j--) { const v = times[j]; if (v !== null) { prev = v; break; } }
    const nx = nextOf(k);
    let v = Math.round((x + dir * 0.08) * 100) / 100;
    v = Math.max(prev !== null ? prev + 0.04 : 0, v);
    if (nx !== null) v = Math.min(nx - 0.04, v);
    if (dur) v = Math.min(dur - 0.05, v);
    const ts = times.map((y, i) => (i === k ? v : y));
    setTimes(ts); playWord(k, ts);
  };
  const pick = (k: number) => { if (times[k] === null || times[k] === undefined) return; setAdj(k === adj ? -1 : k); if (k !== adj) playWord(k); };
  const alignIa = async () => {
    setIaBusy(true); setIaFail(null); setIaq(false); setAdj(-1); audio?.pause();
    try { const r = await api.enAlignAi(s.id); setTimes(r.times); setSrc("ia"); }
    catch (e) { setIaFail(toFail(e)); } finally { setIaBusy(false); }
  };

  // ---------- termos ----------
  const toggle = (side: "e" | "p", i: number) => {
    const owner = side === "e" ? colorE(i) : colorP(i);
    if (owner >= 0) return; // já está num termo: desligue primeiro
    if (side === "e") setSelE((x) => (x.includes(i) ? x.filter((k) => k !== i) : [...x, i].sort((a, b) => a - b)));
    else setSelP((x) => (x.includes(i) ? x.filter((k) => k !== i) : [...x, i].sort((a, b) => a - b)));
  };
  const link = () => { if (!selE.length || !selP.length) return; setTerms((t) => [...t, { e: selE, p: selP }]); setSelE([]); setSelP([]); };
  const suggest = async () => {
    setSugBusy(true); setSugFail(null);
    try {
      const r = await api.enSuggestMap(s.id);
      setTerms((cur) => {
        const ue = new Set(cur.flatMap((t) => t.e)), up = new Set(cur.flatMap((t) => t.p));
        return [...cur, ...r.terms.filter((t) => !t.e.some((i) => ue.has(i)) && !t.p.some((j) => up.has(j)))];
      });
      setSug(false);
    } catch (e) { setSugFail(toFail(e)); } finally { setSugBusy(false); }
  };
  const words = (idx: number[], arr: string[]) => idx.map((i) => clean(arr[i])).join(" ");

  const outTimes = has(times) ? times : s.times || [];
  const dirty = JSON.stringify(terms) !== JSON.stringify(s.terms || []) || JSON.stringify(outTimes) !== JSON.stringify(s.times || []);
  const save = () => api.enMap(s.id, { terms, times: outTimes });

  return { s, ew, pw, terms, setTerms, selE, setSelE, selP, setSelP, sug, setSug, sugBusy, sugFail, suggest, err,
    colorE, colorP, toggle, link, words, dirty, save,
    audio, times, src, aLoad, aFail, cur, playing, adj, setAdj, iaq, setIaq, iaBusy, iaFail, auto, ensure, listen, nudge, pick, playWord, alignIa, running: iaBusy };
}

/** Aba Termos do editor. */
export function TermsPanel({ m }: { m: Mapper }) {
  const { s, ew, pw, terms, setTerms, selE, setSelE, selP, setSelP, setSug, sugBusy, sugFail, colorE, colorP, toggle, link, words } = m;
  return !s.pt ? (
            <div className="en-mbox"><Ico d={LINK} s={20} /><div><b>Esta frase ainda não tem tradução</b><p className="mu">Escreva a tradução na aba Frase e depois volte para ligar as palavras.</p></div></div>
          ) : (
            <>
              <div className="row en-sugrow"><button className="btn2 en-sug" disabled={sugBusy} onClick={() => setSug(true)}><Ico d={SPARK} s={15} />{sugBusy ? "Ligando..." : "Ligar com IA"}</button></div>
              <p className="mu en-mh">{selE.length && !selP.length ? <><b className="act">{selE.length === 1 ? "1 palavra em inglês escolhida." : `${selE.length} palavras em inglês escolhidas.`}</b> Agora toque nas palavras da tradução.</> : "Toque nas palavras em inglês e depois nas da tradução que querem dizer a mesma coisa. Pode ser uma palavra ou várias."}</p>
              <span className="mono">INGLÊS</span>
              <div className="en-chips" lang="en">{ew.map((w, i) => { const c = colorE(i); return <button key={i} type="button" className={"chip2" + (c >= 0 ? " m" + (c % TERM_COLORS + 1) : "") + (selE.includes(i) ? " sel" : "")} aria-pressed={selE.includes(i)} title={c >= 0 ? "Já está num termo" : undefined} onClick={() => toggle("e", i)}>{w}</button>; })}</div>
              <span className="mono">TRADUÇÃO</span>
              <div className="en-chips">{pw.map((w, j) => { const c = colorP(j); return <button key={j} type="button" className={"chip2" + (c >= 0 ? " m" + (c % TERM_COLORS + 1) : "") + (selP.includes(j) ? " sel" : "")} aria-pressed={selP.includes(j)} onClick={() => toggle("p", j)}>{w}</button>; })}</div>
              {(selE.length > 0 || selP.length > 0) && (
                <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
                  <button className="btn2" onClick={() => { setSelE([]); setSelP([]); }}>Limpar</button>
                  <button className="btn en-lk" disabled={!selE.length || !selP.length} onClick={link}><Ico d={LINK} s={16} /><span>{selE.length && selP.length ? `Ligar “${words(selE, ew)}” ↔ “${words(selP, pw)}”` : "Ligar"}</span></button>
                </div>
              )}
              {sugFail && <div className="en-er" role="alert"><Ico d={BAD} s={16} /><div><b>A IA não ligou agora.</b><br /><span className="mu">{sugFail.msg}</span></div></div>}
              {terms.length > 0 && (
                <div className="en-pairs"><span className="mono">PALAVRAS LIGADAS · {terms.length}</span>
                  {terms.map((t, k) => (
                    <div key={k} className={"pr m" + (k % TERM_COLORS + 1)}><i className="dot" /><span className="e" lang="en">{words(t.e, ew)}</span><span className="ar">↔</span><span className="p">{words(t.p, pw)}</span>
                      <button type="button" className="ax" aria-label={"Desligar " + words(t.e, ew)} onClick={() => setTerms((x) => x.filter((_, i) => i !== k))}><Ico d={IC.x} s={14} /></button></div>
                  ))}
                </div>
              )}
            </>
          );
}

/** Aba Conferir áudio do editor: marca sozinho, ouvir para conferir, ajustar uma palavra e marcar com IA. */
export function AudioPanel({ m, onFrase }: { m: Mapper; onFrase: () => void }) {
  const { ew, times, src, aLoad, aFail, cur, playing, adj, setAdj, iaBusy, iaFail, audio } = m;
  useEffect(() => { m.ensure(); }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!audio) return (
    <>
      <div className="en-mbox"><Ico d={SPK} s={20} /><div><b>Esta frase usa a voz automática</b><p className="mu">A voz automática já acompanha as palavras sozinha. Para marcar as palavras no áudio, coloque um áudio seu na aba Frase.</p></div></div>
      <div className="row" style={{ justifyContent: "center" }}><button className="btn2" onClick={onFrase}>Ir para Frase</button></div>
    </>
  );
  const skel = <div className="en-chips en-cws" aria-hidden="true">{ew.map((w, i) => <span key={i} className="chip2 en-sk" style={{ width: 28 + clean(w).length * 7 }} />)}</div>;
  if (aLoad || iaBusy) return (
    <>
      <div className="en-mbox en-ld" role="status"><Ico d={iaBusy ? SPARK : WAVE} s={20} /><div><b>{iaBusy ? "A IA está ouvindo o seu áudio..." : "Marcando as palavras no seu áudio..."}</b><p className="mu">{iaBusy ? "Leva alguns segundos." : "É rapidinho e não usa a IA."}</p></div></div>
      {skel}
    </>
  );
  const n = times.filter((x) => x !== null).length;
  const head = src === "ia" ? ["Marcado com IA", `${n} palavras · a IA ouviu o seu áudio`] : src === "auto" ? ["Marcado automaticamente", `${n} palavras · pelas pausas do áudio`] : ["Marcas salvas", `${n} de ${ew.length} palavras`];
  return (
    <>
      {aFail && !n ? (
        <div className="en-er" role="alert"><Ico d={BAD} s={16} /><div><b>Não deu para marcar sozinho.</b><br /><span className="mu">{aFail}</span></div><button className="btn2" onClick={m.auto}>Tentar de novo</button></div>
      ) : (
        <div className="en-found"><Ico d={CHECK} s={16} /><span><b>{head[0]}</b> <span className="mu">· {head[1]}</span></span></div>
      )}
      {iaFail && <div className="en-er" role="alert"><Ico d={BAD} s={16} /><div><b>A IA não marcou agora.</b><br /><span className="mu">{iaFail.msg}</span></div></div>}
      {n > 0 && (
        <>
          <div className="en-chips en-cws" lang="en">{ew.map((w, i) => (
            <button key={i} type="button" className={"chip2 en-cw" + (i === adj ? " sel" : playing && i < cur ? " done" : playing && i === cur ? " cur" : "")} disabled={times[i] === null || times[i] === undefined}
              aria-pressed={i === adj} aria-label={`${clean(w)}: ajustar`} onClick={() => m.pick(i)}>{w}</button>
          ))}</div>
          {adj >= 0 && times[adj] !== null ? (
            <div className="en-adj">
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><span><b lang="en">{clean(ew[adj])}</b> <span className="mu">começa em</span> <span className="mono" style={{ fontSize: 13, letterSpacing: 0 }}>{fmt(times[adj] as number)}</span></span>
                <button type="button" className="tb" aria-label="Fechar ajuste" onClick={() => setAdj(-1)}><Ico d={IC.x} s={14} /></button></div>
              <div className="row en-adjb">
                <button className="btn2" onClick={() => m.nudge(adj, -1)}>‹ mais cedo</button>
                <button className="btn2" onClick={() => m.playWord(adj)}><Ico d={IC.play} s={14} />Ouvir</button>
                <button className="btn2" onClick={() => m.nudge(adj, 1)}>mais tarde ›</button>
              </div>
              <p className="mu" style={{ margin: 0, fontSize: 12.5 }}>Cada toque muda um pouquinho e toca o trecho de novo.</p>
            </div>
          ) : (
            <>
              <div className="row en-crow"><button className={"btn2" + (playing ? " on" : "")} onClick={m.listen}><Ico d={playing ? PAUSE : IC.play} s={15} />{playing ? "Pausar" : "Ouvir a frase"}</button><span className="mu en-ch">As palavras acendem enquanto toca.</span></div>
              <p className="mu en-ch" style={{ margin: 0 }}>Alguma palavra acendeu fora da hora? Toque nela para ajustar.</p>
            </>
          )}
        </>
      )}
      {src !== "ia" && <div className="en-iar"><span className="mu">Ficou estranho?</span><button className="lk" onClick={() => m.setIaq(true)}><Ico d={SPARK} s={14} />Marcar com IA</button></div>}
      {m.iaq && (<div onClick={(e) => e.stopPropagation()}>
        <Confirm title="Marcar com IA?" cta="Marcar com IA" danger={false} note="As marcas de agora são trocadas pelas da IA. Você ainda pode ajustar depois."
          body={<p>A IA ouve o seu áudio e marca onde cada palavra começa, com mais precisão. Usa 1 chamada da sua cota de IA.</p>}
          onCancel={() => m.setIaq(false)} onConfirm={m.alignIa} />
      </div>)}
    </>
  );
}

/** Confirmação do Sugerir com IA. */
export function SuggestConfirm({ m }: { m: Mapper }) {
  if (!m.sug) return null;
  return (<div onClick={(e) => e.stopPropagation()}>
    <Confirm title="Ligar as palavras com IA?" cta="Ligar com IA" danger={false} busy={m.sugBusy} note="As palavras que você já ligou continuam como estão."
      body={<p>A IA liga as palavras desta frase às da tradução, e você confere e corrige. Usa 1 chamada da sua cota de IA.</p>}
      onCancel={() => m.setSug(false)} onConfirm={m.suggest} />
  </div>);
}
