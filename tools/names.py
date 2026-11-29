# -*- coding: utf-8 -*-
# ============================================================================
#  names.py — ジョブと結果の名前の出所（J4、運営者 2026-11-29）
#
#  名前は上から順に:
#    ① 運営者が確定した言葉（tools/labels/<module>.py の confirmed。J5 の確認ページで選んだもの）
#    ② 開発の AI が原文から文として書いた訳案（同じファイルの draft。画面に「訳案」の札と出所）
#    ③ 生成器の辞書の名前（gen_ecu_data.py の lbl_for）。語を三つ以上「・」でつないだ名前は作らず、
#       名前を空にする。画面は「未訳」と SGBD の名前を出す（語をつなげて作らない）。
#  どのジョブにも `names`（status と出所）が付き、訳案が確定の顔で出ることは無い。
#
#  tools/labels/ と tools/terms/glossary.py は BMW の SGBD 由来（キーが SGBD の名前）なので、
#  private の E46M3-Monitoring-data から .claude/hooks/session-start.sh が置く。無ければ ① ② は無い。
#
#  gen_ecu_data.py は書き出す前にここを通す。ほかの道で作ったカタログ（後期 E46 の 19 機種ほか）は
#  `python tools/names.py` でここを通す。`--check` は通したものとディスクが同じかを見る。
# ============================================================================
from __future__ import annotations

import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
OUT = os.path.join(HERE, "..", "public", "ecu-data")

try:
    import labels as _labels    # noqa: E402  (tools/labels, from the data repo)
    LABELS: dict[str, dict] = _labels.modules()
except ImportError:
    LABELS = {}

try:
    from terms.glossary import DECIDED as GLOSSARY  # noqa: E402
except ImportError:
    GLOSSARY = {}


def is_chain(name: str) -> bool:
    """A name made by stringing words together: three or more parts joined by 「・」 (J4 rule ③)."""
    return (name or "").count("・") >= 2


def names_of(label: dict) -> dict:
    """Where a labelled name came from, as the catalogue carries it."""
    if label["status"] == "confirmed":
        return {"status": "confirmed", "on": label["on"]}
    return {"status": "draft", "from": list(label.get("from", [])), "at": label.get("at")}


def apply_names(profile: dict) -> dict:
    """Give every job (and every labelled result) its name and where the name came from. Idempotent."""
    mid = profile["id"]
    lab = LABELS.get(mid, {})
    jobs, results = lab.get("jobs", {}), lab.get("results", {})
    for job in profile["jobs"]:
        label = jobs.get(job["id"])
        prior = (job.get("names") or {}).get("status")
        if label:
            job["ja"], job["en"], job["names"] = label["ja"], label["en"], names_of(label)
        elif prior in ("draft", "confirmed", "none") or is_chain(job.get("ja", "")):
            # A label taken away leaves no source for a name here (gen_ecu_data.py makes the dictionary's
            # again); a chain of words is not a name (③).
            job["ja"], job["en"], job["names"] = "", "", {"status": "none"}
        else:
            job["names"] = {"status": "machine", "from": ["dictionary"]}
        for r in job.get("results", []):
            rl = results.get(r["name"])
            if rl:
                r["ja"], r["en"], r["names"] = rl["ja"], rl["en"], names_of(rl)
            else:
                for k in ("ja", "en", "names"):
                    r.pop(k, None)
    return profile


def _dump(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, indent=1) + "\n"


def main(argv: list[str]) -> int:
    check = "--check" in argv
    stale = []
    for path in sorted(glob.glob(os.path.join(OUT, "*.jobs.json"))):
        with open(path, encoding="utf-8") as f:
            raw = f.read()
        prof = json.loads(raw)
        new = _dump(apply_names(json.loads(raw)))
        if json.loads(new) == prof:
            continue
        stale.append(os.path.basename(path))
        if not check:
            with open(path, "w", encoding="utf-8", newline="\n") as f:
                f.write(new)
    if check and stale:
        print("[FAIL] names are not applied (run python tools/names.py): " + ", ".join(stale))
        return 1
    print(f"{'checked' if check else 'applied'}: {len(stale)} catalogue(s) {'stale' if check else 'rewritten'}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
