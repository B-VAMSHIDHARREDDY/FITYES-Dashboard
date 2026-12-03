"""Communications page: comments on partner tasks (Asana mirror, read-only; replies happen in Asana)."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import AsanaSession as DbSession
from app.schemas.partner_comms import ThreadDetail, ThreadList
from app.services import partner_comms

router = APIRouter(prefix="/partner-comms", tags=["partner communications"])


@router.get("", response_model=ThreadList)
def list_threads(
    db: DbSession,
    project: Annotated[str | None, Query(max_length=32, description="partner project gid; empty = all partners")] = None,
    q: Annotated[str | None, Query(max_length=100, description="task name, partner name or comment text")] = None,
    days: Annotated[int | None, Query(ge=1, le=3650, description="only threads with a comment in the last N days")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    """Conversations (one per task with comments), newest activity first."""
    return partner_comms.threads(db, project=project, q=q, days=days, limit=limit, offset=offset)


@router.get("/tasks/{project_gid}/{gid}", response_model=ThreadDetail)
def get_task_comments(project_gid: str, gid: str, db: DbSession):
    """All comments of one task, oldest first (empty list when nobody has commented)."""
    return partner_comms.task_comments(db, project_gid, gid)
