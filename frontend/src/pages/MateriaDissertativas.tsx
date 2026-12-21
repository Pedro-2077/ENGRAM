import { useCallback, useEffect, useRef, useState } from "react";
import { AiUsed, api, EssayFull, MateriaDetail } from "../api";
import { Fail, toFail } from "../aiError";
import { Busy, Confirm, Dots, FailBox, Ico, IC, Selo, StaleBanner, plural, selectedIds } from "../components";
import { Choose, Qty, QtyPicker, qtyCount } from "./ManageKit";
import { EssayBox } from "./MateriaTreino";
import { Ck, forMany, SelAct, SelBar, SelBtn, selRow, useSel } from "../Selecao";

type Filter = "todas" | "ia" | "minhas";
const fmt = (n: number) => n.toFixed(1).replace(".", ",").replace(",0", "");

function status(e: EssayFull): { t: string; cls: string } {
  const v = `Vale ${fmt(e.points)} ${e.points === 1 ? "pt" : "pts"}`;
  if (e.attempts === 0 || e.best === null) return { t: v + " · Nunca respondida", cls: "" };
  const pct = e.best / e.points;
  return { t: `${v} · Melhor nota ${fmt(e.best)} de ${fmt(e.points)}`, cls: pct >= 0.7 ? "ok" : pct < 0.5 ? "err" : "" };
}

