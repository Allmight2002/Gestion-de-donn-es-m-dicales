"""Genere `decision-cases.json` : cas de decision calcules PAR L'IMPLEMENTATION PYTHON (`values.py`).

Le fichier sert de contrat de parite : `supabase/functions/read-paper-form/decide_test.ts` verifie
que la version TypeScript rend exactement les memes decisions, et `test_num0.py` que `values.py`
les rend toujours. Donnees fictives uniquement.

    python3 scripts/num0/gen-decision-cases.py            # reecrit decision-cases.json
    python3 scripts/num0/gen-decision-cases.py --tables   # affiche les tables Unicode de decide.ts
"""
from __future__ import annotations

import json
import sys
import unicodedata
from pathlib import Path

import values

HERE = Path(__file__).resolve().parent
OUT = HERE / "decision-cases.json"

REASONS_FR = [
    {"code": "non_fait", "label": "Non fait"},
    {"code": "inconnu", "label": "Inconnu"},
    {"code": "non_applicable", "label": "Non applicable"},
    {"code": "refus", "label": "Refus du patient"},
    {"code": "non_documente", "label": "Non documenté"},
]
REASONS_EN = [
    {"code": "non_fait", "label": "Not done"},
    {"code": "inconnu", "label": "Unknown"},
    {"code": "non_applicable", "label": "Not applicable"},
]


def field(key, kind, *, label=None, unit=None, low=None, high=None, options=(), reasons=REASONS_FR, yes="Oui", no="Non"):
    return {"fieldKey": key, "label": label or key.replace("_", " ").capitalize(), "type": kind, "unit": unit,
            "minValue": low, "maxValue": high, "options": [{"value": v, "label": l} for v, l in options],
            "missingReasons": list(reasons), "yesLabel": yes, "noLabel": no}


F = {
    "poids": field("poids", "number", unit="kg", low=0, high=300),
    "temperature": field("temperature", "number", unit="°C", low=30, high=45, reasons=[]),
    "taille": field("taille", "number", unit="m"),
    "age": field("age", "integer", low=0, high=120),
    "enfants": field("enfants", "integer"),
    "motif": field("motif", "text"),
    "date": field("date_consultation", "date"),
    "naissance": field("naissance", "datetime"),
    "heure": field("heure_admission", "time"),
    "douleur": field("douleur", "boolean"),
    "pain": field("pain", "boolean", yes="Yes", no="No", reasons=REASONS_EN),
    "cote": field("cote", "select", options=[("droit", "Droit"), ("gauche", "Gauche"), ("bilateral", "Bilatéral")]),
    "stade": field("stade", "select", options=[("s1", "Stade 1"), ("s2", "Stade 2"), ("s3", "Stade 3")], reasons=[]),
    "complications": field("complications", "multiselect", options=[
        ("infection", "Infection"), ("hemorragie", "Hémorragie"), ("thrombose", "Thrombose"), ("autre", "Autre")]),
    "groupe": field("groupe", "select", options=[("grand", "Straße"), ("petit", "Petit")]),
}


def lu(ecrit="", coches=(), lisible=True):
    return {"ecrit": ecrit, "coches": list(coches), "lisible": lisible}


LONG_A = "Patient fictif adressé pour toux persistante depuis trois semaines, fièvre modérée le soir, " \
         "asthénie, pas d'hémoptysie, pas de perte de poids, antécédent d'asthme dans l'enfance, " \
         "traitement par paracétamol à la demande, examen pulmonaire avec quelques sibilants."
LONG_B = LONG_A.replace("sibilants", "sibilant").replace("trois", "3")

