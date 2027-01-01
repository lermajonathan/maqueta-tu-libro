"""From a Manuscript to the inside of a book, as a PDF for the printer. Nothing is read from outside the package."""
import inspect
import json
from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from functools import cache
from html import escape
from importlib.resources import files

import pydyf
from fontTools.ttLib import TTFont
from weasyprint import CSS, HTML
from weasyprint.layout import block as block_layout
from weasyprint.text.fonts import FontConfiguration
from weasyprint.urls import URLFetcher, URLFetcherResponse

from .manuscript import Block, Chapter, Inline, Manuscript, plain_text

ASSETS = files(__package__) / "assets"
SCHEME = "maqueta-tu-libro:"
TOKENS = json.loads((ASSETS / "kafka-print.json").read_text())["tokens"]
BLEED = TOKENS["print.bleed"]
PX_PER_PT = 96 / 72
LINES_BESIDE_THE_LETTER = 2  # with fewer, the large letter of a chapter would stand almost alone


@dataclass(frozen=True)
class Size:
    width: str
    height: str
    margins: dict[str, str]


SIZES = {
    "a5": Size(TOKENS["print.book.width"], TOKENS["print.book.height"], {side: TOKENS[f"print.book.margin-{side}"] for side in ("top", "bottom", "inner", "outer")}),
    "novel": Size("140mm", "210mm", {"top": "20mm", "bottom": "24mm", "inner": "20mm", "outer": "16mm"}),
    "large": Size("170mm", "240mm", {"top": "22mm", "bottom": "28mm", "inner": "25mm", "outer": "22mm"}),
}


@dataclass(frozen=True)
class Settings:
    """What the person decides. An empty title or author is taken from the file."""
    size: str = "a5"
    title: str = ""
    author: str = ""
    credits: str = ""
    not_chapters: frozenset[int] = field(default_factory=frozenset)

    def __post_init__(self):
        if self.size not in SIZES:
            raise ValueError(f"Unknown size. Choose one of: {', '.join(SIZES)}.")


@dataclass(frozen=True)
class Book:
    pdf: bytes
    pages: int
    chapters: tuple[tuple[str, int], ...]  # title and page
    warnings: frozenset[str]


def compose(manuscript: Manuscript, settings: Settings = Settings()) -> Book:
    chapters = _join(manuscript.chapters, settings.not_chapters)
    title, author = settings.title or manuscript.title, settings.author or manuscript.author
    size = SIZES[settings.size]
    markup = _document(title, author, settings.credits, manuscript.front, chapters, _with_large_letter(chapters, size))

    document = _render(markup, size)
    if len(document.pages) % 2:
        document = _render(markup.replace("</body>", '<div class="ending"></div></body>'), size)

    places = {name: number for number, page in enumerate(document.pages, 1) for name in page.anchors}
    warnings = set(manuscript.warnings)
    if _lacks_letters("".join((title, author, settings.credits, manuscript.text))):
        warnings.add("missing-letters")
    return Book(
        pdf=document.write_pdf(pdf_variant="pdf/x-4", finisher=_name_printing_condition), pages=len(document.pages),
        chapters=tuple((c.title_text, places[f"chapter-{n}"]) for n, c in enumerate(chapters)), warnings=frozenset(warnings),
    )


def kept_chapters(chapters: tuple[Chapter, ...], not_chapters: frozenset[int]) -> list[int]:
    """The first one always stays: a book opens somewhere."""
    return [index for index in range(len(chapters)) if index == 0 or index not in not_chapters]


def _join(chapters: tuple[Chapter, ...], not_chapters: frozenset[int]) -> list[Chapter]:
    """A heading that was not a chapter goes back into the chapter before it, as a subheading."""
    kept = kept_chapters(chapters, not_chapters)
    out: list[Chapter] = []
    for index, chapter in enumerate(chapters):
        if index not in kept:
            out[-1] = replace(out[-1], blocks=(*out[-1].blocks, Block("subheading", chapter.title), *chapter.blocks))
        else:
            out.append(chapter)
    return out


# ── The large letter ────────────────────────────────────────────────────────────────────────────────