/** Dissertativas da matéria: praticar (tela principal) e gerenciar (ver todas, criar, editar, apagar, gerar com IA). */
export function DissertativasTool({ m }: { m: MateriaDetail }) {
  const id = m.id;
  const [view, setView] = useState<"prat" | "all">("prat");
  const [all, setAll] = useState<EssayFull[] | null>(null);
  const [lErr, setLErr] = useState("");
  const [rev, setRev] = useState(0);
  const [info, setInfo] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("todas");
  const [choose, setChoose] = useState(false);
  const [editor, setEditor] = useState<{ e: EssayFull | null } | null>(null);
  const [del, setDel] = useState<EssayFull | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [selo, setSelo] = useState<AiUsed | null>(null);
  const tRef = useRef<number>();

  const say = (t: string) => { setToast(t); window.clearTimeout(tRef.current); tRef.current = window.setTimeout(() => setToast(""), 3500); };
  useEffect(() => () => window.clearTimeout(tRef.current), []);

  const load = useCallback(async () => {
    setLErr("");
    try { setAll(await api.materiaEssaysAll(id)); } catch (e) { setLErr((e as Error).message || "Não deu para carregar as dissertativas."); }
  }, [id]);
  useEffect(() => { setAll(null); load(); }, [load]);

  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [info]);

  const eTerm = q.trim().toLowerCase();
  const eList = (all || []).filter((x) => (filter === "todas" || (filter === "ia" ? x.origin !== "manual" : x.origin === "manual"))
    && (!eTerm || (x.prompt + " " + x.topic + " " + x.criteria.join(" ")).toLowerCase().includes(eTerm)));
  const esel = useSel(eList.map((x) => x.id));
  const [delMany, setDelMany] = useState(false);
  const ids = selectedIds(m);
  const openAi = () => { setChoose(false); setAiOpen(true); };
  const goPrat = () => { esel.stop(); setView("prat"); setInfo(false); setRev((x) => x + 1); };

  const infoBox = (title: string, items: [string, string][]) => info && (
    <div className="pop" role="dialog" aria-label={title}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>{title}</strong><button className="more" aria-label="Fechar" onClick={() => setInfo(false)}><Ico d={IC.x} s={16} /></button></div>
      {items.map(([b, t]) => <div className="pi" key={b}><b>{b}</b><span>{t}</span></div>)}
    </div>
  );

  if (lErr) {
    return (
      <div className="cm"><div className="panel stack" style={{ borderColor: "var(--dg)", gap: 12 }} role="alert">
        <h2>Não deu para carregar as dissertativas</h2>
        <p className="mu" style={{ lineHeight: 1.55 }}>{lErr} Suas dissertativas continuam salvas; nada foi perdido.</p>
        <div className="row"><button className="btn" onClick={load}>Tentar de novo</button></div>
      </div></div>
    );
  }
  if (!all) {
    return (
      <div className="cm" aria-busy="true">
        <div className="sk" style={{ width: 200, height: 30 }} />
        <div className="sk" style={{ height: 44 }} />
        {[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 76 }} />)}
        <p className="mu" style={{ textAlign: "center", fontSize: 13 }}>Buscando suas dissertativas...</p>
      </div>
    );
  }

  const nIa = all.filter((x) => x.origin !== "manual").length;
  const nMy = all.length - nIa;

  const dialogs = (
    <>
      {choose && <Choose title="Nova dissertativa" handSub="Você escreve a pergunta e os pontos que a resposta deve ter." sources={ids.length} onClose={() => setChoose(false)} onHand={() => { setChoose(false); setEditor({ e: null }); }} onAi={openAi} />}
      {editor && (
        <Editor m={m} item={editor.e} onClose={() => setEditor(null)}
          onSaved={(x, again) => {
            setAll((cs) => cs && (editor.e ? cs.map((y) => (y.id === x.id ? x : y)) : [...cs, x]));
            say(editor.e ? "Alterações salvas" : "Dissertativa criada");
            load();
            if (!again) setEditor(null);
          }} />
      )}
      {del && (
        <Confirm title="Apagar esta dissertativa?"
          body={<><p className="cm-q">“{del.prompt}”</p><p style={{ marginTop: 8 }}>Você perde a pergunta e as respostas dela: {del.attempts === 0 ? "nunca foi respondida" : `foi respondida ${plural(del.attempts, "vez", "vezes")}${del.best !== null ? `, com melhor nota ${fmt(del.best)} de ${fmt(del.points)}` : ""}`}. {all.length - 1 === 1 ? "A outra dissertativa não muda" : `As outras ${all.length - 1} dissertativas não mudam`}, e os cartões de revisão criados das suas respostas continuam salvos.</p></>}
          note="Não dá para desfazer. Apagar não usa a cota de IA." cta="Apagar dissertativa" busy={delBusy} onCancel={() => setDel(null)}
          onConfirm={async () => {
            setDelBusy(true);
            try { await api.essayDelete(del.id); setAll((cs) => cs && cs.filter((x) => x.id !== del.id)); setDel(null); say("Dissertativa apagada"); load(); } catch (e) { setDel(null); say("Não deu para apagar: " + (e as Error).message); } finally { setDelBusy(false); }
          }} />
      )}
      {aiOpen && (
        <AiDialog mid={id} sources={ids.length} existing={all.length} onClose={() => setAiOpen(false)}
          onDone={(n, used) => { setAiOpen(false); setSelo(used); say(plural(n, "dissertativa criada", "dissertativas criadas")); load(); setView("all"); setFilter("todas"); setQ(""); }} />
      )}
      {toast && <div className="cm-toast" role="status">{toast}</div>}
    </>
  );

  if (all.length === 0) {
    return (
      <div className="cm">
        <div className="stack" style={{ gap: 14, alignItems: "center", textAlign: "center", padding: "28px 8px" }}>
          <span style={{ color: "var(--act)" }}><Ico d={IC.ed} s={32} /></span>
          <h1>Você ainda não tem dissertativas</h1>
          <p className="mu" style={{ lineHeight: 1.55, maxWidth: 380 }}>Escreva a primeira você mesmo ou peça para a IA fazer a partir das fontes marcadas.</p>
          <div className="row" style={{ justifyContent: "center" }}><button className="btn" onClick={() => setChoose(true)}>Criar a primeira dissertativa</button></div>
        </div>
        {dialogs}
      </div>
    );
  }

  if (view === "prat") {
    const visible = all.filter((x) => !x.src.length || x.src.some((s) => ids.includes(s)));
    return (
      <div className="cm">
        <div style={{ position: "relative" }}>
          <div className="cm-top">
            <div className="row" style={{ gap: 6, flexWrap: "nowrap", minWidth: 0 }}>
              <h1>Dissertativas</h1>
              <button className="infob" aria-label="Como funcionam as dissertativas" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
            </div>
            <button className="more boxed" aria-label="Gerenciar dissertativas" title="Gerenciar dissertativas" onClick={() => { setView("all"); setInfo(false); }}><Ico d={IC.ed} s={18} /></button>
          </div>
          {infoBox("Como funcionam as dissertativas", [
            ["Quais aparecem", "Só as dissertativas das fontes que você marcou. As suas, sem fonte, aparecem sempre."],
            ["Gerar não substitui", "Gerar com IA só acrescenta perguntas novas. As que você já tem, as suas e o seu histórico de notas continuam."],
            ["Editar e apagar", "Editar mantém o seu histórico de notas. Apagar remove a pergunta e as respostas dela. Os cartões de revisão criados a partir delas ficam."],
          ])}
        </div>
        {visible.length === 0 ? (
          <div className="panel stack" style={{ gap: 8 }}>
            <h2>Nenhuma dissertativa das fontes marcadas</h2>
            <p className="mu" style={{ lineHeight: 1.55 }}>Marque outra fonte ou veja todas as suas {plural(all.length, "dissertativa", "dissertativas")} pelo lápis.</p>
          </div>
        ) : <Practice key={rev} m={m} list={visible} onGraded={load} />}
        {dialogs}
      </div>
    );
  }

  const term = eTerm;
  const list = eList;
  const chips: [Filter, string, number][] = [["todas", "Todas", all.length], ["ia", "Feitas pela IA", nIa], ["minhas", "Minhas", nMy]];

  return (
    <div className="cm">
      <div style={{ position: "relative" }}>
        <div className="cm-top">
          <div className="row" style={{ gap: 4, flexWrap: "nowrap", minWidth: 0 }}>
            <button className="more" aria-label="Voltar para praticar" onClick={goPrat}><Ico d={IC.back} s={20} /></button>
            <h1>Suas dissertativas</h1>
            <button className="infob" aria-label="Sobre as suas dissertativas" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
          </div>
          <button className="btn cm-plus" aria-label="Nova dissertativa" onClick={() => setChoose(true)}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Ico d={IC.plus} s={16} /><span className="cm-bl">Nova dissertativa</span></span></button>
        </div>
        {infoBox("Sobre as suas dissertativas", [
          ["Editar não zera nada", "Ao editar uma dissertativa, o seu histórico de notas continua. As notas antigas ficam como foram."],
          ["Quanto vale", "O valor da pergunta é dividido igualmente entre os pontos que a resposta deve ter. A nota é a soma dos pontos atendidos."],
          ["Fonte da dissertativa", "Com fonte, ela só aparece na prática quando a fonte está marcada. Sem fonte, aparece sempre."],
          ["Gerar com IA", "Cria perguntas novas das fontes marcadas. As que já existem e o seu histórico não mudam."],
        ])}
      </div>
      <Selo used={selo} />
      <StaleBanner m={m} made={m.gen.essay ?? []} />
      {esel.on ? <SelBar sel={esel} one="selecionada" many="selecionadas" /> : (
        <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nas dissertativas" aria-label="Buscar nas dissertativas" style={{ flex: 1, minWidth: 0 }} />
          {all.length > 1 && <SelBtn sel={esel} label="Selecionar dissertativas" />}
        </div>
      )}
      <div className="row" style={{ gap: 8 }} role="group" aria-label="Filtrar dissertativas">
        {chips.map(([k, l, n]) => <button key={k} className={"chip" + (filter === k ? " on" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} · {n}</button>)}
      </div>
      {list.length === 0 ? (
        <div className="stack" style={{ gap: 10, alignItems: "center", textAlign: "center", padding: "20px 8px" }}>
          <strong>{term ? "Nenhuma dissertativa encontrada" : "Nenhuma dissertativa aqui"}</strong>
          <p className="mu">{term ? "Tente outra palavra." : filter === "minhas" ? "Você ainda não criou dissertativas à mão." : "Nenhuma dissertativa feita pela IA ainda."}</p>
        </div>
      ) : (
        <ul className="cm-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {list.map((x) => {
            const st = status(x);
            if (esel.on) return (
              <li key={x.id} {...selRow(esel, x.id, x.prompt.slice(0, 60))}>
                <Ck />
                <div className="tx"><span className="fr">{x.prompt}</span><span className="me">{x.origin === "manual" && <span className="badge">Manual</span>}{x.topic && <span>{x.topic}</span>}<span>{st.t}</span></span></div>
              </li>
            );
            return (
              <li key={x.id} className="cm-row">
                <div className="tx">
                  <span className="fr">{x.prompt}</span>
                  <span className="me">
                    {x.origin === "manual" && <span className="badge">Manual</span>}
                    {x.topic && <span>{x.topic}</span>}
                    <span style={st.cls ? { color: st.cls === "ok" ? "var(--ok)" : "var(--dg)" } : undefined}>{st.t}</span>
                  </span>
                </div>
                <Dots label={"Ações da dissertativa: " + x.prompt.slice(0, 40)} items={[
                  { label: "Editar dissertativa...", sub: "Muda o texto e mantém o seu histórico", onClick: () => setEditor({ e: x }) },
                  { label: "Apagar dissertativa...", sub: "Perde a pergunta e as respostas dela", onClick: () => setDel(x) },
                ]} />
              </li>
            );
          })}
        </ul>
      )}
      <SelAct sel={esel} noun={["dissertativa", "dissertativas"]} onDel={() => setDelMany(true)} />
      {delMany && (
        <Confirm title={`Apagar ${plural(esel.n, "dissertativa", "dissertativas")}?`} cta={"Apagar " + esel.n} busy={delBusy} note="Não dá para desfazer. Apagar não usa a cota de IA."
          body={<p>Você perde {esel.n === 1 ? "a pergunta e as respostas dela" : "as perguntas e as respostas delas"}. Os cartões de revisão criados a partir delas ficam.</p>}
          onCancel={() => !delBusy && setDelMany(false)}
          onConfirm={async () => {
            setDelBusy(true);
            const r = await forMany(esel.picked, (x) => api.essayDelete(x));
            const gone = new Set(r.ok);
            setAll((cs) => cs && cs.filter((x) => !gone.has(x.id)));
            say(r.fail ? `${plural(r.ok.length, "dissertativa apagada", "dissertativas apagadas")}. ${r.fail} não deu para apagar.` : plural(r.ok.length, "dissertativa apagada", "dissertativas apagadas"));
            if (!r.fail) esel.stop();
            setDelBusy(false); setDelMany(false); load();
          }} />
      )}
      {dialogs}
    </div>
  );
}

