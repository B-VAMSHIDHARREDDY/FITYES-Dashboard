"""Mirror the Asana "Alle Partner" portfolio into the database (read-only).

What is copied:
  * every project in the portfolio (one per partner) with its portfolio columns,
  * every task of those projects with its filled-in custom fields, section and attachments,
  * the custom-field definitions (enum options in Asana's order + colour), which become board columns,
  * the comments on those tasks (Asana "stories" of subtype comment_added), for the Communications page.

Comments cost one request per task (GET /tasks/{gid}/stories), so they are fetched incrementally: a task
whose `modified_at` is unchanged since the previous file keeps the comments stored there (a new comment
creates a story, which bumps the task's modified_at), and only new or changed tasks are asked for their
stories, a few at a time in parallel. A task that sits in several partner projects is fetched once.

Everything is fetched first and then saved as one JSON file (backend/data/asana_partners.json, replaced
atomically), so the board never shows a half-done sync, and a failed sync leaves the previous file in
place. Nothing is stored in the database. Run it once with `python -m scripts.sync_asana` (which also
registers the webhooks that keep the file current afterwards, see app.services.asana_webhooks). The "Sync"
button on the Deals board runs it again on demand; ASANA_SYNC_MINUTES > 0 re-pulls on a timer (off by default).
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from collections.abc import Iterable, Iterator
from concurrent.futures import FIRST_EXCEPTION, ThreadPoolExecutor, wait
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.time import as_utc, utcnow
from app.db import asana_store
from app.models.asana import AsanaField, PartnerComment, PartnerProject, PartnerTask

log = logging.getLogger("fityes.asana")

API = "https://app.asana.com/api/1.0"
PROJECT_FIELDS = "name,resource_type,owner.name,permalink_url,custom_fields.name,custom_fields.display_value"
FIELD_SETTINGS = ("custom_field.name,custom_field.type,custom_field.enum_options.name,"
                  "custom_field.enum_options.color,custom_field.enum_options.enabled")
TASK_FIELDS = ("name,completed,completed_at,due_on,assignee.name,notes,num_subtasks,permalink_url,modified_at,"
               "memberships.project.gid,memberships.section.name,attachments.name,attachments.permanent_url,"
               "custom_fields.gid,custom_fields.name,custom_fields.type,custom_fields.display_value,"
               "custom_fields.enum_value.color")
STORY_FIELDS = "type,resource_subtype,text,created_at,created_by.name"
STORY_WORKERS = 6  # parallel stories requests (Asana: ~1500 requests/min and 50 concurrent GETs per token)
# Top-level key of the JSON file, set once comments are part of the mirror. A file without it (written
# before comments were synced) has no comments to reuse, so every task's stories are fetched.
COMMENTS_MARKER = "comments_synced"

# "24.11.2026 - Jan Feldmann", "24.09.2026 Patrick Merl", "17.08.2026 . Norbert Paatsch"
_NAME_RE = re.compile(r"^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})[\s\-–.]*(.+?)\s*$")


def split_project_name(name: str) -> tuple[date | None, str]:
    """Project name -> (start date, partner name)."""
    m = _NAME_RE.match(name)
    if not m:
        return None, " ".join(name.split())
    d, mth, y, rest = m.groups()
    try:
        started = date(int(y), int(mth), int(d))
    except ValueError:
        started = None
    return started, " ".join(rest.split())


def _dt(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


class AsanaClient:
    """Thin Asana REST client. Safe to share between threads (httpx.Client is thread-safe)."""

    def __init__(self, token: str, *, transport: httpx.BaseTransport | None = None) -> None:
        self.http = httpx.Client(base_url=API, headers={"Authorization": f"Bearer {token}"}, timeout=60,
                                 transport=transport)
        self.requests = 0
        self._lock = threading.Lock()
        self._resume_at = 0.0  # time.monotonic() before which no thread sends (set by a 429 on any thread)

    def close(self) -> None:
        self.http.close()

    def _get(self, path: str, params: dict) -> dict:
        return self.request("GET", path, params=params)

    def get(self, path: str, opt_fields: str) -> dict:
        """One resource (its `data`). Raises httpx.HTTPStatusError on 403 / 404."""
        return self._get(path, {"opt_fields": opt_fields}).get("data") or {}

    def post(self, path: str, data: dict) -> dict:
        return self.request("POST", path, json={"data": data}).get("data") or {}

    def delete(self, path: str) -> None:
        self.request("DELETE", path)

    def request(self, method: str, path: str, *, params: dict | None = None, json: dict | None = None) -> dict:
        for attempt in range(6):
            delay = self._resume_at - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            with self._lock:
                self.requests += 1
            res = self.http.request(method, path, params=params, json=json)
            if res.status_code == 429 or res.status_code >= 500:  # rate limit / Asana hiccup: wait, retry
                wait_s = min(float(res.headers.get("Retry-After", 2 ** attempt)), 60)
                log.warning("Asana %s on %s, retrying in %.0fs", res.status_code, path, wait_s)
                if res.status_code == 429:  # the limit is per token: hold back the other workers as well
                    with self._lock:
                        self._resume_at = max(self._resume_at, time.monotonic() + wait_s)
                time.sleep(wait_s)
                continue
            if res.status_code == 401:
                raise AsanaSyncError("Asana rejected the token (401). Create a new one and update ASANA_TOKEN.")
            res.raise_for_status()
            return res.json()
        raise AsanaSyncError(f"Asana kept failing for {path}")

    def paged(self, path: str, opt_fields: str, **query: str) -> Iterator[dict]:
        params: dict = {"limit": 100, "opt_fields": opt_fields, **query}
        while True:
            body = self._get(path, params)
            yield from body.get("data", [])
            offset = (body.get("next_page") or {}).get("offset")
            if not offset:
                return
            params = {**params, "offset": offset}


class AsanaSyncError(RuntimeError):
    pass


@dataclass
class SyncResult:
    projects: int = 0
    tasks: int = 0
    fields: int = 0
    comments: int = 0
    stories_fetched: int = 0  # tasks whose stories were requested (new or changed since the previous sync)
    stories_reused: int = 0  # tasks whose comments were taken over from the previous file
    requests: int = 0  # Asana API calls, retries included
    seconds: float = 0.0


def _task_row(project_gid: str, position: int, t: dict) -> PartnerTask:
    section = next((m.get("section") or {} for m in t.get("memberships") or []
                    if (m.get("project") or {}).get("gid") == project_gid), {})
    fields = [
        {"gid": cf["gid"], "name": (cf.get("name") or "").strip(), "type": cf.get("type"),
         "value": cf["display_value"], "color": (cf.get("enum_value") or {}).get("color")}
        for cf in t.get("custom_fields") or []
        if cf.get("display_value") not in (None, "")
    ]
    return PartnerTask(
        project_gid=project_gid, gid=t["gid"], position=position, name=(t.get("name") or "").strip() or "—",
        completed=bool(t.get("completed")), completed_at=_dt(t.get("completed_at")),
        due_on=date.fromisoformat(t["due_on"]) if t.get("due_on") else None,
        assignee_name=(t.get("assignee") or {}).get("name"), section_name=(section.get("name") or "").strip() or None,
        notes=(t.get("notes") or "").strip() or None, fields=fields,
        attachments=[{"name": a.get("name"), "url": a.get("permanent_url")} for a in t.get("attachments") or []],
        num_subtasks=t.get("num_subtasks") or 0, permalink_url=t.get("permalink_url"),
        modified_at=_dt(t.get("modified_at")),
    )


def project_row(p: dict, position: int, synced_at: datetime) -> PartnerProject:
    """An Asana project (PROJECT_FIELDS) -> PartnerProject."""
    started, partner = split_project_name(p.get("name") or "")
    return PartnerProject(
        gid=p["gid"], name=" ".join((p.get("name") or "").split()), partner_name=partner, started_on=started,
        owner_name=(p.get("owner") or {}).get("name"), permalink_url=p.get("permalink_url"), position=position,
        fields={(cf.get("name") or "").strip(): cf["display_value"] for cf in p.get("custom_fields") or []
                if cf.get("display_value") not in (None, "")},
        synced_at=synced_at,
    )


def collect_field_defs(client: AsanaClient, project_gid: str, defs: dict[str, AsanaField]) -> None:
    """Add the custom-field definitions of one project to `defs` (first one seen wins)."""
    for s in client.paged(f"/projects/{project_gid}/custom_field_settings", FIELD_SETTINGS):
        cf = s.get("custom_field") or {}
        if cf.get("gid") and cf["gid"] not in defs:
            options = [{"name": o["name"].strip(), "color": o.get("color")}
                       for o in cf.get("enum_options") or [] if o.get("enabled", True)]
            defs[cf["gid"]] = AsanaField(gid=cf["gid"], name=(cf.get("name") or "").strip(),
                                         type=cf.get("type") or "text", options=options or None)


def project_tasks(client: AsanaClient, project_gid: str) -> list[PartnerTask]:
    return [_task_row(project_gid, pos, t)
            for pos, t in enumerate(client.paged(f"/projects/{project_gid}/tasks", TASK_FIELDS))]


def fetch(client: AsanaClient, portfolio_gid: str) -> tuple[list[PartnerProject], list[PartnerTask], list[AsanaField]]:
    now = utcnow()
    projects: list[PartnerProject] = []
    tasks: list[PartnerTask] = []
    defs: dict[str, AsanaField] = {}
    items = [i for i in client.paged(f"/portfolios/{portfolio_gid}/items", PROJECT_FIELDS)
             if i.get("resource_type") == "project"]
    log.info("Asana: %d projects in portfolio %s", len(items), portfolio_gid)
    for pos, p in enumerate(items):
        projects.append(project_row(p, pos, now))
        collect_field_defs(client, p["gid"], defs)
        tasks.extend(project_tasks(client, p["gid"]))
    return projects, tasks, list(defs.values())


# ------------------------------------------------------------------ comments (task stories)
def naive_utc(value: datetime | str | None) -> datetime | None:
    """Timestamps as stored in the JSON file: naive UTC."""
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return as_utc(value).replace(tzinfo=None)


@dataclass
class PreviousComments:
    """What the previous JSON file knows: each task's modified_at and its comments (by task gid)."""

    modified: dict[str, datetime] = field(default_factory=dict)
    comments: dict[str, list[dict]] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Path) -> PreviousComments:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return cls()
        except ValueError as exc:
            log.warning("Asana: previous file unreadable (%s), fetching every task's comments", exc)
            return cls()
        if not data.get(COMMENTS_MARKER):
            return cls()
        tables = data.get("tables") or {}
        prev = cls()
        for t in tables.get("partner_tasks") or []:
            if t.get("modified_at"):
                prev.modified.setdefault(t["gid"], naive_utc(t["modified_at"]))
        for c in tables.get("partner_comments") or []:
            prev.comments.setdefault(c["task_gid"], []).append(c)
        return prev

    def unchanged(self, task: PartnerTask) -> bool:
        before = self.modified.get(task.gid)
        return before is not None and task.modified_at is not None and before == naive_utc(task.modified_at)


