import pytest

from app.db import asana_store
from app.models.asana import PartnerTask
from app.services.partner_properties import is_property, looks_like_address, parse_number, split_address
from scripts.sample_partner_board import STATUS

API = "/api/v1/partner-properties"
SAMPLE = {"X-Sample-Data": "1"}  # reads app/sample/asana_partners_sample.json


@pytest.fixture
def sample(client):
    client.headers.update(SAMPLE)
    return client


def _task(name: str, fields: dict[str, str]) -> PartnerTask:
    return PartnerTask(project_gid="p", gid="t", name=name,
                       fields=[{"gid": n, "name": n, "type": "text", "value": v, "color": None} for n, v in fields.items()])


def test_detection_rule():
    # the real Krefeld task: address name, area + status, hardly any numbers
    assert is_property(_task("Obergath 154, 47805 Krefeld-Fischeln",
                             {"Art": "Immobilie", "Bereich": "Immobilie", "Status - Immobilie": "Besichtigung abgeschlossen"}))
    # property fields without an address-like name
    assert is_property(_task("Objekt am Bahnhof", {"Status - Immobilie": "Angefragt", "QM-Fläche": "500"}))
    # older template: Art = Immobilie, no status yet
    assert is_property(_task("Hauptstraße 12", {"Art": "Immobilie"}))
    # template to-dos in the property area are not properties
    assert not is_property(_task("Standort einreichen", {"Bereich": "Immobilie", "Status - Immobilie": "Gefundene Immobilie"}))
    assert not is_property(_task("Deckenhöhe/Statik-Check", {"Status - Immobilie": "Besichtigung abgeschlossen"}))
    # an address outside the property area (e.g. studio data) is not a property
    assert not is_property(_task("Obergath 154, 47805 Krefeld", {"Bereich": "Studio Daten", "Studio Adresse": "x"}))
    assert looks_like_address("Am Markt 3a, Köln") and not looks_like_address("Schritt 2")


def test_parsing_helpers():
    assert parse_number("520") == 520 and parse_number("7.68") == 7.68
    assert parse_number("1.234,56 €") == 1234.56 and parse_number("5,160") == 5160 and parse_number("12,29") == 12.29
    assert parse_number("ca. 450 m²") == 450 and parse_number("") is None and parse_number("n/a") is None
    assert split_address("Obergath 154, 47805 Krefeld-Fischeln") == ("Obergath 154", "47805", "Krefeld-Fischeln")
    assert split_address("Am Markt 3a, Köln") == ("Am Markt 3a", None, "Köln")


def test_lists_only_property_tasks(sample):
    body = sample.get(API, params={"state": "all"}).json()
    assert body["total"] == len(body["items"]) > 0
    names = {i["name"] for i in body["items"]}
    assert "Standort einreichen" not in names and "Kriterien zum Mietvertrag" not in names
    assert all(i["postal_code"] and i["city"] for i in body["items"])  # sample addresses all have a postal code
    assert {p["partner_name"] for p in body["partners"]} >= {"Marco Lindqvist"}  # old template too
    assert sum(p["count"] for p in body["partners"]) == body["totals"]["properties"] == body["total"]


def test_numbers_are_parsed(sample):
    items = sample.get(API, params={"state": "all"}).json()["items"]
    full = [i for i in items if i["rent_month"] is not None]
    assert full
    for i in full:
        assert i["area_sqm"] > 0 and i["price_per_sqm"] == pytest.approx(i["rent_month"] / i["area_sqm"], abs=0.01)
        assert i["potential_7"] <= i["potential_10"] <= i["potential_15"]
    assert any(i["opening_on"] for i in items)
    assert any(i["comments"] for i in items) and any(i["attachments"] for i in items)
    assert all(i["partner_manager"] for i in items)


