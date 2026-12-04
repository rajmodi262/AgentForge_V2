"""OpenRouter runs through the Groq code paths: the client must look like the Groq SDK and use its own model."""
import pytest

from app.services import openrouter as OR


class _Resp:
    def __init__(self, status, body):
        self.status_code, self._body, self.headers, self.text = status, body, {"content-type": "application/json"}, str(body)

    def json(self):
        return self._body


def test_client_sends_its_own_model_and_reads_tool_calls(monkeypatch):
    seen = {}
    def fake_post(url, json, timeout, headers):
        seen.update(url=url, body=json, auth=headers["Authorization"])
        return _Resp(200, {"choices": [{"message": {"content": None, "tool_calls": [{"function": {"arguments": "{\"a\": 1}"}}]}}],
                           "usage": {"prompt_tokens": 5, "completion_tokens": 2}})
    monkeypatch.setattr(OR.httpx, "post", fake_post)
    r = OR.OpenRouterClient("k", "vendor/model:free").chat.completions.create(model="openai/gpt-oss-120b", messages=[])
    assert seen["url"] == OR.URL and seen["body"]["model"] == "vendor/model:free" and seen["auth"] == "Bearer k"
    assert r.choices[0].message.tool_calls[0].function.arguments == '{"a": 1}' and r.usage.prompt_tokens == 5


def test_an_error_reply_raises_so_the_next_provider_is_tried(monkeypatch):
    monkeypatch.setattr(OR.httpx, "post", lambda *a, **k: _Resp(429, {"error": {"message": "Rate limit exceeded"}}))
    with pytest.raises(RuntimeError, match="429"):
        OR.OpenRouterClient("k", "m").chat.completions.create(messages=[])
