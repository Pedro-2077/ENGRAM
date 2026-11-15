// Regra da senha (criar conta e trocar senha): a mesma nos dois lugares e no servidor.
export const PW_MIN = 10;
export type PwLvl = "short" | "weak" | "mid" | "strong";

// Senhas que todo mundo tenta primeiro (o servidor tem a mesma lista).
const COMMON = new Set([
  "1234567890", "0123456789", "12345678910", "1234567891", "123456789a", "a123456789", "qwertyuiop", "asdfghjkl1",
  "senha12345", "senha123456", "minhasenha", "minhasenha1", "senhasenha", "password12", "password123", "passw0rd123",
  "iloveyou12", "abc1234567", "abcdefghij", "1q2w3e4r5t", "q1w2e3r4t5", "1qaz2wsx3edc", "qwerty1234", "qwerty12345",
  "brasil1234", "flamengo123", "corinthians", "palmeiras1", "vasco12345", "botafogo12", "fluminense", "1111111111",
  "0000000000", "1212121212", "aaaaaaaaaa", "engram1234", "engram12345", "estudar123", "estudos123", "admin12345",
]);

function simple(p: string): boolean {
  const l = p.toLowerCase();
  if (COMMON.has(l)) return true;
  if (new Set(l).size <= 2) return true; // "aaaaaaaaaa", "ababababab"
  const seq = "abcdefghijklmnopqrstuvwxyz0123456789qwertyuiopasdfghjklzxcvbnm";
  return seq.includes(l) || seq.split("").reverse().join("").includes(l);
}

export function pwLevel(p: string, avoid: string[] = []): { lv: PwLvl; why: string } {
  if (p.length < PW_MIN) return { lv: "short", why: "" };
  if (simple(p)) return { lv: "weak", why: "Essa senha é das mais usadas. Quem tenta adivinhar começa por ela." };
  const l = p.toLowerCase();
  for (const a of avoid) {
    const w = a.toLowerCase().replace(/^@/, "").split("@")[0];
    if (w.length >= 3 && l.includes(w)) return { lv: "weak", why: "Não use seu nome, @usuário ou e-mail na senha. É a primeira coisa que alguém tenta." };
  }
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  return { lv: p.length >= 14 || classes >= 3 ? "strong" : "mid", why: "" };
}

export function pwHint(p: string, lv: PwLvl, why: string): string {
  if (lv === "short") return p ? `Muito curta: faltam ${PW_MIN - p.length} caracteres.` : `Use ${PW_MIN} caracteres ou mais. Uma frase longa funciona bem.`;
  if (lv === "weak") return why;
  if (lv === "mid") return "Aceitável. Com 14 caracteres ou mais, ou misturando letras, números e símbolos, fica forte.";
  return "Forte.";
}
