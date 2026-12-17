"""Shared helpers for the SURE translation tools.

Every translatable string is addressed by a path such as
``ui/eval/tier/priority/label``, ``question/1.1`` or
``action/3/guidelines/0/items/2`` or ``case/kicken-ohne-grenzen/outcomes/1``, so the checker, the review export and the
review import all agree on what a "string" is.

English comes from i18n/ui/en.json plus the base questions.json,
actions.json and map/cases.json. Other languages come from
i18n/{ui,questions,actions,cases}/{lang}.json.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
I18N = ROOT / "i18n"
LANGUAGES = ["sv", "de", "pt", "hr", "sr", "nl", "it", "fr", "hu", "mk"]
PLACEHOLDER = re.compile(r"\{(\w+)\}")


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def action_text(action):
    """The translatable part of one actions.json entry, in overlay shape."""
    out = {"title": action["title"], "overview": action.get("overview", "")}
    if action.get("guidelines"):
        out["guidelines"] = [
            {"heading": g.get("heading") or "", "items": list(g.get("items") or [])}
            for g in action["guidelines"]
        ]
    if action.get("cooperation_guidance"):
        out["cooperation_guidance"] = list(action["cooperation_guidance"])
    # Organisation names and case links stay as published.
    cases = []
    for ce in action.get("case_examples") or []:
        case = {k: ce[k] for k in ("title", "location", "context", "quote", "outcome") if ce.get(k)}
        if ce.get("key_approaches"):
            case["key_approaches"] = list(ce["key_approaches"])
        cases.append(case)
    if any(cases):
        out["case_examples"] = cases
    sources = action.get("sources_and_resources") or []
    if sources:
        out["source_titles"] = [s.get("title", "") for s in sources]
    return out


# Good Practice Map case fields that are translated. Titles, lead
# organisations, contacts, links and resource titles stay as published.
CASE_FIELDS = ["place", "start", "duration", "sport_text", "topics", "target_groups", "summary",
               "actors", "roles", "barriers", "outcomes", "recommendations"]


def case_text(case):
    """The translatable part of one map/cases.json entry, in overlay shape."""
    out = {}
    for field in CASE_FIELDS:
        value = case.get(field)
        if isinstance(value, list):
            value = [v for v in value if v]
        if value:
            out[field] = value
    return out


def english():
    ui = read_json(I18N / "ui" / "en.json")
    questions = {q["Question_ID"]: q["Question_Text"] for q in read_json(ROOT / "questions.json")["questions"]}
    actions = {str(a["id"]): action_text(a) for a in read_json(ROOT / "actions.json")}
    cases = {c["id"]: case_text(c) for c in read_json(ROOT / "map" / "cases.json")}
    return {"ui": ui, "question": questions, "action": actions, "case": cases}


def load_language(lang):
    """Returns the language's four files (missing files come back empty)."""
    def load(kind):
        path = I18N / kind / f"{lang}.json"
        return read_json(path) if path.exists() else {}

    return {"ui": load("ui"), "question": load("questions"), "action": load("actions"), "case": load("cases")}


FILE_FOR = {"ui": "ui", "question": "questions", "action": "actions", "case": "cases"}


def save_language(lang, data):
    for kind, folder in FILE_FOR.items():
        write_json(I18N / folder / f"{lang}.json", data[kind])


def flatten(node, prefix=""):
    """{path: string} for every string leaf."""
    out = {}
    if isinstance(node, dict):
        for k, v in node.items():
            out.update(flatten(v, f"{prefix}/{k}" if prefix else str(k)))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            out.update(flatten(v, f"{prefix}/{i}"))
    elif isinstance(node, str):
        out[prefix] = node
    return out


def set_path(root, path, value):
    """Sets a string at a flatten()-style path, creating dicts/lists on the way.

    Question IDs contain dots, never slashes, so "/" is a safe separator.
    """
    parts = path.split("/")
    node = root
    for i, part in enumerate(parts[:-1]):
        nxt = parts[i + 1]
        key = int(part) if isinstance(node, list) else part
        if isinstance(node, list):
            while len(node) <= key:
                node.append(None)
            if node[key] is None:
                node[key] = [] if nxt.isdigit() else {}
            node = node[key]
        else:
            if key not in node:
                # A numeric next segment is a list index (guideline groups,
                # items, sources); action, question and case ids sit
                # directly below "action"/"question"/"case".
                node[key] = [] if nxt.isdigit() else {}
            node = node[key]
    last = parts[-1]
    if isinstance(node, list):
        idx = int(last)
        while len(node) <= idx:
            node.append("")
        node[idx] = value
    else:
        node[last] = value
