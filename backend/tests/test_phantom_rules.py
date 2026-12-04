"""Rules added on 4 Dec after the six-person test: each case is a row that was once wrong in the tracker."""
from datetime import datetime, timezone

from app.phantom import merge as M
from app.phantom.power import dossier
from app.phantom.resolve import _GLUED, about_project, resolve
from app.phantom.score import anomalies


def _m(i, name, dev, cap=None, city=None, source=None, title=None):
    return {"id": i, "article_id": f"a{i}", "text_kind": "full", "published": datetime(2026, 1, i, tzinfo=timezone.utc),
            "source": source, "title": title,
            "data": {"project_name": name, "developer": dev, "city": city, "country": "Malaysia", "capacity_mw": cap, "events": []}}


def test_another_developers_news_is_dropped_and_ntt_counts_only_in_capitals():
    assert not about_project("In 2024, NTT launched its NAV1 data centre.", None, "Noida", "Yotta", "LIVE")
    assert about_project("Yotta's Noida campus went live; NTT also has a site nearby.", None, "Noida", "Yotta", "LIVE")


def test_a_quote_that_names_nothing_on_a_page_about_something_else_is_dropped():
    q = "A lawyer expects a chilling effect on operators in Asean."
    assert not about_project(q, "SIN13", "Singapore", "Digital Realty", "BUILDING", title="New rules for Asean data centres")
    assert about_project("Construction of SIN13 is under way.", "SIN13", "Singapore", "Digital Realty", "BUILDING", title="New rules for Asean")


def test_foreign_building_codes_are_not_filed_under_a_borrowed_place():
    assert resolve([_m(1, "Princeton Digital Group TY1", "Princeton Digital Group", 48, "Johor")]) == []
    assert len(resolve([_m(1, "Princeton Digital Group JH1", "Princeton Digital Group", 150, "Johor")])) == 1


def test_ordinals_in_words_and_with_suffixes():
    assert M._ordinals("its 2nd Cyberjaya site") == {2} and M._ordinals("Third Site") == {3} and M._ordinals("40 MW") == set()


def test_one_building_named_once_by_code_and_once_by_order_is_merged():
    ps = resolve([_m(1, "Vantage KUL2", "Vantage Data Centers", 256, "Cyberjaya"),
                  _m(2, "Vantage 2nd Cyberjaya data centre", "Vantage Data Centers", 256, "Cyberjaya")])
    assert len(ps) == 1


def _c(i, core, code=None):
    return {"members": [{"id": i}], "places": {"Jakarta"}, "dev": "Princeton Digital Group", "country": "Indonesia",
            "codes": {code} if code else set(), "cores": [core], "caps": [240.0]}


def test_the_twin_rule_needs_matching_ordinals():
    from app.phantom.resolve import _twins
    assert not _twins([_c(1, "jc1", "JC1"), _c(2, "4th data center")])     # the 4th is JC4, not JC1
    assert _twins([_c(1, "jc4", "JC4"), _c(2, "4th data center")])


def test_two_pages_of_one_publisher_are_one_source():
    ps = resolve([_m(1, "AirTrunk JHB2", "AirTrunk", 150, "Johor", "dcd.com"), _m(2, "AirTrunk JHB2", "AirTrunk", 150, "Johor", "DCD.com ")])
    assert ps[0]["publishers"] == 1 and len(ps[0]["article_ids"]) == 2


def test_glued_listing_names_are_split():
    assert _GLUED.sub(" ", "DC3Colocation") == "DC3 Colocation"


def test_generic_words_do_not_make_names_similar():
    assert M._name_tokens("Yotta Data Centre Campus", "Yotta") == M._name_tokens("Yotta campus", "Yotta")
    assert "noida" not in M._name_tokens("Data Centre", None)


def test_a_grid_position_shows_the_sentence_it_rests_on():
    facts = [{"field": "grid", "value": "agreement", "quote": "TNB signed an electricity supply agreement for JH1.", "firm": True}]
    d = dossier(facts, 3)
    assert d["basis_quote"] == "TNB signed an electricity supply agreement for JH1."


def test_negative_signals_have_a_label_and_a_real_severity():
    p = {"events": [{"layer": "DELAYED", "quote": "The project has been pushed back to 2028.", "article_id": "a"},
                    {"layer": "CANCELLED", "quote": "The developer scrapped the plan.", "article_id": "b"}],
         "capacities": [], "years": []}
    out = {a["severity"]: a["message"] for a in anomalies(p) if a["kind"] == "negative_signal"}
    assert out["medium"].startswith("Reported delayed: “The project") and out["high"].startswith("Reported cancelled")
