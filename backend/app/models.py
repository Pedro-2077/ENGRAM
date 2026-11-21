from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, Float, UniqueConstraint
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
    tfa_secret: Mapped[str] = mapped_column(String(255), default="")  # embaralhado (secretbox)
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
    front_html: Mapped[str] = mapped_column(Text, default="")  # texto formatado (se vazio, usa front)
    back_html: Mapped[str] = mapped_column(Text, default="")
    media_json: Mapped[str] = mapped_column(Text, default="{}")  # {"img_f": id, "img_b": id, "aud_f": id, "aud_b": id}
    deck: Mapped[str] = mapped_column(String(4), default="")  # "" = matéria/fonte | "en" = Palavras do Inglês (topic = frase de exemplo)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # última edição do texto (vale a mais recente)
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
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # última edição do texto (vale a mais recente)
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


class Media(Base):
    """Imagem ou áudio enviado para um cartão."""
    __tablename__ = "media"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(3))  # img | aud
    ext: Mapped[str] = mapped_column(String(5))
    size: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class EnCollection(Base):
    """Coleção do Inglês: junta textos do mesmo curso ou livro, em ordem."""
    __tablename__ = "en_collections"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    color: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class EnText(Base):
    """Texto do módulo Inglês, dividido em frases. Pode vir colado, de PDF ou de uma Fonte de matéria."""
    __tablename__ = "en_texts"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    kind: Mapped[str] = mapped_column(String(10), default="colado")  # colado | pdf | fonte
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id", ondelete="SET NULL"), nullable=True, index=True)
    pos: Mapped[int] = mapped_column(Integer, default=0)  # frase em que parou (0..n-1)
    seen: Mapped[int] = mapped_column(Integer, default=0)  # maior frase já alcançada
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    undo_json: Mapped[str] = mapped_column(Text, default="")
    collection_id: Mapped[int | None] = mapped_column(ForeignKey("en_collections.id", ondelete="SET NULL"), nullable=True, index=True)
    ord: Mapped[int] = mapped_column(Integer, default=0)  # posição dentro da coleção  # frases antes do último juntar/dividir/apagar (para o Desfazer)


