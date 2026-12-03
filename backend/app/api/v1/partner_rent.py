"""Rent page: what the partners' studios cost and what the pipeline would add (Asana mirror).

Reads the Asana mirror (the sample file when the request carries `X-Sample-Data: 1`). Definitions of every
figure live in app.services.partner_rent.
"""

from fastapi import APIRouter

from app.api.deps import AsanaSession
from app.schemas.partner_rent import RentOut
from app.services import partner_rent

router = APIRouter(prefix="/partner-rent", tags=["partner rent"])


@router.get("", response_model=RentOut)
def get_rent(db: AsanaSession):
    """Signed leases with cold rent, service charges, warm rent, first-year cost and market comparison, plus
    the expected rent of the pipeline (one leading candidate per partner still searching)."""
    return partner_rent.rent(db)
