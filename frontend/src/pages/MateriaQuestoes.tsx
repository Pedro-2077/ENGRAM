import { useCallback, useEffect, useRef, useState } from "react";
import { pendingEdit, usePending } from "../offline";
import { OfflineEditNote, UpChip } from "../OfflineBits";
import { AiUsed, Answer, api, Level, MateriaDetail, Question, QuestionFull } from "../api";
import { Fail, toFail } from "../aiError";
import { go } from "../router";
import { Busy, Confirm, Dots, FailBox, Ico, IC, Selo, SrcTags, StaleBanner, plural, selectedIds } from "../components";
import { Choose, Qty, QtyPicker, qtyCount } from "./ManageKit";
import { BySource } from "./MateriaTreino";
import { Ck, forMany, SelAct, SelBar, SelBtn, selRow, useSel } from "../Selecao";

const L = ["A", "B", "C", "D"];
const LEVELS: { k: Level; label: string }[] = [{ k: "facil", label: "Fácil" }, { k: "medio", label: "Médio" }, { k: "dificil", label: "Difícil" }, { k: "misto", label: "Misto" }];

type Filter = "todas" | "ia" | "minhas";

function status(q: QuestionFull): { t: string; cls: string } {
  if (q.tries === 0) return { t: "Nunca respondida", cls: "" };
  if (q.in_notebook) return { t: "Errou · no Caderno de erros", cls: "err" };
  return q.last_right ? { t: "Acertou", cls: "ok" } : { t: "Errou", cls: "err" };
}

