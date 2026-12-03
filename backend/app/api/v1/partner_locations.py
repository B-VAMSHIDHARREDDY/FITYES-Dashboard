"""Locations page: rent and catchment analytics by region (Asana mirror).

Reads the Asana mirror (JSON, never the database): the sample file when the request carries
`X-Sample-Data: 1`. Metric definitions live in app.services.partner_locations.
"""

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import AsanaSession
from app.schemas.partner_locations import LocationsOut, ProjectLocationOut
from app.services import partner_locations

router = APIRouter(prefix="/partner-locations", tags=["partner locations"])


@router.get("", response_model=LocationsOut)
def get_locations(
    db: AsanaSession,
    cluster: Annotated[str | None, Query(max_length=200, description="Regional-Cluster; `__none__` = not set")] = None,
    state: Annotated[str | None, Query(max_length=200, description="Bundesland; `__none__` = not set")] = None,
):
    """Partners, rent per m² and catchment by federal state, regional cluster and city, plus one point per
    property (rent per m² vs 10-minute potential) for the scatter chart."""
    return partner_locations.locations(db, cluster=cluster, state=state)


@router.get("/projects/{gid}", response_model=ProjectLocationOut, responses={404: {"description": "project_not_found"}})
def get_project_location(db: AsanaSession, gid: str):
    """One partner project: where the partner is, its properties' rent / area / catchment compared with the
    medians of its federal state, its cluster and all partners, plus every property for the scatter chart."""
    return partner_locations.project_location(db, gid)
