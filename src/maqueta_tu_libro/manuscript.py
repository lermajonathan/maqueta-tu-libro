"""What a book is made of, once Word is out of the picture."""
from collections.abc import Iterable
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Inline:
    """A run of text. `kind`: text, break, note, or a style that wraps `children` (italic, bold, small-caps…)."""
    kind: str
    text: str = ""
    children: tuple["Inline", ...] = ()
    blocks: tuple["Block", ...] = ()  # only for notes


@dataclass(frozen=True)
class Block:
    """`kind`: paragraph, stanza, subheading, scene-break (a mark), pause (a blank line), quote, bullets, numbers or table."""
    kind: str
    inlines: tuple[Inline, ...] = ()
    lines: tuple[tuple[Inline, ...], ...] = ()  # stanza
    blocks: tuple["Block", ...] = ()  # quote
    items: tuple[tuple["Block", ...], ...] = ()  # bullets, numbers
    start: int = 1  # numbers
    rows: tuple[tuple[tuple["Block", ...], ...], ...] = ()  # table


@dataclass(frozen=True)
class Chapter:
    title: tuple[Inline, ...] = ()
    blocks: tuple[Block, ...] = ()

    @property
    def title_text(self) -> str:
        return plain_text(self.title)


@dataclass(frozen=True)
class Manuscript:
    title: str = ""
    author: str = ""
    front: tuple[Block, ...] = ()  # what comes before the first chapter: a dedication, an epigraph
    chapters: tuple[Chapter, ...] = ()
    warnings: frozenset[str] = field(default_factory=frozenset)

    @property
    def text(self) -> str:
        return "\n".join([plain_text(self.front), *(f"{c.title_text}\n{plain_text(c.blocks)}" for c in self.chapters)])


def plain_text(node: Inline | Block | Iterable) -> str:
    """The words of any piece of the book, notes left out: a note is read apart from the sentence that calls it."""
    if isinstance(node, Inline):
        if node.kind == "note":
            return ""
        return " " if node.kind == "break" else node.text + plain_text(node.children)
    if isinstance(node, Block):
        if node.inlines:
            return plain_text(node.inlines)
        return "\n".join(filter(None, map(plain_text, (*node.lines, *node.blocks, *node.items, *node.rows))))
    parts = list(node)
    glue = "" if all(isinstance(p, Inline) for p in parts) else "\n"
    return glue.join(map(plain_text, parts))
