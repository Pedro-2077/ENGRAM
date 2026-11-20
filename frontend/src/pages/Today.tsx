import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as RKE } from "react";
import { go } from "../router";
import { COLORS, Ico, plural } from "../components";
import { LANG } from "./Ingles";
import { todayApi, TodayData, TodayTask } from "../todayApi";
import "./today.css";
import { isOffline, notify, REVIEW_NEEDS_NET, useNet } from "../offline";

/* ícones */
const START = "M7 12h10 M13 8l4 4-4 4";
const BOOK = "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 19V5";
const CHECK = "M5 12.5l4.5 4.5L19 7.5";
const PEOPLE = "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1 M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M21 19v-1a4 4 0 0 0-3-3.9 M15.5 3.1a3.5 3.5 0 0 1 0 6.8";
const CAL = "M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4";
const FLAME = "M12 3c1 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-2 1-3 1.5-4 .5 1.5 1.5 2 2 2C11 7 11.5 5 12 3z M9 17.5a3 3 0 0 0 6 0";
const ERRS = "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h11";
const TCOLORS = ["#7c6cf0", "#2f9e8f", "#d9822b", "#3b82c4", "#d0577a", "#8a9a2b"]; // mesmas cores das capas das Turmas

/* teia do fundo (o mesmo desenho da capa das Turmas, espalhado pelo card) */
const WEB_D = "M-11 5L109 1 M-11 5L72 106 M109 1L202 14 M109 1L72 106 M109 1L129 98 M202 14L273 20 M273 20L372 17 M372 17L474 2 M474 2L458 109 M595 34L677 8 M595 34L553 96 M595 34L624 102 M677 8L624 102 M808 40L905 15 M808 40L761 112 M808 40L839 119 M905 15L1029 0 M905 15L947 106 M1029 0L1068 124 M72 106L129 98 M72 106L-15 213 M239 129L331 119 M239 129L214 201 M331 119L329 193 M458 109L553 96 M458 109L479 210 M553 96L624 102 M761 112L839 119 M839 119L947 106 M839 119L823 202 M947 106L1068 124 M1068 124L1005 208 M-15 213L102 227 M102 227L70 325 M102 227L148 312 M214 201L224 314 M329 193L395 221 M395 221L479 210 M395 221L359 327 M479 210L572 217 M479 210L469 296 M572 217L621 303 M716 213L823 202 M716 213L730 288 M823 202L912 214 M912 214L1005 208 M912 214L928 294 M1005 208L1043 321 M70 325L148 312 M148 312L224 314 M359 327L469 296 M469 296L543 312 M543 312L621 303 M730 288L824 317 M824 317L928 294 M928 294L1043 321";
const WEB_DOTS: [number, number, number][] = [[-11,5,3],[109,1,4],[202,14,5],[273,20,5],[372,17,6],[474,2,4],[595,34,4],[677,8,5],[808,40,6],[905,15,9],[1029,0,4],[72,106,5],[129,98,4],[239,129,5],[331,119,4],[458,109,4],[553,96,3],[624,102,4],[761,112,4],[839,119,4],[947,106,4],[1068,124,3],[-15,213,5],[102,227,6],[214,201,4],[329,193,4],[395,221,4],[479,210,3],[572,217,4],[716,213,5],[823,202,6],[912,214,4],[1005,208,6],[70,325,6],[148,312,4],[224,314,4],[359,327,6],[469,296,6],[543,312,3],[621,303,5],[730,288,6],[824,317,5],[928,294,5],[1043,321,5]];
const WEB_BIG: [number, number] = [905, 15];

