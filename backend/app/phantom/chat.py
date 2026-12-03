"""Ask the Tracker: questions answered from the project database, with citations.

    question ─► LLM sorts it by kind ─► code finds names and conditions in it ─┬─► count / total / ranking / list: computed, no LLM
                                                                               └─► explain: LLM writes from numbered sources [S1]…[Sn]

The LLM decides what kind of question it is; it never does arithmetic or adds a condition. Places and developers are matched to the names the tracker
really holds, so a question about Japan gets "not covered" instead of the nearest-looking project. In explanations,
sources that don't exist are stripped and a sentence with a number no source contains is dropped (grounding.py).
Accuracy is measured by ask_eval.py.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field

from app.database import SessionLocal
from app.phantom.grounding import drop_ungrounded
from app.phantom.llm import structured
from app.phantom.models import PhArticle, PhEvidence, PhProject
from app.phantom.score import LAYERS

_STOP = {"the", "a", "an", "of", "in", "on", "for", "to", "and", "or", "is", "are", "which", "what", "how", "many", "most", "data",
         "centre", "center", "centres", "centers", "project", "projects", "likely", "be", "will", "real", "me", "show", "list", "give"}
_DEMONYMS = {"indian": "India", "malaysian": "Malaysia", "singaporean": "Singapore", "indonesian": "Indonesia"}
_STATUS = {"announced_only": 0, "site_secured": 1, "approved": 2, "power_secured": 3, "under_construction": 4, "live": 5}
_OUTLOOK = {"likely": (0.7, 1.01), "at_risk": (0.0, 0.7), "phantom": (0.0, 0.45)}   # the report bands; "at risk" = anything not likely
SHOWN = 8


class Answer(BaseModel):
    answer: str = Field(..., description="Direct answer in 2-5 sentences, citing sources like [S1]")
    cited: List[str] = Field(default_factory=list, description="Source ids used, e.g. ['S1','S3']")


class Reading(BaseModel):
    """What the LLM is trusted with: the kind of question. Conditions come from the user's own words (conditions())."""
    standalone_question: str = Field(..., description="The question rewritten so it makes sense without the earlier questions. Copy it unchanged if it already does.")
    intent: Literal["count", "total_mw", "largest", "ranking", "list", "explain", "outside"]
    place: str = Field("", description="The country, state or city named in the question, else empty")
    rank_what: Literal["developer", "country", "state", "city"] = Field("developer", description="For ranking: what is being ranked")
    rank_by: Literal["projects", "mw"] = Field("projects", description="For ranking: number of projects, or capacity")


class Query(Reading):
    status: Optional[str] = None
    outlook: Optional[str] = None
    min_mw: Optional[float] = None
    max_mw: Optional[float] = None
    buyer: Optional[str] = None


_PLAN = """You sort questions about a tracker of data-centre projects (India, Malaysia, Singapore, Indonesia).
intent is one of:
count - how many projects. "How many sites does Sify have?"
total_mw - capacity added up. "How much capacity is planned in Pune?"
largest - the single biggest project. "What is the largest site in Selangor?"
ranking - which developer, country, state or city has the most. "Which state has the most MW?" (rank_what=state, rank_by=mw)
list - show or find projects, also "which projects ..." and "what is X building". "Show Sify projects that are live"
explain - why or how about one named project. "Why is the Kulai campus scored so low?"
outside - anything else: people, jobs, salaries, share prices, electricity prices, forecasts, general knowledge. "Who founded Sify?"
If earlier questions are given and this one continues them ("and in Malaysia?"), standalone_question keeps their meaning."""

