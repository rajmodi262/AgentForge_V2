"""Resolver: many mentions → one project ("same project, different names").

1. Normalise: developer → canonical name (alias table); place → canonical city
   (offline gazetteer); facility codes like "JHB2", "KUL1", "MUM2" are pulled
   out of names — they are the strongest identity signal news gives us.
2. Block by (developer, country) so we only ever compare plausible pairs.
3. Inside a block, two mentions are the same project when:
     • they share a facility code, OR
     • names are similar (token-set ratio ≥ 80) AND cities don't conflict AND
       capacities don't conflict (within ±35%, or one is unknown).
   Greedy single-link clustering over mentions sorted by date.
4. Mentions with no developer and no facility code are not resolved — they're
   too ambiguous to merge safely (kept, but not turned into projects).

Canonical values: capacity = most recent verified value with the most specific
basis (IT > facility > campus > unknown); other values are kept for the
Anomaly Watch, which flags conflicts instead of silently averaging them.
"""

from __future__ import annotations

import re
from collections import Counter
from functools import lru_cache
from typing import Any, Dict, List, Optional

from rapidfuzz import fuzz

from app.phantom.extract import KNOWN_DEVELOPERS
from app.phantom.geo import field_place, resolve_place

_CODE = re.compile(r"\b([A-Z]{2,4}[\s-]?\d{1,2}[A-Z]?)\b")
_BASIS_RANK = {"IT": 0, "facility": 1, "campus": 2, "unknown": 3, None: 3}
_STOP = {"data", "centre", "center", "centres", "centers", "campus", "the", "a", "new", "hyperscale", "facility", "project", "dc", "phase"}


# Utilities / IPPs that sign data-centre power deals. Used to name the power partner from a
# *verified* POWER quote when the LLM left the field empty (common for headline-only evidence).
UTILITIES = {
    "TNB": r"\btnb\b|tenaga nasional", "YTL Power": r"ytl power", "Gentari": r"gentari", "Solarvest": r"solarvest",
    "Sarawak Energy": r"sarawak energy", "Tata Power": r"tata power", "NTPC": r"\bntpc\b", "Adani Green": r"adani green",
    "ReNew": r"\brenew\b(?! data)", "JSW Energy": r"jsw energy", "Torrent Power": r"torrent power", "CleanMax": r"clean ?max",
    "AMPIN": r"\bampin\b", "Sembcorp": r"sembcorp", "Avaada": r"avaada", "Hindustan Power": r"hindustan power",
    "Juniper Green": r"juniper green", "MSEDCL": r"\bmsedcl\b|mahadiscom", "TANGEDCO": r"tangedco|tneb",
    "BESCOM": r"\bbescom\b", "Power Grid": r"power ?grid corporation|\bpgcil\b",
}


def power_partner_from_evidence(power_events) -> Optional[str]:
    for e in power_events:
        q = (e.get("quote") or "").lower()
        for name, pat in UTILITIES.items():
            if re.search(pat, q):
                return name
    return None


# The joint venture builds the site; news files it under a parent, a partner or even the news site's own name
JV_BRANDS = {"digital connexion": "Digital Connexion", "digitalconnexion": "Digital Connexion", "hypervault": "TCS HyperVault"}
# the same site is reported under either name: one project when the place and the stated size agree
# (the Vizag hub is Google's, with AdaniConneX and Nxtra as its named partners)
JV_PAIRS = {("Digital Connexion", "Reliance Jio"), ("Google", "AdaniConneX"), ("Google", "Nxtra"), ("Nxtra", "Airtel"),
            ("Racks Central", "ESR"), ("ESR", "Racks Central")}   # (filed under, also reported as)


def jv_brand(text: Optional[str]) -> Optional[str]:
    return next((dev for brand, dev in JV_BRANDS.items() if brand in (text or "").lower()), None)


@lru_cache(maxsize=4096)     # the merge review compares every pair of projects
def canonical_developer(name: Optional[str]) -> Optional[str]:
    if not name or PLACEHOLDER.fullmatch(name.strip()):
        return None
    if jv_brand(name):
        return jv_brand(name)
    low = name.lower()
    squashed = re.sub(r"[^a-z0-9]", "", low)  # "STTGDC" ↔ "STT GDC", "Adani-ConneX" ↔ "AdaniConneX"
    for canon, aliases in KNOWN_DEVELOPERS.items():
        if any(re.search(rf"\b{re.escape(a)}\b", low) for a in aliases):
            return canon
        if any(len(a) > 4 and re.sub(r"[^a-z0-9]", "", a) in squashed for a in aliases):
            return canon
    return re.sub(r"\s+(sdn bhd|bhd|pvt\.? ltd\.?|ltd\.?|limited|inc\.?|llc)$", "", name.strip(), flags=re.I)


