"""Asana partner projects (Deals board): a read-only mirror of the "Alle Partner" portfolio.

These tables are NOT part of the database. They have their own metadata and live in JSON files
(see app.db.asana_store), which are loaded into an in-memory SQLite database for querying:

  * real data:   backend/data/asana_partners.json, written by the Asana sync (git-ignored);
  * sample data: app/sample/asana_partners_sample.json (made-up partners).

Tables: asana_fields (custom-field definitions), partner_projects, partner_tasks, partner_comments.

Board columns are not hard-coded: they come from the custom-field definitions below, so a column added
in Asana shows up after the next sync without a code change.
"""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, MetaData, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.models.base import NAMING_CONVENTION


class AsanaBase(DeclarativeBase):
    """Separate from `Base`: never created by Alembic, never in Postgres."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class AsanaField(AsanaBase):
    """An Asana custom-field definition. For enum fields, `options` holds the enabled values in Asana's
    order with their colour ([{"name", "color"}]), which is the column order on the board."""

    __tablename__ = "asana_fields"

    gid: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), index=True)
    type: Mapped[str] = mapped_column(String(20))
    options: Mapped[list | None] = mapped_column(JSON)


class PartnerProject(AsanaBase):
    """One Asana project per partner, named "<start date> - <partner name>"."""

    __tablename__ = "partner_projects"

    gid: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    partner_name: Mapped[str] = mapped_column(String(200), index=True)
    started_on: Mapped[date | None] = mapped_column(Date)
    owner_name: Mapped[str | None] = mapped_column(String(120))
    permalink_url: Mapped[str | None] = mapped_column(String(300))
    # Portfolio columns (Partner von, Aktivität, Bundesland, …) as {field name: display value}.
    fields: Mapped[dict] = mapped_column(JSON, default=dict)
    position: Mapped[int] = mapped_column(Integer, default=0)  # order in the portfolio
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    tasks: Mapped[list[PartnerTask]] = relationship(back_populates="project", cascade="all, delete-orphan",
                                                    passive_deletes=True)


class PartnerTask(AsanaBase):
    """A task inside a partner project. The same Asana task can sit in several projects, so the key is
    (project, task)."""

    __tablename__ = "partner_tasks"

    project_gid: Mapped[str] = mapped_column(ForeignKey("partner_projects.gid", ondelete="CASCADE"), primary_key=True)
    gid: Mapped[str] = mapped_column(String(32), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, default=0)  # order inside the project
    name: Mapped[str] = mapped_column(String(500))
    completed: Mapped[bool] = mapped_column(Boolean, default=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    due_on: Mapped[date | None] = mapped_column(Date)
    assignee_name: Mapped[str | None] = mapped_column(String(120))
    section_name: Mapped[str | None] = mapped_column(String(200))
    notes: Mapped[str | None] = mapped_column(Text)
    # Filled-in custom fields only: [{"gid", "name", "type", "value", "color"}] (value = Asana display value).
    fields: Mapped[list] = mapped_column(JSON, default=list)
    attachments: Mapped[list] = mapped_column(JSON, default=list)  # [{"name", "url"}]
    num_subtasks: Mapped[int] = mapped_column(Integer, default=0)
    permalink_url: Mapped[str | None] = mapped_column(String(300))
    modified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    project: Mapped[PartnerProject] = relationship(back_populates="tasks")


class PartnerComment(AsanaBase):
    """A comment on a partner task (Asana "story" of type comment). Shown on the Communications page and in
    the task popup. `project_gid` + `task_gid` point at the PartnerTask it belongs to."""

    __tablename__ = "partner_comments"

    gid: Mapped[str] = mapped_column(String(32), primary_key=True)
    project_gid: Mapped[str] = mapped_column(String(32), index=True)
    task_gid: Mapped[str] = mapped_column(String(32), index=True)
    author_name: Mapped[str | None] = mapped_column(String(120))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
