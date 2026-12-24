"""Reading teachers' Markdown notes."""

import re

_CODE_BLOCK = re.compile(r"^[ \t]*(`{3,}|~{3,}).*?(?:^[ \t]*\1[`~]*[ \t\r]*$|\Z)", re.MULTILINE | re.DOTALL)
_LIST_ITEM = re.compile(r"(?:[-*+]|\d+[.)])\s+(.+)")
_NOT_PROSE = re.compile(r"[#|>]|!\[|[-*_=]{3,}$")
_SENTENCE_END = re.compile(r"(?<=[.!?।])(?<!e\.g\.)(?<!i\.e\.)\s+(?=[^a-z])")


def mask_code_blocks(text: str) -> str:
    """Blank out fenced code but keep every position, so that a `# comment` is not read as a heading."""
    return _CODE_BLOCK.sub(lambda m: re.sub(r"[^\n]", " ", m.group()), text)


def plain_text(markdown: str) -> str:
    """A line of Markdown without its link, emphasis and code markup."""
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", markdown)
    text = re.sub(r"(\*{1,3})(?=\S)(.+?)(?<=\S)\1", r"\2", text)
    return text.replace("`", "").strip()


def split_sentences(prose: str) -> list[str]:
    return [s for s in _SENTENCE_END.split(plain_text(" ".join(prose.split()))) if s]


def describe(markdown: str) -> str:
    """What a section says in brief: its first sentence, or its list items if it is only a list."""
    prose: list[str] = []
    items: list[str] = []
    for line in mask_code_blocks(markdown).splitlines():
        line = line.strip()
        item = _LIST_ITEM.match(line)
        if item:
            items.append(plain_text(item.group(1)).rstrip(".;,"))
        if line and not item and not _NOT_PROSE.match(line):
            prose.append(line)
        elif prose:
            break
    sentences = split_sentences(" ".join(prose))
    return sentences[0] if sentences else "; ".join(items)
