import io
import json
import random
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pypdf import PdfReader
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import ai, schemas, srs
from .media import url as media_url
from .config import settings
from .db import get_db
from .models import Attempt, Essay, EssayAttempt, Flashcard, Materia, Question, Source, User
from .security import current_user

router = APIRouter(prefix="/api")


def ai_http(e: Exception) -> HTTPException:
    """Erro de IA: devolve detalhe estruturado para a tela dizer que a falha foi do provedor."""
    kind = getattr(e, "kind", "outro")
    return HTTPException(502, {"ai": kind != "outro", "kind": kind, "provider": getattr(e, "provider_name", None) or ai.provider_name(), "message": str(e), "tried": getattr(e, "tried", None)})


# ---------- fontes ----------
def _source_out(db: Session, s: Source) -> dict:
    now = datetime.now(timezone.utc)
    total = db.scalar(select(func.count()).select_from(Flashcard).where(Flashcard.source_id == s.id)) or 0
    due = db.scalar(select(func.count()).select_from(Flashcard).where(Flashcard.source_id == s.id, Flashcard.due <= now)) or 0
    qn = db.scalar(select(func.count()).select_from(Question).where(Question.source_id == s.id)) or 0
    en = db.scalar(select(func.count()).select_from(Essay).where(Essay.source_id == s.id)) or 0
    rev = db.scalar(select(func.count()).select_from(Flashcard).where(Flashcard.source_id == s.id, Flashcard.reps > 0)) or 0
    att = db.scalar(select(func.count()).select_from(Attempt).join(Question, Attempt.question_id == Question.id).where(Question.source_id == s.id)) or 0
    nb = db.scalar(select(func.count()).select_from(Question).where(Question.source_id == s.id, Question.in_notebook == True)) or 0  # noqa: E712
    eat = db.scalar(select(func.count()).select_from(EssayAttempt).join(Essay, EssayAttempt.essay_id == Essay.id).where(Essay.source_id == s.id)) or 0
    return dict(reviewed_count=rev, attempt_count=att, notebook_count=nb, essay_attempt_count=eat, id=s.id, title=s.title, kind=s.kind, status=s.status, error=s.error,
                created_at=s.created_at, chars=len(s.text), card_count=total, due_count=due, question_count=qn, essay_count=en,
                materia_id=s.materia_id, selected=s.selected)


def _own_source(db: Session, user: User, sid: int) -> Source:
    s = db.get(Source, sid)
    if not s or s.user_id != user.id:
        raise HTTPException(404, "Fonte não encontrada.")
    return s


def _own_materia(db: Session, user: User, mid: int) -> Materia:
    m = db.get(Materia, mid)
    if not m or m.user_id != user.id:
        raise HTTPException(404, "Matéria não encontrada.")
    return m


def _materia_sources(db: Session, user: User, mid: int, ids: list[int] | None = None) -> list[Source]:
    """Fontes da matéria que entram na IA: as marcadas (ou as ids dadas), sempre na mesma ordem."""
    _own_materia(db, user, mid)
    q = select(Source).where(Source.materia_id == mid, Source.user_id == user.id)
    q = q.where(Source.selected.is_(True)) if ids is None else q.where(Source.id.in_(ids))
    rows = db.scalars(q.order_by(Source.id)).all()
    if not rows:
        raise HTTPException(400, "Marque ao menos uma fonte da matéria.")
    return list(rows)


@router.get("/sources", response_model=list[schemas.SourceOut])
def list_sources(loose: bool = False, db: Session = Depends(get_db), user: User = Depends(current_user)):
    q = select(Source).where(Source.user_id == user.id)
    if loose:
        q = q.where(Source.materia_id.is_(None))
    rows = db.scalars(q.order_by(Source.created_at.desc())).all()
    return [_source_out(db, s) for s in rows]


def _nonul(t: str) -> str:
    """O Postgres não aceita o byte NUL (0x00) em texto; alguns PDFs deixam esse caractere na extração."""
    return t.replace("\x00", "")


