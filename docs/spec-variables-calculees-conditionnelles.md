# Variables calculées conditionnelles — « si… alors… » (extension de L35)

> 📋 **Proposée et arbitrée le 2026-12-22, non implémentée.** Décisions au §13.
> Origine : analyse d'un export réel du registre « HSA par rupture d'anévrisme ». Sur 12 patients, 4 grades WFNS sont incompatibles avec le Glasgow et le déficit moteur saisis dans la même fiche. Le champ « Fisher modifié » mélange l'échelle originale et l'échelle modifiée. Les deux scores étaient saisis à la main alors qu'ils se déduisent d'autres variables.

## 1. Besoin

L'auteur d'un formulaire doit pouvoir définir une variable dont la valeur se **déduit** d'autres variables par une suite de cas « si… alors… ». Exemples : grade WFNS à partir du Glasgow et du déficit moteur, Fisher modifié à partir de l'épaisseur de l'HSA et de l'hémorragie intraventriculaire.

Aujourd'hui, L35 ne propose qu'une opération arithmétique entre deux opérandes (`A op B`), sans condition. Un auteur qui veut un grade doit donc le faire saisir. La saisie manuelle produit des incohérences que personne ne voit avant l'analyse.

## 2. Principe directeur (repris de L35)

**MedData livre une calculatrice, pas des scores.** Aucun score clinique n'est fourni par le produit. L'auteur du formulaire écrit sa table de décision comme il écrit un libellé ou une liste d'options, et il en répond. Cela tranche la question « faut-il intégrer tous les scores qui existent ? » : non. Le produit fournit **un seul mécanisme générique**, et chaque étude y décrit ses propres scores.

Tous les invariants de L35 sont conservés :

| Invariant L35 | Maintenu ici |
|---|---|
| Le résultat n'est **jamais stocké** (ni `patient.data`, ni `encounter.data`) | Oui |
| **Un seul évaluateur**, dans `supabase/functions/generate-export/exportContract.ts`, lu par le navigateur (ré-export `src/domain/export.ts`) et par l'Edge Function | Oui |
| PL/pgSQL **valide** la définition à l'enregistrement mais **n'évalue jamais** | Oui |
| La définition **appartient à la version de gabarit** ; une fiche garde le calcul de sa version | Oui |
| Opérandes : variables **saisies**, de la **même version** et de la **même portée** | Oui |
| Une variable calculée ne référence **jamais** une autre variable calculée (pas de cycle possible) | Oui |
| Opérande absent ou porteur d'un code de valeur manquante (L33) → **résultat absent**, jamais une valeur fabriquée | Oui, avec la logique à trois états du §5 |
| Exclusion de la complétude, des imports, des critères de cohorte et des opérandes de règles | Oui, sans changement |

## 3. Ce que l'auteur décrit

Une **table de décision** ordonnée, avec un « sinon » facultatif :

```
Cas 1 : SI <condition> [ET <condition>…]  ALORS <résultat>
Cas 2 : SI …                               ALORS <résultat>
…
Sinon :                                    ALORS <résultat>   (facultatif)
```

- **Premier cas vrai gagne.** L'ordre est visible et modifiable par glisser-déposer. Il n'y a pas de priorité cachée.
- **Une condition** reprend exactement la forme des règles existantes (`templateRules.ts`) : `{ field, operator, value }`. Les opérateurs sont ceux de la liste blanche actuelle : `equals`, `not_equals`, `greater_than`, `greater_or_equal`, `less_than`, `less_or_equal`, `in`, `contains_any`.
- **Plusieurs conditions dans un cas sont reliées par ET.** Il n'y a ni OU ni imbrication. Un OU s'écrit avec deux cas qui donnent le même résultat. C'est la même discipline que `A op B` : rien à deviner.
- **Le résultat** est soit un **code** parmi les options déclarées de la variable calculée (sortie `select`), soit une **constante numérique** (sortie `number` ou `integer`). Le type de sortie est **déduit** par le serveur, jamais choisi, comme dans L35. Une même table ne mélange pas codes et nombres.
- **Les valeurs comparées sont des constantes.** La comparaison de deux variables entre elles reste le rôle des règles de cohérence (`ComparisonRule`).

### Types d'opérandes admis

