# Spécification — du dossier papier à la fiche structurée (pré-remplissage assisté)

| Cartouche | |
|---|---|
| Date | 2026-12-14 |
| Statut | 🚧 **Parcours A construit (NUM-1, NUM-2), non mesuré.** Banc NUM-0 prêt, mesures sur photos réelles et lecture IA à exécuter avant ouverture aux utilisateurs. Parcours B (NUM-3) non commencé : il attend que A atteigne ses seuils (§5) |
| Origine | Question « quelle fonctionnalité multiplierait la valeur du produit ? » ; prolonge [spec-formulaire-papier.md](spec-formulaire-papier.md), dont la v1 exclut explicitement l'OCR et le réimport |
| Données autorisées | **Fictives uniquement** (RG-5). Aucune image de dossier réel avant un GO juridique, éthique et fournisseur |
| S'appuie sur | Cycle de curation ([architecture.md §4](architecture.md)), EF-22 à EF-26 ([cahier-des-charges-metier.md](cahier-des-charges-metier.md)), méthode de [codage-terminologique-assiste.md](codage-terminologique-assiste.md) |

## 1. Problème et pari

Aujourd'hui, toute donnée entre dans MedData **par la frappe** : saisie, import d'un tableur déjà
tapé, ou curation manuelle de documents. C'est aussi vrai d'Excel, REDCap, Kobo et DHIS2 : MedData y
est au mieux « un meilleur endroit où taper ». Les études stratégiques notent que la douleur est
« chronique et tolérée » et que le coût du changement est immédiat quand le bénéfice est différé.

Or l'actif principal du segment visé est **papier** : des années de dossiers d'archives et de
registres de service. Les thèses, mémoires et registres de service sont souvent **rétrospectifs** et
leur coût dominant est la retranscription.

**Pari :** une photo de dossier devient une fiche pré-remplie que le curateur **vérifie** au lieu de
la **taper**. Le bénéfice devient immédiat (« vos archives deviennent un jeu de données
publiable »). Trois faiblesses connues sont aussi réduites : le hors-ligne (le papier ne tombe pas en
panne), la double saisie avec le soin (le papier reste la source) et le coût de la curation (un
service géré devient finançable).

## 2. Parcours

Deux entrées, un même écran de vérification.

```
A. Formulaire MedData imprimé (PAP)          B. Dossier d'archive libre
   rempli à la main, sans identité              (observation, compte rendu, registre)
          │                                              │
          │ photo / scan                                 │ photo / scan + masquage manuel
          │ marqueur de page (version + page)            │ de l'identité, confirmé (EF-22)
          ▼                                              ▼
   raw_document (inspection, ré-encodage EXIF) ──► soumission ──► pool de curation
                                                                        │ réservation
                                                                        ▼
                     extraction (serveur) ──► propositions dans curation_draft
                                                                        │
                 écran côte à côte : image ⟷ champs, preuve visuelle par valeur
                 statut par champ : proposé · confirmé · corrigé · laissé vide
                                                                        │
                                       finalize_curation_task() inchangée
                         (assert_data_valid, assert_required_complete, journaux)
```

- **A est le premier livrable** : la disposition est connue (moteur PAP), les réponses sont
  surtout des cases, des nombres et des dates, et l'identité n'est **jamais sur la feuille
  photographiée**. Elle reste sur une feuille séparée et se saisit à la main (quelques champs).
- **B porte l'essentiel de la valeur** (archives) mais est plus difficile : écriture libre, mise
  en page inconnue, identité à masquer.

## 3. Règles non négociables

1. **L'IA propose, ne finalise jamais.** Aucune écriture en zone analytique hors de
   `finalize_curation_task()`, déclenchée par un humain, avec les mêmes contrôles serveur qu'aujourd'hui.
2. **Aucune image non masquée ne quitte la zone identité vers un fournisseur.** En v1, le masquage
   se fait sans IA : par position connue (A) ou manuellement et confirmé (B). La détection
   automatique de l'identité est hors v1 (§7, NUM-4).
