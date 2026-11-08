import { ReactNode, useEffect, useRef, useState } from "react";
import { api, Source, Study } from "../api";
import { go, MateriaTool } from "../router";
import { AddSource } from "../AddSource";
import { MateriaForm } from "../MateriaForm";
import { CheckBox, Confirm, Dots, Ico, IC, ToolHead, plural, sameSet, selectedIds, useMateria, usage } from "../components";
import { loseText } from "./Materias";
import { TutorPanel } from "./MateriaTutor";
import { EstudoTool } from "./MateriaEstudo";
import { CartoesTool } from "./MateriaCartoes";
import { FonteReader } from "./MateriaFonte";
import { Pesquisa } from "./MateriaPesquisa";
import { ProvaTool } from "./MateriaProva";
import { DissertativasTool } from "./MateriaDissertativas";
import { QuestoesTool } from "./MateriaQuestoes";
import { Notebook } from "./Notebook";
import { call } from "../en/cardsApi";

type Id = "tutor" | "fontes" | "estudio";
type Dock = "closed" | "open" | "pin";
type Layout = { dock: Record<"fontes" | "estudio", Dock>; order: Id[]; w: Record<Id, number> };
const DEF: Layout = { dock: { fontes: "closed", estudio: "pin" }, order: ["fontes", "tutor", "estudio"], w: { tutor: 620, fontes: 320, estudio: 380 } };
const LK = "engram.materia.layout3";
const ERRS = "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h11";
const TOOLS: MateriaTool[] = ["resumo", "cartoes", "questoes", "diss", "prova", "fonte", "pesquisa", "erros"];
const TIC: Record<string, string> = { resumo: IC.res, cartoes: IC.cards, questoes: IC.q, diss: IC.ed, prova: IC.pv, fonte: IC.fon, pesquisa: IC.web, erros: ERRS };
const TTL: Record<string, string> = { resumo: "Resumo", cartoes: "Cartões", questoes: "Questões", diss: "Dissertativas", prova: "Modo prova", fonte: "Fonte", pesquisa: "Pesquisa livre", erros: "Erros" };
const THEAD: Record<string, { eyebrow: string; title: string; sub: string }> = {
  questoes: { eyebrow: "QUESTÕES", title: "Treine com múltipla escolha", sub: "Questões feitas só com as fontes marcadas. Cada resposta mostra de onde veio." },
  diss: { eyebrow: "DISSERTATIVAS", title: "Escreva e seja corrigido", sub: "Escreva com as suas palavras e a IA corrige usando só as fontes marcadas." },
  pesquisa: { eyebrow: "PESQUISA LIVRE", title: "Pergunte à internet", sub: "Busca na web, com os sites para você conferir. Não usa as fontes marcadas." },
  prova: { eyebrow: "MODO PROVA", title: "Faça uma prova com tempo", sub: "Questões das fontes marcadas, sem ajuda e sem ver a resposta até o fim." },
};
const KIND: Record<string, string> = { pesquisa: "PESQUISA NA WEB", texto: "TEXTO", pdf: "PDF", arquivo: "ARQUIVO" };
const MIN_W = 280;

function loadLayout(): Layout {
  try {
    const j = JSON.parse(localStorage.getItem(LK) || "null");
    const okOrder = j && Array.isArray(j.order) && j.order.length === 3 && (["fontes", "tutor", "estudio"] as const).every((x) => j.order.includes(x));
    if (okOrder && j.dock && j.w) {
      const w = { ...DEF.w } as Layout["w"];
      for (const k of ["tutor", "fontes", "estudio"] as const) { const v = Number(j.w[k]); if (Number.isFinite(v) && v >= 120) w[k] = v; }
      const dk = (v: unknown, d: Dock) => (v === "pin" || v === "open" || v === "closed" ? v : d);
      return { order: j.order, dock: { fontes: dk(j.dock.fontes, DEF.dock.fontes), estudio: dk(j.dock.estudio, DEF.dock.estudio) }, w };
    }
  } catch { /* sem storage */ }
  return JSON.parse(JSON.stringify(DEF));
}

