"""Asana webhook receiver. Public (Asana can't sign in): it is guarded by the key in the path and, for
events, by the HMAC signature Asana sends with every delivery. See app.services.asana_webhooks."""

import json
from typing import Annotated

from fastapi import APIRouter, Path, Request, Response

from app.services import asana_webhooks

router = APIRouter(prefix=asana_webhooks.ROUTE, tags=["asana"])


@router.post("/{key}/{resource_gid}", include_in_schema=False)
async def receive(
    key: Annotated[str, Path(max_length=200)],
    resource_gid: Annotated[str, Path(pattern=r"^\d{1,32}$")],
    request: Request,
) -> Response:
    if not asana_webhooks.key_ok(key):
        return Response(status_code=404)
    secret = request.headers.get("X-Hook-Secret")
    if secret:  # handshake while the webhook is being created
        asana_webhooks.save_secret(resource_gid, secret)
        return Response(status_code=200, headers={"X-Hook-Secret": secret})
    body = await request.body()
    if not asana_webhooks.valid_signature(resource_gid, body, request.headers.get("X-Hook-Signature")):
        return Response(status_code=401)
    try:
        events = json.loads(body).get("events") or []
    except (ValueError, AttributeError):
        return Response(status_code=400)
    asana_webhooks.enqueue(resource_gid, events)
    return Response(status_code=200)
