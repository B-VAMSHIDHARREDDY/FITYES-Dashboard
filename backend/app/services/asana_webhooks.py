"""Keep the Asana mirror current with webhooks, instead of pulling everything again.

Set up once with `python -m scripts.sync_asana`: it pulls the whole portfolio, then registers
  * one webhook on the "Alle Partner" portfolio (a project added to / removed from it), and
  * one webhook on every partner project (its tasks, sections, fields and comments).

Asana then calls  POST {ASANA_WEBHOOK_URL}/api/v1/asana/webhook/{ASANA_WEBHOOK_KEY}/{resource gid}:

  1. Handshake (when a webhook is created): the request carries X-Hook-Secret. It is answered with the same
     header and stored per resource in backend/data/asana_webhooks.json. The key in the path stops anyone
     else from registering a secret of their own.
  2. Events: signed with X-Hook-Signature (HMAC-SHA256 of the body with that secret). Asana events are
     compact ("task 123 changed"), so the receiver answers 200 at once and queues them. A worker thread
     waits a few seconds to batch bursts together, then fetches what changed:
       * anything inside a partner project: that project is read again (details, field definitions and
         its task list, a few requests). This covers new, edited, moved, reordered and deleted tasks.
       * a comment added or edited: that one story is read. A comment removed or deleted is dropped.
       * a project added to the portfolio: it is read in full (with its comments) and gets its own webhook.
         A project removed from the portfolio, or deleted, is dropped together with its webhook.
     The JSON file is then rewritten in one step, like a full sync.

If the API was down long enough for Asana to give up on a webhook (it retries for 24 hours), run
`python -m scripts.sync_asana` again: it pulls everything and re-registers whatever is missing.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import queue
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

import httpx
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.time import utcnow
from app.db import asana_store
from app.db.sample import load
from app.models.asana import AsanaField, PartnerComment, PartnerProject, PartnerTask
from app.services import asana_sync
from app.services.asana_sync import AsanaClient, AsanaSyncError

log = logging.getLogger("fityes.asana.webhooks")

ROUTE = "/asana/webhook"  # under settings.api_prefix
# The portfolio webhook only needs to know about projects joining or leaving it. Project webhooks need no
# filters and get every event in the project.
PORTFOLIO_FILTERS = [{"resource_type": "project", "action": "added"},
                     {"resource_type": "project", "action": "removed"}]
WEBHOOK_FIELDS = ("resource.name,resource.resource_type,target,active,last_success_at,last_failure_at,"
                  "last_failure_content")
BATCH_SECONDS = 5.0  # collect events this long before fetching, so a burst of edits costs one refresh


# ------------------------------------------------------------------ addresses, secrets, signatures
def target_url(resource_gid: str) -> str:
    """The address Asana posts the events of one resource to."""
    base = settings.asana_webhook_url.rstrip("/")
    return f"{base}{target_prefix_path()}{resource_gid}"


def target_prefix_path() -> str:
    return f"{settings.api_prefix}{ROUTE}/{settings.asana_webhook_key}/"


def is_ours(target: str) -> bool:
    """A webhook pointing at this dashboard (same address and key)."""
    return target.startswith(settings.asana_webhook_url.rstrip("/") + target_prefix_path())


def key_ok(key: str) -> bool:
    expected = settings.asana_webhook_key
    return bool(expected) and hmac.compare_digest(key.encode(), expected.encode())


def secrets_path() -> Path:
    return asana_store.REAL.path.with_name("asana_webhooks.json")


_secrets_lock = threading.Lock()


def _read_secrets() -> dict[str, str]:
    try:
        return json.loads(secrets_path().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def save_secret(resource_gid: str, secret: str) -> None:
    with _secrets_lock:
        data = {**_read_secrets(), resource_gid: secret}
        path = secrets_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=1), encoding="utf-8")
        os.replace(tmp, path)
    log.info("Asana webhook handshake for resource %s", resource_gid)


def valid_signature(resource_gid: str, body: bytes, signature: str | None) -> bool:
    secret = _read_secrets().get(resource_gid)
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.encode())


# ------------------------------------------------------------------ what a batch of events means
@dataclass
class Changes:
    projects: set[str] = field(default_factory=set)  # partner projects to read again
    added: set[str] = field(default_factory=set)  # projects added to the portfolio
    removed: set[str] = field(default_factory=set)  # removed from the portfolio, or deleted
    comments: dict[str, str] = field(default_factory=dict)  # story gid -> task gid, to read
    dropped_comments: set[str] = field(default_factory=set)

    def __bool__(self) -> bool:
        return bool(self.projects or self.added or self.removed or self.comments or self.dropped_comments)

    def collect(self, resource_gid: str, events: list[dict], portfolio_gid: str) -> None:
        """Events delivered by the webhook on `resource_gid` (the portfolio or a partner project)."""
        for e in events:
            res = e.get("resource") or {}
            gid, rtype, action = res.get("gid"), res.get("resource_type"), e.get("action")
            parent = e.get("parent") or {}
            if not gid:
                continue
            if rtype == "story":
                if action in ("removed", "deleted"):
                    self.dropped_comments.add(gid)
                    self.comments.pop(gid, None)
                elif res.get("resource_subtype") in (None, "comment_added") and parent.get("resource_type") == "task":
                    self.comments[gid] = parent["gid"]
                    self.dropped_comments.discard(gid)
            elif rtype == "project" and parent.get("resource_type") == "portfolio":
                if parent.get("gid") != portfolio_gid:
                    continue
                if action == "added":
                    self.added.add(gid)
                    self.removed.discard(gid)
                elif action == "removed":
                    self.removed.add(gid)
                    self.added.discard(gid)
            elif rtype == "project" and action == "deleted":
                self.removed.add(gid)
                self.added.discard(gid)
            elif resource_gid != portfolio_gid:
                self.projects.add(resource_gid)  # a task, section, field, attachment… in this project


@dataclass
class ApplyResult:
    refreshed: list[str] = field(default_factory=list)
    added: list[str] = field(default_factory=list)
    removed: list[str] = field(default_factory=list)
    comments_saved: int = 0
    comments_dropped: int = 0


# ------------------------------------------------------------------ applying them to the JSON mirror
def _drop_project(db: Session, gid: str) -> bool:
    if db.get(PartnerProject, gid) is None:
        return False
    db.execute(delete(PartnerComment).where(PartnerComment.project_gid == gid))
    db.execute(delete(PartnerTask).where(PartnerTask.project_gid == gid))
    db.execute(delete(PartnerProject).where(PartnerProject.gid == gid))
    return True


def _refresh_project(client: AsanaClient, db: Session, gid: str) -> bool:
    """Read one partner project again and replace its rows. False when it is gone in Asana (then dropped)."""
    try:
        p = client.get(f"/projects/{gid}", asana_sync.PROJECT_FIELDS)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code in (403, 404):
            log.info("Asana project %s is gone (%s): dropped", gid, exc.response.status_code)
            _drop_project(db, gid)
            return False
        raise
    defs: dict[str, AsanaField] = {}
    asana_sync.collect_field_defs(client, gid, defs)
    tasks = asana_sync.project_tasks(client, gid)

    existing = db.get(PartnerProject, gid)
    position = existing.position if existing else db.scalar(
        select(func.coalesce(func.max(PartnerProject.position), -1) + 1))
    db.merge(asana_sync.project_row(p, position, utcnow()))
    for f in defs.values():
        db.merge(f)

    known_tasks = set(db.scalars(select(PartnerTask.gid)))  # in any project, before this refresh
    db.execute(delete(PartnerTask).where(PartnerTask.project_gid == gid))
    db.flush()
    db.add_all(tasks)
    db.flush()

    # Comments kept under this project for tasks that left it: move them to another project holding the
    # task, or drop them when it sits in none.
    current = {t.gid for t in tasks}
    for c in db.scalars(select(PartnerComment).where(PartnerComment.project_gid == gid,
                                                     PartnerComment.task_gid.not_in(current))).all():
        other = _home_project(db, c.task_gid)
        if other:
            c.project_gid = other
        else:
            db.delete(c)
    # Tasks new to the mirror may already have comments (e.g. moved in from outside the portfolio).
    fresh = [t for t in tasks if t.gid not in known_tasks]
    if fresh:
        comments, _, _ = asana_sync.fetch_comments(client, fresh)
        for c in comments:
            db.merge(c)
    return True


def _home_project(db: Session, task_gid: str) -> str | None:
    """The project a task's comments belong to: the first one (portfolio order) that holds the task."""
    return db.scalar(select(PartnerTask.project_gid).join(PartnerProject)
                     .where(PartnerTask.gid == task_gid).order_by(PartnerProject.position).limit(1))


