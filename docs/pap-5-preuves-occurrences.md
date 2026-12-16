# PAP-5 — preuves des blocs répétables sur le formulaire papier

- Date : **2026-12-16**.
- Lot : [PAP-5](lots-formulaire-papier.md#pap-5), sur le modèle PAP-1 et l'aperçu PAP-2.
- Décision du responsable du produit (2026-12-16) : le **nombre d'occurrences vierges est choisi
  à l'impression**, bloc par bloc. Réglage temporaire, comme les autres réglages papier (PAP-3
  écarté) : rien n'est enregistré.
- Données : **uniquement le cas fictif** `src/test/fixtures/paperRepeatable.ts` (« Suivi des
  lésions cutanées », 14 variables, deux blocs répétables dont un sous condition). Les trois cas
  de PAP-0 ne sont pas modifiés, pour garder la baseline comparable. Aucun serveur Supabase,
  aucune cible distante.

## Ce qui est livré

- Dans la vue **Formulaire papier**, un réglage **Occurrences : <bloc>** par bloc répétable
  imprimé, de 1 à 10, à 1 par défaut. Il disparaît quand le bloc n'est pas imprimé (fiche patient
  seule, ou bloc retiré par le scénario local).
- Le titre d'un bloc répétable porte une case **« Aucune occurrence »** et la mention
  « Bloc répétable : N occurrence(s) vierge(s), une par élément ». Sans cette case, une feuille
  rendue vide ne distingue pas « aucune » (état normal du contrat L66, §4.4) de « oublié ».
- Chaque occurrence a son titre numéroté : « Lésions observées · occurrence 2 sur 3 ». Une
  occurrence qui continue sur la page suivante y reprend son titre, suivi de « (suite) ».
- Les cellules d'une occurrence sont **les mêmes** que celles de la première : mêmes clés, même
  ordre, mêmes largeurs et hauteurs. Aucune clé n'est créée ni renommée, aucune colonne numérotée
  (spec papier §11). Une réponse se rattache à sa variable par la question et à son occurrence par
  le numéro imprimé.
- Modèle (`src/domain/paperLayout.ts`), ajouts additifs : entrée `occurrences` (bornée à
  `MAX_PAPER_OCCURRENCES` = 10, avertissement `occurrences_clamped` si le nombre demandé est
  corrigé), niveau de titre `occurrence`, champs `occurrence`, `occurrenceCount` et `continued`,
  liste `repeatableGroups`. `fieldKeys` et `printedFieldKeys` continuent de lister chaque
  variable une seule fois.

## Trois niveaux de preuve

| Niveau | Où | Ce qui est prouvé |
| --- | --- | --- |
| Modèle (pur) | `src/domain/paperLayoutRepeatable.test.tsx` (18 tests) | Une occurrence par défaut ; 3 occurrences dans l'ordre 1, 2, 3 avec les mêmes clés ; hauteurs identiques d'une occurrence à l'autre ; occurrence coupée par une page (4 réglages, 10 occurrences) avec titre repris en haut de page ; grande zone de texte coupée au milieu d'une occurrence, douze lignes conservées par occurrence ; bornes 0, -3, 2,7, 42 et NaN ; bloc non répétable ignoré ; bloc retiré par le scénario ; fiche patient seule ; déterminisme |
| Composant (jsdom) | `src/screens/staff/PaperPrintViewRepeatable.test.tsx` (3 tests) | Réglage de 1 à 10 par bloc répétable, absent pour un bloc ordinaire ; case « Aucune occurrence » ; pages et titres repris identiques au modèle ; aucun dépôt appelé, aucun `fetch`, aucun stockage du réglage |
| Navigateur réel et PDF | `node scripts/paper-print-check.mjs --cas repetable --out-dir test-results/pap-5` (Chromium 149) | Pour 5 réglages × 3 nombres d'occurrences : même nombre de pages que l'écran, A4 dans l'orientation imprimée, et sur chaque page du PDF le même « Page n / N », les mêmes première et dernière questions, les mêmes titres d'occurrence et la même case « Aucune occurrence » ; aucune case qui déborde, aucun texte coupé ; aucune requête ; stockage identique avant et après |

## Résultats du 2026-12-16

Portée fiche et rencontre, tous types de rencontre. Nombre de pages, identique à l'écran et dans
le PDF pour chacun des 15 réglages.

| Occurrences (lésions / traitements) | Compact auto (portrait) | Confortable auto | Compact paysage | Confortable paysage |
| --- | --- | --- | --- | --- |
| 1 / 1 | 2 | 3 | 3 | 3 |
| 3 / 2 | 3 | 4 | 3 | 5 |
| 10 / 10 | 6 | 9 | 8 | 11 |

Le même script rejoué sur les trois cas de PAP-2 donne les mêmes pages qu'avant PAP-5 (2, 5 et 11
en compact ; 3, 6 et 21 en confortable) : un formulaire sans bloc répétable n'est pas modifié.

## Ce qui n'est pas prouvé

- La ressaisie elle-même : aucun parcours ne recopie aujourd'hui une feuille papier dans
  l'application. Le papier donne ce qu'il faut pour le faire sans ambiguïté (bloc, numéro
  d'occurrence, case « Aucune occurrence »), à vérifier lors de l'essai étudiant (PAP-4).
- Un groupe répétable en sous-section (L72) suit la même règle dans le modèle, mais aucun cas
  fictif ne l'exerce.
- Chromium seulement, sans imprimante réelle ; pas de validation sur papier (PAP-4).