/** A prática: uma pergunta por vez, com a correção que já existia. Começa pela primeira ainda não respondida. */
function Practice({ m, list, onGraded }: { m: MateriaDetail; list: EssayFull[]; onGraded: () => void }) {
  const [i, setI] = useState(() => { const k = list.findIndex((x) => x.attempts === 0); return k < 0 ? 0 : k; });
  const cur = list[Math.min(i, list.length - 1)];
  const last = i >= list.length - 1;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ justifyContent: "space-between" }}><strong>Pergunta {Math.min(i, list.length - 1) + 1} de {list.length}</strong><span className="mu" style={{ fontSize: 13 }}>Vale {fmt(cur.points)} {cur.points === 1 ? "ponto" : "pontos"}</span></div>
      <div className="progress"><i style={{ width: ((Math.min(i, list.length - 1) + 1) / list.length) * 100 + "%" }} /></div>
      <EssayBox key={cur.id} m={m} essay={cur} onGraded={onGraded} cta="Corrigir minha resposta"
        onNext={list.length > 1 ? () => setI(last ? 0 : i + 1) : undefined} nextLabel={last ? "Voltar à primeira" : "Próxima pergunta"} />
    </div>
  );
}

function Editor({ m, item, onClose, onSaved }: { m: MateriaDetail; item: EssayFull | null; onClose: () => void; onSaved: (e: EssayFull, again: boolean) => void }) {
  const [prompt, setPrompt] = useState(item?.prompt ?? "");
  const [crit, setCrit] = useState<string[]>(item?.criteria.length ? item.criteria : [""]);
  const [model, setModel] = useState(item?.model_answer ?? "");
  const [pts, setPts] = useState(item?.points ?? 2);
  const [ptsTxt, setPtsTxt] = useState(fmt(item?.points ?? 2));
  const [topic, setTopic] = useState(item?.topic ?? "");
  const [src, setSrc] = useState<number>(item?.src?.[0] ?? 0);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState("");
  const fRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { fRef.current?.focus(); }, []);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const clean = crit.map((c) => c.trim()).filter(Boolean);
  const pErr = !prompt.trim();
  const cErr = clean.length === 0;
  const setP = (v: number) => { const x = Math.min(10, Math.max(0.5, Math.round(v * 2) / 2)); setPts(x); setPtsTxt(fmt(x)); };

  async function save(again: boolean) {
    if (busy) return;
    if (pErr || cErr) { setTried(true); return; }
    setBusy(true); setErr("");
    const body = { prompt: prompt.trim(), criteria: clean, model_answer: model.trim(), points: pts, topic: topic.trim(), src: src ? [src] : [] };
    try {
      const x = item ? await api.essayEdit(item.id, body) : await api.essayCreate(m.id, body);
      onSaved(x, again);
      if (again) { setPrompt(""); setCrit([""]); setModel(""); setTried(false); fRef.current?.focus(); }
    } catch (e) { setErr((e as Error).message || "Não deu para salvar."); } finally { setBusy(false); }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" style={{ maxWidth: 560 }} role="dialog" aria-modal="true" aria-labelledby="ded-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="ded-t">{item ? "Editar dissertativa" : "Nova dissertativa"}</h2>
        <label className="cm-lbl"><span>Pergunta</span><textarea ref={fRef} className="field" style={tried && pErr ? { borderColor: "var(--dg)" } : undefined} value={prompt} maxLength={4000} onChange={(e) => setPrompt(e.target.value)} placeholder="Ex.: Explique a diferença entre ETL e ELT." />
          {tried && pErr && <span className="err">A pergunta não pode ficar vazia.</span>}</label>
        <div className="stack" style={{ gap: 8 }}>
          <span className="cm-lbl"><span>Pontos que a resposta deve ter</span></span>
          {crit.map((c, k) => (
            <div key={k} className="row" style={{ gap: 10, flexWrap: "nowrap", alignItems: "center" }}>
              <input className="field" aria-label={"Ponto esperado " + (k + 1)} placeholder="Ex.: Cita que o ETL transforma antes de carregar" value={c} maxLength={500} onChange={(e) => setCrit(crit.map((x, j) => (j === k ? e.target.value : x)))} />
              {crit.length > 1 && <button className="more" aria-label={"Remover o ponto " + (k + 1)} onClick={() => setCrit(crit.filter((_, j) => j !== k))}><Ico d={IC.x} s={16} /></button>}
            </div>
          ))}
          {crit.length < 8 && <div><button className="lk" onClick={() => setCrit([...crit, ""])}>+ Adicionar ponto</button></div>}
          {tried && cErr && <span className="err">Escreva ao menos um ponto esperado.</span>}
        </div>
        <label className="cm-lbl"><span>Resposta-modelo <span className="cm-opt">(opcional)</span></span><textarea className="field" style={{ minHeight: 84 }} value={model} maxLength={6000} onChange={(e) => setModel(e.target.value)} placeholder="Ex.: No ETL os dados são transformados antes de chegar ao destino..." /></label>
        <div className="stack" style={{ gap: 6 }}>
          <span className="cm-lbl"><span>Quanto vale</span></span>
          <div className="row" style={{ gap: 10, flexWrap: "nowrap", alignItems: "center" }}>
            <button className="cm-step" aria-label="Menos meio ponto" onClick={() => setP(pts - 0.5)}>−</button>
            <input className="field" style={{ width: 84, textAlign: "center" }} inputMode="decimal" aria-label="Pontos" value={ptsTxt}
              onChange={(e) => { setPtsTxt(e.target.value); const v = parseFloat(e.target.value.replace(",", ".")); if (!Number.isNaN(v)) setPts(Math.min(10, Math.max(0.5, v))); }} onBlur={() => setP(pts)} />
            <button className="cm-step" aria-label="Mais meio ponto" onClick={() => setP(pts + 0.5)}>+</button>
            <span className="mu" style={{ fontSize: 13 }}>pontos, de 0,5 a 10</span>
          </div>
        </div>
        <label className="cm-lbl"><span>Assunto <span className="cm-opt">(opcional)</span></span><input className="field" value={topic} maxLength={255} onChange={(e) => setTopic(e.target.value)} /></label>
        <label className="cm-lbl"><span>Fonte <span className="cm-opt">(opcional)</span></span>
          <select className="field" value={src} onChange={(e) => setSrc(Number(e.target.value))}>
            <option value={0}>Nenhuma</option>
            {m.sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
        <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{item ? `O seu histórico é mantido (${item.attempts === 0 ? "nunca respondida" : `respondida ${plural(item.attempts, "vez", "vezes")}${item.best !== null ? `, melhor nota ${fmt(item.best)} de ${fmt(item.points)}` : ""}`}). As notas antigas continuam como foram. ` : ""}Sem fonte, a dissertativa aparece sempre.</p>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns">
          <button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>
          {!item && <button className="btn2" disabled={busy} onClick={() => save(true)}>Salvar e criar outra</button>}
          <button className="btn" disabled={busy} onClick={() => save(false)}>{busy ? "Salvando..." : item ? "Salvar alterações" : "Salvar dissertativa"}</button>
        </div>
      </div>
    </div>
  );
}

