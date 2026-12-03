"""Overview page: KPIs of the partner pipeline (Asana mirror)."""

from fastapi import APIRouter

from app.api.deps import AsanaSession
from app.schemas.partner_overview import OverviewOut
from app.services import partner_overview

router = APIRouter(prefix="/partner-overview", tags=["partner overview"])


@router.get("", response_model=OverviewOut)
def get_overview(db: AsanaSession):
    """Where every partner stands: KPIs, partners per phase, property funnel, openings, overdue partners and
    recent activity. Reads the Asana mirror only (sample file with `X-Sample-Data: 1`)."""
    return partner_overview.overview(db)
