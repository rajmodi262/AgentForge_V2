"""AgentForge AI — Integration Tests

End-to-end tests for the full pipeline:
register → create project → start workflow → check results → download report

Uses fixtures from conftest.py (setup_database, client, auth_headers, etc.)
"""

import pytest


# ─────────────────────────────── Auth Tests ───────────────────────────────

class TestAuth:
    def test_register_success(self, client):
        resp = client.post("/api/v1/auth/register", json={
            "email": "new@test.com",
            "password": "SecurePass1",
            "name": "New User"
        })
        assert resp.status_code == 200
        data = resp.json()
        assert "access_token" in data
        assert data["token_type"] == "bearer"

    def test_register_duplicate_email(self, client):
        payload = {"email": "dup@test.com", "password": "SecurePass1"}
        client.post("/api/v1/auth/register", json=payload)
        resp = client.post("/api/v1/auth/register", json=payload)
        assert resp.status_code == 400
        assert "already registered" in resp.json()["detail"].lower()

    def test_register_weak_password(self, client):
        resp = client.post("/api/v1/auth/register", json={
            "email": "weak@test.com",
            "password": "short"
        })
        assert resp.status_code == 422  # Pydantic validation error

    def test_login_success(self, client):
        # Register first
        client.post("/api/v1/auth/register", json={
            "email": "login@test.com",
            "password": "LoginPass1"
        })
        # Login
        resp = client.post("/api/v1/auth/login", json={
            "email": "login@test.com",
            "password": "LoginPass1"
        })
        assert resp.status_code == 200
        assert "access_token" in resp.json()

    def test_login_wrong_password(self, client):
        client.post("/api/v1/auth/register", json={
            "email": "wrong@test.com",
            "password": "CorrectPass1"
        })
        resp = client.post("/api/v1/auth/login", json={
            "email": "wrong@test.com",
            "password": "WrongPass1"
        })
        assert resp.status_code == 401

    def test_get_me(self, client, auth_headers):
        resp = client.get("/api/v1/auth/me", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json()["email"] == "tester@example.com"

    def test_get_me_no_token(self, client):
        resp = client.get("/api/v1/auth/me")
        assert resp.status_code == 401


# ─────────────────────────────── Project Tests ───────────────────────────────

class TestHealth:
    def test_root(self, client):
        resp = client.get("/")
        assert resp.status_code == 200
        data = resp.json()
        assert data["service"] == "Phantom Hunter"
        assert data["version"] == "1.0.0"

    def test_health_never_shows_database_error_details(self, client, monkeypatch):
        def broken():
            raise RuntimeError("secret-host:5432 refused")
        monkeypatch.setattr("app.main.SessionLocal", broken)
        resp = client.get("/health")
        assert resp.json()["database"] == "error" and "secret-host" not in resp.text

    def test_health(self, client):
        resp = client.get("/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "healthy"
        assert "ai_provider" in data


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
