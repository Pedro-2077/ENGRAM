import { FormEvent, useRef, useState } from "react";
import { api } from "./api";
import { go } from "./router";
import { researchPrefill } from "./researchPrefill";

type Mode = "arquivo" | "texto" | "web";
const TABS: [Mode, string, string][] = [["arquivo", "Enviar arquivo", "Arquivo"], ["texto", "Colar texto", "Texto"], ["web", "Pesquisar na web", "Na web"]];

/** Adiciona uma fonte direto dentro de uma matéria (arquivo, texto colado ou pesquisa na web). */
export function AddSource({ materiaId, onAdded, onCancel }: { materiaId: number; onAdded: () => void; onCancel: () => void }) {
  const [mode, setMode] = useState<Mode>("arquivo");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [theme, setTheme] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (mode === "web") {
      researchPrefill.topic = theme.trim();
      researchPrefill.materiaId = materiaId;
      go("/pesquisar");
      return;
    }
    if (mode === "arquivo" && !file) return setErr("Escolha um arquivo PDF, TXT ou MD.");
    setBusy(true);
    try {
      if (mode === "arquivo") await api.upload(file!, title, materiaId); else await api.addText(title, text, materiaId);
      onAdded();
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>Adicionar fonte</h2>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t[0]} type="button" role="tab" aria-selected={mode === t[0]} className={mode === t[0] ? "on" : ""} onClick={() => { setMode(t[0]); setErr(""); }}>
            <span className="lg">{t[1]}</span><span className="sm">{t[2]}</span>
          </button>
        ))}
      </div>
      {mode !== "web" && (
        <label className="stack" style={{ gap: 6 }}>
          <span className="mono">TÍTULO {mode === "arquivo" ? "(OPCIONAL)" : ""}</span>
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} required={mode === "texto"} disabled={busy} placeholder="Ex.: Revisão da prova 1" />
        </label>
      )}
      {mode === "arquivo" && (
        <div className="stack" style={{ gap: 8 }}>
          <input ref={fileRef} type="file" accept=".pdf,.txt,.md" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="button" className="btn2 afile" title={file ? file.name : undefined} disabled={busy} onClick={() => fileRef.current?.click()}><span>{file ? file.name : "Escolher PDF, TXT ou MD"}</span></button>
          <p className="mu" style={{ fontSize: 12 }}>PDFs precisam ter texto selecionável. PDFs só com imagem ainda não são lidos.</p>
        </div>
      )}
      {mode === "texto" && (
        <label className="stack" style={{ gap: 6 }}>
          <span className="mono">TEXTO</span>
          <textarea className="field" value={text} onChange={(e) => setText(e.target.value)} required disabled={busy} placeholder="Cole aqui o conteúdo da aula, do slide ou do seu resumo." />
        </label>
      )}
      {mode === "web" && (
        <div className="stack" style={{ gap: 8 }}>
          <label className="stack" style={{ gap: 6 }}>
            <span className="mono">TEMA</span>
            <input className="field" value={theme} onChange={(e) => setTheme(e.target.value)} minLength={3} required placeholder="Ex.: Escalonamento Round-Robin" />
          </label>
          <p className="mu" style={{ fontSize: 12, lineHeight: 1.5 }}>A IA procura na web e mostra o que achou. Você aprova as fontes antes de criar qualquer coisa. A pesquisa tem um limite diário menor que o resto.</p>
        </div>
      )}
      {busy && (
        <div className="stack" style={{ gap: 8 }} role="status" aria-live="polite">
          <div className="bar"><i /></div>
          <p className="mu" style={{ fontSize: 12 }}>{mode === "arquivo" ? "Lendo o arquivo..." : "Salvando..."}</p>
        </div>
      )}
      {err && (
        <div className="failbox" role="alert">
          <span className="mono" style={{ color: "var(--dg)" }}>NÃO FOI POSSÍVEL ADICIONAR</span>
          <p>{err} Não tem relação com a IA.</p>
        </div>
      )}
      <div className="row">
        <button className="btn" disabled={busy || (mode === "web" && theme.trim().length < 3)}>{mode === "web" ? "Pesquisar na web" : busy ? "Enviando..." : "Adicionar fonte"}</button>
        <button type="button" className="btn2" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
