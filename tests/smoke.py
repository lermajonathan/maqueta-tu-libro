"""Asks a running server for one book: python tests/smoke.py http://127.0.0.1:8080"""
import base64
import json
import sys
import time
import urllib.error
import urllib.request

from manuscripts import novel


def ask(url: str, data: bytes | None = None) -> dict:
    with urllib.request.urlopen(urllib.request.Request(url, data, {"Content-Type": "application/json"}), timeout=60) as answer:
        return json.load(answer)


def wait(url: str) -> None:
    for _ in range(30):
        try:
            return ask(f"{url}/health") and None
        except (urllib.error.URLError, ConnectionError):
            time.sleep(1)
    sys.exit("The server did not start.")


if __name__ == "__main__":
    wait(sys.argv[1])
    with urllib.request.urlopen(sys.argv[1], timeout=10) as page:
        assert b"Maqueta tu libro" in page.read(), "The screens are not in the container"
    book = ask(f"{sys.argv[1]}/api/book", json.dumps({"docx": base64.b64encode(novel()).decode()}).encode())
    assert base64.b64decode(book["pdf"]).startswith(b"%PDF-1.6") and book["pages"] == 20, book["pages"]
    print(f"A book of {book['pages']} pages")
