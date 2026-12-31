"""Receives a Word file, answers with a book and keeps nothing.

Each book is made in a process of its own, which ends with it: the manuscript leaves the memory of the machine when the
answer goes out. There is no database, no session, no log of visits, and no message that quotes the manuscript.

The file travels inside a JSON body. A form upload would be simpler, but the libraries that read forms put large files in a
temporary folder, and a title in the address of the request would end up in somebody's log.
"""
import base64
import binascii
import json
import logging
import multiprocessing
import os
import signal
import tempfile
import threading
from collections.abc import Callable
from pathlib import Path

from anyio import to_thread
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, Response, StreamingResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from .book import Settings, compose, kept_chapters
from .reader import InvalidManuscript, read

SCREENS = Path(__file__).parent / "web"
MAX_BODY_BYTES = 4_500_000  # what our host lets through in one request; the browser sends the Word without its pictures
PIECE_BYTES = 256 * 1024
MAX_SECONDS = 90
MAX_AT_ONCE = int(os.environ.get("MAX_AT_ONCE", "2"))
UVICORN = {"host": "0.0.0.0", "port": int(os.environ.get("PORT", "8080")), "access_log": False, "server_header": False, "log_level": "warning"}

log = logging.getLogger(__name__)
processes = multiprocessing.get_context("forkserver")
processes.set_forkserver_preload(["maqueta_tu_libro.book", "maqueta_tu_libro.reader"])


class Refusal(Exception):
    def __init__(self, status: int, code: str):
        self.status, self.code = status, code


class _Seats:
    """How many books are being made. A book that does not fit is refused, never queued."""

    def __init__(self):
        self._taken, self._lock = 0, threading.Lock()

    def __enter__(self):
        with self._lock:
            if self._taken >= MAX_AT_ONCE:
                raise Refusal(503, "busy")
            self._taken += 1

    def __exit__(self, *_):
        with self._lock:
            self._taken -= 1


seats = _Seats()


# ── The screens ──────────────────────────────────────────────────────────────────────────────────────


POLICY = "; ".join((
    "default-src 'none'",
    "script-src 'self'", "worker-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' blob:",
    "connect-src 'self'",  # the manuscript cannot be sent to any other place, not even by mistake
    "form-action 'none'", "base-uri 'none'", "frame-ancestors 'none'",
))
SAFE = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"}


class Screens(StaticFiles):
    """The files in `assets/` carry their version in the name and are kept for ever. The rest are sent whole every time: the date
    and the size, which is how browsers ask whether a file changed, are the same in all of our versions once they are deployed."""

    def is_not_modified(self, response_headers, request_headers) -> bool:
        return False

    async def get_response(self, path: str, scope):
        answer = await super().get_response(path, scope)
        versioned = path.startswith("assets/")
        answer.headers.update({**SAFE, "Content-Security-Policy": POLICY, "Cache-Control": "public, max-age=31536000, immutable" if versioned else "no-cache"})
        if not versioned:
            del answer.headers["etag"], answer.headers["last-modified"]
        return answer


# ── Requests ────────────────────────────────────────────────────────────────────────────────────────


async def make_book(request: Request) -> Response:
    try:
        docx, settings = _order(await _body(request))
        with seats:
            return _in_pieces(await to_thread.run_sync(_in_a_process, _work, docx, settings))
    except Refusal as refusal:
        return _answer(refusal.status, {"error": refusal.code})


async def health(_request: Request) -> JSONResponse:
    return _answer(200, {"ok": True})


async def not_found(_request: Request, _error: Exception) -> JSONResponse:
    return _answer(404, {"error": "not-found"})


async def not_allowed(_request: Request, _error: Exception) -> JSONResponse:
    return _answer(405, {"error": "not-allowed"})


def _answer(status: int, content: dict) -> JSONResponse:
    headers = {"Cache-Control": "no-store", **SAFE}
    if status == 503:
        headers["Retry-After"] = "15"
    return JSONResponse(content, status, headers)


def _in_pieces(book: dict) -> StreamingResponse:
    """The same answer, sent little by little: hosts limit the size of what is sent whole, and a long book could pass it."""
    whole = json.dumps(book, ensure_ascii=False).encode()
    pieces = (whole[at:at + PIECE_BYTES] for at in range(0, len(whole), PIECE_BYTES))
    return StreamingResponse(pieces, 200, {"Cache-Control": "no-store", **SAFE}, media_type="application/json")


