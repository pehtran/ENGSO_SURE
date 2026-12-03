"""Writes a partner's corrections from a review spreadsheet back into the JSON.

    python i18n/tools/import_review.py hr path/to/hr-reviewed.xlsx

Only rows with text in the Correction column are applied. Run check.py
afterwards to confirm nothing (such as a {placeholder}) was broken.
"""
import sys

from openpyxl import load_workbook

from common import LANGUAGES, PLACEHOLDER, english, flatten, load_language, save_language, set_path


def main(lang, path):
    if lang not in LANGUAGES:
        sys.exit(f"unknown language {lang!r}; expected one of {', '.join(LANGUAGES)}")
    en_flat = flatten(english())
    data = load_language(lang)
    ws = load_workbook(path, read_only=True).worksheets[0]

    applied, warnings = 0, []
    for row in ws.iter_rows(min_row=2, values_only=True):
        key, correction = row[0], row[4] if len(row) > 4 else None
        if not key or correction is None or not str(correction).strip():
            continue
        correction = str(correction).strip()
        if key not in en_flat:
            warnings.append(f"skipped unknown key {key}")
            continue
        if set(PLACEHOLDER.findall(en_flat[key])) != set(PLACEHOLDER.findall(correction)):
            warnings.append(f"skipped {key}: placeholders must match English {sorted(set(PLACEHOLDER.findall(en_flat[key])))}")
            continue
        set_path(data, key, correction)
        applied += 1

    save_language(lang, data)
    print(f"[{lang}] applied {applied} corrections")
    for w in warnings:
        print("  " + w)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
