"""Human regrade of the audit samples: two people label the same items blind, then we measure them.

    python -m app.phantom.human_audit blank    # writes audit/human/<sample>_A.csv and _B.csv, labels empty
    python -m app.phantom.human_audit score    # reads both graders, writes phantom_human_audit.json

The AI's first-pass labels are never shown to the graders. Scoring reports, per sample:
  * agreement between the two people (raw and Cohen's kappa, which discounts agreement by chance),
  * precision on the items both people agree on (an item is correct only if every label is "y"),
  * the items they disagree on, for a third look,
  * how often the AI first pass matched the people, where there was one.
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional

from app.phantom.export import ROOT

OUT_DIR = ROOT / "audit" / "human"
RESULTS = ROOT / "phantom_human_audit.json"

# sample file -> its yes/no label columns
SAMPLES: Dict[str, List[str]] = {
    "PHANTOM_AUDIT_SAMPLE_round2.csv": ["layer_correct (y/n)", "quote_is_about_this_project (y/n)"],
    "PHANTOM_POWER_AUDIT_SAMPLE.csv": ["fact_is_stated (y/n)", "about_this_project (y/n)"],
}
FREE_TEXT = {"notes", "note", "labeller"}
GRADERS = ("A", "B")


def _read(path: Path) -> List[dict]:
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def _write(path: Path, rows: List[dict], cols: List[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


def yn(v: Optional[str]) -> Optional[bool]:
    v = (v or "").strip().lower()
    return True if v in ("y", "yes") else False if v in ("n", "no") else None


def blank(sample: str, grader: str, root: Path = ROOT, out_dir: Path = OUT_DIR) -> Path:
    """A grader's copy: same items in the same order, every label and note emptied."""
    rows = _read(root / sample)
    cols = ["item"] + [c for c in rows[0] if c not in FREE_TEXT] + ["notes"]
    out = [{"item": i + 1, **{c: ("" if c in SAMPLES[sample] else r[c]) for c in rows[0] if c not in FREE_TEXT}, "notes": ""}
           for i, r in enumerate(rows)]
    path = out_dir / f"{Path(sample).stem}_{grader}.csv"
    _write(path, out, cols)
    return path


def kappa(a: List[bool], b: List[bool]) -> Optional[float]:
    """Cohen's kappa for two raters on yes/no labels; None when chance agreement is total."""
    n = len(a)
    if not n:
        return None
    po = sum(x == y for x, y in zip(a, b)) / n
    pa, pb = sum(a) / n, sum(b) / n
    pe = pa * pb + (1 - pa) * (1 - pb)
    return None if pe == 1 else round((po - pe) / (1 - pe), 3)


def score_sample(sample: str, a_rows: List[dict], b_rows: List[dict], ai_rows: Optional[List[dict]] = None) -> dict:
    labels = SAMPLES[sample]
    assert len(a_rows) == len(b_rows), "graders must label the same items"
    done = [i for i in range(len(a_rows))
            if all(yn(a_rows[i][c]) is not None and yn(b_rows[i][c]) is not None for c in labels)]
    per_label = {}
    for c in labels:
        a = [yn(a_rows[i][c]) for i in done]
        b = [yn(b_rows[i][c]) for i in done]
        per_label[c] = {"agreement": round(sum(x == y for x, y in zip(a, b)) / len(done), 3) if done else None,
                        "kappa": kappa(a, b)}
    ok = lambda r: all(yn(r[c]) for c in labels)  # noqa: E731  an item is correct only if every label is yes
    agreed = [i for i in done if ok(a_rows[i]) == ok(b_rows[i])]
    correct = sum(ok(a_rows[i]) for i in agreed)
    res = {
        "items": len(a_rows), "graded_by_both": len(done), "labels": per_label,
        "both_agree_on_verdict": len(agreed), "correct_where_agreed": correct,
        "precision": round(correct / len(agreed), 3) if agreed else None,
        "disagreements": [int(a_rows[i]["item"]) for i in done if i not in agreed],
    }
    if ai_rows and all(yn(r.get(labels[0])) is not None for r in ai_rows):
        res["ai_first_pass_matches_people"] = round(sum(ok(ai_rows[i]) == ok(a_rows[i]) for i in agreed) / len(agreed), 3) if agreed else None
    return res


def score(root: Path = ROOT, out_dir: Path = OUT_DIR, results: Path = RESULTS) -> dict:
    out = {}
    for sample in SAMPLES:
        paths = [out_dir / f"{Path(sample).stem}_{g}.csv" for g in GRADERS]
        if not all(p.exists() for p in paths):
            continue
        a, b = (_read(p) for p in paths)
        out[sample] = score_sample(sample, a, b, _read(root / sample))
    results.write_text(json.dumps(out, indent=2), encoding="utf-8")
    return out


def main(argv: List[str]) -> None:
    cmd = argv[0] if argv else ""
    if cmd == "blank":
        for s in SAMPLES:
            for g in GRADERS:
                print("wrote", blank(s, g).relative_to(ROOT))
    elif cmd == "score":
        print(json.dumps(score(), indent=2))
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