def _with_large_letter(chapters: list[Chapter], size: Size) -> frozenset[int]:
    """The chapters whose first paragraph has enough lines to go beside the large letter. How many it takes is only known once
    it is laid out, so the first paragraphs are laid out apart, without the room that book.css keeps for the letter."""
    first = {n: _prose(c.blocks[:1], large_letter=True) for n, c in enumerate(chapters) if c.blocks and _starts_with_letter(c.blocks[0])}
    if not first:
        return frozenset()
    trial = "".join(f'<section style="break-before: page"><div id="top-{n}">{p}</div><div id="foot-{n}"></div></section>' for n, p in first.items())
    places = {name: (number, y) for number, page in enumerate(_render(f'<html lang="es"><style>.beside-cap {{ min-height: 0 }}</style><body>{trial}</body></html>', size).pages) for name, (_, y, *_) in page.anchors.items()}
    return frozenset(n for n in first if _lines_between(places[f"top-{n}"], places[f"foot-{n}"]) >= LINES_BESIDE_THE_LETTER)


def _lines_between(top: tuple[int, float], foot: tuple[int, float]) -> float:
    if top[0] != foot[0]:
        return float("inf")  # it goes on to another page
    return round((foot[1] - top[1]) / (float(TOKENS["physical.leading.body"].removesuffix("pt")) * PX_PER_PT))


def _starts_with_letter(block: Block) -> bool:
    head = block.inlines[0] if block.kind == "paragraph" and block.inlines else None
    return bool(head and head.kind == "text" and head.text[:1].isalpha())


# ── Markup ──────────────────────────────────────────────────────────────────────────────────────────


def _document(title: str, author: str, credits: str, front: tuple[Block, ...], chapters: list[Chapter], large_letter: frozenset[int]) -> str:
    credit_lines = "".join(f"<p>{escape(line)}</p>" for line in credits.splitlines())
    parts = [
        f'<!doctype html><html lang="es"><head><meta charset="utf-8"><title>{escape(title)}</title><meta name="author" content="{escape(author)}"></head><body>',
        f'<section class="title-page"><p>{escape(author)}</p><h1>{escape(title)}</h1></section>',
        f'<section class="credits"><div>{credit_lines}</div></section>',
    ]
    if front:
        parts.append(f'<section class="front">{_inset(front)}</section>')
    parts += [_chapter(n, c, title, n in large_letter) for n, c in enumerate(chapters)]
    return "".join(parts) + "</body></html>"


def _chapter(number: int, chapter: Chapter, book_title: str, large_letter: bool) -> str:
    heading = f"<h2>{_text(chapter.title)}</h2>" if chapter.title else ""
    recto = chapter.title_text or book_title
    heads = f'<div class="heads" style="string-set: verso {_css_string(book_title)}, recto {_css_string(recto)}"></div>'
    return f'<section class="chapter"><header class="opening" id="chapter-{number}">{heading}</header>{heads}{_prose(chapter.blocks, large_letter)}</section>'


def _css_string(text: str) -> str:
    """A CSS string inside a style attribute: escaped for one and for the other."""
    return escape("'" + "".join(f"\\{ord(c):x} " if c in "\\'\"\n\r" else c for c in text) + "'")


def _prose(blocks: Iterable[Block], large_letter: bool = False) -> str:
    """The text of a chapter. Every paragraph is indented, the first one too, unless the large letter takes the place of the indent."""
    blocks = tuple(blocks)
    if large_letter and blocks and _starts_with_letter(blocks[0]):
        return _beside_letter(blocks[0].inlines) + "".join(map(_block, blocks[1:]))
    return "".join(map(_block, blocks))


def _inset(blocks: Iterable[Block]) -> str:
    """What has a mark of its own (a quote, an item, a cell, a dedication): its first paragraph goes without an indent."""
    return "".join(f'<p class="flush">{_text(b.inlines)}</p>' if n == 0 and b.kind == "paragraph" else _block(b) for n, b in enumerate(blocks))


def _beside_letter(inlines: tuple[Inline, ...]) -> str:
    head, *others = inlines
    return f'<p class="flush beside-cap"><span class="cap">{escape(head.text[0])}</span>{_text((replace(head, text=head.text[1:]), *others))}</p>'


def _block(block: Block) -> str:
    match block.kind:
        case "paragraph":
            return f"<p>{_text(block.inlines)}</p>"
        case "subheading":
            return f"<h3>{_text(block.inlines)}</h3>"
        case "scene-break":
            return '<p class="scene">* * *</p>'
        case "pause":
            return '<div class="pause"></div>'
        case "stanza":
            return '<div class="stanza">' + "".join(f"<p>{_text(line)}</p>" for line in block.lines) + "</div>"
        case "quote":
            return f"<blockquote>{_inset(block.blocks)}</blockquote>"
        case "bullets" | "numbers":
            tag, start = ("ul", "") if block.kind == "bullets" else ("ol", f' style="counter-reset: list-item {block.start - 1}"')
            return f"<{tag}{start}>" + "".join(f"<li>{_inset(item)}</li>" for item in block.items) + f"</{tag}>"
        case "table":
            rows = ("".join(f"<td>{_inset(cell)}</td>" for cell in row) for row in block.rows)
            return "<table>" + "".join(f"<tr>{row}</tr>" for row in rows) + "</table>"
    raise ValueError(f"Unknown block: {block.kind}")


