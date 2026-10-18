export function Logo({ size = 28 }: { size?: number }) {
  // Proposta A (Rastro). Cores vêm do tema: --tx no desenho e --act no anel.
  const glow = "var(--logo-glow, none)";
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" role="img" aria-label="Engram" style={{ filter: glow }}>
      <path d="M14 46 C 24 46, 22 30, 32 30 S 42 18, 50 18" stroke={LOGO.fg} strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="14" cy="46" r="5" fill={LOGO.fg} />
      <circle cx="32" cy="30" r="4" fill={LOGO.fg} />
      <circle cx="50" cy="18" r="7" stroke={LOGO.ac} strokeWidth="3.4" />
      <circle cx="50" cy="18" r="2.6" fill={LOGO.ac} />
    </svg>
  );
}
// No Neon o anel é magenta; nos outros temas usa o destaque do tema.
const LOGO = { fg: "var(--logo-fg, var(--tx))", ac: "var(--logo-ac, var(--act))" };
