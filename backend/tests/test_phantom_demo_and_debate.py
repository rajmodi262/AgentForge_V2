"""The debate drops invented figures; the demo writes a file for every page the front end asks for."""

import pytest

from app.phantom import debate as D
from app.phantom import demo
from app.phantom.models import PhProject


async def test_points_with_a_figure_the_evidence_never_states_are_dropped(monkeypatch):
    replies = iter([{"points": [{"claim": "A 40 MW site is live", "cites": ["E1"]}, {"claim": "It raised 900 million", "cites": ["E1"]}, {"claim": "Trust me", "cites": ["E7"]}]},
                    {"points": [{"claim": "There is no power deal", "cites": []}]},
                    {"verdict": "likely built", "reasoning": "It is 40 MW. It opens in 2031.", "watch_for": "PPA"}])

    async def llm(*a, **k):
        return next(replies), {"tokens": 1}
    monkeypatch.setattr(D, "structured", llm)
    r = await D.run_debate({"name": "X", "capacity_mw": 40}, [{"layer": "LIVE", "quote": "The 40 MW site opened"}])
    assert [p["claim"] for p in r["bull"]] == ["A 40 MW site is live"] and len(r["bear"]) == 1
    assert r["checks"] == {"points_written": 4, "dropped_no_source": 1, "dropped_made_up_figure": ["It raised 900 million"],
                           "verdict_sentences_dropped": ["It opens in 2031."]}
    assert (r["verdict"], r["reasoning"]) == ("LIKELY BUILT", "It is 40 MW.")


def test_demo_writes_every_page_and_stops_on_an_error(client, db_session, tmp_path, monkeypatch):
    p = PhProject(name="Alpha", country="India", capacity_mw=10, reality_score=0.5, stage=0)
    db_session.add(p)
    db_session.commit()
    n = demo.write(client, tmp_path)
    assert n == len(list(tmp_path.iterdir())) and (tmp_path / demo.file_name(f"/projects/{p.id}")).exists()
    assert demo.file_name("/who-to-call?segment=power&limit=8") == "who-to-call_segment_power_limit_8.json"   # same rule as demoFile()
    monkeypatch.setattr(demo, "paths", lambda *a: ["/projects/not-an-id"])
    with pytest.raises(RuntimeError):
        demo.write(client, tmp_path)


def test_debate_schema_has_no_refs_for_hosted_models():
    # gpt-oss on Groq ignores $defs and invents field names; the inlined schema must name "claim" and "cites" directly
    import json
    from app.phantom.debate import Side
    from app.services.claude_service import inline_schema
    s = inline_schema(Side)
    assert "$ref" not in json.dumps(s) and "$defs" not in s
    assert set(s["properties"]["points"]["items"]["properties"]) == {"claim", "cites"}