@lru_cache(maxsize=4096)
def facility_code(name: Optional[str]) -> Optional[str]:
    m = _CODE.search(name or "")
    return re.sub(r"[\s-]", "", m.group(1)).upper() if m else None


_GENERIC = _STOP | {"ai", "ready", "mw", "gw", "megawatt", "high", "performance", "computing", "hpc", "cloud", "green", "edge",
                    "tier", "iii", "iv", "first", "second", "third", "largest", "new", "india", "malaysia", "johor",
                    "performance", "computing", "artificial", "intelligence", "hyperscale", "colocation", "sovereign",
                    "national", "integrated", "digital", "infrastructure", "park", "parks", "zone", "city", "tech", "technology",
                    "corp", "corporation", "sustainable", "large", "scale", "biggest", "flagship", "mega", "cluster",
                    "facilities", "dc", "s", "its", "india's", "renewable", "powered", "upcoming", "proposed", "planned",
                    # filler the full-article extractor writes into names ("1 gigawatt AI-native hub in Vizag")
                    "in", "at", "near", "based", "backed", "native", "enabled", "focused", "gigawatt", "gigawatts", "giga",
                    "megawatts", "industries", "limited", "ltd", "group", "plans", "platform", "developers", "hub", "and",
                    "vizag", "vishakhapatnam"}

# Joint ventures that news names by a parent: (parent, country) → the JV that builds there
JV = {("Digital Realty", "India"): "Digital Connexion"}


def distinctive(name: Optional[str]) -> bool:
    """A brand-like token ("Vyoma.AI", "NxtGen") that can anchor a project without a known developer."""
    for tok in re.findall(r"[A-Za-z][A-Za-z0-9.&-]{3,}", name or ""):
        parts = [p for p in re.split(r"[-.]", tok.lower()) if p]
        if tok[0].isupper() and parts and not all(p in _GENERIC or p.isdigit() for p in parts):
            return True
    return False


def name_core(name: Optional[str], developer: Optional[str]) -> str:
    """Identity words only: no developer, no capacity ("52 MW"), no adjectives ("AI-ready")."""
    if PLACEHOLDER.fullmatch((name or "").strip()):
        return ""
    words = re.findall(r"[a-z0-9]+", (name or "").lower())
    dev = set(re.findall(r"[a-z0-9]+", (developer or "").lower()))
    return " ".join(w for w in words if w not in _GENERIC and w not in dev and not w.isdigit()
                    and not re.fullmatch(r"\d+(?:mw|gw|kw|mws|gws)", w) and w not in {"null", "none", "specified", "not", "unknown"})


# The model sometimes writes these instead of a name
PLACEHOLDER = re.compile(r"(?i)(null|none|n/?a|unknown|not specified|unnamed|tbd|-+|(?:local|.*-headquartered) construction .*|uttar pradesh|maharashtra)")


def _cap_compatible(a: Optional[float], b: Optional[float]) -> bool:
    if not a or not b:
        return True
    lo, hi = sorted((a, b))
    return hi / lo <= 1.35


def _strip_place(core: str, place: Optional[str]) -> str:
    """A place is where a project is, not what it is: "Jamnagar" in a name must not keep two mentions apart."""
    pw = set(re.findall(r"[a-z0-9]+", (place or "").lower()))
    return " ".join(w for w in core.split() if w not in pw)


# operators number sites by city / airport code: the code settles the country when the text is ambiguous
CODE_COUNTRY = {"JH": "Malaysia", "JHB": "Malaysia", "KUL": "Malaysia", "MY": "Malaysia", "CJ": "Malaysia", "KL": "Malaysia",
                "SG": "Singapore", "SIN": "Singapore", "JC": "Indonesia", "JK": "Indonesia", "JKT": "Indonesia", "CGK": "Indonesia",
                "MUM": "India", "BOM": "India", "MAA": "India", "CHN": "India", "HYD": "India", "DEL": "India", "BLR": "India",
                "NOI": "India", "PNQ": "India", "NCR": "India"}