def is_comment(story: dict) -> bool:
    subtype = story.get("resource_subtype")
    comment = subtype == "comment_added" if subtype else story.get("type") == "comment"
    return comment and bool((story.get("text") or "").strip()) and bool(story.get("created_at"))


def _task_comments(client: AsanaClient, task_gid: str) -> list[dict]:
    try:
        stories = list(client.paged(f"/tasks/{task_gid}/stories", STORY_FIELDS))
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code in (403, 404):  # deleted or made private since the task list was read
            log.warning("Asana: no stories for task %s (%s)", task_gid, exc.response.status_code)
            return []
        raise
    return [{"gid": s["gid"], "author_name": (s.get("created_by") or {}).get("name"),
             "text": s["text"].strip(), "created_at": naive_utc(s["created_at"])}
            for s in stories if is_comment(s)]


def fetch_comments(client: AsanaClient, tasks: list[PartnerTask], previous: PreviousComments | None = None,
                   *, workers: int = STORY_WORKERS) -> tuple[list[PartnerComment], int, int]:
    """Comments of every task -> (comments, tasks whose stories were fetched, tasks reused from `previous`).

    An Asana task can sit in several projects; it is fetched once and its comments belong to the first
    project it was listed in."""
    previous = previous or PreviousComments()
    home: dict[str, str] = {}
    by_gid: dict[str, PartnerTask] = {}
    for t in tasks:
        home.setdefault(t.gid, t.project_gid)
        by_gid.setdefault(t.gid, t)
    reuse = {gid for gid in home if previous.unchanged(by_gid[gid])}
    todo = [gid for gid in home if gid not in reuse]
    log.info("Asana: reading comments of %d tasks (%d unchanged, kept)", len(todo), len(reuse))

    found: dict[str, list[dict]] = {}
    for gid in reuse:
        found[gid] = [{**c, "created_at": naive_utc(c["created_at"])} for c in previous.comments.get(gid, [])]
    if todo:
        pool = ThreadPoolExecutor(max_workers=max(1, workers), thread_name_prefix="asana-stories")
        try:
            futures = {pool.submit(_task_comments, client, gid): gid for gid in todo}
            done, _ = wait(futures, return_when=FIRST_EXCEPTION)
            for f in done:
                if (exc := f.exception()) is not None:
                    raise exc  # the remaining requests are cancelled below
            for f, gid in futures.items():
                found[gid] = f.result()
        finally:
            pool.shutdown(wait=True, cancel_futures=True)

    seen: set[str] = set()
    comments: list[PartnerComment] = []
    for gid, project_gid in home.items():
        for c in found.get(gid, []):
            if c["gid"] not in seen:
                seen.add(c["gid"])
                comments.append(PartnerComment(gid=c["gid"], project_gid=project_gid, task_gid=gid,
                                               author_name=c.get("author_name"), text=c["text"],
                                               created_at=c["created_at"]))
    return comments, len(todo), len(reuse)


