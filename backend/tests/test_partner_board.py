import json
from datetime import date

import httpx
import pytest

from app.db import asana_store
from app.models.asana import PartnerProject, PartnerTask
from app.services import asana_sync
from app.services.asana_sync import split_project_name
from scripts.sample_partner_board import STATUS

API = "/api/v1/partner-board"
SAMPLE = {"X-Sample-Data": "1"}  # the board reads app/sample/asana_partners_sample.json


@pytest.fixture
def sample(client):
    client.headers.update(SAMPLE)
    return client


@pytest.fixture
def real_store(tmp_path, monkeypatch) -> asana_store.JsonStore:
    store = asana_store.JsonStore(tmp_path / "asana_partners.json", shift_dates=False)
    monkeypatch.setattr(asana_store, "REAL", store)
    return store


def test_board_defaults_to_area_columns(sample):
    body = sample.get(API).json()
    assert body["group_by"] == "field:Bereich"
    assert body["total"] > 0
    assert [a["value"] for a in body["areas"]][:2] == ["Dein Start", "Immobilie"]
    labels = [g["label"] for g in body["groups"]]
    assert labels.index("Immobilie") < labels.index("Umbau")  # Asana option order, not alphabetical
    assert all(not t["completed"] for g in body["groups"] for t in g["tasks"])


def test_area_tab_groups_by_its_status_field_in_asana_order(sample):
    body = sample.get(API, params={"area": "Immobilie"}).json()
    assert body["group_by"] == "field:Status - Immobilie"
    keys = [g["key"] for g in body["groups"] if g["key"] != "__none__"]
    asana_order = [name for name, _ in STATUS["Immobilie"]]
    assert keys[: len(asana_order)] == asana_order
    first = next(g for g in body["groups"] if g["key"] == "Vorbereitung & Suche")
    assert first["color"] == "green" and first["total"] == len(first["tasks"])


def test_old_template_project_falls_back_to_art_and_sections(sample):
    projects = sample.get(f"{API}/projects").json()
    old = next(p for p in projects if p["partner_name"] == "Marco Lindqvist")
    body = sample.get(API, params={"project": old["gid"]}).json()
    assert body["group_by"] == "field:Art"
    keys = [o["key"] for o in body["group_options"]]
    assert "partner" not in keys and "section" in keys and "field:Status - Aufgabe" in keys
    by_section = sample.get(API, params={"project": old["gid"], "group_by": "section", "status": "all"}).json()
    assert by_section["groups"][0]["label"] == "🚀 DEINE Aufgaben"


def test_partner_grouping_search_limit_and_status(sample):
    body = sample.get(API, params={"group_by": "partner", "limit": 3}).json()
    assert body["group_by"] == "partner"
    assert all(len(g["tasks"]) <= 3 <= g["total"] or len(g["tasks"]) == g["total"] for g in body["groups"])
    done = sample.get(API, params={"status": "done"}).json()
    assert done["total"] > 0 and all(t["completed"] for g in done["groups"] for t in g["tasks"])
    found = sample.get(API, params={"q": "Bauantrag", "status": "all"}).json()
    assert found["total"] > 0
    assert all("Bauantrag" in t["name"] for g in found["groups"] for t in g["tasks"])


def test_task_detail(sample):
    board = sample.get(API, params={"area": "Immobilie"}).json()
    card = next(t for g in board["groups"] for t in g["tasks"] if t["attachments"])
    detail = sample.get(f"{API}/tasks/{card['project_gid']}/{card['gid']}").json()
    assert detail["name"] == card["name"] and detail["project"]["partner_name"] == card["partner_name"]
    assert len(detail["attachment_list"]) == card["attachments"]
    assert any(f["name"] == "Bereich" for f in detail["fields"])
    assert sample.get(f"{API}/tasks/{card['project_gid']}/nope").status_code == 404


def test_sync_refused_without_token_or_in_sample_mode(client, real_store):
    status = client.get(f"{API}/sync").json()
    assert status["configured"] is False and status["projects"] == 0 and status["last_synced_at"] is None
    assert client.get(f"{API}/sync", headers=SAMPLE).json()["projects"] == 10
    res = client.post(f"{API}/sync")
    assert res.status_code == 409 and res.json()["code"] == "asana_not_configured"
    res = client.post(f"{API}/sync", headers={"X-Sample-Data": "1"})
    assert res.status_code == 409 and res.json()["code"] == "sample_mode"