def code_country(code: Optional[str]) -> Optional[str]:
    m = re.match(r"[A-Z]+", code or "")
    return CODE_COUNTRY.get(m.group(0)) if m else None


FOREIGN_CODES = {"LHR", "LON", "LD", "FRA", "FR", "PAR", "AMS", "DUB", "MAD", "MIL", "TY", "TYO", "NRT", "OSA", "SEL", "ICN", "HK", "HKG",
                 "SYD", "MEL", "BKK", "MNL", "IAD", "DFW", "PHX", "SJC", "ORD", "ATL", "NYC"}


def _place_fits(a: str, b: str) -> bool:
    """Same place, or one is only a state and the other a city inside it ("Andhra Pradesh" ↔ Visakhapatnam)."""
    if a == b:
        return True
    from app.phantom.geo import PLACES, STATES
    return (a in STATES or b in STATES) and a in PLACES and b in PLACES and PLACES[a][0] == PLACES[b][0]


def _twins(clusters: List[Dict[str, Any]]) -> Dict[Any, str]:
    """Pairs to merge, in the form of a person's decision: {(mention id, mention id): "merge"}."""
    from app.phantom.merge import MERGE, pair_key
    near = lambda a, b: bool(a["places"] & b["places"]) or any(_place_fits(x, y) or _same_area(x, y) for x in a["places"] for y in b["places"])  # noqa: E731
    return {pair_key(str(a["members"][0]["id"]), str(b["members"][0]["id"])): MERGE for a in clusters for b in clusters
            if a is not b and near(a, b)
            and ((a["dev"], b["dev"]) in JV_PAIRS
                 # one developer, one area, one size: two rows only because one article named the building ("KUL2") and
                 # another did not ("Vantage, Cyberjaya, 256 MW"). Two different building codes are never merged.
                 or (a["dev"] and a["dev"] == b["dev"] and a["country"] == b["country"] and not (a["codes"] and b["codes"])
                     and not set().union(*map(_ordinals, a["cores"])) ^ set().union(*map(_ordinals, b["cores"]))))
            and any(x and y and max(x, y) / min(x, y) <= 1.02 for x in a["caps"] for y in b["caps"])}


def _same_area(a: str, b: str) -> bool:
    from app.phantom.geo import PLACES
    return a in PLACES and b in PLACES and _area(a) == _area(b)


def _ordinals(core: str) -> set:
    from app.phantom.merge import _ordinals as ordinals
    return ordinals(core)


def _same(m: Dict[str, Any], c: Dict[str, Any]) -> bool:
    if m["code"] and m["code"] in c["codes"]:
        return True
    if m["code"] and c["codes"] and m["code"] not in c["codes"]:
        return False  # two different facility codes are two different buildings
    here = bool(m["place"]) and any(_place_fits(m["place"], x) for x in c["places"])
    if m["place"] and c["places"] and not here:
        # "Iskandar Puteri" and "Johor", "Mumbai" and "Navi Mumbai": one campus only if the stated size is the same too
        return (bool(m["cap"]) and any(x and max(m["cap"], x) / min(m["cap"], x) <= 1.02 for x in c["caps"])
                and any(_same_area(m["place"], x) for x in c["places"])
                and not (_ordinals(m["core"]) and c["cores"] and not any(_ordinals(m["core"]) & _ordinals(x) for x in c["cores"])))
    if not any(_cap_compatible(m["cap"], x) for x in c["caps"] or [None]):
        return False
    if here and m["cap"] and any(x and _cap_compatible(m["cap"], x) for x in c["caps"]):
        return True  # same developer, same place, same stated size: one campus however the article named it
    if not m["core"] or not c["cores"]:
        if here:
            return True  # e.g. "AirTrunk Johor" twice
        # no name and no conflicting place: same developer + same stated capacity (±10%) is the same campus
        return bool(m["cap"]) and any(x and max(m["cap"], x) / min(m["cap"], x) <= 1.10 for x in c["caps"])
    return max(fuzz.token_set_ratio(m["core"], x) for x in c["cores"]) >= 80