def save(store: asana_store.JsonStore, projects: list[PartnerProject], tasks: list[PartnerTask],
         fields: list[AsanaField], comments: Iterable[PartnerComment] = ()) -> None:
    """Replace the JSON file with the freshly fetched mirror, in one step (readers never see half a file)."""
    engine = asana_store.new_engine()
    with Session(engine) as db:
        db.add_all(fields)
        db.add_all(projects)
        db.flush()
        db.add_all(tasks)
        db.add_all(comments)
        db.commit()
    asana_store.write(store.path, engine, extra={COMMENTS_MARKER: True})


def sync(*, token: str | None = None, portfolio_gid: str | None = None,
         transport: httpx.BaseTransport | None = None, store: asana_store.JsonStore | None = None,
         full_comments: bool = False) -> SyncResult:
    """Fetch everything, then write the JSON file in one step.

    `full_comments` ignores the previous file and reads every task's stories again (picks up comments that
    were edited in Asana, which may not change their task's modified_at)."""
    token = token or settings.asana_token
    if not token:
        raise AsanaSyncError("ASANA_TOKEN is not set in backend/.env")
    store = store or asana_store.REAL
    started = time.perf_counter()
    client = AsanaClient(token, transport=transport)
    try:
        projects, tasks, fields = fetch(client, portfolio_gid or settings.asana_portfolio_gid)
        previous = None if full_comments else PreviousComments.load(store.path)
        comments, fetched, reused = fetch_comments(client, tasks, previous)
    finally:
        client.close()
    save(store, projects, tasks, fields, comments)
    result = SyncResult(len(projects), len(tasks), len(fields), comments=len(comments), stories_fetched=fetched,
                        stories_reused=reused, requests=client.requests,
                        seconds=round(time.perf_counter() - started, 1))
    log.info("Asana sync done: %s", result)
    return result