# First match wins. Words, not the LLM: the 7B model invents conditions nobody asked for (ask_eval.py).
_STATUS_WORDS = [
    ("announced_only", r"\b(only|just|merely) (been )?announced|announced (but|and) (nothing|not)|nothing more than announced|announcement stage"),
    ("under_construction", r"under[- ]construction|(?<!never )being built|being constructed|(currently|now|already) building|in construction|broken? ground"),
    ("live", r"\b(live|operational|operating|in operation|running|already open|commissioned|completed)\b"),
    ("power_secured", r"power (is |has been )?secured|secured (its |their )?power"),
    ("approved", r"\b(approved|permitted)\b"),
    ("site_secured", r"(land|site) (is |has been )?(secured|acquired|bought)"),
]
_OUTLOOK_WORDS = [
    ("phantom", r"\bphantoms?\b|\bfake\b|unlikely|least likely|won't (get|be) built|(will|probably) never (be|get|happen)"),
    ("at_risk", r"\brisk(y|s)?\b|doubtful|shaky"),
    ("likely", r"\blikely\b|\breal\b|certain to|most credible"),
]
_BUYER_WORDS = [("electrical", r"transformer|switchgear|electrical|substation equipment"), ("cooling", r"cooling|chiller|hvac"), ("power", r"\b(ipp|utility|ppa|solar|power (supplier|company|seller))\b")]
_MW = r"(\d[\d,]*(?:\.\d+)?)\s*(mw|megawatts?|gw|gigawatts?)"


def conditions(question: str) -> Dict[str, Any]:
    """Filters the user really wrote."""
    ql = question.lower()

    def first(table):
        return next((k for k, pat in table if re.search(pat, ql)), None)

    def mw(words):
        m = re.search(rf"\b(?:{words})\s+{_MW}", ql)
        return float(m[1].replace(",", "")) * (1000 if m[2].startswith("g") else 1) if m else None
    selling = re.search(r"\b(call|sell|supplier|supply|opportunit|leads?|contact)", ql)
    return {"status": first(_STATUS_WORDS), "outlook": first(_OUTLOOK_WORDS), "buyer": first(_BUYER_WORDS) if selling else None,
            **({"rank_what": "developer"} if re.match(r"who\b", ql) else {}),
            **({"rank_what": w[1].replace("company", "developer")} if (w := re.search(r"\b(?:which|what|top)\s+(developer|company|country|state|city)\b", ql)) else {}),
            "min_mw": mw("above|over|bigger than|larger than|more than|greater than|at least|exceeding"), "max_mw": mw("below|under|smaller than|less than|up to")}


def _terms(q: str) -> List[str]:
    return [w for w in re.findall(r"[a-z0-9]+", q.lower()) if w not in _STOP and len(w) > 1]


def _says(name: str, question: str) -> bool:
    return bool(re.search(rf"(?<![a-z0-9]){re.escape(name.lower())}(?![a-z0-9])", question.lower()))


def link(question: str, projects: List[PhProject]) -> Dict[str, str]:
    """The place and developer the question names, as the tracker spells them. Longest name wins ("Navi Mumbai", not "Mumbai")."""
    found: Dict[str, str] = {}
    for word, country in _DEMONYMS.items():
        question = re.sub(rf"\b{word}\b", country, question, flags=re.I)
    places = [(p, f) for f in ("country", "state", "city") for p in {getattr(x, f) for x in projects} if p and _says(p, question)]
    if places:
        # a city inside a named country ("Jakarta, Indonesia") is the narrower answer; for equal names the state covers more
        depth = {"country": 0, "city": 1, "state": 2}
        place, level = max(places, key=lambda x: (x[1] != "country", len(x[0]), depth[x[1]]))
        found[level] = place
    devs = [d for d in {p.developer for p in projects} if d and _says(d, question)]
    if devs:
        found["developer"] = max(devs, key=len)
    return found


# lower-case names ("thailand") can't be spotted by their capital letter
# shortcut: the countries people compare with, not all of them; use a full country list if others turn up in feedback
_ELSEWHERE = re.compile(r"\b(thailand|vietnam|philippines|japan|china|hong kong|taiwan|south korea|korea|australia|new zealand|pakistan|bangladesh|sri lanka|nepal|"
                        r"usa|united states|america|canada|brazil|mexico|uk|united kingdom|ireland|germany|france|spain|italy|netherlands|norway|sweden|europe|africa|"
                        r"uae|dubai|saudi arabia|qatar|israel|turkey|egypt|kenya|nigeria|russia)\b", re.I)
