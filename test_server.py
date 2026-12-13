import os
import secrets
os.environ["PANEL_PASSWORD"] = secrets.token_hex(24)
from fastapi.testclient import TestClient
from server import app

with TestClient(app) as client:
    for path in ("/ui", "/dashboard", "/docs", "/openapi.json"):
        assert client.get(path).status_code == 401
    assert client.post("/buses", json={}).status_code == 401
    os.environ["PUBLIC_DEMO"] = "1"
    assert client.get("/ui").status_code == 200
    assert client.get("/docs").status_code == 401
    assert client.post("/buses", json={}).status_code == 401
    assert client.patch("/buses/1", json={}).status_code == 401
    assert client.delete("/routes/1").status_code == 401
    client.auth = ("operator", os.environ["PANEL_PASSWORD"])
    assert client.get("/ui").status_code == 200
    assert client.post("/buses", headers={"sec-fetch-site": "cross-site"}, json={}).status_code == 403
    if os.getenv("DB_NAME"):
        assert client.get("/healthz").status_code == 200
        print(client.get("/dashboard").json()["kpis"])
    print("Access checks passed")
