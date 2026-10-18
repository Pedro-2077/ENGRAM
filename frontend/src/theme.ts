export type Theme = "claro" | "escuro" | "neon";
export const THEMES: { id: Theme; label: string }[] = [
  { id: "claro", label: "Claro" },
  { id: "escuro", label: "Escuro" },
  { id: "neon", label: "Neon" },
];
const KEY = "engram.theme";

export function loadTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    if (t === "claro" || t === "escuro" || t === "neon") return t;
  } catch { /* sem storage */ }
  return "escuro";
}

export function applyTheme(t: Theme) {
  document.documentElement.setAttribute("data-theme", t);
  try { localStorage.setItem(KEY, t); } catch { /* sem storage */ }
}
