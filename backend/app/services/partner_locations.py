"""Locations page: where partners are, what rent costs where and how big the catchment is.

Read-only analytics over the Asana mirror (app.models.asana). Everything is computed in Python from the
partner projects and their property tasks; the mirror is small enough (~120 projects, ~12k tasks).

Property tasks
--------------
FITYES rents commercial space for its partners; each candidate property is one Asana task. A task counts as
a property when it carries a `Status - Immobilie` value AND either
  * its name looks like an address ("Hauptstraße 36, 04109 Leipzig", "Gewerbepark 70"), or
  * it carries at least one property field (Studio Adresse, QM-Fläche, Kaltmiete, Preis pro QM, potentials).
Process tasks of the property phase ("Standort finden & bewerten", …) have the status but neither, so they
are not counted. The same Asana task can sit in several projects; it is counted once (first partner in
portfolio order).

Numbers
-------
Asana number fields arrive as display strings. `parse_number` accepts "520", "7.68", "12,29", "1.234,56 €",
"1,234.56", "5 160 €"; a single separator followed by exactly three digits is a thousands separator
("1.500" = 1500). Values that do not parse, are <= 0 or are implausible (rent per m² >= 200 €) count as
missing. Missing values are left out of every average / median / ratio — never counted as zero.

Per property:
  * area          = "QM-Fläche" (m²)
  * rent_month    = "Kaltmiete (mtl.)", older template "Mietpreis (+NK)"; else rent_sqm × area
  * rent_sqm      = "Preis pro QM (Kaltmiete)", older template "Preis pro QM"; else rent_month ÷ area
  * pot7/10/15    = "7min-Potential" / "10min-Potential" / "15min-Potential" (potential members within
                    7 / 10 / 15 minutes — the catchment)
  * cost_per_member = rent_month ÷ pot10 (€ base rent per month per potential member within 10 minutes)
  * signed        = status is a "Mietvertrag … unterschrieben" value (incl. "unter Vorbehalt")
  * lost          = status contains "Lost"
  * city          = city of "Studio Adresse" (or of an address-like task name): the text after the
                    5-digit postcode, else the text after the last comma.

Group metrics (totals, per federal state / cluster / city)
---------------------------------------------------------
  partners        partner projects in the group (by the portfolio columns of the project)
  properties      property tasks of those partners;  with_rent = how many have a rent per m²
  signed / lost   property tasks with a signed lease / marked lost
  rent_sqm_avg / rent_sqm_median   mean / median base rent per m² over properties with a value
  rent_month_avg, area_avg, pot7_avg, pot10_avg, pot15_avg   means over properties with a value
  cost_per_member  Σ rent_month ÷ Σ pot10 over properties that have both (a ratio of sums, so one tiny
                   catchment does not dominate the figure the way an average of ratios would)

Lost properties stay in the rent and catchment figures: they are still real market data for the region.

One partner (GET /partner-locations/projects/{gid}, `project_location`)
----------------------------------------------------------------------
The partner's own property tasks (every property task of the project, even one that is also attributed to an
earlier partner on the overview) with the same group metrics, compared with three benchmark groups: all
partners of the same federal state, of the same cluster and all partners. Benchmarks include the partner
itself and also carry medians of area, 10-min potential and per-property cost per member, so the partner's
median can be put next to each group's median. A group is null when the partner's field is not filled in.
`others` = every other property (the scatter background).
Federal state and cluster are the partner's ("Bundesland", "Regional-Cluster" on the project); the city
breakdown uses the property's city, falling back to the partner's home town ("Wohnort des Partners").
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from statistics import mean, median

from sqlalchemy import select
from sqlalchemy.orm import Session, defer

from app.core.errors import NotFoundError
from app.models.asana import PartnerProject, PartnerTask
from app.services import partner_properties
from app.services.partner_board import field_entry

STATUS_FIELD = "Status - Immobilie"
ADDRESS_FIELD = "Studio Adresse"
AREA_FIELD = "QM-Fläche"
RENT_FIELDS = ("Kaltmiete (mtl.)", "Mietpreis (+NK)")  # new template first, older template second
RENT_SQM_FIELDS = ("Preis pro QM (Kaltmiete)", "Preis pro QM")
POTENTIAL_FIELDS = {7: "7min-Potential", 10: "10min-Potential", 15: "15min-Potential"}
PROPERTY_FIELDS = {ADDRESS_FIELD, AREA_FIELD, *RENT_FIELDS, *RENT_SQM_FIELDS, *POTENTIAL_FIELDS.values()}

STATE_FIELD = "Bundesland"
CLUSTER_FIELD = "Regional-Cluster"
HOME_FIELD = "Wohnort des Partners"
NO_VALUE = "__none__"  # filter value for "field not filled in"

MAX_RENT_SQM = 200.0  # € per m² per month; anything above is a typo / wrong unit

_POSTCODE_CITY = re.compile(r"\b\d{5}\s+(?P<city>[^,\d][^,]*?)\s*(?:,|$)")
_STREET = re.compile(
    r"(stra(ß|ss)e|str\.|weg|platz|allee|ring|damm|gasse|ufer|chaussee|markt|park|bahnhof|hof|zeile|steig)"
    r"\s*\d+\s*[a-z]?\b",
    re.IGNORECASE,
)


def parse_number(value: object) -> float | None:
    """A number from an Asana display string, or None. See the module docstring for accepted formats."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return float(value)
    s = re.sub(r"[^\d,.\-]", "", str(value).replace("−", "-"))  # drop €, m², spaces, NBSP, apostrophes
    if not re.search(r"\d", s):
        return None
    negative = s.startswith("-")
    s = s.replace("-", "")
    if "," in s and "." in s:
        dec = "," if s.rfind(",") > s.rfind(".") else "."
        s = s.replace("." if dec == "," else ",", "").replace(dec, ".")
    elif "," in s or "." in s:
        parts = s.split("," if "," in s else ".")
        thousands = len(parts) > 2 or (len(parts[-1]) == 3 and parts[0] not in ("", "0"))
        s = "".join(parts) if thousands else ".".join(parts)
    try:
        v = float(s)
    except ValueError:
        return None
    return -v if negative else v