/** Questões da matéria: praticar (tela principal) e gerenciar (ver todas, criar, editar, apagar, gerar com IA). */
export function QuestoesTool({ m }: { m: MateriaDetail }) {
  usePending();
  const id = m.id;
  const [view, setView] = useState<"prat" | "all">("prat");
  const [all, setAll] = useState<QuestionFull[] | null>(null);
  const [qs, setQs] = useState<Question[]>([]);
  const [made, setMade] = useState<number[]>([]);
  const [lErr, setLErr] = useState("");
  const [rev, setRev] = useState(0);
  const [info, setInfo] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("todas");
  const [choose, setChoose] = useState(false);
  const [editor, setEditor] = useState<{ q: QuestionFull | null } | null>(null);
  const [del, setDel] = useState<QuestionFull | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [selo, setSelo] = useState<AiUsed | null>(null);
  const tRef = useRef<number>();

  const say = (t: string) => { setToast(t); window.clearTimeout(tRef.current); tRef.current = window.setTimeout(() => setToast(""), 3500); };
  useEffect(() => () => window.clearTimeout(tRef.current), []);

  const load = useCallback(async () => {
    setLErr("");
    try {
      const [a, p] = await Promise.all([api.materiaQuestionsAll(id), api.materiaQuestions(id)]);
      setAll(a); setQs(p.questions); setMade(p.sources);
    } catch (e) { setLErr((e as Error).message || "Não deu para carregar as questões."); }
  }, [id]);
  useEffect(() => { setAll(null); load(); }, [load]);

  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [info]);

  const qTerm = q.trim().toLowerCase();
  const qList = (all || []).filter((x) => (filter === "todas" || (filter === "ia" ? x.origin !== "manual" : x.origin === "manual"))
    && (!qTerm || (x.stem + " " + x.topic + " " + x.options.join(" ")).toLowerCase().includes(qTerm)));
  const qsel = useSel(qList.map((x) => x.id));
  const [delMany, setDelMany] = useState(false);
  const ids = selectedIds(m);
  const openAi = () => { setChoose(false); setAiOpen(true); };
  const goPrat = () => { qsel.stop(); setView("prat"); setInfo(false); setRev((x) => x + 1); };

  const infoBox = (title: string, items: [string, string][]) => info && (
    <div className="pop" role="dialog" aria-label={title}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>{title}</strong><button className="more" aria-label="Fechar" onClick={() => setInfo(false)}><Ico d={IC.x} s={16} /></button></div>
      {items.map(([b, t]) => <div className="pi" key={b}><b>{b}</b><span>{t}</span></div>)}
    </div>
  );

  if (lErr) {
    return (
      <div className="cm"><div className="panel stack" style={{ borderColor: "var(--dg)", gap: 12 }} role="alert">
        <h2>Não deu para carregar as questões</h2>
        <p className="mu" style={{ lineHeight: 1.55 }}>{lErr} Suas questões continuam salvas; nada foi perdido.</p>
        <div className="row"><button className="btn" onClick={load}>Tentar de novo</button></div>
      </div></div>
    );
  }
  if (!all) {
    return (
      <div className="cm" aria-busy="true">
        <div className="sk" style={{ width: 160, height: 30 }} />
        <div className="sk" style={{ height: 44 }} />
        {[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 76 }} />)}
        <p className="mu" style={{ textAlign: "center", fontSize: 13 }}>Buscando suas questões...</p>
      </div>
    );
  }

  const nIa = all.filter((x) => x.origin !== "manual").length;
  const nMy = all.length - nIa;

  const dialogs = (
    <>
      {choose && <Choose title="Nova questão" handSub="Você escreve o enunciado e as 4 alternativas." sources={ids.length} onClose={() => setChoose(false)} onHand={() => { setChoose(false); setEditor({ q: null }); }} onAi={openAi} />}
      {editor && (
        <Editor m={m} item={editor.q} onClose={() => setEditor(null)}
          onSaved={(x, again) => {
            setAll((cs) => cs && (editor.q ? cs.map((y) => (y.id === x.id ? x : y)) : [...cs, x]));
            say(editor.q ? "Alterações salvas" : "Questão criada");
            load();
            if (!again) setEditor(null);
          }} />
      )}
      {del && (
        <Confirm title="Apagar esta questão?"
          body={<><p className="cm-q">“{del.stem}”</p><p style={{ marginTop: 8 }}>Você perde a questão e o histórico dela: {del.tries === 0 ? "nunca foi respondida" : `foi respondida ${plural(del.tries, "vez", "vezes")}, com ${plural(del.hits, "acerto", "acertos")}`}{del.in_notebook ? ", e está no Caderno de erros" : ""}. As outras {all.length - 1} questões não mudam.</p></>}
          note="Não dá para desfazer." cta="Apagar questão" busy={delBusy} onCancel={() => setDel(null)}
          onConfirm={async () => {
            setDelBusy(true);
            try { await api.questionDelete(del.id); setAll((cs) => cs && cs.filter((x) => x.id !== del.id)); setDel(null); say("Questão apagada"); load(); } catch (e) { setDel(null); say("Não deu para apagar: " + (e as Error).message); } finally { setDelBusy(false); }
          }} />
      )}
      {aiOpen && (
        <AiDialog mid={id} sources={ids.length} existing={all.length} onClose={() => setAiOpen(false)}
          onDone={(n, used) => { setAiOpen(false); setSelo(used); say(`${plural(n, "questão criada", "questões criadas")}`); load(); setView("all"); setFilter("todas"); setQ(""); }} />
      )}
      {toast && <div className="cm-toast" role="status">{toast}</div>}
    </>
  );

  if (all.length === 0) {
    return (
      <div className="cm">
        <div className="stack" style={{ gap: 14, alignItems: "center", textAlign: "center", padding: "28px 8px" }}>
          <span style={{ color: "var(--act)" }}><Ico d={IC.q} s={32} /></span>
          <h1>Você ainda não tem questões</h1>
          <p className="mu" style={{ lineHeight: 1.55, maxWidth: 380 }}>Escreva a primeira você mesmo ou peça para a IA fazer a partir das fontes marcadas.</p>
          <div className="row" style={{ justifyContent: "center" }}><button className="btn" onClick={() => setChoose(true)}>Criar a primeira questão</button></div>
        </div>
        {dialogs}
      </div>
    );
  }

  if (view === "prat") {
    const visible = qs.filter((x) => !(x.src ?? []).length || (x.src ?? []).some((s) => ids.includes(s)));
    return (
      <div className="cm">
        <div style={{ position: "relative" }}>
          <div className="cm-top">
            <div className="row" style={{ gap: 6, flexWrap: "nowrap", minWidth: 0 }}>
              <h1>Questões</h1>
              <button className="infob" aria-label="Como funcionam as questões" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
            </div>
            <button className="more boxed" aria-label="Gerenciar questões" title="Gerenciar questões" onClick={() => { setView("all"); setInfo(false); }}><Ico d={IC.ed} s={18} /></button>
          </div>
          {infoBox("Como funcionam as questões", [
            ["Quais aparecem", "Só as questões das fontes que você marcou. Questões suas, sem fonte, aparecem sempre."],
            ["Gerar não substitui", "Gerar com IA só acrescenta questões novas. As que você já tem, as suas e o Caderno de erros continuam."],
            ["Editar e apagar", "Editar mantém o seu histórico de respostas. Apagar remove a questão e o histórico dela."],
          ])}
        </div>
        {visible.length === 0 ? (
          <div className="panel stack" style={{ gap: 8 }}>
            <h2>Nenhuma questão das fontes marcadas</h2>
            <p className="mu" style={{ lineHeight: 1.55 }}>Marque outra fonte ou veja todas as suas {plural(all.length, "questão", "questões")} pelo lápis.</p>
          </div>
        ) : <Practice key={rev + "-" + visible.length} m={m} qs={visible} />}
        {dialogs}
      </div>
    );
  }

  const term = qTerm;
  const list = qList;
  const chips: [Filter, string, number][] = [["todas", "Todas", all.length], ["ia", "Feitas pela IA", nIa], ["minhas", "Minhas", nMy]];

  return (
    <div className="cm">
      <div style={{ position: "relative" }}>
        <div className="cm-top">
          <div className="row" style={{ gap: 4, flexWrap: "nowrap", minWidth: 0 }}>
            <button className="more" aria-label="Voltar para praticar" onClick={goPrat}><Ico d={IC.back} s={20} /></button>
            <h1>Suas questões</h1>
            <button className="infob" aria-label="Sobre as suas questões" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
          </div>
          <button className="btn cm-plus" aria-label="Nova questão" onClick={() => setChoose(true)}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Ico d={IC.plus} s={16} /><span className="cm-bl">Nova questão</span></span></button>
        </div>
        {infoBox("Sobre as suas questões", [
          ["Editar não zera nada", "Ao editar uma questão, o seu histórico de respostas continua. Se trocar a alternativa certa, as respostas antigas ficam como foram."],
          ["Fonte da questão", "Com fonte, a questão só aparece na prática quando ela está marcada. Sem fonte, aparece sempre."],
          ["Gerar com IA", "Cria questões novas das fontes marcadas. As que já existem e o Caderno de erros não mudam."],
        ])}
      </div>
      <Selo used={selo} />
      <StaleBanner m={m} made={made} />
      {qsel.on ? <SelBar sel={qsel} one="selecionada" many="selecionadas" /> : (
        <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nas questões" aria-label="Buscar nas questões" style={{ flex: 1, minWidth: 0 }} />
          {all.length > 1 && <SelBtn sel={qsel} label="Selecionar questões" />}
        </div>
      )}
      <div className="row" style={{ gap: 8 }} role="group" aria-label="Filtrar questões">
        {chips.map(([k, l, n]) => <button key={k} className={"chip" + (filter === k ? " on" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} · {n}</button>)}
      </div>
      {list.length === 0 ? (
        <div className="stack" style={{ gap: 10, alignItems: "center", textAlign: "center", padding: "20px 8px" }}>
          <strong>{term ? "Nenhuma questão encontrada" : "Nenhuma questão aqui"}</strong>
          <p className="mu">{term ? "Tente outra palavra." : filter === "minhas" ? "Você ainda não criou questões à mão." : "Nenhuma questão feita pela IA ainda."}</p>
        </div>
      ) : (
        <ul className="cm-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {list.map((x) => {
            const st = status(x);
            if (qsel.on) return (
              <li key={x.id} {...selRow(qsel, x.id, x.stem.slice(0, 60))}>
                <Ck />
                <div className="tx"><span className="fr">{x.stem}</span><span className="me">{x.origin === "manual" && <span className="badge">Manual</span>}{x.topic && <span>{x.topic}</span>}<span>{st.t}</span></span></div>
              </li>
            );
            return (
              <li key={x.id} className="cm-row">
                <div className="tx">
                  <span className="fr">{x.stem}</span>
                  <span className="me">
                    {x.origin === "manual" && <span className="badge">Manual</span>}
                    {x.topic && <span>{x.topic}</span>}
                    <span style={st.cls ? { color: st.cls === "ok" ? "var(--ok)" : "var(--dg)" } : undefined}>{st.t}</span>
                    {pendingEdit("q", x.id) && <UpChip />}
                  </span>
                </div>
                <Dots label={"Ações da questão: " + x.stem.slice(0, 40)} items={[
                  { label: "Editar questão...", sub: "Muda o texto e mantém o seu histórico", onClick: () => setEditor({ q: x }) },
                  { label: "Apagar questão...", sub: "Perde a questão e o histórico dela", onClick: () => setDel(x) },
                ]} />
              </li>
            );
          })}
        </ul>
      )}
      <SelAct sel={qsel} noun={["questão", "questões"]} onDel={() => setDelMany(true)} />
      {delMany && (
        <Confirm title={`Apagar ${plural(qsel.n, "questão", "questões")}?`} cta={"Apagar " + qsel.n} busy={delBusy} note="Não dá para desfazer."
          body={<p>Você perde {qsel.n === 1 ? "a questão e o histórico de respostas dela" : "as questões e o histórico de respostas delas"}, inclusive no Caderno de erros. As outras questões não mudam.</p>}
          onCancel={() => !delBusy && setDelMany(false)}
          onConfirm={async () => {
            setDelBusy(true);
            const r = await forMany(qsel.picked, (x) => api.questionDelete(x));
            const gone = new Set(r.ok);
            setAll((cs) => cs && cs.filter((x) => !gone.has(x.id)));
            say(r.fail ? `${plural(r.ok.length, "questão apagada", "questões apagadas")}. ${r.fail} não deu para apagar.` : plural(r.ok.length, "questão apagada", "questões apagadas"));
            if (!r.fail) qsel.stop();
            setDelBusy(false); setDelMany(false); load();
          }} />
      )}
      {dialogs}
    </div>
  );
}

