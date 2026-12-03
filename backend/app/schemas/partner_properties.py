from datetime import date

from pydantic import BaseModel

from app.core.time import UtcDatetime


class PropertyItem(BaseModel):
    """One commercial property FITYES is trying to rent for a partner (an Asana property task)."""

    project_gid: str
    gid: str
    name: str  # the Asana task name (usually the address)
    partner_name: str
    partner_manager: str | None  # owner of the partner project
    address: str  # "Studio Adresse", else the task name
    street: str | None
    postal_code: str | None
    city: str | None
    status: str | None  # value of "Status - Immobilie"
    status_color: str | None
    stage: str  # search | viewing | negotiation | signed | lost
    area_sqm: float | None
    rent_month: float | None  # base rent (Kaltmiete) per month
    price_per_sqm: float | None  # base rent per m² per month
    service_charges_per_sqm: float | None
    conversion_costs: float | None
    rent_free_months: float | None
    potential_7: float | None
    potential_10: float | None
    potential_15: float | None
    opening_on: date | None
    listing_url: str | None
    attachments: int
    comments: int
    due_on: date | None
    assignee_name: str | None
    completed: bool
    modified_at: UtcDatetime | None
    permalink_url: str | None


class PropertyStatus(BaseModel):
    value: str  # "__none__" = property without a status
    color: str | None
    stage: str
    count: int


class PropertyPartner(BaseModel):
    gid: str
    partner_name: str
    count: int


class PropertyTotals(BaseModel):
    """Key figures over the partner / search scope (status chips and state do not change them)."""

    properties: int
    pipeline: int  # neither signed nor lost
    viewing: int
    negotiation: int
    signed: int
    lost: int
    avg_price_per_sqm: float | None  # over properties that are not lost
    signed_monthly_rent: float  # sum of base rents of signed leases
    signed_area_sqm: float


class PropertiesOut(BaseModel):
    total: int  # number of items after every filter
    items: list[PropertyItem]
    statuses: list[PropertyStatus]
    partners: list[PropertyPartner]
    totals: PropertyTotals