async def _body(request: Request) -> bytes:
    """Reads by pieces and stops as soon as there is too much, whatever the request said about its size."""
    received = bytearray()
    async for piece in request.stream():
        received += piece
        if len(received) > MAX_BODY_BYTES:
            raise Refusal(413, "too-large")
    return bytes(received)


def _order(body: bytes) -> tuple[bytes, Settings]:
    try:
        order = json.loads(body)
        docx, wanted = order["docx"], order.get("settings", {})
        texts = {name: wanted.get(name, "") for name in ("title", "author", "credits")}
        not_chapters = wanted.get("notChapters", [])
        if not all(isinstance(t, str) for t in (docx, *texts.values())) or not all(type(n) is int for n in not_chapters):
            raise TypeError
        return base64.b64decode(docx, validate=True), Settings(size=wanted.get("size", "a5"), not_chapters=frozenset(not_chapters), **texts)
    except (ValueError, TypeError, KeyError, AttributeError, binascii.Error):
        raise Refusal(400, "bad-request") from None


# ── The process that makes one book ─────────────────────────────────────────────────────────────────


def _work(docx: bytes, settings: Settings) -> dict:
    manuscript = read(docx)
    book = compose(manuscript, settings)
    pages = dict(zip(kept_chapters(manuscript.chapters, settings.not_chapters), (page for _, page in book.chapters), strict=True))
    return {
        "title": settings.title or manuscript.title, "author": settings.author or manuscript.author, "pages": book.pages,
        "chapters": [{"title": c.title_text, "page": pages.get(n)} for n, c in enumerate(manuscript.chapters)],
        "warnings": sorted(book.warnings), "pdf": base64.b64encode(book.pdf).decode(),
    }


def _in_a_process(work: Callable, docx: bytes, settings: Settings) -> dict:
    """The engine unpacks our typefaces in a temporary folder. It belongs to this book and goes with it, even if the book is stopped."""
    with tempfile.TemporaryDirectory(prefix="maqueta-", ignore_cleanup_errors=True) as folder:
        return _run(folder, work, docx, settings)


def _run(folder: str, work: Callable, docx: bytes, settings: Settings) -> dict:
    ours, theirs = processes.Pipe(duplex=False)
    process = processes.Process(target=_child, args=(theirs, folder, work, docx, settings), daemon=True)
    process.start()
    theirs.close()
    try:
        if not ours.poll(MAX_SECONDS):
            raise Refusal(504, "too-slow")
        status, result = ours.recv()
    except EOFError:
        log.error("A book was not finished: its process ended.")
        raise Refusal(500, "failed") from None
    finally:
        _end(process)
        ours.close()
    if status != 200:
        raise Refusal(status, result)
    return result


def _child(channel, folder: str, work: Callable, docx: bytes, settings: Settings) -> None:
    os.setsid()  # so that stopping this process also stops pandoc
    tempfile.tempdir = os.environ["TMPDIR"] = folder
    logging.disable(logging.CRITICAL)
    try:
        channel.send((200, work(docx, settings)))
    except InvalidManuscript as error:
        channel.send((504 if error.code == "too-slow" else 422, error.code))
    except Exception as error:  # the message could quote the manuscript: only its type goes out
        logging.disable(logging.NOTSET)
        log.error("A book failed: %s", type(error).__name__)
        channel.send((500, "failed"))
    finally:
        channel.close()


def _end(process) -> None:
    process.join(0.2)
    if process.is_alive():
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            process.kill()  # it had not opened its own group yet
        process.join()
    process.close()


def create_app(screens: Path = SCREENS) -> Starlette:
    routes = [Route("/api/book", make_book, methods=["POST"]), Route("/health", health)]
    if screens.is_dir():
        routes.append(Mount("/", Screens(directory=screens, html=True)))
    return Starlette(routes=routes, exception_handlers={404: not_found, 405: not_allowed})


app = create_app()


def main() -> None:
    import uvicorn
    uvicorn.run(app, **UVICORN)


if __name__ == "__main__":
    main()
