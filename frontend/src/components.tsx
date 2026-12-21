import { CSSProperties, ReactNode, useEffect, useRef, useState } from "react";
import { AiUsed, api, MateriaDetail } from "./api";
import { Fail } from "./aiError";
import { go } from "./router";

export const COLORS = ["#7C6CF0", "#1FB58F", "#F2A33A", "#E8704F", "#3AA0E8"];

export function colorOf(i: number) { return COLORS[((i % COLORS.length) + COLORS.length) % COLORS.length]; }

export function coverStyle(m: { cover: string; color: number }): CSSProperties {
  if (m.cover) return { backgroundImage: `url(${m.cover})`, backgroundSize: "cover", backgroundPosition: "center" };
  return { backgroundColor: colorOf(m.color), backgroundImage: "linear-gradient(135deg, rgba(255,255,255,.2), rgba(0,0,0,.3))" };
}

/** Capa da matéria: foto ou cor com a inicial. O pai define a altura e position: relative. */
export function Cover({ m, name, children }: { m: { cover: string; color: number }; name: string; children?: ReactNode }) {
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", ...coverStyle(m) }}>
      {!m.cover && <span aria-hidden="true" style={{ fontSize: 44, fontWeight: 700, color: "rgba(255,255,255,.55)" }}>{name.trim().charAt(0).toUpperCase()}</span>}
      {children}
    </div>
  );
}

/** Diálogo de confirmação: diz o que se perde, foco em "Cancelar", Esc fecha. */
export function Confirm(p: { title: string; body: ReactNode; note?: string; cta: string; danger?: boolean; busy?: boolean; onCancel: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape") p.onCancel(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line
  }, []);
  return (
    <div className="overlay" onClick={p.onCancel}>
      <div className="dialog panel stack" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="dlg-t">{p.title}</h2>
        <div style={{ lineHeight: 1.55 }}>{p.body}</div>
        {p.note && <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{p.note}</p>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button ref={ref} className="btn" onClick={p.onCancel}>Cancelar</button>
          <button className="btn2" disabled={p.busy} style={p.danger === false ? undefined : { color: "var(--dg)" }} onClick={p.onConfirm}>{p.busy ? "Aguarde..." : p.cta}</button>
        </div>
      </div>
    </div>
  );
}

