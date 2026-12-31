"""Reading the Word file: what is a chapter, what is a note, and that no word is ever lost."""
import io
import zipfile

import pytest

from maqueta_tu_libro.manuscript import plain_text
from maqueta_tu_libro.reader import InvalidManuscript, read
from manuscripts import WD_BREAK, Document, from_markdown, novel, paragraph, save


def kinds(chapter):
    return [block.kind for block in chapter.blocks]


def test_heading_1_opens_a_chapter():
    book = read(from_markdown("# La casa\n\nUno.\n\n# La llave\n\nDos.\n\nTres."))
    assert [c.title_text for c in book.chapters] == ["La casa", "La llave"]
    assert [len(c.blocks) for c in book.chapters] == [1, 2]


def test_title_and_author_come_from_the_word_styles():
    book = read(novel())
    assert (book.title, book.author) == ("La casa del faro", "Nora Villalba")


def test_title_and_author_are_empty_when_the_file_does_not_say():
    book = read(from_markdown("# Uno\n\nTexto."))
    assert (book.title, book.author) == ("", "")


def test_without_heading_1_the_highest_heading_opens_chapters():
    book = read(from_markdown("## Uno\n\nTexto.\n\n### Dentro\n\nMás.\n\n## Dos\n\nFin."))
    assert [c.title_text for c in book.chapters] == ["Uno", "Dos"]
    assert kinds(book.chapters[0]) == ["paragraph", "subheading", "paragraph"]


def test_without_headings_a_line_that_says_chapter_opens_one():
    doc = Document()
    for text in ("Capítulo 1", "Texto uno.", "CAPÍTULO SEGUNDO", "Texto dos.", "Epílogo", "Texto tres."):
        doc.add_paragraph(text)
    assert [c.title_text for c in read(save(doc)).chapters] == ["Capítulo 1", "CAPÍTULO SEGUNDO", "Epílogo"]


def test_a_sentence_that_starts_like_a_chapter_is_not_one():
    doc = Document()
    doc.add_paragraph("Capítulo aparte merece la señora que vendía los boletos, porque nunca dio la cara y todos la recuerdan.")
    book = read(save(doc))
    assert len(book.chapters) == 1 and book.chapters[0].title_text == ""


def test_a_file_without_chapters_is_one_untitled_chapter_and_says_so():
    book = read(from_markdown("Solo texto.\n\nY más texto."))
    assert len(book.chapters) == 1
    assert "no-chapters" in book.warnings


def test_text_before_the_first_chapter_is_kept_as_front_matter():
    book = read(from_markdown("Para Inés.\n\n# Uno\n\nTexto."))
    assert plain_text(book.front) == "Para Inés."
    assert [c.title_text for c in book.chapters] == ["Uno"]


def test_footnotes_stay_where_they_are_called():
    book = read(novel(chapters=1))
    notes = [i for b in book.chapters[0].blocks for i in b.inlines if i.kind == "note"]
    assert len(notes) == 1
    assert plain_text(notes[0].blocks) == "Nota de la prueba número 1, con una palabra en cursiva."


def test_italic_and_bold_are_kept():
    book = read(from_markdown("# Uno\n\nUna *cursiva* y una **negrita**."))
    styled = {i.kind: plain_text(i) for i in book.chapters[0].blocks[0].inlines if i.kind in ("italic", "bold")}
    assert styled == {"italic": "cursiva", "bold": "negrita"}


def test_lines_broken_by_hand_are_a_stanza():
    doc = Document()
    doc.add_heading("Poema", 1)
    p = doc.add_paragraph("El faro duerme")
    for line in ("y la piedra lo sabe,", "pero nadie lo dice."):
        p.add_run().add_break(WD_BREAK.LINE)
        p.add_run(line)
    stanza = read(save(doc)).chapters[0].blocks[0]
    assert stanza.kind == "stanza"
    assert [plain_text(line) for line in stanza.lines] == ["El faro duerme", "y la piedra lo sabe,", "pero nadie lo dice."]


@pytest.mark.parametrize("mark", ["***", "* * *", "—", "⁂", "#"])
def test_a_line_of_marks_is_a_scene_break(mark):
    doc = Document()
    doc.add_heading("Uno", 1)
    for text in ("Antes.", mark, "Después."):
        doc.add_paragraph(text)
    assert kinds(read(save(doc)).chapters[0]) == ["paragraph", "scene-break", "paragraph"]


def test_an_image_is_left_out_with_a_warning(tmp_path):
    from PIL import Image
    png = io.BytesIO()
    Image.new("RGB", (4, 4)).save(png, "PNG")
    doc = Document()
    doc.add_heading("Uno", 1)
    doc.add_paragraph("Antes.")
    doc.add_picture(io.BytesIO(png.getvalue()))
    doc.add_paragraph("Después.")
    book = read(save(doc))
    assert "images" in book.warnings
    assert kinds(book.chapters[0]) == ["paragraph", "paragraph"]


def test_no_word_is_lost_whatever_the_structure():
    doc = Document()
    doc.add_paragraph("alfa")
    doc.add_heading("beta", 1)
    doc.add_paragraph("gamma", style="List Bullet")
    doc.add_paragraph("delta", style="List Number")
    doc.add_paragraph("epsilon", style="Intense Quote")
    doc.add_heading("zeta", 3)
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text, table.cell(0, 1).text = "eta", "theta"
    doc.add_paragraph("iota")
    text = read(save(doc)).text
    assert [w for w in "alfa beta gamma delta epsilon zeta eta theta iota".split() if w not in text] == []


