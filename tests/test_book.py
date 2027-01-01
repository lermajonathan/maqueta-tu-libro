"""The finished PDF, read back and checked as a printer would."""
import random
import re

import pytest

from maqueta_tu_libro.book import SIZES, Settings, compose
from maqueta_tu_libro.reader import read
from manuscripts import WD_BREAK, Document, from_markdown, novel, paragraph, save
from pdf import Pdf


def make(docx: bytes, **settings):
    book = compose(read(docx), Settings(**settings))
    return book, Pdf(book.pdf)


@pytest.fixture(scope="module")
def sample():
    return make(novel(chapters=4, paragraphs=15))


# ── Page ────────────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("size,trim", [("a5", (148, 210)), ("novel", (140, 210)), ("large", (170, 240))])
def test_every_page_has_the_chosen_size_and_3_mm_of_bleed(size, trim):
    _, pdf = make(novel(chapters=1), size=size)
    for index in range(len(pdf.pages)):
        assert pdf.box("/TrimBox", index) == trim
        assert pdf.box("/BleedBox", index) == pdf.box("/MediaBox", index) == (trim[0] + 6, trim[1] + 6)


def test_the_a5_book_uses_the_measures_of_kafka():
    assert SIZES["a5"].margins == {"top": "20mm", "bottom": "24mm", "inner": "20mm", "outer": "18mm"}


def test_an_unknown_size_is_refused():
    with pytest.raises(ValueError):
        Settings(size="postal")


def test_the_wide_margin_is_on_the_binding_side(sample):
    _, pdf = sample
    recto, verso = pdf.text_edges(4), pdf.text_edges(3)
    assert recto[0] == pytest.approx(20, abs=0.6) and recto[2] == pytest.approx(18, abs=0.6)
    assert verso[0] == pytest.approx(18, abs=0.6) and verso[2] == pytest.approx(20, abs=0.6)


@pytest.mark.parametrize("size", SIZES)
def test_nothing_comes_near_the_cut(size):
    _, pdf = make(novel(), size=size)
    for index, text in enumerate(pdf.pages):
        if text.strip():
            assert min(pdf.text_edges(index)) > 8, f"page {index + 1}"


# ── Chapters ────────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("paragraphs", range(5, 13))
def test_chapters_open_on_an_odd_page_whatever_their_length(paragraphs):
    book, pdf = make(novel(chapters=4, paragraphs=paragraphs))
    pages = [page for _, page in book.chapters]
    assert all(page % 2 for page in pages) and pages == sorted(set(pages)) and len(pages) == 4
    assert all(title in pdf.pages[page - 1] for title, page in book.chapters)


def test_blank_pages_are_really_blank():
    blank = 0
    for paragraphs in (6, 9, 12):
        book, pdf = make(novel(chapters=3, paragraphs=paragraphs))
        for _, page in book.chapters[1:]:
            before = pdf.pages[page - 2].strip()
            blank += not before
            assert before == "" or len(before) > 60, f"page {page - 1} only shows {before!r}"
    assert blank, "the samples must produce at least one blank page"


def test_the_book_has_an_even_number_of_pages():
    assert {len(make(novel(chapters=1, paragraphs=n))[1].pages) % 2 for n in (1, 8, 14)} == {0}


def test_running_heads_and_folios(sample):
    book, pdf = sample
    opening = book.chapters[1][1]
    title = "Capítulo de prueba 2"
    assert pdf.pages[opening - 1].count("La casa del faro") == 0 and pdf.pages[opening - 1].count(title) == 1
    verso, recto = pdf.pages[opening], pdf.pages[opening + 1]
    assert "La casa del faro" in verso and title not in verso
    assert title in recto and "La casa del faro" not in recto
    for number in (opening, opening + 1, opening + 2):
        assert pdf.folio(number - 1) == str(number)


def test_the_title_page_has_no_head_or_folio(sample):
    _, pdf = sample
    assert sorted(pdf.pages[0].split("\n")) == ["La casa del faro", "Nora Villalba"]
    assert pdf.pages[1].strip() == ""


def test_the_settings_win_over_the_file_and_credits_go_on_page_two():
    _, pdf = make(novel(chapters=1), title="Otro título", author="Otra persona", credits="© 2027 Otra persona\nISBN pendiente")
    assert "Otro título" in pdf.pages[0] and "Otra persona" in pdf.pages[0] and "La casa del faro" not in pdf.pages[0]
    assert pdf.pages[1].strip().split("\n") == ["© 2027 Otra persona", "ISBN pendiente"]


