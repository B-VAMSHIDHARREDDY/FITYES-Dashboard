"""Locations page (GET /partner-locations). Metric definitions: see app.services.partner_locations."""

from pydantic import BaseModel


class PartnerRef(BaseModel):
    gid: str
    name: str


class LocationStats(BaseModel):
    partners: int
    properties: int
    with_rent: int  # properties with a base rent per m²
    signed: int  # properties with a signed lease
    lost: int
    rent_sqm_avg: float | None  # € base rent per m² per month
    rent_sqm_median: float | None
    rent_month_avg: float | None  # € base rent per month
    area_avg: float | None  # m²
    pot7_avg: float | None  # potential members within 7 / 10 / 15 minutes
    pot10_avg: float | None
    pot15_avg: float | None
    cost_per_member: float | None  # Σ monthly rent ÷ Σ 10-min potential (€ per potential member per month)


class LocationTotals(LocationStats):
    pot10_median: float | None


class LocationGroup(LocationStats):
    key: str | None  # federal state / cluster / city; null = not filled in
    partner_list: list[PartnerRef]


class FilterOption(BaseModel):
    value: str | None  # null = not filled in (filter with "__none__")
    partners: int


class PropertyPoint(BaseModel):
    project_gid: str
    gid: str
    name: str
    partner_name: str
    city: str | None
    state: str | None
    cluster: str | None
    status: str | None  # value of "Status - Immobilie"
    status_color: str | None
    signed: bool
    lost: bool
    area: float | None
    rent_month: float | None
    rent_sqm: float | None
    pot7: float | None
    pot10: float | None
    pot15: float | None
    cost_per_member: float | None


class LocationsOut(BaseModel):
    cluster: str | None
    state: str | None
    clusters: list[FilterOption]  # all clusters
    states: list[FilterOption]  # states within the selected cluster
    totals: LocationTotals
    by_state: list[LocationGroup]
    by_cluster: list[LocationGroup]
    by_city: list[LocationGroup]
    points: list[PropertyPoint]  # one per property task (values may be null)


class Benchmark(LocationStats):
    """Group metrics of one comparison group (the partner itself, its state / cluster, all partners)."""

    key: str | None  # partner name / federal state / cluster; null for "all partners"
    area_median: float | None
    pot10_median: float | None
    cost_per_member_median: float | None  # median of the per-property ratios


class ProjectInfo(BaseModel):
    gid: str
    name: str
    partner_name: str
    home_town: str | None  # "Wohnort des Partners"
    state: str | None  # "Bundesland"
    cluster: str | None  # "Regional-Cluster"


class ProjectLocationOut(BaseModel):
    project: ProjectInfo
    partner: Benchmark  # this partner's own properties
    state: Benchmark | None  # all partners of the same federal state (null when not filled in)
    cluster: Benchmark | None  # all partners of the same cluster (null when not filled in)
    overall: Benchmark  # all partners
    points: list[PropertyPoint]  # this partner's properties
    others: list[PropertyPoint]  # every other partner's properties (scatter background)
