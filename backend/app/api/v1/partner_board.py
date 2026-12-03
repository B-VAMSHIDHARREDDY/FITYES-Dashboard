"""Deals board: partner projects and tasks mirrored from Asana (see app.services.asana_sync).

Reads JSON files only (app.db.asana_store), never the database: the synced file normally, the sample file
when the request carries `X-Sample-Data: 1`.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request

from app.api.deps import AsanaSession as DbSession
from app.api.deps import is_sample as _is_sample
from app.core.config import settings
from app.core.errors import ConflictError
from app.schemas.partner_board import BoardOut, PartnerProjectOut, SyncStatus, TaskDetail
from app.services import asana_sync, partner_board

router = APIRouter(prefix="/partner-board", tags=["partner board"])


@router.get("", response_model=BoardOut)
def get_board(
    db: DbSession,
    project: Annotated[str | None, Query(max_length=32, description="partner project gid; empty = all partners")] = None,
    area: Annotated[str | None, Query(max_length=200, description="value of Bereich/Art; `__none__` = no value")] = None,
    group_by: Annotated[str | None, Query(max_length=220, description="`partner`, `section` or `field:<name>`")] = None,
    q: Annotated[str | None, Query(max_length=100, description="task or partner name")] = None,
    status: Literal["open", "done", "all"] = "open",
    limit: Annotated[int, Query(ge=1, le=500, description="cards per column")] = 50,
):
    """Tasks grouped into columns. Without `group_by`, the grouping Asana uses for that tab is picked."""
    return partner_board.board(db, project=project, area=area, group_by=group_by, q=q, status=status, limit=limit)


@router.get("/projects", response_model=list[PartnerProjectOut])
def list_projects(db: DbSession):
    """Partner projects (portfolio order) for the partner filter, with open / total task counts."""
    return partner_board.projects(db)


@router.get("/tasks/{project_gid}/{gid}", response_model=TaskDetail)
def get_task(project_gid: str, gid: str, db: DbSession):
    return partner_board.task_detail(db, project_gid, gid)


def _status(request: Request, db) -> SyncStatus:
    st = asana_sync.state
    n_projects, n_tasks = partner_board.counts(db)
    return SyncStatus(configured=bool(settings.asana_token), sample=_is_sample(request), running=st.running,
                      last_synced_at=partner_board.last_synced_at(db), last_error=st.last_error,
                      projects=n_projects, tasks=n_tasks)


@router.get("/sync", response_model=SyncStatus)
def sync_status(request: Request, db: DbSession):
    return _status(request, db)


@router.post("/sync", response_model=SyncStatus, status_code=202)
def start_sync(request: Request, db: DbSession):
    """Start pulling the portfolio from Asana in the background; poll GET /sync for progress."""
    if _is_sample(request):
        raise ConflictError("Asana sync is off while sample data is shown", code="sample_mode")
    if not settings.asana_token:
        raise ConflictError("Set ASANA_TOKEN in backend/.env and restart the API", code="asana_not_configured")
    asana_sync.run_in_background()
    return _status(request, db)
