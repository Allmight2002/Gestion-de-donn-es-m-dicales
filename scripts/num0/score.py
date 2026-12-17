"""NUM-0 : mesures du banc (spec §5) a partir des propositions et des valeurs attendues."""
from __future__ import annotations

import csv
from collections import Counter, defaultdict
from pathlib import Path

from values import expected_equal


def classify(cell: dict, decision: dict, expected) -> str:
    filled = expected is not None
    if decision["status"] == "propose":
        if not filled:
            return "erreur_sur_vide"
        return "juste" if expected_equal(cell, decision["value"], expected) else "erreur_sur_rempli"
    if decision["status"] == "vide":
        return "vide_juste" if not filled else "manque"
    return "manque" if filled else "rien_sur_vide"


def score(results: list[dict], cells_by_key: dict[str, dict]) -> dict:
    """`results` : une entree par (feuille, zone) avec decision, valeur attendue et contexte."""
    totals = Counter()
    by_type: dict[str, Counter] = defaultdict(Counter)
    by_hand: dict[str, Counter] = defaultdict(Counter)
    reasons = Counter()
    errors = []
    for item in results:
        cell = cells_by_key[item["zone"]]
        outcome = classify(cell, item["decision"], item["expected"])
        for bucket in (totals, by_type[cell["type"]], by_hand[item.get("hand") or "?"]):
            bucket[outcome] += 1
            bucket["attendus_remplis"] += item["expected"] is not None
        if item["decision"]["status"] == "rien":
            reasons[item["decision"].get("reason", "?")] += 1
        if outcome.startswith("erreur"):
            errors.append({"feuille": item["sheet"], "zone": item["zone"], "propose": item["decision"]["value"], "attendu": item["expected"]})
    return {
        "global": summarize(totals),
        "par_type": {key: summarize(value) for key, value in sorted(by_type.items())},
        "par_main": {key: summarize(value) for key, value in sorted(by_hand.items())},
        "motifs_sans_proposition": dict(reasons.most_common()),
        "erreurs_assurees": errors,
    }


OUTCOMES = ("juste", "erreur_sur_rempli", "erreur_sur_vide", "vide_juste", "manque", "rien_sur_vide")


def summarize(counter: Counter) -> dict:
    wrong = counter["erreur_sur_rempli"] + counter["erreur_sur_vide"]
    proposed = counter["juste"] + wrong
    filled = counter["attendus_remplis"]
    covered = counter["juste"] + counter["erreur_sur_rempli"]
    return {
        "zones": sum(counter[k] for k in OUTCOMES),
        "propositions": proposed,
        "justes": counter["juste"],
        "erreurs_assurees": wrong,
        "taux_erreurs_assurees": (wrong / proposed) if proposed else None,
        "attendus_remplis": filled,
        "couverture": (covered / filled) if filled else None,
        "vides_justes": counter["vide_juste"],
    }


def timing_gain(path: Path) -> dict | None:
    """Gain de temps a partir de `chronos.csv` (feuille, curateur, methode, secondes).

    `methode` vaut `saisie` (saisie manuelle) ou `verification` (verification assistee). Le
    gain ne compare que les couples (feuille, curateur) mesures avec les deux methodes.
    """
    if not path.exists():
        return None
    times: dict[tuple[str, str], dict[str, float]] = defaultdict(dict)
    with path.open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            times[(row["feuille"], row["curateur"])][row["methode"].strip()] = float(row["secondes"])
    pairs = [t for t in times.values() if "saisie" in t and "verification" in t]
    if not pairs:
        return {"paires": 0, "gain": None}
    manual = sum(t["saisie"] for t in pairs)
    assisted = sum(t["verification"] for t in pairs)
    return {"paires": len(pairs), "saisie_s": manual, "verification_s": assisted,
            "gain": 1 - assisted / manual if manual else None, "facteur": manual / assisted if assisted else None}
