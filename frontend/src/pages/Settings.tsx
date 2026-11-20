import { useEffect, useState } from "react";
import { SemInternet, useOfflineBadge } from "../profile/SemInternet";
const CLOUDI = "M7 18.5h10.5a4.25 4.25 0 0 0 .2-8.5h-.6A6 6 0 0 0 5.6 11.2 3.7 3.7 0 0 0 7 18.5z";
import { AiCfg, Prov, api } from "../api";
import { go } from "../router";
import { Ico, IC } from "../components";
import { INFO, SettingsIA } from "./SettingsIA";
import { Avatar } from "../profile/Avatar";
import { useMe } from "../profile/me";
import { Perfil } from "../profile/Perfil";
import { Personagem } from "../profile/Personagem";
import { Dados } from "../profile/Dados";
import { Seguranca } from "../profile/Seguranca";
import { Senha } from "../profile/Senha";
import { DuasEtapas } from "../profile/DuasEtapas";
import { Dispositivos } from "../profile/Dispositivos";
import { useToast } from "../profile/ui";
import { THEMES, Theme } from "../theme";

const SPARK = "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z";

/** Resumo do estado da IA para o cartão do hub. */
function resumo(cfg: AiCfg): { t: string; cls: string; s: string } {
  const has = cfg.order.filter((p) => cfg.providers[p].has_key);
  const act = has.filter((p) => cfg.enabled[p]);
  if (cfg.mock) return { t: "Modo exemplo", cls: "bad", s: "Conteúdo de mentira, sem provedor" };
  if (has.length === 0) return { t: "Sem chave", cls: "bad", s: "Adicione uma chave para usar a IA" };
  if (act.length === 0) return { t: "Desligada", cls: "bad", s: "Todos os provedores estão desligados" };
  const first = act[0] as Prov;
  const name = (p: Prov) => INFO[p].n;
  if (cfg.providers[first].status === "limite") {
    const other = act[1] as Prov | undefined;
    return { t: `${name(first)} sem cota`, cls: "bad", s: other ? `${name(other)} atendendo no lugar` : "Sem reserva ligada" };
  }
  const ok = act.some((p) => cfg.providers[p].status === "ok");
  return { t: ok ? "Funcionando" : "Ainda não testada", cls: ok ? "ok" : "", s: act.map(name).join(" → ") };
}

