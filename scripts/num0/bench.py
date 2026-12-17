"""NUM-0 : banc d'essai « dossier papier vers fiche », sur des feuilles FICTIVES uniquement.

Commandes (voir README.md) :
  feuilles     PDF du formulaire vierge avec reperes, a imprimer
  consignes    valeurs fictives a recopier a la main, une fiche par feuille (= valeurs attendues)
  synthetique  photos simulees remplies avec une police (essai de la chaine, jamais une mesure)
  lire         redressement, decoupe et double lecture des photos (appel au fournisseur)
  mesurer      mesures de la spec §5 et rapport

Aucune donnee reelle : le banc refuse de lire un dossier sans le fichier `FICTIF` a sa racine.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import random
import sys
import time
import zlib
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

import align
import read as reader
import render
import score as scoring
import values

PHOTO_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
SPLITS = (("dev", 0.4), ("test", 0.4), ("holdout", 0.2))
FICTIVE_MARKER = "FICTIF"

PHRASES = {
    "motif": ["Douleur abdominale depuis deux jours", "Toux et fièvre", "Contrôle tensionnel",
              "Céphalées récurrentes", "Suivi de plaie au genou", "Lombalgie après effort",
              "Fatigue et vertiges", "Renouvellement de traitement"],
    "default": ["RAS", "Patient fictif, examen sans particularité", "Bon état général",
                "Abdomen souple, indolore", "Auscultation normale", "Revoir dans un mois",
                "Œdème léger des chevilles", "Plaie propre, cicatrisation en cours"],
    "adresse_par": ["Dr Martin (fictif)", "Urgences", "Médecin traitant", "Centre de santé"],
}


def load_zone_map(path: Path) -> dict:
    zone_map = json.loads(path.read_text(encoding="utf-8"))
    if zone_map.get("format") != "num0-zones/1":
        sys.exit("Carte des zones inattendue : produisez-la avec scripts/num0-zones.mjs.")
    return zone_map


def all_cells(zone_map: dict) -> list[dict]:
    return [cell for page in zone_map["pages"] for cell in align.page_cells(zone_map, page["page"])]


def require_fictive(data: Path) -> None:
    if not (data / FICTIVE_MARKER).exists():
        sys.exit(f"{data} : fichier {FICTIVE_MARKER} absent. Ce banc ne lit que des feuilles fictives (RG-5).")


# --- consignes -----------------------------------------------------------------------------

def fictive_value(cell: dict, rng: random.Random):
    kind, unit = cell["type"], (cell.get("unit") or "")
    options = [c["value"] for c in cell["choices"] if c["kind"] == "option"]
    reasons = [c["value"] for c in cell["choices"] if c["kind"] == "missing_reason"]
    roll = rng.random()
    if roll < 0.12 and not cell["required"]:
        return None  # zone laissee vide
    if roll < 0.17 and reasons:
        return {values.MISSING_KEY: rng.choice(reasons)}
    if cell["presentation"] in ("yes_no", "choices"):
        if kind == "multiselect":
            chosen = rng.sample(options, rng.randint(1, min(3, len(options))))
            return [option for option in options if option in chosen]  # ordre des options
        return rng.choice(options)
    low, high = cell.get("minValue"), cell.get("maxValue")
    if kind in ("integer", "number"):
        defaults = {"kg": (40, 110), "m": (1.45, 1.95), "mmHg": (60, 180), "°C": (36.0, 40.0)}
        low, high = defaults.get(unit, (low if low is not None else 0, high if high is not None else 100))
        if kind == "integer":
            return rng.randint(int(low), int(high))
        digits = 2 if unit == "m" else 1
        return round(rng.uniform(low, high), digits)
    if kind == "date":
        start = dt.date(2019, 1, 1)
        return (start + dt.timedelta(days=rng.randint(0, 365 * 7))).isoformat()
    if kind == "time":
        return f"{rng.randint(7, 19):02d}:{rng.choice([0, 15, 30, 45]):02d}"
    if kind == "datetime":
        return f"{fictive_value({**cell, 'type': 'date', 'required': True}, rng)}T{rng.randint(7, 19):02d}:30"
    bank = PHRASES.get(cell["fieldKey"]) or PHRASES["motif" if "motif" in cell["fieldKey"] else "default"]
    if "dossier" in cell["fieldKey"]:
        return f"FIC-{rng.randint(1000, 9999)}"
    return rng.choice(bank)


def cmd_consignes(args) -> None:
    zone_map = load_zone_map(args.zones)
    rng = random.Random(args.graine)
    data = args.data
    (data / "feuilles").mkdir(parents=True, exist_ok=True)
    (data / FICTIVE_MARKER).write_text("Feuilles fictives du banc NUM-0. Aucune donnee reelle.\n", encoding="utf-8")
    counts = [round(args.n * share) for _, share in SPLITS]
    counts[0] += args.n - sum(counts)
    splits = [name for (name, _), count in zip(SPLITS, counts) for _ in range(count)]
    sheets = []
    for index, split in enumerate(splits, start=1):
        sheet = f"F{index:03d}"
        expected = {values_key(cell): fictive_value(cell, rng) for cell in all_cells(zone_map)}
        record = {"feuille": sheet, "cas": zone_map["case"], "partition": split, "main": "", "valeurs": expected}
        (data / "feuilles" / f"{sheet}.json").write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        sheets.append(record)
    render_instructions(zone_map, sheets, data / "consignes.pdf")
    print(f"{len(sheets)} fiches de consignes dans {data / 'feuilles'} et {data / 'consignes.pdf'}")


def values_key(cell: dict) -> str:
    return reader.zone_id(cell)


def display(cell: dict, value) -> str:
    if value is None:
        return "(laisser vide)"
    if isinstance(value, dict):
        label = next(c["label"] for c in cell["choices"] if c["value"] == value[values.MISSING_KEY])
        return f"cocher « {label} »"
    if cell["presentation"] in ("yes_no", "choices"):
        chosen = value if isinstance(value, list) else [value]
        labels = [c["label"] for c in cell["choices"] if c["kind"] == "option" and c["value"] in chosen]
        return "cocher « " + " », « ".join(labels) + " »"
    return render.written_form(cell, value) + (f" {cell['unit']}" if cell.get("unit") else "")


def render_instructions(zone_map: dict, sheets: list[dict], out: Path) -> None:
    cells = all_cells(zone_map)
    pages = []
    for start in range(0, len(sheets), 2):
        image = Image.new("L", (render.mm(210), render.mm(297)), 255)
        draw = ImageDraw.Draw(image)
        y = 12.0
        for sheet in sheets[start:start + 2]:
            draw.text((render.mm(12), render.mm(y)), f"Feuille {sheet['feuille']} ({sheet['partition']}) : à recopier à la main, données fictives",
                      font=render._font(11, bold=True), fill=0)
            y += 7
            for cell in cells:
                line = f"{cell['label']} : {display(cell, sheet['valeurs'][values_key(cell)])}"
                draw.text((render.mm(16), render.mm(y)), line[:110], font=render._font(9), fill=0)
                y += 5.2
            y += 8
        pages.append(image.convert("RGB"))
    pages[0].save(out, "PDF", resolution=render.DPI, save_all=True, append_images=pages[1:])


# --- synthetique -----------------------------------------------------------------------------

def simulate_photo(page_image: Image.Image, rng: random.Random) -> np.ndarray:
    """Photo de telephone simulee : perspective, rotation, flou, ombre, bruit, fond de table."""
    page = np.asarray(page_image.convert("L"), dtype=np.uint8)
    h, w = page.shape
    canvas_w, canvas_h = int(w * 1.25), int(h * 1.2)
    jitter = lambda: rng.uniform(-0.06, 0.06)  # noqa: E731
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    ox, oy = (canvas_w - w) / 2, (canvas_h - h) / 2
    dst = np.float32([[ox + jitter() * w, oy + jitter() * h], [ox + w + jitter() * w, oy + jitter() * h],
                      [ox + w + jitter() * w, oy + h + jitter() * h], [ox + jitter() * w, oy + h + jitter() * h]])
    matrix = cv2.getPerspectiveTransform(src, dst)
    photo = cv2.warpPerspective(page, matrix, (canvas_w, canvas_h), borderValue=90)
    shade = np.linspace(rng.uniform(0.55, 0.8), 1.0, canvas_w, dtype=np.float32)[None, :]
    photo = np.clip(photo.astype(np.float32) * shade + np.random.default_rng(rng.randint(0, 9999)).normal(0, 6, photo.shape), 0, 255)
    photo = cv2.GaussianBlur(photo.astype(np.uint8), (0, 0), rng.uniform(0.6, 1.4))
    scale = 3000 / canvas_h
    return cv2.resize(photo, (int(canvas_w * scale), 3000), interpolation=cv2.INTER_AREA)


def cmd_synthetique(args) -> None:
    zone_map = load_zone_map(args.zones)
    data = args.data
    require_fictive(data)
    rng = random.Random(args.graine)
    (data / "photos").mkdir(exist_ok=True)
    for path in sorted((data / "feuilles").glob("*.json"))[: args.n]:
        sheet = json.loads(path.read_text(encoding="utf-8"))
        flat = {key: value for key, value in sheet["valeurs"].items()}
        for page in zone_map["pages"]:
            image = render.draw_page(zone_map, page)
            page_values = {cell["fieldKey"]: flat.get(values_key(cell)) for cell in page["cells"] if flat.get(values_key(cell)) is not None}
            render.fill_page(image, zone_map, page, page_values)
            photo = simulate_photo(image, rng)
            cv2.imwrite(str(data / "photos" / f"{sheet['feuille']}-p{page['page']}.jpg"), photo, [cv2.IMWRITE_JPEG_QUALITY, 82])
        if not sheet.get("main"):
            sheet["main"] = "police"
            path.write_text(json.dumps(sheet, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Photos simulees dans {data / 'photos'} (essai de la chaine, pas une mesure).")


# --- lire ------------------------------------------------------------------------------------

def selected_sheets(data: Path, args) -> list[dict]:
    sheets = [json.loads(p.read_text(encoding="utf-8")) for p in sorted((data / "feuilles").glob("*.json"))]
    if args.partition:
        sheets = [s for s in sheets if s["partition"] == args.partition]
    if args.feuilles:
        wanted = set(args.feuilles.split(","))
        sheets = [s for s in sheets if s["feuille"] in wanted]
    return sheets


def cmd_lire(args) -> None:
    zone_map = load_zone_map(args.zones)
    data = args.data
    require_fictive(data)
    if args.partition == "holdout" and not args.holdout_confirme:
        sys.exit("Le holdout ne se lit qu'une fois, reglages figes : ajoutez --holdout-confirme.")
    client = None
    if not args.sans_appel:
        # NUM0_PROVIDER = deepseek ou anthropic ; vide : deepseek si DEEPSEEK_API_KEY existe.
        provider = (os.environ.get("NUM0_PROVIDER") or ("deepseek" if os.environ.get("DEEPSEEK_API_KEY") else "anthropic")).lower()
        if provider == "deepseek":
            client = reader.DeepSeekClient()
        else:
            import anthropic
            client = anthropic.Anthropic()
    out_dir = data / "sorties"
    out_dir.mkdir(exist_ok=True)
    photos = sorted(p for p in (data / "photos").iterdir() if p.suffix.lower() in PHOTO_SUFFIXES)
    total_cost = 0.0
    for sheet in selected_sheets(data, args):
        record = {"feuille": sheet["feuille"], "pages": []}
        for photo in [p for p in photos if p.stem.split("-")[0] == sheet["feuille"]]:
            entry: dict = {"photo": photo.name}
            started = time.monotonic()
            try:
                aligned = align.align_photo(align.load_photo(photo), zone_map)
            except align.PhotoRejected as error:
                entry["refusee"] = str(error)
                record["pages"].append(entry)
                continue
            cells = align.page_cells(zone_map, aligned.page)
            crops = {reader.zone_id(cell): align.crop_cell(aligned, cell) for cell in cells}
            entry.update({"page": aligned.page, "reperes": aligned.markers_found, "ecart_mm": round(aligned.reprojection_mm, 3)})
            if args.decoupes:
                crop_dir = out_dir / "decoupes" / sheet["feuille"]
                crop_dir.mkdir(parents=True, exist_ok=True)
                for key, crop in crops.items():
                    cv2.imwrite(str(crop_dir / f"p{aligned.page}-{key}.png"), crop)
            if client is None:
                record["pages"].append(entry)
                continue
            seed = zlib.crc32(f"{sheet['feuille']}-{aligned.page}".encode())
            read_a = reader.read_page(client, cells, crops, "A")
            read_b = reader.read_page(client, cells, crops, "B", seed=seed)
            entry["lectures"] = {name: {"modele": r.model, "erreur": r.error, "jetons": [r.input_tokens, r.output_tokens],
                                        "cout_usd": r.cost_usd(), "zones": r.reads} for name, r in (("A", read_a), ("B", read_b))}
            entry["decisions"] = {reader.zone_id(cell): values.decide(cell, read_a.reads.get(reader.zone_id(cell)), read_b.reads.get(reader.zone_id(cell)))
                                  for cell in cells}
            entry["duree_s"] = round(time.monotonic() - started, 2)
            total_cost += read_a.cost_usd() + read_b.cost_usd()
            record["pages"].append(entry)
        (out_dir / f"{sheet['feuille']}.json").write_text(json.dumps(record, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")
        print(f"{sheet['feuille']} : {len(record['pages'])} photo(s)")
    print(f"Cout fournisseur estime : {total_cost:.4f} USD")


# --- mesurer ---------------------------------------------------------------------------------

def cmd_mesurer(args) -> None:
    zone_map = load_zone_map(args.zones)
    data = args.data
    require_fictive(data)
    cells = {reader.zone_id(cell): cell for cell in all_cells(zone_map)}
    page_of = {reader.zone_id(cell): page["page"] for page in zone_map["pages"] for cell in align.page_cells(zone_map, page["page"])}
    results, pages_read, rejected, cost, durations = [], 0, [], 0.0, []
    for sheet in selected_sheets(data, args):
        out = data / "sorties" / f"{sheet['feuille']}.json"
        record = json.loads(out.read_text(encoding="utf-8")) if out.exists() else {"pages": []}
        decided: dict[str, dict] = {}
        for entry in record["pages"]:
            if "refusee" in entry:
                rejected.append({"feuille": sheet["feuille"], "photo": entry["photo"], "motif": entry["refusee"]})
                continue
            if "decisions" not in entry:
                continue
            pages_read += 1
            cost += sum(r["cout_usd"] for r in entry["lectures"].values())
            durations.append(entry.get("duree_s", 0))
            decided.update(entry["decisions"])
        for key, expected in sheet["valeurs"].items():
            if key not in cells:
                continue
            decision = decided.get(key, {"status": "rien", "reason": f"page_{page_of[key]}_non_lue"})
            results.append({"sheet": sheet["feuille"], "zone": key, "decision": decision, "expected": expected, "hand": sheet.get("main")})
    report = scoring.score(results, cells)
    report["pages_lues"] = pages_read
    report["photos_refusees"] = rejected
    report["cout_usd_total"] = round(cost, 6)
    report["cout_usd_par_page"] = round(cost / pages_read, 6) if pages_read else None
    report["duree_s_par_page"] = round(sum(durations) / len(durations), 2) if durations else None
    report["temps"] = scoring.timing_gain(data / "chronos.csv")
    thresholds = json.loads(Path(__file__).with_name("seuils.json").read_text(encoding="utf-8"))
    report["seuils"] = thresholds
    report["verdict"] = verdict(report, thresholds)
    suffix = f"-{args.partition}" if args.partition else ""
    (data / f"rapport{suffix}.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")
    (data / f"rapport{suffix}.md").write_text(markdown(report, args.partition), encoding="utf-8")
    print(markdown(report, args.partition))


def verdict(report: dict, thresholds: dict) -> dict:
    g = report["global"]
    rate, coverage = g["taux_erreurs_assurees"], g["couverture"]
    gain = (report["temps"] or {}).get("gain")
    return {
        "erreurs_assurees": None if rate is None else rate <= thresholds["taux_erreurs_assurees_max"],
        "couverture": None if coverage is None else coverage >= thresholds["couverture_min_parcours_a"],
        "temps": None if gain is None else gain >= thresholds["gain_temps_min"],
    }


def pct(value) -> str:
    return "n/d" if value is None else f"{value * 100:.1f} %"


def markdown(report: dict, partition: str | None) -> str:
    g = report["global"]
    ok = {True: "atteint", False: "NON atteint", None: "non mesuré"}
    lines = [
        f"# Banc NUM-0 : rapport{f' ({partition})' if partition else ''}",
        "",
        "Données fictives uniquement.",
        "",
        f"- Pages lues : {report['pages_lues']} ; photos refusées : {len(report['photos_refusees'])}",
        f"- Propositions : {g['propositions']} ; justes : {g['justes']} ; erreurs assurées : {g['erreurs_assurees']}",
        f"- Taux d'erreurs assurées : {pct(g['taux_erreurs_assurees'])} (seuil ≤ {pct(report['seuils']['taux_erreurs_assurees_max'])}, {ok[report['verdict']['erreurs_assurees']]})",
        f"- Couverture : {pct(g['couverture'])} (seuil ≥ {pct(report['seuils']['couverture_min_parcours_a'])}, {ok[report['verdict']['couverture']]})",
        f"- Gain de temps : {pct((report['temps'] or {}).get('gain'))} (seuil ≥ {pct(report['seuils']['gain_temps_min'])}, {ok[report['verdict']['temps']]})",
        f"- Coût fournisseur : {report['cout_usd_par_page']} USD par page ; durée moyenne : {report['duree_s_par_page']} s par page",
        "",
        "| Type | Propositions | Erreurs assurées | Couverture |",
        "|---|---|---|---|",
    ]
    for kind, row in report["par_type"].items():
        lines.append(f"| {kind} | {row['propositions']} | {row['erreurs_assurees']} | {pct(row['couverture'])} |")
    lines += ["", "| Main | Propositions | Erreurs assurées | Couverture |", "|---|---|---|---|"]
    for hand, row in report["par_main"].items():
        lines.append(f"| {hand} | {row['propositions']} | {row['erreurs_assurees']} | {pct(row['couverture'])} |")
    lines += ["", "Motifs sans proposition : " + (", ".join(f"{k} ({v})" for k, v in report["motifs_sans_proposition"].items()) or "aucun"), ""]
    return "\n".join(lines) + "\n"


# --- entree ----------------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Banc d'essai NUM-0 (donnees fictives uniquement).")
    sub = parser.add_subparsers(dest="commande", required=True)

    def common(p, data=True):
        p.add_argument("--zones", type=Path, required=True, help="carte produite par scripts/num0-zones.mjs")
        if data:
            p.add_argument("--data", type=Path, required=True, help="dossier du banc")

    p = sub.add_parser("feuilles")
    common(p, data=False)
    p.add_argument("--out", type=Path, required=True)
    p.set_defaults(run=lambda a: (render.render_pdf(load_zone_map(a.zones), a.out), print(a.out)))

    p = sub.add_parser("consignes")
    common(p)
    p.add_argument("--n", type=int, default=40)
    p.add_argument("--graine", type=int, default=1)
    p.set_defaults(run=cmd_consignes)

    p = sub.add_parser("synthetique")
    common(p)
    p.add_argument("--n", type=int, default=3)
    p.add_argument("--graine", type=int, default=7)
    p.set_defaults(run=cmd_synthetique)

    for name, run in (("lire", cmd_lire), ("mesurer", cmd_mesurer)):
        p = sub.add_parser(name)
        common(p)
        p.add_argument("--partition", choices=[s for s, _ in SPLITS])
        p.add_argument("--feuilles", help="liste F001,F002...")
        if name == "lire":
            p.add_argument("--sans-appel", action="store_true", help="redresser et decouper sans appeler le fournisseur")
            p.add_argument("--decoupes", action="store_true", help="enregistrer les zones decoupees pour les regarder")
            p.add_argument("--holdout-confirme", action="store_true")
        p.set_defaults(run=run)

    args = parser.parse_args(argv)
    args.run(args)


if __name__ == "__main__":
    main()
