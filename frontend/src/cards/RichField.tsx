import { useEffect, useRef, useState } from "react";
import { isOffline, MEDIA_NEEDS_NET, notify, useNet } from "../offline";
import { MediaRef, uploadMedia } from "../api";
import { Ico, IC } from "../components";
import { AudioPlayer, mmss } from "./CardMedia";
import { looksMd, mdToHtml, sanitize } from "./rich";

const IMGI = "M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15.5 9.5h.01";
const MARK = "M9 11l-4 4v4h4l4-4 M13 7l4 4 M11 9l6-6 4 4-6 6";
const CARET = "M8 10l4 4 4-4";
const MIC = "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3";
const UPL = "M12 16V4 M7.5 8.5L12 4l4.5 4.5 M5 20h14";
const BAD = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 8v5 M12 16v.01";
const MB = 1024 * 1024;
const LIM = { img: 5 * MB, aud: 10 * MB };
const MAX_REC = 120;
const COLS: [string, string][] = [["a", "Destaque"], ["r", "Vermelho"], ["g", "Verde"], ["b", "Azul"], ["o", "Laranja"]];
const STRK = "M5 12h14 M8.5 7.5a3.5 3 0 0 1 3.5-2.5c2 0 3.5 1 3.8 2.5 M8.2 16.5c.4 1.6 2 2.5 3.8 2.5 2.2 0 4-1.1 4-3";
const LISTI = "M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01";
const DOTS = "M5 12h.01 M12 12h.01 M19 12h.01";
const CLR = "M4 7V5h12v2 M10 5l-3 14 M5 19h6 M14 14l6 6 M20 14l-6 6";
const UNDO = "M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11";
const REDO = "M15 14l5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13";
const MDI = "M3 6h18v12H3z M6 15V9l3 3 3-3v6 M15 12l2.5 3 2.5-3 M17.5 9v6";

type Up = { kind: "img" | "aud"; p: number; preview?: string } | null;
export type SideMedia = { img?: MediaRef; aud?: MediaRef };

const mbTxt = (n: number) => (n / MB).toFixed(1).replace(".", ",") + " MB";

