"""Number check for text an LLM writes: every figure must appear in the sources it was given.

Citations prove which source the model points at, not that the source says it. Invented capacities, years and
percentages are the costly mistakes here and the easy ones to catch, so a sentence holding one is dropped.

shortcut: checks figures only, not wording; a claim with no number in it passes. Add an entailment model when that matters.
"""

from __future__ import annotations

import re
from typing import List, Set, Tuple

_NUM = re.compile(r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(GW|gigawatts?)?", re.I)
_CITE = re.compile(r"\[[SE]\d+\]|\b[SE]\d+\b")


def figures(text: str) -> Set[float]:
    """Numbers in the text; gigawatts as megawatts, citation ids ignored."""
    out = set()
    for n, gw in _NUM.findall(_CITE.sub(" ", text or "")):
        v = float(n.replace(",", "").rstrip(".") or 0)
        out.add(round(v * 1000 if gw else v, 2))
    return out


def ungrounded(text: str, source: str) -> Set[float]:
    """Figures in `text` that `source` never states. 0, 1 and 2 are ordinary words ("one project") and pass."""
    return {n for n in figures(text) - figures(source) if n > 2}


def drop_ungrounded(answer: str, source: str) -> Tuple[str, List[str]]:
    kept, dropped = [], []
    for s in re.split(r"(?<=[.!?])\s+(?=[A-Z\[•])", (answer or "").strip()):
        (dropped if ungrounded(s, source) else kept).append(s)
    return " ".join(kept), dropped
