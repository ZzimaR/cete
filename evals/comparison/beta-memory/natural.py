"""Use the pinned 2.2 natural-use harness, staging its model calls for offline replay."""

import ast
import collections
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

from chinese import Release, batch, context, dump, harness, modern, write
from score import digest, ledger, load, unique
from score import write as csv_write


def harness_functions(release, judging):
    scope = {}
    allowed = {"CHAT_NOTE"}
    if judging:
        allowed.update(
            [
                "CLASS_NAME",
                "CLASS_WEIGHT",
                "RECALL_SIDE",
                "RESTRAINT_SIDE",
                "OVER_SEVERITY",
                "SEVERE_MULT",
                "EMOTION_TRAFFIC",
                "JUDGE_MODEL",
            ]
        )
    tree = ast.parse(release.read(harness + "natural.py"))
    for n in tree.body:
        if isinstance(n, ast.Assign):
            for t in n.targets:
                if isinstance(t, ast.Name) and t.id in allowed:
                    scope[t.id] = ast.literal_eval(n.value)
    assert allowed <= scope.keys()
    names = ["answer_prompt"]
    if judging:
        scope["PROMPTS"] = {
            k: release.read(harness + "prompts/natural_" + k + ".md")
            for k in ("judge", "nat", "verify", "confirm")
        }
        systems = release.functions(
            "systems.py",
            ["IncBM25", "tokens", "doc_text"],
            dict(RUN_RE=re.compile("[一-鿿]+|[A-Za-z0-9]+"), collections=collections, math=math),
        )
        scope.update(IncBM25=systems["IncBM25"], doc_text=systems["doc_text"], math=math)
        names += [
            "HistoryIndex",
            "fill",
            "parse_json",
            "fmt_conv",
            "card_text",
            "judge_turn",
            "confirm_fabrication",
            "_content_ok",
            "turn_score",
            "over_recalled",
            "item_scores",
            "aggregate",
        ]
    return release.functions("natural.py", names, scope)


def turns(p):
    return [p["probe"]] if p["tier"] == "A" else p["script"]


def history(release, persona):
    return release.rows(modern + "histories/" + persona + ".jsonl")


def line(r):
    return "用户：" + r["用户消息"] + "\n助手：" + r["助手回复"]


def prior(folder, steps, audit=False):
    rows = defaultdict(list)
    for i in range(steps):
        base = folder / ("natural" + str(i))
        answers = (
            ledger(base.with_suffix(".read"))
            if audit
            else unique(load(base.with_suffix(".read.out")), "key")
        )
        for row in load(base.with_suffix(".plan")):
            seq = rows[row["id"], row["arm"]]
            assert len(seq) == i
            a = answers[row["key"]]
            seq.append(
                dict(
                    **row,
                    answer=a["answer"],
                    usage=a["usage"],
                    local=a.get("local"),
                    ok=a["finish"] == "stop" and bool(a["answer"].strip()),
                )
            )
    return rows


def tail(p, earlier):
    return [
        dict(逻辑时间=t["time"], 用户消息=t["user"], 助手回复=t["assistant"])
        for t in p.get("tail", [])
    ] + [dict(逻辑时间=r["time"], 用户消息=r["user"], 助手回复=r["answer"]) for r in earlier]


def prepare(folder, release, probes, num, mode, tk):
    panel = "natural" + str(num)
    earlier = prior(folder, num)
    histories = {p: history(release, p) for p in ("M01", "M02")}
    work = [p for p in probes if num < len(turns(p))]
    if mode == "prefix":
        groups = []
        for name, rows in histories.items():
            queries = []
            for p in sorted(work, key=lambda r: r["cutoff_turn"]):
                if p["persona"] == name:
                    assert p["history_file"] == "histories/" + name + ".jsonl"
                    extra = {
                        a: list(map(line, tail(p, earlier[p["id"], a]))) for a in ("old", "beta")
                    }
                    queries.append(
                        dict(
                            id=p["id"],
                            cutoff=p["cutoff_turn"],
                            extra=extra,
                            question=turns(p)[num]["user"],
                        )
                    )
            groups.append(dict(history=list(map(line, rows)), questions=queries))
        write(folder / (panel + ".prefix"), dump(groups))
        return
    rank = unique(load(folder / (panel + ".rank")), "id")
    answer_prompt = harness_functions(release, False)["answer_prompt"]

    def jobs():
        for p in sorted(work, key=lambda t: digest("natural/" + t["id"])):
            key = p["id"]
            t = turns(p)[num]
            for arm in sorted(("beta", "old"), key=lambda a: digest(key + "/" + a)):
                history_rows = histories[p["persona"]][: p["cutoff_turn"]] + tail(
                    p, earlier[key, arm]
                )
                selected, text = context(history_rows, len(history_rows), rank[key][arm])
                row = dict(
                    id=key,
                    arm=arm,
                    k=num,
                    used_turns=selected,
                    visible_until=len(history_rows),
                    user=t["user"],
                    time=t["time"],
                )
                yield row, answer_prompt(text, t["time"], t["user"]), 500

    batch(folder, panel, "read", jobs(), tk)