function Web() {
  return (
    <svg className="hj-web" viewBox="0 0 1000 330" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="hjwg" cx=".85" cy=".1" r="1"><stop offset="0" stopColor="#fff" stopOpacity="1" /><stop offset=".55" stopColor="#fff" stopOpacity=".35" /><stop offset="1" stopColor="#fff" stopOpacity=".08" /></radialGradient>
        <mask id="hjwm"><rect width="1000" height="330" fill="url(#hjwg)" /></mask>
      </defs>
      <g mask="url(#hjwm)">
        <path d={WEB_D} stroke="currentColor" strokeOpacity=".22" strokeWidth="1.5" fill="none" />
        <g fill="currentColor" fillOpacity=".38">{WEB_DOTS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}</g>
        <circle className="hj-wring" cx={WEB_BIG[0]} cy={WEB_BIG[1]} r="19" fill="none" stroke="currentColor" strokeOpacity=".4" strokeWidth="2.5" style={{ transformOrigin: `${WEB_BIG[0]}px ${WEB_BIG[1]}px` }} />
      </g>
    </svg>
  );
}

/* trilha do dia: Início → (Matérias) → (Inglês) → Tudo em dia. Só aparecem as etapas que a pessoa tem. */
export type Stage = { key: string; icon: string; t: string; s: string; tip?: string; go?: () => void };
const BURST = [[0, -46], [33, -33], [46, 0], [33, 33], [0, 46], [-33, 33], [-46, 0], [-33, -33], [20, -42], [42, 20], [-20, 42], [-42, -20]];
const layout = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [14 + (572 * i) / Math.max(1, n - 1), i % 2 === 0 ? 96 : 36]);

function Trail({ f, done, burst, stages }: { f: number; done: boolean; burst: boolean; stages: Stage[] }) {
  const [hov, setHov] = useState(-1);
  const n = stages.length, N = n - 1;
  const P = layout(n);
  const D = "M" + P.map(([x, y]) => x + " " + y).join(" L");
  const at = (v: number): [number, number] => {
    if (v >= 1) return P[N];
    const k = Math.min(N - 1, Math.floor(v * N)), t = v * N - k;
    return [P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t];
  };
  const cur = done ? -1 : Math.min(N, Math.floor(f * N + 1e-6) + 1);
  const cls = (j: number) => (f >= j / N - 0.001 ? "on" : "") + (j === cur ? " cur" : "") + (stages[j].go ? " go" : "") + (j === hov ? " hov" : "");
  const [dx, dy] = at(f);
  const off = (100 * (1 - f)).toFixed(2);
  const pct = (x: number) => ((x + 20) / 640) * 100;
  const tipJ = hov >= 0 && stages[hov]?.tip ? hov : -1;
  return (
    <div className="hj-tr">
      <div className="hj-sw">
        <svg className="hj-svg" viewBox="-20 8 640 118">
          <defs>
            <linearGradient id="hjg" x1="0" x2="1"><stop offset="0" style={{ stopColor: "var(--ac)" }} /><stop offset="1" style={{ stopColor: "var(--hj-end)" }} /></linearGradient>
            <linearGradient id="hjok" x1="0" x2="1"><stop offset="0" style={{ stopColor: "var(--ok)" }} /><stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--ok) 55%, #fff)" }} /></linearGradient>
            <mask id="hjm" maskUnits="userSpaceOnUse"><path d={D} pathLength={100} fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" className="hj-mk" style={{ strokeDasharray: 100, strokeDashoffset: off }} /></mask>
          </defs>
          <path d={D} className="hj-base" />
          <path d={D} pathLength={100} className="hj-prog" style={{ strokeDashoffset: off }} />
          {!done && <path d={D} pathLength={100} className="hj-beam" mask="url(#hjm)" />}
          {P.map(([x, y], j) => {
            const st = stages[j];
            const act = st.go ? { role: "button", tabIndex: 0, "aria-label": st.tip, onClick: st.go, onKeyDown: (e: RKE) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); st.go!(); } }, onMouseEnter: () => setHov(j), onMouseLeave: () => setHov(-1), onFocus: () => setHov(j), onBlur: () => setHov(-1) } : { "aria-hidden": true };
            return (
              <g key={st.key} className={"hj-n " + cls(j)} transform={`translate(${x} ${y})`} {...act}>
                <circle r="26" className="hj-halo" /><circle r="26" className="hj-halo h2" />
                <g className="hj-nz"><circle r="17" className="hj-nb" /><circle r="26" className="hj-hit" />
                  <g transform="translate(-9 -9) scale(.75)" className="hj-ni"><path d={st.icon} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></g></g>
              </g>
            );
          })}
          {burst && <g transform={`translate(${P[N][0]} ${P[N][1]})`} aria-hidden="true">{BURST.map(([x, y], k) => <circle key={k} r="3.4" className="hj-p" style={{ ["--dx" as string]: x + "px", ["--dy" as string]: y + "px", animationDelay: k * 0.03 + "s" }} />)}</g>}
          <circle cx={dx} cy={dy} r="6" className="hj-dot" aria-hidden="true" />
        </svg>
        {tipJ >= 0 && <span className="hj-tip" role="tooltip" style={{ left: pct(P[tipJ][0]) + "%", top: ((P[tipJ][1] - 8) / 118) * 100 + "%" }}>{stages[tipJ].tip}</span>}
      </div>
      <div className="hj-lbls">
        {stages.map((st, j) => {
          const left = j === 0 ? "0%" : j === N ? "100%" : pct(P[j][0]) + "%";
          return st.go
            ? <button type="button" key={st.key} className={cls(j)} style={{ left }} onClick={st.go} onMouseEnter={() => setHov(j)} onMouseLeave={() => setHov(-1)} tabIndex={-1}><b>{st.t}</b><small>{st.s}</small></button>
            : <span key={st.key} className={cls(j)} style={{ left }}><b>{st.t}</b><small>{st.s}</small></span>;
        })}
      </div>
    </div>
  );
}

