"""Tests du banc NUM-0 (sans reseau). Lancer : python3 -m unittest discover -s scripts/num0"""
from __future__ import annotations

import importlib.util
import io
import json
import random
import tempfile
import types
import unittest
from collections import Counter
from pathlib import Path

import numpy as np

import align
import bench
import read as reader
import render
import score
import values

HERE = Path(__file__).resolve().parent


def cell(key, kind, presentation, x, y, w, h, **extra):
    base = {"fieldKey": key, "label": key.replace("_", " ").capitalize(), "type": kind, "presentation": presentation,
            "unit": None, "required": False, "minValue": None, "maxValue": None, "choices": [], "optionColumns": 3,
            "reasonColumns": 3, "answerLines": 1, "inline": False, "description": None, "part": None,
            "occurrence": None, "xMm": x, "yMm": y, "wMm": w, "hMm": h}
    base.update(extra)
    return base


REASONS = [{"value": "inconnu", "label": "Inconnu", "kind": "missing_reason"}]
YES_NO = [{"value": True, "label": "Oui", "kind": "option"}, {"value": False, "label": "Non", "kind": "option"}] + REASONS
SIDES = [{"value": "droit", "label": "Droit", "kind": "option"}, {"value": "gauche", "label": "Gauche", "kind": "option"},
         {"value": "bilateral", "label": "Bilatéral", "kind": "option"}]

ZONE_MAP = {
    "format": "num0-zones/1", "case": "test", "title": "Formulaire de test (fictif)", "versionNumber": 1,
    "density": "compact", "marginMm": 12, "headerMm": 9, "footerMm": 5,
    "pages": [{
        "page": 2, "widthMm": 210, "heightMm": 297,
        "markers": [{"id": 4, "xMm": 4, "yMm": 4, "sizeMm": 6}, {"id": 5, "xMm": 200, "yMm": 4, "sizeMm": 6},
                    {"id": 6, "xMm": 200, "yMm": 287, "sizeMm": 6}, {"id": 7, "xMm": 4, "yMm": 287, "sizeMm": 6}],
        "headings": [],
        "cells": [
            cell("date_consultation", "date", "short_entry", 12, 40, 60, 14.6, required=True),
            cell("poids", "number", "short_entry", 12, 60, 60, 10, unit="kg", inline=True, minValue=0, maxValue=300),
            cell("douleur", "boolean", "yes_no", 12, 80, 90, 12, choices=YES_NO),
            cell("cote", "select", "choices", 12, 100, 120, 12, choices=SIDES),
            cell("motif", "text", "writing_lines", 12, 120, 180, 14.6),
            cell("imc", "number", "calculated", 12, 140, 60, 10),
        ],
    }],
}
CELLS = {c["fieldKey"]: c for c in ZONE_MAP["pages"][0]["cells"]}


def lu(ecrit="", coches=(), lisible=True):
    return {"ecrit": ecrit, "coches": list(coches), "lisible": lisible}


class AlignTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        page = ZONE_MAP["pages"][0]
        cls.image = render.draw_page(ZONE_MAP, page)
        render.fill_page(cls.image, ZONE_MAP, page, {"date_consultation": "2025-03-12", "douleur": True})

    def test_redresse_une_photo_inclinee_et_retrouve_la_page(self):
        photo = bench.simulate_photo(self.image, random.Random(3))
        aligned = align.align_photo(photo, ZONE_MAP)
        self.assertEqual(aligned.page, 2)
        self.assertEqual(aligned.markers_found, 4)
        self.assertLess(aligned.reprojection_mm, 0.5)

    def test_la_case_cochee_tombe_dans_la_zone_decoupee(self):
        photo = bench.simulate_photo(self.image, random.Random(11))
        aligned = align.align_photo(photo, ZONE_MAP)
        controls = render.cell_controls(CELLS["douleur"], "compact")
        (_, bx, by), (_, nx, ny) = controls["boxes"][0], controls["boxes"][1]
        crop = align.crop_cell(aligned, CELLS["douleur"])
        def ink(x, y):
            ox = (x - CELLS["douleur"]["xMm"] + align.CROP_PAD_MM) * align.PX_PER_MM
            oy = (y - CELLS["douleur"]["yMm"] + align.CROP_PAD_MM) * align.PX_PER_MM
            inner = crop[int(oy + 6):int(oy + 26), int(ox + 6):int(ox + 26)]
            return float((inner < 110).mean())
        self.assertGreater(ink(bx, by), ink(nx, ny) + 0.1, "la case « Oui » cochee doit etre plus encree que « Non »")

    def test_refuse_une_photo_sans_reperes(self):
        with self.assertRaises(align.PhotoRejected):
            align.align_photo(np.full((800, 600), 200, dtype=np.uint8), ZONE_MAP)

    def test_refuse_les_reperes_de_deux_pages(self):
        other = json.loads(json.dumps(ZONE_MAP))
        other["pages"][0]["markers"][0]["id"] = 0  # repere de la page 1 sur la page 2
        page = other["pages"][0]
        photo = bench.simulate_photo(render.draw_page(other, page), random.Random(5))
        with self.assertRaises(align.PhotoRejected):
            align.align_photo(photo, ZONE_MAP)

    def test_les_zones_calculees_ne_sont_pas_lues(self):
        self.assertNotIn("imc", [c["fieldKey"] for c in align.page_cells(ZONE_MAP, 2)])


