"""Executable reads proven in interpreter replay. Retain the remaining source jobs in the catalogue."""

DDE3_READS = frozenset({"IDENT", "STATUS_MOTORDREHZAHL", "STATUS_GESCHWINDIGKEIT"})

REPLAYED_READS = {
    "dde30ds0": DDE3_READS,
    "gs30": frozenset({"IDENT", "STATUS_BATTERIESPANNUNG", "STATUS_ISTGANG"}),
    "dws": frozenset({"IDENT", "STATUS_IO"}),
    "ekp_ds2": frozenset({"IDENT", "STATUS_MESSWERTE", "STATUS_REGELUNGSWERTE", "STATUS_EINREGELZEIT"}),
    "gr2": frozenset({"IDENT", "STATUS_INKREMENTE"}),
}

# Modules whose jobs beyond the replayed reads stay in the catalogue only: the gearbox GS30 (its KWP decoder is
# published by the private data generator) and the diesel DDE 3 (its carried code is these reads alone). GR2, DWS and
# EKP carry every job's code (gen_sgbd_results.py), so their jobs go by the gate as any module's do (D2, 2026-11-29).
CATALOG_ONLY_BEYOND_REPLAY = frozenset({"gs30", "dde30ds0"})
