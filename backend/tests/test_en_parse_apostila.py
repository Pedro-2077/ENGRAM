"""Apostila com a lição duas vezes: linha a linha (sem notes) e (com notes), marca d'água em base64 no pé."""
from app.english import parse

PAIRS = [('The king made him build tremendous weapons of war.', 'e o rei o fez construir tremendas armas de guerra.'), ('His son hardly remembered Athens,', 'Seu filho mal se lembrava de Atenas,'), ('but he dreamed of running and playing in the open.', 'mas ele sonhava em correr e brincar ao ar livre.'), ('the father wished to return home to Athens.', 'o pai desejava retornar para casa em Atenas.'), ('an artist of design and construction.', 'um artista do design e da construção.'), ('Daedalus lived with his son Icarus in a tower of the palace,', 'Dédalo vivia com seu filho Ícaro em uma torre do palácio,')]
BODY = "\n\n".join(e + "\n" + p for e, p in PAIRS)
APOSTILA = (
    "CIMV 5.0 | The Boy Who Flew Too High\n© 2019 | Curso\n1\nTexto linha a linha (sem notes)\n\n" + BODY + "\nNTI5ODYyNzc2Nw==\n\n"
    "Texto linha a linha (com notes)\n\n" + BODY.replace("guerra.", "guerra.\nA palavra \"tremendous\" quer dizer \"enorme\". Exemplos:\nA tremendous amount of work.\nUma quantidade tremenda de trabalho.")
    + "\n\nTexto para treinamento:\n" + " ".join(e for e, _ in PAIRS) + "\nNTI5ODYyNzc2Nw==\n"
)


def test_apostila_sem_e_com_notes():
    assert parse(APOSTILA) == PAIRS
