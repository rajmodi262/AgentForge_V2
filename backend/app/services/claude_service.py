"""Phantom Hunter — LLM provider layer (Groq, Gemini, Claude or a local Ollama model)

Supports Claude (Anthropic) and Gemini (Google) as AI providers.
Auto-selects the best available provider based on configured API keys.
With no provider reachable it runs in mock mode, where Phantom refuses to extract.
"""

import json
import time
import logging
import asyncio
from typing import Optional
from tenacity import retry, wait_exponential, stop_after_attempt
from app.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

# Groq's free tier counts max_tokens against an 8k tokens-per-minute budget, so a
# large output budget (e.g. the Developer agent's 12k) is rejected with a 413.
GROQ_MAX_OUTPUT_TOKENS = 4096

def strict_schema(schema: dict) -> dict:
    """Copy of a Pydantic JSON schema where nothing may be left blank.

    Every property becomes required, strings need ≥1 char, arrays ≥1 item and
    free-form objects ≥1 key. Under constrained decoding this stops small local
    models from answering optional fields with "" / [] / {}.
    """
    import copy

    def walk(node):
        if isinstance(node, dict):
            # Optional[X] → anyOf [X, null]: drop the null branch so "no answer" isn't an option
            opts = node.get("anyOf")
            if isinstance(opts, list) and len(opts) > 1:
                kept = [o for o in opts if o.get("type") != "null"]
                if kept and len(kept) < len(opts):
                    node["anyOf"] = kept
            props = node.get("properties")
            if isinstance(props, dict):
                node["required"] = list(props)
                for p in props.values():
                    p.pop("default", None)
            t = node.get("type")
            if t == "string":
                node.setdefault("minLength", 1)
            elif t == "array":
                node.setdefault("minItems", 1)
            elif t == "object" and not props:
                node.setdefault("minProperties", 1)
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
        return node

    return walk(copy.deepcopy(schema))


def inline_schema(model) -> dict:
    """The model's JSON schema with every $ref replaced by its definition.
    Some hosted models (gpt-oss on Groq) ignore $defs and invent field names, so the tool call fails."""
    schema = model.model_json_schema()
    defs = schema.pop("$defs", {})

    def walk(node):
        if isinstance(node, dict):
            if "$ref" in node:
                return walk(dict(defs[node["$ref"].rsplit("/", 1)[-1]]))
            return {k: walk(v) for k, v in node.items() if k != "title"}
        if isinstance(node, list):
            return [walk(v) for v in node]
        return node

    return walk(schema)


_ollama_probe = {"ok": False, "at": 0.0}


def _ollama_reachable() -> bool:
    """Is a local Ollama server answering? Cached for 30 s so the chain stays cheap."""
    if not settings.ollama_base_url:
        return False
    now = time.monotonic()
    if now - _ollama_probe["at"] < 30:
        return _ollama_probe["ok"]
    try:
        import httpx
        ok = httpx.get(f"{settings.ollama_base_url}/api/version", timeout=1.5).status_code == 200
    except Exception:
        ok = False
    _ollama_probe.update(ok=ok, at=now)
    return ok


# ─────────────────────────────── AI Service Class ───────────────────────────────