_NOT_NAMES = {"MW", "GW", "AI", "I", "IPP", "IPPs", "PPA", "Data", "Centre", "Center", "Centres", "Centers"}


def unknown_name(question: str, named: Dict[str, str]) -> Optional[str]:
    """A place or company the question names and the tracker does not hold ("Japan", "Tesla"). Without this check the filter
    would be empty and the answer would be about the whole tracker."""
    rest = question
    for word, country in _DEMONYMS.items():
        rest = re.sub(rf"\b{word}\b", country, rest, flags=re.I)
    for v in named.values():
        rest = re.sub(re.escape(v), "", rest, flags=re.I)
    if m := _ELSEWHERE.search(rest):
        return m[1].title() if len(m[1]) > 3 else m[1].upper()
    m = re.search(r"\b(?:in|near|across|at|from)\s+((?:[A-Z][\w&.-]*)(?:\s+[A-Z][\w&.-]*)*)", rest)
    if m and m[1] not in _NOT_NAMES and not any(f in named for f in ("country", "state", "city")):
        return m[1]
    if named:
        return None
    caps = [w for w in re.findall(r"(?<!^)(?<![.?!]\s)\b[A-Z][\w&-]*", rest) if w not in _NOT_NAMES]
    return " ".join(caps) or None


def carry_over(history: List[str], question: str, projects: List[PhProject]) -> tuple[Dict[str, str], Dict[str, Any]]:
    """Names and conditions of a follow-up: what it says itself, plus whatever the earlier questions said that it doesn't replace.
    Done by code because the LLM's rewrite loosens things ("the ones under construction", asked about Johor, became all of Malaysia)."""
    named: Dict[str, str] = {}
    conds: Dict[str, Any] = {}
    for text in [*history, question]:
        new = link(text, projects)
        if any(f in new for f in ("country", "state", "city")):
            named = {k: v for k, v in named.items() if k == "developer"}     # a new place replaces the old one
        named.update(new)
        conds.update({k: v for k, v in conditions(text).items() if v is not None})
    return named, conds


def select(q: Query, named: Dict[str, str], projects: List[PhProject]) -> List[PhProject]:
    lo, hi = _OUTLOOK.get(q.outlook, (0.0, 1.01))
    return [p for p in projects
            if all(getattr(p, f) == v for f, v in named.items())
            and (not q.status or (p.stage or 0) == _STATUS[q.status])
            and lo <= (p.reality_score or 0) < hi
            and (q.min_mw is None or (p.capacity_mw or 0) > q.min_mw)
            and (q.max_mw is None or (p.capacity_mw is not None and p.capacity_mw < q.max_mw))]


def describe(q: Query, named: Dict[str, str]) -> str:
    """What was actually counted, in words, so a misread question is visible to the reader."""
    bits = [f"{f}: {v}" for f, v in named.items()]
    bits += [f"status: {q.status.replace('_', ' ')}"] if q.status else []
    bits += [f"outlook: {q.outlook.replace('_', ' ')}"] if q.outlook else []
    bits += [f"over {q.min_mw:g} MW"] if q.min_mw is not None else []
    bits += [f"under {q.max_mw:g} MW"] if q.max_mw is not None else []
    return ", ".join(bits) or "the whole tracker"


def _sources(db, projects: List[PhProject]) -> List[Dict[str, Any]]:
    out = []
    for p in projects:
        ev = db.query(PhEvidence).filter(PhEvidence.project_id == p.id, PhEvidence.verified == True).all()  # noqa: E712
        art = {a.id: a for a in db.query(PhArticle).filter(PhArticle.id.in_([e.article_id for e in ev])).all()} if ev else {}
        first = art.get(ev[0].article_id) if ev else None
        out.append({
            "project_id": str(p.id), "name": p.name, "developer": p.developer, "place": p.city or p.state or p.country,
            "mw": p.capacity_mw, "score": p.reality_score, "stage": p.stage, "weakest": p.weakest_assumption,
            "evidence": [f"[{e.layer}] {e.quote[:200]}" for e in ev[:3]],
            "url": first.url if first else None, "title": first.title if first else None,
        })
    return out


