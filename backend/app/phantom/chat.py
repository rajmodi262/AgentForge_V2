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
from rapidfuzz import fuzz
import string

_EDGE = string.punctuation + string.whitespace   # str.strip, not a regex: no backtracking on long runs of spaces

from app.database import SessionLocal
from app.phantom.extract import KNOWN_DEVELOPERS
from app.phantom.geo import _ALIAS as PLACE_ALIASES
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
    standalone_question: str = ""
    intent: str                             # the LLM's, or one the words settle: smallest, average, share, distinct, summary
    status: Optional[str] = None
    stages: Optional[List[int]] = None      # more than one stage, or "not live"
    flags: List[str] = []                   # FLAGS the question asks for
    year: Optional[int] = None
    top: Optional[int] = None
    inclusive: bool = False                 # "at least 100 MW" counts 100; "over 100 MW" does not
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
    ("under_construction", r"under[- ]construction|(?<!never )being built|being constructed|(currently|now|already) building|in construction|broken? ground|stage\W*(4|building)"),
    ("live", r"(?<!be )(?<!get )\b(live|operational|operating|in operation|running|already open|actually open|open now|opened|finished|commissioned|completed)\b|success stor(y|ies)|stage\W*5"),
    ("power_secured", r"power (is |has been )?secured|secured (its |their )?power|\bpower stage|stage\W*(3|power)"),
    ("approved", r"\b(approved|permitted)\b|stage\W*(2|approved)"),
    ("site_secured", r"(land|site) (is |has been )?(secured|acquired|bought)|(secured|bought|acquired) (the |their )?(land|site)|stage\W*(1|site)\b"),
]
_OUTLOOK_WORDS = [
    ("phantom", r"\bphantoms?\b|\bfake\b|unlikely|least likely|never get built|won't (get|be) built|(will|probably) never (be|get|happen)"),
    ("at_risk", r"\bat risk\b|\brisk(y|iest)\b|doubtful|shaky"),
    ("likely", r"\blikely\b|\breal\b|certain to|most credible"),
]
_BUYER_WORDS = [("electrical", r"transformer|switchgear|electrical|substation equipment"), ("cooling", r"cooling|chiller|hvac"), ("power", r"\b(ipp|utility|ppa|solar|power (supplier|company|seller))\b")]
_MW = r"(\d[\d,]*(?:\.\d+)?)\s*(mw|megawatts?|gw|gigawatts?)"


_BEFORE = r"pre-?\s?construction|before construction|not (yet )?(started|under construction|being built)"
_NOT = r"\b(?:not|never|aren'?t|isn'?t|yet to be|non)[\s-]+(?:yet )?(?:been )?(?:gone )?"
# Facts a question can ask for that are not a stage, a size or a name: label shown to the reader, words, test on the project
FLAGS = {
    "one_source": ("only one source", r"\b(only|just|single|one)\b[\w ]{0,8}\bsource\b", lambda p: (p.n_sources or 0) <= 1),
    "no_size": ("no capacity stated", r"\b(no|without|missing|unknown|not stat\w*)\b[\w ]{0,14}\b(capacity|size)\b( stated| announced| known)?|\b(capacity|size)\b[\w ]{0,8}\b(unknown|not (stated|known|given))", lambda p: not p.capacity_mw),
    "no_power": ("no verified power evidence", r"\b(no|without|lack\w*|missing)\b[\w ]{0,10}\b(grid|power|electricity|ppa)\b( agreement| connection| supply| deal| contract| evidence)?", lambda p: "POWER" not in p._layers and (p.stage or 0) < 3),
    "ppa": ("verified power-agreement evidence", r"\b(signed |with )?(an? )?(signed )?(ppas?|power purchase( agreement)?s?|(grid|power|electricity)( supply)? (agreement|deal|contract)s?)\b( signed)?", lambda p: "POWER" in p._layers),
    "liquid": ("liquid cooling", r"\b(uses? |using )?(liquid|immersion|direct-to-chip)[\s-]*cool\w*", lambda p: bool(re.search("liquid|immersion|direct-to-chip", p.cooling or ""))),
}


