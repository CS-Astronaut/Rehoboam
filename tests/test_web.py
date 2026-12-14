"""The SPA is served from the same origin as the API, and the mount cannot
shadow the API routes or escape the build directory."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "rehoboam"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient

import rehoboam_api

pytestmark = pytest.mark.skipif(
    not rehoboam_api.STATIC_DIR.is_dir(),
    reason="web build missing — run: npm --prefix rehoboam/web run build",
)


@pytest.fixture(scope="module")
def client():
    return TestClient(rehoboam_api.app)


def test_entry_serves_the_built_spa(client):
    res = client.get("/")
    assert res.status_code == 200
    assert "text/html" in res.headers["content-type"]
    assert "<title>REHOBOAM" in res.text


def test_api_routes_survive_the_static_mount(client):
    """The mount at / is registered last, so /api must still resolve."""
    assert client.get("/api/board").status_code == 200


def test_public_assets_are_served(client):
    res = client.get("/icon.png")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("image/")


def test_path_traversal_is_refused(client):
    assert client.get("/../../etc/passwd").status_code == 404
    assert client.get("/%2e%2e%2f%2e%2e%2fetc%2fpasswd").status_code == 404
