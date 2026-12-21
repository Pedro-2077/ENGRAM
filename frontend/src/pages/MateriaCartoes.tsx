import { RichField, SideMedia } from "../cards/RichField";
import { pendingEdit, usePending } from "../offline";
import { OfflineEditNote, UpChip } from "../OfflineBits";
import { PreviewData, PreviewDialog, PreviewFace } from "../cards/Preview";
import { Dropdown } from "../cards/Dropdown";
import { cardHtml, htmlToText } from "../cards/rich";
import { useCallback, useEffect, useRef, useState } from "react";
import { AiUsed, api, Card, MateriaDetail } from "../api";
import { Fail, toFail } from "../aiError";
import { Busy, Confirm, Dots, FailBox, Ico, IC, Selo, plural, selectedIds } from "../components";
import { Study } from "./Study";
import { Choose, QtyPicker, Qty, qtyCount } from "./ManageKit";
import { Ck, SelAct, SelBar, SelBtn, selRow, useSel } from "../Selecao";

type Filter = "todos" | "ia" | "meus";

/** Data do servidor em milissegundos (sem fuso = UTC). */
export const dueMs = (iso: string) => new Date(/Z$|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + "Z").getTime();

export function dueText(c: Card): string {
  if (c.reps === 0) return "Novo";
  const d = dueMs(c.due) - Date.now();
  if (d <= 0) return "Vence hoje";
  const days = Math.ceil(d / 86400000);
  return days <= 1 ? "Vence amanhã" : `Vence em ${days} dias`;
}

/** Cartões da matéria: revisar (tela principal) e gerenciar (ver todos, criar, editar, apagar, gerar com IA). */
export function CartoesTool({ m, onExit }: { m: MateriaDetail; onExit: () => void }) {
  usePending(); // a etiqueta "Esperando para subir" some quando a mudança sobe
  const id = m.id;
  const [view, setView] = useState<"rev" | "all">("rev");
  const [cards, setCards] = useState<Card[] | null>(null);
  const [lErr, setLErr] = useState("");
  const [rev, setRev] = useState(0);
  const [info, setInfo] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("todos");
  const [editor, setEditor] = useState<{ card: Card | null } | null>(null);
  const [peek, setPeek] = useState<{ card: Card; d: PreviewData } | null>(null);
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

  const cTerm = q.trim().toLowerCase();
  const cList = (cards || []).filter((c) => (filter === "todos" || (filter === "ia" ? c.origin !== "manual" : c.origin === "manual"))
    && (!cTerm || (c.front + " " + c.back + " " + c.topic).toLowerCase().includes(cTerm)));
  const csel = useSel(cList.map((c) => c.id));
  const [delMany, setDelMany] = useState(false);
  const ids = selectedIds(m);
  const openAi = () => { setChoose(false); setAiOpen(true); };
  const goRev = () => { csel.stop(); setView("rev"); setInfo(false); setRev((x) => x + 1); };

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
      {peek && <PreviewDialog d={peek.d} onClose={() => setPeek(null)} onEdit={() => { const c = peek.card; setPeek(null); setEditor({ card: c }); }} />}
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
  const term = cTerm;
  const list = cList;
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
      {csel.on ? <SelBar sel={csel} one="selecionado" many="selecionados" m /> : (
        <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nos cartões" aria-label="Buscar nos cartões" style={{ flex: 1, minWidth: 0 }} />
          {cards.length > 1 && <SelBtn sel={csel} label="Selecionar cartões" />}
        </div>
      )}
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
          {list.map((c) => csel.on ? (
            <li key={c.id} {...selRow(csel, c.id, c.front.slice(0, 60))}>
              <Ck />
              <div className="tx">
                <span className="fr">{c.front}</span>
                <span className="me">{c.origin === "manual" && <span className="badge">Manual</span>}{c.topic && <span>{c.topic}</span>}<span>{dueText(c)}</span></span>
              </div>
            </li>
          ) : (
            <li key={c.id} className="cm-row" role="button" tabIndex={0} aria-label={"Ver o cartão: " + c.front.slice(0, 60)}
              onClick={(e) => { if (!(e.target as Element).closest(".more, .menu")) setPeek({ card: c, d: { topic: c.topic || m.name, fh: cardHtml(c, "f"), bh: cardHtml(c, "b"), media: c.media || {} } }); }}
              onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); setPeek({ card: c, d: { topic: c.topic || m.name, fh: cardHtml(c, "f"), bh: cardHtml(c, "b"), media: c.media || {} } }); } }}>
              <div className="tx">
                <span className="fr">{c.front}</span>
                <span className="me">
                  {c.origin === "manual" && <span className="badge">Manual</span>}
                  {c.topic && <span>{c.topic}</span>}
                  <span>{dueText(c)}</span>
                  {pendingEdit("card", c.id) && <UpChip />}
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
      <SelAct sel={csel} noun={["cartão", "cartões"]} onDel={() => setDelMany(true)} />
      {delMany && (
        <Confirm title={`Apagar ${plural(csel.n, "cartão", "cartões")}?`} cta={"Apagar " + csel.n} busy={delBusy} note="Não dá para desfazer."
          body={<p>Você perde {csel.n === 1 ? "o cartão e o progresso de revisão dele" : "os cartões e o progresso de revisão deles"}. Os outros cartões e o resumo não mudam.</p>}
          onCancel={() => !delBusy && setDelMany(false)}
          onConfirm={async () => {
            setDelBusy(true);
            try {
              const r = await api.cardsDeleteMany(csel.picked);
              const gone = new Set(r.deleted);
              setCards((cs) => cs && cs.filter((x) => !gone.has(x.id)));
              say(plural(gone.size, "cartão apagado", "cartões apagados"));
              csel.stop();
            } catch (e) { say("Não deu para apagar: " + (e as Error).message); } finally { setDelBusy(false); setDelMany(false); }
          }} />
      )}
      {dialogs}
    </div>
  );
}

