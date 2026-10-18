import { AIFail } from "./api";

export type Fail = { kind: string; title: string; msg: string; hint: string; ai: boolean; text: string; provider: string; tried: { provider: string; kind: string; message: string }[] | null };

export const ERR: Record<string, { title: string; msg: string; hint: string }> = {
  limite: { title: "Limite do provedor de IA atingido", msg: "O Gemini recusou o pedido porque o limite gratuito acabou por agora.", hint: "Espere alguns minutos e tente de novo. Se acontecer muito, use a sua própria chave de IA em Configurações." },
  chave: { title: "Chave de IA recusada", msg: "O Gemini não aceitou a chave de IA configurada.", hint: "Confira ou troque a chave em Configurações." },
  conexao: { title: "Sem resposta do provedor de IA", msg: "O Gemini não respondeu (sem conexão ou demorou demais).", hint: "Confira sua internet e tente de novo." },
  modelo: { title: "Modelo de IA indisponível", msg: "O Google não liberou esse modelo para a sua conta.", hint: "Escolha outro modelo em Configurações → Avançado." },
  ilegivel: { title: "Resposta da IA ilegível", msg: "O Gemini respondeu, mas num formato que o Engram não conseguiu ler.", hint: "Tente de novo; costuma funcionar na segunda vez." },
};

export function toFail(e: unknown): Fail {
  if (e instanceof AIFail) {
    if (e.tried && e.tried.length > 1) {
      return { kind: e.kind, title: "Nenhum provedor de IA respondeu agora", msg: "Tentei cada um, na ordem:", hint: "Tente de novo em alguns minutos. Se isso se repetir, confira as chaves em Configurações.", ai: true, text: e.message, provider: e.provider, tried: e.tried };
    }
    const k = ERR[e.kind] || ERR.ilegivel;
    const sw = (s: string) => (e.provider === "NVIDIA" ? s.split("O Gemini").join("A NVIDIA") : s).split("Gemini").join(e.provider === "IA" ? "Gemini" : e.provider).split("O Google não liberou").join("O Google não liberou");
    return { kind: e.kind, title: sw(k.title), msg: sw(k.msg), hint: sw(k.hint), ai: true, text: e.message, provider: e.provider, tried: null };
  }
  const m = (e as Error).message;
  return { kind: "app", title: "Não deu para gerar", msg: m, hint: "", ai: false, text: m, provider: "", tried: null };
}
