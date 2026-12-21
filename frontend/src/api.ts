import type { Block } from "./textFormat";
import { netFetch, setTokenGetter } from "./offline";
export type Source = {
  id: number; title: string; kind: string; status: "novo" | "pronto" | "erro"; error: string;
  created_at: string; chars: number; card_count: number; due_count: number; question_count: number; essay_count: number;
  reviewed_count: number; attempt_count: number; notebook_count: number; essay_attempt_count: number;
  materia_id: number | null; selected: boolean;
};
export type SummaryItem = { topic: string; lines: string[]; remember: string; trap: string };
export type SourceDetail = Source & { summary: SummaryItem[] };
export type Card = {
  id: number; source_id: number | null; materia_id?: number | null; src?: number[]; source_title: string; topic: string; front: string; back: string;
  due: string; reps: number; intervals: Record<string, string>; mat_id?: number | null; mat_name?: string; origin?: string; interval_days?: number;
  front_html?: string; back_html?: string; media?: CardMedia; deck?: string;
};
export type EnText = { id: number; title: string; kind: "colado" | "pdf" | "fonte"; n: number; pos: number; seen: number; source_id: number | null; materia: string; created_at: string; opened: boolean; opened_at: string | null; aud_n: number; words_n: number; collection_id: number | null; ord: number; lesson?: EnAudio | null };
export type EnAudio = { id: number; name: string; url: string; size?: number; collection_id: number | null; text_id: number | null; text_title: string; ord: number; dur: number; pos: number; done: boolean };
export type EnCollection = { id: number; name: string; color: number };
export type EnSentence = { id: number; idx: number; en: string; pt: string; pt_src: "" | "texto" | "ia" | "voce"; aud: string; aud_id: string; terms: EnTerm[]; times: (number | null)[]; prep?: boolean; par?: boolean };
export type EnTerm = { e: number[]; p: number[] };
export type EnBookS = { id: number; idx: number; en: string; pt: string; par: boolean; terms: EnTerm[] };
export type EnBook = { chapters: { text: EnText; sentences: EnBookS[] }[] };
export type EnWord = { word: string; ipa: string; pos: string; meaning: string; context: string; saved: boolean; dict?: boolean };
export type EnSummary = { texts: number; words: number; due: number };
export type EnPreview = { n: number; found: number; suspicious: boolean; preview: { en: string; pt: string }[] };
export type EnPdf = EnPreview & { title: string; text: string; pages: number; file: string };
export type EnOrg = EnPreview & { pairs: [string, string][] };
export type EnSourceGroup = { materia: string; sources: { id: number; title: string; used: boolean; english: boolean }[] };
export type MediaRef = { id: string; url: string };
export type CardMedia = Partial<Record<"img_f" | "img_b" | "aud_f" | "aud_b", MediaRef>>;
export type CardBody = { front?: string; back?: string; front_html?: string; back_html?: string; topic: string; src: number[]; media?: Record<string, string> };
export type Stats = { due_now: number; total_cards: number; sources: number; reviewed_today: number; questions_total: number; notebook_pending: number };
export type QuestionFull = { id: number; stem: string; options: string[]; correct: number; explanation: string; topic: string; src: number[]; origin: string; tries: number; hits: number; last_right: boolean | null; in_notebook: boolean };
export type QuestionBody = { stem: string; options: string[]; correct: number; explanation: string; topic: string; src: number[] };
export type Question = { id: number; source_id: number | null; materia_id?: number | null; src?: number[]; source_title: string; topic: string; stem: string; options: string[] };
export type Answer = { right: boolean; correct_index: number; explanation: string; in_notebook: boolean; mastered: boolean; cite?: string; src?: number[] };
export type ExamItem = { question_id: number; topic: string; stem: string; options: string[]; chosen: number; correct_index: number; explanation: string; right: boolean };
export type ExamResult = { total: number; correct: number; pct: number; by_topic: { topic: string; n: number; ok: number }[]; items: ExamItem[] };
export type NotebookItem = { id: number; source_id: number | null; source_title: string; topic: string; stem: string; options: string[]; correct_index: number; explanation: string; last_chosen: number; mastered: boolean };
export type Essay = { id: number; source_id: number | null; materia_id?: number | null; src?: number[]; source_title: string; topic: string; prompt: string; points: number; attempts: number; best: number | null };
export type EssayFull = { id: number; prompt: string; criteria: string[]; model_answer: string; points: number; topic: string; src: number[]; origin: string; attempts: number; best: number | null };
export type EssayBody = { prompt: string; criteria: string[]; model_answer: string; points: number; topic: string; src: number[] };
export type EssayResult = {
  attempt_id: number; score: number; points: number; headline: string; comment: string;
  criteria: { t: string; ok: boolean; note: string; src?: number[] }[]; outside: string[]; model_answer: string; can_flashcard: boolean; card_id: number | null;
};
export type TutorAnswer = { answer: string; src: string; found: boolean };

