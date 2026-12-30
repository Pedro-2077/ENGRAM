import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { Ico, IC } from "../components";
import { go } from "../router";
import { cardsApi, RATE_LABELS } from "../en/cardsApi";
import { TrPref, trPref } from "../en/marksApi";
import { InglesTexto } from "./InglesTexto";
import { Ring } from "./Study";

const CHECK = "M5 12.5l4.5 4.5L19 7.5";
const SPIN = "M12 3a9 9 0 1 0 9 9";
const EYE = "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
const EYEOFF = "M3 3l18 18 M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2 M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6";
const FOLDER = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z";
const ARROW = "M5 12h14 M13 6l6 6-6 6";
const WAIT = 600000; // Errei: a frase volta em 10 minutos, como nos cartões

type Q = { sid: number; tid: number; idx: number };
type Group = { tid: number; ids: number[]; col: number | null };
type ColInfo = { name: string; rank: number };

const whenLbl = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso).getTime() - Date.now();
  if (d < 3600000) return "em " + Math.max(1, Math.round(d / 60000)) + " min";
  if (d < 86400000) return "em " + Math.round(d / 3600000) + " h";
  return "em " + Math.round(d / 86400000) + " d";
};
/**
 * Agrupa a fila por texto, cada texto com as frases na ordem do texto.
 * Com "ordem" (revisão geral): uma coleção de cada vez, na ordem da lista do Inglês, os textos na ordem da
 * coleção e os textos fora de coleção por último. Sem "ordem": os textos na ordem em que aparecem na fila.
 */
type Ordem = { colOf: Map<number, number | null>; colRank: Map<number, number>; textRank: Map<number, number> };
const groupsOf = (q: Q[], o?: Ordem | null): Group[] => {
  const order: number[] = [];
  const by = new Map<number, Q[]>();
  for (const x of q) { if (!by.has(x.tid)) { by.set(x.tid, []); order.push(x.tid); } by.get(x.tid)!.push(x); }
  const col = (tid: number) => (o ? o.colOf.get(tid) ?? null : null);
  if (o) {
    const cr = (tid: number) => { const c = col(tid); return c == null ? 1e9 : o.colRank.get(c) ?? 1e8; };
    order.sort((a, b) => cr(a) - cr(b) || (o.textRank.get(a) ?? 0) - (o.textRank.get(b) ?? 0));
  }
  return order.map((tid) => ({ tid, col: col(tid), ids: by.get(tid)!.sort((a, b) => a.idx - b.idx).map((x) => x.sid) }));
};

/** Revisão das frases do Inglês, feita no próprio leitor (tocar na palavra, negrito, expressões, áudio...).
 *  Serve para: as que venceram hoje, as de uma coleção e as difíceis de um texto. */