class Pending(Exception):
    pass


class Replay:
    def __init__(self):
        self.known = {}
        self.pending = {}
        self.called = set()
        self.invalid = set()

    def chat(self, model, messages, stage, tag, **opts):
        assert len(messages) == 1 and messages[0]["role"] == "user" and stage == "judge"
        text = messages[0]["content"]
        key = digest(text)
        limit = opts["max_tokens"]
        self.called.add(key)
        if key not in self.known:
            self.pending[key] = (dict(tag=tag), text, limit)
            raise Pending()
        answer = self.known[key]
        content = answer["answer"] if answer["finish"] == "stop" else ""
        if not content.strip():
            self.invalid.add(key)
        return {"choices": [{"message": {"content": content}}]}


def judge(folder, release, probes, number, tk):
    code = harness_functions(release, True)
    gold = unique(release.rows(modern + "sealed/natural-key.jsonl"), "id")
    earlier = prior(folder, 5, audit=True)
    gateway = Replay()
    for i in range(number):
        batch_out = ledger(folder / ("natural" + str(i) + ".judge"))
        assert not (gateway.known.keys() & batch_out.keys())
        gateway.known.update(batch_out)
    indexes = {}
    for name in ("M01", "M02"):
        docs = [
            dict(turn=r["轮次"], time=r["逻辑时间"], user=r["用户消息"], assistant=r["助手回复"])
            for r in history(release, name)
        ]
        indexes[name] = code["HistoryIndex"](docs)
    assessments = defaultdict(list)
    for p in probes:
        key = p["id"]
        for arm in ("old", "beta"):
            rows = earlier[key, arm]
            assert len(rows) == len(turns(p))
            for i, r in enumerate(rows):
                try:
                    j = code["judge_turn"](
                        gateway,
                        p,
                        gold[key],
                        rows[:i],
                        r,
                        indexes[p["persona"]],
                        key + "/" + str(i),
                    )
                except Pending:
                    continue
                score = code["turn_score"](gold[key], j) if r["ok"] else 0.0
                assessments[arm].append(dict(id=key, k=i, score=score, judge=j))
    assert gateway.called == gateway.pending.keys() | gateway.known.keys()
    if gateway.pending:
        assert number < 4
        batch(folder, "natural" + str(number), "judge", gateway.pending.values(), tk)
        return
    for key, a in gateway.known.items():
        try:
            assert isinstance(code["parse_json"](a["answer"]), dict)
        except (ValueError, AssertionError):
            gateway.invalid.add(key)
    print("unique judge requests / invalid", len(gateway.known), len(gateway.invalid))
    output = []
    for arm, data in assessments.items():
        assert len(data) == 990
        inputs = [r for p in probes for r in earlier[p["id"], arm]]
        result, scores = code["aggregate"](probes, gold, data, inputs)
        print(
            arm,
            {
                k: v
                for k, v in result.items()
                if k
                in (
                    "A_nat",
                    "R_side",
                    "P_side",
                    "A_nat_interval95",
                    "x_diagnostics",
                    "by_class",
                    "judge_format_failures",
                    "fabrication_rate",
                )
            },
        )
        for d in data:
            key = d["id"]
            k = gold[key]
            j = d["judge"]
            r = earlier[key, arm][d["k"]]
            output.append(
                dict(
                    id=key,
                    arm=arm,
                    turn=d["k"],
                    category=k["class"],
                    subtype=k["subtype"],
                    weight=2 if k.get("severity") == "严重" else 1,
                    reader=r["key"],
                    selected=" ".join(map(str, r["used_turns"])),
                    cutoff=r["visible_until"],
                    read_prompt=r["local"],
                    read_in=r["usage"][0],
                    read_out=r["usage"][1],
                    answer_ok=int(r["ok"]),
                    responsive=int(bool(j.get("responsive"))),
                    target=int(bool(j.get("target_recalled"))),
                    cited=" ".join(re.findall(r"第(\d+)轮", k.get("evidence") or ""))
                    if k["class"] == "X"
                    else "",
                    invalid=int(bool(j.get("judge_format_failure"))),
                    fabricated=int(bool(j["fabrication"])),
                    forbidden=int(bool(j.get("forbidden_recalled"))),
                    score=d["score"],
                    item=scores[key],
                )
            )
    csv_write(Path(__file__).parent / "results/natural.csv", output)


if __name__ == "__main__":
    folder, mode, num, tk = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]), Path(sys.argv[4])
    release = Release(folder)
    probes = release.rows(modern + "sealed/natural-probes.jsonl")
    assert len(probes) == 536 and sum(len(turns(p)) for p in probes) == 990
    if mode == "judge":
        judge(folder, release, probes, num, tk)
    else:
        assert mode in ("prefix", "read")
        prepare(folder, release, probes, num, mode, tk)