/* datas */
const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const hm = (d: Date) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
const dayDiff = (d: Date) => { const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(d); b.setHours(0, 0, 0, 0); return Math.round((b.getTime() - a.getTime()) / 86400000); };
const dayWord = (d: Date) => { const n = dayDiff(d); return n === 0 ? "hoje" : n === 1 ? "amanhã" : n > 1 && n < 7 ? WD[d.getDay()] : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); };
function dueInfo(t: TodayTask) {
  const d = new Date(t.due_at);
  if (d.getTime() < Date.now()) return { short: "atrasada", long: "atrasada desde " + dayWord(d) + ", " + hm(d), late: true };
  const n = dayDiff(d);
  const left = n <= 0 ? "é hoje" : n === 1 ? "falta 1 dia" : "faltam " + n + " dias";
  return { short: "entrega " + dayWord(d) + ", " + hm(d), long: dayWord(d) + ", " + hm(d) + " · " + left, late: false };
}
const nextLbl = (iso: string | null) => { if (!iso) return "Nada agendado ainda"; const d = new Date(iso); return "Volta " + dayWord(d) + " às " + hm(d); };
const fullDate = () => { const s = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }); return s.charAt(0).toUpperCase() + s.slice(1).replace("-feira", ""); };

const FKEY = "engram.hoje.trilha";
const readF = () => { try { const v = Number(sessionStorage.getItem(FKEY)); return isNaN(v) ? 0 : v; } catch { return 0; } };

