# E7 — Dossier de preuves de l’évolution du formulaire

Ce dossier répond au lot [E7](lots-evolution-formulaire.md#e7) : chaque critère du
[§10 de la spécification](spec-evolution-formulaire.md#10-critères-dacceptation) reçoit une preuve,
un résultat et, le cas échéant, une limite. Il distingue ce qui est **validé localement** (moteur
serveur réel sur PostgreSQL embarqué, écrans réels sous jsdom, Edge Functions sous Deno) de ce
qui reste **ouvert** : aucune preuve navigateur nouvelle et aucune validation distante.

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
| 13 | Bouton d’application atteignable sur mobile et bureau | `FormPreparationEditor.test.tsx` (présence et ordre des actions) | **Ouvert** : aucune preuve navigateur | Le téléchargement de Chromium pour Playwright est refusé par le réseau de ce poste ; le banc `editor-harness.html` monte l’éditeur de jeux, pas l’éditeur de préparation |
| 14 | Anciens clients : refus explicite ou lecture compatible | Campagne E7 (test 4) ; `form-compatible-records` « refuse champ inconnu… », « un ancien payload complet conserve les ajouts… » ; `form-preparation-apply` (préparation sans attributs de groupe) | Validé localement : champ inconnu refusé sans écriture | — |
| 15 | Propriétaire dispensé de motif, audit complet, pas de forge | `form-preparations` « le propriétaire peut omettre le motif… » ; `OptionalJustification.test.tsx` | Validé localement | — |
| 16 | Purge par code aléatoire de cinq caractères | `form-preparations` « le challenge purge est aléatoire… », « accepte un code client… » ; `Trash.test.tsx` (code erroné, casse, Échap et réouverture, double clic, rejeu) | Validé localement pour le code, la casse, la stabilité, l’annulation, le double clic et le rejeu | **Ouvert** : changement de base pendant la saisie, droits révoqués et parcours complet au clavier n’ont pas de test dédié ; Échap est vérifié sous jsdom |

## Parcours navigateur

**Ouvert.** Le parcours éditeur → impact → application → ancien dossier → complément →
export/historique n’a pas été capturé dans un vrai navigateur. Il demande soit une instance
Supabase jetable avec identifiants (`E2E_*`), soit un banc local de l’éditeur de préparation
semblable à `completion-harness.html`, plus un navigateur Chromium. Ni l’un ni l’autre n’était
disponible ici. Les preuves navigateur antérieures d’E5 (banc de complétion, bureau et mobile)
restent celles décrites dans le plan.

## Constats

1. **File « A compléter » et ajouts obligatoires.** `base_completion_queue_page` exclut les
   dossiers curatés et évalue chaque dossier avec sa propre version. Un ajout obligatoire n’y
   apparaît donc pour aucune ancienne fiche : il n’est visible que dans le compteur de la fiche
   (E5). C’est cohérent avec la règle « pas d’obligation rétroactive », mais le critère 4 parle
   d’un compteur. Si un total par base est voulu, il faudra un indicateur séparé, sans toucher
   aux statuts.
2. **Nom de fichier périmé.** Le tableau d’E5 citait `OwnerJustification.test.tsx (6/6)` ; ce
   fichier a été renommé `OptionalJustification.test.tsx` (5 tests). La référence est corrigée.
3. **Validation distante.** Rien de ce dossier ne vaut preuve de fonctionnement déployé : les
   migrations E1 à E6 n’ont pas été appliquées à une base distante dans ce lot.
