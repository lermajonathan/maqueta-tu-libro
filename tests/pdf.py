"""Reads a PDF back, the way a printer's preflight would."""
import io
import re
from collections import Counter

import pikepdf
import pypdfium2

MM = 72 / 25.4


class Pdf:
    def __init__(self, data: bytes):
        self.raw = pikepdf.open(io.BytesIO(data))
        self._view = pypdfium2.PdfDocument(data)
        self.pages = [self._text(i) for i in range(len(self._view))]

    def _text(self, index: int) -> str:
        return self._view[index].get_textpage().get_text_bounded().replace("\r\n", "\n").replace("\x02", "")  # \x02: a word split by the line

    def words(self) -> str:
        """All the text, with the words that a line break split put back together."""
        return re.sub(r"(-|\u00ad|\ufffe|\u2010)\n", "", "\n".join(self.pages))

    def page_of(self, needle: str) -> int:
        """1-based page where the text shows, 0 if it does not."""
        flat = [re.sub(r"\s+", " ", re.sub(r"(-|\u00ad|\ufffe|\u2010)\n", "", p)) for p in self.pages]
        return next((n for n, p in enumerate(flat, 1) if needle in p), 0)

    def box(self, name: str, index: int = 0) -> tuple[float, float]:
        x0, y0, x1, y1 = map(float, self.raw.pages[index].obj[name])
        return round((x1 - x0) / MM, 1), round((y1 - y0) / MM, 1)

    def ink(self) -> Counter:
        """Every colour that the pages set, as written in the file."""
        found: Counter = Counter()
        for page in self.raw.pages:
            space = {"stroke": "", "fill": ""}
            for operands, operator in pikepdf.parse_content_stream(page):
                op, values = str(operator), tuple(str(o) for o in operands)
                if op in ("CS", "cs"):
                    space["stroke" if op == "CS" else "fill"] = values[0]
                elif op in ("SCN", "scn", "SC", "sc"):
                    found[(space["stroke" if op.isupper() else "fill"], *values)] += 1
                elif op in ("rg", "RG", "k", "K", "g", "G"):
                    found[(op, *values)] += 1
        return found

    def fonts(self) -> dict[str, bool]:
        """Font name → whether the file is inside the PDF."""
        out = {}
        for page in self.raw.pages:
            for font in page.obj.Resources.get("/Font", {}).values():
                inner = font.DescendantFonts[0] if "/DescendantFonts" in font else font
                descriptor = inner.get("/FontDescriptor", {})
                out[str(font.BaseFont).split("+")[-1]] = any(k in descriptor for k in ("/FontFile", "/FontFile2", "/FontFile3"))
        return out

    def text_edges(self, index: int) -> tuple[float, float, float, float]:
        """Distance in mm from the text to the left, bottom, right and top edges of the trimmed page."""
        page = self._view[index].get_textpage()
        boxes = [page.get_charbox(i) for i in range(page.count_chars()) if page.get_text_range(i, 1).strip()]
        x0, y0, x1, y1 = map(float, self.raw.pages[index].obj["/TrimBox"])
        return (min(b[0] for b in boxes) - x0) / MM, (min(b[1] for b in boxes) - y0) / MM, (x1 - max(b[2] for b in boxes)) / MM, (y1 - max(b[3] for b in boxes)) / MM

    def _rects(self, index: int, needle: str) -> list[tuple[float, float, float, float]]:
        page = self._view[index].get_textpage()
        found = page.search(needle).get_next()
        assert found, f"{needle!r} is not on page {index + 1}"
        return [page.get_charbox(i) for i in range(found[0], found[0] + found[1]) if page.get_text_range(i, 1).strip()]

    def folio(self, index: int) -> str:
        """What is written in the bottom margin."""
        page, foot = self._view[index].get_textpage(), float(self.raw.pages[index].obj["/TrimBox"][1]) + 16 * MM
        return "".join(page.get_text_range(i, 1) for i in range(page.count_chars()) if page.get_charbox(i)[3] < foot).strip()

    def edges_of(self, index: int, needle: str) -> tuple[float, float, float, float]:
        """Distance in mm from a piece of text to the left, bottom, right and top edges of the trimmed page."""
        boxes = self._rects(index, needle)
        x0, y0, x1, y1 = map(float, self.raw.pages[index].obj["/TrimBox"])
        return (min(b[0] for b in boxes) - x0) / MM, (min(b[1] for b in boxes) - y0) / MM, (x1 - max(b[2] for b in boxes)) / MM, (y1 - max(b[3] for b in boxes)) / MM

    def gap_above(self, needle: str) -> float:
        """Distance in mm between a line and the one before it on the same page."""
        index = next(i for i, text in enumerate(self.pages) if needle in text)
        page = self._view[index].get_textpage()
        base = self._rects(index, needle)[0][1]
        above = [page.get_charbox(i)[1] for i in range(page.count_chars()) if page.get_text_range(i, 1) in "aeou"]
        return (min(y for y in above if y > base + 5) - base) / MM

    def largest_hole(self, index: int, top: float, bottom: float) -> float:
        """The widest empty strip, in mm, between two lines of the text block or between the last one and its end. The margins come in mm."""
        page = self._view[index].get_textpage()
        _, y0, _, y1 = map(float, self.raw.pages[index].obj["/TrimBox"])
        lines = {page.get_charbox(i)[1] for i in range(page.count_chars()) if page.get_text_range(i, 1) in "aeou"}
        lines = sorted((y for y in lines if y0 + bottom * MM <= y <= y1 - top * MM), reverse=True)
        return max(a - b for a, b in zip(lines, [*lines[1:], y0 + bottom * MM], strict=True)) / MM
