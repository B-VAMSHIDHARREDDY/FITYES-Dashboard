from datetime import date

from pydantic import BaseModel

from app.core.time import UtcDatetime


class Badge(BaseModel):
    name: str
    value: str
    color: str | None = None


class TaskField(Badge):
    gid: str
    type: str | None = None


class TaskCard(BaseModel):
    project_gid: str
    gid: str
    name: str
    completed: bool
    due_on: date | None
    assignee_name: str | None
    partner_name: str
    num_subtasks: int
    attachments: int
    badges: list[Badge]


class BoardGroup(BaseModel):
    key: str
    label: str | None  # null = "no value" (translated by the UI)
    color: str | None
    total: int
    tasks: list[TaskCard]


class AreaTab(BaseModel):
    value: str
    color: str | None
    count: int


class GroupOption(BaseModel):
    key: str
    label: str | None  # null for the built-in "section" / "partner" groupings


class BoardOut(BaseModel):
    total: int
    area: str | None
    group_by: str
    areas: list[AreaTab]
    group_options: list[GroupOption]
    groups: list[BoardGroup]


class PartnerProjectOut(BaseModel):
    gid: str
    name: str
    partner_name: str
    started_on: date | None
    owner_name: str | None
    permalink_url: str | None
    fields: dict[str, str]
    open_tasks: int
    total_tasks: int


class ProjectRef(BaseModel):
    gid: str
    name: str
    partner_name: str
    owner_name: str | None
    permalink_url: str | None
    fields: dict[str, str]


class Attachment(BaseModel):
    name: str | None
    url: str | None


class TaskDetail(TaskCard):
    notes: str | None
    section_name: str | None
    completed_at: UtcDatetime | None
    modified_at: UtcDatetime | None
    permalink_url: str | None
    fields: list[TaskField]
    attachment_list: list[Attachment]
    project: ProjectRef


class SyncStatus(BaseModel):
    configured: bool  # an Asana token is set
    sample: bool  # sample-data mode: the board shows demo partners, sync is off
    running: bool
    last_synced_at: UtcDatetime | None
    last_error: str | None
    projects: int
    tasks: int
