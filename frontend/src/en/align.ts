/** Marca automática: acha onde cada palavra começa no áudio pelas pausas e pelo tamanho das palavras. Roda no aparelho, sem IA. */
const FRAME = 0.01; // 10 ms

type Ctx = typeof AudioContext;

export async function autoAlign(url: string, words: string[]): Promise<{ times: number[]; dur: number }> {
  // via=app: o servidor entrega os bytes (o depósito fica em outro endereço e o navegador bloquearia a leitura)
  const buf = await (await fetch(url + (url.includes("?") ? "&" : "?") + "via=app")).arrayBuffer();
  const C: Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: Ctx }).webkitAudioContext;
  const ctx = new C();
  let audio: AudioBuffer;
  try { audio = await ctx.decodeAudioData(buf); } finally { ctx.close().catch(() => {}); }
  const sr = audio.sampleRate, hop = Math.max(1, Math.round(sr * FRAME));
  const ch = audio.getChannelData(0);
  const n = Math.floor(ch.length / hop);
  const rms = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let sum = 0;
    for (let i = f * hop, e = i + hop; i < e; i++) sum += ch[i] * ch[i];
    rms[f] = Math.sqrt(sum / hop);
  }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] || 0;
  const noise = q(0.1), peak = q(0.95);
  const thr = noise + (peak - noise) * 0.12;
  const on = Array.from(rms, (v) => v > thr);
  const first = on.indexOf(true), last = on.lastIndexOf(true);
  const dur = audio.duration;
  const W = words.map((w) => Math.max(1, w.replace(/[^\p{L}\p{N}']/gu, "").length) + 2);
  const total = W.reduce((a, b) => a + b, 0);
  if (first < 0) return { times: words.map((_, k) => round((k / words.length) * dur)), dur };

  // trechos com voz, separados por pausas de pelo menos 60 ms
  const segs: [number, number][] = [];
  let a = first, gap = 0;
  for (let f = first; f <= last; f++) {
    if (on[f]) { if (gap >= 6) { segs.push([a, f - gap]); a = f; } gap = 0; } else gap++;
  }
  segs.push([a, last + 1]);
  const voiced = segs.reduce((s, [x, y]) => s + (y - x), 0);
  // posição de cada palavra no "tempo com voz" (proporcional ao tamanho) levada para o tempo real
  const toReal = (v: number) => {
    let left = v;
    for (const [x, y] of segs) { if (left <= y - x) return (x + left) * FRAME; left -= y - x; }
    return (last + 1) * FRAME;
  };
  const onsets = segs.map(([x]) => x * FRAME);
  // uma pausa entre cada palavra: cada trecho com voz é uma palavra
  if (onsets.length === words.length) return { times: onsets.map(round), dur };
  const used = new Set<number>();
  const out: number[] = [];
  let acc = 0;
  for (let k = 0; k < words.length; k++) {
    let t = toReal((acc / total) * voiced);
    acc += W[k];
    // se um começo de fala está perto, a palavra começa nele
    let best = -1, bd = 0.22;
    onsets.forEach((o, i) => { const d = Math.abs(o - t); if (!used.has(i) && d < bd) { bd = d; best = i; } });
    if (best >= 0) { t = onsets[best]; used.add(best); }
    if (k > 0) t = Math.max(t, out[k - 1] + 0.04);
    out.push(round(Math.min(t, dur)));
  }
  return { times: out, dur };
}

const round = (x: number) => Math.round(x * 100) / 100;