/** Menu secundário "⋯". */
export function Dots(p: { label: string; items: { label: string; sub?: string; danger?: boolean; onClick: () => void }[]; boxed?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".menu, .more")) setOpen(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [open]);
  if (p.items.length === 0) return null;
  return (
    <div style={{ position: "relative", flex: "0 0 auto" }}>
      <button className={"more" + (p.boxed ? " boxed" : "")} aria-label={p.label} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>⋯</button>
      {open && (
        <div className="menu" role="menu">
          {p.items.map((it, k) => (
            <button key={k} role="menuitem" className={it.danger ? "dg" : undefined} onClick={(e) => { e.stopPropagation(); setOpen(false); it.onClick(); }}>{it.label}{it.sub && <small>{it.sub}</small>}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Busy({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="stack" style={{ gap: 8 }} role="status" aria-live="polite">
      <p><strong>{text}</strong></p>
      <div className="bar"><i /></div>
      <p className="mu" style={{ fontSize: 13 }}>{hint ?? "Pode levar até 1 minuto. Você pode continuar nesta página."}</p>
    </div>
  );
}

/** Erro ao falar com a IA: deixa claro que a falha foi do provedor, não do app. */
export function FailBox({ fail, kept }: { fail: Fail; kept?: string }) {
  const kindWhy: Record<string, string> = { limite: "sem cota agora", chave: "chave recusada", conexao: "não respondeu a tempo", modelo: "modelo indisponível", ilegivel: "resposta ilegível" };
  return (
    <div className="failbox" role="alert">
      <span className="mono" style={{ color: "var(--dg)" }}>{fail.tried ? "NINGUÉM RESPONDEU" : fail.ai ? "ERRO DA IA · " + (fail.provider || "IA").toUpperCase() : "NÃO DEU CERTO"}</span>
      <strong>{fail.title}</strong>
      <p>{fail.ai ? fail.msg : fail.text}</p>
      {fail.tried && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, lineHeight: 1.45 }}>
          {fail.tried.map((t) => <p key={t.provider}><strong>{t.provider}</strong> · {kindWhy[t.kind] || "falhou"}{t.message ? " (" + t.message.replace(/\.$/, "") + ")" : ""}</p>)}
        </div>
      )}
      {fail.hint && <p className="mu" style={{ fontSize: 13 }}>{fail.hint}</p>}
      {fail.ai && <p className="mu" style={{ fontSize: 12 }}>Não foi uma falha do Engram: quem não respondeu foi o provedor de IA.</p>}
      {fail.ai && <div className="row"><a className="btn2" style={{ minHeight: 40, display: "inline-flex", alignItems: "center", textDecoration: "none" }} href="#/config/ia">Abrir Configurações</a></div>}
      {kept && <p className="ok" style={{ fontSize: 12 }}>{kept}</p>}
    </div>
  );
}

/** Selo "Gerado com ...": mostra quem respondeu e, se houve troca, explica. */
export function Selo({ used }: { used: AiUsed | null }) {
  if (!used) return null;
  const why = used.failed.map((f) => f.provider).join(" e ");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span className={"selo" + (used.switched ? " sw" : "")}>Gerado com {used.model}{used.provider === "nvidia" ? " (NVIDIA)" : ""}</span>
      {used.switched && <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{why ? (used.failed[0].kind === "limite" ? `O ${why} estava sem cota` : "O " + why + " estava com problema") : "O provedor principal falhou"}, então o Engram trocou sozinho para a NVIDIA. O texto pode ter um estilo um pouco diferente.</p>}
    </div>
  );
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Carrega a matéria e deixa recarregar depois de qualquer mudança. */
export function useMateria(id: number) {
  const [m, setM] = useState<MateriaDetail | null>(null);
  const [err, setErr] = useState("");
  const load = async () => {
    try { setM(await api.materia(id)); setErr(""); } catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { setM(null); load(); /* eslint-disable-next-line */ }, [id]);
  return { m, setM, err, reload: load };
}

export const selectedIds = (m: MateriaDetail) => m.sources.filter((s) => s.selected).map((s) => s.id);
export const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Quanto das fontes marcadas a IA lê de uma vez (em %). Passou de 100%: cada fonte é lida só em parte. */
export function usage(m: MateriaDetail) {
  const total = m.sources.filter((s) => s.selected).reduce((a, s) => a + s.chars, 0);
  return { total, pct: Math.round((total / m.budget) * 100) };
}

export function MateriaHeader({ m, eyebrow, title, sub, extra }: { m: { id: number; name: string }; eyebrow: string; title: string; sub: string; extra?: ReactNode }) {
  return (
    <div>
      <button className="btn2" onClick={() => go("/materia/" + m.id)} style={{ minHeight: 40, marginBottom: 14 }}>‹ {m.name}</button>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <p className="mono">{eyebrow}</p>
          <h1 style={{ marginTop: 6 }}>{title}</h1>
          <p className="mu" style={{ marginTop: 8 }}>{sub}</p>
        </div>
        {extra}
      </div>
    </div>
  );
}

/** "Fontes em uso": mostra quais fontes entram e deixa marcar/desmarcar (vale para todas as ferramentas da matéria). */
export function SourceStrip({ m, onChange, open: openProp, setOpen: setOpenProp }: { m: MateriaDetail; onChange: (m: MateriaDetail) => void; open?: boolean; setOpen?: (b: boolean) => void }) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = setOpenProp ?? setOpenState;
  const [err, setErr] = useState("");
  const sel = selectedIds(m);
  const u = usage(m);
  async function apply(ids: number[]) {
    setErr("");
    try { onChange(await api.setSelection(m.id, ids)); } catch (e) { setErr((e as Error).message); }
  }
  const toggle = (id: number) => apply(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const allOn = sel.length === m.sources.length;
  return (
    <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} style={{ width: "100%", minHeight: 56, padding: "8px 16px", border: 0, background: "transparent", color: "var(--tx)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, textAlign: "left" }}>
        <span><span className="mono" style={{ display: "block" }}>FONTES EM USO</span><span style={{ display: "block", marginTop: 2, fontSize: 14, fontWeight: 600 }}>{sel.length === 0 ? "Nenhuma fonte marcada" : `${plural(sel.length, "fonte", "fontes")} de ${m.sources.length} em uso`}</span></span>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--act)" }}>Mudar fontes</span>
      </button>
      {open && (
        <div className="stack" style={{ gap: 8, padding: "4px 16px 16px", borderTop: "1px solid var(--bd)" }}>
          {m.sources.map((s) => (
            <div key={s.id} className="row" style={{ flexWrap: "nowrap", gap: 8, paddingTop: 10 }}>
              <CheckBox on={s.selected} label={"Marcar " + s.title} onClick={() => toggle(s.id)} />
              <div style={{ fontSize: 14, lineHeight: 1.4, minWidth: 0, wordBreak: "break-word" }}>{s.title}</div>
            </div>
          ))}
          {err && <p className="err" role="alert">{err}</p>}
          <div><button className="btn2" onClick={() => apply(allOn ? [] : m.sources.map((s) => s.id))}>{allOn ? "Limpar seleção" : "Marcar todas"}</button></div>
        </div>
      )}
      <div style={{ padding: "0 16px 12px" }}>
        <div className="progress"><i style={{ width: Math.min(u.pct, 100) + "%", background: u.pct > 100 ? "var(--wn)" : undefined }} /></div>
        {u.pct > 100 && <p className="mu" style={{ fontSize: 12, marginTop: 6 }}>As fontes marcadas passam do que a IA lê de uma vez ({u.pct}%). Cada uma será lida só em parte.</p>}
      </div>
    </div>
  );
}

export function CheckBox({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button aria-label={label} aria-pressed={on} onClick={(e) => { e.stopPropagation(); onClick(); }} style={{ flex: "0 0 auto", width: 44, height: 44, border: 0, background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", margin: "-10px 0 -10px -10px" }}>
      <span style={{ width: 22, height: 22, boxSizing: "border-box", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, border: "2px solid " + (on ? "var(--ac)" : "var(--mu)"), background: on ? "var(--ac)" : "transparent", color: "var(--acfg)" }}>{on ? "✓" : ""}</span>
    </button>
  );
}

export function StaleBanner({ m, made }: { m: MateriaDetail; made: number[] }) {
  const sel = selectedIds(m);
  if (made.length === 0 || sameSet(made, sel)) return null;
  const now = sel.length === 0 ? "nenhuma está marcada" : `${plural(sel.length, "fonte", "fontes")} ${sel.length === 1 ? "marcada" : "marcadas"}`;
  return (
    <div className="failbox warn" role="status">
      <span className="mono" style={{ color: "var(--wn)" }}>DESATUALIZADO</span>
      <p style={{ lineHeight: 1.5 }}>Feito com {made.length} {made.length === 1 ? "fonte" : "fontes"}; agora {now}. O que veio só das fontes desmarcadas aparece apagado. Para refazer só com a seleção atual, use o ⋯.</p>
    </div>
  );
}

/** Etiquetas das fontes (ids) de onde algo veio; as desmarcadas ficam riscadas. */
export function SrcTags({ m, ids }: { m: MateriaDetail; ids: number[] }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      {ids.map((id) => {
        const s = m.sources.find((x) => x.id === id);
        if (!s) return <span key={id} className="badge mu" style={{ textDecoration: "line-through" }}>fonte apagada</span>;
        return (
          <button key={id} type="button" className="badge srcb" aria-label={"Fonte: " + s.title} style={{ color: s.selected ? "var(--act)" : "var(--mu)", textDecoration: s.selected ? "none" : "line-through" }}>
            {shortName(s.title)}<span className="stip" role="tooltip">{s.title}</span>
          </button>
        );
      })}
    </span>
  );
}

/** Cabeçalho de uma ferramenta dentro da matéria (título da tela + menu secundário). */
export function ToolHead({ eyebrow, title, sub, menu }: { eyebrow: string; title: string; sub: string; menu?: { label: string; sub?: string; onClick: () => void }[] }) {
  return (
    <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", alignItems: "flex-start" }}>
      <div style={{ minWidth: 0 }}>
        <p className="mono">{eyebrow}</p>
        <h1 style={{ marginTop: 6 }}>{title}</h1>
        <p className="mu" style={{ marginTop: 8 }}>{sub}</p>
      </div>
      {menu && menu.length > 0 && <Dots boxed label="Mais ações" items={menu} />}
    </div>
  );
}

export const shortName = (t: string) => { const w = t.split(/\s[-:–·]\s|:\s/)[0].trim(); return w.length > 26 ? w.slice(0, 24) + "…" : w; };

export const IC = {
  menu: "M4 7h16M4 12h16M4 17h16",
  chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z",
  res: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h11",
  q: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8.5 12.5l2.5 2.5 4.5-5",
  ed: "M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4",
  pv: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
  plus: "M12 5v14 M5 12h14",
  play: "M8 5v14l11-7z",
  send: "M5 12h14 M13 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  chL: "M15 6l-6 6 6 6",
  chR: "M9 6l6 6-6 6",
  pin: "M12 17v5 M9 3h6l-1 6 3 3H7l3-3z",
  x: "M6 6l12 12 M18 6L6 18",
  sel: "M4 4h16v16H4z M8 12.5l3 3 5-6",
  chk: "M5 12.5l4.5 4.5L19 7.5",
  fon: "M6 3h9l4 4v14H6z M14 3v5h5 M9 13h7 M9 17h5",
  est: "M4 8h14v10H4z M7 5h14v10",
  cards: "M4 6h16v12H4z M4 11h16",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5.5 M12 7.6v.4",
  web: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
};

export function Ico({ d, s = 20 }: { d: string; s?: number }) {
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
  );
}