def _line(i: int, p: PhProject) -> str:
    mw = f"{p.capacity_mw:,.0f} MW" if p.capacity_mw else "capacity not stated"
    return f"{p.name} ({mw}, {LAYERS[p.stage or 0].lower()}, {round((p.reality_score or 0) * 100)}% real) [S{i}]"


def compute(q: Query, named: Dict[str, str], projects: List[PhProject]) -> tuple[str, List[PhProject]]:
    """The answer text and the projects it cites, for every intent that needs no writing."""
    hits, scope = select(q, named, projects), describe(q, named)
    if not hits:
        return f"No project in the tracker matches ({scope}).", []
    by_mw = sorted(hits, key=lambda p: -(p.capacity_mw or 0))
    if q.intent == "count":
        return f"{len(hits)} project{'s' if len(hits) != 1 else ''} ({scope}).", []
    if q.intent == "total_mw":
        known = [p.capacity_mw for p in hits if p.capacity_mw]
        return (f"{sum(known):,.1f} MW announced ({scope}), from {len(known)} projects that state a capacity; {len(hits) - len(known)} do not. "
                f"Weighted by reality score: {sum((p.capacity_mw or 0) * (p.reality_score or 0) for p in hits):,.1f} MW."), []
    if q.intent == "largest":
        return f"The largest ({scope}): " + _line(1, by_mw[0]) + ".", by_mw[:1]
    if q.intent == "ranking":
        n: Counter = Counter()
        mw: Dict[str, float] = defaultdict(float)
        for p in hits:
            key = getattr(p, q.rank_what)
            if key:
                n[key] += 1
                mw[key] += p.capacity_mw or 0
        order = sorted(n, key=lambda k: (-(mw[k] if q.rank_by == "mw" else n[k]), k))[:5]
        return f"Top {q.rank_what} by {'announced MW' if q.rank_by == 'mw' else 'projects'} ({scope}): " + "; ".join(
            f"{i}. {k} ({n[k]} projects, {mw[k]:,.0f} MW)" for i, k in enumerate(order, 1)) + ".", []
    if q.buyer:
        order_by, how = (lambda p: -((p.call_segments or {}).get(q.buyer) or {}).get("priority", 0)), f"best {q.buyer} leads first"
    elif q.outlook in ("phantom", "at_risk"):
        order_by, how = (lambda p: p.reality_score or 0), "least likely first"
    elif q.outlook == "likely":
        order_by, how = (lambda p: -(p.reality_score or 0)), "most likely first"
    else:
        order_by, how = (lambda p: -(p.capacity_mw or 0)), "largest first"
    top = sorted(hits, key=order_by)[:SHOWN]
    return f"{len(hits)} project{'s' if len(hits) != 1 else ''} ({scope}), {how}:\n" + "\n".join(f"• {_line(i, p)}" for i, p in enumerate(top, 1)) + (
        f"\n…and {len(hits) - SHOWN} more." if len(hits) > SHOWN else ""), top


def retrieve(question: str, projects: List[PhProject], named: Dict[str, str], k: int = 6) -> List[PhProject]:
    """Projects an explanation is about: keyword overlap on the name and place, within the named place/developer."""
    terms = _terms(question)
    pool = [p for p in projects if all(getattr(p, f) == v for f, v in named.items())] or projects

    def overlap(p: PhProject) -> int:
        hay = " ".join(str(x or "") for x in (p.name, p.developer, p.city, p.state, p.country, p.power_partner, p.cooling)).lower()
        return sum(t in hay for t in terms)
    ranked = sorted(((overlap(p), p.capacity_mw or 0, p) for p in pool), key=lambda x: (-x[0], -x[1]))
    return [p for s, _, p in ranked[:k] if s]


