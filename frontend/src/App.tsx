import { useEffect, useState } from "react";
import { api, auth } from "./api";
import { Logo } from "./Logo";
import { go, useRoute } from "./router";
import { THEMES, Theme, applyTheme, loadTheme } from "./theme";
import { Login } from "./pages/Login";
import { Today } from "./pages/Today";
import { call, cardsApi } from "./en/cardsApi";
import { Materias } from "./pages/Materias";
import { Materia } from "./pages/Materia";
import { Organizar } from "./pages/Organizar";
import { SourcePage } from "./pages/SourcePage";
import { Settings } from "./pages/Settings";
import { Study } from "./pages/Study";
import { Practice } from "./pages/Practice";
import { Essays } from "./pages/Essays";
import { Research } from "./pages/Research";
import { Exam } from "./pages/Exam";
import { Notebook } from "./pages/Notebook";
import { Ingles } from "./pages/Ingles";
import { InglesRevisar } from "./pages/InglesRevisar";
import { InglesTexto } from "./pages/InglesTexto";
import { LessonBar } from "./en/Audios";
import { InglesEditar } from "./pages/InglesEditar";
import { Turmas } from "./turmas/Turmas";
import { Turma } from "./turmas/Turma";
import { AvatarDefs } from "./profile/Avatar";
import { Excluida } from "./profile/Excluida";
import { clearMe, reloadMe, useMe } from "./profile/me";
import { ConfirmLink, EmailBar, EmailGate } from "./profile/EmailConfirm";
import { NetIcon, NetPop, NetToast } from "./NetStatus";
import { forgetDevice, nameFor, onAppOpen, setMainLists } from "./offline";
import "./downloads"; // arquivos guardados no aparelho (fase 4)
import { todayApi } from "./todayApi";

const NAVKEY = "engram.nav";
const GEAR = "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z";
const icon = {
  hoje: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  materias: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  questoes: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8.5 12.5l2.5 2.5 4.5-5",
  escrever: "M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4",
  prova: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
  caderno: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h11",
  ingles: "M4 5h7 M7.5 3v2 M5.5 9c1.5 3 3.5 5 6 6 M10 5c-.5 4-2.8 8-6 10 M13 20l4-9 4 9 M14.5 17h5",
  turmas: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1 M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M21 19v-1a4 4 0 0 0-3-3.9 M15.5 3.1a3.5 3.5 0 0 1 0 6.8",
};

