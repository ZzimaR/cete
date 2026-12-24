"""Select an exploratory method-blind audit. Never send these prompts to a provider."""

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

from score import digest, load, unique

root = Path(__file__).parent / "results"


def sample():
    with (root / "s.csv").open(encoding="utf8", newline="") as f:
        pairs = defaultdict(dict)
        for r in csv.DictReader(f):
            if r["arm"] in ("beta", "old"):
                pairs[r["id"]][r["arm"]] = r
    discordant = [k for k, p in pairs.items() if p["beta"]["correct"] != p["old"]["correct"]]
    keys = sorted(discordant, key=lambda k: digest("audit-v1/" + k))[:16]
    return [sorted(pairs[k].values(), key=lambda r: digest("blind/" + r["reader"])) for k in keys]


if __name__ == "__main__":
    if len(sys.argv) > 1:
        folder = Path(sys.argv[1])
        answers = unique(load(folder / "s.read.out"), "key")
        questions = unique(json.loads((folder / "oracle.json").read_bytes()), "question_id")
        for i, pair in enumerate(sample(), 1):
            q = questions[pair[0]["id"]]
            print(i, q["question"], "| reference", q["answer"])
            for r in pair:
                print(answers[r["reader"]]["answer"])
    else:
        with (root / "audit.csv").open(encoding="utf8", newline="") as f:
            ratings = list(csv.DictReader(f))
        agreement = wins = losses = 0
        for i, (pair, review) in enumerate(zip(sample(), ratings, strict=True), 1):
            assert i == int(review["pair"])
            by_arm = {}
            for r, col in zip(pair, ("a", "b")):
                assert review[col] in ("1", "0")
                agreement += review[col] == r["correct"]
                by_arm[r["arm"]] = int(review[col])
            wins += by_arm["beta"] > by_arm["old"]
            losses += by_arm["beta"] < by_arm["old"]
        print(
            len(ratings),
            "pairs, agreement",
            agreement,
            "/",
            len(ratings) * 2,
            "beta wins/losses",
            wins,
            losses,
        )
