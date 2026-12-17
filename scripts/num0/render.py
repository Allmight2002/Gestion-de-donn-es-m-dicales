"""NUM-0 : dessiner les feuilles FICTIVES du banc d'essai a partir de la carte des zones.

La mise en page (pages, positions et hauteurs) vient de la carte produite par
`scripts/num0-zones.mjs`, donc du vrai modele PAP-1. Le dessin des controles imite le rendu
PAP-2 sans le reproduire au pixel pres : le banc mesure la lecture d'une ecriture dans une zone
connue, pas la typographie. Les quatre reperes ArUco sont ajoutes dans les coins.

`fill_page` ecrit des valeurs dans les controles avec une police (option `--synthetique` du
banc) : c'est un essai de bout en bout de la chaine, jamais une mesure, car une police n'est
pas une ecriture manuscrite.
"""
from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

DPI = 300
PX_PER_MM = DPI / 25.4
WRITING_LINE_MM = {"compact": 8.0, "comfortable": 10.0}
CHECK_ROW_MM = {"compact": 5.0, "comfortable": 6.5}
BOX_MM = 4.0
LABEL_LINE_MM = 4.6
SHORT_CONTROL_MM = {"number": 24, "integer": 20, "date": 32, "datetime": 46, "time": 20}
HINTS = {"date": "jj / mm / aaaa", "time": "hh : mm", "datetime": "jj / mm / aaaa   hh : mm"}

FONT_DIRS = [Path("/usr/share/fonts/truetype/dejavu"), Path("/usr/share/fonts/truetype/liberation")]


def _font(size_pt: float, bold: bool = False, italic: bool = False) -> ImageFont.ImageFont:
    names = []
    if bold:
        names += ["DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"]
    if italic:
        names += ["DejaVuSans-Oblique.ttf", "LiberationSans-Italic.ttf"]
    names += ["DejaVuSans.ttf", "LiberationSans-Regular.ttf"]
    size_px = round(size_pt / 72 * DPI)
    for name in names:
        for folder in FONT_DIRS:
            if (folder / name).exists():
                return ImageFont.truetype(str(folder / name), size_px)
    return ImageFont.load_default(size_px)


def mm(value: float) -> int:
    return round(value * PX_PER_MM)


def _markers() -> dict:
    return json.loads((Path(__file__).with_name("markers.json")).read_text())["markers"]


def draw_marker(draw: ImageDraw.ImageDraw, marker: dict, bits: list[str]) -> None:
    module = marker["sizeMm"] / len(bits)
    for row, line in enumerate(bits):
        for col, bit in enumerate(line):
            if bit == "1":
                x = marker["xMm"] + col * module
                y = marker["yMm"] + row * module
                draw.rectangle([mm(x), mm(y), mm(x + module) - 1, mm(y + module) - 1], fill=0)


