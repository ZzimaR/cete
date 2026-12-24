"""Cross-check totals, distinct prompt usage and the two retrospective tables."""

import csv
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

root = Path(__file__).parent / "results"


def read(name):
    with (root / (name + ".csv")).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def main():
    assert __debug__
    batches = read("requests")
    index = {b["batch"]: b for b in batches}
    assert len(index) == len(batches)
    for b in batches:
        assert b["sent"] == b["wire"] == b["received"]
        assert (int(b["local_prompt"]) + 128 * int(b["sent"])) * 3 + int(
            b["output_tokens"]
        ) * 12 == Decimal(b["peak_usd"]) * 10**7
    print("physical requests, local prompt tokens, output tokens, USD at peak rates")
    for name in ("oracle", "s", "zh", "sealed", "natural", "allocation", "lexical", "handoff", ""):
        rows = [
            b for b in batches if not name or b["batch"].split(".")[0].rstrip("0123456789") == name
        ]
        assert rows
        print(
            name or "total",
            *(sum(int(r[k]) for r in rows) for k in ("sent", "local_prompt", "output_tokens")),
            sum(Decimal(r["peak_usd"]) for r in rows),
        )
    for panel in ("oracle", "s", "zh", "sealed", "natural", "handoff"):
        data = read(panel)
        for side, key in (("read", "reader"), ("judge", "judge")):
            if panel in ("natural", "handoff") and side == "judge":
                continue
            distinct = {}
            for row in data:
                name = panel + (row["turn"] if panel == "natural" else "") + "." + side
                pair = tuple(int(row[side + "_" + k]) for k in ["in", "out", "prompt"])
                assert distinct.setdefault((name, row[key]), pair) == pair
            for name in {k[0] for k in distinct}:
                subset = [v for (n, _), v in distinct.items() if n == name]
                assert len(subset) == int(index[name]["sent"])
                assert tuple(map(sum, zip(*subset))) == tuple(
                    int(index[name][k]) for k in ("input_tokens", "output_tokens", "local_prompt")
                )
        if panel in ("zh", "sealed"):
            paired = defaultdict(dict)
            for r in data:
                if r["parsed"] == r["answer_ok"] == "1":
                    paired[r["id"]][r["arm"]] = int(r["passed"])
            valid = [v for v in paired.values() if len(v) == 2]
            print(
                panel,
                "paired valid, old, beta",
                len(valid),
                *(sum(v[a] for v in valid) for a in ("old", "beta")),
            )
    for panel in ("allocation", "lexical"):
        for stage, key in [("read", "reader"), ("judge", "judge")]:
            prior = {r[key] for r in read("sealed")}
            new = {r[key]: r for r in read(panel) if r[key] not in prior}
            log = index[panel + "." + stage]
            assert len(new) == int(log["sent"])
            for suffix, field in [
                ("in", "input_tokens"),
                ("out", "output_tokens"),
                ("prompt", "local_prompt"),
            ]:
                assert sum(int(r[stage + "_" + suffix]) for r in new.values()) == int(log[field])
    cases = read("handoff")
    assert len(cases) == len({(r["id"], r["branch"], r["arm"], r["stage"]) for r in cases}) == 288
    summaries = defaultdict(int)
    for r in cases:
        summaries[r["branch"], r["arm"], r["stage"], r["visible"], r["outcome"]] += 1
    for labels, n in sorted(summaries.items()):
        print("handoff", *labels, n)
    repairs = read("repair")
    assert len({r["case"] for r in repairs}) == len(repairs) == 26
    for k in ("first", "A", "B", "C", "D"):
        print("repair", k, sum(int(r[k]) for r in repairs), "/ 26")
    for a, b in (("C", "B"), ("D", "A")):
        print(
            a,
            b,
            "wins, losses",
            sum(r[a] > r[b] for r in repairs),
            sum(r[a] < r[b] for r in repairs),
        )
    recovery = read("recovery")
    assert len({(r["case"], r["arm"]) for r in recovery}) == len(recovery) == 24
    for changed in ("0", "1"):
        for arm in ("baseline", "current"):
            subset = [r for r in recovery if r["changed"] == changed and r["arm"] == arm]
            print(
                "recovery",
                arm,
                "changed",
                changed,
                "tasks, workers, reviews, approved, correct",
                len(subset),
                *(
                    sum(int(r[k]) for r in subset)
                    for k in ("worker", "review", "approved", "correct")
                ),
            )


if __name__ == "__main__":
    main()
