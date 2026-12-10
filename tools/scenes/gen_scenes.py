#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ============================================================================
#  gen_scenes.py — 「動く絵の部品」→ 場面の表（ecu-data）と、MULTI の絵（src）
# ----------------------------------------------------------------------------
#  2026-11-29 の設計「動く絵の部品」（データ repo の
#  monitoring-handover/artifacts/scenes-*.html）は、13 の場面の絵と、
#  全モジュールのジョブ → 場面・所 の表を一枚に持っている。作った元の
#  build.py はアカウントと一緒に無くなったので、このページそのものを元にする。
#
#  書くもの:
#    <data>/ecu-data/scenes.json      ジョブ → 場面 → 所（SGBD のジョブ名なのでデータ repo）
#    src/components/scenes/art.generated.ts   絵（DRAWN の場面だけ）
#    src/components/scenes/scene.css          絵の塗りと状態の動き（///M の色の名前で）
#
#  絵から外すもの（画面に内部の言葉を出さない、運営者 2026-11-28）:
#    弁や車輪の略号（EVVL・SV1・VL…）、[値] の仮の数字、設計の見本の「選んだ所」。
#
#  実行: python tools/scenes/gen_scenes.py <scenes の html> <data repo>
# ============================================================================
from __future__ import annotations

import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(ROOT, "src", "components", "scenes")

# The scenes the app draws. Every scene's map goes to the data; only these go to the screen.
DRAWN = ["car", "brake"]

# The design's names for its colours → the palette's (packages/monitoring-ui/palette.css).
VARS = {
    "--bg": "--color-slate-950", "--s900": "--color-slate-900", "--s800": "--color-slate-800",
    "--s700": "--color-slate-700", "--s600": "--color-slate-600", "--s500": "--color-slate-500",
    "--s400": "--color-slate-400", "--s300": "--color-slate-300", "--s200": "--color-slate-200",
    "--s100": "--color-slate-100", "--blue": "--color-blue-400", "--blue5": "--color-blue-500",
    "--blueDeep": "--color-blue-900", "--ice": "--color-blue-200", "--violet": "--color-indigo-400",
    "--violet3": "--color-indigo-300", "--violetDeep": "--color-indigo-900", "--red": "--color-red-400",
    "--red6": "--color-red-500", "--heat": "--color-red-300", "--redDeep": "--color-red-900",
    "--sans": "--font-sans", "--mono": "--font-mono",
}


def script_object(script: str, name: str):
    i = script.index(f"const {name}=") + len(f"const {name}=")
    obj, _ = json.JSONDecoder().raw_decode(script[i:])
    return obj


def clean_svg(svg: str) -> str:
    svg = re.sub(r'<text class="id"[^>]*>.*?</text>', "", svg, flags=re.S)
    svg = re.sub(r'<tspan class="idt">.*?</tspan>', "", svg, flags=re.S)
    svg = re.sub(r"<text[^>]*>(?:(?!</text>).)*\[値\](?:(?!</text>).)*</text>", "", svg, flags=re.S)
    svg = re.sub(r'class="([^"]*)"', lambda m: 'class="' + " ".join(c for c in m.group(1).split() if c != "ex") + '"', svg)
    svg = svg.replace(' class="sc"', "")
    return re.sub(r">\s+<", "><", svg).strip()


def css_of(style: str) -> str:
    # Only the drawing and its states: from the first drawing rule to the reduced-motion rule.
    start = style.index("/* ---- drawing")
    body = style[start:]
    rules = []
    for rule in re.findall(r"[^{}]+\{[^{}]*\}|@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}|@media[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}", body):
        rule = re.sub(r"/\*.*?\*/", "", rule, flags=re.S).strip()
        if not rule:
            continue
        if rule.startswith("@keyframes"):
            rules.append(rule)
            continue
        if rule.startswith("@media"):
            inner = rule[rule.index("{") + 1 : rule.rindex("}")]
            head = rule[: rule.index("{")].strip()
            rules.append(head + "{" + scope(inner) + "}")
            continue
        if "section.off" in rule or "#gate" in rule:
            continue
        rules.append(scope(rule))
    css = "\n".join(rules)
    for k in sorted(VARS, key=len, reverse=True):
        css = re.sub(r"var\(" + re.escape(k) + r"\)", f"var({VARS[k]})", css)
    return css