function useMq(q: string) {
  const [v, setV] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const f = () => setV(mq.matches); mq.addEventListener("change", f); return () => mq.removeEventListener("change", f); }, [q]);
  return v;
}

export function Materia({ id, tool: toolProp, fonte }: { id: number; tool?: MateriaTool; fonte?: number }) {
  const tool: MateriaTool = toolProp ?? "tutor";
  // quantos erros desta matéria ainda faltam refazer (o número no bloco Erros do Estúdio)
  const [errN, setErrN] = useState(0);
  useEffect(() => { call<unknown[]>(`/notebook?status=pending&materia_id=${id}`).then((x) => setErrN(x.length)).catch(() => setErrN(0)); }, [id, tool]);
  const { m, setM, err, reload } = useMateria(id);
  const mob = useMq("(max-width: 860px)");
  const [L, setL] = useState<Layout>(loadLayout);
  const [tab, setTab] = useState<Id>("tutor");
  const [study, setStudy] = useState<Study | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<null | { kind: "materia" } | { kind: "tirar" | "apagar"; s: Source }>(null);
  const [cBusy, setCBusy] = useState(false);
  const [cErr, setCErr] = useState("");
  const [sel, setSel] = useState("");
  const [clearFn, setClearFn] = useState<{ f: () => void } | null>(null);
  const [toast, setToast] = useState("");
  const [tmenus] = useState<Record<string, { label: string; sub: string; onClick: () => void }[]>>({});
  const [seen, setSeen] = useState<string[]>([]);
  const [focus, setFocus] = useState(false);
  const focusOn = focus && tool === "prova";
  const colRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const save = (n: Layout) => { setL(n); try { localStorage.setItem(LK, JSON.stringify(n)); } catch { /* sem storage */ } };
  useEffect(() => { api.study(id).then(setStudy).catch(() => setStudy(null)); }, [id]);
  useEffect(() => { setTab("tutor"); setAdding(false); setEditing(false); setSeen([]); }, [id]);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } reload(); api.study(id).then(setStudy).catch(() => {}); /* eslint-disable-next-line */ }, [tool]);
  useEffect(() => { if (tool !== "tutor") setSeen((x) => (x.includes(tool) ? x : [...x, tool])); }, [tool]);
  useEffect(() => { document.body.classList.toggle("focus-mode", focusOn); return () => document.body.classList.remove("focus-mode"); }, [focusOn]);

  const pinnedAll = L.order.filter((x) => x === "tutor" || L.dock[x as "fontes"] === "pin");
  const pinned = focusOn ? (["tutor"] as Id[]) : pinnedAll;
  const floating = (["fontes", "estudio"] as const).find((x) => L.dock[x] === "open");

  useEffect(() => {
    if (!floating) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") save({ ...L, dock: { ...L.dock, [floating]: "closed" } }); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
    // eslint-disable-next-line
  }, [floating, L]);

  // arrastar o título para trocar a ordem das janelas fixadas
  useEffect(() => {
    if (mob) return;
    let dragId: string | null = null;
    const pd = (e: PointerEvent) => { const h = (e.target as Element).closest("[data-hd]"); if (h && !(e.target as Element).closest("button,input")) h.setAttribute("draggable", "true"); };
    const ds = (e: DragEvent) => { const h = (e.target as Element).closest?.("[data-hd]"); if (!h) return; dragId = (h as HTMLElement).dataset.hd || null; if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", dragId || ""); } catch { /* */ } } };
    const clr = () => document.querySelectorAll(".dropt").forEach((x) => x.classList.remove("dropt"));
    const dov = (e: DragEvent) => { const c = (e.target as Element).closest?.("[data-col]") as HTMLElement | null; if (c && dragId && c.dataset.col !== dragId) { e.preventDefault(); clr(); c.classList.add("dropt"); } };
    const dr = (e: DragEvent) => {
      const c = (e.target as Element).closest?.("[data-col]") as HTMLElement | null;
      if (c && dragId && c.dataset.col !== dragId) {
        e.preventDefault();
        setL((cur) => { const o = [...cur.order] as Id[]; const a = o.indexOf(dragId as Id), b = o.indexOf(c.dataset.col as Id); if (a < 0 || b < 0) return cur; [o[a], o[b]] = [o[b], o[a]]; const n = { ...cur, order: o }; try { localStorage.setItem(LK, JSON.stringify(n)); } catch { /* */ } return n; });
      }
      dragId = null; clr();
    };
    document.addEventListener("pointerdown", pd); document.addEventListener("dragstart", ds); document.addEventListener("dragover", dov); document.addEventListener("drop", dr); document.addEventListener("dragend", () => { dragId = null; clr(); });
    return () => { document.removeEventListener("pointerdown", pd); document.removeEventListener("dragstart", ds); document.removeEventListener("dragover", dov); document.removeEventListener("drop", dr); };
  }, [mob]);

  if (!m) return err ? <p className="err" role="alert">{err}</p> : <p className="mu">Carregando...</p>;

  const ids = selectedIds(m);
  const u = usage(m);
  const none = ids.length === 0;
  const allOn = ids.length === m.sources.length && m.sources.length > 0;
  const studyStale = !!study?.generated && !sameSet(study.sources, ids);
  const stale = (key: string) => !!m.gen[key] && !sameSet(m.gen[key], ids);
  const anyStale = studyStale || stale("questions") || stale("essay");
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(""), 2600); };

  async function apply(next: number[]) {
    setSel("");
    try { setM(await api.setSelection(id, next)); } catch (e) { setSel((e as Error).message); }
  }
  async function runConfirm() {
    if (!confirm) return;
    setCBusy(true); setCErr("");
    try {
      if (confirm.kind === "materia") { await api.deleteMateria(id); go("/materias"); return; }
      if (confirm.kind === "tirar") await api.moveSources({ source_ids: [confirm.s.id], to_loose: true });
      else await api.remove(confirm.s.id);
      setConfirm(null);
      await reload();
      api.study(id).then(setStudy).catch(() => {});
      if (tool === "fonte") go("/materia/" + id);
    } catch (e) { setCErr((e as Error).message); } finally { setCBusy(false); }
  }

  const base = "/materia/" + id;
  const openTool = (t: MateriaTool) => {
    if (mob) setTab("tutor");
    if (t === "tutor") go(base); else go(base + "/" + t);
    if (floating === "estudio") save({ ...L, dock: { ...L.dock, estudio: "closed" } });
  };
  const openFonte = (sid: number) => {
    if (mob) setTab("tutor");
    go(base + "/fonte/" + sid);
    if (floating === "fontes") save({ ...L, dock: { ...L.dock, fontes: "closed" } });
  };
  const askFonte = async (sid: number) => { await apply([sid]); openTool("tutor"); };
  const openPanel = (p: "fontes" | "estudio") => {
    if (mob) { setTab(p); return; }
    if (L.dock[p] === "pin") return;
    const other = p === "fontes" ? "estudio" : "fontes";
    save({ ...L, dock: { ...L.dock, [p]: "open", [other]: L.dock[other] === "open" ? "closed" : L.dock[other] } });
  };
  const toggleDock = (p: "fontes" | "estudio") => {
    const st = L.dock[p];
    if (st === "closed") openPanel(p); else save({ ...L, dock: { ...L.dock, [p]: "closed" } });
  };
  const move = (idv: Id, d: number) => {
    const cols = pinnedAll; const i = cols.indexOf(idv); const j = i + d;
    if (j < 0 || j >= cols.length) return;
    const o = [...L.order]; const a = o.indexOf(cols[i]), b = o.indexOf(cols[j]); if (a < 0 || b < 0) return; [o[a], o[b]] = [o[b], o[a]];
    save({ ...L, order: o as Id[] });
  };
  const startResize = (a: Id, b: Id, e: React.PointerEvent) => {
    e.preventDefault();
    const ea = colRefs.current[a], eb = colRefs.current[b]; if (!ea || !eb) return;
    const wa = ea.getBoundingClientRect().width, wb = eb.getBoundingClientRect().width, x0 = e.clientX;
    const target = e.currentTarget as HTMLElement; target.classList.add("drag");
    let na = wa, nb = wb;
    const lo = Math.min(MIN_W, (wa + wb) / 3);
    const mv = (ev: PointerEvent) => { const dx = Math.max(lo - wa, Math.min(wb - lo, ev.clientX - x0)); if (lo - wa > wb - lo) return; na = Math.max(lo, wa + dx); nb = Math.max(lo, wb - dx); ea.style.flex = na + " 1 0"; eb.style.flex = nb + " 1 0"; };
    const up = () => { document.removeEventListener("pointermove", mv); document.removeEventListener("pointerup", up); target.classList.remove("drag"); save({ ...L, w: { ...L.w, [a]: na, [b]: nb } }); };
    document.addEventListener("pointermove", mv); document.addEventListener("pointerup", up);
  };

  const ib = (props: { label: string; icon: string; on?: boolean; onClick: () => void }) => (
    <button key={props.label} className={"mw-ib" + (props.on ? " on" : "")} aria-label={props.label} title={props.label} onClick={props.onClick}><Ico d={props.icon} s={16} /></button>
  );
  const ctl = (pid: Id, mode: "col" | "drawer" | "tab"): ReactNode => {
    if (mode === "tab") return null;
    if (mode === "drawer") return <span className="mw-ctl">{ib({ label: "Fixar ao lado do Tutor", icon: IC.pin, onClick: () => save({ ...L, dock: { ...L.dock, [pid]: "pin" } }) })}{ib({ label: "Fechar", icon: IC.x, onClick: () => save({ ...L, dock: { ...L.dock, [pid]: "closed" } }) })}</span>;
    return (
      <span className="mw-ctl">
        {pinnedAll.length > 1 && <>{ib({ label: "Mover para a esquerda", icon: IC.chL, onClick: () => move(pid, -1) })}{ib({ label: "Mover para a direita", icon: IC.chR, onClick: () => move(pid, 1) })}</>}
        {pid !== "tutor" && ib({ label: "Desafixar (volta a ser gaveta)", icon: IC.pin, on: true, onClick: () => save({ ...L, dock: { ...L.dock, [pid]: "open", [pid === "fontes" ? "estudio" : "fontes"]: L.dock[pid === "fontes" ? "estudio" : "fontes"] === "open" ? "closed" : L.dock[pid === "fontes" ? "estudio" : "fontes"] } }) })}
      </span>
    );
  };

  const meta = (s: Source) => {
    const bits = [KIND[s.kind] ?? s.kind.toUpperCase()];
    if (s.card_count > 0) bits.push(plural(s.card_count, "cartão", "cartões"));
    if (s.question_count > 0) bits.push(plural(s.question_count, "questão", "questões"));
    bits.push(s.selected ? `ocupa ${Math.max(1, Math.round((s.chars / m.budget) * 100))}%` : "fora do estudo");
    return bits.join(" · ");
  };

  const fontes = (mode: "col" | "drawer" | "tab") => (
    <section className="mw-pane" aria-label="Fontes">
      <div className="mw-ph" data-hd="fontes">
        <h2>Fontes</h2><span className="mw-grow" />
        <button className="btn2" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }} onClick={() => setAdding(true)} aria-label="Adicionar fonte"><Ico d={IC.plus} s={16} /> Adicionar</button>
        {ctl("fontes", mode)}
      </div>
      <div className="mw-pb">
        {adding && <AddSource materiaId={id} onCancel={() => setAdding(false)} onAdded={async () => { setAdding(false); await reload(); }} />}
        {m.sources.length === 0 && !adding && (
          <div className="mw-empty" style={{ margin: "auto" }}>
            <div className="ico"><Ico d={IC.fon} s={26} /></div>
            <h2>Comece colocando fontes aqui</h2>
            <p className="mu" style={{ lineHeight: 1.55 }}>Envie um PDF, cole um texto ou pesquise um tema na web. As caixinhas escolhem o que entra em cada estudo.</p>
            <button className="btn" onClick={() => setAdding(true)}>Adicionar fonte</button>
          </div>
        )}
        {m.sources.length > 0 && (
          <div className="mw-selall">
            <span className="mu" style={{ fontSize: 13 }}>{ids.length} de {m.sources.length} {m.sources.length === 1 ? "fonte marcada" : "fontes marcadas"}</span>
            {m.sources.length > 1 && <button className="mw-lnk" onClick={() => apply(allOn ? [] : m.sources.map((s) => s.id))}>{allOn ? "Limpar seleção" : "Selecionar tudo"}</button>}
          </div>
        )}
        {m.sources.map((s) => (
          <div key={s.id} className={"mw-src" + (s.selected ? " on" : "") + (tool === "fonte" && fonte === s.id ? " cur" : "")}>
            <CheckBox on={s.selected} label={(s.selected ? "Desmarcar " : "Marcar ") + s.title} onClick={() => apply(s.selected ? ids.filter((x) => x !== s.id) : [...ids, s.id])} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <button className="t" onClick={() => openFonte(s.id)}>{s.title}</button>
              <span className="mu" style={{ fontSize: 12 }}>{meta(s)}</span>
            </div>
            <Dots label={"Mais ações de " + s.title} items={[
              { label: "Abrir a fonte", onClick: () => openFonte(s.id) },
              { label: "Tirar da matéria...", sub: "Volta para \"Sem matéria\", sem apagar nada", onClick: () => setConfirm({ kind: "tirar", s }) },
              { label: "Apagar fonte...", sub: "Perde o material dela e pede confirmação", onClick: () => setConfirm({ kind: "apagar", s }) },
            ]} />
          </div>
        ))}
        {sel && <p className="err" role="alert">{sel}</p>}
      </div>
      {m.sources.length > 0 && (
        <div style={{ padding: "12px 14px", borderTop: "1px solid var(--bd)" }}>
          <div className="row" style={{ justifyContent: "space-between", gap: 6 }}><span className="mono">O QUE A IA LÊ DE UMA VEZ</span><span className="mono">{u.pct}%</span></div>
          <div className="progress" style={{ marginTop: 6 }}><i style={{ width: Math.min(u.pct, 100) + "%", background: u.pct > 100 ? "var(--wn)" : undefined }} /></div>
          <p className="mw-note" style={{ marginTop: 6 }}>{u.pct > 100 ? "As fontes marcadas passam do limite. Cada uma será lida só em parte; desmarque algumas para cobrir tudo." : "Cabe tudo. A marcação vale para o Tutor e para o Estúdio."}</p>
        </div>
      )}
    </section>
  );

  const tile = (t: MateriaTool, icon: string, name: string, sub: string, badge?: string) => (
    <button key={t} className={"mw-tile" + (tool === t ? " on" : "")} aria-current={tool === t ? "page" : undefined} disabled={none && t !== "tutor" && t !== "pesquisa" && t !== "erros"} onClick={() => openTool(t)}><Ico d={icon} s={22} /><span className="n">{name}{badge && <i className="mw-new">{badge}</i>}</span><small>{sub}</small></button>
  );
  const now = `Vai usar ${plural(ids.length, "fonte", "fontes")}.`;
  const estudio = (mode: "col" | "drawer" | "tab") => (
    <section className="mw-pane" aria-label="Estúdio">
      <div className="mw-ph" data-hd="estudio"><h2>Estúdio</h2><span className="mw-grow" />{ctl("estudio", mode)}</div>
      <div className="mw-pb">
        {m.sources.length === 0 && <p className="mu" style={{ lineHeight: 1.55 }}>Depois de adicionar fontes, aqui você gera resumo, cartões, questões, dissertativas e provas com o que está marcado.</p>}
        {none && m.sources.length > 0 && <p className="mu" style={{ fontSize: 13 }}>Marque ao menos uma fonte para usar as ferramentas.</p>}
        <div className="mw-tiles">
          {tile("tutor", IC.chat, "Tutor", "Conversa com as fontes")}
          {tile("resumo", IC.res, "Resumo", "Resumo por assunto")}
          {tile("cartoes", IC.cards, "Cartões", "Revisão espaçada")}
          {tile("questoes", IC.q, "Questões", "Múltipla escolha com nível")}
          {tile("diss", IC.ed, "Dissertativas", "Pergunta aberta corrigida")}
          {tile("prova", IC.pv, "Modo prova", "Prova com tempo")}
          {tile("pesquisa", IC.web, "Pesquisa livre", "Pergunte à internet, com sites para conferir", "Novo")}
          {tile("erros", ERRS, "Erros", "Refaça as questões que errou", errN ? String(errN) : undefined)}
        </div>
        <p className="mw-note">Tocar em uma ferramenta só abre a tela dela. Nada é gerado nem gasta IA até você confirmar lá.</p>
        <span className="mono">JÁ GERADO NESTA MATÉRIA</span>
        {study?.generated ? (
          <div className="mw-res">
            <div className="top"><div><strong>Resumo</strong><br /><span className="mu" style={{ fontSize: 12 }}>{study.topics.length} assuntos</span></div>{studyStale ? <span className="badge wn">desatualizado</span> : <span className="badge ok">pronto</span>}</div>
            {studyStale && <p className="mw-note">Feito com {plural(study.sources.length, "fonte", "fontes")}. Marcadas agora: {ids.length}. Para refazer só com a seleção atual, use o menu na tela do resumo.</p>}
            <div className="row" style={{ gap: 14 }}><button className="mw-lnk" onClick={() => openTool("resumo")}>Abrir resumo</button></div>
          </div>
        ) : <div className="mw-res empty"><div className="top"><div><strong>Resumo</strong><br /><span className="mu" style={{ fontSize: 12 }}>Ainda não gerado. {now}</span></div><span className="badge">vazio</span></div></div>}
        {study && study.card_count > 0 && (
          <div className="mw-res">
            <div className="top"><div><strong>Cartões</strong><br /><span className="mu" style={{ fontSize: 12 }}>{plural(study.card_count, "cartão", "cartões")}{study.due_count ? <> · <span style={{ color: "var(--wn)" }}>{study.due_count} {study.due_count === 1 ? "vence" : "vencem"}</span></> : null}</span></div></div>
            <div className="row" style={{ gap: 14 }}><button className="mw-lnk" onClick={() => openTool("cartoes")}>Abrir cartões</button></div>
          </div>
        )}
        {([["questions", "Questões", "questoes", "Questões prontas para praticar."], ["essay", "Dissertativas", "diss", "Perguntas abertas prontas para praticar."]] as const).map(([k, name, path, ok]) => (
          m.gen[k] ? (
            <div key={k} className="mw-res">
              <div className="top"><div><strong>{name}</strong><br /><span className="mu" style={{ fontSize: 12 }}>{stale(k) ? `Feito com ${plural(m.gen[k].length, "fonte", "fontes")}. Marcadas agora: ${ids.length}.` : ok}</span></div>{stale(k) ? <span className="badge wn">desatualizado</span> : <span className="badge ok">pronto</span>}</div>
              <div><button className="mw-lnk" onClick={() => openTool(path)}>Praticar</button></div>
            </div>
          ) : null
        ))}
        <p className="mw-note">Gerar questões e dissertativas gasta uma chamada da sua cota de IA cada uma. Montar a prova não gasta.</p>
      </div>
    </section>
  );

  let cdialog = null;
  if (confirm?.kind === "materia") cdialog = { title: `Apagar a matéria "${m.name}"?`, body: loseText(m.lose), note: "Não dá para desfazer.", cta: "Apagar matéria", danger: true };
  else if (confirm?.kind === "tirar") cdialog = { title: `Tirar "${confirm.s.title}" da matéria?`, body: `A fonte volta para "Sem matéria", com seus cartões e questões. Ela deixa de entrar nas ferramentas desta matéria${m.gen.study || m.gen.questions ? ", e o que já foi gerado aqui fica desatualizado" : ""}.`, note: "Nada é apagado. Você pode colocá-la de volta em Organizar.", cta: "Tirar da matéria", danger: false };
  else if (confirm?.kind === "apagar") cdialog = { title: `Apagar a fonte "${confirm.s.title}"?`, body: `Apaga a fonte, o resumo dela, ${confirm.s.card_count} flashcards, ${confirm.s.question_count} questões, ${confirm.s.essay_count} dissertativas e todo o histórico dela. O que foi gerado para a matéria toda continua, mas esta fonte some das citações.`, note: "Não dá para desfazer. Se só quer tirar da matéria, use \"Tirar da matéria\".", cta: "Apagar fonte", danger: true };

  const tutor = (mode: "col" | "tab") => <TutorPanel m={m} ctl={ctl("tutor", mode)} showHead={mode === "col" && pinnedAll.filter((x) => x !== "estudio").length > 1} onOpenSources={() => openPanel("fontes")} onClearable={setClearFn} />;

  const toolBody = (t: MateriaTool) => {
    if (t === "fonte") return fonte && tool === "fonte" ? <FonteReader key={id + "-" + fonte} m={m} sid={fonte} onAsk={() => askFonte(fonte)} onResumo={() => openTool("resumo")} onTirar={(src) => setConfirm({ kind: "tirar", s: src })} onApagar={(src) => setConfirm({ kind: "apagar", s: src })} onMissing={() => go(base)} /> : null;
    if (t === "cartoes") return <CartoesTool key={id + t} m={m} onExit={() => openTool("tutor")} />;
    if (t === "resumo") return <EstudoTool key={id + t} m={m} />;
    if (t === "erros") return <div className="stack" style={{ gap: 14 }}><Notebook key={id + t} materiaId={id} /></div>;
    const h = THEAD[t];
    return (
      <>
        {t !== "prova" && t !== "pesquisa" && t !== "questoes" && t !== "diss" && <ToolHead eyebrow={h.eyebrow} title={h.title} sub={h.sub} menu={tmenus[t] ?? []} />}
        {t === "questoes" && <QuestoesTool key={id} m={m} />}
        {t === "diss" && <DissertativasTool key={id} m={m} />}
        {t === "pesquisa" && <Pesquisa key={id} m={m} onSaved={(msg) => { say(msg); reload(); }} />}
        {t === "prova" && <ProvaTool key={id} m={m} onFocus={setFocus} onGo={(x) => openTool(x as MateriaTool)} />}
      </>
    );
  };
  const toolPanes = TOOLS.filter((t) => t === tool || seen.includes(t)).map((t) => (
    <div key={t} className="mw-tool" style={{ display: t === tool ? "flex" : "none" }} data-tool={t}>
      {!mob && t !== "fonte" && t !== "pesquisa" && t !== "cartoes" && t !== "questoes" && t !== "diss" && t !== "prova" && <div className="mw-tbar"><strong>{TTL[t]}</strong></div>}
      <div className="mw-tscroll"><div className="mw-tin">{toolBody(t)}</div></div>
    </div>
  ));
  const center = () => (
    <>
      <div style={{ display: tool === "tutor" ? "contents" : "none" }}>{tutor("col")}</div>
      {toolPanes}
    </>
  );

  const hbtn = (label: string, icon: string, onClick: () => void, o?: { on?: boolean; badge?: string; warn?: boolean }) => (
    <button key={label} className={"mw-ibg" + (o?.on ? " on" : "")} title={label} aria-label={label} aria-pressed={o?.on} onClick={onClick}>
      <Ico d={icon} s={20} />{o?.badge && <i className="cn">{o.badge}</i>}{o?.warn && <i className="dt" aria-label="Há itens desatualizados" />}
    </button>
  );
  const header = (
    <div className="mw-head">
      {hbtn("Voltar para Matérias", IC.back, () => go("/materias"))}
      <span className="mw-crumb"><span className="mu">Matérias</span><span className="mu">/</span><strong>{m.name}</strong></span>
      <span className="mw-grow" />
      {!mob && hbtn("Fontes", IC.fon, () => toggleDock("fontes"), { on: L.dock.fontes !== "closed", badge: m.sources.length ? `${ids.length}/${m.sources.length}` : "" })}
      {!mob && hbtn("Estúdio", IC.est, () => toggleDock("estudio"), { on: L.dock.estudio !== "closed", warn: anyStale && m.sources.length > 0 })}
      <Dots label="Mais ações da matéria" items={[
        { label: "Editar nome, descrição e capa", onClick: () => setEditing(true) },
        ...(clearFn ? [{ label: "Limpar conversa...", sub: "Apaga as perguntas e respostas e pede confirmação", onClick: clearFn.f }] : []),
        { label: "Restaurar layout das janelas", sub: "Tutor sozinho, painéis recolhidos", onClick: () => { save(JSON.parse(JSON.stringify(DEF))); say("Layout restaurado."); } },
        { label: "Apagar matéria...", sub: "As fontes voltam para \"Sem matéria\"", onClick: () => setConfirm({ kind: "materia" }) },
      ]} />
    </div>
  );

  let body: ReactNode;
  const inTool = tool !== "tutor";
  if (mob) {
    body = (
      <>
        {!focusOn && (
          <div className="tabs mw-tabs" role="tablist">
            {([["fontes", "Fontes", IC.fon], ["tutor", inTool ? (tool === "fonte" ? (m.sources.find((x) => x.id === fonte)?.title.split(" - ")[0] || "Fonte") : TTL[tool]) : "Tutor", inTool ? TIC[tool] : IC.chat], ["estudio", "Estúdio", IC.est]] as const).map(([k, l, ic]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                <Ico d={ic} s={16} /><span>{l}{k === "estudio" && anyStale ? " •" : ""}</span>
              </button>
            ))}
          </div>
        )}
        <div className="mw-body" style={{ flexDirection: "column", display: "flex" }}>
          <div style={{ display: tab === "fontes" && !focusOn ? "flex" : "none", flex: 1, minHeight: 0 }}>{fontes("tab")}</div>
          <div style={{ display: (tab === "tutor" || focusOn) && !inTool ? "flex" : "none", flex: 1, minHeight: 0 }}>{tutor("tab")}</div>
          <div style={{ display: tab === "estudio" && !focusOn ? "flex" : "none", flex: 1, minHeight: 0 }}>{estudio("tab")}</div>
          <div className="mw-mtool" style={{ display: (tab === "tutor" || focusOn) && inTool ? "flex" : "none" }}>{toolPanes}</div>
        </div>
      </>
    );
  } else {
    body = (
      <div className="mw-body">
        <div className="mw-cols">
          {pinned.map((p, i) => (
            <div key={p} style={{ display: "contents" }}>
              {i > 0 && <div className="mw-div" role="separator" aria-orientation="vertical" aria-label="Arrastar para redimensionar" onPointerDown={(e) => startResize(pinned[i - 1] as Id, p as Id, e)} />}
              <div className="mw-colw" data-col={p} ref={(el) => { colRefs.current[p] = el; }} style={{ flex: `${L.w[p as Id]} 1 0` }}>
                {p === "tutor" ? center() : p === "fontes" ? fontes("col") : estudio("col")}
              </div>
            </div>
          ))}
          {floating && !focusOn && (
            <>
              <div className="mw-scrim" onClick={() => save({ ...L, dock: { ...L.dock, [floating]: "closed" } })} />
              <div className={"mw-dw" + (floating === "fontes" ? " l" : "")}>{floating === "fontes" ? fontes("drawer") : estudio("drawer")}</div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={"mw-root" + (mob ? " mob" : "")}>
      {!focusOn && header}
      {editing && <div style={{ marginBottom: 14 }}><MateriaForm edit={m} onCancel={() => setEditing(false)} onDone={async () => { setEditing(false); await reload(); }} /></div>}
      {err && <p className="err" role="alert">{err}</p>}
      {body}
      {toast && <div role="status" style={{ position: "fixed", left: "50%", bottom: 90, transform: "translateX(-50%)", background: "var(--s2)", border: "1px solid var(--bd)", padding: "10px 16px", borderRadius: "var(--radb)", fontSize: 13, zIndex: 40 }}>{toast}</div>}
      {confirm && cdialog && (
        <Confirm title={cdialog.title} body={<><p>{cdialog.body}</p>{cErr && <p className="err" role="alert" style={{ marginTop: 8 }}>{cErr}</p>}</>} note={cdialog.note} cta={cdialog.cta} danger={cdialog.danger} busy={cBusy} onCancel={() => setConfirm(null)} onConfirm={runConfirm} />
      )}
    </div>
  );
}
