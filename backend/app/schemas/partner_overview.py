from datetime import date
from typing import Literal

from pydantic import BaseModel

from app.core.time import UtcDatetime


class OverviewKpis(BaseModel):
    partners: int
    active_partners: int  # partners with at least one open task
    open_tasks: int
    overdue_tasks: int
    partners_overdue: int
    due_this_week: int  # open, due today … +7 days (not overdue)
    waiting_on_partner: int  # open tasks marked "Deine Aufgabe"
    properties: int  # property cards (any status, open or done)
    properties_in_pipeline: int  # open property cards, neither signed nor lost
    signed_leases: int
    upcoming_openings: int


class PartnerRef(BaseModel):
    gid: str
    partner_name: str
    owner_name: str | None
    open_tasks: int
    overdue: int


class PhaseOut(BaseModel):
    value: str  # a Bereich value; "__none__" = no phase could be derived
    color: str | None
    count: int
    partners: list[PartnerRef]


class FunnelStep(BaseModel):
    value: str  # a "Status - Immobilie" option, in Asana's order
    color: str | None
    kind: Literal["pipeline", "signed", "lost"]
    count: int
    open: int


class Opening(BaseModel):
    project_gid: str
    task_gid: str
    task_name: str
    partner_name: str
    owner_name: str | None
    address: str
    date: date


class AttentionRow(PartnerRef):
    phase: str | None
    phase_color: str | None
    oldest_due_on: date | None
    waiting_on_partner: int


class RecentComment(BaseModel):
    gid: str
    project_gid: str
    task_gid: str
    task_name: str
    partner_name: str
    author_name: str | None
    text: str
    created_at: UtcDatetime


class CompletedTask(BaseModel):
    project_gid: str
    gid: str
    name: str
    partner_name: str
    assignee_name: str | None
    completed_at: UtcDatetime
    area: str | None
    area_color: str | None


class RentLease(BaseModel):
    project_gid: str
    gid: str
    partner_name: str
    address: str | None
    rent_month: float
    price_per_sqm: float | None
    area_sqm: float | None


class RentSummary(BaseModel):
    """Base rent in EUR (see partner_overview.rent_summary)."""

    signed_monthly: float
    signed_yearly: float
    signed_with_rent: int
    signed_price_per_sqm: float | None
    signed_area_sqm: float
    signed_conversion_costs: float
    signed_rent_free_months: float
    pipeline_monthly: float
    pipeline_with_rent: int
    pipeline_price_per_sqm: float | None
    negotiation_monthly: float
    negotiation_count: int
    leases: list[RentLease]


class OverviewOut(BaseModel):
    today: date
    last_synced_at: UtcDatetime | None
    kpis: OverviewKpis
    rent: RentSummary
    phases: list[PhaseOut]
    property_funnel: list[FunnelStep]
    openings: list[Opening]
    attention: list[AttentionRow]
    recent_comments: list[RecentComment]
    recently_completed: list[CompletedTask]