export type Materia = {
  id: number; name: string; description: string; color: number; cover: string;
  source_count: number; card_count: number; due_count: number; question_count: number; created_at: string;
};
export type MateriaLose = { sources: number; summary: boolean; cards: number; questions: number; essays: number; tutor_msgs: number };
export type MateriaDetail = Materia & { sources: Source[]; budget: number; gen: Record<string, number[]>; lose: MateriaLose };
export type TutorCite = { source_id: number; n: number; quote: string };
export type TutorMsg = { id: number; role: "me" | "ia"; text: string; cites: TutorCite[]; found: boolean; used: number[]; created_at: string };
export type PesqSite = { title: string; url: string; domain: string; type: string; trust: "alta" | "media" | "baixa" };
export type PesqMsg = { id: number; role: "me" | "ia"; text: string; sites: PesqSite[]; web: boolean; used: AiUsed | null; created_at: string };
export type StudyTopic = { topic: string; lines: string[]; remember: string; trap: string; src: number[] };
export type Study = { overview: string; topics: StudyTopic[]; card_count: number; due_count: number; reviewed_count: number; generated: boolean; sources: number[] };
export type ExamPool = { questions: QuestionFull[]; essays: EssayFull[] };
export type ExamRunItem = { t: "q" | "e"; id: number; topic: string; text: string; options: string[]; points: number };
export type ExamRun = { id: number; minutes: number; items: ExamRunItem[] };
export type ExamRow = { id: number; finished_at: string; nq: number; nd: number; used_seconds: number; grade: number | null; pending: number };
export type ExamList = { open: ExamRun | null; history: ExamRow[] };
export type ExamResItem = { t: "q" | "e"; id: number; text: string; topic: string; points: number; got: number | null; options: string[]; chosen: number | null; correct_index: number | null; explanation: string };
export type ExamDetail = { id: number; minutes: number; finished_at: string; used_seconds: number; grade: number | null; earned: number; total: number; pending: number; items: ExamResItem[] };
export type ExamFill = { q_made: number; d_made: number; errors: string[] };
export type Level = "facil" | "medio" | "dificil" | "misto";

export type ResearchItem = { title: string; url: string; text: string; type: string; trust: "alta" | "media" | "baixa"; on: boolean };

export type Avatar = { f: number; h: number; g: number; m: number; b: number };
export type Me = {
  id: number; email: string; name: string; username: string; avatar: Avatar; friend_code: string; created_at: string;
  stats: { streak: number; reviews: number; topics: number }; tfa: boolean; pw_changed_at: string | null; email_ok?: boolean;
  deletion: { at: string; purge_at: string } | null;
};
export type Friend = { id: number; name: string; username: string; avatar: Avatar; streak: number };
export type TurmaKind = "materia" | "curso" | "idioma" | "outro";
export type TurmaRole = "dono" | "lider" | "membro";
export type TPerson = { id: number; name: string; username: string; avatar: Avatar; role: TurmaRole; label: string; me: boolean };
export type TurmaCard = {
  id: number; name: string; kind: TurmaKind; color: number; pat: number; role: TurmaRole; status: "ativo" | "pendente" | "convidado"; n: number; approve: boolean;
  leader: { name: string; me: boolean; avatar: Avatar }; last: string; by: string; pending?: number;
};
export type TurmaDetail = TurmaCard & { leaders: TPerson[]; members: TPerson[]; requests: TPerson[]; invites: TPerson[]; invited?: number; sent?: number };
export type TurmaInvite = { code: string; left: number; total: number; link: string; link_on: boolean; approve: boolean };
export type TurmaPreview = { name: string; kind: TurmaKind; color: number; pat: number; n: number; approve: boolean; leader: string; state: "" | "ativo" | "pendente" | "convidado" };
export type TWho = { id: number; name: string; username: string; avatar: Avatar; role: "" | TurmaRole; label: string };
export type TComment = { id: number; who: TWho; text: string; at: string; mine: boolean };
export type ItemType = "pdf" | "img" | "doc" | "ppt" | "xls" | "aud" | "link" | "tarefa";
export type TStatus = "pend" | "late" | "sent" | "sent_late";
export type TItemBrief = { id: number; kind: "mat" | "atv"; type: ItemType; title: string; meta: string; due?: string | null };
export type TItem = TItemBrief & { who: TWho; at: string; mine: boolean; topic_id: number | null; inst?: string; my?: { status: TStatus }; stats?: { done: number; total: number } };
export type TSubFile = { n: number; name: string; size: number; type: ItemType };
export type TSub = { status: TStatus; text: string; files: TSubFile[]; at: string | null };
export type TTopic = { id: number; name: string };
export type TItems = { topics: TTopic[]; items: TItem[] };
export type TItemDetail = TItem & { url?: string; domain?: string; video?: boolean; name?: string; size?: number; ext?: string; my?: TSub; subs?: (TSub & { who: TWho })[] };
export type TPost = { id: number; who: TWho; text: string; at: string; mine: boolean; comments: TComment[]; ref: TItemBrief | null };
export type LinkPreview = { url: string; domain: string; video: boolean; title: string };
export type StudyOut = { materia_id: number; materia: string; source_id: number; created_materia: boolean; added: boolean };
export type FoundUser = { id: number; name: string; username: string; avatar: Avatar };
export type UserState = { state: "free" | "mine" | "taken" | "short" | "bad"; suggestions: string[] };
export type SessionOut = { token: string; email: string; user: Me };
export type LoginOut = Partial<SessionOut> & { need_2fa?: boolean; ticket?: string };
export type SecurityInfo = { pw_changed_at: string | null; tfa: boolean; backup_left: number; devices: number };
export type Device = { id: string; device: string; browser: string; kind: string; current: boolean; last_seen: string; created_at: string };

const KEY = "engram.token";
let token = "";
try { token = localStorage.getItem(KEY) || ""; } catch { /* sem storage */ }
let onUnauth: () => void = () => {};
let onDeleted: () => void = () => {};

setTokenGetter(() => token);

export const auth = {
  get token() { return token; },
  set(t: string) { token = t; try { localStorage.setItem(KEY, t); } catch { /* */ } },
  clear() { token = ""; try { localStorage.removeItem(KEY); } catch { /* */ } },
  onUnauthorized(fn: () => void) { onUnauth = fn; },
  onAccountDeleted(fn: () => void) { onDeleted = fn; },
};

