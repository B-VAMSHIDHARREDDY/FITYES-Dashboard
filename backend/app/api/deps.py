from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Query, Request
from sqlalchemy.orm import Session

from app.db import asana_store
from app.db.session import SAMPLE_HEADER, get_db

DbSession = Annotated[Session, Depends(get_db)]
PageQ = Annotated[int, Query(ge=1, description="1-based page number")]
PageSizeQ = Annotated[int, Query(ge=1, le=100)]


def is_sample(request: Request) -> bool:
    return request.headers.get(SAMPLE_HEADER) == "1"


def asana_db(request: Request) -> Iterator[Session]:
    """Session on the Asana partner mirror (JSON, never the database): the sample file in sample mode."""
    yield from (asana_store.SAMPLE if is_sample(request) else asana_store.REAL).session()


# Partner projects / tasks / comments (app.models.asana), read from JSON.
AsanaSession = Annotated[Session, Depends(asana_db)]
