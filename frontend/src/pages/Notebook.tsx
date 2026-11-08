import { useEffect, useState } from "react";
import { Answer, api, NotebookItem } from "../api";
import { go } from "../router";
import { call } from "../en/cardsApi";

const L = ["A", "B", "C", "D"];

/** Caderno de erros. Com materiaId, mostra só os erros daquela matéria (dentro da matéria, sem o título grande). */
export function Notebook({ materiaId }: { materiaId?: number } = {}) {
  const [tab, setTab] = useState<"pending" | "done">("pending");
  const [topic, setTopic] = useState("Todos");
  const [items, setItems] = useState<NotebookItem[] | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [res, setRes] = useState<Answer | null>(null);
  const [err, setErr] = useState("");

  function load(t = tab) { setItems(null); (materiaId ? call<NotebookItem[]>(`/notebook?status=${t}&materia_id=${materiaId}`) : api.notebook(t)).then(setItems).catch((e) => setErr(e.message)); }
  useEffect(() => { load(tab); setTopic("Todos"); setSel(null); /* eslint-disable-next-line */ }, [tab]);
  useEffect(() => { setPicked(null); setRes(null); }, [sel]);

  if (err) return <p className="err" role="alert">{err}</p>;
  const topics = ["Todos", ...Array.from(new Set((items ?? []).map((i) => i.topic || "Geral")))];
  const shown = (items ?? []).filter((i) => topic === "Todos" || (i.topic || "Geral") === topic);
  const cur = shown.find((i) => i.id === sel) ?? shown[0];

  async function retry(n: number) {
    if (!cur || res) return;
    setPicked(n);
    try { setRes(await api.answer(cur.id, n, "caderno")); } catch (e) { setErr((e as Error).message); }
  }
  async function master(undo: boolean) {
    if (!cur) return;
    try { await api.master(cur.id, undo); setSel(null); load(); } catch (e) { setErr((e as Error).message); }
  }
  async function afterRight() { setSel(null); load(); }
  const cls = (n: number) => !res ? (picked === n ? "sel" : "") : n === res.correct_index ? "right" : n === picked ? "wrong" : "";

  return (
    <>
      {materiaId ? <p className="mu" style={{ margin: 0 }}>Questões que você errou nesta matéria. Acerte de novo para dominar.</p>
        : <div><p className="mono">CADERNO DE ERROS</p><h1 style={{ marginTop: 6 }}>O que você errou</h1><p className="mu" style={{ marginTop: 8 }}>Questões erradas em práticas e provas. Acerte de novo para dominar.</p></div>}
      <div className="tabs" style={{ maxWidth: 420 }}>
        <button className={tab === "pending" ? "on" : ""} onClick={() => setTab("pending")}>Para revisar</button>
        <button className={tab === "done" ? "on" : ""} onClick={() => setTab("done")}>Dominados</button>
      </div>
      {items === null ? <p className="mu">Carregando...</p> : items.length === 0 ? (
        <div className="panel stack"><p>{tab === "pending" ? "Nada para revisar. Bom trabalho." : "Nenhuma questão dominada ainda."}</p>{tab === "pending" && <div><button className="btn" onClick={() => go(materiaId ? "/materia/" + materiaId + "/questoes" : "/questoes")}>Praticar questões</button></div>}</div>
      ) : (
        <div className="split">
          <div className="l stack">
            <div className="row" style={{ gap: 8 }}>{topics.map((t) => <button key={t} className={"chip" + (t === topic ? " on" : "")} onClick={() => { setTopic(t); setSel(null); }}>{t}</button>)}</div>
            {shown.map((i) => (
              <button key={i.id} className="item-link" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4, borderColor: i.id === cur?.id ? "var(--ac)" : undefined }} onClick={() => setSel(i.id)}>
                <strong style={{ fontSize: 14, lineHeight: 1.3 }}>{i.stem}</strong>
                <span className="mu" style={{ fontSize: 12 }}>{i.topic || "Geral"} · {i.source_title}</span>
              </button>
            ))}
          </div>
          {cur && (
            <div className="r panel stack">
              <span className="mono" style={{ color: "var(--act)" }}>{(cur.topic || "Geral").toUpperCase()} · {cur.source_title.toUpperCase()}</span>
              <h2 style={{ fontSize: 20, lineHeight: 1.3 }}>{cur.stem}</h2>
              {!cur.mastered && cur.last_chosen >= 0 && <div className="sumblock"><span className="err">Você marcou: {L[cur.last_chosen]}) {cur.options[cur.last_chosen]}</span><br /><span className="ok">Certa: {L[cur.correct_index]}) {cur.options[cur.correct_index]}</span>{cur.explanation && <><br /><span className="mu">{cur.explanation}</span></>}</div>}
              {!cur.mastered ? (
                <>
                  <span className="mono">TENTE DE NOVO</span>
                  <div className="stack" style={{ gap: 8 }}>{cur.options.map((o, n) => <button key={n} className={"opt " + cls(n)} disabled={!!res} onClick={() => retry(n)}><span className="l">{L[n]}</span><span>{o}</span></button>)}</div>
                  {res && <p className={res.right ? "ok" : "err"} style={{ fontWeight: 600 }}>{res.right ? "Acertou. Esse erro foi dominado." : "Ainda não. Veja a certa e tente de novo depois."}</p>}
                </>
              ) : <div className="stack" style={{ gap: 8 }}>{cur.options.map((o, n) => <div key={n} className={"opt " + (n === cur.correct_index ? "right" : "")}><span className="l">{L[n]}</span><span>{o}</span></div>)}</div>}
              <div className="row">
                {res?.right && <button className="btn" onClick={afterRight}>Continuar</button>}
                {!cur.mastered && !res?.right && <button className="btn2" onClick={() => master(false)}>Marcar como dominado</button>}
                {cur.mastered && <button className="btn2" onClick={() => master(true)}>Voltar para revisar</button>}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
