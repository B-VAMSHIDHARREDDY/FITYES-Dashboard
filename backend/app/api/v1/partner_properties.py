"""Properties page: properties FITYES is acquiring for partners (Asana mirror).

Reads the Asana JSON mirror only (app.db.asana_store): the synced file normally, the sample file when the
request carries `X-Sample-Data: 1`. How property tasks are recognised: see app.services.partner_properties.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.api.deps import AsanaSession
from app.schemas.partner_properties import PropertiesOut
from app.services import partner_properties

router = APIRouter(prefix="/partner-properties", tags=["partner properties"])


@router.get("", response_model=PropertiesOut)
def list_properties(
    db: AsanaSession,
    project: Annotated[str | None, Query(max_length=32, description="partner project gid; empty = all partners")] = None,
    status: Annotated[str | None, Query(max_length=200, description="a `Status - Immobilie` value; `__none__` = no status")] = None,
    q: Annotated[str | None, Query(max_length=100, description="address, city, postal code or partner")] = None,
    state: Annotated[Literal["active", "lost", "all"], Query(description="ignored when `status` is set")] = "active",
    sort: Literal["recent", "rent", "area", "price_per_sqm", "potential", "status"] = "recent",
):
    """Properties being rented for partners, with status chips (Asana order) and key figures."""
    return partner_properties.properties(db, project=project or None, status=status or None, q=q, state=state,
                                         sort=sort)
