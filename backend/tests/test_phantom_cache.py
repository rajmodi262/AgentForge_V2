"""Read endpoints are cached, and the cache refreshes as soon as the project data changes."""
from app.api import phantom as api
from app.phantom.models import PhProject


def test_project_list_cache_refreshes_when_a_project_is_added_or_changed(client, db_session):
    api._CACHE.clear()
    db_session.add(PhProject(name="First", country="India", capacity_mw=100, reality_score=0.5, stage=1)); db_session.commit()
    url = "/api/v1/phantom/projects"
    assert client.get(url).json()["total"] == 1
    assert any(k[0] == "projects" for k in api._CACHE)                     # second call can be served from memory
    db_session.add(PhProject(name="Second", country="India", capacity_mw=50, reality_score=0.2, stage=0)); db_session.commit()
    assert client.get(url).json()["total"] == 2                            # new row: stamp changed, answer rebuilt
    p = db_session.query(PhProject).filter_by(name="First").one(); p.reality_score = 0.9; db_session.commit()
    assert client.get(url).json()["projects"][0]["reality_score"] == 0.9   # edited row: refreshed too