/** Configurações: lista das áreas. Cada cartão abre a sua tela. */
function Hub({ theme, setTheme, onLogout }: { theme: Theme; setTheme: (t: Theme) => void; onLogout: () => void }) {
  const [cfg, setCfg] = useState<AiCfg | null>(null);
  const [err, setErr] = useState(false);
  const [info, setInfo] = useState(false);
  const ob = useOfflineBadge();
  const load = async () => {
    setErr(false); setCfg(null);
    try { setCfg(await api.aiCfg()); } catch { setErr(true); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setInfo(false); };
    document.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [info]);
  const r = cfg ? resumo(cfg) : null;
  const { me } = useMe();
  return (
    <div className="rdset">
      <div style={{ position: "relative" }}>
        <div className="row" style={{ flexWrap: "nowrap", alignItems: "center", gap: 6 }}>
          <h1 style={{ whiteSpace: "nowrap" }}>Configurações</h1>
          <button className="infob" aria-label="Sobre as configurações" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
        </div>
        {info && (
          <div className="pop" role="dialog" aria-label="Sobre as configurações">
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>Sobre as configurações</strong><button className="more" aria-label="Fechar" onClick={() => setInfo(false)}><Ico d={IC.x} s={16} /></button></div>
            <div className="pi"><b>Como usar</b><span>Cada cartão abre uma área das configurações. Quando o app ganhar novas opções, elas aparecem aqui como novos cartões.</span></div>
          </div>
        )}
      </div>
      {err && (
        <div className="failbox warn" role="alert">
          <p style={{ fontSize: 14, lineHeight: 1.5 }}>Não deu para ler o estado da IA agora. Você ainda pode abrir cada área.</p>
          <div><button className="lkb" onClick={load}>Tentar de novo</button></div>
        </div>
      )}
      <div className="ia-hub">
        {me ? (
          <button className="ia-hc" onClick={() => go("/config/perfil")}>
            <Avatar r={me.avatar} size="xs" decorative />
            <div className="tx"><b>{me.name}</b><span>@{me.username}</span></div>
            <Ico d={IC.chR} s={18} />
          </button>
        ) : (
          <div className="ia-hc" aria-busy="true" role="status" style={{ pointerEvents: "none" }}>
            <span className="ib sk" /><div className="tx"><span className="sk" style={{ width: "40%", height: 16 }} /><span className="sk" style={{ width: "30%", height: 12 }} /></div>
          </div>
        )}
        {!cfg && !err ? (
          <div className="ia-hc" aria-busy="true" role="status" style={{ pointerEvents: "none" }}>
            <span className="ib sk" /><div className="tx"><span className="sk" style={{ width: "50%", height: 16 }} /><span className="sk" style={{ width: "80%", height: 12 }} /></div>
          </div>
        ) : (
          <button className="ia-hc" onClick={() => go("/config/ia")}>
            <span className="ib"><Ico d={SPARK} s={22} /></span>
            <div className="tx"><b>Inteligência artificial</b><span>{r ? <><span className={"ia-bdg " + r.cls}>{r.t}</span>{r.s}</> : "Estado não carregou"}</span></div>
            <Ico d={IC.chR} s={18} />
          </button>
        )}
        <button className="ia-hc" onClick={() => go("/config/offline")}>
          <span className="ib"><Ico d={CLOUDI} s={22} /></span>
          <div className="tx"><b>Usar sem internet</b><span><span className={"ia-bdg " + ob.cls}>{ob.t}</span>{ob.s}</span></div>
          <Ico d={IC.chR} s={18} />
        </button>
      </div>
      <section className="panel ap-s" aria-label="Aparência">
        <div><h2>Aparência</h2><p className="mu">Muda na hora, só neste aparelho. Quem entra pela primeira vez começa no Escuro.</p></div>
        <div className="ap-g" role="radiogroup" aria-label="Tema">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} className={"ap-c" + (theme === t.id ? " on" : "")} onClick={() => setTheme(t.id)}>
              <span className="ap-pv" data-theme={t.id} aria-hidden="true"><span className="ap-sb" /><span className="ap-mn"><i className="ap-h" /><i className="ap-l" /><i className="ap-l s" /><i className="ap-b" /></span></span>
              <span className="ap-n"><b>{t.label}</b>{t.id === "escuro" && <span className="badge ap-def">padrão</span>}<span className="ap-ck"><Ico d="M5 12.5l4.5 4.5L19 7.5" s={13} /></span></span>
            </button>
          ))}
        </div>
      </section>
      <button className="lkb ap-out" onClick={onLogout}>Sair desta conta</button>
    </div>
  );
}

export function Settings({ area, onLogout, username, theme, setTheme }: { area?: string; onLogout: () => void; username: string; theme: Theme; setTheme: (t: Theme) => void }) {
  const [toast, flash] = useToast();
  let body;
  if (area === "ia") body = <SettingsIA />;
  else if (area === "perfil") body = <Perfil onLogout={onLogout} />;
  else if (area === "personagem") body = <Personagem />;
  else if (area === "dados") body = <Dados />;
  else if (area === "seguranca") body = <Seguranca username={username} />;
  else if (area === "senha") body = <Senha onDone={flash} />;
  else if (area === "duas") body = <DuasEtapas onDone={flash} />;
  else if (area === "dispositivos") body = <Dispositivos onDone={flash} />;
  else if (area === "offline") body = <SemInternet />;
  else body = <Hub theme={theme} setTheme={setTheme} onLogout={onLogout} />;
  return <>{body}{toast}</>;
}
