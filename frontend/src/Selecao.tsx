/** Selecionar vários itens de uma lista e apagar de uma vez (Palavras, cartões, questões...). */
import { useEffect, useMemo, useState } from "react";
import { IC, Ico } from "./components";

/** Guarda quais itens estão marcados. Itens que saem da lista saem da seleção sozinhos. */
export function useSel(ids: number[]) {
  const [on, setOn] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const key = ids.join(",");
  useEffect(() => {
    setPicked((p) => { const keep = new Set([...p].filter((x) => ids.includes(x))); return keep.size === p.size ? p : keep; });
    // eslint-disable-next-line
  }, [key]);
  useEffect(() => {
    if (!on) return;
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !document.querySelector(".overlay")) stop(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line
  }, [on]);
  const n = useMemo(() => ids.filter((x) => picked.has(x)).length, [key, picked]); // eslint-disable-line
  const all = ids.length > 0 && n === ids.length;
  function stop() { setOn(false); setPicked(new Set()); }
  return {
    on, n, all, picked: ids.filter((x) => picked.has(x)),
    has: (id: number) => picked.has(id),
    start: () => setOn(true),
    stop,
    toggle: (id: number) => setPicked((p) => { const x = new Set(p); if (x.has(id)) x.delete(id); else x.add(id); return x; }),
    toggleAll: () => setPicked((p) => (all ? new Set([...p].filter((x) => !ids.includes(x))) : new Set([...p, ...ids]))),
  };
}
export type Sel = ReturnType<typeof useSel>;

/** Botão "Selecionar" (no celular só o ícone). */
export function SelBtn({ sel, label = "Selecionar vários" }: { sel: Sel; label?: string }) {
  return (
    <button type="button" className="btn2 sel-bt" aria-label={label} title={label} onClick={sel.start}>
      <Ico d={IC.sel} s={18} /><span className="lb">Selecionar</span>
    </button>
  );
}

/** Barra de cima no modo seleção: sair, quantas marcadas e marcar/desmarcar todas. */
export function SelBar({ sel, one, many, m }: { sel: Sel; one: string; many: string; m?: boolean }) {
  return (
    <div className="sel-bar" role="toolbar" aria-label="Seleção">
      <button type="button" className="x" aria-label="Sair da seleção" onClick={sel.stop}><Ico d={IC.x} s={18} /></button>
      <b aria-live="polite">{sel.n === 0 ? "Toque para marcar" : sel.n + " " + (sel.n === 1 ? one : many)}</b>
      <button type="button" className="btn2 all" onClick={sel.toggleAll}>{(sel.all ? "Desmarcar " : "Marcar ") + (m ? "todos" : "todas")}</button>
    </div>
  );
}

/** Caixinha de marcar, no começo da linha. */
export function Ck() {
  return <span className="ck" aria-hidden="true"><Ico d={IC.chk} s={14} /></span>;
}

/** Props de uma linha <li> no modo seleção. */
export function selRow(sel: Sel, id: number, label: string) {
  const on = sel.has(id);
  return {
    className: "cm-row sl" + (on ? " on" : ""),
    role: "checkbox" as const, "aria-checked": on, tabIndex: 0, "aria-label": label,
    onClick: () => sel.toggle(id),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sel.toggle(id); } },
  };
}

/** Barra de baixo: quantos e o botão vermelho de apagar. */
export function SelAct({ sel, noun, cta = "Apagar", onDel }: { sel: Sel; noun: [string, string]; cta?: string; onDel: () => void }) {
  if (!sel.on) return null;
  return (
    <>
      <div className="sel-spc" aria-hidden="true" />
      <div className="sel-act" role="region" aria-label="Ações da seleção">
        <span><b>{sel.n}</b> {sel.n === 1 ? noun[0] : noun[1]}</span>
        <button type="button" className="btn dgr" disabled={sel.n === 0} onClick={onDel}>{cta} {sel.n || ""}</button>
      </div>
    </>
  );
}

/** Roda uma ação em vários itens, poucos de cada vez. Devolve os que deram certo. */
export async function forMany(ids: number[], fn: (id: number) => Promise<unknown>, at = 4): Promise<{ ok: number[]; fail: number }> {
  const ok: number[] = [];
  let fail = 0, i = 0;
  async function worker() {
    while (i < ids.length) {
      const id = ids[i++];
      try { await fn(id); ok.push(id); } catch { fail++; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(at, ids.length) }, worker));
  return { ok, fail };
}

