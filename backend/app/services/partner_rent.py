"""Rent page: what the partners' studios cost and what the spaces still in the pipeline would cost.

Built on the property cards of app.services.partner_properties (same detection, same number parsing), so
the figures agree with the Projects and Overview pages. All amounts are EUR per month unless named
otherwise. A missing number is left out of a figure, never counted as zero; `coverage` says how many
properties each figure rests on.

Per property
------------
  cold          "Kaltmiete (mtl.)" (base rent); else "Preis pro QM (Kaltmiete)" × area
  cold_sqm      "Preis pro QM (Kaltmiete)"; else cold ÷ area. Values >= MAX_RENT_SQM are typos / wrong units:
                the rent counts as missing and the property is flagged `implausible`.
  service       "Nebenkosten pro QM (mtl.)" × area (service charges)
  warm          cold + service: what the partner actually pays each month (null while service is unknown)
  rent_free_value   cold × rent-free months (base rent waived; service charges are still due)
  year1_cost    cold × (12 − rent-free months, at least 0) + service × 12 + conversion costs:
                the cash the first year of the lease takes, one-off conversion included
  conversion_months  conversion costs ÷ warm (or cold): how many months of rent the conversion costs
  cost_per_member    cold ÷ 10-min potential (same definition as the Locations page)
  market_sqm    median cold €/m² of the other properties in the same city when there are at least
                MIN_CITY_COMPARABLES of them, else of all other properties (`market_basis` says which).
                Lost properties count: their asking rents are still market data.
  vs_market     cold_sqm ÷ market_sqm − 1 (+0.12 = 12 % above market)

Portfolio
---------
  signed      the leases signed (the partners' studios). €/m² figures are area-weighted (Σ rent ÷ Σ area
              over properties with both), so a big studio weighs more than a small one; cost per member
              is Σ cold ÷ Σ 10-min potential over properties with both.
  pipeline    partners without a signed lease that have open candidate spaces. Each partner will rent
              one space, so instead of adding up every candidate, the *leading candidate* of each partner
              counts: the one furthest along (negotiation > viewing > search), the cheaper one on a tie.
              `expected_*` is what the portfolio would cost per month once every such partner signs that
              space; `by_stage` splits it by how far along the leading candidate is.
"""

from __future__ import annotations

from collections import defaultdict
from statistics import median

from sqlalchemy.orm import Session

from app.services import partner_properties

MAX_RENT_SQM = 200.0  # same plausibility limit as the Locations page
MIN_CITY_COMPARABLES = 3
LEASE_YEAR = 12
PIPELINE_STAGES = ("negotiation", "viewing", "search")  # furthest along first
_STAGE_RANK = {s: i for i, s in enumerate(PIPELINE_STAGES)}


def _r(v: float | None, digits: int = 2) -> float | None:
    return None if v is None else round(v, digits)


def _sum(values) -> float:
    return round(sum(v for v in values if v is not None), 2)


def _ratio(num: float, den: float) -> float | None:
    return round(num / den, 2) if den else None


def _quantiles(values: list[float]) -> tuple[float | None, float | None, float | None]:
    """25th percentile, median, 75th percentile (linear interpolation)."""
    if not values:
        return None, None, None
    s = sorted(values)

    def q(p: float) -> float:
        k = (len(s) - 1) * p
        lo = int(k)
        hi = min(lo + 1, len(s) - 1)
        return s[lo] + (s[hi] - s[lo]) * (k - lo)

    return _r(q(0.25)), _r(q(0.5)), _r(q(0.75))


