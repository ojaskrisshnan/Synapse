import pytest

from app.curriculum.text_match import is_correct_answer, normalize_text


@pytest.mark.parametrize(
    ("expected", "given"),
    [
        ("Breadth-first search", "breadth first search"),
        ("Dijkstra’s algorithm", "dijkstras algorithm"),
        ("Domain Name System (DNS)", "domain name system dns"),
        ("TCP/IP", "tcp ip"),
        ("a stack.", "A stack"),
        ("O(n²)", "O(n^2)"),
        ("O(n²)", "o(n2)"),
        ("O(n log n)", "o(nlogn)"),
        ("2ⁿ", "2^n"),
        ("2×3", "2 * 3"),
        ("x ≥ 5", "x>=5"),
        ("-5", "−5"),
        ("1,024", "1024"),
        ("½", "1/2"),
        ("प्रकाश-संश्लेषण", "प्रकाश संश्लेषण"),
        ("Café", "CAFÉ"),
    ],
)
def test_typed_answer_may_differ_in_case_spacing_and_punctuation(expected, given):
    assert is_correct_answer({"answer": expected}, given)


@pytest.mark.parametrize(
    ("expected", "given"),
    [
        ("O(n²)", "O(n)"),
        ("O(2^n)", "O(2n)"),
        ("10^2", "102"),
        ("2⁸", "28"),
        ("10⁻³", "10^3"),
        ("2(n+1)", "2n+1"),
        ("n!", "n"),
        ("A'B + AB'", "AB + AB"),
        ("-5", "5"),
        ("1.5", "15"),
        ("3:1", "31"),
        ("x-y", "xy"),
        ("C++", "C"),
        ("C#", "C"),
        ("प्रकाश संश्लेषण", "कोशिका श्वसन"),
        ("प्रकाश संश्लेषण", ""),
        ("प्रकाश संश्लेषण", "?"),
        ("%", "?"),
        ("", ""),
    ],
)
def test_typed_answer_with_another_meaning_is_wrong(expected, given):
    assert not is_correct_answer({"answer": expected}, given)


def test_chosen_option_must_match_exactly():
    question = {"options": ["Aa", "aa", "AA", "A a"], "answer": "Aa"}
    assert [o for o in question["options"] if is_correct_answer(question, o)] == ["Aa"]
    assert is_correct_answer({"options": ["Queue", "Stack"], "answer": "queue"}, "Queue")  # not among the options


def test_normalize_text_keeps_options_with_different_meanings_apart():
    for options in (["O(1)", "O(n)", "O(n²)", "O(2^n)", "O(2n)"], ["C", "C++", "C#"], ["5", "-5"], ["हाँ", "नहीं"]):
        assert len({normalize_text(o) for o in options}) == len(options)
