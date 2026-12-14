// =============================================================================
// test/harness/shared-db-server.mjs  (processus enfant lance par db-global-setup.ts)
//
// Demarre UN PostgreSQL embarque et y prepare deux bases modeles :
//   * meddata_tpl       : shim + toutes les migrations ;
//   * meddata_tpl_seed  : la meme, plus supabase/seed.sql.
// Les modeles sont fermes aux connexions : un test ne peut ni les modifier ni bloquer
// un clonage concurrent.
//
// Protocole IPC avec le parent : envoie { port } quand les modeles sont prets, ou
// { error } en cas d'echec ; s'arrete sur le message 'stop' ou si le parent disparait.
// =============================================================================
import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CRED,
  TEMPLATE_DB,
  TEMPLATE_SEED_DB,
  applySchema,
  applySeed,
  newClient,
  pickBindablePort,
} from './pg-common.mjs';

const databaseDir = mkdtempSync(join(tmpdir(), 'rls-pg-shared-'));
let pg = null;
let stopping = false;

async function shutdown(code) {
  if (stopping) return;
  stopping = true;
  try {
    if (pg) await pg.stop();
  } catch {
    /* arret best-effort : le data dir est supprime juste apres */
  }
  try {
    rmSync(databaseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    /* data dir temporaire residuel : sans consequence, l'OS le purgera */
  }
  process.exit(code);
}

async function withClient(port, database, fn) {
  const client = newClient(port, database);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function main() {
  const port = await pickBindablePort();
  pg = new EmbeddedPostgres({
    databaseDir,
    user: CRED,
    password: CRED,
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    // Bases jetables : la durabilite sur disque n'apporte rien et ralentit chaque
    // clonage et chaque commit. Plus de connexions pour les fichiers en parallele.
    postgresFlags: [
      '-c', 'fsync=off',
      '-c', 'synchronous_commit=off',
      '-c', 'full_page_writes=off',
      '-c', 'max_connections=300',
    ],
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();

  await withClient(port, CRED, async (maintenance) => {
    await maintenance.query(`create database ${TEMPLATE_DB}`);
    await withClient(port, TEMPLATE_DB, (tpl) => applySchema(tpl));
    await maintenance.query(`create database ${TEMPLATE_SEED_DB} template ${TEMPLATE_DB}`);
    await withClient(port, TEMPLATE_SEED_DB, (seeded) => applySeed(seeded));
    for (const name of [TEMPLATE_DB, TEMPLATE_SEED_DB]) {
      await maintenance.query(`alter database ${name} with is_template true allow_connections false`);
    }
  });
  return port;
}

process.on('message', (message) => {
  if (message === 'stop') void shutdown(0);
});
process.on('disconnect', () => void shutdown(0));

main().then(
  (port) => process.send?.({ port }),
  (error) => {
    process.send?.({ error: error instanceof Error ? error.message : String(error) });
    void shutdown(1);
  },
);
