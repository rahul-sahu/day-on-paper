"""`dayonpaper tool`: the server's tools from a terminal, for a skill installed without its server."""
import json
import re
from pathlib import Path

import pytest

from dayonpaper import cli, config, server

HERE = Path(__file__).parent


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CONFIG_PATH", tmp_path / ".dayonpaper" / "config.toml")
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path / "out"))
    return tmp_path


def test_every_mcp_tool_can_be_run_from_the_terminal():
    src = Path(server.__file__).read_text()
    assert set(re.findall(r"@mcp\.tool\(\)\ndef (\w+)", src)) == set(server.TOOLS)


def test_lists_tools_and_rejects_unknown_ones(capsys):
    assert cli.main(["tool"]) == 0 and "render_newspaper" in capsys.readouterr().out
    assert cli.main(["tool", "nope"]) == 2 and "No tool named 'nope'" in capsys.readouterr().err


def test_first_run_asks_the_setup_questions(home, capsys):
    assert cli.main(["tool", "get_reader_profile"]) == 0
    assert json.loads(capsys.readouterr().out)["setup_needed"] is True


def test_answers_from_a_file_are_saved(home, capsys):
    args = home / "answers.json"
    args.write_text(json.dumps({"name": "D'Arcy", "city": "Seattle, WA", "latitude": 47.6, "longitude": -122.3,
                                "interests": ["music"], "puzzles": ["chess"], "quote_style": "mix"}))
    assert cli.main(["tool", "save_reader_profile", f"@{args}"]) == 0
    assert json.loads(capsys.readouterr().out)["profile"]["reader"] == "D'Arcy"


def test_renders_an_edition_from_a_file(home, capsys):
    args = home / "edition.json"
    args.write_text(json.dumps({"edition": json.loads((HERE.parent / "examples" / "sample_edition.json").read_text())}))
    assert cli.main(["tool", "render_newspaper", f"@{args}"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["ok"] and Path(out["html_path"]).exists()


def test_bad_input_is_explained(home, capsys):
    assert cli.main(["tool", "get_daily_quote", "{not json"]) == 2
    assert "Couldn't read the arguments" in capsys.readouterr().err
    assert cli.main(["tool", "get_daily_quote", '{"feeling": "good"}']) == 2
    assert "Wrong arguments for get_daily_quote" in capsys.readouterr().err
    assert cli.main(["tool", "render_newspaper", '{"edition": {}}']) == 1  # validation errors, as over MCP
    assert json.loads(capsys.readouterr().out)["ok"] is False


def test_show_newspaper_prints_where_the_pdf_is(home, capsys, monkeypatch):
    monkeypatch.setattr(server, "_edition_path", lambda p: Path(p))
    monkeypatch.setattr("dayonpaper.deliver.page_images", lambda p: [b"png1", b"png2"])
    assert cli.main(["tool", "show_newspaper", json.dumps({"pdf_path": str(home / "today.pdf")})]) == 0
    out = capsys.readouterr().out
    assert "2 pages" in out and "today.pdf" in out
