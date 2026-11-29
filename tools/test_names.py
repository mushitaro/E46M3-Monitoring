# -*- coding: utf-8 -*-
# names.py と apply_names_review.py の決まり（J4・J5）。データ repo が無くても回る（LABELS を差し替える）。
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import names  # noqa: E402
import apply_names_review  # noqa: E402


def _profile():
    return {"id": "m", "jobs": [
        {"id": "A_LESEN", "ja": "読出・何か・別", "en": "Read x y", "results": [{"name": "STAT_X", "role": "value"}]},
        {"id": "B_LESEN", "ja": "状態", "en": "Status", "results": []},
        {"id": "C", "ja": "a・b・c", "en": "a b c", "results": []},
    ]}


def test_chain_is_not_a_name_and_labels_win():
    names.LABELS = {"m": {"jobs": {"A_LESEN": {"ja": "何かの値", "en": "Some value", "status": "draft", "from": ["name"], "at": "2026-11-29"}},
                          "results": {"STAT_X": {"ja": "x", "en": "x", "status": "confirmed", "on": "2026-11-30"}}}}
    p = names.apply_names(_profile())
    a, b, c = p["jobs"]
    assert (a["ja"], a["names"]["status"], a["names"]["from"]) == ("何かの値", "draft", ["name"])
    assert a["results"][0]["names"] == {"status": "confirmed", "on": "2026-11-30"}
    assert (b["ja"], b["names"]["status"]) == ("状態", "machine")
    assert (c["ja"], c["en"], c["names"]["status"]) == ("", "", "none")
    # Idempotent, and a label taken away leaves no name rather than a guess.
    assert names.apply_names(json.loads(json.dumps(p))) == p
    names.LABELS = {}
    q = names.apply_names(json.loads(json.dumps(p)))
    assert (q["jobs"][0]["ja"], q["jobs"][0]["names"]["status"]) == ("", "none")
    assert "names" not in q["jobs"][0]["results"][0]


def test_the_owner_confirms_and_a_note_is_left_for_the_ai():
    with tempfile.TemporaryDirectory() as d:
        open(os.path.join(d, "m.py"), "w", encoding="utf-8").write(
            '# -*- coding: utf-8 -*-\nfrom . import draft\n\nJOBS = {\n    "A": draft("あ", "a", "name"),\n}\n')
        done, todo = apply_names_review.apply([
            {"module": "m", "kind": "job", "id": "A", "decision": "confirm", "ja": "あ", "en": "a", "at": "2026-11-30"},
            {"module": "m", "kind": "result", "id": "R", "decision": "fix", "ja": "り", "en": "r", "at": "2026-11-30"},
            {"module": "m", "kind": "job", "id": "B", "decision": "fix", "note": "短く", "at": "2026-11-30"},
        ], d)
        text = open(os.path.join(d, "m.py"), encoding="utf-8").read()
        assert done == 2 and todo == ["m B: 短く"]
        assert '"A": confirmed("あ", "a", on="2026-11-30"),' in text
        assert '"R": confirmed("り", "r", on="2026-11-30"),' in text and "from . import draft, confirmed" in text