def conditions(question: str) -> Dict[str, Any]:
    """Filters the user really wrote."""
    ql = question.lower()

    def first(table):
        return next((k for k, pat in table if re.search(pat, ql)), None)

    def mw(words):
        m = re.search(rf"\b(?:{words})\s+{_MW}", ql)
        return float(m[1].replace(",", "")) * (1000 if m[2].startswith("g") else 1) if m else None
    status, stages, flags = first(_STATUS_WORDS), None, []
    said = [k for k, pat in _STATUS_WORDS if re.search(pat, ql)]
    if re.search(_BEFORE, ql):
        status, stages = None, [0, 1, 2, 3]
    elif status and any(re.search(_NOT + f"(?:{pat})", ql) for k, pat in _STATUS_WORDS if k == status):
        status, stages = None, [n for n in range(6) if n != _STATUS[status]]
    elif len(said) > 1 and status != "announced_only" and re.search(r"\b(or|and|/)\b", ql):
        status, stages = None, sorted(_STATUS[k] for k in said)
    for k, (_, pat, _t) in FLAGS.items():
        if re.search(pat, ql) and not (k == "ppa" and "no_power" in flags):
            flags.append(k)
    between = re.search(rf"\bbetween (\d[\d,.]*)\s*(?:mw|gw)? (?:and|to) {_MW}", ql)
    if between:
        unit = 1000 if between[3].startswith("g") else 1
        lo, hi = (float(between[i].replace(",", "")) * unit for i in (1, 2))
    else:
        lo, hi = mw("above|over|bigger than|larger than|more than|greater than|at least|exceeding|minimum"), mw("below|under|smaller than|less than|up to|at most|maximum")
    year = re.search(r"\b(?:announced|reported|first (?:seen|reported)|news)\b[\w ]{0,12}\b(20[12]\d)\b", ql)
    top = re.search(r"\btop (\d{1,2}|three|five|ten)\b", ql)
    extra = {"stages": stages, "flags": flags or None, "year": int(year[1]) if year else None,
             "top": ({"three": 3, "five": 5, "ten": 10}.get(top[1]) or int(top[1])) if top else None,
             "inclusive": True if between or re.search(r"\bat (least|most)\b|\bup to\b|\b(min|max)imum\b", ql) else None}
    selling = re.search(r"\b(call|sell|supplier|supply|opportunit|leads?|contact)", ql)
    return {**extra, "status": status, "outlook": first(_OUTLOOK_WORDS), "buyer": first(_BUYER_WORDS) if selling else None,
            **({"rank_what": "developer"} if re.match(r"who\b", ql) else {}),
            **({"rank_what": re.sub(r"compan(y|ies)", "developer", w[1]).replace("ies", "y")} if (w := re.search(r"\b(?:which|what|top(?: \w+)?)\s+(developer|compan(?:y|ies)|countr(?:y|ies)|state|cit(?:y|ies))s?\b", ql)) else {}),
            "min_mw": lo, "max_mw": hi}


def _terms(q: str) -> List[str]:
    return [w for w in re.findall(r"[a-z0-9]+", q.lower()) if w not in _STOP and len(w) > 1]


def _says(name: str, question: str) -> bool:
    return bool(re.search(rf"(?<![a-z0-9]){re.escape(name.lower())}(?![a-z0-9])", question.lower()))


_HINDI = {"भारत": "India", "मलेशिया": "Malaysia", "सिंगापुर": "Singapore", "इंडोनेशिया": "Indonesia", "मुंबई": "Mumbai", "दिल्ली": "Delhi", "हैदराबाद": "Hyderabad",
          "चेन्नई": "Chennai", "कितने": "how many", "डेटा सेंटर": "data centres"}
_HOUSES = {"adani": "Adani", "tata": "Tata", "ambani": "Reliance Jio"}      # family names people use for several developers


def canonical(question: str, projects: List[PhProject]) -> str:
    """The question with every name spelled as the tracker spells it: "bangalore" → Bengaluru, "jio" → Reliance Jio, "Maylasia" → Malaysia."""
    for word, name in _HINDI.items():
        question = question.replace(word, f" {name} ")
    held = {getattr(p, f) for p in projects for f in ("country", "state", "city", "developer")} - {None}
    spell = {a: canon for a, canon in PLACE_ALIASES if canon in held}
    spell.update({a: canon for canon, al in reversed(KNOWN_DEVELOPERS.items()) if canon in held for a in al})
    spell.update({k: v for k, v in _HOUSES.items() if any(v in (p.developer or "") for p in projects)})
    spell.update({"delhi": "Delhi NCR", "ncr": "Delhi NCR"} if "Delhi NCR" in held else {})
    spell.update({h.lower(): h for h in held})
    for word, country in _DEMONYMS.items():
        spell.setdefault(word, country)
    question = re.sub(r"(?<![a-z0-9])(" + "|".join(re.escape(w) for w in sorted(spell, key=len, reverse=True)) + r")(?![a-z0-9])", lambda m: spell[m[1].lower()], question, flags=re.I)
    one_word = {w: n for w, n in spell.items() if w.isalpha() and len(w) >= 6}

    def typo(m):
        w = m[0].lower()
        if w in spell:
            return m[0]
        best = max(((fuzz.ratio(w, n), n) for n in one_word if n[0] == w[0]), default=(0, ""))
        return one_word[best[1]] if best[0] >= 86 else m[0]
    return re.sub(r"\b[A-Za-z]{6,}\b", typo, question)