/** A sessão de prática (a que já existia), agora só com as questões visíveis. */
function Practice({ m, qs: start }: { m: MateriaDetail; qs: Question[] }) {
  const [qs, setQs] = useState<Question[]>(start);
  const [i, setI] = useState(0);
  const [res, setRes] = useState<Record<number, Answer & { choice: number }>>({});
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");

  async function pick(q: Question, n: number) {
    if (res[q.id]) return;
    try { const a = await api.answer(q.id, n); setRes((r) => ({ ...r, [q.id]: { ...a, choice: n } })); } catch (e) { setErr((e as Error).message); }
  }

  const hits = qs.filter((q) => res[q.id]?.right).length;
  if (done) {
    const wrong = qs.filter((q) => res[q.id] && !res[q.id].right);
    return (
      <div className="panel stack" style={{ gap: 14 }}>
        <div><p className="mono">RESULTADO</p><p style={{ marginTop: 6, fontSize: 28, fontWeight: 700 }}>{hits} de {qs.length} certas</p></div>
        <BySource m={m} rows={qs.filter((q) => res[q.id]).map((q) => ({ src: q.src ?? [], right: res[q.id].right }))} />
        <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{wrong.length > 0 ? `As ${wrong.length} questões erradas já foram para o Caderno de erros.` : "Você acertou tudo. Nenhuma questão foi para o Caderno de erros."}</p>
        <div className="row">
          <button className="btn" onClick={() => { const keep = wrong.length ? wrong : qs; setQs(keep); setRes({}); setI(0); setDone(false); }}>{wrong.length ? `Refazer as ${wrong.length} que errei` : "Praticar de novo"}</button>
          {wrong.length > 0 && <button className="btn2" onClick={() => go("/caderno")}>Ver caderno de erros</button>}
        </div>
      </div>
    );
  }

  const q = qs[Math.min(i, qs.length - 1)];
  const r = res[q.id];
  const last = i >= qs.length - 1;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ justifyContent: "space-between" }}><strong>Questão {i + 1} de {qs.length}</strong><span className="mu" style={{ fontSize: 13 }}>Acertos: {hits}</span></div>
      <div className="progress"><i style={{ width: ((i + (r ? 1 : 0)) / qs.length) * 100 + "%" }} /></div>
      <div className="panel stack">
        <h2 style={{ fontSize: 17, lineHeight: 1.4 }}>{q.stem}</h2>
        <div className="stack" style={{ gap: 8 }}>
          {q.options.map((o, n) => {
            const cls = !r ? "" : n === r.correct_index ? "right" : n === r.choice ? "wrong" : "";
            return <button key={n} className={"opt " + cls} disabled={!!r} onClick={() => pick(q, n)}><span className="l">{L[n]}</span><span style={{ flex: 1 }}>{o}</span>{r && n === r.correct_index && <span aria-hidden="true">✓</span>}{r && n === r.choice && !r.right && <span aria-hidden="true">✗</span>}</button>;
          })}
        </div>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      {r && (
        <>
          <div className="sumblock stack" style={{ gap: 8 }}>
            <strong className={r.right ? "ok" : "err"}>{r.right ? "Resposta certa." : `Resposta errada. A certa é a ${L[r.correct_index]}. Ela vai para o Caderno de Erros.`}</strong>
            {r.explanation && <span style={{ lineHeight: 1.55 }}>{r.explanation}</span>}
            {r.cite && <span className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>Nas fontes: “{r.cite}”</span>}
            {(r.src ?? []).length > 0 && <SrcTags m={m} ids={r.src ?? []} />}
          </div>
          <div><button className="btn" onClick={() => { if (last) setDone(true); else setI(i + 1); }}>{last ? "Ver resultado" : "Próxima questão"}</button></div>
        </>
      )}
      {!r && <p className="mu" style={{ fontSize: 12 }}>Escolha uma alternativa.</p>}
    </div>
  );
}

