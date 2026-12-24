"""
Comparing answers, options and question stems as text.

The web app's demo mode grades with a copy of these rules: synapsefrontendlovable/src/lib/grading.ts
"""

import re
import unicodedata
from typing import Any

_SAME_SYMBOL = str.maketrans(
    {**dict.fromkeys("‐‑‒–—−", "-"), **dict.fromkeys("‘’′", "'"), "×": "*", "÷": "/", "⁄": "/", "≤": "<=", "≥": ">="}
)
_SUPERSCRIPT = re.compile(r"[⁰¹²³⁴-⁹⁺⁻ⁿⁱ]+")
_LETTER = r"[^\s\d!-/:-@\[-`{-~]"  # of any script: not a space, a digit or an ASCII symbol

# Punctuation that only joins or ends words, so leaving it out does not change the answer
_PROSE = re.compile(
    rf"(?<={_LETTER}{{2}})[-/](?={_LETTER})|(?<={_LETTER})[-/](?={_LETTER}{{2}})"  # breadth-first, but not x-y
    r"|\.(?!\d)|:(?!\d)|(?<!\d):"  # but not 1.5 or 3:1
    rf"|'(?=(?:s|t|re|ll|ve|d|m)(?!{_LETTER}))|(?<=s)'(?!{_LETTER})"  # Dijkstra's, but not A'B
    rf"|(?<={_LETTER})\^(?=\d)"  # n^2 is often typed n2, but 2^n is not 2n
)
_PLAIN_BRACKETS = re.compile(r"\(([^()+*/^=<>|!&'-]*)\)")  # (DNS), but not 2(n+1)
_MEANINGFUL = frozenset("-*/#&!.:^'()")


def _is_kept(ch: str) -> bool:
    category = unicodedata.category(ch)
    return ch in _MEANINGFUL or category[0] in "LMN" or category == "Sm"  # letters, marks, numbers, maths


def normalize_text(text: str) -> str:
    """
    Key for comparing two texts. Ignores case, spacing and punctuation, but keeps the letters of
    every script and the symbols that change a meaning: O(2^n) and O(2n), C and C++, 5 and -5.
    """
    text = _SUPERSCRIPT.sub(lambda m: "^" + m.group(), text)
    text = unicodedata.normalize("NFKC", text).translate(_SAME_SYMBOL).casefold()
    text = _PLAIN_BRACKETS.sub(r"\1", _PROSE.sub("", text))
    return "".join(ch for ch in text if _is_kept(ch))


def is_correct_answer(question: dict[str, Any], given: str) -> bool:
    """A chosen option must match exactly. A typed answer may differ in case, spacing and punctuation."""
    expected = str(question.get("answer") or "").strip()
    given = str(given or "").strip()
    if not expected or not given:
        return False
    if given == expected:
        return True
    if expected in (str(option).strip() for option in question.get("options") or []):
        return False
    key = normalize_text(expected)
    return bool(key) and normalize_text(given) == key