def link(question: str, projects: List[PhProject]) -> Dict[str, Any]:
    """The place and developer the question names, as the tracker spells them. Longest name wins ("Navi Mumbai", not "Mumbai").
    Several names of one kind ("India or Malaysia") come back as a list."""
    found: Dict[str, Any] = {}
    for word, country in _DEMONYMS.items():
        question = re.sub(rf"\b{word}\b", country, question, flags=re.I)
    places = [(p, f) for f in ("country", "state", "city") for p in {getattr(x, f) for x in projects} if p and _says(p, question)]
    if places:
        # a city inside a named country ("Jakarta, Indonesia") is the narrower answer; for equal names the state covers more
        depth = {"country": 0, "city": 1, "state": 2}
        place, level = max(places, key=lambda x: (x[1] != "country", len(x[0]), depth[x[1]]))
        found[level] = _several(question, [p for p, f in places if f == level], place)
    devs = [d for d in {p.developer for p in projects} if d and _says(d, question)]
    devs = devs or [h for h in set(_HOUSES.values()) if _says(h, question) and any(h in (p.developer or "") for p in projects)]
    if devs:
        found["developer"] = _several(question, devs, max(devs, key=len))
    partners = [x for x in {p.power_partner for p in projects} if x and _says(x, question)]
    if partners and re.search(r"\b(power(ed)?|partner|supplie[sdr]|supply|agreement|from|with|by)\b", question, re.I):
        found["power_partner"] = max(partners, key=len)
    return found


def _several(question: str, names: List[str], longest: str) -> Any:
    """"India or Malaysia", "STT GDC vs Yotta": both. "Navi Mumbai" holds "Mumbai" inside it: one."""
    rest = question
    both = []
    for n in sorted(names, key=len, reverse=True):
        if _says(n, rest):
            both.append(n)
            rest = re.sub(re.escape(n), " ", rest, flags=re.I)
    return both if len(both) > 1 and re.search(r"\b(or|and|vs\.?|versus|compared?|with|than)\b|,|&", rest, re.I) else longest


# lower-case names ("thailand") can't be spotted by their capital letter
# shortcut: the countries people compare with, not all of them; use a full country list if others turn up in feedback
_ELSEWHERE = re.compile(r"\b(thailand|vietnam|philippines|japan|china|hong kong|taiwan|south korea|korea|australia|new zealand|pakistan|bangladesh|sri lanka|nepal|"
                        r"usa|united states|america|canada|brazil|mexico|uk|united kingdom|ireland|germany|france|spain|italy|netherlands|norway|sweden|europe|africa|"
                        r"uae|dubai|saudi arabia|qatar|israel|turkey|egypt|kenya|nigeria|russia)\b", re.I)
_NOT_NAMES = {"MW", "GW", "AI", "I", "IPP", "IPPs", "PPA", "Data", "Centre", "Center", "Centres", "Centers", "POWER", "SITE", "LIVE", "BUILDING", "APPROVED", "ANNOUNCED"}


def unknown_name(question: str, named: Dict[str, Any]) -> Optional[str]:
    """A place or company the question names and the tracker does not hold ("Japan", "Tesla"). Without this check the filter
    would be empty and the answer would be about the whole tracker."""
    rest = question
    for word, country in _DEMONYMS.items():
        rest = re.sub(rf"\b{word}\b", country, rest, flags=re.I)
    for v in named.values():
        for one in v if isinstance(v, list) else [v]:
            rest = re.sub(re.escape(one), "", rest, flags=re.I)
    if m := _ELSEWHERE.search(rest):
        return m[1].title() if len(m[1]) > 3 else m[1].upper()
    m = re.search(r"\b(?:in|near|across|at|from)\s+((?:[A-Z][\w&.-]*)(?:\s+[A-Z][\w&.-]*)*)", rest)
    if m and m[1] not in _NOT_NAMES and not any(f in named for f in ("country", "state", "city")):
        return m[1]
    if named:
        return None
    if rest.isupper():       # typed in capitals: they say nothing about names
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
        fresh = {k: v for k, v in conditions(text).items() if v is not None}
        if "status" in fresh or "stages" in fresh:      # "what about the ones not live?" replaces "live", it doesn't add to it
            conds.pop("status", None), conds.pop("stages", None)
        conds.update(fresh)
    return named, conds


