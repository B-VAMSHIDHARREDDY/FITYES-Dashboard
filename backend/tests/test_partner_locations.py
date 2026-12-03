from datetime import UTC, datetime
from statistics import mean, median

import pytest
from sqlalchemy.orm import Session

from app.db import asana_store
from app.models.asana import PartnerProject, PartnerTask
from app.services.partner_locations import city_of, looks_like_address, parse_number

API = "/api/v1/partner-locations"
SAMPLE = {"X-Sample-Data": "1"}  # app/sample/asana_partners_sample.json


@pytest.fixture
def sample(client):
    client.headers.update(SAMPLE)
    return client


@pytest.fixture
def real_store(tmp_path, monkeypatch) -> asana_store.JsonStore:
    store = asana_store.JsonStore(tmp_path / "asana_partners.json", shift_dates=False)
    monkeypatch.setattr(asana_store, "REAL", store)
    return store


def _row(rows: list[dict], key: str | None) -> dict:
    return next(r for r in rows if r["key"] == key)


def test_totals_and_breakdowns_on_sample(sample):
    body = sample.get(API).json()
    t = body["totals"]
    # 10 partners; 44 property tasks (address-named, with property fields); process tasks are not counted
    assert t["partners"] == 10 and t["properties"] == 44
    assert t["with_rent"] == 35  # Erfurt + Augsburg use the older template without rent
    assert t["signed"] == 4 and t["lost"] == 1
    assert len(body["points"]) == 44
    assert {r["key"] for r in body["by_state"]} >= {"Bayern", "Sachsen", "Thüringen", "NRW"}
    assert sum(r["partners"] for r in body["by_state"]) == 10
    assert sum(r["properties"] for r in body["by_cluster"]) == 44
    assert sum(r["properties"] for r in body["by_city"]) == 44
    assert [c["value"] for c in body["clusters"]] == sorted(c["value"] for c in body["clusters"])
    rents = [p["rent_sqm"] for p in body["points"] if p["rent_sqm"] is not None]
    assert t["rent_sqm_median"] == pytest.approx(median(rents), abs=0.01)
    assert not any(p["name"] == "Standort finden & bewerten" for p in body["points"])


def test_state_aggregates_match_hand_computed_values(sample):
    """Bayern = Regensburg (4 properties, full numbers) + Augsburg (4 properties, area only)."""
    bayern = _row(sample.get(API).json()["by_state"], "Bayern")
    rent_sqm = [12.35, 10.42, 10.05, 8.81]
    rent = [5930, 3960, 6030, 6340]
    pot10 = [4500, 5600, 11900, 11200]
    area = [480, 380, 600, 720, 650, 520, 480, 520]
    assert bayern["partners"] == 2 and bayern["properties"] == 8 and bayern["with_rent"] == 4
    assert {p["name"] for p in bayern["partner_list"]} == {"Sebastian Roth", "Marco Lindqvist"}
    assert bayern["rent_sqm_avg"] == pytest.approx(mean(rent_sqm), abs=0.006)
    assert bayern["rent_sqm_median"] == pytest.approx(median(rent_sqm), abs=0.006)
    assert bayern["rent_month_avg"] == pytest.approx(mean(rent), abs=0.5)
    assert bayern["area_avg"] == pytest.approx(mean(area), abs=0.06)  # Augsburg areas count, rent missing
    assert bayern["pot10_avg"] == pytest.approx(mean(pot10), abs=0.5)
    assert bayern["cost_per_member"] == pytest.approx(sum(rent) / sum(pot10), abs=0.006)
    assert bayern["signed"] == 0


def test_missing_numbers_are_ignored_not_zero(sample):
    body = sample.get(API).json()
    th = _row(body["by_state"], "Thüringen")  # Erfurt: QM-Fläche only
    assert th["properties"] == 5 and th["with_rent"] == 0
    assert th["rent_sqm_avg"] is None and th["rent_sqm_median"] is None and th["cost_per_member"] is None
    assert th["pot10_avg"] is None and th["area_avg"] == pytest.approx(mean([650, 650, 420, 650, 650]), abs=0.06)
    erfurt = [p for p in body["points"] if p["city"] == "Erfurt"]
    assert len(erfurt) == 5 and all(p["rent_sqm"] is None and p["pot10"] is None for p in erfurt)


