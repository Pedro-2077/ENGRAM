import { useEffect, useState } from "react";
import { Me, api, auth } from "../api";
import { setUser } from "../offline";

let cur: Me | null = null;
let failed = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function setMe(m: Me | null) { cur = m; failed = false; emit(); }
export function clearMe() { setMe(null); }
export async function reloadMe(): Promise<Me | null> {
  try { const m = await api.me(); setUser(m.id); setMe(m); return m; } catch { failed = true; emit(); return cur; }
}

/** Perfil de quem está logado, compartilhado entre as telas. */
export function useMe(): { me: Me | null; failed: boolean; reload: () => Promise<Me | null> } {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((x) => x + 1);
    subs.add(f);
    if (!cur && auth.token) reloadMe();
    return () => { subs.delete(f); };
  }, []);
  return { me: cur, failed: failed && !cur, reload: reloadMe };
}

export function plural(n: number, um: string, varios: string): string { return n === 1 ? `${n} ${um}` : `${n} ${varios}`; }

export function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return "agora";
  const m = Math.floor(s / 60);
  if (m < 60) return plural(m, "minuto", "minutos");
  const h = Math.floor(m / 60);
  if (h < 24) return plural(h, "hora", "horas");
  const d = Math.floor(h / 24);
  if (d < 30) return plural(d, "dia", "dias");
  const mo = Math.floor(d / 30);
  if (mo < 12) return mo === 1 ? "1 mês" : `${mo} meses`;
  const y = Math.floor(mo / 12);
  return plural(y, "ano", "anos");
}

export function longDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}
