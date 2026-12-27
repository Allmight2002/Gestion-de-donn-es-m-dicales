# MedData pour Android

Application React Native (Expo). Les règles de saisie et d'affichage viennent de `../src` : une
seule version pour le site et le téléphone.

## Aujourd'hui

- Connexion (e-mail, ou identifiant d'un compte de mission).
- Liste des bases avec le nombre de patients, lisible hors ligne.
- Consultation hors ligne des patients pour qui peut modifier les identités de la base
  (propriétaire, médecin invité avec identités et modification). Jamais un compte de mission.
  La copie ne contient pas les identités et expire après 24 h sans connexion.
- Nouveau patient, avec ou sans réseau, pour le propriétaire ou un médecin invité avec un droit de
  saisie sans échéance. La saisie est gardée chiffrée puis envoyée ; elle n'est retirée du
  téléphone qu'une fois acceptée. Après 24 h sans envoi, elle ne part plus qu'à la demande.
- Tout ce qui reste sur le téléphone est chiffré (SQLCipher, clé dans le Keystore).

Pas encore : comptes de mission, visites, groupes répétables, diagnostics codés (à compléter sur
le site), photos des fiches papier.

Données fictives uniquement (voir `../docs/securite-mode-hors-ligne.md`). La règle « qui garde une
copie » est appliquée par l'application ; le serveur, lui, contrôle les droits de lecture.

## Construire

`npm ci`, `.env` d'après `.env.example`, puis `npm run android` (SDK Android requis ; Expo Go ne
convient pas, la base chiffrée y manque). Le workflow `Android (essai)` construit un APK relié au
staging et le dépose dans un brouillon de release (visible des seuls collaborateurs).