@pytest.mark.parametrize("data", [b"", b"hola", b"%PDF-1.7", b"PK\x03\x04roto"])
def test_a_file_that_is_not_word_is_refused(data):
    with pytest.raises(InvalidManuscript):
        read(data)


def test_a_zip_that_is_not_word_is_refused():
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("secreto.txt", "texto privado")
    with pytest.raises(InvalidManuscript) as error:
        read(out.getvalue())
    assert "privado" not in str(error.value) and "secreto" not in str(error.value)


def test_a_file_that_grows_too_much_when_opened_is_refused():
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", b"0" * (260 * 1024 * 1024))
    with pytest.raises(InvalidManuscript):
        read(out.getvalue())


def test_an_empty_document_is_refused():
    with pytest.raises(InvalidManuscript):
        read(save(Document()))


def test_reading_writes_nothing_to_disk(monkeypatch):
    import builtins
    real = builtins.open

    def guarded(file, mode="r", *args, **kwargs):
        assert not set(mode) & set("wax+"), f"wrote to disk: {file}"
        return real(file, mode, *args, **kwargs)

    data = novel()
    monkeypatch.setattr(builtins, "open", guarded)
    read(data)


def test_long_lines_broken_by_hand_are_paragraphs_not_verse():
    doc = Document()
    doc.add_heading("Uno", 1)
    p = doc.add_paragraph(paragraph(0))
    p.add_run().add_break(WD_BREAK.LINE)
    p.add_run(paragraph(1))
    assert kinds(read(save(doc)).chapters[0]) == ["paragraph", "paragraph"]


# ── Breaks that Word hides ──────────────────────────────────────────────────────────────────────────


def test_the_rule_that_word_draws_for_three_asterisks_is_a_scene_break():
    """Word turns «***» and Enter into a border under the paragraph before it."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    doc = Document()
    doc.add_heading("Uno", 1)
    before = doc.add_paragraph("Antes.")
    border, bottom = OxmlElement("w:pBdr"), OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "dotted")
    border.append(bottom)
    before._p.get_or_add_pPr().append(border)
    doc.add_paragraph("Después.")
    assert kinds(read(save(doc)).chapters[0]) == ["paragraph", "scene-break", "paragraph"]


def test_a_horizontal_line_is_a_scene_break():
    assert kinds(read(from_markdown("# Uno\n\nAntes.\n\n---\n\nDespués.")).chapters[0]) == ["paragraph", "scene-break", "paragraph"]


def written(*lines, heading="Uno"):
    doc = Document()
    doc.add_heading(heading, 1)
    for line in lines:
        doc.add_paragraph(line)
    return read(save(doc)).chapters[0]


def test_a_blank_line_now_and_then_is_a_pause():
    prose = [paragraph(n) for n in range(6)]
    assert kinds(written(*prose[:4], "", *prose[4:])) == ["paragraph"] * 4 + ["pause"] + ["paragraph"] * 2


def test_blank_lines_between_all_the_paragraphs_mean_nothing():
    prose = [line for n in range(6) for line in (paragraph(n), "")]
    assert kinds(written(*prose)) == ["paragraph"] * 6


def test_blank_lines_around_a_heading_or_at_the_end_mean_nothing():
    prose = [paragraph(n) for n in range(5)]
    assert kinds(written("", "", *prose, "", "")) == ["paragraph"] * 5


def test_a_poem_typed_line_by_line_becomes_stanzas():
    poem = written("El faro duerme", "y la piedra lo sabe,", "pero nadie lo dice.", "", "Once inviernos", "cabe la llave", "en una caja.")
    assert kinds(poem) == ["stanza", "stanza"]
    assert [len(stanza.lines) for stanza in poem.blocks] == [3, 3]


def test_a_short_dialogue_is_not_a_poem():
    assert set(kinds(written("—¿Vienes?", "—No.", "—¿Por qué?", "—Porque es marzo.", "—Ya."))) == {"paragraph"}


def test_a_list_keeps_its_numbers_when_the_file_splits_it():
    book = read(from_markdown("# Uno\n\nTexto.\n\n1. Alfa.\n2. Beta.\n\nCorte.\n\n3. Gamma.\n4. Delta."))
    lists = [b for b in book.chapters[0].blocks if b.kind == "numbers"]
    assert [(b.start, len(b.items)) for b in lists] == [(1, 2), (3, 2)]


def test_neighbouring_pieces_of_a_list_are_one_list():
    """LibreOffice writes each item as a list of its own."""
    from maqueta_tu_libro.manuscript import Block
    from maqueta_tu_libro.reader import _join_lists
    pieces = [Block("numbers", items=((),)), Block("numbers", items=((),)), Block("paragraph"), Block("numbers", items=((),))]
    assert [(b.kind, len(b.items)) for b in _join_lists(pieces)] == [("numbers", 2), ("paragraph", 0), ("numbers", 1)]


@pytest.mark.parametrize("data,code", [(b"hola", "not-word"), (save(Document()), "empty")])
def test_a_refusal_carries_a_code_for_the_screen(data, code):
    with pytest.raises(InvalidManuscript) as error:
        read(data)
    assert error.value.code == code