/** Editor de cartão. Com `en`, é o mesmo editor para as Palavras do Inglês (Palavra / Significado / frase de exemplo). */
export function Editor({ m, en, card, onClose, onSaved }: { m?: MateriaDetail; en?: boolean; card: Card | null; onClose: () => void; onSaved: (c: Card, again: boolean) => void }) {
  const init = () => ({
    fh: card ? cardHtml(card, "f") : "", bh: card ? cardHtml(card, "b") : "",
    fm: { img: card?.media?.img_f, aud: card?.media?.aud_f } as SideMedia, bm: { img: card?.media?.img_b, aud: card?.media?.aud_b } as SideMedia,
  });
  const [v, setV] = useState(init);
  const [gen, setGen] = useState(0);
  const [topic, setTopic] = useState(card?.topic ?? "");
  const [src, setSrc] = useState<number>(card?.src?.[0] ?? 0);
  const [busy, setBusy] = useState(false);
  const [fBusy, setFBusy] = useState(false);
  const [bBusy, setBBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pv, setPv] = useState<PreviewData | null>(null);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !busy && !document.querySelector(".lbx")) { if (pv) setPv(null); else onClose(); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
  const has = (h: string, md: SideMedia) => !!htmlToText(h) || !!md.img || !!md.aud;
  const ok = has(v.fh, v.fm) && has(v.bh, v.bm) && !fBusy && !bBusy;

  const openPv = () => {
    const media: PreviewData["media"] = {};
    if (v.fm.img) media.img_f = v.fm.img; if (v.fm.aud) media.aud_f = v.fm.aud;
    if (v.bm.img) media.img_b = v.bm.img; if (v.bm.aud) media.aud_b = v.bm.aud;
    setPv({ topic: en ? "Inglês" : topic.trim() || m?.name || "", fh: v.fh, bh: v.bh, media });
  };

  async function save(again: boolean) {
    if (!ok || busy) return;
    setBusy(true); setErr("");
    const media: Record<string, string> = {};
    if (v.fm.img) media.img_f = v.fm.img.id; if (v.fm.aud) media.aud_f = v.fm.aud.id;
    if (v.bm.img) media.img_b = v.bm.img.id; if (v.bm.aud) media.aud_b = v.bm.aud.id;
    const body = { front_html: v.fh, back_html: v.bh, topic: topic.trim(), src: src ? [src] : [], media };
    try {
      const c = card ? await api.cardEdit(card.id, body) : en ? await api.enWordCreate(body) : await api.cardCreate(m!.id, body);
      onSaved(c, again);
      if (again) { setV({ fh: "", bh: "", fm: {}, bm: {} }); setTopic(""); setGen((g) => g + 1); setPv(null); }
    } catch (e) { setErr((e as Error).message || "Não deu para salvar."); } finally { setBusy(false); }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack ed2" role="dialog" aria-modal="true" aria-labelledby="ced-t" onClick={(e) => e.stopPropagation()}>
        {pv ? (
          <>
            <div className="dh"><div className="pvh"><h2 id="ced-t">Pré-visualização</h2><span className="mono">COMO APARECE NA REVISÃO</span></div></div>
            <div className="db"><PreviewFace d={pv} />
            {err && <p className="err" role="alert">{err}</p>}</div>
            <div className="df"><div className="cm-btns">
              <button className="btn2" onClick={() => setPv(null)} disabled={busy}>Voltar a editar</button>
              <button className="btn" disabled={!ok || busy} onClick={() => save(false)}>{busy ? "Salvando..." : "Salvar"}</button>
            </div></div>
          </>
        ) : (<>
        <div className="dh"><h2 id="ced-t">{en ? (card ? "Editar palavra" : "Nova palavra") : card ? "Editar cartão" : "Novo cartão"}</h2></div>
        <div className="db">
        <RichField key={"f" + gen} label={en ? "Palavra" : "Frente"} placeholder={en ? "A palavra ou expressão em inglês" : "A pergunta"} autoFocus html={v.fh} onHtml={(fh) => setV((x) => ({ ...x, fh }))} media={v.fm} onMedia={(fm) => setV((x) => ({ ...x, fm }))} onBusy={setFBusy} />
        <RichField key={"b" + gen} label={en ? "Significado" : "Verso"} placeholder={en ? "O significado em português" : "A resposta"} html={v.bh} onHtml={(bh) => setV((x) => ({ ...x, bh }))} media={v.bm} onMedia={(bm) => setV((x) => ({ ...x, bm }))} onBusy={setBBusy} />
        <label className="cm-lbl"><span>{en ? "Frase de exemplo" : "Assunto"} <span className="cm-opt">(opcional)</span></span><input className="field" value={topic} maxLength={255} placeholder={en ? "Uma frase em inglês com a palavra" : undefined} onChange={(e) => setTopic(e.target.value)} /></label>
        {!en && m && <><div className="cm-lbl"><span>Fonte <span className="cm-opt">(opcional)</span></span>
          <Dropdown label="Fonte do cartão" value={src} onChange={setSrc} options={[{ value: 0, label: "Nenhuma", sub: "O cartão aparece sempre" }, ...m.sources.map((s) => ({ value: s.id, label: s.title, sub: "Aparece quando esta fonte estiver marcada" }))]} />
        </div>
        <p className="mu" style={{ fontSize: 13 }}>{card ? "Editar não zera o progresso de revisão. " : ""}Sem fonte, o cartão aparece sempre.</p></>}
        {en && card && <p className="mu" style={{ fontSize: 13 }}>Editar não zera o progresso de revisão.</p>}
        <OfflineEditNote />
        {err && <p className="err" role="alert">{err}</p>}
        </div>
        <div className="df"><div className="cm-btns">
          <button className="btn2 pvb" onClick={openPv} disabled={busy || fBusy || bBusy}><Ico d={EYE} s={16} />Pré-visualizar</button>
          <button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>
          {!card && <button className="btn2" disabled={!ok || busy} onClick={() => save(true)}>Salvar e criar outro</button>}
          <button className="btn" disabled={!ok || busy} onClick={() => save(false)}>{busy ? "Salvando..." : "Salvar"}</button>
        </div></div>
        </>)}
      </div>
    </div>
  );
}
const EYE = "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";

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

