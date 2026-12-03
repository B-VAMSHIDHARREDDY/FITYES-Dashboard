import pytest

from app.services import partner_rent

API = "/api/v1/partner-rent"
SAMPLE = {"X-Sample-Data": "1"}  # reads app/sample/asana_partners_sample.json


def _item(**over) -> dict:
    base = {
        "project_gid": "p1", "gid": "t1", "partner_name": "Partner", "address": "Hauptstraße 1, 04109 Leipzig",
        "city": "Leipzig", "status": "Mietvertrag unterschrieben", "status_color": "green", "stage": "signed",
        "completed": False, "opening_on": None, "area_sqm": 400.0, "rent_month": 4800.0, "price_per_sqm": 12.0,
        "service_charges_per_sqm": 3.0, "conversion_costs": 120000.0, "rent_free_months": 3.0,
        "potential_10": 9600.0,
    }
    return {**base, **over}


def test_per_property_figures():
    r = partner_rent._figures(_item())
    assert r["cold_month"] == 4800 and r["service_month"] == 1200 and r["warm_month"] == 6000
    assert r["warm_sqm"] == 15
    assert r["rent_free_value"] == 4800 * 3
    # 9 paying months of cold rent + 12 months of service charges + conversion
    assert r["year1_cost"] == 4800 * 9 + 1200 * 12 + 120000
    assert r["conversion_months"] == 20  # 120 000 ÷ 6 000 warm
    assert r["cost_per_member"] == 0.5
    assert r["issues"] == []


def test_missing_and_implausible_values_are_flagged_not_zeroed():
    r = partner_rent._figures(_item(service_charges_per_sqm=None, rent_free_months=None, conversion_costs=None))
    assert r["warm_month"] is None and r["issues"] == ["no_service"]
    assert r["year1_cost"] == 4800 * 12
    bad = partner_rent._figures(_item(price_per_sqm=480.0, rent_month=192000.0))
    assert bad["cold_month"] is None and bad["year1_cost"] is None and "implausible" in bad["issues"]


def test_portfolio_price_per_sqm_is_area_weighted():
    small = partner_rent._figures(_item(gid="a", area_sqm=100.0, rent_month=2000.0, price_per_sqm=20.0))
    big = partner_rent._figures(_item(gid="b", area_sqm=900.0, rent_month=9000.0, price_per_sqm=10.0))
    totals = partner_rent._portfolio([small, big])
    assert totals["cold_sqm"] == 11  # 11 000 ÷ 1 000 m², not the plain average 15
    assert totals["cold_month"] == 11000 and totals["warm_month"] == 11000 + 3000


def test_market_comparison_uses_city_peers_then_everyone():
    rows = [partner_rent._figures(_item(gid=str(i), price_per_sqm=p, rent_month=p * 400)) for i, p in
            enumerate([10.0, 12.0, 14.0, 16.0])]
    rows.append(partner_rent._figures(_item(gid="x", city="Köln", price_per_sqm=20.0, rent_month=8000.0)))
    partner_rent._add_market(rows)
    assert rows[0]["market_basis"] == "city" and rows[0]["market_sqm"] == 14  # 12, 14, 16 (not itself)
    assert rows[-1]["market_basis"] == "all" and rows[-1]["market_sqm"] == 13
    assert rows[-1]["vs_market"] == pytest.approx(20 / 13 - 1, abs=1e-3)


def test_leading_candidate_is_furthest_along_then_cheapest():
    a = partner_rent._figures(_item(gid="a", stage="search", rent_month=1000.0))
    b = partner_rent._figures(_item(gid="b", stage="viewing", rent_month=6000.0))
    c = partner_rent._figures(_item(gid="c", stage="viewing", rent_month=5000.0))
    assert partner_rent._leading([a, b, c])["gid"] == "c"


def test_rent_endpoint_on_sample_data(client):
    body = client.get(API, headers=SAMPLE).json()
    signed = body["signed"]
    assert signed["count"] == len(body["leases"]) > 0
    assert signed["warm_month"] == pytest.approx(signed["cold_month"] + signed["service_month"], abs=0.01)
    assert all(r["stage"] == "signed" for r in body["leases"])
    # one leading candidate per partner, none of them a partner who already signed
    partners = [r["project_gid"] for r in body["leading"]]
    assert len(partners) == len(set(partners))
    assert not set(partners) & {r["project_gid"] for r in body["leases"]}
    pipe = body["pipeline"]
    assert pipe["cold_month"] == pytest.approx(sum(r["cold_month"] for r in body["leading"]), abs=0.01)
    assert sum(s["partners"] for s in pipe["by_stage"]) == len(body["leading"])
    m = body["market"]
    assert m["cold_sqm_p25"] <= m["cold_sqm_median"] <= m["cold_sqm_p75"]


def test_rent_requires_sign_in(anon_client):
    assert anon_client.get(API).status_code == 401
