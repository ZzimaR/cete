"""Export transport counts and token usage only. Never include prompts or answers."""

import sys
from pathlib import Path

from score import ledger, load, write


def summary(path):
    responses = ledger(path)
    run = load(Path(str(path) + ".run"))[-1]
    inputs = sum(r["usage"][0] for r in responses.values())
    local = sum(r["local"] for r in responses.values())
    outputs = sum(r["usage"][1] for r in responses.values())
    assert run["provider"] == "deepseek-account" and run["model"] == "deepseek-flash"
    return dict(
        batch=path.name,
        prompt_file_sha256=run["expected"],
        sent=run["sent"],
        wire=run["wire"],
        received=len(responses),
        input_tokens=inputs,
        output_tokens=outputs,
        capped=sum(r["finish"] == "max-tokens" for r in responses.values()),
        empty=sum(not r["answer"].strip() for r in responses.values()),
        local_prompt=local,
        peak_usd=f"{(3 * (local + 128 * len(responses)) + 12 * outputs) / 1e7:.7f}",
    )


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    rows = [summary(folder / p.name[:-4]) for p in sorted(folder.glob("*.run"))]
    print(
        "total",
        sum(r["sent"] for r in rows),
        sum(r["local_prompt"] for r in rows),
        sum(r["output_tokens"] for r in rows),
        round(sum(float(r["peak_usd"]) for r in rows), 7),
    )
    write(Path(__file__).parent / "results/requests.csv", rows)
