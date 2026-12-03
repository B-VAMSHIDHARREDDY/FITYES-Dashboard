"""Partner list (Excel import = Client rows): list, detail and fill-in of missing fields."""

API = "/api/v1/clients"


def _first(client) -> dict:
    page = client.get(API, params={"page_size": 1}).json()
    assert page["total"] > 0
    return page["items"][0]


def test_get_one_partner_matches_list_row(client):
    row = _first(client)
    r = client.get(f"{API}/{row['id']}")
    assert r.status_code == 200, r.text
    one = r.json()
    assert one == row
    assert set(one) == {"id", "name", "email", "phone", "street", "postal_code", "city", "invoice_paid_at"}
    assert one["phone"]  # seeded partners have a phone number


def test_unknown_partner_returns_404(client):
    r = client.get(f"{API}/999999")
    assert r.status_code == 404 and r.json()["code"] == "not_found"
    assert client.patch(f"{API}/999999", json={"city": "Köln"}).status_code == 404


def test_non_numeric_id_is_rejected(client):
    assert client.get(f"{API}/abc").status_code == 422


def test_detail_reflects_patch(client):
    row = _first(client)
    r = client.patch(f"{API}/{row['id']}", json={"city": "  Leipzig ", "postal_code": "04109"})
    assert r.status_code == 200, r.text
    one = client.get(f"{API}/{row['id']}").json()
    assert one["city"] == "Leipzig" and one["postal_code"] == "04109"
    assert one["name"] == row["name"]  # fields not sent stay unchanged


def test_detail_requires_auth(anon_client, client):
    row = _first(client)
    assert anon_client.get(f"{API}/{row['id']}", headers={"Authorization": ""}).status_code == 401


def test_sample_mode_detail(client):
    headers = {"X-Sample-Data": "1"}
    page = client.get(API, params={"page_size": 1}, headers=headers).json()
    row = page["items"][0]
    one = client.get(f"{API}/{row['id']}", headers=headers)
    assert one.status_code == 200 and one.json()["id"] == row["id"]
    assert client.get(f"{API}/999999", headers=headers).status_code == 404
