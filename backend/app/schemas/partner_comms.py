from typing import Literal

from pydantic import BaseModel

from app.core.time import UtcDatetime
from app.schemas.partner_board import Badge

Role = Literal["partner", "manager", "other"]


class CommentOut(BaseModel):
    gid: str
    author_name: str | None
    text: str
    created_at: UtcDatetime
    role: Role  # partner / partner manager (project owner) / someone else, matched by name


class ThreadOut(BaseModel):
    project_gid: str
    task_gid: str
    task_name: str
    completed: bool
    partner_name: str
    owner_name: str | None  # partner manager
    badges: list[Badge]
    comment_count: int
    last_comment: CommentOut  # text cut to an excerpt
    participants: list[str]  # authors, most recent first


class CommsStats(BaseModel):
    threads: int
    comments: int
    comments_7d: int
    partners_7d: int  # partners with a comment in the last 7 days
    projects: int  # partner projects in the mirror (0 = nothing synced yet)


class CommsPartner(BaseModel):
    gid: str
    partner_name: str
    owner_name: str | None
    threads: int
    comments: int
    last_at: UtcDatetime | None


class ThreadList(BaseModel):
    total: int  # threads matching the filters (for paging)
    items: list[ThreadOut]
    stats: CommsStats  # for the selected partner (or all), ignoring `q` / `days`
    partners: list[CommsPartner]  # every partner, most recent conversation first


class ThreadDetail(BaseModel):
    project_gid: str
    task_gid: str
    task_name: str
    completed: bool
    partner_name: str
    owner_name: str | None
    badges: list[Badge]
    permalink_url: str | None
    project_permalink_url: str | None
    comments: list[CommentOut]  # oldest first