| Type de la variable lue | Opérateurs admis | Valeur de comparaison |
|---|---|---|
| `number`, `integer` | `equals`, `not_equals`, `greater_than`, `greater_or_equal`, `less_than`, `less_or_equal`, `in` | nombre, ou liste de nombres pour `in` |
| `select` | `equals`, `not_equals`, `in` | code(s) **appartenant aux options de l'opérande** |
| `multiselect` | `contains_any` | code(s) appartenant aux options de l'opérande |
| `boolean` | `equals`, `not_equals` | `true` / `false` |
| `date`, `datetime`, `text` | **refusés en v1** | — |

### Limites de taille

Elles sont vérifiées par le serveur :
- 30 cas au maximum ;
- 5 conditions par cas ;
- 50 valeurs dans une liste `in` ou `contains_any` ;
- 8 Kio de définition canonique.

## 4. Stockage

**Décision (2026-12-22) : réutiliser la colonne `template_field.formula`** et y écrire la table sous forme de JSON canonique, discriminé par `kind`. Une formule L35 reste écrite telle quelle (`date_sortie - date_entree`) ; une table de décision commence par `{`.

```json
{
  "kind": "cases",
  "v": 1,
  "cases": [
    { "when": [ { "field": "gcs_admission", "operator": "equals", "value": 15 } ], "then": "grade_1" },
    { "when": [ { "field": "gcs_admission", "operator": "greater_or_equal", "value": 13 },
                { "field": "deficit_moteur", "operator": "equals", "value": "non" } ],
      "then": "grade_2" }
  ],
  "else": null,
  "examples": [
    { "values": { "gcs_admission": 14, "deficit_moteur": "non" }, "expect": "grade_2" },
    { "values": { "gcs_admission": 14 },                          "expect": null }
  ]
}
```

*(Cet extrait est volontairement partiel ; la table WFNS complète figure au §9.)*

Les **exemples** (§7) font partie de la définition : ils sont versionnés avec elle et comptent dans la limite de 8 Kio. `"expect": null` signifie « résultat absent attendu ».

**Pourquoi la même colonne.** Les migrations reconnaissent une variable calculée par `formula is not null` (ou `is null`) à une cinquantaine d'endroits. C'est ce test qui l'écarte de la complétude, de la file « à compléter », des imports, des cohortes et des opérandes de règles. En gardant ce marqueur unique, toutes ces protections s'appliquent **sans être réécrites**. Une seconde colonne obligerait à revoir chacun de ces endroits, et un oubli rendrait une variable calculée « obligatoire » ou filtrable en silence.

**Ce que cela impose (migration additive, horodatée, nouvelle) :**
1. Remplacer la contrainte `template_field_formula_length` (≤ 200 caractères) par une borne qui dépend de la forme : 200 pour `A op B`, 8 192 pour une table.
2. Remplacer la contrainte `template_field_formula_numeric_output` pour admettre une sortie `select` **uniquement** quand la définition est une table de codes.
3. Étendre `enforce_template_field_formula()` et `enforce_template_field_formula_operand()` par `create or replace` dans la nouvelle migration, sans modifier les migrations existantes.
4. Mettre à jour la liste figée des fonctions qui lisent la colonne dans `test/template-formula.test.ts`.

**Compatibilité avec les anciens clients.** Une PWA hors ligne restée sur un ancien bundle qui lit une table JSON obtient `parseFormula(...) = null`, donc un résultat **absent**. L'échec est visible (case vide) et jamais faux.

## 5. Sémantique d'évaluation : logique à trois états

Chaque condition vaut **vrai**, **faux** ou **indéterminé**.

**Une condition est indéterminée quand son opérande :**
- est absent, `null` ou une chaîne vide ;
- porte un code de valeur manquante L33 (`non_fait`, `inconnu`, `non_applicable`, `refus`, `non_documente`) ;
- est une liste `multiselect` vide (`[]`). C'est la règle déjà appliquée par `recordCompletion.ts` : une liste sans option retenue reste « à renseigner ».

**Un cas (ET de conditions) se combine selon la logique de Kleene :**
- **faux** dès qu'une condition est fausse, même si une autre est indéterminée ;
- **vrai** si toutes ses conditions sont vraies ;
- **indéterminé** sinon.

**On parcourt les cas dans l'ordre :**
- cas **faux** → on passe au suivant ;
- cas **vrai** → on rend son résultat ;
- cas **indéterminé** → **résultat absent**, car on ne peut pas savoir si ce cas aurait dû s'appliquer.
- Aucun cas vrai → le « sinon » s'il existe, sinon **résultat absent**.