def _positive(task: PartnerTask, *names: str) -> float | None:
    """First positive number among the fields `names` (first name wins when several are filled in)."""
    for name in names:
        e = field_entry(task, name)
        v = parse_number(e.get("value")) if e else None
        if v is not None and v > 0:
            return v
    return None


def looks_like_address(text: str | None) -> bool:
    return bool(text and (_POSTCODE_CITY.search(text) or _STREET.search(text)))


def city_of(address: str | None) -> str | None:
    """City from "Street 12, 12345 City" (text after the postcode, else after the last comma)."""
    if not address:
        return None
    if m := _POSTCODE_CITY.search(address):
        return m.group("city").strip() or None
    if "," in address:
        tail = address.rsplit(",", 1)[1].strip()
        tail = re.sub(r"^\d+\s*", "", tail)
        if tail and not any(c.isdigit() for c in tail):
            return tail
    return None


def is_property(task: PartnerTask) -> bool:
    """A property card. One rule for every page: see app.services.partner_properties.is_property."""
    return partner_properties.is_property(task)


def _text(fields: dict | None, name: str) -> str | None:
    v = (fields or {}).get(name)
    v = v.strip() if isinstance(v, str) else None
    return v or None


@dataclass
class Prop:
    project_gid: str
    gid: str
    name: str
    partner_name: str
    state: str | None
    cluster: str | None
    city: str | None
    status: str | None
    status_color: str | None
    signed: bool
    lost: bool
    area: float | None
    rent_month: float | None
    rent_sqm: float | None
    pot7: float | None
    pot10: float | None
    pot15: float | None

    @property
    def cost_per_member(self) -> float | None:
        return self.rent_month / self.pot10 if self.rent_month and self.pot10 else None


def to_prop(task: PartnerTask, project: PartnerProject) -> Prop:
    area = _positive(task, AREA_FIELD)
    rent_month = _positive(task, *RENT_FIELDS)
    rent_sqm = _positive(task, *RENT_SQM_FIELDS)
    if rent_sqm is None and rent_month and area:
        rent_sqm = rent_month / area
    if rent_sqm is not None and rent_sqm >= MAX_RENT_SQM:
        rent_sqm = None
    if rent_month is None and rent_sqm and area:
        rent_month = rent_sqm * area
    status = field_entry(task, STATUS_FIELD)
    status_value = (status or {}).get("value") or None
    low = (status_value or "").lower()
    address = (field_entry(task, ADDRESS_FIELD) or {}).get("value")
    city = city_of(address) or (city_of(task.name) if looks_like_address(task.name) else None)
    pots = {k: _positive(task, name) for k, name in POTENTIAL_FIELDS.items()}
    return Prop(
        project_gid=project.gid, gid=task.gid, name=task.name, partner_name=project.partner_name,
        state=_text(project.fields, STATE_FIELD), cluster=_text(project.fields, CLUSTER_FIELD),
        city=city or _text(project.fields, HOME_FIELD),
        status=status_value, status_color=(status or {}).get("color"),
        signed=low.startswith("mietvertrag") and "unterschrieben" in low, lost="lost" in low,
        area=area, rent_month=rent_month, rent_sqm=rent_sqm, pot7=pots[7], pot10=pots[10], pot15=pots[15],
    )


