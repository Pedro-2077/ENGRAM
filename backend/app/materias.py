"""Matérias: pasta de Fontes + ferramentas (Tutor, resumo/cartões, questões, dissertativa, prova)
que usam só as fontes marcadas, com citação da fonte."""
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from . import ai, review_guard, rich, schemas
from . import media as media_mod
from .config import settings
from .db import get_db
from .models import Attempt, Essay, Exam, EssayAttempt, Flashcard, Materia, PesquisaMsg, Question, Source, TutorMsg, User
from .routes import (_card_out, _essay_out, _materia_sources, _own_materia, _own_source, _q_out, _source_out, ai_http)
from .security import current_user

router = APIRouter(prefix="/api")


def _gen(m: Materia) -> dict:
    try:
        d = json.loads(m.gen_json or "{}")
        return d if isinstance(d, dict) else {}
    except ValueError:
        return {}


def _set_gen(m: Materia, key: str, value) -> None:
    d = _gen(m)
    d[key] = value
    m.gen_json = json.dumps(d, ensure_ascii=False)


def _count(db: Session, model, *where) -> int:
    return db.scalar(select(func.count()).select_from(model).where(*where)) or 0


def _materia_out(db: Session, m: Materia) -> dict:
    now = datetime.now(timezone.utc)
    cards = _count(db, Flashcard, Flashcard.materia_id == m.id)
    own = select(Source.id).where(Source.materia_id == m.id)
    return dict(id=m.id, name=m.name, description=m.description, color=m.color, cover=m.cover, created_at=m.created_at,
                source_count=_count(db, Source, Source.materia_id == m.id),
                card_count=cards + _count(db, Flashcard, Flashcard.source_id.in_(own)),
                due_count=_count(db, Flashcard, Flashcard.materia_id == m.id, Flashcard.due <= now)
                + _count(db, Flashcard, Flashcard.source_id.in_(own), Flashcard.due <= now),
                question_count=_count(db, Question, Question.materia_id == m.id, Question.kind == "pratica")
                + _count(db, Question, Question.source_id.in_(own)))


def _lose(db: Session, m: Materia) -> dict:
    return dict(sources=_count(db, Source, Source.materia_id == m.id), summary=bool(m.summary_json),
                cards=_count(db, Flashcard, Flashcard.materia_id == m.id),
                questions=_count(db, Question, Question.materia_id == m.id),
                essays=_count(db, Essay, Essay.materia_id == m.id),
                tutor_msgs=_count(db, TutorMsg, TutorMsg.materia_id == m.id, TutorMsg.role == "me"))