def test_filters(sample):
    body = sample.get(API, params={"cluster": "Süd-Ost"}).json()
    assert body["cluster"] == "Süd-Ost" and body["totals"]["partners"] == 2
    assert [r["key"] for r in body["by_cluster"]] == ["Süd-Ost"]
    assert [s["value"] for s in body["states"]] == ["Bayern"]  # states within the cluster
    assert len(body["clusters"]) == 6  # cluster options stay complete
    assert {p["cluster"] for p in body["points"]} == {"Süd-Ost"}

    body = sample.get(API, params={"state": "Sachsen"}).json()
    assert body["totals"]["partners"] == 1 and body["totals"]["properties"] == 5
    assert [r["key"] for r in body["by_city"]] == ["Leipzig"]

    body = sample.get(API, params={"cluster": "Nord", "state": "Bayern"}).json()
    assert body["totals"]["partners"] == 0 and body["points"] == [] and body["totals"]["rent_sqm_avg"] is None

    assert sample.get(API, params={"state": "__none__"}).json()["totals"]["partners"] == 0


def test_empty_mirror(client, real_store):
    body = client.get(API).json()  # no synced file yet
    assert body["totals"]["partners"] == 0 and body["by_state"] == [] and body["points"] == []
    assert body["clusters"] == [] and body["totals"]["rent_sqm_median"] is None


def _f(name: str, value: str, type_: str = "number") -> dict:
    return {"gid": name, "name": name, "type": type_, "value": value, "color": None}


def test_messy_real_values(client, real_store):
    engine = asana_store.new_engine()
    now = datetime(2026, 11, 1, tzinfo=UTC)
    with Session(engine) as db:
        db.add(PartnerProject(gid="P", name="01.10.2026 - Alex Probe", partner_name="Alex Probe", synced_at=now,
                              fields={"Bundesland": "Bayern", "Wohnort des Partners": " "}))
        status = {"gid": "S", "name": "Status - Immobilie", "type": "enum", "value": "Mietvertrag unterschrieben",
                  "color": "green"}
        db.add_all([
            # German thousands/decimal separators and units; rent per m² derived from rent ÷ area
            PartnerTask(project_gid="P", gid="1", position=1, name="Lindenallee 4, 80331 München",
                        fields=[status, _f("QM-Fläche", "1.000 m²"), _f("Mietpreis (+NK)", "12.500,00 €"),
                                _f("10min-Potential", "n/a")]),
            # address only in the name; unparseable / zero values are missing, not zero
            PartnerTask(project_gid="P", gid="2", position=2, name="Werkstraße 9",
                        fields=[{**status, "value": "Besichtigung"}, _f("Kaltmiete (mtl.)", "0"),
                                _f("Preis pro QM (Kaltmiete)", "")]),
            # process task of the property phase: not a property
            PartnerTask(project_gid="P", gid="3", position=3, name="Standort einreichen", fields=[status]),
        ])
        db.commit()
    asana_store.write(real_store.path, engine)

    body = client.get(API).json()
    t = body["totals"]
    assert t["properties"] == 2 and t["with_rent"] == 1 and t["signed"] == 1
    assert t["rent_sqm_avg"] == 12.5 and t["area_avg"] == 1000 and t["cost_per_member"] is None
    first, second = body["points"]
    assert first["city"] == "München" and first["rent_month"] == 12500 and first["pot10"] is None
    assert second["rent_month"] is None and second["rent_sqm"] is None and second["city"] is None
    assert [r["key"] for r in body["by_city"]] == ["München", None]


def test_parse_number():
    assert parse_number("520") == 520
    assert parse_number("7.68") == 7.68
    assert parse_number("12,29") == 12.29
    assert parse_number("1.234,56 €") == 1234.56
    assert parse_number("1,234.56") == 1234.56
    assert parse_number("1.500") == 1500
    assert parse_number("5 160 €") == 5160
    assert parse_number("0.500") == 0.5
    assert parse_number("-3") == -3
    assert parse_number("") is None and parse_number(None) is None and parse_number("n/a") is None


