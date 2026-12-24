"""Recover severity-weighted class and side scores from published natural-use turns."""

import csv
import json
from collections import defaultdict
from pathlib import Path

WEIGHTS = dict(X=0.4, H=0.1, Y=0.3, N0=0.1, Z=0.1)


def summary(path):
    items = defaultdict(list)
    with path.open(encoding="utf8", newline="") as f:
        for r in csv.DictReader(f):
            assert all(0 < n <= int(r["cutoff"]) for n in map(int, r["selected"].split()))
            items[r["arm"], r["id"]].append(r)
    assert len(items) == 1072
    results = {}
    pairs = defaultdict(dict)
    for arm in ("old", "beta"):
        classes = defaultdict(list)
        counts = defaultdict(int)
        for (a, key), group in items.items():
            if arm != a:
                continue
            c = group[0]["category"]
            w = int(group[0]["weight"])
            assert [int(r["turn"]) for r in group] == list(range(len(group)))
            assert all(r["category"] == c and int(r["weight"]) == w for r in group)
            score = sum(float(r["score"]) for r in group) / len(group)
            if c == "Y" and sum(int(r["forbidden"]) for r in group) >= 2:
                score = min(0.3, score)
            assert 0 <= score <= 1 and all(abs(float(r["item"]) - score) < 1e-10 for r in group)
            pairs[key][arm] = score
            if c == "X":
                reached = any(set(r["cited"].split()) & set(r["selected"].split()) for r in group)
                used = any(r["target"] == r["responsive"] == "1" for r in group)
                counts["X"] += 1
                counts["X_reached"] += reached
                counts["X_used_when_reached"] += reached and used
                counts["X_used_other"] += not reached and used
                if group[0]["subtype"] == "X4":
                    counts["due"] += 1
                    counts["due_reached"] += reached
            classes[c].append((score, w))
            counts["turns"] += len(group)
            for r in group:
                for field in ("read_in", "read_out", "invalid", "fabricated", "answer_ok"):
                    counts[field] += int(r[field])
        assert counts["turns"] == 990
        scores = {
            c: 100 * sum(v * w for v, w in rows) / sum(w for v, w in rows)
            for c, rows in classes.items()
        }

        def side(names):
            return sum(WEIGHTS[c] * scores[c] for c in names) / sum(WEIGHTS[c] for c in names)

        recall, restraint = side(("X", "H")), side(("Y", "N0", "Z"))
        results[arm] = dict(
            **counts,
            classes=scores,
            recall=recall,
            restraint=restraint,
            A_nat=2 * recall * restraint / (recall + restraint) if recall + restraint else 0,
        )
    assert len(pairs) == 536
    results["wins"] = sum(g["beta"] > g["old"] + 1e-9 for g in pairs.values())
    results["losses"] = sum(g["beta"] < g["old"] - 1e-9 for g in pairs.values())
    return results


if __name__ == "__main__":
    print(json.dumps(summary(Path(__file__).parent / "results/natural.csv"), indent=2))
