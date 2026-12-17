# Socle E2E critique — authentification, cloisonnement des rôles et parcours métier bornés

Cette suite Playwright vise **uniquement** un environnement local contrôlé ou le **staging**, avec
des comptes dédiés et des données **fictives**. Elle ne doit **jamais** viser la production. Elle ne
prétend pas être une couverture E2E complète de MedData : elle couvre le socle de sécurité (auth /
rôles) et quelques **parcours métier critiques** ; le reste est explicitement listé comme absent.

## Exécution

Variables requises pour le socle auth/rôles : `E2E_TARGET=staging`, `E2E_BASE_URL`, puis
`E2E_MEDECIN_EMAIL/PASSWORD`, `E2E_CURATEUR_EMAIL/PASSWORD` et `E2E_ADMIN_EMAIL/PASSWORD`. Les secrets
sont injectés par l'environnement ou GitHub Actions et ne sont **jamais** écrits dans le dépôt. Une URL
externe est refusée sans la cible explicite `staging` ; toute autre cible, notamment `production`, est
refusée (`playwright.config.ts`). Seule exception : `E2E_TARGET=local` avec un preview **et** un
Supabase tous deux sur `127.0.0.1`/`localhost` (preuve locale O6 ci-dessous).

```bash
npx playwright install chromium
npm run e2e:browser:critical   # tous les scénarios @critical
```

Sans `E2E_BASE_URL`, Playwright démarre Vite sur `127.0.0.1:5173` ; il faut alors fournir une
configuration Supabase locale/test. Les échecs conservent trace, capture et vidéo (`retain-on-failure`),
jamais en cas de succès. Les retries sont à `0` en local et à `2` en CI : la reprise CI distingue un
incident réseau transitoire d'une régression, sans masquer une erreur locale au premier essai.

## Couverture réellement disponible

