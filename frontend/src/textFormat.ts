/** Organiza o texto cru de um PDF só para leitura (sem IA). O texto original nunca é alterado. */
export type Block = { t: "h"; x: string; sub?: boolean } | { t: "p"; x: string } | { t: "ul"; items: string[] };

const BULLET = /^([•▪●◦·\-–—*]|\d{1,2}[.)])\s+/;
const END = /[.!?:;]$/;

export function organize(raw: string): Block[] {
  const rows = raw.split(/\r?\n/).map((l) => l.trim());
  const freq = new Map<string, number>();
  rows.forEach((l) => { if (l.length > 8) freq.set(l, (freq.get(l) ?? 0) + 1); });
  const lines = rows.filter((l) => l === "" || (!/^\d{1,4}$/.test(l) && (freq.get(l) ?? 0) < 3));

  const out: Block[] = [];
  let par: string[] = [];
  let list: string[] | null = null;
  const flushPar = () => { if (par.length) { out.push({ t: "p", x: par.join(" ") }); par = []; } };
  const flushList = () => { if (list && list.length) out.push({ t: "ul", items: list }); list = null; };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) { flushPar(); flushList(); continue; }
    if (BULLET.test(l)) {
      flushPar();
      if (!list) list = [];
      list.push(l.replace(BULLET, ""));
      continue;
    }
    if (list && list.length) {
      const last = list[list.length - 1];
      if (!/[.!?;]$/.test(last) && (/^[a-zà-ú(]/.test(l) || /[,\-–]$/.test(last))) { list[list.length - 1] = last + " " + l; continue; }
      flushList();
    }
    const next = lines[i + 1] ?? "";
    const short = l.length <= 60 && !/[.,;]$/.test(l);
    if (!par.length && short && (next === "" || BULLET.test(next) || /^[A-ZÀ-Ú]/.test(next))) {
      out.push({ t: "h", x: l, sub: l.endsWith(":") });
      continue;
    }
    if (par.length && END.test(par[par.length - 1])) flushPar();
    par.push(l);
  }
  flushPar(); flushList();
  return out;
}
