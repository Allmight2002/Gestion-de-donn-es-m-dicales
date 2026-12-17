"""NUM-0 : transformer une lecture brute en valeur typee, puis decider s'il y a proposition.

Le LLM ne fait que RECOPIER (texte manuscrit et libelles des cases cochees). La conversion
en valeur typee, les bornes et les options sont decidees ici, par du code deterministe, avec
le type et les bornes du formulaire. Regle n°4 de la spec : dans le doute, le champ reste
vide. Une annee ecrite sur deux chiffres, une case et son contraire cochees, un texte que les
deux lectures ne rendent pas a l'identique, un nombre hors bornes : pas de proposition.

Formes canoniques : date `AAAA-MM-JJ`, heure `HH:MM`, date et heure `AAAA-MM-JJTHH:MM`,
entier `int`, nombre `float`, booleen `bool`, liste `str` (cle de l'option), choix multiple
liste des cles dans l'ordre des options, texte `str`, raison de valeur manquante
`{"__missing__": code}` : les conventions du brouillon de l'application.

La meme logique existe en TypeScript (`supabase/functions/read-paper-form/decide.ts`). Les deux
partagent `decision-cases.json` (genere par `gen-decision-cases.py`) : toute modification ici
doit etre reportee la-bas, puis le fichier regenere.
"""
from __future__ import annotations

import datetime as dt
import difflib
import re
import unicodedata

# Similarite minimale entre les deux lectures d'un texte libre pour le proposer.
TEXT_AGREEMENT = 0.92
# Similarite minimale entre un libelle lu et un libelle imprime.
LABEL_MATCH = 0.85


MISSING_KEY = "__missing__"