export type Prov = "gemini" | "nvidia";
export type AiProv = {
  name: string; has_key: boolean; key_masked: string; source: "" | "app" | "env"; tested_at: string; status: "" | "ok" | "limite";
  model?: string; models?: { id: string; label: string }[];
};
export type NvModel = { id: string; label: string; on: boolean };
export type AiCfg = { mock: boolean; order: Prov[]; enabled: Record<Prov, boolean>; nvidia_models: NvModel[]; providers: Record<Prov, AiProv> };
/** Quem respondeu à última chamada de IA (cabeçalho X-AI-Used). */
export type AiUsed = { provider: Prov; name: string; model: string; switched: boolean; failed: { provider: string; kind: string }[] };
let lastAi: AiUsed | null = null;

export class AIFail extends Error {
  kind: string;
  provider: string;
  tried: { provider: string; kind: string; message: string }[] | null;
  constructor(message: string, kind: string, provider: string, tried: { provider: string; kind: string; message: string }[] | null = null) { super(message); this.kind = kind; this.provider = provider; this.tried = tried; }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", "Bearer " + token);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  let res: Response;
  res = await netFetch(path, { ...init, headers }); // sem internet: leituras vêm do caderno do aparelho (offline.ts)
  if (res.status === 401 && token) { auth.clear(); onUnauth(); }
  if (!res.ok) {
    let msg = "Algo deu errado (" + res.status + ").";
    try {
      const j = await res.json();
      if (typeof j.detail === "string") msg = j.detail;
      else if (j.detail && typeof j.detail === "object" && typeof j.detail.message === "string") {
        if (j.detail.code === "conta_em_exclusao") onDeleted();
        if (j.detail.ai) throw new AIFail(j.detail.message, j.detail.kind, j.detail.provider || "IA", j.detail.tried || null);
        msg = j.detail.message;
      }
      else if (Array.isArray(j.detail)) msg = "Confira os campos preenchidos.";
    } catch (e) { if (e instanceof AIFail) throw e; }
    throw new Error(msg);
  }
  const used = res.headers.get("X-AI-Used");
  if (used) { try { lastAi = JSON.parse(used); } catch { /* */ } }
  if (res.status === 204) return undefined as T;
  if (!(res.headers.get("content-type") || "").includes("json")) throw new Error("O servidor do Engram está desatualizado. Feche a janela preta do iniciar.bat e abra o iniciar.bat de novo.");
  return res.json();
}

/** Envia imagem ou áudio do cartão, com progresso (0 a 1). */
export function uploadMedia(kind: "img" | "aud", file: Blob, name: string, onProgress?: (p: number) => void): Promise<MediaRef> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/media");
    if (token) x.setRequestHeader("Authorization", "Bearer " + token);
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onerror = () => reject(new Error("Sem conexão com o servidor. Confira se o backend está rodando."));
    x.onload = () => {
      let j: { id?: string; url?: string; detail?: unknown } = {};
      try { j = JSON.parse(x.responseText); } catch { /* */ }
      if (x.status === 401 && token) { auth.clear(); onUnauth(); }
      if (x.status >= 200 && x.status < 300 && j.id && j.url) resolve({ id: j.id, url: j.url });
      else reject(new Error(typeof j.detail === "string" ? j.detail : "Não deu para enviar o arquivo (" + x.status + ")."));
    };
    const f = new FormData(); f.append("kind", kind); f.append("file", file, name); x.send(f);
  });
}

/** Envia um arquivo de material da turma (até 25 MB), com progresso (0 a 1). */
export function uploadTurmaFile(tid: number, file: File, message: string, topicId: number | null, onProgress?: (p: number) => void): Promise<TItem> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/turmas/" + tid + "/items/file");
    if (token) x.setRequestHeader("Authorization", "Bearer " + token);
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onerror = () => reject(new Error("Sem conexão com o servidor. Confira se o backend está rodando."));
    x.onload = () => {
      let j: TItem & { detail?: unknown } = {} as TItem;
      try { j = JSON.parse(x.responseText); } catch { /* */ }
      if (x.status === 401 && token) { auth.clear(); onUnauth(); }
      if (x.status >= 200 && x.status < 300 && j.id) resolve(j);
      else if (x.status === 404 && !j.detail) reject(new Error("O servidor do Engram está desatualizado. Feche a janela preta do iniciar.bat e abra o iniciar.bat de novo."));
      else reject(new Error(typeof j.detail === "string" ? j.detail : "Não deu para enviar o arquivo (" + x.status + ")."));
    };
    const f = new FormData();
    f.append("file", file, file.name); f.append("message", message); f.append("topic_id", String(topicId || 0));
    x.send(f);
  });
}

/** Entrega o trabalho de uma tarefa (texto e/ou até 5 arquivos de 25 MB), com progresso (0 a 1). */
export function submitTurmaWork(tid: number, iid: number, text: string, files: File[], onProgress?: (p: number) => void): Promise<TSub> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/turmas/" + tid + "/items/" + iid + "/submission");
    if (token) x.setRequestHeader("Authorization", "Bearer " + token);
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onerror = () => reject(new Error("Sem conexão com o servidor. Confira se o backend está rodando."));
    x.onload = () => {
      let j: TSub & { detail?: unknown } = {} as TSub;
      try { j = JSON.parse(x.responseText); } catch { /* */ }
      if (x.status === 401 && token) { auth.clear(); onUnauth(); }
      if (x.status >= 200 && x.status < 300 && j.status) resolve(j);
      else if (x.status === 404 && !j.detail) reject(new Error("O servidor do Engram está desatualizado. Feche a janela preta do iniciar.bat e abra o iniciar.bat de novo."));
      else reject(new Error(typeof j.detail === "string" ? j.detail : "Não deu para entregar (" + x.status + ")."));
    };
    const f = new FormData();
    f.append("text", text);
    files.forEach((fl) => f.append("files", fl, fl.name));
    x.send(f);
  });
}