def _r(v: float | None, digits: int = 2) -> float | None:
    return None if v is None else round(v, digits)


def _avg(values: Iterable[float | None]) -> float | None:
    vs = [v for v in values if v is not None]
    return mean(vs) if vs else None


def _median(values: Iterable[float | None]) -> float | None:
    vs = [v for v in values if v is not None]
    return median(vs) if vs else None


def stats(partners: int, props: list[Prop]) -> dict:
    both = [p for p in props if p.rent_month and p.pot10]
    pot_sum = sum(p.pot10 for p in both)  # type: ignore[misc]
    return {
        "partners": partners,
        "properties": len(props),
        "with_rent": sum(p.rent_sqm is not None for p in props),
        "signed": sum(p.signed for p in props),
        "lost": sum(p.lost for p in props),
        "rent_sqm_avg": _r(_avg(p.rent_sqm for p in props)),
        "rent_sqm_median": _r(_median(p.rent_sqm for p in props)),
        "rent_month_avg": _r(_avg(p.rent_month for p in props), 0),
        "area_avg": _r(_avg(p.area for p in props), 1),
        "pot7_avg": _r(_avg(p.pot7 for p in props), 0),
        "pot10_avg": _r(_avg(p.pot10 for p in props), 0),
        "pot15_avg": _r(_avg(p.pot15 for p in props), 0),
        "cost_per_member": _r(sum(p.rent_month for p in both) / pot_sum) if pot_sum else None,  # type: ignore[misc]
    }


@dataclass
class _Bucket:
    partners: dict[str, str] = field(default_factory=dict)  # gid -> partner name, insertion = portfolio order
    props: list[Prop] = field(default_factory=list)


def _groups(buckets: dict[str | None, _Bucket]) -> list[dict]:
    rows = [{"key": key, **stats(len(b.partners), b.props),
             "partner_list": [{"gid": g, "name": n} for g, n in b.partners.items()]}
            for key, b in buckets.items()]
    # biggest groups first; "no value" last
    return sorted(rows, key=lambda r: (r["key"] is None, -r["partners"], -r["properties"], (r["key"] or "").lower()))


def _matches(value: str | None, wanted: str | None) -> bool:
    if not wanted:
        return True
    return value is None if wanted == NO_VALUE else value == wanted


def _options(projects: list[PartnerProject], name: str) -> list[dict]:
    counts: dict[str | None, int] = defaultdict(int)
    for p in projects:
        counts[_text(p.fields, name)] += 1
    return [{"value": k, "partners": n}
            for k, n in sorted(counts.items(), key=lambda kv: (kv[0] is None, (kv[0] or "").lower()))]


def point(p: Prop) -> dict:
    return {
        "project_gid": p.project_gid, "gid": p.gid, "name": p.name, "partner_name": p.partner_name,
        "city": p.city, "state": p.state, "cluster": p.cluster, "status": p.status, "status_color": p.status_color,
        "signed": p.signed, "lost": p.lost, "area": _r(p.area, 1), "rent_month": _r(p.rent_month, 0),
        "rent_sqm": _r(p.rent_sqm), "pot7": _r(p.pot7, 0), "pot10": _r(p.pot10, 0), "pot15": _r(p.pot15, 0),
        "cost_per_member": _r(p.cost_per_member),
    }


def _collect(db: Session, projects: list[PartnerProject]) -> list[Prop]:
    """Property tasks of `projects`, each Asana task once (first partner in portfolio order)."""
    by_gid = {p.gid: p for p in projects}
    props: list[Prop] = []
    if by_gid:
        seen: set[str] = set()
        stmt = (select(PartnerTask).where(PartnerTask.project_gid.in_(by_gid)).options(defer(PartnerTask.notes)))
        tasks = sorted(db.scalars(stmt), key=lambda t: (by_gid[t.project_gid].position, t.position))
        for t in tasks:
            if t.gid in seen or not is_property(t):
                continue
            seen.add(t.gid)
            props.append(to_prop(t, by_gid[t.project_gid]))
    return props


