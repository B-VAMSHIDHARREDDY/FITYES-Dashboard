"""Partner projects: the project cards of the Properties page and the header of the project detail page.

One Asana project per partner (portfolio "Alle Partner"). Everything is derived from the Asana mirror,
reusing the rules of the other partner pages so the numbers agree everywhere:

  * phase                  the partner's phase from the Overview (app.services.partner_overview);
  * open / overdue / waiting  open tasks; open with `due_on` before today; open and marked "Deine Aufgabe"
                           (the same definitions as the Overview KPIs);
  * properties             property tasks by THE property rule (app.services.partner_properties); the "best"
                           status is the furthest along in Asana's option order that is not lost (a lost
                           status only when every property is lost); signed = any lease signed;
  * comments               every comment on the project's tasks (as on the Communications page);
  * opening date           "Tag der Eröffnung" on any task: the next upcoming date, else the latest past one;
  * last activity          latest task `modified_at` or comment `created_at`;
  * city / state / cluster the portfolio columns "Wohnort des Partners", "Bundesland", "Regional-Cluster".
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer

from app.core.errors import NotFoundError
from app.models.asana import PartnerComment, PartnerProject, PartnerTask
from app.services import partner_overview, partner_properties
from app.services.partner_board import NO_VALUE, field_entry, last_synced_at

CITY_FIELD = "Wohnort des Partners"
STATE_FIELD = "Bundesland"
CLUSTER_FIELD = "Regional-Cluster"

SORTS = ("recent", "name", "start", "overdue")
DEFAULT_PAGE_SIZE = 12


def _activity_key(item: dict) -> tuple:
    last: datetime | None = item["last_activity_at"]
    return (last is None, -(last.timestamp() if last else 0), item["position"])


def _sort(items: list[dict], sort: str) -> list[dict]:
    if sort == "name":
        return sorted(items, key=lambda i: (i["partner_name"].casefold(), i["position"]))
    if sort == "start":  # newest partner first
        return sorted(items, key=lambda i: (i["started_on"] is None, -(i["started_on"] or date.min).toordinal(),
                                            i["position"]))
    if sort == "overdue":
        return sorted(items, key=lambda i: (-i["overdue"], -i["open_tasks"], i["position"]))
    return sorted(items, key=_activity_key)


def _matches(item: dict, needle: str) -> bool:
    hay = (item["partner_name"], item["name"], item["city"], item["federal_state"], item["cluster"],
           item["owner_name"])
    return any(needle in h.casefold() for h in hay if h)


def _summaries(db: Session, today: date, project: str | None = None) -> tuple[list[dict], list[dict]]:
    """(one summary per project in portfolio order, phases in journey order with colours)."""
    stmt = select(PartnerProject).order_by(PartnerProject.position)
    if project:
        stmt = stmt.where(PartnerProject.gid == project)
    projects = db.scalars(stmt).all()
    if not projects:
        return [], []

    # phase of every partner: exactly the Overview's rule
    ov = partner_overview.overview(db, today=today)
    phase_of: dict[str, tuple[str, str | None]] = {}
    phases = []
    for ph in ov["phases"]:
        phases.append({"value": ph["value"], "color": ph["color"]})
        for p in ph["partners"]:
            phase_of[p["gid"]] = (ph["value"], ph["color"])

    # tasks: counts, opening dates, last change
    open_n: Counter[str] = Counter()
    overdue_n: Counter[str] = Counter()
    waiting_n: Counter[str] = Counter()
    done_n: Counter[str] = Counter()
    last: dict[str, datetime] = {}
    openings: dict[str, list[date]] = defaultdict(list)
    tstmt = select(PartnerTask).options(defer(PartnerTask.notes))
    if project:
        tstmt = tstmt.where(PartnerTask.project_gid == project)
    for t in db.scalars(tstmt):
        g = t.project_gid
        if t.modified_at and (g not in last or t.modified_at > last[g]):
            last[g] = t.modified_at
        if (op := field_entry(t, partner_overview.OPENING_FIELD)) and (day := partner_properties.parse_day(op.get("value"))):
            openings[g].append(day)
        if t.completed:
            done_n[g] += 1
            continue
        open_n[g] += 1
        if t.due_on and t.due_on < today:
            overdue_n[g] += 1
        if partner_overview.waits_on_partner(t):
            waiting_n[g] += 1

    # comments
    cstmt = select(PartnerComment.project_gid, func.count(), func.max(PartnerComment.created_at)).group_by(
        PartnerComment.project_gid)
    if project:
        cstmt = cstmt.where(PartnerComment.project_gid == project)
    comments: dict[str, int] = {}
    for g, n, at in db.execute(cstmt):
        comments[g] = n
        if at and (g not in last or at > last[g]):
            last[g] = at

    # properties: the Properties page's rule and status order
    props = partner_properties.properties(db, project=project, state="all")
    rank = {s["value"]: i for i, s in enumerate(props["statuses"])}
    by_project: dict[str, list[dict]] = defaultdict(list)
    for it in props["items"]:
        by_project[it["project_gid"]].append(it)

    out = []
    for p in projects:
        items = by_project.get(p.gid, [])
        rent = _rent(items)
        live = [i for i in items if i["stage"] != "lost"] or items
        best = max(live, key=lambda i: (rank.get(i["status"] or NO_VALUE, -1), i["status"] is not None), default=None)
        days = sorted(openings.get(p.gid, []))
        upcoming = [d for d in days if d >= today]
        phase, phase_color = phase_of.get(p.gid, (NO_VALUE, None))
        fields = p.fields or {}
        out.append({
            "gid": p.gid, "name": p.name, "partner_name": p.partner_name, "started_on": p.started_on,
            "owner_name": p.owner_name, "permalink_url": p.permalink_url,
            "city": fields.get(CITY_FIELD) or None, "federal_state": fields.get(STATE_FIELD) or None,
            "cluster": fields.get(CLUSTER_FIELD) or None,
            "phase": None if phase == NO_VALUE else phase, "phase_color": phase_color,
            "open_tasks": open_n[p.gid], "overdue": overdue_n[p.gid], "waiting_on_partner": waiting_n[p.gid],
            "done_tasks": done_n[p.gid],
            "properties": len(items),
            "property_status": best["status"] if best else None,
            "property_status_color": best["status_color"] if best else None,
            "property_stage": best["stage"] if best else None,
            "signed": sum(1 for i in items if i["stage"] == "signed"),
            **rent,
            "comments": comments.get(p.gid, 0),
            "opening_on": upcoming[0] if upcoming else (days[-1] if days else None),
            "last_activity_at": last.get(p.gid),
            "position": p.position,
        })
    return out, phases


def _rent(items: list[dict]) -> dict:
    """Rent figures of one project, from its properties (Properties page parsing).

    * signed lease (the partner's studio): monthly base rent, €/m², rent-free months, conversion costs;
    * still searching: the monthly-rent range and average €/m² of the candidate spaces that aren't lost.
    """
    signed = [i for i in items if i["stage"] == "signed"]
    candidates = [i for i in items if i["stage"] not in ("signed", "lost")]

    def total(rows: list[dict], key: str) -> float | None:
        vals = [r[key] for r in rows if r.get(key) is not None]
        return round(sum(vals), 2) if vals else None

    def avg(rows: list[dict], key: str) -> float | None:
        vals = [r[key] for r in rows if r.get(key) is not None]
        return round(sum(vals) / len(vals), 2) if vals else None

    rents = [i["rent_month"] for i in candidates if i.get("rent_month") is not None]
    monthly = total(signed, "rent_month")
    return {
        "rent_month": monthly,
        "rent_year": round(monthly * 12, 2) if monthly is not None else None,
        "rent_price_per_sqm": avg(signed, "price_per_sqm") if signed else avg(candidates, "price_per_sqm"),
        "rent_free_months": total(signed, "rent_free_months"),
        "conversion_costs": total(signed, "conversion_costs"),
        "candidate_rent_min": min(rents) if rents else None,
        "candidate_rent_max": max(rents) if rents else None,
    }


def projects(db: Session, *, q: str | None = None, phase: str | None = None, sort: str = "recent", page: int = 1,
             page_size: int = DEFAULT_PAGE_SIZE, today: date | None = None) -> dict:
    """Project cards, filtered (search, phase), sorted and paged. `phases` counts cover the search scope."""
    today = today or date.today()
    items, phase_order = _summaries(db, today)
    if q and (needle := " ".join(q.split()).casefold()):
        items = [i for i in items if _matches(i, needle)]

    counts = Counter(i["phase"] or NO_VALUE for i in items)
    phases = [{**ph, "count": counts[ph["value"]]} for ph in phase_order]
    if counts[NO_VALUE] and not any(ph["value"] == NO_VALUE for ph in phases):
        phases.append({"value": NO_VALUE, "color": None, "count": counts[NO_VALUE]})

    if phase:
        items = [i for i in items if (i["phase"] or NO_VALUE) == phase]
    items = _sort(items, sort)
    total = len(items)
    start = (page - 1) * page_size
    return {"total": total, "page": page, "page_size": page_size, "items": items[start:start + page_size],
            "phases": phases, "last_synced_at": last_synced_at(db)}


def project_detail(db: Session, gid: str, *, today: date | None = None) -> dict:
    """One project's header: the card data, every portfolio column and the KPI numbers."""
    today = today or date.today()
    items, _ = _summaries(db, today, project=gid)
    if not items:
        raise NotFoundError(f"Project {gid} not found", code="project_not_found")
    item = items[0]
    project = db.get(PartnerProject, gid)
    return {
        **item,
        "fields": {k: str(v) for k, v in (project.fields or {}).items() if v not in (None, "")},
        "kpis": {"open_tasks": item["open_tasks"], "overdue": item["overdue"],
                 "waiting_on_partner": item["waiting_on_partner"], "properties": item["properties"],
                 "signed": item["signed"], "comments": item["comments"],
                 "rent_month": item["rent_month"], "rent_year": item["rent_year"],
                 "rent_price_per_sqm": item["rent_price_per_sqm"]},
        "last_synced_at": last_synced_at(db),
    }
