import { useEffect, useState } from "react";

export type MateriaTool = "tutor" | "resumo" | "cartoes" | "questoes" | "diss" | "prova" | "fonte" | "pesquisa" | "erros";

export type Route =
  | { name: "hoje" }
  | { name: "materias" }
  | { name: "materia"; id: number; tool?: MateriaTool; fonte?: number }
  | { name: "organizar" }
  | { name: "fonte"; id: number }
  | { name: "estudar"; sourceId?: number; materiaId?: number; deck?: "en"; only?: "mat" }
  | { name: "ingles"; tab: "textos" | "palavras" | "audios"; col?: number }
  | { name: "turmas"; token?: string }
  | { name: "turma"; id: number }
  | { name: "ingles-texto"; id: number }
  | { name: "ingles-revisar"; tid?: number; ids?: number[]; fromHoje?: boolean; col?: number }
  | { name: "ingles-editar"; id: number; idx: number; des?: boolean }
  | { name: "questoes"; sourceId?: number }
  | { name: "escrever"; sourceId?: number }
  | { name: "pesquisar" }
  | { name: "prova" }
  | { name: "caderno" }
  | { name: "config"; area?: "ia" | "perfil" | "personagem" | "dados" | "seguranca" | "senha" | "duas" | "dispositivos" | "offline" };

export function parse(hash: string): Route {
  const p = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (p[0] === "materias" || p[0] === "fontes") return { name: "materias" };
  if (p[0] === "organizar") return { name: "organizar" };
  if (p[0] === "materia" && Number(p[1])) {
    const id = Number(p[1]);
    const t = p[2];
    if (t === "fonte" && Number(p[3])) return { name: "materia", id, tool: "fonte", fonte: Number(p[3]) };
    if (t === "resumo" || t === "estudo") return { name: "materia", id, tool: "resumo" };
    if (t === "cartoes") return { name: "materia", id, tool: "cartoes" };
    if (t === "questoes") return { name: "materia", id, tool: "questoes" };
    if (t === "diss") return { name: "materia", id, tool: "diss" };
    if (t === "pesquisa") return { name: "materia", id, tool: "pesquisa" };
    if (t === "prova") return { name: "materia", id, tool: "prova" };
    if (t === "erros") return { name: "materia", id, tool: "erros" };
    if (t === "treino") return { name: "materia", id, tool: p[3] === "d" ? "diss" : p[3] === "p" ? "prova" : "questoes" };
    return { name: "materia", id };
  }
  if (p[0] === "fonte" && Number(p[1])) return { name: "fonte", id: Number(p[1]) };
  if (p[0] === "ingles" && p[1] === "revisar" && p[2] === "hoje") return { name: "ingles-revisar", fromHoje: true };
  if (p[0] === "ingles" && p[1] === "revisar" && p[2] === "c" && Number(p[3])) return { name: "ingles-revisar", col: Number(p[3]) };
  if (p[0] === "ingles" && p[1] === "revisar") return { name: "ingles-revisar", tid: Number(p[2]) || undefined, ids: p[3] ? p[3].split(",").map(Number).filter(Boolean) : undefined };
  if (p[0] === "ingles" && p[1] === "texto" && Number(p[2]) && p[3] === "editar") return { name: "ingles-editar", id: Number(p[2]), idx: Number(p[4]) || 0, des: p[5] === "destaques" };
  if (p[0] === "ingles" && p[1] === "texto" && Number(p[2])) return { name: "ingles-texto", id: Number(p[2]) };
  if (p[0] === "ingles" && p[1] === "colecao" && Number(p[2])) return { name: "ingles", tab: "textos", col: Number(p[2]) };
  if (p[0] === "ingles") return { name: "ingles", tab: p[1] === "palavras" ? "palavras" : p[1] === "audios" ? "audios" : "textos" };
  if (p[0] === "turmas" && Number(p[1])) return { name: "turma", id: Number(p[1]) };
  if (p[0] === "turmas") return { name: "turmas" };
  if (p[0] === "t" && p[1]) return { name: "turmas", token: p[1] };
  if (p[0] === "estudar" && p[1] === "en") return { name: "estudar", deck: "en" };
  if (p[0] === "estudar" && p[1] === "materias") return { name: "estudar", only: "mat" };
  if (p[0] === "estudar" && p[1] === "m") return { name: "estudar", materiaId: Number(p[2]) || undefined };
  if (p[0] === "estudar") return { name: "estudar", sourceId: Number(p[1]) || undefined };
  if (p[0] === "questoes") return { name: "questoes", sourceId: Number(p[1]) || undefined };
  if (p[0] === "escrever") return { name: "escrever", sourceId: Number(p[1]) || undefined };
  if (p[0] === "pesquisar") return { name: "pesquisar" };
  if (p[0] === "prova") return { name: "prova" };
  if (p[0] === "caderno") return { name: "caderno" };
  if (p[0] === "config") {
    if (p[1] === "ia") return { name: "config", area: "ia" };
    if (p[1] === "offline") return { name: "config", area: "offline" };
    if (p[1] === "perfil") return { name: "config", area: p[2] === "personagem" ? "personagem" : p[2] === "dados" ? "dados" : "perfil" };
    if (p[1] === "seguranca") return { name: "config", area: p[2] === "senha" ? "senha" : p[2] === "duas" ? "duas" : p[2] === "dispositivos" ? "dispositivos" : "seguranca" };
    return { name: "config" };
  }
  return { name: "hoje" };
}

export function go(path: string) {
  window.location.hash = path;
}

export function useRoute(): Route {
  const [r, setR] = useState<Route>(() => parse(window.location.hash));
  useEffect(() => {
    const f = () => setR(parse(window.location.hash));
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return r;
}