def resolve(mentions: List[Dict[str, Any]], decisions: Optional[Dict[Any, str]] = None) -> List[Dict[str, Any]]:
    """mentions: [{"id", "data", "published", "article_id", "text_kind"}] → clusters with canonical fields.
    `decisions`: human merge decisions ({(anchor_a, anchor_b): "merge" | "distinct"}, see merge.py)."""
    from app.phantom.extract import MANY_SITES, NON_FACILITY
    prepared = []
    for row in mentions:
        d = row["data"]
        if NON_FACILITY.search(d.get("project_name") or "") or MANY_SITES.search(d.get("project_name") or ""):
            continue  # a deal / supply contract / multi-site programme, not a facility
        from app.phantom.geo import _OTHER
        if _OTHER.search(d.get("project_name") or ""):
            continue  # the name itself places it outside India / Malaysia ("DayOne Nurmijärvi")
        dev = jv_brand(d.get("project_name")) or canonical_developer(d.get("developer"))
        dev = JV.get((dev, d.get("country")), dev)
        code = facility_code(d.get("project_name"))
        if not dev and not code and not distinctive(d.get("project_name")):
            continue  # "52 MW AI-ready data centre" alone is too ambiguous to merge safely
        prepared.append({
            **row, "dev": dev, "code": code, "country": d.get("country"),
            "place": d["_place"] if "_place" in d else  # precomputed in seed snapshots (no article context there)
                     (resolve_place(d.get("city"), d.get("state"), d.get("project_name"), d.get("details_quote"), *(d.get("context") or []))
                      or field_place(d.get("city"), d.get("state"))),
            "cap": d.get("capacity_mw"), "core": name_core(d.get("project_name"), dev),
        })
        prepared[-1]["core"] = _strip_place(prepared[-1]["core"], prepared[-1]["place"])
    prepared.sort(key=lambda r: (r["published"] is None, r["published"] or 0))

    # a facility code is unique enough to identify the developer when one mention lacks it
    code_dev = {}
    for m in prepared:
        if m["code"] and m["dev"]:
            code_dev.setdefault(m["code"], m["dev"])
    for m in prepared:
        if not m["dev"] and m["code"] in code_dev:
            m["dev"] = code_dev[m["code"]]
            m["core"] = _strip_place(name_core(m["data"].get("project_name"), m["dev"]), m["place"])

    for m in prepared:   # "…its data centre in Cikarang (JKT-1)": the project's own sentences number the site the name left out
        if not m["code"] and m["place"] and m["cap"]:
            said = {re.sub(r"[\s-]", "", x).upper() for e in m["data"].get("events") or [] for x in _CODE.findall(e.get("quote") or "")
                    if m["place"] in _places_in(e["quote"])}
            if len(said) == 1 and code_dev.get(next(iter(said))) == m["dev"] and code_country(next(iter(said))):
                m["code"] = said.pop()

    clusters: List[Dict[str, Any]] = []
    for m in prepared:
        block = [c for c in clusters if c["dev"] == m["dev"] and (c["country"] == m["country"] or not c["country"] or not m["country"])]
        target = next((c for c in block if _same(m, c)), None)
        if target is None:
            target = {"dev": m["dev"], "country": m["country"], "codes": set(), "places": set(), "caps": [], "cores": [], "members": []}
            clusters.append(target)
        target["members"].append(m)
        if m["code"]:
            target["codes"].add(m["code"])
        if m["place"]:
            target["places"].add(m["place"])
        if m["cap"]:
            target["caps"].append(m["cap"])
        if m["core"]:
            target["cores"].append(m["core"])
    # A project needs something that tells it apart from the developer's other sites: a place, a size or a
    # facility code. "AdaniConneX data centre" with none of these is talk about the developer, not a project.
    # A project with NO place and no code is only kept when (a) it has a size and a name of its own — "Nxtra, 1 GW" is a
    # company target — and (b) its country comes from the mention's own words. A country borrowed from the article as a
    # whole is how "related stories" about Tokyo or Texas ended up filed under India.
    def keep(c: Dict[str, Any]) -> bool:
        # operators number sites by airport / city code: LHR2 is London, TY1 Tokyo, SEL5 Seoul. A foreign code wins over a
        # place borrowed from the article ("PDG TY1" filed under Johor because the story was about PDG's Johor site).
        if c["codes"] and all(re.match(r"[A-Z]+", x).group(0) in FOREIGN_CODES for x in c["codes"]):
            return False
        if c["places"] or c["codes"]:
            return True
        return bool(c["caps"]) and any(c["cores"]) and any(m["data"].get("_country_from", "mention") == "mention" for m in c["members"])
    kept = [c for c in clusters if keep(c)]
    decisions = {**_twins(kept), **(decisions or {})}     # a person's decision outranks the rule
    if decisions:
        from app.phantom.merge import apply_decisions
        kept = apply_decisions(kept, decisions)
        for c in kept:
            devs = {m["dev"] for m in c["members"]}
            c["dev"] = next((jv for jv, parent in JV_PAIRS if {jv, parent} <= devs), c["dev"])
    # "inaugurated its ₹400-crore cloud-ready data centre" belongs to the project of that name, not to the other one in the article
    in_article: Dict[Any, set] = {}
    for m in prepared:
        in_article.setdefault(m["article_id"], set()).add((m["data"].get("project_name") or "").lower())
    for m in prepared:
        mine = (m["data"].get("project_name") or "").lower()
        rivals = [n for n in in_article[m["article_id"]] if len(n) >= 18 and len(n.split()) >= 3 and n not in mine and mine not in n]
        m["data"] = {**m["data"], "events": [e for e in m["data"].get("events") or [] if e.get("layer") == "ANNOUNCED" or mine in (q := (e.get("quote") or "").lower())
                                             or not any(n in q for n in rivals)]}
    owned: Dict[Optional[str], set] = {}
    for c in kept:
        owned.setdefault(c["dev"], set()).update(c["codes"])
    return [canonicalise(c, frozenset(owned[c["dev"]] - c["codes"])) for c in kept]


