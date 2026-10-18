import { useCallback, useEffect, useRef, useState } from "react";
import { api, Card, Stats } from "../api";
import { go } from "../router";
import { Ico, IC, plural } from "../components";

const RATES = [
  { r: 0, label: "Errei" },
  { r: 1, label: "Difícil" },
  { r: 2, label: "Bom" },
  { r: 3, label: "Fácil" },
];
const FOLDER = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z";
type Log = { mat: number | null; name: string; r: number };

export function Study({ sourceId, materiaId, embedded, onExit }: { sourceId?: number; materiaId?: number; embedded?: boolean; onExit?: () => void }) {
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [total, setTotal] = useState(0);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [log, setLog] = useState<Log[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [rErr, setRErr] = useState("");
  const t0 = useRef(Date.now());
  const global = !sourceId && !materiaId;

  const load = useCallback(() => {
    setErr(""); setQueue(null);
    Promise.all([api.due(sourceId, materiaId), global ? api.stats() : Promise.resolve(null)])
      .then(([q, s]) => { setQueue(q); setTotal(q.length); setStats(s); setDone(0); setLog([]); setShown(false); setLeft(null); t0.current = Date.now(); })
      .catch(() => setErr("Não deu para carregar seus cartões"));
  }, [sourceId, materiaId, global]);
  useEffect(() => { load(); }, [load]);

  const card = queue && queue[0];

  // ao terminar a sessão, vê quantos ainda vencem (a sessão tem no máximo 50)
  const finished = !!queue && !card && total > 0;
  useEffect(() => { if (finished && global) api.stats().then((s) => setLeft(s.due_now)).catch(() => setLeft(0)); }, [finished, global]);

  const rate = useCallback(async (r: number) => {
    if (!card) return;
    setRErr("");
    try {
      const res = await api.review(card.id, r);
      setLog((l) => [...l, { mat: card.mat_id ?? null, name: card.mat_name ?? "", r }]);
      setQueue((q) => {
        if (!q) return q;
        const rest = q.slice(1);
        // "Errei" volta para o fim da fila desta sessão
        return r === 0 ? [...rest, { ...q[0], ...res, mat_id: q[0].mat_id, mat_name: q[0].mat_name }] : rest;
      });
      if (r !== 0) setDone((d) => d + 1);
      setShown(false);
    } catch { setRErr("Não deu para salvar essa avaliação. Seu progresso anterior continua salvo. Tente de novo."); }
  }, [card]);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!card) return;
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if (!shown && (e.key === " " || e.key === "Enter")) { e.preventDefault(); setShown(true); }
      else if (shown && ["1", "2", "3", "4"].includes(e.key)) rate(Number(e.key) - 1);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [card, shown, rate]);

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

  if (!card) {
    if (total === 0) {
      return (
        <div className="study-wrap">
          <div className="panel stack" style={{ textAlign: "center", alignItems: "center", padding: 32 }}>
            <p className="mono">SESSÃO TERMINADA</p>
            <h1>Nada para revisar</h1>
            <p className="mu">Nenhum cartão vence agora.</p>
            {embedded ? <button className="btn" onClick={onExit}>Voltar para o Tutor</button> : <button className="btn" onClick={() => go("/")}>Voltar para Hoje</button>}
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
              : <button className="btn block" onClick={() => go("/")}>Voltar para Hoje</button>}
            {worst && <>
              <button className="btn2 block" onClick={() => go(`/materia/${worst.id}/questoes`)}>Praticar questões de {worst.name}</button>
              <p className="mu" style={{ fontSize: 12, lineHeight: 1.5 }}>Sugestão: foi a matéria em que você mais errou hoje ({plural(worst.bad, "erro", "erros")}). Abre as Questões dentro dela.</p>
            </>}
            {more > 0 && <button className="lk" style={{ alignSelf: "center" }} onClick={() => go("/")}>Voltar para Hoje</button>}
          </div>
        </div>
      </div>
    );
  }

  const pct = total ? Math.round((done / total) * 100) : 0;
  const later = global && stats && stats.due_now > total ? stats.due_now - total : 0;
  return (
    <div className="study-wrap">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        {embedded ? <span /> : <button className="btn2" style={{ minHeight: 40 }} onClick={() => go(sourceId ? "/fonte/" + sourceId : materiaId ? "/materia/" + materiaId : "/")}>Sair</button>}
        <span className="mono">CARTÃO {Math.min(done + 1, total)} DE {total} · RESTAM {Math.max(0, total - done - 1)}</span>
      </div>
      <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: pct + "%" }} /></div>
      {later > 0 && <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>{stats!.due_now} cartões vencem hoje. Esta sessão tem {total}; os outros {later} ficam para depois, sem perder nada.</p>}

      <div className="panel card-face">
        {card.mat_name && !embedded && <span className="mchip"><Ico d={FOLDER} s={14} />{card.mat_name}</span>}
        <span className="mono">{(card.topic || card.source_title).toUpperCase()}</span>
        <div>{card.front}</div>
        {shown && (
          <>
            <hr style={{ border: 0, borderTop: "1px solid var(--bd)", width: "100%" }} />
            <div style={{ color: "var(--act)" }}>{card.back}</div>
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
              <button className="lk" onClick={() => go("/materia/" + card.mat_id)}><Ico d={IC.chat} s={16} />Tirar dúvida no Tutor</button>
              <span className="mu" style={{ fontSize: 12 }}>Abre o Tutor de {card.mat_name}. Sua sessão fica salva.</span>
            </div>
          )}
        </>
      )}
      <p className="mu" style={{ fontSize: 12, textAlign: "center" }}>Atalhos: espaço mostra a resposta, 1 a 4 avaliam.</p>
    </div>
  );
}
