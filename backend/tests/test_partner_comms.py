"""Communications API (/partner-comms): comments on partner tasks, from the sample Asana mirror."""

from datetime import datetime, timedelta

import httpx
import pytest

from app.services import asana_sync
from app.services.partner_comms import role
from tests.test_partner_board import FakeAsana, real_store  # noqa: F401 - fixture

API = "/api/v1/partner-comms"
SAMPLE = {"X-Sample-Data": "1"}


@pytest.fixture
def sample(client):
    client.headers.update(SAMPLE)
    return client


def _ts(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def test_threads_newest_activity_first_with_totals(sample):
    body = sample.get(API, params={"limit": 200}).json()
    items = body["items"]
    assert body["total"] == len(items) == body["stats"]["threads"] == 64
    assert body["stats"]["comments"] == sum(t["comment_count"] for t in items) == 152
    stamps = [_ts(t["last_comment"]["created_at"]) for t in items]
    assert stamps == sorted(stamps, reverse=True)
    assert all(t["last_comment"]["created_at"].endswith(("Z", "+00:00")) for t in items)  # UTC on the wire

    week_ago = datetime.now(stamps[0].tzinfo) - timedelta(days=7)
    assert 0 < body["stats"]["comments_7d"] < 152
    assert 0 < body["stats"]["partners_7d"] <= body["stats"]["projects"] == 10
    assert any(s >= week_ago for s in stamps)

    first = items[0]
    assert first["task_name"] and first["partner_name"] and first["participants"]
    assert first["last_comment"]["author_name"] in first["participants"]
    assert first["last_comment"]["role"] in {"partner", "manager", "other"}
    assert isinstance(first["badges"], list)

    partners = body["partners"]
    assert len(partners) == 10 and sum(p["comments"] for p in partners) == 152
    assert partners[0]["gid"] == first["project_gid"]  # most recent conversation first


def test_paging(sample):
    full = sample.get(API, params={"limit": 200}).json()["items"]
    page = sample.get(API, params={"limit": 5, "offset": 5}).json()
    assert page["total"] == 64
    assert [(t["project_gid"], t["task_gid"]) for t in page["items"]] == \
        [(t["project_gid"], t["task_gid"]) for t in full[5:10]]
    past_end = sample.get(API, params={"limit": 20, "offset": 80}).json()
    assert past_end["total"] == 64 and past_end["items"] == []


def test_paging_within_one_project(sample):
    """The project detail page's Communications tab pages through one partner's threads."""
    partner = max(sample.get(API).json()["partners"], key=lambda p: p["threads"])
    assert partner["threads"] > 2
    full = sample.get(API, params={"project": partner["gid"], "limit": 200}).json()["items"]
    pages = [sample.get(API, params={"project": partner["gid"], "limit": 2, "offset": o}).json()
             for o in range(0, partner["threads"], 2)]
    assert all(p["total"] == partner["threads"] for p in pages)
    assert [t["task_gid"] for p in pages for t in p["items"]] == [t["task_gid"] for t in full]


def test_filters(sample):
    partner = sample.get(API).json()["partners"][1]
    mine = sample.get(API, params={"project": partner["gid"], "limit": 200}).json()
    assert mine["total"] == partner["threads"] == mine["stats"]["threads"]
    assert mine["stats"]["comments"] == partner["comments"]
    assert all(t["project_gid"] == partner["gid"] and t["partner_name"] == partner["partner_name"]
               for t in mine["items"])

    recent = sample.get(API, params={"days": 3, "limit": 200}).json()
    cutoff = datetime.now().astimezone() - timedelta(days=3, minutes=1)
    assert 0 < recent["total"] < 64
    assert all(_ts(t["last_comment"]["created_at"]) >= cutoff for t in recent["items"])

    by_partner = sample.get(API, params={"q": partner["partner_name"].split()[0]}).json()
    assert by_partner["total"] >= partner["threads"]

    # a word that only appears in a comment, not in any task or partner name
    by_text = sample.get(API, params={"q": "mietfreie"}).json()
    assert by_text["total"] >= 1
    detail = sample.get(f"{API}/tasks/{by_text['items'][0]['project_gid']}/{by_text['items'][0]['task_gid']}").json()
    assert any("mietfreie" in c["text"] for c in detail["comments"])

    assert sample.get(API, params={"q": "zzz-nothing-matches"}).json()["total"] == 0


def test_task_comments_oldest_first(sample):
    thread = max(sample.get(API, params={"limit": 200}).json()["items"], key=lambda t: t["comment_count"])
    body = sample.get(f"{API}/tasks/{thread['project_gid']}/{thread['task_gid']}").json()
    assert body["task_name"] == thread["task_name"] and body["partner_name"] == thread["partner_name"]
    comments = body["comments"]
    assert len(comments) == thread["comment_count"] > 1
    stamps = [_ts(c["created_at"]) for c in comments]
    assert stamps == sorted(stamps)
    assert comments[-1]["gid"] == thread["last_comment"]["gid"]
    assert {c["role"] for c in comments} <= {"partner", "manager", "other"}


def test_task_without_comments_and_unknown_task(sample):
    board = sample.get("/api/v1/partner-board", params={"status": "all", "limit": 500}).json()
    commented = {(t["project_gid"], t["task_gid"]) for t in sample.get(API, params={"limit": 200}).json()["items"]}
    quiet = next(t for g in board["groups"] for t in g["tasks"] if (t["project_gid"], t["gid"]) not in commented)
    body = sample.get(f"{API}/tasks/{quiet['project_gid']}/{quiet['gid']}").json()
    assert body["comments"] == [] and body["task_name"] == quiet["name"]
    res = sample.get(f"{API}/tasks/{quiet['project_gid']}/nope")
    assert res.status_code == 404 and res.json()["code"] == "task_not_found"


def test_empty_real_mirror(client, real_store):  # noqa: F811 - nothing synced yet
    body = client.get(API).json()
    assert body["total"] == 0 and body["items"] == [] and body["partners"] == []
    assert body["stats"] == {"threads": 0, "comments": 0, "comments_7d": 0, "partners_7d": 0, "projects": 0}


def test_synced_comments_are_served(client, real_store):  # noqa: F811
    asana_sync.sync(token="t", portfolio_gid="P1", transport=httpx.MockTransport(FakeAsana()))
    body = client.get(API).json()
    assert body["total"] == 1
    thread = body["items"][0]
    assert (thread["project_gid"], thread["task_gid"], thread["comment_count"]) == ("A", "T1", 2)
    assert thread["owner_name"] == "Betreuer" and thread["participants"] == ["Alex Probe"]
    assert thread["last_comment"]["text"].startswith("Ja, siehe") and thread["last_comment"]["role"] == "other"
    # the multi-homed task shows the same conversation when opened from its second project
    detail = client.get(f"{API}/tasks/B/T1").json()
    assert [c["gid"] for c in detail["comments"]] == ["S1", "S2"]
    assert detail["comments"][0]["role"] == "other"  # project B's partner is someone else
    assert client.get(f"{API}/tasks/A/T1").json()["comments"][0]["role"] == "partner"


def test_role_matching():
    assert role("Jan Kowalski", "Mira & Jan Kowalski", "Sina Albrecht") == "partner"
    assert role("sina albrecht", "Mira & Jan Kowalski", "Sina Albrecht") == "manager"
    assert role("Lena Vogt", "Mira & Jan Kowalski", "Sina Albrecht") == "other"
    assert role(None, "Mira & Jan Kowalski", None) == "other"