def test_a_chapter_that_was_not_one_joins_the_one_before():
    book, pdf = make(novel(chapters=3), not_chapters=frozenset({1}))
    assert [title for title, _ in book.chapters] == ["Capítulo de prueba 1", "Capítulo de prueba 3"]
    assert "Capítulo de prueba 2" in pdf.words()


def test_front_matter_comes_before_the_first_chapter():
    book, pdf = make(from_markdown("Para Inés, que contaba escalones.\n\n# Uno\n\nTexto."))
    assert pdf.page_of("Para Inés, que contaba escalones.") == 3 and book.chapters[0][1] == 5


# ── Text ────────────────────────────────────────────────────────────────────────────────────────────


def test_a_note_sits_on_the_page_that_calls_it(sample):
    _, pdf = sample
    for n in range(1, 5):
        page = pdf.page_of(f"Nota de la prueba número {n}")
        assert page and page == pdf.page_of(f"nota {n}.")


def crowded(chapters: int = 20) -> tuple[bytes, int]:
    """A book with notes everywhere, short and long, so that many of them fall where they no longer fit. Always the same one."""
    dice, parts, notes = random.Random(1), [], []
    for c in range(chapters):
        parts.append(f"# Capítulo {c}")
        for _ in range(dice.randint(8, 16)):
            sentences = paragraph(dice.randrange(4), dice.randint(1, 7)).split(". ")
            if dice.randrange(4) == 0:
                n, at = len(notes), dice.randrange(len(sentences))
                sentences[at] = f"{sentences[at].rstrip('.')} llamada{n}z[^{n}]"
                notes.append(f"[^{n}]: Nota{n}z" + " con más texto para que ocupe varios renglones al pie de la página" * dice.randint(0, 3) + ".")
            parts.append(". ".join(sentences))
        parts.append(f"Cierre{c}z del capítulo, con palabras de sobra para que sea prosa y no un verso suelto al final.")
    return from_markdown("\n\n".join(parts + notes)), len(notes)


def test_in_a_book_full_of_notes_each_one_stays_with_its_call_and_no_page_is_left_half_empty():
    docx, notes = crowded()
    book, pdf = make(docx)
    assert notes > 50
    apart = [n for n in range(notes) if pdf.page_of(f"Nota{n}z") != pdf.page_of(f"llamada{n}z")]
    assert apart == []
    line = 17 / 72 * 25.4
    for n, (_, start) in enumerate(book.chapters):
        for page in range(start, pdf.page_of(f"Cierre{n}z")):  # the last page of a chapter may end early
            assert pdf.largest_hole(page - 1, top=20, bottom=24) < 6.5 * line, f"page {page}"


def test_notes_are_numbered_again_in_each_chapter(sample):
    _, pdf = sample
    for n in (1, 2, 3, 4):
        assert re.search(r"1\. ?Nota de la prueba", pdf.pages[pdf.page_of(f"Nota de la prueba número {n}") - 1])


def test_no_word_is_lost_between_word_and_the_pdf(sample):
    manuscript = read(novel(chapters=4, paragraphs=15))
    _, pdf = sample
    flat = re.sub(r"\s+", " ", pdf.words())
    missing = {w for w in re.findall(r"\w{4,}", manuscript.text) if w not in flat}
    assert not missing


def test_a_stanza_is_not_split_between_pages():
    doc = Document()
    doc.add_heading("Poemas", 1)
    for n in range(14):
        p = doc.add_paragraph(f"Primero {n}")
        for line in (f"segundo {n}", f"tercero {n}", f"cuarto {n}"):
            p.add_run().add_break(WD_BREAK.LINE)
            p.add_run(line)
    _, pdf = make(save(doc))
    assert len(pdf.pages) > 4
    for n in range(14):
        assert len({pdf.page_of(f"{w} {n}\n") or pdf.page_of(f"{w} {n}") for w in ("Primero", "cuarto")}) == 1


