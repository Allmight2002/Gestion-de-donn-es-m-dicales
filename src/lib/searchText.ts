/**
 * Forme comparable d'un texte pour une recherche a l'ecran : sans casse ni accents,
 * ligatures developpees (« œdème » = « oedeme »), apostrophes unifiees, espaces reduits.
 * Sans cela, « fievre » ne trouve pas « Fièvre » : sur un clavier de telephone, taper
 * les accents est l'exception, pas la regle.
 */
export function foldForSearch(text: string): string {
  return text
    .replace(/[’ʼ]/g, "'")
    .toLocaleLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
