import { useEffect, useRef, useState } from "react";
import { api, ExamResult, Question, Source } from "../api";
import { go } from "../router";

const L = ["A", "B", "C", "D"];
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function Exam() {
  const [step, setStep] = useState<"cfg" | "run" | "res">("cfg");
  const [sources, setSources] = useState<Source[]>([]);
  const [src, setSrc] = useState(0);
  const [n, setN] = useState(10);
  const [qs, setQs] = useState<Question[]>([]);
  const [ans, setAns] = useState<Record<number, number>>({});
  const [marks, setMarks] = useState<Record<number, boolean>>({});
  const [cur, setCur] = useState(0);
  const [secs, setSecs] = useState(0);
  const [result, setResult] = useState<ExamResult | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const timer = useRef<number>();

  useEffect(() => { api.sources().then((l) => setSources(l.filter((s) => s.question_count > 0))).catch((e) => setErr(e.message)); }, []);
  useEffect(() => () => window.clearInterval(timer.current), []);

  async function start() {
    setErr(""); setBusy(true);
    try {
      const q = await api.examNew(n, src || undefined);
      setQs(q); setAns({}); setMarks({}); setCur(0); setSecs(0); setStep("run");
      window.clearInterval(timer.current);
      timer.current = window.setInterval(() => setSecs((s) => s + 1), 1000);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  async function finish() {
    const blank = qs.length - Object.keys(ans).length;
    if (blank > 0 && !window.confirm(`${blank} sem resposta. Finalizar mesmo assim?`)) return;
    window.clearInterval(timer.current);
    setBusy(true);
    try {
      setResult(await api.examSubmit(qs.map((q) => ({ question_id: q.id, choice: ans[q.id] ?? -1 }))));
      setStep("res");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (step === "cfg") {
    return (
      <>
        <div><p className="mono">MODO PROVA</p><h1 style={{ marginTop: 6 }}>Simulado</h1><p className="mu" style={{ marginTop: 8 }}>Sem dicas durante a prova. No fim você vê a nota, os assuntos fracos e cada erro explicado.</p></div>
        {sources.length === 0 ? (
          <div className="panel stack"><p className="mu">Ainda não há questões. Abra uma Fonte e gere as questões dela.</p><div><button className="btn" onClick={() => go("/materias")}>Ir para Matérias</button></div></div>
        ) : (
          <div className="panel stack">
            <label className="stack" style={{ gap: 6 }}>
              <span className="mono">FONTE</span>
              <select className="sel-field" value={src} onChange={(e) => setSrc(Number(e.target.value))}>
                <option value={0}>Todas as Fontes</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.question_count})</option>)}
              </select>
            </label>
            <div className="stack" style={{ gap: 6 }}>
              <span className="mono">QUANTAS QUESTÕES</span>
              <div className="row">{[5, 10, 20].map((x) => <button key={x} className={"chip" + (n === x ? " on" : "")} onClick={() => setN(x)}>{x}</button>)}</div>
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <div><button className="btn" disabled={busy} onClick={start}>Começar a prova</button></div>
          </div>
        )}
      </>
    );
  }

  if (step === "run") {
    const q = qs[cur];
    const last = cur === qs.length - 1;
    return (
      <div className="split">
        <div className="r stack">
          <div className="panel stack">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="mono" style={{ color: "var(--act)" }}>QUESTÃO {cur + 1} DE {qs.length}</span>
              <span className="mono">{q.topic.toUpperCase()}</span>
            </div>
            <h2 style={{ fontSize: 22, lineHeight: 1.3 }}>{q.stem}</h2>
            <div className="stack" style={{ gap: 8 }}>
              {q.options.map((o, k) => (
                <button key={k} className={"opt" + (ans[q.id] === k ? " sel" : "")} onClick={() => setAns({ ...ans, [q.id]: k })}><span className="l">{L[k]}</span><span>{o}</span></button>
              ))}
            </div>
          </div>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <button className="btn2" onClick={() => setMarks({ ...marks, [q.id]: !marks[q.id] })}>{marks[q.id] ? "Tirar a marca" : "Marcar para revisar"}</button>
            <div className="row">
              {cur > 0 && <button className="btn2" onClick={() => setCur(cur - 1)}>Anterior</button>}
              {!last && <button className="btn" onClick={() => setCur(cur + 1)}>Próxima</button>}
              {last && <button className="btn" disabled={busy} onClick={finish}>Finalizar prova</button>}
            </div>
          </div>
          {err && <p className="err" role="alert">{err}</p>}
        </div>
        <div className="l stack">
          <div className="panel"><p className="mono">TEMPO DECORRIDO</p><p className="big" style={{ marginTop: 8, color: "var(--act)", fontFamily: "var(--fm)" }}>{fmt(secs)}</p><p className="mu" style={{ fontSize: 13, marginTop: 6 }}>{Object.keys(ans).length} de {qs.length} respondidas</p></div>
          <div className="panel">
            <p className="mono">QUESTÕES</p>
            <div className="row" style={{ marginTop: 10, gap: 8 }}>
              {qs.map((x, k) => <button key={x.id} aria-label={"Questão " + (k + 1)} className={"numbtn" + (k === cur ? " cur" : ans[x.id] != null ? " done" : "") + (marks[x.id] ? " mark" : "")} onClick={() => setCur(k)}>{k + 1}</button>)}
            </div>
            <p className="mu" style={{ fontSize: 12, marginTop: 10 }}>Borda tracejada: marcada para revisar.</p>
          </div>
          <button className="btn2" onClick={() => { if (window.confirm("Sair da prova? Suas respostas serão perdidas.")) { window.clearInterval(timer.current); setStep("cfg"); } }}>Sair da prova</button>
        </div>
      </div>
    );
  }

  const r = result!;
  const dash = 351.9 * (1 - r.pct / 100);
  const wrong = r.items.filter((i) => !i.right);
  return (
    <div className="split">
      <div className="l stack">
        <div className="panel stack">
          <p className="mono">SUA NOTA</p>
          <div className="row" style={{ gap: 20 }}>
            <div className="ring">
              <svg width="120" height="120" viewBox="0 0 132 132" aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
                <circle cx="66" cy="66" r="56" fill="none" stroke="var(--s2)" strokeWidth="12" />
                <circle cx="66" cy="66" r="56" fill="none" stroke="var(--ok)" strokeWidth="12" strokeLinecap="round" strokeDasharray="351.9" strokeDashoffset={dash} />
              </svg>
              <div>{r.pct}%</div>
            </div>
            <div><h2>{r.correct} de {r.total} certas</h2><p className="mu" style={{ marginTop: 4 }}>{r.pct >= 80 ? "Muito bem" : r.pct >= 60 ? "Bom, dá para melhorar" : "Vale revisar antes da prova"}</p><p className="mono" style={{ marginTop: 6 }}>TEMPO {fmt(secs)}</p></div>
          </div>
          <p className="mono" style={{ marginTop: 6 }}>POR ASSUNTO</p>
          {r.by_topic.map((t) => {
            const p = Math.round((100 * t.ok) / t.n);
            return <div key={t.topic}><div className="row" style={{ justifyContent: "space-between", fontSize: 14 }}><span>{t.topic}</span><span className="mu">{t.ok} de {t.n}</span></div><div className="bar" style={{ marginTop: 4 }}><i style={{ width: p + "%", background: p >= 60 ? "var(--ok)" : "var(--wn)" }} /></div></div>;
          })}
        </div>
        <button className="btn2" onClick={() => { setStep("cfg"); setResult(null); }}>Fazer outra prova</button>
      </div>
      <div className="r stack">
        <p className="mono">ONDE VOCÊ ERROU</p>
        {wrong.length === 0 && <div className="panel">Nenhum erro. Quando errar, as questões aparecem aqui e no Caderno de erros.</div>}
        {wrong.map((w) => (
          <div key={w.question_id} className="panel stack" style={{ gap: 8 }}>
            <span className="mono" style={{ color: "var(--dg)" }}>{w.topic.toUpperCase()}</span>
            <strong style={{ lineHeight: 1.35 }}>{w.stem}</strong>
            <p className="err" style={{ fontSize: 14 }}>Você: {w.chosen < 0 ? "Sem resposta" : `${L[w.chosen]}) ${w.options[w.chosen]}`}</p>
            <p className="ok" style={{ fontSize: 14 }}>Certa: {L[w.correct_index]}) {w.options[w.correct_index]}</p>
            {w.explanation && <p className="mu" style={{ fontSize: 13 }}>{w.explanation}</p>}
          </div>
        ))}
        {wrong.length > 0 && <div><button className="btn" onClick={() => go("/caderno")}>Ver no caderno de erros</button></div>}
      </div>
    </div>
  );
}
