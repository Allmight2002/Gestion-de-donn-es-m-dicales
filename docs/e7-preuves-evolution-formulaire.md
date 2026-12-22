# E7 — Dossier de preuves de l’évolution du formulaire

Ce dossier répond au lot [E7](lots-evolution-formulaire.md#e7) : chaque critère du
[§10 de la spécification](spec-evolution-formulaire.md#10-critères-dacceptation) reçoit une preuve,
un résultat et, le cas échéant, une limite. Il distingue ce qui est **validé localement** (moteur
serveur réel sur PostgreSQL embarqué, écrans réels sous jsdom, Edge Functions sous Deno) de ce
qui reste **ouvert** : aucune validation distante. Le critère 13 a reçu le 2026-12-17 une preuve
dans un vrai navigateur, sur une pile Supabase locale (voir « Parcours navigateur »).

Toutes les données sont fictives. Aucune base Supabase distante, aucun déploiement et aucune
migration distante n’ont été utilisés.

## Environnement et commandes

| Élément | Valeur |
|---|---|
| SHA testé | `0a9b9c1` (`develop`, fusion de #474) + le test ajouté par ce lot |
| Date | 2026-12-16 |
| Cible | PostgreSQL embarqué jetable de `test/harness/db.ts` (migrations du dépôt, seed fictif) |
| Node / Deno | Node du conteneur ; Deno 2.9.2 (version épinglée par la CI) |
| SheetJS | Copie locale du fichier officiel `xlsx-0.20.3.mjs` déjà intégré au dépôt (SHA-256 vérifié `1a0fb062…77db`), le CDN SheetJS n’étant pas joignable depuis ce poste |

| Commande | Code de sortie | Résultat |
|---|---|---|
| `npx vitest run --project db test/form-evolution-e7-campaign.test.ts` | 0 | 4/4 |
| `npx vitest run --project db` sur les 8 fichiers E1 à E6 (liste ci-dessous) | 0 | 8 fichiers, 103/103 |
| `npx vitest run --project web` FormPreparationEditor, RecordCompletion, Trash, ActivityLog | 0 | 4 fichiers, 36/36 |
| `npx vitest run --project web` OptionalJustification, RecordFormCompatibility | 0 | 2 fichiers, 10/10 |
| `npx vitest run` (campagne complète db + web) | 0 | 281 fichiers, 3021 réussis, 3 ignorés, 0 échec |
| `deno task edge:fmt` / `edge:lint` / `edge:check` | 0 / 0 / 0 | — |
| `deno task edge:test` | 0 | 336/336 |
| `npx tsc -b --noEmit` | 0 | — |
| `npm run lint` | 0 | — |
| `npm run schema:check` | 0 | snapshot à jour (`20261216200000_l34_jsonb_matches_code.sql`) |
| `VITE_USE_SIGNED_READ=true npm run build` | 0 | build de production généré |

Fichiers serveur E1 à E6 rejoués : `form-preparations`, `form-preparation-apply`,
`form-compatible-records`, `form-preparation-editor-payload`, `form-preparation-storage-bound`,
`export-source-revision`, `export-completeness`, `template-version-invariant-batching`.

## Campagne intégrée

`test/form-evolution-e7-campaign.test.ts` déroule le parcours complet sur une seule fixture de
la taille demandée : **216 variables, 21 sections dont 6 sous-sections, 26 règles**, une rubrique
commune portant le diagnostic, une base A et une base B qui partagent le même jeu initial.
La base A contient cinq dossiers curatés avec une rencontre chacun : diagnostic couvert, plusieurs
diagnostics, diagnostic sans bloc, cas mixte (couvert + commun seulement) et aucun diagnostic,
dont une absence explicitement codée.

Le parcours suit l’ordre de l’éditeur : ouverture → préparation abandonnée → préparation
enregistrée → impact → application et rejeu → lecture des anciennes fiches → complément d’une
fiche curatée par un membre éditeur. Une empreinte de l’état clinique, identitaire et
documentaire des deux bases (lignes entières, provenance, journal des changements, nombre de
bases) est comparée avant et après chaque étape qui ne doit rien écrire.

## Critères

| # | Critère (résumé) | Preuve | Résultat | Limite |
|---|---|---|---|---|
| 1 | Ajout facultatif sans nouvelle base ni nouveau jeu visible | Campagne E7 (test 2) ; `form-preparation-apply` « recalcule l’impact… rattache uniquement A » | Validé localement : nombre de bases inchangé, A passe à la révision 2, B garde le jeu initial | La révision interne est un nouveau `template` non global ; sa non-visibilité dans les listes est prouvée par les tests d’écran, pas au navigateur |
| 2 | Variable visible et vide dans les fiches existantes | Campagne E7 (test 3) ; `form-compatible-records` « expose historique, additions… » ; `RecordCompletion.test.tsx` | Validé localement : `not_defined` / `empty`, aucune valeur inventée | — |
| 3 | Compléter garde l’ancien, trace auteur et date, statut inchangé | Campagne E7 (test 4) ; `form-compatible-records` « fusionne le patch patient… » | Validé localement : données = anciennes + complément, provenance `completion` par l’éditeur, statut `curated`, révision +1 | — |
| 4 | Obligatoire ajouté : compteur « à compléter » sans décuration | Campagne E7 (test 3) ; `RecordCompletion.test.tsx` | Validé localement : chaque fiche compte l’ajout, `historical_complete` reste vrai, aucune fiche décuratée | Voir constat 1 : la file « A compléter » de la base ne liste pas ces fiches |
| 5 | Association diagnostique sans valeur ni dossier créés | Campagne E7 (tests 2 et 3) | Validé localement : association comptée dans l’impact, bloc couvert pour `target`, empreinte clinique inchangée, valeur historique masquée conservée en base | — |
| 6 | Couvert, multiple, sans bloc, mixte, aucun | Campagne E7 (test 3) ; `form-compatible-records` « couvre diagnostic multiple… » | Validé localement sur les cinq cas | — |
| 7 | Changement sémantique refusé ; migration explicite | `form-preparation-apply` « refuse sémantiquement… », « reclasse en sémantique… », « changement du caractère répétable… » | Refus validé localement | **Ouvert** : la migration explicite (duplication, aperçu des conversions, ajout des résultats validés) n’est pas implémentée ; seule la conversion d’options en codes existe (`option-codes.test.ts`) |
| 8 | Deux responsables concurrents : conflit, aucune perte | `form-preparation-apply` « deux applications concurrentes… » ; `form-compatible-records` « arbitre deux compléments concurrents… » ; `FormPreparationEditor.test.tsx` | Validé localement | — |
| 9 | Réponse perdue rejouée : une seule application | Campagne E7 (tests 2 et 4) ; `form-preparation-apply` « rejoue exactement le reçu… » | Validé localement : même reçu, une seule révision dérivée, complément rejoué identique | — |
| 10 | Aperçu, ouverture et abandon sans écriture clinique | Campagne E7 (test 2) ; `form-preparations` « ouvre sans persister… » | Validé localement : empreinte identique après ouverture, abandon et aperçu | — |
| 11 | Quatre états distingués dans exports et dictionnaire | Campagne E7 (test 3) pour la lecture ; `exportContract_test.ts` « E6 : les trois absences sont distinguées… » et « le profil Analyse garde son contrat… » | Validé localement : `not_defined`, `empty`, `not_applicable`, `explicit_missing` | Le fichier exporté réel n’a pas été généré de bout en bout (Edge Function + Storage) |
| 12 | Saisie selon les droits, sans gérer la préparation | Campagne E7 (tests 2 et 4) ; `form-preparations` « un compte voisin et un compte révoqué… » | Validé localement : l’éditeur complète une fiche mais ne peut ni ouvrir ni prévisualiser la préparation | — |
| 13 | Bouton d’application atteignable sur mobile et bureau | `FormPreparationEditor.test.tsx` (présence et ordre des actions) ; `e2e/form-preparation.spec.ts` (2 tests, 1280 × 900 et 360 × 780) | **Validé localement au navigateur le 2026-12-17** : « Appliquer les modifications » visible en entier, non recouvert, sans débordement, atteint à la souris et au seul clavier (Tab), confirmation ouverte par Entrée et refermée par Échap avec retour du focus | Pile locale, pas staging ; l’application elle-même n’est pas confirmée par le test, qui abandonne la préparation pour ne rien écrire |
| 14 | Anciens clients : refus explicite ou lecture compatible | Campagne E7 (test 4) ; `form-compatible-records` « refuse champ inconnu… », « un ancien payload complet conserve les ajouts… » ; `form-preparation-apply` (préparation sans attributs de groupe) | Validé localement : champ inconnu refusé sans écriture | — |
| 15 | Propriétaire dispensé de motif, audit complet, pas de forge | `form-preparations` « le propriétaire peut omettre le motif… » ; `OptionalJustification.test.tsx` | Validé localement | — |
| 16 | Purge par code aléatoire de cinq caractères | `form-preparations` « le challenge purge est aléatoire… », « accepte un code client… » ; `Trash.test.tsx` (code erroné, casse, Échap et réouverture, double clic, rejeu, clavier seul, changement de base, droits retirés, base restaurée ailleurs) ; `purge-challenge-proofs.test.ts` (7) ; `base-purge.test.ts` ; Edge `purge-deleted-base` | **Validé localement le 2026-12-22.** Le serveur refuse désormais de commencer une purge sans code confirmé par le même compte pour la même base dans les dix dernières minutes (`PURGE_CONFIRMATION_REQUIRED`, migration `20261222100000`) ; la reprise d’une purge en cours ne redemande pas de code | Jusqu’au 2026-12-22, seul l’écran exigeait le code : un appel direct à l’Edge purgeait sans lui (constat 4). Clavier seul vérifié sous jsdom, pas au navigateur |

## Parcours navigateur

**Critère 13 et éditeur (E4) : validés localement le 2026-12-17.** `e2e/form-preparation.spec.ts`
(tag `@e7`) ouvre l’éditeur de la base fictive du seed en tant que propriétaire
(`alice@demo.test`), à 1280 × 900 puis à 360 × 780 :

1. « Modifier le formulaire », puis « Ajouter une variable » : variable de rencontre, texte,
   facultative, libellé et clé fictifs propres à l’exécution ;
2. l’onglet « Aperçu » montre la nouvelle variable ;
3. « Enregistrer », puis « Voir l’impact » : l’état passe à « application possible » ;
4. « Appliquer les modifications » est entièrement visible, non recouvert et sans débordement ;
   il est atteint au seul clavier ; Entrée ouvre la confirmation, dont le bouton est atteignable,
   et Échap la referme en rendant le focus au bouton ;
5. « Plus d’actions » → « Abandonner » : l’éditeur se referme et la version courante du
   formulaire de la base est **inchangée** (vérifiée avant et après).

Résultat : **2 tests verts** à chaque exécution, une capture jointe au rapport Playwright pour
chaque largeur.

| Élément | Valeur |
|---|---|
| Code | `develop` à `cddb360` + branche `claude/preuves-navigateur` |
| Frontend | build de production (`VITE_USE_SIGNED_READ=true`) servi par `vite preview` sur `127.0.0.1:4173` |
| Backend | pile Supabase **locale** (`supabase start`, migrations du dépôt + seed fictif) |
| Navigateur | Chromium headless de Playwright 1.61.1 |

**Reste ouvert** : le parcours complet application → ancien dossier → complément →
export/historique n’est pas capturé au navigateur, parce qu’il écrirait une révision dans la base
du seed et que la pile locale n’a pas de fonctions Edge pour l’export. Les preuves navigateur
antérieures d’E5 (banc de complétion, bureau et mobile) restent celles décrites dans le plan.

## Constats

1. **File « A compléter » et ajouts obligatoires.** `base_completion_queue_page` exclut les
   dossiers curatés et évalue chaque dossier avec sa propre version. Un ajout obligatoire n’y
   apparaît donc pour aucune ancienne fiche : il n’est visible que dans le compteur de la fiche
   (E5). C’est cohérent avec la règle « pas d’obligation rétroactive », mais le critère 4 parle
   d’un compteur. Si un total par base est voulu, il faudra un indicateur séparé, sans toucher
   aux statuts.
2. **Nom de fichier périmé.** Le tableau d’E5 citait `OwnerJustification.test.tsx (6/6)` ; ce
   fichier a été renommé `OptionalJustification.test.tsx` (5 tests). La référence est corrigée.
4. **Purge sans code possible côté serveur (corrigé le 2026-12-22).** `prepare_base_purge`,
   appelée par l’Edge `purge-deleted-base`, ne vérifiait pas qu’un challenge avait été confirmé :
   le code n’était exigé que par l’écran Corbeille. La migration additive
   `20261222100000_purge_requires_confirmed_code.sql` garde la fonction d’origine sous un nom
   interne fermé aux clients et refuse le début d’une nouvelle purge sans confirmation récente du
   même compte. Les autres refus (propriétaire, base active, conflit) et la reprise d’une purge en
   attente sont inchangés.
3. **Validation distante.** Rien de ce dossier ne vaut preuve de fonctionnement déployé : les
   migrations E1 à E6 n’ont pas été appliquées à une base distante dans ce lot.
