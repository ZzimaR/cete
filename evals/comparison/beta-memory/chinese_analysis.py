"""Reproduce the Chinese diagnostic without the original archive or any model access."""

import csv
import json
import random
import sys
from collections import defaultdict
from pathlib import Path

from analyze import usage


def board(rows):
    units = defaultdict(list)
    for r in rows:
        if r["unit"]:
            units[r["unit"]].append(r)
    clusters = defaultdict(lambda: [0, 0, 0, 0])
    for group in units.values():
        first = group[0]
        assert len({(r["weight"], r["group"], r["bucket"]) for r in group}) == 1
        w = int(first["weight"])
        cluster = clusters[first["group"]]
        i = 0 if first["bucket"] == "daily" else 2
        cluster[i] += w * int(all(int(r["passed"]) for r in group))
        cluster[i + 1] += w

    def rates(sample):
        a, b, c, d = map(sum, zip(*sample))
        return (100 * a / b, 100 * c / d)

    daily, long = rates(clusters.values())
    rng = random.Random(20261111)
    values = [clusters[k] for k in sorted(clusters)]
    draws = []
    for _ in range(2000):
        draws.append(sum(rates([values[rng.randrange(len(values))] for _ in values])) / 2)
    draws.sort()
    return dict(
        units=len(units),
        clusters=len(clusters),
        pairs=sum(len(u) > 1 for u in units.values()),
        daily=daily,
        long=long,
        A=(daily + long) / 2,
        ci95=[draws[50], draws[1949]],
    )


def analyze(path):
    with path.open(encoding="utf8", newline="") as f:
        rows = list(csv.DictReader(f))
    size = {"zh": 714, "sealed": 2184}[path.stem]
    assert len(rows) == 2 * size
    subsets = defaultdict(list)
    for r in rows:
        assert all(0 < n <= int(r["cutoff"]) for n in map(int, r["selected"].split()))
        if r["answer_ok"] == "0" or r["parsed"] == "0":
            assert r["passed"] == "0"
        if "factual" in r:
            assert int(r["passed"]) == int(r["factual"]) * int(r["relevant"])
            if r["days"] == "45":
                subsets["45days"].append(r)
        subsets["all"].append(r)
        subsets[r["persona"]].append(r)
    result = {}
    for label, subset in sorted(subsets.items()):
        arms = {a: {r["id"]: r for r in subset if r["arm"] == a} for a in ("beta", "old")}
        assert arms["beta"].keys() == arms["old"].keys() and len(arms["beta"]) * 2 == len(subset)
        delta = [int(b["passed"]) - int(arms["old"][k]["passed"]) for k, b in arms["beta"].items()]
        report = dict(
            n=len(delta),
            wins=delta.count(1),
            losses=delta.count(-1),
            same=sum(b["reader"] == arms["old"][k]["reader"] for k, b in arms["beta"].items()),
        )
        for name, values in arms.items():
            data = list(values.values())
            report[name] = {
                field: sum(int(r[field]) for r in data)
                for field in ("passed", "factual", "relevant", "answer_ok", "parsed")
                if field in data[0]
            }
            if label in ("M01", "M02"):
                report[name]["board"] = board(data)
            if label == "all":
                report[name]["usage"] = usage(data)
        result[label] = report
    return result


if __name__ == "__main__":
    folder = Path(__file__).parent / "results"
    print(
        json.dumps(
            {p: analyze(folder / (p + ".csv")) for p in sys.argv[1:] or ("zh", "sealed")}, indent=2
        )
    )
