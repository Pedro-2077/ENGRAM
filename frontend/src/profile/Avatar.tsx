import { DEFS, BG } from "./avatarData";

export type Recipe = { f: number; h: number; g: number; m: number; b: number };
export const DEFAULT_RECIPE: Recipe = { f: 1, h: 2, g: 1, m: 1, b: 1 };
export const CAT_MAX = { h: 9, g: 5, m: 6, b: 6 } as const;
const VB = "92 64 840 840";

/** Peças do personagem ficam num <svg> escondido (uma vez) e cada camada só aponta para elas. */
export function AvatarDefs() {
  return <div aria-hidden="true" dangerouslySetInnerHTML={{ __html: DEFS }} />;
}

function Layer({ k, mask }: { k: string; mask?: string }) {
  return (
    <svg className="cl" viewBox={VB} aria-hidden="true">
      {mask ? <g mask={`url(#${mask})`}><use href={`#cl-${k}`} /></g> : <use href={`#cl-${k}`} />}
    </svg>
  );
}

/** Personagem: fundo, cabeça, boca, cabelo, orelhas, óculos e (boné/gorro) por cima. */
export function Avatar({ r, size = "md", zoom = "", label = "Seu personagem", decorative = false, className = "" }: { r: Recipe; size?: "xs" | "md" | "lg" | "sq"; zoom?: "" | "zh" | "zg" | "zm"; label?: string; decorative?: boolean; className?: string }) {
  const h = r.h;
  return (
    <span className={`pqcav ${size} ${zoom}${className ? " " + className : ""}`} {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label })}>
      <svg className="cl" viewBox="0 0 200 200" aria-hidden="true" dangerouslySetInnerHTML={{ __html: BG[r.b] || BG[1] }} />
      <Layer k="base" mask={h >= 2 ? `mk-h${h}` : undefined} />
      <Layer k={`m${r.m}`} />
      {h >= 2 && h <= 7 && <Layer k={`h${h}`} />}
      <Layer k="ears" />
      {r.g >= 2 && <Layer k={`g${r.g}`} />}
      {h >= 8 && <Layer k={`h${h}`} />}
    </span>
  );
}

/** Personagem com o anel de destaque do perfil. */
export function Ring({ children }: { children: React.ReactNode }) {
  return (
    <span className="pqw">
      {children}
      <svg className="pqrg" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="48" fill="none" stroke="var(--act)" strokeWidth="2.2" />
        <circle cx="84" cy="16" r="6" fill="var(--s1)" stroke="var(--act)" strokeWidth="2.4" />
        <circle cx="84" cy="16" r="2" fill="var(--act)" />
      </svg>
    </span>
  );
}

export const TRAIL = (
  <svg viewBox="0 0 600 88" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="M-10 74 C 90 74, 84 58, 184 56 S 300 46, 400 42 S 520 34, 620 32" fill="none" stroke="var(--act)" strokeWidth="3" strokeLinecap="round" strokeOpacity=".55" />
    <circle cx="70" cy="68" r="5" fill="var(--act)" fillOpacity=".6" />
    <circle cx="184" cy="56" r="4" fill="var(--act)" fillOpacity=".6" />
    <circle cx="520" cy="36" r="10" fill="none" stroke="var(--act)" strokeWidth="3" strokeOpacity=".7" />
    <circle cx="520" cy="36" r="3.5" fill="var(--act)" fillOpacity=".8" />
  </svg>
);

export const PART_NAMES = {
  h: ["Careca", "Curto", "Topete", "Cacheado", "Cacheado volumoso", "Longo", "Coque", "Boné", "Gorro"],
  g: ["Sem óculos", "Redondo", "Quadrado", "Escuros", "Aviador"],
  m: ["Sorriso", "Sorrisão", "Sério", "De lado", "Surpreso", "Língua de fora"],
  b: ["Cor do tema", "Neutro", "Pontos", "Rastro", "Raios", "Anéis"],
} as const;
export const ZOOM = { h: "zh", g: "zg", m: "zm", b: "" } as const;
