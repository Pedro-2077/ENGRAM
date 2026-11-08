import { call } from "./en/cardsApi";

/** Dados da tela Hoje numa chamada só (GET /api/today). Arquivo próprio para não mexer no api.ts. */
export type TodayMat = { id: number; name: string; color: number; cover: boolean; due: number; cards: number };
export type TodayTask = { id: number; turma_id: number; turma: string; color: number; title: string; type: string; due_at: string };
export type TodayErr = { materia_id: number | null; name: string; n: number };
export type TodayData = {
  errors: TodayErr[];
  materias: TodayMat[]; mat_due: number; loose_due: number;
  en: { texts: number; words: number; words_due: number; sentences_due: number };
  done_mat: number; done_en: number; next_due: string | null;
  streak: number; week: boolean[]; weekday: number;
  tasks: TodayTask[]; sources: number;
};

export const todayApi = { get: () => call<TodayData>("/today") };