_OUTSIDE = r"\b(?:outside(?: of)?|not in|except(?: for)?|excluding|other than|apart from|besides|but not(?: in)?)\s+(?:the )?"


def _is(p: PhProject, field: str, want: Any, whole: bool) -> bool:
    have = getattr(p, field)
    if isinstance(want, list):
        return have in want
    return have == want or (not whole and want in (have or ""))      # "Adani" covers AdaniConneX and Adani Group


def select(q: Query, named: Dict[str, Any], projects: List[PhProject], without: frozenset = frozenset()) -> List[PhProject]:
    """`without`: fields the question excludes ("outside India")."""
    lo, hi = _OUTLOOK.get(q.outlook, (0.0, 1.01))
    whole = {f: f != "developer" or any(p.developer == v for p in projects) for f, v in named.items()}
    over = (lambda x: x >= q.min_mw) if q.inclusive else (lambda x: x > q.min_mw)
    below = (lambda x: x <= q.max_mw) if q.inclusive else (lambda x: x < q.max_mw)
    return [p for p in projects
            if all(_is(p, f, v, whole[f]) != (f in without) for f, v in named.items())
            and (not q.status or (p.stage or 0) == _STATUS[q.status])
            and (q.stages is None or (p.stage or 0) in q.stages)
            and all(FLAGS[f][2](p) for f in q.flags)
            and (q.year is None or (p.first_seen is not None and p.first_seen.year == q.year))
            and lo <= (p.reality_score or 0) < hi
            and (q.min_mw is None or over(p.capacity_mw or 0))
            and (q.max_mw is None or (p.capacity_mw is not None and below(p.capacity_mw)))]


def describe(q: Query, named: Dict[str, Any], without: frozenset = frozenset()) -> str:
    """What was actually counted, in words, so a misread question is visible to the reader."""
    bits = [f"{'not ' if f in without else ''}{f.replace('_', ' ')}: {' or '.join(v) if isinstance(v, list) else v}" for f, v in named.items()]
    bits += [f"status: {q.status.replace('_', ' ')}"] if q.status else []
    bits += ["stage: " + " or ".join(LAYERS[n].lower() for n in q.stages)] if q.stages is not None else []
    bits += [FLAGS[f][0] for f in q.flags]
    bits += [f"first reported in {q.year}"] if q.year else []
    bits += [f"outlook: {q.outlook.replace('_', ' ')}"] if q.outlook else []
    bits += [f"{'at least' if q.inclusive else 'over'} {q.min_mw:g} MW"] if q.min_mw is not None else []
    bits += [f"{'at most' if q.inclusive else 'under'} {q.max_mw:g} MW"] if q.max_mw is not None else []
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


def _profile(label: str, ps: List[PhProject]) -> str:
    stage = Counter(p.stage or 0 for p in ps)
    mw, real = sum(p.capacity_mw or 0 for p in ps), sum((p.capacity_mw or 0) * (p.reality_score or 0) for p in ps)
    return f"{label}: {len(ps)} projects, {mw:,.0f} MW announced, {real:,.0f} MW reality-weighted, {stage[5]} live, {stage[4]} under construction"


