// =============================================================================
// test/harness/db-global-setup.ts  (global setup du projet Vitest `db`)
//
// Lance shared-db-server.mjs, qui demarre UN PostgreSQL embarque pour toute la suite
// et y prepare les bases modeles. `startTestDb()` clone ensuite une base par fichier
// de test au lieu de refaire initdb et de rejouer les migrations a chaque fichier.
//
// POURQUOI UN PROCESSUS SEPARE : `embedded-postgres` installe `async-exit-hook`, qui
// appelle `process.exit(0)` sur l'evenement `beforeExit`. Charge dans le processus
// principal de Vitest, il ecraserait le code de sortie 1 d'une suite en echec : la CI
// passerait au vert avec des tests rouges. Ce module ne doit donc JAMAIS importer
// `embedded-postgres`, ni db.ts qui l'importe.
//
// MEDDATA_TEST_DB_PER_FILE=1 desactive cette voie (un serveur par fichier, comme avant).
// =============================================================================
import { fork } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), 'shared-db-server.mjs');
const READY_TIMEOUT_MS = 180_000;

export default async function setup(project: TestProject): Promise<(() => Promise<void>) | void> {
  if (process.env.MEDDATA_TEST_DB_PER_FILE === '1') {
    project.provide('meddataTestServer', null);
    return;
  }

  const child = fork(SERVER, [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));

  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('PostgreSQL embarque partage : demarrage trop long'));
    }, READY_TIMEOUT_MS);
    child.once('message', (message: { port?: number; error?: string }) => {
      clearTimeout(timer);
      if (typeof message.port === 'number') resolve(message.port);
      else reject(new Error(`PostgreSQL embarque partage : ${message.error ?? 'echec inconnu'}`));
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`PostgreSQL embarque partage : processus arrete (code ${code})`));
    });
  });

  project.provide('meddataTestServer', { port });
  return async () => {
    if (child.connected) child.send('stop');
    await exited;
  };
}
