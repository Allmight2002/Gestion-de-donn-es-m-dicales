// Application Android : qui garde sur son telephone une copie consultable des patients, et
// combien de temps. Regles PURES, sans reseau ni stockage, testees avec la suite du site.
//
// La copie ne contient jamais l'identite (`download_base_snapshot`). La garder est reserve a
// qui peut modifier les identites de la base : proprietaire, ou medecin invite qui voit les
// identites et modifie les donnees. Jamais un compte de mission. Les autres n'ont hors ligne
// que le nombre de patients.

/** Meme duree maximale que la copie hors-ligne du site (docs/securite-mode-hors-ligne.md). */
export const OFFLINE_COPY_TTL_MS = 24 * 60 * 60 * 1000;
/** Ecart d'horloge tolere : au-dela, une horloge reculee ne prolonge pas la copie. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * `canWriteIdentity` est la reponse du serveur (`can_write_identity`). Cette fonction admet aussi
 * certains comptes de mission : le role global les ecarte.
 */
export function keepsOfflineCopy(globalRole: string | null | undefined, canWriteIdentity: boolean): boolean {
  return globalRole === 'medecin' && canWriteIdentity;
}

export function isCopyFresh(cachedAt: number, now: number): boolean {
  const age = now - cachedAt;
  return age >= -CLOCK_SKEW_MS && age < OFFLINE_COPY_TTL_MS;
}

export interface BaseSummary {
  id: string;
  name: string;
  /** Nombre au dernier passage en ligne. */
  patientCount: number;
  keepsCopy: boolean;
  /** Peut ajouter un patient (le formulaire est alors garde sur le telephone). */
  canEnter: boolean;
}

export interface OfflineServer<S, F> {
  /** Bases lisibles par la personne connectee. */
  listBases(): Promise<{ id: string; name: string; canEnter: boolean }[]>;
  countPatients(baseId: string): Promise<number>;
  keepsCopy(baseId: string): Promise<boolean>;
  downloadCopy(baseId: string): Promise<S | null>;
  /** Formulaire de saisie d'un nouveau patient : aucune donnee de patient. */
  downloadForm(baseId: string): Promise<F | null>;
}

export interface OfflineStore<S, F> {
  saveBases(bases: BaseSummary[]): Promise<void>;
  saveCopy(baseId: string, snapshot: S, cachedAt: number): Promise<void>;
  saveForm(baseId: string, form: F, cachedAt: number): Promise<void>;
  deleteCopiesExcept(baseIds: readonly string[]): Promise<void>;
  deleteFormsExcept(baseIds: readonly string[]): Promise<void>;
}

/**
 * Met le telephone a jour. Les copies auxquelles la personne n'a plus droit sont effacees AVANT
 * tout telechargement : une coupure ensuite ne les laisse pas en place. Une erreur de lecture des
 * droits remonte sans rien effacer d'autre ; la copie restante expire d'elle-meme.
 */
export async function refreshOfflineData<S, F>(
  server: OfflineServer<S, F>,
  store: OfflineStore<S, F>,
  now: () => number = Date.now,
): Promise<BaseSummary[]> {
  const bases: BaseSummary[] = [];
  for (const base of await server.listBases()) {
    const [patientCount, keepsCopy] = await Promise.all([
      server.countPatients(base.id),
      server.keepsCopy(base.id),
    ]);
    bases.push({ id: base.id, name: base.name, patientCount, keepsCopy, canEnter: base.canEnter });
  }
  const allowed = bases.filter((base) => base.keepsCopy).map((base) => base.id);
  const enterable = bases.filter((base) => base.canEnter).map((base) => base.id);
  await store.deleteCopiesExcept(allowed);
  await store.deleteFormsExcept(enterable);
  await store.saveBases(bases);
  for (const baseId of enterable) {
    const form = await server.downloadForm(baseId);
    if (form !== null) await store.saveForm(baseId, form, now());
  }
  for (const baseId of allowed) {
    const snapshot = await server.downloadCopy(baseId);
    if (snapshot !== null) await store.saveCopy(baseId, snapshot, now());
  }
  return bases;
}
