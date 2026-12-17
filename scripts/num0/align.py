"""NUM-0 : redresser la photo d'une page imprimee et decouper chaque zone de champ.

La feuille porte quatre reperes ArUco (dictionnaire DICT_4X4_250) dans ses coins. Le
numero de page se lit dans les identifiants : page p -> reperes 4(p-1) a 4(p-1)+3
(haut-gauche, haut-droite, bas-droite, bas-gauche). Les positions des reperes et des zones
sont donnees en millimetres par la carte `zones.json` que produit `scripts/num0-sheets.mjs`.

Une photo est refusee (a reprendre) quand moins de deux reperes de la meme page sont lus, ou
quand l'ecart de reprojection depasse le seuil : mieux vaut redemander une photo que proposer
des valeurs lues dans une zone decalee.
"""
from __future__ import annotations

import dataclasses
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

DICTIONARY = cv2.aruco.DICT_4X4_250
MARKERS_PER_PAGE = 4
# Resolution de la page redressee. 8 px/mm (environ 200 ppp) suffit a l'ecriture manuscrite.
PX_PER_MM = 8.0
# Ecart moyen de reprojection toleré (mm) entre les coins de reperes lus et attendus.
MAX_REPROJECTION_MM = 1.5
# Marge ajoutee autour d'une zone pour absorber un leger decalage d'impression.
CROP_PAD_MM = 1.5


class PhotoRejected(Exception):
    """La photo ne permet pas un redressement fiable : elle doit etre reprise."""


@dataclasses.dataclass
class AlignedPage:
    page: int
    image: np.ndarray  # page redressee, niveaux de gris, PX_PER_MM
    markers_found: int
    reprojection_mm: float


def page_of_marker(marker_id: int) -> int:
    return marker_id // MARKERS_PER_PAGE + 1


def marker_corners_mm(marker: dict) -> np.ndarray:
    """Coins d'un repere (haut-gauche, haut-droite, bas-droite, bas-gauche) en mm."""
    x, y, s = marker["xMm"], marker["yMm"], marker["sizeMm"]
    return np.array([[x, y], [x + s, y], [x + s, y + s], [x, y + s]], dtype=np.float64)


def load_photo(path: Path) -> np.ndarray:
    """Charge une photo en niveaux de gris en appliquant l'orientation EXIF du telephone."""
    with Image.open(path) as raw:
        image = ImageOps.exif_transpose(raw).convert("L")
        return np.asarray(image)


def detect_markers(gray: np.ndarray) -> dict[int, np.ndarray]:
    params = cv2.aruco.DetectorParameters()
    params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
    detector = cv2.aruco.ArucoDetector(cv2.aruco.getPredefinedDictionary(DICTIONARY), params)
    corners, ids, _ = detector.detectMarkers(gray)
    found: dict[int, np.ndarray] = {}
    if ids is None:
        return found
    for marker_id, quad in zip(ids.flatten().tolist(), corners):
        found[int(marker_id)] = quad.reshape(4, 2).astype(np.float64)
    return found


def align_photo(gray: np.ndarray, zone_map: dict) -> AlignedPage:
    found = detect_markers(gray)
    pages = {page_of_marker(marker_id) for marker_id in found}
    if not found:
        raise PhotoRejected("aucun repere lu")
    if len(pages) != 1:
        raise PhotoRejected(f"reperes de plusieurs pages ({sorted(pages)})")
    page_number = pages.pop()
    page = next((p for p in zone_map["pages"] if p["page"] == page_number), None)
    if page is None:
        raise PhotoRejected(f"page {page_number} absente de la carte des zones")
    expected = {m["id"]: marker_corners_mm(m) for m in page["markers"]}
    usable = [marker_id for marker_id in found if marker_id in expected]
    if len(usable) < 2:
        raise PhotoRejected(f"{len(usable)} repere(s) exploitable(s), 2 requis")

    src = np.vstack([found[i] for i in usable])
    dst_mm = np.vstack([expected[i] for i in usable])
    homography, _ = cv2.findHomography(src, dst_mm * PX_PER_MM, cv2.RANSAC, 3.0 * PX_PER_MM)
    if homography is None:
        raise PhotoRejected("redressement impossible")
    projected = cv2.perspectiveTransform(src.reshape(-1, 1, 2), homography).reshape(-1, 2) / PX_PER_MM
    error_mm = float(np.mean(np.linalg.norm(projected - dst_mm, axis=1)))
    if error_mm > MAX_REPROJECTION_MM:
        raise PhotoRejected(f"ecart de reprojection {error_mm:.2f} mm")

    size = (round(page["widthMm"] * PX_PER_MM), round(page["heightMm"] * PX_PER_MM))
    warped = cv2.warpPerspective(gray, homography, size, flags=cv2.INTER_LINEAR, borderValue=255)
    return AlignedPage(page_number, warped, len(usable), error_mm)


def crop_cell(aligned: AlignedPage, cell: dict) -> np.ndarray:
    pad = CROP_PAD_MM
    x0 = max(0, int((cell["xMm"] - pad) * PX_PER_MM))
    y0 = max(0, int((cell["yMm"] - pad) * PX_PER_MM))
    x1 = min(aligned.image.shape[1], int((cell["xMm"] + cell["wMm"] + pad) * PX_PER_MM))
    y1 = min(aligned.image.shape[0], int((cell["yMm"] + cell["hMm"] + pad) * PX_PER_MM))
    return aligned.image[y0:y1, x0:x1]


def page_cells(zone_map: dict, page_number: int) -> list[dict]:
    page = next(p for p in zone_map["pages"] if p["page"] == page_number)
    return [cell for cell in page["cells"] if cell.get("presentation") != "calculated"]
