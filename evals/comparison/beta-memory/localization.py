"""Optional offline attribution on the direct panel. Never generates answers."""

import sys
from collections import Counter
from pathlib import Path

from allocation import data
from chinese import Release, lexical_rank, modern
from score import load, unique


def audit(folder, trace):
    release = Release(folder)
    queries = unique(release.rows(modern + "sealed/exam-inputs.jsonl"), "id")
    pools = unique(load(trace), "id")
    original = data("sealed")
    reference = data("lexical")
    assert pools.keys() == queries.keys() and len(queries) == 2184
    counts = {"M01": Counter(), "M02": Counter()}
    for order in lexical_rank(release, queries, full=True):
        key = order["id"]
        initial = original[key, "beta"]
        alternative = reference[key, "lexical"]
        top = pools[key]["beta"]
        ranked = order["lexical"]
        assert top == list(map(int, initial["ranked"].split()))
        assert ranked[:8] == list(map(int, alternative["ranked"].split()))
        cutoff = queries[key]["cutoff_turn"]
        pool = set(pools[key]["pool"])
        assert all(0 < n <= cutoff for n in pool) and set(top) <= pool
        filtered = [n for n in ranked if n in pool][:8]
        evidence = set(map(int, initial["evidence"].split()))
        if not evidence:
            continue
        c = counts[initial["persona"]]
        c["labeled"] += 1
        c["beta"] += bool(evidence.intersection(top))
        c["filtered"] += bool(evidence.intersection(filtered))
        c["full"] += bool(evidence.intersection(ranked[:8]))
        recent = set(range(max(1, cutoff - 5), cutoff + 1))
        seen = set(map(int, initial["selected"].split()))
        assert seen <= recent.union(top)
        if initial["passed"] == "1":
            stage = "pass"
        elif not evidence.intersection(recent | pool):
            stage = "initial"
        elif not evidence.intersection(recent.union(top)):
            stage = "top8"
        elif not evidence.intersection(seen):
            stage = "packing"
        else:
            stage = "downstream"
        c[stage] += 1
        if alternative["passed"] > initial["passed"]:
            c["win_" + stage] += 1
    for name, c in counts.items():
        print(name, dict(c))
    print("all", dict(sum(counts.values(), Counter())))


if __name__ == "__main__":
    audit(Path(sys.argv[1]), Path(sys.argv[2]))
