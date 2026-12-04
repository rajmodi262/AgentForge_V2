"""Ask the Tracker: the LLM only reads the question; names, counts and totals come from the database."""

import pytest

from app.phantom import chat
from app.phantom.ask_eval import mark
from app.phantom.grounding import drop_ungrounded, ungrounded
from app.phantom.models import PhProject
from tests.conftest import TestSessionLocal


@pytest.fixture
def tracker(monkeypatch):
    monkeypatch.setattr(chat, "SessionLocal", TestSessionLocal)
    db = TestSessionLocal()
    db.add_all([PhProject(name=n, developer=d, city=c, state=s, country=k, capacity_mw=mw, stage=st, reality_score=r) for n, d, c, s, k, mw, st, r in [
        ("Alpha", "Yotta", "Navi Mumbai", "Maharashtra", "India", 100, 5, 0.9), ("Beta", "Yotta", "Mumbai", "Maharashtra", "India", 900, 0, 0.1),
        ("Gamma", "YTL", "Kulai", "Johor", "Malaysia", 500, 4, 0.8), ("Delta", "YTL", "Johor", "Johor", "Malaysia", None, 4, 0.6)]])
    db.commit()
    db.close()


def _reads_as(monkeypatch, **form):
    async def fake(system, user, cls, **kw):
        return {"standalone_question": "", "intent": "count", **form}, {"tokens": 1}
    monkeypatch.setattr(chat, "structured", fake)


async def test_counts_and_totals_are_computed_not_written(tracker, monkeypatch):
    _reads_as(monkeypatch, intent="count", status="live")       # a condition the LLM made up is ignored
    assert (await chat.ask("How many Johor projects are being built?"))["answer"].startswith("2 projects (state: Johor")
    _reads_as(monkeypatch, intent="total_mw")
    r = await chat.ask("Total MW for YTL?")
    assert r["answer"].startswith("500.0 MW") and "1 do not" in r["answer"]


async def test_navi_mumbai_is_not_mumbai_and_lists_cite_their_projects(tracker, monkeypatch):
    _reads_as(monkeypatch, intent="list")
    assert [s["name"] for s in (await chat.ask("Show Navi Mumbai projects"))["sources"]] == ["Alpha"]
    assert [s["name"] for s in (await chat.ask("Show Indian projects"))["sources"]] == ["Beta", "Alpha"]


async def test_unknown_place_and_outside_questions_are_declined(tracker, monkeypatch):
    _reads_as(monkeypatch, intent="count", place="Japan")
    r = await chat.ask("How many projects in Japan?")
    assert "no projects for Japan" in r["answer"] and r["sources"] == []
    _reads_as(monkeypatch, intent="count")                 # the LLM missed the name: code still notices it
    for q in ("How many data centres are in Japan?", "How many projects does Tesla have?", "Show YTL projects in Peru", "how many data centres in thailand"):
        assert "has no projects for" in (await chat.ask(q))["answer"]
    assert (await chat.ask("How many projects are there above 400 MW?"))["answer"].startswith("2 projects")
    _reads_as(monkeypatch, intent="outside")
    assert "not something the tracker knows" in (await chat.ask("Who is the CEO of Yotta?"))["answer"]


async def test_a_follow_up_keeps_what_it_does_not_replace_and_a_new_topic_starts_clean(tracker, monkeypatch):
    _reads_as(monkeypatch, intent="count", standalone_question="How many projects in Malaysia are under construction?")   # the LLM lost "Johor"
    q = (await chat.ask("and the ones under construction?", ["How many Johor projects are live?"]))["query"]
    assert (q["state"], q["status"], q.get("country")) == ("Johor", "under_construction", None)
    q = (await chat.ask("and in India?", ["How many YTL projects in Johor are live?"]))["query"]
    assert (q["country"], q["developer"], q["status"], q.get("state")) == ("India", "YTL", "live", None)
    assert "no projects for Peru" in (await chat.ask("and in Peru?", ["How many Johor projects are live?"]))["answer"]
    _reads_as(monkeypatch, intent="count", standalone_question="How many projects does Yotta have?")
    q = (await chat.ask("How many projects does Yotta have?", ["How many Johor projects are live?"]))["query"]
    assert q["developer"] == "Yotta" and q["status"] is None and "state" not in q


