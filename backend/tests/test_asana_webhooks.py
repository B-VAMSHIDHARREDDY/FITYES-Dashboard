import hashlib
import hmac
import json

import httpx
import pytest

from app.core.config import settings
from app.db import asana_store
from app.services import asana_webhooks
from app.services.asana_sync import AsanaClient, sync
from tests.test_partner_board import FakeAsana

KEY = "test-key-0123456789"
URL = "/api/v1/asana/webhook"


@pytest.fixture
def real_store(tmp_path, monkeypatch) -> asana_store.JsonStore:
    store = asana_store.JsonStore(tmp_path / "asana_partners.json", shift_dates=False)
    monkeypatch.setattr(asana_store, "REAL", store)
    monkeypatch.setattr(settings, "asana_webhook_key", KEY)
    monkeypatch.setattr(settings, "asana_webhook_url", "https://dash.example.com")
    monkeypatch.setattr(settings, "asana_portfolio_gid", "P1")
    return store


def _sign(secret: str, body: bytes) -> str:
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


# ------------------------------------------------------------------ receiver
def test_handshake_stores_secret_and_events_need_its_signature(anon_client, real_store, monkeypatch):
    queued = []
    monkeypatch.setattr(asana_webhooks, "enqueue", lambda gid, events: queued.append((gid, events)))

    assert anon_client.post(f"{URL}/wrong-key/123", headers={"X-Hook-Secret": "s"}).status_code == 404
    res = anon_client.post(f"{URL}/{KEY}/123", headers={"X-Hook-Secret": "s3cret"})
    assert res.status_code == 200 and res.headers["X-Hook-Secret"] == "s3cret"
    assert json.loads(asana_webhooks.secrets_path().read_text()) == {"123": "s3cret"}

    body = json.dumps({"events": [{"action": "changed", "resource": {"gid": "T1", "resource_type": "task"}}]}).encode()
    assert anon_client.post(f"{URL}/{KEY}/123", content=body).status_code == 401  # unsigned
    assert anon_client.post(f"{URL}/{KEY}/123", content=body,
                            headers={"X-Hook-Signature": _sign("other", body)}).status_code == 401
    assert anon_client.post(f"{URL}/{KEY}/999", content=body,  # no secret for this resource
                            headers={"X-Hook-Signature": _sign("s3cret", body)}).status_code == 401
    assert queued == []
    res = anon_client.post(f"{URL}/{KEY}/123", content=body, headers={"X-Hook-Signature": _sign("s3cret", body)})
    assert res.status_code == 200
    assert queued == [("123", [{"action": "changed", "resource": {"gid": "T1", "resource_type": "task"}}])]


def test_receiver_is_off_without_a_key(anon_client, real_store, monkeypatch):
    monkeypatch.setattr(settings, "asana_webhook_key", "")
    assert anon_client.post(f"{URL}/x/123", headers={"X-Hook-Secret": "s"}).status_code == 404


# ------------------------------------------------------------------ applying events
class LiveAsana(FakeAsana):
    """FakeAsana after some edits in Asana: project A got a new owner and a task T2, project C joined the
    portfolio (task T7 with comment S7), and T1 got comment S9."""

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/api/1.0")
        if path == "/projects/A":
            self.calls.append(path)
            return httpx.Response(200, json={"data": {"gid": "A", "name": "01.10.2026 - Alex Probe",
                                                      "owner": {"name": "Neue Betreuerin"}}})
        if path == "/projects/A/tasks":
            res = super().__call__(request)
            data = res.json()["data"] + [{"gid": "T2", "name": "Mietvertrag", "completed": False,
                                          "modified_at": "2026-11-29T08:00:00.000Z"}]
            return httpx.Response(200, json={"data": data})
        if path == "/projects/C":
            self.calls.append(path)
            return httpx.Response(200, json={"data": {"gid": "C", "name": "03.11.2026 - Cem Neu"}})
        if path == "/projects/C/custom_field_settings":
            self.calls.append(path)
            return httpx.Response(200, json={"data": []})
        if path == "/projects/C/tasks":
            self.calls.append(path)
            return httpx.Response(200, json={"data": [{"gid": "T7", "name": "Kickoff"}]})
        if path == "/tasks/T7/stories":
            self.calls.append(path)
            return httpx.Response(200, json={"data": [
                {"gid": "S7", "resource_subtype": "comment_added", "text": "Willkommen",
                 "created_at": "2026-11-29T09:00:00.000Z", "created_by": {"name": "Betreuer"}}]})
        if path == "/stories/S9":
            self.calls.append(path)
            return httpx.Response(200, json={"data": {
                "gid": "S9", "resource_subtype": "comment_added", "text": "Neu hier",
                "created_at": "2026-11-29T10:00:00.000Z", "created_by": {"name": "Alex Probe"}}})
        return super().__call__(request)


