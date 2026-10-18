import { FormEvent, useRef, useState } from "react";
import { api, Materia } from "./api";
import { COLORS, Cover, } from "./components";

/** Reduz a foto no navegador (cabe em ~100 KB) antes de guardar como capa. */
async function shrink(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Esse arquivo não é uma imagem. Use JPG, PNG ou WebP.");
  if (file.size > 10 * 1024 * 1024) throw new Error("A foto tem mais de 10 MB. Escolha uma menor.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error("Não consegui abrir essa foto. Tente outra.")); i.src = url; });
    const W = 960, H = 360;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    if (!g) throw new Error("Não consegui preparar a foto neste navegador.");
    const k = Math.max(W / img.width, H / img.height);
    g.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
    return c.toDataURL("image/jpeg", 0.82);
  } finally { URL.revokeObjectURL(url); }
}

export function MateriaForm({ edit, onDone, onCancel }: { edit?: Materia; onDone: (m: Materia) => void; onCancel: () => void }) {
  const [name, setName] = useState(edit?.name ?? "");
  const [desc, setDesc] = useState(edit?.description ?? "");
  const [color, setColor] = useState(edit?.color ?? 0);
  const [cover, setCover] = useState(edit?.cover ?? "");
  const [photo, setPhoto] = useState<"idle" | "busy" | "erro">("idle");
  const [photoErr, setPhotoErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function pick(f: File | undefined) {
    if (!f) return;
    setPhoto("busy"); setPhotoErr("");
    try { setCover(await shrink(f)); setPhoto("idle"); } catch (e) { setPhoto("erro"); setPhotoErr((e as Error).message); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const body = { name: name.trim(), description: desc.trim(), color, cover };
      onDone(edit ? await api.editMateria(edit.id, body) : await api.createMateria(body));
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>{edit ? "Editar matéria" : "Nova matéria"}</h2>
      <label className="stack" style={{ gap: 6 }}>
        <span className="mono">NOME DA MATÉRIA</span>
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus disabled={busy} placeholder="Ex.: Sistemas Operacionais" />
      </label>
      <label className="stack" style={{ gap: 6 }}>
        <span className="mono">DESCRIÇÃO (OPCIONAL)</span>
        <textarea className="field" style={{ minHeight: 80 }} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={600} disabled={busy} placeholder="Ex.: Slides do professor e minhas anotações para a P1." />
      </label>
      <div className="stack" style={{ gap: 8 }}>
        <span className="mono">CAPA</span>
        <div style={{ position: "relative", height: 110, borderRadius: "var(--radb)", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Cover m={{ cover, color }} name={name || "?"} />
        </div>
        <div className="row">
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="btn2" disabled={busy || photo === "busy"} onClick={() => fileRef.current?.click()}>{photo === "busy" ? "Preparando a foto..." : cover ? "Trocar a foto" : "Escolher uma foto"}</button>
          {cover && <button type="button" className="btn2" disabled={busy} onClick={() => setCover("")}>Tirar a foto</button>}
        </div>
        {photo === "erro" && <div className="failbox" role="alert"><span className="mono" style={{ color: "var(--dg)" }}>NÃO FOI POSSÍVEL USAR A FOTO</span><p>{photoErr} Não tem relação com a IA.</p></div>}
        {!cover && (
          <div className="row" role="radiogroup" aria-label="Cor da capa">
            {COLORS.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={color === i} aria-label={"Cor " + (i + 1)} onClick={() => setColor(i)} style={{ width: 44, height: 44, borderRadius: 99, cursor: "pointer", background: c, border: "3px solid " + (color === i ? "var(--tx)" : "transparent") }} />
            ))}
          </div>
        )}
      </div>
      {err && <div className="failbox" role="alert"><span className="mono" style={{ color: "var(--dg)" }}>NÃO FOI POSSÍVEL SALVAR</span><p>{err} Não tem relação com a IA.</p></div>}
      <div className="row">
        <button className="btn" disabled={busy || name.trim().length === 0}>{busy ? "Salvando..." : edit ? "Salvar" : "Criar matéria"}</button>
        <button type="button" className="btn2" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
