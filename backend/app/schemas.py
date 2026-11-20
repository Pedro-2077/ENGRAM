from datetime import datetime

from pydantic import BaseModel, Field


class Credentials(BaseModel):
    email: str = Field(min_length=5, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=6, max_length=128)


class TokenOut(BaseModel):
    token: str
    email: str


class TextSourceIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    text: str = Field(min_length=1)
    materia_id: int | None = None


class SummaryItem(BaseModel):
    topic: str
    lines: list[str]
    remember: str = ""
    trap: str = ""


class CardOut(BaseModel):
    id: int
    source_id: int | None = None
    materia_id: int | None = None
    src: list[int] = []
    source_title: str = ""
    topic: str
    front: str
    back: str
    due: datetime
    reps: int
    intervals: dict[int, str] = {}
    mat_id: int | None = None
    mat_name: str = ""
    origin: str = "ia"
    interval_days: int = 0
    front_html: str = ""
    back_html: str = ""
    deck: str = ""
    media: dict[str, dict] = {}


class SourceOut(BaseModel):
    id: int
    title: str
    kind: str
    status: str
    error: str
    created_at: datetime
    chars: int
    card_count: int
    due_count: int
    question_count: int = 0
    essay_count: int = 0
    reviewed_count: int = 0
    attempt_count: int = 0
    notebook_count: int = 0
    essay_attempt_count: int = 0
    materia_id: int | None = None
    selected: bool = True


class SourceDetail(SourceOut):
    summary: list[SummaryItem]


class ReviewIn(BaseModel):
    rating: int = Field(ge=0, le=3)
    at: datetime | None = None  # feita sem internet: a hora do aparelho (offline.ts)
    op: str = Field("", max_length=40)  # id da revisão sem internet, para não contar duas vezes


class StatsOut(BaseModel):
    due_now: int
    total_cards: int
    sources: int
    reviewed_today: int
    questions_total: int = 0
    notebook_pending: int = 0


class QuestionOut(BaseModel):
    id: int
    source_id: int | None = None
    materia_id: int | None = None
    src: list[int] = []
    source_title: str = ""
    topic: str
    stem: str
    options: list[str]


class AnswerIn(BaseModel):
    choice: int = Field(ge=0, le=3)
    mode: str = Field(default="pratica", pattern="^(pratica|caderno)$")


class AnswerOut(BaseModel):
    right: bool
    correct_index: int
    explanation: str
    in_notebook: bool
    mastered: bool
    cite: str = ""
    src: list[int] = []


class ExamAnswer(BaseModel):
    question_id: int
    choice: int = Field(ge=-1, le=3)  # -1 = em branco


class ExamIn(BaseModel):
    answers: list[ExamAnswer] = Field(min_length=1, max_length=100)


class ExamItem(BaseModel):
    question_id: int
    topic: str
    stem: str
    options: list[str]
    chosen: int
    correct_index: int
    explanation: str
    right: bool


class TopicScore(BaseModel):
    topic: str
    n: int
    ok: int


class ExamResult(BaseModel):
    total: int
    correct: int
    pct: int
    by_topic: list[TopicScore]
    items: list[ExamItem]


class NotebookItem(BaseModel):
    id: int
    source_id: int | None = None
    source_title: str
    topic: str
    stem: str
    options: list[str]
    correct_index: int
    explanation: str
    last_chosen: int
    mastered: bool


class QuestionCount(BaseModel):
    count: int


class EssayOut(BaseModel):
    id: int
    source_id: int | None = None
    materia_id: int | None = None
    src: list[int] = []
    source_title: str = ""
    topic: str
    prompt: str
    points: float
    attempts: int = 0
    best: float | None = None


class EssayIn(BaseModel):
    prompt: str = Field(max_length=4000)
    criteria: list[str] = Field(max_length=8)
    model_answer: str = Field(default="", max_length=6000)
    points: float = Field(default=2.0, ge=0.5, le=10)
    topic: str = Field(default="", max_length=255)
    src: list[int] = []


