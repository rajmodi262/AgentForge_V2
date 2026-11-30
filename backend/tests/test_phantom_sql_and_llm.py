"""SQL analytics file, the thin LLM layer, and live-update broadcasting."""

import json

import pytest

from app.phantom import llm, sql_report
from app.services.websocket_manager import WebSocketManager
from tests.conftest import test_engine


# ── SQL report ──

def test_every_published_query_parses_and_runs_on_the_schema():
    queries = sql_report.parse_queries(sql_report.SQL_FILE.read_text(encoding="utf-8"))
    assert len(queries) >= 10
    with test_engine.connect() as conn:
        for name, question, sql in queries:
            assert name and question and sql, name
            cols, rows = sql_report.run(conn, sql)   # an empty DB still proves the SQL matches the tables
            assert cols, name


def test_md_table_formats_numbers_and_escapes_pipes():
    t = sql_report.md_table(["a", "b"], [(1234.0, "x|y"), (2.5, None)])
    assert "| 1,234 | x/y |" in t and "| 2.5 | — |" in t
    assert sql_report.md_table(["a"], []) == "_(no rows)_"


# ── LLM layer ──

class _Svc:
    def __init__(self, provider, mock=False, content='{"x": 1}'):
        self.provider, self.mock_mode, self.content, self.calls = provider, mock, content, []

    async def _ollama_generate(self, system, user, max_tokens, **kw):
        self.calls.append(("ollama", kw.get("model")))
        return {"content": self.content, "tokens_used": 7}

    async def generate_structured(self, system, user, model_cls, **kw):
        self.calls.append(("structured", None))
        return {"content": self.content, "tokens_used": 9, "provider": self.provider}

    async def generate(self, system, user, **kw):
        self.calls.append(("generate", None))
        return {"content": self.content, "tokens_used": 3, "provider": self.provider}


class _Out(llm.BaseModel):
    x: int


async def test_llm_refuses_in_mock_mode(monkeypatch):
    monkeypatch.setattr(llm, "get_claude_service", lambda: _Svc("mock", mock=True))
    with pytest.raises(RuntimeError, match="mock mode"):
        await llm.structured("s", "u", _Out)
    with pytest.raises(RuntimeError, match="mock mode"):
        await llm.text("s", "u")


async def test_llm_uses_the_tier_model_on_ollama(monkeypatch):
    svc = _Svc("ollama", content='```json\n{"x": 2}\n```')   # tolerant parsing strips the fence
    monkeypatch.setattr(llm, "get_claude_service", lambda: svc)
    monkeypatch.setattr(llm, "model_for", lambda tier: f"model-{tier}")
    data, meta = await llm.structured("s", "u", _Out, tier="fast")
    assert data == {"x": 2} and meta["model"] == "model-fast" and svc.calls == [("ollama", "model-fast")]


async def test_llm_uses_structured_calls_on_cloud_providers(monkeypatch):
    svc = _Svc("groq")
    monkeypatch.setattr(llm, "get_claude_service", lambda: svc)
    data, meta = await llm.structured("s", "u", _Out)
    assert data == {"x": 1} and meta == {"tokens": 9, "provider": "groq", "model": "groq"}
    text, tmeta = await llm.text("s", "u")
    assert text == '{"x": 1}' and tmeta["tokens"] == 3
    assert [c[0] for c in svc.calls] == ["structured", "generate"]


# ── live updates ──

class _WS:
    def __init__(self, fail=False):
        self.sent, self.fail, self.accepted = [], fail, False

    async def accept(self):
        self.accepted = True

    async def send_text(self, msg):
        if self.fail:
            raise ConnectionError("gone")
        self.sent.append(json.loads(msg))


async def test_late_joiner_gets_catch_up_and_dead_sockets_are_dropped():
    m = WebSocketManager()
    await m.broadcast("hunt-1", {"type": "scout", "n": 1})        # nobody listening yet: kept in history
    late, dead = _WS(), _WS(fail=True)
    await m.connect("hunt-1", late)
    assert late.accepted and late.sent[0]["type"] == "catchup" and late.sent[0]["events"][0]["n"] == 1
    m.active_connections["hunt-1"].append(dead)
    await m.broadcast("hunt-1", {"type": "extract", "n": 2})
    assert late.sent[-1] == {"type": "extract", "n": 2}
    assert dead not in m.active_connections["hunt-1"]
    m.disconnect("hunt-1", late)
    assert "hunt-1" not in m.active_connections
