# Déploiement — pilote à données fictives

Ce guide met le service **en ligne** pour une **démo / un pilote contrôlé** avec des
**données entièrement fictives**. La section §8 liste ce qu'il reste à faire **avant** toute
donnée réelle (cadre juridique + durcissement serveur).

La cible technique actuellement nommée `production` est une plateforme persistante
de tests internes, pas une production clinique. Voir la
[`décision du 29 juillet 2026`](decision-environnement-production-tests-2026-07-29.md)
pour le périmètre approuvé et les événements qui imposeront une nouvelle revue.

> Backend = **Supabase cloud** (Postgres + Auth + Storage). Frontend = build **Vite/PWA**
> statique, hébergé séparément. Les migrations s'appliquent **de zéro** (les tests les
> rejouent à chaque exécution) : un projet vierge se déploie proprement.

---

## 1. Prérequis
- Un compte **Supabase** (cloud) + la **CLI** : `npm i -g supabase` (ou `npx supabase`).
- Un compte d'**hébergement statique** pour le frontend (Vercel, Netlify, Cloudflare Pages…).
- Node.js `>=22.22.0` et `<23`, npm `>=10` et `<12`, puis ce dépôt cloné (voir `package.json`).

---

## 2. Backend Supabase (projet cloud)

> **Pré-vol (recommandé)** : `npm run db:verify` applique le shim + **toutes les migrations
> (dans l'ordre) + le seed** sur un PostgreSQL jetable et affiche un résumé — confirme que le
> schéma **se déploie proprement depuis zéro** avant de pousser vers le cloud.

1. **Créer le projet** sur le tableau de bord Supabase (notez la *référence* du projet et le
   mot de passe de la base).
2. **Lier + pousser le schéma** (toutes les migrations) :
   ```bash
   supabase link --project-ref VOTRE-REF
   supabase db push
   ```
3. **Appliquer le Storage** (buckets privés + RLS — non couverts par les migrations) :
   ```bash
   SUPABASE_DB_URL="postgresql://postgres:MDP@db.VOTRE-REF.supabase.co:5432/postgres" \
     npm run supabase:storage
   ```
4. **Récupérer les clés** : *Project Settings → API* → `URL`, `anon`, `service_role`.
   Renseignez `.env.production` (voir [.env.production.example](../.env.production.example)).

> ⚠️ Ne chargez **pas** `supabase/seed.sql` en production : il crée des comptes et des
> patients **fictifs** de démonstration. Pour un pilote de démonstration, il peut servir,
> mais pour tout le reste, créez les comptes réels (étape 4).

---

## 3. Authentification
*Project Settings → Authentication* :
- **Site URL** + **Redirect URLs** = l'URL publique du frontend (ex. `https://registre.exemple.org`).
- **SMTP** : configurez un fournisseur d'e-mail. **Sans SMTP, la confirmation de compte et la
  réinitialisation de mot de passe ne fonctionnent pas.** (Le script de l'étape 4 crée des
  comptes déjà confirmés, mais le *reset* mot de passe utilisateur reste tributaire du SMTP.)
- Conservez la **politique de mot de passe** par défaut ou renforcez-la ; activez le rate
  limiting fourni par Supabase.

---

## 4. Comptes (sans le seed de démo)
Créez chaque compte via l'Admin API (clé `service_role`, **côté serveur**) :
```bash
SUPABASE_URL="https://VOTRE-REF.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="eyJ..." \
  npm run create-account -- medecin@exemple.org "MotDePasseFort" medecin "Dr Exemple"
```
`role ∈ medecin | curateur | system_admin` (défaut `medecin`). Créez au moins un
`system_admin` (gestion des gabarits) et les médecins/curateurs voulus.

---

## 5. Frontend
1. **Variables** : `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` = celles du projet cloud
   (les seules injectées dans le bundle ; `service_role` n'y est **jamais**).
2. **Build** :
   ```bash
   npm ci && npm run build      # genere dist/ (PWA)
   ```
3. **Héberger `dist/`** sur votre host statique, en y déclarant les deux variables `VITE_*`.
   - Vérification : `npm run build` puis recherchez la clé service_role dans `dist/` — elle
     ne doit **jamais** y apparaître (elle n'a pas le préfixe `VITE_`).
   - La PWA télécharge/détecte une nouvelle version mais ne l'active plus silencieusement :
     l'utilisateur choisit « Mettre à jour maintenant » ou « Plus tard ». Vérifiez ce dialogue
     après chaque déploiement et rollback, en particulier pendant une saisie en cours.
4. **Mesure d'audience (Cloudflare Web Analytics)** : le beacon officiel n'est ajouté à
   `dist/index.html` que si `VITE_CLOUDFLARE_WEB_ANALYTICS_TOKEN` (jeton de site public,
   32 caractères hexadécimaux) est défini au build ; une autre valeur fait échouer le build.
   Seule l'étape de déploiement **production** de la release coordonnée le définit : le
   développement, la CI, le staging, les previews et l'installation on-premise restent sans
   script tiers. La CSP de `vercel.json` n'autorise que
   `https://static.cloudflareinsights.com/beacon.min.js` (script) et
   `https://cloudflareinsights.com` (envoi des mesures).
   - Données transmises : origine et chemin des pages, sans query string ni fragment (le jeton
     d'invitation et le retour de récupération Supabase ne partent donc pas), navigation SPA,
     métriques de performance (Web Vitals, avec des sélecteurs CSS faits de balises et de
     classes, sans texte), moteur et version du navigateur et du système. Ni cookie, ni
     stockage local. Un chemin ne doit jamais porter de nom ni de valeur clinique
     ([spec-experience-utilisateur.md](spec-experience-utilisateur.md)).
   - Cloudflare est un sous-traitant à déclarer : voir
     [docs/juridique/](juridique/README.md) (tableau des sous-traitants, registre, AIPD).
   - Désactiver : retirer la variable du workflow `coordinated-release.yml` ; la release
     suivante ne contient plus le beacon.

---

## 6. Lectures de fichiers auditées — Edge `signed-read` (recommandé)

Par défaut le frontend signe lui‑même l'URL d'un document/image (suffisant pour la démo). Pour
que **toute consultation d'un fichier soit tracée côté serveur** et non contournable (audit
§9.2/§9.3), déployez la fonction Edge puis activez le drapeau :

```bash
supabase functions deploy signed-read --import-map deno.json
supabase functions deploy inspect-upload --import-map deno.json
supabase functions deploy finalize-upload --import-map deno.json
supabase functions deploy cleanup-upload --import-map deno.json
supabase functions deploy generate-export --import-map deno.json
supabase functions deploy reconcile-quarantine --import-map deno.json
supabase functions deploy create-mission-account --import-map deno.json
supabase functions deploy purge-deleted-base --import-map deno.json
supabase functions deploy code-terminology --import-map deno.json
supabase functions deploy read-paper-form --import-map deno.json
# Secrets (Project Settings → Edge Functions → Secrets) :
supabase secrets set SUPABASE_URL=https://VOTRE-REF.supabase.co \
                     SUPABASE_ANON_KEY=LA_CLE_ANON \
                     SUPABASE_SERVICE_ROLE_KEY=LA_CLE_SERVICE_ROLE \
                     CLAMAV_SCAN_URL=https://scanner.example.org/scan \
                     CLAMAV_SCAN_TOKEN=UN_SECRET_LONG \
                     REQUIRE_SERVER_INSPECTION=true \
                     MAX_INSPECT_UPLOAD_BYTES=20971520 \
                     INSPECTION_SCANNING_STALE_MS=900000 \
                     MAX_INSPECTION_ATTEMPTS=5 \
                     INSPECTION_RETRY_COOLDOWN_MS=60000 \
                     QUARANTINE_BUCKET=quarantined-uploads
```
`create-mission-account` exige en plus le secret distinct
`MISSION_CREDENTIALS_ENCRYPTION_KEY`, à poser sans l'afficher selon
[edge-functions.md](edge-functions.md) §10.5 avant son déploiement. `code-terminology` accepte
en option `ANTHROPIC_API_KEY` (et `TERMINOLOGY_LLM_MODEL`), ou `TERMINOLOGY_LLM_PROVIDER` avec
`OPENAI_API_KEY` / `DEEPSEEK_API_KEY` (§6 de codage-terminologique-assiste.md) ; sans clé, le codage assisté répond
par son seul repli lexical — voir [codage-terminologique-assiste.md](codage-terminologique-assiste.md)
§5 avant tout envoi de texte clinique réel à un fournisseur externe. `read-paper-form` lit
avec DeepSeek dès que `DEEPSEEK_API_KEY` est posée (la même clé que `code-terminology`), sinon
avec `ANTHROPIC_API_KEY` (§10.8 de [edge-functions.md](edge-functions.md)) ; sans clé, la lecture assistée des
feuilles papier répond `READER_UNAVAILABLE` et la saisie manuelle reste entière (voir
[spec-dossier-papier-vers-fiche.md](spec-dossier-papier-vers-fiche.md)). Les dix commandes décrivent
la cible de source ; elles ne constituent pas une autorisation de modifier un projet cloud.

> **Inspection antivirus en pause depuis le 12 août 2026**
> ([décision](decision-pause-inspection-2026-08-12.md)). Les deux secrets `CLAMAV_*` et
> `REQUIRE_SERVER_INSPECTION=true` ci-dessus ne concernent que `INSPECTION_MODE=strict`. En
> mode `paused` (défaut du pipeline), posez `REQUIRE_SERVER_INSPECTION=false`, aucun scanner
> n'est requis — et **aucun fichier déposé n'est analysé**. Données fictives uniquement.

Avant un deploiement clinique, lancez aussi `npm run env:check` dans un contexte qui contient les
variables frontend et les secrets Edge : le script refuse une divergence entre
`VITE_REQUIRE_SERVER_INSPECTION` et `REQUIRE_SERVER_INSPECTION`. Quand ce mode est actif, posez
aussi `DB_REQUIRE_SERVER_INSPECTION=true` dans le contexte du check et activez la politique DB :

```sql
update public.app_security_setting
   set value = 'true', updated_at = now()
 where key = 'require_server_inspection';
```

Enfin, **`npm run env:check:cloud`** (audit v18 §6.2) : avec `SUPABASE_DB_URL` pointant sur la base
du projet (dashboard Supabase → Connect), le script interroge la valeur **réelle** de
`public.require_server_inspection()` et refuse la release si la base ne correspond pas aux
variables déclarées (base pas migrée, politique pas activée, ou l'inverse). C'est le seul contrôle
qui attrape une base cloud en retard sur la configuration annoncée.

Puis, côté frontend, `VITE_USE_SIGNED_READ=true` (rebuild) : images et documents passent par
`signed-read`, qui **autorise** (RLS) → **journalise** (`audit_log`) → **signe**. Si la
journalisation échoue, l'URL n'est **pas** délivrée (§9.3).

> **Données réelles uniquement** : pour exiger une inspection serveur des fichiers *avant* toute
> lecture, ajoutez l'inspection/antivirus (`inspect-upload`, voir
> [docs/edge-functions.md](edge-functions.md)) qui promeut `inspection_status` → `accepted`, puis
> posez le secret `REQUIRE_SERVER_INSPECTION=true` sur la fonction (§9.4). **Inutile pour le
> pilote fictif** (les fichiers restent `accepted_client`).

`cleanup-upload` est le nettoyage serveur des uploads orphelins : si un objet Storage est envoye
mais que l'insertion metier echoue, le frontend demande a cette fonction de supprimer l'objet avec
`service_role`. Le nettoyage exige maintenant un `upload_ticket` court-vivant, cree avant l'upload
et appartenant a l'utilisateur courant ; la ligne metier consomme ce ticket en base avant de pointer
vers l'objet. Apres la migration `0980`, reappliquez `supabase/storage.sql` dans le SQL Editor afin
que les policies d'insert Storage exigent aussi `has_pending_upload_ticket(bucket_id, name)`.
Apres la migration `0981`, ce meme `storage.sql` cree aussi le bucket prive
`quarantined-uploads`, reserve aux Edge Functions avec `service_role` : les fichiers rejetes y sont
copies avant suppression de l'objet original.

Le scanner ClamAV fourni dans ce depot se lance avec :

```bash
docker compose -f docker-compose.clamav.yml up -d --build
```

Le compose refuse un `CLAMAV_SCAN_TOKEN` absent ou laisse par defaut, et les images Docker sont
epinglees par digest (`clamav/clamav` + base Node du scanner). Pour les mettre a jour, relevez les
nouveaux digests avec `docker buildx imagetools inspect`, puis validez
`docker compose -f docker-compose.clamav.yml config`. La limite Storage declaree dans
`supabase/storage.sql` est de 20 Mio, inferieure a la limite scanner locale de 25 Mio. Les relances
d'inspection sont bornees par `MAX_INSPECTION_ATTEMPTS` et espacees par
`INSPECTION_RETRY_COOLDOWN_MS` ; le dernier echec technique est conserve en base pour diagnostic.
`QUARANTINE_BUCKET` vaut `quarantined-uploads` par defaut et doit correspondre au bucket cree par
`supabase/storage.sql`.

Quand ce mode est actif, posez aussi `VITE_REQUIRE_SERVER_INSPECTION=true` cote frontend. Le build
refuse cette option si `VITE_USE_SIGNED_READ=true` n'est pas pose.

Les exports conserves passent par `generate-export` : la cohorte figee est relue cote serveur,
le fichier est genere puis hashe avec `service_role`, et `export_log.generation_mode` vaut
`server`. Le bouton `Telecharger` de l'historique reste servi par `signed-read`.
`reconcile-quarantine` sert aux operations : un `system_admin` peut relancer la reconciliation si
un deplacement vers `quarantined-uploads` a ete interrompu entre Storage et la finalisation SQL.

---

## 7. Vérification de mise en ligne (smoke test)
- [ ] Connexion d'un compte créé (e-mail/mot de passe).
- [ ] `system_admin` : créer/publier un gabarit ; **aucun** accès aux données patient.
- [ ] `medecin` : créer une base, un patient, une rencontre ; **importer** un CSV/XLSX préparé
      pour le test, entièrement fictif et préfixé `QA-` (aucun fichier d'exemple n'est suivi dans
      ce checkout).
- [ ] Séparation des zones : un collaborateur **sans** accès identité ne voit pas les noms.
- [ ] Export : aucune identité ni image dans le fichier.
- [ ] `curateur` : voir le pool, réserver, finaliser un cas.
- [ ] Réinitialisation de mot de passe (vérifie le SMTP).

---

## 8. Avant de passer à des DONNÉES RÉELLES (pas seulement fictives)

Ce pilote est sûr **uniquement avec des données fictives**. Pour des données patients réelles
(même pseudonymisées), il faut **en plus** :

- **Cadre juridique/éthique** 🚩 : base légale, consentement, approbation éthique, **résidence
  des données** (région d'hébergement Supabase), accord de traitement (DPA). Le dossier
  complet (textes applicables, registre des traitements, AIPD, notice/consentement,
  procédures, dossier éthique, checklist GO/NO-GO) est dans **[docs/juridique/](juridique/README.md)**.
- **Durcissement serveur** : déploiement et vérification des huit Edge Functions (`signed-read`,
  `inspect-upload`, `finalize-upload`, `cleanup-upload`, `generate-export`,
  `reconcile-quarantine`, `create-mission-account`, `purge-deleted-base`), activation de
  l'inspection stricte et contrôle `env:check:cloud`. Voir
  **[docs/edge-functions.md](edge-functions.md)**.
- **Limite d'anonymat** : la RLS protège l'accès *applicatif*, mais l'administrateur du serveur
  peut techniquement lire la base. Une garantie forte suppose un chiffrement côté client ou des
  identités hors serveur central.
- **Exploitation** : sauvegardes **testées**, monitoring/alerting, suivi des erreurs, MFA.

### Contrôles opérationnels et cloud à prouver

Une revue du dépôt local ne peut pas attester ces contrôles. Avant toute donnée réelle, conserver
une preuve datée pour chacun des points suivants. Les quatre premiers sont précisément ce que la
[dérogation du 12 août 2026](decision-pause-inspection-2026-08-12.md) suspend : les rétablir, c'est
relancer la release avec `inspection: strict`.

- scanner ClamAV permanent, joignable par les Edge Functions et supervisé (`/health`, alertes,
  signatures à jour) ;
- secret Edge du scanner configuré, sans exposer sa valeur ;
- secret Edge `REQUIRE_SERVER_INSPECTION=true` ;
- `app_security_setting.require_server_inspection=true` dans la base cible ;
- redéploiement vérifié des Edge Functions depuis le commit attendu ;
- `npm run env:check:cloud` et `npm run e2e:staging` réussis sur la cible ;
- test réel d'un fichier sain et d'un fichier EICAR, avec lecture refusée pour le fichier mis en
  quarantaine ;
- monitoring et alerting applicatifs/Edge/DB avec destinataire et procédure d'escalade ;
- restauration d'une sauvegarde réellement exécutée dans un environnement isolé, avec date,
  RPO/RTO observés et contrôle d'intégrité. Une simple mention « backups activés » ne suffit pas.

> Tant que ces points ne sont pas traités : **données entièrement fictives uniquement**.
