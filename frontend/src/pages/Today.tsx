import { useEffect, useState } from "react";
import { api, Materia, Stats } from "../api";
import { go } from "../router";
import { plural } from "../components";

export function Today() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [mats, setMats] = useState<Materia[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    Promise.all([api.stats(), api.materias()])
      .then(([s, m]) => { setStats(s); setMats(m); })
      .catch((e) => setErr(e.message));
  }, []);

  if (err) return <p className="err" role="alert">{err}</p>;
  if (!stats) return <p className="mu">Carregando...</p>;

  const empty = stats.sources === 0;
  return (
    <>
      <div>
        <p className="mono">HOJE</p>
        <h1 style={{ marginTop: 6 }}>{empty ? "Bem-vindo ao Engram" : stats.due_now > 0 ? `${stats.due_now} para revisar` : "Tudo em dia"}</h1>
        <p className="mu" style={{ marginTop: 8 }}>
          {empty ? "Comece enviando uma Fonte: um PDF, um slide em texto ou um resumo seu." : stats.due_now > 0 ? "Revise agora para fixar na memória." : "Nenhum cartão vence agora. Volte mais tarde ou adicione uma Fonte."}
        </p>
      </div>

      {empty ? (
        <div className="panel stack">
          <h2>Sua primeira Fonte</h2>
          <p className="mu">O Engram lê o texto, monta o resumo por assunto e cria flashcards com revisão espaçada.</p>
          <div><button className="btn" onClick={() => go("/materias")}>Adicionar Fonte</button></div>
        </div>
      ) : (
        <>
          <div className="grid3">
            <div className="panel"><p className="mono">PARA REVISAR AGORA</p><p className="big" style={{ marginTop: 10, color: "var(--act)" }}>{stats.due_now}</p></div>
            <div className="panel"><p className="mono">REVISADOS HOJE</p><p className="big" style={{ marginTop: 10 }}>{stats.reviewed_today}</p></div>
            <div className="panel"><p className="mono">CARTÕES NO TOTAL</p><p className="big" style={{ marginTop: 10 }}>{stats.total_cards}</p></div>
          </div>
          <div className="row">
            {stats.due_now > 0 && <button className="btn" onClick={() => go("/estudar")}>Estudar agora</button>}
            {stats.notebook_pending > 0 && <button className="btn2" onClick={() => go("/caderno")}>Caderno de erros ({stats.notebook_pending})</button>}
          </div>
          <div className="stack">
            <div>
              <p className="mono">SUAS MATÉRIAS</p>
              <p className="mu" style={{ fontSize: 13, marginTop: 4 }}>Toque numa matéria para abrir o Tutor e o Estúdio. &ldquo;Revisar&rdquo; vai direto aos cartões que vencem.</p>
            </div>
            {mats.length === 0 && (
              <div className="panel stack" style={{ gap: 10 }}>
                <p className="mu" style={{ lineHeight: 1.55 }}>Você ainda não tem matérias. Crie uma e organize suas fontes nela para usar o Tutor, o resumo, os cartões e a prova.</p>
                <div><button className="btn" onClick={() => go("/materias")}>Ir para Matérias</button></div>
              </div>
            )}
            {mats.map((m) => (
              <div key={m.id} className="item-link" role="link" tabIndex={0} onClick={() => go("/materia/" + m.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go("/materia/" + m.id); } }}>
                <span style={{ minWidth: 0, flex: 1 }}><strong>{m.name}</strong><br /><span className="mu" style={{ fontSize: 13 }}>{plural(m.source_count, "fonte", "fontes")} · {plural(m.card_count, "cartão", "cartões")}</span></span>
                <span style={{ display: "flex", alignItems: "center", gap: 10, flex: "0 0 auto", whiteSpace: "nowrap" }}>
                  {m.due_count > 0
                    ? <button className="btn2" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }} onClick={(e) => { e.stopPropagation(); go("/materia/" + m.id + "/cartoes"); }}>Revisar {m.due_count}</button>
                    : m.card_count > 0 ? <span className="badge ok">em dia</span> : null}
                  <span className="mu" aria-hidden="true" style={{ fontSize: 20, lineHeight: 1 }}>›</span>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