class ClaudeService:
    """Multi-provider AI service: Claude, Gemini, or dynamic mock.
    
    Provider selection (when ai_provider="auto"):
      1. If gemini_api_key is set → use Gemini (free/cheap)
      2. If anthropic_api_key is set → use Claude
      3. Otherwise → use mock mode
    """

    def __init__(self):
        self.mock_mode = settings.mock_mode
        self.provider = self._resolve_provider()
        self._last_call_ts = 0.0       # for the optional inter-call throttle
        self._call_lock = asyncio.Lock()
        # Gemini multi-key rotation: primary key + any comma-separated extras, deduped.
        extra = [k.strip() for k in (settings.gemini_api_keys or "").split(",") if k.strip()]
        seen, self._gemini_keys = set(), []
        for k in ([settings.gemini_api_key] + extra):
            if k and k not in seen:
                seen.add(k)
                self._gemini_keys.append(k)
        self._gemini_rr = 0            # round-robin cursor
        self._gemini_client_cache = {}  # key -> genai.Client
        self.client = None
        self.gemini_model = settings.gemini_model
        self.groq_model = settings.groq_model
        self._clients = {}  # provider -> SDK client (lazy cache for the fallback chain)

        if self.mock_mode:
            logger.info("AI Service initialized (MOCK mode — saving API credits)")
            return

        # Initialize the primary provider's client; alternates are lazy-initialized
        self.client = self._get_client(self.provider)
        if self.client is None:
            logger.warning("No AI provider client available — falling back to DEMO (mock) mode")
            self.mock_mode = True
            self.provider = "mock"
        else:
            logger.info(f"AI Service initialized (primary provider={self.provider})")

    def _resolve_provider(self) -> str:
        """Determine the primary AI provider."""
        if self.mock_mode:
            return "mock"

        pref = settings.ai_provider.lower()
        if pref == "groq" and settings.groq_api_key:
            return "groq"
        if pref == "openrouter" and settings.openrouter_api_key:
            return "openrouter"
        if pref == "claude" and settings.anthropic_api_key:
            return "claude"
        if pref == "gemini" and settings.gemini_api_key:
            return "gemini"
        if pref == "ollama":
            return "ollama"
        if pref == "auto":
            # Prefer Groq (fast + generous free tier), then Gemini, then Claude, then a local model
            if settings.groq_api_key:
                return "groq"
            if settings.openrouter_api_key:
                return "openrouter"
            if settings.gemini_api_key:
                return "gemini"
            if settings.anthropic_api_key:
                return "claude"
            if _ollama_reachable():
                return "ollama"
        return "mock"

    def _gemini_client_for(self, key: str):
        """Lazily create + cache a genai client for a specific key."""
        cli = self._gemini_client_cache.get(key)
        if cli is None:
            try:
                from google import genai
                cli = genai.Client(api_key=key)
                self._gemini_client_cache[key] = cli
            except Exception as e:
                logger.warning(f"Gemini client init failed for a key: {e}")
                return None
        return cli

    async def _throttle(self):
        """Enforce a minimum gap between live calls (free-tier RPM protection)."""
        interval = settings.ai_min_call_interval
        if interval <= 0:
            return
        async with self._call_lock:
            now = time.monotonic()
            wait = self._last_call_ts + interval - now
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_call_ts = time.monotonic()

    @staticmethod
    def _provider_key(provider: str) -> str:
        return {
            "groq": settings.groq_api_key,
            "openrouter": settings.openrouter_api_key,
            "gemini": settings.gemini_api_key,
            "claude": settings.anthropic_api_key,
            # a local model needs no key — it is "available" when the server answers
            "ollama": settings.ollama_base_url if _ollama_reachable() else "",
        }.get(provider, "")

    def _provider_chain(self) -> list:
        """Ordered providers to try: primary first, then any other with a key."""
        chain = []
        if self.provider in ("groq", "openrouter", "gemini", "claude", "ollama"):
            chain.append(self.provider)
        for p in ("groq", "openrouter", "gemini", "claude", "ollama"):
            if p not in chain and self._provider_key(p):
                chain.append(p)
        return chain

    def _get_client(self, provider: str):
        """Lazily create and cache the SDK client for a provider (or None)."""
        if provider in self._clients:
            return self._clients[provider]

        client = None
        try:
            if provider == "groq" and settings.groq_api_key:
                from groq import Groq
                client = Groq(api_key=settings.groq_api_key)
            elif provider == "openrouter" and settings.openrouter_api_key:
                from app.services.openrouter import OpenRouterClient
                client = OpenRouterClient(settings.openrouter_api_key, settings.openrouter_model)
            elif provider == "gemini" and settings.gemini_api_key:
                from google import genai
                client = genai.Client(api_key=settings.gemini_api_key)
            elif provider == "claude" and settings.anthropic_api_key:
                from anthropic import Anthropic
                client = Anthropic(api_key=settings.anthropic_api_key)
            elif provider == "ollama" and _ollama_reachable():
                client = settings.ollama_base_url  # plain HTTP API, no SDK object needed
        except ImportError as e:
            logger.warning(f"{provider} SDK not installed: {e}")
        except Exception as e:
            logger.warning(f"{provider} client init failed: {e}")

        self._clients[provider] = client
        return client

    async def generate(
        self,
        system_prompt: str,
        user_message: str,
        agent_name: str,
        max_tokens: int = 4096,
    ) -> dict:
        """Generate a response using the configured AI provider.

        Returns:
            dict with keys: content (str), tokens_used (int), cost (float)
        """
        if self.mock_mode:
            return await self._mock_generate(agent_name, user_message)

        await self._throttle()

        # Try each available provider in order, then fall back to mock
        last_err = None
        for provider in self._provider_chain():
            client = self._get_client(provider)
            if client is None:
                continue
            try:
                if provider in ("groq", "openrouter"):   # same chat-completions API
                    result = await self._groq_generate(client, system_prompt, user_message, max_tokens)
                elif provider == "ollama":
                    result = await self._ollama_generate(system_prompt, user_message, max_tokens)
                elif provider == "gemini":
                    result = await self._gemini_generate(client, system_prompt, user_message, max_tokens)
                else:
                    result = await self._claude_generate(client, system_prompt, user_message, max_tokens)
                result["provider"] = provider
                return result
            except Exception as e:
                last_err = e
                logger.warning(f"Provider '{provider}' failed: {e} — trying next")

        logger.error(f"All providers failed ({last_err})")
        return await self._mock_generate(agent_name, user_message)

    async def generate_structured(
        self,
        system_prompt: str,
        user_message: str,
        output_model,
        agent_name: str = "unknown",
        max_tokens: int = 4096,
    ) -> dict:
        """Generate with guaranteed structured output via Claude's tool_use.

        Defines the output Pydantic model as a Claude tool, forces Claude to
        respond via tool_use, then extracts and validates the structured output.
        Falls back to regular generate() + parse for non-Claude providers.

        Returns:
            dict with keys: content (dict — validated), tokens_used (int), cost (float)
        """
        if self.mock_mode:
            return await self._mock_generate(agent_name, user_message)

        await self._throttle()

        # Use the provider's native function/tool calling where supported,
        # validating against the Pydantic model. Anything else (or any failure)
        # falls back to JSON-mode generate() + downstream parsing.
        try:
            if self.provider == "claude":
                client = self._get_client("claude")
                if client is not None:
                    return await self._claude_generate_structured(
                        client, system_prompt, user_message, output_model, agent_name, max_tokens
                    )
            elif self.provider in ("groq", "openrouter"):
                client = self._get_client(self.provider)
                if client is not None:
                    res = await self._groq_generate_structured(
                        client, system_prompt, user_message, output_model, agent_name, max_tokens
                    )
                    res["provider"] = self.provider
                    return res
            elif self.provider == "ollama" and _ollama_reachable():
                # Ollama constrains decoding to the JSON schema itself (structured outputs).
                # The strict variant forbids blank fields, which small models otherwise
                # emit for every optional (defaulted) key.
                result = await self._ollama_generate(
                    system_prompt, user_message, max_tokens, schema=strict_schema(output_model.model_json_schema())
                )
                output_model(**json.loads(result["content"]))  # validate; failure → fallback below
                return result
        except Exception as e:
            logger.warning(f"Structured generation failed for {agent_name}: {e}, falling back to regular")

        # without the schema the plain call invents its own field names and callers drop every item
        system_prompt += "\n\nReply with only a JSON object that matches this JSON schema, with these exact field names:\n" + json.dumps(inline_schema(output_model))
        return await self.generate(system_prompt, user_message, agent_name, max_tokens)

    async def _claude_generate_structured(self, client, system_prompt, user_message, output_model, agent_name, max_tokens):
        """Claude structured output via tool_use, validated with Pydantic."""
        import json as _json
        tool_schema = output_model.model_json_schema()
        tool_schema.pop("title", None)

        tool_def = {
            "name": "submit_analysis",
            "description": f"Submit the {agent_name} structured analysis output",
            "input_schema": tool_schema,
        }

        response = await asyncio.to_thread(
            client.messages.create,
            model=settings.claude_model,
            max_tokens=max_tokens,
            system=system_prompt,
            tools=[tool_def],
            tool_choice={"type": "tool", "name": "submit_analysis"},
            messages=[{"role": "user", "content": user_message}],
        )

        tool_output = None
        thought_text = ""
        for block in response.content:
            if block.type == "text":
                thought_text += block.text + "\n"
            elif block.type == "tool_use":
                tool_output = block.input
                break

        if tool_output is None:
            raise ValueError("No tool_use block found in Claude response")

        validated = output_model(**tool_output)
        input_tokens = response.usage.input_tokens
        output_tokens = response.usage.output_tokens
        total_tokens = input_tokens + output_tokens
        cost = (input_tokens * 3.0 / 1_000_000) + (output_tokens * 15.0 / 1_000_000)

        return {
            "content": _json.dumps(validated.model_dump()),
            "provider": "claude",
            "thought": thought_text.strip(),
            "tokens_used": total_tokens,
            "cost": cost,
        }

    async def _groq_generate_structured(self, client, system_prompt, user_message, output_model, agent_name, max_tokens):
        """Groq structured output via function calling, validated with Pydantic."""
        import json as _json
        schema = inline_schema(output_model)

        tool_def = {
            "type": "function",
            "function": {
                "name": "submit_analysis",
                "description": f"Submit the {agent_name} structured analysis output",
                "parameters": schema,
            },
        }

        response = await asyncio.to_thread(
            client.chat.completions.create,
            model=self.groq_model,
            max_tokens=min(max_tokens, GROQ_MAX_OUTPUT_TOKENS),
            temperature=0.4,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
            ],
            tools=[tool_def],
            tool_choice={"type": "function", "function": {"name": "submit_analysis"}},
        )

        message = response.choices[0].message
        if not getattr(message, "tool_calls", None):
            raise ValueError("Groq returned no tool call")

        raw_args = message.tool_calls[0].function.arguments
        data = _json.loads(raw_args) if isinstance(raw_args, str) else raw_args
        validated = output_model(**data)

        usage = response.usage
        input_tokens = getattr(usage, "prompt_tokens", 0) or 0
        output_tokens = getattr(usage, "completion_tokens", 0) or 0
        total_tokens = input_tokens + output_tokens
        cost = (input_tokens * 0.59 / 1_000_000) + (output_tokens * 0.79 / 1_000_000)

        return {
            "content": _json.dumps(validated.model_dump()),
            "provider": "groq",
            "thought": "",
            "tokens_used": total_tokens,
            "cost": cost,
        }

    async def _mock_generate(self, agent_name: str, user_message: str) -> dict:
        """No provider answered. Never invent content: Phantom output becomes evidence."""
        raise RuntimeError(f"No AI provider reachable for {agent_name}")

    @retry(
        wait=wait_exponential(multiplier=1, min=2, max=10),
        stop=stop_after_attempt(3),
        reraise=True
    )
    async def _groq_generate(
        self,
        client,
        system_prompt: str,
        user_message: str,
        max_tokens: int,
    ) -> dict:
        """Make a real Groq (Llama) API call with JSON output enforced.

        The agent prompts already instruct the model to return JSON, so we use
        Groq's native JSON mode for reliable, parseable structured output.
        """
        # Groq's JSON mode requires the word "json" to appear in the messages.
        system_with_json = (
            f"{system_prompt}\n\nIMPORTANT: Respond ONLY with a single valid JSON object."
        )

        response = await asyncio.to_thread(
            client.chat.completions.create,
            model=self.groq_model,
            max_tokens=min(max_tokens, GROQ_MAX_OUTPUT_TOKENS),
            temperature=0.4,  # Lower temp for reliable structured JSON output
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": system_with_json},
                {"role": "user", "content": user_message},
            ],
        )

        content = response.choices[0].message.content
        if not content or not content.strip():
            raise ValueError("Groq returned empty response")

        usage = response.usage
        input_tokens = getattr(usage, "prompt_tokens", 0) or 0
        output_tokens = getattr(usage, "completion_tokens", 0) or 0
        total_tokens = input_tokens + output_tokens

        # Llama 3.3 70B on Groq pricing: ~$0.59/1M input, ~$0.79/1M output
        cost = (input_tokens * 0.59 / 1_000_000) + (output_tokens * 0.79 / 1_000_000)

        logger.info(f"Groq API call: {total_tokens} tokens, ${cost:.6f}")

        return {
            "content": content,
            "thought": "",
            "tokens_used": total_tokens,
            "cost": cost,
        }

    async def _gemini_generate(
        self,
        client,
        system_prompt: str,
        user_message: str,
        max_tokens: int,
    ) -> dict:
        """Gemini call with round-robin across all configured keys.

        Tries keys starting at the round-robin cursor; on a per-key rate limit
        (429 / RESOURCE_EXHAUSTED) it advances to the next key instead of failing,
        so multiple free-tier keys multiply throughput. The passed `client` is
        ignored in favour of the rotating key pool.
        """
        keys = self._gemini_keys or ([settings.gemini_api_key] if settings.gemini_api_key else [])
        if not keys:
            raise ValueError("No Gemini API key configured")

        last_err = None
        n = len(keys)
        # Gemini returns transient 503 "high demand" spikes; back off and retry the
        # pool before handing the request to the next provider in the chain.
        for backoff in (0, 2, 5):
            if backoff:
                logger.warning(f"Gemini overloaded — retrying in {backoff}s")
                await asyncio.sleep(backoff)
            for i in range(n):
                idx = (self._gemini_rr + i) % n
                cli = self._gemini_client_for(keys[idx])
                if cli is None:
                    continue
                try:
                    result = await self._gemini_call_once(cli, system_prompt, user_message, max_tokens)
                    self._gemini_rr = (idx + 1) % n  # next call starts at the following key
                    return result
                except Exception as e:
                    last_err = e
                    msg = str(e)
                    if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "quota" in msg.lower():
                        logger.warning(f"Gemini key #{idx + 1} rate-limited — rotating to next key")
                        continue
                    if "503" in msg or "UNAVAILABLE" in msg:
                        break  # whole service is overloaded — back off, then retry
                    raise
            else:
                break  # every key was rate-limited — no point retrying the pool
        raise last_err or RuntimeError("Gemini: all keys failed")

    async def _gemini_call_once(
        self,
        client,
        system_prompt: str,
        user_message: str,
        max_tokens: int,
    ) -> dict:
        """One Gemini API call on a specific client (no retry — rotation handles 429)."""
        from google.genai import types

        combined_prompt = f"{system_prompt}\n\n---\n\n{user_message}"

        # Run sync Gemini call in a thread to keep async
        loop = asyncio.get_event_loop()
        response = await loop.run_in_executor(
            None,
            lambda: client.models.generate_content(
                model=self.gemini_model,
                contents=combined_prompt,
                config=types.GenerateContentConfig(
                    max_output_tokens=max_tokens,
                    temperature=0.4,  # Lower temp for reliable structured JSON output
                    response_mime_type="application/json",
                    # 2.5 Flash "thinks" by default and those hidden tokens count against
                    # max_output_tokens, truncating the JSON mid-object. The agents already
                    # reason explicitly (critique/debate), so spend the budget on the answer.
                    thinking_config=(
                        types.ThinkingConfig(thinking_budget=0)
                        if "flash" in (self.gemini_model or "") else None
                    ),
                ),
            )
        )

        content = response.text
        if not content or not content.strip():
            raise ValueError("Gemini returned empty response")

        # Extract thinking/reasoning if present
        thought = ""
        try:
            if hasattr(response, 'candidates') and response.candidates:
                for part in response.candidates[0].content.parts:
                    if hasattr(part, 'thought') and part.thought:
                        thought = part.text if hasattr(part, 'text') else ""
        except Exception:
            pass

        # Gemini token counting
        input_tokens = getattr(response.usage_metadata, 'prompt_token_count', 0) or 0
        output_tokens = getattr(response.usage_metadata, 'candidates_token_count', 0) or 0
        total_tokens = input_tokens + output_tokens

        # Gemini 2.5 Flash pricing: $0.15/1M input, $0.60/1M output (very cheap)
        cost = (input_tokens * 0.15 / 1_000_000) + (output_tokens * 0.60 / 1_000_000)

        logger.info(f"Gemini API call: {total_tokens} tokens, ${cost:.6f}")

        return {
            "content": content,
            "thought": thought,
            "tokens_used": total_tokens,
            "cost": cost,
        }

    async def _ollama_generate(
        self,
        system_prompt: str,
        user_message: str,
        max_tokens: int,
        schema: Optional[dict] = None,
        model: Optional[str] = None,
        num_ctx: Optional[int] = None,
        temperature: float = 0.4,
    ) -> dict:
        """Local model via Ollama's chat API — free, private, no rate limits.

        With `schema`, Ollama constrains decoding to that JSON schema (structured
        outputs); otherwise it enforces plain JSON mode.
        """
        import httpx

        payload = {
            "model": model or settings.ollama_model,
            "messages": [
                {"role": "system", "content": f"{system_prompt}\n\nRespond ONLY with a single valid JSON object."},
                {"role": "user", "content": user_message},
            ],
            "stream": False,
            "format": schema or "json",
            "keep_alive": "30m",
            "options": {"temperature": temperature, "num_predict": max_tokens, "num_ctx": num_ctx or settings.ollama_num_ctx,
                        "repeat_penalty": 1.1},  # stops small models looping until the token cap
        }
        # A local server can hiccup while it swaps models in and out of VRAM (chat
        # model ↔ RAG embedder); retry briefly rather than degrading the run to mock.
        last_err = None
        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=settings.ollama_timeout) as client:
                    r = await client.post(f"{settings.ollama_base_url}/api/chat", json=payload)
                    r.raise_for_status()
                    data = r.json()
                break
            except Exception as e:
                last_err = e
                logger.warning(f"Ollama call failed (attempt {attempt + 1}/3): {e!r}")
                await asyncio.sleep(2 * (attempt + 1))
        else:
            raise last_err

        content = (data.get("message") or {}).get("content", "")
        if not content.strip():
            raise ValueError("Ollama returned empty response")
        tokens = (data.get("prompt_eval_count") or 0) + (data.get("eval_count") or 0)
        logger.info(f"Ollama ({model or settings.ollama_model}) call: {tokens} tokens, local (free)")
        return {"content": content, "thought": "", "tokens_used": tokens, "cost": 0.0, "provider": "ollama"}

    @retry(
        wait=wait_exponential(multiplier=1, min=2, max=10),
        stop=stop_after_attempt(3),
        reraise=True
    )
    async def _claude_generate(
        self,
        client,
        system_prompt: str,
        user_message: str,
        max_tokens: int,
    ) -> dict:
        """Make a real Anthropic Claude API call (non-blocking)."""
        # Run sync Anthropic SDK call in a thread to avoid blocking the event loop
        response = await asyncio.to_thread(
            client.messages.create,
            model=settings.claude_model,
            max_tokens=max_tokens,
            system=system_prompt,
            messages=[{"role": "user", "content": user_message}],
        )

        content = response.content[0].text
        input_tokens = response.usage.input_tokens
        output_tokens = response.usage.output_tokens
        total_tokens = input_tokens + output_tokens

        # Claude 3.5 Sonnet pricing: $3/1M input, $15/1M output
        cost = (input_tokens * 3.0 / 1_000_000) + (output_tokens * 15.0 / 1_000_000)

        logger.info(f"Claude API call: {total_tokens} tokens, ${cost:.4f}")

        return {
            "content": content,
            "tokens_used": total_tokens,
            "cost": cost,
        }


_claude_service: Optional[ClaudeService] = None


def get_claude_service() -> ClaudeService:
    global _claude_service
    if _claude_service is None:
        _claude_service = ClaudeService()
    return _claude_service
