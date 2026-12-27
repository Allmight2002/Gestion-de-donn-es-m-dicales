/* eslint-disable @typescript-eslint/no-require-imports, no-undef -- configuration Metro en CommonJS */
// Les regles de saisie et d'affichage sont celles du site : Metro doit pouvoir lire ../src et le
// contrat de calcul partage avec la fonction d'export.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [
  path.resolve(__dirname, '../src'),
  path.resolve(__dirname, '../supabase/functions'),
];

module.exports = config;
