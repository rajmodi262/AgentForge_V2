"""OpenRouter client shaped like the Groq SDK (client.chat.completions.create), so the Groq code paths
(JSON mode and forced tool calls) run unchanged against OpenRouter's OpenAI-compatible API."""

from types import SimpleNamespace

import httpx

URL = "https://openrouter.ai/api/v1/chat/completions"


def _ns(v):
    """JSON → attribute access, the way the SDK responses are read (response.choices[0].message.content)."""
    if isinstance(v, dict):
        return SimpleNamespace(**{k: _ns(x) for k, x in v.items()})
    if isinstance(v, list):
        return [_ns(x) for x in v]
    return v


class OpenRouterClient:
    def __init__(self, api_key: str, model: str, timeout: float = 120.0):
        self._key, self._model, self._timeout = api_key, model, timeout
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    def _create(self, **kw):
        kw["model"] = self._model   # callers pass the Groq model name; OpenRouter has its own
        r = httpx.post(URL, json=kw, timeout=self._timeout,
                       headers={"Authorization": f"Bearer {self._key}", "X-Title": "Phantom Hunter"})
        body = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
        if r.status_code >= 400 or "error" in body:
            msg = (body.get("error") or {}).get("message") if isinstance(body.get("error"), dict) else r.text[:200]
            raise RuntimeError(f"OpenRouter {r.status_code}: {msg}")
        return _ns(body)
