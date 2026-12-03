"""Communications: the comments partners and partner managers leave on Asana tasks (read-only mirror).

A "thread" is one task with at least one comment. Threads are sorted by their newest comment, so the
conversation that moved last is on top, like an inbox. Replying happens in Asana.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.core.time import utcnow
from app.models.asana import PartnerComment, PartnerProject, PartnerTask
from app.services.partner_board import badges

LAST_TEXT_MAX = 600  # the last message is shown as a two-line excerpt; keep the payload small
RECENT_DAYS = 7


def _cutoff(days: int) -> datetime:
    """Stored timestamps are naive UTC (SQLite)."""
    return utcnow().replace(tzinfo=None) - timedelta(days=days)


_WORD = re.compile(r"\w+")


def role(author: str | None, partner_name: str, owner_name: str | None) -> str:
    """Who wrote a comment: the partner, their partner manager (project owner) or someone else.

    Names are matched by words, so "Jan Kowalski" counts as the partner of the project "Mira & Jan Kowalski"."""
    if not author:
        return "other"
    words = set(_WORD.findall(author.casefold()))
    if owner_name and words == set(_WORD.findall(owner_name.casefold())):
        return "manager"
    if words and words <= set(_WORD.findall(partner_name.casefold())):
        return "partner"
    return "other"


def _comment(c: PartnerComment, p: PartnerProject, *, max_len: int | None = None) -> dict:
    text = c.text
    if max_len and len(text) > max_len:
        text = text[:max_len].rstrip() + "…"
    return {"gid": c.gid, "author_name": c.author_name, "text": text, "created_at": c.created_at,
            "role": role(c.author_name, p.partner_name, p.owner_name)}


def threads(db: Session, *, project: str | None = None, q: str | None = None, days: int | None = None,
            limit: int = 50, offset: int = 0) -> dict:
    C = PartnerComment
    agg = (select(C.project_gid, C.task_gid, func.count().label("n"), func.max(C.created_at).label("last_at"))
           .group_by(C.project_gid, C.task_gid).subquery())
    stmt = (select(PartnerTask, PartnerProject, agg.c.n, agg.c.last_at)
            .join(agg, and_(agg.c.project_gid == PartnerTask.project_gid, agg.c.task_gid == PartnerTask.gid))
            .join(PartnerProject, PartnerProject.gid == PartnerTask.project_gid))
    if project:
        stmt = stmt.where(PartnerTask.project_gid == project)
    if days:
        stmt = stmt.where(agg.c.last_at >= _cutoff(days))
    if q and q.strip():
        like = f"%{q.strip()}%"
        in_text = exists().where(C.project_gid == PartnerTask.project_gid, C.task_gid == PartnerTask.gid,
                                 C.text.ilike(like))
        stmt = stmt.where(or_(PartnerTask.name.ilike(like), PartnerProject.partner_name.ilike(like), in_text))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(agg.c.last_at.desc(), PartnerTask.gid).limit(limit).offset(offset)).all()

    # Messages of the shown threads: last message + participants (newest first).
    by_thread: dict[tuple[str, str], list[PartnerComment]] = {}
    if rows:
        task_gids = {t.gid for t, *_ in rows}
        for c in db.scalars(select(C).where(C.task_gid.in_(task_gids)).order_by(C.created_at.desc(), C.gid)):
            by_thread.setdefault((c.project_gid, c.task_gid), []).append(c)

    items = []
    for t, p, n, _last_at in rows:
        msgs = by_thread.get((t.project_gid, t.gid), [])
        participants = list(dict.fromkeys(c.author_name for c in msgs if c.author_name))
        items.append({
            "project_gid": t.project_gid, "task_gid": t.gid, "task_name": t.name, "completed": t.completed,
            "partner_name": p.partner_name, "owner_name": p.owner_name, "badges": badges(t),
            "comment_count": n, "last_comment": _comment(msgs[0], p, max_len=LAST_TEXT_MAX), "participants": participants,
        })
    return {"total": total, "items": items, "stats": stats(db, project=project), "partners": partners(db)}


def stats(db: Session, *, project: str | None = None) -> dict:
    C = PartnerComment
    scope = [C.project_gid == project] if project else []
    recent = [*scope, C.created_at >= _cutoff(RECENT_DAYS)]
    threads_n = db.scalar(select(func.count()).select_from(
        select(C.project_gid, C.task_gid).where(*scope).group_by(C.project_gid, C.task_gid).subquery())) or 0
    return {
        "threads": threads_n,
        "comments": db.scalar(select(func.count()).select_from(C).where(*scope)) or 0,
        "comments_7d": db.scalar(select(func.count()).select_from(C).where(*recent)) or 0,
        "partners_7d": db.scalar(select(func.count(func.distinct(C.project_gid))).where(*recent)) or 0,
        "projects": db.scalar(select(func.count()).select_from(PartnerProject)) or 0,
    }


def partners(db: Session) -> list[dict]:
    """Every partner for the filter: most recent conversation first, partners without comments last."""
    C = PartnerComment
    agg = {gid: (threads_n, n, last) for gid, threads_n, n, last in db.execute(
        select(C.project_gid, func.count(func.distinct(C.task_gid)), func.count(), func.max(C.created_at))
        .group_by(C.project_gid))}
    out = []
    for p in db.scalars(select(PartnerProject).order_by(PartnerProject.position)):
        threads_n, n, last = agg.get(p.gid, (0, 0, None))
        out.append({"gid": p.gid, "partner_name": p.partner_name, "owner_name": p.owner_name,
                    "threads": threads_n, "comments": n, "last_at": last})
    return sorted(out, key=lambda x: x["last_at"] or datetime.min, reverse=True)  # stable: ties keep portfolio order


def task_comments(db: Session, project_gid: str, gid: str) -> dict:
    """One task's conversation, oldest message first.

    Comments are matched by task only: a task that sits in several partner projects stores its comments
    once (under the first project), but shows them wherever it is opened."""
    t = db.get(PartnerTask, (project_gid, gid))
    if t is None:
        raise NotFoundError(f"Task {gid} not found", code="task_not_found")
    p = t.project
    comments = db.scalars(select(PartnerComment).where(PartnerComment.task_gid == gid)
                          .order_by(PartnerComment.created_at, PartnerComment.gid)).all()
    return {
        "project_gid": t.project_gid, "task_gid": t.gid, "task_name": t.name, "completed": t.completed,
        "partner_name": p.partner_name, "owner_name": p.owner_name, "badges": badges(t),
        "permalink_url": t.permalink_url, "project_permalink_url": p.permalink_url,
        "comments": [_comment(c, p) for c in comments],
    }
