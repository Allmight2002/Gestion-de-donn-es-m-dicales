// =============================================================================
// test/harness/db.ts
// Boote un PostgreSQL REEL embarque (sans Docker), applique le shim Supabase puis
// les MEMES migrations que celles destinees a Supabase, et expose des aides pour
// exercer la RLS au niveau base de donnees.
//
//   * `admin` : connexion superutilisateur (postgres) = equivalent service_role
//               (contourne la RLS) -> mise en place des fixtures.
//   * `asUser(uid, fn)` : execute fn() en tant qu'utilisateur authentifie (RLS
//               appliquee), en posant le claim JWT comme le ferait Supabase.
//
// DEUX VOIES, MEME CONTRAT (`TestDb`) :
//   * voie partagee (par defaut sous Vitest) : `db-global-setup.ts` lance UN serveur
//     (`shared-db-server.mjs`) qui prepare une fois les bases modeles (shim +
//     migrations, avec ou sans seed).
//     Chaque fichier de test recoit sa PROPRE base, clonee du modele en ~0,1 s, puis
//     supprimee a `stop()`. Aucune table, ligne ni verrou consultatif n'est partage
//     entre fichiers : seuls les roles du shim sont globaux au serveur, et ils sont
//     identiques pour tous.
//   * voie isolee : un serveur et un initdb par fichier, migrations rejouees une a une.
//     Utilisee pour `beforeMigration` (tests de montee de version, qui doivent s'arreter
//     avant une migration), hors Vitest, ou si MEDDATA_TEST_DB_PER_FILE=1.
// =============================================================================
import EmbeddedPostgres from 'embedded-postgres';
import type { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  CRED,
  TEMPLATE_DB,
  TEMPLATE_SEED_DB,
  applySchema,
  listMigrations,
  newClient,
  pickBindablePort,
} from './pg-common.mjs';

/** Serveur partage annonce par le global setup aux workers Vitest. */
export interface SharedTestServer {
  port: number;
}

declare module 'vitest' {
  export interface ProvidedContext {
    meddataTestServer: SharedTestServer | null;
  }
}

export interface TestDb {
  /** Fabrique de connexions vers la base de CE fichier de test (a fermer par l'appelant). */
  pg: { getPgClient(): Client };
  admin: Client;
  /** Chaine de connexion vers la base de ce fichier (pour les scripts qui lisent SUPABASE_DB_URL). */
  url: string;
  /** Execute une fonction en tant qu'utilisateur authentifie (RLS appliquee). */
  asUser<T>(uid: string, fn: (c: Client) => Promise<T>, claims?: Record<string, unknown>): Promise<T>;
  stop(): Promise<void>;
}

function makeAsUser(connect: () => Client): TestDb['asUser'] {
  // Chaque appel asUser ouvre une connexion DEDIEE (puis la ferme). C'est le
  // patron robuste pour tester la RLS : on evite tout etat residuel partage
  // (plans, GUC) sur une connexion longue duree, qui faisait echouer a tort le
  // WITH CHECK d'un INSERT. La connexion devient `authenticated` avec le claim JWT
  // (sub = id utilisateur), exactement comme une requete Supabase.
  return async (uid, fn, claims = {}) => {
    const c = connect();
    await c.connect();
    try {
      await c.query('begin');
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: uid, role: 'authenticated', ...claims }),
      ]);
      await c.query('set local role authenticated');
      try {
        const result = await fn(c);
        await c.query('commit');
        return result;
      } catch (err) {
        await c.query('rollback');
        throw err;
      }
    } finally {
      await c.end();
    }
  };
}

async function sharedServer(): Promise<SharedTestServer | null> {
  if (process.env.MEDDATA_TEST_DB_PER_FILE === '1' || !process.env.VITEST) return null;
  const { inject } = await import('vitest');
  return inject('meddataTestServer') ?? null;
}

async function cloneTestDb(server: SharedTestServer, seed: boolean): Promise<TestDb> {
  const database = `meddata_t_${randomUUID().replace(/-/g, '')}`;
  const template = seed ? TEMPLATE_SEED_DB : TEMPLATE_DB;
  const maintenance = newClient(server.port, CRED);
  await maintenance.connect();
  try {
    await maintenance.query(`create database ${database} template ${template}`);
  } finally {
    await maintenance.end();
  }

  const connect = () => newClient(server.port, database);
  const admin = connect();
  await admin.connect();

  return {
    pg: { getPgClient: connect },
    admin,
    url: `postgresql://${CRED}:${CRED}@127.0.0.1:${server.port}/${database}`,
    asUser: makeAsUser(connect),
    async stop() {
      await admin.end();
      // `with (force)` coupe les connexions qu'un test aurait oublie de fermer.
      const drop = newClient(server.port, CRED);
      await drop.connect();
      try {
        await drop.query(`drop database if exists ${database} with (force)`);
      } finally {
        await drop.end();
      }
    },
  };
}

export async function startTestDb(opts: { seed?: boolean; beforeMigration?: string } = {}): Promise<TestDb> {
  // Migration upgrade tests populate the previous schema, then apply the real migration.
  // Reject a misspelled boundary rather than silently testing the final schema twice.
  if (opts.beforeMigration && !listMigrations().includes(opts.beforeMigration)) {
    throw new Error(`Unknown test migration boundary: ${opts.beforeMigration}`);
  }
  const server = opts.beforeMigration ? null : await sharedServer();
  if (server) return cloneTestDb(server, opts.seed === true);
  return startIsolatedTestDb(opts);
}

async function startIsolatedTestDb(opts: { seed?: boolean; beforeMigration?: string }): Promise<TestDb> {
  const databaseDir = mkdtempSync(join(tmpdir(), 'rls-pg-'));
  const port = await pickBindablePort();

  // persistent:true => embedded-postgres ne tente PAS de supprimer le data dir au
  // stop (sous Windows, le verrou fichier provoque sinon un EBUSY intermittent).
  // On nettoie nous-memes, avec retries, dans stop().
  const pg = new EmbeddedPostgres({
    databaseDir,
    user: CRED,
    password: CRED,
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
  });

  await pg.initialise();
  await pg.start();

  const admin = pg.getPgClient();
  await admin.connect();

  await applySchema(admin, opts);

  const url = `postgresql://${CRED}:${CRED}@127.0.0.1:${port}/${CRED}`;

  return {
    pg: { getPgClient: () => pg.getPgClient() },
    admin,
    url,
    asUser: makeAsUser(() => pg.getPgClient()),
    async stop() {
      await admin.end();
      await pg.stop();
      // Nettoyage best-effort du data dir temporaire (retries pour le verrou Windows).
      try {
        rmSync(databaseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        /* data dir temporaire residuel : sans consequence, l'OS le purgera */
      }
    },
  };
}
