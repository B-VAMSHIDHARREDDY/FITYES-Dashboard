"""Rent page (GET /partner-rent). Field definitions: app.services.partner_rent."""

from datetime import date
from typing import Literal

from pydantic import BaseModel

Stage = Literal["search", "viewing", "negotiation", "signed", "lost"]
Issue = Literal["implausible", "no_rent", "no_area", "no_service"]


class RentRow(BaseModel):
    project_gid: str
    gid: str
    partner_name: str
    address: str | None
    city: str | None
    status: str | None
    status_color: str | None
    stage: Stage
    opening_on: date | None
    area_sqm: float | None
    cold_month: float | None
    cold_sqm: float | None
    service_month: float | None
    service_sqm: float | None
    warm_month: float | None
    warm_sqm: float | None
    rent_free_months: float
    rent_free_value: float | None
    conversion_costs: float | None
    conversion_months: float | None
    year1_cost: float | None
    potential_10: float | None
    cost_per_member: float | None
    market_sqm: float | None
    market_basis: Literal["city", "all"] | None
    vs_market: float | None
    issues: list[Issue]


class LeadingCandidate(RentRow):
    candidates: int  # open candidate spaces this partner has


class RentPortfolio(BaseModel):
    count: int
    with_rent: int
    with_service: int
    cold_month: float
    service_month: float
    warm_month: float
    warm_year: float
    area_sqm: float
    cold_sqm: float | None
    warm_sqm: float | None
    conversion_costs: float
    rent_free_value: float
    year1_cost: float
    cost_per_member: float | None
    vs_market_median: float | None


class StageRent(BaseModel):
    stage: Literal["negotiation", "viewing", "search"]
    partners: int
    cold_month: float
    warm_month: float


class RentPipeline(RentPortfolio):
    partners: int  # partners without a signed lease that have open candidates
    partners_without_rent: int  # … none of which has a rent figure yet
    candidates: int
    candidate_rent_min: float | None
    candidate_rent_max: float | None
    by_stage: list[StageRent]


class RentMarket(BaseModel):
    properties: int
    cold_sqm_p25: float | None
    cold_sqm_median: float | None
    cold_sqm_p75: float | None


class RentCoverage(BaseModel):
    properties: int
    with_rent: int
    with_area: int
    with_service: int
    implausible: int


class RentOut(BaseModel):
    signed: RentPortfolio
    pipeline: RentPipeline
    combined_warm_month: float
    market: RentMarket
    coverage: RentCoverage
    leases: list[RentRow]
    leading: list[LeadingCandidate]
