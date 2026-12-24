"""Reading notes and writing questions without an AI provider, for any subject and script."""

import asyncio

import pytest

from app.curriculum import mcq_generation as mcq
from app.curriculum.concept_service import normalize_concept_name
from app.curriculum.mcq_generation import PlannedSlot, QuestionFormat, check_option_quality, is_duplicate_stem
from app.curriculum.tagging import extract_fallback_concepts
from app.routers.notes import parse_markdown_into_sections

BIOLOGY = [
    ("Photosynthesis", "Photosynthesis turns light into chemical energy."),
    ("Osmosis", "Water moves across a membrane towards the saltier side."),
    ("Mitosis", "One cell divides into two identical cells."),
]


def concepts_in(note, title=""):
    return {c.name: c.summary for c in extract_fallback_concepts(note, title, max_concepts=10)}


@pytest.mark.parametrize("newline", ["\n", "\r\n"])
def test_comment_in_a_code_block_is_not_a_heading(newline):
    code = newline.join(["```python", "# create the queue", "q = deque()", "```"])
    note = newline.join(["## Queue", "First in, first out.", code, "## Stack", "Last in, first out."])

    _, _, sections = parse_markdown_into_sections(note)
    assert [s["heading"] for s in sections] == ["Queue", "Stack"]
    assert code.splitlines() == sections[0]["body"].splitlines()[1:]
    assert concepts_in(note) == {"Queue": "First in, first out.", "Stack": "Last in, first out."}


def test_sections_with_the_same_heading_get_their_own_id():
    _, _, sections = parse_markdown_into_sections("## Stack\na\n## Example\nb\n## Queue\nc\n## Example\nd")
    assert len({s["id"] for s in sections}) == 4


def test_concept_names_keep_their_digits_but_not_their_numbering():
    note = "## 1. Arrays\n## 2.1 Lists\n## 3NF\n## 2's complement\n## 0/1 Knapsack\n## **Heaps**\n## The `fetch` API ##\n## C# basics"
    assert list(concepts_in(note)) == [
        "Arrays", "Lists", "3NF", "2's complement", "0/1 Knapsack", "Heaps", "The fetch API", "C# basics",
    ]  # fmt: skip


def test_short_names_are_kept_and_plurals_merged():
    note = "## C++\n## C#\n## AI\n## 细胞\n## Database\n## Databases\n## CSS\n## X"
    assert list(concepts_in(note)) == ["C++", "C#", "AI", "细胞", "Database", "CSS"]


def test_note_summary_is_its_first_sentence():
    code = "```cpp\nint main() {}\n```"
    note = f"# Languages\n\n## C++\n{code}\n**C++** is a [compiled](https://example.test) language. It is fast."
    assert parse_markdown_into_sections(note)[1] == "C++ is a compiled language."

    long_summary = parse_markdown_into_sections("word " * 60)[1]
    assert long_summary.endswith("word…") and len(long_summary) <= 161


def test_only_real_concepts_are_extracted():
    note = (
        "## Stacks\nA stack is a list that works last in, first out. This is a common exam topic. What is a heap?\n\n"
        "- push\n- pop: removes the top item\n- **Peek:** reads the top item\n- Note: check for empty\n\n"
        "A binary search tree is a tree with ordered keys."
    )
    assert concepts_in(note) == {
        "Stacks": "A stack is a list that works last in, first out.",
        "pop": "removes the top item",
        "Peek": "reads the top item",
        "Binary search tree": "A binary search tree is a tree with ordered keys.",
    }


def test_concept_names_in_any_script_or_with_symbols_stay_distinct():
    names = ["C", "C++", "C#", "प्रकाश संश्लेषण", "कोशिका श्वसन"]
    assert len({normalize_concept_name(n) for n in names} - {""}) == len(names)
    assert normalize_concept_name("  Dijkstra's   Algorithm ") == normalize_concept_name("dijkstras algorithm")


