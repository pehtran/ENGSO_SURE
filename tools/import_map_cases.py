"""Imports the good-practice profiles for the map (map.html) from the D3.1 docx.

    python tools/import_map_cases.py [path/to/SURE_D3.1_Digital_Map_Content_Profiles.docx]

Writes map/cases.json and the case photos (map/img/<case-id>-<n>.jpg).
Coordinates and filter tags are not in the document; they come from the
hand-maintained map/case_meta.json and are merged in by case id. Rerun this
script whenever the docx is updated - it never edits case_meta.json, and it
reports any case that is missing metadata or key fields.

Document structure relied on (one profile per Heading 1):
  COUNTRY LINE (uppercase paragraph just before the heading)
  Heading 1: case title
  table: logo slot | "Label: value" facts; then Target groups, Description
         summary, Website, Contact information rows; then an "Active actors"
         header row followed by a two-cell row (actors | division of roles)
  paragraphs: "Barriers removed…", "…outcomes", "…practical recommendations"
              headings, each followed by bullet lines
  "Public evidence & implementation resources" heading + a one-cell table
  PHOTOS / NO PHOTOS / VIDEO markers with inline images
Some profiles are wrapped in Word content controls (w:sdt); those are unwrapped.
"""
import io
import json
import re
import sys
import unicodedata
from pathlib import Path

import docx
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DOCX = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "SURE_D3.1_Digital_Map_Content_Profiles.docx"
OUT_DIR = ROOT / "map"
IMG_DIR = OUT_DIR / "img"
MAX_IMG_WIDTH = 1400

FACT_KEYS = {
    "lead organisation": "lead",
    "pilot sport club": "pilot_club",
    "start date": "start",
    "duration": "duration",
    "country": "country",
    "type of sport": "sport",
    "type of sport/activity": "sport",
    "key topics": "topics",
}
SECTION_PATTERNS = [
    ("barriers", re.compile(r"^barriers removed", re.I)),
    ("outcomes", re.compile(r"outcomes$", re.I)),
    ("recommendations", re.compile(r"practical recommendations$", re.I)),
    ("resources", re.compile(r"^public evidence", re.I)),
]
BULLET = re.compile(r"^[•\-–·]\s*\.?\s*")


