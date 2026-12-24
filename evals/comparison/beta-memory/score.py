"""Check complete research ledgers, then export anonymous, question-level outcomes."""

import csv
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path


def digest(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode()).hexdigest()


def load(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


def unique(rows, key):
    by_key = {r[key]: r for r in rows}
    assert len(rows) == len(by_key)
    return by_key


def ledger(path):
    run = load(Path(str(path) + ".run"))[-1]
    assert run["expected"] == digest(path.read_bytes()) and not run["stop"]
    requests = unique(load(path), "key")
    ordered = load(Path(str(path) + ".sent"))
    sent = unique(ordered, "key")
    assert [r["n"] for r in ordered] == list(range(1, len(sent) + 1))
    wire = load(Path(str(path) + ".wire"))
    outputs = unique(load(Path(str(path) + ".out")), "key")
    assert requests.keys() == sent.keys() == outputs.keys()
    assert len(wire) == len(outputs) == run["sent"] == run["wire"]
    assert [w["wire"] for w in wire] == list(range(1, len(wire) + 1))
    assert Counter(w["max"] for w in wire) == Counter(r["max"] for r in ordered)
    assert not Path(str(path) + ".fail").exists()
    for key, request in requests.items():
        assert key == digest(request["text"])
        assert all(request[k] == sent[key][k] for k in ["tokens", "max"])
        assert outputs[key]["finish"] in ("stop", "max-tokens")
    i, o = (sum(r["usage"][j] for r in outputs.values()) for j in (0, 1))
    assert 3 * i + 12 * o == run["reserved"] <= run["cap"]
    for key, request in requests.items():
        outputs[key]["local"] = request["tokens"]
    print(path.name, len(outputs), i, o, run["reserved"] / 1e7, run["expected"])
    return outputs


def write(path, rows):
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main(folder, panel, output):
    assert panel in ("oracle", "s")
    answers, judges = (ledger(folder / (panel + "." + stage)) for stage in ("read", "judge"))
    ranks = unique(load(folder / (panel + ".rank")), "id")
    rows = []
    for plan, mapping in zip(
        load(folder / (panel + ".plan")), load(folder / (panel + ".mapping")), strict=True
    ):
        assert plan["key"] == mapping["reader"]
        assert all(plan[k] == mapping[k] for k in ("id", "arm"))
        a, j = answers[plan["key"]], judges[mapping["judge"]]
        answer_ok = a["finish"] == "stop" and bool(a["answer"].strip())
        verdict = j["answer"].strip().lower() if j["finish"] == "stop" else ""
        rank = ranks[plan["id"]]
        rows.append(
            dict(
                id=plan["id"],
                arm=plan["arm"],
                category=plan["type"],
                records=rank["n"],
                ranked=" ".join(map(str, rank.get(plan["arm"], []))),
                selected=" ".join(map(str, plan["used"])),
                marked=" ".join(map(str, plan["marked"])),
                reader=plan["key"],
                judge=mapping["judge"],
                read_in=a["usage"][0],
                read_out=a["usage"][1],
                read_prompt=a["local"],
                judge_prompt=j["local"],
                judge_in=j["usage"][0],
                judge_out=j["usage"][1],
                answer_ok=int(answer_ok),
                verdict=verdict if verdict in ("yes", "no") else "invalid",
                correct=int(answer_ok and verdict == "yes"),
            )
        )
    assert len(rows) == 2500
    assert set(answers) == {r["reader"] for r in rows}
    assert set(judges) == {r["judge"] for r in rows}
    write(output, rows)


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]))
