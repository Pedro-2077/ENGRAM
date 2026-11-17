"""E-mails do app. Com BREVO_API_KEY no .env, envia de verdade pelo Brevo; sem ela (no seu PC, nos testes),
só grava o HTML na pasta backend/outbox e avisa no log, para dar para abrir e conferir."""
import html as _html
import json
import logging
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

log = logging.getLogger("engram.mail")
OUTBOX = Path(__file__).resolve().parents[1] / "outbox"


BREVO_URL = "https://api.brevo.com/v3/smtp/email"


def send(to: str, subject: str, html: str) -> bool:
    """Nunca derruba quem chamou: se o envio falhar, só registra no log e devolve False."""
    from .config import settings
    if settings.brevo_api_key:
        body = {"sender": {"name": settings.email_from_name or "Engram", "email": settings.email_from},
                "to": [{"email": to}], "subject": subject, "htmlContent": html}
        req = urllib.request.Request(BREVO_URL, data=json.dumps(body).encode(), method="POST", headers={
            "api-key": settings.brevo_api_key, "accept": "application/json", "content-type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return 200 <= r.status < 300
        except (urllib.error.URLError, OSError) as e:
            detail = e.read().decode("utf-8", "replace")[:300] if isinstance(e, urllib.error.HTTPError) else str(e)
            log.error("Brevo não enviou o e-mail (%s): %s", subject, detail)
            return False
    _save(to, subject, html)
    return True


def _save(to: str, subject: str, html: str) -> None:
    OUTBOX.mkdir(exist_ok=True)
    name = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f-") + re.sub(r"[^a-z0-9]+", "-", to.lower())[:30] + ".html"
    (OUTBOX / name).write_text(f'<!-- Para: {to} | Assunto: {subject} -->\n<meta charset="utf-8">\n{html}', encoding="utf-8")  # sem o charset o navegador lê os acentos errado
    log.warning("E-mail para %s (%s) salvo em outbox/%s", to, subject, name)


def _i(d: str, col: str = "#6D5BF6") -> str:
    return f'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="{col}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="{d}"/></svg>'


def _row(icon: str, t: str, s: str) -> str:
    return (f'<tr><td style="width:48px;vertical-align:top;padding:7px 0"><span style="display:inline-block;width:36px;height:36px;line-height:42px;text-align:center;border-radius:10px;background:#F0EEFE">{_i(icon)}</span></td>'
            f'<td style="padding:7px 0"><b style="font-size:14.5px;color:#1B1830">{t}</b><br><span style="font-size:13.5px;line-height:1.5;color:#5E5A78">{s}</span></td></tr>')


def _logo(base: str) -> str:
    """Logo como imagem do próprio app: o Gmail e outros apagam SVG dentro do e-mail."""
    return (f'<img src="{_html.escape(base, quote=True)}/icon-192.png" width="30" height="30" alt="" style="display:inline-block;width:30px;height:30px;border-radius:8px;vertical-align:middle;border:0">'
            '<span style="font-weight:700;letter-spacing:.18em;font-size:14px;color:#1B1830;vertical-align:middle;margin-left:8px">ENGRAM</span>')


def deletion_email(name: str, username: str, purge: datetime, restore_url: str, where: str) -> tuple[str, str]:
    base = restore_url.split("/?")[0]
    meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
    data = f"{purge.day} de {meses[purge.month - 1]} de {purge.year}"
    html = f"""<div style="background:#ECEAF6;padding:24px;font-family:Inter,Arial,sans-serif">
<table role="presentation" style="max-width:560px;width:100%;margin:0 auto;background:#fff;border-radius:14px;border-collapse:collapse;overflow:hidden">
<tr><td style="padding:22px 26px;border-bottom:1px solid #EEEDF5">{_logo(base)}</td></tr>
<tr><td style="padding:26px">
<h2 style="margin:0 0 8px;font-size:22px;color:#1B1830">Sua conta está em exclusão</h2>
<p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#5E5A78">Oi, {name}. Recebemos o pedido para excluir a conta <b style="color:#1B1830">@{username}</b>. Se foi você, não precisa fazer nada.</p>
<div style="border:1px solid #E6E4F2;border-radius:12px;padding:14px 16px;background:#FAF9FF;margin-bottom:18px"><span style="font-size:11.5px;letter-spacing:.08em;color:#6B6788">APAGADA DE VEZ EM</span><br><b style="font-size:18px;color:#1B1830">{data}</b></div>
<table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:18px">
{_row("M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10", "Fica guardado por 30 dias", "Personagem, matérias, cartões e revisões esperam por você.")}
{_row("M7 11V8a5 5 0 0 1 10 0v3 M5 11h14v10H5z M12 15v2", "Já foram apagadas", "As suas chaves de IA, por segurança. Se voltar, é só colocar de novo.")}
{_row("M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4", "Mudou de ideia?", "Restaure até essa data e tudo volta como estava.")}
</table>
<a href="{restore_url}" style="display:inline-block;background:#6D5BF6;color:#fff;font-weight:600;font-size:15px;padding:13px 22px;border-radius:12px;text-decoration:none">Restaurar minha conta</a>
<p style="margin:10px 0 18px;font-size:12.5px;color:#6B6788">Você entra com a sua senha e a conta volta na hora.</p>
<div style="border-top:1px solid #EEEDF5;padding-top:16px"><b style="font-size:14px;color:#1B1830">Não foi você?</b><br><span style="font-size:13.5px;line-height:1.55;color:#5E5A78">Restaure a conta agora e troque a senha em Segurança. Se precisar, saia de todos os aparelhos.</span></div>
</td></tr>
<tr><td style="padding:16px 26px;background:#FAF9FF;border-top:1px solid #EEEDF5;font-size:12px;line-height:1.5;color:#8A86A3">Você recebeu este e-mail porque a exclusão da conta foi pedida em {where}. Este é um aviso automático, não responda.</td></tr>
</table></div>"""
    return f"Sua conta do Engram será apagada em {data.rsplit(' de ', 1)[0]}", html


def _shell(inner: str, foot: str, base: str) -> str:
    return f"""<div style="background:#ECEAF6;padding:24px;font-family:Inter,Arial,sans-serif">
<table role="presentation" style="max-width:560px;width:100%;margin:0 auto;background:#fff;border-radius:14px;border-collapse:collapse;overflow:hidden">
<tr><td style="padding:22px 26px;border-bottom:1px solid #EEEDF5">{_logo(base)}</td></tr>
<tr><td style="padding:26px">{inner}</td></tr>
<tr><td style="padding:16px 26px;background:#FAF9FF;border-top:1px solid #EEEDF5;font-size:12px;line-height:1.5;color:#8A86A3">{foot}</td></tr>
</table></div>"""


def reset_email(name: str, username: str, url: str, minutes: int, where: str) -> tuple[str, str]:
    base = url.split("/?")[0]
    n, u, href = _html.escape(name), _html.escape(username), _html.escape(url, quote=True)
    inner = f"""<h2 style="margin:0 0 8px;font-size:22px;color:#1B1830">Criar uma senha nova</h2>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#5E5A78">Oi, {n}. Recebemos um pedido para criar uma senha nova na conta <b style="color:#1B1830">@{u}</b>.</p>
<a href="{href}" style="display:inline-block;background:#6D5BF6;color:#fff;font-weight:600;font-size:15px;padding:13px 22px;border-radius:12px;text-decoration:none">Criar senha nova</a>
<p style="margin:10px 0 20px;font-size:12.5px;color:#6B6788">O link vale {minutes} minutos e só funciona uma vez.</p>
<div style="border-top:1px solid #EEEDF5;padding-top:16px"><b style="font-size:14px;color:#1B1830">Não foi você?</b><br><span style="font-size:13.5px;line-height:1.55;color:#5E5A78">Pode ignorar este e-mail. A sua senha continua a mesma e ninguém entra sem ela.</span></div>"""
    return "Criar uma senha nova no Engram", _shell(inner, f"Você recebeu este e-mail porque alguém pediu uma senha nova em {_html.escape(where)}. Este é um aviso automático, não responda.", base)


def confirm_email(name: str, username: str, url: str, days: int, where: str) -> tuple[str, str]:
    base = url.split("/?")[0]
    n, u, href = _html.escape(name), _html.escape(username), _html.escape(url, quote=True)
    inner = f"""<h2 style="margin:0 0 8px;font-size:22px;color:#1B1830">Confirme seu e-mail</h2>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#5E5A78">Oi, {n}. Falta só confirmar que este e-mail é seu para terminar a conta <b style="color:#1B1830">@{u}</b> no Engram.</p>
<a href="{href}" style="display:inline-block;background:#6D5BF6;color:#fff;font-weight:600;font-size:15px;padding:13px 22px;border-radius:12px;text-decoration:none">Confirmar e-mail</a>
<p style="margin:10px 0 20px;font-size:12.5px;color:#6B6788">O link vale {days} dias.</p>
<div style="border-top:1px solid #EEEDF5;padding-top:16px"><b style="font-size:14px;color:#1B1830">Não criou essa conta?</b><br><span style="font-size:13.5px;line-height:1.55;color:#5E5A78">Pode ignorar este e-mail. Sem a confirmação, a conta não recebe e-mails de senha nem entra em Turmas.</span></div>"""
    return "Confirme seu e-mail no Engram", _shell(inner, f"Você recebeu este e-mail porque uma conta do Engram foi criada com ele em {_html.escape(where)}. Este é um aviso automático, não responda.", base)