# ── Subject check: is this quote about *this* project? ──
# Full articles name several projects, and the verifier only proves a quote exists and fits its
# layer. A sample of BUILDING/LIVE evidence after the Firecrawl re-read showed ~half credited to
# the wrong project: another facility code ("MY07 under construction" on MY03), another state
# (a Cyberjaya launch on a Navi Mumbai campus), company-wide lines ("opened 13 new data centers"),
# and page boilerplate. These rules drop such quotes; they never add evidence.
_PORTFOLIO = re.compile(
    r"\b(?:\d+|several|multiple|many|record|other|ongoing)\s+(?:new\s+|more\s+|ongoing\s+)?"
    r"(?:data cent(?:er|re)s|campuses|facilities|projects|sites|markets|countries|continents)\b"
    r"|\bacross (?:asia|the region|its portfolio|markets)\b|\bportfolio\b|\bin asia\b|\bpan-asia\b|\bpipeline of\b|\bacross (?:india|malaysia|indonesia|the country)\b|\bthe sites\b", re.I)
# POWER means a supply is secured. Marketing ("robust substations, redundant power feeds"), a nearby line or a
# utility's name is not that: the sentence has to say signed / secured / sanctioned / approved, or name the site's own substation.
_POWER_SECURED = re.compile(
    r"\bppas?\b|power purchase|(?:electricity|power|energy|renewable|grid connection|interconnection) (?:supply |connection )?(?:agreement|contract|deal)s?\b"
    r"|\b(?:secured?|sanctioned|approved|allocated|allotted|granted|obtained|received|approvals?)\b[^.]{0,80}\b(?:power|electricity|substation|grid|mw|mva)\b"
    r"|\b(?:dedicated|on-?site|captive|own)\b[^.]{0,30}\bsubstation|\b(?:power|electricity)\b[^.]{0,40}\bis supplied by\b|\bsolar deal\b"
    r"|\bsign(?:s|ed)?\b[^.]{0,60}\b(?:power|solar|wind|electricity|energy|renewable)\b", re.I)
# "Launches a 640 MW project" starts a plan; "commissioning determines how quickly…" reports nothing
_NOT_LIVE = re.compile(r"\blaunch(?:es|ed|ing)?\s(?:[\w,.-]+\s){0,6}(?:project|plan|initiative|programme|program|construction)\b|\btesting and commissioning\b|\bcontract\b[^.]{0,120}\b(?:encompass|includ|cover)|\bdetermines?\b|\bappears live\b|\bbreaking ground\b|\bfuture capacity\b", re.I)
_META = re.compile(r"\b(?:analysts?|limitations?|methodology|this list|our list|largest first|we track|check what|source:|not necessarily|forward[- ]looking|also read|related|read more)\b", re.I)
_NOT_YET = re.compile(r"\bnot (?:yet )?(?:announced )?(?:live|operational|commissioned|open)\b|\bno construction\b|\bset to\b"
                      r"|\bdue (?:live|to|in|for)\b|\bon track\b|\blater this year\b|\bletter of intent\b|\blo[iu]\b|\bmo[uau]\b"
                      r"|\bsolar\b|\bwind\b|\bcaptive\b|\bmwp\b|\bgoal\b|\bstrategy\b|\bambition\b", re.I)
