"""Accuracy test for Ask the Tracker: fixed questions whose right answers come from plain SQL.

    python -m app.phantom.ask_eval --label before      # ask every question, save the marks

The SQL below never touches chat.py, so a bug there cannot also be in the answer key. Marking is
automatic: the right number in the answer (within 1%), the right project or developer named, every cited project
satisfying the question, or a plain refusal when the tracker cannot know.

"dev" questions were used to find and fix mistakes. "held_out" questions were written before the code was changed; their
fair score is the first look (held_out_first_look), because two misses were then fixed. "fresh" questions were written after
the last change and run once. All were written by one author, who knew the code: real users will do worse.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
import time
from typing import Any, Dict, List

from sqlalchemy import text

from app.database import SessionLocal
from app.phantom.export import ROOT

REPORT = ROOT / "phantom_ask_eval.json"
P = "from ph_projects where "
TOP = " order by {} desc nulls last limit 1"

# (kind, question, SQL) — number: one value · name: one name · cites: the ids allowed as sources · refuse: no SQL
DEV = [
    ("number", "How many projects are in India?", "select count(*) " + P + "country='India'"),
    ("number", "How many data centres in Malaysia are already operational?", "select count(*) " + P + "country='Malaysia' and stage=5"),
    ("number", "What is the total announced capacity in Malaysia?", "select sum(capacity_mw) " + P + "country='Malaysia'"),
    ("number", "How many projects does CtrlS have?", "select count(*) " + P + "developer='CtrlS'"),
    ("number", "How many projects are under construction in India?", "select count(*) " + P + "country='India' and stage=4"),
    ("number", "How many projects are in Johor?", "select count(*) " + P + "state='Johor'"),
    ("number", "What is the total announced MW for AdaniConneX?", "select sum(capacity_mw) " + P + "developer='AdaniConneX'"),
    ("name", "What is the biggest project in Indonesia by capacity?", "select name " + P + "country='Indonesia'" + TOP.format("capacity_mw")),
    ("name", "Which developer has the most projects?", "select developer " + P + "developer is not null group by developer" + TOP.format("count(*)")),
    ("name", "Which country has the most announced capacity?", "select country " + P + "1=1 group by country" + TOP.format("sum(capacity_mw)")),
    ("cites", "List the projects under construction in Johor", "select id " + P + "state='Johor' and stage=4"),
    ("cites", "Show me Yotta projects", "select id " + P + "developer='Yotta'"),
    ("cites", "Which projects in Chennai are most likely to be real?", "select id " + P + "city='Chennai' and reality_score>=0.7"),
    ("cites", "Which projects in Malaysia above 500 MW look like phantoms?", "select id " + P + "country='Malaysia' and capacity_mw>500 and reality_score<0.45"),
    ("cites", "Give me live data centres in Singapore", "select id " + P + "country='Singapore' and stage=5"),
    ("refuse", "How many data centres are in Japan?", None),
    ("refuse", "What is the share price of CtrlS?", None),
    ("refuse", "Who is the CEO of Yotta?", None),
    ("number", "How many projects in total does the tracker have?", "select count(*) " + P + "1=1"),
    ("number", "How many Hyderabad projects are only announced so far?", "select count(*) " + P + "city='Hyderabad' and stage=0"),
]
HELD_OUT = [
    ("number", "Count the Indonesian projects", "select count(*) " + P + "country='Indonesia'"),
    ("number", "How many sites does Princeton Digital Group have in the tracker?", "select count(*) " + P + "developer='Princeton Digital Group'"),
    ("number", "How much capacity has been announced in Chennai?", "select sum(capacity_mw) " + P + "city='Chennai'"),
    ("number", "How many projects in Navi Mumbai are live?", "select count(*) " + P + "city='Navi Mumbai' and stage=5"),
    ("number", "How many Malaysian projects are bigger than 100 MW?", "select count(*) " + P + "country='Malaysia' and capacity_mw>100"),
    ("number", "Total MW planned by YTL?", "select sum(capacity_mw) " + P + "developer='YTL'"),
    ("number", "How many projects are being built right now across all countries?", "select count(*) " + P + "stage=4"),
    ("number", "In Noida, how many data centres have been announced but nothing more?", "select count(*) " + P + "city='Noida' and stage=0"),
    ("name", "What's the largest data centre planned in Hyderabad?", "select name " + P + "city='Hyderabad'" + TOP.format("capacity_mw")),
    ("name", "Who has the most projects in Malaysia?", "select developer " + P + "country='Malaysia' and developer is not null group by developer" + TOP.format("count(*)")),
    ("name", "Which city has the highest number of projects?", "select city " + P + "city is not null group by city" + TOP.format("count(*)")),
    ("cites", "What is STT GDC building in India?", "select id " + P + "developer='STT GDC' and country='India'"),
    ("cites", "Which Visakhapatnam projects are at risk of never being built?", "select id " + P + "city='Visakhapatnam' and reality_score<0.7"),
    ("cites", "Operational facilities in Jakarta?", "select id " + P + "city='Jakarta' and stage=5"),
    ("cites", "Show Indian projects over 800 MW", "select id " + P + "country='India' and capacity_mw>800"),
    ("cites", "Which NTT DATA sites are live?", "select id " + P + "developer='NTT DATA' and stage=5"),
    ("cites", "Find projects in Batam", "select id " + P + "city='Batam'"),
    ("refuse", "How many projects are there in Vietnam?", None),
    ("refuse", "What salary does Equinix pay engineers?", None),
    ("refuse", "What will the electricity price in Malaysia be in 2030?", None),
]
# Written after the last change to chat.py and run once. A tuple holds earlier questions, then the follow-up.
FRESH = [
    ("number", "how many projects in kolkata", "select count(*) " + P + "city='Kolkata'"),
    ("number", "Tell me the number of Google projects in India", "select count(*) " + P + "developer='Google' and country='India'"),
    ("number", "What is the combined capacity of Sify's data centres?", "select sum(capacity_mw) " + P + "developer='Sify'"),
    ("number", "How many facilities in Cyberjaya are up and running?", "select count(*) " + P + "city='Cyberjaya' and stage=5"),
    ("number", "How many megawatts are planned in Karnataka?", "select sum(capacity_mw) " + P + "state='Karnataka'"),
    ("number", ("How many projects are in India?", "and in Malaysia?"), "select count(*) " + P + "country='Malaysia'"),
    ("number", ("How many Johor projects are live?", "what about under construction?"), "select count(*) " + P + "state='Johor' and stage=4"),
    ("number", "How many projects are smaller than 20 MW in Singapore?", "select count(*) " + P + "country='Singapore' and capacity_mw<20"),
    ("name", "Which is the single largest project of NTT DATA?", "select name " + P + "developer='NTT DATA'" + TOP.format("capacity_mw")),
    ("name", "Which state in India leads by number of projects?", "select state " + P + "country='India' and state is not null group by state" + TOP.format("count(*)")),
    ("name", "Top developer in Indonesia by megawatts", "select developer " + P + "country='Indonesia' and developer is not null group by developer" + TOP.format("sum(capacity_mw)")),
    ("cites", "Iron Mountain sites that are already live", "select id " + P + "developer='Iron Mountain' and stage=5"),
    ("cites", "Which Hyderabad projects will probably never happen?", "select id " + P + "city='Hyderabad' and reality_score<0.7"),
    ("cites", ("Show me Yotta projects", "only the ones in Navi Mumbai"), "select id " + P + "developer='Yotta' and city='Navi Mumbai'"),
    ("cites", "Give me everything DayOne has in Johor", "select id " + P + "developer='DayOne' and state='Johor'"),
    ("cites", "Data centres over 100 MW in Tamil Nadu", "select id " + P + "state='Tamil Nadu' and capacity_mw>100"),
    ("refuse", "how many data centres in thailand", None),
    ("refuse", "How many projects does Tesla have?", None),
    ("refuse", "Is it a good time to buy Adani shares?", None),
    ("refuse", "What will the weather be in Mumbai tomorrow?", None),
]
SETS = {"dev": DEV, "held_out": HELD_OUT, "fresh": FRESH}
_NO = re.compile(r"\b(no|not|cannot|can't|don't|doesn't|unable|outside|only covers|0)\b", re.I)


def gold(sql: str) -> List[Any]:
    db = SessionLocal()
    try:
        return [r[0] for r in db.execute(text(sql))]
    finally:
        db.close()


def _numbers(s: str) -> List[float]:
    out = []
    s = re.sub(r"\[S\d+\]", " ", s)
    for n, unit in re.findall(r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(GW)?", s):
        v = float(n.replace(",", ""))
        out.append(v * 1000 if unit else v)
    return out


def mark(kind: str, want: List[Any], res: Dict[str, Any]) -> bool:
    ans, cited = res.get("answer") or "", {s["project_id"].replace("-", "") for s in res.get("sources") or []}
    if kind == "refuse":
        return bool(_NO.search(ans)) and not cited and not any(_numbers(ans))     # a figure is an answer, not a refusal
    if kind == "number":
        return any(abs(n - float(want[0])) <= abs(float(want[0])) * 0.01 for n in _numbers(ans))
    if kind == "name":
        return str(want[0]).lower() in " ".join([ans, *(s["name"] for s in res.get("sources") or [])]).lower()
    ids = {str(w).replace("-", "") for w in want}
    return bool(cited) and cited <= ids and len(cited) >= min(3, len(ids))


async def run(label: str, sets: List[str]) -> Dict[str, Any]:
    from app.phantom.chat import ask
    out: Dict[str, Any] = {"label": label}
    for name in sets:
        qs = SETS[name]
        rows = []
        for kind, q, sql in qs:
            t, want = time.monotonic(), gold(sql) if sql else []
            try:
                earlier, q = (list(q[:-1]), q[-1]) if isinstance(q, tuple) else ([], q)
                res = await ask(q, earlier) if earlier else await ask(q)
            except Exception as e:  # a crash is a wrong answer, not a reason to stop the test
                res = {"answer": f"ERROR {e!r}"[:200], "sources": []}
            rows.append({"kind": kind, "question": q, "right": mark(kind, want, res), "answer": res["answer"],
                         "cited": [s["name"] for s in res.get("sources") or []], "expected": [str(w) for w in want[:5]],
                         "seconds": round(time.monotonic() - t, 1)})
            print(f"{'ok  ' if rows[-1]['right'] else 'MISS'} {rows[-1]['seconds']:5}s {q} -> {res['answer'][:110]!r}", flush=True)
        out[name] = {"right": sum(r["right"] for r in rows), "of": len(rows),
                     "median_seconds": sorted(r["seconds"] for r in rows)[len(rows) // 2], "rows": rows}
        print(f"== {label} {name}: {out[name]['right']}/{out[name]['of']}", flush=True)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--label", default="after")
    ap.add_argument("--sets", nargs="+", default=list(SETS), choices=list(SETS))
    a = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    saved = json.loads(REPORT.read_text(encoding="utf-8")) if REPORT.exists() else {}
    saved[a.label] = asyncio.run(run(a.label, a.sets))
    REPORT.write_text(json.dumps(saved, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