def _save_comment(client: AsanaClient, db: Session, story_gid: str, task_gid: str) -> int:
    try:
        story = client.get(f"/stories/{story_gid}", asana_sync.STORY_FIELDS)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code in (403, 404):
            db.execute(delete(PartnerComment).where(PartnerComment.gid == story_gid))
            return 0
        raise
    if not asana_sync.is_comment(story):
        return 0
    existing = db.get(PartnerComment, story_gid)
    home = existing.project_gid if existing else _home_project(db, task_gid)
    if home is None:
        return 0  # a subtask, or a task outside the partner projects: not mirrored
    db.merge(PartnerComment(gid=story_gid, project_gid=home, task_gid=task_gid,
                            author_name=(story.get("created_by") or {}).get("name"), text=story["text"].strip(),
                            created_at=asana_sync.naive_utc(story["created_at"])))
    return 1


def apply(client: AsanaClient, changes: Changes, store: asana_store.JsonStore | None = None) -> ApplyResult:
    """Fetch what `changes` points at and rewrite the JSON mirror. Holds the write lock throughout, so a
    full sync finishing meanwhile can't be overwritten by a stale copy (or the other way round)."""
    store = store or asana_store.REAL
    result = ApplyResult()
    with asana_store.WRITE_LOCK:
        try:
            data = json.loads(store.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            log.warning("Asana webhook events ignored: no data yet, run `python -m scripts.sync_asana` first")
            return result
        engine = asana_store.new_engine()
        load(engine, data, tables=asana_store.TABLES, shift_dates=False)
        with Session(engine, autoflush=False) as db:
            for gid in sorted(changes.removed):
                if _drop_project(db, gid):
                    result.removed.append(gid)
            known = set(db.scalars(select(PartnerProject.gid)))
            for gid in sorted(changes.added - known):
                if _refresh_project(client, db, gid):
                    result.added.append(gid)
            # Events of a project not in the mirror (e.g. just removed from the portfolio) are ignored.
            for gid in sorted((changes.projects & known) - changes.removed):
                if _refresh_project(client, db, gid):
                    result.refreshed.append(gid)
                else:
                    result.removed.append(gid)
            db.flush()
            for story_gid, task_gid in changes.comments.items():
                result.comments_saved += _save_comment(client, db, story_gid, task_gid)
            for story_gid in changes.dropped_comments:
                result.comments_dropped += db.execute(
                    delete(PartnerComment).where(PartnerComment.gid == story_gid)).rowcount or 0
            db.commit()
        extra = {asana_sync.COMMENTS_MARKER: True} if data.get(asana_sync.COMMENTS_MARKER) else None
        asana_store.write(store.path, engine, extra=extra)
    log.info("Asana webhook update: %s", result)
    return result


# ------------------------------------------------------------------ queue + worker
_queue: queue.Queue[tuple[str, list[dict]]] = queue.Queue()
_worker_lock = threading.Lock()
_worker: threading.Thread | None = None


def enqueue(resource_gid: str, events: list[dict]) -> None:
    """Called by the receiver; returns at once. Empty deliveries (Asana heartbeats) are ignored."""
    if not events:
        return
    _queue.put((resource_gid, events))
    global _worker
    with _worker_lock:
        if _worker is None or not _worker.is_alive():
            _worker = threading.Thread(target=_loop, name="asana-webhooks", daemon=True)
            _worker.start()


def _loop() -> None:
    while True:
        batch = [_queue.get()]
        deadline = time.monotonic() + BATCH_SECONDS
        while (left := deadline - time.monotonic()) > 0:
            try:
                batch.append(_queue.get(timeout=left))
            except queue.Empty:
                break
        try:
            process(batch)
        except Exception:  # noqa: BLE001 - keep serving; the next full sync repairs anything missed
            log.exception("Asana webhook update failed (%d deliveries)", len(batch))


def process(batch: list[tuple[str, list[dict]]], *, client: AsanaClient | None = None,
            store: asana_store.JsonStore | None = None) -> ApplyResult | None:
    """Apply a batch of deliveries [(resource gid, events)]."""
    changes = Changes()
    for resource_gid, events in batch:
        changes.collect(resource_gid, events, settings.asana_portfolio_gid)
    if not changes:
        return None
    if client is None and not settings.asana_token:
        log.warning("Asana webhook events ignored: ASANA_TOKEN is not set")
        return None
    own = client is None
    client = client or AsanaClient(settings.asana_token)
    try:
        result = apply(client, changes, store)
        if settings.asana_webhook_url and settings.asana_webhook_key:
            for gid in result.added:
                ensure_webhook(client, gid)
            for gid in result.removed:
                remove_webhooks(client, gid)
        return result
    finally:
        if own:
            client.close()


# ------------------------------------------------------------------ managing webhooks in Asana
def workspace_gid(client: AsanaClient, portfolio_gid: str) -> str:
    return client.get(f"/portfolios/{portfolio_gid}", "workspace.gid")["workspace"]["gid"]


def list_webhooks(client: AsanaClient, workspace: str, resource: str | None = None) -> list[dict]:
    """Webhooks created with this token that point at this dashboard."""
    query = {"workspace": workspace, **({"resource": resource} if resource else {})}
    return [w for w in client.paged("/webhooks", WEBHOOK_FIELDS, **query) if is_ours(w.get("target") or "")]


def create_webhook(client: AsanaClient, resource_gid: str, *, portfolio: bool = False) -> dict:
    """Asana does the handshake with our receiver before this returns, so the API must be reachable."""
    data: dict = {"resource": resource_gid, "target": target_url(resource_gid)}
    if portfolio:
        data["filters"] = PORTFOLIO_FILTERS
    try:
        return client.post("/webhooks", data)
    except httpx.HTTPStatusError as exc:
        raise AsanaSyncError(f"Asana refused the webhook for {resource_gid} ({exc.response.status_code}): "
                             f"{exc.response.text}") from exc


def ensure_webhook(client: AsanaClient, resource_gid: str) -> None:
    try:
        ws = workspace_gid(client, settings.asana_portfolio_gid)
        target = target_url(resource_gid)
        if not any(w["target"] == target and w.get("active") for w in list_webhooks(client, ws, resource_gid)):
            create_webhook(client, resource_gid)
            log.info("Asana webhook created for new partner project %s", resource_gid)
    except Exception:  # noqa: BLE001 - the project is mirrored anyway; the script can register it later
        log.exception("Could not create the webhook for project %s; run `python -m scripts.sync_asana "
                      "--webhooks-only`", resource_gid)


def remove_webhooks(client: AsanaClient, resource_gid: str) -> None:
    try:
        ws = workspace_gid(client, settings.asana_portfolio_gid)
        for w in list_webhooks(client, ws, resource_gid):
            client.delete(f"/webhooks/{w['gid']}")
    except Exception:  # noqa: BLE001
        log.exception("Could not delete the webhook of project %s", resource_gid)


@dataclass
class RegisterResult:
    created: list[str] = field(default_factory=list)
    kept: list[str] = field(default_factory=list)
    deleted: list[str] = field(default_factory=list)  # webhook gids
    failed: dict[str, str] = field(default_factory=dict)


def register_all(client: AsanaClient, portfolio_gid: str) -> RegisterResult:
    """Make sure the portfolio and each of its projects has exactly one active webhook pointing here, and
    delete our webhooks on projects that are no longer in the portfolio. Safe to run again."""
    if not settings.asana_webhook_url.startswith("https://") or not settings.asana_webhook_key:
        raise AsanaSyncError("Set ASANA_WEBHOOK_URL (https://…, the public address of the API) and "
                             "ASANA_WEBHOOK_KEY in backend/.env")
    ws = workspace_gid(client, portfolio_gid)
    existing: dict[str, list[dict]] = {}
    for w in list_webhooks(client, ws):
        existing.setdefault((w.get("resource") or {}).get("gid", ""), []).append(w)
    projects = [i["gid"] for i in client.paged(f"/portfolios/{portfolio_gid}/items", "resource_type")
                if i.get("resource_type") == "project"]
    wanted = [portfolio_gid, *projects]
    result = RegisterResult()
    for gid in wanted:
        hooks = existing.pop(gid, [])
        keep = next((w for w in hooks if w.get("active") and w["target"] == target_url(gid)), None)
        for w in hooks:
            if w is not keep:  # inactive (Asana gave up), or a duplicate
                client.delete(f"/webhooks/{w['gid']}")
                result.deleted.append(w["gid"])
        if keep:
            result.kept.append(gid)
            continue
        try:
            create_webhook(client, gid, portfolio=gid == portfolio_gid)
            result.created.append(gid)
        except AsanaSyncError as exc:
            result.failed[gid] = str(exc)
            if not result.created and not result.kept:
                raise  # the very first one failed: most likely the API is not reachable, so stop here
    for hooks in existing.values():  # projects that left the portfolio
        for w in hooks:
            client.delete(f"/webhooks/{w['gid']}")
            result.deleted.append(w["gid"])
    return result


def remove_all(client: AsanaClient, portfolio_gid: str) -> list[str]:
    ws = workspace_gid(client, portfolio_gid)
    gone = []
    for w in list_webhooks(client, ws):
        client.delete(f"/webhooks/{w['gid']}")
        gone.append(w["gid"])
    return gone
