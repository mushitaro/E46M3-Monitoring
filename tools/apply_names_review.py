#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ============================================================================
#  apply_names_review.py — J5 の確認ページで運営者が選んだものを labels/ に入れる（PR 7）
#
#  names-decisions.json（gen_names_review.py のページが書き出すもの）を読み、
#    「この言葉で確定」             → その名前を confirmed(ja, en, on=日) にする
#    「直す」で言葉を書いたもの       → 運営者の言葉として confirmed にする（訳案より強い）
#    「直す」でひとことだけのもの     → 入れない。開発の AI が書き直す一覧として出す
#  開発の AI は自分で確定しない（J5）：確定はこのファイルの決定からだけ作る。
#
#  使い方:
#      python tools/apply_names_review.py names-decisions.json [--labels <dir>]
#  既定の labels は隣の E46M3-Monitoring-data/labels。入れたあと python tools/names.py を回し、
#  python tools/verify_translation_quality.py で用語集と同じ名前を確かめる。
# ============================================================================
from __future__ import annotations

import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_LABELS = os.path.join(HERE, "..", "..", "E46M3-Monitoring-data", "labels")


def _q(s: str) -> str:
    return json.dumps(s, ensure_ascii=False)


def apply(decisions: list[dict], labels_dir: str) -> tuple[int, list[str]]:
    done, todo = 0, []
    for d in decisions:
        if d["decision"] == "fix" and not (d.get("ja") and d.get("en")):
            todo.append(f"{d['module']} {d['id']}: {d.get('note') or '（ひとことなし）'}")
            continue
        path = os.path.join(labels_dir, f"{d['module']}.py")
        text = open(path, encoding="utf-8").read() if os.path.exists(path) else (
            "# -*- coding: utf-8 -*-\nfrom . import draft, confirmed\n\nJOBS = {\n}\n\nRESULTS = {\n}\n")
        if "confirmed" not in text.split("\n", 5)[1] + text.split("\n", 5)[2]:
            text = re.sub(r"^from \. import draft$", "from . import draft, confirmed", text, count=1, flags=re.M)
        line = f"    {_q(d['id'])}: confirmed({_q(d['ja'])}, {_q(d['en'])}, on={_q(d['at'])}),"
        block = "RESULTS" if d["kind"] == "result" else "JOBS"
        pat = re.compile(rf"^    {re.escape(_q(d['id']))}: .*$", re.M)
        start = text.find(f"{block} = {{")
        if start < 0:
            text += f"\n{block} = {{\n}}\n"
            start = text.find(f"{block} = {{")
        end = text.find("\n}", start)
        hit = pat.search(text, start, end)
        if hit:
            text = text[:hit.start()] + line + text[hit.end():]
        else:
            nl = text.index("\n", start) + 1
            text = text[:nl] + line + "\n" + text[nl:]
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        done += 1
    return done, todo


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__ or "usage: apply_names_review.py names-decisions.json [--labels <dir>]")
        return 2
    labels_dir = argv[argv.index("--labels") + 1] if "--labels" in argv else DEFAULT_LABELS
    decisions = json.load(open(argv[0], encoding="utf-8"))
    done, todo = apply(decisions, labels_dir)
    print(f"confirmed {done} name(s) in {labels_dir}")
    if todo:
        print("to rewrite (the owner's note, for the development AI):")
        for t in todo:
            print(f"  {t}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
