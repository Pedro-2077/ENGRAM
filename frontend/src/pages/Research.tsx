import { FormEvent, useEffect, useRef, useState } from "react";
import { api, ResearchItem } from "../api";
import { Fail, toFail } from "../aiError";
import { go } from "../router";
import { researchPrefill } from "../researchPrefill";

type Step = "tema" | "fontes" | "material";
const dupN = (list: ResearchItem[], k: number) => (list.filter((x) => x.title === list[k].title).length > 1 ? list.slice(0, k + 1).filter((x) => x.title === list[k].title).length : 1);
const TRUST = { alta: { label: "Alta", c: "var(--ok)" }, media: { label: "Média", c: "var(--wn)" }, baixa: { label: "Baixa", c: "var(--dg)" } } as const;
const STEPS: [Step, string][] = [["tema", "1 · Tema"], ["fontes", "2 · Fontes"], ["material", "3 · Material"]];

export function Research() {
  const [step, setStep] = useState<Step>("tema");
  const [mid] = useState(researchPrefill.materiaId);
  const [topic, setTopic] = useState(researchPrefill.topic);
  const [items, setItems] = useState<ResearchItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [saveErr, setSaveErr] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (confirm) cancelRef.current?.focus(); }, [confirm]);
  useEffect(() => {
    if (!menu) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".menu, .more")) setMenu(false); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [menu]);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape") { setConfirm(false); setMenu(false); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  useEffect(() => {
    if (researchPrefill.topic.trim().length >= 3) {
      const t = researchPrefill.topic.trim();
      researchPrefill.topic = "";
      search(undefined, t);
    }
    // eslint-disable-next-line
  }, []);

  async function search(e?: FormEvent, forced?: string) {
    e?.preventDefault();
    setFail(null);
    setBusy(true);
    try {
      setItems(await api.research((forced ?? topic).trim()));
      setOpen({});
      setSaveErr("");
      setStep("fontes");
    } catch (x) {
      setFail(toFail(x));
    } finally {
      setBusy(false);
    }
  }

  const chosen = items.filter((i) => i.on);
  const toggle = (k: number) => setItems(items.map((it, j) => (j === k ? { ...it, on: !it.on } : it)));

  async function save() {
    setSaving(true);
    setSaveErr("");
    try {
      const s = await api.researchSave(topic.trim(), chosen.map(({ title, url, text }) => ({ title, url, text })), mid);
      go(mid ? "/materia/" + mid : "/fonte/" + s.id);
    } catch (x) {
      setSaveErr((x as Error).message);
      setSaving(false);
    }
  }

  function discard() {
    setConfirm(false);
    setMenu(false);
    setItems([]);
    setOpen({});
    setSaveErr("");
    setFail(null);
    setStep("tema");
  }

  const more = (
    <div style={{ position: "relative" }}>
      <button className="more boxed" aria-label="Mais ações" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>⋯</button>
      {menu && (
        <div className="menu" role="menu">
          <button role="menuitem" onClick={() => { setMenu(false); setConfirm(true); }}>
            Pesquisar outro tema…<small>Descarta esta seleção e pede confirmação</small>
          </button>
        </div>
      )}
    </div>
  );

  const cur = STEPS.findIndex((s) => s[0] === step);

  return (
    <>
      <div>
        <p className="mono">PESQUISAR UM TEMA</p>
        <h1 style={{ marginTop: 6 }}>{step === "tema" ? "Pesquisar um tema" : topic}</h1>
        <p className="mu" style={{ marginTop: 8 }}>
          {step === "tema" ? "Digite um tema. O Engram procura na web, mostra o que achou e espera você aprovar antes de criar qualquer coisa."
            : step === "fontes" ? "Escolha quais fontes entram. Abra a origem de qualquer uma para conferir."
            : "Confira o que vai virar uma Fonte. Nada foi salvo ainda."}
        </p>
      </div>

      <div className="steps" aria-label="Passos">
        {STEPS.map((s, i) => <div key={s[0]} className={"stp" + (i === cur ? " on" : i < cur ? " past" : "")} aria-current={i === cur ? "step" : undefined}>{s[1]}</div>)}
      </div>

      {step === "tema" && (
        <form className="panel stack" onSubmit={search}>
          <label className="stack" style={{ gap: 6 }}>
            <span className="mono">TEMA</span>
            <input className="field" value={topic} onChange={(e) => setTopic(e.target.value)} minLength={3} required disabled={busy} placeholder="Ex.: Escalonamento Round-Robin" />
          </label>
          {!busy && !fail && <p className="mu" style={{ fontSize: 12, lineHeight: 1.5 }}>A pesquisa usa a busca do Google pelo provedor de IA e tem um limite diário menor que o resto. Costuma achar de 5 a 15 fontes.</p>}
          {busy && (
            <div className="stack" style={{ gap: 8 }} role="status" aria-live="polite">
              <p>A IA está pesquisando na web…</p>
              <div className="bar"><i /></div>
              <p className="mu" style={{ fontSize: 13 }}>Pode levar até 1 minuto. Nada é salvo até você aprovar as fontes.</p>
            </div>
          )}
          {fail && !busy && (fail.ai ? (
            <div className="failbox" role="alert">
              <span className="mono" style={{ color: "var(--dg)" }}>ERRO DA IA · GEMINI</span>
              <strong>{fail.title}</strong>
              <p>{fail.msg}</p>
              {fail.hint && <p className="mu" style={{ fontSize: 13 }}>{fail.hint}</p>}
              <p className="mu" style={{ fontSize: 12 }}>Não foi uma falha do Engram: quem não respondeu foi o provedor de IA.</p>
            </div>
          ) : (
            <div className="failbox warn" role="alert">
              <strong>{/fontes/i.test(fail.text) ? "Não achei fontes para esse tema" : "Não deu para pesquisar"}</strong>
              <p className="mu" style={{ fontSize: 13 }}>{fail.text}</p>
            </div>
          ))}
          <div className="row">
            <button className="btn" disabled={busy || topic.trim().length < 3}>{busy ? "Pesquisando…" : fail ? "Tentar de novo" : "Pesquisar"}</button>
            {!busy && <button type="button" className="btn2" onClick={() => go(mid ? "/materia/" + mid : "/materias")}>Voltar</button>}
            {fail?.kind === "chave" && !busy && <span className="mu" style={{ fontSize: 13 }}>Chave de IA: em breve em Configurações</span>}
          </div>
        </form>
      )}

      {step === "fontes" && (
        <>
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
            <p className="mono">{chosen.length} DE {items.length} FONTES INCLUÍDAS</p>
            {more}
          </div>
          <div className="stack">
            {items.map((it, k) => (
              <div key={it.url} className="panel stack" style={{ gap: 10, opacity: it.on ? 1 : 0.62 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "nowrap" }}>
                  <div className="row" style={{ gap: 12, alignItems: "flex-start", flexWrap: "nowrap", minWidth: 0 }}>
                    <span className="mono" style={{ color: "var(--act)", paddingTop: 3 }}>{String(k + 1).padStart(2, "0")}</span>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ wordBreak: "break-word" }}>{it.title}{dupN(items, k) > 1 ? ` (${dupN(items, k)})` : ""}</strong>
                      <div className="mu" style={{ fontSize: 12, marginTop: 3 }}>{it.type} · confiança <b style={{ color: TRUST[it.trust].c }}>{TRUST[it.trust].label}</b></div>
                    </div>
                  </div>
                  <button className={"tog" + (it.on ? " on" : "")} onClick={() => toggle(k)} aria-pressed={it.on}>{it.on ? "✓ Incluída" : "Incluir"}</button>
                </div>
                <p style={{ fontSize: 14, lineHeight: 1.55 }}>{open[it.url] || it.text.length <= 190 ? it.text : it.text.slice(0, 190).trim() + "..."}</p>
                <div className="row" style={{ gap: 14 }}>
                  {it.text.length > 190 && <button className="btn2" onClick={() => setOpen({ ...open, [it.url]: !open[it.url] })}>{open[it.url] ? "Ver menos" : "Ver resumo completo"}</button>}
                  <a href={it.url} target="_blank" rel="noreferrer" className="mono" style={{ color: "var(--act)", minHeight: 44, display: "inline-flex", alignItems: "center" }}>ABRIR A ORIGEM ↗</a>
                  {it.trust === "baixa" && <span className="mono" style={{ color: "var(--wn)" }}>FÓRUM · COMEÇA DESLIGADO</span>}
                </div>
              </div>
            ))}
          </div>
          <p className="mu" style={{ fontSize: 12, lineHeight: 1.5 }}><b>Alta</b> é documentação, ensino e enciclopédia. <b>Média</b> é site e blog. <b>Baixa</b> é fórum, que começa desligado. O texto de cada fonte é um resumo feito pela IA a partir da pesquisa: confira a origem antes de confiar.</p>
          <div className="stickybar">
            {chosen.length > 0
              ? <button className="btn" onClick={() => { setSaveErr(""); setStep("material"); }}>Montar material com {chosen.length} {chosen.length === 1 ? "fonte" : "fontes"}</button>
              : <><button className="btn" disabled>Montar material</button><span style={{ fontSize: 13, color: "var(--wn)" }}>Inclua pelo menos 1 fonte para continuar.</span></>}
          </div>
        </>
      )}

      {step === "material" && (
        <>
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
            <p className="mono">{chosen.length} {chosen.length === 1 ? "FONTE DA WEB" : "FONTES DA WEB"}</p>
            {more}
          </div>
          <div className="stack">
            {chosen.map((it, k) => (
              <div key={it.url} className="panel stack" style={{ gap: 8 }}>
                <span className="mono" style={{ color: "var(--wn)" }}>{String(k + 1).padStart(2, "0")} · DA WEB · FORA DO SLIDE</span>
                <h2 style={{ wordBreak: "break-word" }}>{it.title}</h2>
                <p style={{ lineHeight: 1.6 }}>{it.text}</p>
                <a href={it.url} target="_blank" rel="noreferrer" className="mono" style={{ wordBreak: "break-all", color: "var(--act)" }}>ORIGEM: {it.url}</a>
              </div>
            ))}
          </div>
          <p className="mu" style={{ fontSize: 12, lineHeight: 1.5 }}>Tudo aqui fica marcado como "da web" e guarda a origem. Ao salvar, vira uma Fonte: aí você gera resumo, flashcards e questões, e usa o Tutor.</p>
          {saving && <div className="bar" role="status" aria-label="Salvando"><i /></div>}
          {saveErr && (
            <div className="failbox" role="alert">
              <span className="mono" style={{ color: "var(--dg)" }}>NÃO FOI POSSÍVEL SALVAR</span>
              <p>O Engram não conseguiu salvar a Fonte agora. Não tem relação com a IA. Sua seleção continua aqui, nada se perdeu.</p>
              <p className="mu" style={{ fontSize: 12 }}>{saveErr}</p>
            </div>
          )}
          <div className="row">
            <button className="btn" disabled={saving} onClick={save}>{saving ? "Salvando…" : saveErr ? "Tentar salvar de novo" : "Salvar como Fonte"}</button>
            {!saving && <button className="btn2" onClick={() => setStep("fontes")}>Mudar as fontes</button>}
          </div>
        </>
      )}

      {confirm && (
        <div className="overlay" onClick={() => setConfirm(false)}>
          <div className="dialog panel stack" role="alertdialog" aria-modal="true" aria-labelledby="dlg-r" onClick={(e) => e.stopPropagation()}>
            <h2 id="dlg-r">Descartar esta pesquisa?</h2>
            <p style={{ lineHeight: 1.55 }}>Você perde a seleção das {chosen.length} fontes incluídas. Pesquisar outro tema usa uma nova chamada da IA com busca na web, que tem limite diário menor.</p>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button ref={cancelRef} className="btn" onClick={() => setConfirm(false)}>Cancelar</button>
              <button className="btn2" style={{ color: "var(--dg)" }} onClick={discard}>Descartar e pesquisar outro</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