def test_split_project_name():
    assert split_project_name("24.11.2026 - Jan  Feldmann ") == (date(2026, 11, 24), "Jan Feldmann")
    assert split_project_name("17.08.2026 . Norbert Paatsch") == (date(2026, 8, 17), "Norbert Paatsch")
    assert split_project_name("24.09.2026 Patrick Merl") == (date(2026, 9, 24), "Patrick Merl")
    assert split_project_name("Kempfle Immo") == (None, "Kempfle Immo")


class FakeAsana:
    """Asana API stand-in: project A (Alex Probe) with task T1, which also sits in project B (multi-homed).

    T1's stories come in two pages (one system story, two comments); the first stories request is
    rate-limited (429) to exercise the retry. `calls` records every request path."""

    def __init__(self, modified_at: str = "2026-11-20T10:00:00.000Z") -> None:
        self.modified_at = modified_at
        self.calls: list[str] = []
        self._limited = False

    def stories_calls(self) -> list[str]:
        return [c for c in self.calls if c.endswith("/stories")]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/api/1.0")
        self.calls.append(path)
        offset = request.url.params.get("offset")
        if path == "/portfolios/P1/items":
            if offset != "page2":
                return httpx.Response(200, json={"data": [
                    {"gid": "A", "resource_type": "project", "name": "01.10.2026 - Alex Probe",
                     "owner": {"name": "Betreuer"},
                     "custom_fields": [{"name": "Bundesland ", "display_value": "Bayern"},
                                       {"name": "Ort", "display_value": None}]},
                ], "next_page": {"offset": "page2"}})
            return httpx.Response(200, json={"data": [
                {"gid": "G", "resource_type": "goal", "name": "ignored"},
                {"gid": "B", "resource_type": "project", "name": "02.10.2026 - Bea Beispiel"},
            ], "next_page": None})
        if path in ("/projects/A/custom_field_settings", "/projects/B/custom_field_settings"):
            return httpx.Response(200, json={"data": [{"custom_field": {
                "gid": "F1", "name": "Bereich", "type": "enum",
                "enum_options": [{"name": "Immobilie", "color": "red", "enabled": True},
                                 {"name": "Alt", "color": "blue", "enabled": False}]}}]})
        if path in ("/projects/A/tasks", "/projects/B/tasks"):
            return httpx.Response(200, json={"data": [{
                "gid": "T1", "name": " Standort einreichen ", "completed": False, "due_on": "2026-12-01",
                "assignee": {"name": "Alex Probe"}, "notes": "Bitte einreichen", "num_subtasks": 2,
                "modified_at": self.modified_at,
                "memberships": [{"project": {"gid": "X"}, "section": {"name": "Other"}},
                                {"project": {"gid": "A"}, "section": {"name": "🚀 Dein Start"}}],
                "attachments": [{"name": "plan.pdf", "permanent_url": "https://app.asana.com/x"}],
                "custom_fields": [{"gid": "F1", "name": "Bereich", "type": "enum", "display_value": "Immobilie",
                                   "enum_value": {"color": "red"}},
                                  {"gid": "F2", "name": "QM-Fläche", "type": "number", "display_value": None}],
            }]})
        if path == "/tasks/T1/stories":
            assert request.url.params["opt_fields"] == asana_sync.STORY_FIELDS
            if not self._limited:
                self._limited = True
                return httpx.Response(429, headers={"Retry-After": "0"})
            if offset != "s2":
                return httpx.Response(200, json={"data": [
                    {"gid": "S0", "type": "system", "resource_subtype": "assigned", "text": "assigned to Alex",
                     "created_at": "2026-11-18T08:00:00.000Z", "created_by": {"name": "Betreuer"}},
                    {"gid": "S1", "type": "comment", "resource_subtype": "comment_added",
                     "text": " Ist der Standort ok? ", "created_at": "2026-11-19T09:30:00.000Z",
                     "created_by": {"name": "Alex Probe"}},
                ], "next_page": {"offset": "s2"}})
            return httpx.Response(200, json={"data": [
                {"gid": "S2", "type": "comment", "resource_subtype": "comment_added",
                 "text": "Ja, siehe https://example.com/plan", "created_at": "2026-11-20T10:00:00.000Z",
                 "created_by": None},
                {"gid": "S3", "type": "comment", "resource_subtype": "comment_added", "text": "  ",
                 "created_at": "2026-11-20T10:00:00.000Z", "created_by": {"name": "Betreuer"}},
            ], "next_page": None})
        return httpx.Response(404, json={"errors": [{"message": path}]})