def scope(rule: str) -> str:
    sel, decl = rule.split("{", 1)
    parts = []
    for s in sel.split(","):
        s = s.strip()
        if s.startswith("[data-state") or s.startswith(".flash"):
            parts.append(".m-scene" + s.replace(".flash[data-state", "[data-flash][data-state"))
        elif s.startswith("svg.sc"):
            parts.append(".m-scene svg")
        else:
            parts.append(".m-scene " + s.replace(".sc ", ""))
    return ",".join(parts) + "{" + decl


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__ or "usage: gen_scenes.py <scenes html> <data repo>")
        return 2
    page = open(sys.argv[1], encoding="utf-8").read()
    data_repo = sys.argv[2]
    script = re.findall(r"<script[^>]*>(.*?)</script>", page, re.S)[0]
    table = script_object(script, "DATA")

    jobs: dict[str, dict[str, dict[str, list[str]]]] = {}
    for scene, spots in table.items():
        for spot, rows in spots.items():
            for r in rows:
                module, job = r[0], r[1]
                at = jobs.setdefault(module, {}).setdefault(job, {}).setdefault(scene, [])
                if spot not in at:
                    at.append(spot)
    doc = {
        "schema": 1,
        "source": "「動く絵の部品」2026-11-29（monitoring-handover/artifacts/scenes-K1qFKoCsv7obHPJHsunv56.html）",
        "how": "ジョブの名前・引数の値・結果の名前を、場面ごとの語の表で照らして機械で付けたもの。所が名前からの推定のものもある。",
        "jobs": {m: dict(sorted(v.items())) for m, v in sorted(jobs.items())},
    }
    out = os.path.join(data_repo, "ecu-data", "scenes.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"{out}: {sum(len(v) for v in jobs.values())} jobs in {len(jobs)} modules")

    art = {}
    for sid in DRAWN:
        m = re.search(r'<section class="scene"[^>]*id="' + sid + '"', page)
        sec = page[m.start() : page.index("</section>", m.end())]
        art[sid] = clean_svg(re.search(r"<svg.*?</svg>", sec, re.S).group(0))
    lines = [
        "// Generated by tools/scenes/gen_scenes.py from the design 「動く絵の部品」 (2026-11-29). Do not edit by hand.",
        "// The drawings MULTI shows for a job's scene. Each `data-spot` is a place the scene table (ecu-data/scenes.json) names.",
        "",
        "export const SCENE_ART = {",
    ]
    for sid in DRAWN:
        lines.append(f"    {sid}: {json.dumps(art[sid], ensure_ascii=False)},")
    lines += ["} as const;", "", "export type DrawnScene = keyof typeof SCENE_ART;", ""]
    with open(os.path.join(OUT_DIR, "art.generated.ts"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    style = re.findall(r"<style>(.*?)</style>", page, re.S)[-1]
    with open(os.path.join(OUT_DIR, "scene.css"), "w", encoding="utf-8") as f:
        f.write("/* Generated by tools/scenes/gen_scenes.py from the design 「動く絵の部品」 (2026-11-29). Do not edit by hand.\n")
        f.write("   Faces, not outlines: a place is painted, never drawn round (ui.tsx's rule). Blue = chosen, violet = driven, red = fault. */\n")
        f.write(css_of(style) + "\n")
        # MULTI gives the scene a box, not a width: the drawing fits it whole, whatever the window's shape.
        f.write(".m-scene{height:100%}\n.m-scene svg{height:100%}\n")
    print(f"{OUT_DIR}: art {', '.join(DRAWN)} and scene.css")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