**Pourquoi c'est important (exemple WFNS)** :
- GCS = 8, déficit non renseigné → les cas « GCS ≥ 13 » sont **faux** quel que soit le déficit, et le cas « GCS 7–12 » est vrai → **IV**. Le déficit manquant ne bloque pas un calcul qui n'en dépend pas.
- GCS = 14, déficit non renseigné → le cas « GCS 13–14 sans déficit » est **indéterminé** → **résultat absent**. On ne fabrique pas un grade II par défaut.

Une règle plus simple (« tout opérande manquant rend le résultat absent ») aurait perdu le premier cas. Un « sinon » appliqué sur un cas indéterminé aurait fabriqué une valeur. Les deux sont écartés.

**À l'écran**, un résultat absent est **expliqué** : « Grade WFNS : non calculable — *Déficit moteur* non renseigné ». L'évaluateur rend la première variable qui a rendu un cas indéterminé. C'est la même exigence que L35 pour les cohortes : une valeur qui manque doit dire pourquoi.

**Mise en œuvre :**
- Les comparaisons utilisées par l'évaluateur doivent produire **exactement** le même résultat que `applyOp` (`src/domain/validation.ts`) et `rule_apply_op` (PL/pgSQL). Le comparateur pur est donc déplacé (ou dupliqué sous test de parité) dans le contrat partagé `exportContract.ts`, et `validation.ts` le réutilise.
- Cela évite qu'une même condition soit vraie dans une règle d'affichage et fausse dans un calcul.

## 6. Validation à l'enregistrement (serveur et client, mêmes codes de refus)

Une table est refusée si :

| Code | Cas |
|---|---|
| `syntax` | JSON invalide, `kind` ou `v` inconnus, clé inattendue, limites du §3 dépassées |
| `self_reference` | Une condition lit la variable calculée elle-même |
| `unknown_operand` | Variable absente de la même version ou de la même portée |
| `calculated_operand` | L'opérande est lui-même calculé |
| `operand_type` | Type d'opérande non admis (date, texte…) |
| `operator_type` | Opérateur non admis pour ce type (ex. `greater_than` sur un `select`) |
| `unknown_value` | Code comparé absent des options de l'opérande |
| `unknown_result` | Code rendu absent des options de la variable calculée |
| `mixed_output` | Résultats mêlant codes et nombres |
| `no_case` | Table sans aucun cas |
| `invalid_example` | Exemple mal formé : variable hors des opérandes de la table, valeur d'un type incompatible ou code hors options, résultat attendu ni code admis, ni nombre, ni `null` ; plus de 30 exemples |
| `failing_example` *(client seulement, bloquant)* | Un exemple enregistré ne donne pas le résultat attendu |
| `unreachable_case` *(avertissement, non bloquant)* | Cas placé après un cas sans condition, donc jamais atteint |
| `uncovered_case` *(avertissement, non bloquant)* | Cas qu'aucun exemple ne déclenche |

Le client affiche ces refus **avant l'envoi**, avec les libellés sous les yeux (comme `calculatedOperandConflict`). Le serveur reste la référence pour tout ce qui est **structurel**.

`failing_example` n'existe que côté client : PL/pgSQL n'évalue jamais (invariant L35), il ne peut donc pas rejouer un exemple. Un client contourné pourrait enregistrer une table dont un exemple échoue. Le préjudice reste limité, car l'exemple ne change aucun résultat. Pour que l'écart ne passe pas inaperçu, le constructeur rejoue les exemples à **chaque ouverture** de la variable et signale tout échec.

## 7. Constructeur (écran de l'auteur)

- **Sélecteurs guidés** comme L35, et non une expression à taper. On choisit la variable, l'opérateur (seuls les admissibles), puis la valeur (liste des options de l'opérande). Un opérande inconnu ne peut donc pas être choisi.
- Réutiliser l'éditeur de condition de `RuleForm` pour que l'auteur retrouve le même vocabulaire.
- **Panneau « Essayer »** : l'auteur saisit des valeurs fictives et voit le résultat, ou la raison de son absence. Un bouton **« Garder comme exemple »** enregistre la combinaison et son résultat attendu.
- **Exemples enregistrés (décision du 2026-12-22, inclus en v1)** :
  - ils sont **rejoués à chaque modification** de la table, à l'enregistrement et à chaque ouverture ;
  - un exemple qui échoue **bloque l'enregistrement** et affiche l'écart : « attendu : grade II — obtenu : grade III » ;
  - un cas qu'aucun exemple ne déclenche est **signalé** sans bloquer ;
  - un exemple peut attendre un **résultat absent**, ce qui documente le comportement face aux valeurs manquantes (§5).

  But : qu'une correction ultérieure de la table (nouvelle version) ne casse pas en silence un cas qui marchait.
