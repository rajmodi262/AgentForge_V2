"""How often do the debating agents invent? Run debates and count what the source and figure checks threw away.

    python -m app.phantom.debate_eval 12      # about a minute each on a laptop; writes phantom_debate_eval.json

Picks the projects with the most evidence, one per developer, so the result does not depend on a hand-picked sample.
This counts missing sources and invented figures. It does not judge whether the argument is wise: that needs an industry reader.
"""

from __future__ import annotations

import asyncio
import json
import sys
from collections import Counter

from app.database import SessionLocal
from app.phantom.debate import run_debate
from app.phantom.export import ROOT
from app.phantom.models import PhProject
from app.phantom.score import LAYERS

REPORT = ROOT / "phantom_debate_eval.json"


async def main(n: int) -> dict:
    db = SessionLocal()
    rows, seen = [], set()
    try:
        for p in sorted(db.query(PhProject).filter(PhProject.developer != None).all(), key=lambda p: (-len(p.evidence), p.name)):  # noqa: E711
            if p.developer in seen or len(rows) == n:
                continue
            seen.add(p.developer)
            info = {k: getattr(p, k) for k in ("name", "developer", "city", "country", "capacity_mw", "capacity_basis", "target_year", "power_partner", "reality_score")}
            d = await run_debate({**info, "stage_name": LAYERS[p.stage or 0]}, [{"layer": e.layer, "quote": e.quote, "event_date": e.event_date} for e in p.evidence])
            rows.append({"project": p.name, "stage": LAYERS[p.stage or 0], "score": p.reality_score, "verdict": d["verdict"], **d["checks"]})
            print(rows[-1], flush=True)
    finally:
        db.close()
    total = sum(r["points_written"] for r in rows)
    return {"debates": len(rows), "points_written": total, "dropped_no_source": sum(r["dropped_no_source"] for r in rows),
            "dropped_made_up_figure": sum(len(r["dropped_made_up_figure"]) for r in rows),
            "verdict_sentences_dropped": sum(len(r["verdict_sentences_dropped"]) for r in rows), "verdicts": dict(Counter(r["verdict"] for r in rows)), "rows": rows}


if __name__ == "__main__":
    out = asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 12))
    REPORT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print({k: v for k, v in out.items() if k != "rows"})
