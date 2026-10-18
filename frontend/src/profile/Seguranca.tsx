import { useEffect, useState } from "react";
import { Device, SecurityInfo, api } from "../api";
import { Dots } from "../components";
import { go } from "../router";
import { P } from "./icons";
import { ago, plural, setMe } from "./me";
import { Dlg, Head, LoadFail, PI, Skel, failText } from "./ui";

function Row({ icon, title, sub, to }: { icon: string; title: string; sub: string; to: string }) {
  return (
    <button className="pqlk" onClick={() => go(to)}>
      <span className="pqli"><PI d={icon} s={22} /></span>
      <span className="pqlt"><b>{title}</b><span>{sub}</span></span>
      <PI d={P.RIGHT} s={18} />
    </button>
  );
}

function DeleteDlg({ username, onClose }: { username: string; onClose: () => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ title: string; body: string } | null>(null);
  const ok = v.trim().toLowerCase().replace(/^@/, "") === username;
  const run = async () => {
    setBusy(true); setErr(null);
    try { const m = await api.deleteAccount(username); setMe(m); onClose(); }
    catch (e) { const f = failText(e); setErr({ title: "Não deu para excluir a conta", body: /^Sem conexão/.test((e as Error).message) ? "Sem internet, ou o servidor está fora do ar agora. Nada foi apagado." : f.body }); setBusy(false); }
  };
  return (
    <Dlg title="Excluir a sua conta?" cta="Excluir conta" danger busy={busy} disabled={!ok} err={err} onCancel={onClose} onOk={run}>
      <p style={{ lineHeight: 1.55 }}>Sua conta fica <b>em exclusão por 30 dias</b>. Se entrar de novo nesse prazo, você restaura tudo. Depois disso, é apagado de vez: personagem, matérias, cartões e revisões.</p>
      <p style={{ lineHeight: 1.55 }}>As suas <b>chaves de IA são apagadas agora</b>, por segurança. Se restaurar a conta, é só colocar de novo.</p>
      <label className="stack" style={{ gap: 6 }}>
        <span className="mono">DIGITE @{username} PARA CONFIRMAR</span>
        <div className="fld"><span className="mu" style={{ fontFamily: "var(--fm)" }}>@</span>
          <input aria-label="Seu @usuário" autoCapitalize="none" spellCheck={false} autoComplete="off" placeholder={username} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && ok && !busy) run(); }} /></div>
      </label>
    </Dlg>
  );
}

export function Seguranca({ username }: { username: string }) {
  const [sec, setSec] = useState<SecurityInfo | null>(null);
  const [devs, setDevs] = useState<Device[]>([]);
  const [err, setErr] = useState(false);
  const [del, setDel] = useState(false);
  const load = async () => {
    setErr(false); setSec(null);
    try { const [s, d] = await Promise.all([api.security(), api.devices()]); setSec(s); setDevs(d); } catch { setErr(true); }
  };
  useEffect(() => { load(); }, []);
  const here = devs.find((d) => d.current);
  return (
    <div className="rdset">
      <Head title="Segurança" back="/config/perfil" backLabel="Voltar para o perfil"
        right={<Dots label="Mais opções de segurança" boxed items={[{ label: "Excluir conta...", sub: "Você tem 30 dias para voltar atrás", danger: true, onClick: () => setDel(true) }]} />} />
      {err && <LoadFail title="Não deu para abrir a segurança" onRetry={load} />}
      {!sec && !err && <div className="stack" aria-busy="true"><Skel /><Skel /><Skel /></div>}
      {sec && (
        <div className="stack" style={{ gap: 10 }}>
          <Row icon={P.KEYI} title="Senha" sub={sec.pw_changed_at ? "Alterada há " + ago(sec.pw_changed_at) : "Nunca alterada"} to="/config/seguranca/senha" />
          <Row icon={sec.tfa ? P.SHIELDCI : P.SHIELDI} title="Verificação em duas etapas" sub={sec.tfa ? "Ligada · app autenticador" : "Desligada"} to="/config/seguranca/duas" />
          <Row icon={P.DEVI} title="Dispositivos conectados" sub={plural(sec.devices, "aparelho", "aparelhos") + (here ? ` · este é o ${here.device} (${here.browser})` : "")} to="/config/seguranca/dispositivos" />
          {!sec.tfa && <div className="hnt" style={{ marginTop: 4 }}><PI d={P.INFO} s={14} /><span>Recomendado: as duas etapas protegem as suas chaves de IA.</span></div>}
        </div>
      )}
      {del && <DeleteDlg username={username} onClose={() => setDel(false)} />}
    </div>
  );
}
