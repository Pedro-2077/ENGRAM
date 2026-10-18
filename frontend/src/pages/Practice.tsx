import { useEffect, useState } from "react";
import { Answer, api, Question } from "../api";
import { go } from "../router";

const L = ["A", "B", "C", "D"];

export function Practice({ sourceId }: { sourceId?: number }) {
  const [qs, setQs] = useState<Question[] | null>(null);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [res, setRes] = useState<Answer | null>(null);
  const [hits, setHits] = useState(0);
  const [err, setErr] = useState("");

  useEffect(() => { api.practice(10, sourceId).then(setQs).catch((e) => setErr(e.message)); }, [sourceId]);

  if (err) return <p className="err" role="alert">{err}</p>;
  if (!qs) return <p className="mu">Carregando...</p>;
  if (qs.length === 0) {
    return (
      <div className="panel stack">
        <h2>Ainda não há questões</h2>
        <p className="mu">Abra uma Fonte e toque em "Gerar questões". A IA cria perguntas de múltipla escolha só com o que está no texto.</p>
        <div><button className="btn" onClick={() => go("/materias")}>Ir para Matérias</button></div>
      </div>
    );
  }
  if (i >= qs.length) {
    return (
      <div className="study-wrap">
        <div className="panel stack" style={{ textAlign: "center", alignItems: "center", padding: 32 }}>
          <p className="mono">QUESTÕES</p>
          <h1>{hits} de {qs.length}</h1>
          <p className="mu">Os erros foram para o Caderno de erros.</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn" onClick={() => go("/caderno")}>Ver caderno de erros</button>
            <button className="btn2" onClick={() => { setI(0); setHits(0); setPicked(null); setRes(null); api.practice(10, sourceId).then(setQs); }}>Mais 10 questões</button>
          </div>
        </div>
      </div>
    );
  }

  const q = qs[i];
  async function pick(n: number) {
    if (res) return;
    setPicked(n);
    try {
      const r = await api.answer(q.id, n);
      setRes(r);
      if (r.right) setHits((h) => h + 1);
    } catch (e) { setErr((e as Error).message); }
  }
  const cls = (n: number) => !res ? (picked === n ? "sel" : "") : n === res.correct_index ? "right" : n === picked ? "wrong" : "";

  return (
    <div className="study-wrap">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <p className="mono">QUESTÃO {i + 1} DE {qs.length}{q.topic ? " · " + q.topic.toUpperCase() : ""}</p>
        <span className="mono">{hits} CERTAS</span>
      </div>
      <div className="progress"><i style={{ width: (i / qs.length) * 100 + "%" }} /></div>
      <div className="panel stack">
        <h2 style={{ fontSize: 20, lineHeight: 1.3 }}>{q.stem}</h2>
        <div className="stack" style={{ gap: 8 }}>
          {q.options.map((o, n) => (
            <button key={n} className={"opt " + cls(n)} disabled={!!res} onClick={() => pick(n)}><span className="l">{L[n]}</span><span>{o}</span></button>
          ))}
        </div>
        {res && (
          <div className="sumblock">
            <strong className={res.right ? "ok" : "err"}>{res.right ? "Acertou." : `Errou. A certa é a ${L[res.correct_index]}.`}</strong>
            {res.explanation && <><br />{res.explanation}</>}
            {!res.right && <><br /><span className="mu">Esta questão foi para o Caderno de erros.</span></>}
          </div>
        )}
      </div>
      {res && <button className="btn block" onClick={() => { setI(i + 1); setPicked(null); setRes(null); }}>{i + 1 === qs.length ? "Ver resultado" : "Próxima"}</button>}
    </div>
  );
}
