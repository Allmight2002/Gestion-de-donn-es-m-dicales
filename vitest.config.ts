import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { availableParallelism } from 'node:os';

// Fichiers DB en parallele : borne a 4 (le runner CI standard a 4 coeurs) et
// surchargeable par MEDDATA_TEST_DB_WORKERS (1 = execution en serie).
const DB_WORKERS = Math.max(
  1,
  Number(process.env.MEDDATA_TEST_DB_WORKERS) || Math.min(4, availableParallelism()),
);

// Deux projets de test :
//  * db  : tests de securite RLS sur PostgreSQL embarque (Node, une base clonee par fichier).
//  * web : tests de composants React (jsdom).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          // Un seul PostgreSQL embarque pour la suite (test/harness/db-global-setup.ts) ;
          // chaque fichier recoit sa propre base clonee d'un modele deja migre, et les
          // fichiers tournent en parallele sans partager de donnees. Les tests de montee
          // de version (`beforeMigration`) gardent leur propre serveur. Pour revenir a
          // l'ancien mode (un serveur par fichier, en serie) :
          //   MEDDATA_TEST_DB_PER_FILE=1 MEDDATA_TEST_DB_WORKERS=1 npm run test:rls
          name: 'db',
          include: ['test/**/*.test.ts'],
          environment: 'node',
          pool: 'forks',
          globalSetup: ['./test/harness/db-global-setup.ts'],
          fileParallelism: DB_WORKERS > 1,
          maxWorkers: DB_WORKERS,
          // Vitest 4 exige un groupe distinct quand deux projets n'ont pas le meme
          // maxWorkers ; sans lui, `npm test` n'executait AUCUN test. Le groupe 0 (db)
          // passe en entier avant le groupe 1 (web) : les budgets de temps des tests DB
          // ne subissent pas la charge des tests de rendu.
          sequence: { groupOrder: 0 },
          hookTimeout: 180_000,
          testTimeout: 60_000,
        },
      },
      {
        plugins: [react(), VitePWA({ registerType: 'prompt', devOptions: { enabled: false } })],
        // __APP_VERSION__ est injecte au build ; on le definit aussi en test pour que l'ecran
        // d'etat du systeme se rende sans ReferenceError.
        define: {
          __APP_VERSION__: JSON.stringify('test'),
          __GIT_COMMIT__: JSON.stringify('test-commit'),
          __GIT_BRANCH__: JSON.stringify('test-branch'),
          __BUILD_TIME__: JSON.stringify('2026-07-07T00:00:00.000Z'),
        },
        test: {
          name: 'web',
          include: ['src/**/*.test.tsx'],
          environment: 'jsdom',
          setupFiles: ['./src/test-setup.ts'],
          globals: true,
          testTimeout: 20_000,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