# (champ, lecture A, lecture B) ; les attendus sont calcules par values.py.
CASES = [
    # nombres : virgule, unite recopiee, bornes, format, desaccord
    ("poids", lu("72,5"), lu("72.5")),
    ("poids", lu("72.5 kg"), lu("72,5kg")),
    ("poids", lu("72,5"), lu("12,5")),
    ("poids", lu("725,0"), lu("725,0")),
    ("poids", lu("7?"), lu("7?")),
    ("poids", lu("-1"), lu("-1")),
    ("poids", lu("0"), lu("0,0")),
    ("poids", lu("300"), lu("300.0")),
    ("poids", lu(".5"), lu("0,5")),
    ("poids", lu("1 072"), lu("1072")),
    ("poids", lu("72\u00a0kg"), lu("72")),
    ("poids", lu("72\tkg"), lu("72")),
    ("poids", lu("٧٢"), lu("72")),
    ("poids", lu(""), lu("")),
    ("poids", lu(""), lu("72")),
    ("poids", lu("72"), None),
    (("poids"), None, None),
    ("poids", lu("72", lisible=False), lu("72")),
    ("poids", lu(coches=["Inconnu"]), lu(coches=["inconnu"])),
    ("poids", lu(coches=["Inconnu"]), lu("72")),
    ("poids", lu("72", coches=["Inconnu"]), lu("72")),
    ("poids", lu(coches=["Oui"]), lu(coches=["Oui"])),
    ("temperature", lu("38,2 °C"), lu("38.2°C")),
    ("temperature", lu("29.9"), lu("29.9")),
    ("temperature", lu(coches=["Inconnu"]), lu(coches=["Inconnu"])),
    ("taille", lu("1,75 m"), lu("1.75")),
    ("taille", lu("1.75"), lu("1.7500000000001")),
    ("taille", lu("+1.80"), lu("1,8")),
    ("taille", lu("1e3"), lu("1e3")),
    # entiers
    ("age", lu("42"), lu("42")),
    ("age", lu("42 ans"), lu("42")),
    ("age", lu("42,5"), lu("42,5")),
    ("age", lu("121"), lu("121")),
    ("age", lu("-0"), lu("0")),
    ("enfants", lu("3"), lu("4")),
    ("enfants", lu("1 2"), lu("12")),
    # texte
    ("motif", lu("Toux et fièvre"), lu("Toux et fievre")),
    ("motif", lu("Toux et fièvre"), lu("Toux sèche")),
    ("motif", lu("  Douleur   thoracique "), lu("douleur thoracique")),
    ("motif", lu("Céphalées"), lu("CEPHALEES")),
    ("motif", lu("Straße"), lu("strasse")),
    ("motif", lu("ΣΟΦΟΣ"), lu("σοφος")),
    ("motif", lu("ﬁèvre"), lu("fievre")),
    ("motif", lu("Toux\u2003sèche"), lu("Toux seche")),
    ("motif", lu("Toux\x1csèche"), lu("Toux seche")),
    ("motif", lu(LONG_A), lu(LONG_B)),
    ("motif", lu(LONG_A), lu(LONG_A.replace("asthme", "eczéma").replace("fièvre", "frissons"))),
    ("motif", lu("abcd"), lu("abce")),
    ("motif", lu("Fracture du col fémoral droit"), lu("Fracture du col fémoral droite")),
    ("motif", lu(coches=["Non documenté"]), lu(coches=["Non documente"])),
    ("motif", lu(coches=["Non fait"]), lu(coches=["Non applicable"])),
    ("motif", lu("x", coches=["Non fait"]), lu("x")),
    # dates et heures
    ("date", lu("12/03/2025"), lu("12-03-2025")),
    ("date", lu("1.3.2024"), lu("01/03/2024")),
    ("date", lu("12/03/25"), lu("12/03/2025")),
    ("date", lu("31/02/2025"), lu("31/02/2025")),
    ("date", lu("29/02/2024"), lu("29 / 02 / 2024")),
    ("date", lu("29/02/2023"), lu("29/02/2023")),
    ("date", lu("29/02/1900"), lu("29/02/1900")),
    ("date", lu("01/01/0000"), lu("01/01/0000")),
    ("date", lu("mars 2025"), lu("mars 2025")),
    ("date", lu("12/03/205"), lu("12/03/205")),
    ("date", lu("12/03/2025"), lu("13/03/2025")),
    ("heure", lu("8h30"), lu("08:30")),
    ("heure", lu("24:00"), lu("24:00")),
    ("heure", lu("12.5"), lu("12.5")),
    ("heure", lu("23 H 59"), lu("23h59")),
    ("naissance", lu("12/03/2025 8h05"), lu("12.03.2025 08:05")),
    ("naissance", lu("12/03/2025"), lu("12/03/2025")),
    ("naissance", lu("12/03/25 8h05"), lu("12/03/25 8h05")),
    ("naissance", lu("12/03/2025 25h05"), lu("12/03/2025 25h05")),
    ("naissance", lu("12 / 03 / 2025 8:05"), lu("12/03/2025 8:05")),
    # booleens
    ("douleur", lu(coches=["Oui"]), lu(coches=["oui"])),
    ("douleur", lu(coches=["non"]), lu(coches=["Non"])),
    ("douleur", lu(coches=["Oui"]), lu(coches=["Non"])),
    ("douleur", lu(coches=["Oui", "Non"]), lu(coches=["Oui"])),
    ("douleur", lu(), lu()),
    ("douleur", lu("oui"), lu(coches=["Oui"])),
    ("douleur", lu(coches=["Oui", "Oui"]), lu(coches=["Oui"])),
    ("douleur", lu(coches=["  "]), lu()),
    ("douleur", lu(coches=["Peut-être"]), lu(coches=["Oui"])),
    ("douleur", lu(coches=["Inconnu", "Non fait"]), lu(coches=["Inconnu"])),
    ("pain", lu(coches=["Yes"]), lu(coches=["YES"])),
    ("pain", lu(coches=["Unknown"]), lu(coches=["Unknown"])),
    ("pain", lu(coches=["Oui"]), lu(coches=["Yes"])),
    # listes
    ("cote", lu(coches=["Bilateral"]), lu(coches=["Bilatéral"])),
    ("cote", lu(coches=["Droit"]), lu(coches=["Droite"])),
    ("cote", lu(coches=["Droit", "Gauche"]), lu(coches=["Droit"])),
    ("cote", lu(coches=["Haut"]), lu(coches=["Droit"])),
    ("cote", lu(coches=["Droit"]), lu(coches=["Gauche"])),
    ("stade", lu(coches=["Stade 2"]), lu(coches=["stade 2"])),
    ("stade", lu(coches=["Stade"]), lu(coches=["Stade"])),
    ("stade", lu(coches=["Stade 1"]), lu(coches=["Stade 1"])),
    ("stade", lu(coches=["Stade 12"]), lu(coches=["Stade 1"])),  # deux libelles aussi proches : ambigu
    ("groupe", lu(coches=["STRASSE"]), lu(coches=["Straße"])),
    # choix multiple : ordre imprime quel que soit l'ordre lu
    ("complications", lu(coches=["Thrombose", "Infection"]), lu(coches=["Infection", "Thrombose"])),
    ("complications", lu(coches=["Hemorragie"]), lu(coches=["Hémorragie", "Hémorragie"])),
    ("complications", lu(coches=["Infection"]), lu(coches=["Infection", "Autre"])),
    ("complications", lu(coches=["Autre", "Inconnu"]), lu(coches=["Autre"])),
    ("complications", lu(), lu()),
    ("complications", lu(coches=["Refus du patient"]), lu(coches=["Refus patient"])),
    ("complications", lu(coches=["Infection", "Infexion"]), lu(coches=["Infection"])),
]


