import { ReactNode, useEffect, useRef, useState } from "react";
import { Ico, IC } from "../components";
import { go } from "../router";
import { P } from "./icons";

export const PI = ({ d, s = 18 }: { d: string; s?: number }) => <Ico d={d} s={s} />;
export function Spin({ s = 16 }: { s?: number }) { return <span className="spin" style={{ display: "inline-flex" }}><Ico d={P.SPIN} s={s} /></span>; }

export type InfoItem = [string, string];

/** Cabeçalho da tela: voltar, título numa linha, "i" com a explicação e, à direita, ações. */
export function Head({ title, back, onBack, backLabel, info, right }: { title: string; back?: string; onBack?: () => void; backLabel?: string; info?: { title: string; items: InfoItem[] }; right?: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setOpen(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [open]);
  return (
    <div style={{ position: "relative" }}>
      <div className="row" style={{ flexWrap: "nowrap", alignItems: "center", gap: 6 }}>
        {(back || onBack) && <button className="more" aria-label={backLabel || "Voltar"} onClick={() => (onBack ? onBack() : go(back as string))}><Ico d={IC.back} s={20} /></button>}
        <h1 style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{title}</h1>
        {info && <button className="infob" aria-label={info.title} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}><Ico d={IC.info} s={20} /></button>}
        <div style={{ marginLeft: "auto" }}>{right}</div>
      </div>
      {info && open && (
        <div className="pop" role="dialog" aria-label={info.title}>
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>{info.title}</strong><button className="more" aria-label="Fechar" onClick={() => setOpen(false)}><Ico d={IC.x} s={16} /></button></div>
          {info.items.map(([b, t]) => <div className="pi" key={b}><b>{b}</b><span>{t}</span></div>)}
        </div>
      )}
    </div>
  );
}

/** Aviso curto no rodapé da tela. */
export function useToast(): [ReactNode, (t: string) => void] {
  const [t, setT] = useState("");
  const h = useRef<number>();
  const flash = (x: string) => { setT(x); window.clearTimeout(h.current); h.current = window.setTimeout(() => setT(""), 3500); };
  useEffect(() => () => window.clearTimeout(h.current), []);
  return [t ? <div className="toast" role="status"><Ico d={P.CHK} s={18} /><span>{t}</span></div> : null, flash];
}

/** Diálogo com erro opcional, foco em "Cancelar" e Esc para fechar. */
export function Dlg(p: { title: string; children?: ReactNode; err?: { title: string; body: string } | null; cta: string; busy?: boolean; danger?: boolean; disabled?: boolean; onCancel: () => void; onOk: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !p.busy) p.onCancel(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line
  }, [p.busy]);
  return (
    <div className="overlay" onClick={() => !p.busy && p.onCancel()}>
      <div className="dialog panel stack" role="alertdialog" aria-modal="true" aria-labelledby="pdlg-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="pdlg-t">{p.title}</h2>
        {p.children}
        {p.err && <div className="fbox" role="alert"><p className="mono" style={{ color: "var(--dg)" }}>NÃO DEU CERTO</p><p style={{ fontWeight: 600 }}>{p.err.title}</p><p style={{ lineHeight: 1.5, fontSize: 14 }}>{p.err.body}</p></div>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button ref={ref} className="btn" disabled={p.busy} onClick={p.onCancel}>Cancelar</button>
          <button className="btn2" disabled={p.busy || p.disabled} style={p.danger ? { color: "var(--dg)" } : undefined} onClick={p.onOk}>{p.busy ? "Aguarde..." : p.cta}</button>
        </div>
      </div>
    </div>
  );
}

/** Erro de rede ou do servidor, em português claro. */
export function failText(e: unknown): { title: string; body: string } {
  const m = (e as Error)?.message || "";
  if (/^Sem conexão/.test(m)) return { title: "Não deu para falar com o servidor", body: "Sem internet, ou o servidor está fora do ar agora. Nada foi alterado." };
  return { title: "O servidor recusou", body: m || "Tente de novo em instantes." };
}

export function Skel({ h = 60 }: { h?: number }) { return <div className="skl" style={{ height: h }} aria-hidden="true" />; }

export function LoadFail({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="fbox" role="alert">
      <p style={{ fontWeight: 600 }}>{title}</p>
      <p style={{ fontSize: 14, lineHeight: 1.5 }}>Sem internet, ou o servidor está fora do ar agora.</p>
      <div><button className="lkb" onClick={onRetry}>Tentar de novo</button></div>
    </div>
  );
}
