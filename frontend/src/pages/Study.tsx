import { useCallback, useEffect, useRef, useState } from "react";
import { isOffline, notify, TUTOR_NEEDS_NET, useNet } from "../offline";
import { api, Card, Stats } from "../api";
import { go } from "../router";
import { Ico, IC, plural } from "../components";
import { CardImage, ClipButton, ClipLine, useClip } from "../cards/CardMedia";
import { cardHtml } from "../cards/rich";
import { SpeakEn } from "../en/speak";
import { cardsApi } from "../en/cardsApi";

const RATES = [
  { r: 0, label: "Errei" },
  { r: 1, label: "Difícil" },
  { r: 2, label: "Bom" },
  { r: 3, label: "Fácil" },
];
const FOLDER = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z";
type Log = { mat: number | null; name: string; r: number };
type Wait = { card: Card; at: number };
const REDO = "M4 12a8 8 0 1 0 2.3-5.7 M4 4v4h4";
const mmss = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };

export function Ring({ left, full }: { left: number; full: number }) {
  const C = 2 * Math.PI * 58;
  const frac = Math.max(0, Math.min(1, left / full));
  return (
    <div className="wt-rg" role="timer" aria-live="off" aria-label={"Volta em " + mmss(left)}>
      <svg viewBox="0 0 132 132" aria-hidden="true">
        <circle cx="66" cy="66" r="58" fill="none" stroke="var(--bd)" strokeWidth="6" />
        <circle cx="66" cy="66" r="58" fill="none" stroke="var(--act)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${C * frac} ${C}`} transform="rotate(-90 66 66)" />
      </svg>
      <b>{mmss(left)}</b>
    </div>
  );
}

