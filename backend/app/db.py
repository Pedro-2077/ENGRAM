from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings

_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def migrate() -> None:
    """Bancos criados antes das Matérias: acrescenta as colunas novas (sem apagar nada)."""
    pg = engine.dialect.name == "postgresql"
    insp = inspect(engine)
    ref = " REFERENCES materias(id) ON DELETE %s"
    true_ = "TRUE" if pg else "1"
    adds = {
        "users": [("username", "VARCHAR(20)"), ("display_name", "VARCHAR(60) NOT NULL DEFAULT ''"),
                  ("avatar_json", "TEXT NOT NULL DEFAULT '{\"f\":1,\"h\":2,\"g\":1,\"m\":1,\"b\":1}'"),
                  ("friend_code", "VARCHAR(12)"), ("pw_changed_at", "TIMESTAMP WITH TIME ZONE" if pg else "DATETIME"),
                  ("tfa_state", "VARCHAR(10) NOT NULL DEFAULT ''"), ("tfa_secret", "VARCHAR(255) NOT NULL DEFAULT ''"),
                  ("tfa_backup_json", "TEXT NOT NULL DEFAULT '[]'"), ("deleted_at", "TIMESTAMP WITH TIME ZONE" if pg else "DATETIME")],
        "sources": [("organized_json", "TEXT NOT NULL DEFAULT ''"), ("materia_id", "INTEGER" + ref % "SET NULL"), ("selected", f"BOOLEAN NOT NULL DEFAULT {true_}")],
        "flashcards": [("materia_id", "INTEGER" + ref % "CASCADE"), ("src_json", "TEXT NOT NULL DEFAULT '[]'"),
                       ("front_html", "TEXT NOT NULL DEFAULT ''"), ("back_html", "TEXT NOT NULL DEFAULT ''"), ("media_json", "TEXT NOT NULL DEFAULT '{}'"),
                       ("origin", "VARCHAR(10) NOT NULL DEFAULT 'ia'"), ("deck", "VARCHAR(4) NOT NULL DEFAULT ''"), ("edited_at", "TIMESTAMP WITH TIME ZONE" if pg else "DATETIME")],
        "questions": [("materia_id", "INTEGER" + ref % "CASCADE"), ("kind", "VARCHAR(10) NOT NULL DEFAULT 'pratica'"),
                      ("src_json", "TEXT NOT NULL DEFAULT '[]'"), ("cite", "TEXT NOT NULL DEFAULT ''"),
                      ("origin", "VARCHAR(10) NOT NULL DEFAULT 'ia'"), ("edited_at", "TIMESTAMP WITH TIME ZONE" if pg else "DATETIME")],
        "essays": [("materia_id", "INTEGER" + ref % "CASCADE"), ("kind", "VARCHAR(10) NOT NULL DEFAULT 'pratica'"),
                   ("src_json", "TEXT NOT NULL DEFAULT '{}'"),
                   ("origin", "VARCHAR(10) NOT NULL DEFAULT 'ia'")],
    }
    if insp.has_table("en_texts"):
        adds["en_texts"] = [("undo_json", "TEXT NOT NULL DEFAULT ''"), ("collection_id", "INTEGER REFERENCES en_collections(id) ON DELETE SET NULL"), ("ord", "INTEGER NOT NULL DEFAULT 0")]
    if insp.has_table("en_sentences"):
        adds["en_sentences"] = [("aud", "VARCHAR(32) NOT NULL DEFAULT ''"), ("map_json", "TEXT NOT NULL DEFAULT '{}'"), ("par", f"BOOLEAN NOT NULL DEFAULT {'FALSE' if pg else '0'}"), ("edited_at", "TIMESTAMP WITH TIME ZONE" if pg else "DATETIME")]
    if insp.has_table("turma_posts"):
        adds["turma_posts"] = [("item_id", "INTEGER REFERENCES turma_items(id) ON DELETE CASCADE")]
    if insp.has_table("turma_items"):
        adds["turma_items"] = [("topic_id", "INTEGER REFERENCES turma_topics(id) ON DELETE SET NULL"), ("due_at", "TIMESTAMP WITH TIME ZONE" if pg else "DATETIME")]
    if insp.has_table("turma_members"):
        adds["turma_members"] = [("invited_by", "INTEGER REFERENCES users(id) ON DELETE SET NULL")]
        if pg:  # a coluna status nasceu com 8 letras; "convidado" tem 9
            with engine.begin() as cx0:
                cx0.execute(text("ALTER TABLE turma_members ALTER COLUMN status TYPE VARCHAR(9)"))
    with engine.begin() as cx:
        for table, cols in adds.items():
            have = {c["name"] for c in insp.get_columns(table)}
            for name, ddl in cols:
                if name not in have:
                    cx.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} " + ddl.replace(":", "\\:")))
        if pg:
            # tfa_secret nasceu com 64; o segredo embaralhado (secretbox) passa de 100 caracteres
            cx.execute(text("ALTER TABLE users ALTER COLUMN tfa_secret TYPE VARCHAR(255)"))
            for table in ("flashcards", "questions", "essays"):
                cx.execute(text(f"ALTER TABLE {table} ALTER COLUMN source_id DROP NOT NULL"))
            for table in ("sources", "flashcards", "questions", "essays"):
                cx.execute(text(f"CREATE INDEX IF NOT EXISTS ix_{table}_materia_id ON {table} (materia_id)"))


def migrate_profiles() -> None:
    """Contas criadas antes dos perfis ganham @usuário, nome e código de amigo; depois vêm os índices únicos."""
    import re
    from .models import User
    from .profiles import new_friend_code
    with SessionLocal() as db:
        taken = {u for (u,) in db.query(User.username).filter(User.username.isnot(None))}
        for u in db.query(User).filter((User.username.is_(None)) | (User.friend_code.is_(None))).all():
            if not u.username:
                base = re.sub(r"[^a-z0-9_.]", "", u.email.split("@")[0].lower())[:16] or "estudante"
                base = base.ljust(3, "0")
                cand, n = base, 1
                while cand in taken:
                    n += 1
                    cand = base[: 20 - len(str(n))] + str(n)
                u.username = cand
                taken.add(cand)
                if not u.display_name:
                    u.display_name = u.email.split("@")[0][:60].capitalize()
            if not u.friend_code:
                u.friend_code = new_friend_code(db)
            if u.pw_changed_at is None:
                u.pw_changed_at = u.created_at
        db.commit()
    with engine.begin() as cx:
        cx.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ux_users_username ON users (username)"))
        cx.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ux_users_friend_code ON users (friend_code)"))