def locations(db: Session, *, cluster: str | None = None, state: str | None = None) -> dict:
    all_projects = list(db.scalars(select(PartnerProject).order_by(PartnerProject.position)))
    in_cluster = [p for p in all_projects if _matches(_text(p.fields, CLUSTER_FIELD), cluster)]
    projects = [p for p in in_cluster if _matches(_text(p.fields, STATE_FIELD), state)]

    props = _collect(db, projects)

    by_state: dict[str | None, _Bucket] = defaultdict(_Bucket)
    by_cluster: dict[str | None, _Bucket] = defaultdict(_Bucket)
    by_city: dict[str | None, _Bucket] = defaultdict(_Bucket)
    with_props = {pr.project_gid for pr in props}
    for p in projects:
        by_state[_text(p.fields, STATE_FIELD)].partners[p.gid] = p.partner_name
        by_cluster[_text(p.fields, CLUSTER_FIELD)].partners[p.gid] = p.partner_name
        home = _text(p.fields, HOME_FIELD)
        if home or p.gid not in with_props:  # no home town: the partner shows up under its properties' cities
            by_city[home].partners[p.gid] = p.partner_name
    for pr in props:
        by_state[pr.state].props.append(pr)
        by_cluster[pr.cluster].props.append(pr)
        city = by_city[pr.city]
        city.props.append(pr)
        city.partners.setdefault(pr.project_gid, pr.partner_name)

    totals = stats(len(projects), props)
    totals["pot10_median"] = _r(_median(p.pot10 for p in props), 0)
    return {
        "cluster": cluster or None,
        "state": state or None,
        "clusters": _options(all_projects, CLUSTER_FIELD),
        "states": _options(in_cluster, STATE_FIELD),
        "totals": totals,
        "by_state": _groups(by_state),
        "by_cluster": _groups(by_cluster),
        "by_city": _groups(by_city),
        "points": [point(p) for p in props],
    }


def benchmark(key: str | None, partners: int, props: list[Prop]) -> dict:
    """Group metrics plus the medians the one-partner comparison needs."""
    return {
        "key": key,
        **stats(partners, props),
        "area_median": _r(_median(p.area for p in props), 1),
        "pot10_median": _r(_median(p.pot10 for p in props), 0),
        "cost_per_member_median": _r(_median(p.cost_per_member for p in props)),
    }


def project_location(db: Session, gid: str) -> dict:
    """One partner's properties compared with its federal state, its cluster and all partners."""
    all_projects = list(db.scalars(select(PartnerProject).order_by(PartnerProject.position)))
    project = next((p for p in all_projects if p.gid == gid), None)
    if project is None:
        raise NotFoundError(f"Project {gid} not found", code="project_not_found", gid=gid)

    stmt = (select(PartnerTask).where(PartnerTask.project_gid == gid).options(defer(PartnerTask.notes))
            .order_by(PartnerTask.position))
    mine: list[Prop] = []
    seen: set[str] = set()
    for t in db.scalars(stmt):
        if t.gid not in seen and is_property(t):
            seen.add(t.gid)
            mine.append(to_prop(t, project))

    everyone = _collect(db, all_projects)
    # benchmark groups: the partner's own properties replace any shared task attributed to another partner
    pool = [p for p in everyone if p.gid not in seen] + mine
    state = _text(project.fields, STATE_FIELD)
    cluster = _text(project.fields, CLUSTER_FIELD)

    def group(name: str, value: str | None) -> dict | None:
        if value is None:
            return None
        gids = {p.gid for p in all_projects if _text(p.fields, name) == value}
        return benchmark(value, len(gids), [p for p in pool if p.project_gid in gids])

    return {
        "project": {
            "gid": project.gid, "name": project.name, "partner_name": project.partner_name,
            "home_town": _text(project.fields, HOME_FIELD), "state": state, "cluster": cluster,
        },
        "partner": benchmark(project.partner_name, 1, mine),
        "state": group(STATE_FIELD, state),
        "cluster": group(CLUSTER_FIELD, cluster),
        "overall": benchmark(None, len(all_projects), pool),
        "points": [point(p) for p in mine],
        "others": [point(p) for p in everyone if p.gid not in seen],
    }
