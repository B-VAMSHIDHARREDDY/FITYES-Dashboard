from datetime import date

import pytest

from app.db import asana_store
from scripts.sample_partner_board import PARTNERS, STATUS

API = "/api/v1/partner-overview"
SAMPLE = {"X-Sample-Data": "1"}  # reads app/sample/asana_partners_sample.json


@pytest.fixture
def body(client) -> dict:
    res = client.get(API, headers=SAMPLE)
    assert res.status_code == 200
    return res.json()


def test_requires_sign_in(client):
    client.headers.pop("Authorization", None)
    client.cookies.clear()
    assert client.get(API, headers=SAMPLE).status_code == 401


def test_kpis_are_consistent(client, body):
    k = body["kpis"]
    assert k["partners"] == len(PARTNERS)
    assert 0 < k["active_partners"] <= k["partners"]
    assert 0 < k["overdue_tasks"] < k["open_tasks"]
    assert 0 < k["waiting_on_partner"] <= k["open_tasks"]
    assert k["due_this_week"] + k["overdue_tasks"] <= k["open_tasks"]
    assert k["properties_in_pipeline"] + k["signed_leases"] <= k["properties"]
    assert k["signed_leases"] > 0 and k["properties_in_pipeline"] > 0
    assert k["partners_overdue"] >= len(body["attention"])
    # open tasks match the Deals board
    board = client.get("/api/v1/partner-board/projects", headers=SAMPLE).json()
    assert k["open_tasks"] == sum(p["open_tasks"] for p in board)


def test_every_partner_has_exactly_one_phase(body):
    phases = body["phases"]
    assert sum(p["count"] for p in phases) == body["kpis"]["partners"]
    gids = [r["gid"] for p in phases for r in p["partners"]]
    assert len(gids) == len(set(gids)) == body["kpis"]["partners"]
    assert all(p["count"] == len(p["partners"]) for p in phases)
    names = [p["value"] for p in phases]
    assert names[:6] == ["Dein Start", "Immobilie", "Finanzierung & Leasing", "Umbau", "Eröffnung", "Livebetrieb"]
    assert "Studio Daten" not in names
    by_partner = {r["partner_name"]: p["value"] for p in phases for r in p["partners"]}
    # leftover onboarding tasks don't hold back a partner who is already viewing properties
    assert by_partner["Lena Hartwig"] == "Immobilie"
    assert by_partner["Philipp Brandt"] == "Umbau"
    assert by_partner["Kevin & Dennis Albers"] == "Eröffnung"
    assert by_partner["Marco Lindqvist"] == "Immobilie"  # older template (Art, no Bereich)


def test_property_funnel_follows_asana_option_order(body):
    funnel = body["property_funnel"]
    asana_order = [name for name, _ in STATUS["Immobilie"]]
    assert [f["value"] for f in funnel][: len(asana_order)] == asana_order
    assert funnel[0]["color"] == "green"
    assert sum(f["count"] for f in funnel) == body["kpis"]["properties"]
    assert all(0 <= f["open"] <= f["count"] for f in funnel)
    kinds = {f["value"]: f["kind"] for f in funnel}
    assert kinds["Mietvertrag unterschrieben"] == "signed" and kinds["Immobilie Lost"] == "lost"
    assert sum(f["count"] for f in funnel if f["kind"] == "signed") == body["kpis"]["signed_leases"]


def test_openings_are_future_and_sorted(body):
    openings = body["openings"]
    assert len(openings) == body["kpis"]["upcoming_openings"] == 2
    days = [o["date"] for o in openings]
    assert days == sorted(days) and days[0] >= body["today"]
    assert all(o["address"] and o["partner_name"] for o in openings)


def test_attention_sorted_by_overdue(body):
    rows = body["attention"]
    assert rows and all(r["overdue"] > 0 and r["oldest_due_on"] < body["today"] for r in rows)
    assert [r["overdue"] for r in rows] == sorted((r["overdue"] for r in rows), reverse=True)


def test_activity_is_newest_first_and_points_at_tasks(client, body):
    comments = body["recent_comments"]
    assert comments and [c["created_at"] for c in comments] == sorted((c["created_at"] for c in comments), reverse=True)
    c = comments[0]
    task = client.get(f"/api/v1/partner-board/tasks/{c['project_gid']}/{c['task_gid']}", headers=SAMPLE).json()
    assert task["name"] == c["task_name"] and task["partner_name"] == c["partner_name"]
    done = body["recently_completed"]
    assert done and [d["completed_at"] for d in done] == sorted((d["completed_at"] for d in done), reverse=True)


def test_empty_mirror(client, tmp_path, monkeypatch):
    monkeypatch.setattr(asana_store, "REAL", asana_store.JsonStore(tmp_path / "missing.json", shift_dates=False))
    body = client.get(API).json()
    assert body["kpis"]["partners"] == 0 and body["kpis"]["open_tasks"] == 0
    assert body["property_funnel"] == [] and body["openings"] == [] and body["attention"] == []
    assert all(p["count"] == 0 for p in body["phases"])
    assert body["today"] == date.today().isoformat()
