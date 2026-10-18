import { useState } from "react";
import { api } from "../api";
import { Confirm } from "../components";
import { go } from "../router";
import { Avatar, CAT_MAX, PART_NAMES, Recipe, Ring, ZOOM } from "./Avatar";
import { P } from "./icons";
import { setMe, useMe } from "./me";
import { Head, LoadFail, PI, Skel, failText, useToast } from "./ui";

type Cat = "h" | "g" | "m" | "b";
const TABS: { k: Cat; label: string; d: string; cap: string }[] = [
  { k: "h", label: "Cabelo", d: P.HAIR, cap: "Cabelo" },
  { k: "g", label: "Óculos", d: P.GLASS, cap: "Óculos" },
  { k: "m", label: "Boca", d: P.MOUTH, cap: "Boca" },
  { k: "b", label: "Fundo", d: P.BG, cap: "Fundo" },
];
const INFO = {
  title: "Sobre o personagem",
  items: [
    ["Só você decide", "Escolha as partes e toque em Salvar. Nada muda no seu perfil antes disso."],
    ["Segue o tema", "A roupa e o fundo usam a cor do tema do app: Claro, Escuro ou Neon."],
    ["Sortear", "Monta um personagem aleatório para você ajustar depois."],
  ] as [string, string][],
};
const rnd = (n: number) => 1 + Math.floor(Math.random() * n);

export function Personagem() {
  const { me, failed, reload } = useMe();
  const [draft, setDraft] = useState<Recipe | null>(null);
  const [tab, setTab] = useState<Cat>("h");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [leave, setLeave] = useState<"back" | "reset" | null>(null);
  const [toast, flash] = useToast();

  if (failed) return <div className="rdset"><Head title="Personagem" back="/config/perfil" /><LoadFail title="Não deu para abrir o personagem" onRetry={reload} /></div>;
  if (!me) return <div className="rdset" aria-busy="true"><Head title="Personagem" back="/config/perfil" /><Skel h={340} /></div>;
  const saved = me.avatar;
  const r = draft ?? saved;
  const dirty = (["f", "h", "g", "m", "b"] as const).some((k) => r[k] !== saved[k]);
  const set = (k: Cat, v: number) => setDraft({ ...r, [k]: v });
  const save = async () => {
    setSaving(true); setErr("");
    try { setMe(await api.saveAvatar(r)); setDraft(null); flash("Personagem salvo"); } catch (e) { setErr(failText(e).body); }
    setSaving(false);
  };
  const cur = TABS.find((t) => t.k === tab) as (typeof TABS)[number];
  const onTab = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const j = (i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
    setTab(TABS[j].k);
    (document.getElementById("pt-" + TABS[j].k) as HTMLElement | null)?.focus();
  };
  return (
    <div className="rdset" style={{ maxWidth: 860 }}>
      <Head title="Personagem" onBack={() => (dirty ? setLeave("back") : go("/config/perfil"))} backLabel="Voltar para o perfil" info={INFO} />
      <div className="pqedg">
        <div className="panel pqedp">
          <Ring><Avatar r={r} size="lg" label="Pré-visualização do personagem" /></Ring>
          <div className="pqacts">
            <button className="btn" disabled={!dirty || saving} onClick={save}>{saving ? "Salvando..." : "Salvar personagem"}</button>
            <button className="btn2" disabled={saving} onClick={() => setDraft({ f: 1, h: rnd(CAT_MAX.h), g: rnd(CAT_MAX.g), m: rnd(CAT_MAX.m), b: rnd(CAT_MAX.b) })}><PI d={P.DICE} s={18} /> Sortear</button>
          </div>
          {dirty && <button className="lkb" disabled={saving} onClick={() => setLeave("reset")}>Descartar mudanças</button>}
          {err && <div className="fbox" role="alert" style={{ width: "100%" }}><p className="mono" style={{ color: "var(--dg)" }}>NÃO DEU CERTO</p><p style={{ fontSize: 14, lineHeight: 1.5 }}>{err}</p></div>}
        </div>
        <div className="stack" style={{ gap: 12, minWidth: 0 }}>
          <div className="pqtabs" role="tablist" aria-label="Partes do personagem">
            {TABS.map((t, i) => (
              <button key={t.k} id={"pt-" + t.k} role="tab" aria-selected={tab === t.k} tabIndex={tab === t.k ? 0 : -1} className={tab === t.k ? "on" : ""} onClick={() => setTab(t.k)} onKeyDown={(e) => onTab(e, i)}>
                <PI d={t.d} s={20} />{t.label}
              </button>
            ))}
          </div>
          <div className="pqgrid" role="radiogroup" aria-label={cur.label}>
            {Array.from({ length: CAT_MAX[tab] }, (_, i) => i + 1).map((v) => (
              <button key={v} role="radio" aria-checked={r[tab] === v} aria-label={PART_NAMES[tab][v - 1]} className={"pqtn" + (r[tab] === v ? " on" : "")} onClick={() => set(tab, v)}>
                <Avatar r={{ ...r, [tab]: v }} size="sq" zoom={ZOOM[tab]} decorative />
              </button>
            ))}
          </div>
          <p className="pqcap" aria-live="polite">{cur.cap} · <b>{PART_NAMES[tab][r[tab] - 1]}</b></p>
        </div>
      </div>
      {leave && (
        <Confirm title="Descartar as mudanças do personagem?" body="O personagem volta a ser o que está salvo no seu perfil. As partes que você escolheu agora se perdem." cta="Descartar mudanças"
          onCancel={() => setLeave(null)} onConfirm={() => { const l = leave; setLeave(null); setDraft(null); if (l === "back") go("/config/perfil"); }} />
      )}
      {toast}
    </div>
  );
}
