"""Autopilot: the LLM picks the next job; code decides whether that job may run. No network, no model."""

from datetime import datetime, timedelta, timezone

import pytest

from app.phantom import autopilot as A
from app.phantom.models import PhProject, PhRun
from tests.conftest import TestSessionLocal

NOW = datetime.now(timezone.utc)


@pytest.fixture
def db(monkeypatch):
    monkeypatch.setattr(A, "SessionLocal", TestSessionLocal)
    s = TestSessionLocal()
    s.add_all([PhProject(name="Sure", country="India", capacity_mw=900, reality_score=0.99, stage=5),
               PhProject(name="Coin flip", country="India", capacity_mw=500, reality_score=0.5, stage=1)])
    s.commit()
    yield s
    s.close()


def _choices(monkeypatch, *picks):
    seen, left = [], list(picks)

    async def llm(system, user, cls, **kw):
        seen.append(user)
        tool, target = left.pop(0)
        return {"reason": "r", "tool": tool, "target": target}, {}

    async def act(tool, target):
        ran.append((tool, target))
        return {"status": "completed", "round1_new": 7, "projects": 9}
    ran = []
    monkeypatch.setattr(A, "structured", llm)
    monkeypatch.setattr(A, "act", act)
    return seen, ran


def test_the_most_uncertain_megawatts_come_first_and_recent_work_is_not_offered_again(db):
    obs = A.observe(db)
    assert obs["projects"]["P1"]["name"] == "Coin flip" and obs["countries"]["india"] is None
    db.add_all([PhRun(region="india", status="completed", started_at=NOW - timedelta(days=3)),
                PhRun(region=f"investigate:{obs['projects']['P1']['id']}", status="completed", started_at=NOW - timedelta(days=1), stats={})])
    db.commit()
    obs = A.observe(db)
    assert [p["name"] for p in obs["projects"].values()] == ["Sure"] and obs["countries"]["india"] == 3


async def test_results_feed_the_next_decision_and_the_session_is_logged(db, monkeypatch):
    seen, ran = _choices(monkeypatch, ("hunt", "India"), ("stop", ""))
    r = await A.session(3)
    assert ran == [("hunt", "india")] and r["actions"] == 1 and "7 new articles" in seen[1]
    run = db.query(PhRun).filter(PhRun.region == "autopilot").one()
    assert run.status == "completed" and [s["tool"] for s in run.log] == ["hunt", "stop"]


async def test_bad_and_repeated_choices_are_refused_and_end_the_session(db, monkeypatch):
    seen, ran = _choices(monkeypatch, ("hunt", "india"), ("hunt", "india"), ("investigate", "P99"))
    r = await A.session(5)
    assert ran == [("hunt", "india")] and "already hunted" in seen[2] and "unknown project" in r["log"][2]["result"]


async def test_a_crash_is_recorded_and_a_running_hunt_blocks_the_session(db, monkeypatch):
    async def boom(*a, **k):
        raise RuntimeError("model down")
    monkeypatch.setattr(A, "structured", boom)
    assert (await A.session())["status"] == "failed"
    db.add(PhRun(region="india", status="running"))
    db.commit()
    assert (await A.session())["status"] == "skipped"


def test_feedback_is_stored_and_summarised(client, auth_headers):
    url = "/api/v1/phantom/feedback"
    assert client.post(url, json={"kind": "answer", "subject": "q", "useful": True}).status_code in (401, 403)
    client.post(url, json={"kind": "answer", "subject": "q", "useful": False, "note": "wrong city"}, headers=auth_headers)
    r = client.get(url, headers=auth_headers).json()
    assert (r["answer"]["total"], r["answer"]["useful"], r["answer"]["notes"][0]["note"], r["project"]["total"]) == (1, 0, "wrong city", 0)
    assert client.get("/api/v1/phantom/autopilot").json() == {"sessions": []}