def cell_controls(cell: dict, density: str) -> dict:
    """Positions (mm, page) des controles d'une zone : boites de cases et zone d'ecriture."""
    line = WRITING_LINE_MM[density]
    row = CHECK_ROW_MM[density]
    x, y, w = cell["xMm"], cell["yMm"] + 1.0, cell["wMm"]
    controls: dict = {"label": (x, y), "boxes": [], "write": None, "lines": []}
    if cell["inline"]:
        label_w = min(w * 0.55, 3 + len(cell["label"]) * 1.75)
        cx, cy = x + label_w, y
    else:
        cx, cy = x, y + LABEL_LINE_MM + (3.9 if cell.get("description") else 0)
    pres = cell["presentation"]
    options = [c for c in cell["choices"] if c["kind"] == "option"]
    reasons = [c for c in cell["choices"] if c["kind"] == "missing_reason"]
    if pres == "short_entry":
        width = SHORT_CONTROL_MM.get(cell["type"], 24)
        controls["write"] = (cx, cy, width, line)
        cy += line
    elif pres == "calculated":
        controls["calculated"] = (cx, cy, 24, row)
        cy += row
    elif pres in ("yes_no", "choices"):
        cols = 2 if (pres == "yes_no" and cell["inline"]) else max(1, cell["optionColumns"])
        col_w = (w - (cx - x)) / cols
        for index, choice in enumerate(options):
            bx = cx + (index % cols) * col_w
            by = cy + (index // cols) * row
            controls["boxes"].append((choice, bx, by + (row - BOX_MM) / 2))
        cy += -(-len(options) // cols) * row
    elif pres in ("writing_lines", "terminology"):
        for index in range(max(1, cell["answerLines"])):
            controls["lines"].append((cx, cy + index * line, w, line))
        controls["write"] = (cx, cy, w, line * max(1, cell["answerLines"]))
        cy += line * max(1, cell["answerLines"])
    if reasons:
        cols = max(1, cell["reasonColumns"])
        col_w = w / cols
        for index, choice in enumerate(reasons):
            controls["boxes"].append((choice, x + (index % cols) * col_w, cy + (index // cols) * row + (row - BOX_MM) / 2))
    return controls


def draw_page(zone_map: dict, page: dict) -> Image.Image:
    density = zone_map["density"]
    image = Image.new("L", (mm(page["widthMm"]), mm(page["heightMm"])), 255)
    draw = ImageDraw.Draw(image)
    bits = _markers()
    for marker in page["markers"]:
        draw_marker(draw, marker, bits[str(marker["id"])])

    margin = zone_map["marginMm"]
    small, label_font, bold = _font(8), _font(9.5), _font(9.5, bold=True)
    total = len(zone_map["pages"])
    draw.text((mm(margin), mm(margin + 1)), zone_map["title"], font=_font(11, bold=True), fill=0)
    right = f"Version {zone_map['versionNumber']} · FR · Formulaire vierge"
    draw.text((mm(page["widthMm"] - margin) - draw.textlength(right, font=small), mm(margin + 2)), right, font=small, fill=0)
    footer_y = page["heightMm"] - margin - zone_map["footerMm"] + 1
    draw.text((mm(margin), mm(footer_y)), "Formulaire vierge, sans donnée patient · banc NUM-0, données fictives", font=small, fill=0)
    page_label = f"Page {page['page']} / {total}"
    draw.text((mm(page["widthMm"] - margin) - draw.textlength(page_label, font=small), mm(footer_y)), page_label, font=small, fill=0)

    for heading in page["headings"]:
        text = {"patient": "Fiche patient", "encounter": "Rencontre"}.get(heading["label"], heading["label"])
        if text:
            draw.text((mm(heading["xMm"]), mm(heading["yMm"] + 1)), text, font=_font(10.5, bold=True), fill=0)
            draw.line([mm(heading["xMm"]), mm(heading["yMm"] + heading["hMm"] - 0.5),
                       mm(page["widthMm"] - margin), mm(heading["yMm"] + heading["hMm"] - 0.5)], fill=120, width=2)

    for cell in page["cells"]:
        controls = cell_controls(cell, density)
        lx, ly = controls["label"]
        label = cell["label"] + (" *" if cell["required"] else "") + (" (suite)" if (cell.get("part") or 1) > 1 else "")
        draw.text((mm(lx), mm(ly)), label, font=bold if cell["required"] else label_font, fill=0)
        if cell.get("description") and not cell["inline"]:
            draw.text((mm(lx), mm(ly + LABEL_LINE_MM)), cell["description"], font=small, fill=80)
        if cell["presentation"] == "short_entry":
            x, y, w, h = controls["write"]
            draw.rectangle([mm(x), mm(y), mm(x + w), mm(y + h)], outline=0, width=2)
            hint = HINTS.get(cell["type"])
            if hint:
                draw.text((mm(x + 1), mm(y + h - 3.2)), hint, font=_font(6), fill=170)
            if cell.get("unit"):
                draw.text((mm(x + w + 1.5), mm(y + h / 2 - 1.8)), cell["unit"], font=label_font, fill=0)
        if "calculated" in controls:
            x, y, w, h = controls["calculated"]
            draw.rectangle([mm(x), mm(y), mm(x + w), mm(y + h)], outline=150, width=1)
            draw.text((mm(x + 1), mm(y + 0.8)), "Calculé", font=small, fill=120)
        for x, y, w, h in controls["lines"]:
            if cell["presentation"] == "terminology":
                draw.text((mm(x), mm(y + h - 4.5)), "Code :", font=label_font, fill=0)
                draw.line([mm(x + 12), mm(y + h - 0.8), mm(x + w * 0.35), mm(y + h - 0.8)], fill=0, width=2)
                draw.text((mm(x + w * 0.38), mm(y + h - 4.5)), "Libellé :", font=label_font, fill=0)
                draw.line([mm(x + w * 0.38 + 15), mm(y + h - 0.8), mm(x + w), mm(y + h - 0.8)], fill=0, width=2)
            else:
                draw.line([mm(x), mm(y + h - 0.8), mm(x + w), mm(y + h - 0.8)], fill=0, width=2)
        for choice, bx, by in controls["boxes"]:
            draw.rectangle([mm(bx), mm(by), mm(bx + BOX_MM), mm(by + BOX_MM)], outline=0, width=2)
            font = small if choice["kind"] == "missing_reason" else label_font
            draw.text((mm(bx + BOX_MM + 1.5), mm(by - 0.3)), choice["label"], font=font, fill=0)
    return image


def fill_page(image: Image.Image, zone_map: dict, page: dict, values: dict) -> Image.Image:
    """Ecrit des valeurs FICTIVES dans les controles (essai synthetique de la chaine)."""
    density = zone_map["density"]
    draw = ImageDraw.Draw(image)
    pen = _font(12, italic=True)
    for cell in page["cells"]:
        if cell["fieldKey"] not in values:
            continue
        value = values[cell["fieldKey"]]
        controls = cell_controls(cell, density)
        ticked: set = set()
        if isinstance(value, dict) and "__missing__" in value:
            ticked = {("missing_reason", value["__missing__"])}
            value = None
        elif cell["presentation"] in ("yes_no", "choices"):
            chosen = value if isinstance(value, list) else [value]
            ticked = {("option", v) for v in chosen}
            value = None
        for choice, bx, by in controls["boxes"]:
            if (choice["kind"], choice["value"]) in ticked:
                draw.line([mm(bx + 0.6), mm(by + 0.6), mm(bx + BOX_MM - 0.6), mm(by + BOX_MM - 0.6)], fill=20, width=5)
                draw.line([mm(bx + BOX_MM - 0.6), mm(by + 0.6), mm(bx + 0.6), mm(by + BOX_MM - 0.6)], fill=20, width=5)
        if value is not None and controls["write"]:
            x, y, w, h = controls["write"]
            text = written_form(cell, value)
            draw.text((mm(x + 1.5), mm(y + min(h, WRITING_LINE_MM[density]) - 6.2)), text, font=pen, fill=25)
    return image


def written_form(cell: dict, value) -> str:
    if cell["type"] == "date" and isinstance(value, str) and len(value) == 10:
        year, month, day = value.split("-")
        return f"{day}/{month}/{year}"
    if cell["type"] == "number":
        return str(value).replace(".", ",")
    return str(value)


def render_pdf(zone_map: dict, out: Path) -> None:
    pages = [draw_page(zone_map, page).convert("RGB") for page in zone_map["pages"]]
    out.parent.mkdir(parents=True, exist_ok=True)
    pages[0].save(out, "PDF", resolution=DPI, save_all=True, append_images=pages[1:])