def compute(q: Query, named: Dict[str, Any], projects: List[PhProject], without: frozenset = frozenset()) -> tuple[str, List[PhProject]]:
    """The answer text and the projects it cites, for every intent that needs no writing."""
    hits, scope = select(q, named, projects, without), describe(q, named, without)
    if not hits:
        return f"No project in the tracker matches ({scope}).", []
    by_mw = sorted(hits, key=lambda p: -(p.capacity_mw or 0))
    both = next(((f, v) for f, v in named.items() if isinstance(v, list) and f not in without), None)
    if both and q.intent != "list":
        return f"{len(hits)} projects ({scope}):\n" + "\n".join("• " + _profile(v, [p for p in hits if getattr(p, both[0]) == v]) for v in both[1]), []
    if q.intent == "summary":
        return _profile(scope[0].upper() + scope[1:], hits) + ". The largest:\n" + "\n".join(f"• {_line(i, p)}" for i, p in enumerate(by_mw[:3], 1)), by_mw[:3]
    if q.intent == "risks":
        why = Counter(re.sub(r" \(would lift.*", "", p.weakest_assumption) for p in hits if p.weakest_assumption and (p.stage or 0) < 5)
        return f"The most common weak point of the projects that are not live ({scope}):\n" + "\n".join(f"• {k}: {n} projects" for k, n in why.most_common(3)), []
    if q.intent == "distinct":
        names = {getattr(p, q.rank_what) for p in hits} - {None}
        return f"{len(names)} different {q.rank_what[:-1] + 'ies' if q.rank_what.endswith('y') else q.rank_what + 's'} ({scope}).", []
    if q.intent == "average":
        known = [p.capacity_mw for p in hits if p.capacity_mw]
        return (f"{sum(known) / len(known):,.1f} MW on average ({scope}), over the {len(known)} projects that state a capacity." if known else f"No capacity is stated ({scope})."), []
    if q.intent == "share":
        base = Query(intent="count")
        all_of = select(base, named, projects, without)
        a, b = len(hits), len(all_of)
        ma, mb = sum(p.capacity_mw or 0 for p in hits), sum(p.capacity_mw or 0 for p in all_of)
        return f"{100 * a / b:.1f}% of projects ({a} of {b}) and {100 * ma / mb if mb else 0:.1f}% of announced MW ({scope}; compared with {describe(base, named, without)}).", []
    if q.intent == "smallest":
        small = [p for p in reversed(by_mw) if p.capacity_mw][:1]
        return (f"The smallest with a stated capacity ({scope}): " + _line(1, small[0]) + "." if small else f"No capacity is stated ({scope})."), small
    if q.intent == "build_rate":
        by: Dict[str, List[int]] = defaultdict(list)
        for p in hits:
            by[p.developer or ""].append(p.stage or 0)
        rate = sorted(((sum(x >= 4 for x in v) / len(v), len(v), k) for k, v in by.items() if k and len(v) >= 5), reverse=True)[:q.top or 5]
        return f"Share of each developer's projects that are live or under construction, for developers with 5 or more ({scope}): " + "; ".join(
            f"{i}. {k} ({r:.0%} of {n})" for i, (r, n, k) in enumerate(rate, 1)) + ".", []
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
        order = sorted(n, key=lambda k: (-(mw[k] if q.rank_by == "mw" else n[k]), k))[:q.top or 5]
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
    shown = min(q.top or SHOWN, SHOWN)
    top = sorted(hits, key=order_by)[:shown]
    return f"{len(hits)} project{'s' if len(hits) != 1 else ''} ({scope}), {how}:\n" + "\n".join(f"• {_line(i, p)}" for i, p in enumerate(top, 1)) + (
        f"\n…and {len(hits) - shown} more." if len(hits) > shown else ""), top


def retrieve(question: str, projects: List[PhProject], named: Dict[str, str], k: int = 6) -> List[PhProject]:
    """Projects an explanation is about: keyword overlap on the name and place, within the named place/developer."""
    terms = _terms(question)
    pool = select(Query(intent="list"), named, projects) or projects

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


