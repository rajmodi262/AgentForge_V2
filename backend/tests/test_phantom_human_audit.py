"""Human regrade: blank sheets hide the AI labels; scoring measures agreement and precision."""

import csv

from app.phantom import human_audit as H

S = "PHANTOM_AUDIT_SAMPLE_round2.csv"
LAYER, ABOUT = H.SAMPLES[S]


def _sample(root, labels):
    with open(root / S, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["project", "layer", "quote", "source", "url", LAYER, ABOUT, "notes"])
        for i, (l, a) in enumerate(labels):
            w.writerow([f"P{i}", "POWER", f"quote {i}", "src", "u", l, a, "AI note"])


def _grade(path, labels):
    rows = list(csv.DictReader(open(path, encoding="utf-8")))
    for r, (l, a) in zip(rows, labels):
        r[LAYER], r[ABOUT] = l, a
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def test_blank_sheets_hide_ai_labels_and_notes(tmp_path):
    _sample(tmp_path, [("y", "y"), ("n", "y")])
    p = H.blank(S, "A", root=tmp_path, out_dir=tmp_path / "out")
    rows = list(csv.DictReader(open(p, encoding="utf-8")))
    assert [r["item"] for r in rows] == ["1", "2"]
    assert all(r[LAYER] == "" and r[ABOUT] == "" and r["notes"] == "" for r in rows)
    assert rows[1]["quote"] == "quote 1"


def test_kappa_discounts_chance_agreement():
    assert H.kappa([True, False, True, False], [True, False, True, False]) == 1.0
    assert H.kappa([True, True, False, False], [True, False, True, False]) == 0.0
    assert H.kappa([True, True], [True, True]) is None      # everyone says yes: kappa is undefined


def test_score_reports_precision_on_agreed_items_and_lists_disagreements(tmp_path):
    ai = [("y", "y"), ("y", "y"), ("n", "y"), ("y", "y")]
    _sample(tmp_path, ai)
    out = tmp_path / "out"
    for g in H.GRADERS:
        H.blank(S, g, root=tmp_path, out_dir=out)
    _grade(out / "PHANTOM_AUDIT_SAMPLE_round2_A.csv", [("y", "y"), ("y", "n"), ("n", "y"), ("y", "y")])
    _grade(out / "PHANTOM_AUDIT_SAMPLE_round2_B.csv", [("y", "y"), ("y", "n"), ("n", "y"), ("n", "y")])
    res = H.score(root=tmp_path, out_dir=out, results=tmp_path / "r.json")[S]
    assert res["graded_by_both"] == 4 and res["both_agree_on_verdict"] == 3
    assert res["correct_where_agreed"] == 1 and res["precision"] == round(1 / 3, 3)
    assert res["disagreements"] == [4]
    assert res["ai_first_pass_matches_people"] == round(2 / 3, 3)   # the AI said item 2 was fine; people did not
    assert res["labels"][ABOUT]["agreement"] == 1.0


def test_unfinished_sheets_are_skipped(tmp_path):
    _sample(tmp_path, [("y", "y")])
    out = tmp_path / "out"
    H.blank(S, "A", root=tmp_path, out_dir=out)
    assert H.score(root=tmp_path, out_dir=out, results=tmp_path / "r.json") == {}