def _sync(fake: FakeAsana, **kw) -> asana_sync.SyncResult:
    return asana_sync.sync(token="t", portfolio_gid="P1", transport=httpx.MockTransport(fake), **kw)


def test_sync_saves_json_and_board_serves_it(client, real_store):
    fake = FakeAsana()
    result = _sync(fake)
    assert (result.projects, result.tasks, result.fields, result.comments) == (2, 2, 1, 2)
    assert (result.stories_fetched, result.stories_reused) == (1, 0)

    data = json.loads(real_store.path.read_text(encoding="utf-8"))
    assert data[asana_sync.COMMENTS_MARKER] is True
    saved = data["tables"]
    assert [p["partner_name"] for p in saved["partner_projects"]] == ["Alex Probe", "Bea Beispiel"]
    assert saved["partner_projects"][0]["fields"] == {"Bundesland": "Bayern"}
    task = saved["partner_tasks"][0]
    assert task["name"] == "Standort einreichen" and task["section_name"] == "🚀 Dein Start"
    assert task["fields"] == [{"gid": "F1", "name": "Bereich", "type": "enum", "value": "Immobilie", "color": "red"}]
    assert task["attachments"] == [{"name": "plan.pdf", "url": "https://app.asana.com/x"}]
    # only real comments (no system stories, no empty text), stored once under the task's first project
    assert saved["partner_comments"] == [
        {"gid": "S1", "project_gid": "A", "task_gid": "T1", "author_name": "Alex Probe",
         "text": "Ist der Standort ok?", "created_at": "2026-11-19T09:30:00"},
        {"gid": "S2", "project_gid": "A", "task_gid": "T1", "author_name": None,
         "text": "Ja, siehe https://example.com/plan", "created_at": "2026-11-20T10:00:00"},
    ]
    # T1 sits in two projects but its stories were read once (two pages, plus the rate-limited retry)
    assert fake.stories_calls() == ["/tasks/T1/stories"] * 3

    board = client.get(API).json()  # real mode reads the file just written
    assert board["total"] == 2 and board["groups"][0]["tasks"][0]["partner_name"] == "Alex Probe"
    db = real_store.open()
    try:
        assert db.get(PartnerTask, ("A", "T1")).due_on == date(2026, 12, 1)  # real dates are never shifted
        assert db.query(PartnerProject).count() == 2
    finally:
        db.close()


def test_sync_reuses_comments_of_unchanged_tasks(real_store):
    _sync(FakeAsana())
    first = json.loads(real_store.path.read_text(encoding="utf-8"))["tables"]["partner_comments"]

    again = FakeAsana()  # same modified_at: nothing to fetch
    result = _sync(again)
    assert again.stories_calls() == []
    assert (result.comments, result.stories_fetched, result.stories_reused) == (2, 0, 1)
    assert json.loads(real_store.path.read_text(encoding="utf-8"))["tables"]["partner_comments"] == first

    changed = FakeAsana(modified_at="2026-11-21T08:00:00.000Z")  # e.g. a new comment bumped modified_at
    result = _sync(changed)
    assert changed.stories_calls() and (result.stories_fetched, result.stories_reused) == (1, 0)

    full = FakeAsana(modified_at="2026-11-21T08:00:00.000Z")
    assert _sync(full, full_comments=True).stories_fetched == 1 and full.stories_calls()


def test_sync_fetches_all_comments_when_previous_file_predates_comments(real_store):
    _sync(FakeAsana())
    data = json.loads(real_store.path.read_text(encoding="utf-8"))
    del data[asana_sync.COMMENTS_MARKER]  # a file written before comments were synced
    data["tables"]["partner_comments"] = []
    real_store.path.write_text(json.dumps(data), encoding="utf-8")
    fake = FakeAsana()
    assert _sync(fake).comments == 2 and fake.stories_calls()
