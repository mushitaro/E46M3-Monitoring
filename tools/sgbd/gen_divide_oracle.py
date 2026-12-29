#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""What EdiabasLib reads out of the jobs that divide and use the remainder.
`public/ecu-data/vm-divide.oracle.json` (vm.divide.test.ts compares the app's interpreter with it).

Each job is run in EdiabasLib's simulation on random answers, made to pass its checks: the frames it
sends are found one by one, each gets an answer, and the run that gets them all gives the results. A
few answers are blank entries (0xFF), so the jobs also take their "nothing programmed" branch.

Needs what gen_job_frames.py needs: SGBD_DUMP_EXE, EDIABAS_SIM_PATH, EDIABAS_ECU_PATH.
"""
import concurrent.futures as cf
import functools
import json
import os
import random
import re
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(ROOT, "public", "ecu-data")
EXE = os.environ.get("SGBD_DUMP_EXE", "SgbdDump")
DMES = ("bms46ds0", "bms46ds1", "gs20", "ms420ds0", "ms430ds0")
JOBS = [(m, "AIF_LESEN") for m in ("bms43ds0", "mss54", "smg2", *DMES)] + [(m, "IDENT_AIF") for m in DMES]
JOBS += [("ews3", "FGNR_LESEN"), ("ews3", "C_FG_LESEN"), ("ews3d", "FGNR_LESEN")]
RUNS = 8
# EdiabasLib's own bookkeeping, the raw answer, and the identification (raw text, nothing divided).
SKIP = ("OBJECT", "VARIANTE", "JOBNAME", "JOBSTATUS", "SAETZE", "UBATT", "IGNITION", "_", "ID_")


def xor(b): return functools.reduce(lambda a, x: a ^ x, b, 0)
def hexes(b): return ",".join("%02X" % x for x in b)


def run(sgbd, job, known):
    w = tempfile.mkdtemp(prefix="divide-")
    try:
        sim = os.path.join(w, "sim")
        shutil.copytree(os.environ["EDIABAS_SIM_PATH"], sim)
        # EdiabasLib looks a request up with or without its checksum, depending on the job's settings.
        pairs = [(q, a) for k, a in known for q in (k, k + [xor(k)])]
        lines = ["[REQUEST]"] + [f"r{i} = {hexes(q)}" for i, (q, _) in enumerate(pairs)]
        lines += ["[RESPONSE]"] + [f"r{i} = {hexes(a)}" for i, (_, a) in enumerate(pairs)]
        with open(os.path.join(sim, f"{sgbd.lower()}.sim"), "w", newline="") as f:
            f.write("\r\n".join(lines) + "\r\n")
        p = subprocess.run([EXE, "--exec", sgbd, job, "", "--string"], capture_output=True, text=True, cwd=w,
                           timeout=120, env=dict(os.environ, EDIABAS_SIM_PATH=sim))
        trc = os.path.join(w, "trc", "ifh.trc")
        trace = open(trc, encoding="latin-1").read() if os.path.exists(trc) else ""
        return p.stdout, [[int(x, 16) for x in s.split()] for s in re.findall(r"\(Send sim\): ([0-9A-F ]+)", trace)]
    finally:
        shutil.rmtree(w, ignore_errors=True)


def answer(rnd, k, i, job, q):
    memory = q[2] == 0x06 and len(q) == 8  # its last byte is how many bytes it wants
    d = [rnd.randrange(256) for _ in range(q[7] if memory else [48, 96, 60][k % 3] if i == 0 else 46)]
    if i > k % 3 and memory:
        d = [255] * len(d)
    elif k % 2:  # printable or BCD-like bytes
        d = [0x30 + x % 10 if k % 4 == 1 else (x % 10) * 16 + x // 16 % 10 for x in d]
    f = [q[0], len(d) + 4, 0xA0] + d
    return f + [xor(f)]


def case(a):
    (module, job), k = a
    sgbd = json.load(open(os.path.join(DATA, f"{module}.results.json"), encoding="utf-8"))["sgbd"].upper().replace(".PRG", "")
    rnd, known, out = random.Random(f"{module} {job}{k}"), [], ""
    for _ in range(20):
        out, sent = run(sgbd, job, known)
        # A job may ask for one address again and again: it then gets the same answer, as from a module.
        if len(sent) <= len(known) or any(sent[len(known)] == q for q, _ in known):
            break
        known.append((sent[len(known)], answer(rnd, k, len(known), job, sent[len(known)])))
    found = re.findall(r"^   (\S+)\s+= (.*)$", out, re.M)
    text = [[n, v] for n, v in found if v and all(32 <= ord(c) < 127 for c in v) and not n.startswith(SKIP)]
    if "EDIABAS_BIP_" in out:  # EdiabasLib ends the job on this made-up answer: nothing to compare
        return None
    assert text, f"{module} {job}: no result"
    return dict(module=module, job=job, exchanges=[[bytes(q).hex(), bytes(r).hex()] for q, r in known], results=text)


if __name__ == "__main__":
    with cf.ThreadPoolExecutor(os.cpu_count() or 4) as ex:
        cases = [c for c in ex.map(case, [(j, k) for j in JOBS for k in range(RUNS)]) if c]
    told = {(c["module"], c["job"]) for c in cases if any("DATUM" in n or n.startswith("FG_") for n, _ in c["results"])}
    print("no divided value read:", sorted(set(JOBS) - told))
    how = ("Jobs of BMW's SGBDs that divide and use the remainder, run by EdiabasLib in simulation (SgbdDump --exec) "
           "on random answers: the frames with their answers in order, and the results that are plain text. "
           "No car, no real answer.")
    with open(os.path.join(DATA, "vm-divide.oracle.json"), "w", encoding="utf-8", newline="\n") as f:
        f.write('{"schema":1,"how":' + json.dumps(how) + ',"cases":[\n' + ",\n".join(json.dumps(c) for c in cases) + "\n]}\n")
    print(len(cases), "cases")