_TABLE = re.compile(r"\|.*\||·.*·|\bstated operational capacity\b|\bunder construction or development\b", re.I)  # aggregator tracker rows
_SITE_WORDS = re.compile(r"data[\s-]?cent(?:er|re)|datacent|campus|facility|facilities|building|tower|phase|\bsite\b|\bmw\b|\d\s?mw|construction|ground|\bdc\s?\d|hyperscale|colocation", re.I)


def _places_in(text: str) -> set:
    from app.phantom.geo import _ALIAS
    low = text.lower()
    return {canon for alias, canon in _ALIAS if re.search(rf"\b{re.escape(alias)}\b", low)}


def _aliases(dev: str) -> set:
    """The developer's names, and its joint-venture partners': "built through AdaniConneX" is news about Google's hub."""
    ours = {dev} | {partner for jv, partner in JV_PAIRS if jv == dev}
    return {a for canon, al in KNOWN_DEVELOPERS.items() if canon in ours for a in al} | {dev.lower()}


def _names_subject(q: str, code: Optional[str], place: Optional[str], dev: Optional[str]) -> bool:
    low = q.lower()
    return bool((code and code.lower() in re.sub(r"[\s-]", "", low)) or (place and place in _places_in(q))
                or (dev and any(re.search(rf"\b{re.escape(a)}\b", low) for a in _aliases(dev))))


def _stage_is_anothers(q: str, layer: str, dev: Optional[str]) -> bool:
    """"Coinciding with the groundbreaking for Google's hub, Reliance is reported to…": the clause with the stage word names only Google."""
    from app.phantom.verify import LAYER_WORDS
    if not dev:
        return False
    own = _aliases(dev)
    others = [a for canon, al in KNOWN_DEVELOPERS.items() if canon != dev for a in al if len(a) > 3 and a not in own]
    staged = [c for c in re.split(r"[,;]\s", q.lower()) if re.search(LAYER_WORDS[layer], c)]
    names = lambda c, al: any(re.search(rf"\b{re.escape(a)}\b", c) for a in al)  # noqa: E731
    return bool(staged) and all(names(c, others) and not names(c, own) for c in staged)


def _names_other(q: str, own: set, dev: str) -> bool:
    """Another developer is named. Three-letter names ("NTT", "STT") count only in capitals, so "ntt" inside a word never fires."""
    low = q.lower()
    for canon, al in KNOWN_DEVELOPERS.items():
        if canon == dev:
            continue
        for a in al:
            if a in own:
                continue
            if len(a) > 3 and re.search(rf"\b{re.escape(a)}\b", low):
                return True
            if len(a) == 3 and re.search(rf"\b{re.escape(a.upper())}\b", q):
                return True
    return False


