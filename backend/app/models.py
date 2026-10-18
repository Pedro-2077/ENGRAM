from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, Float
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    # perfil
    username: Mapped[str | None] = mapped_column(String(20), unique=True, index=True, nullable=True)
    display_name: Mapped[str] = mapped_column(String(60), default="")
    avatar_json: Mapped[str] = mapped_column(Text, default='{"f":1,"h":2,"g":1,"m":1,"b":1}')
    friend_code: Mapped[str | None] = mapped_column(String(12), unique=True, index=True, nullable=True)
    # segurança
    pw_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    tfa_state: Mapped[str] = mapped_column(String(10), default="")  # "" | pending | verified | on
    tfa_secret: Mapped[str] = mapped_column(String(64), default="")
    tfa_backup_json: Mapped[str] = mapped_column(Text, default="[]")  # hashes dos códigos de reserva ainda não usados
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class UserSession(Base):
    """Um aparelho conectado. O token de login carrega o id; revogar a linha desconecta o aparelho."""
    __tablename__ = "user_sessions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    device: Mapped[str] = mapped_column(String(60), default="")
    browser: Mapped[str] = mapped_column(String(60), default="")
    kind: Mapped[str] = mapped_column(String(10), default="desktop")  # desktop | phone
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Friendship(Base):
    """Amizade nos dois sentidos: ao adicionar pelo código, existem as duas linhas."""
    __tablename__ = "friendships"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    friend_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class StudyDay(Base):
    """Dia (no horário de Brasília) em que a pessoa revisou algo. Alimenta a sequência."""
    __tablename__ = "study_days"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)