function Editor({ m, item, onClose, onSaved }: { m: MateriaDetail; item: QuestionFull | null; onClose: () => void; onSaved: (q: QuestionFull, again: boolean) => void }) {
  const [stem, setStem] = useState(item?.stem ?? "");
  const [opts, setOpts] = useState<string[]>(item?.options ?? ["", "", "", ""]);
  const [correct, setCorrect] = useState(item ? item.correct : -1);
  const [expl, setExpl] = useState(item?.explanation ?? "");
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

  const trimmed = opts.map((o) => o.trim());
  const altErr = trimmed.some((o) => !o) ? "Preencha as 4 alternativas." : new Set(trimmed).size < 4 ? "As alternativas precisam ser diferentes entre si." : correct < 0 ? "Marque qual alternativa é a certa." : "";
  const stemErr = !stem.trim();

  async function save(again: boolean) {
    if (busy) return;
    if (stemErr || altErr) { setTried(true); return; }
    setBusy(true); setErr("");
    const body = { stem: stem.trim(), options: trimmed, correct, explanation: expl.trim(), topic: topic.trim(), src: src ? [src] : [] };
    try {
      const x = item ? await api.questionEdit(item.id, body) : await api.questionCreate(m.id, body);
      onSaved(x, again);
      if (again) { setStem(""); setOpts(["", "", "", ""]); setCorrect(-1); setExpl(""); setTried(false); fRef.current?.focus(); }
    } catch (e) { setErr((e as Error).message || "Não deu para salvar."); } finally { setBusy(false); }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" style={{ maxWidth: 560 }} role="dialog" aria-modal="true" aria-labelledby="qed-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="qed-t">{item ? "Editar questão" : "Nova questão"}</h2>
        <label className="cm-lbl"><span>Enunciado</span><textarea ref={fRef} className="field" style={tried && stemErr ? { borderColor: "var(--dg)" } : undefined} value={stem} maxLength={4000} onChange={(e) => setStem(e.target.value)} placeholder="A pergunta" />
          {tried && stemErr && <span className="err">O enunciado não pode ficar vazio.</span>}</label>
        <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-label="Alternativas">
          <span className="cm-lbl"><span>Alternativas <span className="cm-opt">(marque a certa)</span></span></span>
          {opts.map((o, k) => (
            <div key={k} className="row" style={{ gap: 10, flexWrap: "nowrap", alignItems: "center" }}>
              <button type="button" className={"cm-rad" + (correct === k ? " on" : "")} role="radio" aria-checked={correct === k} aria-label={`Alternativa ${L[k]} é a certa`} onClick={() => setCorrect(k)}><span /></button>
              <span className="mono" style={{ width: 14 }}>{L[k]}</span>
              <input className="field" aria-label={"Alternativa " + L[k]} placeholder={"Alternativa " + L[k]} value={o} maxLength={1000} onChange={(e) => setOpts(opts.map((x, j) => (j === k ? e.target.value : x)))} />
            </div>
          ))}
          {tried && altErr && <span className="err">{altErr}</span>}
        </div>
        <label className="cm-lbl"><span>Por que está certa <span className="cm-opt">(opcional)</span></span><textarea className="field" style={{ minHeight: 64 }} value={expl} maxLength={4000} onChange={(e) => setExpl(e.target.value)} /></label>
        <label className="cm-lbl"><span>Assunto <span className="cm-opt">(opcional)</span></span><input className="field" value={topic} maxLength={255} onChange={(e) => setTopic(e.target.value)} /></label>
        <label className="cm-lbl"><span>Fonte <span className="cm-opt">(opcional)</span></span>
          <select className="field" value={src} onChange={(e) => setSrc(Number(e.target.value))}>
            <option value={0}>Nenhuma</option>
            {m.sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
        <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{item ? `O seu histórico é mantido (${item.tries === 0 ? "nunca respondida" : `respondida ${plural(item.tries, "vez", "vezes")}, ${plural(item.hits, "acerto", "acertos")}`}). Se trocar a alternativa certa, as respostas antigas continuam como foram. ` : ""}Sem fonte, a questão aparece sempre.</p>
        <OfflineEditNote what="a questão" />
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns">
          <button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>
          {!item && <button className="btn2" disabled={busy} onClick={() => save(true)}>Salvar e criar outra</button>}
          <button className="btn" disabled={busy} onClick={() => save(false)}>{busy ? "Salvando..." : item ? "Salvar alterações" : "Salvar questão"}</button>
        </div>
      </div>
    </div>
  );
}

function AiDialog({ mid, sources, existing, onClose, onDone }: { mid: number; sources: number; existing: number; onClose: () => void; onDone: (n: number, used: AiUsed | null) => void }) {
  const [qty, setQty] = useState<Qty>(10);
  const [other, setOther] = useState(20);
  const [level, setLevel] = useState<Level>("misto");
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
    try { const r = await api.materiaQuestionsGenerate(mid, level, count); onDone(Math.max(r.questions.length - existing, 0), api.takeAi()); } catch (e) { setFail(toFail(e)); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="qai-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="qai-t">Gerar questões com IA</h2>
        {busy ? <Busy text={count ? `Gerando ${count} questões...` : "Gerando as questões..."} hint="Pode levar até 1 minuto." /> : (
          <>
            <p className="mu" style={{ lineHeight: 1.55 }}>A IA lê {plural(sources, "fonte marcada", "fontes marcadas")} e cria questões novas. {existing === 1 ? "A questão que você já tem" : `As ${existing} questões que você já tem`}, o progresso nelas e o Caderno de erros não mudam.</p>
            <div className="stack" style={{ gap: 8 }}>
              <span className="mono">NÍVEL</span>
              <div className="cm-qty" role="radiogroup" aria-label="Nível das questões">
                {LEVELS.map((l) => <button key={l.k} role="radio" aria-checked={level === l.k} className={"chip" + (level === l.k ? " on" : "")} onClick={() => setLevel(l.k)}>{l.label}</button>)}
              </div>
            </div>
            <QtyPicker label="QUANTAS QUESTÕES" noun="questões" qty={qty} setQty={setQty} other={other} setOther={setOther} autoHint="A IA decide a quantidade pelo tamanho das fontes marcadas, em geral de 10 a 30." />
            <p className="mu" style={{ fontSize: 13 }}>Usa 1 chamada da sua cota de IA.</p>
            {fail && <FailBox fail={fail} kept="Suas questões continuam como estavam." />}
          </>
        )}
        <div className="cm-btns">
          <button ref={cRef} className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="btn" disabled={busy || sources === 0} onClick={run}>{fail ? "Tentar de novo" : "Gerar questões"}</button>
        </div>
      </div>
    </div>
  );
}