3. **Chaque valeur proposée porte sa preuve** : page, zone de l'image, texte lu, confiance. Le
   curateur voit d'où vient la valeur avant de la confirmer.
4. **Dans le doute, le champ reste vide.** Une valeur fausse proposée avec assurance est l'erreur
   la plus grave du dispositif : elle est mesurée à part (§5).
5. **Le référentiel fait foi.** Les champs terminologiques passent par le codage assisté existant.
   L'extraction ne produit jamais un code CIM-11 elle-même.
6. **La provenance est conservée.** On sait, champ par champ, si la valeur finale vient d'une
   proposition acceptée telle quelle, corrigée, ou saisie à la main. Le support (colonne additive
   ou métadonnée du brouillon) sera arrêté à la conception.
7. **Rien de sensible dans les journaux** : ni image, ni texte lu, ni corps d'erreur du fournisseur
   (même règle que `code-terminology`).

## 4. Ce qui existe et ce qui manque

| Existe déjà | Manque |
|---|---|
| Zone documents bruts, inspection des dépôts, ré-encodage des images, URL signées tracées | Marqueur de page sur le formulaire imprimé (version + numéro de page, aucune donnée patient) |
| Pool, réservation, clarification, `curation_draft`, finalisation contrôlée | Fonction serveur d'extraction (nom provisoire `extract-document`) qui écrit des propositions dans le brouillon |
| Moteur de formulaires versionné (types, bornes, règles) et rendu papier spécifié (PAP-1 à PAP-4) | Écran de vérification côte à côte, statut par champ, navigation clavier « confirmer et suivant » |
| Patron « le LLM comprend, le référentiel décide », fournisseur configurable, repli sans LLM | Outil de masquage rectangulaire pour B (confirmation obligatoire avant envoi au pool) |
| Méthode de calibrage sur jeu fictif annoté (dev / test / holdout) | Banc d'essai d'extraction et ses seuils (§5) |

## 5. Mesure (banc d'essai, avant tout développement produit)

**Jeu fictif** : 30 à 50 dossiers manuscrits **fictifs**, écrits par au moins 4 mains différentes et
photographiés au téléphone en conditions réelles (lumière faible, pli, inclinaison, flou léger).
Les valeurs attendues sont annotées. Le jeu est découpé en dev / test / holdout, le holdout écrit
après les réglages et consulté une seule fois, comme pour le calibrage terminologique.

| Mesure | Définition | Seuil provisoire (à déclarer avant le test) |
|---|---|---|
| Erreurs assurées | Valeurs proposées **fausses** sans signal d'incertitude, sur toutes les valeurs proposées | **≤ 2 %** |
| Couverture | Champs renseignés attendus pour lesquels une proposition est faite | ≥ 70 % en A ; mesurée sans seuil en B |
| Temps de curation | Temps par dossier : vérification assistée contre saisie manuelle, même curateur, même dossier | Gain **≥ 30 %** (seuil consolidé de la synthèse stratégique) ; viser ≥ 3× en A |
| Coût | Coût fournisseur par page | Compatible avec l'offre plancher chiffrée |

Si A ne franchit pas ces seuils, ne pas commencer B.

## 6. Valider la demande avant de construire

La [synthèse stratégique](strategie-produit-post-mvp-synthese.md) recommande de geler la feuille de
route fonctionnelle. Cette spécification
ne la contourne pas : elle propose une **hypothèse à tester** dans le programme d'entretiens.

- **Question à ajouter au guide** (non orientée) : « Pour votre dernière étude, combien de dossiers
  papier avez-vous dû relire, qui les a retranscrits, et en combien de temps ? » Demander à voir
  l'artefact (cahier, fiche, fichier).
- **Démonstration manuelle** : sur 5 à 10 dossiers **fictivisés** d'un participant, produire les
  fiches pré-remplies avec le prototype du banc d'essai, puis chronométrer la vérification face à
  sa méthode actuelle (protocole fusionné de la synthèse, §2.5).
