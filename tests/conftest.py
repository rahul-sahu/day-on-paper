import pytest


@pytest.fixture(autouse=True)
def _never_open_windows(monkeypatch):
    """Tests must not pop open a PDF viewer on a developer's machine."""
    from dayonpaper import deliver
    monkeypatch.setattr(deliver, "open_file", lambda path: False)
