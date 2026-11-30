# Human regrade: how to grade

The accuracy numbers in `PHANTOM_EVAL.md` §3 were labelled by an AI assistant. These sheets let two people check them independently. It takes about an hour each.

**Who:** two people, A and B. Don't compare answers until both are done.

**What to fill in:** open your own files only (the ones ending `_A.csv` or `_B.csv`). For every row, put `y` or `n` in each `(y/n)` column. Open the `url` when the quote alone is not enough. Use `notes` for anything unclear.

## Evidence sheet (`PHANTOM_AUDIT_SAMPLE_round2_*.csv`, 40 rows)

| Column | Answer `y` when |
|---|---|
| `layer_correct` | The quote really shows that stage: **ANNOUNCED** (plan made public), **SITE** (land bought or leased), **APPROVED** (permit or clearance granted), **POWER** (power agreement or grid connection secured, not just applied for), **BUILDING** (construction has started), **LIVE** (operating now). Future tense ("will start", "plans to") never counts as BUILDING or LIVE. |
| `quote_is_about_this_project` | The sentence is about the project named in `project`, not another site in the same article. |

## Power sheet (`PHANTOM_POWER_AUDIT_SAMPLE_*.csv`, 60 rows)

| Column | Answer `y` when |
|---|---|
| `fact_is_stated` | The quote states the `field` = `value` shown (for example supplier = TNB). If `planned` is true, a plan is enough. |
| `about_this_project` | The sentence is about this project, not the developer's other sites. |

## Score it

When both people are done, from `backend/`:

```bash
python -m app.phantom.human_audit score
python -m app.phantom.evaluate
```

The first prints agreement (raw and Cohen's kappa), precision on the items both people agree on, the rows they disagree on, and how often the AI's first pass matched them. The second puts the human result into `PHANTOM_EVAL.md`.