- **Critère d'arrêt** : si moins de la moitié des équipes qualifiées citent la retranscription
  comme coût majeur et artefact à l'appui, classer cette spécification en réserve.

## 7. Lots proposés

| Lot | Contenu | Dépend de |
|---|---|---|
| NUM-0 | Banc d'essai fictif, mesures §5, question d'entretien §6. Aucun code produit | — |
| NUM-1 | Parcours A : marqueur de page, extraction sur formulaire connu, propositions dans le brouillon | NUM-0 concluant, PAP-1 et PAP-2 |
| NUM-2 | Écran de vérification côte à côte, statut par champ, provenance | NUM-1 |
| NUM-3 | Parcours B : outil de masquage manuel confirmé, extraction sur mise en page libre | NUM-2, seuils A atteints |
| NUM-4 | *(conditionnel)* Détection automatique de l'identité | Modèle local, ou fournisseur couvert par le cadre juridique pour des données identifiantes |

Chaque lot qui ajoute du schéma passe par une migration horodatée additive, `npm run schema` et
`npm run schema:check`, et des tests RLS sur l'accès aux propositions (curateur affecté seulement,
accès refermé à la finalisation).

État au 2026-12-17 :

- NUM-0 : banc fictif et valeurs attendues dans `scripts/num0/` ; mesures sur photos pas encore faites.
- NUM-1 : repères ArUco à l'impression (`PaperPrintView`), redressement dans le navigateur
  (`src/domain/paperScan/`, `src/lib/paperPhoto.ts`), Edge Function `read-paper-form` (double
  lecture et décision déterministe), migration `20261217120000_paper_reading.sql`.
- NUM-2 : panneau de vérification dans la tâche de curation (`PaperReadingPanel`) : rognage de
  chaque zone à côté de la proposition, confirmer, écarter, statut corrigé, clavier. La vue page
  entière avec surlignage n'est pas faite.
- Lecteur : `deepseek-flash` dès que `DEEPSEEK_API_KEY` est posée (clé partagée avec
  `code-terminology`), sinon Claude avec `ANTHROPIC_API_KEY`. Sans clé, `read-paper-form` répond
  `READER_UNAVAILABLE` et rien n'est envoyé. Voir [edge-functions.md §10.8](edge-functions.md).
  DeepSeek est établi en Chine : sa conservation des données est à vérifier avant tout dossier
  réel (risque n°1 ci-dessous).

## 8. Risques et questions ouvertes

- **Fournisseur et résidence (risque n°1).** Une image de dossier, même masquée, est une donnée de
  santé. L'envoi à un fournisseur externe exige le même cadre que le codage assisté (contrat de
  sous-traitance, localisation, conservation), voire plus strict. L'option d'un modèle de vision
  auto-hébergé est à chiffrer.
- **Masquage incomplet.** Un nom peut figurer dans le texte libre, une date ou un lieu peuvent
  ré-identifier. Le risque existe déjà avec les documents dé-identifiés à la main : la
  confirmation du masquage reste une responsabilité humaine explicite et tracée.
- **Original non masqué.** Le conserver en zone identité (`clinical_attachment`) ou ne pas le
  conserver : décision à prendre avec le cadre juridique.
- **Hors ligne.** Photographier hors ligne implique de stocker des images sur l'appareil, ce que
  [securite-mode-hors-ligne.md](securite-mode-hors-ligne.md) interdit pour des données réelles sans
  chiffrement ni gestion de flotte. La v1 exige l'envoi en ligne ; le papier rempli attend.
- **Écriture manuscrite médicale francophone** : la qualité réelle est inconnue tant que NUM-0 n'a
  pas mesuré.

**Hors périmètre** : finalisation automatique, codage direct par le LLM, remplacement du dossier de
soins, export d'images, lecture de l'identité par l'IA en v1.
