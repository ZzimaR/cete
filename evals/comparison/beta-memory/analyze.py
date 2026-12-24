"""Recompute paired analyses from the public ledger, without models or dependencies."""

import csv
import json
import random
import sys
from collections import defaultdict
from math import comb
from pathlib import Path


def comparison(diff):
    wins, losses = diff.count(1), diff.count(-1)
    n = wins + losses
    p = min(1, 2 * sum(comb(n, i) for i in range(min(wins, losses) + 1)) / 2**n)
    return dict(
        wins=wins,
        losses=losses,
        ties=len(diff) - n,
        delta_pp=round(sum(diff) * 100 / len(diff), 3),
        exact_p=p,
    )


def interval(diff):
    rng = random.Random(20261224)
    n = len(diff)
    samples = sorted(sum(rng.choices(diff, k=n)) for _ in range(10000))
    return [round(samples[i] * 100 / n, 3) for i in (249, 9749)]


def holm(rows):
    ordered = sorted(rows, key=lambda x: x["exact_p"])
    current = 0
    for i, row in enumerate(ordered):
        current = min(1, max(current, (len(rows) - i) * row["exact_p"]))
        row["holm_p"] = current


def usage(rows):
    tokens = [
        sum(int(r[k]) for r in rows) for k in ("read_in", "read_out", "judge_in", "judge_out")
    ]
    prompts = [sum(int(r[k]) for r in rows) for k in ("read_prompt", "judge_prompt")]
    return dict(
        read_in=tokens[0],
        read_out=tokens[1],
        judge_in=tokens[2],
        judge_out=tokens[3],
        read_prompt=prompts[0],
        judge_prompt=prompts[1],
        peak_estimate_usd=((sum(prompts) + 256 * len(rows)) * 3 + sum(tokens[1::2]) * 12) / 1e7,
    )


def all_marked(r):
    return bool(r["marked"]) and set(r["marked"].split()) <= set(r["selected"].split())


def correct(r):
    y = int(r["correct"])
    assert y == int(r["answer_ok"] == "1" and r["verdict"] == "yes")
    return y


def arm_summary(rows):
    complete = [r for r in rows if all_marked(r)]
    marked = [r for r in rows if r["marked"]]
    positive = [r for r in marked if r["category"] != "abstention"]
    positive_full = [r for r in positive if all_marked(r)]
    recent = [int(i) >= int(r["records"]) - 32 for r in rows for i in r["ranked"].split()]
    return dict(
        n=len(rows),
        ok=sum(map(correct, rows)),
        labeled=len(marked),
        non_abstaining=len(positive),
        complete_positive=len(positive_full),
        complete_positive_ok=sum(map(correct, positive_full)),
        rank_total=len(recent),
        latest_32=sum(recent),
        complete=len(complete),
        complete_ok=sum(map(correct, complete)),
        labeled_ok=sum(map(correct, marked)),
        invalid=sum(r["verdict"] == "invalid" for r in rows),
        unfinished=sum(r["answer_ok"] == "0" for r in rows),
        **usage(rows),
    )


def panel_summary(panel, path):
    with path.open(encoding="utf8", newline="") as f:
        rows = list(csv.DictReader(f))
    arms = defaultdict(dict)
    strata = defaultdict(set)
    for r in rows:
        assert r["id"] not in arms[r["arm"]]
        arms[r["arm"]][r["id"]] = r
        strata[r["category"]].add(r["id"])
    ids = sorted(arms["beta"])
    assert sum(map(len, strata.values())) == len(ids) == 500
    assert len(arms) == 5 and all(sorted(a) == ids for a in arms.values())
    assert all(len({a[i]["marked"] for a in arms.values()}) == 1 for i in ids)
    paired = {}
    for name, arm in sorted(arms.items()):
        if name == "beta":
            continue
        pairs = [(arms["beta"][i], arm[i]) for i in ids]
        diff = [correct(b) - correct(a) for b, a in pairs]
        row = comparison(diff)
        row["same_prompt"] = sum(a["reader"] == b["reader"] for b, a in pairs)
        row["coverage_delta"] = sum(int(all_marked(b)) - int(all_marked(a)) for b, a in pairs)
        if panel == "s" and name == "old":
            row["ci95_pp"] = interval(diff)
        paired[name] = row
    holm([r for r in paired.values() if "ci95_pp" not in r])
    counts = {
        k: {"n": len(v), **{a: sum(correct(arm[i]) for i in v) for a, arm in sorted(arms.items())}}
        for k, v in sorted(strata.items())
    }
    physical = {}
    cost = 0
    for job, stage in [("reader", "read"), ("judge", "judge")]:
        unique = {}
        for r in rows:
            pair = tuple(int(r[stage + "_" + field]) for field in ["in", "out", "prompt"])
            assert unique.setdefault(r[job], pair) == pair
        i, o, prompt = map(sum, zip(*unique.values()))
        physical[stage] = dict(n=len(unique), input=i, output=o, prompt=prompt)
        cost += 3 * (prompt + 128 * len(unique)) + 12 * o
    return dict(
        physical=physical,
        peak_estimate_usd=cost / 1e7,
        contrasts=paired,
        categories=counts,
        arms={k: arm_summary(list(a.values())) for k, a in sorted(arms.items())},
    )


if __name__ == "__main__":
    root = Path(__file__).parent / "results"
    panels = sys.argv[1:] or ("oracle", "s")
    print(json.dumps({p: panel_summary(p, root / (p + ".csv")) for p in panels}, indent=2))