/** Envia o áudio de uma lição (arquivo grande), com progresso (0 a 1). */
export function uploadLesson(file: File, b: { name: string; collection_id: number; text_id: number; dur: number }, onProgress?: (p: number) => void): Promise<EnAudio> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/en/audios");
    if (token) x.setRequestHeader("Authorization", "Bearer " + token);
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onerror = () => reject(new Error("Sem conexão com o servidor. Confira se o backend está rodando."));
    x.onload = () => {
      let j: EnAudio & { detail?: unknown } = {} as EnAudio;
      try { j = JSON.parse(x.responseText); } catch { /* */ }
      if (x.status === 401 && token) { auth.clear(); onUnauth(); }
      if (x.status >= 200 && x.status < 300 && j.id) resolve(j);
      else if (x.status === 404 && !j.detail) reject(new Error("O servidor do Engram está desatualizado. Feche a janela preta do iniciar.bat e abra o iniciar.bat de novo."));
      else reject(new Error(typeof j.detail === "string" ? j.detail : "Não deu para enviar o áudio (" + x.status + ")."));
    };
    const f = new FormData();
    f.append("file", file, file.name); f.append("name", b.name); f.append("collection_id", String(b.collection_id)); f.append("text_id", String(b.text_id)); f.append("dur", String(Math.round(b.dur || 0)));
    x.send(f);
  });
}