def test_status_chips_follow_asana_order(sample):
    body = sample.get(API).json()
    values = [s["value"] for s in body["statuses"]]
    assert values[: len(STATUS["Immobilie"])] == [name for name, _ in STATUS["Immobilie"]]
    by_value = {s["value"]: s for s in body["statuses"]}
    assert by_value["Mietvertrag unterschrieben"]["color"] == "magenta"  # new template wins over the old colour
    assert by_value["Immobilie Lost"]["stage"] == "lost" and by_value["Besichtigung"]["stage"] == "viewing"
    assert sum(s["count"] for s in body["statuses"]) == body["totals"]["properties"]
    t = body["totals"]
    assert t["pipeline"] + t["signed"] + t["lost"] <= t["properties"] and t["avg_price_per_sqm"] > 0
    # one definition across pages: open (not completed in Asana), not signed or lost — as on the Overview
    overview = sample.get("/api/v1/partner-overview").json()["kpis"]
    assert t["pipeline"] == overview["properties_in_pipeline"] and t["signed"] == overview["signed_leases"]
    signed = [i for i in sample.get(API, params={"state": "all"}).json()["items"] if i["stage"] == "signed"]
    assert t["signed_monthly_rent"] == pytest.approx(sum(i["rent_month"] or 0 for i in signed))


def test_filters(sample):
    all_ = sample.get(API, params={"state": "all"}).json()
    active = sample.get(API).json()
    assert all(i["stage"] != "lost" for i in active["items"])
    lost = sample.get(API, params={"state": "lost"}).json()
    assert active["total"] + lost["total"] == all_["total"]

    status = next(s for s in active["statuses"] if s["count"] > 1)["value"]
    by_status = sample.get(API, params={"status": status}).json()
    assert by_status["total"] > 1 and all(i["status"] == status for i in by_status["items"])
    assert by_status["statuses"] == active["statuses"]  # chips keep their counts while one is selected

    first = all_["items"][0]
    by_partner = sample.get(API, params={"project": first["project_gid"], "state": "all"}).json()
    assert by_partner["total"] > 0 and all(i["project_gid"] == first["project_gid"] for i in by_partner["items"])

    city = first["city"]
    found = sample.get(API, params={"q": city.upper(), "state": "all"}).json()
    assert found["total"] > 0 and all(city in i["address"] or city in i["partner_name"] for i in found["items"])
    assert sample.get(API, params={"q": first["partner_name"], "state": "all"}).json()["total"] == by_partner["total"]
    assert sample.get(API, params={"q": "zzz-nothing"}).json()["total"] == 0


@pytest.mark.parametrize("sort,key,reverse", [("rent", "rent_month", True), ("area", "area_sqm", True),
                                              ("price_per_sqm", "price_per_sqm", False),
                                              ("potential", "potential_10", True), ("recent", "modified_at", True)])
def test_sort(sample, sort, key, reverse):
    items = sample.get(API, params={"sort": sort, "state": "all"}).json()["items"]
    values = [i[key] for i in items if i[key] is not None]
    assert values == sorted(values, reverse=reverse)
    # missing values go last
    seen_none = False
    for i in items:
        seen_none = seen_none or i[key] is None
        assert not (seen_none and i[key] is not None)


def test_sort_by_status_and_bad_params(sample):
    body = sample.get(API, params={"sort": "status", "state": "all"}).json()
    order = [s["value"] for s in body["statuses"]]
    ranks = [order.index(i["status"]) for i in body["items"] if i["stage"] != "lost"]
    assert ranks == sorted(ranks, reverse=True) and body["items"][-1]["stage"] == "lost"
    assert sample.get(API, params={"sort": "nope"}).status_code == 422


def test_empty_real_data(client, tmp_path, monkeypatch):
    monkeypatch.setattr(asana_store, "REAL", asana_store.JsonStore(tmp_path / "missing.json", shift_dates=False))
    body = client.get(API).json()
    assert body["total"] == 0 and body["items"] == [] and body["partners"] == []
    assert body["totals"]["properties"] == 0 and body["totals"]["avg_price_per_sqm"] is None