- **Avertissement sans « sinon »** : « Certaines combinaisons ne donneront aucun résultat ». Pas de blocage, car c'est souvent voulu.

## 8. Saisie, affichage, export

- **Saisie :** champ en lecture seule, recalculé à chaque modification des opérandes, comme L35. Il est exclu du formulaire papier et de l'import.
- **Fiche patient :** valeur avec son libellé, ou explication de l'absence (§5).
- **Export :**
  - la colonne contient le **code** du résultat (ou le nombre), et une cellule vide si le résultat est absent ;
  - le dictionnaire remplit `allowed_values` avec les options de la variable ;
  - la colonne `formula` reçoit une **forme lisible** de la table, par exemple : `si gcs_admission = 15 → grade_1 ; si gcs_admission ≥ 13 et … → grade_2 ; … ; sinon : absent` ;
  - par version (`formulaByVersion`), comme L35 : une fiche v1 garde la table v1.
- **Cohortes :** toujours pas de critère sur une variable calculée. Le contournement de L35 reste valable : l'écran **nomme** la variable non filtrable.

## 9. Exemples de référence (fixtures de test, données fictives)

### WFNS (Drake *et al.*, 1988)

Opérandes : `gcs_admission` (`integer`, 3–15) et `deficit_moteur` (`select` oui/non). Sortie : `select` grade_1…grade_5.

| Ordre | Si | Alors |
|---|---|---|
| 1 | `gcs_admission` = 15 | grade_1 |
| 2 | `gcs_admission` ≥ 13 **et** `deficit_moteur` = non | grade_2 |
| 3 | `gcs_admission` ≥ 13 **et** `deficit_moteur` = oui | grade_3 |
| 4 | `gcs_admission` ≥ 7 | grade_4 |
| 5 | `gcs_admission` ≥ 3 | grade_5 |
| Sinon | — | *(absent)* |

Le cas 4 n'est atteint que si les cas 2 et 3 sont **faux**, ce qui exige GCS < 13. Si GCS = 13–14 et que le déficit manque, le cas 2 est indéterminé et le résultat est absent (§5). C'est le comportement voulu.

**Jeux d'essai obligatoires :** (15, —) → I ; (14, non) → II ; (13, oui) → III ; (14, absent) → absent ; (8, absent) → IV ; (6, oui) → V ; (absent, oui) → absent.

### Fisher modifié (Frontera *et al.*, 2006)

Opérandes :
- `hsa_epaisseur` (`select` : aucune / fine / épaisse) ;
- `hiv` (`select` oui/non).

Sortie : `select` fisher_m_0…fisher_m_4.

| Ordre | Si | Alors |
|---|---|---|
| 1 | `hsa_epaisseur` = épaisse **et** `hiv` = oui | 4 |
| 2 | `hsa_epaisseur` = épaisse **et** `hiv` = non | 3 |
| 3 | `hiv` = oui | 2 *(HSA fine ou absente avec HIV)* |
| 4 | `hsa_epaisseur` = fine | 1 |
| 5 | `hsa_epaisseur` = aucune | 0 |

**Point clinique à porter dans le libellé de l'option « épaisse ».** L'article de Frontera ne donne **aucun seuil chiffré** entre HSA fine et épaisse. La convention la plus utilisée reprend Fisher (1980) : HSA **épaisse** si une couche verticale fait **≥ 1 mm** dans une scissure ou une citerne, **fine** en dessous. L'auteur du formulaire doit écrire cette définition dans le libellé ou l'aide de l'option : c'est elle, et non le calcul, qui garantit que deux saisisseurs cotent pareil.

Le même mécanisme permettrait de calculer aussi le Fisher **original** à partir des mêmes opérandes, dans une seconde variable. On cesse ainsi de demander au saisisseur quelle échelle il utilise.

## 10. Hors périmètre v1 (assumé)