| Domaine | Scénario | Couvert |
|---|---|---|
| Authentification | login valide / invalide, alerte d'erreur | oui |
| Session | persistance au refresh, expiration → retour au login | oui |
| Redirection | route protégée sans session → `/login` | oui |
| Contrôle d'accès par rôle | médecin / curateur / administrateur confinés à leur zone | oui |
| Garde anti-production | cible `staging`/`local` seulement, allowlist projet Supabase | oui |
| Exécution staging | job dédié dans le workflow de release coordonnée | oui |
| **Parcours patient** | création → présence → modification → refresh → persistance → suppression logique | oui (correction lot 10) |
| **Modèle d'observation** | création transverse, formulaire unique sans rencontre ; régression longitudinale | contrôle manuel déployé le 2026-08-01 ; E2E dédié à ajouter |
| **Parcours export** | UI → Edge `generate-export` → historique → téléchargement (CSV) | oui (correction lot 10) |
| **Refus d'export** | rôle sans droit ne peut ni atteindre l'écran ni lancer d'export | oui (correction lot 10) |
| **Saisie hors-ligne *intake-only*** | préparation du contexte → création patient/rencontre locale → rechargement → rejeu idempotent | `e2e/offline-intake.spec.ts` ; **preuve O6 locale verte 3/3 le 2026-12-16** ([note](o6-preuve-hors-ligne.md)) ; preuve staging encore à faire |
| **Liste patient** (L61 à L65) | recherche par code et nominative sans trace, révocation du droit d'identité, tri par variable, colonnes après rechargement et sur second appareil, 360 px et clavier seul, vraie coupure réseau | `e2e/patient-list.spec.ts` (tag `@l65`) ; **verte 7/7 en local le 2026-12-17** ([L65 §7](l65-preuves-liste-patients.md#7-parcours-navigateur-2026-12-17)) ; crée trois patients fictifs et les supprime logiquement |
| **Évolution du formulaire** (E4, E7 critère 13) | préparer une variable, aperçu, impact, « Appliquer » atteignable à la souris et au clavier sur bureau et à 360 px, puis abandon sans écriture | `e2e/form-preparation.spec.ts` (tag `@e7`) ; **verte 2/2 en local le 2026-12-17** ([E7](e7-preuves-evolution-formulaire.md#parcours-navigateur)) |
| **LOT13 dédié** | révocation dynamique, indisponibilité/reconnexion Supabase, idempotence après réponse perdue, import, retry d'upload, hors-ligne historique et suppression | scénarios présents dans `e2e/lot13-complete.spec.ts`, exécutés seulement par le job staging dédié ; leur présence ne vaut pas preuve actuelle d'un run réussi |
| **Affichage sur téléphone** | budgets de l'audit UI mobile à 360 px sur 33 écrans (voir ci-dessous) | oui, sur banc local sans serveur (`npm run e2e:mobile`), hors CI de PR |

Les parcours patient et export exercent **réellement l'interface** (aucune RPC n'est appelée pour
simuler le parcours ; la couche serveur ne sert qu'au montage et au nettoyage de fixtures).

## Hors du socle `@critical`

Les scénarios suivants ne font pas partie de la suite navigateur `@critical`. Ils ne doivent pas
être considérés comme implicitement couverts par les tests unitaires, RLS ou le préflight API : ce
sont des couvertures **complémentaires et distinctes**, pas un substitut au parcours navigateur.

- Parcours patient avancé : conflit de version concurrent, complétion, rencontres, images.
- Import : un scénario nominal est présent dans LOT13 ; reprise de lot, XLSX, historique et refus
  d'un export forgé côté client restent hors du socle.
- Fichiers / upload : LOT13 couvre un upload navigateur avec réponse Storage perdue puis retry
  idempotent ; les états complets `pending` → accepté/rejeté et la lecture refusée restent à couvrir.
- Hors-ligne historique : LOT13 couvre instantané, démarrage à froid, outbox, reconnexion,
  expiration et changement de compte ; il reste hors du socle `@critical`.
- Saisie hors-ligne *intake-only* : le scénario O6 existe, mais exige un preview construit avec
  `VITE_OFFLINE_MODE=demo`, `VITE_OFFLINE_ADMIN_ACK=true`, `VITE_OFFLINE_INTAKE=demo` et des
  fixtures staging ; sa présence dans le dépôt ne vaut pas preuve d'exécution.
- Révocation dynamique de permissions et changement de compte : scénario LOT13 dédié.
- API indisponible / dégradée côté navigateur : scénario LOT13 dédié.

## Garde-fou d'affichage sur téléphone (audit UI mobile, lot 7)

`e2e/mobile-360.spec.ts` contrôle les budgets de
[l'audit UI mobile](audits/audit-ui-mobile-2026-09-27.md) (§3 et T10) sur 33 écrans, à 360 × 800 px
en tactile :

- aucun débordement horizontal ;
- le premier contenu utile (première ligne « À faire », premier patient, premier champ…) commence
  avant 400 px ;
- aucune aide clavier visible au doigt (`kbd`, `.keyboard-hint`, « Ctrl … »), tiroir et palette de
  recherche compris ;
- jamais plus d'un bouton plein visible à la fois, l'écran défilant de haut en bas.

Le contenu ouvert à la demande ne déborde pas non plus : « Détails techniques » d'un export
(empreinte SHA-256), menu « ⋯ » d'une cohorte, liste complète de la complétude (lot 4) ; ligne de
réglage, droits d'un membre et invitation, missions terminées et « ⋯ » d'une mission, édition du
formulaire en plein écran, sans les onglets de la base (lot 5) ; dans l'éditeur des jeux de
variables, filtres et index en panneau bas, « ⋯ » d'une variable, mode « Réorganiser », fiche d'une
variable, section dépliée et ajout d'une section, groupe de règles déplié et liste recherchable du
formulaire de règle (lot 6) ; brouillon de la page « À faire » rouvrant son formulaire, identité
lue au toucher sur la fiche, et menu « Plus » du mode Terrain, activé par l'interrupteur du menu
(lot 8) ; « ⋯ » d'un formulaire de saisie, sections dépliées et recherche de son édition (revue
post-optimisation, lot C2) ; « Compléter avec » dans « ⋯ » de la barre haute de la fiche, et
« Coder » d'un diagnostic qui ouvre le formulaire de sa rencontre sur le champ à coder (lot C3) ;
champs CIM-11 ouverts sur le champ ciblé : texte d'origine lisible (« Saisi : … »), toutes les
actions d'une entrée en cibles de 40 px au moins, propositions reproposées, texte libre analysé
puis « Rechercher une correspondance », et un seul lien de téléchargement par écran (lot C4) ;
libellés de saisie d'un groupe répétable résumés en une ligne, leur formulaire ouvert à la demande
(lot C5).

Un panneau de menu s'affiche en entier : ni hors de l'écran sur les côtés, ni recouvert par la
suite de la page (« + Nouveau » des jeux de variables, « ⋯ » de la barre de l'éditeur, « ⋯ » de la
barre haute de la fiche, « ⋯ » d'un formulaire de saisie, d'une cohorte, d'une mission et d'un
diagnostic de la liste). La largeur du
document ne suffit pas à le voir : un panneau sorti par la gauche ne l'élargit pas.

```bash
npx playwright install chromium   # une fois
npm run e2e:mobile                # démarre Vite sur 127.0.0.1:5173 si besoin
```

Ni compte, ni Supabase : le banc local `mobile-harness.html` (`src/dev/MobileHarness.tsx`) monte les
vraies routes, la vraie coquille et les vrais écrans sur des dépôts en mémoire à données fictives. Un
dépôt appelé pour une méthode non simulée échoue en la nommant ; toute requête hors de `127.0.0.1` est
bloquée et fait échouer le test. Contre une URL externe (`E2E_BASE_URL`), le fichier est ignoré.
Depuis le lot C4, le banc simule aussi une nomenclature CIM-11 fictive (codes « FIC ») : recherche,
publication active, pages de la copie locale et codage assisté, qui répond après un court délai.
La fiche `p1` porte un diagnostic principal à confirmer, la rencontre `e2` deux diagnostics
associés (un confirmé, un texte resté non codé), ceux qu'annonce « Diagnostics à coder ».
Depuis le lot C5, le jeu de variables de l'éditeur porte aussi trois groupes répétables : libellés
de saisie nommés, nom d'un élément seul, et libellés par défaut.

- **Dettes connues.** Un budget qu'un écran ne tient pas encore est déclaré dans `pending`, avec le
  lot qui le traitera. Il reste mesuré et signalé ; dès qu'il est tenu, le test échoue pour qu'on
  retire la mention. Aucune dette depuis le lot 5 (la liste passe avant le formulaire de création
  pour Accès, Comptes de mission et Mes jeux de variables).
- **Nouvel écran.** L'ajouter à `SCREENS` avec son premier contenu utile, et ses données au banc.
  Un écran sans adresse propre s'ouvre par un geste (`open`) : c'est le cas des cinq espaces de
  l'éditeur des jeux de variables (lot 6), ouvert depuis « Mes jeux de variables » sur un brouillon
  fictif de 216 variables et 38 règles, dont 13 partagent une condition. En Structure, le premier
  contenu utile est le titre du bloc affiché : ses variables suivent sa condition et ses
  sous-sections.
- **Polices.** Sous Linux, le texte est rendu en DejaVu Sans, l'une des polices courantes les plus
  larges : Windows et Android donnent des écrans plus courts. La mesure Linux fait référence.
- **Hors CI de PR** (voir « Intégration continue ») : à lancer avant de pousser une modification
  d'écran.

## Stratégie de fixtures et nettoyage (`e2e/fixtures.ts`)

- **Identifiants** chargés uniquement depuis l'environnement ; aucun secret ni mot de passe dans le dépôt.
- **Données fictives**, préfixées et **uniques par run** (`uniquePatientCode`, `RUN_ID`) : pas de
  collision entre exécutions concurrentes ou rejouées, et résidu identifiable.
- **Garde anti-production** (`assertNonProductionSupabase`) : exige `E2E_TARGET=staging` et une URL
  Supabase dont le projet est **dans l'allowlist** (staging connu, extensible via
  `E2E_ALLOWED_PROJECT_REFS`), ou `E2E_TARGET=local` avec une URL Supabase de boucle locale. Toute
  autre cible, dont la production, provoque un **échec bruyant**.
- **Isolation** : chaque test est indépendant de l'ordre ; aucune donnée partagée mutable.
- **Nettoyage** : la suppression logique du patient **est** le nettoyage du parcours patient ; en cas
  d'échec avant cette étape, `afterEach` supprime le résidu en **best-effort** via la RPC applicative
  (`cleanupPatient`), sans jamais masquer l'échec. L'export réutilise une cohorte semée et ne crée pas
  de base/cohorte jetable ; l'`export_log` est **volontairement immuable** (trace en ajout seul), il
  n'y a donc rien à supprimer.
- **Fixture requise indisponible** : le test est **marqué indisponible** (`test.skip` avec message
  explicite listant les variables manquantes), jamais compté comme un succès silencieux.

### Preuve locale O6

Pour rejouer la [preuve O6](o6-preuve-hors-ligne.md) sans projet cloud :

1. `npx supabase start` (migrations et `supabase/seed.sql` appliqués, comptes fictifs du seed) ;
2. construire un preview isolé : `ALLOW_OFFLINE_DEMO_BUILD=true VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_ANON_KEY=<clé anon locale> VITE_USE_SIGNED_READ=true VITE_OFFLINE_MODE=demo
   VITE_OFFLINE_ADMIN_ACK=true VITE_OFFLINE_INTAKE=demo npx vite build --outDir <dossier hors dépôt>`,
   puis `npx vite preview --outDir <même dossier> --host 127.0.0.1 --port 4173` ;
3. lancer `npx playwright test e2e/offline-intake.spec.ts` avec `E2E_TARGET=local`,
   `E2E_BASE_URL=http://127.0.0.1:4173`, `E2E_SUPABASE_URL=http://127.0.0.1:54321`,
   `E2E_SUPABASE_ANON_KEY`, `E2E_MEDECIN_BASE_ID` (base du seed), et les identifiants
   `E2E_MEDECIN_*` (propriétaire), `E2E_CURATEUR_*` et `E2E_EDITEUR_*` du seed.

Ce build `demo` ne doit jamais être déployé ni servi hors de la machine locale.

### Variables des parcours métier (staging)

| Variable | Usage | Absente ⇒ |
|---|---|---|
| `E2E_SUPABASE_URL` / `E2E_SUPABASE_ANON_KEY` | client de nettoyage best-effort + garde anti-prod | parcours patient marqué indisponible |
| `E2E_MEDECIN_BASE_ID` | base de test possédée par le médecin (gabarit **sans champ patient obligatoire**) | parcours patient marqué indisponible |
| `E2E_EXPORT_BASE_ID` / `E2E_EXPORT_COHORT_ID` | cohorte figée **éligible** semée côté staging | parcours export marqué indisponible |

## Scénarios dédiés hors socle

Ces scénarios sont volontairement **reportés** pour ne pas introduire de test instable. Leur absence
n'est pas un succès silencieux : elle est tracée ici.

### Upload navigateur (LOT13 dédié)

`e2e/lot13-complete.spec.ts` couvre le dépôt d'un fichier fictif dont la réponse Storage est perdue,
puis le retry du même fichier sans doublon. Ce scénario est réservé au job staging LOT13 et ne
prouve pas un run récent. Le parcours complet `pending` → accepté/rejeté, lecture refusée puis
autorisée reste à ajouter ; le préflight API `npm run e2e:staging` couvre une chaîne serveur
complémentaire, sans remplacer le navigateur.

### Révocation dynamique de rôle (LOT13 dédié)

`e2e/lot13-complete.spec.ts` exerce l'absence d'accès, l'octroi, le refresh puis la révocation
d'un `base_access` croisé. Il reste hors de la suite `@critical` et exige le job staging dédié ; la
révocation côté serveur est aussi couverte par les tests RLS (`test/access.test.ts`,
`test/exports.test.ts`).

## Intégration continue

- La **CI de PR** (`.github/workflows/ci.yml`) ne lance pas Playwright : elle vérifie les versions XLSX
  et la suite embarquée (RLS + UI). Les E2E navigateur ne ralentissent donc pas la PR.
- Le workflow **de release coordonnée** (`.github/workflows/coordinated-release.yml`, job
  `browser-e2e-staging`) exécute `npm run e2e:browser:critical` contre le frontend staging déployé,
  **après** les portes backend. Les parcours métier ne s'exécutent que si leurs variables de fixture
  (ci-dessus) sont configurées ; sinon ils sont marqués indisponibles.
- L'accès au déploiement protégé est amorcé par Vercel CLI dans un répertoire temporaire. Playwright
  reçoit uniquement un cookie HttpOnly/Secure limité au domaine exact du déploiement ; le jeton Vercel,
  le cookie et son fichier d'état ne sont ni placés dans le dépôt, ni conservés dans les artefacts.