def test_address_helpers():
    assert looks_like_address("Hauptstraße 36, 60606 Leipzig") and looks_like_address("Gewerbepark 70")
    assert not looks_like_address("Standort finden & bewerten") and not looks_like_address("Immobilie Extra-Turbo")
    assert city_of("Hauptstraße 36, 60606 Leipzig") == "Leipzig"
    assert city_of("Am Markt 1, 01067 Dresden, Deutschland") == "Dresden"
    assert city_of("Lindenallee 4, Köln") == "Köln"
    assert city_of("Werkstraße 9") is None


# ---------- one partner: GET /partner-locations/projects/{gid} ----------

ROTH = "90000000000003"  # Regensburg, Bayern, cluster Süd-Ost: 4 properties with full numbers
POHL = "90000000000008"  # Erfurt, Thüringen: 5 properties, area only


def test_project_location_compares_with_state_cluster_and_all(sample):
    body = sample.get(f"{API}/projects/{ROTH}").json()
    assert body["project"] == {"gid": ROTH, "name": "23.05.2026 - Sebastian Roth", "partner_name": "Sebastian Roth",
                               "home_town": "Regensburg", "state": "Bayern", "cluster": "Süd-Ost"}
    me = body["partner"]
    assert me["partners"] == 1 and me["properties"] == 4 and me["with_rent"] == 4 and len(body["points"]) == 4
    assert {p["project_gid"] for p in body["points"]} == {ROTH}
    assert me["rent_sqm_median"] == pytest.approx(median([12.35, 10.42, 10.05, 8.81]), abs=0.006)
    assert me["pot10_median"] == pytest.approx(median([4500, 5600, 11900, 11200]), abs=0.5)
    assert me["area_median"] == pytest.approx(median([480, 380, 600, 720]), abs=0.06)

    # benchmarks include the partner itself; Bayern = Regensburg + Augsburg (area only)
    st = body["state"]
    assert st["key"] == "Bayern" and st["partners"] == 2 and st["properties"] == 8
    assert st["area_median"] == pytest.approx(median([480, 380, 600, 720, 650, 520, 480, 520]), abs=0.06)
    assert st["rent_sqm_median"] == me["rent_sqm_median"]  # Augsburg has no rent figures
    assert body["cluster"]["key"] == "Süd-Ost" and body["cluster"]["partners"] == 2

    everything = sample.get(API).json()
    assert body["overall"]["partners"] == 10 and body["overall"]["properties"] == 44
    assert body["overall"]["rent_sqm_median"] == everything["totals"]["rent_sqm_median"]
    assert body["overall"]["pot10_median"] == everything["totals"]["pot10_median"]
    assert len(body["others"]) == 40 and ROTH not in {p["project_gid"] for p in body["others"]}


def test_project_location_without_numbers(sample):
    body = sample.get(f"{API}/projects/{POHL}").json()
    me = body["partner"]
    assert me["properties"] == 5 and me["with_rent"] == 0
    assert me["rent_sqm_median"] is None and me["pot10_median"] is None and me["cost_per_member_median"] is None
    assert body["state"]["key"] == "Thüringen" and body["overall"]["rent_sqm_median"] is not None


def test_project_location_unknown_project(sample):
    res = sample.get(f"{API}/projects/does-not-exist")
    assert res.status_code == 404 and res.json()["code"] == "project_not_found"


def test_project_location_without_portfolio_fields_or_properties(client, real_store):
    engine = asana_store.new_engine()
    now = datetime(2026, 11, 1, tzinfo=UTC)
    with Session(engine) as db:
        db.add(PartnerProject(gid="P", name="01.10.2026 - Alex Probe", partner_name="Alex Probe", synced_at=now,
                              fields={}))
        db.add(PartnerTask(project_gid="P", gid="1", position=1, name="Standort finden & bewerten", fields=[]))
        db.commit()
    asana_store.write(real_store.path, engine)

    body = client.get(f"{API}/projects/P").json()
    assert body["project"]["state"] is None and body["state"] is None and body["cluster"] is None
    assert body["partner"]["properties"] == 0 and body["points"] == [] and body["others"] == []
    assert body["overall"]["partners"] == 1 and body["overall"]["rent_sqm_median"] is None
