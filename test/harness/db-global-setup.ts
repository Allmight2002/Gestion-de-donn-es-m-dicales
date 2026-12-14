// =============================================================================
// test/harness/db-global-setup.ts  (global setup du projet Vitest `db`)
//
// Demarre UN PostgreSQL embarque pour toute la suite et y prepare deux bases modeles :
//   * meddata_tpl       : shim + toutes les migrations ;
//   * meddata_tpl_seed  : la meme, plus supabase/seed.sql.
// `startTestDb()` clone ensuite une base par fichier de test (`create database ...
// template ...`) au lieu de refaire initdb et de rejouer les migrations a chaque
// fichier. Les modeles sont fermes aux connexions : un test ne peut ni les modifier
// ni bloquer un clonage concurrent.
//
// MEDDATA_TEST_DB_PER_FILE=1 desactive cette voie (un serveur par fichier, comme avant).
// =============================================================================
import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import {
  TEMPLATE_DB,
  TEMPLATE_SEED_DB,
  applySchema,
  applySeed,
  newClient,
  pickBindablePort,
} from './db.js';

export default async function setup(project: TestProject): Promise<(() => Promise<void>) | void> {
  if (process.env.MEDDATA_TEST_DB_PER_FILE === '1') {
    project.provide('meddataTestServer', null);
    return;
  }

  const databaseDir = mkdtempSync(join(tmpdir(), 'rls-pg-shared-'));
  const port = await pickBindablePort();
  const pg = new EmbeddedPostgres({
    databaseDir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    // Bases jetables : la durabilite sur disque n'apporte rien et ralentit chaque
    // clonage et chaque commit. Plus de connexions pour les fichiers en parallele.
    postgresFlags: ['-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off',
      '-c', 'max_connections=300'],
    onLog: () => {},
  });

  const stop = async () => {
    await pg.stop();
    try {
      rmSync(databaseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      /* data dir temporaire residuel : sans consequence, l'OS le purgera */
    }
  };

  await pg.initialise();
  await pg.start();
  try {
    const maintenance = newClient(port, 'postgres');
    await maintenance.connect();
    try {
      await maintenance.query(`create database ${TEMPLATE_DB}`);
      const tpl = newClient(port, TEMPLATE_DB);
      await tpl.connect();
      try {
        await applySchema(tpl);
      } finally {
        await tpl.end();
      }

      await maintenance.query(`create database ${TEMPLATE_SEED_DB} template ${TEMPLATE_DB}`);
      const seeded = newClient(port, TEMPLATE_SEED_DB);
      await seeded.connect();
      try {
        await applySeed(seeded);
      } finally {
        await seeded.end();
      }

      for (const name of [TEMPLATE_DB, TEMPLATE_SEED_DB]) {
        await maintenance.query(`alter database ${name} with is_template true allow_connections false`);
      }
    } finally {
      await maintenance.end();
    }
  } catch (err) {
    await stop();
    throw err;
  }

  project.provide('meddataTestServer', { port });
  return stop;
}