class EssayFull(BaseModel):
    id: int
    prompt: str
    criteria: list[str]
    model_answer: str
    points: float
    topic: str
    src: list[int]
    origin: str = "ia"
    attempts: int = 0
    best: float | None = None


class EssaysGenIn(BaseModel):
    count: int = Field(default=0, ge=0, le=10)


class EssayGradeIn(BaseModel):
    answer: str = Field(min_length=10, max_length=6000)


class CriterionOut(BaseModel):
    t: str
    ok: bool
    note: str = ""
    src: list[int] = []


class EssayResult(BaseModel):
    attempt_id: int
    score: float
    points: float
    headline: str
    comment: str
    criteria: list[CriterionOut]
    outside: list[str]
    model_answer: str
    can_flashcard: bool
    card_id: int | None = None


class TutorIn(BaseModel):
    question: str = Field(min_length=2, max_length=500)


class TutorOut(BaseModel):
    answer: str
    src: str = ""
    found: bool = True


class ResearchIn(BaseModel):
    topic: str = Field(min_length=3, max_length=200)


class ResearchItem(BaseModel):
    title: str
    url: str
    text: str
    type: str = ""
    trust: str = "media"
    on: bool = True


class ResearchSaveItem(BaseModel):
    title: str = Field(max_length=300)
    url: str = Field(max_length=2000)
    text: str = Field(min_length=10, max_length=20000)


class ResearchSaveIn(BaseModel):
    materia_id: int | None = None
    topic: str = Field(min_length=3, max_length=200)
    items: list[ResearchSaveItem] = Field(min_length=1, max_length=20)


# ---------- matérias ----------
class MateriaIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=600)
    color: int = Field(default=0, ge=0, le=9)
    cover: str = Field(default="", max_length=1_500_000)  # data URL pequena (o app reduz a foto antes)


class MateriaPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=600)
    color: int | None = Field(default=None, ge=0, le=9)
    cover: str | None = Field(default=None, max_length=1_500_000)


class MateriaOut(BaseModel):
    id: int
    name: str
    description: str
    color: int
    cover: str
    source_count: int
    card_count: int
    due_count: int
    question_count: int
    created_at: datetime


class MateriaLose(BaseModel):
    """O que se perde ao apagar a matéria (as fontes voltam para 'Sem matéria')."""
    sources: int
    summary: bool
    cards: int
    questions: int
    essays: int
    tutor_msgs: int


class MateriaDetail(MateriaOut):
    sources: list[SourceOut]
    budget: int
    gen: dict[str, list[int]] = {}
    lose: MateriaLose


class MoveIn(BaseModel):
    source_ids: list[int] = Field(min_length=1, max_length=200)
    materia_id: int | None = None   # destino existente
    new_name: str | None = Field(default=None, min_length=1, max_length=120)  # ou criar uma nova
    to_loose: bool = False          # tirar da matéria (volta para "Sem matéria")


class SelectionIn(BaseModel):
    selected_ids: list[int] = Field(max_length=200)


class MateriaTutorIn(BaseModel):
    question: str = Field(min_length=2, max_length=500)


class TutorCite(BaseModel):
    source_id: int
    n: int
    quote: str


class TutorMsgOut(BaseModel):
    id: int
    role: str
    text: str
    cites: list[TutorCite] = []
    found: bool = True
    used: list[int] = []
    created_at: datetime


class StudyOut(BaseModel):
    overview: str = ""
    topics: list[dict] = []
    card_count: int = 0
    due_count: int = 0
    reviewed_count: int = 0
    generated: bool = False
    sources: list[int] = []


class GenQuestionsIn(BaseModel):
    level: str = Field(default="misto", pattern="^(facil|medio|dificil|misto)$")
    count: int = Field(default=10, ge=0, le=40)


class ExamFillIn(BaseModel):
    nq: int = Field(default=0, ge=0, le=40)
    nd: int = Field(default=0, ge=0, le=10)