def about_project(quote: Optional[str], code: Optional[str], place: Optional[str], dev: Optional[str] = None,
                  layer: Optional[str] = None, others: frozenset = frozenset(), title: Optional[str] = None) -> bool:
    """`others`: facility codes of the developer's other projects. "MY07 is under construction" says nothing about an unnumbered site."""
    from app.phantom.geo import PLACES, _OTHER
    q = quote or ""
    if _META.search(q) or _PORTFOLIO.search(q):
        return False
    if layer == "POWER" and not _POWER_SECURED.search(q):
        return False
    if layer == "SITE" and not re.search(r"\bland\b|\bacres?\b|\bacreage\b|hectare|\bsites?\b|\bplots?\b|parcel|\bpark\b|\bsq\b|square", q, re.I):
        return False  # "acquire an 8.2 per cent stake" buys shares, not a site
    if layer == "APPROVED" and re.search(r"\b(?:cannot|can't|not(?: yet)?|never) (?:be |been )?approved\b|semiconductor", q, re.I):
        return False
    if layer == "LIVE" and _NOT_LIVE.search(q):
        return False
    if layer == "OPPOSITION" and not _names_subject(q, code, place, dev):
        return False  # a protest is held against a project only when the sentence says which one
    if layer in ("LIVE", "BUILDING"):
        from app.phantom.extract import _FUTURE
        if _NOT_YET.search(q) or _FUTURE.search(q):
            return False  # "not yet live", "set to launch" prove the opposite
        if len(q.strip()) < 30 or re.search(r"\bto (?:launch|open|build|start)\b", q, re.I):
            return False  # a menu label or a fragment; "to launch" is a plan
        if not _SITE_WORDS.search(q):
            return False  # "Nifty ... opens on a mixed note": stage verb, no facility
        if _OTHER.search(re.sub(r"\b[\w. ]{2,20}-(?:based|headquartered|listed)\b", " ", q)):
            return False  # "the opening of a second London campus … and a site in Johor": the stage belongs to London
        if layer == "BUILDING" and re.search(r"\bexisting (?:data|campus|facility|site)", q, re.I):
            return False  # "broke ground on its existing campus in 2024" is not the new one
        if _stage_is_anothers(q, layer, dev):
            return False
        if _TABLE.search(q):
            return False  # a tracker table row covers many sites; the primary source should prove the stage
    if _OTHER.search(q) and not _places_in(q):
        return False  # about somewhere outside India / Malaysia (e.g. a "related stories" headline)
    if title is not None and not _names_subject(q, code, place, dev) and not _names_subject(title, code, place, dev):
        return False  # "a lawyer expects a chilling effect on operators in Asean": names nothing of this project, on a page not about it
    if dev:
        own = _aliases(dev)
        low = q.lower()
        names_own = any(re.search(rf"\b{re.escape(a)}\b", low) for a in own)
        if _names_other(q, own, dev) and not names_own:
            return False  # another developer's news ("In 2024, NTT launched…" on a Yotta page is not Yotta's)
    codes = {re.sub(r"[\s-]", "", x).upper() for x in _CODE.findall(q)}
    if code and codes and code not in codes:
        return False  # names another building
    if not code and codes and codes <= others:
        return False  # "the MY07 electricity supply agreement" belongs to MY07, not to the developer's unnumbered site
    if place in PLACES:
        from app.phantom.geo import STATES
        named = _places_in(q)
        if place in STATES:      # the project is only known to state level: any city in that state is consistent
            if named and PLACES[place][0] not in {PLACES[x][0] for x in named}:
                return False
        else:
            areas = {_area(x) for x in named}
            if areas and _area(place) not in areas:
                return False  # names somewhere else only (another state, or another Indian city)
            from app.phantom.geo import _STATE_ALIAS
            states = {PLACES[canon][0] for alias, canon in _STATE_ALIAS if alias in q.lower()}
            if states and not areas and place != "Delhi NCR" and PLACES[place][0] not in states:
                return False  # a groundbreaking in Madhya Pradesh is not Hyderabad's
    return True


_GLUED = re.compile(r"(?<=[a-z0-9])(?=(?:Colocation|Hyperscale|Campus|Datacent(?:er|re)|Expansion)\b)")

_METRO = {"Mumbai": "MMR", "Navi Mumbai": "MMR", "Delhi NCR": "NCR", "Noida": "NCR"}


def _area(place: str) -> str:
    """Malaysian sites cluster by state (Kulai ≈ Sedenak); Indian cities are far apart, so by metro."""
    from app.phantom.geo import PLACES
    state, country = PLACES[place][0], PLACES[place][1]
    return state if country == "Malaysia" else _METRO.get(place, place)