export function InglesRevisar({ tid, ids, fromHoje, col }: { tid?: number; ids?: number[]; fromHoje?: boolean; col?: number }) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [gi, setGi] = useState(0);
  const [base, setBase] = useState(0); // quantas frases já passaram nas rodadas anteriores (para o "FRASE 3 DE 12")
  const [total, setTotal] = useState(0);
  const [round, setRound] = useState(0);
  const [title, setTitle] = useState("");
  const [nextAt, setNextAt] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [marks, setMarks] = useState<Record<number, number>>({});
  const [waiting, setWaiting] = useState<{ q: Q; at: number }[]>([]);
  const [now, setNow] = useState(Date.now());
  const [tr, setTrState] = useState<TrPref | null>(trPref.get());
  const [ask, setAsk] = useState<TrPref>("hidden");
  const [finished, setFinished] = useState(false);
  const [cols, setCols] = useState<Map<number, ColInfo>>(new Map());
  const [stopped, setStopped] = useState(false);
  const [nextC, setNextC] = useState<{ id: number; name: string; n: number } | null>(null); // revisando uma coleção: a próxima com frases para hoje
  const [between, setBetween] = useState<{ done: number | null; next: number | null } | null>(null); // terminou uma coleção: telinha "Próxima"
  const idxOf = useRef<Map<number, Q>>(new Map());
  const ordem = useRef<Ordem | null>(null);
  const hardMode = !!(tid && ids && ids.length);

  const back = () => go(hardMode ? `/ingles/texto/${tid}` : fromHoje ? "/" : col ? "/ingles/colecao/" + col : "/ingles");
  const backLbl = hardMode ? "Voltar para o texto" : fromHoje ? "Voltar para Hoje" : col ? "Voltar para a coleção" : "Voltar para Inglês";

  const load = () => {
    setErr(""); setGroups(null);
    const done = (q: Q[]) => { q.forEach((x) => idxOf.current.set(x.sid, x)); setTotal(q.length); setGroups(groupsOf(q, ordem.current)); };
    if (hardMode) {
      api.enText(tid!).then((r) => { setTitle("Difíceis de " + r.text.title); done(r.sentences.filter((x) => ids!.includes(x.id)).map((x) => ({ sid: x.id, tid: r.text.id, idx: x.idx }))); })
        .catch((e) => setErr((e as Error).message));
      return;
    }
    Promise.all([cardsApi.review(300), api.enTexts().catch(() => null), api.enCollections().catch(() => null)]).then(([r, ts, cs]) => {
      const inCol = col && ts ? new Set(ts.filter((t) => t.collection_id === col).map((t) => t.id)) : null;
      setTitle(col ? "Revisar " + (cs?.find((c) => c.id === col)?.name || "a coleção") : "Revisão do Inglês");
      setNextAt(r.next);
      const ci = new Map<number, ColInfo>((cs || []).map((c, i) => [c.id, { name: c.name, rank: i }]));
      setCols(ci);
      const o: Ordem | null = ts ? { colOf: new Map(ts.map((t) => [t.id, t.collection_id])), colRank: new Map([...ci].map(([id, c]) => [id, c.rank])),
        textRank: new Map(ts.map((t, i) => [t.id, (t.ord || 0) * 100000 + i])) } : null;
      ordem.current = col ? null : o; // dentro de uma coleção: só ela, sem a telinha "Próxima"
      if (col && ts && cs) {
        const colOf = new Map(ts.map((t) => [t.id, t.collection_id]));
        const ci = cs.findIndex((c) => c.id === col);
        const nx = cs.slice(ci + 1).map((c) => ({ id: c.id, name: c.name, n: r.items.filter((x) => colOf.get(x.text_id) === c.id).length })).find((c) => c.n > 0);
        setNextC(nx || null);
      }
      done(r.items.filter((x) => !inCol || inCol.has(x.text_id)).map((x) => ({ sid: x.sentence.id, tid: x.text_id, idx: x.sentence.idx })));
    }).catch((e) => setErr((e as Error).message));
  };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setTr = (t: TrPref) => { trPref.set(t); setTrState(t); };
  const onRated = (sid: number, r: number) => {
    setMarks((m) => ({ ...m, [sid]: r }));
    const q = idxOf.current.get(sid);
    if (r === 0 && q) setWaiting((w) => [...w.filter((x) => x.q.sid !== sid), { q, at: Date.now() + WAIT }]);
    else setWaiting((w) => w.filter((x) => x.q.sid !== sid));
  };
  const onEnd = () => {
    if (!groups) return;
    const passed = groups[gi]?.ids.length || 0;
    if (gi + 1 < groups.length) {
      setBase((b) => b + passed); setGi(gi + 1);
      const a = groups[gi].col, b = groups[gi + 1].col;
      if (ordem.current && round === 0 && a !== b) setBetween({ done: a, next: b }); // acabou uma coleção: mostra a próxima
      return;
    }
    setBase((b) => b + passed); setFinished(true);
  };
  // as erradas voltam: quando o tempo acaba (ou em "Revisar agora mesmo"), começa outra rodada só com elas
  const startRound = (qs: { q: Q; at: number }[]) => {
    setWaiting((w) => w.filter((x) => !qs.some((y) => y.q.sid === x.q.sid)));
    setGroups(groupsOf(qs.map((x) => x.q), ordem.current)); setGi(0); setBetween(null); setTotal((t) => t + qs.length); setRound((r) => r + 1); setFinished(false);
  };
  useEffect(() => {
    if (!finished || waiting.length === 0) return;
    const h = window.setInterval(() => {
      const t = Date.now(); setNow(t);
      const ready = waiting.filter((w) => w.at <= t);
      if (ready.length) startRound(ready);
    }, 1000);
    return () => window.clearInterval(h);
  }, [finished, waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => [0, 1, 2, 3].map((r) => Object.values(marks).filter((x) => x === r).length), [marks]);
  const head = (
    <div className="row" style={{ gap: 4, flexWrap: "nowrap", minWidth: 0 }}>
      <button className="more" aria-label="Voltar" onClick={back}><Ico d={IC.back} s={20} /></button>
      <h1 className="en-h1">{title || "Revisão do Inglês"}</h1>
    </div>
  );

  if (err) return <div className="en-page stack" style={{ gap: 18 }}>{head}<div className="en-er" role="alert"><div><b>Não deu para abrir a revisão.</b><br /><span className="mu">{err}</span></div><button className="btn2" onClick={load}>Tentar de novo</button></div></div>;
  if (!groups) return <div className="en-page stack" style={{ gap: 18 }}>{head}<p className="en-ld mu"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span>Buscando as frases...</p></div>;

  // revisão geral: quantas de cada coleção, para a telinha "Próxima" e o fim
  const colOfSid = (sid: number) => { const q = idxOf.current.get(sid); return q && ordem.current ? ordem.current.colOf.get(q.tid) ?? null : null; };
  const colName = (c: number | null) => (c == null ? "Textos sem coleção" : cols.get(c)?.name || "Coleção");
  const countsOf = (c: number | null) => { const m = Object.entries(marks).filter(([sid]) => colOfSid(Number(sid)) === c).map(([, r]) => r); return [0, 1, 2, 3].map((r) => m.filter((x) => x === r).length); };
  const sum = (cc: number[]) => <div className="en-sum">{cc.map((c, r) => <div key={r} className={"r" + r}><b>{c}</b><span>{RATE_LABELS[r]}</span></div>)}</div>;
  const colOrder = Array.from(new Set(groups.map((x) => x.col)));
  const left = groups.slice(gi).reduce((a, x) => a + x.ids.length, 0);
  const frases = (n: number) => (n === 1 ? "1 frase" : n + " frases");


  // primeira vez: como quer revisar? (fica guardado neste aparelho)
  if (tr === null && total > 0) {
    return (
      <div className="en-page stack" style={{ gap: 18 }}>
        {head}
        <div className="overlay" onClick={back}>
          <div className="dialog cm-dlg panel stack rq-box" role="dialog" aria-modal="true" aria-labelledby="rq-t" onClick={(e) => e.stopPropagation()}>
            <h2 id="rq-t">Como quer revisar?</h2>
            <p className="mu" style={{ margin: 0, lineHeight: 1.5 }}>Você escolhe uma vez e o Engram lembra. Vale também na leitura, e dá para trocar a qualquer hora.</p>
            <button type="button" className={"rq-op" + (ask === "hidden" ? " on" : "")} onClick={() => setAsk("hidden")} aria-pressed={ask === "hidden"}>
              <span className="rq-ic"><Ico d={EYEOFF} s={20} /></span>
              <span className="rq-t"><b>Tentar entender primeiro <span className="badge rq-rec">recomendado</span></b><small>Tocar numa palavra não mostra o significado. Tudo fica escondido até você tocar em Mostrar tradução. O esforço de lembrar é o que fixa.</small></span><span className="rq-r" />
            </button>
            <button type="button" className={"rq-op" + (ask === "open" ? " on" : "")} onClick={() => setAsk("open")} aria-pressed={ask === "open"}>
              <span className="rq-ic"><Ico d={EYE} s={20} /></span>
              <span className="rq-t"><b>Com ajuda nas palavras</b><small>Tocar numa palavra mostra o significado. A frase inteira continua no Mostrar tradução. Bom para quando o texto ainda está difícil.</small></span><span className="rq-r" />
            </button>
            <div className="cm-btns"><button className="btn2" onClick={back}>Cancelar</button><button className="btn" onClick={() => setTr(ask)}>Começar a revisão</button></div>
          </div>
        </div>
      </div>
    );
  }

  if (finished && waiting.length > 0) {
    const next = Math.min(...waiting.map((w) => w.at));
    const one = waiting.length === 1;
    return (
      <div className="en-page stack" style={{ gap: 18 }}>
        {head}
        <div className="study-wrap">
          <div className="row" style={{ justifyContent: "flex-end" }}><span className="mono">{Object.keys(marks).length} REVISADAS · {waiting.length} ESPERANDO</span></div>
          <div className="panel wt">
            <Ring left={next - now} full={WAIT} />
            <span className="mono">QUASE LÁ</span>
            <h2>{one ? "Falta 1 frase" : `Faltam ${waiting.length} frases`}</h2>
            <p className="mu">{one ? "Você errou esta frase há pouco. Ela volta quando o tempo acabar, para fixar melhor." : "Você errou estas frases há pouco. A próxima volta quando o tempo acabar, e as outras em seguida."}</p>
            <div className="wt-acts">
              <button className="btn2" onClick={back}>Sair e continuar depois</button>
              <button className="lk" onClick={() => startRound([...waiting].sort((a, b) => a.at - b.at))}><Ico d="M4 12a8 8 0 1 0 2.3-5.7 M4 4v4h4" s={15} />Revisar agora mesmo</button>
            </div>
            <p className="mu" style={{ fontSize: 12.5 }}>Se sair, {one ? "ela espera" : "elas esperam"} por você em Hoje.</p>
          </div>
        </div>
      </div>
    );
  }

  if (finished || total === 0) {
    const n = Object.keys(marks).length;
    return (
      <div className="en-page stack" style={{ gap: 18 }}>
        {head}
        <div className="study-wrap">
          <div className="panel stack en-done" style={{ textAlign: "center", alignItems: "center", padding: 32, gap: 12 }}>
            <span className="en-dok"><Ico d={CHECK} s={26} /></span>
            {n ? (
              <>
                <h1>Revisão feita</h1>
                <p className="mu">Você revisou {n === 1 ? "1 frase" : n + " frases"}.</p>
                <div className="en-sum">{counts.map((c, r) => <div key={r} className={"r" + r}><b>{c}</b><span>{RATE_LABELS[r]}</span></div>)}</div>
                {ordem.current && colOrder.length > 1 && <p className="rvlist">{colOrder.map((c) => `${colName(c)} · ${countsOf(c).reduce((a, b) => a + b, 0)}`).join("   ")}</p>}
                <p className="mu en-sumn">As frases voltam nos próximos dias, as difíceis primeiro.</p>
              </>
            ) : (
              <>
                <h1>Nada para revisar agora</h1>
                <p className="mu">{nextAt ? "A próxima frase volta " + whenLbl(nextAt) + "." : "Leia um texto e diga como foi cada frase: elas entram na revisão."}</p>
              </>
            )}
            {nextC && <p className="mu" style={{ margin: 0 }}>Próxima coleção: <b>{nextC.name}</b> · {frases(nextC.n)} para hoje</p>}
            <div className="row" style={{ justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
              <button className={nextC ? "btn2" : "btn"} onClick={back}>{backLbl}</button>
              {nextC && <button className="btn" autoFocus onClick={() => go("/ingles/revisar/c/" + nextC.id)}>Continuar: {nextC.name}<Ico d={ARROW} s={16} /></button>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (stopped) {
    const n = Object.keys(marks).length;
    const rest = Array.from(new Set(groups.slice(gi).map((x) => x.col)));
    return (
      <div className="en-page stack" style={{ gap: 18 }}>
        {head}
        <div className="study-wrap">
          <div className="panel stack en-done" style={{ textAlign: "center", alignItems: "center", padding: 32, gap: 12 }}>
            <span className="en-dok"><Ico d={CHECK} s={26} /></span>
            <h1>Parou por aqui</h1>
            <p className="mu">Você revisou {frases(n)}.</p>
            {sum(counts)}
            <p className="mu en-sumn">{rest.length === 1 ? `Faltam ${frases(left)} de ${colName(rest[0])}.` : `Faltam ${frases(left)}.`} {left === 1 ? "Ela espera" : "Elas esperam"} por você em Hoje.</p>
            <button className="btn" onClick={back}>{backLbl}</button>
          </div>
        </div>
      </div>
    );
  }

  if (between) {
    const cc = countsOf(between.done);
    const n = cc.reduce((a, b) => a + b, 0);
    const nextN = groups.slice(gi).filter((x) => x.col === between.next).reduce((a, x) => a + x.ids.length, 0);
    const pos = colOrder.indexOf(between.done) + 1;
    return (
      <div className="en-page stack" style={{ gap: 18 }}>
        {head}
        <div className="study-wrap">
          <div className="row xr-top" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><span className="mono">{base} DE {total} FRASES</span></div>
          <div className="progress" role="progressbar" aria-valuenow={Math.round((base / Math.max(1, total)) * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: Math.round((base / Math.max(1, total)) * 100) + "%" }} /></div>
          <div className="panel stack en-done" style={{ textAlign: "center", alignItems: "center", padding: 32, gap: 12 }}>
            <span className="en-dok"><Ico d={CHECK} s={26} /></span>
            <span className="mono">COLEÇÃO {pos} DE {colOrder.length}</span>
            <h1>{colName(between.done)} em dia</h1>
            <p className="mu">Você revisou {frases(n)}.</p>
            {sum(cc)}
            <div className="nxc"><span className="fi"><Ico d={FOLDER} s={20} /></span><span className="t"><small>PRÓXIMA</small><b>{colName(between.next)}</b><span className="mu">{frases(nextN)}</span></span></div>
            <div className="nxa">
              <button type="button" className="btn2" onClick={() => setStopped(true)}>Parar por aqui</button>
              <button type="button" className="btn" autoFocus onClick={() => setBetween(null)}>Continuar<Ico d={ARROW} s={16} /></button>
            </div>
            <p className="mu nxn">Se parar, as outras esperam por você em Hoje.</p>
          </div>
        </div>
      </div>
    );
  }

  const g = groups[gi];
  return (
    <InglesTexto key={round + ":" + gi + ":" + g.tid} id={g.tid}
      rv={{ ids: g.ids, pos: base, total, title: title || "Revisão do Inglês", col: ordem.current && g.col != null ? colName(g.col) : undefined, tr: tr || "hidden", setTr, onRated, onEnd, onBack: back }} />
  );
}