def test_the_text_of_the_author_is_never_markup():
    hostile = '<script>alert(1)</script> & <img src="http://example.com/x.png"> </section>'
    doc = Document()
    doc.add_heading("Uno", 1)
    doc.add_paragraph(hostile)
    _, pdf = make(save(doc), title="<b>Título</b>")
    assert re.sub(r"\s+", "", hostile) in re.sub(r"\s+", "", pdf.words())
    assert "<b>Título</b>" in pdf.pages[0]


def test_letters_that_the_typeface_lacks_are_reported():
    doc = Document()
    doc.add_paragraph("Una palabra en griego: λόγος, y otra en español: ñandú.")
    book, _ = make(save(doc))
    assert "missing-letters" in book.warnings
    assert "missing-letters" not in make(novel(chapters=1))[0].warnings


# ── Printer ─────────────────────────────────────────────────────────────────────────────────────────


def test_everything_prints_in_pure_black(sample):
    _, pdf = sample
    assert set(pdf.ink()) == {("/DeviceCMYK", "0", "0", "0", "1")}


def test_only_the_typefaces_of_kafka_and_all_inside_the_file(sample):
    _, pdf = sample
    fonts = pdf.fonts()
    assert fonts and all(fonts.values()), fonts
    assert all(re.match(r"(Literata|Inter)", name) for name in fonts), fonts


def test_the_file_declares_pdf_x4_with_its_printing_condition(sample):
    _, pdf = sample
    root = pdf.raw.Root
    intent = root.OutputIntents[0]
    assert intent.S == "/GTS_PDFX" and intent.DestOutputProfile.N == 4
    assert (str(intent.OutputConditionIdentifier), str(intent.RegistryName)) == ("FOGRA39", "http://www.color.org")
    assert b"PDF/X-4" in root.Metadata.read_bytes()
    assert pdf.raw.docinfo["/Trapped"] == "/False" and pdf.raw.trailer.ID
    assert not any("/Annots" in page.obj for page in pdf.raw.pages)


def test_the_file_carries_the_title_and_the_author_and_nothing_about_the_machine(sample):
    _, pdf = sample
    assert str(pdf.raw.docinfo["/Title"]) == "La casa del faro" and str(pdf.raw.docinfo["/Author"]) == "Nora Villalba"
    assert not {"/Creator", "/Keywords", "/Subject"} & set(pdf.raw.docinfo.keys())


# ── What the eye caught ─────────────────────────────────────────────────────────────────────────────


def test_the_title_page_is_centred_on_the_text(sample):
    _, pdf = sample
    for line in ("Nora Villalba", "La casa del faro"):
        left, _, right, _ = pdf.edges_of(0, line)
        assert (left - 20) == pytest.approx(right - 18, abs=0.6), line


def test_the_credits_sit_at_the_foot_of_the_page():
    _, pdf = make(novel(chapters=1), credits="© 2027 Nora Villalba\nPrimera edición")
    first, last = pdf.edges_of(1, "© 2027 Nora Villalba"), pdf.edges_of(1, "Primera edición")
    assert last[1] < 32 and first[0] == pytest.approx(last[0], abs=0.4)


INDENT = 1.5 * 10.5 / 72 * 25.4  # the indent of a paragraph, in mm


def openings(words: range) -> bytes:
    """One chapter for each length of the first paragraph. All of them start with a K, a letter that is nowhere else."""
    text = ("Kilos " + paragraph(0, 8).lower()).replace(".", "").split()
    return from_markdown("\n\n".join(f"# Capítulo {n}\n\n{' '.join(text[:n])}.\n\nBeta{n}z {paragraph(1)}" for n in words))


@pytest.mark.parametrize("size", SIZES)
def test_the_large_letter_never_pushes_the_second_paragraph(size):
    """From two lines on, the first paragraph has the letter and keeps its three lines of room; with only one it goes without it."""
    lengths = range(1, 46)
    book, pdf = make(openings(lengths), size=size)
    margin, tall = (float(mm.removesuffix("mm")) for mm in (SIZES[size].margins["inner"], SIZES[size].height))
    grid, seen = 17 / 72 * 25.4, []
    for n, (_, page) in zip(lengths, book.chapters, strict=True):
        letter, text, second = (pdf.edges_of(page - 1, words) for words in ("K", "ilos", f"Beta{n}z"))
        assert second[0] == pytest.approx(margin + INDENT, abs=0.5), f"first paragraph of {n} words"
        seen.append((tall - letter[1] - letter[3] > 8, round((text[1] - second[1]) / grid)))  # has it, lines down to the second one
    without, with_letter = [lines for has, lines in seen if not has], [lines for has, lines in seen if has]
    assert [has for has, _ in seen] == sorted(has for has, _ in seen), "from the first length that has room, all of them have it"
    assert without and set(without) == {1}, "one line, and the second paragraph right under it"
    assert with_letter.count(3) > 8 and sorted(set(with_letter)) == list(range(3, max(with_letter) + 1)), "never less than three lines"


