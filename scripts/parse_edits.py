"""Extract highlighted (red/yellow) cells from the 'Edits' sheet into edits.json.

Red  (FFFFCCCC) = value changed from a non-blank Original value.
Yellow (FFFFFFCC) = value was blank in Original, now populated.

Usage: py scripts/parse_edits.py "<xlsx path>" [output.json]
"""
import sys, json
import openpyxl

import re

YELLOW = "FFFFFFCC"
RED = "FFFFCCCC"
HEADER_ROW = 6
FIRST_DATA_ROW = 7

# Real part numbers look like PIC32CM/CX/CZ followed by alphanumerics with no
# spaces. The bottom of the sheet has footnote rows in column A (e.g. "Assume
# RTC is 32-bit...") that must NOT be treated as parts.
PART_RE = re.compile(r"^PIC32C[MXZ][0-9A-Z]{6,}$")

def main():
    xlsx = sys.argv[1] if len(sys.argv) > 1 else "Parametric Update week of 260522 (1).xlsx"
    out = sys.argv[2] if len(sys.argv) > 2 else "edits.json"

    wb = openpyxl.load_workbook(xlsx)  # full load: we need cell fill styles
    ws = wb["Edits"]

    headers = {}
    for c in ws[HEADER_ROW]:
        if c.value is not None:
            headers[c.column] = str(c.value).strip()

    parts = []
    skipped_notes = []
    for row in ws.iter_rows(min_row=FIRST_DATA_ROW):
        name = row[0].value
        if not name:
            continue
        name_str = str(name).strip()
        # Skip footnote / methodology rows that aren't real part numbers.
        if not PART_RE.match(name_str):
            skipped_notes.append(name_str[:60])
            continue
        edits = []
        for c in row:
            f = c.fill
            rgb = str(getattr(f.fgColor, "rgb", None)) if (f and f.patternType) else None
            if rgb in (YELLOW, RED):
                edits.append({
                    "column": headers.get(c.column, f"col{c.column}"),
                    "value": c.value,
                    "color": "yellow" if rgb == YELLOW else "red",
                })
        if edits:
            parts.append({"part": str(name).strip(), "edits": edits})

    payload = {
        "source": xlsx,
        "partCount": len(parts),
        "cellCount": sum(len(p["edits"]) for p in parts),
        "parts": parts,
    }
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    print(f"Wrote {out}: {payload['partCount']} parts, {payload['cellCount']} highlighted cells")
    if skipped_notes:
        print(f"Skipped {len(skipped_notes)} non-part note row(s) in column A.")

if __name__ == "__main__":
    main()