class NoValue(Exception):
    """La lecture ne donne pas de valeur proposable ; le motif sert aux mesures."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", text).strip().casefold()


def cell_from_field(field: dict) -> dict:
    """Adapte un `ReadField` (forme de l'application, celle de `decide.ts`) en cellule du banc.

    Booleen : deux options Oui/Non avec les libelles imprimes ; liste et choix multiple : les
    options actives dans l'ordre imprime ; puis les raisons de valeur manquante imprimees.
    """
    kind = field["type"]
    if kind == "boolean":
        presentation = "yes_no"
        options = [{"value": True, "label": field["yesLabel"]}, {"value": False, "label": field["noLabel"]}]
    elif kind in ("select", "multiselect"):
        presentation = "choices"
        options = [{"value": o["value"], "label": o["label"]} for o in field["options"]]
    else:
        presentation = "short_entry"
        options = []
    choices = [{**o, "kind": "option"} for o in options]
    choices += [{"value": r["code"], "label": r["label"], "kind": "missing_reason"} for r in field["missingReasons"]]
    return {"fieldKey": field["fieldKey"], "label": field["label"], "type": kind, "presentation": presentation,
            "unit": field.get("unit"), "minValue": field.get("minValue"), "maxValue": field.get("maxValue"),
            "choices": choices}


def _cell(cell_or_field: dict) -> dict:
    return cell_or_field if "choices" in cell_or_field else cell_from_field(cell_or_field)


def _match_label(read: str, choices: list[dict]) -> int | None:
    """Indice du libelle imprime le plus proche, ou None (aucun assez proche, ou deux proches)."""
    target = fold(read)
    scored = [(difflib.SequenceMatcher(None, target, fold(c["label"])).ratio(), i) for i, c in enumerate(choices)]
    scored.sort(reverse=True)
    if not scored or scored[0][0] < LABEL_MATCH:
        return None
    if len(scored) > 1 and scored[1][0] >= LABEL_MATCH and scored[1][0] > scored[0][0] - 0.05:
        return None  # deux libelles proches : ambigu
    return scored[0][1]


def _number(text: str, integer: bool) -> float | int:
    cleaned = text.strip().replace("\u00a0", " ")
    cleaned = re.sub(r"\s*[a-zA-Z°%/²µ]+[a-zA-Z°%/²µ\d]*$", "", cleaned)  # unite recopiee
    cleaned = cleaned.replace(" ", "").replace(",", ".")
    if integer:
        if not re.fullmatch(r"[-+]?\d+", cleaned):
            raise NoValue("format")
        return int(cleaned)
    if not re.fullmatch(r"[-+]?(\d+(\.\d*)?|\.\d+)", cleaned):
        raise NoValue("format")
    return float(cleaned)


DATE_RE = re.compile(r"^(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{2}|\d{4})$")
TIME_RE = re.compile(r"^(\d{1,2})\s*[:hH.]\s*(\d{2})$")


def _date(text: str) -> str:
    match = DATE_RE.match(text.strip())
    if not match:
        raise NoValue("format")
    day, month, year = match.groups()
    if len(year) == 2:
        raise NoValue("annee_ambigue")
    try:
        return dt.date(int(year), int(month), int(day)).isoformat()
    except ValueError as error:
        raise NoValue("date_impossible") from error


def _time(text: str) -> str:
    match = TIME_RE.match(text.strip())
    if not match:
        raise NoValue("format")
    hours, minutes = int(match.group(1)), int(match.group(2))
    if hours > 23 or minutes > 59:
        raise NoValue("heure_impossible")
    return f"{hours:02d}:{minutes:02d}"


def typed_value(cell: dict, read: dict):
    """Valeur typee d'UNE lecture, ou NoValue. `None` signifie : lu comme vide."""
    cell = _cell(cell)
    if not read.get("lisible", False):
        raise NoValue("illisible")
    written = (read.get("ecrit") or "").strip()
    ticked = [label for label in read.get("coches", []) if label.strip()]
    choices = cell["choices"]
    matched = []
    for label in ticked:
        index = _match_label(label, choices)
        if index is None:
            raise NoValue("case_inconnue")
        matched.append(index)
    matched = sorted(set(matched))  # ordre imprime, sans doublon
    reasons = [choices[i] for i in matched if choices[i]["kind"] == "missing_reason"]
    options = [choices[i] for i in matched if choices[i]["kind"] == "option"]
    if reasons:
        if len(reasons) > 1 or options or written:
            raise NoValue("contradiction")
        return {MISSING_KEY: reasons[0]["value"]}

    kind, pres = cell["type"], cell["presentation"]
    if pres in ("yes_no", "choices"):
        if written:
            raise NoValue("ecrit_hors_case")
        if not options:
            return None
        values = []
        for choice in options:
            if choice["value"] not in values:
                values.append(choice["value"])
        if kind == "multiselect":
            return values
        if len(values) > 1:
            raise NoValue("plusieurs_cases")
        return values[0]
    if options:
        raise NoValue("case_inattendue")
    if not written:
        return None
    if kind in ("integer", "number"):
        value = _number(written, kind == "integer")
        low, high = cell.get("minValue"), cell.get("maxValue")
        if (low is not None and value < low) or (high is not None and value > high):
            raise NoValue("hors_bornes")
        return value
    if kind == "date":
        return _date(written)
    if kind == "time":
        return _time(written)
    if kind == "datetime":
        parts = written.split()
        if len(parts) < 2:
            raise NoValue("format")
        return f"{_date(' '.join(parts[:-1]))}T{_time(parts[-1])}"
    # texte, terminologie (le code CIM-11 n'est JAMAIS produit ici, regle n°5)
    return re.sub(r"\s+", " ", written)


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def same_value(cell: dict, first, second) -> bool:
    cell = _cell(cell)
    if first is None or second is None:
        return first is None and second is None
    if cell["type"] in ("text", "terminology") and isinstance(first, str) and isinstance(second, str):
        return difflib.SequenceMatcher(None, fold(first), fold(second)).ratio() >= TEXT_AGREEMENT
    if _is_number(first) and _is_number(second):
        return abs(float(first) - float(second)) < 1e-9
    return first == second


def decide(cell: dict, read_a: dict | None, read_b: dict | None) -> dict:
    """Proposition pour une zone a partir des deux lectures independantes.

    Statuts : `propose` (valeur concordante), `vide` (les deux lectures voient une zone vide),
    `rien` (pas de proposition, avec un motif). Seul `propose` remplit le brouillon.
    """
    cell = _cell(cell)
    if read_a is None or read_b is None:
        return {"status": "rien", "reason": "lecture_manquante"}
    try:
        value_a = typed_value(cell, read_a)
    except NoValue as error:
        return {"status": "rien", "reason": error.reason}
    try:
        value_b = typed_value(cell, read_b)
    except NoValue as error:
        return {"status": "rien", "reason": error.reason}
    if not same_value(cell, value_a, value_b):
        return {"status": "rien", "reason": "desaccord"}
    if value_a is None:
        return {"status": "vide"}
    return {"status": "propose", "value": value_a, "evidence": {"lecture_a": read_a.get("ecrit") or read_a.get("coches"), "lecture_b": read_b.get("ecrit") or read_b.get("coches")}}


def expected_equal(cell: dict, proposed, expected) -> bool:
    """Comparaison stricte pour les mesures : un texte doit etre identique a la casse et aux espaces pres."""
    if isinstance(expected, dict) or isinstance(proposed, dict):
        return proposed == expected
    if cell["type"] in ("text", "terminology"):
        return isinstance(proposed, str) and fold(proposed) == fold(str(expected))
    if cell["type"] == "number":
        try:
            return abs(float(proposed) - float(expected)) < 1e-9
        except (TypeError, ValueError):
            return False
    if cell["type"] == "multiselect":
        return sorted(map(str, proposed or [])) == sorted(map(str, expected or []))
    return proposed == expected