def test_every_paragraph_is_indented_the_first_one_too():
    """The same rule as Kafka. A large letter takes the place of the indent; a quote and a list already have a mark of their own."""
    _, pdf = make(from_markdown("\n\n".join((
        "# Uno", "—Hola, Alfa.", "Beta " + paragraph(0),
        "## Muelle", "Gamma " + paragraph(1), "***", "Delta " + paragraph(2),
        "> Cita " + paragraph(0), "Zeta " + paragraph(3), "- Punto.", "Theta " + paragraph(1),
        "# Dos", "Kilos " + paragraph(2), "Sigma " + paragraph(0),
    ))))

    def start(word: str) -> float:
        page = pdf.page_of(word)
        return pdf.edges_of(page - 1, word)[0] - (20 if page % 2 else 18)  # from the margin of the text: the binding is on the left of odd pages

    for word in ("—Hola", "Beta", "Gamma", "Delta", "Zeta", "Theta", "Sigma"):
        assert start(word) == pytest.approx(INDENT, abs=0.5), word
    assert start("Cita") == pytest.approx(INDENT, abs=0.5), "the margin of the quote, without an indent on top"
    assert start("K") < 1, "the large letter sits at the margin"


def test_a_dedication_keeps_to_the_margin():
    _, pdf = make(from_markdown(f"Para Alfa.\n\n# Uno\n\n{paragraph(0)}"))
    assert pdf.edges_of(pdf.page_of("Para Alfa") - 1, "Para Alfa")[0] == pytest.approx(20, abs=0.5)


def test_there_is_air_between_the_title_of_a_chapter_and_its_text(sample):
    book, pdf = sample
    page = book.chapters[1][1] - 1
    title, text = pdf.edges_of(page, "Capítulo de prueba 2"), pdf.edges_of(page, "de piedra")
    first_line = max(pdf.edges_of(page, word)[1] for word in ("hermano contaba",))
    assert title[1] - first_line > 14, "at least two lines of the grid"
    assert text


def test_a_scene_break_shows_its_mark_and_a_pause_leaves_a_line():
    doc = Document()
    doc.add_heading("Uno", 1)
    for text in (paragraph(0), "***", "Alfa " + paragraph(1), "", "Beta " + paragraph(2), "Gamma " + paragraph(3), "Delta " + paragraph(0), "Épsilon " + paragraph(1)):
        doc.add_paragraph(text)
    _, pdf = make(save(doc))
    assert "* * *" in pdf.words()
    assert pdf.gap_above("Beta") > 1.8 * pdf.gap_above("Gamma")


def test_a_list_that_goes_on_after_a_paragraph_goes_on_counting():
    _, pdf = make(from_markdown("# Uno\n\nTexto.\n\n1. Alfa.\n2. Beta.\n\nCorte.\n\n3. Gamma.\n4. Delta."))
    page = pdf.page_of("Gamma") - 1
    for number, item in (("1. ", "Alfa"), ("2. ", "Beta"), ("3. ", "Gamma"), ("4. ", "Delta")):
        assert pdf.edges_of(page, number)[1] == pytest.approx(pdf.edges_of(page, item)[1], abs=0.5), item


def test_a_subheading_breathes_and_stays_closer_to_its_own_text():
    _, pdf = make(from_markdown(f"# Uno\n\n{paragraph(1)}\n\nAlfa {paragraph(2)}\n\n## Muelle\n\nBeta {paragraph(3)}\n\nGamma {paragraph(0)}"))
    line = pdf.gap_above("Gamma")
    above, below = pdf.gap_above("Muelle"), pdf.gap_above("Beta")
    assert above + below == pytest.approx(4 * line, abs=0.3), "the text goes back to the grid"
    assert 1.3 * line < below < 1.6 * line < above, "air under the title, and more over it"
