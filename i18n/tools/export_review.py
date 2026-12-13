"""Exports a language as a review spreadsheet for a project partner.

    python i18n/tools/export_review.py hr      -> i18n/review/hr.xlsx
    python i18n/tools/export_review.py all

Columns: Key | Where it appears | English | Draft translation | Correction | Comment.
Partners only type in the Correction (and optionally Comment) column;
import_review.py writes corrections back into the JSON files.
"""
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from common import I18N, LANGUAGES, ROOT, english, flatten, load_language, read_json

AREAS = [
    ("ui/common/", "Both tools: shared labels"),
    ("ui/eval/competency_copy/", "Evaluation Tool: results text per competency"),
    ("ui/eval/verdict/", "Evaluation Tool: overall result sentence"),
    ("ui/eval/", "Evaluation Tool: interface"),
    ("ui/guide/", "Crisis Resilience Guide: interface"),
    ("ui/pdf/", "PDF downloads"),
    ("question/", "Evaluation Tool: questions"),
    ("action/", "Crisis Resilience Guide: actions"),
    ("ui/map/", "Good Practice Map: interface"),
    ("case/", "Good Practice Map: cases"),
]


def area(key):
    return next((label for prefix, label in AREAS if key.startswith(prefix)), "")


def export(lang):
    en_flat = flatten(english())
    draft = flatten(load_language(lang))
    actions = english()["action"]
    titles = {c["id"]: c["title"] for c in read_json(ROOT / "map" / "cases.json")}

    wb = Workbook()
    ws = wb.active
    ws.title = f"SURE {lang}"
    headers = ["Key", "Where it appears", "English", "Draft translation", "Correction", "Comment"]
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="3F6B52")

    for key, text in en_flat.items():
        where = area(key)
        if key.startswith("action/"):
            action_id = key.split("/")[1]
            where += f" - \"{actions[action_id]['title']}\""
        elif key.startswith("case/"):
            where += f" - \"{titles[key.split('/')[1]]}\""
        ws.append([key, where, text, draft.get(key, ""), "", ""])

    widths = {"A": 18, "B": 34, "C": 60, "D": 60, "E": 60, "F": 30}
    for col, width in widths.items():
        ws.column_dimensions[col].width = width
    wrap = Alignment(wrap_text=True, vertical="top")
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = wrap
        row[4].fill = PatternFill("solid", fgColor="FFF8E1")
    ws.column_dimensions["A"].hidden = True
    ws.freeze_panes = "C2"

    notes = wb.create_sheet("How to review")
    for line in [
        "How to review this translation",
        "",
        "1. Read the 'Draft translation' column next to the English.",
        "2. If a line is wrong or sounds unnatural, write the corrected text in the yellow 'Correction' column.",
        "3. Leave 'Correction' empty when the draft is fine.",
        "4. Keep anything in curly brackets exactly as it is, e.g. {list}, {n}, {competency}. The tool fills these in.",
        "5. Some lines contain HTML such as <p>, <strong> or <a ...>. Keep the tags and only translate the text between them.",
        "6. Use 'Comment' for questions or notes to the SURE team.",
        "",
        "Please do not edit the English or Draft columns, and do not add or delete rows.",
    ]:
        notes.append([line])
    notes["A1"].font = Font(bold=True, size=13)
    notes.column_dimensions["A"].width = 110

    out_dir = I18N / "review"
    out_dir.mkdir(exist_ok=True)
    path = out_dir / f"{lang}.xlsx"
    wb.save(path)
    print(f"wrote {path}")


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    for lang in (LANGUAGES if args == ["all"] else args):
        export(lang)
