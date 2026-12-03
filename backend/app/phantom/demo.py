"""Read-only demo: every page of the app as static files, so it can be hosted anywhere with no server and no keys.

    python -m app.phantom.demo ../frontend/public/demo

The answers come from the real API, called on a fresh database filled from seed/phantom_seed.json.gz. That file is what the
repository already publishes: no accounts, no article bodies. Questions, hunts and edits are switched off in the demo build.
"""

from __future__ import annotations

import os
import re
import sys
import tempfile
from pathlib import Path


def file_name(path: str) -> str:
    """Same rule as demoFile() in frontend/src/services/phantom.ts."""
    return re.sub(r"[^A-Za-z0-9-]", "_", path.lstrip("/")) + ".json"


def paths(project_ids: list, countries: list) -> list:
    """Every GET the front end can make."""
    return (["/summary", "/projects", "/projects?limit=1000", "/signals", "/power", "/model", "/timeline", "/backtest", "/merge-candidates", "/autopilot",
             "/developers?min_projects=1&limit=300", "/developers?min_projects=3&limit=300"]
            + [f"/projects?country={c}" for c in countries] + [f"/power?country={c}" for c in countries]
            + [f"/who-to-call?segment={s}&limit=8" for s in ("power", "electrical", "cooling")]
            + [f"/projects/{i}" for i in project_ids])


def write(client, out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)

    def get(path):
        r = client.get(f"/api/v1/phantom{path}")
        if r.status_code != 200:
            raise RuntimeError(f"{path} answered {r.status_code}")   # a half-empty demo must not be published
        return r
    ids = [p["id"] for p in get("/projects?limit=1000").json()["projects"]]
    todo = paths(ids, list(get("/summary").json()["by_country"]))
    for p in todo:
        (out / file_name(p)).write_bytes(get(p).content)
    (out / "export.xlsx").write_bytes(get("/export.xlsx").content)
    (out / "projects.csv").write_bytes(get("/export/projects.csv").content)
    return len(todo) + 2


if __name__ == "__main__":
    target = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        os.environ.update(DATABASE_URL=f"sqlite:///{Path(tmp, 'demo.db').as_posix()}", MOCK_MODE="true", PHANTOM_AUTO_SEED="true")
        from fastapi.testclient import TestClient

        from app.database import engine
        from app.main import app
        with TestClient(app) as client:      # runs the startup that creates and seeds the tables
            print(f"wrote {write(client, target)} files to {target}")
        engine.dispose()