# ------------------------------------------------------------------ background runs (button + timer)
@dataclass
class SyncState:
    running: bool = False
    last_finished_at: datetime | None = None
    last_error: str | None = None
    last_result: SyncResult | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)


state = SyncState()


def run_in_background() -> bool:
    """Start a sync on a worker thread. Returns False when one is already running."""
    with state._lock:
        if state.running:
            return False
        state.running = True
    threading.Thread(target=_run, name="asana-sync", daemon=True).start()
    return True


def _run() -> None:
    try:
        state.last_result = sync()
        state.last_error = None
    except Exception as exc:  # noqa: BLE001 - reported to the UI, never crashes the API
        log.exception("Asana sync failed")
        state.last_error = str(exc) or exc.__class__.__name__
    finally:
        state.last_finished_at = utcnow()
        state.running = False


def _data_age_minutes() -> float | None:
    db = asana_store.REAL.open()
    try:
        last = db.scalar(select(func.max(PartnerProject.synced_at)))
    finally:
        db.close()
    return None if last is None else (utcnow() - as_utc(last)).total_seconds() / 60


def start_timer() -> None:
    """Keep the mirror at most ASANA_SYNC_MINUTES old while the API runs.

    It looks at the age of the stored data rather than counting from start-up, so restarts (or
    `--reload` in development) don't trigger a fresh pull from Asana every time.
    """
    minutes = settings.asana_sync_minutes
    if not settings.asana_token or minutes <= 0:
        return

    def loop() -> None:
        while True:
            try:
                age = _data_age_minutes()
                if age is None or age >= minutes:
                    run_in_background()
            except Exception as exc:  # noqa: BLE001 - e.g. tables not migrated yet; try again later
                log.warning("Asana auto-sync check failed: %s", exc)
            time.sleep(60)

    threading.Thread(target=loop, name="asana-sync-timer", daemon=True).start()
    log.info("Asana auto-sync every %d min", minutes)
