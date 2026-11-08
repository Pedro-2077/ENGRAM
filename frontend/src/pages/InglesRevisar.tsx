import { useEffect, useState } from "react";
import { api } from "../api";
import { Ico, IC } from "../components";
import { go } from "../router";
import { usePlayer } from "../en/player";
import { cardsApi, NEW_CARD, RATE_LABELS, ReviewItem } from "../en/cardsApi";
import { Timeline } from "./InglesTexto";
import { Ring } from "./Study";

const CHECK = "M5 12.5l4.5 4.5L19 7.5";
const FOLD = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z";
const SPIN = "M12 3a9 9 0 1 0 9 9";

const whenLbl = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso).getTime() - Date.now();
  if (d < 3600000) return "em " + Math.max(1, Math.round(d / 60000)) + " min";
  if (d < 86400000) return "em " + Math.round(d / 3600000) + " h";
  return "em " + Math.round(d / 86400000) + " d";
};

/** Revisão das frases do Inglês: as que venceram hoje, de todos os textos (ou as difíceis de um texto). Mesma lógica dos cartões. */
export function InglesRevisar({ tid, ids, fromHoje, col }: { tid?: number; ids?: number[]; fromHoje?: boolean; col?: number }) {
  const [q, setQ] = useState<ReviewItem[] | null>(null);
  const [nextAt, setNextAt] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const [k, setK] = useState(0);
  const [shown, setShown] = useState(false);
  const [marks, setMarks] = useState<number[]>([]);
  // frases que você errou: esperam os 10 min e voltam nesta mesma revisão (igual aos cartões)
  const [waiting, setWaiting] = useState<{ it: ReviewItem; at: number }[]>([]);
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState("");
  const hardMode = !!(tid && ids && ids.length);

  const load = () => {
    setErr(""); setQ(null);
    if (hardMode) {
      Promise.all([api.enText(tid!), cardsApi.ofText(tid!)]).then(([r, c]) => {
        setTitle(r.text.title);
        setQ(r.sentences.filter((x) => ids!.includes(x.id)).map((x) => ({ sentence: x, text_id: r.text.id, text_title: r.text.title, card: c[String(x.id)] || NEW_CARD })));
      }).catch((e) => setErr((e as Error).message));
    } else {
      Promise.all([cardsApi.review(), col ? api.enTexts() : Promise.resolve(null), col ? api.enCollections() : Promise.resolve(null)]).then(([r, ts, cs]) => {
        // revisão de uma coleção: só as frases dos textos dela
        const inCol = ts ? new Set(ts.filter((t) => t.collection_id === col).map((t) => t.id)) : null;
        if (cs) setTitle(cs.find((c) => c.id === col)?.name || "");
        setQ(inCol ? r.items.filter((x) => inCol.has(x.text_id)) : r.items); setNextAt(r.next);
      }).catch((e) => setErr((e as Error).message));
    }
  };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  const it = q && k < q.length ? q[k] : null;
  const s = it?.sentence;
  const pl = usePlayer(s?.en || "", s?.aud || "", 1, s ? s.times : []);
  useEffect(() => { if (s?.aud) { const h = window.setTimeout(() => pl.play(), 250); return () => window.clearTimeout(h); } }, [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (t: string) => { setToast(t); window.setTimeout(() => setToast(""), 3000); };
  const rate = (r: number) => {
    if (!q || !it) return;
    pl.stop();
    cardsApi.rate(it.sentence.id, r).catch((e) => say("Não deu para salvar como foi: " + (e as Error).message));
    setMarks((m) => [...m, r]);
    // Errei: a frase espera 10 min e volta nesta revisão, como nos cartões
    if (r === 0) {
      setWaiting((w) => [...w.filter((x) => x.it.sentence.id !== it.sentence.id), { it: { ...it, card: { ...it.card, intervals: { "0": "10 min", "1": "1 d", "2": "1 d", "3": "3 d" } } }, at: Date.now() + 600000 }]);
      setNow(Date.now());
    }
    setShown(false); setK(k + 1);
  };
  useEffect(() => {
    if (waiting.length === 0) return;
    const h = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      const ready = waiting.filter((w) => w.at <= t);
      if (!ready.length) return;
      setWaiting((ws) => ws.filter((w) => w.at > t));
      setQ((cur) => [...(cur || []), ...ready.map((w) => w.it)]);
    }, 1000);
    return () => window.clearInterval(h);
  }, [waiting]);
  const reviewNow = () => { const ws = [...waiting].sort((a, b) => a.at - b.at); setWaiting([]); setQ((cur) => [...(cur || []), ...ws.map((w) => w.it)]); setShown(false); };

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!it) return;
      const el = e.target as HTMLElement;
      if (el && ["INPUT", "TEXTAREA"].includes(el.tagName)) return;
      if (e.key === " ") { e.preventDefault(); pl.toggle(); }
      else if ((e.key === "t" || e.key === "T") && !shown) { e.preventDefault(); setShown(true); }
      else if (shown && ["1", "2", "3", "4"].includes(e.key)) { e.preventDefault(); rate(Number(e.key) - 1); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });

  const back = () => { pl.stop(); go(hardMode ? `/ingles/texto/${tid}` : fromHoje ? "/" : col ? "/ingles/colecao/" + col : "/ingles"); };
  const head = (
    <div className="row" style={{ gap: 4, flexWrap: "nowrap", minWidth: 0 }}>
      <button className="more" aria-label="Voltar" onClick={back}><Ico d={IC.back} s={20} /></button>
      <h1 className="en-h1">{hardMode ? "Difíceis de " + (title || "...") : col ? "Revisar " + (title || "a coleção") : "Revisão do Inglês"}</h1>
    </div>
  );

  if (err) return <div className="en-page stack" style={{ gap: 18 }}>{head}<div className="en-er" role="alert"><div><b>Não deu para abrir a revisão.</b><br /><span className="mu">{err}</span></div><button className="btn2" onClick={load}>Tentar de novo</button></div></div>;
  if (!q) return <div className="en-page stack" style={{ gap: 18 }}>{head}<p className="en-ld mu"><span className="spin" style={{ display: "inline-flex" }}><Ico d={SPIN} s={16} /></span>Buscando as frases...</p></div>;

  if (!it && waiting.length > 0) {
    const next = Math.min(...waiting.map((w) => w.at));
    const one = waiting.length === 1;
    return (
      <div className="en-page stack" style={{ gap: 18 }}>
        {head}
        <div className="study-wrap">
          <div className="row" style={{ justifyContent: "flex-end" }}><span className="mono">{marks.length} REVISADAS · {waiting.length} ESPERANDO</span></div>
          <div className="panel wt">
            <Ring left={next - now} full={600000} />
            <span className="mono">QUASE LÁ</span>
            <h2>{one ? "Falta 1 frase" : `Faltam ${waiting.length} frases`}</h2>
            <p className="mu">{one ? "Você errou esta frase há pouco. Ela volta quando o tempo acabar, para fixar melhor." : "Você errou estas frases há pouco. A próxima volta quando o tempo acabar, e as outras em seguida."}</p>
            <div className="wt-acts">
              <button className="btn2" onClick={back}>Sair e continuar depois</button>
              <button className="lk" onClick={reviewNow}><Ico d="M4 12a8 8 0 1 0 2.3-5.7 M4 4v4h4" s={15} />Revisar agora mesmo</button>
            </div>
            <p className="mu" style={{ fontSize: 12.5 }}>Se sair, {one ? "ela espera" : "elas esperam"} por você em Hoje.</p>
          </div>
        </div>
      </div>
    );
  }

  if (!it) {
    const cnt = [0, 1, 2, 3].map((r) => marks.filter((x) => x === r).length);
    return (
      <div className="en-page stack" style={{ gap: 18 }}>
        {head}
        <div className="study-wrap">
          <div className="panel stack en-done" style={{ textAlign: "center", alignItems: "center", padding: 32, gap: 12 }}>
            <span className="en-dok"><Ico d={CHECK} s={26} /></span>
            {marks.length ? (
              <>
                <h1>Revisão feita</h1>
                <p className="mu">Você revisou {marks.length === 1 ? "1 frase" : marks.length + " frases"}.</p>
                <div className="en-sum">{cnt.map((c, r) => <div key={r} className={"r" + r}><b>{c}</b><span>{RATE_LABELS[r]}</span></div>)}</div>
                <p className="mu en-sumn">As frases voltam nos próximos dias, as difíceis primeiro.</p>
              </>
            ) : (
              <>
                <h1>Nada para revisar agora</h1>
                <p className="mu">{nextAt ? "A próxima frase volta " + whenLbl(nextAt) + "." : "Leia um texto e diga como foi cada frase: elas entram na revisão."}</p>
              </>
            )}
            <button className="btn" onClick={back}>{hardMode ? "Voltar para o texto" : fromHoje ? "Voltar para Hoje" : col ? "Voltar para a coleção" : "Voltar para Inglês"}</button>
          </div>
        </div>
      </div>
    );
  }

  const pct = Math.round(((k + (shown ? 1 : 0)) / q.length) * 100);
  return (
    <div className="en-page stack" style={{ gap: 18 }}>
      {head}
      <div className="study-wrap">
        <div className="row" style={{ justifyContent: "flex-end" }}><span className="mono">CARTÃO {k + 1} DE {q.length}</span></div>
        <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: pct + "%" }} /></div>
        <div className="panel card-face en-card">
          <span className="en-src"><Ico d={FOLD} s={13} />{it.text_title} · frase {it.sentence.idx + 1}</span>
          <p className="en-sent" lang="en" style={{ margin: 0 }}>{it.sentence.en}</p>
          <div className="en-ctl">
            <button type="button" className={"spk" + (pl.on ? " on" : "")} onClick={() => pl.toggle()}><Ico d={pl.on ? "M7 6h3v12H7z M14 6h3v12h-3z" : "M4 10v4h4l5 4V6L8 10z M16.5 9a4 4 0 0 1 0 6"} s={15} /><span>{pl.on ? "Pausar" : "Ouvir"}</span></button>
            <button type="button" className="spk en-b5" aria-label="Voltar 5 segundos" onClick={() => pl.back5()}><Ico d="M3 12a9 9 0 1 0 3-6.7 M3 4v5h5" s={15} /><span>5</span></button>
            {pl.own && <span className="badge en-own">Seu áudio</span>}
          </div>
          {pl.own && <Timeline p={pl} />}
          {shown && (it.sentence.pt
            ? <p className="en-tr">{it.sentence.pt}</p>
            : <p className="mu" style={{ margin: 0 }}>Esta frase ainda não tem tradução. Abra o texto e toque em Mostrar tradução.</p>)}
        </div>
        {!shown ? (
          <button className="btn block" onClick={() => setShown(true)}>Mostrar tradução</button>
        ) : (
          <div className="rate">
            {[0, 1, 2, 3].map((r) => <button key={r} className={"r" + r} onClick={() => rate(r)}>{RATE_LABELS[r]}<small>{it.card.intervals[String(r)]}</small></button>)}
          </div>
        )}
        <p className="mu en-hint">Atalhos: espaço ouve, T mostra a tradução, 1 2 3 4 dizem como foi.</p>
      </div>
      {toast && <div className="cm-toast" role="status">{toast}</div>}
    </div>
  );
}
