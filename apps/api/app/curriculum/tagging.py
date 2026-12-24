from __future__ import annotations

import re
import uuid

from pydantic import BaseModel, ConfigDict, Field

from app.curriculum.markdown import describe, mask_code_blocks, plain_text, split_sentences
from app.llm.client import call_llm, call_nim
from app.llm.json_utils import call_json


class ProposedConcept(BaseModel):
    """
    Not yet a real ConceptNode — no id, because nothing exists to assign one
    to until a teacher confirms it. relatedNames references other concepts
    BY NAME within the same batch (there are no ids yet to reference).
    """

    model_config = ConfigDict(extra="forbid")
    name: str
    summary: str
    relatedNames: list[str] = Field(default_factory=list)


class ConceptTaggingResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    concepts: list[ProposedConcept] = Field(min_length=1)


def _relations_are_internally_consistent(result: ConceptTaggingResult) -> list[str]:
    names = {c.name for c in result.concepts}
    errors: list[str] = []
    for c in result.concepts:
        for rel in c.relatedNames:
            if rel == c.name:
                errors.append(f"concept '{c.name}' lists itself in relatedNames")
            elif rel not in names:
                errors.append(f"concept '{c.name}' has relatedNames entry '{rel}' which is not one of the proposed concept names {sorted(names)}")
    return errors


def _prompt(source_text: str, max_concepts: int) -> list[dict]:
    system = (
        f"You break down teaching material into up to {max_concepts} distinct, testable concepts. "
        "Reply with ONLY a JSON object: "
        '{"concepts": [{"name": string, "summary": string, "relatedNames": [string, ...]}, ...]}. '
        "relatedNames lists OTHER concept names from this SAME list that are prerequisites or closely "
        "related — never a concept's own name, never a name not in this list. summary should be 1-2 "
        "sentences a student's note could open with. No prose outside the JSON, no code fences."
    )
    return [{"role": "system", "content": system}, {"role": "user", "content": source_text}]


async def generate_concepts(
    source_text: str,
    *,
    max_concepts: int = 8,
    tier: str = "main",
    max_repairs: int = 1,
) -> list[ProposedConcept]:
    async def call_llm_worker(tier: str, messages: list[dict], temperature: float | None, max_tokens: int | None) -> dict:
        return await call_llm(tier, messages, temperature, max_tokens)

    result = await call_json(
        call_llm_worker,

        tier,
        _prompt(source_text, max_concepts),
        ConceptTaggingResult,
        max_repairs=max_repairs,
        extra_check=_relations_are_internally_consistent,
    )
    return result.concepts


def resolve_concept_ids(proposals: list[ProposedConcept]) -> list[dict]:
    """
    Pure, no LLM: the "teacher confirmation" step calls this with whatever
    subset/edits of the proposals the teacher approved. Assigns real ids and
    resolves relatedNames -> relatedConceptIds, producing real ConceptNode-
    shaped dicts (matching contracts/schemas/concept-node.schema.json).
    A relatedNames entry pointing at a concept the teacher DIDN'T keep is
    silently dropped, not an error — the teacher trimming the list is expected.
    """
    id_by_name = {p.name: f"concept-{uuid.uuid4().hex[:8]}" for p in proposals}
    nodes = []
    for p in proposals:
        nodes.append(
            {
                "id": id_by_name[p.name],
                "name": p.name,
                "summary": p.summary,
                "relatedConceptIds": [id_by_name[n] for n in p.relatedNames if n in id_by_name],
            }
        )
    return nodes


# Headings and sentence openings that do not name a concept
_NOT_A_CONCEPT = {
    "overview", "introduction", "summary", "conclusion", "notes", "lecture notes", "table of contents", "references",
    "note", "example", "examples", "exercise", "exercises", "definition", "homework",
    "this", "that", "these", "those", "there", "here", "what", "which", "who", "each", "one", "another", "such",
}
_NUMBERING = re.compile(r"(?:\d+[.)]|\d+(?:\.\d+)+[.)]?)\s+")  # "1. " or "2.1 ", but not "3NF" or "2's complement"
_DEFINITION = re.compile(
    r"(?:(?:an?|the)\s+)?(?P<name>[^\W\d_][\w-]*(?: [\w-]+){0,3}?) (?:is an?|refers to|represents) ", re.IGNORECASE
)