def slugify(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    return text[:60].rstrip("-")


def clean(text):
    text = text.replace(" ", " ")
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def bullet_text(text):
    text = clean(BULLET.sub("", clean(text)))
    # Tidy source typos such as "Special Olympics:.takes" / "Coaches:focus".
    text = re.sub(r":\.(?=\S)", ": ", text)
    text = re.sub(r"(?<=[A-Za-z]):(?=[A-Za-z])", ": ", text)
    return text


def blocks(document):
    """Yields ("p", Paragraph) / ("tbl", Table) in document order, unwrapping content controls."""
    def walk(parent):
        for el in parent.iterchildren():
            tag = el.tag.split("}")[1]
            if tag == "p":
                yield "p", Paragraph(el, document)
            elif tag == "tbl":
                yield "tbl", Table(el, document)
            elif tag == "sdt":
                content = el.find(qn("w:sdtContent"))
                if content is not None:
                    yield from walk(content)
    yield from walk(document.element.body)


def hyperlinks(element, document):
    """(text, url) for every hyperlink inside an XML element."""
    out = []
    for link in element.iter(qn("w:hyperlink")):
        rid = link.get(qn("r:id"))
        # Only visible runs: field codes repeat the link text otherwise.
        text = clean("".join(t.text or "" for t in link.iter(qn("w:t"))))
        if rid and rid in document.part.rels:
            out.append((text, document.part.rels[rid].target_ref))
    return out


def images_in(paragraph, document):
    out = []
    for blip in paragraph._element.iter(qn("a:blip")):
        rid = blip.get(qn("r:embed"))
        if rid:
            out.append(document.part.related_parts[rid])
    return out


def dedupe_resources(items):
    seen, out = set(), []
    for item in items:
        key = item["url"] or item["title"]
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def cell_lines(cell):
    return [clean(p.text) for p in cell.paragraphs if clean(p.text)]


def unique_cells(row):
    """python-docx repeats merged cells; keep each underlying cell once."""
    seen, out = set(), []
    for cell in row.cells:
        if id(cell._tc) in seen:
            continue
        seen.add(id(cell._tc))
        out.append(cell)
    return out


def parse_profile_table(table, document, case):
    for row in table.rows:
        cells = unique_cells(row)
        first = clean(cells[0].text).lower()
        if len(cells) >= 2 and any(":" in line for line in cell_lines(cells[-1])) and "lead organisation" in cells[-1].text.lower():
            facts = []
            for line in cell_lines(cells[-1]):
                label, _, value = line.partition(":")
                key = FACT_KEYS.get(label.strip().lower())
                if key and value.strip():
                    case[key] = clean(value)
                facts.append({"label": clean(label), "value": clean(value)})
            case["facts"] = facts
        elif first.startswith("target groups"):
            case["target_groups"] = clean(cells[-1].text)
        elif first.startswith("description summary"):
            case["summary"] = clean(cells[-1].text)
        elif first.startswith("website"):
            text = clean(cells[-1].text)
            links = hyperlinks(cells[-1]._tc, document)
            case["website"] = text if text.startswith("http") else (links[0][1] if links else "")
            case["website_label"] = text
        elif first.startswith("contact information"):
            contact = clean(cells[-1].text)
            case["contact"] = "" if re.fullmatch(r"[—\-–\s]*", contact) else contact
        elif first.startswith("active actors"):
            continue
        elif len(cells) == 2 and "actors" in case and not case["actors"]:
            case["actors"] = [bullet_text(t) for t in cell_lines(cells[0])]
            case["roles"] = [bullet_text(t) for t in cell_lines(cells[1])]
        elif len(cells) == 2 and not case.get("actors"):
            case["actors"] = [bullet_text(t) for t in cell_lines(cells[0])]
            case["roles"] = [bullet_text(t) for t in cell_lines(cells[1])]


def parse_resources(table, document):
    links = dict((text, url) for text, url in hyperlinks(table._tbl, document))
    out = []
    for cell in {id(c._tc): c for row in table.rows for c in row.cells}.values():
        for paragraph in cell.paragraphs:
            line = bullet_text(paragraph.text)
            if not line:
                continue
            match = re.match(r"^(.*?):\s*(https?://\S+)\s*$", line)
            if match:
                out.append({"title": clean(match.group(1)), "url": match.group(2)})
                continue
            para_links = hyperlinks(paragraph._element, document)
            if para_links:
                for text, url in para_links:
                    out.append({"title": text or line, "url": url})
            elif line.startswith("http"):
                out.append({"title": line, "url": line})
            else:
                out.append({"title": line, "url": links.get(line, "")})
    return out


def save_image(part, case_id, n):
    image = Image.open(io.BytesIO(part.blob))
    if image.mode in ("RGBA", "LA", "P"):
        background = Image.new("RGB", image.size, (255, 255, 255))
        image = image.convert("RGBA")
        background.paste(image, mask=image.split()[-1])
        image = background
    else:
        image = image.convert("RGB")
    if image.width > MAX_IMG_WIDTH:
        image = image.resize((MAX_IMG_WIDTH, round(image.height * MAX_IMG_WIDTH / image.width)), Image.LANCZOS)
    name = f"{case_id}-{n}.jpg"
    image.save(IMG_DIR / name, "JPEG", quality=76, optimize=True, progressive=True)
    return f"map/img/{name}", image.size


def main():
    document = docx.Document(DOCX)
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    for old in IMG_DIR.glob("*.jpg"):
        old.unlink()

    cases, case, last_caps, section, media_mode = [], None, "", None, None
    for kind, block in blocks(document):
        if kind == "p":
            text = clean(block.text)
            style = block.style.name if block.style is not None else ""
            if style.startswith("Heading 1"):
                if case is not None:
                    cases.append(case)
                if text.lower().startswith("how to use"):
                    case = None
                    continue
                case = {"title": text, "country_label": last_caps, "actors": [], "roles": [], "barriers": [],
                        "outcomes": [], "recommendations": [], "resources": [], "photos": [], "other_images": [],
                        "video": False}
                section, media_mode = None, None
                continue
            if text and text == text.upper() and re.search(r"[A-Z]", text) and len(text) < 80 \
                    and text not in ("PHOTOS", "NO PHOTOS", "VIDEO"):
                last_caps = text.title() if case is None else text.title()
                continue
            if case is None:
                continue
            if text.upper() in ("PHOTOS", "NO PHOTOS", "VIDEO"):
                media_mode = text.upper()
                if media_mode == "VIDEO":
                    case["video"] = True
                section = None
            matched = False
            for name, pattern in SECTION_PATTERNS:
                if text and pattern.search(text):
                    section, matched = name, True
                    break
            for part in images_in(block, document):
                # Images under "NO PHOTOS" are logos/website graphics, not photos.
                target = "other_images" if media_mode == "NO PHOTOS" else "photos"
                case[target].append(part)
            if matched or not text or media_mode:
                continue
            if section in ("barriers", "outcomes", "recommendations"):
                if text.lower().startswith("the programme helps tackling"):
                    continue
                case[section].append(bullet_text(text))
        else:
            if case is None:
                continue
            if section == "resources":
                case["resources"] = dedupe_resources(parse_resources(block, document))
                section = None
            elif "summary" not in case:
                parse_profile_table(block, document, case)
    if case is not None:
        cases.append(case)

    meta_path = OUT_DIR / "case_meta.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}

    problems, out = [], []
    for case in cases:
        case_id = slugify(re.split(r"[–/(]", case["title"])[0])
        case["id"] = case_id
        case["country_label"] = case["country_label"].replace("Of The", "of the")
        photos = []
        for n, part in enumerate(case.pop("photos"), 1):
            path, size = save_image(part, case_id, n)
            photos.append({"src": path, "w": size[0], "h": size[1]})
        case["photos"] = photos
        case["other_image_count"] = len(case.pop("other_images"))
        # The document's "Type of sport" is free text; the filter uses the
        # curated sport tags from case_meta.json.
        case["sport_text"] = case.pop("sport", "")
        m = meta.get(case_id)
        if m:
            case.update(m)
        else:
            problems.append(f"{case_id}: no entry in case_meta.json (coordinates/tags)")
        for field in ("lead", "summary", "website", "contact"):
            if not case.get(field):
                problems.append(f"{case_id}: missing {field}")
        out.append(case)

    (OUT_DIR / "cases.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(out)} cases written to map/cases.json")
    for case in out:
        print(f"  {case['id']:<42} {case['country_label'][:28]:<28} photos={len(case['photos'])} "
              f"barriers={len(case['barriers'])} outcomes={len(case['outcomes'])} recs={len(case['recommendations'])} "
              f"res={len(case['resources'])} actors={len(case['actors'])}")
    if problems:
        print("\nTo check:")
        for p in problems:
            print("  - " + p)


if __name__ == "__main__":
    main()
