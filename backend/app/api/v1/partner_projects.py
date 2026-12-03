"""Partner projects list + detail (Properties page and project detail page), from the Asana mirror.

Reads the Asana JSON mirror only (sample file with `X-Sample-Data: 1`). Rules: app.services.partner_projects.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.api.deps import AsanaSession
from app.schemas.partner_projects import ProjectDetailOut, ProjectsOut
from app.services import partner_projects

router = APIRouter(prefix="/partner-projects", tags=["partner projects"])


@router.get("", response_model=ProjectsOut)
def list_projects(
    db: AsanaSession,
    q: Annotated[str | None, Query(max_length=100, description="partner, project name, city, state, cluster or manager")] = None,
    phase: Annotated[str | None, Query(max_length=200, description="a Bereich value; `__none__` = no phase")] = None,
    sort: Literal["recent", "name", "start", "overdue"] = "recent",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = partner_projects.DEFAULT_PAGE_SIZE,
):
    """Every partner project as a card: phase, task counts, property status, comments, opening date."""
    return partner_projects.projects(db, q=q, phase=phase or None, sort=sort, page=page, page_size=page_size)


@router.get("/{gid}", response_model=ProjectDetailOut)
def get_project(db: AsanaSession, gid: str):
    """One project's header data: the card, every portfolio column and its KPI numbers."""
    return partner_projects.project_detail(db, gid)
