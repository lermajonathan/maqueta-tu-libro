"""From a Word file to a Manuscript. Everything happens in memory: the file is never written to disk."""
import io
import json
import re
import subprocess
import zipfile
from dataclasses import replace

from .manuscript import Block, Chapter, Inline, Manuscript, plain_text

MAX_UNPACKED_BYTES = 250 * 1024 * 1024
MAX_SECONDS = 60
LONGEST_VERSE = 90  # characters; a longer line broken by hand is prose

STYLES = {
    "Emph": "italic", "Strong": "bold", "Underline": "underline", "SmallCaps": "small-caps",
    "Superscript": "superscript", "Subscript": "subscript", "Strikeout": "strikeout",
}
CHAPTER_LINE = re.compile(r"^(cap[ií]tulo|parte|pr[oó]logo|ep[ií]logo|introducci[oó]n|chapter|prologue|epilogue)\b.{0,60}$", re.IGNORECASE)
SCENE_BREAK = re.compile(r"^[\s*#~⁂•·—–\-_]{1,12}$")


class InvalidManuscript(ValueError):
    """The file cannot be read as a Word manuscript. The message never quotes the file."""


def read(docx: bytes) -> Manuscript:
    _check(docx)
    document = _parse(docx)
    warnings: set[str] = set()
    blocks = _blocks(document["blocks"], warnings)
    front, chapters = _split(blocks)
    if not chapters:
        warnings.add("no-chapters")
        front, chapters = [], [Chapter(blocks=tuple(front))]
    book = Manuscript(
        title=_meta(document, "title"), author=_meta(document, "author"),
        front=tuple(_unlevel(front)), chapters=tuple(replace(c, blocks=tuple(_unlevel(c.blocks))) for c in chapters),
        warnings=frozenset(warnings),
    )
    if not book.text.strip():
        raise InvalidManuscript("The document has no text.")
    return book


def _check(docx: bytes) -> None:
    try:
        with zipfile.ZipFile(io.BytesIO(docx)) as package:
            entries = package.infolist()
    except (zipfile.BadZipFile, ValueError, EOFError):
        raise InvalidManuscript("The file is not a Word document.") from None
    if "word/document.xml" not in {e.filename for e in entries}:
        raise InvalidManuscript("The file is not a Word document.")
    if sum(e.file_size for e in entries) > MAX_UNPACKED_BYTES:
        raise InvalidManuscript("The document is too large.")


def _parse(docx: bytes) -> dict:
    """pandoc takes the file from standard input; --sandbox keeps it away from the disk and the network."""
    try:
        done = subprocess.run(["pandoc", "--sandbox", "-f", "docx", "-t", "json"], input=docx, capture_output=True, timeout=MAX_SECONDS)
    except subprocess.TimeoutExpired:
        raise InvalidManuscript("The document took too long to read.") from None
    if done.returncode:
        raise InvalidManuscript("The Word document is damaged.")
    return json.loads(done.stdout)


def _meta(document: dict, name: str) -> str:
    def words(value: dict) -> str:
        content = value["c"]
        if value["t"] == "MetaList":
            return ", ".join(map(words, content))
        if value["t"] == "MetaBlocks":
            return " ".join(plain_text(_inlines(b["c"], set())) for b in content if b["t"] in ("Para", "Plain"))
        return content if isinstance(content, str) else plain_text(_inlines(content, set()))

    value = document["meta"].get(name)
    return words(value).strip() if value else ""


# ── Text ────────────────────────────────────────────────────────────────────────────────────────────


def _inlines(nodes: list[dict], warnings: set[str]) -> tuple[Inline, ...]:
    out: list[Inline] = []
    for node in nodes:
        kind, content = node["t"], node.get("c")
        if kind == "Str":
            out.append(Inline("text", content))
        elif kind in ("Space", "SoftBreak"):
            out.append(Inline("text", " "))
        elif kind == "LineBreak":
            out.append(Inline("break"))
        elif kind in STYLES:
            out.append(Inline(STYLES[kind], children=_inlines(content, warnings)))
        elif kind == "Note":
            out.append(Inline("note", blocks=tuple(_unlevel(_blocks(content, warnings)))))
        elif kind == "Quoted":
            opening, closing = ("“", "”") if content[0]["t"] == "DoubleQuote" else ("‘", "’")
            out += [Inline("text", opening), *_inlines(content[1], warnings), Inline("text", closing)]
        elif kind in ("Link", "Span", "Cite"):
            out += _inlines(content[1], warnings)
        elif kind in ("Code", "Math"):
            out.append(Inline("text", content[1]))
        elif kind == "Image":
            warnings.add("images")
    return _merge(out)


