"""Overview page (/): where every partner stands and what needs attention today.

Everything is computed from the Asana mirror (app.models.asana), nothing is stored:

  * KPIs: partners, open / overdue tasks, tasks waiting on the partner ("Deine Aufgabe"), properties.
  * Phase of each partner: the first area (value of `Bereich`, in Asana's option order) that still has
    open tasks. Leftovers of an area do not hold a partner back once the next area already shows progress
    (a completed task there, or found properties in "Immobilie"): a partner viewing properties is in the
    property phase even if one onboarding task is still open. Older-template projects have no `Bereich`;
    their `Art` value "Startaufgabe" counts as the first area, "Immobilie" (and any `Status - Immobilie`)
    as the property area.
  * Property funnel: property tasks per `Status - Immobilie` value, in Asana's option order.
  * Upcoming openings (`Tag der Eröffnung`), partners with the most overdue tasks, recent comments and
    recently completed tasks.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, defer

from app.models.asana import AsanaField, PartnerComment, PartnerProject, PartnerTask
from app.services import partner_properties
from app.services.partner_board import ACTION_FIELD, FALLBACK_STATUS, NO_VALUE, STATUS_PREFIX, area_entry, field_entry, last_synced_at

AREA_FIELD = "Bereich"
OLD_AREA_FIELD = "Art"
PROPERTY_AREA = "Immobilie"
PROPERTY_STATUS = STATUS_PREFIX + PROPERTY_AREA
OPENING_FIELD = "Tag der Eröffnung"
ADDRESS_FIELD = "Studio Adresse"
PARTNER_ACTION = "Deine Aufgabe"  # value of "Aktion nötig?" (older template: "Status - Aufgabe")
# Fields only property cards carry (new and older template names).
PROPERTY_FIELDS = (ADDRESS_FIELD, "QM-Fläche", "Kaltmiete (mtl.)", "Mietpreis (+NK)", "Preis pro QM (Kaltmiete)",
                   "Preis pro QM", "Nebenkosten pro QM (mtl.)", "Umbaukosten", "Mietfreie Monate", "7min-Potential",
                   "10min-Potential", "15min-Potential", OPENING_FIELD)
# Phases a partner walks through when `Bereich` has no definition yet (empty mirror, renamed field).
DEFAULT_PHASES = ["Dein Start", "Immobilie", "Finanzierung & Leasing", "Umbau", "Eröffnung", "Livebetrieb"]
NOT_A_PHASE = {"Studio Daten"}  # a Bereich tab holding studio master data, not a step of the journey
OLD_START_ART = "Startaufgabe"  # older template: onboarding tasks (`Art`), i.e. the first phase
# "12345 City" after a street: names of property cards are usually the address.
ADDRESS_RE = re.compile(r"\b\d{5}\s+\w")

# The Desk shows 6 rows of each list and scrolls inside the card for the rest.
ATTENTION_LIMIT = 20
OPENINGS_LIMIT = 8
COMMENTS_LIMIT = 20
COMPLETED_LIMIT = 20


def _enum_options(db: Session, name: str, tasks: list[PartnerTask]) -> list[dict]:
    """Options of every definition called `name` (most-used first), de-duplicated by option name."""
    usage = Counter(e.get("gid") for t in tasks for e in t.fields or [] if e.get("name") == name)
    defs = db.scalars(select(AsanaField).where(AsanaField.name == name)).all()
    out: list[dict] = []
    seen: set[str] = set()
    for d in sorted(defs, key=lambda d: -usage[d.gid]):
        for o in d.options or []:
            if o.get("name") and o["name"] not in seen:
                seen.add(o["name"])
                out.append({"name": o["name"], "color": o.get("color")})
    return out


def is_property(task: PartnerTask) -> bool:
    """A property card. One rule for every page: see app.services.partner_properties.is_property."""
    return partner_properties.is_property(task)


def waits_on_partner(task: PartnerTask) -> bool:
    return any((e := field_entry(task, n)) and e.get("value") == PARTNER_ACTION for n in (ACTION_FIELD, FALLBACK_STATUS))


def _status_kind(value: str) -> str:
    v = value.lower()
    if "lost" in v:
        return "lost"
    if "unterschrieben" in v:
        return "signed"
    return "pipeline"


def _iso_day(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


@dataclass
class _Partner:
    project: PartnerProject
    open_tasks: int = 0
    overdue: int = 0
    oldest_due: date | None = None
    waiting: int = 0
    open_by_phase: Counter = field(default_factory=Counter)
    progress_by_phase: set = field(default_factory=set)
    any_by_phase: set = field(default_factory=set)
    open_unphased: int = 0
    phase: str = NO_VALUE


RENT_LEASES_LIMIT = 5


def rent_summary(db: Session) -> dict:
    """What FITYES partners pay or are about to pay in base rent (EUR), from the property cards.

    * signed: leases signed (the partners' studios) — monthly and yearly total, average €/m², conversion
      costs and rent-free months agreed;
    * pipeline: spaces still being worked on (open, not signed or lost) — what they would cost per month,
      split out for the ones already in negotiation;
    * leases: the signed leases, most expensive first.
    Missing numbers are left out of sums and averages (Asana cards often lack them).
    """
    items = partner_properties.properties(db, state="all")["items"]
    signed = [i for i in items if i["stage"] == "signed"]
    pipeline = [i for i in items if i["stage"] in ("search", "viewing", "negotiation") and not i["completed"]]
    negotiation = [i for i in pipeline if i["stage"] == "negotiation"]

    def vals(rows: list[dict], key: str) -> list[float]:
        return [r[key] for r in rows if r.get(key) is not None]

    def total(rows: list[dict], key: str) -> float:
        return round(sum(vals(rows, key)), 2)

    def avg(rows: list[dict], key: str) -> float | None:
        v = vals(rows, key)
        return round(sum(v) / len(v), 2) if v else None

    def per_sqm(rows: list[dict]) -> float | None:
        """Area-weighted €/m² (Σ rent ÷ Σ area), so a big space weighs more than a small one."""
        sized = [r for r in rows if r.get("rent_month") is not None and r.get("area_sqm")]
        area = sum(r["area_sqm"] for r in sized)
        return round(sum(r["rent_month"] for r in sized) / area, 2) if area else avg(rows, "price_per_sqm")

    monthly = total(signed, "rent_month")
    leases = sorted((i for i in signed if i.get("rent_month") is not None), key=lambda i: -i["rent_month"])
    return {
        "signed_monthly": monthly,
        "signed_yearly": round(monthly * 12, 2),
        "signed_with_rent": len(vals(signed, "rent_month")),
        "signed_price_per_sqm": per_sqm(signed),
        "signed_area_sqm": total(signed, "area_sqm"),
        "signed_conversion_costs": total(signed, "conversion_costs"),
        "signed_rent_free_months": total(signed, "rent_free_months"),
        "pipeline_monthly": total(pipeline, "rent_month"),
        "pipeline_with_rent": len(vals(pipeline, "rent_month")),
        "pipeline_price_per_sqm": per_sqm(pipeline),
        "negotiation_monthly": total(negotiation, "rent_month"),
        "negotiation_count": len(negotiation),
        "leases": [{"project_gid": i["project_gid"], "gid": i["gid"], "partner_name": i["partner_name"],
                    "address": i["address"], "rent_month": i["rent_month"], "price_per_sqm": i["price_per_sqm"],
                    "area_sqm": i["area_sqm"]} for i in leases[:RENT_LEASES_LIMIT]],
    }


def overview(db: Session, *, today: date | None = None) -> dict:
    today = today or date.today()
    week_end = today + timedelta(days=7)

    projects = db.scalars(select(PartnerProject).order_by(PartnerProject.position)).all()
    tasks = db.scalars(select(PartnerTask).options(defer(PartnerTask.notes))).all()
    partners = {p.gid: _Partner(p) for p in projects}

    # ---- phase order from the Bereich options as configured in Asana ----
    area_options = _enum_options(db, AREA_FIELD, tasks)
    phases = [o for o in area_options if o["name"] not in NOT_A_PHASE] or [{"name": n, "color": None} for n in DEFAULT_PHASES]
    phase_names = [o["name"] for o in phases]
    phase_colors = {o["name"]: o["color"] for o in phases}
    property_phase = PROPERTY_AREA if PROPERTY_AREA in phase_names else None

    def task_phase(t: PartnerTask) -> str | None:
        e = area_entry(t)
        if e and e.get("value") in phase_names:
            phase_colors.setdefault(e["value"], e.get("color"))
            return e["value"]
        if e and e.get("name") == OLD_AREA_FIELD and e.get("value") == OLD_START_ART:
            return phase_names[0]
        if field_entry(t, PROPERTY_STATUS):
            return property_phase
        for name in phase_names:  # e.g. a task carrying "Status - Umbau" but no Bereich
            if field_entry(t, STATUS_PREFIX + name):
                return name
        return None

    # ---- one pass over the tasks ----
    open_tasks = overdue = due_week = waiting = 0
    properties: list[PartnerTask] = []
    openings: list[dict] = []
    completed: list[PartnerTask] = []
    for t in tasks:
        p = partners.get(t.project_gid)
        if p is None:
            continue
        ph = task_phase(t)
        prop = is_property(t)
        if prop:
            properties.append(t)
        if ph:
            p.any_by_phase.add(ph)
            if t.completed or prop:
                p.progress_by_phase.add(ph)
        if (op := field_entry(t, OPENING_FIELD)) and (day := _iso_day(op.get("value"))) and day >= today:
            addr = field_entry(t, ADDRESS_FIELD)
            openings.append({"project_gid": t.project_gid, "task_gid": t.gid, "task_name": t.name,
                             "partner_name": p.project.partner_name, "owner_name": p.project.owner_name,
                             "address": (addr or {}).get("value") or t.name, "date": day})
        if t.completed:
            if t.completed_at:
                completed.append(t)
            continue
        open_tasks += 1
        p.open_tasks += 1
        if ph:
            p.open_by_phase[ph] += 1
        else:
            p.open_unphased += 1
        if t.due_on and t.due_on < today:
            overdue += 1
            p.overdue += 1
            p.oldest_due = min(p.oldest_due or t.due_on, t.due_on)
        elif t.due_on and t.due_on <= week_end:
            due_week += 1
        if waits_on_partner(t):
            waiting += 1
            p.waiting += 1

    # ---- phase of each partner ----
    by_phase: dict[str, list[_Partner]] = defaultdict(list)
    for p in partners.values():
        current = None
        for i, name in enumerate(phase_names):
            if not p.open_by_phase[name]:
                continue
            nxt = phase_names[i + 1] if i + 1 < len(phase_names) else None
            if nxt and nxt in p.progress_by_phase and any(p.open_by_phase[n] for n in phase_names[i + 1:]):
                continue  # leftovers: the partner has already moved on
            current = name
            break
        if current is None and not p.open_tasks:  # everything done: the furthest phase reached
            current = next((n for n in reversed(phase_names) if n in p.any_by_phase), None)
        p.phase = current or NO_VALUE
        by_phase[p.phase].append(p)

    def ref(p: _Partner) -> dict:
        return {"gid": p.project.gid, "partner_name": p.project.partner_name, "owner_name": p.project.owner_name,
                "open_tasks": p.open_tasks, "overdue": p.overdue}

    phase_out = [{"value": n, "color": phase_colors.get(n), "count": len(by_phase[n]),
                  "partners": [ref(p) for p in by_phase[n]]} for n in phase_names]
    if by_phase.get(NO_VALUE):
        phase_out.append({"value": NO_VALUE, "color": None, "count": len(by_phase[NO_VALUE]),
                          "partners": [ref(p) for p in by_phase[NO_VALUE]]})

    # ---- property funnel ----
    status_counts: Counter[str] = Counter()
    status_open: Counter[str] = Counter()
    status_colors: dict[str, str | None] = {}
    for t in properties:
        e = field_entry(t, PROPERTY_STATUS)
        status_counts[e["value"]] += 1
        status_colors.setdefault(e["value"], e.get("color"))
        if not t.completed:
            status_open[e["value"]] += 1
    funnel = [{"value": o["name"], "color": o["color"] or status_colors.get(o["name"]), "kind": _status_kind(o["name"]),
               "count": status_counts[o["name"]], "open": status_open[o["name"]]}
              for o in _enum_options(db, PROPERTY_STATUS, tasks)]
    known = {f["value"] for f in funnel}
    funnel += [{"value": v, "color": status_colors.get(v), "kind": _status_kind(v), "count": status_counts[v],
                "open": status_open[v]} for v in sorted(status_counts) if v not in known]
    signed = sum(f["count"] for f in funnel if f["kind"] == "signed")
    in_pipeline = sum(f["open"] for f in funnel if f["kind"] == "pipeline")

    # ---- needs attention ----
    attention = sorted((p for p in partners.values() if p.overdue),
                       key=lambda p: (-p.overdue, p.oldest_due or today, p.project.position))
    attention_out = [{**ref(p), "phase": None if p.phase == NO_VALUE else p.phase, "phase_color": phase_colors.get(p.phase),
                      "oldest_due_on": p.oldest_due, "waiting_on_partner": p.waiting} for p in attention[:ATTENTION_LIMIT]]

    # ---- activity ----
    task_names = {(t.project_gid, t.gid): t.name for t in tasks}
    comments = db.scalars(select(PartnerComment).order_by(PartnerComment.created_at.desc(), PartnerComment.gid)
                          .limit(COMMENTS_LIMIT * 3)).all()
    comments_out = []
    for c in comments:
        p = partners.get(c.project_gid)
        name = task_names.get((c.project_gid, c.task_gid))
        if p is None or name is None:
            continue
        comments_out.append({"gid": c.gid, "project_gid": c.project_gid, "task_gid": c.task_gid, "task_name": name,
                             "partner_name": p.project.partner_name, "author_name": c.author_name, "text": c.text,
                             "created_at": c.created_at})
        if len(comments_out) == COMMENTS_LIMIT:
            break
    completed.sort(key=lambda t: t.completed_at, reverse=True)
    completed_out = []
    for t in completed[:COMPLETED_LIMIT]:
        e = area_entry(t)
        completed_out.append({"project_gid": t.project_gid, "gid": t.gid, "name": t.name,
                              "partner_name": partners[t.project_gid].project.partner_name,
                              "completed_at": t.completed_at, "assignee_name": t.assignee_name,
                              "area": e["value"] if e else None, "area_color": e.get("color") if e else None})

    openings.sort(key=lambda o: (o["date"], o["partner_name"]))

    return {
        "today": today,
        "last_synced_at": last_synced_at(db),
        "kpis": {
            "partners": len(partners),
            "active_partners": sum(1 for p in partners.values() if p.open_tasks),
            "open_tasks": open_tasks,
            "overdue_tasks": overdue,
            "partners_overdue": len(attention),
            "due_this_week": due_week,
            "waiting_on_partner": waiting,
            "properties": len(properties),
            "properties_in_pipeline": in_pipeline,
            "signed_leases": signed,
            "upcoming_openings": len(openings),
        },
        "rent": rent_summary(db),
        "phases": phase_out,
        "property_funnel": funnel,
        "openings": openings[:OPENINGS_LIMIT],
        "attention": attention_out,
        "recent_comments": comments_out,
        "recently_completed": completed_out,
    }