async def test_note_in_hindi_gets_its_concepts(client, teacher_headers, ai_worker):
    room = (await client.post("/classrooms", json={"name": "Biology", "subject": "Biology"}, headers=teacher_headers)).json()
    content = "## प्रकाश संश्लेषण\nपौधे प्रकाश को ऊर्जा में बदलते हैं। यह पत्तियों में होता है।\n\n## कोशिका श्वसन\nकोशिकाएँ ग्लूकोज को ऊर्जा में बदलती हैं।"
    note = {"title": "जीव विज्ञान", "classroomId": room["id"], "content": content, "published": True}
    url = f"/notes/{(await client.post('/notes', json=note, headers=teacher_headers)).json()['id']}"
    for _ in range(100):
        if (await client.get(url, headers=teacher_headers)).json()["status"] != "PROCESSING":
            break
        await asyncio.sleep(0.05)
    concepts = (await client.get(f"/classrooms/{room['id']}/concepts", headers=teacher_headers)).json()
    assert {c["name"]: c["summary"] for c in concepts} == {
        "प्रकाश संश्लेषण": "पौधे प्रकाश को ऊर्जा में बदलते हैं।",
        "कोशिका श्वसन": "कोशिकाएँ ग्लूकोज को ऊर्जा में बदलती हैं।",
    }


def test_generated_questions_are_not_rejected_for_symbols_or_script():
    for options in (["O(1)", "O(n)", "O(n²)", "O(2^n)"], ["C", "C++", "C#", "Go"], ["हाँ", "नहीं", "शायद", "कभी नहीं"]):
        assert check_option_quality(options) == (True, "OK")
    assert not is_duplicate_stem("प्रकाश संश्लेषण कहाँ होता है?", ["माइटोसिस में कितनी कोशिकाएँ बनती हैं?"])
    assert is_duplicate_stem("प्रकाश संश्लेषण कहाँ होता है?", ["प्रकाश संश्लेषण कहाँ होता है"])
    assert mcq.validate_numerical_problem("Solve x + 5 = 0.", "-5", ["5", "-5", "10", "-10"])[0]


async def generate(monkeypatch, concepts, count):
    async def no_provider(*args, **kwargs):
        raise RuntimeError("no AI provider")

    monkeypatch.setattr(mcq, "call_nim", no_provider)
    formats = [QuestionFormat.STANDARD_MCQ, QuestionFormat.TRUE_FALSE, QuestionFormat.SCENARIO_BASED]
    slots = [
        PlannedSlot(i, name, name, summary, i // len(concepts) + 1, count, "definition", formats[i % 3])
        for i, (name, summary) in ((i, concepts[i % len(concepts)]) for i in range(count))
    ]
    return await mcq.generate_mcq_batch_bounded(slots, other_concepts=concepts)


async def test_offline_questions_are_about_the_notes(monkeypatch):
    questions = await generate(monkeypatch, BIOLOGY, 9)
    assert len({q["prompt"] for q in questions}) == 9
    summaries = {name: summary.replace(name, "___").rstrip(".") for name, summary in BIOLOGY}
    for q in questions:
        concept, summary = q["conceptId"], summaries[q["conceptId"]]
        assert q["answer"] in q["options"] and len(set(q["options"])) == len(q["options"])
        if q["format"] == QuestionFormat.TRUE_FALSE:
            assert (q["answer"] == "True") == (f"“{summary}”" in q["prompt"])
        else:
            assert q["answer"] == (concept if q["prompt"].startswith("Name the concept") else summary)
        assert not any(word in q["prompt"].lower() for word in ("network", "packet", "cidr", "routing"))


def test_descriptions_do_not_name_their_concept():
    for name, summary, expected in [
        ("Python lists", "A Python list is an ordered collection", "___ is an ordered collection"),
        ("C#", "C# is a managed language", "___ is a managed language"),
        ("Go", "Go has goroutines, and algorithms are fast", "___ has goroutines, and algorithms are fast"),
        ("कोशिका", "कोशिका जीवन की मूल इकाई है", "___ जीवन की मूल इकाई है"),
        ("细胞", "细胞是生命的基本单位", "___是生命的基本单位"),
    ]:
        assert mcq._without_name(summary, name) == expected


async def test_offline_generation_asks_nothing_about_undescribed_concepts(monkeypatch):
    assert await generate(monkeypatch, [("Osmosis", ""), ("Mitosis", "Key topic on Mitosis.")], 4) == []


def test_networking_questions_are_for_networking_concepts():
    assert mcq.is_networking_concept("IPv4 Subnetting")
    assert mcq.is_networking_concept("Computer Networks", "OSI model, routing protocols and reliability.")
    assert not mcq.is_networking_concept("Blood vessels", "The body's routing system for oxygen.")
    assert not mcq.is_networking_concept("Neural Networks", "Layers of weighted sums.")