COVERS = "It covers data-centre projects in India, Malaysia, Singapore and Indonesia: who is building them, how big they are, how far along, and how likely they are to be built."
TRY = 'Try "How many projects are live in Johor?" or "Biggest projects in Mumbai".'
# Questions about the tracker itself. Fixed text: the site explains these things, so Ask must too. First match wins.
_ABOUT = [
    (r"^\W*(hi+|hey+|hello|yo+|namaste|hola|sup|good (morning|afternoon|evening))\b\W*(there|bro)?\W*$", f"Hello! I answer questions about the projects in this tracker. {TRY}"),
    (r"^\W*((ok|okay|thanks?|thank you|thx|bye|cool|nice|great)\W*)+(bro)?\W*$", f"You're welcome. {TRY}"),
    (r"\bwho are you\b|\bare you (an? )?(ai|bot|human)\b|^is it ai\b", "I am the question box of Phantom Hunter. A small AI model sorts your question; the counts, totals and lists are computed from the database, not written by the AI."),
    (r"\bwho (made|built|created|owns) (this|it|the (site|tool|app|project|website))\b", "Phantom Hunter was built by Raj Modi as a student project. The code is on GitHub: rajmodi262/phantom-hunter."),
    (r"\bwhat (is|does)( this| the)? (website|site|tool|app|tracker|phantom hunter|it)( do| about)?\b|^what is this\b|what does this (tool|site|app|website)? ?do", f"Phantom Hunter reads news about data-centre projects and scores how likely each one is to be built, with the quotes that prove it. {COVERS}"),
    (r"\bwhat (is|are) (a )?data ?cent(er|re)s?\b", "A data centre is a building full of computers that run websites, apps and AI. It needs a lot of electricity and cooling, so its size is given in megawatts (MW)."),
    (r"\bphantom\b.*\bmean|\bwhat (is|are) (a )?phantoms?\b", "A phantom is a project that was announced but shows little sign of being built: here, a reality score below 45%."),
    (r"\bwhat (is|are|does) (an? )?(mw|megawatts?|gw|gigawatts?)\b", "MW is megawatt, a measure of electric power. Data centres are sized by the power they can use. 1 GW is 1,000 MW; a 100 MW site is large."),
    (r"\bwhat (is|are) (an? )?(ppa|power purchase agreement)s?\b", "A PPA is a power purchase agreement: a contract to buy electricity for years. A signed one is strong evidence that a project is serious."),
    (r"\bwhat (is|are) tnb\b|\bwho is tnb\b", "TNB is Tenaga Nasional Berhad, Malaysia's main electricity company. A supply agreement with TNB is strong evidence for a Malaysian project."),
    (r"\b(how|explain).*\b(score|scored|scoring|rated|calculated)\b.*(work|calculated|computed|made|done)?|\bwhat does the (reality )?score\b|\bwhat is (the |a )?reality score\b",
     "The reality score is the estimated chance that a project gets built. It starts from how far the project has got (announced, site, approval, power, building, live) and moves with each verified quote, the number of sources, the age of the news and warning signs. "
     "Each project page shows every step of its own score. Checking against what later happened is on the Calibration tab."),
    (r"\b(which|what) (countries|regions)\b.*\b(cover\w*|includ\w*|track\w*|have)\b|\bcoverage\b", COVERS),
    (r"\b(is|how).*\b(data|information|this|it|tracker)\b.*\b(accurate|accuracy|reliable|correct|trust\w*)\b", "Partly. Every stage needs a quote that a program found in the article, but the program can still tie a quote to the wrong project. The Calibration tab shows the measured hit rate and its limits. Open the source before you rely on a row."),
    (r"\b(cancell?ed|delayed|delays?|postponed|shelved)\b", "The tracker has no reliable list of cancelled or delayed projects. Warning signs and projects that went quiet are on the Overview under anomalies and on each project's page."),
    (r"\bwhat('s| is| has)?( been)? (changed|new|happened)\b", "The newest evidence is on the Overview under signals, and the Time machine shows the tracker as it looked on any date."),
    (r"\b(invest\w*|cheap\w*|expensive|how much (money|does it cost)|cost)\b(?! (in|by) \w+ (mw|gw))", "The tracker does not hold money figures. It records capacity in MW, stage and evidence, so I can't rank projects by cost or add up investment."),
]
# Words that carry no condition. Any other word left over was not understood, and the answer says so instead of ignoring it.
_FILLER = set("""a about across actually add added all already also am among an and announced announcing any are as at available be been being big bigger biggest bro build building builds built by can capacity
centre centres center centers city cities combined come coming company companies compare compared construction cool could count countries country covered currently data datacenter datacentre datacenters datacentres
developer developers did different do does each else entire everything exist facilities facility far find for from get give given going got gw has hai have having he here high highest how i idk in include is isn it its
just kitne know largest lead leads least list lot made many mean me megawatts gigawatts mein more most much mw my near next no not now number of on one ones only or other our out over overall per pipeline plan planned planning please pls
plant project projects projcts put quick ranked real really right run say see set show showing single site sites size smallest so some something sort state states still tell than that the their them then there these they thing things this those
to today together top total track tracked tracker up us wants was we were what whats when where which who whole will with within world would yet you your number highest lowest lower completed finished share percentage percent proportion fraction average mean
versus vs wins win better summary overview summarise summarize me likely unlikely happen happens probably developing developed run running best rate record five three ten top risk risks riskiest main common first contact call who should sell supplier vendor
tower ab ka ke ki ko se kya kitna wala me hain hospital operator operators hyperscaler hyperscalers hyperscale campus campuses parks park portfolio megawatt gigawatt mws named called under above below between least compare against stage where""".split())


