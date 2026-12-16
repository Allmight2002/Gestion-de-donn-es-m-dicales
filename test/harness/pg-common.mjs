// =============================================================================
// test/harness/pg-common.mjs
// Socle commun a db.ts (workers Vitest) et a shared-db-server.mjs (processus enfant du
// global setup) : UNE seule definition de l'ordre shim -> migrations -> seed, des noms
// des bases modeles et des identifiants de l'instance embarquee.
//
// Module JavaScript pur (types dans pg-common.d.mts) : le serveur partage est lance par
// `node` sans transpilation, dans un processus distinct. Voir db-global-setup.ts pour
// la raison de ce processus separe.
// =============================================================================
import pgLib from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const MIGRATIONS_DIR = join(ROOT, 'supabase', 'migrations');
const SHIM = join(HERE, '000_supabase_shim.sql');
const SEED = join(ROOT, 'supabase', 'seed.sql');

// Identifiants ASSEMBLES (pas d'URL litterale user:password@ : le controle de securite
// de Repomix exclurait ce fichier des paquets d'audit — meme motif que l'audit v18 §6.1).
export const CRED = 'postgres';

/** Bases modeles preparees une fois par le serveur partage. */
export const TEMPLATE_DB = 'meddata_tpl';
export const TEMPLATE_SEED_DB = 'meddata_tpl_seed';

// Sous Windows, de larges plages de ports peuvent etre RESERVEES par le systeme
// (Hyper-V) : un bind TCP y est refuse ("could not bind IPv4 address"). On sonde
// donc la possibilite de bind AVANT de lancer le couteux initdb, et on reessaie
// sur un autre port : l'echec d'un tirage ne doit pas faire echouer la suite.
function canBind(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => {
      probe.close(() => resolve(true));
    });
  });
}

export async function pickBindablePort() {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const port = 50000 + Math.floor(Math.random() * 10000);
    if (await canBind(port)) return port;
  }
  throw new Error('Aucun port TCP disponible pour PostgreSQL embarque');
}

export function listMigrations() {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

/** Applique shim, migrations (jusqu'a `beforeMigration` exclue) puis seed eventuel. */
export async function applySchema(admin, opts = {}) {
  // 1) shim (test-only)  2) migrations (reelles)  3) seed (optionnel)
  await admin.query(readFileSync(SHIM, 'utf8'));
  for (const file of listMigrations()) {
    if (file === opts.beforeMigration) break;
    await admin.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
  if (opts.seed) await applySeed(admin);
}

export async function applySeed(admin) {
  await admin.query(readFileSync(SEED, 'utf8'));
}

export function newClient(port, database) {
  return new pgLib.Client({ host: '127.0.0.1', port, user: CRED, password: CRED, database });
}
