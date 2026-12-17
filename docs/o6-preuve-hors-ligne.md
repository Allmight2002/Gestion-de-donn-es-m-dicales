# Preuve navigateur O6 — saisie hors-ligne *intake-only* (2026-12-16)

Cette note consigne l'exécution du scénario O6 de la
[feuille de route hors-ligne](feuille-route-offline-saisie.md). Elle ne vaut **ni** preuve staging
**ni** autorisation de données réelles, et ne clôt pas O7 (activation).

## Cible

| Élément | Valeur |
| --- | --- |
| Code | branche `claude/o6-preuve-hors-ligne`, partie de `develop` `93282af` (le SHA final est celui de la PR) |
| Frontend | build de production local (`vite build`, service worker Workbox réel) servi par `vite preview` sur `http://127.0.0.1:4173` |
| Interrupteurs | `VITE_OFFLINE_MODE=demo`, `VITE_OFFLINE_ADMIN_ACK=true`, `VITE_OFFLINE_INTAKE=demo`, `VITE_USE_SIGNED_READ=true`, `ALLOW_OFFLINE_DEMO_BUILD=true` (preview isolé uniquement) |
| Backend | pile Supabase **locale** (`supabase start`, toutes les migrations + `supabase/seed.sql`) sur `127.0.0.1:54321` |
| Données | comptes et base fictifs du seed (`alice@demo.test`, `editor@demo.test`, `curator1@demo.test`) ; aucune donnée réelle, aucun projet cloud |
| Navigateur | Chromium headless (Playwright), un seul worker |

Le projet staging Supabase étant en pause, la preuve a été exécutée en local. La garde
anti-production accepte désormais `E2E_TARGET=local` **seulement** si le preview et Supabase sont
tous deux sur une adresse de boucle locale (voir [e2e-browser.md](e2e-browser.md)).

## Résultat

`e2e/offline-intake.spec.ts` : **3 tests verts à chacune des 4 exécutions** (≈ 1 min chacune, la dernière après la retouche finale des messages).

| Test | Étapes O6 couvertes |
| --- | --- |
| création hors-ligne, rechargement, synchronisation sans doublon | 1 à 15 (doublon) |
| déconnexion : purge vérifiable, compte suivant vierge | 16, 17 |
| permission retirée pendant la saisie | 15 (permission retirée, rejet visible, aucune ligne serveur) |

Vérifications côté PostgreSQL faites par fixtures (lecture seule, hors parcours) : une seule
ligne patient et une seule rencontre liée après synchronisation, aucune ligne après rejeu,
aucune ligne pour la saisie détruite à la déconnexion ni pour la création refusée.

### Limites de cette preuve

- **Étape 9** : la page est rechargée hors-ligne ; la fermeture et réouverture complète du
  navigateur n'est pas rejouée.
- **Étape 14** : la perte de réponse est simulée en coupant le transport avant la réponse ; la
  perte *après* commit reste prouvée au niveau PostgreSQL (`test/offline-intake-rpc.test.ts`).
- **Étape 15** : le conflit de modèle (formulaire modifié pendant la coupure) et le rejet pour
  opération incohérente sont couverts par les tests PostgreSQL/RPC, pas dans le navigateur.
- Les captures et traces ne sont conservées qu'en cas d'échec ; la vidéo était désactivée
  (ffmpeg indisponible sur le poste d'exécution).
- Une preuve sur la cible staging, avec un navigateur installé en PWA, reste à faire avant O7.

## Défauts trouvés et corrigés par cette preuve

1. **« Dernière erreur : [object Object] »** dans le Centre de synchronisation : les erreurs
   Supabase ne sont pas des `Error`. La file conserve maintenant un code stable
   (`OFFLINE_IDENTITY_DUPLICATE`, `OFFLINE_FORBIDDEN`, …) affiché par un message traduit ; le texte
   brut du serveur n'est plus stocké ni montré.
2. **Perte silencieuse à la déconnexion** : un patient créé hors-ligne et non synchronisé était
   détruit sans avertissement. La déconnexion compte désormais les saisies hors-ligne en attente
   et demande confirmation avant de les détruire.
3. **Accents manquants** dans les libellés français du Centre de synchronisation et de la
   confirmation de déconnexion.

4. **« Saisie hors-ligne prête » pouvait précéder la mise en cache de l'application** (trouvé
   le 2026-12-17 en rejouant ce scénario) : sans instantané hors ligne, l'écran ne vérifiait pas
   que l'application elle-même était prête, et un rechargement hors ligne pouvait échouer. La
   vérification est maintenant faite aussi pour la saisie seule (`BaseHomeIntakeReadiness.test.tsx`) ;
   le scénario repasse à 3/3.

## Remarques non corrigées

- Hors-ligne, le fil d'Ariane reste sur « Chargement… ».
- La page hors-ligne montre deux boutons principaux identiques « Créer un patient hors-ligne ».
- L'écran de nouvelle rencontre hors-ligne affiche le bandeau historique (consultation des bases
  enregistrées), qui contredit le mode *intake-only*.
- La date de rencontre est un champ natif alors que la date de naissance utilise le sélecteur.
- Le bandeau de l'en-tête concatène les erreurs brutes de la file historique.

## Rejouer la preuve

Voir [e2e-browser.md](e2e-browser.md#preuve-locale-o6). Ne jamais pointer cette suite vers la
production : la garde refuse toute URL Supabase hors boucle locale avec `E2E_TARGET=local`.
