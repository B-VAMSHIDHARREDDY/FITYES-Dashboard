"""Properties page: every commercial property FITYES is trying to rent for a partner, from the Asana mirror.

Detecting a property task
-------------------------
Asana has no "property" object: a property is a task in a partner project. The same area also holds the
template's to-do tasks ("Standort einreichen", "Kriterien zum Mietvertrag", …) which carry the same status
field, so the status alone is not enough. A task counts as a property when BOTH hold:

  1. it belongs to the property area: it has a "Status - Immobilie" value, or its area field
     ("Bereich", older template "Art") is "Immobilie"; and
  2. it describes a concrete object: it carries at least one property field (PROPERTY_FIELDS: "Studio Adresse",
     "QM-Fläche", "Kaltmiete (mtl.)", "Mietpreis (+NK)", "Preis pro QM …", "Link zum Inserat", the
     potentials, …) or its name looks like an address (a German postal code followed by a place name, or
     "<street> <house number>," / "<…straße> <house number>").

Field names are matched ignoring case and repeated spaces. Numbers are Asana display strings and are parsed
defensively (thousands separators, "," or "." decimals, currency signs and units); a missing or unreadable
number is null. Price per m² falls back to rent / area, rent to price × area.

Status order and colours come from the "Status - Immobilie" field definitions (several definitions share that
name across old and new templates: they are merged by option name, most-used definition first).
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import String, cast, func, select
from sqlalchemy.orm import Session, defer

from app.models.asana import AsanaField, PartnerComment, PartnerProject, PartnerTask
from app.services.partner_board import NO_VALUE, STATUS_PREFIX, area_entry

PROPERTY_AREA = "Immobilie"
STATUS_FIELD = STATUS_PREFIX + PROPERTY_AREA

# field names per figure, newest template first
F_ADDRESS = ("Studio Adresse", "Adresse", "Immobilien-Adresse")
F_AREA = ("QM-Fläche", "QM Fläche", "Fläche (qm)", "Fläche")
F_RENT = ("Kaltmiete (mtl.)", "Kaltmiete", "Mietpreis (+NK)", "Mietpreis")
F_PRICE = ("Preis pro QM (Kaltmiete)", "Preis pro QM")
F_SERVICE = ("Nebenkosten pro QM (mtl.)", "Nebenkosten pro QM")
F_CONVERSION = ("Umbaukosten",)
F_RENT_FREE = ("Mietfreie Monate",)
F_POT7 = ("7min-Potential",)
F_POT10 = ("10min-Potential",)
F_POT15 = ("15min-Potential",)
F_OPENING = ("Tag der Eröffnung",)
F_LISTING = ("Link zum Inserat", "Inserat")
PROPERTY_FIELDS = (F_ADDRESS + F_AREA + F_RENT + F_PRICE + F_SERVICE + F_RENT_FREE + F_POT7 + F_POT10 + F_POT15
                   + F_LISTING)

STAGES = ("search", "viewing", "negotiation", "signed", "lost")
SORTS = ("recent", "rent", "area", "price_per_sqm", "potential", "status")
STATES = ("active", "lost", "all")

_POSTAL_RE = re.compile(r"(?<!\d)(\d{5})\s+([A-Za-zÄÖÜäöüß][^,;\n]*)")
_HOUSE_NO = r"\d{1,4}\s?[a-zA-Z]?(?:\s*[-–/]\s*\d{1,4}\s?[a-zA-Z]?)?"
_STREET_RE = re.compile(rf"^([A-Za-zÄÖÜäöüß][\w .'’\-ÄÖÜäöüß]*?)\s+{_HOUSE_NO}\s*(,|$)")
_STREET_SUFFIX = re.compile(
    r"(stra(ß|ss)e|str\.?|weg|platz|allee|ring|gasse|damm|ufer|chaussee|markt|park|steig|pfad|hof|zeile|"
    r"promenade|kai|wall|graben|feld|berg)$", re.I)
_NUMBER_RE = re.compile(r"-?\d[\d.,'’ ]*")
_URL_RE = re.compile(r"https?://\S+")


def _norm(name: str) -> str:
    return " ".join(name.split()).casefold()


def stage_of(status: str | None) -> str:
    """Pipeline stage of a "Status - Immobilie" value, by wording, so renamed options still land sensibly."""
    s = (status or "").casefold()
    if "lost" in s or "verloren" in s or "abgesagt" in s:
        return "lost"
    if "unterschrieben" in s:
        return "signed"
    if "verhandlung" in s or "vertragsentwurf" in s or "umbaukosten" in s:
        return "negotiation"
    if "besichtigung" in s:
        return "viewing"
    return "search"


def parse_number(value: str | None) -> float | None:
    """First number in an Asana display string: "520", "7.68", "1.234,56 €", "5,160", "12,29", "ca. 450 m²"."""
    if not value:
        return None
    m = _NUMBER_RE.search(str(value))
    if not m:
        return None
    s = re.sub(r"[ '’]", "", m.group()).rstrip(".,")
    neg = s.startswith("-")
    s = s.lstrip("-")
    if "," in s and "." in s:  # the later one is the decimal separator
        dec = "," if s.rfind(",") > s.rfind(".") else "."
        s = s.replace("." if dec == "," else ",", "").replace(dec, ".")
    elif "," in s or "." in s:
        sep = "," if "," in s else "."
        head, _, tail = s.rpartition(sep)
        if s.count(sep) > 1 or (len(tail) == 3 and head and head != "0"):
            s = s.replace(sep, "")  # thousands separators: "1.234", "1,234,567"
        else:
            s = s.replace(sep, ".")
    try:
        n = float(s)
    except ValueError:
        return None
    return -n if neg else n


def parse_day(value: str | None) -> date | None:
    if not value:
        return None
    v = value.strip()
    try:
        return date.fromisoformat(v[:10])
    except ValueError:
        pass
    m = re.match(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", v)
    if m:
        try:
            return date(int(m[3]), int(m[2]), int(m[1]))
        except ValueError:
            return None
    return None


def split_address(address: str) -> tuple[str | None, str | None, str | None]:
    """(street, postal code, city) from "Obergath 154, 47805 Krefeld-Fischeln"; parts not found are None."""
    m = _POSTAL_RE.search(address)
    if not m:
        head, sep, tail = address.rpartition(",")
        city = tail.strip(" ;-") if sep else ""
        if city and not any(c.isdigit() for c in city):  # "Am Markt 3a, Köln"
            return head.strip(" ,;-") or None, None, city
        return (address.strip(" ,") or None), None, None
    street = address[: m.start()].strip(" ,;-") or None
    return street, m.group(1), m.group(2).strip(" ,;-") or None


def looks_like_address(text: str) -> bool:
    t = " ".join(text.split())
    if _POSTAL_RE.search(t):
        return True
    m = _STREET_RE.match(t)
    if not m:
        return False
    return m.group(2) == "," or bool(_STREET_SUFFIX.search(m.group(1).split()[-1]))


def _fields(task: PartnerTask) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for e in task.fields or []:
        if e.get("name") and e.get("value") not in (None, ""):
            out.setdefault(_norm(e["name"]), e)
    return out


def _pick(fields: dict[str, dict], names: Iterable[str]) -> dict | None:
    return next((fields[k] for n in names if (k := _norm(n)) in fields), None)


def _value(fields: dict[str, dict], names: Iterable[str]) -> str | None:
    e = _pick(fields, names)
    return str(e["value"]).strip() if e else None


def is_property(task: PartnerTask) -> bool:
    """See the module docstring."""
    fields = _fields(task)
    area = area_entry(task)
    in_area = _norm(STATUS_FIELD) in fields or bool(area and _norm(str(area.get("value", ""))) == _norm(PROPERTY_AREA))
    if not in_area:
        return False
    return _pick(fields, PROPERTY_FIELDS) is not None or looks_like_address(task.name or "")


@dataclass
class _Prop:
    item: dict
    position: tuple[int, int]
    status_gid: str | None


def _item(task: PartnerTask, project: PartnerProject, comments: int) -> _Prop:
    f = _fields(task)
    address = _value(f, F_ADDRESS) or " ".join((task.name or "").split())
    street, postal, city = split_address(address)
    status = _pick(f, (STATUS_FIELD,))
    area = parse_number(_value(f, F_AREA))
    rent = parse_number(_value(f, F_RENT))
    price = parse_number(_value(f, F_PRICE))
    if price is None and rent is not None and area:
        price = round(rent / area, 2)
    if rent is None and price is not None and area:
        rent = round(price * area, 2)
    listing = _value(f, F_LISTING)
    url = _URL_RE.search(listing) if listing else None
    return _Prop(
        item={
            "project_gid": task.project_gid, "gid": task.gid, "name": task.name,
            "partner_name": project.partner_name, "partner_manager": project.owner_name,
            "address": address, "street": street, "postal_code": postal, "city": city,
            "status": status["value"] if status else None, "status_color": status.get("color") if status else None,
            "stage": stage_of(status["value"] if status else None),
            "area_sqm": area, "rent_month": rent, "price_per_sqm": price,
            "service_charges_per_sqm": parse_number(_value(f, F_SERVICE)),
            "conversion_costs": parse_number(_value(f, F_CONVERSION)),
            "rent_free_months": parse_number(_value(f, F_RENT_FREE)),
            "potential_7": parse_number(_value(f, F_POT7)),
            "potential_10": parse_number(_value(f, F_POT10)),
            "potential_15": parse_number(_value(f, F_POT15)),
            "opening_on": parse_day(_value(f, F_OPENING)),
            "listing_url": url.group().rstrip(".,;)") if url else None,
            "attachments": len(task.attachments or []), "comments": comments,
            "due_on": task.due_on, "assignee_name": task.assignee_name, "completed": task.completed,
            "modified_at": task.modified_at, "permalink_url": task.permalink_url,
        },
        position=(project.position, task.position),
        status_gid=status.get("gid") if status else None,
    )


def _status_order(db: Session, props: list[_Prop]) -> list[dict]:
    """Options of every "Status - Immobilie" definition, most-used first, merged by name (Asana order)."""
    usage = Counter(p.status_gid for p in props if p.status_gid)
    defs = db.scalars(select(AsanaField).where(func.lower(AsanaField.name) == STATUS_FIELD.lower())).all()
    out: list[dict] = []
    seen: set[str] = set()
    for d in sorted(defs, key=lambda d: -usage[d.gid]):
        for o in d.options or []:
            if o.get("name") and o["name"] not in seen:
                seen.add(o["name"])
                out.append({"value": o["name"], "color": o.get("color")})
    for p in props:  # values no definition lists any more (renamed / removed options)
        v = p.item["status"]
        if v and v not in seen:
            seen.add(v)
            out.append({"value": v, "color": p.item["status_color"]})
    return out


def _matches(item: dict, needle: str) -> bool:
    hay = (item["address"], item["name"], item["partner_name"], item["city"], item["postal_code"],
           item["partner_manager"], item["assignee_name"])
    return any(needle in h.casefold() for h in hay if h)


def _sort(items: list[_Prop], sort: str, status_rank: dict[str, int]) -> list[_Prop]:
    def desc_num(key: str):
        return lambda p: (p.item[key] is None, -(p.item[key] or 0), p.position)

    if sort == "rent":
        key = desc_num("rent_month")
    elif sort == "area":
        key = desc_num("area_sqm")
    elif sort == "price_per_sqm":  # cheapest first
        key = lambda p: (p.item["price_per_sqm"] is None, p.item["price_per_sqm"] or 0, p.position)  # noqa: E731
    elif sort == "potential":
        key = desc_num("potential_10")
    elif sort == "status":  # furthest along first, lost last
        key = lambda p: (p.item["stage"] == "lost", -status_rank.get(p.item["status"] or "", -1), p.position)  # noqa: E731
    else:  # recent: last changed in Asana first
        def key(p: _Prop):
            m: datetime | None = p.item["modified_at"]
            return (m is None, -(m.timestamp() if m else 0), p.position)
    return sorted(items, key=key)


def _totals(props: list[_Prop]) -> dict:
    stages = Counter(p.item["stage"] for p in props)
    prices = [p.item["price_per_sqm"] for p in props if p.item["stage"] != "lost" and p.item["price_per_sqm"]]
    signed = [p.item for p in props if p.item["stage"] == "signed"]
    return {
        "properties": len(props),
        # same definition as the Overview KPI: still being worked on (not completed in Asana), not signed or lost
        "pipeline": sum(1 for p in props if p.item["stage"] in ("search", "viewing", "negotiation")
                        and not p.item["completed"]),
        "viewing": stages["viewing"], "negotiation": stages["negotiation"],
        "signed": stages["signed"], "lost": stages["lost"],
        "avg_price_per_sqm": round(sum(prices) / len(prices), 2) if prices else None,
        "signed_monthly_rent": round(sum(i["rent_month"] or 0 for i in signed), 2),
        "signed_area_sqm": round(sum(i["area_sqm"] or 0 for i in signed), 2),
    }


def properties(db: Session, *, project: str | None = None, status: str | None = None, q: str | None = None,
               state: str = "active", sort: str = "recent") -> dict:
    """Property tasks with their key figures, status chips (Asana order, counts) and totals.

    Counts in `statuses`, `totals` cover the partner / search scope; `status` and `state` only narrow
    `items` (an explicit `status` wins over `state`, so the "Immobilie Lost" chip works in any state).
    """
    stmt = (select(PartnerTask, PartnerProject)
            .join(PartnerProject, PartnerProject.gid == PartnerTask.project_gid)
            .options(defer(PartnerTask.notes))
            # cheap pre-filter: a property task always mentions the property area in its fields
            .where(cast(PartnerTask.fields, String).ilike("%immobilie%")))
    rows = [(t, p) for t, p in db.execute(stmt) if is_property(t)]

    comment_counts: dict[tuple[str, str], int] = {}
    if rows:
        stmt_c = select(PartnerComment.project_gid, PartnerComment.task_gid, func.count()).group_by(
            PartnerComment.project_gid, PartnerComment.task_gid)
        comment_counts = {(pg, tg): n for pg, tg, n in db.execute(stmt_c)}
    props = [_item(t, p, comment_counts.get((t.project_gid, t.gid), 0)) for t, p in rows]

    order = _status_order(db, props)
    colors = {o["value"]: o["color"] for o in order}
    for p in props:  # one colour per status on the page, even where old projects use other colours
        if p.item["status"] in colors and colors[p.item["status"]]:
            p.item["status_color"] = colors[p.item["status"]]

    partner_counts = Counter(p.item["project_gid"] for p in props)
    partner_names = {p.item["project_gid"]: (p.item["partner_name"], p.position[0]) for p in props}
    partners = [{"gid": g, "partner_name": partner_names[g][0], "count": n}
                for g, n in sorted(partner_counts.items(), key=lambda kv: partner_names[kv[0]][1])]

    scope = props
    if project:
        scope = [p for p in scope if p.item["project_gid"] == project]
    if q and (needle := " ".join(q.split()).casefold()):
        scope = [p for p in scope if _matches(p.item, needle)]

    counts = Counter(p.item["status"] or NO_VALUE for p in scope)
    statuses = [{"value": o["value"], "color": o["color"], "stage": stage_of(o["value"]), "count": counts[o["value"]]}
                for o in order]
    if counts[NO_VALUE]:
        statuses.insert(0, {"value": NO_VALUE, "color": None, "stage": "search", "count": counts[NO_VALUE]})

    items = scope
    if status:
        items = [p for p in items if (p.item["status"] or NO_VALUE) == status]
    elif state == "active":
        items = [p for p in items if p.item["stage"] != "lost"]
    elif state == "lost":
        items = [p for p in items if p.item["stage"] == "lost"]

    rank = {o["value"]: i for i, o in enumerate(order)}
    items = _sort(items, sort, rank)
    return {"total": len(items), "items": [p.item for p in items], "statuses": statuses, "partners": partners,
            "totals": _totals(scope)}
