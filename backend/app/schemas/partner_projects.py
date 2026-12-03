from datetime import date

from pydantic import BaseModel

from app.core.time import UtcDatetime


class ProjectCard(BaseModel):
    """One partner project (= one partner and the property FITYES rents for them)."""

    gid: str
    name: str  # "dd.mm.yyyy - Partner Name"
    partner_name: str
    started_on: date | None
    owner_name: str | None  # partner manager
    permalink_url: str | None
    city: str | None  # "Wohnort des Partners"
    federal_state: str | None  # "Bundesland"
    cluster: str | None  # "Regional-Cluster"
    phase: str | None  # a Bereich value (Overview rule); null = no phase could be derived
    phase_color: str | None
    open_tasks: int
    overdue: int
    waiting_on_partner: int  # open tasks marked "Deine Aufgabe"
    done_tasks: int
    properties: int  # property tasks (Properties page rule), any status
    property_status: str | None  # furthest "Status - Immobilie" among the properties that are not lost
    property_status_color: str | None
    property_stage: str | None  # search | viewing | negotiation | signed | lost
    signed: int  # properties with a signed lease
    # Rent (EUR). Signed lease = the partner's studio; candidates = spaces still being looked at (not lost).
    rent_month: float | None  # monthly base rent of the signed lease
    rent_year: float | None  # rent_month × 12
    rent_price_per_sqm: float | None  # €/m² of the signed lease, else average of the candidates
    rent_free_months: float | None  # of the signed lease
    conversion_costs: float | None  # of the signed lease
    candidate_rent_min: float | None  # cheapest candidate, monthly
    candidate_rent_max: float | None  # most expensive candidate, monthly
    comments: int
    opening_on: date | None  # "Tag der Eröffnung": next upcoming, else latest
    last_activity_at: UtcDatetime | None  # latest task change or comment
    position: int  # order in the portfolio


class PhaseCount(BaseModel):
    value: str  # a Bereich value in journey order; "__none__" = no phase
    color: str | None
    count: int


class ProjectsOut(BaseModel):
    total: int  # after search + phase filter
    page: int
    page_size: int
    items: list[ProjectCard]
    phases: list[PhaseCount]  # counts over the search scope (the phase filter does not change them)
    last_synced_at: UtcDatetime | None


class ProjectKpis(BaseModel):
    open_tasks: int
    overdue: int
    waiting_on_partner: int
    properties: int
    signed: int
    comments: int
    rent_month: float | None
    rent_year: float | None
    rent_price_per_sqm: float | None


class ProjectDetailOut(ProjectCard):
    fields: dict[str, str]  # every portfolio column {Asana field name: display value}
    kpis: ProjectKpis
    last_synced_at: UtcDatetime | None
