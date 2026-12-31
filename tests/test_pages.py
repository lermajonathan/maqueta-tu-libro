"""The screens, as the server hands them out. The browser itself is told not to send the manuscript anywhere else."""
import pytest
from starlette.testclient import TestClient

from maqueta_tu_libro.server import create_app


@pytest.fixture
def site(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><title>Maqueta tu libro</title>")
    (tmp_path / "assets" / "index-abc123.js").write_text("1")
    (tmp_path / "theme.js").write_text("1")
    return TestClient(create_app(tmp_path), raise_server_exceptions=False)


def rules(answer) -> dict[str, str]:
    return dict(rule.strip().split(" ", 1) for rule in answer.headers["content-security-policy"].split(";"))


def test_the_address_opens_the_screens(site):
    answer = site.get("/")
    assert answer.status_code == 200 and "Maqueta tu libro" in answer.text


def test_the_browser_may_only_talk_to_this_server(site):
    policy = rules(site.get("/"))
    assert policy["default-src"] == "'none'"
    assert policy["connect-src"] == "'self'"
    assert policy["form-action"] == "'none'"
    assert policy["frame-ancestors"] == "'none'"
    assert not any("http" in value or "*" in value for value in policy.values())
    assert policy["script-src"] == "'self'"


def test_every_page_and_file_carries_the_same_protection(site):
    for path in ("/", "/theme.js", "/assets/index-abc123.js"):
        headers = site.get(path).headers
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["referrer-policy"] == "no-referrer"
        assert "content-security-policy" in headers


def test_only_files_with_a_version_in_their_name_are_remembered(site):
    assert site.get("/").headers["cache-control"] == "no-cache"
    assert site.get("/theme.js").headers["cache-control"] == "no-cache"
    assert "immutable" in site.get("/assets/index-abc123.js").headers["cache-control"]


def test_an_address_that_does_not_exist_says_so(site):
    answer = site.get("/nada")
    assert (answer.status_code, answer.json()) == (404, {"error": "not-found"})


def test_no_page_leaves_a_cookie(site):
    assert "set-cookie" not in site.get("/").headers


def test_the_engine_works_without_the_screens(tmp_path):
    client = TestClient(create_app(tmp_path / "missing"), raise_server_exceptions=False)
    assert client.get("/health").json() == {"ok": True}
    assert client.get("/").status_code == 404
