# L65 — preuves intégrées de la liste patient

> Validation du 2026-12-16 sur `develop` (`db1cf84`), sans changement de produit. Contrat :
> [l61-liste-patients-recherche-tri-identite.md](l61-liste-patients-recherche-tri-identite.md),
> matrice P01 à P08 (§4). Toutes les données sont fictives.
>
> Complété le 2026-12-17 par un parcours dans un vrai navigateur, sur une pile Supabase locale
> (§7). Ce parcours a trouvé et corrigé un défaut d'accessibilité de la liste.

## 1. Décision

La liste patient est **validée localement** pour la persistance des colonnes, la recherche par
code, le tri par variable, la recherche nominative contrôlée et la non-divulgation. Un écart voulu
et deux points ouverts :

1. **Colonne « Nom complet » : écart voulu.** Le responsable du produit a décidé le 2026-12-16 de
   ne pas l'ajouter. La recherche nominative existe et ne rend que des identifiants ; la liste
   reste entièrement pseudonymisée.
2. **Parcours navigateur fait en local le 2026-12-17** (§7) : bureau, 360 px, clavier seul,
   vrai rechargement, second appareil, révocation et vraie coupure réseau. Seul l'export réel
   (P08) n'a pas été généré, faute de fonctions Edge dans la pile locale.
3. **Rien n'est validé sur la cible.** Les migrations L62 (`20260924120000`) et de recherche
   nominative (`20260912160000`, `20261003100000`) n'ont pas été vérifiées sur un projet distant.

## 2. Environnement

