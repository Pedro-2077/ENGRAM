import { Card } from "../api";

const ALIAS: Record<string, string> = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", S: "s", STRIKE: "s", DEL: "s", UL: "ul", OL: "ol", LI: "li" };
const MARKS = new Set(["hl-a", "hl-r", "hl-g", "hl-b", "hl-o"]);
const COLORS = new Set(["tx-a", "tx-r", "tx-g", "tx-b", "tx-o"]);

export const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Mesmo filtro do servidor: só negrito, itálico, sublinhado, marca-texto e quebra de linha. */
export function sanitize(html: string): string {
  const doc = new DOMParser().parseFromString("<div>" + html.replace(/\u200B/g, "") + "</div>", "text/html");
  const walk = (n: Node): string => {
    if (n.nodeType === 3) return esc(n.textContent || "");
    if (n.nodeType !== 1) return "";
    const el = n as Element;
    const tag = el.tagName;
    if (["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"].includes(tag)) return "";
    const inner = Array.from(el.childNodes).map(walk).join("");
    if (tag === "BR") return "<br>";
    if (ALIAS[tag]) return inner ? `<${ALIAS[tag]}>${inner}</${ALIAS[tag]}>` : "";
    if (tag === "SPAN") { const c = Array.from(el.classList).find((x) => COLORS.has(x)); return c && inner ? `<span class="${c}">${inner}</span>` : inner; }
    if (tag === "MARK") { const c = Array.from(el.classList).find((x) => MARKS.has(x)) || "hl-a"; return inner ? `<mark class="${c}">${inner}</mark>` : ""; }
    if (["DIV", "P", "H1", "H2", "H3"].includes(tag)) return (inner ? "<br>" + inner : "");
    return inner;
  };
  let out = Array.from(doc.body.firstChild?.childNodes || []).map(walk).join("");
  out = out.replace(/^(<br>)+/, "").replace(/(<br>)+$/, "").replace(/(<\/(?:ul|ol)>)<br>/g, "$1").replace(/<br>(<(?:ul|ol)>)/g, "$1");
  return out;
}

export const htmlToText = (html: string) => {
  const d = new DOMParser().parseFromString("<div>" + html.replace(/<br>/g, "\n") + "</div>", "text/html");
  return (d.body.textContent || "").replace(/\s+/g, " ").trim();
};

export const cardHtml = (c: Card, side: "f" | "b") => {
  const h = side === "f" ? c.front_html : c.back_html;
  return h ? sanitize(h) : esc(side === "f" ? c.front : c.back).replace(/\n/g, "<br>");
};

const escMd = (t: string) => esc(t);
/** Markdown simples (negrito, itálico, tachado, listas, títulos) para o HTML permitido. */
export function mdToHtml(md: string): string {
  const inline = (t: string) => escMd(t)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/__(.+?)__/g, "<b>$1</b>")
    .replace(/~~(.+?)~~/g, "<s>$1</s>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, "$1<i>$2</i>").replace(/(^|\W)_(?!\s)(.+?)_(?=\W|$)/g, "$1<i>$2</i>");
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of md.replace(/\r/g, "").split("\n")) {
    const l = raw.trimEnd();
    const ul = l.match(/^\s*[-*+]\s+(.*)$/), ol = l.match(/^\s*\d+[.)]\s+(.*)$/), h = l.match(/^#{1,6}\s+(.*)$/);
    if (ul || ol) {
      const want = ul ? "ul" : "ol";
      if (list !== want) { close(); out.push(`<${want}>`); list = want; }
      out.push(`<li>${inline((ul || ol)![1])}</li>`);
      continue;
    }
    close();
    out.push(h ? `<b>${inline(h[1])}</b>` : inline(l));
    out.push("<br>");
  }
  close();
  return sanitize(out.join("").replace(/(<br>)+$/, ""));
}
export const looksMd = (t: string) => /\*\*.+?\*\*|~~.+?~~|(^|\n)\s*([-*+]|\d+[.)])\s+\S|(^|\n)#{1,6}\s|(^|\s)\*[^*\s][^*]*\*/.test(t);
