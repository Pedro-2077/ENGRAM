import { useEffect, useRef, useState } from "react";
import { Ico } from "../components";

const DOWN = "M6 9l6 6 6-6";
const CHK = "M5 12.5l4.5 4.5L19 7.5";
export type Opt<T> = { value: T; label: string; sub?: string };

/** Lista de opções no visual do app (substitui o <select> do navegador). */
export function Dropdown<T extends string | number>({ value, options, onChange, label }: { value: T; options: Opt<T>[]; onChange: (v: T) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [hi, setHi] = useState(0);
  const w = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const cur = options.find((o) => o.value === value) ?? options[0];
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (!w.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [open]);
  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    const need = Math.min(320, options.length * 58 + 16);
    setUp(!!r && window.innerHeight - r.bottom < need && r.top > need);
    setHi(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (v: T) => { onChange(v); setOpen(false); btn.current?.focus(); };
  const key = (e: React.KeyboardEvent) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); show(); return; }
    if (!open) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setHi((i) => Math.min(options.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(options[hi].value); }
    else if (e.key === "Tab") setOpen(false);
  };
  return (
    <div className="ddw" ref={w} onKeyDown={key}>
      <button ref={btn} type="button" className={"field dd" + (open ? " op" : "")} aria-haspopup="listbox" aria-expanded={open} aria-label={label + ": " + cur?.label} onClick={() => (open ? setOpen(false) : show())}>
        <span>{cur?.label}</span><Ico d={DOWN} s={18} />
      </button>
      {open && (
        <div className={"ddl" + (up ? " up" : "")} role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <button key={String(o.value)} type="button" role="option" aria-selected={o.value === value} className={(o.value === value ? "on" : "") + (i === hi ? " hi" : "")} onMouseEnter={() => setHi(i)} onClick={() => pick(o.value)}>
              <span>{o.label}{o.sub && <small>{o.sub}</small>}</span>{o.value === value && <span className="ck"><Ico d={CHK} s={16} /></span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
