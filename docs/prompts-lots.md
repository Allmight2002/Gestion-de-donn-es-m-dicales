# Prompts prêts à l'emploi, un par lot

> **Ajout du 2026-09-14 :** les lots **E0 à E7**, tous à réaliser, sont décrits dans
> [le plan d’évolution du formulaire](lots-evolution-formulaire.md).
> Son [prompt de reprise](lots-evolution-formulaire.md#prompt-de-reprise-dun-lot) s’applique à
> chaque lot avec ses prérequis et critères de sortie. Il ne lance pas les autres chantiers.

> **Ajout du 2026-09-15 :** les lots **PAP-0 à PAP-5**, tous à réaliser sauf PAP-5 qui est
> conditionnel, sont décrits dans [le plan du formulaire papier compact](lots-formulaire-papier.md).
> Le [formulaire vierge imprimable](spec-formulaire-papier.md) reste sans patient, sans réponse
> clinique et sans écriture distante. Ordre critique : **PAP-0 -> PAP-1 -> PAP-2 -> PAP-4** ;
> PAP-3 s'intercale si les réglages sont persistants et PAP-5 attend L66 à L71.

- Établi le 2026-07-28, en complément de [`lots-paralleles.md`](lots-paralleles.md)
- **Révisé le 2026-08-10** : état des lots remis à jour, et cinq prompts ajoutés (L15 à L19)
- **Révisé le 2026-08-11** : sept prompts ajoutés (L20 à L26), issus de
  [`spec-variables-multivaluees.md`](spec-variables-multivaluees.md)
- **Révisé le 2026-08-13** : sept prompts ajoutés (L27 à L33), le reste des améliorations du
  moteur de formulaires
- **Révisé le 2026-08-18** : trois prompts ajoutés (L35 à L37) — variables calculées, parité
  d'export des listes à choix multiples, feuille de fréquences
- **Révisé le 2026-08-20** : sept prompts ajoutés (L38 à L44), issus de
  [`audits/audit-technique-complet-2026-08-18.md`](audits/audit-technique-complet-2026-08-18.md).
  Menés sur un thread dédié, en parallèle de L35.
- **Révisé le 2026-08-24** : six prompts ajoutés (L45 à L50), issus de
  [`chantiers-export-analyse.md`](chantiers-export-analyse.md). L45 à L49 forment une file
  séquentielle ; L50 est différé.
- **Révisé le 2026-09-02** : état des lots réaligné sur
  [`lots-paralleles.md`](lots-paralleles.md) — 31 prompts de lots soldés sont désormais barrés
  (L4, L11 à L25, L27 à L33, L35 à L37, L45 à L49) et l'ancien tableau d'état de août est replié.
  Ne restent à lancer que **L34**, **L38 à L44**, **L50** (différé), **L51 à L57**, **O6** et **O7**.
- **Révisé le 2026-09-05** : quatre prompts ajoutés (**L51 à L54**) puis corrigés
  après revue contradictoire, issus de
  [`spec-blocs-pathologies.md`](spec-blocs-pathologies.md) et de la synthèse de décision
  [`decision-blocs-pathologies-2026-09-03.md`](decision-blocs-pathologies-2026-09-03.md).
  Ordre d’exécution : **L51 et L54** en parallèle, puis **L52**, puis ou en même temps
  **L53**. L51 et L52 écrivent dans les mêmes fichiers : jamais ensemble. L54 doit
  précéder L52 et L53, qui reposent sur la notion de bloc racine.
- **Révisé le 2026-09-07** : trois prompts ajoutés (**L58 à L60**), issus de
  [`spec-blocs-reutilisables.md`](spec-blocs-reutilisables.md) — réutiliser un bloc clinique
  d’un jeu de variables à l’autre, par copie et sans catalogue partagé. File strictement
  séquentielle, à ouvrir après L52 et L54 ; **L59 ne tourne jamais avec L41**.
- **Révisé le 2026-09-12** : six prompts ajoutés (**L66 à L71**), issus de
  [`spec-groupes-repetables.md`](spec-groupes-repetables.md) — plusieurs occurrences portant
  chacune leurs propres attributs, projetées sur `encounter` et discriminées par le bloc.
  **L66 est bloquant** ; ensuite la file **L67 → L68 → L69**, et **L70**/**L71** en parallèle.
  Le jalon utilisable est **L68**. **L67 ne tourne jamais avec les correctifs UX de l’éditeur**,
  **L69 jamais avec L41 ni L42**, **L70 jamais avec L50 ni L53**.
- **Révisé le 2026-09-15** : huit prompts ajoutés (**E0 à E7**) pour l’évolution fluide du
  formulaire dans la même base, la complétion des patients existants, la dispense de justification
  du propriétaire et la confirmation de purge par code court. Ils suivent l’ordre E0 → E7 décrit
  dans [`lots-evolution-formulaire.md`](lots-evolution-formulaire.md).
- **Révisé le 2026-09-15** : six prompts ajoutés (**PAP-0 à PAP-5**) pour le formulaire vierge
  imprimable, issus de [`spec-formulaire-papier.md`](spec-formulaire-papier.md). PAP-0 à PAP-4
  forment le chemin principal ; PAP-5 reste conditionnel au contrat des groupes répétables.
- Objet : pouvoir lancer chaque chantier dans une session distincte sans le
  réexpliquer

**Avant de lancer deux lots en même temps**, vérifier le tableau de
[`lots-paralleles.md`](lots-paralleles.md) : deux lots qui touchent le même
fichier produiront un conflit de fusion, même si leurs sujets n'ont aucun
rapport. **L14, L16, L20 et L31 doivent tourner seuls.** (L26 est clos ; voir plus bas.)

> **Collisions à connaître avant d'ouvrir un thread L20 à L26** : **L21** touche les deux fichiers
> de **L4** et l'un de ceux de **L13** ; **L23** touche les deux fichiers de **L18** et **L19**.
> Solder ces quatre lots d'abord, ou commencer par **L20, L22, L24 et L25**, qui ne partagent
> aucun fichier avec le reste du plan.

> **L27 à L33 forment une file d'attente, pas un ensemble parallélisable.** `FieldForm.tsx` est
> touché par L27, L28, L30, L31 et L33 ; `exportContract.ts` par L27, L30, L31, L32 et L33. Une
> seule session à la fois sur le moteur de formulaires. **Seul L29 échappe à la règle** : il
> n'ouvre que son propre écran et tourne en parallèle de n'importe quoi.

> **L35, L36 et L37 écrivent tous dans `exportContract.ts`**, comme L22 : c'est une seconde file
> d'attente. Les prendre dans l'ordre — L35, puis L36, puis L37 — et jamais deux ensemble.

> **L38 à L44 (issus de l'audit du 18 août) tournent sur un thread séparé, en parallèle de L35.**
> Deux collisions à connaître : **L41** touche `CohortBuilder.tsx`, un des cinq fichiers de L35 —
> ne pas commencer L41 avant que L35 soit fusionné. **L41 et L42** touchent tous deux le même
> `useCallback` de `NewPatient.tsx` — ne jamais les lancer ensemble. **L40 et L44** touchent tous
> deux `src/domain/imageUpload.ts` — ne jamais les lancer ensemble non plus. Le reste (L38, L39,
> L43) est isolé et parallélisable avec tout.

> **L45 à L49 sont livrés** (contrat serveur le 2026-08-28, choix du profil dans l'interface le
> 2026-09-01) : leurs prompts sont barrés et ne doivent plus être relancés. Ils n'étaient pas
> parallélisables entre eux — ils écrivent tous dans le contrat et le générateur d'export.
> **L50** reste différé ; il n'a jamais eu à retarder le jalon MVP, désormais atteint.

Chaque prompt est autonome : le copier tel quel, dans une session ouverte sur le
dépôt. Trois clauses y reviennent volontairement à l'identique — poser les
questions avant de commencer, l'autorisation d'aller jusqu'au bout du circuit, et
la définition de « terminé ».

## État au 2026-12-17

Le résumé ci-dessous date du 2026-09-16 et n'est plus à jour : la plupart des lots qu'il liste
sont livrés. L'état courant, avec ce qui reste ouvert, est dans
[`lots-paralleles.md` § État au 2026-12-17](lots-paralleles.md#état-au-2026-12-17).

## État documentaire au 2026-09-16

**Vérifier cet état avant de lancer un thread**, pour ne pas faire refaire du travail déjà fait.
La source de vérité du suivi reste le tableau et la section « Ordre suggéré » de
[`lots-paralleles.md`](lots-paralleles.md) ; ce qui suit n'en est qu'un résumé.

| Reste à lancer | Objet |
|---|---|
| **L34** | Filtre d'une variable Diagnostic à valeur unique |
| **L38 à L44** | Lots issus de l'audit du 2026-08-18 (L38 prioritaire : `inspection=paused` en production) |
| **L50** | Concepts diagnostiques dans l'export — **différé**, il attend un référentiel gouverné |
| **L57** | Cadrage différé de la reprise/notifications — après pilote L56 |
| **L62**, **L63** | Tri clinique serveur puis commande de tri accessible dans la liste patient |
| **L65** | Preuves intégrées de la liste patient après le périmètre réellement livré |
| **O6**, **O7** | Preuve navigateur puis activation de la saisie hors-ligne *intake-only* |
| **L66** à **L71** | Groupes répétables, après relecture de leur contrat et des collisions de l'éditeur |
| **E0** à **E7** | Évolution additive du formulaire dans une même base — spécifiée, non implémentée |
| **PAP-1** à **PAP-5** | Formulaire papier vierge — spécifié, non implémenté ; **PAP-0 est mesuré** depuis le 2026-09-18 ([baseline](pap-0-baseline-formulaire-papier.md)) |

**État local à ne pas relancer automatiquement** : L51 à L56 et L58 à L60 sont implémentés
localement, non déployés ; consulter leurs fiches avant toute correction. L1 à L33 (dont L26,
clos sans exécution), L35, L36, L37 (écarté du profil Analyse), L45 à L49 et D10 restent aussi
soldés dans leur périmètre historique. Les prompts barrés sont conservés pour mémoire, pas comme
autorisation de rejouer une livraison.

<details>
<summary>Tableau d'origine du 2026-08-10 (conservé pour mémoire)</summary>

| Lot | État |
|---|---|
| L1 | **Livré** le 2026-07-28 (PR #88). Prompt conservé pour mémoire, barré ci-dessous. |
| L2 | **Livré** le 2026-07-28 (PR #89). Prompt conservé pour mémoire. |
| L3 | **Livré** le 2026-07-28 (PR #86). Aucun prompt. |
| L5 | **Livré** le 2026-07-28 (PR #91). Prompt conservé pour mémoire. |
| L6 | **Livré** le 2026-08-09 (PR #122 puis #125). Prompt conservé — c'est celui qui a produit le lot. |
| L7 | **Livré** le 2026-08-01. Prompt conservé pour mémoire. |
| L8 | **Livré** le 2026-08-01 (PR #116). Prompt conservé pour mémoire. |
| L9 | **Livré** le 2026-08-01 (migration, UI, staging et cible technique production). Prompt conservé pour mémoire. |
| L10 | **Livré** le 2026-07-29. Prompt conservé pour mémoire. |

Ce tableau ne couvrait que L1 à L10 et a été dépassé dès le 2026-08-13. Il est conservé pour
l'historique, pas comme état courant.

</details>

## Le déploiement n'est pas automatique

`vercel.json` porte `git.deploymentEnabled: false` — un contrôle de readiness
volontaire. **Fusionner vers `main` ne déploie rien.** Le seul chemin vers
l'application déployée est le workflow manuel « Coordinated release » : d'abord
`staging`, puis `production` en lui fournissant l'identifiant du run staging
réussi **pour le même commit**.

Deux conséquences pour la parallélisation :

1. **Une release déploie tout ce qui est sur `main`**, pas le lot qui la déclenche.
   Plusieurs threads qui lanceraient chacun une release de production se
   marcheraient dessus et déploieraient le travail des autres sans l'avoir
   vérifié.
2. **Un seul acteur doit déclencher la production.** Les prompts demandent donc
   à chaque lot d'aller jusqu'à `main` et de le signaler, puis de demander avant
   de déclencher une release de production si d'autres lots sont en cours.

**Au 2026-08-10 : tous les lots livrés sont en ligne.** La dernière release technique prouvée
porte le SHA `9cd3e04` du 2026-08-09 — staging (run GitHub `31289463078`) puis cible technique
`production` (run `31289908319`), le second consommant la preuve du premier sur le même SHA. Elle
a mis en ligne L1, L2, L3, L5, **L6**, L7, L8, L9 et L10.

> Attention en lisant [`etat-actuel-2026-08-01.md`](etat-actuel-2026-08-01.md) : ce document
> nomme `f0bf2af` comme dernière release prouvée. C'était vrai à sa date, ça ne l'est plus.
>
> Et surtout, **ne pas conclure d'un échec de « Coordinated release » que rien n'est parti.** La
> release du 2026-08-09 a échoué **deux fois** avant de passer (runs `31288508289` et
> `31289034926`, à 01h33 et 01h48), sur l'activation stricte : « Scanner strict injoignable ».
> Le tunnel Cloudflare a été renouvelé et les deux exécutions suivantes ont réussi. Chercher les
> exécutions **réussies** du workflow, pas seulement les rouges :
>
> ```bash
> gh run list --workflow="Coordinated release" --limit 30
> ```

**Le point de fragilité réel n'est pas la publication, c'est le scanner.** Il est exposé par un
tunnel `trycloudflare` **temporaire**, monté à la main pour faire passer cette release. Son nom
de domaine cesse de résoudre alors que le processus vit encore — c'est ce qui a provoqué les deux
échecs ci-dessus. Toute release future butera dessus tant qu'un tunnel nommé ou un petit VPS n'aura
pas remplacé le montage éphémère. Procédure de renouvellement d'urgence dans
[`edge-functions.md`](edge-functions.md).

---

## ~~L1 — Liste d'une base : affichage et bandeau~~ — livré

Livré le 2026-07-28 : `String(v)` remplacé par `displayFieldValue` dans
`BaseHome.tsx` et `EditEncounter.tsx`, bandeau hors-ligne resserré, tests ajoutés
dans `Patients.test.tsx`. **Ne pas relancer ce prompt** — conservé uniquement
comme modèle pour les lots suivants.

```
Tu reprends un correctif sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L1) et docs/idees-post-readiness.md (défauts D5 et D3).

PÉRIMÈTRE — deux corrections dans src/screens/member/BaseHome.tsx :

1. D5. À la ligne 358, la fonction d'affichage des valeurs se termine par
   `return String(v)`. Les variables de type `terminology` sont stockées sous
   forme d'objet {code, label} : elles s'affichent donc « [object Object] »
   dans la liste des patients d'une base. La fonction `displayFieldValue` existe
   déjà dans src/data/types.ts et est employée correctement par la fiche patient
   (PatientDetail) — il s'agit de l'utiliser ici aussi.
   Vérifie au passage src/screens/member/EditEncounter.tsx ligne 45, qui termine
   par le même `String(v)` : même défaut, même correction.

2. D3. Le bandeau « Rendre disponible hors-ligne » (autour de la ligne 216)
   occupe toute la largeur en permanence, pour une action occasionnelle. Réduis
   son emprise sans supprimer la fonctionnalité ni la rendre difficile à trouver.

Ajoute au moins un test web qui échoue avant ta correction : une valeur de
terminologie doit apparaître par son libellé dans la liste des patients.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin —
comportement attendu, cas limites, forme visuelle du bandeau. Ne code rien tant
que tu n'as pas mes réponses. Si une question ne se pose qu'en cours de route,
fais d'abord tout ce qui n'en dépend pas, puis demande.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : `vercel.json` porte
`git.deploymentEnabled: false`. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur `staging`, puis sur `production` en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le correctif est sur main, puis DÉPLOYÉ et vérifié sur
l'application déployée — pas seulement un build vert. Tu ne t'arrêtes pas avant.
Avant de déclencher la release de production, demande-moi si d'autres lots sont
en cours : une release déploie tout ce qui est sur main, pas seulement ton lot.
Si une commande t'est refusée par ton environnement, donne-la-moi telle quelle
plutôt que de chercher un contournement.

Ne touche à aucun fichier hors de ce périmètre. Si tu ajoutes du texte dans
src/i18n/messages.ts, ajoute tes clés à la FIN de chaque section : ce fichier est
modifié par d'autres chantiers en parallèle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~PAP-0 - Mesurer le problème papier~~

> **Mesuré le 2026-09-18** — voir la [fiche de baseline](pap-0-baseline-formulaire-papier.md).
> Le prompt est conservé pour mémoire ; rejouer la mesure se fait par `npm run paper:baseline`,
> pas en refaisant le lot.

```text
Tu reprends le lot PAP-0 du projet MedData (registre-clinique).

Lis d'abord AGENTS.md, docs/spec-formulaire-papier.md, docs/lots-formulaire-papier.md
et la ligne PAP-0 de docs/lots-paralleles.md. Inspecte le statut Git et les diffs
locaux ; préserve toute modification hors de ce lot.

Ce lot est documentaire et préparatoire : ne modifie pas le produit, la base, les
versions de formulaire ni les données cliniques. Choisis trois formulaires fictifs
représentatifs (court, moyen et volumineux), en incluant si elle est disponible la
fixture de grande taille avec au moins 216 variables, 21 sections et plus de 20 règles.

Pour chaque cas, relève la baseline reproductible : nombre de pages, hauteur utilisée,
pages presque vides, titres orphelins, coupures ambiguës, zones d'écriture insuffisantes,
listes trop longues et consignes qui consomment l'espace. Distingue le coût du contenu
de celui de la mise en page. Fixe un seuil de réduction et un seuil de lisibilité à
partir des mesures, jamais à partir d'un gain théorique.

Consigne la fiche de baseline et les fixtures fictives dans la documentation prévue,
avec la méthode, la date, la cible et les limites. Vérifie que PAP-1 à PAP-4 pourront
réutiliser exactement ces cas. Ne committe, ne pousse, ne fusionne et ne déploie rien
sans demande explicite.
```

---

## PAP-1 - Modèle de document et placement

```text
Tu reprends le lot PAP-1 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-formulaire-papier.md, docs/lots-formulaire-papier.md et la
ligne PAP-1 de docs/lots-paralleles.md. Vérifie que PAP-0 est mesuré et inspecte le
code, les diffs locaux, les types et les tests actuels avant d'écrire.

Implémente uniquement un modèle pur et déterministe de lignes, éléments et pages pour
le formulaire vierge. Réutilise après vérification les contrats de
src/data/types.ts, src/domain/validation.ts, src/domain/fieldOptions.ts et le moteur
de structure existant. Applique l'ordre des portées, blocs, sections, sous-sections,
variables directes et zone de secours ; applique la grille de 12 unités, les profils
compact/confortable, les présentations selon le type de variable, les descriptions,
les options, les conditions non résolues et les règles de pagination de la
spécification.

Ne charge ni patient, ni identité, ni rencontre, ni réponse, ni terminologie distante.
Ne crée pas de migration, de RPC ou de persistance dans PAP-1. Ne change aucune clé,
règle, applicabilité, unité, option ou validation clinique.

Ajoute des tests sans navigateur sur les trois fixtures PAP-0, les sections imbriquées,
les variables détachées, les libellés longs, les listes nombreuses, les conditions non
résolues et les champs textuels longs. Vérifie l'ordre, l'unicité des clés et la
déterminisme, pas seulement le nombre de pages. Rapporte les contrôles exécutés et
leurs limites ; ne committe, ne pousse, ne fusionne et ne déploie rien sans demande
explicite.
```

---

## PAP-2 - Prévisualisation et impression navigateur

```text
Tu reprends le lot PAP-2 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-formulaire-papier.md, docs/lots-formulaire-papier.md et la
ligne PAP-2 de docs/lots-paralleles.md. Vérifie que PAP-1 est réellement disponible
et inspecte l'état courant de FormPreview, des routes staff, des styles et des tests.
Ne remplace pas les modifications locales d'un autre chantier.

Expose le modèle PAP-1 sous forme de prévisualisation A4 paginée et d'action
« Imprimer le formulaire ». Affiche le profil, l'orientation et le nombre de pages.
Ajoute les règles CSS d'impression adaptées (`@media print`, `@page`, coupures) et les
paramètres recommandés pour produire un PDF via le navigateur. Vérifie compact,
confortable, portrait, paysage et formulaire long.

Le parcours est vierge et sans écriture : aucune lecture de patient ou de rencontre,
aucun brouillon, aucune opération distante, aucune requête de terminologie et aucun
journal clinique à l'ouverture, au recalcul ou à l'impression. Une valeur locale de
test de condition ne doit jamais être persistée.

Ajoute les tests web utiles puis réalise une vérification dans un navigateur réel sur
une cible locale/jetable, en conservant un PDF de contrôle fictif. Compare le nombre de
pages et l'ordre annoncés avec le PDF réellement produit. Distingue preuve de composant,
preuve navigateur et preuve PDF. Ne committe, ne pousse, ne fusionne et ne déploie rien
sans demande explicite.
```

---

## PAP-3 - Réglages persistants de présentation

```text
Tu reprends le lot PAP-3 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-formulaire-papier.md, docs/lots-formulaire-papier.md et la
ligne PAP-3 de docs/lots-paralleles.md. Vérifie d'abord la décision produit : si les
réglages restent automatiques ou temporaires, ne crée pas de migration et documente
proprement pourquoi PAP-3 reste sans exécution.

Si une persistance est réellement requise, lis les instructions meddata-db-safety et
les consignes Supabase du dépôt avant toute modification. Reprends le contrat
TemplatePrintLayout, vérifie les versions, brouillons, copies, droits et interfaces
existants, puis désigne un seul propriétaire pour migration, RPC/repository et appelants.

La migration doit être additive et compatible. Le serveur doit vérifier base, version,
révision attendue et rôle ; la sauvegarde doit être atomique, idempotente si nécessaire
et rejeter explicitement une révision périmée. Une nouvelle version ne doit pas hériter
silencieusement d'un réglage incompatible. Le contrat ne contient ni identité, ni patient,
ni réponse, ni valeur clinique.

Ajoute les tests RLS/ACL, concurrence, rejeu, conflit et non-divulgation. Sur une cible
locale/jetable, exécute ensuite npm run schema, inspecte le snapshot et exécute
npm run schema:check. Ne lance aucune migration distante. Rapporte séparément code,
tests, snapshot et limites. Ne committe, ne pousse, ne fusionne et ne déploie rien
sans demande explicite.
```

---

## PAP-4 - Éditeur et validation terrain

```text
Tu reprends le lot PAP-4 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-formulaire-papier.md, docs/lots-formulaire-papier.md et la
ligne PAP-4 de docs/lots-paralleles.md. Vérifie PAP-2 et, si les réglages sont sauvés,
PAP-3. Avant toute écriture, contrôle que E4, UX-16, L59, L60 ou L67 ne modifient pas
en même temps TemplateVersionEditor.tsx, SectionsEditor.tsx, FieldForm.tsx ou
FormPreview.tsx ; si une collision existe, ne l'écrase pas et consigne le point de
coordination.

Ajoute uniquement les contrôles de présentation prévus : profil compact/confortable,
orientation, titre, saut de page, largeur, lignes de texte, description et adaptation
au type, aux niveaux autorisés (profil, bloc, section, sous-section, variable). Affiche
l'impact sur le nombre de pages avant sauvegarde. Le modèle PAP-1 et le rendu PAP-2
restent les références ; aucun bouton ne doit modifier une clé, une règle, une
applicabilité ou le sens clinique d'une variable.

Utilise trois fixtures PAP-0, imprime-les en PDF puis sur papier avec les profils retenus.
Fais remplir des exemplaires par des étudiants pilotes avec des données fictives et
relève temps, erreurs de lecture, cases ambiguës, espaces insuffisants, ruptures de
section et pages inutiles. Compare à la baseline et conserve les limites de l'essai.

Exécute les tests web, la vérification navigateur/PDF et la validation papier réellement
faite. Ne conclus pas à la réussite à partir d'une maquette ou d'un compteur fixe. Ne
committe, ne pousse, ne fusionne et ne déploie rien sans demande explicite.
```

---

## PAP-5 - Groupes répétables

```text
Tu reprends le lot PAP-5 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-formulaire-papier.md, docs/lots-formulaire-papier.md et la
ligne PAP-5 de docs/lots-paralleles.md. Vérifie que le contrat L66 à L71 des groupes
répétables est stabilisé et que ses preuves existent. S'il ne l'est pas, ne crée pas
un modèle d'occurrences concurrent : laisse PAP-5 conditionnel et consigne précisément
la dépendance restante.

Une fois le contrat disponible, étends le rendu vierge en représentant le groupe comme
un bloc identifiable. Définis explicitement le gabarit d'occurrence et, si nécessaire,
le nombre demandé par l'utilisateur ; ne déduis jamais des occurrences d'une fiche
patient ou d'une rencontre. Gère zéro, une et plusieurs occurrences, titres répétés,
continuité de page, occurrence coupée selon les règles et espaces de réponse.

Vérifie que la répétition ne crée aucune clé de variable, ne modifie pas le modèle
clinique et ne charge aucune donnée patient. Prouve que les occurrences sont
distinguables sur papier et que le futur rattachement d'une ressaisie ne serait pas
ambigu. Utilise uniquement les contrats répétables existants et rapporte séparément
les tests de layout, le PDF et toute vérification papier. Ne committe, ne pousse, ne
fusionne et ne déploie rien sans demande explicite.
```

---

## E0 — Contrats et classification de l’évolution du formulaire

```text
Tu reprends le lot E0 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-evolution-formulaire.md, docs/lots-evolution-formulaire.md et la ligne
E0 de docs/lots-paralleles.md. Inspecte git status, les diffs, les migrations et les contrats
réels des versions, bases, patients, rencontres, règles, exports et brouillons. Préserve les
travaux locaux, notamment les lots du formulaire papier.

Fixe le contrat partagé avant toute migration : états d’une préparation, empreinte et révision
attendue, classification additive/sémantique, contexte compatible d’une fiche existante,
provenance et distinction exportable entre variable inexistante, variable vide et variable non
applicable. Décris le cas de deux bases utilisant le même jeu de variables : une évolution de A
ne modifie jamais B implicitement. Les associations diagnostiques restent les objets de règle
existants.

Inventorie chaque opération de configuration, patient, rencontre et document qui exige aujourd’hui
un motif. Spécifie la dispense de justification textuelle pour le propriétaire de la base sur
ses opérations autorisées, sans élargir ses droits ; sépare l’accès à l’identité et la suppression
de la base. Spécifie aussi la confirmation de purge par code aléatoire de cinq caractères,
stable pendant le dialogue et renouvelé à sa réouverture.

Mets à jour les documents et contrats de référence avec des exemples et les erreurs structurées.
Ne simule pas le comportement dans l’interface et ne modifie pas encore le schéma. Signale toute
ambiguïté qui bloquerait E1. Vérifie les liens documentaires et consigne les preuves réellement
obtenues. Ne committe, ne pousse, ne fusionne et ne déploie rien sans demande explicite.
```

---

## E1 — Préparations persistantes, permissions et audit

```text
Tu reprends le lot E1 du projet MedData (registre-clinique).

Lis AGENTS.md, le skill meddata-db-safety, docs/spec-evolution-formulaire.md, le lot E0 et la
ligne E1 de docs/lots-paralleles.md. Vérifie que le contrat E0 est stabilisé. Inspecte l’état
Git, les migrations existantes de brouillons/versionnage, les RPC et leurs privilèges ; garde un
seul responsable d’écriture pour migration, RPC, repository et appelants couplés.

Implémente une préparation liée à la base, au propriétaire, à la révision source et à une
empreinte. Elle doit pouvoir être ouverte/reprise, lue, sauvegardée, prévisualisée et abandonnée
sans écrire de donnée clinique. Ajoute les états bornés, l’expiration, les conflits, les clés
d’opération et l’audit selon E0. Vérifie les droits à chaque appel et ne stocke ni identité ni
réponse patient dans la préparation.

Applique la dispense de motif du propriétaire aux opérations de configuration et aux opérations
autorisées sur patients, rencontres et documents recensées par E0. Le serveur vérifie le rôle et
la base ; l’interface ne forge aucun motif. Ne retire pas les contrôles d’accès à l’identité,
les transitions de statut ou la suppression de base. Prépare le contrat de purge qui recevra un
code aléatoire de cinq caractères, sans remplacer discrètement ce code par le nom.

Ajoute les tests DB/RLS/ACL de droits révoqués, comptes voisins, préparation périmée, taille,
double envoi, clé réutilisée avec un autre contenu et absence de données cliniques. Exécute
npm run schema, inspecte le snapshot puis npm run schema:check sur une cible locale/jetable.
Ne lance aucune migration distante et ne committe, ne pousse, ne fusionne et ne déploie rien
sans demande explicite.
```

---

## E2 — Application atomique dans la même base

```text
Tu reprends le lot E2 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-evolution-formulaire.md, docs/lots-evolution-formulaire.md et les lots
E0/E1. Inspecte les primitives existantes de copie de versions, sections, champs, règles et
associations diagnostiques. Un seul propriétaire écrit les migrations/RPC et leurs appelants.

Implémente l’application d’une préparation dans une transaction : recalcul d’impact côté serveur,
reclassification des changements, création de la révision technique, copie autonome des
métadonnées, remappage UX-16 et règles, puis rattachement du formulaire actif à la même base.
Une évolution de A ne doit pas modifier une autre base B qui utilise la source. Les objets
validation_rule restent les mêmes objets métier ; aucune table de règles concurrente.

Gère empreinte, révision attendue, verrou optimiste, clé d’opération et réponse rejouable. Une
erreur, un conflit ou une réponse réseau perdue ne doit ni appliquer une moitié de préparation ni
effacer les choix locaux. L’application ne crée aucun patient, rencontre, brouillon clinique ou
valeur par défaut.

Ajoute les tests transactionnels de concurrence, rejeu, refus sémantique, copie de provenance,
groupes communs, sections imbriquées, associations diagnostiques et droits entre bases. Vérifie
le schéma, les ACL et les privilèges après migration sur une cible locale/jetable. Ne committe,
ne pousse, ne fusionne et ne déploie rien sans demande explicite.
```

---

## E3 — Lecture et écriture compatibles des dossiers existants

```text
Tu reprends le lot E3 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-evolution-formulaire.md, les lots E0 à E2 et la ligne E3 de
docs/lots-paralleles.md. Inspecte les lectures signées, patients.ts, les formulaires patients et
rencontres, les validations serveur et les tests actuels. Préserve toute modification locale et
évite les collisions avec L41, L42, L56, L68 ou un lot d’identité.

Expose dans le contexte d’une fiche : définition historique, ajouts compatibles, applicabilité
du moteur de règles, diagnostic, obligations courantes, valeurs présentes et provenance. Une clé
absente dans une fiche historique apparaît vide et à renseigner après application ; aucune valeur
par défaut n’est inventée. Une écriture de complément conserve toutes les clés historiques et
ajoute seulement les champs autorisés. Le serveur refuse clé inconnue, portée incompatible,
conversion implicite, accès révoqué et contexte périmé.

Conserve les statuts cliniques existants lorsqu’un champ obligatoire est ajouté. Distingue
couverture diagnostique et complétude. Vérifie diagnostic unique, diagnostics multiples, aucun
diagnostic, diagnostic sans bloc et ajout d’une association vers un bloc déjà renseigné.

Ajoute les tests web/serveur de patients et rencontres existants, champs masqués, valeurs
historiques, concurrence et payload ancien. Vérifie le contexte signé réel et l’absence de fuite
d’identité. Ne modifie pas le mode hors-ligne au-delà du contrat existant et ne committe, ne
pousse, ne fusionne et ne déploie rien sans demande explicite.
```

---

## E4 — Éditeur et versionnage technique en arrière-plan

```text
Tu reprends le lot E4 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-evolution-formulaire.md, docs/lots-evolution-formulaire.md, la ligne E4
de docs/lots-paralleles.md et les contrats E1 à E3. Inspecte les diffs locaux avant de toucher
TemplateVersionEditor.tsx, EditorStructure.tsx, SectionsEditor.tsx, RuleForm.tsx,
DiagnosisConfigurationEditor.tsx, FormPreview.tsx ou les traductions. Coordonne les collisions
UX-16, L59, L60, L67 et PAP-4 ; un seul auteur modifie une interface couplée.

Expose « Modifier le formulaire », reprise, impact, application et abandon. Les espaces Structure
du formulaire, Sections, Règles, Collecte diagnostique et Aperçu restent accessibles avec la
recherche globale, Toutes les variables, la provenance et la navigation section/variable/règle.
Le numéro technique devient secondaire. L’aperçu réutilise le moteur réel et n’écrit rien.

Supprime toute justification textuelle obligatoire pour le propriétaire dans les opérations de
configuration et l’application autorisées. Garde les confirmations d’impact, les droits, les
protections de saisie, les conflits et les règles de purge. Dans le dialogue de suppression
définitive, affiche le nom mais demande le code aléatoire de cinq caractères prévu par E0/E1.

Ajoute les tests web des états local/enregistré/conflit, navigation, Escape, fermeture, droits,
inputs conservés, code erroné/correct, casse, renouvellement, double clic et aperçu non écrivant.
Vérifie bureau et mobile dans l’application réelle. Ne remplace pas une dépendance absente par
une maquette et ne committe, ne pousse, ne fusionne et ne déploie rien sans demande explicite.
```

---

## E5 — Complétion des patients et rencontres

```text
Tu reprends le lot E5 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-evolution-formulaire.md, les lots E0 à E4 et la ligne E5 de
docs/lots-paralleles.md. Inspecte les formulaires réels, SectionedFields.tsx, EditPatient.tsx,
PatientDetail.tsx, les écrans de rencontre, brouillons et validations. Ne remplace pas les
modifications locales d’un autre lot ouvrant ces fiches.

Après une évolution appliquée, rends les variables ajoutées visibles dans les patients et
rencontres existants, vides au départ et marquées « À renseigner ». Respecte portée, applicabilité,
diagnostics et sections ; chaque sous-section reste un bloc de parcours séparé. Une variable
obligatoire ajoutée affiche le compteur attendu sans décurater silencieusement une fiche déjà
curatée. Une correction indépendante peut être enregistrée sans forcer la complétion totale.

Conserve toutes les valeurs et provenance historiques à l’enregistrement. Les associations
diagnostiques rendent un bloc éligible sans créer de réponse. Les brouillons, reprises, conflits
et réponses réseau perdues conservent les inputs. Aucun droit hors-ligne nouveau n’est introduit.

Ajoute les tests patients/rencontres avec champ facultatif et obligatoire, plusieurs diagnostics,
diagnostic sans bloc, absence de diagnostic, fiche curatée et contexte périmé. Vérifie la saisie
réelle dans un navigateur si le lot modifie l’interface. Ne committe, ne pousse, ne fusionne et
ne déploie rien sans demande explicite.
```

---

## E6 — Exports, provenance et historique

```text
Tu reprends le lot E6 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-evolution-formulaire.md, les lots E0 à E3 et la ligne E6 de
docs/lots-paralleles.md. Inspecte exportContract.ts, les Edge Functions d’export, dictionnaires,
profils analysis/complete, provenance et écrans d’historique. Préserve les contrats d’identité et
les modifications locales de L45 à L50.

Rends chaque valeur compréhensible après plusieurs évolutions : révision de définition, auteur,
date, application et complétion selon les droits. Distingue dans les exports et le dictionnaire
une variable qui n’existait pas encore, une variable disponible mais vide et une variable non
applicable. Les variables retirées et anciennes options restent lisibles dans l’historique sans
réapparaître implicitement dans la saisie.

Conserve les profils d’export et le cloisonnement identité/analyse/documents. L’historique ne
contient pas de pointeur vivant vers une copie qui pourrait changer. Les opérations du propriétaire
sans motif restent auditées par auteur, date, base, opération et changements ; ne fabrique aucun
motif textuel.

Ajoute les tests d’export avant/après complétion, options retirées, champs masqués, formules,
patient/rencontre, droits et non-divulgation entre bases. Inspecte le fichier produit et les
métadonnées, pas seulement le composant. Ne committe, ne pousse, ne fusionne et ne déploie rien
sans demande explicite.
```

---

## E7 — Validation intégrée et dossier de preuves

```text
Tu reprends le lot E7 du projet MedData (registre-clinique).

Lis AGENTS.md, docs/spec-evolution-formulaire.md, docs/lots-evolution-formulaire.md et la ligne
E7 de docs/lots-paralleles.md. Vérifie que E0 à E6 sont réellement livrés et que chaque contrat
est aligné avec le code, les migrations et les appelants. Préserve les lots papier et toute
modification locale hors de cette validation.

Prépare une fixture entièrement fictive : au moins 216 variables, 21 sections, 26 règles,
rubriques communes, sous-sections, patients/rencontres existants, dossiers curatés, diagnostics
uniques/multiples/sans bloc et cas mixte. Ajoute une variable facultative, une obligatoire et une
association diagnostique ; applique, puis complète une ancienne fiche et vérifie l’export.

Exécute les tests DB/RLS, web et intégration de E1 à E6, le typecheck, le lint et le build avec
VITE_USE_SIGNED_READ=true. Si une migration existe, exécute npm run schema, inspecte le snapshot
et npm run schema:check sur une cible locale/jetable. Vérifie dans un navigateur réel l’éditeur,
l’impact, l’application, la fiche existante, la complétion, l’historique, l’aperçu sans écriture
et la purge par code de cinq caractères.

Consigne pour les 16 critères d’acceptation le résultat, la commande, le SHA, l’environnement,
les captures et les limites. Distingue code présent, test local, navigateur réel et validation
distante. Aucun compteur fixe, maquette ou PR ne remplace une preuve. Ne committe, ne pousse,
ne fusionne et ne déploie rien sans demande explicite.
```

---

## L61 — Stabiliser et prouver le socle actuel de la liste patient

\`\`\`text
Tu prends le lot L61 uniquement, dans le dépôt MedData. Lis d'abord
docs/l61-liste-patients-recherche-tri-identite.md puis sa fiche dans docs/lots-paralleles.md.
Préserve toutes les modifications locales étrangères au lot ; ne réinitialise, ne déplace et ne
reformate pas le travail des autres personnes.

OBJECTIF.
Établir si le socle déjà présent fonctionne réellement : préférence de colonnes par utilisateur et
par base, purge des clés devenues invalides, recherche par code avant pagination, tris techniques
created_at/patient_code, retour page 1 après recherche/tri et changement de base. Le code actuel
ne doit pas être réécrit sous une seconde architecture.

POINT DE DÉPART À VÉRIFIER, PAS À SUPPOSER.
BaseHome.tsx semble déjà utiliser la clé locale meddata:columns:<user>:<base>, et patients.ts
semble déjà effectuer filtre, ordre et range côté serveur. Patients.test.tsx contient des scénarios
pour cette surface. Inspecte les contrats et les tests avant toute modification. Une exécution du
2026-09-11 a rapporté 18 assertions réussies mais une terminaison Vitest -1073741819 : elle ne
suffit pas à qualifier le lot de validé.

PÉRIMÈTRE STRICT.
- Tu peux corriger un défaut démontré dans ce socle et ajouter le test ciblé correspondant.
- Tu n'ajoutes PAS de tri par variable clinique, de champ de nom, de recherche nominative, de
  migration, de RPC d'identité ni de persistance serveur des préférences : ce sont L62 à L64.
- Tu ne rouvres pas CommandPalette, l'offline, l'export ou les données d'identité.
- N'utilise pas npm.ps1 sous Windows : emploie npm.cmd. Ne lance aucun test contre un cloud ou
  des données réelles.

PREUVES ATTENDUES.
1. Tests web ciblés avec code de sortie sain ; explicite si le runner ou l'environnement échoue.
2. Vérification navigateur local, si disponible, de recharge, changement de compte/base,
   recherche d'un code hors première page et ordre ascendant/descendant.
3. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié sur la cible.

Ne committe, ne pousse, ne fusionne, ne déploie et n'applique aucune migration distante. Consigne
uniquement les preuves réellement obtenues dans la documentation de suivi si le lot est terminé.
\`\`\`

## L62 — Contrat serveur de tri par variable analytique

\`\`\`text
Tu prends L62 uniquement. Lis docs/l61-liste-patients-recherche-tri-identite.md, le guide
meddata-db-safety, les migrations et contrats patients actuels avant d'écrire. L61 doit avoir
stabilisé le socle ; s'il échoue, rapporte le blocage sans contourner son contrat.

OBJECTIF.
Permettre de trier la liste d'une base par une variable analytique patient autorisée, avant
pagination, sans créer une voie d'accès à l'identité. Conserve les tris created_at et patient_code.
Un seul responsable possède migration/RPC éventuelle, repository et tests couplés.

CONTRAT À ARRÊTER AVANT L'UI.
- Le serveur résout la clé contre la base et sa version de gabarit active ; le navigateur ne fournit
  jamais un fragment SQL ou une clé libre interpolée.
- Dresse la table des types réellement supportés et leur ordre scalaire. Les valeurs absentes vont
  après les valeurs présentes dans les deux sens ; les égalités ont un départage stable par id.
  Refuse explicitement un type complexe sans sémantique définie plutôt que le convertir en texte.
- Filtre, ordre, total et range sont appliqués dans cet ordre. Une clé supprimée, d'une autre base
  ou interdite n'affiche ni donnée ni détail interne.
- Mesure une fixture représentative. Ne crée pas un index JSONB générique par réflexe ; justifie
  tout index par la requête et son coût d'écriture.

SÉCURITÉ ET MIGRATION.
Préserve RLS et la pseudonymisation. Préfère SECURITY INVOKER si le contrat le permet. Si une
SECURITY DEFINER est indispensable, justifie-la ; impose auth.uid, search_path sûr, validation de
tous les paramètres, droits EXECUTE minimaux et tests ACL. Crée une migration horodatée additive,
ne modifie jamais une migration existante. Après migration, exécute npm.cmd run schema, inspecte
le snapshot, puis npm.cmd run schema:check.

TESTS MINIMAUX.
Ajoute des preuves DB pour autorisé/refusé, inter-base, clé forgée, valeurs absentes, égalités,
pagination consécutive et compatibilité des tris techniques. Ajoute le test repository/web requis
sans implémenter l'interface L63. Rapporte séparément les tests passés, les limites de performance
mesurées et l'absence de preuve cloud.

Ne committe, ne pousse, ne fusionne, ne déploie et n'applique pas de migration distante.
\`\`\`

## L63 — Sélecteur accessible de variable et deux sens de tri

\`\`\`text
Tu prends L63 uniquement, après L62. Lis le contrat L62 effectivement livré : ne recode pas une
sémantique de tri dans le navigateur et ne suppose pas qu'une variable est triable parce qu'elle
est visible dans le tableau.

OBJECTIF.
Dans BaseHome, proposer les variables analytiques réellement déclarées supportées par L62, puis
deux actions explicites pour l'ordre croissant et décroissant. La personne comprend quelle
variable est active et quel sens est appliqué, au clavier, au lecteur d'écran, en français/anglais
et sur petit écran.

RÈGLES.
- Tout changement de variable, sens ou recherche ramène à la première page ; une réponse tardive
  d'un contexte précédent ne remplace jamais les résultats actuels.
- Le contrôle appelle le contrat repository de L62 ; aucun tri local de la page chargée, aucun
  fallback silencieux vers un ordre différent.
- Garde les tris techniques existants tant que le produit les propose. Les types refusés par L62
  sont absents ou explicitement indisponibles avec une explication accessible.
- Ne persiste pas le tri sans décision distincte. Ne touche ni au nom complet, ni à la recherche
  nominative, ni aux migrations/RLS : L64 les possède.

TESTS ET SORTIE.
Ajoute des tests de sélection, sens, remise à la page 1, pagination, état actif et erreur serveur,
avec au moins une largeur mobile. Vérifie que la préférence de colonnes reste indépendante du tri.
Rapporte le résultat de chaque commande et ne qualifie pas le lot de validé si le processus de test
termine anormalement.

Préserve le worktree ; ne committe, ne pousse, ne fusionne et ne déploie rien.
\`\`\`

## L64 — Nom complet sélectionnable et recherche nominative auditée

\`\`\`text
Tu prends L64 uniquement, après L63. C'est un lot d'identité : lis intégralement le guide
meddata-db-safety, ses références authorization/migrations/testing, les fonctions actuelles
can_view_identity, get_patient_identity, find_identity_matches, l'allowlist SECURITY DEFINER et
les tests ACL avant d'écrire. Le contrôle d'interface ne constitue jamais une autorisation.

OBJECTIF PRODUIT BORNE.
Un médecin disposant de can_view_identity sur la base peut, en ligne, sélectionner « Nom complet »
dans la liste et rechercher par nom dans cette même base. Les personnes sans cette permission
continuent éventuellement leur recherche par code, mais ne voient aucun nom ni indice d'identité.
La palette globale, l'offline, les exports, les documents bruts, la date de naissance et toute
nouvelle synchronisation de préférences restent hors périmètre.

CONTRAT SERVEUR OBLIGATOIRE.
- patient_identity ne doit jamais être sélectionnée directement par le client, ni en N appels
  get_patient_identity pour une page de liste.
- La nouvelle opération contrôlée vérifie authentification, rôle medecin, appartenance à la base et
  can_view_identity AVANT chaque résultat. Elle limite strictement colonnes et base demandées.
- Le terme nominatif et les valeurs révélées ne vont ni dans URL, telemetry, messages d'erreur,
  cache, localStorage, export ni métadonnées d'audit. L'audit constate l'accès nécessaire sans
  enregistrer le nom recherché.
- Toute SECURITY DEFINER est additive, avec search_path sûr, paramètres validés, EXECUTE minimal,
  révocation PUBLIC adaptée, allowlist et tests. Ne relâche aucune policy RLS pour « faire marcher »
  l'écran.
- À la révocation ou au rechargement sans droit, le client masque les valeurs mémorisées et purge
  la clé de préférence de colonne devenue interdite.

PREUVES OBLIGATOIRES.
1. Tests DB/RLS/ACL : médecin autorisé, médecin sans permission, curateur, saisisseur,
   administrateur, autre base, accès direct patient_identity, identifiant forgé et révocation.
2. Tests web : colonne absente sans droit, recherche code inchangée, nom affiché/recherché seulement
   avec droit, valeurs supprimées après perte de droit.
3. Après migration : npm.cmd run schema, inspection du snapshot, npm.cmd run schema:check.
4. Parcours navigateur local avec données fictives ; le résultat reste distinct de toute preuve
   staging/production.

Actualise la règle métier RG-9 et l'état de la documentation seulement avec des faits prouvés.
Ne committe, ne pousse, ne fusionne, ne déploie et n'applique pas de migration distante.
\`\`\`

## L65 — Preuves intégrées, performance et clôture documentaire

\`\`\`text
Tu prends L65 après L61, L62, L63 et L64. Tu es un valideur : n'élargis aucune fonctionnalité et
ne remplaces pas les preuves manquantes par une hypothèse. Lis le contrat complet
docs/l61-liste-patients-recherche-tri-identite.md et les diff des quatre lots avant de tester.

OBJECTIF.
Produire une décision de validation exploitable de la liste patient : persistance de colonnes,
recherche code, tri par variable, nom/recherche nominative et non-divulgation. Distingue toujours
spécifié, implémenté, validé localement, validé navigateur et validé sur cible.

MATRICE MINIMALE.
- recharge, changement de compte/base et clé de colonne périmée ;
- recherche d'un code au-delà de la première page ;
- ordre ascendant/descendant, valeurs absentes, égalités et continuité entre pages ;
- variable interdite, supprimée ou appartenant à une autre base ;
- médecin avec/sans can_view_identity, curateur, saisisseur et administrateur ;
- accès direct refusé à patient_identity, révocation après affichage, audit sans terme nominatif ;
- URL, localStorage, snapshot offline et export exempts de nom/date de naissance/terme recherché ;
- mesure reproductible du tri/recherche sur données fictives représentatives.

Si L62 ou L64 a créé une migration, vérifie la présence du snapshot et le succès de schema:check ;
ne le régénère pas dans une revue pure. Un test mocké ne remplace pas un test RLS/ACL avec des rôles
réels. Une CI verte, un build ou du code présent ne prouve pas un parcours navigateur ni un cloud.

CONCLUSION.
Fournis un tableau de preuves avec commande, portée, résultat et limite. Classe chaque défaut comme
confirmé ou risque non vérifié, puis mets à jour docs/suivi-execution-feuille-route.md seulement si
le résultat est factuel. N'effectue aucune correction de produit, aucun commit, push, fusion,
déploiement ou action cloud sans autorisation explicite.
\`\`\`

---

## L66 — Groupes répétables : socle serveur

\`\`\`text
Tu prends le lot L66 uniquement, dans le dépôt MedData. Lis d'abord
docs/spec-groupes-repetables.md — en particulier ses §4, §5 et §6 — puis sa fiche dans
docs/lots-paralleles.md. Préserve toutes les modifications locales étrangères au lot ; ne
réinitialise, ne déplace et ne reformate pas le travail des autres personnes.

OBJECTIF.
Rendre le serveur capable de dire, pour une ligne de rencontre, à quel groupe de variables elle
appartient — et d'en tirer les bonnes conséquences sur le caractère requis et sur la complétude.
Une migration horodatée, additive, qui ne réécrit aucune donnée clinique :
- template_section.is_repeatable + contrainte « bloc racine uniquement » ;
- encounter.group_section_key, nullable ;
- encounter_date rendue nullable, sous la contrainte encounter_date is not null or
  group_section_key is not null ;
- index encounter (patient_id, group_section_key) ;
- copy_template_fields : is_repeatable ajouté à la liste de colonnes de sections.

LA RÈGLE À IMPLÉMENTER EST AU §5 DE LA SPÉCIFICATION, ET ELLE A DEUX BRANCHES.
Quand group_section_key est renseigné, seules les variables du bloc s'appliquent. Quand il est
nul, les variables de TOUS les blocs répétables sont exclues, puis le filtre encounter_types
s'applique comme aujourd'hui. La seconde branche est celle qu'on oublie : sans elle, une variable
de groupe dont encounter_types est nul serait réclamée sur une vraie consultation.

QUATRE FONCTIONS, PAS DEUX.
missing_required_fields et base_completeness_stats portent la règle. Mais deux appelants
indirects la relaient, et les manquer ne casse rien visiblement — ça rend un verdict faux :
assert_required_complete (appelée par create_encounter et update_encounter au passage en
complete) et export_incomplete_records (sans quoi toute occurrence de groupe serait comptée
incomplète). Les quatre sont dans 20260819103000_export_completeness_filter.sql et
20260820120000_template_field_formula.sql.

PÉRIMÈTRE STRICT.
- create_encounter gagne p_group_section_key text default null, en dernière position.
  update_encounter ne change pas de signature : le groupe d'une ligne ne se modifie jamais.
- Les gardes du §6.4 sont posées CÔTÉ BASE, une par une, avec les messages indiqués. Aucun
  message ne nomme une valeur clinique.
- Tu n'ouvres aucun écran, aucun composant, aucun fichier d'export et aucun fichier hors-ligne :
  ce sont L67 à L71.
- Tu ne touches à aucune migration déjà appliquée.
- N'utilise pas npm.ps1 sous Windows : emploie npm.cmd. Ne lance aucun test contre un cloud ou
  des données réelles.

PREUVES ATTENDUES.
1. Tests SQL des points 1 à 12 du §14.1, le test 4 bis (appelants indirects) compris.
2. La non-régression est la preuve principale : sur une version SANS aucun bloc répétable,
   missing_required_fields et base_completeness_stats rendent exactement les mêmes résultats
   qu'avant la migration. À démontrer, pas à affirmer.
3. npm run schema, inspection du snapshot, puis npm run schema:check.
4. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié sur la cible.

Ne committe, ne pousse, ne fusionne, ne déploie et n'applique aucune migration distante. Consigne
uniquement les preuves réellement obtenues dans la documentation de suivi si le lot est terminé.
\`\`\`

---

## L67 — Groupes répétables : déclarer un bloc répétable dans l'éditeur

\`\`\`text
Tu prends le lot L67 uniquement, dans le dépôt MedData. L66 doit être fusionné avant de
commencer. Lis d'abord docs/spec-groupes-repetables.md §7, puis sa fiche dans
docs/lots-paralleles.md. Préserve toutes les modifications locales étrangères au lot ; ne
réinitialise, ne déplace et ne reformate pas le travail des autres personnes.

COLLISION À VÉRIFIER AVANT DE COMMENCER.
Ce lot touche SectionsEditor.tsx, FormPreview.tsx, FieldForm.tsx et EditorStructure.tsx — les
mêmes fichiers que les correctifs UX en cours. Si cette branche n'est pas fusionnée, ne commence
pas : signale-le et arrête-toi.

OBJECTIF.
Un bloc racine reçoit une case « Groupe répétable ». Le libellé secondaire énonce la règle de
décision du §3.3 en une phrase : à cocher quand l'analyse comptera les occurrences elles-mêmes,
et non les patients.

CE QUI DOIT ÊTRE VISIBLE AU MOMENT DE COCHER, AVANT CONFIRMATION.
1. Les variables du bloc passeront en portée rencontre — l'éditeur les liste, et refuse si l'une
   d'elles porte déjà des données.
2. La base doit être longitudinal ou event_registry. Si elle est transversale, la case est
   désactivée et l'écran explique que ce choix est verrouillé depuis la première fiche. Ne
   présente jamais ce verrou comme un défaut à contourner.
3. Le réglage « types de rencontre concernés » disparaît pour ces variables : ce n'est plus lui
   qui filtre.

PÉRIMÈTRE STRICT.
- Le sommaire (EditorStructure) distingue un bloc répétable d'un bloc ordinaire : les deux ne se
  saisissent pas de la même façon.
- FormPreview rend le bloc sous sa forme de saisie — en-tête de tableau et une ligne d'exemple
  vide, bouton d'ajout inactif. L'aperçu ne crée rien.
- Tu n'ouvres pas la fiche patient ni la saisie : c'est L68.
- N'utilise pas npm.ps1 sous Windows : emploie npm.cmd.

PREUVES ATTENDUES.
1. Tests web ciblés, dont le test 20 du §14.2 : cocher sur un bloc contenant une variable déjà
   utilisée est refusé avec explication.
2. Vérification navigateur locale de l'aperçu et du sommaire, si disponible.
3. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié.

Ne committe, ne pousse, ne fusionne, ne déploie et n'applique aucune migration distante.
\`\`\`

---

## L68 — Groupes répétables : le groupe en tableau dans une fiche existante

\`\`\`text
Tu prends le lot L68 uniquement, dans le dépôt MedData. L67 doit être fusionné avant de
commencer. Lis d'abord docs/spec-groupes-repetables.md §8, puis sa fiche dans
docs/lots-paralleles.md. Préserve toutes les modifications locales étrangères au lot.

OBJECTIF.
Rendre un bloc répétable À SA PLACE DANS LE FORMULAIRE — pas sur un écran séparé — sous forme
d'un tableau d'occurrences : une colonne par variable du bloc, une ligne par occurrence, un
bouton d'ajout, et le compte affiché dans l'en-tête y compris à zéro. SectionedFields détecte
is_repeatable et délègue à un nouveau composant RepeatableGroup.

C'EST LE JALON UTILISABLE DU CHANTIER : à la fin de ce lot, un pilote saisit des groupes
répétables sur une fiche existante.

TROIS RÈGLES DE FORME.
1. Au-delà de six colonnes, ou sous 768 px, bascule en carte par occurrence. Le tableau ne
   provoque jamais de défilement horizontal du document ; s'il défile, c'est dans son propre
   conteneur.
2. Groupe vide : une ligne d'invite et le bouton d'ajout. Jamais un tableau d'en-têtes nu.
3. Les valeurs sont rendues par displayFieldValue, comme partout ailleurs hors saisie.

UNE OCCURRENCE EST UNE ÉCRITURE ATOMIQUE.
Ajout par create_encounter avec le groupe ; modification par update_encounter en transmettant
p_expected_updated_at ; suppression par le dialogue de motif existant et soft_delete_encounter.
Il n'y a PAS d'enregistrement global du tableau, donc aucune écriture partielle possible sur
plusieurs lignes. Chaque ligne porte son propre verrou : un conflit sur une ligne n'en bloque
aucune autre, et les saisies locales sont préservées.

PÉRIMÈTRE STRICT.
- Le formulaire d'occurrence réutilise le moteur de champs existant, avec ses règles internes,
  ses valeurs par défaut et ses codes de donnée manquante. Tu n'en écris pas un second.
- Tu ne touches pas à NewPatient : la création de patient avec occurrences tamponnées est L69.
  Tant que L69 n'est pas livré, le groupe n'est disponible qu'après enregistrement de la fiche,
  et l'écran le dit.
- Tant que L71 n'est pas livré, un bloc répétable est inutilisable hors ligne : l'écran le dit
  au lieu de laisser saisir des lignes irrécupérables.
- États du §8.4, tous : chargement, vide, conflit, borne atteinte, lecture seule.
- Accessibilité du §8.6 : vrai table avec en-têtes associés, nom accessible incluant le rang
  (« modifier la lésion 2 »), compte annoncé à l'ajout et au retrait. Clés i18n fr ET en.

PREUVES ATTENDUES.
1. Tests web des points 13, 14, 17, 18 et 19 du §14.2.
2. Vérification navigateur locale : ajout, modification, suppression, groupe vide, bascule en
   cartes sous 768 px.
3. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié.

Ne committe, ne pousse, ne fusionne, ne déploie et n'applique aucune migration distante.
\`\`\`

---

## L69 — Groupes répétables : création de patient et rejeu ordonné

\`\`\`text
Tu prends le lot L69 uniquement, dans le dépôt MedData. L68 doit être fusionné avant de
commencer. Lis d'abord docs/spec-groupes-repetables.md §8.3, puis sa fiche dans
docs/lots-paralleles.md. Préserve toutes les modifications locales étrangères au lot.

COLLISION À VÉRIFIER AVANT DE COMMENCER.
Ce lot touche NewPatient.tsx. L41 et L42 touchent le même useCallback. Ne jamais les lancer
ensemble : si l'un des deux est ouvert, signale-le et arrête-toi.

OBJECTIF.
Une rencontre exige un patient existant. Aujourd'hui, cela couperait la saisie en deux temps —
inacceptable pour une collecte rétrospective menée en une séance. Les occurrences saisies dans
NewPatient sont donc conservées en mémoire, marquées « non enregistrée », puis écrites après
create_patient par un create_encounter par ligne, DANS L'ORDRE DE SAISIE.

LE MOTIF EXISTE DÉJÀ : c'est celui du mode hors-ligne (replay_patient_create puis
replay_encounter_create, rejeu ordonné). Reprends-le, ne l'invente pas une seconde fois.

LE COMPORTEMENT EN CAS D'ÉCHEC EST LE CŒUR DU LOT.
Si une ligne échoue, la fiche et les lignes déjà écrites existent bel et bien. L'écran affiche
alors PRÉCISÉMENT quelles lignes ne sont pas enregistrées, avec leur message, et propose une
reprise ligne par ligne. Aucune ligne n'est perdue, aucune n'est écrite deux fois, et l'état
affiché est l'état réel — jamais un « enregistré » optimiste. Quitter l'écran avec des lignes
non enregistrées demande confirmation.

PÉRIMÈTRE STRICT.
- Tu n'ajoutes PAS de RPC transactionnelle enregistrant la fiche et ses occurrences en un seul
  verdict : c'est hors périmètre (§12), et le rejeu ordonné suffit.
- Tu ne modifies ni le rendu du groupe ni les RPC serveur.
- N'utilise pas npm.ps1 sous Windows : emploie npm.cmd.

PREUVES ATTENDUES.
1. Tests web des points 15 et 16 du §14.2 — dont le scénario d'échec sur la deuxième ligne :
   la fiche et la première existent, les deux autres sont marquées non enregistrées, et la
   reprise les écrit sans doublon.
2. Vérification navigateur locale du parcours complet de création avec trois occurrences.
3. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié.

Ne committe, ne pousse, ne fusionne, ne déploie et n'applique aucune migration distante.
\`\`\`

---

## L70 — Groupes répétables : export

\`\`\`text
Tu prends le lot L70 uniquement, dans le dépôt MedData. L66 doit être fusionné ; L67 à L69 ne
sont pas des prérequis. Lis d'abord docs/spec-groupes-repetables.md §9, puis sa fiche dans
docs/lots-paralleles.md. Préserve toutes les modifications locales étrangères au lot.

COLLISION À VÉRIFIER AVANT DE COMMENCER.
Ce lot écrit dans exportContract.ts, partagé avec L50 (différé) et L53. Ne jamais les lancer
ensemble.

OBJECTIF.
1. group_section_key rejoint ENCOUNTER_META. C'est ce qui rend les lignes séparables en analyse,
   et c'est le discriminant JUSTE — là où encounter_type aurait dit « autre » pour tout le monde.
2. Forme une ligne par occurrence : inchangée, elle donne déjà le format long attendu.
3. Forme une ligne par patient : l'agrégation first/last n'a AUCUN sens sur un groupe — elle
   choisirait une lésion au hasard. Les occurrences de groupe en sont donc exclues, et remplacées
   par une colonne de comptage par bloc répétable, nb__<bloc>, y compris à zéro. Le dictionnaire
   d'export l'énonce explicitement.
4. La projection de colonnes par bloc existante se combine sans modification.

PÉRIMÈTRE STRICT.
- Une occurrence non datée sort avec encounter_date, age_value et age_unit VIDES. Jamais
  1970-01-01, jamais une date inventée.
- Aucune fuite d'identité : assertNoIdentity reste la garde, et tu la vérifies sur les nouvelles
  colonnes.
- Tu ne modifies ni la saisie ni l'éditeur.

PREUVES ATTENDUES.
1. Tests des points 21 à 24 du §14.3.
2. Contrat partagé : le comportement doit être identique côté navigateur et côté Edge Function.
3. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié.

Ne committe, ne pousse, ne fusionne, ne déploie et n'applique aucune migration distante.
\`\`\`

---

## L71 — Groupes répétables : hors-ligne

\`\`\`text
Tu prends le lot L71 uniquement, dans le dépôt MedData. L66 doit être fusionné. Lis d'abord
docs/spec-groupes-repetables.md §10 et docs/securite-mode-hors-ligne.md, puis sa fiche dans
docs/lots-paralleles.md. Préserve toutes les modifications locales étrangères au lot.

OBJECTIF.
1. L'instantané transporte is_repeatable par section et group_section_key par rencontre.
2. replay_encounter_create gagne le paramètre de groupe, avec l'empreinte recalculée CÔTÉ
   SERVEUR comme aujourd'hui — jamais fournie par le client.
3. L'ordre de rejeu existant, patient puis rencontres, couvre déjà le cas : ne le refais pas.
4. La fusion de conflits traite chaque occurrence comme une rencontre ; le motif est inchangé.

PÉRIMÈTRE STRICT.
- Le mode hors-ligne reste protégé par ses variables d'environnement. Ce lot ne l'active pas et
  ne modifie aucune garde d'activation : c'est O7.
- Tant que ce lot n'est pas livré, L68 désactive le groupe hors ligne et l'explique. À la fin de
  ce lot, retire cette restriction — et seulement elle.
- Rien de ce qui est stocké localement ne doit élargir ce que docs/securite-mode-hors-ligne.md
  autorise.

PREUVES ATTENDUES.
1. Tests de rejeu : trois occurrences créées hors ligne sont rejouées dans l'ordre, sans
   doublon, et un rejeu répété reste idempotent.
2. Conflit sur une occurrence : les saisies locales sont préservées, aucune écriture partielle.
3. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié.

Ne committe, ne pousse, ne fusionne, ne déploie et n'applique aucune migration distante.
\`\`\`

---

## L72a — Groupe répétable en sous-section : socle serveur

```text
Tu prends le lot L72a uniquement, dans le dépôt MedData. L66 à L71 doivent être fusionnés. Lis
d’abord docs/l72-groupe-repetable-sous-section.md en entier — son §2.2 est la raison d’être du
lot — puis sa fiche dans docs/lots-paralleles.md. Préserve toutes les modifications locales
étrangères au lot.

OBJECTIF.
Rendre un bloc répétable déclarable en SOUS-SECTION d’un bloc racine, pour qu’il hérite du rang
et de la visibilité de ce bloc. Une migration horodatée, additive, qui ne réécrit aucune donnée
clinique.

CE LOT N’EST PAS « RETIRER UNE CONTRAINTE ».
Les quatre gardes du §2.1 se lèvent en quelques lignes. Le lot, ce sont les TROIS RUPTURES du
§2.2, dont aucune ne lève d’erreur : elles rendent un verdict ou un fichier faux, en silence. Si
tu ne traites que les gardes, tu livres un produit qui ment.
1. template_section_field_keys ne résout que les racines (son CTE root porte « and
   parent_section_id is null »). Or c’est l’unique implémentation du §5 de
   spec-groupes-repetables.md. La voie recommandée est de lever ce filtre : une racine continue
   de rendre racine + enfants, une sous-section rend ses propres variables, et un groupe n’a pas
   d’enfants par construction. Aucun appelant ne passe aujourd’hui une clé de sous-section : à
   ÉTABLIR PAR TEST, pas par lecture.
2. Le contrôle de portée d’une règle de bloc parcourt le sous-arbre de la racine. Dès qu’un
   groupe devient enfant, l’ensemble mélange portée patient et portée rencontre, et la règle du
   bloc de diagnostic devient INCRÉABLE — la fonctionnalité casserait le montage qu’elle sert.
   Exclure les descendants répétables de ce contrôle, et le justifier en commentaire.
3. create_encounter et create_encounter_idempotent exigent un bloc RACINE : la garde devient
   « bloc répétable de cette version », à quelque profondeur.

CE QUI N’EST PAS À CHANGER, ET QU’IL FAUT VÉRIFIER PLUTÔT QUE MODIFIER.
Le code du §5 itère déjà « where s.is_repeatable » sans filtre racine : une fois la rupture 1
corrigée, ses deux branches marchent à toute profondeur. Idem hors-ligne :
repeatableRootByFieldKey remonte déjà la hiérarchie. Si tu te retrouves à modifier
src/data/offline.ts, arrête-toi et signale-le : c’est le signe que le diagnostic du cadrage est
faux quelque part.

GARDES QUI RESTENT.
Pas de groupe répétable sous un groupe répétable. Pas de sous-section DANS un groupe. Un groupe
n’est jamais la cible d’une règle — il hérite. Aucun message ne nomme une valeur clinique.

PÉRIMÈTRE STRICT.
- Tu n’ouvres ni écran, ni composant, ni fichier d’export : ce sont L72b, L72c et L72d.
- Tu ne traites pas le retrait du diagnostic : c’est L72e, et sa décision n’est pas prise.
- Tu ne touches à aucune migration déjà appliquée.
- N’utilise pas npm.ps1 sous Windows : emploie npm.cmd. Aucun test contre un cloud ou des
  données réelles.

PREUVES ATTENDUES.
1. Les tests §9.1 du cadrage, en commençant par le test 1 : sur une version dont le groupe est
   RACINE, les quatre fonctions de complétude rendent exactement les mêmes résultats qu’avant.
   C’est la preuve principale — la rupture 1 ne se voit pas autrement.
2. Le test 5 : la règle d’affichage du bloc racine reste créable alors qu’il porte un groupe
   enfant.
3. npm run schema, inspection du snapshot, puis npm run schema:check.
4. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié sur la cible.

Ne committe, ne pousse, ne fusionne, ne déploie et n’applique aucune migration distante.
```

### Décisions préalables à L72b–L72e — tranchées le 2026-09-23

Les prompts ci-dessous en dépendent. Ils ne les rediscutent pas ; un exécutant qui en trouve une
intenable s’arrête et le signale.

| # | Question | Décision |
|---|---|---|
| D1 | R4 : écrire une occurrence dont le bloc parent est masqué | **Refusé par le serveur.** Une condition non vérifiable vaut « masqué » : l’occurrence est refusée tant que le pilote n’est pas saisi. Vaut pour la création **et** la correction ; la suppression reste permise |
| D2 | Sort des occurrences au retrait (§5) | **Suppression douce motivée, atomique avec l’enregistrement de la fiche.** Repli, si l’estimation de L72e déborde : refuser le retrait tant que des occurrences existent |
| D3 | Qui porte R4 | **L72e**, pas L72a : le même test « le bloc parent est-il visible pour ce patient ? » sert R4 et le retrait. L72a, implémenté localement le 2026-09-23, l’a laissé ouvert (§13 du cadrage) |
| D4 | Périmètre du retrait | **Toute perte de visibilité** du bloc parent d’un groupe : règle de bloc sur n’importe quel pilote, cascade comprise, pas seulement l’association diagnostic → bloc de L55. Le motif engendré nomme le **bloc** (libellé de structure), jamais le diagnostic ni la valeur pilote |
| D5 | Où tient la garantie | **Dans toute écriture de la fiche.** Un enregistrement qui masquerait un bloc portant des occurrences vivantes est refusé, sauf s’il déclare ces occurrences (identifiant et version attendue) : fiche et suppressions douces sont alors faites dans la même transaction. Une déclaration qui ne correspond plus à l’état réel donne un conflit structuré, sans aucune écriture |
| D6 | Restauration | **Correction du cadrage :** il n’existe **aucune** restauration par occurrence ; la corbeille ne restaure que des bases entières (`restore_deleted_base`), et seulement les lignes supprimées **avec** la base : une occurrence supprimée avant, seule ou par un retrait, ne revient pas. L72e n’en crée pas — **confirmé par le porteur du besoin le 2026-09-23**. Le retrait s’annonce comme une suppression d’occurrences sans retour possible depuis l’écran, comparable à la suppression individuelle d’aujourd’hui. Ressaisir le diagnostic ne restaure rien. Le test 11 du §9.1 s’arrête donc à « lignes supprimées, motif journalisé » |
| D7 | Hors ligne | La fiche ne se modifie pas hors ligne (la file ne porte que les créations et les corrections d’occurrences) : le retrait se fait **en ligne**. Un rejeu qui heurte R4 ou une occurrence supprimée devient un **conflit structuré** ; la saisie locale est préservée |
| D8 | Éditeur | Sur une version **brouillon non utilisée**, un groupe racine existant **peut** être déplacé à la main sous un bloc. Le §8 n’interdit que la conversion automatique |
| D9 | Affichage au remplissage | Le groupe est une **étape à part** : son propre cadre, sa propre entrée au sommaire, placée à son rang dans la grappe de son bloc (entre `A1` et `A2`), avec le libellé du bloc au-dessus, comme les sous-sections. Il n’est **jamais** fondu dans les champs de `A`. Il disparaît avec son bloc |
| D10 | Groupe masqué qui porte déjà des occurrences | L’état affiché est l’état réel : pas de masquage silencieux. L’étape est remplacée par un avertissement en lecture seule annonçant le nombre d’occurrences enregistrées dans un bloc masqué ; la suppression individuelle reste possible |
| D11 | Mise en page commune (UX-16) | Le groupe suit la rubrique de son bloc parent |
| D12 | Dictionnaire d’export | Pas de nouvelle colonne. La ligne de comptage porte `section` = groupe, et `block`/`block_label` = racine lorsque les colonnes de bloc sont déjà actives. Aucun filtre de visibilité à l’export : D1 et D5 l’assurent en amont |
| D13 | Ordre | L72b, L72c et L72d partent sans attendre l’estimation de L72e, puisque D2 est tranché. L72e commence par cette estimation et bascule sur le repli si elle déborde |

**Aperçu de l’éditeur, défaut actuel.** `FormPreview` rend tous les groupes **après** la fiche
([FormPreview.tsx:372](../src/screens/staff/FormPreview.tsx)) au lieu de les confier à
`SectionedFields`, qui sait déjà les placer à leur rang (`repeatableGroup`). Défaut présent dès
aujourd’hui avec les groupes racines ; corrigé par L72b.

---

## L72b — Groupe répétable en sous-section : éditeur et aperçu

```text
Tu prends le lot L72b uniquement, dans le dépôt MedData. L72a doit être fusionné sur
origin/develop : vérifie-le après git fetch, le checkout est partagé et souvent en retard. Lis
docs/l72-groupe-repetable-sous-section.md (§4, §8, §13), le bloc « Décisions préalables à
L72b–L72e » de docs/prompts-lots.md (D8, D9, D11), puis la fiche L72b de
docs/lots-paralleles.md. Préserve toutes les modifications locales étrangères au lot.

OBJECTIF.
Permettre de déclarer un groupe répétable sous un bloc racine depuis l’éditeur, et montrer dans
l’aperçu chaque groupe à sa place réelle.

1. SectionsEditor : la case « Groupe répétable » est offerte sur une sous-section (aujourd’hui
   réservée aux racines). Elle ne l’est pas sur une section qui a des sous-sections, ni sur une
   racine qui porte déjà un groupe enfant (pas de groupe sous un groupe), ni sur un modèle
   transversal (verrou existant). La confirmation annonce exactement les mêmes conséquences
   qu’à la racine : conversion de portée, types de rencontre, variables bloquantes.
2. Déplacement (D8) : sur une version brouillon non utilisée, un groupe racine peut être placé
   sous un bloc. Mêmes gardes que tout changement de parent ; le serveur reste l’autorité.
3. EditorStructure : le marqueur de groupe apparaît sur un groupe enfant, dans l’arbre de son
   bloc.
4. APERÇU — défaut actuel à corriger, groupes racines compris. FormPreview rend tous les groupes
   dans une boucle placée APRÈS SectionedFields. Supprime cette boucle et passe le rendu inerte
   du tableau (en-tête, ligne d’exemple vide, bouton d’ajout inactif) par la prop
   repeatableGroup de SectionedFields. Chaque groupe devient alors une étape à son rang, comme
   au remplissage (D9). Ne modifie pas SectionedFields : le masquage d’un groupe avec son bloc
   est livré par L72c, dans SectionedFields ; l’aperçu en héritera sans retouche.
5. Libellé web du refus IMPORT_SOURCE_HAS_REPEATABLE_GROUP (import de bloc, §13), sans valeur
   clinique.

PÉRIMÈTRE STRICT.
- Fichiers : SectionsEditor.tsx, EditorStructure.tsx, FormPreview.tsx, leurs tests, i18n.
- Tu n’ouvres ni src/domain, ni SectionedFields, ni les écrans patient : c’est L72c. Ni
  l’export (L72d), ni le serveur (L72a est fusionné, L72e porte le reste). Si une garde serveur
  te manque, arrête-toi et signale-le.
- i18n : ajoute tes clés dans un bloc contigu ; L72c écrit dans le même fichier.
- Ne jamais lancer en même temps que L59 ou un correctif UX de ces trois fichiers.
- npm.cmd, pas npm.ps1. Données fictives uniquement.

PREUVES ATTENDUES.
1. Test 19 du cadrage : la case est offerte sur une sous-section, refusée dans les cas du point
   1, et la confirmation annonce les mêmes conséquences qu’à la racine.
2. Aperçu : avec A (A1, G1, A2), G1 est rendu comme une étape entre A1 et A2 ; un groupe racine
   est rendu à son rang déclaré, et non plus en pied de formulaire.
3. Lint, typecheck et tests ciblés des fichiers touchés, une seule fois.
4. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié.

Ne committe, ne pousse, ne fusionne, ne déploie et n’applique aucune migration distante.
```

## L72c — Groupe répétable en sous-section : rang et héritage de la visibilité

```text
Tu prends le lot L72c uniquement, dans le dépôt MedData. C’est le lot qui livre la valeur du
chantier. L72a doit être fusionné sur origin/develop : vérifie-le après git fetch. Lis
docs/l72-groupe-repetable-sous-section.md (§1, §4 R4, §9.2, §13), le bloc « Décisions
préalables à L72b–L72e » de docs/prompts-lots.md (D9, D10, D11), puis la fiche L72c de
docs/lots-paralleles.md. Préserve toutes les modifications locales étrangères au lot.

OBJECTIF.
Au remplissage, un groupe déclaré sous le bloc A se lit comme une ÉTAPE À PART : son propre
cadre, sa propre entrée au sommaire, placée à son rang dans la grappe de A (entre A1 et A2),
avec le libellé de A au-dessus comme pour une sous-section. Jamais fondu dans les champs de A.
Il disparaît quand A est masqué.

À FAIRE.
1. templateSections.ts : repeatableSectionsOf ne filtre plus les racines ; retire les
   commentaires qui citent la contrainte racine supprimée par L72a. withRepeatableSteps place
   un groupe enfant par son displayOrder, qui est global et déjà normalisé.
2. Miroirs web de l’expansion d’un bloc (§13) : les cibles d’une règle de bloc dans
   templateRules.ts, y compris son repli par parentSectionKey, et blockSectionKeys dans
   blockActivation.ts excluent les enfants répétables, comme template_section_field_keys côté
   serveur. Sinon l’écran masque des variables que le serveur ne masque plus.
3. Héritage de la visibilité : le masquage se décide sur la SECTION, pas sur des clés de
   variables — les variables d’un groupe ne sont jamais dans la fiche, et un bloc peut ne
   porter aucune variable propre. Évalue la règle qui cible la racine du groupe (cascade
   comprise), et place ce calcul dans SectionedFields ou dans le domaine qu’il appelle, pas
   dans chaque écran. L’aperçu de l’éditeur (L72b) en héritera ainsi sans retouche.
   PatientDetail, qui appelle withRepeatableSteps directement, applique le même calcul.
4. D10 : un groupe masqué qui porte déjà des occurrences vivantes n’est pas caché en silence.
   Son étape est remplacée par un avertissement en lecture seule qui donne le nombre
   d’occurrences ; la suppression individuelle reste possible. Aucune valeur clinique dans le
   message.
5. D11 : avec une mise en page commune (UX-16), le groupe suit la rubrique de son bloc parent ;
   une rubrique ne le déplace jamais ailleurs.
6. EditPatient, NewPatient et PatientDetail : les ensembles de clés de groupe qu’ils calculent
   eux-mêmes passent par le même helper.

CE QUI NE CHANGE PAS, À PROUVER PLUTÔT QU’À MODIFIER.
Rendu d’un groupe racine (L68), bascule tableau → carte, lecture seule, conflit par ligne,
borne à 50, création de patient avec occurrences tamponnées (L69), hors-ligne (L71). Si tu dois
modifier src/data/offline.ts, arrête-toi et signale-le.

PÉRIMÈTRE STRICT.
- Fichiers : templateSections.ts, templateRules.ts, blockActivation.ts, SectionedFields.tsx,
  EditPatient.tsx, NewPatient.tsx, PatientDetail.tsx, leurs tests, i18n (bloc de clés contigu).
- Tu n’ouvres ni l’éditeur ni l’aperçu (L72b), ni l’export (L72d), ni le serveur. Tu ne
  traites pas le retrait du diagnostic : c’est L72e, qui s’appuiera sur ton affichage.
- Ne jamais lancer en même temps qu’un lot ouvrant la fiche patient.
- npm.cmd, pas npm.ps1. Données fictives uniquement.

PREUVES ATTENDUES.
1. Tests 13 à 18 et 19 bis du cadrage. Le test 13 est bloquant : A masqué → aucune étape de
   groupe ; A affiché → l’étape est rendue entre A1 et A2, avec sa propre entrée au sommaire.
2. Test 14 sur trois sous-sections et deux groupes, dont un racine.
3. Un bloc dont la seule variable est un pilote, et une cascade à deux règles.
4. D10 : bloc masqué avec deux occurrences → avertissement, et aucune étape de saisie.
5. Vérification dans le navigateur de l’enchaînement bloc suivant/précédent en mode « un bloc à
   la fois » (voir la mémoire du dépôt pour lancer Vite depuis un worktree).
6. Lint, typecheck, tests ciblés une seule fois. Rapport final distinguant spécifié,
   implémenté, validé localement et non vérifié.

Ne committe, ne pousse, ne fusionne, ne déploie et n’applique aucune migration distante.
```

## L72d — Groupe répétable en sous-section : export

```text
Tu prends le lot L72d uniquement, dans le dépôt MedData. L72a doit être fusionné sur
origin/develop : vérifie-le après git fetch. Lis docs/l72-groupe-repetable-sous-section.md
(§2.2 rupture 3, §4 R5, §9.3), le bloc « Décisions préalables à L72b–L72e » de
docs/prompts-lots.md (D12), puis la fiche L72d de docs/lots-paralleles.md. Préserve toutes les
modifications locales étrangères au lot.

POURQUOI CE LOT EST OBLIGATOIRE.
Sans lui, dès qu’un groupe est enfant d’un bloc, la ligne patient réintègre ses variables et
les agrège par first/last : une lésion choisie au hasard, présentée comme LA lésion du patient.
Aucune erreur n’est levée. C’est la violation du critère 7 de spec-groupes-repetables.md.

OBJECTIF (R5).
Distinguer le BLOC DE PROJECTION (blockKey, toujours la racine, qui fait fonctionner la
projection de L53) du GROUPE (clé de la section répétable de la variable, racine ou
sous-section).
1. handler.ts (résolution des niveaux, vers la ligne 766) : expose la clé et le libellé du
   groupe d’une variable en plus de blockKey. blockIsRepeatable ne suit plus la racine.
2. repeatableBlocksOf et groupCountColumnId se basent sur la clé du groupe : la colonne est
   nb__g1, jamais nb__a, et le comptage suit group_section_key.
3. L’exclusion de la ligne patient teste le drapeau du groupe.
4. mergeExportFields ne propage plus le drapeau par blockKey : le groupe ne doit pas
   contaminer A.
5. Projection par bloc sur A : rend A, ses sous-sections et nb__g1.
6. Dictionnaire (D12) : aucune colonne nouvelle. La ligne de comptage porte section = groupe et,
   lorsque les colonnes de bloc sont actives, block/block_label = racine.
7. Aucun filtre de visibilité à l’export : R4 et le retrait (L72e) l’assurent en amont.

PÉRIMÈTRE STRICT.
- Fichiers : supabase/functions/generate-export/handler.ts, exportContract.ts, leurs tests.
- Le garde-fou anti-collision de nb__ reste tel quel.
- Ni migration, ni écran. Ne jamais lancer avec L53, ni avec L70 s’il est rouvert.
- npm.cmd, pas npm.ps1. Aucun test contre un cloud ou des données réelles.

PREUVES ATTENDUES.
1. Tests 20 à 25 du cadrage. Le 22 est bloquant : sur la ligne patient, aucune variable du
   groupe enfant, aucune agrégation first/last d’une occurrence.
2. Test 25 en non-régression stricte : une base sans groupe en sous-section produit un fichier
   identique à avant, dictionnaire compris, pour les deux profils.
3. npm run edge:test, lint, typecheck.
4. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié sur la
   cible. Tant que ce lot n’est pas déployé, aucun export « 1 ligne / patient » d’une base
   portant un groupe enfant : écris-le dans le rapport.

Ne committe, ne pousse, ne fusionne, ne déploie et n’applique aucune migration distante.
```

## L72e — Groupe répétable en sous-section : visibilité serveur et retrait

```text
Tu prends le lot L72e uniquement, dans le dépôt MedData. Il porte le risque du chantier. L72a
et L72c doivent être fusionnés sur origin/develop : vérifie-le après git fetch. Lis
docs/l72-groupe-repetable-sous-section.md (§4 R4, §5, §9.1 tests 10 à 12, §13), le bloc
« Décisions préalables à L72b–L72e » de docs/prompts-lots.md (D1 à D7, en entier), puis le
skill meddata-db-safety. Préserve toutes les modifications locales étrangères au lot.

ÉTAPE 0 — ESTIMER AVANT D’ÉCRIRE.
Recense TOUS les chemins serveur qui écrivent patient.data et peuvent donc masquer un bloc :
update_patient, update_patient_compatible, l’application des préparations (E2), l’import, et
tout autre chemin trouvé. Recense aussi ceux qui créent ou corrigent une occurrence :
create_encounter, update_encounter, les rejeux hors ligne. Rends un bref inventaire. Si la
suppression douce atomique (D2, D5) exige de toucher plus que ces fonctions et l’écran
d’édition de la fiche, ARRÊTE-TOI et rends l’inventaire : le repli (refuser le retrait tant que
des occurrences existent) est alors à confirmer par le porteur du besoin.

OBJECTIF.
1. Un prédicat unique, en SQL : « la section racine de ce groupe est-elle visible pour cette
   fiche ? ». Il évalue la règle de bloc sur la SECTION, cascade comprise, et non par
   intersection de clés de variables : un bloc peut ne porter aucune variable propre. Une
   condition non vérifiable vaut « masqué ». R4 et le retrait l’utilisent tous les deux.
2. R4 (D1) : création et correction d’une occurrence refusées quand le bloc parent est masqué.
   La suppression reste permise. Code d’erreur structuré, sans valeur clinique.
3. Retrait (D2, D4, D5) : toute écriture de la fiche qui ferait passer la racine d’un groupe de
   visible à masqué alors qu’il porte des occurrences vivantes est REFUSÉE, avec un refus
   structuré qui donne, par groupe, la clé de section, le nombre, les identifiants et les
   versions. Aucune valeur clinique. Le même enregistrement, s’il déclare ces occurrences,
   écrit la fiche et les supprime en douceur dans UNE transaction, avec un motif engendré qui
   nomme le bloc. Si la déclaration ne correspond plus (occurrence ajoutée, modifiée ou déjà
   supprimée), rien n’est écrit et un conflit structuré est renvoyé. Choisis la forme la plus
   simple qui reste additive, par exemple un paramètre optionnel ou une RPC dédiée, et
   justifie-la.
4. Écran : la confirmation existante de retrait de valeurs masquées (EditPatient) annonce en
   plus, par bloc, le nombre d’occurrences qui seront supprimées, et précise qu’elles ne
   pourront pas être restaurées depuis l’écran (D6). Sur conflit : les saisies sont préservées
   et un rechargement explicite est proposé.
5. Hors ligne (D7) : un rejeu de création ou de correction qui heurte R4 ou une occurrence
   supprimée devient un conflit structuré, avec la saisie locale préservée. Si cela exige de
   modifier src/data/offline.ts au-delà de la classification d’un nouveau code d’erreur,
   signale-le.

PÉRIMÈTRE STRICT.
- Une migration horodatée additive ; aucune migration appliquée n’est modifiée ; aucune donnée
  clinique réécrite hors de la suppression douce explicitement déclarée.
- Pas de restauration par occurrence (D6) : ne la crée pas.
- Ni éditeur, ni export. EditPatient est à toi seulement après la fusion de L72c.
- Ne jamais lancer en même temps qu’un lot touchant la corbeille, la curation ou les fonctions
  de L66/L72a.
- npm.cmd, pas npm.ps1. Vérifie la cible locale avant tout test qui écrit. Aucun cloud.

PREUVES ATTENDUES.
1. Tests 10, 11 (sans le volet restauration, D6) et 12 du cadrage.
2. Un bloc sans variable propre, masqué : R4 refuse.
3. Retrait par une cascade de deux règles ; retrait par une règle qui n’est pas une association
   diagnostic → bloc.
4. Déclaration périmée (occurrence ajoutée entre la lecture et l’enregistrement) : conflit,
   aucune écriture, ni sur la fiche ni sur les occurrences.
5. Chacun des chemins d’écriture de l’inventaire de l’étape 0 refuse un masquage non déclaré.
6. Rejeu hors ligne d’une occurrence dont le bloc est devenu masqué : conflit, saisie
   préservée.
7. npm run schema, inspection du snapshot, npm run schema:check ; tests ciblés une seule fois.
8. Rapport final distinguant spécifié, implémenté, validé localement et non vérifié sur la
   cible, avec l’inventaire de l’étape 0.

Ne committe, ne pousse, ne fusionne, ne déploie et n’applique aucune migration distante.
```

---

## ~~L45 — Contrat des profils Export Analyse / Export complet~~ — **livré le 2026-08-28 ; choix du profil dans l’interface le 2026-09-01**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord les instructions du dépôt, puis la
fiche L45 de docs/lots-paralleles.md et la spécification
docs/chantiers-export-analyse.md.

AVANT DE CODER : vérifie le contrat actuel de generate-export, le payload de
l'Edge Function, le repository frontend et la journalisation export_log. Pose
les questions nécessaires si le nom du profil ou le point d'entrée utilisateur
n'est pas déterminable. Ne modifie pas encore le format des colonnes : ce lot
fixe le profil et son acheminement ; les lots L46 à L49 portent les formes de
données.

OBJECTIF.

1. Ajouter deux profils explicites : `analysis` et `complete`.
2. Faire de `analysis` le profil par défaut pour un appel sans profil.
3. Conserver le comportement actuel sous `complete` pendant la transition.
4. Enregistrer le profil dans `export_log.export_options` et le rendre
   identifiable dans le nom du fichier ou ses métadonnées.
5. Conserver strictement les contrôles d'accès, la liste anti-identité, le
   figeage, le hash, l'upload privé et la journalisation existants.

PÉRIMÈTRE INTERDIT : ne supprime pas encore les colonnes actuelles, ne change
pas la sémantique des multiselect, ne modifie pas les migrations déjà appliquées
et ne déplace aucune garantie de sécurité vers l'interface.

COUVERTURE EXIGÉE : payload absent, `analysis`, `complete`, format CSV et XLSX,
profil inscrit dans le journal, refus d'un profil inconnu, absence d'identité
dans les deux profils, compatibilité d'un ancien appel.

TERMINÉ SIGNIFIE : contrat et acheminement testés localement, documentation du
lot mise à jour, tests ciblés verts. Ne committe, ne pousse et ne déploie rien
sans demande explicite.
```

---

## ~~L46 — Identifiants analytiques, colonnes et feuille `Modalités`~~ — **livré le 2026-08-28**

```
Tu reprends un chantier sur MedData. Lis les instructions du dépôt, puis L46 dans
docs/lots-paralleles.md et docs/chantiers-export-analyse.md. L45 doit être livré
ou son contrat doit être présent avant de commencer. Ne lance pas ce lot en
parallèle de L35, L36, L37 ou L47-L49 : tous touchent le contrat d'export.

OBJECTIF.

1. Définir pour chaque variable un identifiant analytique court, ASCII, unique
   et stable, distinct du libellé humain et des UUID techniques.
2. Dans le profil `analysis`, écrire le code stable d'un `select` dans
   `Données`, sans répéter son libellé sur chaque ligne.
3. Produire une feuille `Modalités` documentant variable, code, libellé, ordre
   et état actif.
4. Conserver dans `complete` les colonnes techniques nécessaires à la
   réimportation et à la traçabilité.
5. Préserver l'interprétation des anciens gabarits et refuser explicitement les
   collisions d'identifiants.

DÉCISION DE STOCKAGE : si un identifiant analytique est ajouté au gabarit, la
   migration doit être additive, compatible avec les versions historiques et
   non appliquée à distance. Si un repli déterministe suffit, documente-le et
   n'ajoute pas de colonne inutile.

COUVERTURE EXIGÉE : changement de libellé sans changement de code, option
 inactive, modalités de deux versions, collision, CSV/XLSX, export sans UUID
 ni identité, dictionnaire cohérent avec `Modalités`.

TERMINÉ SIGNIFIE : tests ciblés verts et exemple d'Export Analyse lisible sans
connaître les identifiants internes. Ne committe, ne pousse et ne déploie rien
sans demande explicite.
```

---

## ~~L47 — Multiselect en indicatrices binaires dans le profil Analyse~~ — **livré le 2026-08-28**

```
Tu reprends un chantier sur MedData. Lis les instructions du dépôt, la fiche L47
et la section Export Analyse de docs/chantiers-export-analyse.md. L45 doit être
livré. Ce lot requalifie L36 : ne lance pas les deux ensemble, ni avec L22 ou
L35. Ne touche ni à la validation serveur, ni au stockage hors-ligne, ni au
constructeur de formulaire sauf preuve qu'un contrat existant l'exige.

OBJECTIF DU PROFIL `analysis`.

1. Retirer de la feuille principale les libellés concaténés, codes concaténés,
   compteurs et feuilles relationnelles multiselect.
2. Produire une colonne indicatrice par code effectivement exporté.
3. Initialiser chaque indicatrice à `0` pour un champ applicable.
4. Passer l'indicatrice à `1` si le code est sélectionné ; une liste vide et
   toute modalité non sélectionnée restent donc à `0`.
5. Réserver une cellule vide à un champ non applicable ou absent de la version
   de gabarit. Une raison explicite de valeur manquante suit le codage prévu
   par le dictionnaire et ne doit jamais devenir une sélection.
6. Conserver toutes les formes sans perte dans `complete`.
7. Au-delà du seuil de cardinalité, échouer explicitement ou demander une
   sélection ; ne jamais tronquer silencieusement.

Ne transforme pas un `0` en valeur manquante et ne supprime pas une variable
conditionnelle. Vérifie le plafond de cellules XLSX et la neutralisation des
formules.

COUVERTURE EXIGÉE : liste vide, valeur absente sur un champ applicable,
modalité sélectionnée/non sélectionnée, champ non applicable, raison de manque,
codes inconnus historiques, collision de suffixes, zéro et un numériques,
plus de 100 codes, CSV/XLSX, profil `complete` inchangé.

TERMINÉ SIGNIFIE : les indicatrices non sélectionnées sont bien `0` dans le
fichier lu par le test, sans perte dans `complete`, et tous les tests ciblés
sont verts. Ne committe, ne pousse et ne déploie rien sans demande explicite.
```

---

## ~~L48 — Dates XLSX natives, CSV ISO et unités des durées~~ — **livré le 2026-08-28**

```
Tu reprends un chantier sur MedData. Lis les instructions du dépôt, la fiche L48
et docs/chantiers-export-analyse.md. L45 doit être livré. Ne lance pas ce lot en
parallèle de L35 ni d'un autre lot qui modifie exportContract.ts.

OBJECTIF.

1. Dans XLSX, écrire les dates et datetime comme valeurs Excel natives, avec un
   format d'affichage lisible mais sans les convertir en texte.
2. Dans CSV, conserver une représentation ISO documentée et déterministe.
3. Garder les nombres, compteurs et indicatrices comme valeurs numériques.
4. Documenter l'unité de chaque durée calculée dans le dictionnaire et, si
   nécessaire, dans l'identifiant analytique.
5. Fixer explicitement le traitement des fuseaux et secondes pour les datetime.

PÉRIMÈTRE INTERDIT : ne change pas la formule métier d'une variable sans
spécification ; ne masque pas une valeur invalide par zéro ; ne neutralise pas
la protection anti-formule des textes.

COUVERTURE EXIGÉE : date, datetime, date invalide, durée entière, durée
fractionnaire, valeur vide, CSV, XLSX relu par SheetJS, type de cellule Excel,
tri et soustraction possibles dans un classeur.

TERMINÉ SIGNIFIE : le test prouve le type natif XLSX et l'unité de la durée,
avec tests ciblés verts. Ne committe, ne pousse et ne déploie rien sans demande
explicite.
```

---

## ~~L49 — Dictionnaire simplifié et feuille `Métadonnées`~~ — **livré le 2026-08-28**

```
Tu reprends un chantier sur MedData. Lis les instructions du dépôt, la fiche L49
et docs/chantiers-export-analyse.md. L45 à L48 doivent être livrés dans l'ordre.
Ne lance pas ce lot en parallèle d'un autre lot qui modifie exportContract.ts ou
handler.ts.

OBJECTIF DU PROFIL `analysis`.

1. Produire les quatre feuilles : `Données`, `Dictionnaire`, `Modalités`,
   `Métadonnées`.
2. Garder dans le dictionnaire uniquement variable, libellé, description,
   section, type, unité, formule, valeurs autorisées et valeurs manquantes,
   plus les informations nécessaires à l'interprétation.
3. Déplacer les informations globales dans `Métadonnées` : profil, date,
   modèle d'observation, population, versions de gabarit, nombre de lignes,
   exclusions et règle de sélection.
4. Documenter chaque colonne de `Données`, y compris les indicatrices et les
   colonnes calculées.
5. Conserver les variables conditionnelles même si elles sont vides et
   conserver le dictionnaire détaillé dans `complete`.

VÉRIFICATIONS : aucune identité, date de naissance exacte, image, document,
UUID technique ou secret dans les feuilles ; les exclusions restent
explicables ; les versions historiques restent documentées ; les limites XLSX
restent appliquées.

COUVERTURE EXIGÉE : export vide, variable conditionnelle vide, plusieurs
versions de gabarit, formule, indicatrice, modalité inactive, CSV et XLSX,
cohérence entre colonnes, dictionnaire et métadonnées.

TERMINÉ SIGNIFIE : le classeur Analyse est autonome pour un analyste et les
tests ciblés sont verts. Ne committe, ne pousse et ne déploie rien sans demande
explicite.
```

---

## L50 — Concepts diagnostiques et référentiel terminologique

```
Ce lot est différé. Ne le lance que lorsque L45 à L49 sont livrés et après
confirmation explicite du besoin de référentiel diagnostique.

Lis les instructions du dépôt, L50 dans docs/lots-paralleles.md et la section
L50 de docs/chantiers-export-analyse.md. Le lot touche à la fois le référentiel,
la saisie et l'export ; il ne s'agit pas d'un simple renommage de colonnes.

OBJECTIF.

1. Définir un concept diagnostique stable, distinct du libellé et des synonymes.
2. Conserver le libellé préféré, les synonymes explicitement validés, le système
   terminologique, le code et l'historique des versions.
3. Utiliser l'identifiant canonique dans l'Export Analyse et documenter le
   libellé dans une feuille `Terminologie` si elle est nécessaire.
4. Ne jamais fusionner deux diagnostics sur simple ressemblance lexicale.

SÉCURITÉ DES DONNÉES : toute évolution de schéma est additive et nécessite une
nouvelle migration ; ne modifie pas une migration appliquée et ne fais pas
reposer l'intégrité sur l'interface. Les anciennes valeurs doivent rester
interprétables.

COUVERTURE EXIGÉE : synonyme vers un même concept, concepts proches mais
distincts, changement de libellé, code terminologique absent, historique de
version, CSV/XLSX, règles RLS/RPC si elles sont touchées.

TERMINÉ SIGNIFIE : référentiel gouverné, contrat d'export documenté, tests
ciblés verts et aucune fusion automatique non justifiée. Ne committe, ne pousse
et ne déploie rien sans demande explicite.
```

---

> **Révision terrain du 2026-09-05 :** lire aussi `docs/spec-collecte-diagnostique.md`.
> L51 couvre la terminologie exacte ; L52 confirme les retraits de valeurs ; L53 conserve
> les diagnostics non couverts. L55/L56 complètent le parcours ; L57 est un cadrage différé.
> Ces prompts ne constituent pas une autorisation de déploiement.

## L51 — Opérateur d'appartenance dans le moteur de règles

```
Lis les instructions du dépôt, puis §3 de docs/spec-blocs-pathologies.md et §4
(décision D4) de docs/decision-blocs-pathologies-2026-09-03.md. Pose-moi tes
questions AVANT de commencer si un point du contrat te paraît ambigu.

CADRAGE PRODUIT. Un bloc est une situation clinique conditionnelle, pas
nécessairement une pathologie. Une base ne regroupe ces blocs que s'ils partagent
finalité, équipe, droits, protocole et conservation ; ce lot ne fusionne aucune
base et ne crée aucune identité inter-bases.

CONTEXTE. Le moteur de règles n'a aucune façon d'exprimer « ou » sur les valeurs
d'un même pilote. Plusieurs règles visant la même variable se combinent en ET
dans visibility_hidden_fields,
et l'opérateur `in` de rule_apply_op compare `a #>> '{}'` : sur une liste, il
compare le texte du tableau entier au lieu de ses éléments. Une variable utile à
deux valeurs de ce pilote est donc placée dans le tronc commun et a besoin d'une
seule règle de champ nommant ses différents déclencheurs.

OBJECTIF.

1. Ajouter un opérateur de condition `contains_any` : vrai si AU MOINS UN élément
   d'un pilote multivalué figure dans la liste configurée ; pour un pilote
   scalaire, vrai si sa valeur y figure. Laisser `in` strictement inchangé.
2. Rendre faux, sans exception, les cas suivants : pilote absent, pilote null,
   liste du pilote vide, et valeur manquante codifiée {"__missing__": ...}. Une
   raison de valeur manquante ne déclenche jamais un bloc.
3. Comparer des codes, jamais des libellés. Couvrir aussi `terminology` simple
   et multiple en extrayant les codes des objets valides, sans coercition JSON.
   Correspondance exacte dans la release explicitement liée à la configuration,
   sans inférence de famille CIM ni dépendance à L50. Voir §2 du complément.
   L51 livre aussi if.terminologyReleaseId, obligatoire pour ces règles, avec
   validation et recopie ; L55 vérifiera ensuite sa cohérence avec le pilote.
4. Refuser les types autres que select/multiselect/terminology, une liste
   configurée absente ou vide, les doublons et les codes absents des options ou
   de la release résolue. Les formes diagnostiques invalides ne déclenchent
   aucun bloc. Ne jamais réinterpréter les anciennes données avec une nouvelle release.
5. NE PAS ajouter l'opérateur à la liste des comparaisons
   {operator,left_field,right_field} : il n'a de sens que dans une clause `if`.
6. Implémenter la même sémantique dans src/domain/validation.ts, où vivent
   `applyOp` et `hiddenFieldKeys`. Mettre aussi à jour templateRules.ts pour le
   type et la validation de forme, RuleForm.tsx et les traductions fr/en. La
   PARITÉ stricte avec PL/pgSQL est la propriété centrale du lot.
7. Une modification ultérieure des options du pilote doit relancer la validation
   des règles de la version. Refuser de retirer un code encore cité par
   `contains_any`, y compris par une voie d'écriture directe autorisée. Revalider
   également l'ensemble lors de publish_template_version.
8. Pour une cible gouvernée par au moins une règle `contains_any`, refuser côté
   serveur une valeur lorsque la cible est masquée, quel que soit le statut de la
   fiche. Borne ce durcissement au nouvel opérateur : ne change pas la sémantique
   des règles de champ historiques.

LIMITE DE CONTRAT. `contains_any` exprime un OR entre plusieurs valeurs d'un MÊME
champ. Il n'ajoute ni groupe de conditions ni OR entre plusieurs champs pilotes ;
ce langage général est hors de L51.

COMPATIBILITÉ DESCENDANTE — ÉTABLIE PAR LA REVUE. Le client actuel rejette
l'opérateur inconnu dans validateRule, ignore la règle d'affichage et MONTRE la
cible ; le serveur à jour peut la masquer. Documente ce comportement. Le
support serveur additif est déployé d'abord sans règle `contains_any`, puis le
frontend compatible ; aucune version utilisant l'opérateur n'est publiée avant
sa disponibilité. Une release coordonnée peut regrouper ces deux étapes, mais
l'activation reste dernière. Si un ancien client tente malgré tout de persister
une valeur masquée, le serveur refuse avec une erreur structurée demandant un
rafraîchissement ; il n'efface rien en silence.

SÉCURITÉ DES DONNÉES : nouvelle migration horodatée, additive ; ne modifie aucune
migration déjà appliquée ; ne fais pas reposer la décision sur l'interface. Toute
nouvelle fonction SECURITY DEFINER doit être justifiée dans
supabase/security-definer-allowlist.json et passer le contrôle d'ACL.

COUVERTURE EXIGÉE : pilote multivalué avec un élément correspondant, avec aucun,
et vide ; pilote scalaire correspondant et non correspondant ; pilote absent,
null et valeur manquante codifiée ; refus de définition ; retrait ultérieur d'un
code référencé refusé ; parité serveur/client sur les mêmes jeux de valeurs ;
client ancien montrant la cible mais ne pouvant enregistrer sa valeur masquée en
draft/complete/curated ; une base sans règle `contains_any` se comporte à
l'identique.

TERMINÉ SIGNIFIE : opérateur disponible côté serveur et côté client avec la même
sémantique, refus de définition explicites, compatibilité descendante documentée,
tests ciblés verts. Ne committe, ne pousse et ne déploie rien sans demande
explicite.
```

---

## L54 — Deux niveaux de sections : bloc et sous-section

```
Ce lot est INDÉPENDANT de L51 et peut tourner en parallèle. Il doit être fusionné
AVANT L52 et AVANT L53, qui reposent tous deux sur la notion de bloc racine.

Lis les instructions du dépôt, puis §4 de docs/spec-blocs-pathologies.md et la
décision D9 de docs/decision-blocs-pathologies-2026-09-03.md. Pose-moi tes
questions AVANT de commencer.

CADRAGE PRODUIT. Un bloc est une situation clinique conditionnelle, pas
nécessairement une pathologie. Une base ne regroupe ces blocs que s'ils partagent
finalité, équipe, droits, protocole et conservation ; ce lot ne fusionne aucune
base et ne crée aucune identité inter-bases.

CONTEXTE. Le chantier des blocs cliniques conditionnels fait d'un bloc une
`template_section`. Or template_section est PLATE : section_key, label,
display_order, sans hiérarchie. Le seul niveau de regroupement disponible est
donc consommé par le bloc, et un bloc de 20 variables devient une liste continue
sans séparation clinique / biologie / imagerie / traitement. Aucune convention de
nommage ne remplace ce niveau : un préfixe dans section_key deviendrait porteur
de sémantique, ce que le produit refuse ailleurs.

OBJECTIF.

1. Ajouter `template_section.parent_section_id`, nullable, auto-référence,
   `on delete no action deferrable initially deferred`. Garantir la MÊME VERSION
   par une FK composite
   `(parent_section_id, template_version_id)` vers
   `(id, template_version_id)`, avec la clé unique technique nécessaire. Parent
   nul = BLOC ; parent non nul = SOUS-SECTION. `section_key` reste unique par
   version, tous niveaux confondus. Ajouter l'index de lecture par niveau. Le
   caractère différable doit refuser un parent supprimé seul au commit tout en
   laissant la cascade d'une version retirer parents et enfants ensemble ; ne le
   remplace pas par `restrict`, qui n'est pas différable.
2. Rendre le TRONC COMMUN explicitement créable dans l'éditeur :
   `template_field.section` devient nullable ; `section_id=null` ET
   `section=null` est l'état canonique.
   Un ancien `section_id=null` avec un code `section` non nul reste un
   rattachement non résolu sur le filet, jamais un état nouvellement créé.
   Adapter contrats TypeScript, RPC, éditeur et miroir sans réécrire les lignes
   existantes.
3. Refuser côté serveur : une sous-section prise comme parent (UN SEUL niveau),
   l'auto-parenté et la suppression d'un bloc portant encore des sous-sections.
   Sérialiser les mutations de hiérarchie par verrou de template_version (ou
   équivalent) : deux transactions `A -> B` / `B -> A` ne doivent jamais toutes
   deux réussir sur des lectures périmées.
4. GARDE SUPPLÉMENTAIRE. guard_template_section_write refuse DÉJÀ la suppression
   d'une section non vide. Le nouveau risque est une section vidée mais encore
   ciblée par `then.section`. Refuser la suppression OU la transformation en
   sous-section d'un tel bloc, pour ne laisser aucune règle orpheline. Les gardes
   existante et nouvelle ne doivent pas bloquer la cascade explicite d'une version
   ou d'un gabarit entier.
5. Laisser une variable s'attacher directement à un bloc qui possède par ailleurs
   des sous-sections : refuser ce cas forcerait à créer des sous-sections
   artificielles. Ordre de rendu normatif : variables directes du bloc d'abord,
   par display_order, puis les sous-sections par display_order avec leurs
   variables.
6. RECOPIE DE VERSION EN DEUX PASSES. Insérer d'abord toutes les sections par
   section_key comme aujourd'hui, PUIS résoudre parent_section_id en rapprochant
   la section_key du parent source. Une seule passe échouerait ou produirait un
   pointeur vers l'ancienne version. Redéfinis copy_template_fields. Ne redéfinis
   les wrappers duplicate_template_version, create_next_personal_template_version,
   promote_template_to_global et create_base_from_model_observation que si leur
   corps courant l'exige : ils appellent déjà la primitive. Le chemin explicite de
   create_template_bundle accepte `{key,label,parentKey}` et résout les parents en
   seconde passe. TESTER les six voies, même si elles ne sont pas toutes réécrites.
7. Éditeur : proposer « Tronc commun », créer une sous-section sous un bloc,
   réordonner des FRÈRES et déplacer une section d'un niveau à l'autre uniquement
   sur une version inutilisée. Les commandes de réordonnancement/déplacement sont
   des RPC atomiques ; aucune orchestration multi-écritures dans le navigateur.
   Avant commit, elles renumérotent TOUTE la version selon le préordre canonique,
   pour que display_order reste un ordre total lisible par les anciens clients.
   Conserver la RPC plate historique pour les anciens clients : comportement
   inchangé sur une version plate ; sur une hiérarchie, elle ne reparente rien,
   reprend seulement l'ordre relatif entre frères et recalcule le préordre.
8. Transporter `parentSectionKey` dans `sections` et `sectionsByVersion` de
   l'instantané hors-ligne. Un ancien client ignore le champ ; le client récent
   reconstruit le même arbre en ligne et hors ligne.

À VÉRIFIER, PAS À SUPPOSER : le trigger de synchronisation du miroir texte
`template_field.section` doit porter la section_key de la FEUILLE — sous-section
si la variable y est attachée, bloc sinon — ou null pour le tronc commun. Il doit
distinguer ce null intentionnel d'un ancien code non résolu. Conserver un ordre
total déterministe en préordre : un client non rafraîchi voit alors une liste
plate cohérente et place le tronc commun sur son filet « Autre », sans perte.

SÉCURITÉ DES DONNÉES : nouvelle migration horodatée, additive ; aucune migration
appliquée n'est modifiée ; aucune donnée clinique réécrite ; toute base existante
conserve ses sections telles quelles, devenues des blocs sans sous-section, et
aucun formulaire ne change d'apparence au déploiement.

COMPATIBILITÉ. Déployer d'abord l'extension serveur avec tous les parents existants
nuls et les miroirs existants inchangés, puis le client/PWA compatible. Ne créer ni
tronc commun intentionnel ni sous-section avant cette seconde étape. Une release
coordonnée peut regrouper les deux, mais l'activation dans l'éditeur reste dernière.

COUVERTURE EXIGÉE : parent d'une autre version, sous-section prise comme parent,
auto-parenté, deux reparentages concurrents formant un cycle, suppression d'un
bloc à sous-sections, suppression/reparentage d'un bloc cible d'une règle — tous
refusés ; suppression d'une version et d'un gabarit continuant de cascader ;
recopie sur LES SIX voies sans pointeur inter-versions ; tronc commun canonique et
ancien code non résolu ; miroir aux deux niveaux ; payload parentKey ; rollback
atomique du déplacement/réordonnancement ; renumérotation globale en préordre ;
RPC historique sans reparentage implicite ; ordre déterministe pour ancien client ;
instantané hors-ligne hiérarchique ; base plate strictement inchangée.

TERMINÉ SIGNIFIE : deux niveaux bornés et sûrs sous concurrence, tronc commun
créable explicitement, commandes atomiques, recopie fidèle sur les six voies,
instantané hors-ligne hiérarchique, gardes de suppression/reparentage en place, base
existante inchangée, tests ciblés verts, docs/schema-etat-final.md régénéré. Ne
committe, ne pousse et ne déploie rien sans demande explicite.
```

---

## L52 — Visibilité au niveau bloc

```
AMENDEMENT TERRAIN : lire §2 de docs/spec-collecte-diagnostique.md. Lorsqu'un
retrait de diagnostic masque des valeurs, présenter l'impact et obtenir une
confirmation explicite avant soumission ; annuler conserve les saisies. Tester
conflit et échec réseau. Aucun effacement au simple changement du sélecteur.

NE LANCE PAS CE LOT AVANT QUE L51 ET L54 SOIENT FUSIONNÉS. L51 apporte l'opérateur
`contains_any` ; L54 apporte la distinction bloc / sous-section sans laquelle une
règle visant « un bloc » n'a pas de sens. L51 et L52 écrivent en outre dans les
mêmes fichiers — moteur de règles, src/domain/templateRules.ts,
src/domain/validation.ts, src/screens/staff/RuleForm.tsx — donc jamais ensemble.

Lis les instructions du dépôt, puis §5 de docs/spec-blocs-pathologies.md et les
décisions D2, D3 et D8 de docs/decision-blocs-pathologies-2026-09-03.md. Pose-moi
tes questions AVANT de commencer.

CADRAGE PRODUIT. Un bloc est une situation clinique conditionnelle, pas
nécessairement une pathologie. Une base ne regroupe ces blocs que s'ils partagent
finalité, équipe, droits, protocole et conservation ; ce lot ne fusionne aucune
base et ne crée aucune identité inter-bases.

CONTEXTE. Une règle d'affichage vise `then.field`, jamais une section. Simuler 12
blocs cliniques de 20 variables impose donc environ 240 règles, avec un mode
de défaillance silencieux : une règle oubliée n'échoue pas, elle affiche la
variable à tout le monde. La visibilité de bloc ramène ce chiffre à 12.

OBJECTIF.

1. Accepter { "then": { "section": <section_key>, "operator": "visible" } } à côté
   de la forme existante visant un champ. La clé est celle d'un BLOC — section
   sans parent — et elle est STABLE, jamais l'UUID.
2. Quand la règle n'est pas satisfaite, masquer TOUTES les variables du bloc dans
   cette version : celles attachées directement au bloc ET celles de toutes ses
   sous-sections. Une sous-section est visible si et seulement si son bloc l'est ;
   elle ne porte jamais de condition propre.
3. Ne jamais concerner les variables sans section : elles sont le tronc commun.
   Une variable partagée entre plusieurs valeurs du même pilote y porte sa propre
   règle de CHAMP `contains_any` ; ne l'enferme jamais dans un bloc qui la
   masquerait pour l'un de ses autres usages. Le partage entre pilotes différents
   reste hors de cette v1.
4. Cumuler les deux mécanismes : une variable est masquée si son bloc est masqué
   OU si sa propre règle échoue. Le point fixe existant doit continuer de
   converger, cascade comprise (un pilote masqué vaut pilote absent).
5. N'accepter que `visible` pour une cible de section. PAS de `required` au
   niveau bloc : c'est une autre sémantique, hors périmètre.
6. Refuser à la définition : section_key inexistante ; section_key désignant une
   SOUS-SECTION, seul un bloc pouvant porter une règle ; pilote APPARTENANT au
   bloc qu'il commande, sous-sections comprises (il se masquerait lui-même et le
   bloc ne réapparaîtrait jamais) ; bloc contenant des variables d'un scope
   différent de celui du pilote — le refus est préféré à une application
   partielle silencieuse.
7. Étendre assert_visibility_acyclic : une règle de bloc crée une arête du pilote
   vers CHAQUE variable du bloc, SOUS-SECTIONS COMPRISES. La détection doit
   rester faite à l'enregistrement de la règle, comme aujourd'hui. C'est la
   partie la plus délicate du lot, traite-la explicitement.
8. Faire de ces contrôles des INVARIANTS DE VERSION. Créer un validateur serveur
   unique, appelé après écriture d'une règle, après ajout/déplacement/changement
   de scope d'un champ, après reparentage d'une section, après modification des
   options d'un pilote contains_any, et par publish_template_version. Couvrir les
   écritures directes autorisées par trigger ; une RPC multi-écritures peut
   valider à la fin de sa transaction. Sérialiser ces mutations par version.
9. Refléter la même sémantique dans src/domain/validation.ts, où vivent applyOp et
   hiddenFieldKeys, et dans templateRules.ts pour le contrat. Permettre de choisir
   un bloc comme cible dans RuleForm.tsx ; ne jamais proposer une sous-section.
10. Refuser côté serveur une valeur appartenant à un BLOC masqué QUEL QUE SOIT le
   statut de la fiche, brouillon compris. Ce durcissement est limité aux nouvelles
   règles de bloc : ne change pas rétroactivement la sémantique des règles de champ
   existantes. Erreur structurée, aucun effacement serveur silencieux.

DEUX VÉRIFICATIONS À FAIRE, ET À CORRIGER DANS CE LOT SI ELLES ÉCHOUENT.
  a) Le décompte des valeurs effacées annoncé AVANT enregistrement doit couvrir
     L'INTÉGRALITÉ du bloc, sous-sections comprises, et pas seulement les
     variables visées nommément par une règle. À 20 variables par bloc, un
     effacement non annoncé serait une régression grave.
  b) Un bloc dont toutes les variables sont masquées ne doit rien rendre, ni son
     titre ni son cadre ; une sous-section sans variable visible non plus.

SÉCURITÉ DES DONNÉES : nouvelle migration horodatée, additive ; aucune migration
appliquée n'est modifiée ; le gel de version reste en vigueur (une règle ne
s'ajoute pas à une version portant des données) ; la duplication d'une version
doit recopier les règles de bloc par `section_key` stable et vérifier que chaque
clé se résout vers un bloc de la nouvelle version.

COMPATIBILITÉ. Le client actuel exige then.field et ignore donc then.section : il
montre un bloc que le serveur peut masquer. Déployer le support serveur additif
sans règle de bloc active, puis frontend + support PWA ; ne publier aucune version
utilisant une règle de bloc avant cette seconde étape. Une release coordonnée peut
regrouper les deux, mais l'activation reste dernière. Le filet serveur sur les
brouillons refuse ensuite une écriture issue d'un ancien client en demandant un
rafraîchissement.

COUVERTURE EXIGÉE : bloc masqué masquant toutes ses variables, sous-sections
comprises ; variable sans section jamais masquée ainsi ; cumul bloc + règle
propre ; cascade et convergence ; les quatre refus de définition ; cycle détecté à
l'enregistrement ; une variable masquée par bloc n'est jamais exigée par la
complétude ; refus serveur d'une fiche portant la valeur d'une variable d'un bloc
masqué ; duplication de version ; rendu à deux niveaux et décompte d'effacement
côté web ; mutations ultérieures de champ/section/options qui tentent de créer un
pilote interne, un scope mixte ou un cycle ; deux mutations concurrentes ; refus
d'une valeur de bloc masqué en draft/complete/curated ; ancien client montrant la
cible mais ne pouvant pas persister une valeur interdite.

TERMINÉ SIGNIFIE : 12 blocs se définissent avec 12 règles quel que soit le nombre
de sous-sections, les invariants restent vrais après toute mutation et sous
concurrence, l'effacement est annoncé intégralement, serveur et client décident
pareil, un ancien client échoue explicitement sans perte, tests ciblés verts. Ne
committe, ne pousse et ne déploie rien sans demande explicite.
```

---

## L53 — Projection d'export par blocs

```
AMENDEMENT TERRAIN : lire §2 de docs/spec-collecte-diagnostique.md. Le diagnostic
du tronc commun reste exporté ; l'absence de bloc n'exclut pas un cas éligible.
Ne pas confondre projection de colonnes et filtre de population.

NE LANCE PAS CE LOT AVANT QUE L54 SOIT FUSIONNÉ : la projection filtre sur le BLOC
RACINE, notion qu'apporte L54. En revanche L53 ne dépend ni de L51 ni de L52 — il
peut être livré avant que les règles de bloc n'existent, sur des blocs pilotés par
de simples cases à cocher. Il partage exportContract.ts et handler.ts avec L50,
différé : ne jamais lancer L53 et L50 ensemble.

Lis les instructions du dépôt, puis §6 de docs/spec-blocs-pathologies.md et la
décision D6 de docs/decision-blocs-pathologies-2026-09-03.md. Pose-moi tes
questions AVANT de commencer.

CADRAGE PRODUIT. Un bloc est une situation clinique conditionnelle, pas
nécessairement une pathologie. Une base ne regroupe ces blocs que s'ils partagent
finalité, équipe, droits, protocole et conservation ; ce lot ne fusionne aucune
base et ne crée aucune identité inter-bases.

CONTEXTE. L'export rend l'union de toutes les variables de la population. Avec 12
blocs cliniques dans une même base, le fichier devient large et clairsemé,
et rien ne permet d'extraire « le tronc commun plus une pathologie ». Le contrat
porte DÉJÀ la section de chaque variable (champs `section` et `sectionLabel` de
ExportField), et toute la construction des colonnes, du dictionnaire, de la
feuille Modalités et des limites part d'un SEUL tableau de variables dans le
handler. Il manque un filtre, pas une architecture.

OBJECTIF.

1. Porter les DEUX niveaux dans ExportField. `section` et `sectionLabel` gardent
   leur sens actuel — la FEUILLE, donc la sous-section quand il y en a une — et
   deux champs sont ajoutés pour la racine : `blockKey` et `blockLabel`. Pour une
   base à sections plates, blockKey === section : la compatibilité descendante est
   acquise par construction. Pour le tronc commun ou un rattachement ancien non
   résolu, blockKey et blockLabel sont null.
2. Étendre export_options avec :
     { "sectionProjection": { "mode": "all" | "selected",
                              "blockKeys": ["..."] } }
   `all` est le défaut et reproduit exactement le comportement actuel. L'absence
   de sectionProjection équivaut à `all`. Les clés désignent des BLOCS, jamais des
   sous-sections.
3. Filtrer sur `blockKey`, jamais sur la feuille : sélectionner « tuberculose »
   doit ramener les variables de la sous-section « tb_biologie ». Appliquer le
   filtre en UN SEUL point de restitution, juste après la fusion. MAIS conserver
   deux tableaux : `allFields` non projeté pour les validations et les index
   d'opérandes de formule ; `projectedFields` pour les colonnes, dictionnaire,
   Modalités, feuilles multivaluées, limites et garde anti-identité. Une formule
   projetée reste calculable avec des opérandes hors projection, sans exporter les
   colonnes de ces opérandes.
4. Toujours exporter les variables SANS section, quelle que soit la projection.
   Elles ne se listent pas dans blockKeys et ne sont pas décochables. Cela inclut
   les variables partagées : leur colonne existe dans toutes les projections,
   mais leur règle de champ interdit une valeur hors de leurs cas d'application.
5. Ne JAMAIS filtrer la population : c'est la cohorte qui définit les lignes. Un
   patient ne relevant d'aucun bloc sélectionné ressort avec ses seules colonnes
   communes renseignées.
6. En mode `selected`, refuser l'export AVANT génération si blockKeys est absent
   ou vide, si une clé est inconnue de toutes les versions, ou si elle désigne une
   sous-section dans une version où elle existe / change de rôle selon la version.
7. Lorsque la projection est `selected` OU qu'une hiérarchie ajoute les colonnes
   de bloc au dictionnaire, refuser aussi une même variable analytique
   `(scope, field_key)` rattachée à des BLOCS différents selon les versions, Y
   COMPRIS un passage tronc commun <-> bloc. Sur une base historique plate SANS
   projection, ne lance pas ce nouveau contrôle : l'export doit continuer de
   réussir même si une variable a changé de section au fil des versions.
8. Offrir le choix dans l'écran d'export : les BLOCS présents dans la cohorte,
   sélectionnables. Les sous-sections ne sont pas proposées séparément, elles
   suivent leur bloc. Variables sans section signalées comme toujours incluses.
   Une clé absente de certaines versions reste valide si elle est racine partout
   où elle existe. Si son libellé varie, afficher celui de la version courante et
   signaler les libellés historiques. Traductions française et anglaise.
9. Le dictionnaire XLSX gagne `block` et `block_label` lorsqu'une projection est
   demandée ou qu'au moins une sous-section est présente. Pour une base historique
   plate SANS sectionProjection, ne pas ajouter ces colonnes : la structure CSV et
   XLSX reste strictement identique à celle d'avant L53.

POURQUOI LE REFUS DE DÉRIVE, ET SA LIMITE EXACTE. mergeExportFields fusionne par
`(scope, field_key)` et retient la section de la PREMIÈRE version rencontrée. Une
variable ayant changé de bloc, ou passée du tronc commun à un bloc, serait classée
arbitrairement. Le refus transforme ce résultat faux en erreur visible. MAIS le
contrôle porte sur le BLOC racine, pas sur la feuille : déplacer une variable
d'une sous-section à une autre À L'INTÉRIEUR DU MÊME BLOC ne doit PAS provoquer de
refus. Ne tente pas de résoudre le cas complet par version : c'est une suite
possible, hors périmètre.

DISPERSION : un mode « blocs présents dans la cohorte » a été envisagé et écarté
(le jeu de colonnes deviendrait dépendant des données). Ne l'implémente pas.

SÉCURITÉ DES DONNÉES : aucun changement de schéma n'est attendu côté export. La
garde anti-identité doit s'appliquer au jeu de colonnes FILTRÉ. La projection
résolue doit se retrouver dans export_log.export_options.

COMPATIBILITÉ. Le support serveur de l'option peut être livré avec `all` par défaut,
sans changer aucun fichier produit par un client existant. Livrer ensuite le
sélecteur web ; ne proposer `selected` qu'une fois le serveur compatible disponible.

COUVERTURE EXIGÉE : export sans projection d'une base plate strictement identique
à aujourd'hui, dictionnaire compris ; base plate avec blockKey === section ; projection
d'un bloc puis de plusieurs ; variables d'une sous-section incluses quand leur
bloc est sélectionné ; variables sans section toujours présentes ; population
inchangée ; dictionnaire portant les deux niveaux ; Modalités et métadonnées
cohérents ; garde anti-identité sur le jeu filtré ; les refus de projection ; le
refus tronc commun <-> bloc et rôle racine/feuille divergent ; export historique
plat sans projection restant accepté malgré un changement de section ; le NON-refus d'un
déplacement entre sous-sections du même bloc ; formule projetée calculée avec ses
opérandes hors projection sans restituer leurs colonnes ;
export_log.export_options portant la projection ; hash de fichier stable ; CSV et
XLSX.

TERMINÉ SIGNIFIE : un export « tronc commun + un bloc » sort les variables de
toutes les sous-sections sans changer la population, les formules restent justes,
une base plate sans projection garde exactement son ancien contrat, les refus
sont explicites, le journal porte la projection, tests ciblés verts et
npm run release:edge:check passe. Ne committe, ne pousse et ne déploie rien sans
demande explicite.
```

---

## L55 — Configuration diagnostique et couverture versionnées

```
Lis AGENTS.md, les skills applicables, docs/spec-collecte-diagnostique.md §1–3
et docs/spec-blocs-pathologies.md. L51, L54 et L52 doivent être intégrés.
Implémente uniquement L55 : pilote par scope, release explicite pour terminology,
associations exactes par les règles L52 (aucune seconde table de mapping),
commonOnlyCodes et calcul de couverture par diagnostic dans la version source.
Réutilise la soupape de proposition existante. Ne filtre jamais les diagnostics
sur les blocs disponibles. Configuration optionnelle, gel et recopie fidèles,
RLS du gabarit, validation des invariants sous verrou. Aucun statut clinique ajouté.
Périmètre : migrations, types/repository templates, règles, éditeurs, contexte
offline et tests ciblés ; aucune activation du hors-ligne. Teste la parité SQL/TS,
les codes multiples, versions, copies, permissions et anciennes bases.
Terminé : §3.3 satisfait, contrôles réellement exécutés consignés. Pas de commit,
push, migration distante ou déploiement sans demande explicite. Ne redemande pas
les décisions déjà fixées par la spécification ; signale une contradiction réelle.
```

## L56 — Socle enregistrable et suivi des diagnostics non couverts

```
Lis AGENTS.md, les skills applicables et docs/spec-collecte-diagnostique.md §4.
L55 doit être intégré. Implémente le parcours dans la base autorisée : socle,
diagnostics, blocs disponibles, enregistrement sans bloc spécialisé. Garde les
obligations applicables et toutes les contraintes de mission côté serveur.
Réutilise le calcul L55 dans une RPC paginée réservée au propriétaire médecin,
sans identité ni texte libre dans les agrégats, et un écran de suivi. Aucun
élargissement d'accès, de statut complet ou de capacité d'import/hors-ligne.
Teste tous les scénarios §4.3 et les refus serveur directs ; vérifie les fichiers
partagés avec L41/L42 et offline avant édition. Pas de notifications ni de reprise
implicite d'ancienne version. La preuve complète exige L53 et le scénario export.
Terminé : scénario navigateur avec données fictives et validations ciblées réelles ;
ne prétends pas avoir testé le cloud depuis un run local. Aucun commit, push ou
déploiement sans demande explicite. Les choix fixés ne nécessitent pas reconfirmation.
```

## L57 — Reprise versionnée et notifications : cadrage différé

```
LOT DOCUMENTAIRE DIFFÉRÉ, PAS UN PROMPT D'IMPLÉMENTATION.
Après les observations du pilote L56, lire docs/spec-collecte-diagnostique.md §5
et la décision notifications du 2026-08-20. Produire une décision argumentée et
des lots bornés sur la reprise : complément historisé ou changement explicite
de version, données préservées, exports, droits de mission, concurrence,
idempotence et informations devenues indisponibles. Définir ensuite les seuls
signaux de notification ouvrant une action autorisée, sans contenu clinique.
Ne créer ni migration, ni service de notification ; ne modifier aucun dossier,
n'envoyer aucun message. Le lancement attend les observations du pilote.
```

---

## ~~L58 — Blocs réutilisables : import serveur d'un bloc~~ — implémenté localement

> Ne pas relancer ce prompt : utiliser [spec-blocs-reutilisables.md](spec-blocs-reutilisables.md)
> pour les contrôles exécutés et partir d'un défaut observé.

```
NE LANCE PAS CE LOT AVANT QUE L52 ET L54 SOIENT FUSIONNÉS. L54 apporte la notion
de bloc racine et la recopie en deux passes ; L52 apporte les règles portées par
un bloc, que l'import doit savoir reconnaître pour ne PAS les copier.

Lis les instructions du dépôt, puis docs/spec-blocs-reutilisables.md en entier et
le §1.1 de docs/spec-blocs-pathologies.md sur les variables partagées. Pose-moi
tes questions AVANT de commencer.

CADRAGE PRODUIT. Un bloc n'est PAS un objet nouveau : c'est une template_section
sans parent, dans une version de gabarit déjà lisible. Ce lot n'ajoute aucune
table de blocs, aucun catalogue partagé, aucun rôle, aucune permission. Il ajoute
un seul verbe : insérer un bloc lisible dans une version en cours d'édition.
L'insertion se fait par COPIE, jamais par référence.

CONTEXTE. La plus petite unité réutilisable du produit est le gabarit entier. Un
médecin qui règle une deuxième base recopie donc un gabarit complet puis élague,
ou ressaisit vingt variables par bloc. copy_template_fields est déjà le point de
copie unique des six voies de recopie de version : l'import est une variante
restreinte de cette fonction, pas une mécanique neuve.

OBJECTIF.

1. Migration horodatée additive. Deux colonnes de provenance sur
   template_section : source_template_version_id (FK vers template_version,
   on delete set null) et source_section_key, nulles pour tout l'existant.
   copy_template_fields les recopie telles quelles, pour qu'une version suivante
   conserve la provenance de son bloc. Personne ne les lit en v1 : elles sont là
   parce qu'elles seraient irrécupérables après coup.
2. public.preview_template_section_import(p_source_version_id,
   p_source_section_key, p_target_version_id, p_reuse_field_keys text[]) :
   LECTURE SEULE, renvoyant le rapport jsonb du §4.1. Un test prouve qu'elle
   n'écrit rien, en comparant les compteurs de lignes avant et après.
3. public.import_template_section(mêmes arguments) : écrit dans UNE transaction et
   REVALIDE tout. Elle ne reçoit pas le rapport de prévisualisation en argument et
   ne lui fait jamais confiance.
4. Ce qui est copié : la section racine en fin de version, puis renumérotation par
   normalize_template_section_order ; ses sous-sections résolues EN DEUX PASSES
   par section_key ; les variables du bloc et de ses sous-sections ; les règles
   dont TOUTES les clés citées — if.field, then.field, then.section —
   appartiennent au bloc. Réutilise la liste de colonnes de copy_template_fields
   plutôt que d'en écrire une seconde : c'est exactement le défaut discret que sa
   centralisation avait été faite pour empêcher.
5. Ce qui n'est JAMAIS copié : la règle d'activation du bloc — son `if` nomme un
   pilote du tronc commun de la SOURCE —, toute règle citant une clé extérieure au
   bloc, et diagnosis_configuration de la cible. Le rapport décrit la règle
   d'activation non copiée : c'est la matière de L60.
6. Les douze refus typés du §4.4, un code stable par cas. IMPORT_TARGET_IN_USE est
   structurant : guard_validation_rule_inuse interdit d'écrire une règle sur une
   version portant déjà un patient ou une rencontre, donc un import y produirait
   un demi-bloc silencieux. Refuse, et laisse l'utilisateur créer la version
   suivante par le chemin qui existe déjà. Ne crée jamais cette version toi-même :
   changer la version d'un jeu de variables n'est pas une décision d'import.
7. Verrou de version (lock_template_section_version ou équivalent) AVANT toute
   lecture décisionnelle : deux imports concurrents du même bloc ne doivent pas
   réussir tous les deux sur des lectures périmées. assert_visibility_acyclic est
   rejouée sur la cible avant le commit.
8. ACL : source contrôlée par can_read_template, cible par owns_template. Revoke
   puis grant explicites, fonctions privilégiées justifiées et inventoriées comme
   partout ailleurs dans le dépôt.

À VÉRIFIER, PAS À SUPPOSER : la définition COURANTE de copy_template_fields
(20260906061539) et la liste exacte de ses colonnes ; le trigger de
synchronisation du miroir template_field.section, que l'import ne doit pas
court-circuiter ; et le fait que guard_template_field_update n'interdit que les
MODIFICATIONS de variable, pas les ajouts.

SÉCURITÉ DES DONNÉES : migration additive et DORMANTE — aucune interface ne
l'appelle à ce stade ; aucune migration appliquée n'est modifiée ; aucune donnée
clinique réécrite ; aucune base existante ne change d'apparence au déploiement.

COUVERTURE EXIGÉE : les onze points du §9.1. En particulier un test par code de
refus ; la réutilisation compatible, incompatible, et enfermée dans un autre bloc ;
l'échec en cours d'import ne laissant aucune section, variable ni règle partielle ;
la provenance conservée par les six voies de recopie.

TERMINÉ SIGNIFIE : import et prévisualisation bornés et sûrs sous concurrence, douze
refus typés atteignables par un test, aucune règle extérieure copiée, provenance
posée et transportée, tests ciblés verts, npm run schema puis schema:check passés
après inspection du snapshot. Ne committe, ne pousse et ne déploie rien sans
demande explicite.
```

---

## ~~L59 — Blocs réutilisables : choisir un bloc dans l'éditeur~~ — implémenté localement

> Ne pas relancer ce prompt : la fiche de spécification consigne l'interface et ses limites de
> preuve actuelles.

```
NE LANCE PAS CE LOT AVANT QUE L58 SOIT FUSIONNÉ : il appelle ses deux fonctions.
NE LE LANCE JAMAIS EN MÊME TEMPS QUE L41 — tous deux ouvrent
src/screens/staff/TemplateVersionEditor.tsx.

Lis les instructions du dépôt, puis le §5 de docs/spec-blocs-reutilisables.md.
Pose-moi tes questions AVANT de commencer.

CONTEXTE. L58 a livré l'import côté base, dormant : aucune interface ne l'appelle.
Ce lot le rend utilisable sans rien changer à sa sémantique. L'éditeur de version
est partagé par l'administrateur et par le médecin sur le gabarit de sa base
(BaseTemplateEditor) : la commande doit fonctionner dans les deux contextes, avec
exactement les mêmes gardes serveur.

OBJECTIF.

1. Une fonction de lecture stable security invoker listant, par version LISIBLE,
   ses blocs racines avec le nombre de variables portées, sous-sections comprises.
   La RLS filtre naturellement ; aucune permission nouvelle. Ne recoupe pas toutes
   les versions côté client : ce serait N+1 sur un catalogue qui grandit avec
   l'usage.
2. Commande « Importer un bloc » à côté de « Ajouter une section », rendue
   seulement quand la version est éditable.
3. Aperçu avant écriture : variables du bloc, nombre de règles internes, règle
   d'activation NON copiée, et rapport de conflits de
   preview_template_section_import. Aucune écriture avant confirmation.
4. Résolution des conflits, clé par clé. Une seule proposition : réutiliser la
   variable déjà présente — et SEULEMENT si le serveur l'a jugée compatible et
   située dans le tronc commun. Sinon, énonce la clé, où vit la variable et la
   raison du refus. Aucun renommage automatique, jamais : sexe_2 détruit la
   comparabilité entre bases, qui est la raison d'être du produit.
5. AVERTISSEMENT OBLIGATOIRE avant confirmation : si le bloc porte des variables
   required et qu'aucune règle ne l'active, elles deviendront obligatoires POUR
   TOUS LES PATIENTS tant que le bloc n'est pas conditionné. Dis-le avant ; ne le
   laisse pas découvrir au premier formulaire.
6. Traduire les douze codes de refus de L58 en messages compréhensibles, fr et en.
   Clés ajoutées à la FIN de chaque section de messages.
7. Après succès : compte rendu reprenant le rapport, bloc visible en fin de
   version, et passage à l'activation proposé — c'est le point d'entrée de L60.

À VÉRIFIER, PAS À SUPPOSER : qu'un double clic ne produit pas deux imports ; et
que le cache de version de src/data/templates.ts est vidé après un import, comme
après toute autre écriture de gabarit.

SÉCURITÉ DES DONNÉES : aucune migration. L'interface ne contourne aucune garde et
n'anticipe aucun refus : elle affiche ce que le serveur répond.

COUVERTURE EXIGÉE : le §9.2 pour L59, plus la version non éditable (commande
absente) et le catalogue vide (état vide explicite, pas un écran blanc).

TERMINÉ SIGNIFIE : un bloc de vingt variables est inséré en une opération depuis
un autre gabarit lisible, conflits rendus clé par clé, avertissement required
affiché quand et seulement quand il s'applique, douze messages d'erreur traduits,
typecheck, lint et tests ciblés verts. Ne committe, ne pousse et ne déploie rien
sans demande explicite.
```

---

## ~~L60 — Blocs réutilisables : reconnexion de la règle d'activation~~ — implémenté localement

> Ne pas relancer ce prompt : L60 utilise désormais le chemin de règles existant ; conserver ce
> principe et diagnostiquer un défaut réel avant toute modification.

```
NE LANCE PAS CE LOT AVANT QUE L59 SOIT FUSIONNÉ : il part du rapport d'import.
NE LE LANCE JAMAIS en même temps qu'un lot qui écrit dans le moteur de règles.

Lis les instructions du dépôt, puis le §6 de docs/spec-blocs-reutilisables.md et
le §3 de docs/spec-collecte-diagnostique.md sur le pilote diagnostique. Pose-moi
tes questions AVANT de commencer.

CONTEXTE. Un bloc importé arrive SANS sa règle d'activation : celle-ci nomme un
pilote du tronc commun de la source, qui n'existe pas forcément dans la cible. Le
rapport d'import la décrit. Ce lot propose de la recréer, et seulement quand c'est
réellement sûr. C'est le seul endroit du chantier qui touche au réglage L55, et
donc celui où le temps gagné est le plus visible.

OBJECTIF.

1. Contrôles de compatibilité, TOUS exigés avant de proposer quoi que ce soit : la
   cible possède une variable de même field_key, même scope, même type et même
   is_multiple ; elle est dans le tronc commun ; elle n'est pas elle-même masquée ;
   pour un pilote terminology, la terminologyReleaseId est identique ; chaque code
   cité existe dans la release ou dans les options de la variable.
2. Si tout est réuni, créer la règle PAR LE CHEMIN DE RÈGLES EXISTANT, avec ses
   contrôles de forme, d'acyclicité et l'ordre visibilité-puis-obligation. Aucun
   chemin d'écriture parallèle, aucune RPC nouvelle qui contournerait une garde.
3. Sinon, nommer la condition qui manque — pas un message générique — et renvoyer
   vers le constructeur de règles pour choisir un autre pilote.
4. Un refus laisse le bloc VISIBLE SANS CONDITION : rien n'est masqué, rien n'est
   effacé, et l'avertissement required de L59 reste affiché tant qu'aucune règle ne
   porte le bloc.

À VÉRIFIER, PAS À SUPPOSER : qu'une release terminologique différente est bien
refusée par les gardes de L55 (DIAGNOSIS_RELEASE_MISMATCH) et pas seulement par
ton contrôle côté client. Le serveur reste le garant ; l'interface ne fait
qu'éviter un aller-retour inutile.

SÉCURITÉ DES DONNÉES : aucune migration attendue. Si tu penses en avoir besoin,
dis-le et arrête-toi : cela signifierait que le chemin de règles existant ne suffit
pas, ce qui est une décision à prendre, pas un détail d'implémentation.

COUVERTURE EXIGÉE : le §9.2 pour L60 — proposition affichée seulement si toutes
les compatibilités sont réunies, release différente refusée avec le motif exact,
code absent de la release refusé, création par le chemin existant, refus laissant
le bloc visible sans condition.

TERMINÉ SIGNIFIE : un bloc importé est activable en un geste quand la cible s'y
prête, le motif exact est donné sinon, aucune règle n'est écrite hors du chemin
existant, typecheck, lint et tests ciblés verts. Ne committe, ne pousse et ne
déploie rien sans demande explicite.
```

---

## ~~L2 — Formulaires patient : sections~~ — livré

> **Livré** le 2026-07-28 (PR #89). **Ne pas relancer ce prompt.**

```
Tu reprends un correctif sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L2) et docs/idees-post-readiness.md (défaut D4).

PÉRIMÈTRE — src/screens/member/NewPatient.tsx et src/screens/member/EditPatient.tsx.

Les variables d'une rencontre sont regroupées par section (clinique, biologie,
paraclinique) ; les variables permanentes du patient ne le sont pas — elles
arrivent en liste plate. L'incohérence se voit dès qu'une base a plus de quelques
variables, et elle gêne particulièrement les études transversales, où presque
tout est porté par la fiche patient.

Le regroupement existe déjà, écrit dans src/screens/member/EncounterFields.tsx :
reprends-le plutôt que d'en écrire un second. N'affiche que les sections non
vides.

Ajoute un test web qui vérifie le regroupement et l'absence des sections vides.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — ordre des
sections, sort des variables sans section, faut-il factoriser le regroupement
dans un composant commun. Ne code rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : `vercel.json` porte
`git.deploymentEnabled: false`. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur `staging`, puis sur `production` en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le correctif est en production et tu l'as vérifié en
regardant l'application déployée. Tu ne t'arrêtes pas avant. Si une commande
t'est refusée par ton environnement, donne-la-moi telle quelle plutôt que de
chercher un contournement.

Ne touche à aucun fichier hors de ce périmètre — en particulier PAS
EncounterFields.tsx, que le lot L4 modifie en parallèle. Si tu dois y toucher,
demande-moi d'abord. Clés i18n : à la FIN de chaque section de messages.ts.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L4 — Soupape sur le champ de terminologie~~ — **livré le 2026-08-13**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L4) et docs/idees-post-readiness.md (idée 6).

CONTEXTE. Une « soupape » existe déjà pour les listes contrôlées : quand la
valeur voulue n'est pas dans la liste, l'utilisateur peut la proposer. Le point
essentiel, décidé par le porteur : la proposition n'est JAMAIS écrite dans le
champ lui-même — elle part dans un champ compagnon, pour que la variable
contrôlée reste exploitable en analyse. Implémentation actuelle :
- src/screens/member/ChoiceWithProposal.tsx (le composant)
- src/domain/proposalField.ts (PROPOSAL_SUFFIX = '_autre', makeProposalField,
  qui ne rend jamais le champ compagnon obligatoire)
- src/screens/staff/FieldForm.tsx (activation à la création d'une variable)

PÉRIMÈTRE. Étendre cette soupape au type `terminology`, aujourd'hui non couvert :
un diagnostic absent du référentiel ne peut pas être signalé. La saisie de
terminologie se fait dans src/screens/member/TerminologyInput.tsx.

Contrainte non négociable : la proposition ne doit rien écrire dans le champ de
terminologie. Le serveur refuserait de toute façon — assert_data_valid n'accepte
qu'un couple {code, label} sélectionnable — mais l'interface ne doit même pas
l'essayer.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : `vercel.json` porte
`git.deploymentEnabled: false`. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur `staging`, puis sur `production` en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : la fonctionnalité est en production et tu l'as essayée sur
l'application déployée. Tu ne t'arrêtes pas avant. Si une commande t'est refusée
par ton environnement, donne-la-moi telle quelle plutôt que de chercher un
contournement.

Ne touche pas à src/data/terminologyCache.ts (lot L13) ni à BaseHome.tsx (L1).
Clés i18n : à la FIN de chaque section de messages.ts.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L5 — Constructeur de règles de cohérence~~ — livré

> **Livré** le 2026-07-28 (PR #91). **Ne pas relancer ce prompt.**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L5) et docs/idees-post-readiness.md (idée 7).

PROBLÈME. Pour poser une règle de cohérence sur une base, l'utilisateur doit
taper du JSON à la main. src/screens/staff/RuleForm.tsx ligne 6 donne le ton :

  {"operator":"greater_or_equal","left_field":"discharge_date",
   "right_field":"admission_date"}

Le produit s'adresse à des médecins-chercheurs. Cette zone est illisible pour
eux, et c'est pourtant là que se joue la qualité des données.

PÉRIMÈTRE. Remplacer la saisie libre par un assemblage guidé — choisir un
opérateur, puis les variables concernées, dans des listes. Les opérateurs
autorisés sont définis dans src/domain/templateRules.ts.

Deux contraintes :
- la sortie doit rester exactement le même JSON qu'aujourd'hui, pour ne rien
  casser des règles déjà enregistrées ;
- `parseRule` reste la validation côté client ; le serveur demeure la source de
  vérité. Ne déplace aucun contrôle vers l'interface seule.

Prévois une porte de sortie pour les cas non couverts par l'assemblage guidé.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — notamment
la formulation des opérateurs en langage clinique, et s'il faut garder l'accès au
JSON brut. Ne code rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : `vercel.json` porte
`git.deploymentEnabled: false`. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur `staging`, puis sur `production` en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : la fonctionnalité est en production et tu as créé une vraie
règle depuis l'application déployée pour le vérifier. Tu ne t'arrêtes pas avant.
Si une commande t'est refusée par ton environnement, donne-la-moi telle quelle
plutôt que de chercher un contournement.

Clés i18n : à la FIN de chaque section de messages.ts.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L6 — Finition de l'interface : présence, rythme et densité~~ — livré le 2026-08-09

Livré en deux temps : « Améliore et harmonise tous les écrans » (PR #122) puis « Finalise
l'accessibilité mobile » (PR #125). Composant `Checkbox` commun créé, zone de profil refondue,
squelettes généralisés, densité et gabarits repris sur une trentaine d'écrans. **Ne pas
relancer ce prompt** — il est conservé parce que c'est lui qui a produit le lot, et qu'il sert
de modèle pour un chantier d'interface transversal.

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L6) et docs/idees-post-readiness.md (idée 10).

MISSION. La base fonctionnelle est bonne, mais l'interface manque de présence et
reste trop chargée, sur mobile comme sur ordinateur. L'objectif n'est pas de
« refaire le design » : rends les informations importantes immédiatement lisibles,
allège les écrans les plus denses et installe des règles visuelles cohérentes.
Préserve les parcours, les droits, les données, les libellés métier et les
comportements existants.

ATTENTION : ce lot est transversal et touche des composants partagés ainsi que
plusieurs écrans. Il doit tourner SEUL. Avant toute écriture, inspecte `git
status`, les worktrees et les fichiers déjà modifiés ; vérifie avec moi qu'aucun
autre chantier ne risque de toucher les mêmes surfaces.

PÉRIMÈTRE — quatre axes cohérents, à vérifier dans le code courant avant de les
modifier.

1. PROFIL ET HIÉRARCHIE DANS LE MENU

   Dans `src/components/AppShell.tsx`, autour de la ligne 170, le bloc nom + rôle
   n'a ni fond ni bordure, alors que le bloc thème/langue juste au-dessus porte
   une séparation. En thème clair, le rôle gris se perd. C'est pourtant la
   réponse à « qui suis-je, avec quels droits ? », essentielle dans une
   application où le rôle détermine ce qui est visible.

   Donne à ce bloc une assise visuelle légère et cohérente avec les primitives
   existantes : fond discret, séparation ou bordure, contraste suffisant et rôle
   lisible comme une information portante. Le résultat doit rester sobre en
   clair comme en sombre, sans faire croire à une action cliquable s'il n'en est
   pas une.

2. CASES À COCHER COHÉRENTES ET ACCESSIBLES

   Les cases à cocher natives du système sont aujourd'hui disséminées dans les
   écrans. Recense leur nombre et leurs contextes dans l'état courant — les
   comptes historiques ne remplacent pas cet inventaire — puis crée un composant
   réutilisable et remplace les occurrences dans le périmètre vérifié.

   Le composant doit préserver les labels associés, la sémantique native, le
   clavier, lecteur d'écran, états coché/non coché/indéterminé si un appelant en
   a besoin, état désactivé et validation existante. Il doit fournir une cible
   tactile confortable (au moins 44 × 44 px pour la zone interactive ou son
   label), un focus visible et un rendu cohérent en clair et sombre. Ne simule
   pas une case par un `div` et ne déplace pas la logique métier ou les droits
   dans ce composant de présentation.

3. RETOURS D'ÉTAT UTILES, SANS DÉCORATION

   L'application utilise peu ses composants de chargement : `Skeleton` et
   `SkeletonList` existent déjà dans `src/components/Skeleton.tsx`. Repère les
   écrans du périmètre qui affichent encore un texte de chargement ou une zone
   vide, puis applique les squelettes là où ils expliquent réellement l'attente,
   en particulier dans un pilote représentatif avant généralisation.

   Ajoute seulement les transitions CSS qui confirment une action ou expliquent
   un changement d'état : retour pressé/focus d'un bouton, apparition discrète
   d'une liste une fois chargée, confirmation brève après un enregistrement,
   ouverture et fermeture d'un panneau. Réutilise les mécanismes de notification
   et les classes existants avant d'en créer de nouveaux. Aucune bibliothèque
   d'animation, aucune animation d'entrée systématique des cartes, aucun effet
   permanent, aucune animation qui ralentit la saisie. Toutes les animations
   ajoutées doivent être neutralisées par `prefers-reduced-motion`.

4. DENSITÉ, GABARITS ET COHÉRENCE DES ÉCRANS

   Les écrans paraissent surchargés et leurs éléments n'ont pas de gabarit
   homogène : tailles de cartes et de statistiques du tableau de bord, boutons,
   tableaux de bases, blocs d'actions, espacements et titres varient sans règle
   visible. Examine les composants et écrans réellement concernés, en vue mobile
   et bureau, puis établis un petit système de règles réutilisables à partir des
   primitives déjà présentes (`card`, `surface-muted`, boutons, échelles Tailwind
   ou CSS du projet). N'introduis pas un nouveau design system ni une couche de
   composants abstraits sans besoin démontré.

   Applique ce système seulement aux surfaces représentatives et chargées du
   périmètre L6, notamment le tableau de bord et les vues de base si elles sont
   confirmées par l'inspection. Les priorités sont :
   - une hiérarchie claire entre information principale, informations secondaires
     et actions ;
   - des tailles, hauteurs, alignements et espacements cohérents pour les cartes,
     statistiques, boutons, tableaux et en-têtes comparables ;
   - moins de bruit permanent : actions secondaires regroupées ou visuellement
     reculées, sans les cacher ni en dégrader la découvrabilité ;
   - des tableaux utilisables sur petit écran (lecture, défilement et actions
     accessibles) sans réduire le texte à une taille illisible ;
   - aucun contenu clinique important masqué, tronqué sans moyen de le lire, ni
     action critique reléguée hors du flux.

   Ne fais pas une correction cosmétique écran par écran. Corrige d'abord les
   primitives ou règles communes qui causent les incohérences, puis applique-les
   aux écrans pilotes. Si une uniformisation exige de modifier un écran hors du
   périmètre inspecté ou de changer un parcours métier, arrête-toi et demande mon
   accord avant de l'élargir.

MÉTHODE ET PREUVE ATTENDUE.

1. Commence par un diagnostic bref et concret : inventaire des cases à cocher,
   écrans denses, chargements, primitives réutilisables et éventuels conflits de
   travail. Ne présume pas que les décomptes ou lignes documentés sont encore à
   jour.
2. Propose un pilote visuel limité mais représentatif (profil/menu, un écran de
   permissions avec cases actives et désactivées, un chargement, et un écran
   dense tel que le tableau de bord ou une base). Montre précisément les fichiers
   et règles que tu comptes modifier, ainsi que ce qui restera explicitement hors
   périmètre.
3. AVANT DE COMMENCER À CODER, pose-moi toutes les questions réellement
   bloquantes et attends mes réponses. Ne crée ni branche, ni fichier, ni
   modification, ni commit avant cet accord. Après accord sur le pilote, réalise
   le pilote, démontre-le, puis demande l'accord avant toute généralisation aux
   autres écrans.
4. Ajoute des tests web ciblés là où le comportement est automatisable :
   association label/case, navigation clavier et état désactivé ; présence des
   structures de chargement ; états ou classes qui garantissent la réduction des
   animations. Les appréciations de densité et de rendu ne se déduisent pas de
   jsdom : vérifie-les visuellement sur les largeurs mobile et bureau, dans les
   thèmes clair et sombre, avec des données fictives représentatives.

CRITÈRES D'ACCEPTATION.

- Le profil est repérable, contrasté et sobre dans les deux thèmes ; son rôle est
  lisible et ne ressemble pas à une action.
- Toutes les cases natives recensées dans le périmètre utilisent le composant
  partagé, sans régression de formulaire, de clavier, d'accessibilité ou d'état
  désactivé.
- Les chargements et changements d'état importants donnent un retour perceptible
  mais non décoratif ; `prefers-reduced-motion` est couvert et aucune dépendance
  d'animation n'est ajoutée.
- Les écrans pilotes sont sensiblement moins denses et plus cohérents à 320–375
  px comme sur bureau : gabarits comparables, actions hiérarchisées, tableaux
  lisibles et aucune information ou action clinique critique perdue.
- Les captures ou observations de vérification montrent chaque état pertinent :
  clair/sombre, mobile/bureau, focus clavier, case désactivée, chargement et
  panneau ouvert si modifié.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : `vercel.json` porte
`git.deploymentEnabled: false`. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur `staging`, puis sur `production` en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : les changements sont en production et tu les as regardés sur
l'application déployée, dans les deux thèmes (clair et sombre). Tu ne t'arrêtes
pas avant. Si une commande t'est refusée par ton environnement, donne-la-moi
telle quelle plutôt que de chercher un contournement.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L7 — Protections de branche (B7)~~ — livré le 2026-08-01

Prompt conservé pour mémoire. **Ne pas le relancer.**

```
Tu reprends le dernier bloquant de gouvernance du projet MedData
(registre-clinique). Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L7) et cherche B7 dans le dossier de readiness sous docs/.

CONTEXTE. B7 était en pause parce que les règles de protection de branche étaient
payantes sur dépôt privé. Le dépôt est passé public le 2026-07-28 : elles sont
désormais gratuites. Depuis le 26 juillet, la discipline « CI verte avant
fusion » est tenue à la main ; il s'agit de la remplacer par un mécanisme
technique.

PÉRIMÈTRE. Aucun fichier de code n'est modifié. Ce lot peut donc tourner en
parallèle de n'importe quel autre.

À faire :
- activer les protections sur main ET develop (pull request obligatoire, checks
  de CI exigés, pas de force-push) ;
- vérifier avec `npm run github:controls:verify`, qui existe déjà, et corriger si
  le script attend autre chose que ce que tu as posé ;
- consigner la preuve dans le dossier de readiness, au format des preuves
  existantes (B1, B3, B4, B8, B9) ;
- marquer B7 fermé.

Attention : une fois les protections actives, tu ne pourras plus fusionner sans
CI verte. C'est le but. Vérifie que le circuit branche -> develop -> main
fonctionne encore après activation, en conditions réelles.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — quels
checks rendre obligatoires, faut-il exiger une revue, faut-il inclure les
administrateurs. Ne modifie rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à modifier la configuration GitHub du dépôt, à
committer et pousser la preuve, et à mener le circuit jusqu'à main, sans me
redemander à chaque étape.

TERMINÉ SIGNIFIE : les protections sont actives, vérifiées par le script, la
preuve est consignée, B7 est fermé, et tu as confirmé qu'une pull request ne peut
plus être fusionnée avec une CI rouge. Tu ne t'arrêtes pas avant. Si une commande
t'est refusée par ton environnement, donne-la-moi telle quelle plutôt que de
chercher un contournement.
```

---

## ~~L8 — Suppression et restauration de bases (P2)~~ — livré le 2026-08-01

Livré par la PR #116 : RPC de restauration (`20260801140238_restore_deleted_base.sql`),
corbeille et geste de restauration dans `Dashboard.tsx` et `BaseHome.tsx`, entrée ajoutée à
`security-definer-allowlist.json`, tests base et web. Prompt conservé pour mémoire. **Ne pas le
relancer.**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L8) et la fiche P2 dans docs/suivi-execution-feuille-route.md.

Ce lot touche la base de données : charge la Skill meddata-db-safety et
applique-la.

CONTEXTE. La fonction serveur `soft_delete_base` existe déjà, complète et
sécurisée — voir supabase/migrations/20260616096000_soft_delete_base.sql. Il
manque la fonction de restauration et toute l'interface. Aujourd'hui, une base
créée par erreur ne peut pas être retirée par son propriétaire.

PÉRIMÈTRE :
- une RPC de restauration, symétrique de la suppression, avec les mêmes
  contrôles d'autorisation ;
- l'interface : suppression depuis src/screens/member/BaseHome.tsx, et un endroit
  où retrouver et restaurer une base supprimée ;
- les tests RLS correspondants dans test/.

RÈGLES ABSOLUES :
- ne modifie JAMAIS une migration existante : crée une nouvelle migration
  horodatée, additive, compatible avec les données en place ;
- la base et l'autorisation serveur sont la source de vérité. Ne déplace ni RLS,
  ni idempotence, ni contrôle de concurrence vers l'interface ;
- un lot qui ajoute une migration doit lancer `npm run schema`, `npm run build`
  et `npm run manifest` avant de fusionner — sans quoi la release coordonnée
  échouera sur un instantané de schéma périmé. C'est déjà arrivé.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — qui a le
droit de supprimer, qui a le droit de restaurer, délai avant purge définitive,
que devient une base supprimée pour ceux à qui elle était partagée. Ne code rien
tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner, promouvoir jusqu'à main, ET à appliquer la
migration sur le cloud — staging d'abord, production ensuite, via la release
coordonnée du projet. Tu n'as pas besoin de me redemander à chaque étape.

CONDITIONS :
- la CI doit être verte. Si elle est rouge, tu corriges la cause — tu ne
  fusionnes pas, et tu ne désactives pas le contrôle ;
- la production passe APRÈS un staging réussi. Ne court-circuite pas cet ordre :
  c'est ce qui a rattrapé une erreur de séquence par le passé.

TERMINÉ SIGNIFIE : la migration est appliquée en production, l'interface est
déployée, et tu as supprimé puis restauré une base de test sur l'application
déployée pour le vérifier. Tu ne t'arrêtes pas avant. Si une commande t'est
refusée par ton environnement — c'est fréquent sur les opérations destructrices —
donne-moi le SQL et la commande exacts plutôt que de chercher un contournement.

Rappel : uniquement des données fictives. Ne touche pas à BaseHome.tsx si le lot
L1 est en cours ; demande-moi.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L9 — Modèle d'observation d'une base~~ — livré le 2026-08-01

Le prompt ci-dessous est conservé pour mémoire. L9 a été validé en staging et sur la cible
technique production avec une base transverse fictive et une base longitudinale existante.
**Ne pas le relancer.**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L9) et docs/idees-post-readiness.md (idée 8), qui contient le cadrage.

ATTENTION : ce lot touche une migration et trois écrans. Il doit tourner SEUL, et
APRÈS le lot L2 (sections dans les formulaires patient), qui lui sert de
préalable. Vérifie avec moi que L2 est fusionné avant de commencer.

Ce lot touche la base de données : charge la Skill meddata-db-safety.

PROBLÈME, tel que le porteur l'a formulé. Chaque base impose aujourd'hui un suivi
longitudinal : un patient, puis des rencontres. Or la plupart des études sont
transversales — une observation, une fois. L'utilisateur doit alors créer une
rencontre unique et factice, ce qui est un contournement, pas un usage.

PÉRIMÈTRE. Rendre le modèle d'observation explicite au niveau de la base :
étude transversale, suivi répété, ou registre d'événements. En mode transversal,
masquer la notion de portée et l'ajout de rencontre, et présenter un formulaire
unique correctement sectionné.

Fichiers concernés : une migration additive, src/screens/member/NewPatient.tsx,
src/screens/staff/FieldForm.tsx, src/screens/member/BaseHome.tsx.

RÈGLES ABSOLUES :
- ne modifie JAMAIS une migration existante : nouvelle migration horodatée,
  additive, compatible avec les bases DÉJÀ créées — elles doivent continuer de
  fonctionner exactement comme avant ;
- lance `npm run schema`, `npm run build` et `npm run manifest` avant de
  fusionner ;
- ne casse aucune interface existante.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — le modèle
est-il choisi à la création et figé ensuite, ou modifiable ; que devient une base
existante ; les trois modes suffisent-ils. Ne code rien tant que tu n'as pas mes
réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner, promouvoir jusqu'à main, ET à appliquer la
migration sur le cloud — staging d'abord, production ensuite, via la release
coordonnée. Tu n'as pas besoin de me redemander à chaque étape.

CONDITIONS :
- la CI doit être verte. Si elle est rouge, tu corriges la cause ;
- la production passe APRÈS un staging réussi.

TERMINÉ SIGNIFIE : la migration est en production, l'interface est déployée, et
tu as créé une base transversale ET vérifié qu'une base longitudinale existante
fonctionne toujours, sur l'application déployée. Tu ne t'arrêtes pas avant. Si
une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L10 — Comptes de mission (P4)~~ — livré le 2026-07-29

Prompt conservé pour mémoire. **Ne pas le relancer.** Le rôle a depuis été vérifié à la main de
bout en bout (2026-08-09) : la chaîne fonctionne, mais quatre écarts ont été trouvés et sont
traités par **L15** et **L16** ci-dessous — cf.
[`chantiers-interactions-comptes.md`](chantiers-interactions-comptes.md).

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/spec-comptes-mission.md
IN EXTENSO — la conception est déjà faite, ne la refais pas — et
docs/lots-paralleles.md (section L10).

Ce lot touche la base de données et une Edge Function : charge la Skill
meddata-db-safety.

BESOIN. Un médecin confie la saisie d'UNE base à un étudiant, pour une durée
limitée, révocable.

DÉCISION DÉJÀ PRISE, ne la rouvre pas : l'étudiant CRÉE des patients, en création
minimale, et n'accède JAMAIS à l'identité nominative. Il écrit donc dans
`patient` et `encounter`, jamais dans `patient_identity`. C'est cette exclusion
qui rend la permission acceptable — le saisisseur alimente le registre sans
savoir de qui il s'agit. Toute proposition qui affaiblit ce point est à écarter.

CE QUI EXISTE DÉJÀ : `base_access`, les invitations expirables, la révocation,
l'audit. Ne les réinvente pas.

CE QUI MANQUE : un rôle global dédié, une permission de création séparée, une
expiration d'accès, et une Edge Function d'invitation idempotente.

CINQ DÉCISIONS SECONDAIRES restent ouvertes en section 12 de la spec (durée
maximale, lecture d'identité sur option, upload de documents, délai de purge, nom
du rôle). Chacune a une recommandation. Pose-les-moi au début — elles ne bloquent
pas le démarrage, mais je veux trancher avant que tu écrives la migration.

RÈGLES ABSOLUES :
- nouvelle migration horodatée, additive ; ne modifie JAMAIS une migration
  existante ;
- les tests RLS de la section 10 de la spec sont exigés, pas optionnels : un
  compte de mission qui accède à l'identité, ou à une base qui n'est pas la
  sienne, doit être refusé PAR LA BASE, pas par l'interface ;
- lance `npm run schema`, `npm run build`, `npm run manifest` et
  `npm run release:edge:check` avant de fusionner ;
- aucun secret, aucune clé service_role côté frontend ou dans les logs.

AVANT DE COMMENCER : pose-moi les cinq décisions ouvertes, plus toutes les
questions dont tu as besoin. Ne code rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner, promouvoir jusqu'à main, à déployer l'Edge
Function, ET à appliquer la migration sur le cloud — staging d'abord, production
ensuite, via la release coordonnée. Tu n'as pas besoin de me redemander à chaque
étape.

CONDITIONS :
- la CI doit être verte. Si elle est rouge, tu corriges la cause ;
- la production passe APRÈS un staging réussi.

TERMINÉ SIGNIFIE : la migration et l'Edge Function sont en production,
l'interface est déployée, et tu as créé un compte de mission de test, vérifié
qu'il peut saisir sur sa base, qu'il ne voit aucune identité, qu'il ne voit pas
les autres bases, et que la révocation fonctionne. Tu ne t'arrêtes pas avant. Si
une commande t'est refusée, donne-la-moi telle quelle.

Rappel : uniquement des données fictives.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L11 — Observabilité des erreurs (P3)~~ — **livré et promu sur `main`**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-observabilite-erreurs.md IN EXTENSO — la conception est déjà faite — et
docs/lots-paralleles.md (section L11).

Ce lot touche la base de données : charge la Skill meddata-db-safety.

PROBLÈME. Les plantages d'écran sont captés localement par
src/components/ErrorBoundary.tsx, mais RIEN ne remonte au porteur : si un
utilisateur rencontre une erreur, personne ne l'apprend. Les erreurs
d'arrière-plan ne sont pas captées du tout.

PÉRIMÈTRE, dans l'ordre : un filet global, un puits interne respectueux de la vie
privée, puis un écran « État du système » réservé à l'administration.

CONTRAINTE CENTRALE, non négociable : aucune donnée médicale, aucune donnée
identifiante, aucun secret et aucune erreur interne brute ne doit se retrouver
dans le journal d'erreurs. C'est un journal d'incidents, pas un journal de
contenu. Traite cette contrainte comme la partie difficile du lot, pas comme une
formalité — c'est elle qui décide si la fonctionnalité est acceptable.

SEPT DÉCISIONS restent ouvertes dans la spec. Pose-les-moi au début.

DÉPENDANCE : l'alerte distante dépend du bloquant B5, encore ouvert. Les étapes
locales sont réalisables sans lui — fais-les, et arrête-toi proprement à la
frontière plutôt que d'anticiper.

RÈGLES ABSOLUES :
- nouvelle migration horodatée, additive ; ne modifie JAMAIS une migration
  existante ;
- lance `npm run schema`, `npm run build` et `npm run manifest` avant de
  fusionner.

AVANT DE COMMENCER : pose-moi les sept décisions ouvertes, plus toutes tes
questions. Ne code rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner, promouvoir jusqu'à main, ET à appliquer la
migration sur le cloud — staging d'abord, production ensuite, via la release
coordonnée. Tu n'as pas besoin de me redemander à chaque étape.

CONDITIONS :
- la CI doit être verte. Si elle est rouge, tu corriges la cause ;
- la production passe APRÈS un staging réussi.

TERMINÉ SIGNIFIE : la migration est en production, l'écran est déployé, et tu as
provoqué une erreur de test pour vérifier qu'elle remonte — ET vérifié, en
lisant l'enregistrement produit, qu'il ne contient aucune donnée sensible. Tu ne
t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L12 — Traitement des propositions~~ — **livré**

```
Tu reprends une dette du projet MedData (registre-clinique), déjà cloné dans le
répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L12).

CONTEXTE. Quand une valeur manque dans une liste contrôlée, l'utilisateur peut la
proposer : la soupape écrit sa proposition dans un champ compagnon, suffixé
`_autre` (voir src/domain/proposalField.ts et
src/screens/member/ChoiceWithProposal.tsx).

LA DETTE. Rien ne liste ces propositions à l'échelle d'une base. Elles dorment
dans les fiches individuelles, et personne ne peut décider de les promouvoir en
valeurs de la liste. La boucle d'amélioration annoncée quand la soupape a été
livrée n'existe donc pas.

PÉRIMÈTRE. Un écran qui parcourt les propositions non vides d'une base, les
regroupe par variable, et permet d'ouvrir la fiche correspondante. Lot de lecture
seule : la promotion d'une proposition en valeur de liste passe par l'éditeur de
variables existant, ne la duplique pas ici.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — où placer
l'écran, qui y a accès, faut-il pouvoir marquer une proposition comme traitée. Ne
code rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : `vercel.json` porte
`git.deploymentEnabled: false`. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur `staging`, puis sur `production` en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : l'écran est en production et tu l'as ouvert sur une base
contenant au moins une proposition, sur l'application déployée. Tu ne t'arrêtes
pas avant. Si une commande t'est refusée, donne-la-moi telle quelle.

Clés i18n : à la FIN de chaque section de messages.ts.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L13 — Rafraîchissement de la copie locale~~ — **livré**

```
Tu reprends une dette du projet MedData (registre-clinique), déjà cloné dans le
répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L13).

CONTEXTE. Le référentiel de terminologie peut être copié localement pour que la
recherche de diagnostic fonctionne sans réseau. La détection d'une copie périmée
existe déjà — `cacheIsCurrent` dans src/data/terminologyCache.ts, ligne 171 — et
une copie périmée est correctement IGNORÉE au profit du serveur : il n'y a donc
aucun risque de données fausses.

LA DETTE. Rien ne propose à l'utilisateur de mettre sa copie à jour. Il doit
deviner qu'il faut la retélécharger, et jusque-là il perd le bénéfice du hors
réseau sans savoir pourquoi.

PÉRIMÈTRE : src/data/terminologyCache.ts et
src/screens/member/TerminologyInput.tsx. Signaler la copie périmée et permettre
de la rafraîchir.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — faut-il
proposer, ou rafraîchir automatiquement ; où afficher le signal. Ne code rien
tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : `vercel.json` porte
`git.deploymentEnabled: false`. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur `staging`, puis sur `production` en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le correctif est en production et tu l'as vérifié sur
l'application déployée. Tu ne t'arrêtes pas avant. Si une commande t'est refusée,
donne-la-moi telle quelle.

Ne touche pas à TerminologyInput.tsx si le lot L4 est en cours : demande-moi
d'abord.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L14 — Chargement de la seule langue active (à lancer SEUL)~~ — **livré le 2026-08-18**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/lots-paralleles.md
(section L14) et la section « Lot L3 » de docs/suivi-execution-feuille-route.md,
qui explique pourquoi ce reliquat a été isolé.

ATTENTION : ce lot touche src/i18n/messages.ts, le fichier le plus conflictuel du
dépôt — presque tous les autres chantiers y ajoutent des lignes. Il doit tourner
SEUL. Vérifie avec moi qu'aucun autre lot n'est en cours avant de commencer.

PÉRIMÈTRE. Les traductions française et anglaise voyagent ensemble dans un
fichier de 98 Ko, téléchargé en entier quelle que soit la langue choisie. Ne
charger que la langue active. Fichiers : src/i18n/messages.ts et
src/i18n/useI18n.ts.

Contrainte : la bascule de langue doit continuer de fonctionner sans rechargement
de page, et sans écran vide pendant le chargement de la seconde langue.

Mesure attendue : donne le poids avant et après, et le nombre d'entrées du
précache avant et après, comme l'a fait le lot L3.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : `vercel.json` porte
`git.deploymentEnabled: false`. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur `staging`, puis sur `production` en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as basculé la langue
sur l'application déployée pour vérifier qu'aucune traduction ne manque. Un
découpage de traductions casse silencieusement : vérifie plusieurs écrans, pas
seulement l'écran de connexion. Tu ne t'arrêtes pas avant. Si une commande t'est
refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L15 — Comptes de mission : identifiant et mot de passe générés~~ — **livré le 2026-08-11**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/chantiers-interactions-comptes.md (chantier A, §2) et docs/edge-functions.md.

CONTEXTE. Le flux actuel d'invitation par e-mail a produit un compte sans mot de
passe durable lors du test du 2026-08-09. La décision produit est désormais
TRANCHÉE : tous les comptes de mission, même sans e-mail, reçoivent un
identifiant de connexion et un mot de passe GÉNÉRÉS. Le médecin les remet à
l'étudiant ; l'étudiant ne choisit pas son mot de passe initial.

PÉRIMÈTRE.

1. Remplacer le contrat Edge fondé sur l'e-mail, l'invitation et « resend » par
   la création puis la régénération explicite de justificatifs. Ne répare pas la
   redirection e-mail : ce circuit est remplacé pour le rôle `saisisseur`.
2. Générer côté serveur un identifiant unique et un mot de passe robuste. Si Auth
   nécessite une identité technique distincte, elle ne doit jamais être exposée
   à l'utilisateur ; jamais de secret d'administration dans le navigateur.
3. Afficher les deux éléments au médecin une seule fois, après création ou
   régénération confirmée. Ne les stocke, journalise ou audite jamais en clair.
4. Adapter la connexion pour saisir « Identifiant » et mot de passe, sans e-mail
   requis ; retirer les actions d'invitation/réinitialisation par e-mail de
   l'interface mission.
5. La régénération est une opération séparée, autorisée et auditée : elle rend
   les anciens justificatifs et sessions inutilisables. Une reprise automatique
   après réponse perdue ne crée pas un doublon ni un nouveau secret silencieux.

SÉCURITÉ. L'accès aux données reste décidé côté base/RLS par le rôle, la mission,
l'échéance et la révocation. Les tests doivent inclure l'absence de fuite de
secrets, l'unicité, les doublons/reprises, la régénération, les sessions
antérieures, l'expiration, la révocation et les refus inter-comptes.

AVANT DE COMMENCER : ne rouvre pas la décision identifiant/mot de passe générés
ni la règle « sans e-mail ». Pose seulement les questions techniques réellement
bloquantes et ne code rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main. En revanche tu ne modifies AUCUN secret ni paramètre cloud sans mon accord
explicite.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : sur la pile locale, le médecin crée un compte de mission sans
e-mail, relève une seule fois les deux justificatifs, puis l'étudiant se connecte
dans un second profil. Après régénération confirmée, l'ancien mot de passe et les
sessions antérieures sont refusés, le nouveau fonctionne, et aucune trace ne
contient le secret. Tu ne t'arrêtes pas avant. Si une commande t'est refusée,
donne-la-moi telle quelle.

Ce lot touche l'interface de gestion des comptes et la connexion : traite-le
SEUL, pas en parallèle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L16 — Compte de mission : écriture de l'identité et écarts d'interface (à lancer SEUL)~~ — **livré le 2026-08-11**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/chantiers-interactions-comptes.md §3 et §4 IN EXTENSO — l'analyse et la
décision sont déjà faites, ne les refais pas — et docs/spec-comptes-mission.md.

ATTENTION : ce lot touche une migration, des tests de base, la spécification et
cinq écrans. Il doit tourner SEUL. Vérifie avec moi qu'aucun autre chantier
n'est en cours avant de commencer.

RIEN N'EXISTE EN CODE. Une premiere implementation des points d'ecran avait ete
ecrite le 2026-08-09 puis EFFACEE le 2026-08-10 : elle datait d'avant que le
renversement ci-dessous ne soit tranche, et ne comportait aucun test. Ne va pas
la chercher. La specification de chaque correction est dans le registre, §3.1 a
§3.6 — c'est de la que tu pars.

DÉCISION DÉJÀ PRISE PAR LE PORTEUR, à mettre en oeuvre et non à rouvrir : le
compte de mission (rôle saisisseur) DOIT pouvoir écrire l'identité nominative
lorsque le médecin lui a accordé l'option can_view_identity à la création de la
mission. Motif : sans support papier stable, l'étudiant est la seule source de
l'identité au moment de l'inclusion ; l'exclusion détruit l'information au lieu
de la protéger. Cela couvre TOUTE la zone « Identité (zone restreinte) » : nom
complet, date de naissance, téléphone, adresse et identifiant externe — pas la
seule date de naissance. C'est un RENVERSEMENT assumé de la décision du 2026-07-28
consignée au §12 de la spec. L'option retenue est A (étendre la formule), pas B
(créer une écriture sans lecture) : les raisons sont au §4.5 du document.

PHASE 1 — BASE. Charge le skill meddata-db-safety, il est obligatoire ici.
Nouvelle migration horodatée, additive, qui redéfinit can_write_identity() :
branche médecin REPRISE À L'IDENTIQUE, branche saisisseur AJOUTÉE — accès actif,
non révoqué, non expiré, can_view_identity accordée et can_create_structured_data.
Ne modifie aucune migration existante. La RPC create_patient se débloque d'elle-
même puisqu'elle appelle déjà cette fonction.

CORRECTION APRÈS CRÉATION — exigence ajoutée le 2026-08-11. Écrire l'identité à
la création ne suffit pas : une erreur de nom, de date de naissance, de téléphone,
d'adresse ou d'identifiant externe doit pouvoir être corrigée. `update_patient`
ne porte que les données analytiques ; ne le détourne pas et ne rouvre pas les
policies d'écriture directe. Ajoute une RPC dédiée, auditée et avec verrou de
version, qui modifie la zone identité complète. Elle doit appliquer côté serveur
les règles exactes suivantes :
- médecin propriétaire : correction de l'identité des patients de sa base ;
- médecin collaborateur : seulement avec les droits identité ET édition ;
- saisisseur : seulement son propre patient, encore `draft`, mission active et
  option `can_view_identity` accordée ; jamais une fiche soumise ni celle d'autrui.

La correction garde un motif, une trace exploitable, et repasse par la protection
contre les doublons. Toute vérification d'autorisation, de statut, d'auteur et de
version est côté RPC : l'interface ne constitue jamais la barrière de sécurité.

PIÈGE À NE PAS MANQUER : is_medecin() exige profiles.global_role = 'medecin', ce
qu'un saisisseur ne satisfera JAMAIS. La branche saisisseur doit donc s'ajouter au
niveau supérieur, HORS de la conjonction « is_medecin() and ... ». Surtout, ne
relâche pas is_medecin() pour la branche médecin.

Puis : contrôle de l'allowlist SECURITY DEFINER. La nouvelle RPC de correction
doit recevoir une autorisation `EXECUTE` minimale et être ajoutée à l'inventaire
si nécessaire — CONFIRME-LE par npm run db:function-acl:verify, ne le suppose pas.

Puis : test/mission-accounts.test.ts. Le cas « il ne peut JAMAIS écrire l'identité »
devient « il ne peut écrire que si l'option lui a été accordée ». CONSERVE le cas
négatif sans option et le cas après échéance. Reprends aussi les assertions de
nullité des champs nominatifs après création et l'assertion can_write_identity =
false avec option. Ajoute les cas de correction des cinq champs d'identité par
le saisisseur sur son brouillon, puis les refus après soumission, expiration,
révocation, sur une fiche d'autrui et par écriture directe. Écris dans le commit
qu'il s'agit d'un retournement délibéré, pas d'une régression.

Puis : réécris §4, §9 et §12 de docs/spec-comptes-mission.md, en consignant la
raison du renversement. Ne te contente pas de retourner la ligne du tableau §4 :
la phrase du §12 « c'est cette exclusion qui rend la permission acceptable » doit
être remplacée par ce qui rend DÉSORMAIS la permission acceptable — option
décochée par défaut, justification obligatoire, journalisation, périmètre d'une
seule base, échéance. Retire l'encadré d'avertissement qui annonce le renversement,
il n'aura plus lieu d'être.

PHASE 2 — INTERFACE, seulement après la phase 1. L'ordre est impératif : sinon
l'écran proposerait une saisie que la base refuse encore.
- NewPatient.tsx : la section « Identité (zone restreinte) » devient conditionnée
  à canViewIdentity — masquée sans l'option, visible avec.
- PatientDetail.tsx et le parcours d'édition : proposer et enregistrer la
  correction de TOUTE la zone identité restreinte sur une fiche déjà créée. Ne pas
  faire croire qu'un bouton « Modifier » corrige une identité s'il ne modifie que
  les données analytiques. Le saisisseur ne voit cette action que sur son propre
  brouillon autorisé ; le médecin autorisé peut corriger les patients de la base.
- Applique les quatre corrections d'écran décidées (registre §3.1, §3.3, §3.4,
  §3.5) : bouton « Nouveau patient » piloté par la permission de CRÉATION et non
  de modification, suppression de patient réservée à canEdit — elle est
  aujourd'hui offerte à TOUT LE MONDE, y compris un simple lecteur —,
  « Rendre disponible hors-ligne » masqué pour un accès à échéance (mais la copie
  résiduelle reste RETIRABLE), et barre latérale réduite pour le rôle saisisseur.
- Tests web pour ces cinq points et la correction de l'identité complète dans
  src/screens/member/*.test.tsx.

HORS PÉRIMÈTRE, décidé et clos : le nom du gabarit qui s'affiche « Modèle : — ».
La cause est la policy template_read, le porteur a décidé de ne pas y toucher. Ne
le corrige pas, ne le rouvre pas.

À FAIRE SIGNALER, pas à faire toi-même : ce renversement élargit ce qu'un compte
de mission peut connaître d'un patient. Rappelle-moi à la fin qu'il doit être
répercuté au registre des traitements (docs/juridique/, volet Tchad) et à la
charte utilisateurs.

VALIDATION : npm run typecheck, npm run lint, npm run test:web, npm run test:rls.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as rejoué le parcours
complet du compte de mission sur la pile locale — création, activation, saisie
d'un patient AVEC toute son identité, correction de chacun des champs de cette
zone sur son brouillon, puis vérification en base que l'identité est bien
enregistrée. Vérifie aussi qu'après soumission le saisisseur est refusé, tandis
que le médecin autorisé peut corriger la même identité. Tu ne t'arrêtes pas avant.
Si une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L17 — Messages d'erreur des Edge Functions~~ — **livré**

```
Tu reprends une dette du projet MedData (registre-clinique), déjà cloné dans le
répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/chantiers-interactions-comptes.md §5.

CONTEXTE. Quand une Edge Function refuse une demande, l'interface affiche
« Edge Function returned a non-2xx status code » — le message de TRANSPORT de la
bibliothèque cliente — au lieu du message court et générique que la fonction a
elle-même renvoyé (« Base invalide », « Authentification requise », « Seule une
cohorte figée est exportable », EXPORT_INCOMPLETE...).

CAUSE, vérifiée sur le chemin export : functions.invoke lève un FunctionsHttpError
dont .message est littéralement cette phrase ; le vrai corps { code, error,
resource } se trouve dans error.context, que src/data/exports.ts ligne 59 ne lit
pas. src/data/mission.ts tente, lui, de lire le message de la fonction et retombe
malgré tout sur le message de transport : la cause exacte du repli reste à
confirmer sur ce chemin-là.

POURQUOI CE N'EST PAS COSMÉTIQUE. Un refus légitime est aujourd'hui indiscernable
d'une panne. Ce défaut a coûté deux diagnostics complets pendant la campagne de
test manuel du 2026-08-09, chaque fois en obligeant à sortir de l'application pour
lire la vraie réponse.

PÉRIMÈTRE. Corrige UNE FOIS, dans un utilitaire partagé, et non appelant par
appelant : tous les chemins qui passent par functions.invoke sont concernés —
exports, comptes de mission, signed-read, inspect-upload, finalize-upload,
cleanup-upload, reconcile-quarantine. Lis error.context, extrais-en le message
court et le code, et ne retombe sur le message de transport qu'en dernier recours.

DEUX CONTRAINTES À NE PAS PERDRE DE VUE :
- Les Edge Functions renvoient volontairement des messages COURTS et GÉNÉRIQUES et
  ne doivent JAMAIS exposer d'erreur interne brute au frontend. Le but n'est pas
  d'afficher davantage, c'est d'afficher ce que le serveur a déjà choisi de dire.
- Un correctif de ce type appliqué à un seul appelant, lors d'un lot antérieur,
  avait laissé les autres afficher « [object Object] ». Corrige partout ou nulle
  part, et couvre chaque appelant par un test.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le correctif est en production, et tu as provoqué au moins un
refus réel par chemin corrigé pour lire le message affiché. Tu ne t'arrêtes pas
avant. Si une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L18 — Cohorte dynamique : compteur vivant et « Figer maintenant »~~ — **livré**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/idees-post-readiness.md (défauts D6 et D8) et
docs/chantiers-interactions-comptes.md §6.

CONTEXTE, signalé par le porteur le 2026-08-09 : « j'ai juste un cadre qui est là
et qui ne sert à rien ». La carte d'une cohorte à mise à jour automatique
n'affiche ni compteur ni action.

CAUSE. listCohorts lit le compte depuis cohort_member(count)
(src/data/cohorts.ts:48), table VIDE PAR CONSTRUCTION pour une cohorte dynamique,
dont la population n'est jamais matérialisée ; et le bloc « compteur + bouton
Exporter » est conditionné à cohortType === 'snapshot'
(src/screens/member/CohortBuilder.tsx:430). La carte n'a littéralement rien à
rendre.

CE QUI EST DÉLIBÉRÉ ET DOIT LE RESTER : le refus d'exporter une cohorte dynamique
(409 « Seule une cohorte figée est exportable »). Un export inscrit dans export_log
une empreinte et des décomptes figés ; sur une population qui bouge, le fichier ne
serait rattachable à rien de reproductible. Ce lot donne à la carte ce qui lui
manque, il NE LÈVE PAS la règle.

PÉRIMÈTRE — deux points, front seul, aucune migration.

1. Donner à la carte dynamique le COMPTE VIVANT, via cohort_preview sur son filtre
   enregistré, comme le fait déjà l'aperçu du constructeur. Prérequis technique :
   listCohorts ne remonte aujourd'hui ni filter_definition ni validated_only — les
   ajouter au select. Et une action « FIGER MAINTENANT », qui crée une cohorte
   figée à partir du même filtre : c'est le geste manquant entre « je suis ma
   population » et « j'exporte ». À défaut de l'action, énoncer au moins sur la
   carte pourquoi l'export n'y est pas proposé.

2. Défaut D8 : on peut aujourd'hui figer une cohorte qui ne sera JAMAIS exportable.
   Le figeage accepte les brouillons quand « patients validés uniquement » est
   décochée (20260616091100_cohorts.sql:100), alors que l'export refuse en bloc dès
   qu'un membre n'est pas curated (generate-export/handler.ts:358). Rien n'avertit
   au moment du figeage. Avertir — « cette cohorte contient N fiches non validées
   et ne sera pas exportable en l'état » — ou proposer la réparation depuis l'écran
   d'export. Discute-en avec moi avant de choisir.

NE PAS LANCER EN MÊME TEMPS QUE L19 : mêmes fichiers.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as créé une cohorte
dynamique sur l'application déployée pour vérifier que sa carte porte un compte et
une action. Tu ne t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi
telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L19 — Archivage d'une cohorte~~ — **livré**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/idees-post-readiness.md (idée 11) et
docs/chantiers-interactions-comptes.md §6.2. Charge le skill meddata-db-safety,
il est obligatoire ici.

CONTEXTE, signalé par le porteur le 2026-08-09 : une cohorte créée ne peut plus
être retirée de la liste, quelle qu'en soit la raison — essai, doublon, erreur de
nom.

LA CAPACITÉ SERVEUR EXISTE DÉJÀ : les policies c_delete sur cohort, cm_delete et
cem_delete sur les membres sont en place (20260616090400_rls.sql:119), ouvertes à
can_curate. Ce qui manque est côté application : CohortRepository n'expose que
listCohorts, preview, createDynamic et createSnapshot (src/data/cohorts.ts:27).

LE PIÈGE QUI INTERDIT LE RACCOURCI « ajouter un bouton Supprimer » :
export_log.cohort_id référence cohort(id) ON DELETE CASCADE
(20260616090200_tables.sql:262). Un DELETE direct effacerait donc EN CASCADE le
journal des exports de la cohorte — qui a exporté, quand, avec quelle empreinte.
C'est la traçabilité sur laquelle repose le volet juridique. Un bouton naïf
transformerait « ranger ma liste » en effacement de preuve.

DEUX ISSUES PROPRES, à trancher avec moi avant de coder :
- ARCHIVAGE (recommandé) : deleted_at sur cohort, cohorte retirée de la liste,
  journal intact, restauration possible — même motif que la corbeille des bases
  déjà livrée par L8 ;
- SUPPRESSION DURE CONDITIONNELLE : une RPC qui ne supprime que si export_log est
  vide pour cette cohorte, et refuse explicitement sinon.

À DÉCIDER DANS LE MÊME MOUVEMENT : le sort des fichiers conservés dans le bucket
scientific-exports — maintenus lisibles, ou purgés explicitement.

PÉRIMÈTRE : migration additive, RPC, src/data/cohorts.ts, écran des cohortes,
tests base et web. Ne modifie aucune migration existante.

NE PAS LANCER EN MÊME TEMPS QUE L18 : mêmes fichiers. Traiter L18 d'abord.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as prouvé sur la pile
locale qu'une cohorte retirée laisse son journal d'exports INTACT. Tu ne t'arrêtes
pas avant. Si une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L20 — Listes de diagnostics : surface base (à lancer SEUL)~~ — **livré le 2026-08-18**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-variables-multivaluees.md — en entier, c'est la spécification du lot.

BESOIN. Aujourd'hui, un patient portant plusieurs diagnostics oblige à créer
diagnostic_1, diagnostic_2, diagnostic_3 : il faut deviner un maximum à l'avance,
les patients déjà saisis portent des colonnes vides indiscernables d'une absence
réelle, et compter un diagnostic oblige à balayer trois colonnes. La
spécification introduit une variable à VALEURS MULTIPLES. Ce lot en pose la seule
surface base.

CE LOT EST LE PRÉREQUIS DE L21 À L26. Tant que la base refuse un tableau, toute
interface qui en écrit un est inutilisable.

PÉRIMÈTRE — une seule migration additive, plus les tests. Aucun écran.

1. template_field (supabase/migrations/20260616090200_tables.sql:49) reçoit
   is_multiple boolean not null default false, plus une contrainte le réservant au
   type 'terminology'. La valeur par défaut reproduit exactement le comportement
   actuel : aucune donnée existante n'est touchée.

2. assert_data_valid — sa version COURANTE est dans
   20260728043556_preserve_historical_terminology.sql, pas dans la migration
   d'origine. Ajoute is_multiple à son select, et une branche multivaluée. Ordre
   d'évaluation à préserver : la branche __missing__ passe AVANT la branche de
   type, donc un code de donnée manquante continue de fonctionner sans traitement
   particulier. Règles : tableau, longueur 1 à 50, chaque élément objet aux seules
   clés code et label non vides, chaque couple vérifié contre terminology_concept
   avec is_selectable TOUTES PUBLICATIONS CONSERVÉES CONFONDUES (c'est la règle
   posée par 20260728043556, ne la restreins pas à la publication active), aucun
   code répété.

3. base_completeness_stats (20260616097000_completeness_stats.sql:31) teste
   nullif(data ->> field_key, '') is not null. Sur un tableau, ->> renvoie sa
   représentation textuelle : '[]' serait compté comme RENSEIGNÉ. Exige
   jsonb_array_length > 0 pour un champ multivalué.

4. jsonb_matches — l'évaluateur serveur des filtres de cohorte, appelé par
   cohort_preview (20260616092100_cohort_eligibility.sql:12) et
   create_cohort_snapshot. Ajoute has_any et has_none : au moins une / aucune
   valeur dont le code figure dans la liste fournie. L'interface arrive en L23 ;
   ce lot ne touche aucun écran.

POURQUOI TOUT DANS UNE SEULE MIGRATION : ces quatre points portent sur les mêmes
fonctions. Les séparer imposerait trois migrations successives les réécrivant, et
trois revues de sécurité au lieu d'une.

TESTS EXIGÉS, dans test/ : tableau vide refusé, code en double refusé, clé
surnuméraire refusée, couple code/libellé incohérent refusé, concept d'une
publication conservée mais non active ACCEPTÉ, code de donnée manquante toujours
accepté à la place du tableau, refusé si allow_missing_codes est faux,
is_multiple refusé sur un autre type que terminology, longueur bornée à 50,
complétude correcte sur liste vide et non vide, has_any et has_none sur des
listes de taille 0, 1 et N.

Aucune table nouvelle, donc aucune policy RLS à écrire — c'est précisément ce que
le choix de stockage cherchait à obtenir. Vérifie-le plutôt que de le supposer.

SURFACE BASE : applique la Skill meddata-db-safety.

À LANCER SEUL.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as prouvé sur la pile
locale qu'une base existante continue de s'écrire et de s'exporter exactement
comme avant. Tu ne t'arrêtes pas avant. Si une commande t'est refusée,
donne-la-moi telle quelle.

Mets à jour le statut de docs/spec-variables-multivaluees.md et consigne le
résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L21 — Listes de diagnostics : saisie et constructeur~~ — **livré le 2026-08-18**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-variables-multivaluees.md §6.

PRÉREQUIS : le lot L20 doit être fusionné. Vérifie que template_field porte
is_multiple avant de commencer ; sinon la base refusera tout ce que cette
interface écrit. L20 est fusionné depuis le 2026-08-18 (cde3170).

NE FUSIONNE PAS CE LOT SANS L22. L22 avait été annulé après avoir été livré
trop tôt ; il est restauré depuis le 2026-08-18 (commit 2cf39f8, branche
codex/l22-restore-multivalue-export) mais pas encore fusionné. Tant qu'il ne
l'est pas, la base accepte les listes et l'export ne sait pas les lire : le jour
où cette interface permet d'en saisir une, chaque export sort « [object
Object] » dans la colonne concernée, code vide, sans erreur ni avertissement.
Les deux lots ne partagent aucun fichier et se développent en parallèle sans se
gêner ; c'est leur mise en ligne qui doit être commune.

PÉRIMÈTRE — front seul, aucune migration.

1. CONSTRUCTEUR, src/screens/staff/FieldForm.tsx : une case « Accepte plusieurs
   valeurs », rendue UNIQUEMENT pour type === 'terminology'. Elle est
   structurelle : soumets-la à lockStructural, comme le type et la portée. Elle
   n'est donc modifiable que tant que la version du gabarit est en draft.

2. SAISIE, src/screens/member/TerminologyInput.tsx : un mode multivalué. Le
   composant actuel remplace la zone de recherche par une étiquette dès qu'une
   valeur est choisie (branche if (selected)). En mode multivalué, les valeurs
   choisies s'affichent en étiquettes NUMÉROTÉES — le numéro est le rang, et c'est
   lui qui portera la convention « le premier est le diagnostic principal » — avec
   un bouton de retrait, et LA ZONE DE RECHERCHE RESTE VISIBLE en dessous. Un
   concept déjà choisi est écarté des résultats.

3. POINT À NE PAS RATER : retirer la dernière valeur doit SUPPRIMER LA CLÉ de
   data, pas écrire un tableau vide. La base refuse le tableau vide,
   délibérément — il n'existe qu'une seule représentation de « pas de valeur ». Un
   client qui écrit un tableau vide produit un refus serveur visible plutôt qu'une
   donnée douteuse ; c'est voulu, mais c'est au client de ne pas le déclencher.

4. src/domain/validation.ts:82 validateField — sa branche terminology (ligne 105)
   ne vérifie aujourd'hui que la FORME, le serveur restant seul juge de
   l'existence du concept. Garde ce partage : en multivalué, vérifie que c'est un
   tableau de couples bien formés, rien de plus.

5. ValueInput.tsx : le sélecteur de code manquant est conservé tel quel. Un code
   manquant REMPLACE le tableau, il ne s'y ajoute pas.

Le cache local de terminologie et la saisie hors connexion ne changent pas : ils
portent sur la recherche, pas sur la cardinalité du champ.

NE PAS LANCER EN MÊME TEMPS QUE L4 (mêmes deux fichiers) NI QUE L13
(TerminologyInput.tsx). L4 étend la soupape au type terminology, L21 en change la
cardinalité : mener les deux ensemble mélangerait deux raisonnements sur le même
composant.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as saisi sur
l'application déployée une rencontre portant quatre diagnostics, puis retiré le
deuxième, puis rouvert la fiche pour vérifier que les trois restants sont intacts
et correctement ordonnés. Tu ne t'arrêtes pas avant. Si une commande t'est
refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L22 — Listes de diagnostics : export~~ — **livré le 2026-08-18**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-variables-multivaluees.md §7.

CE LOT EST LIVRÉ DEPUIS LE 2026-08-18 (commit 2cf39f8). Le prompt ci-dessous
est conservé pour mémoire, pas pour être rejoué. Histoire courte : 7e83a3f
(2026-08-17) avait livré L22 avant son prérequis L20, dans le même commit que
D13 et D14 ; 6775a91 (PR #221) a annulé la seule part L22 ; L20 est arrivé
ensuite (cde3170, PR #222) ; la restauration s'est faite par
« git revert 6775a91 », avec vérification que le contrat export est cohérent
avec les règles serveur de L20. NE RETOUCHE NI D13 NI D14 : livrés et
verrouillés par trois tests (exportContract_test.ts:299, :313, :328).

COMMENCE PAR LE TEST DE NON-RÉGRESSION, avant toute autre chose.
supabase/functions/generate-export/exportContract.ts:168 formatValue teste
isTerminologyValue AVANT Array.isArray (ligne 179). Une liste de diagnostics
tomberait donc dans v.join('; ') et rendrait « [object Object] » sur TOUTE la
colonne. Ce défaut a déjà frappé trois fois dans ce dépôt : sur les codes
manquants, sur la liste des patients (lot L1), et sur les messages des Edge
Functions (lot L17). Écris le test qui échoue d'abord, dans
exportContract_test.ts. Ensuite seulement, implémente.

PÉRIMÈTRE — surface Deno isolée, aucun fichier commun avec les lots front.

1. FEUILLE PRINCIPALE, pour un champ multivalué : la colonne principale porte les
   libellés joints par « ; », la colonne terminology_code__… (codeColumnId, ligne
   100) porte les codes joints par « ; », et une colonne nb__… porte le nombre de
   valeurs. Un code de donnée manquante remplit la colonne principale avec son
   code et laisse nb__… VIDE — jamais 0, qui signifierait « aucun diagnostic ».

2. COLONNES INDICATRICES has__…__<code>, valant 0 ou 1, une par code
   EFFECTIVEMENT PRÉSENT dans l'export. Suffixe = code normalisé en minuscules,
   tout caractère hors [a-z0-9] remplacé par un souligné. Collision après
   normalisation résolue par un indice numérique, correspondance portée au
   dictionnaire. AU-DELÀ DE 100 CODES DISTINCTS, ne les produis pas et porte la
   mention au dictionnaire : une base réelle peut porter des centaines de
   diagnostics distincts, et une feuille de mille colonnes n'aide personne.
   assertNoIdentity s'applique à ces colonnes comme aux autres.

3. FEUILLE DÉDIÉE, une par champ multivalué, nommée d'après son libellé, une
   ligne par valeur : patient_code, encounter_id (vide pour un champ de portée
   patient), rang à partir de 1, code, label. C'est la forme sans perte : elle
   survit au seuil de 100 et sert les analyses par diagnostic. handler.ts:586
   montre comment les feuilles sont assemblées aujourd'hui.

4. DICTIONNAIRE, buildDictionary ligne 381 : une colonne is_multiple, et une ligne
   par colonne dérivée (nb__…, has__…) documentant sa nature calculée et son code
   d'origine.

5. EXPORT MIXTE : mergeExportFields unionne déjà les versions de gabarit sur
   scope + field_key. Vérifie par un test qu'une rencontre saisie AVANT le passage
   en multivalué reste correctement rendue.

Parallélisable avec L21, L23, L24 et L25 : aucun fichier commun.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as OUVERT le fichier
xlsx produit par l'application déployée pour vérifier de tes yeux qu'aucune
cellule ne contient « [object Object] », que la feuille dédiée porte les bons
rangs, et que la somme d'une colonne indicatrice donne le nombre attendu de
patients. Tu ne t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi
telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L23 — Listes de diagnostics : cohortes~~ — **livré le 2026-08-18**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-variables-multivaluees.md §8.

PRÉREQUIS : le lot L20 doit être fusionné — il apporte les opérateurs has_any et
has_none dans jsonb_matches, côté serveur. Ce lot est FRONT SEUL, sans migration.

PÉRIMÈTRE.

1. src/screens/member/CohortBuilder.tsx:31, operatorsFor : pour un champ
   multivalué, renvoie has_any et has_none, ET EUX SEULS. Retirer eq et neq de
   l'interface pour ce cas n'est pas cosmétique : une égalité sur une liste
   produirait un résultat faux SANS LE SIGNALER, et une cohorte fausse ne se voit
   pas — elle se publie.

2. Les libellés de ces deux opérateurs doivent se lire en clinicien, pas en
   informaticien : « porte au moins un de » et « ne porte aucun de ». Ajoute tes
   clés à la FIN de la section française puis anglaise de src/i18n/messages.ts,
   pour limiter les conflits.

3. La valeur saisie pour ces opérateurs est une LISTE DE CODES, choisis dans le
   référentiel — pas du texte libre. Réutilise le composant de recherche existant
   plutôt que d'en écrire un second.

4. VÉRIFIE l'aperçu ET le figeage : cohort_preview et create_cohort_snapshot
   appellent tous deux jsonb_matches. Un filtre qui marche à l'aperçu mais pas au
   figeage produirait une cohorte silencieusement différente de ce qui a été
   montré.

NE PAS LANCER EN MÊME TEMPS QUE L18 NI L19 : mêmes deux fichiers.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as construit sur
l'application déployée une cohorte « porte au moins un de [deux diagnostics] »,
vérifié son compte à l'aperçu, puis figé et vérifié que la population figée est
IDENTIQUE à celle annoncée. Tu ne t'arrêtes pas avant. Si une commande t'est
refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L24 — Listes de diagnostics : refus au mappage d'import~~ — **livré le 2026-08-18**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-variables-multivaluees.md §9.

CE LOT N'AJOUTE PAS L'IMPORT DES DIAGNOSTICS. Il pose un refus honnête.

CONSTAT. L'import ne prend en charge AUCUN champ de type terminology, même à
valeur unique : src/domain/import.ts transmet les cellules sans résoudre de
concept, et la validation serveur rejette une chaîne là où un couple code/libellé
est attendu. Ce n'est pas une régression du lot L21 — c'est un manque antérieur,
que L21 rend simplement visible : dès qu'une variable multivaluée existe, elle
apparaît dans la liste des cibles de mappage.

PÉRIMÈTRE — petit lot, front seul, aucune migration.

1. autoMapColumns (src/domain/import.ts:123) ne doit pas proposer
   automatiquement une cible de type terminology, multivaluée ou non.

2. Le choix manuel de cette cible dans src/screens/member/ImportData.tsx est
   refusé, avec un message qui dit CE QUI SE PASSE et QUOI FAIRE : la variable se
   saisit à la main pour l'instant, l'import ne sait pas encore résoudre un
   diagnostic dans le référentiel. Pas de message technique, pas d'erreur brute.

3. Le rapport d'import mentionne explicitement les colonnes ignorées pour ce
   motif, plutôt que de les fondre dans les colonnes « ignorées » ordinaires. Un
   utilisateur qui importe un fichier contenant une colonne Diagnostic doit
   comprendre pourquoi elle n'est pas arrivée.

À NOTER POUR PLUS TARD, ne pas l'implémenter ici : le format d'entrée naturel
sera celui de la sortie — libellés séparés par « ; » dans une colonne unique — et
la route « plusieurs colonnes vers un même champ » est aujourd'hui bloquée par
duplicateTargets (import.ts:141), qui traite toute cible assignée deux fois comme
un conflit.

Parallélisable avec L21, L22, L23 et L25.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as tenté sur
l'application déployée d'importer un fichier contenant une colonne Diagnostic,
pour vérifier que le refus arrive AU MAPPAGE avec un message compréhensible, et
non en fin d'import sous forme d'erreur serveur. Tu ne t'arrêtes pas avant. Si
une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L25 — Conflit hors-ligne : issue « garder les deux »~~ — **livré le 2026-08-18**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-variables-multivaluees.md §10 et docs/securite-mode-hors-ligne.md.

CE LOT EST SÉPARABLE. Rien n'en dépend, et son absence ne produit AUCUNE perte
silencieuse : le conflit est déjà correctement détecté par le jeton optimiste.
Il améliore une résolution, il ne répare pas un trou.

SITUATION. Deux appareils hors ligne ajoutent chacun un diagnostic à la même
rencontre. Le premier synchronise, le second voit son jeton baseUpdatedAt périmé
et le conflit remonte — jusque-là tout fonctionne. Mais la résolution est binaire
(src/data/offline.ts:545, resolveKeepMine et resolveKeepServer) : garder la
sienne écrase le diagnostic ajouté par l'autre.

PÉRIMÈTRE — front seul, aucune migration.

1. Une troisième issue « garder les deux » : union des deux listes par CODE,
   ordre local d'abord puis nouveautés serveur, sans doublon. Elle n'est possible
   que parce que chaque valeur porte un identifiant stable — son code.

2. Écris-la comme une FONCTION DE DOMAINE PURE, testable sans base et sans
   navigateur, appelée par la couche offline. Ne la disperse pas dans le
   composant.

3. Elle ne s'affiche que lorsqu'elle a un sens : une rencontre dont le conflit ne
   porte que sur des champs à valeur unique n'a rien à fusionner, et proposer une
   fusion impossible serait pire que ne rien proposer. Détermine le cas et
   justifie ton choix.

4. L'OutboxEntry (offline.ts:274) transporte l'objet data COMPLET, sous garde de
   baseUpdatedAt et d'un operationId d'idempotence. Ne change pas cette forme :
   c'est elle qui fait que les listes de diagnostics n'ont demandé aucun travail
   hors-ligne. Vérifie qu'un rejeu de l'entrée fusionnée reste idempotent.

5. L'écran de résolution est dans SyncCenter.tsx.

Parallélisable avec L21, L22, L23 et L24.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as REJOUÉ le scénario
à deux appareils — deux navigateurs, chacun hors ligne, chacun ajoutant un
diagnostic différent — pour vérifier que « garder les deux » conserve
effectivement les deux. Tu ne t'arrêtes pas avant. Si une commande t'est refusée,
donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L26 — Regroupement des variables diagnostic_1/2/3~~ — **clos sans exécution le 2026-08-19**

> ⚠️ **Ce prompt ne doit plus être lancé.** La base d'essai qui portait `diagnostic_1/2/3` a été
> supprimée : la conversion n'a plus d'objet, et le regroupement de la variable est déjà faisable
> à la main depuis L21. Décision et justification au §12 de
> [`spec-variables-multivaluees.md`](spec-variables-multivaluees.md). Le texte est conservé tel
> quel : il redeviendrait le point de départ correct si un médecin arrivait un jour avec des
> fiches saisies sous ce contournement.


```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-variables-multivaluees.md §12 EN ENTIER.

PRÉREQUIS ABSOLU : L20 à L22 fusionnés et en service. Ce lot est le SEUL de la
famille qui touche des données DÉJÀ ENREGISTRÉES. Ne le commence pas avant que
tout le reste fonctionne, ni sans une sauvegarde vérifiée.

SITUATION. Le porteur a saisi ses diagnostics multiples sous forme de variables
diagnostic_1, diagnostic_2, diagnostic_3. Une fois la variable multivaluée
disponible, ces variables doivent pouvoir être regroupées — sinon les anciennes
rencontres et les nouvelles se lisent dans deux formes différentes et l'export
est coupé en deux.

PÉRIMÈTRE — DEUX OPÉRATIONS QUI NE DOIVENT JAMAIS ÊTRE FUSIONNÉES.

A. REGROUPER LA VARIABLE. Crée une version de gabarit en draft où diagnostic_1,
   diagnostic_2 et diagnostic_3 sont remplacées par un diagnostic multivalué.
   N'affecte QUE les saisies futures. Une version publiée est immuable — c'est
   déjà garanti côté serveur, appuie-toi dessus.

B. CONVERTIR LES ENREGISTREMENTS EXISTANTS. Déplace les valeurs des trois clés
   vers le tableau, dans l'ordre des suffixes, et rattache l'enregistrement à la
   nouvelle version. FACULTATIVE, explicitement cochée par l'utilisateur, JAMAIS
   déclenchée par A.

CONTRAINTES SUR B, toutes obligatoires.

1. Une fonction d'APERÇU EN LECTURE SEULE précède l'exécution et rend : le nombre
   d'enregistrements concernés, les valeurs non résolubles en concept du
   référentiel, les doublons entre diagnostic_1 et diagnostic_2, et les
   enregistrements déjà convertis. Rien ne s'écrit avant que le porteur ait vu ça.

2. L'exécution est TRANSACTIONNELLE PAR ENREGISTREMENT et IDEMPOTENTE : une
   reprise après interruption ne doit ni dupliquer une valeur ni retraiter un
   enregistrement déjà converti.

3. Chaque conversion est tracée dans field_change_log avec l'ancienne et la
   nouvelle valeur. Sa contrainte source (20260616090200_tables.sql:198) doit
   accueillir une valeur supplémentaire dédiée : c'est une modification ADDITIVE
   d'une contrainte check sur une table PORTANT DES DONNÉES. Traite-la comme
   telle.

4. Une valeur non résoluble BLOQUE la conversion de l'enregistrement concerné et
   est rapportée. Jamais écartée en silence. Perdre un diagnostic sans le dire
   serait la pire issue possible de ce lot.

5. Aucune conversion automatique, aucune conversion à l'ouverture d'un écran,
   aucune conversion « pendant qu'on y est ». L'utilisateur déclenche, voit, puis
   confirme.

SURFACE BASE : applique la Skill meddata-db-safety. À LANCER SEUL.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as converti une base
de démonstration sur la pile locale puis COMPTÉ les diagnostics avant et après
pour prouver qu'aucun n'a été perdu, y compris sur un enregistrement portant un
doublon et sur un enregistrement portant une valeur non résoluble. Tu ne
t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi telle quelle.

Mets à jour docs/spec-variables-multivaluees.md et consigne le résultat à la fin
de docs/suivi-execution-feuille-route.md.
```

---

## ~~L27 — Texte d'aide par variable~~ — **livré le 2026-08-13**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la section L27 de
docs/lots-paralleles.md.

BESOIN. Une variable n'a aujourd'hui qu'un libellé. Rien ne dit COMMENT la
renseigner, alors que la réponse en dépend : « score de Glasgow à l'admission »
signifie-t-il le premier score documenté, ou celui pris après sédation ? Deux
personnes qui saisissent la même base répondent différemment, et l'écart ne se
voit jamais dans les données.

PÉRIMÈTRE — petit lot, mais il traverse la base, la saisie et l'export.

1. Une colonne description text sur template_field
   (supabase/migrations/20260616090200_tables.sql:49). Migration additive,
   nullable, sans valeur par défaut.

2. Un champ de saisie dans src/screens/staff/FieldForm.tsx. Ce n'est PAS une
   propriété structurelle : elle doit rester modifiable même sur une version
   publiée si le produit le permet — vérifie ce que fait lockStructural pour les
   autres champs non structurels comme le libellé, et aligne-toi dessus.

3. Une icône d'aide dans src/screens/member/EncounterFields.tsx, à côté du
   libellé. Discrète : elle ne doit pas allonger le formulaire, qui est déjà long
   sur mobile. Accessible au clavier et annoncée aux technologies d'assistance.

4. UNE COLONNE description AU DICTIONNAIRE D'EXPORT. buildDictionary
   (supabase/functions/generate-export/exportContract.ts:206) porte aujourd'hui
   column_id, field_key, label, scope, section, type, unit, allowed_values et
   template_versions — pas de description. C'est pourtant l'endroit exact où un
   relecteur extérieur ou un statisticien cherche la définition d'une variable.
   Sans ce point, le lot rate sa cible.

RÈGLE : le texte d'aide ne contient JAMAIS de donnée patient. C'est une
définition de variable, pas un commentaire de dossier.

Peut tourner en parallèle de L29 uniquement. Tous les autres lots de la famille
formulaires touchent FieldForm.tsx ou exportContract.ts.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as OUVERT le fichier
xlsx produit par l'application déployée pour vérifier que la feuille Dictionnaire
porte bien la description saisie. Tu ne t'arrêtes pas avant. Si une commande
t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L28 — Valeur par défaut et unicité~~ — **livré le 2026-08-14**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la section L28 de
docs/lots-paralleles.md.

DEUX COLONNES SUR template_field, MAIS DEUX MÉCANISMES SANS RAPPORT. Ne les
traite pas comme une seule fonctionnalité.

1. default_value — un PRÉREMPLISSAGE À LA SAISIE, jamais une valeur écrite
   d'office. Une date de consultation proposée à aujourd'hui, un pays proposé à
   Tchad. Le serveur ne doit RIEN écrire de lui-même : si l'utilisateur efface la
   proposition, le champ est vide, pas rempli avec la valeur par défaut. Un champ
   prérempli non touché reste discernable d'un champ confirmé si le produit en a
   besoin — discute-en avec moi.

   RÈGLE À FAIRE RESPECTER PAR L'INTERFACE : ne jamais proposer de valeur par
   défaut sur une variable clinique dont la proposition orienterait la réponse.
   Une valeur par défaut sur « complication » ou sur « issue » fabrique des
   données. Avertis dans le constructeur plutôt que d'interdire.

2. is_unique — une CONTRAINTE SERVEUR, pas un contrôle d'interface. Numéro de
   dossier, identifiant institutionnel. Elle doit résister à l'import, au rejeu
   hors-ligne et à deux saisies simultanées : donc un index d'unicité PARTIEL sur
   la valeur extraite du jsonb, portée par base et ignorant les fiches
   supprimées — pas un select préalable suivi d'un insert, qui laisse passer deux
   écritures concurrentes.

   Regarde comment uq_patient_base_code et uq_identity_base_code sont écrits
   (tables.sql) : même forme, même raison.

   Le message d'erreur rendu à l'utilisateur doit être compréhensible et ne
   jamais laisser fuir l'erreur PostgreSQL brute.

Surface base : applique la Skill meddata-db-safety.

Touche FieldForm.tsx : ne pas lancer avec L4, L21, L27, L30, L31 ni L33.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as prouvé sur la pile
locale que DEUX écritures simultanées du même numéro de dossier n'en laissent
passer qu'une. Un test qui vérifie l'unicité en série ne prouve rien. Tu ne
t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L29 — Prévisualisation du formulaire~~ — **livré le 2026-08-14**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la section L29 de
docs/lots-paralleles.md.

C'EST LE SEUL LOT DE LA FAMILLE FORMULAIRES QUI N'ENTRE EN COLLISION AVEC RIEN.
Il ouvre son propre écran et ne touche TemplateVersionEditor.tsx que pour y poser
un bouton. Il peut tourner en parallèle de n'importe quel autre lot.

BESOIN. Voir son formulaire tel que le verra la personne qui saisit, sans avoir à
créer un patient d'essai qu'il faudra ensuite supprimer.

PÉRIMÈTRE — front seul, aucune migration.

1. Un écran de prévisualisation qui rend le formulaire de la version en cours
   d'édition, en RÉUTILISANT les composants de saisie réels (EncounterFields,
   ValueInput, FieldInput). Ne réimplémente pas un rendu parallèle : une
   prévisualisation qui diverge du formulaire réel est pire qu'aucune
   prévisualisation.

2. Vue ordinateur et vue mobile. C'est en mobile que l'ordre des variables et la
   longueur des sections décident du confort réel, et c'est là que le porteur
   saisit.

3. Le choix du type de rencontre, puisqu'il pilote quelles variables
   s'affichent (encounter_types).

4. RIEN NE S'ÉCRIT. Aucun appel d'écriture, aucun brouillon local, aucune entrée
   dans l'outbox hors-ligne. Vérifie-le explicitement plutôt que de le supposer :
   les composants de saisie réels peuvent porter des effets de bord.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, tu as prévisualisé un
formulaire sur l'application déployée en vue mobile, et tu as VÉRIFIÉ QU'AUCUNE
ÉCRITURE n'a été produite — ni patient, ni rencontre, ni brouillon, ni entrée
d'outbox. Tu ne t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi
telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L30 — Options de liste : code interne stable~~ — **livré le 2026-08-15**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis docs/idees-post-readiness.md §4
et la section L30 de docs/lots-paralleles.md.

DÉFAUT CONNU DEPUIS LE 2026-07-22, jamais corrigé pour les listes ordinaires. Une
option de select est stockée EN TEXTE : allowed_values est un tableau de chaînes,
et c'est la chaîne elle-même qui part dans patient.data / encounter.data. La
validation serveur teste allowed_values @> jsonb_build_array(txt).

CONSÉQUENCE. Corriger une option — hematome en hématome — rend les fiches déjà
saisies invalides à la prochaine écriture, et scinde une modalité en DEUX dans
les statistiques. Le porteur ne le verra pas : rien ne signale l'écart.

C'est exactement le problème que le référentiel de terminologie a résolu pour les
diagnostics (migration 20260726210000). Applique-lui la même solution.

PÉRIMÈTRE.

1. allowed_values devient une liste d'objets { value_key, label, is_active }. Le
   value_key part en base, le libellé reste modifiable, une option retirée est
   DÉSACTIVÉE et non supprimée — sinon l'historique devient illisible.

2. Éditeur d'options dans FieldForm.tsx : ajouter, renommer, réordonner,
   désactiver. Aujourd'hui c'est un textarea de valeurs libres.

3. Rendu dans FieldInput.tsx : les options inactives ne sont plus proposées à la
   saisie, mais une fiche qui en porte une reste lisible et modifiable sur ses
   autres champs.

4. Export : la colonne principale porte le libellé, comme pour la terminologie,
   et une colonne de code porte le value_key. Regarde comment codeColumnId est
   fait pour terminology (exportContract.ts:75) et suis la même convention.

5. CONVERSION DES DONNÉES EXISTANTES, avec les mêmes exigences que L26 : fonction
   d'aperçu en lecture seule, opt-in explicite, transactionnelle par
   enregistrement, idempotente, tracée dans field_change_log. Une valeur qui ne
   correspond à aucune option BLOQUE la conversion de son enregistrement et est
   rapportée — jamais écartée en silence.

Surface base : applique la Skill meddata-db-safety.

Touche FieldForm.tsx et exportContract.ts : ne pas lancer avec les autres lots de
la famille formulaires, ni avec L21 ou L22.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as RENOMMÉ une option
sur une base de démonstration portant déjà des fiches, puis vérifié que ces
fiches restent valides, restent modifiables, et comptent toujours pour UNE seule
modalité à l'export. Tu ne t'arrêtes pas avant. Si une commande t'est refusée,
donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L31 — Sections personnalisables~~ — **livré le 2026-08-15**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la section L31 de
docs/lots-paralleles.md.

LE PLUS LOURD DE LA FAMILLE. Ne le sous-estime pas : une source extérieure l'a
qualifié de « relativement localisé », c'est faux.

CONSTAT. section est un check (section in ('clinique','biologie','paraclinique')),
et ces trois valeurs sont RÉPLIQUÉES DANS NEUF FICHIERS : src/data/types.ts,
src/domain/templateLibrary.ts, src/screens/member/EncounterFields.tsx,
src/screens/member/ImportData.tsx, src/screens/member/TemplateFromFile.tsx,
src/screens/staff/FieldForm.tsx, supabase/seed.sql, la migration d'origine
20260616090200_tables.sql et 20260711000200_template_transactionality.sql.
Vérifie cette liste toi-même avant de commencer, elle a pu bouger.

BESOIN. Un registre de traumatisme crânien ne se structure pas en « clinique /
biologie / paraclinique » mais en « identification / circonstances / examen
initial / imagerie / prise en charge / évolution ». Les sections doivent être
créées, renommées et réordonnées par le propriétaire de la base.

PÉRIMÈTRE.

1. Une table template_section rattachée à TEMPLATE_VERSION — pas à la base. Une
   section est une structure de gabarit : elle suit le versionnement et
   l'immutabilité des versions publiées, comme les variables.

2. Migration de repli : toute base existante conserve ses trois sections
   actuelles, devenues des sections ordinaires. Aucune variable ne change de
   section, aucun formulaire ne change d'apparence au déploiement.

3. NE PAS CONFONDRE la section — regroupement visuel du formulaire, propre à
   chaque base — avec la catégorie de donnée. Les deux peuvent coexister, et
   c'est l'intérêt du lot. Si tu choisis de garder les deux notions, dis-le-moi
   avant.

4. EncounterFields.tsx porte aujourd'hui une section de secours pour qu'une
   variable dont la section est inconnue ne DISPARAISSE PAS du formulaire.
   Préserve ce comportement : c'est un filet, pas un détail.

5. Import, export et bibliothèque de gabarits doivent suivre. Une section
   personnalisée doit apparaître au dictionnaire d'export.

Surface base : applique la Skill meddata-db-safety. À traiter SEUL.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, une base existante ouvre son
formulaire EXACTEMENT comme avant, et une base neuve peut définir ses propres
sections et les réordonner. Tu ne t'arrêtes pas avant. Si une commande t'est
refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L32 — Affichage conditionnel~~ — **livré le 2026-08-15**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, src/domain/templateRules.ts
en entier, puis la section L32 de docs/lots-paralleles.md.

ÉTAT ACTUEL. Le moteur de règles sait rendre un champ OBLIGATOIRE sous condition
({ if:{field,operator,value}, then:{field, operator:'required'} } — 'required'
est le seul opérateur autorisé dans le then), comparer deux champs
({operator,left_field,right_field}), et distinguer blocage et avertissement
(severity block/warn). Il ne sait PAS montrer ou masquer.

BESOIN. Ne montrer les variables d'imagerie que si une imagerie a été faite.
C'est le plus gros gain ressenti sur un formulaire long.

DÉCISION À PRENDRE AVANT DE CODER, ET ELLE NE PEUT PAS ÊTRE REMISE À PLUS TARD :
que devient la valeur d'un champ DÉJÀ RENSEIGNÉ qui devient masqué ?

  - conservée et exportée — au risque qu'une analyse compte une valeur que
    l'utilisateur croit avoir retirée ;
  - effacée — au risque de perdre une saisie sur un simple changement d'avis.

Les deux se défendent. Le choix change la migration, l'export et les tests. C'est
le piège classique des systèmes de recueil clinique, et il ne se rattrape pas
après coup. POSE-MOI LA QUESTION et attends ma réponse.

PÉRIMÈTRE, une fois la décision prise.

1. Un type de règle 'visibility' à côté de l'existant, avec l'évaluation serveur
   correspondante. Le moteur reste une STRUCTURE JSON À LISTE BLANCHE
   D'OPÉRATEURS, jamais évaluée comme du code : c'est la ligne posée par
   templateRules.ts, ne la franchis pas.

2. src/screens/staff/RuleForm.tsx : construire une règle de visibilité sans
   écrire de JSON à la main, comme pour les deux formes existantes.

3. EncounterFields.tsx : appliquer la visibilité au rendu.

4. Un champ MASQUÉ ne peut pas être OBLIGATOIRE. Détermine l'ordre d'évaluation
   — visibilité d'abord, obligation ensuite — et impose-le côté serveur, pas
   seulement à l'écran. Sinon une fiche devient impossible à valider pour un
   champ que personne ne voit.

5. Interdis les cycles : A masqué par B, B masqué par A. Une validation du graphe
   de dépendances au moment de l'enregistrement de la règle, pas à la saisie.

Touche EncounterFields.tsx et exportContract.ts : ne pas lancer avec L27, L31 ni
L22.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as vérifié sur
l'application déployée qu'un champ masqué ne bloque pas la validation d'une
fiche, et que sa valeur se comporte comme décidé — conservée ou effacée, selon
ma réponse. Tu ne t'arrêtes pas avant. Si une commande t'est refusée,
donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## ~~L33 — Raisons de valeur manquante par variable~~ — **livré le 2026-08-14**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la section L33 de
docs/lots-paralleles.md.

ÉTAT ACTUEL. Trois codes — non_fait, inconnu, non_applicable — FIGÉS EN DUR côté
serveur dans assert_data_valid (version courante :
20260728043556_preserve_historical_terminology.sql), répétés dans
src/domain/validation.ts et dans le contrat d'export. Identiques pour toutes les
variables. Le seul réglage disponible est allow_missing_codes, un booléen qui les
autorise ou les refuse EN BLOC.

BESOIN. Toutes les raisons n'ont pas de sens pour toutes les variables. « Non
réalisé » convient à un examen, pas à un sexe. Et deux raisons manquent à un
registre clinique : le REFUS du patient, et NON DOCUMENTÉ — distinct d'inconnu,
qui laisse croire que l'information a été cherchée.

PÉRIMÈTRE.

1. Une colonne portant, par variable, la liste des raisons proposées. Décide avec
   moi si allow_missing_codes est conservé comme raccourci ou remplacé.

2. Deux codes ajoutés : refus et non_documente. LES TROIS CODES EXISTANTS NE
   CHANGENT NI DE NOM NI DE SENS — la migration est additive et les données déjà
   saisies restent lisibles telles quelles. Ne renomme rien.

3. Validation serveur : une raison non autorisée pour cette variable est refusée,
   avec un message nommant le libellé de la variable et jamais une valeur
   clinique.

4. ValueInput.tsx : le sélecteur ne propose que les raisons autorisées pour la
   variable en cours.

5. Export : les nouveaux codes apparaissent tels quels dans la colonne, et le
   dictionnaire documente les raisons autorisées par variable. Vérifie que
   MISSING_CODES dans exportContract.ts et dans src/domain/validation.ts restent
   la MÊME liste — deux listes qui divergent produiraient un export incohérent
   avec la saisie.

Surface base : applique la Skill meddata-db-safety.

Touche FieldForm.tsx, validation.ts et exportContract.ts : ne pas lancer avec les
autres lots de la famille formulaires, ni avec L21 ou L22.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, une fiche portant un ancien
code manquant reste lisible et modifiable, et une variable peut proposer « refus »
sans que « non réalisé » lui soit imposé. Tu ne t'arrêtes pas avant. Si une
commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## L34 — Filtre d'une variable Diagnostic à valeur unique

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis
docs/spec-variables-multivaluees.md §8 et le compte rendu du lot L23 à la fin de
docs/suivi-execution-feuille-route.md.

CE LOT RÉPARE UN DÉFAUT ANTÉRIEUR à la famille L20-L26, pas une régression de
celle-ci. Il touche la base : il lui faut une migration, et la procédure
meddata-db-safety.

CONSTAT, vérifié dans le code. jsonb_matches — dernière définition dans
supabase/migrations/20260818045033_multivalue_terminology_foundation.sql, appelée
aussi bien par cohort_preview que par create_cohort_snapshot — compare
« p_data ->> field ». Or, pour une variable Diagnostic à VALEUR UNIQUE, ce qui est
enregistré n'est pas une chaîne mais un COUPLE {code, label} : « ->> » en rend la
représentation JSON complète, et la comparaison porte donc sur le couple entier
face au seul code fourni. Sur ce type de variable :

  - « est »            -> aucun patient, jamais ;
  - « figure dans »    -> aucun patient, jamais ;
  - « n'est pas »      -> TOUS les patients, y compris ceux qui portent le
                          diagnostic censé être exclu.

La troisième est la dangereuse, parce qu'elle ne se voit pas : le compte est
plausible, la cohorte se publie, et l'analyse est fausse.

L23 a posé un GARDE-FOU, pas une réparation : operatorsFor
(src/screens/member/CohortBuilder.tsx) n'offre plus aucun opérateur pour ce type
de variable, et l'écran affiche à la place la clé cohort.not_filterable. Ce lot
remplace le garde-fou par un filtre qui fonctionne.

LA DÉCISION À PRENDRE AVANT DE CODER — pose-la-moi, ne tranche pas seul. Les deux
voies ne se valent pas :

  A. Apprendre à « eq », « neq » et « in » à regarder À L'INTÉRIEUR du couple
     quand la valeur enregistrée est un objet portant une clé « code ». Aucune
     définition de filtre déjà enregistrée ne change de forme, et les cohortes
     fausses deviennent justes. MAIS une cohorte DYNAMIQUE existante voit sa
     population changer sans que personne n'ait touché son critère.

  B. Ajouter des opérateurs distincts et laisser « eq », « neq » et « in »
     inchangés. Rien ne bouge sous les pieds de l'existant, mais deux façons
     d'exprimer la même chose cohabitent, et les cohortes déjà fausses le restent.

PÉRIMÈTRE.

1. MIGRATION ADDITIVE redéfinissant jsonb_matches (create or replace). Ne modifie
   JAMAIS la migration L20 : elle est appliquée en production depuis le
   2026-08-18.

2. Un code de donnée manquante ({"__missing__": "..."}) ne doit correspondre à
   aucune comparaison de code. Une fiche « non fait » n'est pas une fiche qui
   porte un autre diagnostic.

3. Les variables MULTIVALUÉES ne changent pas : has_any et has_none restent leurs
   deux seuls opérateurs, à l'écran comme au serveur. Ne leur rouvre pas « eq ».

4. FRONT : operatorsFor rend à ce type de variable les opérateurs retenus, la
   valeur se choisit dans le référentiel — réutilise TerminologyInput, comme L23,
   n'écris pas un second sélecteur — et la clé cohort.not_filterable disparaît
   avec le message qu'elle portait.

5. INVENTAIRE, EN LECTURE SEULE : rends la liste des cohortes enregistrées dont
   un critère porte sur une variable Diagnostic. Leur population a été calculée
   avec le défaut, le porteur doit savoir lesquelles revoir. Ne les modifie pas,
   ne les supprime pas.

COUVERTURE DE TEST EXIGÉE.

  - base : « est », « n'est pas » et « figure dans » sur une variable à valeur
    unique — avec le diagnostic, sans lui, clé absente, et code de donnée
    manquante ;
  - une cohorte FIGÉE ne bouge pas après la migration : l'immuabilité se prouve,
    elle ne se suppose pas ;
  - l'aperçu et le figeage rendent la même population — test/cohort-multivalue.test.ts
    livré par L23 est le modèle à suivre ;
  - web : les opérateurs réapparaissent pour ce type de variable, et une variable
    multivaluée n'offre toujours que has_any et has_none.

Parallélisable avec L24 et L25, mais jamais avec un lot qui modifie
CohortBuilder.tsx. (L'exclusion avec L26 tombe : L26 est clos sans exécution.)

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin, à commencer
par la décision A/B ci-dessus. Ne code rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as construit sur
l'application déployée une cohorte « Diagnostic n'est pas X » sur une variable à
valeur unique, puis vérifié qu'elle EXCLUT les patients portant X — exactement le
cas qui, avant ce lot, les incluait tous en silence. Tu ne t'arrêtes pas avant.
Si une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

## ~~L35 — Variables calculées : arithmétique définie par l'utilisateur~~ — **livré le 2026-08-21**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L35 » de
docs/lots-paralleles.md.

CE LOT AJOUTE UNE CALCULATRICE, PAS DES FORMULES. L'utilisateur écrit lui-même
le calcul dans son gabarit : duree_sejour = date_sortie − date_entree. Nous ne
livrons aucune formule clinique toute faite — ni IMC, ni Glasgow, ni clairance.
Si tu te surprends à coder un score, tu as quitté le lot.

LE CHOIX STRUCTURANT, déjà arrêté : le résultat n'est JAMAIS stocké. Il n'est
écrit ni dans encounter.data ni dans patient.data, et aucune RPC ne le calcule.
Il est recalculé à l'affichage et à l'export. La raison est vérifiable dans le
dépôt : src/domain/export.ts n'est qu'un ré-export de
supabase/functions/generate-export/exportContract.ts, donc le front et l'Edge
Function de production lisent le MÊME module TypeScript. Un évaluateur posé là
tourne à l'identique aux deux endroits, et le hors-ligne fonctionne sans travail
supplémentaire. Ne déplace pas ce calcul en PL/pgSQL : ce serait une seconde
implémentation de la même sémantique sur des valeurs cliniques.

LA DÉCISION À PRENDRE AVANT DE CODER — pose-la-moi, ne tranche pas seul. La
formule appartient-elle à la VERSION de gabarit, comme les autres attributs
d'une variable ?

  A. Oui. Une fiche saisie sous l'ancienne version garde le résultat de
     l'ancienne formule. Cohérent avec la complétude, qui évalue déjà chaque
     dossier contre sa propre version. MAIS corriger une formule fausse ne
     répare pas le passé.

  B. Non. La formule est unique et toute correction s'applique rétroactivement.
     Les résultats déjà lus et cités changent alors sans préavis.

Ma recommandation est A. Attends ma réponse.

PÉRIMÈTRE.

1. MIGRATION ADDITIVE : une colonne « formula » NULLABLE sur template_field. Ne
   modifie aucune migration existante. La formule est VALIDÉE au moment où la
   variable est enregistrée — opérandes existants, types compatibles, syntaxe
   acceptée — sur le modèle de default_value (L28, migration
   20260814090000_template_field_default_value.sql). Une formule invalide est
   refusée à l'enregistrement du gabarit, pas découverte à la saisie.

2. GRAMMAIRE FERMÉE, et rien de plus : + − × ÷ entre variables number/integer
   et constantes littérales, plus date − date qui rend un nombre de jours
   (durée de séjour, âge à l'inclusion). Pas de condition, pas d'imbrication,
   pas d'appel de fonction. Les opérandes sont des variables SAISIES du même
   gabarit : une variable calculée ne peut pas en référencer une autre. Cette
   interdiction SUPPRIME la détection de cycles au lieu de la coder — ne
   l'assouplis pas « pour rendre service ».

3. ÉVALUATEUR dans exportContract.ts, type de sortie DÉDUIT et non choisi :
   number en général, nombre entier de jours pour date − date.

4. VALEURS MANQUANTES. Si un opérande est absent, ou porte l'un des cinq codes
   (non_fait, inconnu, non_applicable, refus, non_documente), le résultat est
   ABSENT — jamais zéro. Une division par zéro donne également un résultat
   absent, ni erreur ni infini. Un zéro fabriqué serait lu comme une mesure.

5. CONSTRUCTEUR (src/screens/staff/FieldForm.tsx) : saisie de la formule, liste
   des opérandes admissibles, type de sortie affiché.

6. FORMULAIRE (src/screens/member/EncounterFields.tsx) : la variable calculée
   s'affiche en LECTURE SEULE et se met à jour quand un opérande change. Elle
   n'est jamais saisissable.

7. REFUS AU MAPPAGE D'IMPORT (src/domain/import.ts) : une variable calculée
   n'est pas proposée comme colonne cible. Refus explicite, sur le modèle de
   L24. Une colonne importée serait ignorée en silence, ou contredirait la
   formule.

8. CONSTRUCTEUR DE COHORTES (src/screens/member/CohortBuilder.tsx) : une
   variable calculée n'y figure pas, et l'écran dit pourquoi. jsonb_matches
   compare « p_data ->> field » ; la clé n'existant pas, le filtre serait muet
   et non faux. Ne cherche pas à le faire marcher : c'est hors périmètre, et
   c'est ce qui garderait le lot petit.

9. COMPLÉTUDE. base_completeness_stats et base_completion_queue doivent IGNORER
   les variables calculées. Rien n'étant stocké, elles apparaîtraient sinon à
   0 % chez tout le monde, dans une file « à compléter » où personne ne peut
   rien compléter. ATTENTION : PL/pgSQL doit savoir qu'une variable est
   calculée — un simple test « formula is not null » — mais ne doit JAMAIS
   évaluer la formule. Cette distinction est la propriété qui tient tout le lot.

COUVERTURE DE TEST EXIGÉE.

  - l'évaluateur : les quatre opérations, date − date en jours, division par
    zéro, opérande absent, et chacun des cinq codes de valeur manquante ;
  - le MÊME jeu de cas donne le MÊME résultat côté web et côté Deno : c'est la
    garantie centrale du lot, elle se prouve, elle ne se suppose pas ;
  - refus d'une formule invalide à l'enregistrement du gabarit — opérande
    inconnu, type incompatible, référence à une autre variable calculée ;
  - base : une variable calculée ne compte ni dans la complétude ni dans la
    file « à compléter » ;
  - web : lecture seule au formulaire, absence au mappage d'import, absence au
    constructeur de cohortes.

Ce lot touche FieldForm.tsx, exportContract.ts, import.ts et CohortBuilder.tsx.
JAMAIS en parallèle de L21, L22, L23, L24 ni L34.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin, à
commencer par la décision A/B ci-dessus. Ne code rien tant que tu n'as pas mes
réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as créé sur
l'application déployée une variable calculée « durée de séjour = date de sortie
− date d'entrée », puis saisi deux dossiers — l'un complet, l'autre portant
« non documenté » sur la date de sortie. Tu as vérifié que le premier affiche le
bon nombre de jours au formulaire ET dans l'export, et que le second laisse la
valeur VIDE et non zéro, aux deux endroits. Tu ne t'arrêtes pas avant. Si une
commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

## ~~L36 — Parité d'export des listes à choix multiples~~ — **livré le 2026-08-20 dans le profil Export complet**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L36 » de
docs/lots-paralleles.md.

LE BUT EST L'ANALYSE, PAS LA SYMÉTRIE DU CODE. Celui qui exploite les données
est le médecin lui-même, occasionnellement un statisticien. Aujourd'hui, un
champ multiselect sort en DEUX colonnes — libellés et codes joints par « ; »
(optionCells, supabase/functions/generate-export/exportContract.ts:155). Pour
compter les dossiers portant un signe, il faut découper la cellule à la main.
La terminologie multivaluée, elle, sort déjà avec une colonne nb__, des
colonnes indicatrices has__ en 1/0, et une feuille dédiée au format long.

Les colonnes indicatrices 1/0 sont LE livrable : elles s'analysent directement
dans Excel, SPSS, Stata ou R, sans jamais toucher au texte. La feuille au format
long est un confort pour le statisticien. Si l'effort doit être réduit, c'est
elle qu'on coupe, jamais les indicatrices.

CONSTAT, vérifié dans le code. Cinq portes se ferment successivement, dans
supabase/functions/generate-export/exportContract.ts sauf mention contraire :

  - columnsForFields (:219) teste « type === 'terminology' » AVANT isMultiple :
    un multiselect n'atteint jamais la branche multivaluée, il tombe dans
    isOptionList et repart avec ses deux colonnes ;
  - assignField (:326) sort par « if (field.type !== 'terminology') return; »
    avant d'écrire nb__ ;
  - extractMultivalueCodes (:362) filtre sur isMultiple ;
  - handler.ts (:576) filtre lui aussi sur isMultiple pour bâtir les feuilles ;
  - buildMultivalueTable (:542) ne sait lire que isTerminologyList et
    isTerminologyValue, alors qu'un multiselect stocke un string[] de codes
    d'option — une forme de valeur qu'elle ne reconnaît pas.

LA DOUBLE GARDE DE columnsForFields EST LE PIÈGE : relâcher isMultiple ne suffit
pas, puisque le test de type se ferme en amont. Il faut AJOUTER UNE BRANCHE, pas
assouplir un filtre.

CE QUE TU NE DOIS PAS FAIRE. is_multiple reste réservé au type terminology : la
contrainte template_field_multiple_terminology_only
(supabase/migrations/20260818045033_multivalue_terminology_foundation.sql:13-15)
impose « check (not is_multiple or type = 'terminology') ». NE LA TOUCHE PAS.
C'est la couche export qui reconnaît le multiselect comme une liste
multivaluée. Ce lot ne comporte donc NI migration, NI validation serveur, NI
constructeur, NI instantané hors-ligne. Si tu écris une migration, tu as quitté
le lot — arrête-toi et dis-le-moi.

LA DERNIÈRE DÉCISION À PRENDRE — pose-la-moi : quand la variable porte un code
de valeur manquante, nb__ vaut-il 0 ou reste-t-il vide ? Les indicatrices sont
déjà tranchées à 0 (exportContract.ts:449-450). Le select à valeur unique, lui,
est HORS de ce lot : il est couvert par L37.

PÉRIMÈTRE.

1. nb__<champ> : le nombre d'éléments cochés.

2. has__<champ>__<code normalisé> en 1/0, sous le MÊME plafond
   MAX_INDICATOR_CODES (100 codes distincts, :342) et avec la MÊME
   normalisation normalizeIndicatorSuffix (:344) que la terminologie. Ne
   réinvente ni l'un ni l'autre.

3. FEUILLE DÉDIÉE au format long (patient_code, encounter_id, rang, code,
   label), par généralisation de buildMultivalueTable — à qui il faut apprendre
   la seconde forme de valeur, le string[] de codes d'option.

4. LIGNES DE DICTIONNAIRE pour les nouvelles colonnes.

5. Les libellés viennent de allowed_options via labelOfOption (livré par L30).
   UN CODE INCONNU RESTE RENDU TEL QUEL : c'est une règle verrouillée par le
   test exportContract_test.ts:200-205. Dans la feuille longue, il ressortira
   donc identique en code et en label.

6. Une valeur manquante codifiée met les indicatrices à 0, comme pour la
   terminologie (:449-450).

7. CORRECTION D'UNE LIGNE, incluse dans ce lot : buildDictionary nomme les
   indicatrices par leur CODE (label: `${f.label} — ${ind.code}`, :694) alors
   que IndicatorMeta porte déjà un champ label, renseigné en :399 par
   « labelByCode.get(code) ?? code ». Le libellé est calculé, transporté, puis
   ignoré : le médecin lit « Signes — fievre » au lieu de « Signes — Fièvre »,
   et « Diagnostics — S06.5 » sans son intitulé. Note que cette correction
   améliore aussi la sortie de la terminologie multivaluée, pas seulement celle
   du multiselect.

LE TEST À RÉÉCRIRE, PAS À SUPPRIMER. « liste multiple : libelles et codes
voyagent dans le meme ordre » (exportContract_test.ts:207-220) fige aujourd'hui
les deux colonnes. Ce qu'il garantit de précieux, c'est l'ORDRE partagé entre
libellés et codes ; seul le nombre de colonnes attendu change. Garde
l'assertion d'ordre.

COUVERTURE DE TEST EXIGÉE.

  - un multiselect à trois options : les trois colonnes has__ portent bien 1 et
    0 aux bons endroits, et nb__ compte juste ;
  - un code inconnu reste rendu tel quel, dans la feuille principale comme dans
    la feuille longue ;
  - une valeur manquante codifiée met les indicatrices à 0 ;
  - au-delà de 100 codes distincts, le champ part dans omittedFieldKeys et le
    dictionnaire le dit ;
  - le dictionnaire nomme les indicatrices par leur LIBELLÉ ;
  - la terminologie multivaluée livrée par L22 sort exactement comme avant —
    non-régression, ce lot ne doit rien lui changer sauf le libellé du
    dictionnaire.

EFFET DE BORD À SURVEILLER : le plafond de cellules XLSX. handler.ts compte
déjà les cellules des feuilles multivaluées (:594) ; généraliser au multiselect
multiplie les feuilles et rapproche donc le plafond sur les bases larges. Le
mécanisme existe, c'est son déclenchement qui devient plus probable : vérifie
qu'il refuse proprement et n'explose pas.

Ce lot écrit dans exportContract.ts. JAMAIS en parallèle de L22, L35 ni L37.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin, à
commencer par celle sur nb__ ci-dessus. Ne code rien tant que tu n'as pas mes
réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as exporté depuis
l'application déployée une base contenant une variable multiselect à trois
options cochées différemment sur trois dossiers. Tu as ouvert le fichier XLSX,
vérifié la présence des colonnes has__ et de la feuille dédiée, puis fait la
somme d'une colonne has__ et retrouvé le compte exact des dossiers concernés.
Tu ne t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi telle
quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

## ~~L37 — Feuille de fréquences prête à l'analyse~~ — **écarté du profil Analyse le 2026-08-24**

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis les fiches « L36 » et
« L37 » de docs/lots-paralleles.md. L36 doit être fusionné avant de commencer.

L36 donne au médecin des colonnes qu'il peut sommer ; CE LOT LUI DONNE LA SOMME.
Une feuille « Fréquences » dans le classeur, une ligne par valeur, avec les
colonnes : variable, code, libellé, n (dossiers portant la valeur),
dénominateur, %, n_manquants. C'est le tableau de fréquences d'un article,
prêt à recopier — le geste que l'analyste refait à la main à chaque étude.

LE DÉNOMINATEUR EST TRANCHÉ, n'y reviens pas. Un dossier où la variable ne
s'applique pas, ou qui porte l'un des cinq codes de valeur manquante (non_fait,
inconnu, non_applicable, refus, non_documente), SORT du dénominateur et est
compté dans n_manquants. Deux fièvres sur trois dossiers renseignés font 67 %,
avec « 1 non documenté » à côté — et non 2 sur 4 = 50 %, qui ferait baisser le
pourcentage à cause d'une donnée absente plutôt que d'un signe absent. Le
dénominateur et le nombre de manquants sont DES COLONNES, pas une note de bas de
page : le pourcentage doit être vérifiable sans quitter la feuille.

L'UNITÉ DE COMPTAGE EST LA LIGNE DE LA FEUILLE PRINCIPALE, et c'est le piège du
lot. En mode rencontre, une ligne égale une rencontre. En mode patient,
buildPatientExport ne retient QU'UNE SEULE rencontre par patient — pickEncounter
avec AggregationRule = 'first' | 'last', exportContract.ts:461 — alors que
extractMultivalueCodes (:477-478) et buildMultivalueTable (handler.ts:587)
reçoivent TOUTES les rencontres. Compter sur toutes les rencontres en mode
patient donnerait à un patient suivi cinq fois un poids de cinq dans un tableau
dont la feuille principale ne le montre qu'une fois. Les fréquences se calculent
sur les lignes EFFECTIVEMENT PRODUITES, jamais sur les données d'entrée.

PÉRIMÈTRE.

1. COUVERTURE UNIFORME : select, multiselect, terminologie à valeur unique et
   terminologie multivaluée. C'est ce qui distingue ce lot de L36 : un select
   n'a pas besoin d'indicatrices, mais il a autant besoin d'une table de
   fréquences que les autres.

2. LE PLAFOND DE 100 CODES NE S'APPLIQUE PAS ICI. MAX_INDICATOR_CODES (:342)
   existe parce qu'une colonne coûte cher ; une ligne ne coûte rien. Une
   variable écartée des indicatrices par omittedFieldKeys doit QUAND MÊME
   recevoir ses fréquences — ce lot rend analysables précisément les variables
   sur lesquelles L36 renonce, ce qui est souvent le cas des diagnostics.

3. VALEURS JAMAIS OBSERVÉES. Pour un select et un multiselect, l'espace des
   valeurs est connu du gabarit (allowed_options, L30) : une valeur jamais
   cochée figure avec n = 0, ce qui est une information (« aucun dossier ne
   porte X »). Pour la terminologie, l'espace est le référentiel entier : seules
   les valeurs observées sont listées.

4. SUR UNE VARIABLE MULTIVALUÉE, LA SOMME DES POURCENTAGES DÉPASSE 100 %. C'est
   normal — un dossier porte plusieurs valeurs — mais la feuille doit l'ÉCRIRE,
   faute de quoi un relecteur y verra une erreur de calcul.

5. XLSX SEULEMENT. Les feuilles annexes n'existent pas en CSV (handler.ts:593-594,
   et « dictionary_included: format === 'xlsx' » en :659). Un export CSV ne
   portera pas la feuille de fréquences, et c'est cohérent : le CSV s'adresse à
   qui sait programmer, précisément le lecteur qui n'a pas besoin de ce lot.

6. Pose le calcul dans un MODULE DÉDIÉ plutôt que dans exportContract.ts : la
   surface de conflit s'en trouve réduite, conformément au critère de découpage
   de docs/lots-paralleles.md. handler.ts et le décompte de cellules XLSX
   restent partagés de toute façon.

COUVERTURE DE TEST EXIGÉE.

  - le dénominateur exclut les cinq codes de valeur manquante ET les dossiers où
    la variable ne s'applique pas, et n_manquants les compte ;
  - MODE PATIENT : un patient à cinq rencontres pèse UNE unité, pas cinq —
    c'est le test qui protège de l'erreur la plus grave du lot ;
  - une variable multivaluée dont les pourcentages somment à plus de 100 % ;
  - une variable écartée des indicatrices (plus de 100 codes) reçoit quand même
    ses fréquences ;
  - un select figure bien dans la feuille ;
  - une option jamais cochée apparaît avec n = 0 ;
  - un export CSV ne porte pas la feuille et n'échoue pas pour autant.

Ce lot écrit dans exportContract.ts et handler.ts. JAMAIS en parallèle de L22,
L35 ni L36.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Le
dénominateur, lui, est déjà tranché — ne me le repose pas. Ne code rien tant
que tu n'as pas mes réponses au reste.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as exporté depuis
l'application déployée une base où au moins un dossier porte « non documenté »
sur la variable observée. Tu as ouvert la feuille « Fréquences », pris une
ligne au hasard, et refait son compte à la main sur la feuille de données : le
n, le dénominateur et le nombre de manquants doivent tomber juste, et le dossier
« non documenté » doit être HORS du dénominateur. Tu ne t'arrêtes pas avant. Si
une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## L38 — Interdire `inspection=paused` en production

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L38 » de
docs/lots-paralleles.md et docs/audits/audit-technique-complet-2026-08-18.md
(priorité 1 — c'est le SEUL constat coté critique de tout l'audit).

CONSTAT, vérifié dans le code. Le workflow .github/workflows/coordinated-release.yml
déclare l'entrée `inspection` en `type: choice` avec `default: paused` (lignes
24-27), et rien ne l'articule avec `target`. Le job `production` (`if:
inputs.target == 'production'`, ligne 530) s'exécute donc SANS AUCUN CONTRÔLE
qui refuserait `inspection=paused` : une release de production peut aujourd'hui
partir sans verdict antivirus serveur strict sur les fichiers déjà téléversés.
`paused` a été conçu pour le staging fictif — voir le journal B2 de
docs/suivi-execution-feuille-route.md, qui le documente déjà comme état
exceptionnel, jamais comme réglage de production.

CE QUI DOIT DEVENIR IMPOSSIBLE, littéralement :

  target=production ET inspection≠strict

PÉRIMÈTRE.

1. Un refus EXPLICITE et PRÉCOCE dans le workflow — avant tout job de
   déploiement, pas après coup — quand `inputs.target == 'production'` et
   `inputs.inspection != 'strict'`. Message d'erreur clair, pas un échec muet
   plus loin dans la chaîne.

2. `strict` devient la valeur par défaut de l'entrée `inspection` (remplace
   `paused` ligne 26). `paused` reste utilisable, mais seulement pour
   `target=staging`.

3. `.env.production.example` aligné sur `strict`, s'il ne l'est pas déjà.

4. Vérifie `scripts/release-env-check.mjs` et `scripts/check-inspection-env.mjs`
   : si l'un des deux porte déjà une logique proche, RÉUTILISE-la plutôt que
   d'écrire un second contrôle qui pourrait diverger.

CE QUE CE LOT NE FAIT PAS. L'audit suggère un mode « break-glass » séparé pour
les cas exceptionnels. NE L'AJOUTE PAS sans arbitrage explicite du porteur —
ce serait ouvrir volontairement une dérogation, exactement ce que ce lot doit
fermer. Si le sujet se pose, pose-le-moi, ne tranche pas seul.

COUVERTURE DE TEST EXIGÉE.

  - le workflow refuse `target=production` + `inspection=paused` (ou toute
    valeur autre que `strict`) avant le job de déploiement ;
  - `target=staging` + `inspection=paused` continue de fonctionner sans
    changement ;
  - `target=production` + `inspection=strict` continue de fonctionner sans
    changement ;
  - `test/inspection-mode.test.ts` et `test/deployment.test.ts` couvrent déjà
    des cas voisins : vérifie qu'ils passent toujours et étends-les plutôt que
    d'ouvrir un troisième fichier de test pour la même logique.

Ce lot touche uniquement CI/config (`.github/workflows/coordinated-release.yml`,
les scripts release-env-check/check-inspection-env, `.env.production.example`).
Aucun code applicatif React, aucune migration : isolé de tous les autres lots
de cette famille comme de L34 à L37.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — en
particulier si un mode « break-glass » doit exister malgré tout, et sous
quelle forme d'approbation. Ne code rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production (le workflow lui-même, sur
la branche main), ET tu as PROUVÉ le refus en lançant réellement le workflow
« Coordinated release » avec target=production et inspection=paused, en
montrant qu'il échoue AVANT tout déploiement — pas en le lisant, en le
déclenchant. Tu ne t'arrêtes pas avant. Si une commande t'est refusée, donne-la
moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## L39 — Durcir la persistance des brouillons cliniques

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L39 » de
docs/lots-paralleles.md et docs/audits/audit-technique-complet-2026-08-18.md
(priorité 2, sévérité élevée).

VÉRIFIE D'ABORD CE QUI EST DÉJÀ VRAI, avant de croire l'audit au pied de la
lettre. src/data/drafts.ts documente lui-même, en commentaire de tête : « ne
stocke QUE des données ANALYTIQUES (jamais d'identité) », partitionné par
`getOfflineUser()` (poste partagé : un autre compte ne retrouve pas le
brouillon d'un tiers), effacé à l'enregistrement réussi, TTL 72 heures
(`DRAFT_TTL_MS`). Une partie du risque décrit par l'audit (confusion avec
l'identité patient) NE S'APPLIQUE DONC PAS tel quel. Ce qui reste vrai : les
valeurs cliniques analytiques (résultats, dates, observations — voir
`EncounterDraft` dans src/screens/member/EncounterForm.tsx) restent lisibles
EN CLAIR dans `localStorage` du profil navigateur pendant 72 heures.

LA RECOMMANDATION PRINCIPALE DE L'AUDIT CONTREDIT UN CHOIX PRODUIT DÉLIBÉRÉ —
NE LA SUIS PAS TELLE QUELLE. « Brouillon → serveur » romprait le fonctionnement
hors-ligne du formulaire de rencontre, qui doit rester utilisable sans réseau.
Les pistes de repli que l'audit liste lui-même, en cas d'impossibilité du
premier choix, conviennent mieux ici.

LA DÉCISION À PRENDRE AVANT DE CODER — pose-la-moi, ne tranche pas seul :

  A. Réduire fortement le TTL (72 h est long pour une simple protection
     anti-perte de saisie en cours) ET migrer le stockage de `localStorage`
     brut vers un support déjà chiffré/partitionné du projet (la base locale
     utilisée pour la copie de terminologie ou l'outbox hors-ligne), plutôt
     que d'inventer un troisième mécanisme de stockage local.

  B. Garder `localStorage` mais réduire le TTL de façon plus drastique
     (quelques heures, pas 72) et purger plus agressivement — à la sortie
     réussie de l'écran, pas seulement au logout/changement de compte comme
     aujourd'hui (AuthProvider.tsx, `clearDraftsForCurrentUser`).

Ma recommandation est A, parce que le stockage clair reste le problème même
avec un TTL court. Attends ma réponse avant d'écrire du code.

PÉRIMÈTRE (une fois la décision prise) : src/data/drafts.ts,
src/data/drafts.test.tsx, src/screens/member/EncounterForm.tsx (et
EncounterForm.test.tsx pour les tests existants à faire évoluer, pas à casser).
Aucune surface base, aucune migration.

CONTRAINTES À PRÉSERVER, quelle que soit la voie choisie :
  - le brouillon reste analytique seulement, jamais d'identité — ne l'étends
    pas à `patient_identity` ;
  - le partitionnement par utilisateur courant reste intact ;
  - `saveDraft`/`loadDraft` restent best-effort : indisponibilité ou quota
    dépassé ne doit jamais bloquer la saisie (`try/catch` silencieux existant,
    à conserver) ;
  - la récupération après fermeture accidentelle de l'onglet doit continuer de
    fonctionner — c'est la fonction A4 du cahier, ne la supprime pas en
    corrigeant le risque.

COUVERTURE DE TEST EXIGÉE.

  - un brouillon sauvegardé n'est plus lisible en clair dans le support de
    stockage choisi (si voie A : absent de `localStorage`) ;
  - le nouveau TTL expire bien un brouillon trop ancien ;
  - la purge agressive s'exécute à la sortie réussie de l'écran, en plus du
    logout ;
  - non-régression : un brouillon sauvegardé est toujours rechargé après un
    rechargement de page simulé, sur le même patient et le même utilisateur.

AVANT DE COMMENCER : pose-moi la décision A/B ci-dessus, et toutes les
questions dont tu as besoin sur le nouveau TTL exact. Ne code rien tant que
tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as vérifié sur
l'application déployée qu'un brouillon de rencontre n'est plus lisible en clair
au-delà du support attendu, ET que la récupération après fermeture accidentelle
fonctionne toujours. Tu ne t'arrêtes pas avant. Si une commande t'est refusée,
donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## L40 — Limites de dimensions/mégapixels sur les images

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L40 » de
docs/lots-paralleles.md et docs/audits/audit-technique-complet-2026-08-18.md
(priorité 3, sévérité moyenne).

CONSTAT. src/domain/imageUpload.ts borne déjà `MAX_IMAGE_BYTES` (8 Mo,
réencodage EXIF) mais rien ne borne les DIMENSIONS décodées. Une image très
compressée (donc légère en octets) mais gigantesque en pixels — par exemple un
scan à très haute résolution — passe la validation par taille de fichier, puis
coûte cher en mémoire au moment du décodage/réencodage, avant même l'envoi.

PÉRIMÈTRE.

1. Ajoute une vérification des dimensions décodées AVANT le réencodage complet
   — `createImageBitmap` (ou équivalent) pour lire `width`/`height` sans
   nécessairement matérialiser tout le pipeline de réencodage si le fichier
   dépasse les plafonds.

2. Plafonds explicites : largeur maximale, hauteur maximale, et/ou nombre
   maximal de mégapixels (largeur × hauteur). Propose des valeurs raisonnables
   pour des photos de dossier médical (documents, plaies, radios scannées) —
   pose-moi la question si tu hésites entre deux ordres de grandeur.

3. Message d'erreur clair côté `validateImageFile`/`validateAttachmentFile`,
   sur le modèle des erreurs de taille existantes (`Image trop volumineuse
   (max X Mo)`).

4. Libère explicitement la ressource de décodage une fois la validation faite
   (`close()` sur l'`ImageBitmap` ou équivalent) : ne laisse pas le bitmap
   décodé vivre plus longtemps que nécessaire.

COUVERTURE DE TEST EXIGÉE.

  - une image sous les plafonds de dimensions passe la validation ;
  - une image au-delà d'un des plafonds (largeur, hauteur, ou mégapixels) est
    refusée AVANT le réencodage complet, avec un message clair ;
  - la ressource de décodage est libérée après validation, y compris en cas de
    refus.

Fichier principal : src/domain/imageUpload.ts — PARTAGÉ avec L44 (même
catalogue `ALLOWED_ATTACHMENT_FORMATS`/`ALLOWED_IMAGE_TYPES`). NE JAMAIS
lancer ce lot en même temps que L44.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — en
particulier les plafonds exacts de largeur/hauteur/mégapixels. Ne code rien
tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as essayé d'ajouter
une pièce jointe image dépassant les plafonds sur l'application déployée pour
vérifier le refus, PUIS une image conforme pour vérifier qu'elle passe. Tu ne
t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## L41 — `react-hooks/exhaustive-deps` en erreur bloquante

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L41 » de
docs/lots-paralleles.md et docs/audits/audit-technique-complet-2026-08-18.md
(priorité 4, sévérité moyenne).

ATTENTION AUX DEUX COLLISIONS DE FICHIER AVANT DE COMMENCER — vérifie avec moi
qu'elles sont soldées :

  1. `CohortBuilder.tsx` (lignes 121 et 133) est aussi un fichier de L35
     (variables calculées). NE COMMENCE PAS avant que L35 soit fusionné.
  2. `NewPatient.tsx` (ligne 121) est dans le MÊME `useCallback` que la ligne
     114 que L42 (génération du code patient côté serveur) modifie. NE LANCE
     PAS ce lot en parallèle de L42 : soit L42 est fusionné d'abord, soit tu
     traites `NewPatient.tsx` en dernier, une fois L42 réglé.

CONSTAT. eslint.config.js:33 porte `'react-hooks/exhaustive-deps': 'warn'`. 28
fichiers contiennent une suppression `// eslint-disable-next-line
react-hooks/exhaustive-deps` (liste complète disponible via `grep -rn
"eslint-disable.*exhaustive-deps" src/`). Une dépendance manquante peut créer
une fermeture périmée (stale closure) ou un comportement de synchronisation
faux, difficile à repérer en revue.

PÉRIMÈTRE, DANS CET ORDRE — NE PASSE PAS LA RÈGLE EN `error` GLOBALEMENT AVANT
D'AVOIR TRAITÉ CHAQUE SUPPRESSION :

1. Pour CHACUNE des 28 suppressions (hors CohortBuilder.tsx et NewPatient.tsx
   tant que les collisions ci-dessus ne sont pas résolues), lis le code
   environnant et détermine si la dépendance manquante est :
   (a) réellement sans effet — la fonction/valeur omise est stable ou n'a pas
       besoin d'être surveillée — auquel cas retire le commentaire et corrige
       le tableau de dépendances pour qu'il soit exact plutôt que supprimé ;
   (b) un vrai défaut — la dépendance manque et son ajout changerait le
       comportement (nouvel appel, re-render). Dans ce cas, corrige le fond
       (stabilise la référence avec useCallback/useMemo si c'est la fonction
       qui bouge sans raison, ou ajoute la dépendance si le comportement
       correct exige de réagir à son changement) — NE contourne PAS en
       ajoutant la dépendance sans vérifier que ça ne déclenche pas une boucle
       de rendu ou une requête réseau en trop.

2. Une fois les 26 fichiers hors collision traités et la CI verte, active
   `'react-hooks/exhaustive-deps': 'error'` dans eslint.config.js.

3. Traite ensuite `CohortBuilder.tsx` et `NewPatient.tsx` séparément, une fois
   L35 et L42 respectivement fusionnés — reviens me voir à ce moment plutôt
   que d'anticiper leur contenu.

COUVERTURE DE TEST EXIGÉE.

  - pour chaque correction de catégorie (b) ci-dessus, un test qui aurait
    échoué sans le correctif (par exemple : un effet qui aurait dû se
    redéclencher et ne le faisait pas) ;
  - `npm run lint` est vert avec la règle en `error`, sur l'ensemble du
    périmètre traité.

Ce lot est le plus long de la famille : ne bâcle pas la vérification par
fichier au profit de la vitesse.

AVANT DE COMMENCER : confirme-moi que L35 est fusionné (pour CohortBuilder.tsx)
et l'état de L42 (pour NewPatient.tsx) avant d'ouvrir ces deux fichiers en
particulier. Pose-moi aussi toute question sur un cas ambigu rencontré en
cours de route — tu n'as pas à tout deviner seul sur un projet médical où une
boucle de requête mal corrigée a un coût réel.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : la règle est en `error` en production (dans la config
publiée), les 28 suppressions sont résolues au fond ou retirées à bon droit, et
tu as vérifié sur l'application déployée qu'aucun des écrans corrigés n'a
régressé (boucle de rendu, requête en trop, donnée non rafraîchie). Tu ne
t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## L42 — Génération du code patient côté serveur

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L42 » de
docs/lots-paralleles.md et docs/audits/audit-technique-complet-2026-08-18.md
(priorité 5, sévérité moyenne-faible).

Ce lot touche la base de données : charge la Skill meddata-db-safety et
applique-la.

COLLISION DE FICHIER — vérifie avec moi que L41 (exhaustive-deps) n'est pas en
cours sur NewPatient.tsx avant de commencer : les deux lots modifient le même
`useCallback` (ligne 114 pour ce lot, ligne 121 pour L41).

CONSTAT, vérifié dans le code. src/screens/member/NewPatient.tsx:114 calcule
côté client :

  `P-${String(existing + 1).padStart(4, '0')}`

à partir du dernier compte connu (`existing`, obtenu plus haut dans le même
`useCallback`). Deux créations de patient simultanées sur la MÊME base peuvent
donc proposer le même code. La contrainte d'unicité en base
(`uq_patient_base_code`, déjà en place) empêche la corruption des données, mais
l'utilisateur reçoit une erreur au lieu d'un code correct du premier coup —
mauvaise expérience, pas un risque d'intégrité.

PÉRIMÈTRE.

1. MIGRATION ADDITIVE : une fonction/RPC transactionnelle d'allocation de code,
   `SECURITY DEFINER` comme les autres RPC d'écriture du projet, qui verrouille
   ou utilise une séquence PAR BASE pour garantir qu'aucun code n'est distribué
   deux fois même sous création concurrente. Ne modifie AUCUNE migration
   existante.

2. `src/data/patients.ts` : `createPatient` (ou une fonction dédiée
   `allocatePatientCode`) appelle cette RPC pour obtenir le prochain code,
   plutôt que de recevoir `input.code` calculé côté client.

3. `NewPatient.tsx` : perd le calcul local de la ligne 114. Le code proposé à
   l'écran vient de l'appel serveur. Décide avec moi si le code s'affiche
   AVANT la soumission (appel dédié « prévisualiser le prochain code ») ou
   SEULEMENT au moment de la création — la seconde option est plus simple et
   évite d'exposer un code qui pourrait être pris par une création concurrente
   entre-temps.

4. RLS/tests : la RPC d'allocation doit être testée pour la même autorisation
   que la création de patient elle-même — pas de fuite d'un compteur de base à
   un utilisateur qui n'y a pas accès.

RÈGLES ABSOLUES (rappel de meddata-db-safety) :
  - nouvelle migration horodatée, additive ;
  - `npm run schema`, `npm run build` et `npm run manifest` avant de fusionner ;
  - la base reste la source de vérité de l'unicité — ne retire pas
    `uq_patient_base_code` en pensant que l'allocation centralisée suffit,
    elle reste le filet de sécurité final.

COUVERTURE DE TEST EXIGÉE.

  - deux allocations concurrentes sur la même base ne produisent jamais le
    même code (test de concurrence réel, pas seulement séquentiel) ;
  - l'allocation est refusée à un utilisateur sans droit de création sur la
    base ;
  - une base existante avec des patients déjà créés continue de fonctionner :
    le prochain code alloué suit bien le dernier existant, pas de collision
    rétroactive.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — en
particulier le choix du point 3 (aperçu avant soumission ou non), et confirme
l'état de L41 sur NewPatient.tsx. Ne code rien tant que tu n'as pas mes
réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner, promouvoir jusqu'à main, ET à appliquer la
migration sur le cloud — staging d'abord, production ensuite, via la release
coordonnée. Tu n'as pas besoin de me redemander à chaque étape.

CONDITIONS :
- la CI doit être verte. Si elle est rouge, tu corriges la cause ;
- la production passe APRÈS un staging réussi.

TERMINÉ SIGNIFIE : la migration est en production, l'interface est déployée,
et tu as créé DEUX patients à la suite sur la même base depuis l'application
déployée pour vérifier que les codes sont distincts et corrects du premier
coup. Tu ne t'arrêtes pas avant. Si une commande t'est refusée, donne-la-moi
telle quelle.

Rappel : uniquement des données fictives.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## L43 — Gestion explicite de l'échec de `getSession()`

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L43 » de
docs/lots-paralleles.md et docs/audits/audit-technique-complet-2026-08-18.md
(priorité 6, sévérité moyenne-faible).

CONSTAT. src/auth/AuthProvider.tsx:224 initialise la session ainsi :

  `void backend.getSession().then(applyUser);`

Aucun `.catch` ni traitement explicite du rejet dans ce chemin. Un échec réseau
ou un rejet de la Promise au démarrage (`getSession()` qui échoue) peut laisser
l'application dans son état de chargement initial indéfiniment, ou produire un
rejet de Promise non géré selon l'environnement — plutôt que de retomber
proprement sur l'écran de connexion.

PÉRIMÈTRE. Ajoute un traitement explicite du rejet — `.catch` sur cette chaîne,
ou `try/catch` si tu préfères réécrire en `async/await` — qui bascule
l'application sur l'état déconnecté (`setStatus('unauthenticated')` ou
équivalent déjà utilisé ailleurs dans ce fichier pour un échec d'authentification).
Comportement fail-closed : en cas de doute sur l'état de la session, l'utilisateur
est traité comme non connecté, jamais comme connecté par défaut.

Vérifie aussi `onAuthChange` juste en dessous (ligne 225) : si son callback peut
lui aussi rejeter silencieusement, applique la même discipline.

COUVERTURE DE TEST EXIGÉE.

  - `getSession()` qui rejette fait basculer l'état sur déconnecté, pas sur un
    chargement infini ;
  - aucun rejet de Promise non géré n'est produit par ce chemin (le test doit
    le vérifier, pas seulement l'état final) ;
  - non-régression : `getSession()` qui réussit continue de fonctionner
    exactement comme avant.

Fichier principal : src/auth/AuthProvider.tsx. Petit lot isolé, aucune surface
base.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin. Ne code
rien tant que tu n'as pas mes réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as simulé un échec
de `getSession()` (mock ou coupure réseau contrôlée) pour vérifier que
l'application retombe proprement sur l'écran de connexion plutôt que de rester
bloquée en chargement. Tu ne t'arrêtes pas avant. Si une commande t'est
refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```

---

## L44 — Validation DOCX/XLSX et nettoyage des métadonnées d'upload locales

```
Tu reprends un chantier sur le projet MedData (registre-clinique), déjà cloné
dans le répertoire de travail. Lis d'abord CLAUDE.md, puis la fiche « L44 » de
docs/lots-paralleles.md et docs/audits/audit-technique-complet-2026-08-18.md
(priorités 7a et 7b, sévérité faible chacune, regroupées ici car toutes deux
dans le périmètre Storage/upload — sur le modèle de L24, petit lot isolé).

COLLISION DE FICHIER — ne lance pas ce lot en même temps que L40 : les deux
modifient src/domain/imageUpload.ts (catalogue `ALLOWED_ATTACHMENT_FORMATS`).

PARTIE A — VALIDATION DOCX/XLSX.

CE QUI EXISTE DÉJÀ, ne le refais pas : src/domain/imageUpload.ts porte une
détection par MAGIC BYTES (`detectContainer`, lignes 87-97) qui confirme déjà
le CONTENEUR réel (ZIP pour docx/xlsx, OLE pour doc/xls) contre l'extension
déclarée — c'est plus robuste qu'une simple vérification d'extension, et le
commentaire du fichier (lignes 72-79) documente déjà honnêtement sa limite :
« la signature confirme le CONTENEUR, pas le sous-type Office exact ». L'audit
sous-estime donc ce qui est en place ; la faiblesse réelle est précise, pas
générale : un fichier ZIP dont le CONTENU interne ne correspond pas à un docx/
xlsx valide (par exemple un ZIP quelconque renommé .docx) passe la vérification
actuelle, puisque « PK.. » suffit à la valider comme conteneur ZIP.

PÉRIMÈTRE.

1. Pousse la vérification un cran plus loin QUAND le conteneur détecté est
   `zip` et l'extension déclarée `docx`/`xlsx` : ouvre l'archive ZIP côté
   client (une bibliothèque de lecture ZIP légère, ou une lecture manuelle de
   l'en-tête central) et vérifie la présence de `[Content_Types].xml` à la
   racine, PLUS le dossier `word/` pour docx ou `xl/` pour xlsx. Ne va pas
   plus loin qu'une vérification de présence de ces entrées — ce lot ne
   parse pas le XML interne.

2. Documente EXPLICITEMENT, dans le commentaire du fichier, que cette
   vérification reste une défense en profondeur CÔTÉ CLIENT et ne remplace
   PAS l'inspection serveur (ClamAV / scanner strict, cf. L38) qui reste la
   vraie ligne de défense contre un contenu malveillant. Ne fais pas croire,
   dans un message d'erreur ou un commentaire, que ce contrôle client suffit
   à garantir un fichier sûr.

3. Si une bibliothèque tierce est nécessaire pour lire l'en-tête ZIP, vérifie
   qu'elle est LÉGÈRE, sans dépendance transitive lourde, et documente-la dans
   package.json comme les autres dépendances vendored du projet — voir
   comment SheetJS a été traité (licence, empreinte verrouillée, test
   d'inventaire) pour le niveau de rigueur attendu.

PARTIE B — MÉTADONNÉES D'UPLOAD EN CLAIR.

CONSTAT, vérifié dans le code. src/data/inspection.ts:121-127,
`stableUploadOperationKey(scope, fileHash, label)`, construit une clé
`localStorage` de la forme :

  `${OPERATION_PREFIX}${scope}:${fileHash}:${label ?? ''}`

Le `scope`, le hash du fichier et le `label` voyagent EN CLAIR dans le NOM de
la clé elle-même, lisible par quiconque inspecte le stockage local du
navigateur — même si aucune donnée médicale n'y est écrite en valeur, le nom
de la clé peut déjà renseigner sur ce qui a été téléversé.

PÉRIMÈTRE.

1. Remplace la clé lisible par une clé OPAQUE — par exemple un hash de
   `scope:fileHash:label` plutôt que leur concaténation en clair — tout en
   conservant l'idempotence actuelle (même triplet → même clé → même
   opération retrouvée).

2. Vérifie l'appelant en ligne 82 (`p_idempotency_key: input.idempotencyKey`)
   : la clé envoyée AU SERVEUR peut rester ce qu'elle est aujourd'hui si le
   serveur ne fait qu'un test d'égalité — seule la PORTION STOCKÉE EN LOCAL
   doit devenir opaque. Vérifie ce point avant de tout changer : ne casse pas
   l'idempotence serveur en modifiant la forme de la clé transmise sans
   nécessité.

3. Nettoie la métadonnée locale APRÈS finalisation de l'upload — si ce
   nettoyage n'existe pas déjà, ajoute-le (clé retirée de `localStorage` une
   fois l'opération confirmée côté serveur), pour ne pas laisser s'accumuler
   des clés d'opérations terminées.

COUVERTURE DE TEST EXIGÉE.

  - PARTIE A : un vrai .docx passe, un vrai .xlsx passe, un ZIP quelconque
    renommé .docx est refusé, un .doc/.xls (OLE, non concerné par cette
    vérification) continue de passer comme avant ;
  - PARTIE B : `stableUploadOperationKey` ne contient plus `scope`, `fileHash`
    ni `label` en clair dans la clé stockée ; deux appels avec le même triplet
    retrouvent la MÊME opération (idempotence non cassée) ; la clé est retirée
    après finalisation.

Fichiers principaux : src/domain/imageUpload.ts (partagé avec L40, cf.
ci-dessus), src/data/attachments.ts, src/data/inspection.ts.

AVANT DE COMMENCER : pose-moi toutes les questions dont tu as besoin — en
particulier si une bibliothèque de lecture ZIP existe déjà dans le projet ou
doit être ajoutée pour la partie A. Ne code rien tant que tu n'as pas mes
réponses.

AUTORISATIONS : tu es autorisé à créer une branche, committer, pousser, ouvrir
une pull request, la fusionner et promouvoir jusqu'à la production, sans me
redemander à chaque étape. Le circuit est : branche de travail -> develop ->
main.

DÉPLOIEMENT — lis ceci avant de promettre quoi que ce soit : vercel.json porte
git.deploymentEnabled: false. Fusionner vers main NE DÉPLOIE RIEN. Le seul
chemin vers le déployé est le workflow manuel « Coordinated release », lancé
d'abord sur staging, puis sur production en lui donnant l'identifiant du run
staging réussi pour le MÊME commit.

CONDITION UNIQUE : la CI doit être verte. Si elle est rouge, tu corriges la
cause — tu ne fusionnes pas, et tu ne désactives pas le contrôle.

TERMINÉ SIGNIFIE : le changement est en production, et tu as vérifié sur
l'application déployée : (1) qu'un ZIP renommé .docx est refusé au dépôt d'une
pièce jointe, tandis qu'un vrai .docx passe ; (2) en inspectant le
`localStorage` du navigateur après un téléversement, qu'aucune clé ne révèle
plus le scope, le hash ou le label en clair. Tu ne t'arrêtes pas avant. Si une
commande t'est refusée, donne-la-moi telle quelle.

Consigne le résultat à la fin de docs/suivi-execution-feuille-route.md.
```