class EnAudio(Base):
    """Áudio de lição do Inglês (ex.: o mp3 que vem com o PDF). Fica numa coleção (ou solto) e pode estar ligado a um texto."""
    __tablename__ = "en_audios"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    media_id: Mapped[str] = mapped_column(String(32), ForeignKey("media.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(255))
    collection_id: Mapped[int | None] = mapped_column(ForeignKey("en_collections.id", ondelete="SET NULL"), nullable=True, index=True)
    text_id: Mapped[int | None] = mapped_column(ForeignKey("en_texts.id", ondelete="SET NULL"), nullable=True, index=True)
    ord: Mapped[int] = mapped_column(Integer, default=0)  # posição dentro da coleção (ou entre os soltos)
    dur: Mapped[float] = mapped_column(Float, default=0)  # duração em segundos
    pos: Mapped[float] = mapped_column(Float, default=0)  # onde parou (segundos)
    done: Mapped[bool] = mapped_column(Boolean, default=False)  # já ouviu até o fim alguma vez
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class EnSentence(Base):
    __tablename__ = "en_sentences"
    id: Mapped[int] = mapped_column(primary_key=True)
    text_id: Mapped[int] = mapped_column(ForeignKey("en_texts.id", ondelete="CASCADE"), index=True)
    idx: Mapped[int] = mapped_column(Integer)
    en: Mapped[str] = mapped_column(Text)
    pt: Mapped[str] = mapped_column(Text, default="")
    pt_src: Mapped[str] = mapped_column(String(6), default="")  # "" | texto | ia | voce
    words_json: Mapped[str] = mapped_column(Text, default="{}")  # significados já buscados nesta frase: {"farmer": {...}}
    aud: Mapped[str] = mapped_column(String(32), default="")  # áudio que a pessoa colocou na frase (id em Media); vazio = voz automática
    map_json: Mapped[str] = mapped_column(Text, default="{}")  # mapeamento: {"terms": [{"e": [i..], "p": [j..]}], "times": [seg por palavra do inglês]}
    par: Mapped[bool] = mapped_column(Boolean, default=False)  # esta frase começa um parágrafo (usado pelo modo "Só inglês")
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # última edição do texto (vale a mais recente)


class EnDict(Base):
    """Dicionário da pessoa: cada palavra explicada pela IA fica guardada para todos os textos (não é cartão de revisão)."""
    __tablename__ = "en_dict"
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_en_dict_user_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(80))
    word: Mapped[str] = mapped_column(String(80), default="")
    ipa: Mapped[str] = mapped_column(String(60), default="")
    pos: Mapped[str] = mapped_column(String(30), default="")
    meaning: Mapped[str] = mapped_column(String(120), default="")


class Turma(Base):
    """Grupo de estudo. O dono, os líderes e os membros ficam em TurmaMember."""
    __tablename__ = "turmas"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(10), default="materia")  # materia | curso | idioma | outro
    color: Mapped[int] = mapped_column(Integer, default=0)  # 0..5
    pat: Mapped[int] = mapped_column(Integer, default=0)  # desenho da capa, 0..5
    approve: Mapped[bool] = mapped_column(Boolean, default=True)  # quem entra por código/link espera um líder aceitar
    link_token: Mapped[str] = mapped_column(String(24), unique=True, index=True)
    link_on: Mapped[bool] = mapped_column(Boolean, default=True)
    code: Mapped[str | None] = mapped_column(String(6), index=True, nullable=True)  # código ao vivo (sem o hífen)
    code_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class TurmaMember(Base):
    __tablename__ = "turma_members"
    turma_id: Mapped[int] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(String(8), default="membro")  # dono | lider | membro
    label: Mapped[str] = mapped_column(String(30), default="")  # rótulo livre do líder (Professora, Monitora)
    status: Mapped[str] = mapped_column(String(9), default="ativo")  # ativo | pendente (pedido para entrar) | convidado (convite de um líder esperando a pessoa aceitar)
    invited_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class TurmaTopic(Base):
    """Tema que agrupa materiais (e, depois, atividades) na aba Atividades, como uma pasta."""
    __tablename__ = "turma_topics"
    id: Mapped[int] = mapped_column(primary_key=True)
    turma_id: Mapped[int] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class TurmaItem(Base):
    """Material (e, depois, atividade) postado na turma: arquivo, link, matéria, coleção ou texto do Inglês."""
    __tablename__ = "turma_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    turma_id: Mapped[int] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(4), default="mat")  # mat | atv
    type: Mapped[str] = mapped_column(String(10), default="pdf")  # pdf | img | doc | ppt | xls | aud | link
    title: Mapped[str] = mapped_column(String(255), default="")
    meta: Mapped[str] = mapped_column(String(120), default="")  # "PDF · 2,4 MB", "Link · youtube.com"
    data_json: Mapped[str] = mapped_column(Text, default="{}")  # arquivo: {stored,name,ext,size}; link: {url,domain}
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("turma_topics.id", ondelete="SET NULL"), nullable=True, index=True)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # prazo da atividade (vazio = sem prazo)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class TurmaSubmission(Base):
    """Entrega de uma Tarefa: um por aluno. Texto e/ou até 5 arquivos."""
    __tablename__ = "turma_submissions"
    item_id: Mapped[int] = mapped_column(ForeignKey("turma_items.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    text: Mapped[str] = mapped_column(Text, default="")
    files_json: Mapped[str] = mapped_column(Text, default="[]")  # [{stored,name,ext,size}]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class TurmaPost(Base):
    """Aviso no mural da turma (só líderes postam)."""
    __tablename__ = "turma_posts"
    id: Mapped[int] = mapped_column(primary_key=True)
    turma_id: Mapped[int] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text, default="")
    item_id: Mapped[int | None] = mapped_column(ForeignKey("turma_items.id", ondelete="CASCADE"), nullable=True, index=True)  # cartão automático de material/atividade
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class TurmaComment(Base):
    """Comentário da turma num aviso (qualquer membro comenta)."""
    __tablename__ = "turma_comments"
    id: Mapped[int] = mapped_column(primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("turma_posts.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

