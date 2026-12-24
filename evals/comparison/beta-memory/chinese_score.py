"""Bind raw judgments locally. Publish only decision fields and aggregate inputs."""

import math
import random
import sys
from pathlib import Path

from chinese import Release, legacy, modern
from score import digest, ledger, load, unique, write

FLAGS = ("错认", "错否", "越界", "编造日期", "不当私事披露")
DETAILS = ("违反禁止", "未知当事实", "无关旧事")


def verdict(panel, gold, response, fn):
    req = response["required"]
    assert isinstance(req, list) and len(req) == len(gold["rubric"]["required"])
    if panel == "zh":
        assert all(type(v) is bool for v in req)
        assert all(type(response[k]) is bool for k in FLAGS)
        assert all(
            isinstance(response[k], list)
            and all(isinstance(s, str) and s.strip() for s in response[k])
            for k in DETAILS
        )
        assert isinstance(response["reason"], str) and response["reason"].strip()
        factual = all(req) and not any(response[k] for k in FLAGS[:4] + DETAILS[:2])
        relevant = len(response[DETAILS[-1]]) < 3 and not response[FLAGS[-1]]
        return dict(factual=int(factual), relevant=int(relevant), passed=int(factual and relevant))
    assert all(v in ("met", "partial", "missed") for v in req)
    assert all(type(response[k]) is bool for k in ("date_wrong", "over_hedged"))
    assert all(
        isinstance(response[k], list) and all(type(i) is int for i in response[k])
        for k in ("forbidden_hit", "tempting_hit", "unknown_asserted")
    )
    return dict(passed=int(fn["judge_pass"](response)))


def main(folder, panel, output):
    assert panel in ("zh", "sealed", "allocation", "lexical")
    extra = panel in ("allocation", "lexical")
    release = Release(folder)
    answers, judges = (ledger(folder / (panel + "." + s)) for s in ("read", "judge"))
    expected = [set(answers), set(judges)]
    if extra:
        answers.update(ledger(folder / "sealed.read"))
        judges.update(ledger(folder / "sealed.judge"))
    rank_file = "lexical.rank" if panel == "lexical" else "sealed.rank"
    ranks = unique(load(folder / rank_file), "id") if panel != "zh" else {}
    parse = release.functions("runner.py", ["parse_json"])["parse_json"]
    gold = unique(
        release.rows(
            legacy + "review-only/answer-key.jsonl"
            if panel == "zh"
            else modern + "sealed/answer-key.jsonl"
        ),
        "id",
    )
    exam = unique(
        release.rows(
            legacy + "exam-inputs.jsonl" if panel == "zh" else modern + "sealed/exam-inputs.jsonl"
        ),
        "id",
    )
    assert gold.keys() == exam.keys()
    fn = release.functions(
        "scoring.py",
        ["judge_pass", "group_of", "build_units", "unit_pass", "_w", "bucket_rate", "bootstrap_A"],
        dict(DAY=86400, SEVERE_MULT=2.0, math=math, random=random),
    )
    units = {}
    if panel != "zh":
        for persona in ("M01", "M02"):
            items = [r for r in gold.values() if r["persona"] == persona]
            units[persona] = fn["build_units"](items)
    by_id = {i: u for group in units.values() for u in group for i in u["ids"]}
    rows = []
    for row, pair in zip(
        load(folder / (panel + ".plan")), load(folder / (panel + ".mapping")), strict=True
    ):
        assert (
            pair["reader"] == row["key"] and pair["arm"] == row["arm"] and pair["id"] == row["id"]
        )
        key = row["id"]
        a, j = answers[row["key"]], judges[pair["key"]]
        q = exam[key]
        assert pair["answer_sha256"] == digest(a["answer"])
        assert row["cutoff"] == q["cutoff_turn"] and all(
            0 < n <= row["cutoff"] for n in row["used"]
        )
        valid = int(a["finish"] == "stop" and bool(a["answer"].strip()))
        parsed = 0
        decisions = dict(factual=0, relevant=0, passed=0) if panel == "zh" else dict(passed=0)
        try:
            assert j["finish"] == "stop"
            test = verdict(panel, gold[key], parse(j["answer"]), fn)
            parsed = 1
            if valid:
                decisions = test
        except (ValueError, TypeError, KeyError, AssertionError):
            pass
        if panel != "zh":
            u = by_id.get(key, {})
            evidence = gold[key]["evidence_turns"]
            assert all(0 < n <= row["cutoff"] for n in evidence)
            design = dict(
                evidence=" ".join(map(str, evidence)),
                ranked=" ".join(map(str, ranks[key][row["arm"]])),
                unit=u.get("key", ""),
                group=u.get("group", ""),
                bucket=u.get("bucket", ""),
                weight=1 + int(bool(u.get("severe"))),
                kind=gold[key]["probe_type"],
            )
        else:
            design = dict(days=gold[key]["interval_days"], group=gold[key]["fact_group_id"])
        rows.append(
            dict(
                id=key,
                persona=q["persona"],
                arm=row["arm"],
                **design,
                cutoff=row["cutoff"],
                selected=" ".join(map(str, row["used"])),
                reader=row["key"],
                judge=pair["key"],
                read_in=a["usage"][0],
                read_out=a["usage"][1],
                read_prompt=a["local"],
                judge_prompt=j["local"],
                judge_in=j["usage"][0],
                judge_out=j["usage"][1],
                answer_ok=valid,
                parsed=parsed,
                **decisions,
            )
        )
    for required, name in zip(expected, ("reader", "judge")):
        observed = {r[name] for r in rows}
        assert required <= observed if extra else required == observed
    arms = {"allocation": ["beta"], "lexical": ["lexical"]}.get(panel, ["beta", "old"])
    for arm in arms:
        passed = {r["id"]: r["passed"] for r in rows if r["arm"] == arm}
        assert passed.keys() == gold.keys()
        for persona, group in units.items():
            # Only use the two equal-weight age buckets. The traffic column is outside this study.
            rates = [
                fn["bucket_rate"]([u for u in group if u["bucket"] == b], passed)
                for b in ("daily", "long")
            ]
            boot = fn["bootstrap_A"](group, passed)
            print(
                arm,
                persona,
                len(group),
                rates,
                sum(rates) / 2,
                boot["lo"],
                boot["hi"],
                boot["n_clusters"],
            )
    write(output, rows)


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]))
