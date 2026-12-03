"""Partner-project board: tasks from the Asana mirror, grouped into columns like the Asana board views.

Nothing about the columns is hard-coded. Asana's partner boards work like this, and so does this module:

  * a tab ("area") per value of the field `Bereich` (new template) or `Art` (older projects);
  * inside a tab, one column per option of `Status - <area>` (e.g. "Status - Immobilie"), falling back to
    `Status - Aufgabe`, then `Aktion nötig?`, then the Asana section;
  * column order and colours come from the field's options as configured in Asana; tasks with no value
    land in a "no value" column first, as in Asana.

Any enum field can also be picked as the grouping, plus "section" and "partner". When someone renames,
adds or reorders a status in Asana, the board follows after the next sync.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, defer

from app.core.errors import NotFoundError
from app.models.asana import AsanaField, PartnerProject, PartnerTask

AREA_FIELDS = ("Bereich", "Art")
STATUS_PREFIX = "Status - "
FALLBACK_STATUS = "Status - Aufgabe"
ACTION_FIELD = "Aktion nötig?"
GROUP_SECTION = "section"
GROUP_PARTNER = "partner"
FIELD_PREFIX = "field:"
NO_VALUE = "__none__"  # key of the "no value" column / tab
ENUM_TYPES = {"enum", "multi_enum"}


def field_entry(task: PartnerTask, name: str) -> dict | None:
    """First filled-in custom field called `name` (a task can carry two fields with the same name)."""
    return next((f for f in task.fields or [] if f.get("name") == name), None)


def area_entry(task: PartnerTask) -> dict | None:
    for name in AREA_FIELDS:
        if entry := field_entry(task, name):
            return entry
    return None


def badges(task: PartnerTask) -> list[dict]:
    """The coloured pills shown on a card: area, its status and "Deine Aufgabe"-style action flags."""
    out: list[dict] = []
    area = area_entry(task)
    if area:
        out.append(area)
        status = field_entry(task, STATUS_PREFIX + area["value"]) or field_entry(task, FALLBACK_STATUS)
        if status:
            out.append(status)
    if action := field_entry(task, ACTION_FIELD):
        if all(b["value"] != action["value"] for b in out):
            out.append(action)
    return [{"name": b["name"], "value": b["value"], "color": b.get("color")} for b in out]


@dataclass
class Row:
    task: PartnerTask
    partner_name: str
    project_position: int

    @property
    def sort_key(self) -> tuple[int, int]:
        return self.project_position, self.task.position


def _option_order(db: Session, name: str, rows: Iterable[Row]) -> list[dict]:
    """Options of every definition called `name`, most-used definition first, de-duplicated by name.

    Only definitions actually used by the shown tasks contribute empty columns, so mixing old and new
    project templates does not flood the board with columns nobody uses.
    """
    usage = Counter(e["gid"] for r in rows for e in r.task.fields or [] if e.get("name") == name)
    defs = db.scalars(select(AsanaField).where(AsanaField.name == name)).all()
    out: list[dict] = []
    seen: set[str] = set()
    for d in sorted((d for d in defs if usage[d.gid]), key=lambda d: -usage[d.gid]):
        for o in d.options or []:
            if o["name"] not in seen:
                seen.add(o["name"])
                out.append(o)
    return out


def _has_field(db: Session, rows: list[Row], name: str) -> bool:
    return any(field_entry(r.task, name) for r in rows) or bool(
        db.scalar(select(func.count()).select_from(AsanaField).where(AsanaField.name == name)))


def _default_group(db: Session, rows: list[Row], area: str | None) -> str:
    if area and area != NO_VALUE and _has_field(db, rows, STATUS_PREFIX + area):
        return FIELD_PREFIX + STATUS_PREFIX + area
    if area is None:
        for name in AREA_FIELDS:
            if any(field_entry(r.task, name) for r in rows):
                return FIELD_PREFIX + name
    for name in (FALLBACK_STATUS, ACTION_FIELD):
        if any(field_entry(r.task, name) for r in rows):
            return FIELD_PREFIX + name
    return GROUP_SECTION


def _group_options(rows: list[Row], project: str | None) -> list[dict]:
    names = {e["name"] for r in rows for e in r.task.fields or [] if e.get("type") in ENUM_TYPES}

    def rank(n: str) -> tuple[int, str]:
        return (0 if n in AREA_FIELDS else 1 if n.startswith(STATUS_PREFIX) else 2, n.lower())

    opts = [] if project else [{"key": GROUP_PARTNER, "label": None}]
    opts.append({"key": GROUP_SECTION, "label": None})
    opts += [{"key": FIELD_PREFIX + n, "label": n} for n in sorted(names, key=rank)]
    return opts


def card(row: Row) -> dict:
    t = row.task
    return {
        "project_gid": t.project_gid, "gid": t.gid, "name": t.name, "completed": t.completed, "due_on": t.due_on,
        "assignee_name": t.assignee_name, "partner_name": row.partner_name, "num_subtasks": t.num_subtasks,
        "attachments": len(t.attachments or []), "badges": badges(t),
    }


def _area_tabs(db: Session, rows: list[Row]) -> list[dict]:
    counts: Counter[str] = Counter()
    colors: dict[str, str | None] = {}
    for r in rows:
        e = area_entry(r.task)
        key = e["value"] if e else NO_VALUE
        counts[key] += 1
        if e:
            colors.setdefault(key, e.get("color"))
    order: list[str] = []
    for name in AREA_FIELDS:
        order += [o["name"] for o in _option_order(db, name, rows) if o["name"] not in order]
    keys = sorted(counts, key=lambda k: (k == NO_VALUE, order.index(k) if k in order else len(order), k))
    return [{"value": k, "color": colors.get(k), "count": counts[k]} for k in keys]


def board(db: Session, *, project: str | None = None, area: str | None = None, group_by: str | None = None,
          q: str | None = None, status: str = "open", limit: int = 50) -> dict:
    stmt = (select(PartnerTask, PartnerProject.partner_name, PartnerProject.position)
            .join(PartnerProject, PartnerProject.gid == PartnerTask.project_gid)
            .options(defer(PartnerTask.notes)))
    if project:
        stmt = stmt.where(PartnerTask.project_gid == project)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(PartnerTask.name.ilike(like), PartnerProject.partner_name.ilike(like)))
    if status == "open":
        stmt = stmt.where(PartnerTask.completed.is_(False))
    elif status == "done":
        stmt = stmt.where(PartnerTask.completed.is_(True))
    rows = [Row(t, pn, pp) for t, pn, pp in db.execute(stmt)]

    areas = _area_tabs(db, rows)
    if area:
        rows = [r for r in rows if ((e := area_entry(r.task)) and e["value"] == area)
                or (area == NO_VALUE and not area_entry(r.task))]

    options = _group_options(rows, project)
    if not group_by or group_by not in {o["key"] for o in options}:
        group_by = _default_group(db, rows, area)
        if group_by not in {o["key"] for o in options}:  # e.g. a status field nobody has filled in yet
            options.append({"key": group_by, "label": group_by.removeprefix(FIELD_PREFIX)})

    buckets: dict[str, list[Row]] = defaultdict(list)
    meta: dict[str, dict] = {}
    if group_by == GROUP_PARTNER:
        for r in sorted(rows, key=lambda r: r.sort_key):
            buckets[r.task.project_gid].append(r)
            meta.setdefault(r.task.project_gid, {"label": r.partner_name, "color": None})
        keys = list(buckets)
    elif group_by == GROUP_SECTION:
        for r in sorted(rows, key=lambda r: r.sort_key):
            key = r.task.section_name or NO_VALUE
            buckets[key].append(r)
            meta.setdefault(key, {"label": None if key == NO_VALUE else key, "color": None})
        keys = sorted(buckets, key=lambda k: k != NO_VALUE)  # stable: keeps first-seen order otherwise
    else:
        name = group_by.removeprefix(FIELD_PREFIX)
        for r in sorted(rows, key=lambda r: r.sort_key):
            e = field_entry(r.task, name)
            key = e["value"] if e else NO_VALUE
            buckets[key].append(r)
            if e:
                meta.setdefault(key, {"label": key, "color": e.get("color")})
        option_names = []
        for o in _option_order(db, name, rows):
            option_names.append(o["name"])
            meta.setdefault(o["name"], {"label": o["name"], "color": o.get("color")})
        extra = sorted(k for k in buckets if k not in option_names and k != NO_VALUE)
        keys = ([NO_VALUE] if buckets.get(NO_VALUE) else []) + option_names + extra

    groups = [{
        "key": k,
        "label": (meta.get(k) or {}).get("label"),
        "color": (meta.get(k) or {}).get("color"),
        "total": len(buckets.get(k, [])),
        "tasks": [card(r) for r in buckets.get(k, [])[:limit]],
    } for k in keys]
    return {"total": len(rows), "area": area, "group_by": group_by, "areas": areas,
            "group_options": options, "groups": groups}


def projects(db: Session) -> list[dict]:
    counts = dict(db.execute(select(PartnerTask.project_gid, func.count())
                             .where(PartnerTask.completed.is_(False)).group_by(PartnerTask.project_gid)).all())
    totals = dict(db.execute(select(PartnerTask.project_gid, func.count()).group_by(PartnerTask.project_gid)).all())
    out = []
    for p in db.scalars(select(PartnerProject).order_by(PartnerProject.position)):
        out.append({"gid": p.gid, "name": p.name, "partner_name": p.partner_name, "started_on": p.started_on,
                    "owner_name": p.owner_name, "permalink_url": p.permalink_url, "fields": p.fields or {},
                    "open_tasks": counts.get(p.gid, 0), "total_tasks": totals.get(p.gid, 0)})
    return out


def task_detail(db: Session, project_gid: str, gid: str) -> dict:
    t = db.get(PartnerTask, (project_gid, gid))
    if t is None:
        raise NotFoundError(f"Task {gid} not found", code="task_not_found")
    p = t.project
    return {
        **card(Row(t, p.partner_name, p.position)),
        "notes": t.notes, "section_name": t.section_name, "completed_at": t.completed_at,
        "modified_at": t.modified_at, "permalink_url": t.permalink_url, "fields": t.fields or [],
        "attachment_list": t.attachments or [],
        "project": {"gid": p.gid, "name": p.name, "partner_name": p.partner_name, "owner_name": p.owner_name,
                    "permalink_url": p.permalink_url, "fields": p.fields or {}},
    }


def last_synced_at(db: Session):
    return db.scalar(select(func.max(PartnerProject.synced_at)))


def counts(db: Session) -> tuple[int, int]:
    return (db.scalar(select(func.count()).select_from(PartnerProject)) or 0,
            db.scalar(select(func.count()).select_from(PartnerTask)) or 0)
