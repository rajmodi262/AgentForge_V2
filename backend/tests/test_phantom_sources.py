"""News scouts: feed parsing, robots.txt compliance and the headline fallback. No network: httpx is mocked."""

import httpx
import pytest

from app.phantom import firecrawl, sources
from app.phantom.sources import FeedItem

BING_RSS = """<?xml version="1.0"?><rss xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss"><channel>
<item><title>AirTrunk &lt;b&gt;JHB3&lt;/b&gt; gets power</title>
<link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fdcd.example%2fjhb3&amp;c=1</link>
<description>150 MW campus</description><pubDate>Mon, 01 Sep 2026 10:00:00 GMT</pubDate>
<News:Source>DCD</News:Source></item></channel></rss>"""

GOOGLE_RSS = """<?xml version="1.0"?><rss><channel>
<item><title>Yotta plans Noida campus</title><link>https://news.google.com/rss/articles/abc</link>
<source url="https://et.example">Economic Times</source><pubDate>Tue, 02 Sep 2026 08:00:00 GMT</pubDate></item>
</channel></rss>"""


def _client(routes):
    def handler(req: httpx.Request):
        for key, resp in routes.items():
            if key in str(req.url):
                return resp(req) if callable(resp) else resp
        return httpx.Response(404)
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


@pytest.fixture(autouse=True)
def _fresh_state(monkeypatch):
    monkeypatch.setattr(sources, "_robots", {})
    monkeypatch.setattr(sources, "_domain_last", {})
    monkeypatch.setattr(firecrawl, "enabled", lambda: False)


async def test_bing_unwraps_the_click_redirect_and_strips_html():
    async with _client({"bing.com/news/search": httpx.Response(200, text=BING_RSS)}) as c:
        [item] = await sources.bing_news(c, "airtrunk", "malaysia")
    assert item.url == "https://dcd.example/jhb3"
    assert item.title == "AirTrunk JHB3 gets power" and item.feed == "bing"
    assert item.published_at.year == 2026


async def test_google_keeps_the_publisher_name():
    async with _client({"news.google.com": httpx.Response(200, text=GOOGLE_RSS)}) as c:
        [item] = await sources.google_news(c, "yotta", "india")
    assert item.source == "Economic Times" and item.feed == "google"


async def test_gdelt_parses_dates_and_survives_a_non_json_reply(monkeypatch):
    monkeypatch.setattr(sources, "_gdelt_last", [0.0])
    body = {"articles": [{"url": "https://x/1", "title": "t", "domain": "x", "seendate": "20260901T100000Z"},
                         {"url": "https://x/2", "title": "u", "domain": "x", "seendate": "bad"}]}
    async with _client({"gdeltproject": httpx.Response(200, json=body)}) as c:
        a, b = await sources.gdelt(c, "q", "india")
    assert a.published_at.day == 1 and b.published_at is None
    monkeypatch.setattr(sources, "_gdelt_last", [0.0])
    async with _client({"gdeltproject": httpx.Response(200, text="Please limit requests")}) as c:
        assert await sources.gdelt(c, "q", "india") == []


async def test_robots_txt_is_obeyed():
    robots = httpx.Response(200, text="User-agent: *\nDisallow: /private/\n")
    async with _client({"robots.txt": robots}) as c:
        assert await sources._allowed(c, "https://pub.example/news/1") is True
        assert await sources._allowed(c, "https://pub.example/private/2") is False


async def test_blocked_or_disallowed_pages_fall_back_to_the_headline():
    item = FeedItem("https://pub.example/private/1", "Title", "Summary", "pub", None, "bing", "q")
    routes = {"robots.txt": httpx.Response(200, text="User-agent: *\nDisallow: /private/\n")}
    async with _client(routes) as c:
        art = await sources.fetch_article(c, item)
    assert art.text_kind == "summary" and art.text == "Title. Summary" and len(art.content_hash) == 64


def test_bot_walls_and_short_bodies_count_as_blocked():
    assert sources._looks_blocked("Access denied. " * 50)
    assert sources._looks_blocked("too short")
    assert not sources._looks_blocked("A real article about a 150 MW campus. " * 20)
