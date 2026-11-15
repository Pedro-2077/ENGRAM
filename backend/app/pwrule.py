"""Regra da senha forte (a mesma da tela: frontend/src/profile/pwrule.ts)."""
PW_MIN = 10

COMMON = {
    "1234567890", "0123456789", "12345678910", "1234567891", "123456789a", "a123456789", "qwertyuiop", "asdfghjkl1",
    "senha12345", "senha123456", "minhasenha", "minhasenha1", "senhasenha", "password12", "password123", "passw0rd123",
    "iloveyou12", "abc1234567", "abcdefghij", "1q2w3e4r5t", "q1w2e3r4t5", "1qaz2wsx3edc", "qwerty1234", "qwerty12345",
    "brasil1234", "flamengo123", "corinthians", "palmeiras1", "vasco12345", "botafogo12", "fluminense", "1111111111",
    "0000000000", "1212121212", "aaaaaaaaaa", "engram1234", "engram12345", "estudar123", "estudos123", "admin12345",
}
SEQ = "abcdefghijklmnopqrstuvwxyz0123456789qwertyuiopasdfghjklzxcvbnm"


def problem(pw: str, avoid: list[str] = ()) -> str | None:
    """Diz o que há de errado com a senha, ou None se ela serve."""
    if len(pw) < PW_MIN:
        return f"A senha precisa de pelo menos {PW_MIN} caracteres."
    low = pw.lower()
    if low in COMMON or len(set(low)) <= 2 or low in SEQ or low in SEQ[::-1]:
        return "Essa senha é das mais usadas. Escolha outra."
    for a in avoid:
        w = (a or "").lower().lstrip("@").split("@")[0]
        if len(w) >= 3 and w in low:
            return "Não use seu nome, @usuário ou e-mail na senha."
    return None
