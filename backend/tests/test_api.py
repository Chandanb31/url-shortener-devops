"""API tests. Uses SQLite by default; CI runs them against PostgreSQL via DATABASE_URL."""
import os
import sys
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///./test.db")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def clean_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def test_health_and_ready(client):
    assert client.get("/health").json()["status"] == "ok"
    assert client.get("/ready").status_code == 200


def test_create_and_redirect(client):
    r = client.post("/api/links", json={"url": "https://example.com/page"})
    assert r.status_code == 201
    body = r.json()
    assert len(body["code"]) == 7
    assert body["short_url"].endswith(f"/s/{body['code']}")

    redirect = client.get(f"/s/{body['code']}", follow_redirects=False)
    assert redirect.status_code == 307
    assert redirect.headers["location"] == "https://example.com/page"


def test_clicks_are_counted(client):
    code = client.post("/api/links", json={"url": "https://example.com"}).json()["code"]
    for _ in range(3):
        client.get(f"/s/{code}", follow_redirects=False)
    stats = client.get(f"/api/links/{code}").json()
    assert stats["clicks"] == 3
    assert sum(d["clicks"] for d in stats["daily"]) == 3
    assert client.get("/api/overview").json()["total_clicks"] == 3


def test_custom_alias_and_conflict(client):
    assert client.post("/api/links", json={"url": "https://a.com", "alias": "my-link"}).status_code == 201
    assert client.post("/api/links", json={"url": "https://b.com", "alias": "my-link"}).status_code == 409


@pytest.mark.parametrize("payload", [
    {"url": "not a url"},
    {"url": "ftp://example.com"},
    {"url": "https://example.com", "alias": "a"},          # too short
    {"url": "https://example.com", "alias": "bad alias!"}, # invalid characters
    {"url": "https://example.com", "alias": "api"},        # reserved
])
def test_validation(client, payload):
    assert client.post("/api/links", json=payload).status_code == 422


def test_unknown_code_is_404(client):
    assert client.get("/s/nope123", follow_redirects=False).status_code == 404
    assert client.get("/api/links/nope123").status_code == 404


def test_metrics_exposed(client):
    client.post("/api/links", json={"url": "https://example.com"})
    text = client.get("/metrics").text
    assert "links_created_total" in text
    assert "http_request_duration_seconds" in text