| Exclu | Raison | Piste |
|---|---|---|
| **Score additif** (« +1 si…, +2 si… », Glasgow E + V + M, CHA₂DS₂-VASc) | Autre forme de calcul ; ne doit pas retarder la table de décision | **Sur demande** (décision du 2026-12-22) : ouvert quand une étude en a besoin. Même grammaire de conditions, `"kind": "points"`, somme des points des conditions vraies, absente si une condition est indéterminée |
| **Chaînage** (classe d'IMC à partir d'un IMC calculé) | L'interdiction de L35 supprime toute détection de cycle | Autoriser une profondeur 1 plus tard, si le besoin est avéré |
| Opérandes **date / texte** | Comparer une date à une constante demande de fixer fuseau et précision | À rouvrir avec un cas d'usage |
| Opérandes d'une **autre portée** (patient ↔ rencontre) | Le formulaire n'a qu'un bloc de données sous la main | Inchangé depuis L35 |
| **Bibliothèque de scores** livrée par MedData | Le produit répondrait de la version et de la validité de chaque échelle (décision L35) | Des tables d'exemple peuvent circuler comme **blocs réutilisables** (L58–L60), importés par copie sous la responsabilité de l'auteur |
| **Critère de cohorte** sur la variable calculée | Le résultat n'est pas en base | Inchangé depuis L35 |

## 11. Découpage proposé

| Lot | Contenu | Un seul responsable d'écriture |
|---|---|---|
| **C1 — Contrat** | Grammaire (exemples compris), validation, évaluateur à trois états, rejeu des exemples et forme lisible dans `exportContract.ts` ; comparateur partagé avec `validation.ts` ; tests unitaires (WFNS et Fisher modifié en fixtures, parité des comparaisons) | Contrat partagé |
| **C2 — Base** | Migration additive (contraintes de longueur et de type de sortie, `create or replace` des deux déclencheurs, sortie `select`) ; tests SQL de refus ; `npm run schema`, inspection du snapshot, `npm run schema:check` ; mise à jour de `test/template-formula.test.ts` | Migration + déclencheurs (couplés) |
| **C3 — Écrans** | Constructeur (`FieldForm`), panneau « Essayer », exemples enregistrés (rejeu, blocage, couverture des cas), affichage en saisie et dans la fiche avec explication d'absence, messages FR/EN | Interface |
| **C4 — Export et preuve** | Dictionnaire (`formula` lisible, `allowed_values`), `formulaByVersion`, test e2e : création → saisie → export, sur données fictives | Export |

C1 précède C2 et C3, car les codes de refus et la forme canonique doivent être figés avant. C4 vient en dernier.

## 12. Critères d'acceptation

1. La table WFNS du §9 rend exactement les jeux d'essai listés, à l'écran **et** dans l'export, depuis le même module.
2. Une modification du GCS dans une fiche change le grade affiché sans aucune écriture du grade en base.
3. Une table qui référence un code inexistant, une variable calculée ou une variable d'une autre portée est refusée par le serveur, même quand le client est contourné.
4. Une fiche saisie sous la version 1 garde le résultat de la table v1 après publication d'une v2 corrigée.
5. Une variable calculée conditionnelle n'apparaît ni dans la complétude, ni dans la file « à compléter », ni comme cible d'import, ni comme critère de cohorte, et cela sans modification de ces fonctions.
6. Un client hors ligne ancien affiche une valeur absente, jamais une valeur fausse.
7. Modifier un cas de la table WFNS de sorte qu'un exemple enregistré échoue bloque l'enregistrement et affiche le résultat attendu et le résultat obtenu.

## 13. Décisions du porteur (2026-12-22)

| Point | Décision | Conséquence |
|---|---|---|
| Stockage | **Colonne `formula`** existante, JSON canonique discriminé par `kind` (§4) | Les garde-fous fondés sur `formula is not null` s'appliquent sans réécriture |
| Vérification de la table | **Exemples enregistrés** dans la définition, inclus en v1 (§7) | Rejeu côté client, blocage si échec ; le serveur ne valide que leur structure |
| Score additif | **Sur demande** (§10) | La v1 se limite à la table de décision ; les points seront ouverts au premier besoin réel |

## Annexe — remarque connexe sur l'export

Dans l'export « analysis », une liste à choix multiples **vide** produit des colonnes `has__…` à **0**, comme une liste renseignée sans l'option. La saisie fait pourtant la différence (`[]` = « à renseigner »). Le calcul conditionnel respecte cette différence (§5), mais l'export la perd. Ce point relève d'un chantier d'export distinct : laisser ces colonnes vides quand la liste n'a pas été renseignée.
