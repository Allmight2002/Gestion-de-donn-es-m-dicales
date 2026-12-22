// Photos de feuilles papier choisies depuis l'accueil d'une base, pour la saisie « une photo,
// une fiche » (spec dossier papier vers fiche, §2.1).
//
// Les photos restent EN MEMOIRE de l'onglet : rien n'est ecrit sur l'appareil ni envoye tel
// quel. Un rechargement de la page les oublie, et la saisie reprend a la main. La file est
// videe a la derniere photo ou quand la personne arrete.

export interface QueuedPhoto {
  photo: File;
  /** Position de la photo, comptee a partir de 1. */
  position: number;
  total: number;
}

const queues = new Map<string, { photos: File[]; index: number }>();

export const paperPhotoQueue = {
  /** Remplace la file de la base par ces photos. */
  start(baseId: string, photos: readonly File[]): void {
    const images = photos.filter((photo) => photo.type === '' || photo.type.startsWith('image/'));
    if (images.length === 0) queues.delete(baseId);
    else queues.set(baseId, { photos: [...images], index: 0 });
  },
  /** Photo a saisir maintenant, ou null s'il n'y en a plus. */
  current(baseId: string): QueuedPhoto | null {
    const queue = queues.get(baseId);
    if (!queue || queue.index >= queue.photos.length) return null;
    return { photo: queue.photos[queue.index], position: queue.index + 1, total: queue.photos.length };
  },
  /** Photos pas encore saisies, la photo courante en tete. */
  remaining(baseId: string): File[] {
    const queue = queues.get(baseId);
    return queue ? queue.photos.slice(queue.index) : [];
  },
  /** Passe les `count` photos utilisees ; rend null et vide la file apres la derniere. */
  advance(baseId: string, count = 1): QueuedPhoto | null {
    const queue = queues.get(baseId);
    if (!queue) return null;
    queue.index += Math.max(1, count);
    const next = this.current(baseId);
    if (!next) queues.delete(baseId);
    return next;
  },
  clear(baseId: string): void {
    queues.delete(baseId);
  },
};