function Ico({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const SWATCH: Record<Theme, string> = { claro: "#F4F4F8", escuro: "#0B0B10", neon: "#00E5FF" };
const SUN = "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4";
const MOON = "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z";

/** Botão de tema que abre um dropdown com Claro / Escuro / Neon. */
function ThemeMenu({ theme, setTheme, top, onLogout }: { theme: Theme; setTheme: (t: Theme) => void; top?: boolean; onLogout?: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (!(e.target as Element).closest(".tw")) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [open]);
  const ic = theme === "claro" ? SUN : MOON;
  return (
    <div className={"tw" + (top ? " top" : "")}>
      {top
        ? <button className="themeic" title="Tema" aria-label="Tema" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Ico d={ic} /></button>
        : <button className="nav" title="Tema" aria-label="Tema" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Ico d={ic} /> <span className="lb">Tema</span></button>}
      {open && (
        <div className="tpop" role="menu" aria-label="Tema">
          {THEMES.map((t) => (
            <button key={t.id} role="menuitemradio" aria-checked={theme === t.id} onClick={() => { setTheme(t.id); setOpen(false); }}>
              <i className="sw" style={{ background: SWATCH[t.id] }} /><span>{t.label}</span>{theme === t.id && <Ico d="M5 12.5l4.5 4.5L19 7.5" />}
            </button>
          ))}
          {onLogout && <button role="menuitem" onClick={() => { setOpen(false); go("/config"); }} style={{ borderTop: "1px solid var(--bd)", borderRadius: 0, marginTop: 4 }}><Ico d={GEAR} /><span>Configurações</span></button>}
          {onLogout && <button role="menuitem" onClick={onLogout}><Ico d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M16 8l4 4-4 4M20 12H9" /><span>Sair</span></button>}
        </div>
      )}
    </div>
  );
}

/** Tema na tela de login: só o ícone no canto (sol/lua), abrindo o mesmo menu do app. */
function ThemePicker({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  return <ThemeMenu theme={theme} setTheme={setTheme} top />;
}

/** Só carrega o perfil quando há login. */
function useMe2(logged: boolean) {
  const r = useMe();
  return logged ? r : { ...r, me: null };
}

export function App() {
  // uma edição feita sem internet não entrou (mudada depois em outro aparelho): a tela volta a mostrar o que vale
  const [dataKey, setDataKey] = useState(0);
  useEffect(() => { const f = () => setDataKey((k) => k + 1); window.addEventListener("engram:recarregar", f); return () => window.removeEventListener("engram:recarregar", f); }, []);
  const [logged, setLogged] = useState(!!auth.token);
  const [resetT, setResetT] = useState(() => new URLSearchParams(window.location.search).get("senha") || ""); // link do e-mail "Esqueci a senha"
  const [confirmT, setConfirmT] = useState(() => new URLSearchParams(window.location.search).get("confirmar") || ""); // link do e-mail "Confirmar e-mail"
  const [theme, setThemeState] = useState<Theme>(loadTheme());
  const route = useRoute();
  const [rail, setRailState] = useState<boolean>(() => { try { return localStorage.getItem(NAVKEY) !== "full"; } catch { return true; } });
  const setRail = (v: boolean) => { setRailState(v); try { localStorage.setItem(NAVKEY, v ? "rail" : "full"); } catch { /* sem storage */ } };
  const [badges, setBadges] = useState<{ hoje: number; caderno: number }>({ hoje: 0, caderno: 0 });

  const [netOpen, setNetOpen] = useState(false);
  useEffect(() => { auth.onUnauthorized(() => { clearMe(); forgetDevice(); setLogged(false); }); auth.onAccountDeleted(() => { reloadMe(); }); }, []);
  useEffect(() => {
    if (!logged) return;
    // caderno do aparelho: ao sincronizar, guarda também as listas principais e cada matéria por inteiro
    setMainLists(async (track) => {
      const [mats, , , , , , texts, cols, , words, turmas] = await Promise.all([track("Matérias", api.materias()), track("Perfil", api.me()), track("Resumo do dia", api.stats()),
        track("Hoje", todayApi.get()), track("Frases do inglês", cardsApi.count()), track("Cartões para revisar", api.due()),
        track("Textos do inglês", api.enTexts()), track("Coleções do inglês", api.enCollections()), track("Áudios do inglês", api.enAudios()),
        track("Palavras do inglês", api.enWords()), track("Turmas", api.turmas())]);
      for (const m of mats || []) nameFor("/materias/" + m.id, m.name);
      for (const t of texts || []) nameFor("/en/texts/" + t.id, t.title);
      for (const c of cols || []) nameFor("/en/collections/" + c.id, c.name);
      for (const m of mats || []) await Promise.all([track(m.name, api.materia(m.id)), track(m.name, api.study(m.id)), track(m.name, api.materiaCards(m.id)),
        track(m.name, api.due(undefined, m.id)), track(m.name, api.tutorHistory(m.id)), track(m.name, api.pesquisaHistory(m.id)),
        track(m.name, call("/notebook?status=pending&materia_id=" + m.id))]);
      for (const t of texts || []) await Promise.all([track(t.title, api.enText(t.id)), track(t.title, cardsApi.ofText(t.id))]);
      for (const c of cols || []) await track(c.name, api.enBook(c.id));
      for (const t of turmas || []) await Promise.all([track(t.name, api.turma(t.id)), track(t.name, api.turmaPosts(t.id)), track(t.name, api.turmaItems(t.id))]);
      const nCards = (mats || []).reduce((a, m) => a + (m.card_count || 0), 0);
      return { materias: (mats || []).length, cartoes: nCards, textos: (texts || []).length, palavras: (words || []).length, turmas: (turmas || []).length };
    });
    const t = window.setTimeout(onAppOpen, 1500); // em segundo plano; só baixa tudo se já passou da hora
    const vis = () => { if (!document.hidden) onAppOpen(); };
    document.addEventListener("visibilitychange", vis);
    return () => { window.clearTimeout(t); document.removeEventListener("visibilitychange", vis); };
  }, [logged]);
  const { me } = useMe2(logged);
  useEffect(() => {
    if (!logged) return;
    // o número do Hoje soma os cartões (matérias e palavras) com as frases do Inglês que venceram
    const f = () => Promise.all([api.stats(), cardsApi.count().catch(() => ({ due: 0 }))]).then(([s, c]) => setBadges({ hoje: s.due_now + c.due, caderno: s.notebook_pending })).catch(() => {});
    f();
    const h = window.setInterval(() => { if (!document.hidden) f(); }, 60000);
    return () => window.clearInterval(h);
  }, [logged, route.name]);
  const setTheme = (t: Theme) => { applyTheme(t); setThemeState(t); };
  const logout = () => { api.logout().catch(() => {}); auth.clear(); clearMe(); forgetDevice(); setLogged(false); go("/"); };

  const resetDone = () => { window.history.replaceState(null, "", window.location.pathname + window.location.hash); setResetT(""); if (logged) { auth.clear(); clearMe(); setLogged(false); } };
  if (confirmT) return <><AvatarDefs /><ConfirmLink t={confirmT} logged={logged} onDone={() => { window.history.replaceState(null, "", window.location.pathname + window.location.hash); setConfirmT(""); }} /></>;
  if (!logged || resetT) return <><AvatarDefs /><Login onDone={() => setLogged(true)} theme={theme} setTheme={setTheme} ThemePicker={ThemePicker} reset={resetT} onResetDone={resetDone} /></>;
  if (me?.deletion) return <><AvatarDefs /><Excluida purgeAt={me.deletion.purge_at} onLogout={logout} /></>;

  const active = route.name === "caderno" ? "hoje" : ["materias", "materia", "organizar", "fonte", "pesquisar", "questoes", "escrever", "prova"].includes(route.name) ? "materias" : route.name === "ingles-texto" || route.name === "ingles-editar" || (route.name === "ingles-revisar" && !route.fromHoje) || (route.name === "estudar" && route.deck) ? "ingles" : route.name === "turmas" || route.name === "turma" ? "turmas" : route.name === "estudar" || route.name === "ingles-revisar" ? "hoje" : route.name;
  const nav = [
    { id: "hoje", label: "Hoje", path: "/" },
    { id: "materias", label: "Matérias", path: "/materias" },
    { id: "ingles", label: "Inglês", path: "/ingles" },
    { id: "turmas", label: "Turmas", path: "/turmas" },
  ] as const; // Erros saiu do menu: fica no Hoje (quando tem erro) e dentro de cada matéria

  const wide = route.name === "materia";
  const badgeOf = (id: string) => (id === "hoje" ? badges.hoje : id === "caderno" ? badges.caderno : 0);

  return (
    <div className="shell">
      <AvatarDefs />
      <aside className={"side" + (rail ? " rail" : "")}>
        <button className="brand" onClick={() => setRail(!rail)} title={rail ? "Expandir menu" : "Recolher menu"} aria-label={rail ? "Expandir menu" : "Recolher menu"} aria-expanded={!rail}><Logo size={30} /> <span className="bt">Engram</span></button>
        {nav.map((n) => (
          <button key={n.id} className={"nav" + (active === n.id ? " on" : "")} onClick={() => go(n.path)} title={n.label} aria-label={n.label}>
            <Ico d={icon[n.id]} /> <span className="lb" style={{ flex: 1 }}>{n.label}</span>{badgeOf(n.id) > 0 && <span className="cnt" aria-label={badgeOf(n.id) + " pendentes"}>{badgeOf(n.id)}</span>}
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <NetIcon rail open={netOpen} onToggle={() => setNetOpen(!netOpen)} />
        <button className={"nav" + (route.name === "config" ? " on" : "")} onClick={() => go("/config")} title="Configurações" aria-label="Configurações"><Ico d={GEAR} /> <span className="lb">Configurações</span></button>
        <button className="nav" onClick={logout} title="Sair" aria-label="Sair"><Ico d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M16 8l4 4-4 4M20 12H9" /> <span className="lb">Sair</span></button>
      </aside>
      <div style={{ flex: 1, minWidth: 0 }}>
        <header className="topbar">
          <Logo size={26} />
          <NetIcon open={netOpen} onToggle={() => setNetOpen(!netOpen)} />
          {/* no celular, as Configurações (com o tema) ficam na engrenagem do canto */}
          <button className={"themeic" + (route.name === "config" ? " on" : "")} style={{ marginLeft: "auto" }} onClick={() => go("/config")} title="Configurações" aria-label="Configurações"><Ico d={GEAR} /></button>
        </header>
        <main className={"main" + (wide ? " wide" : "")}>
          <div key={dataKey} className={"page" + (wide ? " wide" : "")}>
            <EmailBar me={me} hide={route.name === "turmas" || route.name === "turma" || (route.name === "config" && route.area === "duas")} />
            {route.name === "hoje" && <Today />}
            {route.name === "materias" && <Materias />}
            {route.name === "materia" && <Materia id={route.id} tool={route.tool} fonte={route.fonte} />}
            {route.name === "organizar" && <Organizar />}
            {route.name === "fonte" && <SourcePage id={route.id} />}
            {route.name === "estudar" && <Study key={(route.sourceId ?? 0) + "-" + (route.materiaId ?? 0) + (route.deck ?? "") + (route.only ?? "")} sourceId={route.sourceId} materiaId={route.materiaId} deck={route.deck} only={route.only} />}
            {route.name === "ingles" && <Ingles tab={route.tab} col={route.col} />}
            {(route.name === "turmas" || route.name === "turma") && me?.email_ok === false && <EmailGate me={me} title="Confirme seu e-mail para usar as Turmas" />}
            {route.name === "turmas" && me?.email_ok !== false && <Turmas key={route.token ?? ""} token={route.token} />}
            {route.name === "turma" && me?.email_ok !== false && <Turma key={route.id} id={route.id} />}
            {route.name === "ingles-texto" && <InglesTexto key={route.id} id={route.id} />}
            {route.name === "ingles-revisar" && <InglesRevisar key={(route.tid || 0) + ":" + (route.ids || []).join(",") + (route.fromHoje ? "h" : "") + "c" + (route.col || 0)} tid={route.tid} ids={route.ids} fromHoje={route.fromHoje} col={route.col} />}
            {route.name === "ingles-editar" && <InglesEditar key={route.id} id={route.id} idx={route.idx} des={route.des} />}
            {route.name === "questoes" && <Practice key={route.sourceId ?? 0} sourceId={route.sourceId} />}
            {route.name === "escrever" && <Essays key={route.sourceId ?? 0} sourceId={route.sourceId} />}
            {route.name === "pesquisar" && <Research />}
            {route.name === "prova" && <Exam />}
            {route.name === "caderno" && <Notebook />}
            {route.name === "config" && <Settings area={route.area} onLogout={logout} username={me?.username || ""} theme={theme} setTheme={setTheme} />}
          </div>
        </main>
        <LessonBar />
        <NetPop open={netOpen} onClose={() => setNetOpen(false)} rail={rail} />
        <NetToast />
        <nav className="tabbar" aria-label="Principal">
          {nav.map((n) => (
            <button key={n.id} className={active === n.id ? "on" : ""} onClick={() => go(n.path)}>
              <Ico d={icon[n.id]} />{n.label}{badgeOf(n.id) > 0 && <span className="cnt sm" aria-label={badgeOf(n.id) + " pendentes"}>{badgeOf(n.id)}</span>}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
