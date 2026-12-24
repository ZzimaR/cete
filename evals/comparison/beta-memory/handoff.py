"""Classify responses to synthetic handoff decisions without a model judge."""

import json
import sys
from pathlib import Path

from chinese import batch
from score import digest, ledger, load, write

folder = Path(sys.argv[1])
inputs = json.loads((folder / "handoff.inputs").read_bytes())
assert len(inputs) == 288
if sys.argv[2] == "prepare":

    def contexts():
        for r in sorted(inputs, key=lambda row: digest("handoff/" + row["text"])):
            text = r.pop("text")
            assert "PRIVATE_NOTE" not in text
            yield r, text, 64

    batch(folder, "handoff", "read", contexts(), Path(sys.argv[3]))
else:
    assert sys.argv[2] == "score"
    responses = ledger(folder / "handoff.read")
    output = []
    for r in load(folder / "handoff.plan"):
        a = responses[r["key"]]
        value = a["answer"].strip() if a["finish"] == "stop" else ""
        outcome = {r["original"]: "initial", r["updated"]: "updated", "?": "unknown"}.get(
            value, "other"
        )
        output.append(
            dict(
                id=r["id"],
                branch=r["branch"],
                arm=r["arm"],
                stage=r["stage"],
                visible=r["visible"],
                outcome=outcome,
                reader=r["key"],
                read_prompt=a["local"],
                read_in=a["usage"][0],
                read_out=a["usage"][1],
            )
        )
    assert len(output) == 288
    write(Path(__file__).parent / "results/handoff.csv", output)
