import { useEffect, useState } from "react";
import { api, Essay, EssayResult } from "../api";
import { go } from "../router";

const fmt = (n: number) => n.toFixed(1).replace(".", ",");

export function Essays({ sourceId }: { sourceId?: number }) {
  const [list, setList] = useState<Essay[] | null>(null);
  const [i, setI] = useState(0);
  const [text, setText] = useState("");
  const [res, setRes] = useState<EssayResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cardMade, setCardMade] = useState(false);

  useEffect(() => { api.essays(sourceId).then(setList).catch((e) => setErr(e.message)); }, [sourceId]);

  if (err && !list) return <p className="err" role="alert">{err}</p>;
  if (!list) return <p className="mu">Carregando...</p>;
  if (list.length === 0) {
    return (
      <div className="panel stack">
        <h2>Ainda não há dissertativas</h2>
        <p className="mu">Abra uma Fonte e toque em "Gerar dissertativas". A IA cria perguntas abertas e corrige sua resposta só com o que está no texto.</p>
        <div><button className="btn" onClick={() => go("/materias")}>Ir para Matérias</button></div>
      </div>
    );
  }

  const e = list[Math.min(i, list.length - 1)];

  async function grade() {
    setBusy(true);
    setErr("");
    try {
      setRes(await api.gradeEssay(e.id, text));
      setCardMade(false);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function makeCard() {
    if (!res) return;
    try {
      await api.essayFlashcard(res.attempt_id);
      setCardMade(true);
    } catch (x) {
      setErr((x as Error).message);
    }
  }

  function next() {
    setRes(null);
    setText("");
    setErr("");
    setI((i + 1) % list!.length);
  }

  const pct = res ? res.score / res.points : 0;
  const color = pct >= 0.8 ? "var(--ok)" : pct >= 0.5 ? "var(--wn)" : "var(--dg)";

  return (
    <>
      <div>
        <p className="mono">DISSERTATIVA {Math.min(i, list.length - 1) + 1} DE {list.length}{e.topic ? " · " + e.topic.toUpperCase() : ""}</p>
        <h1 style={{ marginTop: 6 }}>{e.prompt}</h1>
        <p className="mu" style={{ marginTop: 8 }}>Vale {fmt(e.points)} pontos. Responda com suas palavras.{e.best != null ? ` Sua melhor nota aqui: ${fmt(e.best)}.` : ""}</p>
      </div>

      <div className="panel stack">
        <label className="mono" htmlFor="resp">SUA RESPOSTA</label>
        <textarea id="resp" className="field" value={text} disabled={!!res} onChange={(ev) => setText(ev.target.value)} placeholder="Escreva aqui..." />
        {!res && (
          <div className="row">
            <button className="btn" disabled={busy || text.trim().length < 10} onClick={grade}>{busy ? "Corrigindo..." : "Corrigir"}</button>
            {list.length > 1 && <button className="btn2" disabled={busy} onClick={next}>Pular</button>}
          </div>
        )}
      </div>
      {err && <p className="err" role="alert">{err}</p>}

      {res && (
        <div className="stack">
          <div className="panel stack">
            <div className="row" style={{ gap: 18 }}>
              <p className="big" style={{ color }}>{fmt(res.score)}<span className="mu" style={{ fontSize: 18 }}> /{fmt(res.points)}</span></p>
              <div style={{ flex: 1, minWidth: 200 }}>
                <h2>{res.headline}</h2>
                <p className="mu" style={{ marginTop: 4 }}>{res.comment}</p>
              </div>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              {res.criteria.map((c, k) => (
                <div key={k} className="sumblock">
                  <strong style={{ color: c.ok ? "var(--ok)" : "var(--dg)" }}>{c.ok ? "✓ " : "✗ "}</strong>{c.t}
                  {c.note && <><br /><span className="mu">{c.note}</span></>}
                </div>
              ))}
            </div>
            {res.outside.length > 0 && (
              <div className="sumblock"><span className="mono" style={{ color: "var(--wn)" }}>FORA DA SUA FONTE</span><br />{res.outside.join(" · ")}</div>
            )}
          </div>

          <div className="panel stack" style={{ gap: 8 }}>
            <p className="mono">RESPOSTA-MODELO (SÓ COM O QUE ESTÁ NA FONTE)</p>
            <p style={{ lineHeight: 1.6 }}>{res.model_answer}</p>
          </div>

          <div className="row">
            {(res.can_flashcard || cardMade) && (
              <button className="btn2" disabled={cardMade} onClick={makeCard}>{cardMade ? "Flashcard criado" : "Criar flashcard do ponto que faltou"}</button>
            )}
            <button className="btn2" onClick={() => { setRes(null); setErr(""); }}>Tentar de novo</button>
            {list.length > 1 && <button className="btn" onClick={next}>Próxima</button>}
          </div>
        </div>
      )}
    </>
  );
}