class ValuesTest(unittest.TestCase):
    def value(self, key, read):
        return values.typed_value(CELLS[key], read)

    def test_dates(self):
        self.assertEqual(self.value("date_consultation", lu("12/03/2025")), "2025-03-12")
        self.assertEqual(self.value("date_consultation", lu("1.3.2024")), "2024-03-01")
        for text, reason in (("12/03/25", "annee_ambigue"), ("31/02/2025", "date_impossible"), ("mars 2025", "format")):
            with self.assertRaises(values.NoValue) as ctx:
                self.value("date_consultation", lu(text))
            self.assertEqual(ctx.exception.reason, reason)

    def test_nombres_virgule_unite_et_bornes(self):
        self.assertEqual(self.value("poids", lu("72,5")), 72.5)
        self.assertEqual(self.value("poids", lu("72.5 kg")), 72.5)
        with self.assertRaises(values.NoValue):
            self.value("poids", lu("725,0"))  # hors bornes
        with self.assertRaises(values.NoValue):
            self.value("poids", lu("7?"))

    def test_cases(self):
        self.assertIs(self.value("douleur", lu(coches=["Oui"])), True)
        self.assertIs(self.value("douleur", lu(coches=["non"])), False)
        self.assertIsNone(self.value("douleur", lu()))
        self.assertEqual(self.value("cote", lu(coches=["Bilateral"])), "bilateral")
        with self.assertRaises(values.NoValue):
            self.value("douleur", lu(coches=["Oui", "Non"]))
        with self.assertRaises(values.NoValue):
            self.value("cote", lu(coches=["Haut"]))

    def test_raison_de_valeur_manquante(self):
        self.assertEqual(self.value("douleur", lu(coches=["Inconnu"])), {"__missing__": "inconnu"})
        with self.assertRaises(values.NoValue):
            self.value("douleur", lu(coches=["Inconnu", "Oui"]))

    def test_illisible_ne_propose_rien(self):
        with self.assertRaises(values.NoValue):
            self.value("poids", lu("72", lisible=False))

    def test_decision_par_concordance(self):
        c = CELLS["poids"]
        self.assertEqual(values.decide(c, lu("72,5"), lu("72.5"))["status"], "propose")
        self.assertEqual(values.decide(c, lu("72,5"), lu("12,5")), {"status": "rien", "reason": "desaccord"})
        self.assertEqual(values.decide(c, lu(""), lu("")), {"status": "vide"})
        self.assertEqual(values.decide(c, lu(""), lu("72")), {"status": "rien", "reason": "desaccord"})
        self.assertEqual(values.decide(c, lu("72"), None)["reason"], "lecture_manquante")
        text = CELLS["motif"]
        self.assertEqual(values.decide(text, lu("Toux et fièvre"), lu("Toux et fievre"))["status"], "propose")
        self.assertEqual(values.decide(text, lu("Toux et fièvre"), lu("Toux sèche"))["status"], "rien")


class FakeClient:
    def __init__(self, payload, stop_reason="end_turn"):
        self.calls = []
        self.payload, self.stop_reason = payload, stop_reason
        self.messages = types.SimpleNamespace(create=self.create)

    def create(self, **kwargs):
        self.calls.append(kwargs)
        payload = self.payload(kwargs) if callable(self.payload) else self.payload
        return types.SimpleNamespace(
            stop_reason=self.stop_reason,
            usage=types.SimpleNamespace(input_tokens=2000, output_tokens=300),
            content=[types.SimpleNamespace(type="text", text=json.dumps(payload))],
        )