def _event(action, gid, rtype, parent=None, subtype=None):
    res = {"gid": gid, "resource_type": rtype, **({"resource_subtype": subtype} if subtype else {})}
    return {"action": action, "resource": res, "parent": parent}


def test_events_update_the_mirror(real_store, monkeypatch):
    monkeypatch.setattr(settings, "asana_webhook_url", "")  # don't create/delete webhooks in this test
    sync(token="t", portfolio_gid="P1", transport=httpx.MockTransport(FakeAsana()))
    fake = LiveAsana()
    client = AsanaClient("t", transport=httpx.MockTransport(fake))
    task = {"gid": "T1", "resource_type": "task"}
    portfolio = {"gid": "P1", "resource_type": "portfolio"}
    batch = [
        ("A", [_event("changed", "T1", "task"),
               _event("added", "T2", "task", {"gid": "A", "resource_type": "project"}),
               _event("added", "S9", "story", task, "comment_added"),
               _event("added", "S8", "story", task, "assigned"),  # system story: ignored
               _event("deleted", "S1", "story", task, "comment_added")]),
        ("P1", [_event("removed", "B", "project", portfolio), _event("added", "C", "project", portfolio)]),
        ("B", [_event("changed", "T1", "task")]),  # B left the portfolio: its events are ignored
    ]
    result = asana_webhooks.process(batch, client=client, store=real_store)

    assert (result.refreshed, result.added, result.removed) == (["A"], ["C"], ["B"])
    assert "/projects/B" not in fake.calls and "/stories/S8" not in fake.calls
    assert fake.calls.count("/projects/A/tasks") == 1  # five events in A, one refresh

    data = json.loads(real_store.path.read_text(encoding="utf-8"))
    assert data["comments_synced"] is True
    t = data["tables"]
    assert [(p["gid"], p["position"], p["owner_name"]) for p in t["partner_projects"]] == [
        ("A", 0, "Neue Betreuerin"), ("C", 1, None)]  # appended after the last remaining project
    assert sorted((x["project_gid"], x["gid"]) for x in t["partner_tasks"]) == [("A", "T1"), ("A", "T2"), ("C", "T7")]
    assert sorted((c["gid"], c["project_gid"], c["task_gid"]) for c in t["partner_comments"]) == [
        ("S2", "A", "T1"), ("S7", "C", "T7"), ("S9", "A", "T1")]


def test_events_without_a_first_pull_are_ignored(real_store):
    fake = LiveAsana()
    client = AsanaClient("t", transport=httpx.MockTransport(fake))
    result = asana_webhooks.process([("A", [_event("changed", "T1", "task")])], client=client, store=real_store)
    assert result is not None and not result.refreshed and not real_store.path.exists()


# ------------------------------------------------------------------ registering webhooks
class HookAsana(FakeAsana):
    """Webhook endpoints: A already has a working webhook, Z (no longer in the portfolio) has one of ours,
    and a webhook of another app on A must stay untouched."""

    def __init__(self) -> None:
        super().__init__()
        ours = "https://dash.example.com/api/v1/asana/webhook/" + KEY + "/"
        self.hooks = [
            {"gid": "W1", "resource": {"gid": "A"}, "target": ours + "A", "active": True},
            {"gid": "W2", "resource": {"gid": "Z"}, "target": ours + "Z", "active": True},
            {"gid": "W3", "resource": {"gid": "A"}, "target": "https://other.app/hook", "active": True},
        ]
        self.created: list[dict] = []
        self.deleted: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/api/1.0")
        if path == "/portfolios/P1":
            return httpx.Response(200, json={"data": {"workspace": {"gid": "WS"}}})
        if path == "/webhooks" and request.method == "GET":
            assert request.url.params["workspace"] == "WS"
            return httpx.Response(200, json={"data": self.hooks})
        if path == "/webhooks" and request.method == "POST":
            self.created.append(json.loads(request.content)["data"])
            return httpx.Response(201, json={"data": {"gid": "new"}})
        if path.startswith("/webhooks/") and request.method == "DELETE":
            self.deleted.append(path.rsplit("/", 1)[1])
            return httpx.Response(200, json={"data": {}})
        return super().__call__(request)


def test_register_all_adds_missing_and_removes_stale(real_store):
    fake = HookAsana()
    r = asana_webhooks.register_all(AsanaClient("t", transport=httpx.MockTransport(fake)), "P1")
    assert (r.created, r.kept, r.deleted) == (["P1", "B"], ["A"], ["W2"])
    assert fake.created[0] == {"resource": "P1", "target": "https://dash.example.com/api/v1/asana/webhook/"
                               f"{KEY}/P1", "filters": asana_webhooks.PORTFOLIO_FILTERS}
    assert "filters" not in fake.created[1]
    assert fake.deleted == ["W2"]  # never W3 (not ours)
