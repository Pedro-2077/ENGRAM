import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ExamDetail, ExamList, ExamPool, ExamResItem, ExamRow, ExamRun, MateriaDetail } from "../api";
import { Fail, toFail } from "../aiError";
import { Busy, Confirm, Dots, FailBox, Ico, IC, plural, selectedIds } from "../components";
import { Ck, forMany, SelAct, SelBar, SelBtn, selRow, useSel } from "../Selecao";

type Item = { t: "q" | "e"; id: number; text: string; points: number };
type Mode = "auto" | "hand";
type RunState = { start: number; answers: Record<number, number>; texts: Record<number, string> };
type AiStep = "confirm" | "busy" | "part" | "err";

const L = ["A", "B", "C", "D"];
const fmt = (n: number) => n.toFixed(1).replace(".", ",").replace(",0", "");
const nota = (n: number | null) => (n === null ? "–" : n.toFixed(1).replace(".", ","));
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sem storage */ } };
const shuffle = <T,>(a: T[]) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const kindOf = (t: "q" | "e") => (t === "q" ? "Questão" : "Dissertativa");
const ptsTxt = (p: number) => `Vale ${fmt(p)} ${p === 1 ? "ponto" : "pontos"}`;
const dayTxt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "long" });
const rk = (id: number) => "engram.prova.run." + id;
const tk = (id: number, eid: number) => `engram.prova.txt.${id}.${eid}`;

const poolItems = (p: ExamPool): { q: Item[]; e: Item[] } => ({
  q: p.questions.map((x) => ({ t: "q", id: x.id, text: x.stem, points: 1 })),
  e: p.essays.map((x) => ({ t: "e", id: x.id, text: x.prompt, points: x.points })),
});

