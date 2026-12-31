"""The server: what it answers, and above all what it does not keep."""
import base64
import io
import json
import logging
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest
from starlette.testclient import TestClient

from manuscripts import Document, novel, save
from maqueta_tu_libro import server
from maqueta_tu_libro.reader import read
from pdf import Pdf

SECRET = "ornitorrinco"
PIXEL = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


@pytest.fixture(scope="module")
def client():
    with TestClient(server.app, raise_server_exceptions=False) as c:
        yield c


def order(docx: bytes, **settings) -> dict:
    return {"docx": base64.b64encode(docx).decode(), "settings": settings}


def secret_book() -> bytes:
    doc = Document()
    doc.add_heading(f"Capítulo {SECRET}", 1)
    doc.add_paragraph(f"El {SECRET} duerme.")
    return save(doc)


def without_its_pictures(docx: bytes) -> bytes:
    """What the browser sends: the package without the files of the pictures."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(docx)) as package, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as lean:
        for entry in package.infolist():
            if not entry.filename.startswith(("word/media/", "docProps/thumbnail")):
                lean.writestr(entry, package.read(entry))
    return out.getvalue()


# ── What it answers ─────────────────────────────────────────────────────────────────────────────────


def test_a_word_file_comes_back_as_a_book(client):
    answer = client.post("/api/book", json=order(novel(chapters=2)))
    assert answer.status_code == 200
    book = answer.json()
    pdf = Pdf(base64.b64decode(book["pdf"]))
    assert book["pages"] == len(pdf.pages)
    assert (book["title"], book["author"], book["warnings"]) == ("La casa del faro", "Nora Villalba", [])
    assert [c["title"] for c in book["chapters"]] == ["Capítulo de prueba 1", "Capítulo de prueba 2"]
    assert all(c["page"] % 2 for c in book["chapters"])


def test_a_chapter_that_was_unchecked_is_still_listed_so_it_can_come_back(client):
    book = client.post("/api/book", json=order(novel(chapters=3), notChapters=[1], size="novel", title="Otro", author="Alguien", credits="© 2027")).json()
    assert [c["page"] is None for c in book["chapters"]] == [False, True, False]
    assert (book["title"], book["author"]) == ("Otro", "Alguien")
    assert Pdf(base64.b64decode(book["pdf"])).box("/TrimBox") == (140, 210)


@pytest.mark.parametrize("body,status,code", [
    (order(b"hola"), 422, "not-word"),
    (order(save(Document())), 422, "empty"),
    ({"docx": "%%%"}, 400, "bad-request"),
    ({}, 400, "bad-request"),
    ([1], 400, "bad-request"),
    ({**order(novel(1)), "settings": {"size": "postal"}}, 400, "bad-request"),
    ({**order(novel(1)), "settings": {"notChapters": ["x"]}}, 400, "bad-request"),
    ({**order(novel(1)), "settings": {"title": 7}}, 400, "bad-request"),
])
def test_what_it_cannot_do_has_a_code(client, body, status, code):
    answer = client.post("/api/book", json=body)
    assert (answer.status_code, answer.json()) == (status, {"error": code})


def test_a_word_whose_pictures_stayed_in_the_browser_gives_the_same_book():
    doc = Document()
    doc.add_heading("La casa", 1)
    doc.add_paragraph("Antes de la foto había una puerta.")
    doc.add_picture(io.BytesIO(PIXEL))
    doc.add_paragraph("Después de la foto quedó la pared.")
    whole, lean = read(save(doc)), read(without_its_pictures(save(doc)))
    assert (whole.warnings, lean.warnings) == ({"images"}, frozenset())
    assert lean.chapters == whole.chapters


def test_a_request_fits_in_what_the_host_lets_through():
    assert server.MAX_BODY_BYTES == 4_500_000


def test_the_book_travels_in_pieces_so_that_no_host_measures_it_whole(client):
    with client.stream("POST", "/api/book", json=order(novel(chapters=2))) as answer:
        assert "content-length" not in answer.headers
        assert answer.headers["content-type"] == "application/json"
        book = json.loads(answer.read())
    assert base64.b64decode(book["pdf"]).startswith(b"%PDF")


def test_a_file_that_is_too_large_is_refused_before_reading_it_all(client, monkeypatch):
    monkeypatch.setattr(server, "MAX_BODY_BYTES", 1000)
    sent = []

    def body():
        for _ in range(50):
            sent.append(1)
            yield b"x" * 100

    answer = client.post("/api/book", content=body())
    assert (answer.status_code, answer.json()) == (413, {"error": "too-large"})
    assert client.post("/api/book", content=b"x" * 2000).status_code == 413


def test_a_book_that_takes_too_long_is_stopped(client, monkeypatch):
    monkeypatch.setattr(server, "MAX_SECONDS", 0.05)
    answer = client.post("/api/book", json=order(novel(chapters=8, paragraphs=30)))
    assert (answer.status_code, answer.json()) == (504, {"error": "too-slow"})


def test_when_every_seat_is_taken_it_says_so(client, monkeypatch):
    monkeypatch.setattr(server, "MAX_AT_ONCE", 0)
    answer = client.post("/api/book", json=order(novel(1)))
    assert (answer.status_code, answer.json()) == (503, {"error": "busy"})
    assert answer.headers["retry-after"]


def test_the_seat_is_free_again_after_a_failure(client, monkeypatch):
    monkeypatch.setattr(server, "MAX_AT_ONCE", 1)
    for _ in range(3):
        assert client.post("/api/book", json=order(b"hola")).status_code == 422
    assert client.post("/api/book", json=order(novel(1))).status_code == 200


def test_health_says_nothing_but_ok(client):
    assert client.get("/health").json() == {"ok": True}


# ── What it does not keep ───────────────────────────────────────────────────────────────────────────


def test_no_answer_can_be_stored_on_the_way(client):
    for answer in (client.post("/api/book", json=order(novel(1))), client.post("/api/book", json=order(b"hola")), client.get("/health"), client.get("/nada")):
        assert answer.headers["cache-control"] == "no-store"
        assert "set-cookie" not in answer.headers


def test_two_books_do_not_meet(client):
    client.post("/api/book", json=order(secret_book()))
    other = client.post("/api/book", json=order(novel(1))).json()
    assert SECRET not in Pdf(base64.b64decode(other["pdf"])).words()


def test_nothing_of_the_book_reaches_the_logs(client, caplog, capfd, monkeypatch):
    caplog.set_level(logging.DEBUG)
    client.post("/api/book", json=order(secret_book(), title=SECRET, author=SECRET))
    client.post("/api/book", json=order(b"PK" + SECRET.encode()))
    client.post("/api/book", json={**order(secret_book()), "settings": {"title": [SECRET]}})
    monkeypatch.setattr(server, "_work", _explode)
    broken = client.post("/api/book", json=order(secret_book()))
    assert (broken.status_code, broken.json()) == (500, {"error": "failed"})
    out, err = capfd.readouterr()
    assert SECRET not in caplog.text + out + err
    assert "testclient" not in caplog.text + out + err, "the address of the visitor"


def _explode(docx, settings):
    raise RuntimeError(f"algo falló con {SECRET}")


def test_the_start_command_turns_off_the_log_of_visits():
    assert server.UVICORN["access_log"] is False


@pytest.mark.skipif(not shutil.which("strace"), reason="needs strace")
def test_the_system_confirms_that_nothing_of_the_book_is_written_to_disk(tmp_path):
    """Watches every process of a whole conversion, pandoc included, and looks at each file that is opened to write."""
    script = tmp_path / "one_book.py"
    script.write_text(
        "import base64, sys\n"
        "from starlette.testclient import TestClient\n"
        "from maqueta_tu_libro import server\n"
        "if __name__ == '__main__':\n"
        "    with TestClient(server.app) as c:\n"
        "        body = {'docx': base64.b64encode(sys.stdin.buffer.read()).decode()}\n"
        "        assert c.post('/api/book', json=body).status_code == 200\n"
    )
    trace = tmp_path / "trace"
    root = Path(__file__).parents[1]
    done = subprocess.run(
        ["strace", "-f", "-qq", "-y", "-s", "400", "-e", "trace=write,pwrite64,writev,sendfile,copy_file_range", "-o", str(trace), sys.executable, str(script)],
        input=secret_book(), capture_output=True, env={"PATH": "/usr/local/bin:/usr/bin:/bin", "PYTHONPATH": str(root / "src"), "HOME": str(tmp_path), "PYTHONDONTWRITEBYTECODE": "1"},
    )
    assert done.returncode == 0, done.stderr.decode()[-800:]
    writes = re.findall(r'\w+\(\d+<(/[^>]+)>, (.*)', trace.read_text(errors="replace"))
    known = re.compile(r"^/dev/|^/proc/\d+/task/\d+/comm$|/maqueta-[^/]+/weasyprint-|fontconfig")  # devices, thread names, our typefaces
    ours = [(path, data) for path, data in writes if not known.search(path) and not data.startswith('"blat"')]  # Python tries the folder with that word
    assert writes and not ours, f"written during a conversion: {ours[:3]}"
    assert SECRET not in "".join(data for path, data in writes if not path.startswith("/dev/"))


def test_nothing_is_left_in_the_temporary_folder(client, monkeypatch, tmp_path):
    import tempfile
    client.post("/api/book", json=order(novel(1)))  # the helper that starts the processes makes its own folder once
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    assert client.post("/api/book", json=order(novel(1))).status_code == 200
    monkeypatch.setattr(server, "MAX_SECONDS", 1.5)
    assert client.post("/api/book", json=order(novel(chapters=12, paragraphs=60))).status_code == 504
    assert list(tmp_path.iterdir()) == []
