// ESLint (audit interne F-6) — filet complementaire de tsc et des tests : detecte les
// TOURNURES a risque (dependance de hook oubliee / closure perimee comme §7.2, promesse
// non geree, variable morte) pendant l'ecriture, avant qu'elles ne deviennent des bugs.
// Outil de DEV uniquement : rien n'entre dans le bundle de production.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dev-dist/**',
      'coverage/**',
      // Sorties d'execution de tests, deja ignorees par git : elles n'ont ni la
      // configuration ni les conventions du depot.
      'test-results/**',
      'playwright-report/**',
      // Outillage d'agent, deja ignore par git. Les copies de travail qu'il y depose
      // portent leur propre tsconfig.json : sans cette exclusion, typescript-eslint ne
      // sait plus quelle racine choisir et refuse d'analyser TOUT le depot.
      '.claude/**',
      // Source tierce integree telle quelle, controlee par version + SHA-256.
      'supabase/functions/_shared/vendor/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['supabase/functions/**/*.ts'],
    languageOptions: { globals: { ...globals.deno, ...globals.browser } },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      // LA regle qui aurait signale la famille de bugs §7.2 (closure de hook perimee).
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      // Convention du projet : un prefixe `_` marque une valeur volontairement ignoree.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },
  {
    // Scripts Node (ESM) + tests + configs : globals Node en plus du navigateur (jsdom).
    files: ['scripts/**/*.mjs', 'services/**/*.mjs', 'test/**/*.ts', 'test/**/*.mjs', '*.config.js', '*.config.ts', 'vitest.config.ts', 'vite.config.ts'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Scenarios de verification navigateur : pilotes depuis Node, mais le code passe a
    // `page.evaluate` s'execute DANS la page. Les deux jeux de globales y sont legitimes ;
    // les scripts Node ordinaires, eux, gardent leur liste stricte ci-dessus.
    files: ['verification/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
);