/** Prova da matéria: montar (automático ou "eu monto"), revisar, fazer, resultado e histórico. */
export function ProvaTool({ m, onFocus, onGo }: { m: MateriaDetail; onFocus?: (b: boolean) => void; onGo?: (tool: string) => void }) {
  const mid = m.id;
  const ids = selectedIds(m);
  const [pool, setPool] = useState<ExamPool | null>(null);
  const [list, setList] = useState<ExamList | null>(null);
  const [lErr, setLErr] = useState("");
  const [view, setView] = useState<"home" | "review" | "run" | "result">("home");
  const [mode, setMode] = useState<Mode>("auto");
  const [nq, setNq] = useState(4);
  const [nd, setNd] = useState(1);
  const [mins, setMins] = useState(60);
  const [fill, setFill] = useState<"own" | "ai">("own");
  const [items, setItems] = useState<Item[]>([]);
  const [info, setInfo] = useState<"" | "home" | "review">("");
  const [toast, setToast] = useState("");
  const [pick, setPick] = useState(false);
  const [pickQ, setPickQ] = useState("");
  const [ai, setAi] = useState<AiStep | "">("");
  const [aiFail, setAiFail] = useState<Fail | null>(null);
  const [aiMsg, setAiMsg] = useState("");
  const [starting, setStarting] = useState(false);
  // fazer a prova
  const [run, setRun] = useState<ExamRun | null>(null);
  const [rs, setRs] = useState<RunState | null>(null);
  const [cur, setCur] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [confirm, setConfirm] = useState<null | "entregar" | "abandonar">(null);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState("");
  const [rErr, setRErr] = useState("");
  const submitting = useRef(false);
  // resultado e histórico
  const [detail, setDetail] = useState<ExamDetail | null>(null);
  const [open, setOpen] = useState<string>("");
  const [del, setDel] = useState<ExamRow | null>(null);
  const [redo, setRedo] = useState<ExamRow | ExamDetail | null>(null);
  const [rbusy, setRbusy] = useState(false);
  const [gFail, setGFail] = useState<Fail | null>(null);
  const [gBusy, setGBusy] = useState(false);
  const hsel = useSel((list?.history ?? []).map((h) => h.id));
  const [delMany, setDelMany] = useState(false);
  useEffect(() => { if (view !== "home") hsel.stop(); }, [view]); // eslint-disable-line
  const tRef = useRef<number>();

  const say = (t: string) => { setToast(t); window.clearTimeout(tRef.current); tRef.current = window.setTimeout(() => setToast(""), 4000); };
  useEffect(() => () => window.clearTimeout(tRef.current), []);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);

  const startRun = (r: ExamRun) => {
    let s: RunState | null = null;
    try { s = JSON.parse(lsGet(rk(r.id)) ?? "null"); } catch { s = null; }
    if (!s || typeof s.start !== "number") { s = { start: Date.now(), answers: {}, texts: {} }; lsSet(rk(r.id), JSON.stringify(s)); }
    submitting.current = false;
    setRun(r); setRs(s); setCur(0); setRErr(""); setConfirm(null); setView("run");
  };

  const load = useCallback(async (resume = true) => {
    setLErr("");
    try {
      const [p, l] = await Promise.all([api.examPool(mid), api.examsList(mid)]);
      setPool(p); setList(l);
      if (resume && l.open) startRun(l.open);
      return p;
    } catch (e) { setLErr((e as Error).message || "Não deu para carregar o Modo prova."); return null; }
    // eslint-disable-next-line
  }, [mid]);
  useEffect(() => { setPool(null); setList(null); setView("home"); load(); }, [load]);

  const avail = useMemo(() => (pool ? poolItems(pool) : { q: [] as Item[], e: [] as Item[] }), [pool]);
  const avQ = avail.q.length, avD = avail.e.length;
  const none = avQ + avD === 0;
  useEffect(() => { if (pool) { setNq(avQ > 0 ? Math.min(avQ, 4) : 4); setNd(avD > 0 ? 1 : 0); } /* eslint-disable-next-line */ }, [pool === null]);

  const inRun = view === "run" && !!run && !!rs;
  useEffect(() => { onFocus?.(inRun || busy); return () => onFocus?.(false); /* eslint-disable-next-line */ }, [inRun, busy]);
  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(""); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [info]);

  const left = run && rs ? Math.max(0, mmsMin(run.minutes) - Math.floor((now - rs.start) / 1000)) : 0;
  useEffect(() => { if (inRun && left === 0 && !submitting.current && !busy) { submitting.current = true; submit(true); } /* eslint-disable-next-line */ }, [left, inRun]);

  // ---------- montar
  const autoQ = Math.min(avQ, Math.max(3, Math.ceil(avQ / 2)), 20);
  const autoD = avD ? Math.min(avD, Math.max(1, Math.round(avD * 0.66)), 4) : 0;
  const sample = (p: { q: Item[]; e: Item[] }, q: number, d: number): Item[] => [...shuffle(p.q).slice(0, q), ...shuffle(p.e).slice(0, d)];
  const missQ = mode === "hand" ? Math.max(0, nq - avQ) : 0;
  const missD = mode === "hand" ? Math.max(0, nd - avD) : 0;
  const warn = mode === "hand" && !none && (missQ > 0 || missD > 0);
  const ownQ = Math.min(nq, avQ), ownD = Math.min(nd, avD);
  const aiCalls = (missQ > 0 ? 1 : 0) + (missD > 0 ? 1 : 0);
  const needTxt = [missQ ? plural(missQ, "questão", "questões") : "", missD ? plural(missD, "dissertativa", "dissertativas") : ""].filter(Boolean).join(" e ");
  const own = (q: number, d: number) => `${plural(q, "questão", "questões")}${d ? ` e ${plural(d, "dissertativa", "dissertativas")}` : ""}`;

  function buildNow() {
    if (mode === "auto") { setItems(sample(avail, autoQ, autoD)); setView("review"); return; }
    if (warn && fill === "ai") { setAi("confirm"); setAiFail(null); setAiMsg(""); return; }
    setItems(sample(avail, ownQ, ownD)); setView("review");
  }
  async function aiGo() {
    setAi("busy"); setAiFail(null);
    try {
      const r = await api.examFill(mid, nq, nd);
      const p = await load(false);
      const next = p ? poolItems(p) : avail;
      const gotQ = Math.min(nq, next.q.length), gotD = Math.min(nd, next.e.length);
      const made = [r.q_made ? plural(r.q_made, "questão nova", "questões novas") : "", r.d_made ? plural(r.d_made, "dissertativa nova", "dissertativas novas") : ""].filter(Boolean).join(" e ");
      if (gotQ >= nq && gotD >= nd && r.errors.length === 0) {
        setItems(sample(next, gotQ, gotD)); setAi(""); setView("review");
        say(`${made} ${r.q_made + r.d_made === 1 ? "salva" : "salvas"} em Questões e Dissertativas. A prova está pronta para revisar.`);
      } else {
        setItems(sample(next, gotQ, gotD));
        setAiMsg(`A IA fez ${made || "nada"}. A prova fica com ${own(gotQ, gotD)}.${r.errors.length ? ` ${r.errors[0]}` : " As fontes marcadas têm pouco conteúdo para mais perguntas."}`);
        setAi("part");
      }
    } catch (e) { setAiFail(toFail(e)); setAi("err"); }
  }
  function sortAgain() {
    const q = items.filter((x) => x.t === "q").length, d = items.length - q;
    setItems(sample(avail, q, d)); say("Sorteei de novo. As perguntas agora são outras.");
  }
  const move = (k: number, dir: -1 | 1) => { const a = items.slice(); const j = k + dir; if (j < 0 || j >= a.length) return; [a[k], a[j]] = [a[j], a[k]]; setItems(a); };
  function swap(k: number) {
    const x = items[k];
    const others = (x.t === "q" ? avail.q : avail.e).filter((c) => !items.some((y) => y.t === c.t && y.id === c.id));
    if (others.length === 0) { say("Não há outra " + (x.t === "q" ? "questão" : "dissertativa") + " para trocar."); return; }
    const a = items.slice(); a[k] = others[Math.floor(Math.random() * others.length)]; setItems(a); say("Pergunta trocada por outra do mesmo tipo.");
  }
  const dropItem = (k: number) => { const x = items[k]; setItems(items.filter((_, i) => i !== k)); say(`Pergunta tirada da prova. Ela continua em ${x.t === "q" ? "Questões" : "Dissertativas"}.`); };
  const addItem = (c: Item) => { setItems([...items, c]); setPick(false); setPickQ(""); say("Pergunta adicionada ao fim da prova."); };
  async function start() {
    setStarting(true); setRErr("");
    try { const r = await api.examCreate(mid, mins, items.map((x) => ({ t: x.t, id: x.id }))); startRun(r); } catch (e) { say("Não deu para começar: " + (e as Error).message); } finally { setStarting(false); }
  }

  // ---------- fazer
  const saveRs = (n: RunState) => { setRs(n); lsSet(rk(run!.id), JSON.stringify(n)); };
  const choose = (id: number, n: number) => rs && saveRs({ ...rs, answers: { ...rs.answers, [id]: n } });
  const write = (id: number, t: string) => rs && saveRs({ ...rs, texts: { ...rs.texts, [id]: t } });
  const answered = (x: ExamRun["items"][number]) => !!rs && (x.t === "q" ? rs.answers[x.id] !== undefined : (rs.texts[x.id] ?? "").trim().length > 0);

  async function submit(auto = false) {
    if (!run || !rs) return;
    setBusy(true); setConfirm(null); setRErr("");
    try {
      const essays: { id: number; score: number | null }[] = [];
      const es = run.items.filter((x) => x.t === "e");
      let failed: Fail | null = null;
      for (let k = 0; k < es.length; k++) {
        const x = es[k], txt = (rs.texts[x.id] ?? "").trim();
        if (txt.length < 10) { essays.push({ id: x.id, score: 0 }); continue; }
        setProg(`Corrigindo a dissertativa ${k + 1} de ${es.length}...`);
        try { const r = await api.gradeEssay(x.id, txt); essays.push({ id: x.id, score: r.score }); } catch (e) { failed = failed ?? toFail(e); essays.push({ id: x.id, score: null }); lsSet(tk(run.id, x.id), txt); }
      }
      setProg("Salvando a prova...");
      const answers: Record<number, number> = {};
      Object.entries(rs.answers).forEach(([k, v]) => { answers[Number(k)] = v; });
      const used = Math.min(run.minutes * 60, Math.floor((Date.now() - rs.start) / 1000));
      const d = await api.examFinish(run.id, answers, essays, used);
      lsSet(rk(run.id), null);
      setDetail(d); setGFail(failed); setOpen(""); setRun(null); setRs(null); setView("result");
      if (auto) say("O tempo acabou e a prova foi entregue automaticamente.");
      load(false);
    } catch (e) { setRErr((e as Error).message || "Não deu para entregar a prova. Suas respostas continuam salvas."); submitting.current = false; } finally { setBusy(false); setProg(""); }
  }
  async function abandon() {
    if (!run) return;
    setBusy(true);
    try { await api.examDelete(run.id); lsSet(rk(run.id), null); setRun(null); setRs(null); setConfirm(null); setView("home"); load(false); say("Prova abandonada. Nada foi salvo no histórico."); }
    catch (e) { setRErr((e as Error).message); setConfirm(null); } finally { setBusy(false); }
  }

  // ---------- histórico e resultado
  async function openResult(id: number) {
    try { const d = await api.examDetail(id); setDetail(d); setGFail(null); setOpen(""); setView("result"); } catch (e) { say("Não deu para abrir a prova: " + (e as Error).message); }
  }
  async function doRedo() {
    if (!redo) return;
    setRbusy(true);
    try { const r = await api.examRedo(redo.id); setRedo(null); startRun(r); say("Nova tentativa com as mesmas perguntas. O tempo já está correndo."); }
    catch (e) { setRedo(null); say("Não deu para refazer: " + (e as Error).message); } finally { setRbusy(false); }
  }
  async function doDelete() {
    if (!del) return;
    setRbusy(true);
    try {
      await api.examDelete(del.id); lsSet(rk(del.id), null);
      const n = (list?.history.length ?? 1) - 1;
      setDel(null); if (detail?.id === del.id) { setDetail(null); setView("home"); }
      say(n === 0 ? "Prova apagada." : `Prova apagada. ${n === 1 ? "A outra não mudou" : `As outras ${n} não mudaram`}.`); load(false);
    } catch (e) { setDel(null); say("Não deu para apagar: " + (e as Error).message); } finally { setRbusy(false); }
  }
  async function gradePending() {
    if (!detail) return;
    setGBusy(true); setGFail(null);
    try {
      let d = detail;
      for (const x of detail.items.filter((y) => y.t === "e" && y.got === null)) {
        const txt = lsGet(tk(detail.id, x.id));
        if (!txt) continue;
        const r = await api.gradeEssay(x.id, txt);
        d = await api.examEssayScore(detail.id, x.id, r.score);
        lsSet(tk(detail.id, x.id), null);
        setDetail(d);
      }
      load(false);
    } catch (e) { setGFail(toFail(e)); } finally { setGBusy(false); }
  }

  // ---------- telas
  const infoBox = (kind: "home" | "review", title: string, rows: [string, string][]) => info === kind && (
    <div className="pop" role="dialog" aria-label={title}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>{title}</strong><button className="more" aria-label="Fechar" onClick={() => setInfo("")}><Ico d={IC.x} s={16} /></button></div>
      {rows.map(([b, t]) => <div className="pi" key={b}><b>{b}</b><span>{t}</span></div>)}
    </div>
  );
  const toastEl = toast && <div className="cm-toast" role="status">{toast}</div>;

  if (lErr) {
    return (
      <div className="cm"><div className="panel stack" style={{ borderColor: "var(--dg)", gap: 12 }} role="alert">
        <h2>Não deu para carregar o Modo prova</h2>
        <p className="mu" style={{ lineHeight: 1.55 }}>{lErr} Suas provas continuam salvas; nada foi perdido.</p>
        <div className="row"><button className="btn" onClick={() => load()}>Tentar de novo</button></div>
      </div></div>
    );
  }
  if (!pool || !list) {
    return (
      <div className="cm" aria-busy="true">
        <div className="sk" style={{ width: 180, height: 30 }} />
        <div className="sk" style={{ height: 44, width: 240 }} />
        {[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 70 }} />)}
        <p className="mu" style={{ textAlign: "center", fontSize: 13 }}>Buscando as suas perguntas e provas...</p>
      </div>
    );
  }

  /* ----- fazendo a prova */
  if (view === "run" && run && rs) {
    const qs = run.items;
    const q = qs[Math.min(cur, qs.length - 1)];
    const done = qs.filter(answered).length;
    const pend = qs.length - done;
    const essays = qs.filter((x) => x.t === "e").length;
    const words = q.t === "e" && (rs.texts[q.id] ?? "").trim() ? (rs.texts[q.id] ?? "").trim().split(/\s+/).length : 0;
    if (busy) return <div className="panel"><Busy text={prog || "Entregando a prova..."} hint="Não feche esta tela. Suas respostas já estão salvas neste aparelho." /></div>;
    return (
      <div className="cm">
        {rErr && <p className="err" role="alert">{rErr}</p>}
        <div className="row" style={{ justifyContent: "space-between" }}>
          <button className="btn2" style={{ minHeight: 40 }} onClick={() => setConfirm("abandonar")}>Sair da prova...</button>
          <span className="mono">MODO FOCO</span>
        </div>
        <div className="panel row" style={{ justifyContent: "space-between", padding: "10px 14px" }}>
          <strong>Pergunta {Math.min(cur, qs.length - 1) + 1} de {qs.length}</strong>
          <span style={{ fontFamily: "var(--fm)", fontSize: 16, fontWeight: 700, color: left < 300 ? "var(--wn)" : "var(--act)" }} aria-label={"Tempo restante " + mmss(left)}>{mmss(left)}</span>
        </div>
        <div className="panel stack">
          <span className="mu" style={{ fontSize: 13 }}>{kindOf(q.t)} · {ptsTxt(q.points)}</span>
          <h2 style={{ fontSize: 17, lineHeight: 1.4 }}>{q.text}</h2>
          {q.t === "q" ? (
            <div className="stack" style={{ gap: 8 }}>
              {q.options.map((o, n) => <button key={n} className={"opt" + (rs.answers[q.id] === n ? " sel" : "")} onClick={() => choose(q.id, n)}><span className="l">{L[n]}</span><span style={{ flex: 1 }}>{o}</span></button>)}
            </div>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              <textarea className="field" style={{ minHeight: 180 }} value={rs.texts[q.id] ?? ""} onChange={(e) => write(q.id, e.target.value)} placeholder="Escreva aqui com as suas palavras..." aria-label="Sua resposta" />
              <p className="mu" style={{ fontSize: 12 }}>{words} {words === 1 ? "palavra" : "palavras"}. Seu texto fica salvo enquanto você escreve.</p>
            </div>
          )}
        </div>
        <div className="row"><button className="btn2" disabled={cur === 0} onClick={() => setCur(cur - 1)}>Anterior</button><button className="btn" disabled={cur >= qs.length - 1} onClick={() => setCur(cur + 1)}>Próxima</button></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(44px, 1fr))", gap: 6 }}>
          {qs.map((x, k) => <button key={x.t + x.id} aria-label={"Pergunta " + (k + 1)} className={"numbtn" + (k === cur ? " cur" : answered(x) ? " done" : "")} onClick={() => setCur(k)}>{k + 1}</button>)}
        </div>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="mu" style={{ fontSize: 13 }}>{pend} sem resposta</span>
          <button className="btn2" onClick={() => setConfirm("entregar")}>Entregar prova...</button>
        </div>
        <p className="mu" style={{ fontSize: 12 }}>A prova não mostra se você acertou até entregar.</p>
        {confirm === "entregar" && <Confirm title="Entregar a prova agora?" body={`${pend} das ${qs.length} perguntas estão sem resposta e contam zero. Depois de entregar, você não pode mudar as respostas. Ainda restam ${Math.ceil(left / 60)} minutos.`} note={essays > 0 ? `A nota das questões sai na hora. As dissertativas com texto são corrigidas pela IA e usam ${plural(qs.filter((x) => x.t === "e" && (rs.texts[x.id] ?? "").trim().length >= 10).length, "chamada", "chamadas")} da cota.` : "A nota sai na hora, sem gastar a cota de IA."} cta="Entregar prova" danger={false} onCancel={() => setConfirm(null)} onConfirm={() => submit()} />}
        {confirm === "abandonar" && <Confirm title="Abandonar a prova?" body={`Você perde as ${done} respostas dadas e o tempo gasto (${Math.max(1, Math.round((now - rs.start) / 60000))} min). A prova não gera nota nem entra em Suas provas.`} note="As perguntas continuam em Questões e Dissertativas. Abandonar não usa a cota de IA." cta="Abandonar prova" busy={busy} onCancel={() => setConfirm(null)} onConfirm={abandon} />}
        {toastEl}
      </div>
    );
  }

  /* ----- resultado */
  if (view === "result" && detail) {
    const d = detail;
    const wrongQ = d.items.filter((x) => x.t === "q" && x.got === 0).length;
    const rowTxt = (x: ExamResItem) => (x.got === null ? `sem correção` : `${fmt(x.got)} de ${fmt(x.points)}`);
    const rowColor = (x: ExamResItem) => (x.got === null ? "var(--mu)" : x.got >= x.points ? "var(--act)" : x.got === 0 ? "var(--dg)" : "var(--tx)");
    const canGrade = d.items.some((x) => x.t === "e" && x.got === null && lsGet(tk(d.id, x.id)));
    return (
      <div className="cm">
        <div className="cm-top"><div className="row" style={{ gap: 4, flexWrap: "nowrap" }}><button className="more" aria-label="Voltar ao Modo prova" onClick={() => { setView("home"); setDetail(null); }}><Ico d={IC.back} s={20} /></button><h1>Resultado</h1></div></div>
        <div className="stack" style={{ gap: 4 }}>
          <p className="mu">{d.pending > 0 ? "Nota parcial" : "Sua nota"}</p>
          <p style={{ fontSize: 34, fontWeight: 700, color: "var(--act)" }}>{nota(d.grade)} <span style={{ fontSize: 18, color: "var(--mu)", fontWeight: 600 }}>de 10</span></p>
          <p className="mu" style={{ fontSize: 14, lineHeight: 1.5 }}>
            {d.pending > 0 ? `Falta corrigir ${plural(d.pending, "dissertativa", "dissertativas")}; a nota vai mudar. ` : ""}Você fez {fmt(d.earned)} de {fmt(d.total)} pontos em {Math.max(1, Math.round(d.used_seconds / 60))} min. Esta prova está em Suas provas.
          </p>
        </div>
        {gFail && <div className="panel stack" style={{ borderColor: "var(--dg)" }}><FailBox fail={gFail} kept="Seus textos continuam salvos neste aparelho." /></div>}
        {d.pending > 0 && (
          <div className="row">
            <button className="btn" disabled={gBusy || !canGrade} onClick={gradePending}>{gBusy ? "Corrigindo..." : `Corrigir ${plural(d.pending, "dissertativa", "dissertativas")} agora`}</button>
            {!canGrade && <span className="mu" style={{ fontSize: 13 }}>Os textos dessas respostas não estão neste aparelho.</span>}
          </div>
        )}
        <ul className="cm-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {d.items.map((x, k) => {
            const key = x.t + x.id, on = open === key;
            return (
              <li key={key} className="cm-row" style={{ flexDirection: "column", gap: 8 }}>
                <button className="pv-rrow" aria-expanded={on} onClick={() => setOpen(on ? "" : key)}>
                  <span className="pv-num">{k + 1}</span>
                  <span className="tx"><span className="fr">{x.text}</span><span className="me">{kindOf(x.t)}</span></span>
                  <span style={{ fontWeight: 600, color: rowColor(x), whiteSpace: "nowrap" }}>{rowTxt(x)}</span>
                </button>
                {on && x.t === "q" && (
                  <div className="stack" style={{ gap: 6, paddingRight: 8 }}>
                    <p className={x.got ? "ok" : "err"}>Você marcou: {x.chosen !== null && x.chosen >= 0 ? `${L[x.chosen]}. ${x.options[x.chosen]}` : "em branco"}</p>
                    {!x.got && x.correct_index !== null && <p className="ok">Certa: {L[x.correct_index]}. {x.options[x.correct_index]}</p>}
                    {x.explanation && <p className="mu" style={{ lineHeight: 1.5 }}>{x.explanation}</p>}
                  </div>
                )}
                {on && x.t === "e" && <p className="mu" style={{ lineHeight: 1.5, paddingRight: 8 }}>A correção completa desta dissertativa está no histórico dela, em Dissertativas.</p>}
              </li>
            );
          })}
        </ul>
        <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{wrongQ > 0 ? `${plural(wrongQ, "questão errada foi", "questões erradas foram")} para o Caderno de erros. ` : ""}O que você fez entrou no histórico de cada pergunta.</p>
        <div className="cm-btns"><button className="btn2" onClick={() => setRedo(d)}>Refazer esta prova</button><button className="btn" onClick={() => { setView("home"); setDetail(null); }}>Voltar ao Modo prova</button></div>
        {redo && <RedoConfirm n={d.items.length} minutes={d.minutes} busy={rbusy} onCancel={() => setRedo(null)} onConfirm={doRedo} />}
        {toastEl}
      </div>
    );
  }

  /* ----- revisar */
  if (view === "review") {
    const pts = items.reduce((a, x) => a + x.points, 0);
    const cands = [...avail.q, ...avail.e].filter((c) => !items.some((y) => y.t === c.t && y.id === c.id) && (!pickQ.trim() || c.text.toLowerCase().includes(pickQ.trim().toLowerCase())));
    return (
      <div className="cm">
        <div style={{ position: "relative" }}>
          <div className="cm-top">
            <div className="row" style={{ gap: 4, flexWrap: "nowrap", minWidth: 0 }}>
              <button className="more" aria-label="Voltar" onClick={() => { setView("home"); setInfo(""); }}><Ico d={IC.back} s={20} /></button>
              <h1>Revisar a prova</h1>
              <button className="infob" aria-label="Sobre a nota e a ordem" aria-haspopup="dialog" aria-expanded={info === "review"} onClick={() => setInfo(info === "review" ? "" : "review")}><Ico d={IC.info} s={20} /></button>
            </div>
          </div>
          {infoBox("review", "Sobre a nota", [["Como a nota é calculada", "Cada questão vale 1 ponto e cada dissertativa vale o valor dela. A soma é convertida para 10."], ["Ordem", "Use o menu de cada pergunta para mudar a posição. A ordem é a que você vê na hora de fazer a prova."]])}
        </div>
        <p className="mu" style={{ marginTop: -6 }}>{items.length ? `${plural(items.length, "pergunta", "perguntas")} · ${mins} min · vale ${fmt(pts)} ${pts === 1 ? "ponto" : "pontos"}, a nota final vai de 0 a 10` : ""}</p>
        {items.length === 0 ? (
          <div className="stack" style={{ alignItems: "center", textAlign: "center", padding: "20px 0", gap: 8 }}><strong>A prova está vazia</strong><p className="mu">Adicione ao menos uma pergunta para começar.</p></div>
        ) : (
          <div>
            {items.map((x, k) => (
              <div key={x.t + x.id} className="pv-lrow">
                <span className="pv-num">{k + 1}</span>
                <div className="tx"><span className="lft">{x.text}</span><span className="lmt">{kindOf(x.t)} · {ptsTxt(x.points)}</span></div>
                <Dots label={`Mais ações da pergunta ${k + 1}`} items={[
                  ...(k > 0 ? [{ label: "Subir uma posição", onClick: () => move(k, -1) }] : []),
                  ...(k < items.length - 1 ? [{ label: "Descer uma posição", onClick: () => move(k, 1) }] : []),
                  { label: "Trocar por outra", sub: "Sorteia outra do mesmo tipo", onClick: () => swap(k) },
                  { label: "Tirar da prova", sub: "Ela continua nas outras telas", onClick: () => dropItem(k), danger: true },
                ]} />
              </div>
            ))}
          </div>
        )}
        <div><button className="lk" onClick={() => setPick(true)}>+ Adicionar pergunta</button></div>
        <div className="cm-btns"><button className="btn2" disabled={starting || avQ + avD === 0} onClick={sortAgain}>Sortear de novo</button><button className="btn" disabled={items.length === 0 || starting} onClick={start}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Ico d={IC.play} s={16} /> {starting ? "Começando..." : "Começar prova"}</span></button></div>
        {pick && (
          <div className="overlay" onClick={() => setPick(false)}>
            <div className="dialog panel stack cm-dlg" role="dialog" aria-modal="true" aria-labelledby="pv-pk" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><h2 id="pv-pk">Adicionar pergunta</h2><button className="more" aria-label="Fechar" onClick={() => setPick(false)}><Ico d={IC.x} s={18} /></button></div>
              <input className="field" type="search" autoFocus value={pickQ} onChange={(e) => setPickQ(e.target.value)} placeholder="Buscar nas suas perguntas" aria-label="Buscar perguntas" />
              <div className="stack" style={{ gap: 8, maxHeight: "50vh", overflow: "auto" }}>
                {cands.slice(0, 30).map((c) => (
                  <div key={c.t + c.id} className="cm-row" style={{ alignItems: "center" }}>
                    <div className="tx"><span className="fr">{c.text}</span><span className="me">{kindOf(c.t)} · {ptsTxt(c.points)}</span></div>
                    <button className="btn2" onClick={() => addItem(c)}>Adicionar</button>
                  </div>
                ))}
                {cands.length === 0 && <p className="mu" style={{ textAlign: "center", padding: "12px 0" }}>{pickQ.trim() ? "Nenhuma pergunta encontrada." : "Todas as perguntas das fontes marcadas já estão na prova."}</p>}
              </div>
              <p className="mu" style={{ fontSize: 13 }}>Só aparecem perguntas das fontes marcadas que ainda não estão na prova.</p>
            </div>
          </div>
        )}
        {toastEl}
      </div>
    );
  }

  /* ----- início: montar + histórico */
  const hist = list.history;
  const mat = none ? "" : avQ < 4 && avD < 2 ? `Você tem só ${own(avQ, avD)} nas fontes marcadas, porque elas têm pouco conteúdo.` : `Você tem ${own(avQ, avD)} nas fontes marcadas.`;
  return (
    <div className="cm">
      <div style={{ position: "relative" }}>
        <div className="cm-top">
          <div className="row" style={{ gap: 6, flexWrap: "nowrap", minWidth: 0 }}>
            <h1>Modo prova</h1>
            <button className="infob" aria-label="Como funciona o Modo prova" aria-haspopup="dialog" aria-expanded={info === "home"} onClick={() => setInfo(info === "home" ? "" : "home")}><Ico d={IC.info} s={20} /></button>
          </div>
        </div>
        {infoBox("home", "Como funciona o Modo prova", [
          ["De onde vêm as perguntas", "Das suas Questões e Dissertativas, só das fontes marcadas. Nada é criado só para a prova."],
          ["Automático ou Eu monto", "No automático o app escolhe um tamanho razoável e sorteia as perguntas. Em Eu monto, você decide quantas. Nos dois você ajusta tudo antes de começar."],
          ["Nota", "Cada questão vale 1 ponto e cada dissertativa vale o valor dela. A nota final é convertida para 10."],
          ["Histórico", "Cada prova fica salva com nota, data e tempo. Editar ou apagar uma pergunta depois não muda provas antigas."],
          ["Uso de IA", "Montar a prova não gasta IA. Só gasta corrigir as dissertativas e gerar o que faltar, se você pedir."],
        ])}
      </div>
      {ids.length === 0 ? (
        <div className="panel stack" style={{ gap: 8 }}><h2>Marque uma fonte para montar a prova</h2><p className="mu" style={{ lineHeight: 1.55 }}>A prova usa as perguntas das fontes marcadas. Marque ao menos uma fonte na matéria.</p></div>
      ) : none ? (
        <div className="stack" style={{ alignItems: "center", textAlign: "center", padding: "26px 0", gap: 10 }}>
          <span style={{ color: "var(--mu)" }}><Ico d={IC.q} s={28} /></span>
          <h2>Ainda não há perguntas nas fontes marcadas</h2>
          <p className="mu" style={{ lineHeight: 1.55, maxWidth: 420 }}>Marque outra fonte ou crie perguntas em Questões e Dissertativas. Depois é só voltar aqui.</p>
          {onGo && <div className="row" style={{ justifyContent: "center" }}><button className="btn2" onClick={() => onGo("questoes")}>Ir para Questões</button><button className="btn2" onClick={() => onGo("diss")}>Ir para Dissertativas</button></div>}
        </div>
      ) : (
        <>
          <p className="mu" style={{ marginTop: -6 }}>{mat}</p>
          <div className="pv-seg" role="radiogroup" aria-label="Como montar">
            <button role="radio" aria-checked={mode === "auto"} className={mode === "auto" ? "on" : ""} onClick={() => { setMode("auto"); setFill("own"); }}>Automático</button>
            <button role="radio" aria-checked={mode === "hand"} className={mode === "hand" ? "on" : ""} onClick={() => setMode("hand")}>Eu monto</button>
          </div>
          <div className="stack" style={{ gap: 0 }}>
            {mode === "hand" && (
              <>
                <Stepper label="Questões" v={nq} min={0} max={40} on={setNq} other={nd} />
                <Stepper label="Dissertativas" v={nd} min={0} max={10} on={setNd} other={nq} />
              </>
            )}
            <div className="pv-setr"><span>Tempo</span>
              <div className="pv-seg" role="radiogroup" aria-label="Tempo da prova">
                {[30, 60, 90].map((n) => <button key={n} role="radio" aria-checked={mins === n} className={mins === n ? "on" : ""} onClick={() => setMins(n)}>{n} min</button>)}
              </div>
            </div>
          </div>
          {warn && (
            <div className="stack" style={{ gap: 6 }}>
              <p style={{ color: "var(--wn)", fontWeight: 600, lineHeight: 1.45 }}>{[missQ ? `Você pediu ${plural(nq, "questão", "questões")} e tem ${avQ}` : "", missD ? `pediu ${plural(nd, "dissertativa", "dissertativas")} e tem ${avD}` : ""].filter(Boolean).join("; ").replace(/^p/, (c) => c.toUpperCase()) + "."}</p>
              <div className="pv-rdl" role="radiogroup" aria-label="Como seguir">
                <button className={"pv-rdo" + (fill === "own" ? " on" : "")} role="radio" aria-checked={fill === "own"} onClick={() => setFill("own")}><i /><span><b>Fazer a prova com o que tenho</b><small>A prova sai com {own(ownQ, ownD)}. Não gasta IA.</small></span></button>
                <button className={"pv-rdo" + (fill === "ai" ? " on" : "")} role="radio" aria-checked={fill === "ai"} onClick={() => setFill("ai")}><i /><span><b>Gerar o que falta com IA</b><small>A IA cria {needTxt} a partir das fontes marcadas. Usa {plural(aiCalls, "chamada", "chamadas")} da cota.</small></span></button>
              </div>
            </div>
          )}
          <div className="pv-bsec">
            <button className="btn" disabled={mode === "hand" && nq + nd === 0} onClick={buildNow}>Montar prova</button>
            <p className="pv-hint">{mode === "auto" ? "O app escolhe o tamanho e sorteia as perguntas. Você revisa antes de começar." : "Você revisa e reordena as perguntas antes de começar."}</p>
          </div>
        </>
      )}

      <div className="pv-hsec">
        {hsel.on ? <SelBar sel={hsel} one="selecionada" many="selecionadas" /> : (
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8 }}>
            <h2>Suas provas {hist.length > 0 && <small>{hist.length}</small>}</h2>
            {hist.length > 1 && <SelBtn sel={hsel} label="Selecionar provas" />}
          </div>
        )}
        {hist.length === 0 ? (
          <div className="stack" style={{ alignItems: "center", textAlign: "center", padding: "22px 0", gap: 8, borderRadius: 16, background: "var(--s1)" }}>
            <span style={{ color: "var(--mu)" }}><Ico d={IC.pv} s={26} /></span><strong>Você ainda não fez provas</strong>
            <p className="mu" style={{ lineHeight: 1.5, maxWidth: 320 }}>A primeira que você fizer aparece aqui, com nota, data e tempo.</p>
          </div>
        ) : hsel.on ? (
          <ul className="cm-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {hist.map((h) => (
              <li key={h.id} {...selRow(hsel, h.id, "Prova de " + dayTxt(h.finished_at))}>
                <Ck />
                <div className="tx"><span className="fr">{dayTxt(h.finished_at)} · nota {nota(h.grade)}</span><span className="me">{plural(h.nq + h.nd, "pergunta", "perguntas")} · {Math.max(1, Math.round(h.used_seconds / 60))} min</span></div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="pv-hlist">
            {hist.map((h) => (
              <div key={h.id} className="pv-hcard">
                <button className="pv-hmain" aria-label={`Abrir a prova de ${dayTxt(h.finished_at)}, nota ${nota(h.grade)}`} onClick={() => openResult(h.id)}>
                  <span className="pv-bad">{nota(h.grade)}</span>
                  <span className="tx"><b>{dayTxt(h.finished_at)}</b><span>{plural(h.nq + h.nd, "pergunta", "perguntas")} · {Math.max(1, Math.round(h.used_seconds / 60))} min{h.pending > 0 ? " · falta corrigir" : ""}</span></span>
                </button>
                <Dots label={`Mais ações da prova de ${dayTxt(h.finished_at)}`} items={[
                  { label: "Refazer esta prova", sub: "Mesmas perguntas, nova tentativa", onClick: () => setRedo(h) },
                  { label: "Apagar prova...", sub: "Perde a nota e as respostas dessa prova", onClick: () => setDel(h), danger: true },
                ]} />
              </div>
            ))}
          </div>
        )}
      </div>

      <SelAct sel={hsel} noun={["prova", "provas"]} onDel={() => setDelMany(true)} />
      {delMany && (
        <Confirm title={`Apagar ${plural(hsel.n, "prova", "provas")}?`} cta={"Apagar " + hsel.n} busy={rbusy} note="Não dá para desfazer. Apagar não usa a cota de IA."
          body={<p>Você perde a nota, as respostas e a revisão {hsel.n === 1 ? "dessa prova" : "dessas provas"}. As perguntas continuam em Questões e Dissertativas, com o histórico de cada uma.</p>}
          onCancel={() => !rbusy && setDelMany(false)}
          onConfirm={async () => {
            setRbusy(true);
            const r = await forMany(hsel.picked, (x) => api.examDelete(x));
            r.ok.forEach((x) => lsSet(rk(x), null));
            say(r.fail ? `${plural(r.ok.length, "prova apagada", "provas apagadas")}. ${r.fail} não deu para apagar.` : plural(r.ok.length, "prova apagada", "provas apagadas"));
            if (!r.fail) hsel.stop();
            setRbusy(false); setDelMany(false); load(false);
          }} />
      )}
      {del && (
        <Confirm title="Apagar esta prova?"
          body={<><p className="cm-q">Prova de {dayTxt(del.finished_at)} · {plural(del.nq + del.nd, "pergunta", "perguntas")} · {Math.max(1, Math.round(del.used_seconds / 60))} min · nota {nota(del.grade)}</p><p style={{ marginTop: 8 }}>Você perde a nota {nota(del.grade)}, as respostas dessa prova e a revisão dela. {del.nq + del.nd === 1 ? "A pergunta continua" : `As ${del.nq + del.nd} perguntas continuam`} em Questões e Dissertativas, e o que você acertou e errou nelas continua no histórico de cada uma. {hist.length - 1 === 0 ? "Esta é a única prova que você tem." : hist.length - 1 === 1 ? "A outra prova não muda." : `As outras ${hist.length - 1} provas não mudam.`}</p></>}
          note="Não dá para desfazer. Apagar não usa a cota de IA." cta="Apagar prova" busy={rbusy} onCancel={() => setDel(null)} onConfirm={doDelete} />
      )}
      {redo && <RedoConfirm n={"nq" in redo ? redo.nq + redo.nd : redo.items.length} minutes={"minutes" in redo ? redo.minutes : mins} busy={rbusy} onCancel={() => setRedo(null)} onConfirm={doRedo} />}
      {ai && (
        <div className="overlay" onClick={() => ai !== "busy" && setAi("")}>
          <div className="dialog panel stack cm-dlg" role="alertdialog" aria-modal="true" aria-labelledby="pv-ai" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <h2 id="pv-ai">Gerar o que falta com IA</h2>
            {ai === "confirm" && (
              <>
                <p style={{ lineHeight: 1.55 }}>A IA lê as <strong>{plural(ids.length, "fonte marcada", "fontes marcadas")}</strong> e cria <strong>{needTxt}</strong> {missQ + missD === 1 ? "nova" : "novas"}. Elas ficam salvas em Questões e Dissertativas e entram nesta prova. As suas perguntas atuais não mudam.</p>
                <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>Usa {plural(aiCalls, "chamada", "chamadas")} da sua cota de IA. Pode levar até 1 minuto.</p>
                <div className="cm-btns"><button className="btn" autoFocus onClick={() => setAi("")}>Cancelar</button><button className="btn2" onClick={aiGo}>Gerar e montar</button></div>
              </>
            )}
            {ai === "busy" && <Busy text={`Criando ${needTxt}...`} hint="Pode levar até 1 minuto. Se o Gemini demorar, o Engram tenta a NVIDIA sozinho. Nada muda até terminar." />}
            {ai === "part" && (
              <>
                <p style={{ lineHeight: 1.55 }}>{aiMsg}</p>
                <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>A IA só cria o que está nas fontes. Para ter mais, adicione fontes ou escreva à mão.</p>
                <div className="cm-btns"><button className="btn" onClick={() => { setAi(""); setView("review"); }}>Ver a prova</button></div>
              </>
            )}
            {ai === "err" && aiFail && (
              <>
                <FailBox fail={aiFail} kept="Nada foi criado. Você ainda pode fazer a prova com o que tem." />
                <div className="cm-btns"><button className="btn" autoFocus onClick={() => setAi("")}>Fechar</button><button className="btn2" onClick={aiGo}>Tentar de novo</button></div>
              </>
            )}
          </div>
        </div>
      )}
      {toastEl}
    </div>
  );
}

const mmsMin = (m: number) => m * 60;

function RedoConfirm({ n, minutes, busy, onCancel, onConfirm }: { n: number; minutes: number; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  return <Confirm title="Refazer esta prova?" body={`Começa agora uma nova tentativa com as mesmas ${n} perguntas e ${minutes} min. A nota antiga continua em Suas provas.`} note="Refazer não usa a cota de IA. Só as dissertativas, ao entregar." cta="Começar nova tentativa" danger={false} busy={busy} onCancel={onCancel} onConfirm={onConfirm} />;
}

function Stepper({ label, v, min, max, on, other }: { label: string; v: number; min: number; max: number; on: (n: number) => void; other: number }) {
  const lowest = Math.max(min, other === 0 ? 1 : min);
  return (
    <div className="pv-setr"><span>{label}</span>
      <div className="pv-stp">
        <button className={v <= lowest ? "off" : ""} aria-label={"Menos " + label.toLowerCase()} onClick={() => on(Math.max(lowest, v - 1))}>−</button>
        <b aria-live="polite">{v}</b>
        <button className={v >= max ? "off" : ""} aria-label={"Mais " + label.toLowerCase()} onClick={() => on(Math.min(max, v + 1))}>+</button>
      </div>
    </div>
  );
}