def _merge(inlines: list[Inline]) -> tuple[Inline, ...]:
    """Neighbouring runs of plain text become one."""
    out: list[Inline] = []
    for inline in inlines:
        if out and inline.kind == out[-1].kind == "text":
            out[-1] = Inline("text", out[-1].text + inline.text)
        else:
            out.append(inline)
    return tuple(out)


# ── Blocks ──────────────────────────────────────────────────────────────────────────────────────────


def _blocks(nodes: list[dict], warnings: set[str]) -> list[Block]:
    out: list[Block] = []
    for node in nodes:
        kind, content = node["t"], node.get("c")
        if kind in ("Para", "Plain"):
            out += _paragraph(_inlines(content, warnings))
        elif kind == "Header":
            title = _inlines(content[2], warnings)
            if plain_text(title).strip():
                out.append(Block(f"heading-{content[0]}", title))
        elif kind == "HorizontalRule":
            out.append(Block("scene-break"))
        elif kind == "BlockQuote":
            out.append(Block("quote", blocks=tuple(_unlevel(_blocks(content, warnings)))))
        elif kind == "Div":
            out += _blocks(content[1], warnings)
        elif kind in ("BulletList", "OrderedList"):
            items = content if kind == "BulletList" else content[1]
            out.append(Block("bullets" if kind == "BulletList" else "numbers", items=tuple(tuple(_unlevel(_blocks(i, warnings))) for i in items)))
        elif kind == "LineBlock":
            out.append(Block("stanza", lines=tuple(_inlines(line, warnings) for line in content)))
        elif kind == "CodeBlock":
            out.append(Block("paragraph", (Inline("text", content[1]),)))
        elif kind == "Table":
            warnings.add("tables")
            out.append(Block("table", rows=_rows(content, warnings)))
        elif kind == "Figure":
            out += _blocks(content[2], warnings)
    return out


def _paragraph(inlines: tuple[Inline, ...]) -> list[Block]:
    text = plain_text(inlines).strip()
    if not text and not any(i.kind == "note" for i in inlines):
        return []
    if SCENE_BREAK.match(text) and not any(i.kind == "note" for i in inlines):
        return [Block("scene-break")]
    lines = _lines(inlines)
    if len(lines) > 1 and max(len(plain_text(line)) for line in lines) <= LONGEST_VERSE:
        return [Block("stanza", lines=lines)]
    return [Block("paragraph", line) for line in lines]


def _lines(inlines: tuple[Inline, ...]) -> tuple[tuple[Inline, ...], ...]:
    lines: list[list[Inline]] = [[]]
    for inline in inlines:
        if inline.kind == "break":
            lines.append([])
        else:
            lines[-1].append(inline)
    return tuple(tuple(line) for line in lines if line) or ((),)


def _rows(table: list, warnings: set[str]) -> tuple:
    head, bodies, foot = table[3], table[4], table[5]
    rows = [*head[1], *(row for body in bodies for row in (*body[2], *body[3])), *foot[1]]
    return tuple(tuple(tuple(_unlevel(_blocks(cell[4], warnings))) for cell in row[1]) for row in rows)


# ── Chapters ────────────────────────────────────────────────────────────────────────────────────────


def _split(blocks: list[Block]) -> tuple[list[Block], list[Chapter]]:
    """Chapters open at the highest heading of the file or, without headings, at a line such as «Capítulo 1»."""
    levels = sorted({b.kind for b in blocks if b.kind.startswith("heading-")})
    opens = (lambda b: b.kind == levels[0]) if levels else (lambda b: b.kind == "paragraph" and CHAPTER_LINE.match(plain_text(b).strip()) and not plain_text(b).rstrip().endswith((",", ";")))
    front: list[Block] = []
    chapters: list[tuple[tuple[Inline, ...], list[Block]]] = []
    for block in blocks:
        if opens(block):
            chapters.append((block.inlines, []))
        elif chapters:
            chapters[-1][1].append(block)
        else:
            front.append(block)
    return front, [Chapter(title, tuple(body)) for title, body in chapters]


def _unlevel(blocks) -> list[Block]:
    """Headings that did not open a chapter are subheadings, whatever their level."""
    return [replace(b, kind="subheading") if b.kind.startswith("heading-") else b for b in blocks]
