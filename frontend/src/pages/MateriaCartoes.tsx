import { useCallback, useEffect, useRef, useState } from "react";
import { AiUsed, api, Card, MateriaDetail } from "../api";
import { Fail, toFail } from "../aiError";
import { Busy, Confirm, Dots, FailBox, Ico, IC, Selo, plural, selectedIds } from "../components";
import { Study } from "./Study";
import { Choose, QtyPicker, Qty, qtyCount } from "./ManageKit";

type Filter = "todos" | "ia" | "meus";

function dueText(c: Card): string {
  if (c.reps === 0) return "Novo";
  const d = new Date(c.due).getTime() - Date.now();
  if (d <= 0) return "Vence hoje";
  const days = Math.ceil(d / 86400000);
  return days <= 1 ? "Vence amanhã" : `Vence em ${days} dias`;
}

/** Cartões da matéria: revisar (tela principal) e gerenciar (ver todos, criar, editar, apagar, gerar com IA). */
export function CartoesTool({ m, onExit }: { m: MateriaDetail; onExit: () => void }) {
  const id = m.id;
  const [view, setView] = useState<"rev" | "all">("rev");
  const [cards, setCards] = useState<Card[] | null>(null);
  const [lErr, setLErr] = useState("");
  const [rev, setRev] = useState(0);
  const [info, setInfo] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("todos");
  const [editor, setEditor] = useState<{ card: Card | null } | null>(null);
  const [del, setDel] = useState<Card | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [choose, setChoose] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [selo, setSelo] = useState<AiUsed | null>(null);
  const tRef = useRef<number>();

  const say = (t: string) => { setToast(t); window.clearTimeout(tRef.current); tRef.current = window.setTimeout(() => setToast(""), 3500); };
  useEffect(() => () => window.clearTimeout(tRef.current), []);

  const load = useCallback(async () => {
    setLErr("");
    try { setCards(await api.materiaCards(id)); } catch (e) { setLErr((e as Error).message || "Não deu para carregar os cartões."); }
  }, [id]);
  useEffect(() => { setCards(null); load(); }, [load]);

  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [info]);

  const ids = selectedIds(m);
  const openAi = () => { setChoose(false); setAiOpen(true); };
  const goRev = () => { setView("rev"); setInfo(false); setRev((x) => x + 1); };

  const infoBox = (title: string, items: [string, string][]) => info && (
    <div className="pop" role="dialog" aria-label={title}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>{title}</strong><button className="more" aria-label="Fechar" onClick={() => setInfo(false)}><Ico d={IC.x} s={16} /></button></div>
      {items.map(([b, t]) => <div className="pi" key={b}><b>{b}</b><span>{t}</span></div>)}
    </div>
  );

  // ---------- estados gerais ----------
  if (lErr) {
    return (
      <div className="cm"><div className="panel stack" style={{ borderColor: "var(--dg)", gap: 12 }} role="alert">
        <h2>Não deu para carregar os cartões</h2>
        <p className="mu" style={{ lineHeight: 1.55 }}>{lErr} Seus cartões continuam salvos; nada foi perdido.</p>
        <div className="row"><button className="btn" onClick={load}>Tentar de novo</button></div>
      </div></div>
    );
  }
  if (!cards) {
    return (
      <div className="cm" aria-busy="true">
        <div className="sk" style={{ width: 160, height: 30 }} />
        <div className="sk" style={{ height: 44 }} />
        {[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 64 }} />)}
        <p className="mu" style={{ textAlign: "center", fontSize: 13 }}>Buscando seus cartões...</p>
      </div>
    );
  }

  const nIa = cards.filter((c) => c.origin !== "manual").length;
  const nMy = cards.length - nIa;

  const dialogs = (
    <>
      {editor && (
        <Editor m={m} card={editor.card} onClose={() => setEditor(null)}
          onSaved={(c, again) => {
            setCards((cs) => cs && (editor.card ? cs.map((x) => (x.id === c.id ? c : x)) : [...cs, c]));
            say(editor.card ? "Cartão salvo" : "Cartão criado");
            if (!again) setEditor(null);
          }} />
      )}
      {del && (
        <Confirm title="Apagar este cartão?"
          body={<><p className="cm-q">“{del.front}”</p><p style={{ marginTop: 8 }}>Você perde o cartão e o progresso dele: {plural(del.reps, "revisão", "revisões")} feitas{del.reps > 0 ? `, próxima ${dueText(del).toLowerCase()}` : ""}. Os outros {cards.length - 1} cartões e o resumo não mudam.</p></>}
          note="Não dá para desfazer." cta="Apagar cartão" busy={delBusy} onCancel={() => setDel(null)}
          onConfirm={async () => {
            setDelBusy(true);
            try { await api.cardDelete(del.id); setCards((cs) => cs && cs.filter((x) => x.id !== del.id)); setDel(null); say("Cartão apagado"); } catch (e) { setDel(null); say("Não deu para apagar: " + (e as Error).message); } finally { setDelBusy(false); }
          }} />
      )}
      {choose && <Choose title="Novo cartão" handSub="Você escreve a frente e o verso." sources={ids.length} onClose={() => setChoose(false)} onHand={() => { setChoose(false); setEditor({ card: null }); }} onAi={openAi} />}
      {aiOpen && (
        <AiDialog mid={id} sources={ids.length} existing={cards.length} onClose={() => setAiOpen(false)}
          onDone={(n, used) => { setAiOpen(false); setSelo(used); say(`${plural(n, "cartão criado", "cartões criados")}`); load(); setView("all"); setFilter("todos"); setQ(""); }} />
      )}
      {toast && <div className="cm-toast" role="status">{toast}</div>}
    </>
  );

  // ---------- vazio ----------
  if (cards.length === 0) {
    return (
      <div className="cm">
        <div className="stack" style={{ gap: 14, alignItems: "center", textAlign: "center", padding: "28px 8px" }}>
          <span style={{ color: "var(--act)" }}><Ico d={IC.cards} s={32} /></span>
          <h1>Você ainda não tem cartões</h1>
          <p className="mu" style={{ lineHeight: 1.55, maxWidth: 380 }}>Escreva o primeiro você mesmo ou peça para a IA fazer a partir das fontes marcadas.</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn" onClick={() => setChoose(true)}>Criar o primeiro cartão</button>
          </div>
        </div>
        {dialogs}
      </div>
    );
  }

  // ---------- revisar ----------
  if (view === "rev") {
    return (
      <div className="cm">
        <div style={{ position: "relative" }}>
          <div className="cm-top">
            <div className="row" style={{ gap: 6, flexWrap: "nowrap", minWidth: 0 }}>
              <h1>Cartões</h1>
              <button className="infob" aria-label="Como funcionam os cartões" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
            </div>
            <button className="more boxed" aria-label="Gerenciar cartões" title="Gerenciar cartões" onClick={() => { setView("all"); setInfo(false); }}><Ico d={IC.ed} s={18} /></button>
          </div>
          {infoBox("Como funcionam os cartões", [
            ["Revisão", "Aqui aparecem os cartões que vencem hoje. Quanto melhor você lembra, mais longe fica a próxima revisão."],
            ["Fontes marcadas", "Um cartão ligado a uma fonte só aparece quando essa fonte está marcada. Sem fonte, ele aparece sempre."],
            ["Resumo e cartões", "São separados. Refazer o resumo não apaga nenhum cartão, nem os que você criou."],
          ])}
        </div>
        <Study key={id + "-" + rev} embedded materiaId={id} onExit={onExit} />
        {dialogs}
      </div>
    );
  }

  // ---------- seus cartões ----------
  const term = q.trim().toLowerCase();
  const list = cards.filter((c) => (filter === "todos" || (filter === "ia" ? c.origin !== "manual" : c.origin === "manual"))
    && (!term || (c.front + " " + c.back + " " + c.topic).toLowerCase().includes(term)));
  const chips: [Filter, string, number][] = [["todos", "Todos", cards.length], ["ia", "Feitos pela IA", nIa], ["meus", "Meus", nMy]];

  return (
    <div className="cm">
      <div style={{ position: "relative" }}>
        <div className="cm-top">
          <div className="row" style={{ gap: 4, flexWrap: "nowrap", minWidth: 0 }}>
            <button className="more" aria-label="Voltar para revisar" onClick={goRev}><Ico d={IC.back} s={20} /></button>
            <h1>Seus cartões</h1>
            <button className="infob" aria-label="Sobre os seus cartões" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
          </div>
          <div className="row" style={{ flexWrap: "nowrap", gap: 8 }}>
            <button className="btn cm-plus" aria-label="Novo cartão" onClick={() => setChoose(true)}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Ico d={IC.plus} s={16} /><span className="cm-bl">Novo cartão</span></span></button>
          </div>
        </div>
        {infoBox("Sobre os seus cartões", [
          ["Editar não zera nada", "Ao editar um cartão, o progresso de revisão dele continua o mesmo."],
          ["Fonte do cartão", "Com fonte, o cartão só aparece na revisão quando ela está marcada. Sem fonte, aparece sempre."],
          ["Gerar com IA", "Cria cartões novos das fontes marcadas. Os que já existem e o resumo não mudam."],
        ])}
      </div>
      <Selo used={selo} />
      <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nos cartões" aria-label="Buscar nos cartões" />
      <div className="row" style={{ gap: 8 }} role="group" aria-label="Filtrar cartões">
        {chips.map(([k, l, n]) => <button key={k} className={"chip" + (filter === k ? " on" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} · {n}</button>)}
      </div>
      {list.length === 0 ? (
        <div className="stack" style={{ gap: 10, alignItems: "center", textAlign: "center", padding: "20px 8px" }}>
          <strong>{term ? "Nenhum cartão encontrado" : "Nenhum cartão aqui"}</strong>
          <p className="mu">{term ? "Tente outra palavra ou limpe a busca." : filter === "meus" ? "Você ainda não criou cartões à mão." : "Nenhum cartão feito pela IA ainda."}</p>
        </div>
      ) : (
        <ul className="cm-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {list.map((c) => (
            <li key={c.id} className="cm-row">
              <div className="tx">
                <span className="fr">{c.front}</span>
                <span className="me">
                  {c.origin === "manual" && <span className="badge">Manual</span>}
                  {c.topic && <span>{c.topic}</span>}
                  <span>{dueText(c)}</span>
                </span>
              </div>
              <Dots label={"Ações do cartão: " + c.front.slice(0, 40)} items={[
                { label: "Editar cartão...", onClick: () => setEditor({ card: c }) },
                { label: "Apagar cartão...", onClick: () => setDel(c) },
              ]} />
            </li>
          ))}
        </ul>
      )}
      {dialogs}
    </div>
  );
}

