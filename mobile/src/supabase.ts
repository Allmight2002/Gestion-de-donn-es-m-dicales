// Client Supabase de l'application (cle anon). La session est rangee dans la base chiffree.
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import * as db from './db';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = url && anonKey
  ? createClient(url, anonKey, {
    auth: {
      storage: {
        getItem: (key: string) => db.getItem(`auth:${key}`),
        setItem: (key: string, value: string) => db.setItem(`auth:${key}`, value),
        removeItem: (key: string) => db.removeItem(`auth:${key}`),
      },
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
    // Meme contrat que le site pour les fonctions de diagnostic.
    global: { headers: { 'x-meddata-diagnosis-contract': '1' } },
  })
  : null;

// Le jeton n'est rafraichi que pendant que l'application est a l'ecran.
AppState.addEventListener('change', (state) => {
  if (state === 'active') void supabase?.auth.startAutoRefresh();
  else void supabase?.auth.stopAutoRefresh();
});
