"""Genere `src/domain/paperScan/arucoDictionary.ts` a partir du dictionnaire OpenCV DICT_4X4_250.

Chaque entree est obtenue en echantillonnant le centre des 6x6 modules de
`cv2.aruco.generateImageMarker(dict, id, 6 * k)` : aucune convention de bits n'est supposee.
'1' = module noir, bordure comprise, lecture ligne par ligne de haut en bas, de gauche a droite.
Les ids 0..39 sont recoupes avec `scripts/num0/markers.json`.

Usage : python3 scripts/num0/gen-aruco-ts.py
"""
from __future__ import annotations

import json
from pathlib import Path

import cv2

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "src" / "domain" / "paperScan" / "arucoDictionary.ts"
K = 10  # pixels par module


def entry(dictionary, marker_id: int) -> str:
    img = cv2.aruco.generateImageMarker(dictionary, marker_id, 6 * K)
    return "".join(
        "1" if img[r * K + K // 2, c * K + K // 2] < 128 else "0" for r in range(6) for c in range(6)
    )


def main() -> None:
    dictionary = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_250)
    entries = [entry(dictionary, i) for i in range(250)]
    reference = json.loads((Path(__file__).with_name("markers.json")).read_text())["markers"]
    for key, rows in reference.items():
        if entries[int(key)] != "".join(rows):
            raise SystemExit(f"Desaccord avec markers.json pour l'id {key}")
    body = "\n".join(f"  '{e}'," for e in entries)
    OUT.write_text(
        "// Fichier genere par scripts/num0/gen-aruco-ts.py (OpenCV "
        + cv2.__version__
        + ") : ne pas modifier a la main.\n"
        "// Dictionnaire ArUco DICT_4X4_250 : 250 grilles de 6x6 modules (bordure noire d'un module\n"
        "// comprise), lues ligne par ligne de haut en bas et de gauche a droite ; '1' = module noir.\n"
        "// Chaque entree vient de l'echantillonnage du centre des modules de\n"
        "// cv2.aruco.generateImageMarker(dict, id, 6 * k) ; les ids 0..39 sont recoupes avec\n"
        "// scripts/num0/markers.json.\n"
        "export const ARUCO_4X4_250: readonly string[] = Object.freeze([\n" + body + "\n]);\n"
    )
    print(f"{len(entries)} entrees ecrites dans {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
