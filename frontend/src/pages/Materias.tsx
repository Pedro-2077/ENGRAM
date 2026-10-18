import { useEffect, useState } from "react";
import { api, Materia, MateriaLose, Source } from "../api";
import { go } from "../router";
import { Confirm, Cover, Dots, plural } from "../components";
import { MateriaForm } from "../MateriaForm";

/** O que se perde ao apagar uma matéria (as fontes nunca são apagadas). */
export function loseText(l: MateriaLose): string {
  const bits: string[] = [];
  if (l.summary) bits.push("o resumo");
  if (l.cards) bits.push(plural(l.cards, "cartão", "cartões") + " (com o progresso de revisão)");
  if (l.questions) bits.push(plural(l.questions, "questão", "questões") + " e o histórico delas");
  if (l.essays) bits.push(plural(l.essays, "dissertativa", "dissertativas"));
  if (l.tutor_msgs) bits.push("o histórico do Tutor (" + plural(l.tutor_msgs, "pergunta", "perguntas") + ")");
  const src = l.sources === 0 ? "A matéria não tem fontes." : `${l.sources === 1 ? "A fonte não é apagada: ela volta" : `As ${l.sources} fontes não são apagadas: elas voltam`} para "Sem matéria", com seus cartões e questões.`;
  return src + " " + (bits.length ? `Você perde o que foi gerado para a matéria toda: ${bits.join(", ")}.` : "Nada foi gerado para a matéria toda ainda, então nada mais se perde.");
}

export function Materias() {
  const [list, setList] = useState<Materia[] | null>(null);
  const [loose, setLoose] = useState<Source[]>([]);
  const [err, setErr] = useState("");
  const [form, setForm] = useState<null | "novo" | Materia>(null);
  const [del, setDel] = useState<null | { m: Materia; lose: MateriaLose }>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [delErr, setDelErr] = useState("");

  const load = () => Promise.all([api.materias(), api.looseSources()]).then(([m, s]) => { setList(m); setLoose(s); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  async function askDelete(m: Materia) {
    setDelErr("");
    try { setDel({ m, lose: (await api.materia(m.id)).lose }); } catch (e) { setErr((e as Error).message); }
  }
  async function doDelete() {
    if (!del) return;
    setDelBusy(true);
    try { await api.deleteMateria(del.m.id); setDel(null); await load(); } catch (e) { setDelErr((e as Error).message); } finally { setDelBusy(false); }
  }

  const meta = (m: Materia) => [plural(m.source_count, "fonte", "fontes"), plural(m.card_count, "cartão", "cartões"), plural(m.question_count, "questão", "questões")].join(" · ");

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <p className="mono">MATÉRIAS</p>
          <h1 style={{ marginTop: 6 }}>Suas Matérias</h1>
          <p className="mu" style={{ marginTop: 8 }}>Cada matéria junta várias fontes para você estudar tudo de uma vez: Tutor, resumo, cartões, questões e prova.</p>
        </div>
        {!form && <button className="btn" onClick={() => setForm("novo")}>Nova matéria</button>}
      </div>

      {form && (
        <MateriaForm
          edit={form === "novo" ? undefined : form}
          onCancel={() => setForm(null)}
          onDone={async (m) => { const wasNew = form === "novo"; setForm(null); if (wasNew) go("/materia/" + m.id); else await load(); }}
        />
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {list === null && !err && <p className="mu">Carregando...</p>}

      {list?.length === 0 && !form && (
        <div className="panel stack" style={{ gap: 10 }}>
          <h2>Nenhuma matéria ainda</h2>
          <p className="mu" style={{ lineHeight: 1.55 }}>Crie uma matéria, como "Sistemas Operacionais", e coloque nela os slides, PDFs, textos e pesquisas. Depois você escolhe quais fontes usar em cada estudo.</p>
          <div><button className="btn" onClick={() => setForm("novo")}>Criar a primeira matéria</button></div>
        </div>
      )}

      {list && list.length > 0 && (
        <>
          <p className="mono">{list.length} {list.length === 1 ? "MATÉRIA" : "MATÉRIAS"}</p>
          <div className="grid3 wide">
            {list.map((m) => (
              <div key={m.id} className="panel" style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column", cursor: "pointer" }} onClick={() => go("/materia/" + m.id)}>
                <div style={{ position: "relative", height: 120, flex: "0 0 auto" }}><Cover m={m} name={m.name} /></div>
                <div className="stack" style={{ padding: 16, gap: 8, flex: 1, justifyContent: "space-between" }}>
                  <div className="stack" style={{ gap: 6 }}>
                    <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8 }}>
                      <h2 style={{ lineHeight: 1.3 }}>{m.name}</h2>
                      <Dots label={"Mais ações de " + m.name} items={[
                        { label: "Editar nome, descrição e capa", onClick: () => { setForm(m); window.scrollTo({ top: 0, behavior: "smooth" }); } },
                        { label: "Apagar matéria...", sub: "As fontes voltam para \"Sem matéria\"", onClick: () => askDelete(m) },
                      ]} />
                    </div>
                    {m.description && <p style={{ fontSize: 14, lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{m.description}</p>}
                    <p className="mu" style={{ fontSize: 12 }}>{meta(m)}</p>
                  </div>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    {m.due_count > 0 ? <span className="badge wn">{m.due_count} {m.due_count === 1 ? "vence" : "vencem"}</span> : m.card_count > 0 ? <span className="badge ok">em dia</span> : <span className="badge">sem cartões</span>}
                    <span style={{ fontSize: 13, fontWeight: 600, color: "var(--act)" }}>Abrir ›</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {list && loose.length > 0 && (
        <button className="item-link" onClick={() => go("/organizar")}>
          <span>
            <strong>Sem matéria</strong><br />
            <span className="mu" style={{ fontSize: 12 }}>{plural(loose.length, "fonte avulsa", "fontes avulsas")}: {loose.slice(0, 2).map((s) => `"${s.title}"`).join(" e ")}{loose.length > 2 ? " e mais" : ""}. Abra para colocá-las em uma matéria.</span>
          </span>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--act)", flex: "0 0 auto" }}>Organizar ›</span>
        </button>
      )}

      {del && (
        <Confirm
          title={`Apagar a matéria "${del.m.name}"?`}
          body={<><p>{loseText(del.lose)}</p>{delErr && <p className="err" role="alert" style={{ marginTop: 8 }}>{delErr}</p>}</>}
          note="Não dá para desfazer."
          cta="Apagar matéria" busy={delBusy}
          onCancel={() => setDel(null)} onConfirm={doDelete}
        />
      )}
    </>
  );
}
