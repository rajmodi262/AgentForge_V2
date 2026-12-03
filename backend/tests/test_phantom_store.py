"""Article store: de-duplication, which articles reach the LLM, and saving mentions."""

from datetime import datetime, timezone

import pytest

from app.phantom import store
from app.phantom.models import PhArticle, PhMention, PhRun
from app.phantom.sources import FeedItem, FetchedArticle
from tests.conftest import TestSessionLocal

D = datetime(2026, 9, 1, tzinfo=timezone.utc)
BODY = "AirTrunk will build a 150 MW data centre campus in Johor."


@pytest.fixture(autouse=True)
def _test_db(monkeypatch):
    monkeypatch.setattr(store, "SessionLocal", TestSessionLocal)


def _art(url, title, body=BODY, h=None):
    return FetchedArticle(FeedItem(url, title, "", "DCD", D, "bing", "q"), body, "full", h or url)


def test_save_articles_skips_known_url_hash_and_title():
    first = store.save_articles([_art("https://a/1", "AirTrunk plans JHB3 - DCD")])
    assert first == {"new": 1, "duplicates": 0}
    again = store.save_articles([
        _art("https://a/1", "different title"),                  # same URL
        _art("https://a/2", "another", h="https://a/1"),         # same body hash
        _art("https://a/3", "AirTrunk plans JHB3 - The Edge"),   # same title once the publisher is dropped
        _art("https://a/4", "Yondr buys land in Johor"),         # genuinely new
    ])
    assert again == {"new": 1, "duplicates": 3}
    db = TestSessionLocal()
    rows = {a.url: a for a in db.query(PhArticle).all()}
    db.close()
    assert set(rows) == {"https://a/1", "https://a/4"}
    assert rows["https://a/1"].relevant is True                   # data centre + a hard detail (MW)


def test_pending_articles_skip_headlines_that_name_no_project():
    db = TestSessionLocal()
    common = dict(source="x", feed="bing", published_at=D, relevant=True, extracted=False)
    db.add_all([
        PhArticle(url="u1", title="Full story", text=BODY, text_kind="full", **common),
        PhArticle(url="u2", title="AirTrunk expands in Johor", text="", text_kind="summary", **common),
        PhArticle(url="u3", title="Data centres are booming", text="", text_kind="summary", **common),
        PhArticle(url="u4", title="Old one", text=BODY, text_kind="full", **{**common, "extracted": True}),
    ])
    db.commit()
    db.close()
    titles = {p["title"] for p in store.pending_articles()}
    assert titles == {"Full story", "AirTrunk expands in Johor"}  # u3 names no developer or code; u4 is done


def test_save_mentions_marks_the_article_extracted():
    db = TestSessionLocal()
    a = PhArticle(url="u", title="t", source="x", feed="bing", published_at=D, text=BODY, text_kind="full",
                  relevant=True, extracted=False)
    db.add(a)
    db.commit()
    aid = a.id
    db.close()
    m = {"data": {"project_name": "JHB3"}, "verification": {"ok": True}, "verified_ratio": 1.0}
    assert store.save_mentions(aid, [m, m], model="qwen") == 2
    db = TestSessionLocal()
    assert db.query(PhArticle).get(aid).extracted is True
    assert db.query(PhMention).filter(PhMention.article_id == aid).count() == 2
    db.close()


def test_startup_closes_interrupted_runs_and_leaves_finished_ones(db_session):
    db_session.add_all([PhRun(region="singapore", status="running"), PhRun(region="india", status="completed", stats={"projects": 1})])
    db_session.commit()
    assert store.close_interrupted_runs() == 1
    assert store.close_interrupted_runs() == 0
    runs = {r.region: r for r in db_session.query(PhRun).all()}
    assert runs["singapore"].status == "failed" and runs["singapore"].finished_at
    assert runs["india"].status == "completed" and runs["india"].stats == {"projects": 1}