async def _explain(question: str, ctx: List[Dict[str, Any]]) -> Dict[str, Any]:
    lines = []
    for i, c in enumerate(ctx, 1):
        lines.append(f"[S{i}] {c['name']} | developer {c['developer']} | {c['place']} | {c['mw'] or '?'} MW | "
                     f"reality {round((c['score'] or 0) * 100)}% | stage {LAYERS[c['stage'] or 0]} | weakest assumption: {c['weakest']} | "
                     f"evidence: {' / '.join(c['evidence']) or 'none'}")
    sys = ("You answer questions about a database of data-centre projects for energy and infrastructure suppliers. "
           "Use ONLY the sources given. Cite every fact with its source id like [S2]. "
           "If the sources don't answer the question, say so plainly.")
    raw, meta = await structured(sys, f"QUESTION: {question}\n\nSOURCES:\n" + "\n".join(lines), Answer, max_tokens=500, tier="reason", agent="Ask the Tracker")
    valid = {f"S{i}" for i in range(1, len(ctx) + 1)}
    answer = re.sub(r"\[(S\d+)\]", lambda m: m.group(0) if m.group(1) in valid else "", raw.get("answer", ""))
    answer, dropped = drop_ungrounded(answer, question + "\n" + "\n".join(lines))
    used = sorted({c for c in re.findall(r"\[(S\d+)\]", answer)} | ({c for c in raw.get("cited", []) if c in valid} if answer else set()),
                  key=lambda s: int(s[1:]))
    return {"answer": answer.strip() or "The sources in the tracker don't support an answer to that.", "dropped": dropped,
            "sources": [{"id": s, **ctx[int(s[1:]) - 1]} for s in used], "tokens": meta["tokens"]}


async def ask(question: str, history: Optional[List[str]] = None) -> Dict[str, Any]:
    """`history`: the user's earlier questions in this conversation, oldest first."""
    db = SessionLocal()
    try:
        projects = db.query(PhProject).all()
        if not projects:
            return {"answer": "The tracker has no projects yet — run a hunt first.", "sources": []}
        earlier = "".join(f"EARLIER QUESTION: {h}\n" for h in (history or [])[-3:])
        raw, meta = await structured(_PLAN, f"{earlier}QUESTION: {question}", Reading, max_tokens=300, tier="reason", agent="Ask the Tracker", temperature=0.0)
        rewritten = raw.get("standalone_question") or question
        follows = bool(history) and _terms(rewritten) != _terms(question)      # the LLM had to add something: not a new topic
        named, conds = carry_over(history[-3:] if follows else [], question, projects)
        q = Query(**{**raw, **conds})
        asked = rewritten if follows else question
        base = {"query": {**q.model_dump(), **named}, "tokens": meta["tokens"], "sources": []}
        if q.intent == "outside" and named and (q.status or q.outlook or q.min_mw or q.max_mw):
            q.intent = "list"          # "Malaysia above 500 MW" is a tracker question whatever the LLM called it
        if q.intent == "outside":
            return {**base, "answer": "That is not something the tracker knows. It covers data-centre projects in India, Malaysia, Singapore and Indonesia: "
                                      "who is building them, how big they are, how far along, and how likely they are to be built."}
        missing = unknown_name(question, link(question, projects)) or (q.place if q.place and _says(q.place, question) and not any(f in named for f in ("country", "state", "city")) else None)
        if missing and q.intent != "explain":       # an explanation may be about a project's own name
            return {**base, "answer": f"The tracker has no projects for {missing}. It only covers India, Malaysia, Singapore and Indonesia."}
        if q.intent == "explain":
            ctx = _sources(db, retrieve(asked, projects, named))
            if not ctx:
                return {**base, "answer": "No project in the tracker matches that question."}
            res = await _explain(asked, ctx)
            return {**base, **res, "tokens": meta["tokens"] + res["tokens"]}
        answer, cited = compute(q, named, projects)
        return {**base, "answer": answer, "sources": [{"id": f"S{i}", **s} for i, s in enumerate(_sources(db, cited), 1)]}
    finally:
        db.close()
