"""Word files for the tests, built in memory. The prose is written for them; no real manuscript is used."""
import io
import subprocess

from docx import Document
from docx.enum.text import WD_BREAK

SENTENCES = (
    "La llave llevaba once inviernos en una caja de galletas, debajo de los recibos.",
    "Mi hermano contaba en voz alta los escalones que faltaban para llegar a la puerta.",
    "Desde el muelle se veía la torre, y detrás de la torre una nube del color del estaño.",
    "Nadie preguntó por qué volvíamos en marzo, cuando la marea deja ver el camino de piedra.",
)


def paragraph(seed: int, sentences: int = 6) -> str:
    return " ".join(SENTENCES[(seed + i) % len(SENTENCES)] for i in range(sentences))


def from_markdown(text: str) -> bytes:
    """A .docx with real Word footnotes, which python-docx cannot write."""
    return subprocess.run(["pandoc", "-f", "markdown", "-t", "docx", "-o", "-"], input=text.encode(), capture_output=True, check=True).stdout


def save(document) -> bytes:
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def novel(chapters: int = 3, paragraphs: int = 12) -> bytes:
    parts = ["---\ntitle: La casa del faro\nauthor: Nora Villalba\n---\n"]
    notes = []
    for c in range(chapters):
        parts.append(f"# Capítulo de prueba {c + 1}\n")
        for p in range(paragraphs):
            text = paragraph(c + p)
            if p == 1:
                notes.append(f"[^{c + 1}]: Nota de la prueba número {c + 1}, con una palabra en *cursiva*.\n")
                text += f" Aquí se llama a la nota {c + 1}.[^{c + 1}]"
            parts.append(text + "\n")
    return from_markdown("\n".join(parts + notes))


__all__ = ["Document", "WD_BREAK", "from_markdown", "novel", "paragraph", "save"]
