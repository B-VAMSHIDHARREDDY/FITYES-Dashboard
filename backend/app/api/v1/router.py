from fastapi import APIRouter, Depends

from app.api.v1 import (
    analytics,
    asana_webhook,
    auth,
    clients,
    deals,
    partner_board,
    partner_comms,
    partner_locations,
    partner_overview,
    partner_projects,
    partner_properties,
    partner_rent,
    properties,
)
from app.core.security import get_current_user

api_router = APIRouter()

# Public: sign-in, the health probe and the Asana webhook receiver.
api_router.include_router(auth.router)
api_router.include_router(analytics.public_router)
api_router.include_router(asana_webhook.router)  # Asana posts here; checks its own key + signature

# Everything else needs a signed-in user.
protected = APIRouter(dependencies=[Depends(get_current_user)])
protected.include_router(analytics.router)
protected.include_router(properties.router)
protected.include_router(deals.router)
protected.include_router(clients.router)
protected.include_router(partner_board.router)
protected.include_router(partner_overview.router)
protected.include_router(partner_properties.router)
protected.include_router(partner_projects.router)
protected.include_router(partner_locations.router)
protected.include_router(partner_rent.router)
protected.include_router(partner_comms.router)
api_router.include_router(protected)
