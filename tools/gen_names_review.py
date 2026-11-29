#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ============================================================================
#  gen_names_review.py — J5 言葉の確認ページを作る（運営者 2026-11-29、PR 7）
#
#  運営者が訳案を見て、確定するか直すかを選ぶページ。モジュールごとに、ジョブ名・結果の名前の
#  訳案（labels/<module>.py の draft）と、確定のまだ無い辞書の名前・未訳を並べ、SGBD の名前と
#  原文（独語）と出所を添える。選んだものはページの中に残り（ブラウザ）、「書き出す」で
#  names-decisions.json になる。開発はそれを tools/apply_names_review.py で labels/ に入れる。
#
#  ページは SGBD の名前と原文を持つ（BMW の SGBD 由来）ので、公開側には置かない。既定の出力は
#  隣の E46M3-Monitoring-data/labels/review.html。共有ページ（プロジェクトの中の Artifact）に
#  するかは運営者が決める。
#
#  使い方:
#      python tools/gen_names_review.py [--out <path>] [--modules dsc_mk60 smg2 ...] [--all]
#  既定は訳案のあるモジュールの、訳案と未訳。--all で辞書の名前（訳案扱い）も並べる。
# ============================================================================
from __future__ import annotations

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from names import GLOSSARY, LABELS  # noqa: E402

ECU = os.path.join(HERE, "..", "public", "ecu-data")
DEFAULT_OUT = os.path.join(HERE, "..", "..", "E46M3-Monitoring-data", "labels", "review.html")


def rows_for(mid: str, include_machine: bool) -> list[dict]:
    doc = json.load(open(os.path.join(ECU, f"{mid}.jobs.json"), encoding="utf-8"))
    texts = doc["texts"]
    out = []
    for j in doc["jobs"]:
        st = (j.get("names") or {}).get("status", "machine")
        if st == "confirmed" or (st == "machine" and not include_machine):
            pass
        else:
            out.append({"kind": "job", "id": j["id"], "de": texts[j["desc"]]["de"] if "desc" in j else "",
                        "ja": j["ja"], "en": j["en"], "status": st, "from": (j.get("names") or {}).get("from", [])})
        for r in j.get("results", []):
            rn = r.get("names")
            if rn and rn.get("status") == "draft":
                out.append({"kind": "result", "id": r["name"], "job": j["id"],
                            "de": texts[r["comment"]]["de"] if "comment" in r else "",
                            "ja": r["ja"], "en": r["en"], "status": "draft", "from": rn.get("from", [])})
    seen, uniq = set(), []
    for r in out:
        k = (r["kind"], r["id"])
        if k not in seen:
            seen.add(k)
            uniq.append(r)
    return uniq