| Élément | Valeur |
|---|---|
| Code | `develop` à `db1cf84` (après #477, #478 et #479), branche `claude/l65-preuves-liste-patients` |
| Base | PostgreSQL embarqué du harnais `test/harness/db.ts`, seed fictif, rôles réels (`asUser`) |
| Web | Vitest + jsdom, repositories injectés |
| Poste | Conteneur Ubuntu 24.04, Node 22 |

## 3. Capacités

| Capacité | Spécifiée | Implémentée | Validée localement | Navigateur | Cible |
|---|---|---|---|---|---|
| Colonnes par utilisateur et par base (P01) | oui | oui | oui | oui (local) | non |
| Recherche par code avant pagination (P02) | oui | oui | oui | oui (local) | non |
| Tri par variable patient, deux sens (P03, P04) | oui | oui (L62, L63) | oui | oui (local) | non |
| Recherche nominative contrôlée et auditée (P05, P06) | oui | oui | oui | oui (local) | non |
| Colonne « Nom complet » | retirée le 2026-12-16 | non, par décision | — | — | — |
| Révocation, changement de base, hors ligne (P07) | oui | oui | oui | oui (local, sans changement de base) | non |
| Export, cache, URL, journal sans nom ni terme (P08) | oui | oui | oui | partiel : URL et stockage, pas d'export | non |

## 4. Tableau de preuves

Commande commune, exit 0 :

```bash
npx vitest run test/patient-list-field-sort.test.ts test/patient-identity-search.test.ts \
  test/patient-repository.test.ts test/l65-patient-list-proofs.test.ts \
  test/base-view-preferences.test.ts src/screens/member/Patients.test.tsx \
  src/screens/member/BaseHomeSort.test.tsx src/screens/member/BaseHomeNoLeak.test.tsx \
  src/data/viewPreferences.test.tsx
```

Résultat : 9 fichiers, **106 tests réussis, 2 ignorés** (les deux mesures, lancées à part), 0 échec.

| Réf. | Preuve | Portée | Résultat | Limite |
|---|---|---|---|---|
| P01 | `base-view-preferences.test.ts` (6) ; `Patients.test.tsx`, quatre tests « P01 » et la purge des clés disparues ; `viewPreferences.test.tsx` (2) | RLS réelle sur `base_view_preference` (propriétaire, collaborateur, sans accès, révocation, clés refusées) ; écran : clé compte + base, rechargement, stockage refusé, deux appareils | Réussi | Rechargement réel et second appareil joués au navigateur (§7) |
| P02 | `patient-list-field-sort.test.ts` « le code filtre AVANT la page » ; `Patients.test.tsx` « recherche par code … au-delà de la page affichée » | Filtre serveur, jokers traités comme du texte, total, retour page 1 | Réussi | — |
| P03 | `patient-list-field-sort.test.ts` (35) : types number, integer, date, boolean, select, text ; absents en fin ; pages consécutives sans répétition ni oubli ; `BaseHomeSort.test.tsx` (4) | Ordre total départagé par `id`, deux sens, écran qui repart page 1 | Réussi | — |
| P04 | `patient-list-field-sort.test.ts` : clé nulle, inconnue, supprimée, d'une autre base, type refusé, base supprimée ou révoquée | Même erreur sans détail, aucun SQL dynamique (`data -> p_field_key`), table intacte | Réussi | — |
| P05 | `patient-identity-search.test.ts` (15) ; `Patients.test.tsx` « P05 » | Médecin autorisé : identifiants seulement, casse et accents ignorés, base voisine jamais remontée, audit sans terme | Réussi | Le nom n'est jamais affiché : la colonne n'existe pas |
| P06 | `patient-identity-search.test.ts` « P06 » et recherche globale ; `l65-patient-list-proofs.test.ts` « accès direct » ; `Patients.test.tsx` « P06 » | Médecin sans `can_view_identity`, curateur, médecin tiers : code seulement ou rien, réponse identique à « aucun résultat », `patient_identity` illisible pour tous les rôles clients | Réussi | Le temps de réponse n'a pas été comparé entre refus et absence |
| P07 | `l65-patient-list-proofs.test.ts` « révocation après une recherche nominative » ; `Patients.test.tsx` « P07 » ; `BaseHomeNoLeak.test.tsx` | Rôle réel : le nom trouvé ne remonte plus, le code reste cherchable, aucune trace d'accès nominatif ; écran : retour à la recherche par code, nouvelle base sans le terme | Réussi | Passage hors ligne réel joué au navigateur (§7) ; changement de base non rejoué au navigateur |
| P08 | `l65-patient-list-proofs.test.ts` « rien de nominatif ne sort » ; `BaseHomeNoLeak.test.tsx` ; liste interdite `FORBIDDEN_EXPORT_KEYS` de `generate-export` et ses tests Edge | Journal, `download_base_snapshot` (propriétaire, lectrice sans droit, curateur), page triée : ni nom, ni date de naissance, ni terme ; adresse, `localStorage` et `sessionStorage` sans le terme | Réussi | Un export réel n'a pas été généré pendant ce lot : la preuve d'export repose sur le contrat et les tests Edge existants |

## 5. Mesures

Médiane de 5 exécutions sur une connexion authentifiée, après une exécution à blanc, sur
PostgreSQL embarqué local. Ce sont des mesures, pas des seuils.

`L62_PERF=1 npx vitest run --project db test/patient-list-field-sort.test.ts -t mesure` (exit 0) :

| Patients | `score` page 1 | `score` page profonde | `note` (texte) | `grade` (liste) | `dx_date` | tri technique |
|---|---|---|---|---|---|---|
| 2 000 | 10,4 ms | 10,1 ms | 53,0 ms | 14,2 ms | 14,7 ms | 2,1 ms |
| 20 000 | 103,4 ms | 95,6 ms | **511,0 ms** | 142,2 ms | 140,4 ms | 17,1 ms |

`L65_PERF=1 npx vitest run --project db test/l65-patient-list-proofs.test.ts -t mesure` (exit 0) :

| Patients | code exact | code préfixe | nom fréquent p1 | nom fréquent profonde | nom absent |
|---|---|---|---|---|---|
| 2 000 | 23,5 ms | 2,4 ms | 23,6 ms | 18,7 ms | 23,2 ms |
| 20 000 | 184,9 ms | 208,7 ms | 229,3 ms | 239,2 ms | 187,2 ms |

## 6. Constats

| Constat | Classement | Détail |
|---|---|---|
| Colonne « Nom complet » absente | Écart voulu | Le contrat L64 la prévoyait ; le responsable du produit a décidé le 2026-12-16 de ne pas l'ajouter |
| Le tri d'une variable texte croît vite avec la taille | Confirmé (mesure) | 511 ms à 20 000 patients, contre environ 100 à 140 ms pour les autres types : le repli de casse et d'accents est vraisemblablement recalculé pour chaque ligne, sans index (choix documenté dans la migration L62) |
| Recherche globale linéaire | Confirmé (mesure) | Environ 200 ms à 20 000 patients, que le terme soit un code ou un nom, présent ou absent : les migrations de recherche ne créent aucun index pour la forme normalisée du nom ou du code |
| Égalité de temps entre refus et absence | Risque non vérifié | Non mesuré ; le contrat L64 l'exige |
| La liste se remontait entière à chaque recherche, tri ou changement de page | **Corrigé le 2026-12-17** | Trouvé au navigateur (§7) : l'écran était remplacé par son squelette de chargement, si bien que le focus retombait sur la page et que le menu de tri se refermait. La liste se met maintenant à jour sur place (`aria-busy` pendant la relecture) ; tests `Patients.test.tsx` « rechercher relit la liste sans remonter l'écran » et `BaseHomeSort.test.tsx` |
| « Saisie hors-ligne prête » pouvait s'afficher trop tôt | **Corrigé le 2026-12-17** | Trouvé en rejouant `e2e/offline-intake.spec.ts` : après « Préparer la saisie hors-ligne », le libellé « prête » ne vérifiait pas que l'application elle-même était en cache. La vérification de l'application est maintenant faite aussi pour la saisie seule, avec l'avertissement existant et « Vérifier à nouveau » ; test `BaseHomeIntakeReadiness.test.tsx` (3) |
| Statuts L62 et L64 périmés dans `lots-paralleles.md` | Confirmé | Les deux lots y figurent encore comme à faire alors que leur code est sur `develop` ; la correction attend la fermeture de #459, qui modifie ce fichier |

## 7. Parcours navigateur (2026-12-17)

| Élément | Valeur |
|---|---|
| Code | `develop` à `cddb360` + branche `claude/preuves-navigateur` |
| Frontend | build de production (`vite build`, `VITE_USE_SIGNED_READ=true`, interrupteurs hors ligne de démonstration comme O6) servi par `vite preview` sur `127.0.0.1:4173` |
| Backend | pile Supabase **locale** (`supabase start`, migrations du dépôt + `supabase/seed.sql`) ; aucun projet distant |
| Comptes | `alice@demo.test` (propriétaire), `editor@demo.test` (éditeur avec droit d'identité) ; trois patients fictifs `L65<marque>-A/B/C` créés puis supprimés logiquement par le test |
| Navigateur | Chromium headless de Playwright 1.61.1, un seul worker |

Commande : `E2E_TARGET=local … npx playwright test e2e/patient-list.spec.ts` (mêmes variables
que la preuve O6, voir [e2e-browser.md](e2e-browser.md)). Résultat : **7 tests verts**, à deux
exécutions complètes successives.

| Test | Réf. | Ce qui est vérifié dans le navigateur |
|---|---|---|
| Recherche par code | P02 | trois lignes filtrées par le serveur, puis liste complète après effacement |
| Recherche nominative sans trace | P05, P08 | recherche en minuscules : seul le code sort ; le nom n'apparaît nulle part dans la page ; ni l'adresse, ni `localStorage`, ni `sessionStorage` ne gardent le terme ; après un vrai rechargement, le champ est vide |
| Révocation du droit d'identité | P06, P07 | l'éditeur trouve un patient par son nom ; le propriétaire retire `can_view_identity` ; après rechargement, la recherche nominative rend exactement la même chose qu'un nom absent, le code reste cherchable ; droit rétabli à la fin |
| Tri par variable | P03, P04 | « Année de naissance » croissante puis décroissante, absents en fin ; ordre des trois patients fictifs vérifié ; le menu de tri reste ouvert pendant la relecture |
| Colonnes | P01 | une colonne masquée reste masquée après un vrai rechargement et sur un second contexte navigateur (second appareil) ; réglage rétabli à la fin |
| 360 px et clavier seul | P01 à P04 | aucun débordement horizontal ; recherche, ouverture d'une fiche, menu de tri (Échap rend le focus au bouton) et case de colonne (Espace) sans souris |
| Vraie coupure réseau | P07 | après une recherche nominative, la coupure retire les résultats, aucun champ ne garde le terme, rien n'est stocké ; au retour du réseau, le champ est vide |

Limites :

- Exécuté sur une pile locale, pas sur staging ni sur la cible.
- **P08 export** : un fichier exporté réel n'a pas été généré, la pile locale n'ayant pas de
  fonctions Edge ; la preuve reste celle du contrat et des tests Edge (§4).
- Le changement de base pendant une recherche nominative n'est pas rejoué au navigateur
  (`BaseHomeNoLeak.test.tsx` le couvre sous jsdom).
- L'égalité de temps entre refus et absence n'est toujours pas mesurée (§6).