export function Study({ sourceId, materiaId, deck, only, embedded, onExit }: { sourceId?: number; materiaId?: number; deck?: "en"; only?: "mat"; embedded?: boolean; onExit?: () => void }) {
  useNet(); // redesenha o "Tirar dúvida no Tutor" quando a internet cai ou volta
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [total, setTotal] = useState(0);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [log, setLog] = useState<Log[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [rErr, setRErr] = useState("");
  const [waiting, setWaiting] = useState<Wait[]>([]);
  const [back, setBack] = useState<number[]>([]);
  const [now, setNow] = useState(Date.now());
  const [sentN, setSentN] = useState(0); // frases do Inglês que também venceram (a revisão delas vem depois dos cartões)
  const t0 = useRef(Date.now());
  const global = !sourceId && !materiaId && !deck && !only;
  const home = sourceId ? "/fonte/" + sourceId : materiaId ? "/materia/" + materiaId : deck ? "/ingles/palavras" : "/";

  const load = useCallback(() => {
    setErr(""); setQueue(null);
    Promise.all([api.due(sourceId, materiaId, only ?? deck), global ? api.stats() : Promise.resolve(null)])
      .then(([q, s]) => { setQueue(q); setTotal(q.length); setStats(s); setDone(0); setLog([]); setShown(false); setLeft(null); setWaiting([]); setBack([]); t0.current = Date.now(); })
      .catch(() => setErr("Não deu para carregar seus cartões"));
  }, [sourceId, materiaId, deck, only, global]);
  useEffect(() => { load(); }, [load]);

  const card = queue && queue[0];
  // áudio: toca uma vez sozinho quando o cartão (ou a resposta) aparece; depois só com clique ou R
  const fClip = useClip(card?.media?.aud_f?.url, true, card);
  const bClip = useClip(shown ? card?.media?.aud_b?.url : undefined, true, card);

  // ao terminar a sessão, vê quantos ainda vencem (a sessão tem no máximo 50)
  const finished = !!queue && !card && waiting.length === 0 && total > 0;

  // cartões errados esperam o tempo deles e voltam para a fila logo depois do cartão atual
  useEffect(() => {
    if (waiting.length === 0) return;
    const h = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      const ready = waiting.filter((w) => w.at <= t);
      if (ready.length === 0) return;
      setWaiting((ws) => ws.filter((w) => w.at > t));
      setBack((b) => [...b, ...ready.map((w) => w.card.id)]);
      setQueue((q) => { const cur = q || []; const rc = ready.map((w) => w.card); return cur.length ? [cur[0], ...rc, ...cur.slice(1)] : rc; });
    }, 1000);
    return () => window.clearInterval(h);
  }, [waiting]);
  const reviewNow = () => {
    const ws = [...waiting].sort((a, b) => a.at - b.at);
    setWaiting([]); setBack((b) => [...b, ...ws.map((w) => w.card.id)]); setQueue(ws.map((w) => w.card)); setShown(false);
  };
  useEffect(() => {
    if (finished && global) api.stats().then((s) => setLeft(s.due_now)).catch(() => setLeft(0));
    if (finished && (global || deck === "en")) cardsApi.count().then((c) => setSentN(c.due)).catch(() => setSentN(0));
  }, [finished, global, deck]);

  const rate = useCallback(async (r: number) => {
    if (!card) return;
    setRErr("");
    try {
      const res = await api.review(card.id, r);
      setLog((l) => [...l, { mat: card.mat_id ?? null, name: card.mat_name ?? "", r }]);
      setQueue((q) => {
        if (!q) return q;
        return q.slice(1);
      });
      setBack((b) => b.filter((x) => x !== card.id));
      if (r === 0) {
        // "Errei": o cartão espera o tempo que o servidor marcou (10 min) e volta nesta sessão
        const at = new Date(res.due).getTime();
        const nc = { ...card, ...res, mat_id: card.mat_id, mat_name: card.mat_name };
        setWaiting((ws) => [...ws.filter((w) => w.card.id !== card.id), { card: nc, at: isNaN(at) ? Date.now() + 600000 : at }]);
        setNow(Date.now());
      }
      if (r !== 0) setDone((d) => d + 1);
      setShown(false);
    } catch { setRErr("Não deu para salvar essa avaliação. Seu progresso anterior continua salvo. Tente de novo."); }
  }, [card]);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!card) return;
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if ((e.key === "r" || e.key === "R") && !e.ctrlKey && !e.metaKey && !e.altKey) { const c = shown && bClip ? bClip : fClip; if (c) { e.preventDefault(); c.replay(); } return; }
      if (!shown && (e.key === " " || e.key === "Enter")) { e.preventDefault(); setShown(true); }
      else if (shown && ["1", "2", "3", "4"].includes(e.key)) rate(Number(e.key) - 1);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [card, shown, rate, fClip, bClip]);

  if (err) {
    return (
      <div className="study-wrap">
        <div className="panel stack" style={{ borderColor: "var(--dg)", gap: 12 }}>
          <h2>{err}</h2>
          <p className="mu" style={{ lineHeight: 1.55 }}>O Engram não conseguiu falar com o servidor. Seus cartões e o seu progresso continuam salvos; nada foi perdido.</p>
          <div className="row"><button className="btn" onClick={load}>Tentar de novo</button>{!embedded && <button className="btn2" onClick={() => go("/")}>Voltar para Hoje</button>}</div>
        </div>
      </div>
    );
  }
  if (!queue) {
    return (
      <div className="study-wrap" aria-busy="true">
        <div className="row" style={{ justifyContent: "space-between" }}><div className="sk" style={{ width: 72, height: 40 }} /><div className="sk" style={{ width: 150, height: 14 }} /></div>
        <div className="sk" style={{ height: 6 }} />
        <div className="panel" style={{ minHeight: 240, display: "flex", flexDirection: "column", gap: 14, justifyContent: "center" }}>
          <div className="sk" style={{ width: 180, height: 22 }} /><div className="sk" style={{ width: "60%", height: 16 }} /><div className="sk" style={{ width: "85%", height: 26 }} />
        </div>
        <p className="mu" style={{ textAlign: "center", fontSize: 13 }}>Buscando seus cartões de hoje...</p>
      </div>
    );
  }

  if (!card && waiting.length > 0) {
    const next = Math.min(...waiting.map((w) => w.at));
    const one = waiting.length === 1;
    return (
      <div className="study-wrap">
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
          {embedded ? <span /> : <button className="btn2" style={{ minHeight: 40 }} onClick={() => go(home)}>Sair</button>}
          <span className="mono">{done} DE {total} REVISADOS · {waiting.length} ESPERANDO</span>
        </div>
        <div className="progress" role="progressbar" aria-valuenow={Math.round((done / Math.max(1, total)) * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: (done / Math.max(1, total)) * 100 + "%" }} /></div>
        <div className="panel wt">
          <Ring left={next - now} full={600000} />
          <span className="mono">QUASE LÁ</span>
          <h2>{one ? "Falta 1 cartão" : `Faltam ${waiting.length} cartões`}</h2>
          <p className="mu">{one ? "Você errou este cartão há pouco. Ele volta quando o tempo acabar, para fixar melhor." : "Você errou estes cartões há pouco. O próximo volta quando o tempo acabar, e os outros em seguida."}</p>
          <div className="wt-acts">
            <button className="btn2" onClick={() => (embedded ? onExit?.() : go(home))}>Sair e continuar depois</button>
            <button className="lk" onClick={reviewNow}><Ico d={REDO} s={15} />Revisar agora mesmo</button>
          </div>
          <p className="mu" style={{ fontSize: 12.5 }}>Se sair, {one ? "ele espera" : "eles esperam"} por você em Hoje.</p>
        </div>
      </div>
    );
  }

  if (!card) {
    if (total === 0) {
      return (
        <div className="study-wrap">
          <div className="panel stack" style={{ textAlign: "center", alignItems: "center", padding: 32 }}>
            <p className="mono">SESSÃO TERMINADA</p>
            <h1>Nada para revisar</h1>
            <p className="mu">Nenhum cartão vence agora.</p>
            {embedded ? <button className="btn" onClick={onExit}>Voltar para o Tutor</button> : deck ? <button className="btn" onClick={() => go(home)}>Voltar para Palavras</button> : <button className="btn" onClick={() => go("/")}>Voltar para Hoje</button>}
          </div>
        </div>
      );
    }
    if (embedded) {
      return (
        <div className="study-wrap">
          <div className="panel stack" style={{ textAlign: "center", alignItems: "center", padding: 32 }}>
            <p className="mono">SESSÃO TERMINADA</p>
            <h1>Muito bem</h1>
            <p className="mu">Você revisou {plural(done, "cartão", "cartões")}.</p>
            <button className="btn" onClick={onExit}>Voltar para o Tutor</button>
          </div>
        </div>
      );
    }
    // resumo da sessão
    const mins = Math.max(1, Math.round((Date.now() - t0.current) / 60000));
    const by = new Map<string, { id: number | null; name: string; ok: number; bad: number }>();
    for (const x of log) {
      const k = x.mat ? String(x.mat) : "0";
      const e = by.get(k) ?? { id: x.mat, name: x.name || "Sem matéria", ok: 0, bad: 0 };
      if (x.r === 0) e.bad++; else e.ok++;
      by.set(k, e);
    }
    const rows = [...by.values()].sort((a, b) => b.ok - a.ok);
    const cnt = (r: number) => log.filter((x) => x.r === r).length;
    const worst = [...by.values()].filter((x) => x.id && x.bad > 0).sort((a, b) => b.bad - a.bad)[0];
    const more = global ? (left ?? 0) : 0;
    return (
      <div className="study-wrap">
        <div className="panel stack" style={{ gap: 16, padding: 24 }}>
          <div><p className="mono">SESSÃO TERMINADA</p><h1 style={{ marginTop: 6 }}>Muito bem</h1><p className="mu" style={{ marginTop: 6 }}>Você revisou {plural(done, "cartão", "cartões")} em {mins} min.</p></div>
          {rows.length > 0 && (
            <div className="stack" style={{ gap: 12 }}>
              <span className="mu" style={{ fontSize: 13 }}>Por matéria</span>
              {rows.map((x) => (
                <div key={x.name}>
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", fontSize: 13 }}><span>{x.name}</span><span className="mu">{plural(x.ok, "revisado", "revisados")} · {plural(x.bad, "erro", "erros")}</span></div>
                  <div className="progress" style={{ marginTop: 6 }}><i style={{ width: (x.ok / Math.max(1, done)) * 100 + "%" }} /></div>
                </div>
              ))}
            </div>
          )}
          <div className="row" style={{ gap: 8 }}>
            <span className="badge ok">{cnt(2)} bom</span><span className="badge ok">{cnt(3)} fácil</span><span className="badge wn">{cnt(1)} difícil</span><span className="badge" style={{ color: "var(--dg)" }}>{cnt(0)} errei</span>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            {more > 0
              ? <button className="btn block" onClick={load}>Continuar com {more > 50 ? "os próximos 50" : more === 1 ? "o 1 que resta" : `os ${more} que restam`}</button>
              : (global || deck === "en") && sentN > 0
                ? <button className="btn block" onClick={() => go("/ingles/revisar/hoje")}>Continuar com as frases do Inglês · {sentN}</button>
                : <button className="btn block" onClick={() => go(home)}>{deck ? "Voltar para Palavras" : "Voltar para Hoje"}</button>}
            {worst && <>
              <button className="btn2 block" onClick={() => go(`/materia/${worst.id}/questoes`)}>Praticar questões de {worst.name}</button>
              <p className="mu" style={{ fontSize: 12, lineHeight: 1.5 }}>Sugestão: foi a matéria em que você mais errou hoje ({plural(worst.bad, "erro", "erros")}). Abre as Questões dentro dela.</p>
            </>}
            {(more > 0 || ((global || deck === "en") && sentN > 0)) && <button className="lk" style={{ alignSelf: "center" }} onClick={() => go("/")}>Voltar para Hoje</button>}
          </div>
        </div>
      </div>
    );
  }

  const pct = total ? Math.round((done / total) * 100) : 0;
  const en = card.deck === "en";
  const later = global && stats && stats.due_now > total ? stats.due_now - total : 0;
  return (
    <div className="study-wrap">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        {embedded ? <span /> : <button className="btn2" style={{ minHeight: 40 }} onClick={() => go(home)}>Sair</button>}
        <span className="mono">{back.includes(card.id) ? "CARTÃO DE VOLTA" : `CARTÃO ${Math.min(done + 1, total)} DE ${total} · RESTAM ${Math.max(0, total - done - 1)}`}{waiting.length > 0 ? ` · ${waiting.length} ESPERANDO` : ""}</span>
      </div>
      <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: pct + "%" }} /></div>
      {later > 0 && <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>{stats!.due_now} cartões vencem hoje. Esta sessão tem {total}; os outros {later} ficam para depois, sem perder nada.</p>}

      <div className="panel card-face">
        {back.includes(card.id) && <span className="bk"><Ico d={REDO} s={13} />De volta · você errou há 10 min</span>}
        {card.mat_name && !embedded && !en && <span className="mchip"><Ico d={FOLDER} s={14} />{card.mat_name}</span>}
        <span className="mono">{(en ? "Inglês" : card.topic || card.source_title).toUpperCase()}</span>
        <div className="fq"><div className="rtx" dangerouslySetInnerHTML={{ __html: cardHtml(card, "f") }} />{fClip ? <ClipButton clip={fClip} /> : en && <SpeakEn text={card.front} />}</div>
        {fClip && <ClipLine clip={fClip} />}
        {card.media?.img_f && <CardImage key={"if" + card.id} src={card.media.img_f.url} />}
        {shown && (
          <>
            <hr style={{ border: 0, borderTop: "1px solid var(--bd)", width: "100%" }} />
            <div className="fq"><div className="rtx" style={{ color: "var(--act)" }} dangerouslySetInnerHTML={{ __html: cardHtml(card, "b") }} />{bClip && <ClipButton clip={bClip} />}</div>
            {bClip && <ClipLine clip={bClip} />}
            {card.media?.img_b && <CardImage key={"ib" + card.id} src={card.media.img_b.url} />}
            {en && card.topic && <p className="en-ex"><span>{card.topic}</span><SpeakEn text={card.topic} label="Ouvir a frase" /></p>}
          </>
        )}
      </div>

      {rErr && <p className="err" role="alert">{rErr}</p>}
      {!shown ? (
        <button className="btn block" onClick={() => setShown(true)}>Mostrar resposta</button>
      ) : (
        <>
          <div className="rate">
            {RATES.map((x) => (
              <button key={x.r} className={"r" + x.r} onClick={() => rate(x.r)}>
                {x.label}<small>{card.intervals[String(x.r)]}</small>
              </button>
            ))}
          </div>
          {!embedded && card.mat_id && (
            <div className="row" style={{ justifyContent: "space-between" }}>
              <button className={"lk" + (isOffline() ? " dimx" : "")} onClick={() => (isOffline() ? notify(TUTOR_NEEDS_NET) : go("/materia/" + card.mat_id))}><Ico d={IC.chat} s={16} />Tirar dúvida no Tutor</button>
              <span className="mu" style={{ fontSize: 12 }}>Abre o Tutor de {card.mat_name}. Sua sessão fica salva.</span>
            </div>
          )}
        </>
      )}
      <p className="mu" style={{ fontSize: 12, textAlign: "center" }}>Atalhos: espaço mostra a resposta, 1 a 4 avaliam{card.media?.aud_f || card.media?.aud_b ? ", R toca o áudio de novo" : ""}.</p>
    </div>
  );
}
