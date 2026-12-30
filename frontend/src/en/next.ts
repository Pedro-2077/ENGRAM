import { api, EnCollection, EnText } from "../api";

export type Next = { kind: "text" | "col"; tid: number; title: string; col?: EnCollection };

/** Depois de terminar um texto: o próximo da mesma coleção; se era o último, o primeiro texto da próxima coleção com textos. */
export async function nextAfter(tid: number): Promise<Next | null> {
  const [ts, cs] = await Promise.all([api.enTexts(), api.enCollections()]);
  const cur = ts.find((t) => t.id === tid);
  if (!cur) return null;
  const inCol = (c: number | null) => ts.filter((t) => t.collection_id === c).sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.id - b.id);
  const same = inCol(cur.collection_id);
  const k = same.findIndex((t) => t.id === tid);
  if (k >= 0 && k + 1 < same.length) return { kind: "text", tid: same[k + 1].id, title: same[k + 1].title };
  const ci = cs.findIndex((c) => c.id === cur.collection_id);
  if (ci < 0) return null;
  for (const c of cs.slice(ci + 1)) {
    const first = inCol(c.id)[0];
    if (first) return { kind: "col", tid: first.id, title: first.title, col: c };
  }
  return null;
}

/** A próxima coleção (que tenha textos) depois desta. */
export async function nextCol(cid: number): Promise<EnCollection | null> {
  const [ts, cs] = await Promise.all([api.enTexts(), api.enCollections()]);
  const ci = cs.findIndex((c) => c.id === cid);
  if (ci < 0) return null;
  return cs.slice(ci + 1).find((c) => ts.some((t: EnText) => t.collection_id === c.id)) || null;
}