def _text(inlines: Iterable[Inline]) -> str:
    out = []
    for inline in inlines:
        if inline.kind == "text":
            out.append(escape(inline.text))
        elif inline.kind == "break":
            out.append("<br>")
        elif inline.kind == "note":
            out.append(f'<span class="note">{"<br>".join(_note_line(b) for b in inline.blocks)}</span>')
        else:
            out.append(f'<span class="{inline.kind}">{_text(inline.children)}</span>')
    return "".join(out)


def _note_line(block: Block) -> str:
    if block.kind == "stanza":
        return "<br>".join(map(_text, block.lines))
    return _text(block.inlines) if block.inlines else escape(plain_text(block))


# ── PDF ─────────────────────────────────────────────────────────────────────────────────────────────


def _keep_notes_in_place() -> None:
    """WeasyPrint sends notes that are already on a page to the next one when that wins room for the first lines of a paragraph,
    and some of them never come back. We turn off that one decision; `footnote-policy: line`, in book.css, does the rest.
    It is a change inside WeasyPrint 70.0, so another version must be looked at before using it: this refuses to start with it."""
    decision = "report = not context.in_column and can_break_now and not could_break_before"
    code = inspect.getsource(block_layout._linebox_layout)
    if code.count(decision) != 1:
        raise ImportError("This version of WeasyPrint places its notes in another way. Review _keep_notes_in_place.")
    exec(code.replace(decision, "report = False"), vars(block_layout))


_keep_notes_in_place()


class _PackageFetcher(URLFetcher):
    """Serves the files of this package and nothing else: a manuscript can never make the engine open a link or a local file."""

    def fetch(self, url, headers=None):
        name = url.removeprefix(SCHEME)
        if name == url or ".." in name:
            raise ValueError("Only files of the package can be used.")
        return URLFetcherResponse(url, (ASSETS / name).read_bytes())


def _render(markup: str, size: Size):
    fonts, profiles, fetcher = FontConfiguration(), {}, _PackageFetcher()
    styles = CSS(string=_page_css(size) + (ASSETS / "book.css").read_text(), font_config=fonts, color_profiles=profiles, url_fetcher=fetcher, base_url=SCHEME)
    return HTML(string=markup, url_fetcher=fetcher, base_url=SCHEME).render(stylesheets=[styles], font_config=fonts, color_profiles=profiles, pdf_variant="pdf/x-4")


def _name_printing_condition(_document, pdf) -> None:
    """A printer looks for the short name of the condition in the registry; the engine writes the description of the profile."""
    intent = pdf.catalog["OutputIntents"][0]
    intent["OutputConditionIdentifier"] = pydyf.String("FOGRA39")
    intent["RegistryName"] = pydyf.String("http://www.color.org")
    intent["Info"] = pydyf.String("Coated FOGRA39 (ISO 12647-2:2004)")


def _page_css(size: Size) -> str:
    m = size.margins
    names = ("body", "lead", "footnote", "heading", "heading-lg", "title")
    tokens = "".join(f"--type-{n}: {TOKENS[f'physical.type.{n}']}; --leading-{n}: {TOKENS[f'physical.leading.{n}']}; " for n in names)
    return (
        f":root {{ {tokens}--text-height: calc({size.height} - {m['top']} - {m['bottom']}); }}"
        f"@page {{ size: {size.width} {size.height}; bleed: {BLEED}; }}"
        f"@page :right {{ margin: {m['top']} {m['outer']} {m['bottom']} {m['inner']}; }}"
        f"@page :left {{ margin: {m['top']} {m['inner']} {m['bottom']} {m['outer']}; }}"
    )


@cache
def _letters() -> frozenset[int]:
    fonts = [f for f in (ASSETS / "fonts").iterdir() if f.name.startswith("literata") and f.name.endswith("normal.woff2")]
    return frozenset(code for font in fonts for code in TTFont(font.open("rb")).getBestCmap())


def _lacks_letters(text: str) -> bool:
    return any(ord(c) not in _letters() for c in set(text) if not c.isspace())