def canonicalise(c: Dict[str, Any], other_codes: frozenset = frozenset()) -> Dict[str, Any]:
    ms = c["members"]
    names = Counter(m["data"]["project_name"] for m in ms if not PLACEHOLDER.fullmatch((m["data"]["project_name"] or "").strip()))
    if not names:  # every mention had a placeholder name → describe it instead
        place = next((m["place"] for m in ms if m["place"]), None)
        cap = next((m["cap"] for m in ms if m["cap"]), None)
        names = Counter({" ".join(x for x in (place, f"{cap:g} MW" if cap else None, "campus") if x): 1})
    coded = [n for n in names if facility_code(n)]
    branded = [n for n in names if distinctive(n)]
    # prefer a facility code ("JHB2"), then a brand ("Vyoma.AI"), then the most common wording
    name = (max(coded, key=lambda n: names[n]) if coded else
            max(branded, key=lambda n: (names[n], -len(n))) if branded else names.most_common(1)[0][0])
    squash = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())  # noqa: E731
    dev_tokens = [squash(t) for t in re.findall(r"[A-Za-z0-9&]+", c["dev"] or "") if len(squash(t)) >= 3]
    if c["dev"] and squash(c["dev"]) not in squash(name) and not any(t in squash(name) for t in dev_tokens):
        name = f"{c['dev']} {name}"
    elif c["dev"] and squash(c["dev"]) in squash(name) and c["dev"].lower() not in name.lower():
        # name spells the developer differently ("STTGDC NOI2") — use the canonical spelling
        name = re.sub(r"^\S+", c["dev"], name) if squash(name.split()[0]) == squash(c["dev"]) else name
    capped = [m for m in ms if m["data"].get("capacity_mw")]
    capped.sort(key=lambda m: (_BASIS_RANK.get(m["data"].get("capacity_basis"), 3), -(m["published"].timestamp() if m["published"] else 0)))
    best_cap = capped[0]["data"] if capped else {}
    years = [(m["published"], m["data"].get("target_year")) for m in ms if m["data"].get("target_year")]
    latest_year = sorted(years, key=lambda x: (x[0] is None, x[0] or 0))[-1][1] if years else None
    pick = lambda f: next((m["data"].get(f) for m in reversed(ms) if m["data"].get(f)), None)  # noqa: E731
    from app.phantom.geo import STATES
    place = (Counter(m["place"] for m in ms if m["place"] and m["place"] not in STATES).most_common(1)   # a city beats a bare state
             or Counter(m["place"] for m in ms if m["place"]).most_common(1))
    place_name = place[0][0] if place else None
    one_code = next(iter(c["codes"]), None) if len(c["codes"]) == 1 else None
    events = [{**e, "article_id": m["article_id"], "published": m["published"]} for m in ms for e in m["data"].get("events") or []
              if about_project(e.get("quote"), m["code"] or one_code, place_name, c["dev"], e.get("layer"), other_codes, m.get("title"))]
    seen_quotes: set = set()   # the same sentence from two mentions is one piece of evidence
    events = [e for e in events if (k := (e.get("layer"), re.sub(r"\W+", "", (e.get("quote") or "").lower()))) not in seen_quotes and not seen_quotes.add(k)]
    # Power forensics: the miner's facts, through the same subject check as the evidence
    from app.phantom import power as P
    from app.phantom.score import stage_of
    facts, seen_facts = [], set()
    for m in ms:
        for f in P.project_facts(m["data"].get("power_facts") or [], c["dev"], m["code"] or one_code, place_name):
            if (f["field"], f["value"]) not in seen_facts:
                seen_facts.add((f["field"], f["value"]))
                facts.append({**f, "article_id": str(m["article_id"]), "published": m["published"].isoformat() if m["published"] else None})
    power = P.dossier(facts, stage_of(events), [e for e in events if e.get("layer") == "POWER"])
    name = _GLUED.sub(" ", name)                     # "DC3Colocation", "AI FactoryHyperscale" from listing pages
    if c["dev"] and place_name and squash(name) == squash(c["dev"]):
        name = f"{name} {place_name}"                  # "Digital Connexion" alone says nothing about which site
    return {
        "name": name[:300], "developer": c["dev"], "country": c["country"],
        "place": place[0][0] if place else None,
        "capacity_mw": best_cap.get("capacity_mw"), "capacity_basis": best_cap.get("capacity_basis") or ("unknown" if best_cap else None),
        "capacities": [{"mw": m["data"]["capacity_mw"], "basis": m["data"].get("capacity_basis"), "published": m["published"], "article_id": m["article_id"]} for m in capped],
        "target_year": latest_year, "target_years": years,
        "power_partner": pick("power_partner") or power_partner_from_evidence(e for e in events if e.get("layer") == "POWER")
                         or next((f["value"] for f in facts if f["field"] == "utility" and not f["planned"]), None),
        "power_source": pick("power_source"), "cooling": pick("cooling") or (", ".join(power["cooling"][:2]) or None),
        "power": power,
        "ai_density": any(m["data"].get("ai_density") for m in ms),
        "mention_ids": [m["id"] for m in ms], "anchor": min(str(m["id"]) for m in ms),
        "article_ids": list(dict.fromkeys(m["article_id"] for m in ms)),
        # independent publishers, not pages: two pages of one listing site are one source
        "publishers": len({(m.get("source") or str(m["article_id"])).strip().lower() for m in ms}),
        "text_kinds": [m.get("text_kind") for m in ms],
        "events": events,
        "first_seen": min((m["published"] for m in ms if m["published"]), default=None),
        "last_seen": max((m["published"] for m in ms if m["published"]), default=None),
    }
