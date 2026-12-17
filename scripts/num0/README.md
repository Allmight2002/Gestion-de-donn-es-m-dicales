# Banc d'essai NUM-0 : dossier papier vers fiche

Outil local qui mesure, sur des feuilles **fictives**, si la lecture assistée d'une
photo de formulaire papier MedData est assez fiable (spec PR #503, lot NUM-0).
Il ne touche ni à l'application, ni à Supabase, ni à aucune donnée réelle.

## Principe

1. Chaque page imprimée porte 4 repères ArUco (dictionnaire 4x4_250 ; page *p*
   = identifiants 4(p-1) à 4(p-1)+3). Ils indiquent la page et permettent de
   redresser une photo prise au téléphone.
2. La photo est redressée puis découpée en une image par champ, d'après la
   géométrie exacte du modèle PAP-1 (`src/domain/paperLayout.ts`).
3. Seules ces découpes partent chez le fournisseur IA (aucune page entière).
   Deux lectures indépendantes :
   - **A** : libellé du champ et nature attendue (date, nombre…) ;
   - **B** : ordre mélangé, aucun libellé ni indice.

   A et B reçoivent les mêmes découpes, au contraste étiré entre les centiles
   2 et 98 comme dans le navigateur.
4. Contrôle déterministe : type, bornes, options du formulaire. Une valeur
   n'est proposée que si A et B donnent la même valeur valide. Sinon le champ
   reste vide, avec un motif (`desaccord`, `illisible`, `annee_ambigue`…).
5. Le banc compare les propositions aux consignes et calcule les mesures.

Seuils déclarés avant toute mesure (`seuils.json`) : au plus 2 % d'erreurs
assurées, au moins 70 % de couverture, au moins 30 % de temps gagné.

## Installation

```
python3 -m pip install -r scripts/num0/requirements.txt
npm ci   # pour générer la carte des zones depuis le modèle PAP-1
```

## Déroulé

Toutes les commandes partent de la racine du dépôt. `DATA` est un dossier du
banc, hors dépôt ou sous `test-results/` (ignoré par git). Il doit contenir un
fichier vide nommé `FICTIF` : le banc refuse de travailler sans lui.

```
mkdir -p DATA && touch DATA/FICTIF

# 1. Carte des zones à partir du formulaire de test (cas « court »)
node scripts/num0-zones.mjs --cas court            # -> test-results/num0/zones-court.json
Z=test-results/num0/zones-court.json

# 2. Feuilles vierges à imprimer
python3 scripts/num0/bench.py feuilles --zones $Z --out DATA/feuilles.pdf

# 3. Consignes : valeurs fictives à recopier, une fiche par feuille
python3 scripts/num0/bench.py consignes --zones $Z --data DATA --n 40
#    -> DATA/consignes.pdf et DATA/feuilles/F001.json … (partition dev/test/holdout)

# 4. (facultatif) photos simulées, pour essayer la chaîne sans écrire à la main
python3 scripts/num0/bench.py synthetique --zones $Z --data DATA --n 4

# 5. Lecture (redressement, découpe, double lecture)
python3 scripts/num0/bench.py lire --zones $Z --data DATA --partition dev --sans-appel --decoupes
DEEPSEEK_API_KEY=... python3 scripts/num0/bench.py lire --zones $Z --data DATA --partition dev
#    ou ANTHROPIC_API_KEY=... NUM0_PROVIDER=anthropic pour comparer avec Claude

# 6. Mesures et verdict
python3 scripts/num0/bench.py mesurer --zones $Z --data DATA --partition dev
#    -> DATA/rapport-dev.json et DATA/rapport-dev.md
```

`--sans-appel` vérifie le redressement et la découpe sans rien envoyer ni
dépenser. `--decoupes` enregistre les images découpées pour les regarder.

## Constituer le jeu de feuilles

- 30 à 50 feuilles, remplies par **au moins 4 personnes différentes**, en
  recopiant `consignes.pdf` (une consigne par feuille ; un blanc reste blanc).
- Indiquer dans `DATA/feuilles/Fxxx.json` le champ `main` (A, B, C…), pour
  mesurer l'écart entre écritures.
- Photos au téléphone, en conditions réelles (lumière du service, feuille sur
  la table, léger angle) : les 4 coins avec leurs repères doivent être visibles.
- Exporter en JPEG (pas HEIC) et nommer `Fxxx-p1.jpg`, `Fxxx-p2.jpg`… dans
  `DATA/photos/`. La page est reconnue par ses repères.
- Partitions : régler sur `dev`, vérifier sur `test`. Le `holdout` ne se lit
  **qu'une fois**, à la fin, avec `--holdout-confirme`.

## Gain de temps

Créer `DATA/chronos.csv` :

```
feuille,curateur,methode,secondes
F003,A,saisie,310
F003,A,verification,140
```

`saisie` : saisie manuelle de la feuille ; `verification` : contrôle des
propositions du banc. Le même curateur ne mesure pas les deux méthodes sur la
même feuille le même jour (mémoire de la feuille). Le gain compte les feuilles
mesurées avec les deux méthodes.

## Coût

Lecteur : `deepseek-flash` si `DEEPSEEK_API_KEY` existe, sinon `claude-haiku-5-5`
(`NUM0_PROVIDER` pour choisir ; `NUM0_MODEL_A`, `NUM0_MODEL_B`, `NUM0_EFFORT` pour Claude,
`NUM0_REASONING` pour DeepSeek, raisonnement coupé par défaut). Mêmes requêtes que la fonction
`read-paper-form`. Ordre de grandeur : un appel par
page et par lecture, soit environ 0,001 $ par page avec la double lecture. Le
coût réel est calculé et écrit dans chaque sortie.

## Sécurité et limites

- Données fictives uniquement : aucune vraie feuille de patient, même anonyme.
- La clé est lue dans `DEEPSEEK_API_KEY` ou `ANTHROPIC_API_KEY` uniquement, jamais écrite nulle part.
- DeepSeek est établi en Chine : même fictives, les découpes y partent.
  Les erreurs du fournisseur sont notées par leur seul nom de classe.
- Le texte lu dans une zone est traité comme une donnée, jamais comme une
  consigne (dit au modèle et imposé par un schéma JSON strict).
- Les feuilles viennent d'un rendu Python qui suit la géométrie PAP-1 au
  millimètre mais n'est pas le rendu navigateur PAP-2 : à remplacer par
  l'impression réelle quand les repères seront ajoutés à `PaperPrintView`.
- Les cases sont lues ici par l'IA ; une lecture locale des cases est prévue
  au lot NUM-1.
- `synthetique` écrit avec une police : utile pour essayer la chaîne, jamais
  pour mesurer la fiabilité.

## Tests

```
python3 -m unittest discover -s scripts/num0
```