function Editor({ m, card, onClose, onSaved }: { m: MateriaDetail; card: Card | null; onClose: () => void; onSaved: (c: Card, again: boolean) => void }) {
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [topic, setTopic] = useState(card?.topic ?? "");
  const [src, setSrc] = useState<number>(card?.src?.[0] ?? 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { fRef.current?.focus(); }, []);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
  const ok = front.trim().length > 0 && back.trim().length > 0;

  async function save(again: boolean) {
    if (!ok || busy) return;
    setBusy(true); setErr("");
    const body = { front: front.trim(), back: back.trim(), topic: topic.trim(), src: src ? [src] : [] };
    try {
      const c = card ? await api.cardEdit(card.id, body) : await api.cardCreate(m.id, body);
      onSaved(c, again);
      if (again) { setFront(""); setBack(""); setTopic(""); fRef.current?.focus(); }
    } catch (e) { setErr((e as Error).message || "Não deu para salvar."); } finally { setBusy(false); }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="ced-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="ced-t">{card ? "Editar cartão" : "Novo cartão"}</h2>
        <label className="cm-lbl"><span>Frente</span><textarea ref={fRef} className="field" value={front} maxLength={4000} onChange={(e) => setFront(e.target.value)} placeholder="A pergunta" /></label>
        <label className="cm-lbl"><span>Verso</span><textarea className="field" value={back} maxLength={4000} onChange={(e) => setBack(e.target.value)} placeholder="A resposta" /></label>
        <label className="cm-lbl"><span>Assunto <span className="cm-opt">(opcional)</span></span><input className="field" value={topic} maxLength={255} onChange={(e) => setTopic(e.target.value)} /></label>
        <label className="cm-lbl"><span>Fonte <span className="cm-opt">(opcional)</span></span>
          <select className="field" value={src} onChange={(e) => setSrc(Number(e.target.value))}>
            <option value={0}>Nenhuma</option>
            {m.sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
        <p className="mu" style={{ fontSize: 13 }}>{card ? "Editar não zera o progresso de revisão. " : ""}Sem fonte, o cartão aparece sempre.</p>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns">
          <button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>
          {!card && <button className="btn2" disabled={!ok || busy} onClick={() => save(true)}>Salvar e criar outro</button>}
          <button className="btn" disabled={!ok || busy} onClick={() => save(false)}>{busy ? "Salvando..." : "Salvar"}</button>
        </div>
      </div>
    </div>
  );
}

function AiDialog({ mid, sources, existing, onClose, onDone }: { mid: number; sources: number; existing: number; onClose: () => void; onDone: (n: number, used: AiUsed | null) => void }) {
  const [qty, setQty] = useState<Qty>(10);
  const [other, setOther] = useState(20);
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

  async function go() {
    setFail(null); setBusy(true);
    try { const r = await api.cardsGenerate(mid, count); onDone(r.length, api.takeAi()); } catch (e) { setFail(toFail(e)); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="cai-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="cai-t">Gerar cartões com IA</h2>
        {busy ? <Busy text={count ? `Gerando ${count} cartões...` : "Gerando os cartões..."} hint="Pode levar até 1 minuto." /> : (
          <>
            <p className="mu" style={{ lineHeight: 1.55 }}>A IA lê {plural(sources, "fonte marcada", "fontes marcadas")} e cria cartões novos. Os {plural(existing, "cartão", "cartões")} que você já tem e o resumo não mudam.</p>
            <QtyPicker label="QUANTOS CARTÕES" noun="cartões" qty={qty} setQty={setQty} other={other} setOther={setOther} autoHint="A IA decide a quantidade pelo tamanho das fontes marcadas, em geral de 10 a 40." />
            <p className="mu" style={{ fontSize: 13 }}>Usa 1 chamada da sua cota de IA.</p>
            {fail && <FailBox fail={fail} kept="Seus cartões continuam como estavam." />}
          </>
        )}
        <div className="cm-btns">
          <button ref={cRef} className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="btn" disabled={busy || sources === 0} onClick={go}>{fail ? "Tentar de novo" : "Gerar cartões"}</button>
        </div>
      </div>
    </div>
  );
}

