"""Phantom Hunter — Test Fixtures

Shared fixtures for all test modules:
- In-memory SQLite database with StaticPool (shared across connections)
- FastAPI TestClient
- Auth helper (create user, get token)
"""

import os
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Force mock mode + SQLite for tests
os.environ["MOCK_MODE"] = "true"
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "test-secret-key-not-for-production"

from fastapi.testclient import TestClient
from app.database import Base, get_db
from app.main import app
from app.rate_limiter import limiter

# Disable rate limiting during tests
limiter.enabled = False


# In-memory SQLite with StaticPool — all connections share the same DB
test_engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)

# Enable foreign keys for SQLite
@event.listens_for(test_engine, "connect")
def set_sqlite_pragma(dbapi_conn, connection_record):
    cursor = dbapi_conn.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()

TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


def override_get_db():
    db = TestSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db


@pytest.fixture(autouse=True)
def setup_database():
    """Create fresh tables before each test, drop after."""
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)


@pytest.fixture
def client():
    """FastAPI test client."""
    return TestClient(app)


@pytest.fixture
def db_session():
    """Raw DB session for direct model testing."""
    db = TestSessionLocal()
    yield db
    db.close()


@pytest.fixture
def auth_headers(client):
    """Register a test user and return auth headers."""
    response = client.post("/api/v1/auth/register", json={
        "email": "tester@example.com",
        "password": "TestPass123",
        "name": "Test User",
    })
    assert response.status_code == 200, f"Registration failed: {response.text}"
    token = response.json()["access_token"]
    client.cookies.clear()   # tests sign in with the header only, so a request without it is really signed out
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def _stated_priors(monkeypatch):
    """Tests pin the scorer to its stated priors, whatever calibration.json currently holds."""
    from app.phantom import score as S
    monkeypatch.setattr(S, "PRIOR", dict(S.PRIOR_ASSUMED))
    monkeypatch.setattr(S, "CALIBRATION", None)