export const api = {
  aiCfg: () => req<AiCfg>("/settings/ai"),
  aiSaveKey: (prov: Prov, key: string) => req<AiCfg>(`/settings/ai/${prov}/key`, { method: "PUT", body: JSON.stringify({ key }) }),
  aiTest: (prov: Prov) => req<AiCfg>(`/settings/ai/${prov}/test`, { method: "POST" }),
  aiRemoveKey: (prov: Prov) => req<AiCfg>(`/settings/ai/${prov}/key`, { method: "DELETE" }),
  /** Devolve (e esquece) quem respondeu à última geração de IA, para mostrar o selo "Gerado com ...". */
  takeAi: (): AiUsed | null => { const u = lastAi; lastAi = null; return u; },
  aiChoice: (c: { mock?: boolean; gemini_model?: string; order?: Prov[]; enabled?: Partial<Record<Prov, boolean>>; nvidia_order?: string[]; nvidia_on?: Record<string, boolean> }) => req<AiCfg>("/settings/ai", { method: "PUT", body: JSON.stringify(c) }),

  // conta e perfil
  login: (login: string, password: string) => req<LoginOut>("/auth/login", { method: "POST", body: JSON.stringify({ login, password }) }),
  login2fa: (ticket: string, code: string) => req<SessionOut>("/auth/login/2fa", { method: "POST", body: JSON.stringify({ ticket, code }) }),
  forgot: (email: string) => req<{ ok: boolean }>("/auth/forgot", { method: "POST", body: JSON.stringify({ email }) }),
  resetCheck: (t: string) => req<{ username: string; name: string }>("/auth/reset?t=" + encodeURIComponent(t)),
  resetPassword: (t: string, password: string) => req<{ ok: boolean; username: string }>("/auth/reset", { method: "POST", body: JSON.stringify({ t, password }) }),
  emailResend: () => req<{ ok: boolean; already: boolean }>("/auth/email/resend", { method: "POST" }),
  emailConfirm: (t: string) => req<{ ok: boolean; username: string }>("/auth/email/confirm", { method: "POST", body: JSON.stringify({ t }) }),
  register: (name: string, username: string, email: string, password: string) => req<SessionOut>("/auth/register", { method: "POST", body: JSON.stringify({ name, username, email, password }) }),
  logout: () => req<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  usernameFree: (u: string) => req<UserState>("/auth/username?u=" + encodeURIComponent(u)),
  me: () => req<Me>("/me"),
  patchMe: (b: { name?: string; username?: string }) => req<Me>("/me", { method: "PATCH", body: JSON.stringify(b) }),
  myUsername: (u: string) => req<UserState>("/me/username?u=" + encodeURIComponent(u)),
  saveAvatar: (a: Avatar) => req<Me>("/me/avatar", { method: "PUT", body: JSON.stringify(a) }),
  friends: () => req<Friend[]>("/friends"),
  friendLookup: (code: string) => req<{ state: "ok" | "self" | "dup" | "bad"; friend?: Friend }>("/friends/lookup?code=" + encodeURIComponent(code)),
  friendAdd: (code: string) => req<Friend>("/friends", { method: "POST", body: JSON.stringify({ code }) }),
  friendRemove: (id: number) => req<{ ok: boolean }>("/friends/" + id, { method: "DELETE" }),
  // turmas
  turmas: () => req<TurmaCard[]>("/turmas"),
  turmaCreate: (b: { name: string; kind: TurmaKind; color: number; pat: number; invite: number[] }) => req<TurmaDetail>("/turmas", { method: "POST", body: JSON.stringify(b) }),
  turma: (id: number) => req<TurmaDetail>("/turmas/" + id),
  turmaPatch: (id: number, b: { name?: string; color?: number; pat?: number; approve?: boolean }) => req<TurmaDetail>("/turmas/" + id, { method: "PATCH", body: JSON.stringify(b) }),
  turmaDelete: (id: number) => req<{ ok: boolean }>("/turmas/" + id, { method: "DELETE" }),
  turmaLeave: (id: number) => req<{ ok: boolean }>("/turmas/" + id + "/leave", { method: "POST" }),
  turmaInvite: (id: number) => req<TurmaInvite>("/turmas/" + id + "/invite"),
  turmaLink: (id: number, action: "rotate" | "on" | "off") => req<TurmaInvite>("/turmas/" + id + "/invite/link", { method: "POST", body: JSON.stringify({ action }) }),
  turmaAdd: (id: number, user_ids: number[]) => req<TurmaDetail>("/turmas/" + id + "/members", { method: "POST", body: JSON.stringify({ user_ids }) }),
  turmaRole: (id: number, uid: number, role: "lider" | "membro") => req<TurmaDetail>("/turmas/" + id + "/members/" + uid, { method: "PATCH", body: JSON.stringify({ role }) }),
  turmaRemove: (id: number, uid: number) => req<TurmaDetail>("/turmas/" + id + "/members/" + uid, { method: "DELETE" }),
  turmaRequest: (id: number, uid: number, action: "accept" | "reject") => req<TurmaDetail>("/turmas/" + id + "/requests/" + uid + "/" + action, { method: "POST" }),
  turmaLookup: (b: { code?: string; token?: string }) => req<TurmaPreview>("/turmas/lookup?" + (b.token ? "token=" + encodeURIComponent(b.token) : "code=" + encodeURIComponent(b.code || ""))),
  turmaJoin: (b: { code?: string; token?: string }) => req<{ id: number; status: "ativo" | "pendente" }>("/turmas/join", { method: "POST", body: JSON.stringify(b) }),
  turmaSearch: (q: string) => req<{ user: FoundUser | null }>("/turmas/search?q=" + encodeURIComponent(q)),
  turmaPosts: (id: number) => req<TPost[]>("/turmas/" + id + "/posts"),
  turmaPost: (id: number, text: string) => req<TPost[]>("/turmas/" + id + "/posts", { method: "POST", body: JSON.stringify({ text }) }),
  turmaPostDelete: (id: number, pid: number) => req<TPost[]>("/turmas/" + id + "/posts/" + pid, { method: "DELETE" }),
  turmaComment: (id: number, pid: number, text: string) => req<TPost[]>("/turmas/" + id + "/posts/" + pid + "/comments", { method: "POST", body: JSON.stringify({ text }) }),
  turmaItems: (id: number) => req<TItems>("/turmas/" + id + "/items"),
  turmaItemMove: (id: number, iid: number, topic_id: number | null) => req<TItem>("/turmas/" + id + "/items/" + iid, { method: "PATCH", body: JSON.stringify({ topic_id }) }),
  turmaTopicCreate: (id: number, name: string) => req<TTopic[]>("/turmas/" + id + "/topics", { method: "POST", body: JSON.stringify({ name }) }),
  turmaTopicRename: (id: number, tpid: number, name: string) => req<TTopic[]>("/turmas/" + id + "/topics/" + tpid, { method: "PATCH", body: JSON.stringify({ name }) }),
  turmaTopicDelete: (id: number, tpid: number) => req<TTopic[]>("/turmas/" + id + "/topics/" + tpid, { method: "DELETE" }),
  turmaInviteReply: (id: number, action: "aceitar" | "recusar") => req<{ ok: boolean }>("/turmas/" + id + "/convite/" + action, { method: "POST" }),
  turmaItem: (id: number, iid: number) => req<TItemDetail>("/turmas/" + id + "/items/" + iid),
  turmaItemDelete: (id: number, iid: number) => req<{ ok: boolean }>("/turmas/" + id + "/items/" + iid, { method: "DELETE" }),
  turmaItemOpen: (id: number, iid: number) => req<{ url: string; external: boolean }>("/turmas/" + id + "/items/" + iid + "/open"),
  turmaItemStudy: (id: number, iid: number, b: { materia_id?: number; name?: string }) => req<StudyOut>("/turmas/" + id + "/items/" + iid + "/study", { method: "POST", body: JSON.stringify(b) }),
  turmaTarefa: (id: number, b: { title: string; inst: string; due: string | null; topic_id: number | null }) => req<TItem>("/turmas/" + id + "/items/tarefa", { method: "POST", body: JSON.stringify(b) }),
  turmaSubCancel: (id: number, iid: number) => req<TSub>("/turmas/" + id + "/items/" + iid + "/submission", { method: "DELETE" }),
  turmaSubOpen: (id: number, iid: number, uid: number, n: number) => req<{ url: string; external: boolean }>("/turmas/" + id + "/items/" + iid + "/submissions/" + uid + "/files/" + n + "/open"),
  turmaLinkPreview: (url: string) => req<LinkPreview>("/turmas/link/preview?url=" + encodeURIComponent(url)),
  turmaItemLink: (id: number, b: { url: string; title: string; message: string; topic_id: number | null }) => req<TItem>("/turmas/" + id + "/items/link", { method: "POST", body: JSON.stringify(b) }),
  security: () => req<SecurityInfo>("/security"),
  changePassword: (current: string, nw: string, sign_out_others: boolean) => req<{ ok: boolean }>("/security/password", { method: "POST", body: JSON.stringify({ current, new: nw, sign_out_others }) }),
  tfaStart: (password: string) => req<{ secret: string; uri: string }>("/security/2fa/start", { method: "POST", body: JSON.stringify({ password }) }),
  tfaConfirm: (code: string) => req<{ codes: string[] }>("/security/2fa/confirm", { method: "POST", body: JSON.stringify({ code }) }),
  tfaFinish: () => req<Me>("/security/2fa/finish", { method: "POST" }),
  tfaRegenerate: () => req<{ codes: string[] }>("/security/2fa/regenerate", { method: "POST" }),
  tfaDisable: (code: string) => req<Me>("/security/2fa/disable", { method: "POST", body: JSON.stringify({ code }) }),
  tfaCancel: () => req<{ ok: boolean }>("/security/2fa/cancel", { method: "POST" }),
  devices: () => req<Device[]>("/security/devices"),
  deviceOut: (id: string) => req<{ ok: boolean }>("/security/devices/" + id, { method: "DELETE" }),
  devicesOut: () => req<{ ok: boolean; count: number }>("/security/devices/revoke-others", { method: "POST" }),
  deleteAccount: (username: string) => req<Me>("/security/delete", { method: "POST", body: JSON.stringify({ username }) }),
  restoreAccount: () => req<Me>("/security/restore", { method: "POST" }),
  stats: () => req<Stats>("/stats"),
  sources: () => req<Source[]>("/sources"),
  source: (id: number) => req<SourceDetail>("/sources/" + id),
  sourceText: (id: number, offset = 0, limit = 6000) => req<{ text: string; chars: number; offset: number; truncated: boolean }>("/sources/" + id + "/text?offset=" + offset + "&limit=" + limit),
  sourceOrganized: (id: number) => req<{ blocks: Block[] | null }>("/sources/" + id + "/organized"),
  organizeSource: (id: number) => req<{ blocks: Block[] }>("/sources/" + id + "/organize", { method: "POST" }),
  looseSources: () => req<Source[]>("/sources?loose=true"),
  addText: (title: string, text: string, materiaId?: number) => req<Source>("/sources/text", { method: "POST", body: JSON.stringify({ title, text, materia_id: materiaId ?? null }) }),
  upload: (file: File, title: string, materiaId?: number) => { const f = new FormData(); f.append("file", file); f.append("title", title); if (materiaId) f.append("materia_id", String(materiaId)); return req<Source>("/sources/upload", { method: "POST", body: f }); },
  generate: (id: number) => req<SourceDetail>("/sources/" + id + "/generate", { method: "POST" }),
  remove: (id: number) => req<void>("/sources/" + id, { method: "DELETE" }),
  cards: (id: number) => req<Card[]>("/sources/" + id + "/cards"),
  due: (sourceId?: number, materiaId?: number, deck?: string) => req<Card[]>("/cards/due" + (sourceId ? "?source_id=" + sourceId : materiaId ? "?materia_id=" + materiaId : deck ? "?deck=" + deck : "")),
  enSummary: () => req<EnSummary>("/en/summary"),
  enTexts: () => req<EnText[]>("/en/texts"),
  enCreate: (title: string, text: string, kind: "colado" | "pdf", pairs?: [string, string][], collection_id?: number) => req<{ text: EnText; found: number }>("/en/texts", { method: "POST", body: JSON.stringify({ title, text, kind, pairs, collection_id }) }),
  enCollections: () => req<EnCollection[]>("/en/collections"),
  enColCreate: (name: string, text_ids: number[] = []) => req<EnCollection>("/en/collections", { method: "POST", body: JSON.stringify({ name, text_ids }) }),
  enColPatch: (id: number, b: { name?: string; order?: number[] }) => req<EnCollection>("/en/collections/" + id, { method: "PATCH", body: JSON.stringify(b) }),
  enColDelete: (id: number) => req<void>("/en/collections/" + id, { method: "DELETE" }),
  enAudios: () => req<EnAudio[]>("/en/audios"),
  enAudPatch: (id: number, b: { name?: string; collection_id?: number; text_id?: number; pos?: number; done?: boolean; dur?: number }) => req<EnAudio>("/en/audios/" + id, { method: "PATCH", body: JSON.stringify(b) }),
  enAudOrder: (collection_id: number, ids: number[]) => req<{ ok: boolean }>("/en/audios/order", { method: "POST", body: JSON.stringify({ collection_id, ids }) }),
  enAudDelete: (id: number) => req<void>("/en/audios/" + id, { method: "DELETE" }),
  enOrganize: (text: string) => req<EnOrg>("/en/organize", { method: "POST", body: JSON.stringify({ text }) }),
  enParsePdf: (file: File) => { const f = new FormData(); f.append("file", file); return req<EnPdf>("/en/parse-pdf", { method: "POST", body: f }); },
  enSources: () => req<EnSourceGroup[]>("/en/sources"),
  enFromSources: (ids: number[], collection_id?: number) => req<EnText[]>("/en/texts/from-sources", { method: "POST", body: JSON.stringify({ ids, collection_id }) }),
  enText: (id: number) => req<{ text: EnText; sentences: EnSentence[] }>("/en/texts/" + id),
  enPatch: (id: number, b: { title?: string; pos?: number; collection_id?: number }) => req<EnText>("/en/texts/" + id, { method: "PATCH", body: JSON.stringify(b) }),
  enDelete: (id: number) => req<void>("/en/texts/" + id, { method: "DELETE" }),
  enTranslate: (id: number, idx: number) => req<EnSentence[]>("/en/texts/" + id + "/translate", { method: "POST", body: JSON.stringify({ idx }) }),
  enEditPt: (sid: number, pt: string) => req<EnSentence>("/en/sentences/" + sid, { method: "PATCH", body: JSON.stringify({ pt }) }),
  enEditSentence: (sid: number, b: { en?: string; pt?: string; aud?: string }) => req<EnSentence>("/en/sentences/" + sid, { method: "PATCH", body: JSON.stringify(b) }),
  enMap: (sid: number, b: { terms: EnTerm[]; times: (number | null)[] }) => req<EnSentence>("/en/sentences/" + sid + "/map", { method: "PUT", body: JSON.stringify(b) }),
  enSuggestMap: (sid: number) => req<{ terms: EnTerm[] }>("/en/sentences/" + sid + "/suggest-map", { method: "POST" }),
  enAlignAi: (sid: number) => req<{ times: (number | null)[] }>("/en/sentences/" + sid + "/align-ai", { method: "POST" }),
  enUndo: (id: number) => req<{ text: EnText; sentences: EnSentence[] }>("/en/texts/" + id + "/undo", { method: "POST" }),
  enMerge: (sid: number) => req<{ text: EnText; sentences: EnSentence[] }>("/en/sentences/" + sid + "/merge", { method: "POST" }),
  enSplit: (sid: number, en_at: number, pt_at: number | null) => req<{ text: EnText; sentences: EnSentence[] }>("/en/sentences/" + sid + "/split", { method: "POST", body: JSON.stringify({ en_at, pt_at }) }),
  enInsert: (tid: number, at: number, en: string, pt: string) => req<{ text: EnText; sentences: EnSentence[] }>("/en/texts/" + tid + "/sentences", { method: "POST", body: JSON.stringify({ at, en, pt }) }),
  enDelSentence: (sid: number) => req<{ text: EnText; sentences: EnSentence[] }>("/en/sentences/" + sid, { method: "DELETE" }),
  enRetranslate: (sid: number) => req<EnSentence>("/en/sentences/" + sid + "/retranslate", { method: "POST" }),
  enPrepare: (id: number, idx: number) => req<EnSentence[]>("/en/texts/" + id + "/prepare", { method: "POST", body: JSON.stringify({ idx }) }),
  enExplain: (sid: number, word: string) => req<EnWord>("/en/sentences/" + sid + "/explain", { method: "POST", body: JSON.stringify({ word }) }),
  enBook: (cid: number) => req<EnBook>("/en/collections/" + cid + "/book"),
  enPhrase: (sid: number, text: string) => req<{ pt: string; cached: boolean; text: string }>("/en/sentences/" + sid + "/phrase", { method: "POST", body: JSON.stringify({ text }) }),
  enWordPeek: (sid: number, word: string) => req<EnWord & { found: boolean }>("/en/sentences/" + sid + "/word", { method: "POST", body: JSON.stringify({ word, peek: true }) }),
  enWord: (sid: number, word: string) => req<EnWord>("/en/sentences/" + sid + "/word", { method: "POST", body: JSON.stringify({ word }) }),
  enSaveWord: (sid: number, word: string) => req<{ card: Card; existed: boolean }>("/en/sentences/" + sid + "/save-word", { method: "POST", body: JSON.stringify({ word }) }),
  enWords: () => req<Card[]>("/en/words"),
  enWordCreate: (b: CardBody) => req<Card>("/en/words", { method: "POST", body: JSON.stringify(b) }),
  research: (topic: string) => req<ResearchItem[]>("/research", { method: "POST", body: JSON.stringify({ topic }) }),
  researchSave: (topic: string, items: { title: string; url: string; text: string }[], materiaId?: number) => req<Source>("/research/save", { method: "POST", body: JSON.stringify({ topic, items, materia_id: materiaId ?? null }) }),
  genEssays: (id: number) => req<{ count: number }>("/sources/" + id + "/generate-essays", { method: "POST" }),
  essays: (sourceId?: number) => req<Essay[]>("/essays" + (sourceId ? "?source_id=" + sourceId : "")),
  gradeEssay: (id: number, answer: string) => req<EssayResult>("/essays/" + id + "/grade", { method: "POST", body: JSON.stringify({ answer }) }),
  essayFlashcard: (attemptId: number) => req<Card>("/essay-attempts/" + attemptId + "/flashcard", { method: "POST" }),
  tutor: (id: number, question: string) => req<TutorAnswer>("/sources/" + id + "/tutor", { method: "POST", body: JSON.stringify({ question }) }),
  genQuestions: (id: number) => req<{ count: number }>("/sources/" + id + "/generate-questions", { method: "POST" }),
  practice: (n: number, sourceId?: number) => req<Question[]>("/questions/practice?n=" + n + (sourceId ? "&source_id=" + sourceId : "")),
  answer: (id: number, choice: number, mode: "pratica" | "caderno" = "pratica") => req<Answer>("/questions/" + id + "/answer", { method: "POST", body: JSON.stringify({ choice, mode }) }),
  examNew: (n: number, sourceId?: number) => req<Question[]>("/exams/new?n=" + n + (sourceId ? "&source_id=" + sourceId : "")),
  examSubmit: (answers: { question_id: number; choice: number }[]) => req<ExamResult>("/exams/submit", { method: "POST", body: JSON.stringify({ answers }) }),
  notebook: (status: "pending" | "done") => req<NotebookItem[]>("/notebook?status=" + status),
  master: (id: number, undo = false) => req<Answer>("/questions/" + id + "/master" + (undo ? "?undo=true" : ""), { method: "POST" }),
  review: (id: number, rating: number) => req<Card>("/cards/" + id + "/review", { method: "POST", body: JSON.stringify({ rating }) }),

  // matérias
  materias: () => req<Materia[]>("/materias"),
  materia: (id: number) => req<MateriaDetail>("/materias/" + id),
  createMateria: (b: { name: string; description: string; color: number; cover: string }) => req<Materia>("/materias", { method: "POST", body: JSON.stringify(b) }),
  editMateria: (id: number, b: Partial<{ name: string; description: string; color: number; cover: string }>) => req<Materia>("/materias/" + id, { method: "PATCH", body: JSON.stringify(b) }),
  deleteMateria: (id: number) => req<void>("/materias/" + id, { method: "DELETE" }),
  moveSources: (b: { source_ids: number[]; materia_id?: number; new_name?: string; to_loose?: boolean }) => req<Materia | null>("/sources/move", { method: "POST", body: JSON.stringify(b) }),
  setSelection: (id: number, ids: number[]) => req<MateriaDetail>("/materias/" + id + "/selection", { method: "POST", body: JSON.stringify({ selected_ids: ids }) }),
  tutorHistory: (id: number) => req<TutorMsg[]>("/materias/" + id + "/tutor"),
  tutorAsk: (id: number, question: string) => req<TutorMsg>("/materias/" + id + "/tutor", { method: "POST", body: JSON.stringify({ question }) }),
  tutorClear: (id: number) => req<void>("/materias/" + id + "/tutor", { method: "DELETE" }),
  pesquisaHistory: (id: number) => req<PesqMsg[]>("/materias/" + id + "/pesquisa"),
  pesquisaAsk: (id: number, question: string) => req<PesqMsg>("/materias/" + id + "/pesquisa", { method: "POST", body: JSON.stringify({ question }) }),
  pesquisaClear: (id: number) => req<void>("/materias/" + id + "/pesquisa", { method: "DELETE" }),
  pesquisaSave: (id: number, b: { message_id: number | null; title: string; selected: boolean }) => req<Source>("/materias/" + id + "/pesquisa/save", { method: "POST", body: JSON.stringify(b) }),
  pesquisaCards: (id: number, message_id: number) => req<{ source: Source; count: number }>("/materias/" + id + "/pesquisa/cards", { method: "POST", body: JSON.stringify({ message_id }) }),
  study: (id: number) => req<Study>("/materias/" + id + "/study"),
  studyGenerate: (id: number) => req<Study>("/materias/" + id + "/study/generate", { method: "POST" }),
  materiaCards: (id: number) => req<Card[]>("/materias/" + id + "/cards"),
  cardCreate: (mid: number, b: CardBody) => req<Card>("/materias/" + mid + "/cards", { method: "POST", body: JSON.stringify(b) }),
  cardEdit: (id: number, b: CardBody) => req<Card>("/cards/" + id, { method: "PATCH", body: JSON.stringify(b) }),
  cardDelete: (id: number) => req<{ ok: boolean }>("/cards/" + id, { method: "DELETE" }),
  cardsDeleteMany: (ids: number[]) => req<{ ok: boolean; deleted: number[] }>("/cards/delete-many", { method: "POST", body: JSON.stringify({ ids }) }),
  cardsGenerate: (mid: number, count: number) => req<Card[]>("/materias/" + mid + "/cards/generate", { method: "POST", body: JSON.stringify({ count }) }),
  materiaQuestions: (id: number) => req<{ questions: Question[]; sources: number[] }>("/materias/" + id + "/questions"),
  materiaQuestionsAll: (id: number) => req<QuestionFull[]>("/materias/" + id + "/questions/all"),
  questionCreate: (mid: number, b: QuestionBody) => req<QuestionFull>("/materias/" + mid + "/questions", { method: "POST", body: JSON.stringify(b) }),
  questionEdit: (id: number, b: QuestionBody) => req<QuestionFull>("/questions/" + id, { method: "PATCH", body: JSON.stringify(b) }),
  questionDelete: (id: number) => req<{ ok: boolean }>("/questions/" + id, { method: "DELETE" }),
  materiaQuestionsGenerate: (id: number, level: Level, count: number) => req<{ questions: Question[]; sources: number[] }>("/materias/" + id + "/questions/generate", { method: "POST", body: JSON.stringify({ level, count }) }),
  materiaEssaysAll: (id: number) => req<EssayFull[]>("/materias/" + id + "/essays/all"),
  essayCreate: (id: number, b: EssayBody) => req<EssayFull>("/materias/" + id + "/essays", { method: "POST", body: JSON.stringify(b) }),
  essayEdit: (eid: number, b: EssayBody) => req<EssayFull>("/essays/" + eid, { method: "PATCH", body: JSON.stringify(b) }),
  essayDelete: (eid: number) => req<{ ok: boolean }>("/essays/" + eid, { method: "DELETE" }),
  materiaEssaysGenerate: (id: number, count: number) => req<EssayFull[]>("/materias/" + id + "/essays/generate", { method: "POST", body: JSON.stringify({ count }) }),
  examPool: (mid: number) => req<ExamPool>("/materias/" + mid + "/exam/pool"),
  examFill: (mid: number, nq: number, nd: number) => req<ExamFill>("/materias/" + mid + "/exam/fill", { method: "POST", body: JSON.stringify({ nq, nd }) }),
  examsList: (mid: number) => req<ExamList>("/materias/" + mid + "/exams"),
  examCreate: (mid: number, minutes: number, items: { t: "q" | "e"; id: number }[]) => req<ExamRun>("/materias/" + mid + "/exams", { method: "POST", body: JSON.stringify({ minutes, items }) }),
  examFinish: (id: number, answers: Record<number, number>, essays: { id: number; score: number | null }[], used_seconds: number) => req<ExamDetail>("/exams/" + id + "/finish", { method: "POST", body: JSON.stringify({ answers, essays, used_seconds }) }),
  examEssayScore: (id: number, essay_id: number, score: number) => req<ExamDetail>("/exams/" + id + "/essay", { method: "PATCH", body: JSON.stringify({ essay_id, score }) }),
  examDetail: (id: number) => req<ExamDetail>("/exams/" + id),
  examRedo: (id: number) => req<ExamRun>("/exams/" + id + "/redo", { method: "POST" }),
  examDelete: (id: number) => req<void>("/exams/" + id, { method: "DELETE" }),
};