/** Campo de texto com formatação (negrito, itálico, sublinhado, marca-texto), imagem e áudio. */
export function RichField({ label, html, onHtml, media, onMedia, placeholder, autoFocus, onBusy }: {
  label: string; html: string; onHtml: (h: string) => void; media: SideMedia; onMedia: (m: SideMedia) => void;
  placeholder: string; autoFocus?: boolean; onBusy?: (b: boolean) => void;
}) {
  useNet();
  const off = isOffline(); // sem internet: imagem e áudio novos esperam a internet
  const ed = useRef<HTMLDivElement>(null);
  const imgIn = useRef<HTMLInputElement>(null);
  const audIn = useRef<HTMLInputElement>(null);
  const [st, setSt] = useState({ b: false, i: false, u: false, s: false, l: false });
  const [note, setNote] = useState("");
  const hist = useRef<{ list: string[]; i: number; t: number }>({ list: [html], i: 0, t: 0 });
  const [empty, setEmpty] = useState(!html);
  const [focus, setFocus] = useState(false);
  const [menu, setMenu] = useState<"" | "col" | "tx" | "aud" | "more" | "md">("");
  const [up, setUp] = useState<Up>(null);
  const [err, setErr] = useState("");
  const [rec, setRec] = useState<{ t: number; lv: number[] } | null>(null);
  const recRef = useRef<{ mr: MediaRecorder; stream: MediaStream; chunks: Blob[]; cancel: boolean; timer: number; ctx?: AudioContext } | null>(null);
  const mediaRef = useRef(media);
  mediaRef.current = media;

  useEffect(() => { if (ed.current) { ed.current.innerHTML = html; setEmpty(!ed.current.textContent?.trim()); } if (autoFocus) ed.current?.focus(); /* eslint-disable-next-line */ }, []);
  useEffect(() => { onBusy?.(!!up || !!rec); /* eslint-disable-next-line */ }, [up, rec]);
  useEffect(() => {
    const f = () => {
      const s = document.getSelection();
      if (!s || !ed.current || !s.anchorNode || !ed.current.contains(s.anchorNode)) return;
      readSt();
    };
    document.addEventListener("selectionchange", f);
    return () => document.removeEventListener("selectionchange", f);
  }, []);
  useEffect(() => {
    if (!menu) return;
    const h = (e: PointerEvent) => { if (!(e.target as Element).closest(".rtb-pop, .rtb-open")) setMenu(""); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setMenu(""); } };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k, true);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k, true); };
  }, [menu]);
  useEffect(() => () => { const r = recRef.current; if (r) { r.cancel = true; try { r.mr.stop(); } catch { /* */ } } }, []);

  function readSt() {
    const q = (c: string) => { try { return document.queryCommandState(c); } catch { return false; } };
    setSt({ b: q("bold"), i: q("italic"), u: q("underline"), s: q("strikeThrough"), l: q("insertUnorderedList") || q("insertOrderedList") });
  }
  // histórico próprio (desfazer/refazer também cobre cor, marca-texto e Markdown)
  const snap = (force = false) => {
    const el = ed.current; if (!el) return;
    const h = hist.current; const now = Date.now(); const cur = el.innerHTML;
    if (h.list[h.i] === cur) return;
    if (!force && now - h.t < 600 && h.i > 0) h.list[h.i] = cur;
    else { h.list = h.list.slice(0, h.i + 1); h.list.push(cur); if (h.list.length > 100) h.list.shift(); h.i = h.list.length - 1; }
    h.t = force ? 0 : now;
  };
  const emit = (force = false) => { const el = ed.current; if (!el) return; setEmpty(!el.textContent?.trim()); snap(force); onHtml(sanitize(el.innerHTML)); };
  const restore = (d: number) => {
    const el = ed.current, h = hist.current; if (!el) return;
    const j = h.i + d; if (j < 0 || j >= h.list.length) return;
    h.i = j; h.t = 0; el.innerHTML = h.list[j];
    setEmpty(!el.textContent?.trim()); onHtml(sanitize(el.innerHTML));
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = document.getSelection(); s?.removeAllRanges(); s?.addRange(r);
  };
  const cmd = (c: "bold" | "italic" | "underline" | "strikeThrough" | "insertUnorderedList") => { setMenu(""); ed.current?.focus(); document.execCommand(c); emit(true); readSt(); };
  /** Aplica (ou tira) uma classe de cor no trecho selecionado: <mark> para fundo, <span> para a letra. */
  const paint = (tag: "MARK" | "SPAN", cls: string) => {
    setMenu("");
    const el = ed.current; const s = document.getSelection();
    if (!el || !s || !s.rangeCount) return;
    const r = s.getRangeAt(0);
    if (!el.contains(r.commonAncestorContainer)) return;
    let n: Node | null = r.commonAncestorContainer;
    while (n && n !== el) { const p: Node | null = n.parentNode; if (n.nodeName === tag) { const m = n as HTMLElement; m.replaceWith(...Array.from(m.childNodes)); } n = p; }
    if (r.collapsed) { emit(true); return; }
    const frag = r.extractContents();
    frag.querySelectorAll(tag.toLowerCase()).forEach((m) => m.replaceWith(...Array.from(m.childNodes)));
    if (cls) { const m = document.createElement(tag); m.className = cls; m.appendChild(frag); r.insertNode(m); s.removeAllRanges(); const nr = document.createRange(); nr.selectNodeContents(m); s.addRange(nr); }
    else r.insertNode(frag);
    emit(true);
  };
  const clearFmt = () => {
    setMenu(""); ed.current?.focus();
    document.execCommand("removeFormat");
    paint("MARK", ""); paint("SPAN", "");
  };
  /** Markdown enquanto digita: **negrito**, *itálico*, ~~tachado~~ e "- " / "1. " no começo da linha. */
  const liveMd = () => {
    const s = document.getSelection(); const el = ed.current;
    if (!s || !s.rangeCount || !el || !s.isCollapsed) return false;
    const node = s.anchorNode; if (!node || node.nodeType !== 3 || !el.contains(node)) return false;
    const off = s.anchorOffset; const before = (node.textContent || "").slice(0, off);
    const rules: [RegExp, string][] = [[/\*\*([^*\n]+)\*\*$/, "b"], [/~~([^~\n]+)~~$/, "s"], [/(?:^|[^*])\*([^*\s][^*\n]*)\*$/, "i"], [/(?:^|\W)_([^_\s][^_\n]*)_$/, "i"]];
    for (const [re, tag] of rules) {
      const m = before.match(re);
      if (!m) continue;
      const delim = tag === "b" || tag === "s" ? 2 : 1;
      const len = m[1].length + delim * 2;
      const r = document.createRange(); r.setStart(node, off - len); r.setEnd(node, off); r.deleteContents();
      const e = document.createElement(tag); e.textContent = m[1]; r.insertNode(e);
      const after = document.createTextNode("\u200B"); e.after(after);
      const nr = document.createRange(); nr.setStart(after, 1); nr.collapse(true); s.removeAllRanges(); s.addRange(nr);
      return true;
    }
    // listas no começo da linha
    const line = before.replace(/\u200B/g, "");
    const prev = node.previousSibling;
    const atStart = !prev || prev.nodeName === "BR" || (node.parentNode !== el && node.parentNode?.firstChild === node);
    if (atStart && (/^[-*+] $/.test(line) || /^1[.)] $/.test(line))) {
      for (let n = 0; n < off; n++) s.modify("extend", "backward", "character");
      document.execCommand("delete");
      document.execCommand(/^1/.test(line) ? "insertOrderedList" : "insertUnorderedList");
      return true;
    }
    return false;
  };
  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase(); const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && k === "z") { e.preventDefault(); restore(-1); }
    else if (mod && (k === "y" || (e.shiftKey && k === "z"))) { e.preventDefault(); restore(1); }
    else if (mod && e.shiftKey && k === "x") { e.preventDefault(); cmd("strikeThrough"); }
  };

  async function send(kind: "img" | "aud", file: Blob, name: string) {
    setErr(""); setMenu("");
    if (file.size > LIM[kind]) {
      setErr(kind === "img" ? `A imagem "${name}" tem ${mbTxt(file.size)} e passa do limite de 5 MB. Diminua ou recorte só a parte que importa.` : `O áudio "${name}" tem ${mbTxt(file.size)} e passa do limite de 10 MB.`);
      return;
    }
    const preview = kind === "img" ? URL.createObjectURL(file) : undefined;
    setUp({ kind, p: 0, preview });
    try {
      const ref = await uploadMedia(kind, file, name, (p) => setUp({ kind, p, preview }));
      onMedia({ ...mediaRef.current, [kind]: ref });
    } catch (e) { setErr((e as Error).message); }
    finally { setUp(null); if (preview) URL.revokeObjectURL(preview); }
  }
  const pickFile = (kind: "img" | "aud", f?: File | null) => { if (f) send(kind, f, f.name); };

  async function startRec() {
    setMenu(""); setErr("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setErr("Este navegador não grava áudio. Envie um arquivo de áudio no lugar."); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) {
      const n = (e as DOMException).name;
      setErr(n === "NotAllowedError" || n === "SecurityError" ? "O navegador bloqueou o microfone. Toque no cadeado ao lado do endereço do site, libere o microfone e tente de novo." : "Não achamos um microfone neste aparelho.");
      return;
    }
    const mr = new MediaRecorder(stream);
    const r = { mr, stream, chunks: [] as Blob[], cancel: false, timer: 0, ctx: undefined as AudioContext | undefined };
    recRef.current = r;
    let an: AnalyserNode | null = null;
    try { const ctx = new AudioContext(); r.ctx = ctx; an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(stream).connect(an); } catch { /* sem medidor */ }
    const buf = new Uint8Array(128);
    const t0 = Date.now();
    setRec({ t: 0, lv: [] });
    r.timer = window.setInterval(() => {
      let lv = 0.3;
      if (an) { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); lv = Math.min(1, m / 64); }
      const t = (Date.now() - t0) / 1000;
      setRec((x) => (x ? { t, lv: [...x.lv.slice(-21), lv] } : x));
      if (t >= MAX_REC) stopRec();
    }, 150);
    mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
    mr.onstop = () => {
      window.clearInterval(r.timer); stream.getTracks().forEach((x) => x.stop()); r.ctx?.close().catch(() => {});
      recRef.current = null; setRec(null);
      if (r.cancel) return;
      const type = mr.mimeType || "audio/webm";
      const ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm";
      send("aud", new Blob(r.chunks, { type }), "gravacao." + ext);
    };
    mr.start(250);
  }
  const stopRec = () => { const r = recRef.current; if (r && r.mr.state !== "inactive") r.mr.stop(); };
  const cancelRec = () => { const r = recRef.current; if (r) { r.cancel = true; if (r.mr.state !== "inactive") r.mr.stop(); } };

  const onPaste = (e: React.ClipboardEvent) => {
    const f = Array.from(e.clipboardData.files || []).find((x) => x.type.startsWith("image/"));
    e.preventDefault();
    if (f) { send("img", f, f.name || "imagem-colada.png"); return; }
    const t = e.clipboardData.getData("text/plain");
    if (looksMd(t)) { document.execCommand("insertHTML", false, mdToHtml(t)); setNote("Texto colado com Markdown: formatação aplicada"); window.setTimeout(() => setNote(""), 3000); emit(true); return; }
    document.execCommand("insertText", false, t);
  };
  const onDrop = (e: React.DragEvent) => {
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    e.preventDefault();
    if (f.type.startsWith("image/")) send("img", f, f.name);
    else if (f.type.startsWith("audio/")) send("aud", f, f.name);
    else setErr("Arraste uma imagem (PNG, JPG, GIF ou WEBP) ou um áudio (MP3, M4A, WAV ou OGG).");
  };
  const busy = !!up || !!rec;
  const tbBtn = (on: boolean, title: string, onClick: () => void, child: React.ReactNode) => (
    <button type="button" className={"tb" + (on ? " on" : "")} aria-pressed={on} title={title} aria-label={title.replace(/ \(.*\)/, "")} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{child}</button>
  );

  return (
    <div className="cm-lbl">
      <span id={"rf-" + label}>{label}</span>
      <div className={"field rf" + (focus ? " fo" : "")} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <div className="rtb" role="toolbar" aria-label={"Formatar " + label.toLowerCase()}>
          {tbBtn(st.b, "Negrito (Ctrl+B)", () => cmd("bold"), <b>B</b>)}
          {tbBtn(st.i, "Itálico (Ctrl+I)", () => cmd("italic"), <i style={{ fontFamily: "serif", fontSize: 16 }}>I</i>)}
          {tbBtn(st.u, "Sublinhado (Ctrl+U)", () => cmd("underline"), <u>U</u>)}
          <span className="tb-d">{tbBtn(st.s, "Tachado (Ctrl+Shift+X)", () => cmd("strikeThrough"), <Ico d={STRK} s={16} />)}</span>
          <span className="tsep tb-d" />
          <span style={{ position: "relative", display: "inline-flex" }}>
            <button type="button" className="tb rtb-open" title="Cor do texto" aria-label="Cor do texto" aria-haspopup="menu" aria-expanded={menu === "tx"} onMouseDown={(e) => e.preventDefault()} onClick={() => setMenu(menu === "tx" ? "" : "tx")}>
              <span className="tA">A<i /></span><span className="cr"><Ico d={CARET} s={12} /></span>
            </button>
            {menu === "tx" && (
              <div className="cpop rtb-pop" role="menu" aria-label="Cor do texto">
                <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => paint("SPAN", "")}><span className="sw tx-n-sw" />Padrão</button>
                {COLS.map(([c, l]) => <button key={c} type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => paint("SPAN", "tx-" + c)}><span className={"sw tx-" + c + "-sw"} />{l}</button>)}
              </div>
            )}
          </span>
          <span style={{ position: "relative", display: "inline-flex" }}>
            <button type="button" className="tb rtb-open" title="Marca-texto" aria-label="Marca-texto" aria-haspopup="menu" aria-expanded={menu === "col"} onMouseDown={(e) => e.preventDefault()} onClick={() => setMenu(menu === "col" ? "" : "col")}>
              <Ico d={MARK} s={16} /><span className="sw hl-a-sw" /><span className="cr"><Ico d={CARET} s={12} /></span>
            </button>
            {menu === "col" && (
              <div className="cpop rtb-pop" role="menu" aria-label="Cor do marca-texto">
                {COLS.map(([c, l]) => <button key={c} type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => paint("MARK", "hl-" + c)}><span className={"sw hl-" + c + "-sw"} />{l}</button>)}
                <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => paint("MARK", "")}><span className="sw n" />Tirar a cor</button>
              </div>
            )}
          </span>
          <span className="tb-d">{tbBtn(st.l, "Lista com marcadores", () => cmd("insertUnorderedList"), <Ico d={LISTI} s={16} />)}</span>
          <span style={{ position: "relative", display: "inline-flex" }}>
            <button type="button" className="tb rtb-open" title="Mais opções" aria-label="Mais opções" aria-haspopup="menu" aria-expanded={menu === "more" || menu === "md"} onMouseDown={(e) => e.preventDefault()} onClick={() => setMenu(menu === "more" || menu === "md" ? "" : "more")}><Ico d={DOTS} s={18} /></button>
            {menu === "more" && (
              <div className="mpop rtb-pop" role="menu" aria-label="Mais opções">
                <button type="button" className="tb-m" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("strikeThrough")}><Ico d={STRK} s={16} />Tachado<kbd>Ctrl+Shift+X</kbd></button>
                <button type="button" className="tb-m" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("insertUnorderedList")}><Ico d={LISTI} s={16} />Lista com marcadores<kbd>- espaço</kbd></button>
                <hr className="tb-m" />
                <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={clearFmt}><Ico d={CLR} s={16} />Limpar formatação</button>
                <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); restore(-1); }}><Ico d={UNDO} s={16} />Desfazer<kbd>Ctrl+Z</kbd></button>
                <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); restore(1); }}><Ico d={REDO} s={16} />Refazer<kbd>Ctrl+Y</kbd></button>
                <hr />
                <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => setMenu("md")}><Ico d={MDI} s={16} />Atalhos de Markdown</button>
              </div>
            )}
            {menu === "md" && (
              <div className="mdh rtb-pop" role="dialog" aria-label="Atalhos de Markdown">
                <div className="r"><b className="t">Atalhos de Markdown</b><button type="button" className="tb" aria-label="Fechar" onClick={() => setMenu("")}><Ico d={IC.x} s={14} /></button></div>
                <p>Digite assim e o texto vira formatado na hora. Colar texto com Markdown também funciona.</p>
                <div className="r"><code>**negrito**</code><b>negrito</b></div>
                <div className="r"><code>*itálico*</code><i>itálico</i></div>
                <div className="r"><code>~~tachado~~</code><s>tachado</s></div>
                <div className="r"><code>- item</code><span>• item</span></div>
                <div className="r"><code>1. item</code><span>1. item</span></div>
              </div>
            )}
          </span>
          <span className="tbs" />
          <button type="button" className={"tb" + (off ? " dimx" : "")} disabled={busy} title={off ? "Adicionar imagem precisa de internet" : "Adicionar imagem: escolha, cole (Ctrl+V) ou arraste. Até 5 MB."} aria-label="Adicionar imagem" onClick={() => (off ? notify(MEDIA_NEEDS_NET) : imgIn.current?.click())}><Ico d={IMGI} s={16} /><span className="tbl">Imagem</span></button>
          <span style={{ position: "relative", display: "inline-flex" }}>
            <button type="button" className={"tb rtb-open" + (off ? " dimx" : "")} disabled={busy} title={off ? "Adicionar áudio precisa de internet" : "Adicionar áudio"} aria-label="Adicionar áudio" aria-haspopup="menu" aria-expanded={menu === "aud"} onClick={() => (off ? notify(MEDIA_NEEDS_NET) : setMenu(menu === "aud" ? "" : "aud"))}><Ico d={MIC} s={16} /><span className="tbl">Áudio</span></button>
            {menu === "aud" && (
              <div className="apop rtb-pop" role="menu" aria-label="Adicionar áudio">
                <button type="button" role="menuitem" onClick={startRec}><Ico d={MIC} s={16} /><span>Gravar agora<small>Usa o microfone deste aparelho (até 2 min)</small></span></button>
                <button type="button" role="menuitem" onClick={() => { setMenu(""); audIn.current?.click(); }}><Ico d={UPL} s={16} /><span>Enviar arquivo de áudio<small>MP3, M4A, WAV ou OGG, até 10 MB</small></span></button>
              </div>
            )}
          </span>
        </div>
        <div ref={ed} className={"rta" + (empty ? " ph" : "")} data-ph={placeholder} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby={"rf-" + label}
          onInput={(e) => { const ie = e.nativeEvent as InputEvent; if (ie.inputType === "insertText" && ie.data && /[*~_ ]/.test(ie.data) && liveMd()) emit(true); else emit(); }} onKeyDown={onKey} onPaste={onPaste} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} />
        {(media.img || (up && up.kind === "img")) && (
          <div className="rim">
            <img src={up?.kind === "img" && up.preview ? up.preview : media.img?.url} alt={"Imagem " + (label === "Frente" ? "da frente" : "do verso")} />
            {up?.kind === "img" && <div className="up" role="status"><span>Enviando imagem... {Math.round(up.p * 100)}%</span><div className="bar2"><i style={{ width: Math.round(up.p * 100) + "%" }} /></div></div>}
            {!up && <button type="button" className="x" aria-label="Tirar a imagem" title="Tirar a imagem" onClick={() => onMedia({ ...media, img: undefined })}><Ico d={IC.x} s={15} /></button>}
          </div>
        )}
        {rec && (
          <div className="aud rec" role="status" aria-live="polite">
            <span className="dot" /><span className="rt">Gravando {mmss(rec.t)}</span>
            <span className="wv" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => rec.lv[i] ?? 0).map((v, i) => <i key={i} className="p" style={{ height: 4 + Math.round(v * 22) }} />)}</span>
            <button type="button" className="st" onClick={stopRec}>Parar</button>
            <button type="button" className="ax" aria-label="Cancelar a gravação" title="Cancelar" onClick={cancelRec}><Ico d={IC.x} s={15} /></button>
          </div>
        )}
        {up?.kind === "aud" && <div className="aud" role="status"><span className="rt" style={{ color: "var(--mu)", marginLeft: 6 }}>Enviando áudio... {Math.round(up.p * 100)}%</span><span className="bar3"><i style={{ width: Math.round(up.p * 100) + "%" }} /></span></div>}
        {media.aud && !rec && up?.kind !== "aud" && <AudioPlayer src={media.aud.url} onRemove={() => onMedia({ ...media, aud: undefined })} />}
      </div>
      {err && <div className="hnt2" role="alert"><Ico d={BAD} s={14} /><span>{err}</span></div>}
      {note && <div className="hnt3" role="status">{note}</div>}
      <input ref={imgIn} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => { pickFile("img", e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={audIn} type="file" accept="audio/*" hidden onChange={(e) => { pickFile("aud", e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}
