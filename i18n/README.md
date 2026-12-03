# Translations

Both tools (`index.html` evaluation tool, `good.html` Crisis Resilience Guide) read their text from here.

| File | Holds |
| --- | --- |
| `ui/{lang}.json` | Every interface string, verdict copy and PDF label. `ui/en.json` is the source. |
| `questions/{lang}.json` | Question text by `Question_ID`, laid over `../questions.json`. |
| `actions/{lang}.json` | Action text by action `id`, laid over `../actions.json`. `source_titles` replaces link titles by position. |

English question and action text live only in `questions.json` / `actions.json`. Anything missing from a language file falls back to English. Category, crisis type, target group and stage values stay English in the data (they drive filters, colours and links); their display names are in `ui/{lang}.json` under `common`.

Languages: `en sv de pt hr sr nl it fr hu mk` (Serbian in Latin script). The language comes from `?lang=`, then the visitor's last choice, then the browser language.

## Partner review

```sh
cd i18n/tools
python export_review.py hr            # -> i18n/review/hr.xlsx (or "all")
python import_review.py hr hr-back.xlsx
python check.py                       # missing strings / broken {placeholders}
```

Partners only fill in the yellow **Correction** column. Corrections that drop a `{placeholder}` are rejected on import.

## Changing English text

1. Edit `ui/en.json`, `../questions.json` or `../actions.json`.
2. Run `python check.py`. It lists the strings every other language now needs.
3. Bump `DATA_VERSION` in `../i18n.js` so browsers fetch the new files.