def singular(name: str) -> str:
    """"Stacks" becomes "Stack", but "Class" and "OS" stay as they are."""
    return re.sub(r"(?<=\w{2}[^\Ws])s$", "", name)


def _capitalized(name: str) -> str:
    return name[:1].upper() + name[1:]


def extract_fallback_concepts(source_text: str, title: str = "", max_concepts: int = 6) -> list[ProposedConcept]:
    """
    Deterministic rule-based extractor when LLM is unavailable or fails.
    Extracts distinct concept topics from title, markdown headings, bold terms,
    and bullet points. A summary is empty when the notes do not describe the concept.
    """
    candidates: list[tuple[str, str]] = []
    seen_names = set()

    def add_candidate(raw_name: str, summary: str = ""):
        name = re.sub(r"^[#*\-\s]+", "", plain_text(raw_name))
        name = _NUMBERING.sub("", name, count=1) if _NUMBERING.match(name) else name
        name = re.sub(r"(?:\s+#+|[:_\s])+$", "", name)
        # Two characters are enough for "C#", "AI" or a Chinese term
        if not 2 <= len(name) <= 60 or re.sub(r"^\d+\s+", "", name).lower() in _NOT_A_CONCEPT:
            return
        key = singular(name.lower())  # "Stack" and "Stacks" are one concept
        if key in seen_names:
            return
        seen_names.add(key)
        if len(summary) > 200:
            summary = summary[:197] + "..."
        candidates.append((name, summary))

    text = mask_code_blocks(source_text)

    # 1. Headings (e.g. ## Binary Trees), described by the text below them
    headings = list(re.finditer(r"^#{1,4}[ \t]+(.+)$", text, re.MULTILINE))
    for i, m in enumerate(headings):
        end = headings[i + 1].start() if i + 1 < len(headings) else len(text)
        add_candidate(m.group(1), describe(text[m.end() : end]))

    # 2. Bullet / colon definitions
    for item in re.findall(r"^[ \t]*[-*+][ \t]+(.+)$", text, re.MULTILINE):
        m = re.match(r"([^:]{2,40}):\s+(.+)", plain_text(item))
        if m:
            add_candidate(m.group(1), m.group(2).strip())

    # 3. Explicit definitions: "A Binary Search Tree is a..."
    if len(candidates) < max_concepts:
        for paragraph in re.split(r"\n\s*\n|^#.*$|^[ \t]*[-*+|>].*$", text, flags=re.MULTILINE):
            for sentence in split_sentences(paragraph):
                m = _DEFINITION.match(sentence)
                if m:
                    add_candidate(_capitalized(m.group("name")), sentence)

    # 4. If still few candidates, inspect title
    if len(candidates) < 2:
        for part in re.split(r"[:|&–—]|\s-\s|\band\b", title):
            add_candidate(_capitalized(part.strip()))

    if not candidates:
        candidates.append((title.strip() or "General Concepts", ""))

    limited = candidates[:max_concepts]
    names = [name for name, _ in limited]
    return [
        ProposedConcept(name=name, summary=summary, relatedNames=[n for n in names if n != name])
        for name, summary in limited
    ]


async def extract_concepts(
    source_text: str,
    *,
    title: str = "",
    max_concepts: int = 8,
    tier: str = "main",
) -> list[ProposedConcept]:
    """
    Extracts concepts using NIM LLM when configured, falling back smoothly
    to deterministic rule-based extraction if LLM is unavailable or fails.
    """
    combined = f"{title}\n\n{source_text}".strip()
    try:
        concepts = await generate_concepts(combined, max_concepts=max_concepts, tier=tier)
        if concepts:
            return concepts
    except Exception:
        pass
    return extract_fallback_concepts(source_text, title=title, max_concepts=max_concepts)