def left_over(question: str, named: Dict[str, Any]) -> List[str]:
    """Words of the question that became neither a name nor a condition."""
    rest = question
    for v in named.values():
        for one in v if isinstance(v, list) else [v]:
            rest = re.sub(re.escape(one), " ", rest, flags=re.I)
    rest = rest.lower()
    for pat in [*(p for _, p in _STATUS_WORDS), *(p for _, p in _OUTLOOK_WORDS), *(p for _, p in _BUYER_WORDS), *(f[1] for f in FLAGS.values()), _BEFORE, _MW, r"\b20[12]\d\b", r"\btop \d+", r"n't\b|'s\b"]:
        rest = re.sub(pat, " ", rest)
    return [w for w in re.findall(r"[a-z]{2,}", rest) if w not in _FILLER]


_RANKED = r"\b(developers?|compan(y|ies)|countr(y|ies)|states?|cit(y|ies)|who|operators?)\b"
_WANTS = {"count": r"\b(number|count|many)\b", "total_mw": r"\b(total|combined|sum|much|altogether)\b", "ranking": _RANKED, "list": "", "explain": r"\b(why|explain|evidence|reason)\b",
          "largest": r"\b(largest|biggest|highest|top|most)\b"}          # the word that shows the LLM read the question right


def settle_intent(question: str, q: Query, named: Dict[str, Any], rest: List[str]) -> None:
    """Where the words leave no doubt, they decide the kind of question, not the 7B model."""
    ql = question.lower()
    asks = bool(named or q.status or q.stages or q.outlook or q.flags or q.year or q.min_mw is not None or q.max_mw is not None)
    distinct = re.search(r"\bhow many (?:different )?(developer|compan(?:y|ies)|countr(?:y|ies)|state|cit(?:y|ies))s?\b", ql)
    if q.intent == "ranking" and not re.search(r"\b(mw|gw|megawatts?|gigawatts?|capacity|size|big(gest)?|large(st)?)\b", ql):
        q.rank_by = "projects"
    if q.buyer:
        q.intent = "list"
    elif re.search(r"\b(evidence|proof)\b", ql) and q.intent == "outside" and not q.flags:
        q.intent = "explain"
    elif distinct:
        q.intent, q.rank_what = "distinct", re.sub(r"compan(y|ies)", "developer", distinct[1]).replace("ies", "y")
    elif re.search(r"\bbuild rate|\btrack record", ql):
        q.intent = "build_rate"
    elif re.search(r"\b(smallest|tiniest|lowest capacity)\b", ql):
        q.intent = "smallest"
    elif re.search(r"\b(average|mean)\b", ql) and not rest:
        q.intent = "average"
    elif re.search(r"\b(percent(age)?|share|proportion|fraction)\b|%", ql) and q.intent != "explain" and not rest and asks:
        q.intent = "share"
    elif re.search(r"\b(summary|summari[sz]e|overview)\b|something cool", ql) and not rest:
        q.intent = "summary"
    elif re.search(r"\b(biggest|main|common) risks?\b", ql):
        q.intent = "risks"
    elif re.search(r"\bhow (many|much) (mw|gw|megawatts|gigawatts|capacity)\b|\btotal (capacity|mw|gw|pipeline)\b", ql):
        q.intent = "total_mw"
    elif re.search(r"\b(how many|number of|count|kitne)\b", ql) and not rest and q.intent not in ("ranking", "largest"):
        q.intent = "count"
    elif re.fullmatch(r"(the )?(biggest|largest)( one| project)?", ql.strip(_EDGE)):
        q.intent = "largest"
    elif re.match(r"(is|are|will)\b(?!.*\bany\b)", ql.lstrip(_EDGE)) and q.outlook and named and not rest:
        q.intent, q.outlook = "list", None          # "is the Jamnagar one real?" wants its score, not only the real ones
    elif any(isinstance(v, list) for v in named.values()) and re.search(r"\b(vs|versus|compared?|than|wins?)\b", ql):
        q.intent = "summary"
    elif q.top and not re.search(_RANKED, ql):
        q.intent = "list"
    elif not rest and not re.search(r"\b(why|how)\b", ql) and not re.search(_WANTS.get(q.intent, "$^"), ql):
        q.intent = "list"                           # "jio", "india?", "projects over 1 GW": a name or a condition and no other wish