@router.post("/sources/text", response_model=schemas.SourceOut)
def add_text(body: schemas.TextSourceIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if body.materia_id:
        _own_materia(db, user, body.materia_id)
    s = Source(user_id=user.id, title=_nonul(body.title).strip(), kind="texto", text=_nonul(body.text).strip(), materia_id=body.materia_id)
    db.add(s)
    db.commit()
    return _source_out(db, s)


@router.post("/sources/upload", response_model=schemas.SourceOut)
async def upload(
    file: UploadFile = File(...),
    title: str = Form(""),
    materia_id: int | None = Form(None),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    if materia_id:
        _own_materia(db, user, materia_id)
    data = await file.read()
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(413, "Arquivo grande demais (máximo 25 MB).")
    name = file.filename or "arquivo"
    low = name.lower()
    if low.endswith(".pdf"):
        try:
            reader = PdfReader(io.BytesIO(data))
            text = "\n\n".join((p.extract_text() or "") for p in reader.pages)
        except Exception:
            raise HTTPException(400, "Não consegui ler esse PDF.")
        kind = "pdf"
    elif low.endswith((".txt", ".md")):
        text = data.decode("utf-8", errors="replace")
        kind = "arquivo"
    else:
        raise HTTPException(400, "Use um arquivo PDF, TXT ou MD.")
    text = _nonul(text).strip()
    if len(text) < 20:
        raise HTTPException(400, "Não achei texto nesse arquivo. PDFs só com imagem ainda não são lidos.")
    s = Source(user_id=user.id, title=_nonul(title.strip() or name.rsplit(".", 1)[0])[:255], kind=kind, text=text, materia_id=materia_id or None)
    db.add(s)
    db.commit()
    return _source_out(db, s)


@router.get("/sources/{sid}", response_model=schemas.SourceDetail)
def source_detail(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    out = _source_out(db, s)
    out["summary"] = json.loads(s.summary_json) if s.summary_json else []
    return out


@router.get("/sources/{sid}/text")
def source_text(sid: int, offset: int = 0, limit: int = 6000, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    limit = max(500, min(limit, 50000))
    offset = max(0, offset)
    return {"text": s.text[offset:offset + limit], "chars": len(s.text), "offset": offset, "truncated": len(s.text) > offset + limit}


@router.get("/sources/{sid}/organized")
def source_organized(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    return {"blocks": json.loads(s.organized_json) if s.organized_json else None}


@router.post("/sources/{sid}/organize")
def source_organize(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    try:
        blocks = ai.organize_text(s.text)
    except ai.AIError as e:
        raise ai_http(e)
    s.organized_json = json.dumps(blocks, ensure_ascii=False)
    db.commit()
    return {"blocks": blocks}


@router.delete("/sources/{sid}", status_code=204)
def delete_source(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    db.delete(_own_source(db, user, sid))
    db.commit()


@router.post("/sources/{sid}/generate", response_model=schemas.SourceDetail)
def generate(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    try:
        data = ai.generate_study_material(s.title, s.text)
    except ai.AIError as e:
        if not s.cards:  # com material anterior, ele continua valendo
            s.status, s.error = "erro", str(e)
            db.commit()
        raise ai_http(e)
    # regerar substitui o material anterior
    for c in list(s.cards):
        db.delete(c)
    s.summary_json = json.dumps(data["summary"], ensure_ascii=False)
    s.status, s.error = "pronto", ""
    for c in data["flashcards"]:
        db.add(Flashcard(user_id=user.id, source_id=s.id, topic=c["topic"], front=c["front"], back=c["back"]))
    db.commit()
    out = _source_out(db, s)
    out["summary"] = data["summary"]
    return out


# ---------- flashcards ----------
def _card_out(c: Flashcard, title: str = "") -> dict:
    return dict(id=c.id, source_id=c.source_id, materia_id=c.materia_id, src=json.loads(c.src_json or "[]"),
                source_title=title, topic=c.topic, front=c.front,
                back=c.back, due=c.due, reps=c.reps, intervals=srs.preview_intervals(c),
                origin=c.origin or "ia", interval_days=c.interval_days,
                front_html=c.front_html or "", back_html=c.back_html or "", deck=c.deck or "",
                media={k: {"id": v, "url": media_url(v)} for k, v in json.loads(c.media_json or "{}").items()})


def _card_title(db: Session, c: Flashcard) -> str:
    if c.source_id:
        s = db.get(Source, c.source_id)
        return s.title if s else ""
    m = db.get(Materia, c.materia_id) if c.materia_id else None
    return m.name if m else ("Inglês" if c.deck == "en" else "")


@router.get("/sources/{sid}/cards", response_model=list[schemas.CardOut])
def source_cards(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    rows = db.scalars(select(Flashcard).where(Flashcard.source_id == s.id).order_by(Flashcard.id)).all()
    return [_card_out(c, s.title) for c in rows]


@router.get("/cards/due", response_model=list[schemas.CardOut])
def due_cards(source_id: int | None = None, materia_id: int | None = None, deck: str = "", limit: int = 50, db: Session = Depends(get_db), user: User = Depends(current_user)):
    q = (select(Flashcard, Source.title, Materia.name, Source.materia_id)
         .outerjoin(Source, Source.id == Flashcard.source_id).outerjoin(Materia, Materia.id == Flashcard.materia_id)
         .where(Flashcard.user_id == user.id, Flashcard.due <= datetime.now(timezone.utc))
         .order_by(Flashcard.due).limit(max(1, min(limit, 200))))
    if source_id:
        q = q.where(Flashcard.source_id == source_id)
    if materia_id:
        q = q.where(Flashcard.materia_id == materia_id)
    if deck == "en":
        q = q.where(Flashcard.deck == "en")
    elif deck == "mat":  # só os cartões das matérias (sem as Palavras do Inglês)
        q = q.where(Flashcard.deck != "en")
    rows = db.execute(q).all()
    mids = {c.materia_id or sm for c, _t, _n, sm in rows if (c.materia_id or sm)}
    names = {m.id: m.name for m in db.scalars(select(Materia).where(Materia.id.in_(mids)))} if mids else {}
    out = []
    for c, t, n, sm in rows:
        d = _card_out(c, t or n or ("Inglês" if c.deck == "en" else ""))
        mid = c.materia_id or sm
        d["mat_id"] = mid
        d["mat_name"] = names.get(mid, "") if mid else ("Inglês" if c.deck == "en" else "")
        out.append(d)
    return out


@router.post("/cards/{cid}/review", response_model=schemas.CardOut)
def review(cid: int, body: schemas.ReviewIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    c = db.get(Flashcard, cid)
    if not c or c.user_id != user.id:
        raise HTTPException(404, "Cartão não encontrado.")
    from . import review_guard
    if review_guard.seen_op(db, user.id, body.op):  # o aparelho reenviou uma revisão que já tinha chegado
        return _card_out(c, _card_title(db, c))
    review_guard.rate(db, "c", c, body.rating, body.at)  # clicar de novo no mesmo cartão troca a nota, não soma dias
    db.commit()
    return _card_out(c, _card_title(db, c))


@router.get("/stats", response_model=schemas.StatsOut)
def stats(db: Session = Depends(get_db), user: User = Depends(current_user)):
    now = datetime.now(timezone.utc)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    n = lambda *w: db.scalar(select(func.count()).select_from(Flashcard).where(Flashcard.user_id == user.id, *w)) or 0
    qn = lambda *w: db.scalar(select(func.count()).select_from(Question).where(Question.user_id == user.id, *w)) or 0
    return schemas.StatsOut(
        questions_total=qn(), notebook_pending=qn(Question.in_notebook.is_(True)),
        due_now=n(Flashcard.due <= now), total_cards=n(),
        sources=db.scalar(select(func.count()).select_from(Source).where(Source.user_id == user.id)) or 0,
        reviewed_today=n(Flashcard.last_review >= start),
    )


# ---------- questões, prova e caderno de erros ----------
def _q_out(q: Question, title: str = "") -> dict:
    return dict(id=q.id, source_id=q.source_id, materia_id=q.materia_id, src=json.loads(q.src_json or "[]"), source_title=title, topic=q.topic, stem=q.stem,
                options=json.loads(q.options_json))


def _own_question(db: Session, user: User, qid: int) -> Question:
    q = db.get(Question, qid)
    if not q or q.user_id != user.id:
        raise HTTPException(404, "Questão não encontrada.")
    return q


def _register(db: Session, user: User, q: Question, chosen: int, mode: str) -> bool:
    right = chosen == q.correct
    db.add(Attempt(user_id=user.id, question_id=q.id, chosen=chosen, correct=right, mode=mode))
    if not right:
        q.in_notebook, q.mastered = True, False
        q.last_wrong_at = datetime.now(timezone.utc)
    elif mode == "caderno" and q.in_notebook:
        q.in_notebook, q.mastered = False, True
    return right


@router.post("/sources/{sid}/generate-questions", response_model=schemas.QuestionCount)
def generate_questions(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    try:
        items = ai.generate_questions(s.title, s.text)
    except ai.AIError as e:
        raise ai_http(e)
    for q in db.scalars(select(Question).where(Question.source_id == s.id)).all():
        db.delete(q)
    for it in items:
        db.add(Question(user_id=user.id, source_id=s.id, topic=it["topic"], stem=it["stem"],
                        options_json=json.dumps(it["options"], ensure_ascii=False), correct=it["correct"],
                        explanation=it["explanation"]))
    db.commit()
    return schemas.QuestionCount(count=len(items))


def _pick(db: Session, user: User, source_id: int | None, n: int, materia_id: int | None = None) -> list[dict]:
    q = (select(Question, Source.title, Materia.name)
         .outerjoin(Source, Source.id == Question.source_id).outerjoin(Materia, Materia.id == Question.materia_id)
         .where(Question.user_id == user.id))
    if source_id:
        q = q.where(Question.source_id == source_id)
    if materia_id:
        q = q.where(Question.materia_id == materia_id)
    rows = db.execute(q.where(Question.kind == "pratica")).all()
    random.shuffle(rows)
    return [_q_out(x, t or m or "") for x, t, m in rows[: max(1, min(n, 100))]]


@router.get("/questions/practice", response_model=list[schemas.QuestionOut])
def practice(source_id: int | None = None, materia_id: int | None = None, n: int = 10, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return _pick(db, user, source_id, n, materia_id)


@router.post("/questions/{qid}/answer", response_model=schemas.AnswerOut)
def answer(qid: int, body: schemas.AnswerIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    q = _own_question(db, user, qid)
    right = _register(db, user, q, body.choice, body.mode)
    db.commit()
    return schemas.AnswerOut(right=right, correct_index=q.correct, explanation=q.explanation,
                             in_notebook=q.in_notebook, mastered=q.mastered, cite=q.cite, src=json.loads(q.src_json or "[]"))


@router.get("/exams/new", response_model=list[schemas.QuestionOut])
def exam_new(source_id: int | None = None, n: int = 10, db: Session = Depends(get_db), user: User = Depends(current_user)):
    items = _pick(db, user, source_id, n)
    if not items:
        raise HTTPException(404, "Ainda não há questões. Gere as questões de uma Fonte primeiro.")
    return items


@router.post("/exams/submit", response_model=schemas.ExamResult)
def exam_submit(body: schemas.ExamIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    seen, items, topics = set(), [], {}
    for a in body.answers:
        if a.question_id in seen:
            continue
        seen.add(a.question_id)
        q = _own_question(db, user, a.question_id)
        right = a.choice == q.correct
        db.add(Attempt(user_id=user.id, question_id=q.id, chosen=a.choice, correct=right, mode="prova"))
        if q.materia_id and q.kind == "prova":
            q.kind = "feita"  # prova entregue: sai da prova atual, os erros ficam no Caderno
        if not right:
            q.in_notebook, q.mastered, q.last_wrong_at = True, False, datetime.now(timezone.utc)
        t = topics.setdefault(q.topic or "Geral", {"n": 0, "ok": 0})
        t["n"] += 1
        t["ok"] += int(right)
        items.append(schemas.ExamItem(question_id=q.id, topic=q.topic, stem=q.stem, options=json.loads(q.options_json),
                                      chosen=a.choice, correct_index=q.correct, explanation=q.explanation, right=right))
    db.commit()
    ok = sum(1 for i in items if i.right)
    return schemas.ExamResult(total=len(items), correct=ok, pct=round(100 * ok / len(items)) if items else 0,
                              by_topic=[schemas.TopicScore(topic=k, **v) for k, v in topics.items()], items=items)


@router.get("/notebook", response_model=list[schemas.NotebookItem])
def notebook(status: str = "pending", materia_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(current_user)):
    cond = Question.mastered.is_(True) if status == "done" else Question.in_notebook.is_(True)
    q0 = (select(Question, Source.title, Materia.name)
          .outerjoin(Source, Source.id == Question.source_id).outerjoin(Materia, Materia.id == Question.materia_id)
          .where(Question.user_id == user.id, cond))
    if materia_id is not None:  # só os erros de uma matéria (a questão é da matéria ou de uma fonte dela)
        q0 = q0.where((Question.materia_id == materia_id) | (Source.materia_id == materia_id))
    rows = db.execute(q0.order_by(Question.last_wrong_at.desc().nullslast(), Question.id)).all()
    out = []
    for q, stitle, mname in rows:
        title = stitle or mname or ""
        last = db.scalar(select(Attempt.chosen).where(Attempt.question_id == q.id, Attempt.correct.is_(False))
                         .order_by(Attempt.id.desc()).limit(1))
        out.append(schemas.NotebookItem(id=q.id, source_id=q.source_id, source_title=title, topic=q.topic, stem=q.stem,
                                        options=json.loads(q.options_json), correct_index=q.correct,
                                        explanation=q.explanation, last_chosen=last if last is not None else -1,
                                        mastered=q.mastered))
    return out


@router.post("/questions/{qid}/master", response_model=schemas.AnswerOut)
def master(qid: int, undo: bool = False, db: Session = Depends(get_db), user: User = Depends(current_user)):
    q = _own_question(db, user, qid)
    q.mastered, q.in_notebook = (False, True) if undo else (True, False)
    db.commit()
    return schemas.AnswerOut(right=True, correct_index=q.correct, explanation=q.explanation,
                             in_notebook=q.in_notebook, mastered=q.mastered)


@router.api_route("/health", methods=["GET", "HEAD"])  # HEAD: o despertador (UptimeRobot) bate na porta sem entrar
def health():
    return {"ok": True, "ai": settings.ai_provider}


# ---------- dissertativas ----------
def _essay_out(db: Session, e: Essay, title: str = "") -> dict:
    n = db.scalar(select(func.count()).select_from(EssayAttempt).where(EssayAttempt.essay_id == e.id)) or 0
    best = db.scalar(select(func.max(EssayAttempt.score)).where(EssayAttempt.essay_id == e.id)) if n else None
    sj = json.loads(e.src_json or "{}")
    return dict(id=e.id, source_id=e.source_id, materia_id=e.materia_id, src=sj.get("all", []) if isinstance(sj, dict) else [],
                source_title=title, topic=e.topic, prompt=e.prompt, points=e.points, attempts=n, best=best)


def _own_essay(db: Session, user: User, eid: int) -> Essay:
    e = db.get(Essay, eid)
    if not e or e.user_id != user.id:
        raise HTTPException(404, "Dissertativa não encontrada.")
    return e


@router.post("/sources/{sid}/generate-essays", response_model=schemas.QuestionCount)
def generate_essays(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    try:
        items = ai.generate_essays(s.title, s.text)
    except ai.AIError as e:
        raise ai_http(e)
    for e in db.scalars(select(Essay).where(Essay.source_id == s.id)).all():
        db.delete(e)
    for it in items:
        db.add(Essay(user_id=user.id, source_id=s.id, topic=it["topic"], prompt=it["prompt"],
                     model_answer=it["model"], criteria_json=json.dumps(it["criteria"], ensure_ascii=False)))
    db.commit()
    return schemas.QuestionCount(count=len(items))


@router.get("/essays", response_model=list[schemas.EssayOut])
def list_essays(source_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(current_user)):
    q = (select(Essay, Source.title, Materia.name).outerjoin(Source, Source.id == Essay.source_id)
         .outerjoin(Materia, Materia.id == Essay.materia_id).where(Essay.user_id == user.id))
    if source_id:
        q = q.where(Essay.source_id == source_id)
    return [_essay_out(db, e, t or m or "") for e, t, m in db.execute(q.order_by(Essay.id)).all()]


@router.post("/essays/{eid}/grade", response_model=schemas.EssayResult)
def grade_essay(eid: int, body: schemas.EssayGradeIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    e = _own_essay(db, user, eid)
    if e.materia_id:
        srcs = _materia_sources(db, user, e.materia_id, json.loads(e.src_json or "{}").get("used") or None)
        source_text = ai.build_context([(s.title, s.text) for s in srcs])[0]
    else:
        source_text = db.get(Source, e.source_id).text
    try:
        res = ai.grade_essay({"prompt": e.prompt, "points": e.points, "model": e.model_answer,
                              "criteria": json.loads(e.criteria_json)}, body.answer.strip(), source_text)
    except ai.AIError as ex:
        raise ai_http(ex)
    at = EssayAttempt(user_id=user.id, essay_id=e.id, answer=body.answer.strip(), score=res["score"],
                      result_json=json.dumps(res, ensure_ascii=False))
    db.add(at)
    db.commit()
    return _result_out(e, at, res)


def _result_out(e: Essay, at: EssayAttempt, res: dict) -> dict:
    crit_src = (json.loads(e.src_json or "{}") or {}).get("crit", [])
    crit = [dict(c, src=crit_src[i] if i < len(crit_src) else []) for i, c in enumerate(res["criteria"])]
    return dict(attempt_id=at.id, score=res["score"], points=e.points, headline=res["headline"], comment=res["comment"],
                criteria=crit, outside=res["outside"], model_answer=e.model_answer,
                can_flashcard=bool(res.get("flashcard")) and at.card_id is None, card_id=at.card_id)


@router.post("/essay-attempts/{aid}/flashcard", response_model=schemas.CardOut)
def essay_flashcard(aid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    at = db.get(EssayAttempt, aid)
    if not at or at.user_id != user.id:
        raise HTTPException(404, "Tentativa não encontrada.")
    res = json.loads(at.result_json)
    fc = res.get("flashcard")
    if not fc:
        raise HTTPException(400, "Esta correção não tem ponto faltando para virar flashcard.")
    if at.card_id:
        raise HTTPException(409, "O flashcard desta correção já foi criado.")
    e = db.get(Essay, at.essay_id)
    c = Flashcard(user_id=user.id, source_id=e.source_id, materia_id=e.materia_id, origin="redacao", topic=e.topic, front=fc["front"], back=fc["back"])
    db.add(c)
    db.flush()
    at.card_id = c.id
    db.commit()
    return _card_out(c, _card_title(db, c))


# ---------- tutor ----------
@router.post("/sources/{sid}/tutor", response_model=schemas.TutorOut)
def tutor(sid: int, body: schemas.TutorIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = _own_source(db, user, sid)
    try:
        return ai.tutor_answer(body.question.strip(), s.text)
    except ai.AIError as e:
        raise ai_http(e)


# ---------- pesquisar um tema ----------
@router.post("/research", response_model=list[schemas.ResearchItem])
def research(body: schemas.ResearchIn, user: User = Depends(current_user)):
    try:
        return ai.research_topic(body.topic)
    except ai.AIError as e:
        raise ai_http(e)


@router.post("/research/save", response_model=schemas.SourceOut)
def research_save(body: schemas.ResearchSaveIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    parts = [f"## {it.title.strip()}\n[Da web · origem: {it.url.strip()}]\n{ai.strip_md(it.text)}" for it in body.items]
    text = "\n\n".join(parts)
    if body.materia_id:
        _own_materia(db, user, body.materia_id)
    s = Source(user_id=user.id, title="Pesquisa: " + body.topic.strip()[:230], kind="pesquisa", text=text, materia_id=body.materia_id)
    db.add(s)
    db.commit()
    return _source_out(db, s)