def _figures(item: dict) -> dict:
    """The per-property rent figures (see the module docstring)."""
    area = item["area_sqm"] if item["area_sqm"] and item["area_sqm"] > 0 else None
    cold = item["rent_month"] if item["rent_month"] and item["rent_month"] > 0 else None
    cold_sqm = item["price_per_sqm"] if item["price_per_sqm"] and item["price_per_sqm"] > 0 else None
    issues: list[str] = []
    if cold_sqm is not None and cold_sqm >= MAX_RENT_SQM:
        cold = cold_sqm = None
        issues.append("implausible")
    service_sqm = item["service_charges_per_sqm"]
    service_sqm = service_sqm if service_sqm is not None and service_sqm >= 0 else None
    service = service_sqm * area if service_sqm is not None and area else None
    warm = cold + service if cold is not None and service is not None else None
    free = max(item["rent_free_months"] or 0, 0)
    conversion = item["conversion_costs"] if item["conversion_costs"] and item["conversion_costs"] > 0 else None
    year1 = None
    if cold is not None:
        year1 = cold * max(LEASE_YEAR - free, 0) + (service or 0) * LEASE_YEAR + (conversion or 0)
    pot10 = item["potential_10"] if item["potential_10"] and item["potential_10"] > 0 else None
    monthly = warm or cold
    if cold is None and "implausible" not in issues:
        issues.append("no_rent")
    if area is None:
        issues.append("no_area")
    if service is None and cold is not None:
        issues.append("no_service")
    return {
        "project_gid": item["project_gid"], "gid": item["gid"], "partner_name": item["partner_name"],
        "address": item["address"], "city": item["city"], "status": item["status"],
        "status_color": item["status_color"], "stage": item["stage"], "completed": item["completed"],
        "opening_on": item["opening_on"],
        "area_sqm": _r(area, 1),
        "cold_month": _r(cold), "cold_sqm": _r(cold_sqm),
        "service_month": _r(service), "service_sqm": _r(service_sqm),
        "warm_month": _r(warm), "warm_sqm": _r(cold_sqm + service_sqm) if cold_sqm is not None and service_sqm is not None else None,
        "rent_free_months": _r(free, 1) if free else 0,
        "rent_free_value": _r(cold * free) if cold is not None and free else None,
        "conversion_costs": _r(conversion),
        "conversion_months": _r(conversion / monthly, 1) if conversion and monthly else None,
        "year1_cost": _r(year1),
        "potential_10": pot10,
        "cost_per_member": _r(cold / pot10) if cold is not None and pot10 else None,
        "market_sqm": None, "market_basis": None, "vs_market": None,
        "issues": issues,
    }


def _add_market(rows: list[dict]) -> None:
    """market_sqm / market_basis / vs_market on every row with a cold €/m² (each row excluded from its own
    comparison, so a studio is never compared with itself)."""
    priced = [r for r in rows if r["cold_sqm"] is not None]
    by_city: dict[str, list[dict]] = defaultdict(list)
    for r in priced:
        if r["city"]:
            by_city[r["city"].casefold()].append(r)
    for r in priced:
        city = [o["cold_sqm"] for o in by_city.get((r["city"] or "").casefold(), []) if o is not r]
        if len(city) >= MIN_CITY_COMPARABLES:
            pool, basis = city, "city"
        else:
            pool, basis = [o["cold_sqm"] for o in priced if o is not r], "all"
        if not pool:
            continue
        m = median(pool)
        r["market_sqm"], r["market_basis"] = _r(m), basis
        r["vs_market"] = _r(r["cold_sqm"] / m - 1, 3) if m else None