# ---------- CRUD ----------
@router.get("/materias", response_model=list[schemas.MateriaOut])
def list_materias(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.scalars(select(Materia).where(Materia.user_id == user.id).order_by(Materia.created_at)).all()
    return [_materia_out(db, m) for m in rows]


@router.post("/materias", response_model=schemas.MateriaOut)
def create_materia(body: schemas.MateriaIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Dê um nome para a matéria.")
    _check_dup(db, user, name)
    m = Materia(user_id=user.id, name=name, description=body.description.strip(), color=body.color, cover=body.cover)
    db.add(m)
    db.commit()
    return _materia_out(db, m)


def _check_dup(db: Session, user: User, name: str, skip: int | None = None) -> None:
    q = select(Materia.id).where(Materia.user_id == user.id, func.lower(Materia.name) == name.lower())
    if skip:
        q = q.where(Materia.id != skip)
    if db.scalar(q):
        raise HTTPException(409, "Você já tem uma matéria com esse nome.")


@router.get("/materias/{mid}", response_model=schemas.MateriaDetail)
def materia_detail(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    srcs = db.scalars(select(Source).where(Source.materia_id == m.id).order_by(Source.id)).all()
    g = _gen(m)
    return dict(_materia_out(db, m), sources=[_source_out(db, s) for s in srcs], budget=settings.max_source_chars,
                gen={k: v for k, v in g.items() if isinstance(v, list)}, lose=_lose(db, m))


@router.patch("/materias/{mid}", response_model=schemas.MateriaOut)
def edit_materia(mid: int, body: schemas.MateriaPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    if body.name is not None:
        name = body.name.strip()
        if not name:
            raise HTTPException(400, "Dê um nome para a matéria.")
        _check_dup(db, user, name, skip=m.id)
        m.name = name
    if body.description is not None:
        m.description = body.description.strip()
    if body.color is not None:
        m.color = body.color
    if body.cover is not None:
        m.cover = body.cover
    db.commit()
    return _materia_out(db, m)


def _wipe_materia_items(db: Session, m: Materia, user: User) -> None:
    qids = db.scalars(select(Question.id).where(Question.materia_id == m.id)).all()
    if qids:
        db.execute(delete(Attempt).where(Attempt.question_id.in_(qids)))
    eids = db.scalars(select(Essay.id).where(Essay.materia_id == m.id)).all()
    if eids:
        db.execute(delete(EssayAttempt).where(EssayAttempt.essay_id.in_(eids)))
    for model in (Flashcard, Question, Essay, TutorMsg):
        db.execute(delete(model).where(model.materia_id == m.id))


@router.delete("/materias/{mid}", status_code=204)
def delete_materia(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    _wipe_materia_items(db, m, user)
    db.execute(update(Source).where(Source.materia_id == m.id).values(materia_id=None, selected=True))
    db.delete(m)
    db.commit()


# ---------- fontes: mover e marcar ----------
@router.post("/sources/move", response_model=schemas.MateriaOut | None)
def move_sources(body: schemas.MoveIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    srcs = [_own_source(db, user, i) for i in dict.fromkeys(body.source_ids)]
    dest: Materia | None = None
    if not body.to_loose:
        if body.materia_id:
            dest = _own_materia(db, user, body.materia_id)
        elif body.new_name and body.new_name.strip():
            _check_dup(db, user, body.new_name.strip())
            dest = Materia(user_id=user.id, name=body.new_name.strip())
            db.add(dest)
            db.flush()
        else:
            raise HTTPException(400, "Escolha para qual matéria mover.")
    for s in srcs:
        s.materia_id = dest.id if dest else None
        s.selected = True
    db.commit()
    return _materia_out(db, dest) if dest else None


@router.post("/materias/{mid}/selection", response_model=schemas.MateriaDetail)
def set_selection(mid: int, body: schemas.SelectionIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    chosen = set(body.selected_ids)
    for s in db.scalars(select(Source).where(Source.materia_id == m.id)).all():
        s.selected = s.id in chosen
    db.commit()
    return materia_detail(mid, db, user)


# ---------- tutor ----------
def _tutor_out(t: TutorMsg) -> dict:
    return dict(id=t.id, role=t.role, text=t.text, cites=json.loads(t.cites_json or "[]"), found=t.found,
                used=json.loads(t.used_json or "[]"), created_at=t.created_at)


@router.get("/materias/{mid}/tutor", response_model=list[schemas.TutorMsgOut])
def tutor_history(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    rows = db.scalars(select(TutorMsg).where(TutorMsg.materia_id == mid).order_by(TutorMsg.id)).all()
    return [_tutor_out(t) for t in rows]


@router.post("/materias/{mid}/tutor", response_model=schemas.TutorMsgOut)
def tutor_ask(mid: int, body: schemas.MateriaTutorIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    srcs = _materia_sources(db, user, mid)
    hist = [(t.role, t.text) for t in db.scalars(select(TutorMsg).where(TutorMsg.materia_id == mid).order_by(TutorMsg.id.desc()).limit(6)).all()][::-1]
    question = body.question.strip()
    try:
        r = ai.materia_tutor(question, [(s.title, s.text) for s in srcs], hist)
    except ai.AIError as e:
        raise ai_http(e)
    used = [s.id for s in srcs]
    db.add(TutorMsg(user_id=user.id, materia_id=mid, role="me", text=question, used_json=json.dumps(used)))
    cites = [{"source_id": srcs[c["n"] - 1].id, "n": c["n"], "quote": c["quote"]} for c in r["cites"]]
    t = TutorMsg(user_id=user.id, materia_id=mid, role="ia", text=r["answer"], cites_json=json.dumps(cites, ensure_ascii=False),
                 found=r["found"], used_json=json.dumps(used))
    db.add(t)
    db.commit()
    return _tutor_out(t)


@router.delete("/materias/{mid}/tutor", status_code=204)
def tutor_clear(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    db.execute(delete(TutorMsg).where(TutorMsg.materia_id == mid))
    db.commit()


# ---------- pesquisa livre (internet) ----------
def _pesq_out(t: PesquisaMsg) -> dict:
    meta = json.loads(t.meta_json or "{}")
    return dict(id=t.id, role=t.role, text=t.text, sites=json.loads(t.sites_json or "[]"), web=t.web,
                used=meta or None, created_at=t.created_at)


def _pesq_rows(db: Session, mid: int) -> list[PesquisaMsg]:
    return list(db.scalars(select(PesquisaMsg).where(PesquisaMsg.materia_id == mid).order_by(PesquisaMsg.id)).all())


@router.get("/materias/{mid}/pesquisa", response_model=list[schemas.PesquisaMsgOut])
def pesquisa_history(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    return [_pesq_out(t) for t in _pesq_rows(db, mid)]


@router.post("/materias/{mid}/pesquisa", response_model=schemas.PesquisaMsgOut)
def pesquisa_ask(mid: int, body: schemas.PesquisaIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    hist = [(t.role, t.text) for t in _pesq_rows(db, mid)][-6:]
    question = body.question.strip()
    try:
        r = ai.free_search(question, hist)
    except ai.AIError as e:
        raise ai_http(e)
    db.add(PesquisaMsg(user_id=user.id, materia_id=mid, role="me", text=question))
    meta = {"provider": r["provider"], "name": ai.NAMES.get(r["provider"], ""), "model": r["model"], "switched": r["switched"], "failed": r["failed"]}
    t = PesquisaMsg(user_id=user.id, materia_id=mid, role="ia", text=r["answer"], sites_json=json.dumps(r["sites"], ensure_ascii=False),
                    web=r["web"], meta_json=json.dumps(meta, ensure_ascii=False))
    db.add(t)
    db.commit()
    return _pesq_out(t)


@router.delete("/materias/{mid}/pesquisa", status_code=204)
def pesquisa_clear(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    db.execute(delete(PesquisaMsg).where(PesquisaMsg.materia_id == mid))
    db.commit()


def _pesq_block(q: str, a: PesquisaMsg) -> str:
    lines = ["Pergunta: " + q, "", "Resposta:", a.text]
    sites = json.loads(a.sites_json or "[]")
    if sites:
        lines += ["", "Sites:"] + [f"{i + 1}. {s['title']} ({s['url']})" for i, s in enumerate(sites)]
    if not a.web:
        lines += ["", "[Sem pesquisa na web · sem origem: confira antes de estudar]"]
    return "\n".join(lines)


def _pesq_source(db: Session, user: User, mid: int, title: str, text: str, selected: bool) -> Source:
    s = Source(user_id=user.id, title=title.strip()[:250], kind="pesquisa", text=text, materia_id=mid, selected=selected)
    db.add(s)
    db.commit()
    return s


@router.post("/materias/{mid}/pesquisa/save", response_model=schemas.SourceOut)
def pesquisa_save(mid: int, body: schemas.PesquisaSaveIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    rows = _pesq_rows(db, mid)
    blocks, q = [], ""
    for t in rows:
        if t.role == "me":
            q = t.text
        elif body.message_id is None or t.id == body.message_id:
            blocks.append(_pesq_block(q, t))
    if not blocks:
        raise HTTPException(404, "Não há resposta para salvar.")
    s = _pesq_source(db, user, mid, body.title, "\n\n---\n\n".join(blocks), body.selected)
    return _source_out(db, s)


@router.post("/materias/{mid}/pesquisa/cards", response_model=schemas.PesquisaCardsOut)
def pesquisa_cards(mid: int, body: schemas.PesquisaCardsIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    rows = _pesq_rows(db, mid)
    q, block, title = "", "", ""
    for t in rows:
        if t.role == "me":
            q = t.text
        elif t.id == body.message_id:
            block, title = _pesq_block(q, t), q
    if not block:
        raise HTTPException(404, "Resposta não encontrada.")
    try:
        cards = ai.generate_cards(title, block)
    except ai.AIError as e:
        raise ai_http(e)
    s = _pesq_source(db, user, mid, "Pesquisa livre: " + title[:200], block, False)
    for c in cards:
        db.add(Flashcard(user_id=user.id, source_id=s.id, materia_id=mid, origin="pesquisa", topic=c["topic"], front=c["front"], back=c["back"]))
    db.commit()
    return {"source": _source_out(db, s), "count": len(cards)}


# ---------- resumo e cartões da matéria ----------
def _ids(srcs: list[Source], nums: list[int]) -> list[int]:
    return [srcs[n - 1].id for n in nums if 1 <= n <= len(srcs)]


@router.get("/materias/{mid}/study", response_model=schemas.StudyOut)
def study_get(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    now = datetime.now(timezone.utc)
    data = json.loads(m.summary_json) if m.summary_json else {}
    return dict(overview=data.get("overview", ""), topics=data.get("topics", []), generated=bool(m.summary_json),
                card_count=_count(db, Flashcard, Flashcard.materia_id == mid),
                due_count=_count(db, Flashcard, Flashcard.materia_id == mid, Flashcard.due <= now),
                reviewed_count=_count(db, Flashcard, Flashcard.materia_id == mid, Flashcard.reps > 0),
                sources=_gen(m).get("study", []))


@router.post("/materias/{mid}/study/generate", response_model=schemas.StudyOut)
def study_generate(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Gera só o resumo. Os cartões (da IA ou feitos à mão) nunca são mexidos aqui."""
    srcs = _materia_sources(db, user, mid)
    m = _own_materia(db, user, mid)
    try:
        data = ai.materia_summary([(s.title, s.text) for s in srcs])
    except ai.AIError as e:
        raise ai_http(e)
    topics = [dict(t, src=_ids(srcs, t["src"])) for t in data["topics"]]
    m.summary_json = json.dumps({"overview": data["overview"], "topics": topics}, ensure_ascii=False)
    _set_gen(m, "study", [s.id for s in srcs])
    db.commit()
    return study_get(mid, db, user)


def _card_clean(v: str | None, limit: int) -> str:
    return (v or "").strip()[:limit]


def _valid_src(db: Session, user: User, mid: int, ids: list[int]) -> list[int]:
    if not ids:
        return []
    rows = db.scalars(select(Source.id).where(Source.user_id == user.id, Source.materia_id == mid, Source.id.in_(ids))).all()
    return [i for i in ids if i in set(rows)]


@router.get("/materias/{mid}/cards", response_model=list[schemas.CardOut])
def materia_cards(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    rows = db.scalars(select(Flashcard).where(Flashcard.materia_id == mid).order_by(Flashcard.id)).all()
    return [_card_out(c, m.name) for c in rows]


def _side(text: str | None, html: str | None) -> tuple[str, str]:
    """(texto puro, html). Com html, o texto puro sai dele; sem html, vale o texto."""
    if html is not None:
        h, p = rich.clean(html)
        return p[:4000], h
    return _card_clean(text, 4000), ""


def _has(text: str, media: dict, side: str) -> bool:
    return bool(text) or bool(media.get("img_" + side)) or bool(media.get("aud_" + side))


@router.post("/materias/{mid}/cards", response_model=schemas.CardOut)
def card_create(mid: int, body: schemas.CardIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    front, fh = _side(body.front, body.front_html)
    back, bh = _side(body.back, body.back_html)
    md = media_mod.check(db, user, body.media or {})
    if not _has(front, md, "f") or not _has(back, md, "b"):
        raise HTTPException(422, "Preencha a frente e o verso do cartão.")
    c = Flashcard(user_id=user.id, materia_id=mid, source_id=None, origin="manual", topic=_card_clean(body.topic, 255),
                  front=front, back=back, front_html=fh, back_html=bh, media_json=json.dumps(md),
                  src_json=json.dumps(_valid_src(db, user, mid, body.src)))
    db.add(c)
    db.commit()
    db.refresh(c)
    return _card_out(c, m.name)


def _own_card(db: Session, user: User, cid: int) -> Flashcard:
    c = db.get(Flashcard, cid)
    if not c or c.user_id != user.id:
        raise HTTPException(404, "Cartão não encontrado.")
    return c


@router.patch("/cards/{cid}", response_model=schemas.CardOut)
def card_edit(cid: int, body: schemas.CardPatch, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Edita o texto; o progresso de revisão (data, intervalo, acertos) continua igual."""
    c = _own_card(db, user, cid)
    review_guard.edited(c, request)
    if body.front is not None or body.front_html is not None:
        c.front, c.front_html = _side(body.front, body.front_html)
    if body.back is not None or body.back_html is not None:
        c.back, c.back_html = _side(body.back, body.back_html)
    old = set(json.loads(c.media_json or "{}").values())
    md = json.loads(c.media_json or "{}")
    if body.media is not None:
        md = media_mod.check(db, user, body.media)
        c.media_json = json.dumps(md)
    if not _has(c.front, md, "f") or not _has(c.back, md, "b"):
        raise HTTPException(422, "Preencha a frente e o verso do cartão.")
    if body.topic is not None:
        c.topic = _card_clean(body.topic, 255)
    if body.src is not None and c.materia_id:
        c.src_json = json.dumps(_valid_src(db, user, c.materia_id, body.src))
    db.commit()
    db.refresh(c)
    media_mod.drop_unused(db, old - set(md.values()))
    from .routes import _card_title
    return _card_out(c, _card_title(db, c))


@router.delete("/cards/{cid}")
def card_delete(cid: int, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    c = _own_card(db, user, cid)
    review_guard.edited(c, request)
    old = set(json.loads(c.media_json or "{}").values())
    db.delete(c)
    db.commit()
    media_mod.drop_unused(db, old)
    return {"ok": True}


class _IdsIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=2000)


@router.post("/cards/delete-many")
def cards_delete_many(body: _IdsIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Apaga vários cartões (ou palavras do Inglês) de uma vez. Só os da própria pessoa; os outros são ignorados."""
    ids = set(body.ids)
    cs = db.query(Flashcard).filter(Flashcard.user_id == user.id, Flashcard.id.in_(ids)).all()
    old: set = set()
    for c in cs:
        old |= set(json.loads(c.media_json or "{}").values())
        db.delete(c)
    db.commit()
    media_mod.drop_unused(db, old)
    return {"ok": True, "deleted": [c.id for c in cs]}


@router.post("/materias/{mid}/cards/generate", response_model=list[schemas.CardOut])
def cards_generate(mid: int, body: schemas.CardsGenIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Cria N cartões novos das fontes marcadas (1 chamada de IA). Não mexe nos que já existem."""
    count = body.count if 0 <= body.count <= 40 else 10
    srcs = _materia_sources(db, user, mid)
    m = _own_materia(db, user, mid)
    try:
        items = ai.materia_cards([(s.title, s.text) for s in srcs], count)
    except ai.AIError as e:
        raise ai_http(e)
    rows = [Flashcard(user_id=user.id, materia_id=mid, source_id=None, origin="ia", topic=c["topic"], front=c["front"], back=c["back"],
                      src_json=json.dumps(_ids(srcs, c["src"]))) for c in items]
    db.add_all(rows)
    db.commit()
    for r in rows:
        db.refresh(r)
    return [_card_out(r, m.name) for r in rows]


# ---------- questões da matéria ----------
def _make_questions(db: Session, user: User, m: Materia, srcs: list[Source], level: str, count: int, kind: str) -> list[Question]:
    """kind "pratica" só acrescenta (nunca apaga as que existem). A prova troca a anterior."""
    try:
        items = ai.materia_questions([(s.title, s.text) for s in srcs], level, count)
    except ai.AIError as e:
        raise ai_http(e)
    # as questões que você errou (Caderno de erros) ficam guardadas como "antiga"; o resto é trocado
    old = db.scalars(select(Question).where(Question.materia_id == m.id, Question.kind == kind)).all() if kind != "pratica" else []
    drop = []
    for q in old:
        if q.in_notebook:
            q.kind = "antiga"
        else:
            drop.append(q.id)
    if drop:
        db.execute(delete(Attempt).where(Attempt.question_id.in_(drop)))
        db.execute(delete(Question).where(Question.id.in_(drop)))
    rows = []
    for it in items:
        q = Question(user_id=user.id, materia_id=m.id, source_id=None, kind=kind, topic=it["topic"], stem=it["stem"],
                     options_json=json.dumps(it["options"], ensure_ascii=False), correct=it["correct"],
                     explanation=it["explanation"], cite=it["cite"], src_json=json.dumps(_ids(srcs, it["src"])), origin="ia")
        db.add(q)
        rows.append(q)
    db.flush()
    return rows


@router.get("/materias/{mid}/questions", response_model=schemas.MateriaQuestionsOut)
def materia_questions(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    rows = db.scalars(select(Question).where(Question.materia_id == mid, Question.kind == "pratica").order_by(Question.id)).all()
    return dict(questions=[_q_out(q, m.name) for q in rows], sources=_gen(m).get("questions", []))


def _q_full(db: Session, q: Question) -> dict:
    atts = db.scalars(select(Attempt).where(Attempt.question_id == q.id).order_by(Attempt.id)).all()
    return dict(id=q.id, stem=q.stem, options=json.loads(q.options_json), correct=q.correct, explanation=q.explanation, topic=q.topic,
                src=json.loads(q.src_json or "[]"), origin=q.origin or "ia", tries=len(atts), hits=sum(1 for a in atts if a.correct),
                last_right=(atts[-1].correct if atts else None), in_notebook=q.in_notebook)


@router.get("/materias/{mid}/questions/all", response_model=list[schemas.QuestionFull])
def materia_questions_all(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    rows = db.scalars(select(Question).where(Question.materia_id == mid, Question.kind == "pratica").order_by(Question.id)).all()
    return [_q_full(db, q) for q in rows]


def _q_clean(body: schemas.QuestionIn) -> tuple[str, list[str]]:
    stem = body.stem.strip()[:4000]
    opts = [o.strip()[:1000] for o in body.options]
    if not stem:
        raise HTTPException(422, "O enunciado não pode ficar vazio.")
    if len(opts) != 4 or not all(opts):
        raise HTTPException(422, "Preencha as 4 alternativas.")
    if len(set(opts)) != 4:
        raise HTTPException(422, "As alternativas precisam ser diferentes entre si.")
    return stem, opts


@router.post("/materias/{mid}/questions", response_model=schemas.QuestionFull)
def question_create(mid: int, body: schemas.QuestionIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    stem, opts = _q_clean(body)
    q = Question(user_id=user.id, materia_id=mid, source_id=None, kind="pratica", origin="manual", topic=body.topic.strip()[:255], stem=stem,
                 options_json=json.dumps(opts, ensure_ascii=False), correct=body.correct, explanation=body.explanation.strip()[:4000], cite="",
                 src_json=json.dumps(_valid_src(db, user, mid, body.src)))
    db.add(q)
    db.commit()
    db.refresh(q)
    return _q_full(db, q)


@router.patch("/questions/{qid}", response_model=schemas.QuestionFull)
def question_edit(qid: int, body: schemas.QuestionIn, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Edita o texto; o histórico de respostas e o Caderno de erros continuam."""
    from .routes import _own_question
    q = _own_question(db, user, qid)
    review_guard.edited(q, request)
    stem, opts = _q_clean(body)
    q.stem, q.options_json, q.correct = stem, json.dumps(opts, ensure_ascii=False), body.correct
    q.explanation, q.topic = body.explanation.strip()[:4000], body.topic.strip()[:255]
    if q.materia_id:
        q.src_json = json.dumps(_valid_src(db, user, q.materia_id, body.src))
    db.commit()
    db.refresh(q)
    return _q_full(db, q)


@router.delete("/questions/{qid}")
def question_delete(qid: int, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    from .routes import _own_question
    q = _own_question(db, user, qid)
    review_guard.edited(q, request)
    db.execute(delete(Attempt).where(Attempt.question_id == qid))
    db.delete(q)
    db.commit()
    return {"ok": True}


@router.post("/materias/{mid}/questions/generate", response_model=schemas.MateriaQuestionsOut)
def materia_questions_generate(mid: int, body: schemas.GenQuestionsIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    srcs = _materia_sources(db, user, mid)
    m = _own_materia(db, user, mid)
    _make_questions(db, user, m, srcs, body.level, body.count, "pratica")
    _set_gen(m, "questions", [s.id for s in srcs])
    db.commit()
    return materia_questions(mid, db, user)


# ---------- dissertativa da matéria ----------
def _make_essay(db: Session, user: User, m: Materia, srcs: list[Source], kind: str, avoid: str = "") -> Essay:
    try:
        it = ai.materia_essay([(s.title, s.text) for s in srcs], avoid)
    except ai.AIError as e:
        raise ai_http(e)
    e = Essay(user_id=user.id, materia_id=m.id, source_id=None, kind=kind, points=10.0, topic=it["topic"], prompt=it["prompt"],
              model_answer=it["model"], criteria_json=json.dumps(it["criteria"], ensure_ascii=False),
              src_json=json.dumps({"all": _ids(srcs, it["src"]), "crit": [_ids(srcs, c) for c in it["crit_src"]],
                                   "used": [s.id for s in srcs]}))
    db.add(e)
    db.flush()
    return e


@router.get("/materias/{mid}/essay", response_model=schemas.EssayOut | None)
def materia_essay_get(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _own_materia(db, user, mid)
    e = db.scalar(select(Essay).where(Essay.materia_id == mid, Essay.kind == "pratica").order_by(Essay.id.desc()).limit(1))
    return _essay_out(db, e, m.name) if e else None


def _e_full(db: Session, e: Essay) -> dict:
    n = db.scalar(select(func.count()).select_from(EssayAttempt).where(EssayAttempt.essay_id == e.id)) or 0
    best = db.scalar(select(func.max(EssayAttempt.score)).where(EssayAttempt.essay_id == e.id)) if n else None
    sj = json.loads(e.src_json or "{}")
    return dict(id=e.id, prompt=e.prompt, criteria=json.loads(e.criteria_json or "[]"), model_answer=e.model_answer, points=e.points,
                topic=e.topic, src=sj.get("all", []) if isinstance(sj, dict) else [], origin=e.origin or "ia", attempts=n, best=best)


@router.get("/materias/{mid}/essays/all", response_model=list[schemas.EssayFull])
def materia_essays_all(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    rows = db.scalars(select(Essay).where(Essay.materia_id == mid, Essay.kind == "pratica").order_by(Essay.id)).all()
    return [_e_full(db, e) for e in rows]


def _e_clean(body: schemas.EssayIn) -> tuple[str, list[str], float]:
    prompt = body.prompt.strip()
    crit = [c.strip()[:500] for c in body.criteria if c.strip()]
    if not prompt:
        raise HTTPException(422, "A pergunta não pode ficar vazia.")
    if not crit:
        raise HTTPException(422, "Escreva ao menos um ponto que a resposta deve ter.")
    return prompt, crit, round(min(max(body.points, 0.5), 10.0) * 2) / 2


def _e_src(db: Session, user: User, mid: int, ids: list[int]) -> str:
    ok = _valid_src(db, user, mid, ids)
    return json.dumps({"all": ok, "crit": [], "used": ok} if ok else {"all": [], "crit": []})


@router.post("/materias/{mid}/essays", response_model=schemas.EssayFull)
def essay_create(mid: int, body: schemas.EssayIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    prompt, crit, pts = _e_clean(body)
    e = Essay(user_id=user.id, materia_id=mid, source_id=None, kind="pratica", origin="manual", points=pts, topic=body.topic.strip()[:255],
              prompt=prompt, model_answer=body.model_answer.strip(), criteria_json=json.dumps(crit, ensure_ascii=False),
              src_json=_e_src(db, user, mid, body.src))
    db.add(e)
    db.commit()
    db.refresh(e)
    return _e_full(db, e)


@router.patch("/essays/{eid}", response_model=schemas.EssayFull)
def essay_edit(eid: int, body: schemas.EssayIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Edita a pergunta; as respostas e notas antigas continuam como foram."""
    from .routes import _own_essay
    e = _own_essay(db, user, eid)
    prompt, crit, pts = _e_clean(body)
    e.prompt, e.points, e.topic, e.model_answer = prompt, pts, body.topic.strip()[:255], body.model_answer.strip()
    e.criteria_json = json.dumps(crit, ensure_ascii=False)
    if e.materia_id:
        e.src_json = _e_src(db, user, e.materia_id, body.src)
    db.commit()
    db.refresh(e)
    return _e_full(db, e)


@router.delete("/essays/{eid}")
def essay_delete(eid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Apaga a pergunta e as respostas dela. Os cartões criados a partir delas ficam."""
    from .routes import _own_essay
    e = _own_essay(db, user, eid)
    db.execute(delete(EssayAttempt).where(EssayAttempt.essay_id == eid))
    db.delete(e)
    db.commit()
    return {"ok": True}


@router.post("/materias/{mid}/essays/generate", response_model=list[schemas.EssayFull])
def materia_essays_generate(mid: int, body: schemas.EssaysGenIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Só acrescenta perguntas novas; as que já existem e o histórico ficam."""
    srcs = _materia_sources(db, user, mid)
    m = _own_materia(db, user, mid)
    prev = db.scalars(select(Essay).where(Essay.materia_id == mid, Essay.kind == "pratica")).all()
    try:
        items = ai.materia_essays([(s.title, s.text) for s in srcs], body.count, [e.prompt for e in prev])
    except ai.AIError as ex:
        raise ai_http(ex)
    for it in items:
        db.add(Essay(user_id=user.id, materia_id=mid, source_id=None, kind="pratica", origin="ia", points=2.0, topic=it["topic"],
                     prompt=it["prompt"], model_answer=it["model"], criteria_json=json.dumps(it["criteria"], ensure_ascii=False),
                     src_json=json.dumps({"all": _ids(srcs, it["src"]), "crit": [_ids(srcs, c) for c in it["crit_src"]],
                                          "used": [s.id for s in srcs]})))
    _set_gen(m, "essay", [s.id for s in srcs])
    db.commit()
    return materia_essays_all(mid, db, user)


# ---------- prova da matéria (montada com Questões e Dissertativas que já existem) ----------
def _in_marked(src: list[int], marked: set[int]) -> bool:
    """Pergunta sem fonte indicada (feita à mão) entra sempre; as outras, se alguma fonte dela está marcada."""
    return not src or bool(set(src) & marked)


def _marked_ids(db: Session, user: User, mid: int) -> set[int]:
    return set(db.scalars(select(Source.id).where(Source.materia_id == mid, Source.user_id == user.id, Source.selected.is_(True))).all())


@router.get("/materias/{mid}/exam/pool", response_model=schemas.ExamPoolOut)
def exam_pool(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Tudo o que pode entrar na prova: perguntas das fontes marcadas. Não usa IA."""
    _own_materia(db, user, mid)
    marked = _marked_ids(db, user, mid)
    qs = db.scalars(select(Question).where(Question.materia_id == mid, Question.kind == "pratica").order_by(Question.id)).all()
    es = db.scalars(select(Essay).where(Essay.materia_id == mid, Essay.kind == "pratica").order_by(Essay.id)).all()
    return dict(questions=[_q_full(db, q) for q in qs if _in_marked(json.loads(q.src_json or "[]"), marked)],
                essays=[f for f in (_e_full(db, e) for e in es) if _in_marked(f["src"], marked)])


@router.post("/materias/{mid}/exam/fill", response_model=schemas.ExamFillOut)
def exam_fill(mid: int, body: schemas.ExamFillIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Cria só o que falta para a prova (perguntas novas, salvas em Questões e Dissertativas). Pode vir parcial."""
    srcs = _materia_sources(db, user, mid)
    m = _own_materia(db, user, mid)
    pool = exam_pool(mid, db, user)
    need_q, need_d = max(0, body.nq - len(pool["questions"])), max(0, body.nd - len(pool["essays"]))
    if not need_q and not need_d:
        return schemas.ExamFillOut()
    ctx = [(s.title, s.text) for s in srcs]
    out = schemas.ExamFillOut()
    first: ai.AIError | None = None
    if need_q:
        try:
            for it in ai.materia_questions(ctx, "misto", need_q)[:need_q]:
                db.add(Question(user_id=user.id, materia_id=mid, source_id=None, kind="pratica", topic=it["topic"], stem=it["stem"],
                                options_json=json.dumps(it["options"], ensure_ascii=False), correct=it["correct"], explanation=it["explanation"],
                                cite=it["cite"], src_json=json.dumps(_ids(srcs, it["src"])), origin="ia"))
                out.q_made += 1
        except ai.AIError as ex:
            first = first or ex
            out.errors.append(str(ex))
    if need_d:
        try:
            prev = db.scalars(select(Essay).where(Essay.materia_id == mid, Essay.kind == "pratica")).all()
            for it in ai.materia_essays(ctx, need_d, [e.prompt for e in prev])[:need_d]:
                db.add(Essay(user_id=user.id, materia_id=mid, source_id=None, kind="pratica", origin="ia", points=2.0, topic=it["topic"],
                             prompt=it["prompt"], model_answer=it["model"], criteria_json=json.dumps(it["criteria"], ensure_ascii=False),
                             src_json=json.dumps({"all": _ids(srcs, it["src"]), "crit": [_ids(srcs, c) for c in it["crit_src"]],
                                                  "used": [s.id for s in srcs]})))
                out.d_made += 1
        except ai.AIError as ex:
            first = first or ex
            out.errors.append(str(ex))
    if first and not out.q_made and not out.d_made:
        raise ai_http(first)  # nada foi criado: o erro diz qual provedor falhou
    db.commit()
    return out


def _snap_q(q: Question) -> dict:
    return dict(t="q", id=q.id, text=q.stem, options=json.loads(q.options_json), correct=q.correct, explanation=q.explanation,
                topic=q.topic, points=1.0)


def _snap_e(e: Essay) -> dict:
    return dict(t="e", id=e.id, text=e.prompt, options=[], topic=e.topic, points=e.points)


def _run_out(ex: Exam) -> dict:
    return dict(id=ex.id, minutes=ex.minutes, items=[dict(t=i["t"], id=i["id"], topic=i.get("topic", ""), text=i["text"],
                                                          options=i.get("options", []), points=i["points"]) for i in json.loads(ex.items_json)])


def _own_exam(db: Session, user: User, eid: int) -> Exam:
    ex = db.get(Exam, eid)
    if not ex or ex.user_id != user.id:
        raise HTTPException(404, "Prova não encontrada.")
    return ex


def _fmt_row(ex: Exam) -> dict:
    items = json.loads(ex.items_json)
    res = json.loads(ex.result_json or "{}")
    return dict(id=ex.id, finished_at=ex.finished_at or ex.created_at, nq=sum(1 for i in items if i["t"] == "q"),
                nd=sum(1 for i in items if i["t"] == "e"), used_seconds=ex.used_seconds, grade=ex.grade, pending=res.get("pending", 0))


@router.get("/materias/{mid}/exams", response_model=schemas.ExamListOut)
def exams_list(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _own_materia(db, user, mid)
    rows = db.scalars(select(Exam).where(Exam.materia_id == mid).order_by(Exam.id.desc())).all()
    op = next((x for x in rows if x.status == "open"), None)
    return dict(open=_run_out(op) if op else None, history=[_fmt_row(x) for x in rows if x.status == "done"])


@router.post("/materias/{mid}/exams", response_model=schemas.ExamRunOut)
def exam_create(mid: int, body: schemas.ExamCreateIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Começa a prova com as perguntas escolhidas, na ordem dada. Só existe uma prova em andamento por matéria."""
    _own_materia(db, user, mid)
    items, seen = [], set()
    for r in body.items:
        if (r.t, r.id) in seen:
            continue
        seen.add((r.t, r.id))
        if r.t == "q":
            q = db.get(Question, r.id)
            if q and q.user_id == user.id and q.materia_id == mid:
                items.append(_snap_q(q))
        else:
            e = db.get(Essay, r.id)
            if e and e.user_id == user.id and e.materia_id == mid:
                items.append(_snap_e(e))
    if not items:
        raise HTTPException(422, "A prova precisa de ao menos uma pergunta.")
    db.execute(delete(Exam).where(Exam.materia_id == mid, Exam.user_id == user.id, Exam.status == "open"))
    ex = Exam(user_id=user.id, materia_id=mid, minutes=body.minutes, items_json=json.dumps(items, ensure_ascii=False))
    db.add(ex)
    db.commit()
    db.refresh(ex)
    return _run_out(ex)


def _score_exam(ex: Exam, res: dict) -> None:
    """Soma os pontos das perguntas já corrigidas e converte para 10."""
    got = [x for x in res["items"] if x["got"] is not None]
    total = sum(x["points"] for x in got)
    earned = sum(x["got"] for x in got)
    res.update(earned=round(earned, 2), total=round(total, 2), pending=len(res["items"]) - len(got))
    ex.grade = round(10 * earned / total, 1) if total > 0 else None
    ex.result_json = json.dumps(res, ensure_ascii=False)


@router.post("/exams/{eid}/finish", response_model=schemas.ExamDetailOut)
def exam_finish(eid: int, body: schemas.ExamFinishIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    ex = _own_exam(db, user, eid)
    if ex.status == "done":
        raise HTTPException(409, "Esta prova já foi entregue.")
    esc = {int(e.get("id", 0)): e.get("score") for e in body.essays if isinstance(e, dict)}
    res_items = []
    for it in json.loads(ex.items_json):
        if it["t"] == "q":
            chosen = body.answers.get(it["id"], -1)
            right = chosen == it["correct"]
            q = db.get(Question, it["id"])
            if q and q.user_id == user.id:  # a pergunta pode ter sido apagada depois de montar a prova
                db.add(Attempt(user_id=user.id, question_id=q.id, chosen=chosen, correct=right, mode="prova"))
                if not right:
                    q.in_notebook, q.mastered, q.last_wrong_at = True, False, datetime.now(timezone.utc)
            res_items.append(dict(t="q", id=it["id"], chosen=chosen, got=1.0 if right else 0.0, points=1.0))
        else:
            sc = esc.get(it["id"])
            got = None if sc is None else round(min(max(float(sc), 0.0), it["points"]), 2)
            res_items.append(dict(t="e", id=it["id"], got=got, points=it["points"]))
    res = dict(items=res_items)
    ex.status, ex.finished_at, ex.used_seconds = "done", datetime.now(timezone.utc), min(body.used_seconds, ex.minutes * 60)
    _score_exam(ex, res)
    db.commit()
    return exam_detail(eid, db, user)


@router.patch("/exams/{eid}/essay", response_model=schemas.ExamDetailOut)
def exam_essay_score(eid: int, body: schemas.ExamEssayScoreIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Guarda a nota de uma dissertativa corrigida depois da entrega e refaz a nota final."""
    ex = _own_exam(db, user, eid)
    res = json.loads(ex.result_json or "{}")
    hit = next((x for x in res.get("items", []) if x["t"] == "e" and x["id"] == body.essay_id), None)
    if not hit:
        raise HTTPException(404, "Essa dissertativa não faz parte desta prova.")
    hit["got"] = round(min(body.score, hit["points"]), 2)
    _score_exam(ex, res)
    db.commit()
    return exam_detail(eid, db, user)


@router.get("/exams/{eid}", response_model=schemas.ExamDetailOut)
def exam_detail(eid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    ex = _own_exam(db, user, eid)
    snap = {(i["t"], i["id"]): i for i in json.loads(ex.items_json)}
    res = json.loads(ex.result_json or "{}")
    items = []
    for r in res.get("items", []):
        s = snap.get((r["t"], r["id"]), {})
        items.append(dict(t=r["t"], id=r["id"], text=s.get("text", ""), topic=s.get("topic", ""), points=r["points"], got=r["got"],
                          options=s.get("options", []), chosen=r.get("chosen"), correct_index=s.get("correct"), explanation=s.get("explanation", "")))
    return dict(id=ex.id, minutes=ex.minutes, finished_at=ex.finished_at or ex.created_at, used_seconds=ex.used_seconds, grade=ex.grade,
                earned=res.get("earned", 0), total=res.get("total", 0), pending=res.get("pending", 0), items=items)


@router.post("/exams/{eid}/redo", response_model=schemas.ExamRunOut)
def exam_redo(eid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Nova tentativa com as mesmas perguntas (as que ainda existem, com o texto de hoje)."""
    old = _own_exam(db, user, eid)
    refs = [schemas.ExamItemRef(t=i["t"], id=i["id"]) for i in json.loads(old.items_json)]
    snap = {(i["t"], i["id"]): i for i in json.loads(old.items_json)}
    try:
        return exam_create(old.materia_id, schemas.ExamCreateIn(minutes=old.minutes, items=refs), db, user)
    except HTTPException:
        # todas as perguntas foram apagadas: refaz com a cópia guardada da prova
        db.execute(delete(Exam).where(Exam.materia_id == old.materia_id, Exam.user_id == user.id, Exam.status == "open"))
        ex = Exam(user_id=user.id, materia_id=old.materia_id, minutes=old.minutes, items_json=json.dumps(list(snap.values()), ensure_ascii=False))
        db.add(ex)
        db.commit()
        db.refresh(ex)
        return _run_out(ex)


@router.delete("/exams/{eid}", status_code=204)
def exam_delete(eid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Apaga a prova (em andamento ou do histórico). As perguntas e o histórico delas ficam."""
    ex = _own_exam(db, user, eid)
    db.delete(ex)
    db.commit()
