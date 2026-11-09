import { call } from "./cardsApi";

/** Marcas das frases: negrito (posições do inglês) e expressões (trecho com o sentido). O português acompanha pelo mapeamento. */
export type ExMark = { a: number; b: number; text: string; meaning: string };
export type SMarks = { bold: number[]; ex: ExMark[] };
export type ExSug = { sid: number; idx: number; a: number; b: number; text: string; meaning: string };
export const NO_MARKS: SMarks = { bold: [], ex: [] };

export const marksApi = {
  ofText: (tid: number) => call<Record<string, SMarks>>(`/en/texts/${tid}/marks`),
  bold: (sid: number, a: number, b: number) => call<SMarks>(`/en/sentences/${sid}/bold`, { method: "POST", body: JSON.stringify({ a, b }) }),
  expr: (sid: number, a: number, b: number, meaning = "") => call<SMarks>(`/en/sentences/${sid}/expression`, { method: "POST", body: JSON.stringify({ a, b, meaning }) }),
  exprEdit: (sid: number, a: number, b: number, meaning: string) => call<SMarks>(`/en/sentences/${sid}/expression`, { method: "PATCH", body: JSON.stringify({ a, b, meaning }) }),
  exprOff: (sid: number, a: number, b: number) => call<SMarks>(`/en/sentences/${sid}/expression?a=${a}&b=${b}`, { method: "DELETE" }),
  find: (tid: number) => call<ExSug[]>(`/en/texts/${tid}/find-expressions`, { method: "POST" }),
};

/** Tradução escondida (padrão) ou aberta: decide se tocar na palavra mostra o significado, na leitura e na revisão. Fica guardada neste aparelho. */
const TKEY = "engram.en.revtr";
export type TrPref = "hidden" | "open";
export const trPref = {
  get: (): TrPref | null => { try { const v = localStorage.getItem(TKEY); return v === "hidden" || v === "open" ? v : null; } catch { return null; } },
  set: (v: TrPref | null) => { try { if (v) localStorage.setItem(TKEY, v); else localStorage.removeItem(TKEY); } catch { /* sem storage */ } },
};