PAGE = """<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>言葉の確認</title>
<style>
:root{--bg:#0b0f17;--fg:#e2e8f0;--mute:#94a3b8;--faint:#475569;--rule:#1e293b;--accent:#60a5fa;--draft:#fbbf24;--ok:#34d399}
@media (prefers-color-scheme: light){:root:not([data-theme="dark"]){--bg:#f8fafc;--fg:#0f172a;--mute:#475569;--faint:#94a3b8;--rule:#e2e8f0;--accent:#2563eb;--draft:#b45309;--ok:#047857}}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,sans-serif}
header{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--rule);padding:12px 16px;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:baseline}
h1{font-size:15px;margin:0;letter-spacing:.08em}
nav{display:flex;flex-wrap:wrap;gap:4px 12px}
nav button,.act button{background:none;border:0;border-bottom:2px solid transparent;color:var(--mute);font:inherit;padding:2px 0;cursor:pointer}
nav button[aria-pressed=true]{color:var(--accent);border-color:var(--accent)}
main{padding:0 16px 48px;max-width:960px}
.row{border-bottom:1px solid var(--rule);padding:10px 0;display:grid;gap:2px}
.id{font:12px ui-monospace,monospace;color:var(--mute)}
.de{font:11px ui-monospace,monospace;color:var(--faint)}
.tag{font-size:11px;color:var(--draft);margin-left:8px}.tag.ok{color:var(--ok)}
.from{font-size:11px;color:var(--faint)}
.act{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:4px}
.act button{color:var(--accent)}
.fix{display:none;gap:4px;margin-top:4px}.fix.open{display:grid}
input{background:transparent;color:var(--fg);border:0;border-bottom:1px solid var(--rule);font:inherit;padding:2px 0;width:100%}
.gl{font-size:12px;color:var(--mute);padding:8px 0;border-bottom:1px solid var(--rule)}
</style></head><body>
<header><h1>言葉の確認</h1><nav id="mods"></nav>
<span style="margin-left:auto" class="act"><button id="only">訳案だけ</button><button id="export">決めたものを書き出す</button></span></header>
<main><p class="gl" id="gl"></p><div id="list"></div></main>
<script>
const DATA = __DATA__;
const GLOSSARY = __GLOSSARY__;
const KEY = 'names-review-v1';
let decided = {};
try { decided = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(decided)); } catch {} };
let mod = Object.keys(DATA)[0], onlyDraft = true;
const FROM = {name:'名前',desc:'説明',telegram:'電文',results:'結果の名前',comment:'結果の説明',glossary:'用語集',dictionary:'辞書'};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
document.getElementById('gl').textContent = '用語集（運営者が決めた言葉）：' + Object.entries(GLOSSARY).map(([k,g]) => `${k}＝${g.ja}（${g.en}）`).join('　');
function nav() {
  document.getElementById('mods').innerHTML = Object.entries(DATA).map(([m, rows]) => {
    const left = rows.filter((r) => !decided[m + ':' + r.kind + ':' + r.id]).length;
    return `<button aria-pressed="${m === mod}" data-m="${m}">${esc(m)} <span style="color:var(--faint)">${left} / ${rows.length}</span></button>`;
  }).join('');
  document.querySelectorAll('#mods button').forEach((b) => b.onclick = () => { mod = b.dataset.m; draw(); });
  document.getElementById('only').textContent = onlyDraft ? '訳案だけ' : 'すべて';
}
function draw() {
  nav();
  const rows = DATA[mod].filter((r) => !onlyDraft || r.status !== 'machine');
  document.getElementById('list').innerHTML = rows.map((r, i) => {
    const k = mod + ':' + r.kind + ':' + r.id, d = decided[k];
    const tag = d ? `<span class="tag ok">${d.decision === 'confirm' ? '確定' : '直す'}</span>` : `<span class="tag">${r.status === 'none' ? '未訳' : '訳案'}</span>`;
    return `<div class="row" data-k="${esc(k)}">
      <div class="id">${r.kind === 'result' ? '結果 ' + esc(r.job) + ' / ' : ''}${esc(r.id)}${tag}</div>
      ${r.de ? `<div class="de">${esc(r.de)}</div>` : ''}
      <div>${esc((d && d.ja) || r.ja) || '<span style="color:var(--faint)">（名前なし）</span>'}</div>
      <div style="color:var(--mute)">${esc((d && d.en) || r.en)}</div>
      <div class="from">出所：${(r.from || []).map((f) => FROM[f] || f).join(' · ') || '—'}</div>
      <div class="act"><button data-a="confirm" data-i="${i}">この言葉で確定</button><button data-a="fix" data-i="${i}">直す</button>${d ? '<button data-a="undo" data-i="' + i + '">取り消す</button>' : ''}</div>
      <div class="fix"><input placeholder="日本語" value="${esc((d && d.ja) || r.ja)}"><input placeholder="English" value="${esc((d && d.en) || r.en)}"><input placeholder="ひとこと（AI に書き直させるときは、ここだけ）" value="${esc(d && d.note || '')}"><span class="act"><button data-a="keep" data-i="${i}">この言葉で残す</button></span></div>
    </div>`;
  }).join('');
  document.querySelectorAll('#list button').forEach((b) => b.onclick = () => {
    const row = b.closest('.row'), r = rows[+b.dataset.i], k = row.dataset.k, at = new Date().toISOString().slice(0, 10);
    if (b.dataset.a === 'confirm') decided[k] = { module: mod, kind: r.kind, id: r.id, decision: 'confirm', ja: r.ja, en: r.en, at };
    if (b.dataset.a === 'fix') { row.querySelector('.fix').classList.toggle('open'); return; }
    if (b.dataset.a === 'keep') { const [ja, en, note] = [...row.querySelectorAll('input')].map((x) => x.value.trim()); decided[k] = { module: mod, kind: r.kind, id: r.id, decision: 'fix', ja, en, note, at }; }
    if (b.dataset.a === 'undo') delete decided[k];
    save(); draw();
  });
}
document.getElementById('only').onclick = () => { onlyDraft = !onlyDraft; draw(); };
document.getElementById('export').onclick = () => {
  const blob = new Blob([JSON.stringify(Object.values(decided), null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'names-decisions.json'; a.click();
};
draw();
</script></body></html>
"""


def main(argv: list[str]) -> int:
    out = argv[argv.index("--out") + 1] if "--out" in argv else DEFAULT_OUT
    include_machine = "--all" in argv
    mods = argv[argv.index("--modules") + 1:] if "--modules" in argv else sorted(LABELS)
    mods = [m for m in mods if not m.startswith("--")]
    data = {m: rows_for(m, include_machine) for m in mods if os.path.exists(os.path.join(ECU, f"{m}.jobs.json"))}
    page = PAGE.replace("__DATA__", json.dumps(data, ensure_ascii=False)).replace(
        "__GLOSSARY__", json.dumps({k: {"ja": g["ja"], "en": g["en"]} for k, g in GLOSSARY.items()}, ensure_ascii=False))
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        f.write(page)
    print(f"wrote {out}: " + ", ".join(f"{m} {len(r)}" for m, r in data.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
