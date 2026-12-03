"""JSON storage for the Asana partner-project mirror (Deals board). Nothing of it is in the database.

Each JSON file is loaded into its own in-memory SQLite database when first needed, and loaded again
whenever the file changes (e.g. after a sync), so the board queries stay plain SQLAlchemy.

  * REAL:   backend/data/asana_partners.json (ASANA_DATA_FILE), written by app.services.asana_sync (full pull)
            and updated in place by app.services.asana_webhooks (live changes).
            Holds real partner names and contacts, so it is git-ignored.
  * SAMPLE: app/sample/asana_partners_sample.json, made-up partners shown in sample-data mode.
            Regenerate with `python -m scripts.sample_partner_board`. Its dates move forward with time.
"""

from __future__ import annotations

import json
import os
import threading
from collections.abc import Iterator
from pathlib import Path

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import BACKEND_DIR, settings
from app.db.sample import dump, load
from app.models.asana import AsanaBase

TABLES = AsanaBase.metadata.sorted_tables


def new_engine() -> Engine:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    AsanaBase.metadata.create_all(engine)
    return engine


# Held while the real file is rewritten (full sync) or read-modified-written (webhook updates), so the two
# never interleave. Re-entrant: a webhook update holds it from reading the file until `write` is done.
WRITE_LOCK = threading.RLock()


def write(path: Path, engine: Engine, *, extra: dict | None = None) -> None:
    """Save the mirror held in `engine` to `path` (atomically: readers never see a half-written file).
    `extra` adds top-level keys next to the tables."""
    data = {**dump(engine, TABLES), **(extra or {})}
    with WRITE_LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp, path)


class JsonStore:
    def __init__(self, path: Path, *, shift_dates: bool) -> None:
        self.path = path
        self.shift_dates = shift_dates
        self._lock = threading.Lock()  # one shared SQLite connection: serialize access
        self._factory: sessionmaker[Session] | None = None
        self._stamp: tuple[float, int] | None = None

    def _file_stamp(self) -> tuple[float, int] | None:
        try:
            st = self.path.stat()
        except FileNotFoundError:
            return None
        return st.st_mtime, st.st_size

    def _ensure_loaded(self) -> sessionmaker[Session]:
        stamp = self._file_stamp()
        if self._factory is None or stamp != self._stamp:
            engine = new_engine()
            if stamp is not None:
                load(engine, json.loads(self.path.read_text(encoding="utf-8")), tables=TABLES,
                     shift_dates=self.shift_dates)
            self._factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
            self._stamp = stamp
        return self._factory

    def session(self) -> Iterator[Session]:
        with self._lock:
            db = self._ensure_loaded()()
            try:
                yield db
            finally:
                db.close()

    def open(self) -> Session:
        """A session outside a request (scripts, background checks). Caller closes it."""
        with self._lock:
            return self._ensure_loaded()()


def _real_path() -> Path:
    p = Path(settings.asana_data_file)
    return p if p.is_absolute() else BACKEND_DIR / p


REAL = JsonStore(_real_path(), shift_dates=False)
SAMPLE = JsonStore(Path(__file__).resolve().parents[1] / "sample" / "asana_partners_sample.json", shift_dates=True)