async def ask(question: str, history: Optional[List[str]] = None) -> Dict[str, Any]:
    """`history`: the user's earlier questions in this conversation, oldest first."""
    db = SessionLocal()
    try:
        projects = db.query(PhProject).all()
        if not projects:
            return {"answer": "The tracker has no projects yet — run a hunt first.", "sources": []}
        if not re.search(r"\w", question):
            return {"answer": f"I need a question in words. {TRY}", "sources": []}
        if re.search(r"\b(last|latest|recent\w*|when)\b.*\b(updated?|refreshed)\b", question, re.I):
            newest = max((p.last_seen for p in projects if p.last_seen), default=None)
            return {"answer": f"The newest article in the tracker is from {newest:%d %B %Y}." if newest else "No article in the tracker has a date.", "sources": []}
        if about := next((text for pat, text in _ABOUT if re.search(pat, question, re.I)), None):
            if not link(canonical(question, projects), projects) or re.search(r"\binvest|\bcost|\bcheap|\btnb\b", question, re.I):      # "how is Yotta D1 scored" is about Yotta
                return {"answer": about, "sources": []}
        layers: Dict[Any, set] = defaultdict(set)
        for pid, layer in db.query(PhEvidence.project_id, PhEvidence.layer).filter(PhEvidence.verified == True).distinct():  # noqa: E712
            layers[pid].add(layer)
        for p in projects:
            p._layers = layers[p.id]
        earlier = "".join(f"EARLIER QUESTION: {h}\n" for h in (history or [])[-3:])
        question, history = canonical(question, projects), [canonical(h, projects) for h in history or []]
        raw, meta = await structured(_PLAN, f"{earlier}QUESTION: {question}", Reading, max_tokens=300, tier="reason", agent="Ask the Tracker", temperature=0.0)
        rewritten = raw.get("standalone_question") or question
        follows = bool(history) and _terms(rewritten) != _terms(question)      # the LLM had to add something: not a new topic
        named, conds = carry_over(history[-3:] if follows else [], question, projects)
        q = Query(**{**raw, **conds})
        asked = rewritten if follows else question
        own = link(question, projects)
        rest = left_over(question, own)
        without = frozenset(f for f, v in own.items() if any(re.search(_OUTSIDE + re.escape(x), question, re.I) for x in (v if isinstance(v, list) else [v])))
        settle_intent(asked, q, named, [w for w in rest if w not in ("outside", "except", "excluding", "besides", "apart")])
        base = {"query": {**q.model_dump(), **named}, "tokens": meta["tokens"], "sources": []}
        if q.intent == "outside" and named and (q.status or q.stages or q.outlook or q.min_mw or q.max_mw or q.flags):
            q.intent = "list"          # "Malaysia above 500 MW" is a tracker question whatever the LLM called it
        if q.intent == "outside":
            return {**base, "answer": "That is not something the tracker knows. " + COVERS}
        missing = unknown_name(question, own) or (q.place if q.place and _says(q.place, question) and not any(f in named for f in ("country", "state", "city")) else None)
        if missing and q.intent != "explain":       # an explanation may be about a project's own name
            return {**base, "answer": f"The tracker has no projects for {missing}. It only covers India, Malaysia, Singapore and Indonesia."}
        if q.intent == "explain":
            ctx = _sources(db, retrieve(asked, projects, named))
            if not ctx:
                return {**base, "answer": "No project in the tracker matches that question."}
            res = await _explain(asked, ctx)
            return {**base, **res, "tokens": meta["tokens"] + res["tokens"]}
        unused = [w for w in rest if w not in ("outside", "except", "excluding", "besides", "apart")]
        if unused and not named and not any(v for k, v in conds.items() if k not in ("rank_what", "inclusive", "top")):
            # nothing to filter on and words it can't use: answering for the whole tracker would look like an answer to the question
            return {**base, "answer": f"I could not turn \"{' '.join(unused[:6])[:60]}\" into a filter, so I won't guess. Name a place, a company, a size or a stage. {TRY}"}
        answer, cited = compute(q, named, projects, without)
        if unused:
            answer += f"\n(Not used from your question: {', '.join(dict.fromkeys(unused))[:80]}.)"
        return {**base, "answer": answer, "sources": [{"id": f"S{i}", **s} for i, s in enumerate(_sources(db, cited), 1)]}
    finally:
        db.close()
