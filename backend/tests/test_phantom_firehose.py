"""Firehose scout: filtering, country tags, resume after a crash, retries and de-duplication. No network."""

import asyncio
import io
import json
import zipfile
from datetime import datetime

import httpx

from app.phantom import firehose as F


def _row(url, title, locs=""):
    c = [""] * 27
    c[1], c[3], c[4], c[9], c[26] = "20261126000000", "src.com", url, locs, f"<PAGE_TITLE>{title}</PAGE_TITLE>"
    return "\t".join(c)


def _zip(*rows):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("x.csv", "\n".join(rows) + "\n")
    return b.getvalue()


BLOB = _zip(
    _row("https://a.com/1", "Johor data centre gets power", "4#Johor#MY#MY01#1#2#3;1#Singapore#SN#SN#1#2#3"),
    _row("https://a.com/new-data-center-ohio", "Plans approved", "1#United States#US#US#1#2#3"),
    _row("https://a.com/3", "Cricket score", "1#India#IN#IN#1#2#3"),
    "broken\trow",
)


def test_scan_keeps_only_data_centre_records_and_tags_countries():
    r = F.scan(BLOB)
    assert (r["rows"], r["malformed"]) == (4, 1)
    assert [(h["url"], h["countries"]) for h in r["hits"]] == [
        ("https://a.com/1", ["Malaysia", "Singapore"]), ("https://a.com/new-data-center-ohio", [])]


def test_a_day_is_96_quarter_hours():
    s = F.slots(datetime(2026, 11, 26), 1)
    assert (len(s), s[0], s[-1]) == (96, "20261126000000", "20261126234500")


def _fetch(handler):
    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
            return await F.fetch_slot(c, "20261126000000", backoff=0)
    return asyncio.run(go())


def test_fetch_retries_a_truncated_file_and_records_gaps_and_failures():
    replies = [httpx.Response(503), httpx.Response(200, content=BLOB[:40]), httpx.Response(200, content=BLOB)]
    assert _fetch(lambda req: replies.pop(0))["status"] == "ok"
    assert _fetch(lambda req: httpx.Response(404))["status"] == "missing"
    assert _fetch(lambda req: httpx.Response(500))["status"] == "failed"


def test_resume_skips_finished_files_and_retries_failed_and_half_written_ones(tmp_path, monkeypatch):
    cp, s = tmp_path / "c.jsonl", F.slots(datetime(2026, 11, 26), 1)
    cp.write_text("\n".join([json.dumps({"slot": s[0], "status": "missing"}),
                             json.dumps({"slot": s[1], "status": "failed"}), '{"slot": "' + s[2]]), encoding="utf-8")
    asked = []

    async def fake(client, slot):
        asked.append(slot)
        return {"slot": slot, "status": "missing"}

    monkeypatch.setattr(F, "fetch_slot", fake)
    asyncio.run(F.run(datetime(2026, 11, 26), 1, cp))
    assert sorted(asked) == s[1:]
    assert len({r["slot"] for r in F.load(cp) if r.get("status") == "missing"}) == 96


def test_summary_dedupes_by_url_and_title_and_the_last_attempt_wins():
    ok = {"status": "ok", **F.scan(BLOB)}
    res, cands = F.summarise([{"slot": "1", "status": "failed"}, {"slot": "1", **ok}, {"slot": "2", **ok},
                              {"run_seconds": 2.0, "files": 2}])
    assert (res["files_scanned"], res["files_failed"], res["records_scanned"]) == (2, 0, 8)
    assert (res["data_centre_records"], res["after_dedupe"], res["mention_a_tracked_country"]) == (4, 2, 1)
    assert res["by_country"]["Malaysia"] == 1 and cands[0]["url"] == "https://a.com/1"


def test_html_entities_do_not_hide_duplicates():
    hits = [{"url": u, "title": t, "source": "s", "seen": "1", "countries": ["India"]}
            for u, t in (("a", "Assam data centre &#x2013; approved"), ("b", "Assam data centre – approved"))]
    res, cands = F.summarise([{"slot": "1", "status": "ok", "rows": 2, "malformed": 0, "zip_bytes": 1, "raw_bytes": 1, "hits": hits}])
    assert res["after_dedupe"] == 1 and cands[0]["title"] == "Assam data centre – approved"


def test_ingest_skips_known_links_and_sends_the_rest_through_the_normal_pipeline(monkeypatch):
    from app import database
    from app.phantom import pipeline, run_extract, sources, store
    from app.phantom.models import PhArticle
    from tests.conftest import TestSessionLocal
    for m in (database, store):
        monkeypatch.setattr(m, "SessionLocal", TestSessionLocal)
    monkeypatch.setattr(database, "init_db", lambda: None)
    db = TestSessionLocal()
    db.add(PhArticle(url="known", title="old story"))
    db.commit()
    steps = []

    async def fetch(items, concurrency):
        steps.append([i.url for i in items])
        return [sources.FetchedArticle(i, "Johor data centre campus of 40 MW", "full", "h") for i in items]

    async def extract(limit):
        steps.append("extract")

    monkeypatch.setattr(sources, "fetch_all", fetch)
    monkeypatch.setattr(run_extract, "main", extract)
    monkeypatch.setattr(pipeline, "rebuild_projects", lambda: steps.append("rebuild") or {"mentions": 0})
    c = {"title": "Johor data centre", "source": "s.com", "seen": "20261126000000", "countries": ["Malaysia"]}
    r = asyncio.run(F.ingest(10, [{"url": "known", **c}, {"url": "new", **c}]))
    assert steps == [["new"], "extract", "rebuild"] and (r["already_known"], r["articles_new"]) == (1, 1)
    assert db.query(PhArticle).filter(PhArticle.url == "new").one().relevant is True
    db.close()