class ReadTest(unittest.TestCase):
    cells = [CELLS["poids"], CELLS["douleur"]]
    crops = {"poids": np.full((40, 200), 255, np.uint8), "douleur": np.full((40, 200), 255, np.uint8)}

    def test_lecture_a_avec_question_et_type(self):
        client = FakeClient({"zones": [{"zone": "poids", "ecrit": "72,5", "coches": [], "lisible": True}]})
        result = reader.read_page(client, self.cells, self.crops, "A")
        self.assertEqual(result.reads, {"poids": lu("72,5")})
        texts = [b["text"] for b in client.calls[0]["messages"][0]["content"] if b["type"] == "text"]
        self.assertIn("un nombre", texts[0])
        self.assertEqual(client.calls[0]["model"], "claude-haiku-5-5")
        self.assertAlmostEqual(result.cost_usd(), (2000 * 0.10 + 300 * 0.50) / 1e6)

    def test_lecture_b_aveugle_et_remise_en_ordre(self):
        def answer(kwargs):
            ids = [b["text"].split("`")[1] for b in kwargs["messages"][0]["content"] if b["type"] == "text" and "`" in b["text"]]
            return {"zones": [{"zone": z, "ecrit": "", "coches": ["Oui"], "lisible": True} for z in ids] +
                    [{"zone": "inconnue", "ecrit": "x", "coches": [], "lisible": True}]}
        client = FakeClient(answer)
        result = reader.read_page(client, self.cells, self.crops, "B", seed=1)
        self.assertEqual(set(result.reads), {"poids", "douleur"})
        texts = " ".join(b["text"] for b in client.calls[0]["messages"][0]["content"] if b["type"] == "text")
        self.assertNotIn("Poids", texts)
        self.assertNotIn("nombre", texts)

    def test_a_et_b_recoivent_les_memes_decoupes_au_contraste_etire(self):
        crops = {"poids": np.tile(np.arange(40, 140, dtype=np.uint8), (40, 2)), "douleur": self.crops["douleur"]}
        client = FakeClient({"zones": []})
        reader.read_page(client, self.cells, crops, "A")
        reader.read_page(client, self.cells, crops, "B", seed=1)
        images = [sorted(b["source"]["data"] for b in call["messages"][0]["content"] if b["type"] == "image")
                  for call in client.calls]
        self.assertEqual(images[0], images[1])

    def test_arret_anormal_note_sans_lecture(self):
        result = reader.read_page(FakeClient({"zones": []}, stop_reason="max_tokens"), self.cells, self.crops, "A")
        self.assertEqual(result.reads, {})
        self.assertIn("max_tokens", result.error)