async def test_explanations_lose_sentences_with_invented_numbers(tracker, monkeypatch):
    async def fake(system, user, cls, **kw):
        if cls is chat.Reading:
            return {"standalone_question": "", "intent": "explain"}, {"tokens": 1}
        return {"answer": "Gamma is 500 MW [S1]. It cost 750 million [S1]. See [S9].", "cited": ["S1", "S9"]}, {"tokens": 2}
    monkeypatch.setattr(chat, "structured", fake)
    r = await chat.ask("Why is Gamma real?")
    assert "500 MW" in r["answer"] and "750" not in r["answer"] and "S9" not in r["answer"]
    assert [s["id"] for s in r["sources"]] == ["S1"]


def test_number_check_converts_gigawatts_and_ignores_citations():
    assert ungrounded("1.5 GW by 2027 [S7]", "1,500 MW, 2027") == set()
    assert drop_ungrounded("It is 40 MW. It opens in 2031.", "40 MW")[1] == ["It opens in 2031."]


def test_conditions_come_from_the_words_in_the_question():
    c = chat.conditions("Which live projects over 1.5 GW should a chiller supplier call?")
    assert (c["status"], c["min_mw"], c["buyer"], c["outlook"]) == ("live", 1500, "cooling", None)
    assert not any(chat.conditions("How many projects does CtrlS have?").values())
    assert chat.conditions("Who has the most?")["rank_what"] == "developer"
    assert chat.conditions("sites under 50 MW under construction")["max_mw"] == 50


def test_marking():
    src = [{"project_id": "a-1", "name": "Alpha"}]
    assert mark("number", [1500], {"answer": "About 1.5 GW [S3]"}) and not mark("number", [3], {"answer": "none [S3]"})
    assert mark("cites", ["a1"], {"answer": "", "sources": src}) and not mark("cites", ["b2"], {"answer": "", "sources": src})
    assert mark("refuse", [], {"answer": "Not covered."}) and not mark("refuse", [], {"answer": "No, 5", "sources": src})


async def test_messy_questions_get_the_right_filter_or_an_honest_no(tracker, monkeypatch):
    """The six-person test: these were answered for the whole tracker, for the opposite, or not at all."""
    _reads_as(monkeypatch, intent="outside")                       # the LLM is no help here: the words have to be enough
    ans = lambda q: chat.ask(q)                                    # noqa: E731
    assert (await ans("how many in Maylasia"))["answer"].startswith("2 projects (country: Malaysia")
    assert (await ans("How many projects are not live?"))["answer"].startswith("3 projects")
    assert (await ans("How many projects outside India?"))["answer"].startswith("2 projects (not country: India")
    assert (await ans("How many projects are in India or Malaysia?"))["answer"].startswith("4 projects")
    assert (await ans("How many projects are between 100 and 500 MW?"))["answer"].startswith("2 projects")
    assert (await ans("How many projects have no capacity stated?"))["answer"].startswith("1 project ")
    assert (await ans("Smallest project in India"))["sources"][0]["name"] == "Alpha"
    assert (await ans("What percentage of projects are live?"))["answer"].startswith("25.0% of projects")
    assert {s["name"] for s in (await ans("yotta"))["sources"]} == {"Alpha", "Beta"}
    assert [s["name"] for s in (await ans("fake ones"))["sources"]] == ["Beta"]
    _reads_as(monkeypatch, intent="count")
    r = await ans("How many projects have a swimming pool?")       # a condition it can't apply is named, never skipped
    assert "swimming pool" in r["answer"] and not r["sources"]


async def test_questions_about_the_site_are_answered_without_the_llm(tracker, monkeypatch):
    async def never(*a, **k):
        raise AssertionError("no LLM needed")
    monkeypatch.setattr(chat, "structured", never)
    for q, word in (("hi", "Hello"), ("what is a data centre", "electricity"), ("How is the score calculated?", "reality score"), ("What is TNB?", "Tenaga"), ("\U0001F47B", "words")):
        assert word in (await chat.ask(q))["answer"]
