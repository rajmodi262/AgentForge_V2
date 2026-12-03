"""Autopilot: an LLM agent that decides what the tracker should work on next, with no person starting it.

    observe   how fresh each country is, which big projects are least certain, what earlier runs already tried
    decide    the LLM picks one tool and target: hunt(country) · investigate(project) · stop — and says why
    check     code rejects anything not on the menu, repeated, or over budget, and tells the LLM why
    act       run the tool (the same hunt and Investigator a person would start), feed the result into the next decision

The LLM chooses where effort goes. It cannot touch a score or add a claim: the verifier still decides what is evidence.

    python -m app.phantom.autopilot --actions 3      # one session now
    PHANTOM_AUTOPILOT_HOURS=24                       # or: the server runs a session every 24 hours (0 = off, the default)
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field

from app.database import SessionLocal
from app.phantom.llm import structured
from app.phantom.models import PhProject, PhRun
from app.phantom.score import LAYERS
from app.phantom.sources import REGIONS

logger = logging.getLogger(__name__)

MENU = 6           # projects offered per decision
MAX_REJECTED = 2   # invalid choices in a row before the session ends
COOLDOWN_DAYS = 7  # an investigated project is not offered again for a week


class Decision(BaseModel):
    reason: str = Field(..., description="One sentence: why this is the best use of the next action, based on the observations")
    tool: Literal["hunt", "investigate", "stop"]
    target: str = Field("", description="hunt: a country from the list. investigate: a project id like P2. stop: empty")


SYSTEM = ("You run a data-centre project tracker and decide what to research next. Tools: "
          "hunt(country) searches the news for new projects in one country; worth it when that country has not been hunted recently. "
          "investigate(project) looks for the one missing piece of evidence on one project; worth it when a large project is uncertain. "
          "stop ends the session; right when recent actions found nothing and nothing is stale. Choose exactly one.")


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)   # SQLite gives naive datetimes back


def observe(db, now: Optional[datetime] = None) -> Dict[str, Any]:
    now = now or datetime.now(timezone.utc)
    runs = db.query(PhRun).filter(PhRun.status == "completed", PhRun.started_at != None).order_by(PhRun.started_at.desc()).all()  # noqa: E711
    age = lambda r: (now - _aware(r.started_at)).days  # noqa: E731
    hunted: Dict[str, int] = {}
    recent = set()
    for r in runs:
        if r.region in REGIONS:
            hunted.setdefault(r.region, age(r))
        elif (r.region or "").startswith("investigate:") and age(r) < COOLDOWN_DAYS:
            recent |= {r.region.split(":", 1)[1], (r.stats or {}).get("project_id")}
    # MW that could still go either way: a big project at 50% is worth more work than one at 2% or 98%
    swing = lambda p: (p.capacity_mw or 0) * (p.reality_score or 0) * (1 - (p.reality_score or 0))  # noqa: E731
    open_ = sorted((p for p in db.query(PhProject).all() if str(p.id) not in recent), key=lambda p: -swing(p))[:MENU]
    return {"countries": {r: hunted.get(r) for r in REGIONS},
            "projects": {f"P{i}": {"id": str(p.id), "name": p.name, "country": p.country, "mw": p.capacity_mw, "score": p.reality_score,
                                   "stage": LAYERS[p.stage or 0], "missing": p.weakest_assumption} for i, p in enumerate(open_, 1)}}


def brief(obs: Dict[str, Any], history: List[Dict[str, Any]], left: int) -> str:
    lines = [f"ACTIONS LEFT: {left}", "COUNTRIES (days since the last hunt):"]
    lines += [f"- {c}: {'never hunted' if d is None else d}" for c, d in obs["countries"].items()]
    lines.append("UNCERTAIN LARGE PROJECTS:")
    lines += [f"- {k}: {p['name']}, {p['country']}, {p['mw'] or '?'} MW, {round((p['score'] or 0) * 100)}% real, {p['stage']}; missing: {p['missing']}"
              for k, p in obs["projects"].items()]
    lines.append("DONE THIS SESSION:" if history else "DONE THIS SESSION: nothing yet")
    lines += [f"- {h['tool']}({h['target']}): {h['result']}" for h in history]
    return "\n".join(lines)


def check(d: Decision, obs: Dict[str, Any], history: List[Dict[str, Any]]) -> Optional[str]:
    """Why a choice is refused, or None when it may run."""
    if d.tool == "hunt" and d.target not in obs["countries"]:
        return f"unknown country {d.target!r}; choose one of {', '.join(obs['countries'])}"
    if d.tool == "investigate" and d.target not in obs["projects"]:
        return f"unknown project {d.target!r}; choose one of {', '.join(obs['projects'])}"
    if d.tool == "hunt" and any(h["tool"] == "hunt" and h["target"] == d.target and h["ran"] for h in history):
        return f"{d.target} was already hunted in this session"
    return None


async def act(tool: str, target: str) -> Dict[str, Any]:
    """Run one tool as its own PhRun, exactly as if a person had clicked the button."""
    from app.phantom.investigate import run as run_investigation
    from app.phantom.pipeline import run_hunt
    rid = uuid.uuid4()
    with SessionLocal() as db:
        db.add(PhRun(id=rid, region=target if tool == "hunt" else f"investigate:{target}", status="running", stats={}, log=[]))
        db.commit()
    await (run_hunt(str(rid), target, 1) if tool == "hunt" else run_investigation(str(rid), target))
    with SessionLocal() as db:
        r = db.query(PhRun).filter(PhRun.id == rid).first()
        return {"status": r.status, **(r.stats or {})}


def _result(tool: str, s: Dict[str, Any]) -> str:
    if s["status"] != "completed":
        return f"failed: {str(s.get('error'))[:120]}"
    if tool == "hunt":
        return f"{s.get('round1_new', 0)} new articles; the tracker now has {s.get('projects')} projects"
    b, a = s["before"], s["after"]
    return f"{s['stop']} after {s['steps']} searches; score {round((b['score'] or 0) * 100)}% -> {round((a['score'] or 0) * 100)}%"


async def session(actions: int = 3) -> Dict[str, Any]:
    with SessionLocal() as db:
        if db.query(PhRun).filter(PhRun.status == "running").count():
            return {"status": "skipped", "why": "another run is in progress"}
        run_id = uuid.uuid4()
        db.add(PhRun(id=run_id, region="autopilot", status="running", stats={}, log=[]))
        db.commit()
    history: List[Dict[str, Any]] = []
    done = rejected = 0
    status, error = "completed", None
    try:
        while done < actions and rejected < MAX_REJECTED:
            with SessionLocal() as db:
                obs = observe(db)
            raw, _ = await structured(SYSTEM, brief(obs, history, actions - done), Decision, max_tokens=250, tier="reason", agent="Autopilot", temperature=0.2)
            d = Decision(**raw)
            d.target = d.target.strip().lower() if d.tool == "hunt" else d.target.strip().upper()
            step = {"tool": d.tool, "target": d.target, "reason": d.reason, "ran": False, "at": datetime.now(timezone.utc).isoformat()}
            history.append(step)
            if d.tool == "stop":
                step["result"] = "session ended by the agent"
                break
            if why := check(d, obs, history[:-1]):
                step["result"], rejected = f"refused: {why}", rejected + 1
                continue
            rejected, done, step["ran"] = 0, done + 1, True
            if d.tool == "investigate":
                step["project"] = obs["projects"][d.target]["name"]
            step["result"] = _result(d.tool, await act(d.tool, d.target if d.tool == "hunt" else obs["projects"][d.target]["id"]))
            if step.get("project"):
                step["target"] = step["project"]     # P1 means another project in the next observation
            logger.info(f"[autopilot] {d.tool}({step['target']}) {step['result']}")
    except Exception as e:
        logger.exception("[autopilot] failed")
        status, error = "failed", str(e)[:200]
    stats = {"actions": done, **({"error": error} if error else {})}
    with SessionLocal() as db:
        db.query(PhRun).filter(PhRun.id == run_id).update({"status": status, "stats": stats, "log": history, "finished_at": datetime.now(timezone.utc)})
        db.commit()
    return {"status": status, **stats, "log": history}


async def scheduler(hours: float) -> None:
    """Started by the server. shortcut: one server process; several workers would each run it, so use cron then."""
    while True:
        await asyncio.sleep(hours * 3600)
        try:
            await session()
        except Exception:
            logger.exception("[autopilot] session crashed; trying again next time")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--actions", type=int, default=3)
    print(json.dumps(asyncio.run(session(ap.parse_args().actions)), indent=2, ensure_ascii=True))
