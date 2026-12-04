"""One-container deploy: the backend serves the built pages, keeps API 404s as JSON, and never serves files outside the build."""
import importlib

from fastapi.testclient import TestClient


def test_built_frontend_is_served_next_to_the_api(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "story.html").write_text("<html>story</html>")
    (tmp_path.parent / "secret.txt").write_text("nope")
    monkeypatch.setenv("FRONTEND_DIST", str(tmp_path))
    import app.main as main
    main = importlib.reload(main)
    try:
        c = TestClient(main.app)
        assert c.get("/").text == "<html>app</html>"
        assert c.get("/story.html").text == "<html>story</html>"
        assert c.get("/phantom/power").text == "<html>app</html>"          # app routes fall back to the app
        assert c.get("/assets/missing.js").status_code == 404               # a missing file is not the app page
        assert c.get("/api/v1/nope").status_code == 404
        assert c.get("/health").headers["content-type"].startswith("application/json")        # API routes still win
        assert "nope" not in c.get("/..%2Fsecret.txt").text                # nothing outside the build folder
    finally:
        monkeypatch.delenv("FRONTEND_DIST")
        importlib.reload(main)
