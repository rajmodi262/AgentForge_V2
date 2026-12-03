"""Firehose scout: scan GDELT's whole English news stream for data-centre stories.

    python -m app.phantom.firehose --start 2026-11-26 --days 7    # scan (resumes where it stopped), then report
    python -m app.phantom.firehose --report                       # rebuild the report from the checkpoint
    python -m app.phantom.firehose --ingest 1000                  # fetch the candidate pages, then extract, verify and re-score

The other scouts ask a search engine for data-centre news. This one reads every record GDELT
publishes (one GKG file per 15 minutes) and throws away what is not about a data centre. Files are
streamed through memory and never saved; the checkpoint keeps one line per file, so a stopped run resumes.

The scan's output is *candidate links*, not projects or evidence. `--ingest` sends them through the same gate as every
other scout: robots.txt, the relevance filter, the extractor and the verifier. Only verified mentions reach the tracker.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import html
import io
import json
import re
import time
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List

import httpx

from app.phantom.export import ROOT
from app.phantom.sources import _DC, normalise_title

BASE = "https://data.gdeltproject.org/gdeltv2"
CHECKPOINT = ROOT / "phantom_firehose.jsonl"      # per-file results, git-ignored
REPORT = ROOT / "phantom_firehose.json"
CANDIDATES = ROOT / "analytics" / "firehose_candidates.csv"
COUNTRIES = {"IN": "India", "MY": "Malaysia", "SN": "Singapore", "ID": "Indonesia"}  # GDELT uses FIPS codes, not ISO
WORKERS, RETRIES = 8, 3
_TITLE = re.compile(r"<PAGE_TITLE>(.*?)</PAGE_TITLE>")


def slots(start: datetime, days: int) -> List[str]:
    return [(start + timedelta(minutes=15 * i)).strftime("%Y%m%d%H%M%S") for i in range(days * 96)]


def scan(blob: bytes) -> dict:
    """Count the records in one zipped GKG file and keep those whose title or URL names a data centre."""
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        raw = z.read(z.namelist()[0])           # zipfile checks the CRC, so a truncated download raises
    rows, bad, hits = 0, 0, []
    for line in raw.decode("utf-8", "replace").split("\n"):
        if not line:
            continue
        rows += 1
        c = line.split("\t")
        if len(c) < 27:
            bad += 1
            continue
        m = _TITLE.search(c[26])
        title = m.group(1).strip() if m else ""
        if _DC.search(title) or _DC.search(c[4]):
            tags = {p[2] for p in (loc.split("#") for loc in c[9].split(";")) if len(p) > 2}
            hits.append({"url": c[4], "title": title, "source": c[3], "seen": c[1],
                         "countries": [name for code, name in COUNTRIES.items() if code in tags]})
    return {"rows": rows, "malformed": bad, "zip_bytes": len(blob), "raw_bytes": len(raw), "hits": hits}


async def fetch_slot(client: httpx.AsyncClient, slot: str, backoff: float = 2.0) -> dict:
    error = ""
    for attempt in range(RETRIES):
        try:
            r = await client.get(f"{BASE}/{slot}.gkg.csv.zip")
            if r.status_code == 404:            # GDELT skips some quarter-hours
                return {"slot": slot, "status": "missing"}
            r.raise_for_status()
            return {"slot": slot, "status": "ok", **await asyncio.to_thread(scan, r.content)}
        except (httpx.HTTPError, zipfile.BadZipFile) as e:
            error = repr(e)[:200]
            await asyncio.sleep(backoff * 2 ** attempt)
    return {"slot": slot, "status": "failed", "error": error}


def load(path: Path = CHECKPOINT) -> List[dict]:
    """Checkpoint lines. A half-written last line (the run was killed) is skipped, so that file is scanned again."""
    out = []
    for line in path.read_text(encoding="utf-8").splitlines() if path.exists() else []:
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out


async def run(start: datetime, days: int, path: Path = CHECKPOINT) -> None:
    done = {r["slot"] for r in load(path) if r.get("status") in ("ok", "missing")}   # failed files are tried again
    todo = [s for s in slots(start, days) if s not in done]
    print(f"{len(todo)} files to scan, {len(done)} already in the checkpoint")
    sem, t0, n = asyncio.Semaphore(WORKERS), time.monotonic(), 0
    async with httpx.AsyncClient(timeout=90) as client:
        with open(path, "a", encoding="utf-8") as f:
            f.write("\n")                       # close a half-written line before appending

            async def one(slot: str) -> None:
                nonlocal n
                async with sem:
                    res = await fetch_slot(client, slot)
                f.write(json.dumps(res, ensure_ascii=False) + "\n")
                f.flush()
                n += 1
                if n % 48 == 0:
                    print(f"{n}/{len(todo)} files, {time.monotonic() - t0:.0f}s", flush=True)

            await asyncio.gather(*(one(s) for s in todo))
            if todo:
                f.write(json.dumps({"run_seconds": round(time.monotonic() - t0, 1), "files": len(todo)}) + "\n")


def summarise(lines: List[dict]) -> tuple[dict, List[dict]]:
    files: Dict[str, dict] = {r["slot"]: r for r in lines if "slot" in r}              # the last attempt wins
    ok = [r for _, r in sorted(files.items()) if r["status"] == "ok"]
    # GDELT titles carry HTML entities ("&#x2013;"), which would hide duplicates
    hits = [{**h, "title": html.unescape(h["title"])} for r in ok for h in r["hits"]]
    seen_url, seen_title, unique = set(), set(), []
    for h in hits:
        t = normalise_title(h["title"])
        if h["url"] in seen_url or (t and t in seen_title):
            continue
        seen_url.add(h["url"])
        seen_title.add(t)
        unique.append(h)
    cands = [h for h in unique if h["countries"]]
    runs = [r for r in lines if "run_seconds" in r]
    total = lambda k: sum(r[k] for r in ok)  # noqa: E731
    return {
        "first_file": ok[0]["slot"] if ok else None, "last_file": ok[-1]["slot"] if ok else None,
        "files_scanned": len(ok),
        "files_missing_at_gdelt": sum(r["status"] == "missing" for r in files.values()),
        "files_failed": sum(r["status"] == "failed" for r in files.values()),
        "records_scanned": total("rows"), "malformed_records": total("malformed"),
        "downloaded_gb": round(total("zip_bytes") / 1e9, 2), "uncompressed_gb": round(total("raw_bytes") / 1e9, 2),
        "seconds": round(sum(r["run_seconds"] for r in runs), 1), "workers": WORKERS,
        "data_centre_records": len(hits), "after_dedupe": len(unique),
        "mention_a_tracked_country": len(cands),
        "by_country": {c: sum(c in h["countries"] for h in cands) for c in COUNTRIES.values()},
    }, cands


def report() -> dict:
    res, cands = summarise(load())
    REPORT.write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")
    with open(CANDIDATES, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["seen_utc", "countries", "title", "source", "url"])
        w.writerows([h["seen"], "; ".join(h["countries"]), h["title"], h["source"], h["url"]] for h in cands)
    return res


async def ingest(limit: int, cands: List[dict]) -> dict:
    """Candidate links → articles → verified mentions → projects. Safe to repeat: known URLs are not fetched again."""
    from app.database import SessionLocal, init_db
    from app.phantom.models import PhArticle, PhProject
    from app.phantom.pipeline import rebuild_projects
    from app.phantom.run_extract import main as extract_pending
    from app.phantom.sources import FeedItem, fetch_all
    from app.phantom.store import save_articles
    init_db()

    def db_state() -> tuple:
        db = SessionLocal()
        try:
            return {u for (u,) in db.query(PhArticle.url)}, {i for (i,) in db.query(PhProject.id)}
        finally:
            db.close()
    known, before = db_state()
    todo = [c for c in cands if c["url"] not in known][:limit]
    items = [FeedItem(url=c["url"], title=c["title"] or c["url"], summary="", source=c["source"], feed="firehose", query="firehose",
                      published_at=datetime.strptime(c["seen"], "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)) for c in todo]
    fetched = await fetch_all(items, concurrency=WORKERS)
    saved = save_articles(fetched)
    print(f"fetched {len(fetched)} pages, {sum(a.text_kind == 'full' for a in fetched)} in full, {saved['new']} new", flush=True)
    await extract_pending(100_000)
    built = rebuild_projects()
    after = db_state()[1]
    return {"candidates": len(cands), "already_known": len(cands) - len([c for c in cands if c["url"] not in known]), "fetched": len(fetched),
            "full_text": sum(a.text_kind == "full" for a in fetched), **{f"articles_{k}": v for k, v in saved.items()},
            "projects_before": len(before), "projects_after": len(after), "new_project_ids": len(after - before), "mentions": built["mentions"]}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", type=datetime.fromisoformat, help="first day, UTC, e.g. 2026-11-26")
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--report", action="store_true", help="only rebuild the report")
    ap.add_argument("--ingest", type=int, metavar="N", help="read up to N candidate links into the tracker")
    a = ap.parse_args()
    if a.ingest:
        print(json.dumps(asyncio.run(ingest(a.ingest, summarise(load())[1])), indent=2))
        raise SystemExit
    if not a.report:
        if not a.start:
            ap.error("--start is required to scan")
        asyncio.run(run(a.start, a.days))
    print(json.dumps(report(), indent=2))
