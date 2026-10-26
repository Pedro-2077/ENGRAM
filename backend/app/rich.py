"""Texto formatado dos cartões: só negrito, itálico, sublinhado, marca-texto e quebra de linha passam."""
from html import escape
from html.parser import HTMLParser

MARKS = {"hl-a", "hl-r", "hl-g", "hl-b", "hl-o"}
COLORS = {"tx-a", "tx-r", "tx-g", "tx-b", "tx-o"}
ALIAS = {"strong": "b", "em": "i", "b": "b", "i": "i", "u": "u", "s": "s", "strike": "s", "del": "s"}
LISTS = {"ul", "ol"}
BLOCK = {"div", "p", "h1", "h2", "h3"}
LIMIT = 12000


class _Clean(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.plain: list[str] = []
        self.stack: list[str] = []
        self.skip = 0  # dentro de <script>/<style>: o conteúdo some

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "template", "noscript"):
            self.skip += 1
            return
        if tag in ALIAS:
            t = ALIAS[tag]
            self.out.append(f"<{t}>")
            self.stack.append(t)
        elif tag == "mark":
            cls = (dict(attrs).get("class") or "").split()
            c = next((x for x in cls if x in MARKS), "hl-a")
            self.out.append(f'<mark class="{c}">')
            self.stack.append("mark")
        elif tag == "span":
            cls = (dict(attrs).get("class") or "").split()
            c = next((x for x in cls if x in COLORS), None)
            if c:
                self.out.append(f'<span class="{c}">')
                self.stack.append("span")
            else:
                self.stack.append("")
        elif tag in LISTS:
            self.out.append(f"<{tag}>")
            self.stack.append(tag)
        elif tag == "li":
            self.out.append("<li>")
            self.stack.append("li")
            self.plain.append("\n")
        elif tag == "br":
            self.out.append("<br>")
            self.plain.append("\n")
        elif tag in BLOCK and self.out and not self.out[-1].endswith("<br>"):
            self.out.append("<br>")
            self.plain.append("\n")
        else:
            self.stack.append("")  # tag ignorada: o texto dentro dela fica

    def handle_startendtag(self, tag, attrs):
        if tag == "br":
            self.out.append("<br>")
            self.plain.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "template", "noscript"):
            self.skip = max(0, self.skip - 1)
            return
        t = ALIAS.get(tag, tag)
        if tag in BLOCK or tag == "br":
            return
        # fecha até achar a tag (tolerante a HTML malformado)
        if t in self.stack:
            while self.stack:
                x = self.stack.pop()
                if x:
                    self.out.append(f"</{x}>")
                if x == t:
                    break

    def handle_data(self, data):
        if self.skip:
            return
        self.out.append(escape(data, quote=False))
        self.plain.append(data)

    def result(self) -> tuple[str, str]:
        while self.stack:
            x = self.stack.pop()
            if x:
                self.out.append(f"</{x}>")
        html = "".join(self.out)
        while html.endswith("<br>"):
            html = html[:-4]
        plain = " ".join("".join(self.plain).split())
        return html.strip(), plain.strip()


def clean(html: str | None) -> tuple[str, str]:
    """Devolve (html seguro, texto puro)."""
    p = _Clean()
    p.feed((html or "")[:LIMIT].replace("\u200b", ""))
    p.close()
    return p.result()
