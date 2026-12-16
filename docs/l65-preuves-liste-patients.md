# L65 — preuves intégrées de la liste patient

> Validation du 2026-12-16 sur `develop` (`db1cf84`), sans changement de produit. Contrat :
> [l61-liste-patients-recherche-tri-identite.md](l61-liste-patients-recherche-tri-identite.md),
> matrice P01 à P08 (§4). Toutes les données sont fictives.

## 1. Décision

La liste patient est **validée localement** pour la persistance des colonnes, la recherche par
code, le tri par variable, la recherche nominative contrôlée et la non-divulgation. Un écart voulu
et deux points ouverts :

1. **Colonne « Nom complet » : écart voulu.** Le responsable du produit a décidé le 2026-12-16 de
   ne pas l'ajouter. La recherche nominative existe et ne rend que des identifiants ; la liste
   reste entièrement pseudonymisée.
2. **Aucun parcours navigateur.** Le téléchargement de Chromium est bloqué dans l'environnement de
   validation : desktop, largeur mobile réelle et clavier complet ne sont pas prouvés.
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
| Colonnes par utilisateur et par base (P01) | oui | oui | oui | non | non |
| Recherche par code avant pagination (P02) | oui | oui | oui | non | non |
| Tri par variable patient, deux sens (P03, P04) | oui | oui (L62, L63) | oui | non | non |
| Recherche nominative contrôlée et auditée (P05, P06) | oui | oui | oui | non | non |
| Colonne « Nom complet » | retirée le 2026-12-16 | non, par décision | — | — | — |
| Révocation, changement de base, hors ligne (P07) | oui | oui | oui | non | non |
| Export, cache, URL, journal sans nom ni terme (P08) | oui | oui | oui | non | non |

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
| P01 | `base-view-preferences.test.ts` (6) ; `Patients.test.tsx`, quatre tests « P01 » et la purge des clés disparues ; `viewPreferences.test.tsx` (2) | RLS réelle sur `base_view_preference` (propriétaire, collaborateur, sans accès, révocation, clés refusées) ; écran : clé compte + base, rechargement, stockage refusé, deux appareils | Réussi | Pas de rechargement réel de navigateur |
| P02 | `patient-list-field-sort.test.ts` « le code filtre AVANT la page » ; `Patients.test.tsx` « recherche par code … au-delà de la page affichée » | Filtre serveur, jokers traités comme du texte, total, retour page 1 | Réussi | — |
| P03 | `patient-list-field-sort.test.ts` (35) : types number, integer, date, boolean, select, text ; absents en fin ; pages consécutives sans répétition ni oubli ; `BaseHomeSort.test.tsx` (4) | Ordre total départagé par `id`, deux sens, écran qui repart page 1 | Réussi | — |
| P04 | `patient-list-field-sort.test.ts` : clé nulle, inconnue, supprimée, d'une autre base, type refusé, base supprimée ou révoquée | Même erreur sans détail, aucun SQL dynamique (`data -> p_field_key`), table intacte | Réussi | — |
| P05 | `patient-identity-search.test.ts` (15) ; `Patients.test.tsx` « P05 » | Médecin autorisé : identifiants seulement, casse et accents ignorés, base voisine jamais remontée, audit sans terme | Réussi | Le nom n'est jamais affiché : la colonne n'existe pas |
| P06 | `patient-identity-search.test.ts` « P06 » et recherche globale ; `l65-patient-list-proofs.test.ts` « accès direct » ; `Patients.test.tsx` « P06 » | Médecin sans `can_view_identity`, curateur, médecin tiers : code seulement ou rien, réponse identique à « aucun résultat », `patient_identity` illisible pour tous les rôles clients | Réussi | Le temps de réponse n'a pas été comparé entre refus et absence |
| P07 | `l65-patient-list-proofs.test.ts` « révocation après une recherche nominative » ; `Patients.test.tsx` « P07 » ; `BaseHomeNoLeak.test.tsx` | Rôle réel : le nom trouvé ne remonte plus, le code reste cherchable, aucune trace d'accès nominatif ; écran : retour à la recherche par code, nouvelle base sans le terme | Réussi | Passage hors ligne réel non joué dans un navigateur |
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
| Statuts L62 et L64 périmés dans `lots-paralleles.md` | Confirmé | Les deux lots y figurent encore comme à faire alors que leur code est sur `develop` ; la correction attend la fermeture de #459, qui modifie ce fichier |