def _portfolio(rows: list[dict]) -> dict:
    """Totals over a set of properties (signed leases, or the leading pipeline candidates)."""
    with_cold = [r for r in rows if r["cold_month"] is not None]
    with_service = [r for r in with_cold if r["service_month"] is not None]
    sized = [r for r in with_cold if r["area_sqm"]]
    sized_service = [r for r in with_service if r["area_sqm"]]
    with_pot = [r for r in with_cold if r["potential_10"]]
    cold = _sum(r["cold_month"] for r in with_cold)
    service = _sum(r["service_month"] for r in with_service)
    vs = [r["vs_market"] for r in with_cold if r["vs_market"] is not None]
    sized_area = sum(r["area_sqm"] for r in sized)
    return {
        "count": len(rows),
        "with_rent": len(with_cold),
        "with_service": len(with_service),
        "cold_month": cold,
        "service_month": service,
        # rows without known service charges contribute their cold rent (coverage shows how many)
        "warm_month": round(cold + service, 2),
        "warm_year": round((cold + service) * LEASE_YEAR, 2),
        "area_sqm": _sum(r["area_sqm"] for r in rows),
        "cold_sqm": _ratio(sum(r["cold_month"] for r in sized), sized_area),
        "warm_sqm": _ratio(sum(r["warm_month"] for r in sized_service), sum(r["area_sqm"] for r in sized_service)),
        "conversion_costs": _sum(r["conversion_costs"] for r in rows),
        "rent_free_value": _sum(r["rent_free_value"] for r in rows),
        "year1_cost": _sum(r["year1_cost"] for r in rows),
        "cost_per_member": _ratio(sum(r["cold_month"] for r in with_pot), sum(r["potential_10"] for r in with_pot)),
        "vs_market_median": _r(median(vs), 3) if vs else None,
    }


def _leading(candidates: list[dict]) -> dict:
    return min(candidates, key=lambda r: (_STAGE_RANK[r["stage"]], r["warm_month"] or r["cold_month"] or 0))


def rent(db: Session) -> dict:
    items = partner_properties.properties(db, state="all")["items"]
    rows = [_figures(i) for i in items]
    _add_market(rows)

    signed = sorted((r for r in rows if r["stage"] == "signed"),
                    key=lambda r: ((r["warm_month"] or r["cold_month"]) is None, -(r["warm_month"] or r["cold_month"] or 0)))
    signed_partners = {r["project_gid"] for r in signed}
    open_rows = [r for r in rows if r["stage"] in PIPELINE_STAGES and not r["completed"]
                 and r["project_gid"] not in signed_partners]

    by_partner: dict[str, list[dict]] = defaultdict(list)
    for r in open_rows:
        by_partner[r["project_gid"]].append(r)
    leading: list[dict] = []
    without_rent = 0
    for cands in by_partner.values():
        priced = [c for c in cands if c["cold_month"] is not None]
        if not priced:
            without_rent += 1
            continue
        lead = dict(_leading(priced))
        lead["candidates"] = len(cands)
        leading.append(lead)
    leading.sort(key=lambda r: (_STAGE_RANK[r["stage"]], -(r["warm_month"] or r["cold_month"] or 0)))

    pipeline = _portfolio(leading)
    by_stage = []
    for stage in PIPELINE_STAGES:
        rs = [r for r in leading if r["stage"] == stage]
        by_stage.append({"stage": stage, "partners": len(rs), "cold_month": _sum(r["cold_month"] for r in rs),
                         "warm_month": round(_sum(r["cold_month"] for r in rs) + _sum(r["service_month"] for r in rs), 2)})
    candidate_rents = [r["cold_month"] for r in open_rows if r["cold_month"] is not None]

    market_values = [r["cold_sqm"] for r in rows if r["cold_sqm"] is not None]
    p25, p50, p75 = _quantiles(market_values)
    signed_totals = _portfolio(signed)

    return {
        "signed": signed_totals,
        "pipeline": {
            **pipeline,
            "partners": len(by_partner),
            "partners_without_rent": without_rent,
            "candidates": len(open_rows),
            "candidate_rent_min": _r(min(candidate_rents)) if candidate_rents else None,
            "candidate_rent_max": _r(max(candidate_rents)) if candidate_rents else None,
            "by_stage": by_stage,
        },
        "combined_warm_month": round(signed_totals["warm_month"] + pipeline["warm_month"], 2),
        "market": {"properties": len(market_values), "cold_sqm_p25": p25, "cold_sqm_median": p50, "cold_sqm_p75": p75},
        "coverage": {
            "properties": len(rows),
            "with_rent": sum(r["cold_month"] is not None for r in rows),
            "with_area": sum(r["area_sqm"] is not None for r in rows),
            "with_service": sum(r["service_month"] is not None for r in rows),
            "implausible": sum("implausible" in r["issues"] for r in rows),
        },
        "leases": signed,
        "leading": leading,
    }
