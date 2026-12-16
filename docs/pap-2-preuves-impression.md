# PAP-2 — preuves de l'aperçu A4 et de l'impression navigateur

- Date : **2026-12-16**.
- Lot : [PAP-2](lots-formulaire-papier.md#pap-2), sur le modèle de PAP-1 (`src/domain/paperLayout.ts`).
- Données : **uniquement les cas fictifs** de `src/test/fixtures/paperForms.ts` (court,
  moyen, volumineux). Aucune donnée réelle, aucun serveur Supabase, aucune cible distante.

## Ce qui est livré

- Bouton **Imprimer le formulaire** dans l'en-tête de l'aperçu (`FormPreview`), donc dans le
  contexte où le formulaire est déjà lisible (spec §3).
- Vue **Formulaire papier** (`src/screens/staff/PaperPrintView.tsx`) : contenu (fiche et
  rencontre, fiche seule, rencontre seule), densité (compact, confortable), orientation
  (automatique, portrait, paysage), type de rencontre (scénario local, « Tous les types » par
  défaut), nombre de pages et orientation imprimée, bouton **Imprimer**.
- Chaque page A4 est dessinée à sa taille réelle en millimètres. Les positions et hauteurs
  viennent du modèle PAP-1 ; le CSS ne décide d'aucun saut. En-tête : nom du formulaire,
  version, langue, « Formulaire vierge ». Pied : « Formulaire vierge, sans donnée patient » et
  « Page n / N ».
- Impression : `@page { size: A4 <orientation>; margin: 0 }`, `@media print` qui ne garde que
  les feuilles, une coupure après chaque feuille, aucune ombre ni décor applicatif.
- L'écran rappelle que le document est vierge, que le PDF est produit sur l'appareil, et les
  réglages recommandés : A4, échelle 100 %, marges « Aucune », sans en-têtes ni pieds de page
  du navigateur.
- Le titre du document devient le nom de fichier proposé : `nom-du-formulaire-v5-fr`
  (spec §3, aucune donnée patient), puis il est rétabli à la fermeture.
- Ajout additif au modèle PAP-1 : chaque cellule porte `inline` (contrôle sur la ligne du
  libellé) et `reasonColumns` (colonnes des raisons de valeur manquante), pour que le rendu
  suive la mesure au lieu de la refaire.

## Trois niveaux de preuve

| Niveau | Où | Ce qui est prouvé |
| --- | --- | --- |
| Composant (jsdom) | `src/screens/staff/PaperPrintView.test.tsx` | Pages, numéros et ordre des questions identiques au modèle pour 4 réglages ; règle `@page` ; aucun dépôt appelé (tous remplacés par des mandataires qui refusent), aucun `fetch`, aucun stockage local ou de session, version inchangée ; `window.print` appelé ; type de rencontre local ; Échap ; nom de fichier |
| Navigateur réel | `scripts/paper-print-check.mjs` (Chromium 149, serveur de développement local) | Parcours réel depuis l'aperçu : clic sur « Imprimer le formulaire », réglages, bouton « Imprimer » ; aucune question qui déborde de sa case, aucun texte coupé ; aucune requête pendant le parcours ; `localStorage`, `sessionStorage` et bases IndexedDB identiques avant et après |
| PDF | même script, `page.pdf` avec la taille de page CSS | Même nombre de pages qu'annoncé, format A4 dans l'orientation imprimée, et sur chaque page du PDF le même « Page n / N » et les mêmes première et dernière questions que la page affichée (lecture `pdftotext`) |

Commande : `npm run paper:print-check` (démarre le serveur de développement s'il ne tourne
pas). Les PDF de contrôle fictifs et `releves.json` sont écrits sous `test-results/pap-2/`,
non versionné.

## Résultats du 2026-12-16

Portée fiche et rencontre, tous types de rencontre.

| Cas | Compact auto (portrait) | Confortable auto | Compact paysage | Confortable paysage | PDF = écran | Débordements |
| --- | --- | --- | --- | --- | --- | --- |
| Court (18 questions) | 2 | 3 | 2 | 3 | 5/5 réglages | 0 |
| Moyen (77 questions) | 5 | 6 | 6 | 9 | 5/5 réglages | 0 |
| Volumineux (216 questions) | 11 | 21 | 15 | 31 | 5/5 réglages | 0 |

- Le PDF Chromium confirme **exactement** l'estimation du modèle PAP-1 (2, 5 et 11 pages en
  compact ; 3, 6 et 21 en confortable). Baseline PAP-0 (impression de l'écran d'aperçu) : 4, 9
  et 19 pages pour les deux portées.
- Le réglage « Compact portrait » donne le même document que « Compact automatique ».
- Requêtes réseau pendant le parcours : **0** pour chaque cas ; aucun stockage modifié.
- Le premier passage a trouvé un défaut réel : la zone courte sous le libellé dépassait de
  0,4 mm (espace des jambages d'une boîte en ligne). Corrigé dans le CSS, puis tous les
  contrôles passent.

## Limites

- Chromium seulement : ni Firefox, ni Safari, ni un pilote d'imprimante réel. Un pilote peut
  ajouter ses marges ou changer l'échelle ; l'écran donne les réglages pour l'éviter.
- La boîte de dialogue d'impression elle-même n'est pas pilotée : le script vérifie que le
  bouton appelle `window.print`, puis produit le PDF par le moteur d'impression de Chromium.
- Les polices du conteneur de test (Liberation Sans, métriquement identique à Arial). Une
  police plus large sur un autre poste pourrait faire déborder un libellé ; le script le
  détecterait sur ce poste.
- Le scénario papier se limite au type de rencontre. Le scénario par code diagnostique de la
  spec §6.2 n'est pas exposé ; les conditions de règle restent imprimées avec leur mention.
- Pas de surcharge ni de réglage enregistré : c'est PAP-3. Pas de validation sur papier : c'est
  PAP-4.
- Aucune vérification sur une cible déployée : le parcours tourne sur le serveur local.
