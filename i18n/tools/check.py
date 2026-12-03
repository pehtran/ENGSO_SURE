"""Checks every translation against English.

Reports, per language: strings missing or extra compared with English,
strings left identical to English (often a sign of an untranslated line),
and {placeholder} mismatches, which would break the page.

    python i18n/tools/check.py          # all languages
    python i18n/tools/check.py de hu    # just these

Exits with status 1 if anything is missing or a placeholder is wrong.
"""
import sys

from common import LANGUAGES, PLACEHOLDER, english, flatten, load_language

# Strings that legitimately stay the same in every language.
SAME_OK_SUFFIXES = ("/sure_logo_alt",)
# Plural groups may carry extra CLDR forms (e.g. "few" in Croatian/Serbian).
PLURAL_GROUPS = ("ui/eval/based_on/",)


def check(lang, en_flat):
    flat = flatten(load_language(lang))
    missing = sorted(k for k in en_flat if en_flat[k].strip() and (k not in flat or not flat[k].strip()))
    extra = sorted(k for k in flat if k not in en_flat and not k.startswith(PLURAL_GROUPS))
    placeholders = sorted(
        k for k in en_flat
        if k in flat and set(PLACEHOLDER.findall(en_flat[k])) != set(PLACEHOLDER.findall(flat[k]))
    )
    same = sorted(
        k for k in en_flat
        if k in flat and flat[k] == en_flat[k] and len(en_flat[k]) > 12 and not k.endswith(SAME_OK_SUFFIXES)
    )
    return missing, extra, placeholders, same


def main(langs):
    en_flat = flatten(english())
    failed = False
    for lang in langs:
        missing, extra, placeholders, same = check(lang, en_flat)
        done = len(en_flat) - len(missing)
        print(f"[{lang}] {done}/{len(en_flat)} strings translated")
        for title, keys in (("missing", missing), ("extra (not in English)", extra),
                            ("placeholder mismatch", placeholders), ("identical to English", same)):
            if keys:
                print(f"  {title}: {len(keys)}")
                for k in keys[:15]:
                    print(f"    {k}")
                if len(keys) > 15:
                    print(f"    ... and {len(keys) - 15} more")
        if missing or placeholders:
            failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or LANGUAGES))
