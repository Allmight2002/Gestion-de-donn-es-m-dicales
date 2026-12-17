// Petits utilitaires purs du panneau de lecture des feuilles papier.

/** Zones par appel a la fonction de lecture (meme limite que le serveur). */
export const MAX_ZONES_PER_REQUEST = 80;

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Egalite de deux valeurs de brouillon (nombre, texte, liste, raison de valeur manquante). */
export function sameDraftValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameDraftValue(v, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a as object).sort();
    const kb = Object.keys(b as object).sort();
    return sameDraftValue(ka, kb)
      && ka.every((k) => sameDraftValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}
