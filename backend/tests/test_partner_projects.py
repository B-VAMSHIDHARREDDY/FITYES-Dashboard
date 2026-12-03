from collections import Counter

import pytest

from app.db import asana_store

API = "/api/v1/partner-projects"
SAMPLE = {"X-Sample-Data": "1"}  # reads app/sample/asana_partners_sample.json


def _all(client, **params) -> dict:
    res = client.get(API, params={"page_size": 100, **params}, headers=SAMPLE)
    assert res.status_code == 200, res.text
    return res.json()


@pytest.fixture
def body(client) -> dict:
    return _all(client)


@pytest.fixture
def overview(client) -> dict:
    return client.get("/api/v1/partner-overview", headers=SAMPLE).json()


def test_requires_sign_in(client):
    client.headers.pop("Authorization", None)
    client.cookies.clear()
    assert client.get(API, headers=SAMPLE).status_code == 401


def test_counts_match_overview_and_properties(client, body, overview):
    items = body["items"]
    k = overview["kpis"]
    assert body["total"] == len(items) == k["partners"] == 10
    assert sum(i["open_tasks"] for i in items) == k["open_tasks"]
    assert sum(i["overdue"] for i in items) == k["overdue_tasks"]
    assert sum(i["waiting_on_partner"] for i in items) == k["waiting_on_partner"]
    assert sum(i["properties"] for i in items) == k["properties"] == 44
    assert sum(i["signed"] for i in items) == k["signed_leases"]
    assert sum(i["comments"] for i in items) == 152
    # phases are the Overview's
    ov_phase = {r["gid"]: p["value"] for p in overview["phases"] for r in p["partners"]}
    assert {i["gid"]: i["phase"] or "__none__" for i in items} == ov_phase
    assert sum(p["count"] for p in body["phases"]) == 10
    # per-project property counts match the Properties page
    props = client.get("/api/v1/partner-properties", params={"state": "all"}, headers=SAMPLE).json()
    per = Counter(i["project_gid"] for i in props["items"])
    assert {i["gid"]: i["properties"] for i in items} == {i["gid"]: per[i["gid"]] for i in items}


def test_card_fields(body):
    lena = next(i for i in body["items"] if i["partner_name"] == "Lena Hartwig")
    assert lena["city"] == "Leipzig" and lena["federal_state"] == "Sachsen" and lena["cluster"] == "Nord-Ost"
    assert lena["owner_name"] == "Sina Albrecht" and lena["phase"] == "Immobilie" and lena["phase_color"]
    assert lena["started_on"] == "2026-08-01" and lena["last_activity_at"]
    with_props = [i for i in body["items"] if i["properties"]]
    assert with_props and all(i["property_status"] and i["property_stage"] for i in with_props)
    assert all(i["property_status"] is None for i in body["items"] if not i["properties"])
    # a partner with a signed lease shows that lease, not an older lost property
    signed = [i for i in body["items"] if i["signed"]]
    assert signed and all(i["property_stage"] == "signed" for i in signed)
    assert any(i["opening_on"] for i in body["items"])


def test_pagination(client, body):
    first = client.get(API, params={"page_size": 4, "sort": "name"}, headers=SAMPLE).json()
    third = client.get(API, params={"page_size": 4, "page": 3, "sort": "name"}, headers=SAMPLE).json()
    assert first["total"] == third["total"] == 10 and first["page_size"] == 4
    assert len(first["items"]) == 4 and len(third["items"]) == 2 and third["page"] == 3
    names = [i["partner_name"] for i in _all(client, sort="name")["items"]]
    assert [i["partner_name"] for i in first["items"]] == names[:4]
    assert [i["partner_name"] for i in third["items"]] == names[8:]
    beyond = client.get(API, params={"page": 9}, headers=SAMPLE).json()
    assert beyond["items"] == [] and beyond["total"] == 10
    assert client.get(API, params={"page": 0}, headers=SAMPLE).status_code == 422
    assert client.get(API, params={"page_size": 101}, headers=SAMPLE).status_code == 422


def test_filters_and_sort(client, body):
    hit = _all(client, q="leipzig")
    assert [i["partner_name"] for i in hit["items"]] == ["Lena Hartwig"]
    assert sum(p["count"] for p in hit["phases"]) == 1
    assert _all(client, q="  LENA   hartwig ")["total"] == 1
    assert _all(client, q="nobody-here")["total"] == 0

    ph = _all(client, phase="Immobilie")
    assert ph["total"] == next(p["count"] for p in body["phases"] if p["value"] == "Immobilie") > 0
    assert all(i["phase"] == "Immobilie" for i in ph["items"])
    assert ph["phases"] == body["phases"]  # chip counts ignore the phase filter

    names = [i["partner_name"] for i in _all(client, sort="name")["items"]]
    assert names == sorted(names, key=str.casefold)
    starts = [i["started_on"] for i in _all(client, sort="start")["items"]]
    assert starts == sorted(starts, reverse=True)
    overdue = [i["overdue"] for i in _all(client, sort="overdue")["items"]]
    assert overdue == sorted(overdue, reverse=True)
    recent = [i["last_activity_at"] for i in body["items"]]
    assert recent == sorted(recent, reverse=True)
    assert client.get(API, params={"sort": "nope"}, headers=SAMPLE).status_code == 422


def test_detail(client, body):
    card = body["items"][0]
    res = client.get(f"{API}/{card['gid']}", headers=SAMPLE)
    assert res.status_code == 200
    d = res.json()
    for key in ("gid", "partner_name", "phase", "open_tasks", "overdue", "properties", "comments", "opening_on"):
        assert d[key] == card[key]
    assert d["kpis"] == {"open_tasks": card["open_tasks"], "overdue": card["overdue"],
                         "waiting_on_partner": card["waiting_on_partner"], "properties": card["properties"],
                         "signed": card["signed"], "comments": card["comments"]}
    assert d["fields"]["Bundesland"] == card["federal_state"] and "Regional-Cluster" in d["fields"]


def test_detail_unknown_project(client):
    res = client.get(f"{API}/does-not-exist", headers=SAMPLE)
    assert res.status_code == 404
    assert res.json()["code"] == "project_not_found"


def test_empty_mirror(client, tmp_path, monkeypatch):
    monkeypatch.setattr(asana_store, "REAL", asana_store.JsonStore(tmp_path / "missing.json", shift_dates=False))
    body = client.get(API).json()
    assert body["total"] == 0 and body["items"] == [] and body["phases"] == []
    assert client.get(f"{API}/x").status_code == 404
