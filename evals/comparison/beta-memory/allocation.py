"""Check the fixed ranking and quantify how much evidence survives prompt packing."""

import csv
from collections import Counter
from pathlib import Path

from chinese_analysis import board

root = Path(__file__).parent / "results"


def data(name):
    with (root / (name + ".csv")).open(encoding="utf8", newline="") as f:
        return {(r["id"], r["arm"]): r for r in csv.DictReader(f)}


def describe(rows):
    stats = Counter()
    for r in rows:
        marks = set(r["evidence"].split())
        recent = set(map(str, range(max(1, int(r["cutoff"]) - 5), int(r["cutoff"]) + 1)))
        candidates = recent | set(r["ranked"].split())
        selected = set(r["selected"].split())
        assert selected <= candidates
        stats["labeled"] += bool(marks)
        stats["pool"] += bool(marks & candidates)
        stats["seen"] += bool(marks & selected)
        stats["seen_ok"] += bool(marks & selected) * int(r["passed"])
        stats["correct"] += int(r["passed"])
        stats["invalid"] += int(r["parsed"] == "0" or r["answer_ok"] == "0")
    stats["mean_prompt"] = sum(int(r["read_prompt"]) for r in rows) / len(rows)
    return dict(stats)


if __name__ == "__main__":
    initial, alt = data("sealed"), data("allocation")
    lexical = data("lexical")
    assert len(alt) == 2184
    for persona in ("M01", "M02"):
        keys = [k for k, v in alt.items() if v["persona"] == persona]
        for k in keys:
            assert all(initial[k][f] == alt[k][f] for f in ("ranked", "evidence", "cutoff", "unit"))
            if initial[k]["reader"] == alt[k]["reader"]:
                assert initial[k]["judge"] == alt[k]["judge"]
        for arm in ("old", "beta"):
            print(persona, arm, describe([initial[i, arm] for i, _ in keys]))
        for name, extra in (("alternate", alt), ("lexical", lexical)):
            new = [extra[i, "beta" if name == "alternate" else "lexical"] for i, _ in keys]
            assert all(x["cutoff"] == initial[k]["cutoff"] for k, x in zip(keys, new, strict=True))
            print(persona, name, describe(new), board(new))
            print(
                "wins/losses against beta",
                sum(x["passed"] > initial[k]["passed"] for k, x in zip(keys, new, strict=True)),
                sum(x["passed"] < initial[k]["passed"] for k, x in zip(keys, new, strict=True)),
            )
