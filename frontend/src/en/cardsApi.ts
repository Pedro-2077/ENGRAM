import { auth, EnSentence } from "../api";

/** Frases do Inglês como cartões de revisão (Errei / Difícil / Bom / Fácil). Arquivo próprio para não mexer no api.ts. */
export type SCard = { intervals: Record<string, string>; last: number; back: string };
export type ReviewItem = { sentence: EnSentence; text_id: number; text_title: string; card: SCard };
export type ReviewCount = { due: number; texts: { id: number; title: string; n: number }[] };

export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (auth.token) headers.set("Authorization", "Bearer " + auth.token);
  if (init.body) headers.set("Content-Type", "application/json");
  let res: Response;
  try { res = await fetch("/api" + path, { ...init, headers }); } catch { throw new Error("Sem conexão com o servidor. Confira se o backend está rodando."); }
  if (!res.ok) {
    let msg = "Algo deu errado (" + res.status + ").";
    if (res.status === 404 || res.status === 405) msg = "O servidor do Engram está desatualizado. Feche a janela preta do iniciar.bat e abra o iniciar.bat de novo.";
    try { const j = await res.json(); if (typeof j.detail === "string" && res.status !== 405 && j.detail !== "Not Found") msg = j.detail; } catch { /* */ }
    throw new Error(msg);
  }
  return res.json();
}

export const RATE_LABELS = ["Errei", "Difícil", "Bom", "Fácil"];
export const NEW_CARD: SCard = { intervals: { "0": "10 min", "1": "1 d", "2": "1 d", "3": "3 d" }, last: -1, back: "" };

export const cardsApi = {
  ofText: (tid: number) => call<Record<string, SCard>>("/en/texts/" + tid + "/cards"),
  rate: (sid: number, rating: number) => call<SCard & { sid: number }>("/en/sentences/" + sid + "/rate", { method: "POST", body: JSON.stringify({ rating }) }),
  review: (limit = 100) => call<{ items: ReviewItem[]; next: string | null }>("/en/review?limit=" + limit),
  count: () => call<ReviewCount>("/en/review/count"),
};