def expected(decision: dict) -> dict:
    return {key: decision[key] for key in ("status", "value", "reason") if key in decision}


def build() -> list[dict]:
    cases = []
    for key, read_a, read_b in CASES:
        cases.append({"field": F[key], "a": read_a, "b": read_b,
                      "expected": expected(values.decide(F[key], read_a, read_b))})
    return cases


def ts_tables() -> str:
    """Tables de `decide.ts` : classes de combinaison non nulles et repli de casse de Python."""
    ranges = []
    for cp in range(0x110000):
        if unicodedata.combining(chr(cp)):
            if ranges and ranges[-1][1] == cp - 1:
                ranges[-1][1] = cp
            else:
                ranges.append([cp, cp])
    combining = ",".join(f"{a:x}" if a == b else f"{a:x}-{b:x}" for a, b in ranges)
    folds = []
    for cp in range(0x110000):
        if 0xD800 <= cp <= 0xDFFF:
            continue
        ch = chr(cp)
        if ch.casefold() != ch.lower():
            folds.append(f"{cp:x}:" + ".".join(f"{ord(c):x}" for c in ch.casefold()))
    return (f"// Genere par scripts/num0/gen-decision-cases.py --tables : Unicode {unicodedata.unidata_version} "
            f"(Python {sys.version_info.major}.{sys.version_info.minor}).\n"
            + _ts_list("COMBINING", combining.split(","), ",") + _ts_list("CASEFOLD", folds, " "))


def _ts_list(name: str, items: list[str], sep: str, width: int = 100) -> str:
    lines, line = [], []
    for item in items:
        if line and len(sep.join(line + [item])) > width:
            lines.append(sep.join(line))
            line = []
        line.append(item)
    lines.append(sep.join(line))
    body = "".join(f"  '{text}',\n" for text in lines)
    return f"const {name} = [\n{body}].join('{sep}');\n"


def main() -> None:
    if "--tables" in sys.argv[1:]:
        print(ts_tables(), end="")
        return
    cases = build()
    OUT.write_text(json.dumps(cases, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(cases)} cas dans {OUT.name}")


if __name__ == "__main__":
    main()
