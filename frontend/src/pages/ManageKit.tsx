import { useEffect, useRef } from "react";
import { Ico, IC } from "../components";

const SPARK = "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z";

export type Qty = number | "auto" | "other";
export const qtyCount = (q: Qty, other: number) => (q === "auto" ? 0 : q === "other" ? other : q);

/** Escolha do "Novo ...": à mão ou com IA. Clicar fora, X e Esc fecham. */
export function Choose({ title, handSub, sources, onClose, onHand, onAi }: { title: string; handSub: string; sources: number; onClose: () => void; onHand: () => void; onAi: () => void }) {
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const off = sources === 0;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="cch-t" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><h2 id="cch-t">{title}</h2><button className="more" aria-label="Fechar" onClick={onClose}><Ico d={IC.x} s={18} /></button></div>
        <p className="mu" style={{ fontSize: 14 }}>Como você quer criar?</p>
        <button ref={ref} className="cm-opt3" onClick={onHand}><span className="oi"><Ico d={IC.ed} s={22} /></span><span className="ot"><b>Escrever à mão</b><small>{handSub}</small></span></button>
        <button className={"cm-opt3" + (off ? " dis" : "")} aria-disabled={off} onClick={() => { if (!off) onAi(); }}><span className="oi"><Ico d={SPARK} s={22} /></span><span className="ot"><b>Gerar com IA</b><small>{off ? "Marque ao menos uma fonte para usar." : `A partir d${sources === 1 ? "a fonte marcada" : `as ${sources} fontes marcadas`}. Usa 1 chamada da sua cota de IA.`}</small></span></button>
      </div>
    </div>
  );
}

/** Três quantidades prontas (padrão 5, 10, 15), Outra (1 até max, padrão 40) e Automática. */
export function QtyPicker({ label, noun, qty, setQty, other, setOther, autoHint, options = [5, 10, 15], max = 40 }: { label: string; noun: string; qty: Qty; setQty: (q: Qty) => void; other: number; setOther: (n: number) => void; autoHint: string; options?: number[]; max?: number }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span className="mono">{label}</span>
      <div className="cm-qty" role="radiogroup" aria-label={"Quantidade de " + noun}>
        {options.map((n) => <button key={n} role="radio" aria-checked={qty === n} className={"chip" + (qty === n ? " on" : "")} onClick={() => setQty(n)}>{n}</button>)}
        <button role="radio" aria-checked={qty === "other"} className={"chip" + (qty === "other" ? " on" : "")} onClick={() => setQty("other")}>Outra</button>
        <button role="radio" aria-checked={qty === "auto"} className={"chip wide" + (qty === "auto" ? " on" : "")} onClick={() => setQty("auto")}>Automática</button>
      </div>
      {qty === "other" && (
        <div className="row" style={{ gap: 10, flexWrap: "nowrap", alignItems: "center" }}>
          <button className="cm-step" aria-label="Menos um" onClick={() => setOther(Math.max(1, other - 1))}>−</button>
          <input className="field" style={{ width: 84, textAlign: "center" }} inputMode="numeric" aria-label={"Quantidade de " + noun} value={other} onChange={(e) => { const v = parseInt(e.target.value.replace(/\D/g, ""), 10); setOther(Number.isNaN(v) ? 1 : Math.min(max, Math.max(1, v))); }} />
          <button className="cm-step" aria-label="Mais um" onClick={() => setOther(Math.min(max, other + 1))}>+</button>
          <span className="mu" style={{ fontSize: 13 }}>de 1 a {max}</span>
        </div>
      )}
      {qty === "auto" && <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{autoHint}</p>}
    </div>
  );
}