class Materia(Base):
    """Pasta de Fontes. Tutor, resumo, cartões, questões e prova da matéria usam só as fontes marcadas."""
    __tablename__ = "materias"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    color: Mapped[int] = mapped_column(Integer, default=0)
    cover: Mapped[str] = mapped_column(Text, default="")  # imagem de capa (data URL pequena) ou ""
    summary_json: Mapped[str] = mapped_column(Text, default="")  # {"overview": "...", "topics": [...]}
    gen_json: Mapped[str] = mapped_column(Text, default="{}")  # com quais fontes (ids) cada material foi feito
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class TutorMsg(Base):
    __tablename__ = "tutor_msgs"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    materia_id: Mapped[int] = mapped_column(ForeignKey("materias.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(4))  # me | ia
    text: Mapped[str] = mapped_column(Text)
    cites_json: Mapped[str] = mapped_column(Text, default="[]")  # [{"source_id", "n", "quote"}]
    found: Mapped[bool] = mapped_column(Boolean, default=True)
    used_json: Mapped[str] = mapped_column(Text, default="[]")  # ids das fontes marcadas na hora
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class PesquisaMsg(Base):
    """Conversa da Pesquisa livre (internet) de uma matéria."""
    __tablename__ = "pesquisa_msgs"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    materia_id: Mapped[int] = mapped_column(ForeignKey("materias.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(4))  # me | ia
    text: Mapped[str] = mapped_column(Text)
    sites_json: Mapped[str] = mapped_column(Text, default="[]")  # [{title,url,domain,type,trust}]
    web: Mapped[bool] = mapped_column(Boolean, default=True)  # False = respondeu sem pesquisa na web
    meta_json: Mapped[str] = mapped_column(Text, default="{}")  # quem respondeu: {provider,name,model,switched,failed}
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Source(Base):
    __tablename__ = "sources"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    kind: Mapped[str] = mapped_column(String(20), default="texto")  # texto | pdf | arquivo
    text: Mapped[str] = mapped_column(Text)
    summary_json: Mapped[str] = mapped_column(Text, default="")
    organized_json: Mapped[str] = mapped_column(Text, default="")  # texto reorganizado pela IA (só leitura)
    status: Mapped[str] = mapped_column(String(20), default="novo")  # novo | pronto | erro
    error: Mapped[str] = mapped_column(Text, default="")
    materia_id: Mapped[int | None] = mapped_column(ForeignKey("materias.id", ondelete="SET NULL"), nullable=True, index=True)
    selected: Mapped[bool] = mapped_column(Boolean, default=True)  # caixinha: a fonte entra nas ferramentas da matéria
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    cards: Mapped[list["Flashcard"]] = relationship(back_populates="source", cascade="all, delete-orphan")


class Flashcard(Base):
    __tablename__ = "flashcards"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id", ondelete="CASCADE"), index=True, nullable=True)
    materia_id: Mapped[int | None] = mapped_column(ForeignKey("materias.id", ondelete="CASCADE"), index=True, nullable=True)
    src_json: Mapped[str] = mapped_column(Text, default="[]")  # fontes de onde veio (cartões da matéria)
    topic: Mapped[str] = mapped_column(String(255), default="")
    front: Mapped[str] = mapped_column(Text)
    back: Mapped[str] = mapped_column(Text)
    origin: Mapped[str] = mapped_column(String(10), default="ia")  # ia | manual | pesquisa | redacao
    # revisão espaçada
    ease: Mapped[float] = mapped_column(Float, default=2.5)
    interval_days: Mapped[int] = mapped_column(Integer, default=0)
    reps: Mapped[int] = mapped_column(Integer, default=0)
    lapses: Mapped[int] = mapped_column(Integer, default=0)
    due: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
    last_review: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source: Mapped[Source | None] = relationship(back_populates="cards")


class Question(Base):
    __tablename__ = "questions"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id", ondelete="CASCADE"), index=True, nullable=True)
    materia_id: Mapped[int | None] = mapped_column(ForeignKey("materias.id", ondelete="CASCADE"), index=True, nullable=True)
    kind: Mapped[str] = mapped_column(String(10), default="pratica")  # pratica | prova (só questões da matéria)
    src_json: Mapped[str] = mapped_column(Text, default="[]")
    cite: Mapped[str] = mapped_column(Text, default="")
    topic: Mapped[str] = mapped_column(String(255), default="")
    stem: Mapped[str] = mapped_column(Text)
    options_json: Mapped[str] = mapped_column(Text)  # lista de 4 textos
    correct: Mapped[int] = mapped_column(Integer)  # índice 0..3
    explanation: Mapped[str] = mapped_column(Text, default="")
    origin: Mapped[str] = mapped_column(String(10), default="ia")  # ia | manual
    # caderno de erros: última resposta errada e ainda não dominada
    in_notebook: Mapped[bool] = mapped_column(default=False, index=True)
    mastered: Mapped[bool] = mapped_column(default=False)
    last_wrong_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Attempt(Base):
    __tablename__ = "attempts"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    question_id: Mapped[int] = mapped_column(ForeignKey("questions.id", ondelete="CASCADE"), index=True)
    chosen: Mapped[int] = mapped_column(Integer)  # -1 = sem resposta
    correct: Mapped[bool] = mapped_column()
    mode: Mapped[str] = mapped_column(String(10), default="pratica")  # pratica | prova | caderno
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Essay(Base):
    __tablename__ = "essays"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id", ondelete="CASCADE"), index=True, nullable=True)
    materia_id: Mapped[int | None] = mapped_column(ForeignKey("materias.id", ondelete="CASCADE"), index=True, nullable=True)
    kind: Mapped[str] = mapped_column(String(10), default="pratica")  # pratica | prova
    src_json: Mapped[str] = mapped_column(Text, default="{}")  # {"all": [ids], "crit": [[ids], ...]}
    topic: Mapped[str] = mapped_column(String(255), default="")
    prompt: Mapped[str] = mapped_column(Text)
    points: Mapped[float] = mapped_column(Float, default=2.0)
    model_answer: Mapped[str] = mapped_column(Text, default="")
    criteria_json: Mapped[str] = mapped_column(Text, default="[]")  # pontos que a resposta deve ter
    origin: Mapped[str] = mapped_column(String(10), default="ia")  # ia | manual
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class EssayAttempt(Base):
    __tablename__ = "essay_attempts"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    essay_id: Mapped[int] = mapped_column(ForeignKey("essays.id", ondelete="CASCADE"), index=True)
    answer: Mapped[str] = mapped_column(Text)
    score: Mapped[float] = mapped_column(Float, default=0.0)
    result_json: Mapped[str] = mapped_column(Text, default="{}")  # headline, comment, criteria, outside, flashcard
    card_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AppSetting(Base):
    """Configurações do app (chave e modelo de IA etc.). Uma linha por nome."""
    __tablename__ = "app_settings"
    name: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="")


class UserSetting(Base):
    """Configurações de IA de cada pessoa (chaves, ordem, modelos). Uma linha por (pessoa, nome)."""
    __tablename__ = "user_settings"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    name: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="")


class Exam(Base):
    """Prova montada com perguntas já existentes (Questões e Dissertativas). Guarda uma cópia das
    perguntas (snapshot): editar ou apagar a pergunta depois não muda a prova já feita."""
    __tablename__ = "exams"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    materia_id: Mapped[int] = mapped_column(ForeignKey("materias.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(10), default="open")  # open | done
    minutes: Mapped[int] = mapped_column(Integer, default=60)
    items_json: Mapped[str] = mapped_column(Text, default="[]")
    result_json: Mapped[str] = mapped_column(Text, default="{}")
    used_seconds: Mapped[int] = mapped_column(Integer, default=0)
    grade: Mapped[float | None] = mapped_column(Float, nullable=True)  # 0..10
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