export function Today() {
  const net = useNet();
  const off = net.state === "off" || net.state === "erro";
  const [d, setD] = useState<TodayData | null>(null);
  const [err, setErr] = useState("");
  const [shownF, setShownF] = useState(readF);
  const [burst, setBurst] = useState(false);
  const first = useRef(true);

  const load = useCallback((quiet = false) => {
    if (!quiet) setErr("");
    todayApi.get().then((x) => { setD(x); setErr(""); }).catch((e) => { if (!quiet) setErr((e as Error).message); });
  }, []);
  useEffect(() => {
    load();
    // cartões que venceram depois (ex.: um "Errei" de 10 min) aparecem sem precisar sair da tela
    const h = window.setInterval(() => { if (!document.hidden) load(true); }, 60000);
    return () => window.clearInterval(h);
  }, [load]);

  // números do dia
  const remMat = d ? d.mat_due : 0;
  const remEn = d ? d.en.words_due + d.en.sentences_due : 0;
  const rem = remMat + remEn;
  const doneN = d ? d.done_mat + d.done_en : 0;
  const hasMat = !!d && (d.materias.length > 0 || d.mat_due > 0 || d.done_mat > 0);
  const hasEnT = !!d && (d.en.texts > 0 || d.en.words > 0 || d.done_en > 0);
  // cada etapa do meio é um trecho da trilha: a bolinha anda nele conforme você revisa aquela parte
  const work = [hasMat && { rem: remMat, done: d ? d.done_mat : 0 }, hasEnT && { rem: remEn, done: d ? d.done_en : 0 }].filter(Boolean) as { rem: number; done: number }[];
  let f = 1;
  for (let i = 0; i < work.length; i++) { if (work[i].rem > 0) { f = (i + work[i].done / (work[i].done + work[i].rem)) / (work.length + 1); break; } }
  if (!d) f = 0;

  // a trilha anda do ponto em que estava (quando você volta de uma revisão) até o ponto de agora
  useEffect(() => {
    if (!d) return;
    const prev = readF();
    const h = window.setTimeout(() => {
      setShownF(f);
      if (f >= 1 && prev < 1 && (prev > 0 || !first.current)) setBurst(true); // terminou agora: explosão de pontos
      first.current = false;
      try { sessionStorage.setItem(FKEY, String(f)); } catch { /* */ }
    }, 120);
    return () => window.clearTimeout(h);
  }, [d, f]);

  if (err && !d) {
    return (
      <div className="hj-page">
        <div className="panel stack" role="alert" style={{ gap: 12, borderColor: "var(--dg)" }}>
          <h2>Não deu para abrir o Hoje</h2>
          <p className="mu" style={{ lineHeight: 1.55 }}>{err}</p>
          <div><button className="btn" onClick={() => load()}>Tentar de novo</button></div>
        </div>
      </div>
    );
  }
  if (!d) {
    return (
      <div className="hj-page" aria-busy="true">
        <div className="hj-hero hj-skh"><div className="sk" style={{ width: 70, height: 12 }} /><div className="sk" style={{ width: 260, height: 26, marginTop: 10 }} /><div className="sk" style={{ height: 110, marginTop: 22 }} /><div className="sk" style={{ width: 160, height: 18, marginTop: 18 }} /></div>
        <div className="hj-st">{[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 96, borderRadius: 14 }} />)}</div>
        <div className="sk" style={{ height: 120, borderRadius: 12 }} />
      </div>
    );
  }

  const hasEn = d.en.texts > 0 || d.en.words > 0;
  const empty = d.sources === 0 && d.materias.length === 0 && !hasEn && d.tasks.length === 0;
  if (empty) {
    return (
      <div className="hj-page">
        <div><p className="mono">HOJE</p><h1 style={{ marginTop: 6 }}>Bem-vindo ao Engram</h1><p className="mu" style={{ marginTop: 8 }}>Comece enviando uma Fonte: um PDF, um slide em texto ou um resumo seu.</p></div>
        <div className="panel stack">
          <h2>Sua primeira Fonte</h2>
          <p className="mu">O Engram lê o texto, monta o resumo por assunto e cria flashcards com revisão espaçada.</p>
          <div><button className="btn" onClick={() => go("/materias")}>Adicionar Fonte</button></div>
        </div>
      </div>
    );
  }

  const allDone = rem === 0;
  const study = () => { if (isOffline()) { notify(REVIEW_NEEDS_NET); return; } go(d.mat_due + d.en.words_due > 0 ? "/estudar" : "/ingles/revisar/hoje"); };
  const enGo = () => go(d.en.words_due > 0 ? "/estudar/en" : d.en.sentences_due > 0 ? "/ingles/revisar/hoje" : "/ingles");
  const stages: Stage[] = [
    { key: "ini", icon: START, t: "Início", s: plural(doneN, "feito", "feitos") },
    ...(hasMat ? [{ key: "mat", icon: BOOK, t: "Matérias", s: remMat ? plural(remMat, "cartão", "cartões") : "em dia", tip: remMat ? "Revisar as matérias · " + remMat : "Abrir Matérias", go: () => go(remMat ? "/estudar/materias" : "/materias") }] : []),
    ...(hasEnT ? [{ key: "en", icon: LANG, t: "Inglês", s: remEn ? plural(remEn, "item", "itens") : "em dia", tip: remEn ? "Revisar o Inglês · " + remEn : "Abrir Inglês", go: enGo }] : []),
    { key: "fim", icon: CHECK, t: "Tudo em dia", s: rem ? "faltam " + rem : "pronto" },
  ];
  const revLbl = [remMat ? plural(remMat, "cartão", "cartões") : "", d.en.sentences_due ? plural(d.en.sentences_due, "frase", "frases") : "", d.en.words_due ? plural(d.en.words_due, "palavra", "palavras") : ""].filter(Boolean).join(" · ");
  const nx = d.tasks[0];
  // caderno de erros: só aparece quando tem erro; com uma matéria só, abre direto os erros dela
  const errN = (d.errors || []).reduce((a, e) => a + e.n, 0);
  const errOne = (d.errors || []).length === 1 ? d.errors[0] : null;
  const errWhere = errOne ? errOne.name : (d.errors || []).length > 1 ? plural(d.errors.length, "matéria", "matérias") : "";
  const errGo = () => go(errOne && errOne.materia_id ? "/materia/" + errOne.materia_id + "/erros" : "/caderno");
  const nxi = nx ? dueInfo(nx) : null;
  let dl = 0;
  const delay = () => ({ animationDelay: (dl++ * 60 + 220) + "ms" });

  return (
    <div className="hj-page">
      <section className={"hj-hero" + (allDone ? " done" : "")} aria-label="Seu dia">
        <Web />
        <span className="hj-glow" aria-hidden="true" />
        <div className="hj-top"><p className="mono">HOJE</p><h1 className="hj-h1">{fullDate()}</h1></div>
        <Trail f={shownF} done={allDone && shownF >= 1} burst={burst} stages={stages} />
        <div className="hj-foot">
          <span className="mu"><b style={{ color: "var(--tx)" }}>{doneN} de {doneN + rem}</b> feitos hoje</span>
          {!allDone
            ? <button type="button" className={"btn hj-go" + (off ? " dimx" : "")} onClick={study}><span>Estudar agora</span><span className="hj-gn">{rem}</span></button>
            : <p className="mu hj-tudo">Você revisou tudo o que venceu hoje.</p>}
        </div>
      </section>

      <div className="hj-st">
        <div className="hj-c">
          <span className="mono">PARA REVISAR</span>
          {!allDone
            ? <><div className="hj-v"><b>{rem}</b><span className="mu">hoje</span></div><p className="mu hj-m">{revLbl}</p></>
            : <><div className="hj-v ok"><Ico d={CHECK} s={18} /><b>Em dia</b></div><p className="mu hj-m">{nextLbl(d.next_due)}</p></>}
        </div>
        {nx && nxi ? (
          <button type="button" className="hj-c hj-nx" onClick={() => go("/turmas/" + nx.turma_id)} aria-label={"Próxima entrega: " + nx.title + ", " + nxi.long}>
            <span className="mono">PRÓXIMA ENTREGA</span>
            <span className="hj-t">{nx.title}</span>
            <span className={"hj-due2" + (nxi.late ? " late" : "")}><Ico d={CAL} s={13} />{nxi.long}</span>
          </button>
        ) : (
          <div className="hj-c hj-nx"><span className="mono">PRÓXIMA ENTREGA</span><span className="hj-t mu">Nada para entregar</span></div>
        )}
        <div className="hj-c">
          <span className="mono">SEQUÊNCIA</span>
          <div className="hj-v"><b className="hj-fl"><Ico d={FLAME} s={16} />{d.streak}</b><span className="mu">{d.streak === 1 ? "dia" : "dias"}</span></div>
          <div className="hj-wk" aria-label="Dias estudados nesta semana">
            {["S", "T", "Q", "Q", "S", "S", "D"].map((l, j) => <span key={j} className={(d.week[j] ? "on" : "") + (j === d.weekday ? " hj-today" : "")}>{l}</span>)}
          </div>
        </div>
      </div>

      <div className="hj-groups">
        {(d.materias.length > 0 || errN > 0) && (
          <div className="hj-g">
            <div className="hj-gh"><span className="mono">MATÉRIAS</span><span className="hj-gc">{remMat ? plural(remMat, "cartão", "cartões") : "em dia"}{errN > 0 && " · " + plural(errN, "erro", "erros")}</span></div>
            <div className="ex-ol" role="list">
              {d.materias.map((m) => (
                <Row key={m.id} style={delay()} bg={COLORS[m.color % COLORS.length]} icon={BOOK} title={m.name} meta={m.due ? plural(m.due, "cartão", "cartões") : "nada para hoje"}
                  open={() => go("/materia/" + m.id)} btn={m.due ? ["Revisar", () => go("/estudar/m/" + m.id)] : null} />
              ))}
              {errN > 0 && <Row style={delay()} bg="#5b5f7a" icon={ERRS} title="Caderno de erros" meta={errN + " para refazer" + (errWhere ? " · " + errWhere : "")}
                open={errGo} btn={["Refazer", errGo]} />}
            </div>
          </div>
        )}
        {hasEn && (
          <div className="hj-g">
            <div className="hj-gh"><span className="mono">INGLÊS</span><span className="hj-gc">{remEn ? plural(remEn, "item", "itens") : "em dia"}</span></div>
            <div className="ex-ol" role="list">
              {d.en.texts > 0 && <Row style={delay()} bg="#2f9e8f" icon={LANG} title="Frases dos textos" meta={d.en.sentences_due ? plural(d.en.sentences_due, "frase", "frases") + " para revisar" : "nada para hoje"}
                open={() => go("/ingles")} btn={d.en.sentences_due ? ["Revisar", () => go("/ingles/revisar/hoje")] : null} />}
              {d.en.words > 0 && <Row style={delay()} bg="#3aa6a0" icon={LANG} title="Palavras guardadas" meta={d.en.words_due ? plural(d.en.words_due, "palavra", "palavras") + " para revisar" : "nada para hoje"}
                open={() => go("/ingles/palavras")} btn={d.en.words_due ? ["Revisar", () => go("/estudar/en")] : null} />}
            </div>
          </div>
        )}
        {d.tasks.length > 0 && (
          <div className="hj-g">
            <div className="hj-gh"><span className="mono">PARA ENTREGAR</span><span className="hj-gc">{plural(d.tasks.length, "atividade", "atividades")}</span></div>
            <div className="ex-ol" role="list">
              {d.tasks.map((t) => { const i = dueInfo(t); return (
                <Row key={t.id} style={delay()} bg={TCOLORS[t.color % TCOLORS.length]} icon={PEOPLE} title={t.title} meta={"Turma " + t.turma}
                  due={[i.short, i.late]} open={() => go("/turmas/" + t.turma_id)} btn={["Abrir", () => go("/turmas/" + t.turma_id)]} />
              ); })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ bg, icon, title, meta, due, btn, open, style }: { bg: string; icon: string; title: string; meta: string; due?: [string, boolean]; btn: [string, () => void] | null; open: () => void; style: CSSProperties }) {
  const { state } = useNet();
  const needsNet = (state === "off" || state === "erro") && !!btn && (btn[0] === "Revisar" || btn[0] === "Refazer"); // sem internet, revisar ainda não dá (fase 1)
  return (
    <div className="ex-li hj-li" role="listitem" style={style}>
      <span className="hj-ic" style={{ background: bg }}><Ico d={icon} s={18} /></span>
      <button type="button" className="ex-lt" onClick={open}>
        <span className="ex-ltt">{title}</span>
        <span className="mu ex-meta">{meta}{due && <span className={"hj-due hj-due-m" + (due[1] ? " late" : "")}> · {due[0]}</span>}</span>
      </button>
      {due && <span className={"hj-due" + (due[1] ? " late" : "")}><Ico d={CAL} s={13} />{due[0]}</span>}
      {btn ? <button type="button" className={"btn2 hj-rb" + (needsNet ? " dimx" : "")} onClick={needsNet ? () => notify(REVIEW_NEEDS_NET) : btn[1]}>{btn[0]}</button> : <span className="hj-okb"><Ico d={CHECK} s={14} />Em dia</span>}
    </div>
  );
}
