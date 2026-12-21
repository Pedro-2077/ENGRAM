import { useEffect, useState } from "react";
import { api, Materia, Source } from "../api";
import { go } from "../router";
import { CheckBox, Confirm, Dots, plural } from "../components";
import { forMany } from "../Selecao";

const kindOf = (s: Source) => (s.kind === "pesquisa" ? "PESQUISA NA WEB" : s.kind.toUpperCase());
const bits = (s: Source) => {
  const b: string[] = [];
  if (s.card_count) b.push(plural(s.card_count, "cartão", "cartões"));
  if (s.question_count) b.push(plural(s.question_count, "questão", "questões"));
  if (s.essay_count) b.push(plural(s.essay_count, "dissertativa", "dissertativas"));
  return b.length ? b.join(" · ") : "sem material ainda";
};

export function Organizar() {
  const [loose, setLoose] = useState<Source[] | null>(null);
  const [mats, setMats] = useState<Materia[]>([]);
  const [sel, setSel] = useState<number[]>([]);
  const [pick, setPick] = useState(false);
  const [dest, setDest] = useState<number | "nova" | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [del, setDel] = useState<Source | null>(null);
  const [dBusy, setDBusy] = useState(false);
  const [dErr, setDErr] = useState("");
  const [delMany, setDelMany] = useState(false);

  const load = () => Promise.all([api.looseSources(), api.materias()]).then(([s, m]) => { setLoose(s); setMats(m); setSel((x) => x.filter((i) => s.some((y) => y.id === i))); }).catch((e) => setLoadErr(e.message));
  useEffect(() => { load(); }, []);

  const toggle = (id: number) => setSel((x) => (x.includes(id) ? x.filter((i) => i !== id) : [...x, id]));
  const stale = (dest !== null && dest !== "nova" && ((mats.find((m) => m.id === dest)?.card_count ?? 0) > 0)) || false;

  async function move() {
    if (dest === null) return;
    setBusy(true); setErr("");
    try {
      const m = await api.moveSources(dest === "nova" ? { source_ids: sel, new_name: name.trim() } : { source_ids: sel, materia_id: dest });
      go("/materia/" + (m ? m.id : dest));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function doDel() {
    if (!del) return;
    setDBusy(true); setDErr("");
    try { await api.remove(del.id); setDel(null); await load(); } catch (e) { setDErr((e as Error).message); } finally { setDBusy(false); }
  }

  const canMove = dest !== null && (dest !== "nova" || name.trim().length >= 2) && sel.length > 0;

  return (
    <>
      <div>
        <button className="btn2" onClick={() => go("/materias")} style={{ minHeight: 40, marginBottom: 14 }}>Voltar</button>
        <p className="mono">SEM MATÉRIA</p>
        <h1 style={{ marginTop: 6 }}>Organizar fontes</h1>
        <p className="mu" style={{ marginTop: 8 }}>Estas fontes ainda não estão em nenhuma matéria. Marque as que quer juntar e escolha para onde vão. Nada é apagado ao mover.</p>
      </div>
      {loadErr && <p className="err" role="alert">{loadErr}</p>}
      {loose === null && !loadErr && <p className="mu">Carregando...</p>}
      {loose?.length === 0 && (
        <div className="panel stack" style={{ gap: 10 }}>
          <h2>Tudo organizado</h2>
          <p className="mu" style={{ lineHeight: 1.55 }}>Todas as suas fontes já estão em uma matéria.</p>
          <div><button className="btn" onClick={() => go("/materias")}>Ver minhas matérias</button></div>
        </div>
      )}
      {loose && loose.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
            <p className="mono">{plural(loose.length, "FONTE AVULSA", "FONTES AVULSAS")}</p>
            {loose.length > 1 && <button type="button" className="btn2" style={{ minHeight: 36 }} onClick={() => setSel(sel.length === loose.length ? [] : loose.map((x) => x.id))}>{sel.length === loose.length ? "Desmarcar todas" : "Marcar todas"}</button>}
          </div>
          {loose.map((s) => (
            <div key={s.id} className="panel row" style={{ flexWrap: "nowrap", gap: 12, padding: 14 }}>
              <CheckBox on={sel.includes(s.id)} label={`Selecionar ${s.title}`} onClick={() => toggle(s.id)} />
              <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => go("/fonte/" + s.id)}>
                <strong style={{ display: "block", overflowWrap: "anywhere" }}>{s.title}</strong>
                <span className="mu" style={{ fontSize: 12 }}>{kindOf(s)} · {bits(s)}</span>
              </div>
              <Dots label={"Mais ações de " + s.title} items={[{ label: "Apagar fonte...", sub: "Apaga também o que foi gerado nela", onClick: () => { setDErr(""); setDel(s); } }]} />
            </div>
          ))}
        </div>
      )}

      {sel.length > 0 && !pick && (
        <div className="stickybar">
          <span style={{ flex: 1, fontWeight: 600 }}>{plural(sel.length, "fonte marcada", "fontes marcadas")}</span>
          <button className="btn2" style={{ color: "var(--dg)" }} onClick={() => { setDErr(""); setDelMany(true); }}>Apagar</button>
          <button className="btn" onClick={() => setPick(true)}>Mover {plural(sel.length, "fonte", "fontes")} para uma matéria...</button>
        </div>
      )}

      {pick && (
        <div className="panel stack">
          <h2>Para onde vão {sel.length === 1 ? "a fonte" : `as ${sel.length} fontes`}?</h2>
          <div className="stack" style={{ gap: 8 }}>
            {mats.map((m) => (
              <button key={m.id} className={"opt" + (dest === m.id ? " sel" : "")} onClick={() => setDest(m.id)} disabled={busy}>
                <span><strong>{m.name}</strong><br /><span className="mu" style={{ fontSize: 12 }}>{plural(m.source_count, "fonte", "fontes")} · {plural(m.card_count, "cartão", "cartões")}</span></span>
              </button>
            ))}
            <button className={"opt" + (dest === "nova" ? " sel" : "")} onClick={() => setDest("nova")} disabled={busy}>
              <span><strong>Criar uma matéria nova com elas</strong></span>
            </button>
          </div>
          {dest === "nova" && (
            <label className="stack" style={{ gap: 6 }}>
              <span className="mono">NOME DA NOVA MATÉRIA</span>
              <input className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} disabled={busy} placeholder="Ex.: Sistemas Operacionais" autoFocus />
            </label>
          )}
          {stale && <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>Essa matéria já tem resumo ou questões. Com fontes novas, eles ficam marcados como desatualizados; nada é refeito sozinho.</p>}
          {busy && <p className="mu" role="status">Movendo...</p>}
          {err && <p className="err" role="alert">{err}</p>}
          <div className="row">
            <button className="btn" disabled={!canMove || busy} onClick={move}>{busy ? "Movendo..." : `Mover ${plural(sel.length, "fonte", "fontes")}`}</button>
            <button className="btn2" disabled={busy} onClick={() => { setPick(false); setDest(null); setErr(""); }}>Cancelar</button>
          </div>
        </div>
      )}

      {delMany && (
        <Confirm
          title={`Apagar ${plural(sel.length, "fonte", "fontes")}?`}
          body={<><p>Você perde {sel.length === 1 ? "a fonte" : "as fontes"} e tudo o que foi gerado {sel.length === 1 ? "nela" : "nelas"}: cartões, questões, dissertativas e o histórico.</p>{dErr && <p className="err" role="alert" style={{ marginTop: 8 }}>{dErr}</p>}</>}
          note="Não dá para desfazer."
          cta={"Apagar " + sel.length} busy={dBusy}
          onCancel={() => !dBusy && setDelMany(false)}
          onConfirm={async () => {
            setDBusy(true); setDErr("");
            const r = await forMany(sel, (x) => api.remove(x));
            await load();
            setDBusy(false);
            if (r.fail) setDErr(`${plural(r.ok.length, "fonte apagada", "fontes apagadas")}. ${r.fail} não deu para apagar.`); else setDelMany(false);
          }}
        />
      )}
      {del && (
        <Confirm
          title={`Apagar a fonte "${del.title}"?`}
          body={<><p>Você perde a fonte e tudo o que foi gerado nela: {plural(del.card_count, "cartão", "cartões")}{del.reviewed_count ? ` (${del.reviewed_count} já revisados)` : ""}, {plural(del.question_count, "questão", "questões")} e {plural(del.essay_count, "dissertativa", "dissertativas")}.</p>{dErr && <p className="err" role="alert" style={{ marginTop: 8 }}>{dErr}</p>}</>}
          note="Não dá para desfazer."
          cta="Apagar fonte" busy={dBusy}
          onCancel={() => setDel(null)} onConfirm={doDel}
        />
      )}
    </>
  );
}