class DeepSeekClientTest(unittest.TestCase):
    cells = ReadTest.cells
    crops = ReadTest.crops

    def _client(self, answer: dict, finish: str = "stop"):
        sent = []

        class _Response(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        def opener(request):
            sent.append(json.loads(request.data.decode("utf-8")))
            return _Response(json.dumps({
                "choices": [{"finish_reason": finish, "message": {"content": json.dumps(answer)}}],
                "usage": {"prompt_tokens": 1500, "completion_tokens": 200},
            }).encode("utf-8"))

        return reader.DeepSeekClient(api_key="cle-test", opener=opener), sent

    def test_meme_lecture_par_l_api_compatible_openai(self):
        client, sent = self._client({"zones": [{"zone": "poids", "ecrit": "72,5", "coches": [], "lisible": True}]})
        result = reader.read_page(client, self.cells, self.crops, "A")
        self.assertEqual(result.reads, {"poids": lu("72,5")})
        self.assertEqual(result.model, "deepseek-flash")
        self.assertAlmostEqual(result.cost_usd(), (1500 * 0.30 + 200 * 1.20) / 1e6)
        body = sent[0]
        self.assertEqual(body["thinking"], {"type": "disabled"})
        self.assertEqual(body["response_format"], {"type": "json_object"})
        self.assertTrue(body["messages"][0]["content"].endswith(reader.JSON_OBJECT_FORMAT))
        images = [p["image_url"]["url"] for p in body["messages"][1]["content"] if p["type"] == "image_url"]
        self.assertEqual(len(images), 2)
        self.assertTrue(all(url.startswith("data:image/png;base64,") for url in images))

    def test_arret_anormal_note(self):
        client, _ = self._client({"zones": []}, finish="length")
        result = reader.read_page(client, self.cells, self.crops, "A")
        self.assertEqual(result.reads, {})
        self.assertIn("length", result.error)


class StretchTest(unittest.TestCase):
    def test_etirement_entre_les_centiles_2_et_98_comme_le_navigateur(self):
        crop = np.arange(100, dtype=np.uint8).reshape(10, 10)
        out = reader.stretch_contrast(crop)
        # Centiles : 2 et 98 ; arrondi de Math.round (demi vers le haut) : 48 * 255 / 96 = 127,5 -> 128.
        self.assertEqual(int(out.flat[50]), 128)
        self.assertEqual((int(out.flat[0]), int(out.flat[2]), int(out.flat[98]), int(out.flat[99])), (0, 0, 255, 255))
        self.assertTrue(np.all(np.diff(out.astype(int).ravel()) >= 0))

    def test_zone_uniforme_inchangee(self):
        crop = np.full((5, 7), 200, np.uint8)
        out = reader.stretch_contrast(crop)
        self.assertTrue(np.array_equal(out, crop))
        self.assertIsNot(out, crop)


def load_generator():
    spec = importlib.util.spec_from_file_location("gen_decision_cases", HERE / "gen-decision-cases.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ParityTest(unittest.TestCase):
    """`decision-cases.json` est le contrat partage avec decide.ts (verifie cote Deno)."""

    def test_values_py_rend_les_decisions_du_fichier(self):
        cases = json.loads((HERE / "decision-cases.json").read_text(encoding="utf-8"))
        self.assertGreaterEqual(len(cases), 60)
        for index, case in enumerate(cases):
            decision = values.decide(case["field"], case["a"], case["b"])
            got = {key: decision[key] for key in ("status", "value", "reason") if key in decision}
            self.assertEqual(got, case["expected"], f"cas {index}")

    def test_le_fichier_est_a_jour(self):
        cases = json.loads((HERE / "decision-cases.json").read_text(encoding="utf-8"))
        self.assertEqual(load_generator().build(), cases, "relancer gen-decision-cases.py")

    def test_adaptateur_read_field(self):
        field = {"fieldKey": "douleur", "label": "Douleur", "type": "boolean", "unit": None, "minValue": None,
                 "maxValue": None, "options": [], "missingReasons": [{"code": "inconnu", "label": "Inconnu"}],
                 "yesLabel": "Oui", "noLabel": "Non"}
        cell = values.cell_from_field(field)
        self.assertEqual(cell["presentation"], "yes_no")
        self.assertEqual([(c["value"], c["kind"]) for c in cell["choices"]],
                         [(True, "option"), (False, "option"), ("inconnu", "missing_reason")])
        self.assertEqual(values.typed_value(field, lu(coches=["oui"])), True)
        self.assertEqual(values.typed_value(field, lu(coches=["Inconnu"])), {"__missing__": "inconnu"})

    def test_choix_multiple_dans_l_ordre_imprime(self):
        multi = cell("complications", "multiselect", "choices", 0, 0, 10, 10, choices=[
            {"value": "z", "label": "Zona", "kind": "option"}, {"value": "a", "label": "Abces", "kind": "option"}])
        self.assertEqual(values.typed_value(multi, lu(coches=["Abces", "Zona"])), ["z", "a"])

    def test_raison_et_nombre_ne_concordent_pas_sans_erreur(self):
        self.assertFalse(values.same_value(CELLS["poids"], {"__missing__": "inconnu"}, 72.5))


class ScoreTest(unittest.TestCase):
    def test_mesures(self):
        c = CELLS["poids"]
        results = [
            {"sheet": "F1", "zone": "poids", "decision": {"status": "propose", "value": 72.5}, "expected": 72.5},
            {"sheet": "F2", "zone": "poids", "decision": {"status": "propose", "value": 12.5}, "expected": 72.5},
            {"sheet": "F3", "zone": "poids", "decision": {"status": "rien", "reason": "desaccord"}, "expected": 60},
            {"sheet": "F4", "zone": "poids", "decision": {"status": "vide"}, "expected": None},
            {"sheet": "F5", "zone": "poids", "decision": {"status": "propose", "value": 50}, "expected": None},
        ]
        report = score.score(results, {"poids": c})["global"]
        self.assertEqual(report["propositions"], 3)
        self.assertEqual(report["erreurs_assurees"], 2)
        self.assertAlmostEqual(report["taux_erreurs_assurees"], 2 / 3)
        self.assertAlmostEqual(report["couverture"], 2 / 3)
        self.assertEqual(report["vides_justes"], 1)

    def test_gain_de_temps(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "chronos.csv"
            path.write_text("feuille,curateur,methode,secondes\nF1,A,saisie,300\nF1,A,verification,120\nF2,A,saisie,200\n", encoding="utf-8")
            gain = score.timing_gain(path)
        self.assertEqual(gain["paires"], 1)
        self.assertAlmostEqual(gain["gain"], 0.6)


class BenchTest(unittest.TestCase):
    def test_consignes_et_valeurs_fictives_valides(self):
        rng = random.Random(1)
        seen = Counter()
        for _ in range(200):
            for c in align.page_cells(ZONE_MAP, 2):
                value = bench.fictive_value(c, rng)
                seen[type(value).__name__] += 1
                if c["type"] == "number" and value is not None and not isinstance(value, dict):
                    self.assertLessEqual(value, 300)
        self.assertIn("NoneType", seen)

    def test_le_banc_refuse_un_dossier_non_fictif(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(SystemExit):
                bench.require_fictive(Path(tmp))


if __name__ == "__main__":
    unittest.main()
