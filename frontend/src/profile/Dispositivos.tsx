import { useEffect, useState } from "react";
import { Device, api } from "../api";
import { Dots } from "../components";
import { P } from "./icons";
import { ago } from "./me";
import { Dlg, Head, LoadFail, PI, Skel, failText } from "./ui";

const kindIcon = (d: Device) => (d.kind === "phone" ? P.PHONEI : P.DEVI);
const last = (d: Device) => (d.current ? "Ativo agora" : "Ativo há " + ago(d.last_seen));

function Item({ d, menu }: { d: Device; menu?: () => void }) {
  return (
    <div className="pqdv">
      <span className="pqli"><PI d={kindIcon(d)} s={24} /></span>
      <span className="pqlt"><b>{d.device}{d.current && <i className="pqtag">Este aparelho</i>}</b><span>{d.browser} · {last(d)}</span></span>
      {menu && <Dots label={"Mais opções de " + d.device} items={[{ label: "Sair deste aparelho...", sub: "Ele precisa da senha para entrar de novo", danger: true, onClick: menu }]} />}
    </div>
  );
}

export function Dispositivos({ onDone }: { onDone: (m: string) => void }) {
  const [list, setList] = useState<Device[] | null>(null);
  const [err, setErr] = useState(false);
  const [one, setOne] = useState<Device | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<{ title: string; body: string } | null>(null);
  const load = async () => { setErr(false); setList(null); try { setList(await api.devices()); } catch { setErr(true); } };
  useEffect(() => { load(); }, []);
  const others = (list || []).filter((d) => !d.current);
  const me = (list || []).find((d) => d.current);
  const close = () => { setOne(null); setAll(false); setFail(null); };
  const run = async () => {
    setBusy(true); setFail(null);
    try {
      if (one) await api.deviceOut(one.id); else await api.devicesOut();
      const msg = one ? `${one.device} saiu da conta` : "Os outros aparelhos saíram da conta";
      close(); await load(); onDone(msg);
    } catch (e) { const f = failText(e); setFail({ title: /^Sem conexão/.test((e as Error).message) ? "Não deu para sair agora" : f.title, body: /^Sem conexão/.test((e as Error).message) ? "Sem internet, ou o servidor está fora do ar. Nada foi alterado." : f.body }); }
    setBusy(false);
  };
  return (
    <div className="rdset">
      <Head title="Dispositivos" back="/config/seguranca" backLabel="Voltar para a segurança"
        right={others.length > 0 ? <Dots label="Mais opções dos dispositivos" boxed items={[{ label: "Sair de todos os outros...", sub: "Só este aparelho continua conectado", danger: true, onClick: () => setAll(true) }]} /> : undefined} />
      {err && <LoadFail title="Não deu para carregar os aparelhos" onRetry={load} />}
      {!list && !err && <div className="stack" aria-busy="true"><Skel h={70} /><Skel h={70} /></div>}
      {list && (
        <>
          <div className="panel stack" style={{ gap: 10 }}>
            <h3 className="mono" style={{ margin: 0 }}>ESTE APARELHO</h3>
            {me ? <Item d={me} /> : <p className="mu" style={{ fontSize: 14 }}>Não deu para identificar este aparelho.</p>}
          </div>
          <div className="panel stack" style={{ gap: 10 }}>
            <h3 className="mono" style={{ margin: 0 }}>OUTROS APARELHOS</h3>
            {others.length === 0 && <p className="mu" style={{ fontSize: 14, lineHeight: 1.5 }}>Nenhum outro aparelho conectado. Se você entrar em outro, ele aparece aqui.</p>}
            {others.map((d, i) => <div key={d.id} style={i ? { borderTop: "1px solid var(--bd)", paddingTop: 10 } : undefined}><Item d={d} menu={() => { setFail(null); setOne(d); }} /></div>)}
          </div>
        </>
      )}
      {(one || all) && (
        <Dlg title={one ? `Sair do ${one.device}?` : "Sair de todos os outros aparelhos?"} cta="Sair" danger busy={busy} err={fail} onCancel={close} onOk={run}>
          <p style={{ lineHeight: 1.55 }}>{one ? "Esse aparelho sai da conta agora. Para entrar de novo, vai precisar da senha." : `Os outros ${others.length} aparelho${others.length === 1 ? "" : "s"} saem da conta agora. Este continua conectado. Para entrar de novo, eles precisam da senha.`}</p>
        </Dlg>
      )}
    </div>
  );
}