class ExamFillOut(BaseModel):
    q_made: int = 0
    d_made: int = 0
    errors: list[str] = []


class ExamItemRef(BaseModel):
    t: str = Field(pattern="^(q|e)$")
    id: int


class ExamCreateIn(BaseModel):
    minutes: int = Field(default=60, ge=5, le=240)
    items: list[ExamItemRef] = Field(min_length=1, max_length=60)


class ExamRunItem(BaseModel):
    t: str
    id: int
    topic: str = ""
    text: str
    options: list[str] = []
    points: float = 1.0


class ExamRunOut(BaseModel):
    id: int
    minutes: int
    items: list[ExamRunItem]


class ExamRow(BaseModel):
    id: int
    finished_at: datetime
    nq: int
    nd: int
    used_seconds: int
    grade: float | None = None
    pending: int = 0


class ExamListOut(BaseModel):
    open: ExamRunOut | None = None
    history: list[ExamRow]


class ExamFinishIn(BaseModel):
    answers: dict[int, int] = {}
    essays: list[dict] = []  # [{"id": eid, "score": float | None}]
    used_seconds: int = Field(default=0, ge=0, le=86400)


class ExamEssayScoreIn(BaseModel):
    essay_id: int
    score: float = Field(ge=0, le=10)


class ExamResItem(BaseModel):
    t: str
    id: int
    text: str
    topic: str = ""
    points: float
    got: float | None = None  # None = dissertativa ainda sem correção
    options: list[str] = []
    chosen: int | None = None
    correct_index: int | None = None
    explanation: str = ""


class ExamDetailOut(BaseModel):
    id: int
    minutes: int
    finished_at: datetime
    used_seconds: int
    grade: float | None = None
    earned: float = 0
    total: float = 0
    pending: int = 0
    items: list[ExamResItem]


class MateriaQuestionsOut(BaseModel):
    questions: list[QuestionOut]
    sources: list[int] = []


# ---------- pesquisa livre ----------
class PesquisaIn(BaseModel):
    question: str = Field(min_length=2, max_length=1000)


class PesquisaSite(BaseModel):
    title: str
    url: str
    domain: str = ""
    type: str = ""
    trust: str = "media"


class PesquisaUsed(BaseModel):
    provider: str = ""
    name: str = ""
    model: str = ""
    switched: bool = False
    failed: list[dict] = []


class PesquisaMsgOut(BaseModel):
    id: int
    role: str
    text: str
    sites: list[PesquisaSite] = []
    web: bool = True
    used: PesquisaUsed | None = None
    created_at: datetime


class PesquisaSaveIn(BaseModel):
    message_id: int | None = None  # None = a conversa inteira
    title: str = Field(min_length=1, max_length=200)
    selected: bool = False


class PesquisaCardsIn(BaseModel):
    message_id: int


class PesquisaCardsOut(BaseModel):
    source: SourceOut
    count: int


class CardIn(BaseModel):
    front: str = ""
    back: str = ""
    topic: str = ""
    src: list[int] = []
    front_html: str | None = None
    back_html: str | None = None
    media: dict[str, str] | None = None


class CardPatch(BaseModel):
    front: str | None = None
    back: str | None = None
    topic: str | None = None
    src: list[int] | None = None
    front_html: str | None = None
    back_html: str | None = None
    media: dict[str, str] | None = None


class CardsGenIn(BaseModel):
    count: int = 10


class QuestionIn(BaseModel):
    stem: str
    options: list[str]
    correct: int = Field(ge=0, le=3)
    explanation: str = ""
    topic: str = ""
    src: list[int] = []


class QuestionFull(BaseModel):
    id: int
    stem: str
    options: list[str]
    correct: int
    explanation: str = ""
    topic: str = ""
    src: list[int] = []
    origin: str = "ia"
    tries: int = 0
    hits: int = 0
    last_right: bool | None = None
    in_notebook: bool = False


class ExamPoolOut(BaseModel):
    questions: list[QuestionFull]
    essays: list[EssayFull]