function AiDialog({ mid, sources, existing, onClose, onDone }: { mid: number; sources: number; existing: number; onClose: () => void; onDone: (n: number, used: AiUsed | null) => void }) {
  const [qty, setQty] = useState<Qty>(3);
  const [other, setOther] = useState(6);
  const count = qtyCount(qty, other);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const cRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { cRef.current?.focus(); }, []);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  async function run() {
    setFail(null); setBusy(true);
    try { const r = await api.materiaEssaysGenerate(mid, count); onDone(Math.max(r.length - existing, 0), api.takeAi()); } catch (e) { setFail(toFail(e)); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="dai-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="dai-t">Gerar dissertativas com IA</h2>
        {busy ? <Busy text={count ? `Gerando ${count} ${count === 1 ? "pergunta" : "perguntas"}...` : "Gerando as perguntas..."} hint="Pode levar até 1 minuto." /> : (
          <>
            <p className="mu" style={{ lineHeight: 1.55 }}>A IA lê {plural(sources, "fonte marcada", "fontes marcadas")} e cria perguntas novas nesta matéria, cada uma com os pontos esperados e uma resposta-modelo. {existing === 1 ? "A dissertativa que você já tem não muda" : `As suas ${existing} dissertativas atuais não mudam`}.</p>
            <QtyPicker label="QUANTAS PERGUNTAS" noun="perguntas" qty={qty} setQty={setQty} other={other} setOther={setOther} options={[2, 3, 5]} max={10} autoHint="A IA decide a quantidade pelo tamanho das fontes marcadas, em geral de 3 a 8." />
            <p className="mu" style={{ fontSize: 13 }}>Usa 1 chamada da sua cota de IA.</p>
            {fail && <FailBox fail={fail} kept="Suas dissertativas continuam como estavam." />}
          </>
        )}
        <div className="cm-btns">
          <button ref={cRef} className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="btn" disabled={busy || sources === 0} onClick={run}>{fail ? "Tentar de novo" : "Gerar dissertativas"}</button>
        </div>
      </div>
    </div>
  );
}
