// Decision d'une zone lue sur un formulaire papier : de deux lectures brutes a une proposition.
//
// Le modele de vision ne fait que RECOPIER (ecriture manuscrite, libelles des cases cochees).
// Ici, du code deterministe convertit chaque lecture en valeur typee avec le type, les bornes et
// les options du formulaire, puis ne propose une valeur que si les deux lectures independantes
// A et B concordent. Dans le doute, rien n'est propose (regle n°4) : annee sur deux chiffres,
// case et son contraire cochees, texte rendu differemment, nombre hors bornes...
//
// Portage EXACT de `scripts/num0/values.py` (banc NUM-0). Les deux implementations partagent
// `scripts/num0/decision-cases.json`, genere par Python et verifie par `decide_test.ts` : toute
// modification se fait des deux cotes, puis le fichier est regenere. Pour rester identique au
// bit pres : comparaison de chaines par l'algorithme de `difflib.SequenceMatcher` (Ratcliff et
// Obershelp, avec sa regle « autojunk » des 200 caracteres), repli des accents et de la casse
// comme Python (`unicodedata.combining`, `str.casefold`, espaces au sens de `str.isspace`),
// chiffres au sens Unicode (`\d` de Python : categorie Nd).
//
// Valeurs produites (conventions du brouillon de l'application) : raison de valeur manquante
// `{ __missing__: code }`, booleen, cle d'option, liste de cles dans l'ordre des options,
// nombre, date `AAAA-MM-JJ`, heure `HH:MM`, date et heure `AAAA-MM-JJTHH:MM`, texte aux
// espaces reduits. Module pur : aucune API Deno, aucun import.

export type ReadFieldType =
  | 'number'
  | 'integer'
  | 'text'
  | 'date'
  | 'datetime'
  | 'time'
  | 'boolean'
  | 'select'
  | 'multiselect';

export interface ReadField {
  fieldKey: string;
  label: string;
  type: ReadFieldType;
  unit: string | null;
  minValue: number | null;
  maxValue: number | null;
  /** Options actives, dans l'ordre imprime (liste et choix multiple). */
  options: { value: string; label: string }[];
  /** Raisons de valeur manquante, avec leur libelle imprime. */
  missingReasons: { code: string; label: string }[];
  /** Libelles imprimes des cases d'un booleen. */
  yesLabel: string;
  noLabel: string;
}

/** Lecture brute d'une zone : ce que le modele a recopie, sans interpretation. */
export interface ZoneRead {
  ecrit: string;
  coches: string[];
  lisible: boolean;
}

export type Decision =
  | { status: 'propose'; value: unknown }
  | { status: 'vide' }
  | { status: 'rien'; reason: string };

/** La lecture ne donne pas de valeur proposable ; le motif sert aux mesures. */
export class NoValue extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'NoValue';
  }
}

/** Similarite minimale entre les deux lectures d'un texte libre pour le proposer. */
export const TEXT_AGREEMENT = 0.92;
/** Similarite minimale entre un libelle lu et un libelle imprime. */
export const LABEL_MATCH = 0.85;

const MISSING_KEY = '__missing__';

// --- Chaines « a la Python » -------------------------------------------------------------

/** Espaces au sens de `str.isspace` (et de `\s` dans `re`) : differe de `\s` en JavaScript. */
const PY_SPACE = '\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const SPACE_RUN = new RegExp(`[${PY_SPACE}]+`, 'gu');
const SPACE_EDGES = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, 'gu');
const DIGIT = /^\p{Nd}$/u;

/** `str.strip()` sans argument. */
function strip(text: string): string {
  return text.replace(SPACE_EDGES, '');
}

/** `re.sub(r"\s+", " ", text)`. */
function collapseSpaces(text: string): string {
  return text.replace(SPACE_RUN, ' ');
}

let combiningRanges: [number, number][] | null = null;
let caseFolds: Map<number, string> | null = null;

function isCombining(codePoint: number): boolean {
  combiningRanges ??= COMBINING.split(',').map((item) => {
    const [low, high] = item.split('-');
    return [parseInt(low, 16), parseInt(high ?? low, 16)];
  });
  let lo = 0;
  let hi = combiningRanges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [low, high] = combiningRanges[mid];
    if (codePoint < low) hi = mid - 1;
    else if (codePoint > high) lo = mid + 1;
    else return true;
  }
  return false;
}

/** `str.casefold()` : `toLowerCase` caractere par caractere, sauf les ecarts listes par Python. */
function casefold(text: string): string {
  caseFolds ??= new Map(
    CASEFOLD.split(' ').map((item) => {
      const [from, to] = item.split(':');
      return [parseInt(from, 16), String.fromCodePoint(...to.split('.').map((hex) => parseInt(hex, 16)))];
    }),
  );
  let out = '';
  for (const ch of text) out += caseFolds.get(ch.codePointAt(0)!) ?? ch.toLowerCase();
  return out;
}

/** Repli des accents, des espaces et de la casse : `fold` de values.py. */
export function fold(text: string): string {
  let bare = '';
  for (const ch of text.normalize('NFKD')) if (!isCombining(ch.codePointAt(0)!)) bare += ch;
  return casefold(strip(collapseSpaces(bare)));
}

/** Valeur d'un chiffre Unicode : les chiffres Nd sont codes par series contigues de 0 a 9. */
function digitValue(ch: string): number {
  let codePoint = ch.codePointAt(0)!;
  let offset = 0;
  while (codePoint > 0 && DIGIT.test(String.fromCodePoint(codePoint - 1))) {
    codePoint--;
    offset++;
  }
  return offset % 10;
}

function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (ch) => String(digitValue(ch)));
}

// --- difflib.SequenceMatcher(None, a, b).ratio() -----------------------------------------

/** Taille totale des blocs communs, comme `get_matching_blocks` de difflib (sans fonction junk). */
function matchingCharacters(a: string[], b: string[]): number {
  const b2j = new Map<string, number[]>();
  b.forEach((ch, j) => {
    const indices = b2j.get(ch);
    if (indices) indices.push(j);
    else b2j.set(ch, [j]);
  });
  if (b.length >= 200) {
    // autojunk : un element present plus de 1 % des fois (+1) n'amorce plus de correspondance.
    const limit = Math.floor(b.length / 100) + 1;
    for (const [ch, indices] of b2j) if (indices.length > limit) b2j.delete(ch);
  }
  const longest = (alo: number, ahi: number, blo: number, bhi: number): [number, number, number] => {
    let besti = alo;
    let bestj = blo;
    let bestsize = 0;
    let j2len = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>();
      for (const j of b2j.get(a[i]) ?? []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) ?? 0) + 1;
        next.set(j, k);
        if (k > bestsize) {
          besti = i - k + 1;
          bestj = j - k + 1;
          bestsize = k;
        }
      }
      j2len = next;
    }
    // Extension sur les elements egaux voisins (les elements « populaires » compris).
    while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) {
      besti--;
      bestj--;
      bestsize++;
    }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && a[besti + bestsize] === b[bestj + bestsize]) {
      bestsize++;
    }
    return [besti, bestj, bestsize];
  };
  let total = 0;
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  while (queue.length > 0) {
    const [alo, ahi, blo, bhi] = queue.pop()!;
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k === 0) continue;
    total += k;
    if (alo < i && blo < j) queue.push([alo, i, blo, j]);
    if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
  }
  return total;
}

/** `difflib.SequenceMatcher(None, a, b).ratio()`, par points de code comme Python. */
export function similarity(a: string, b: string): number {
  const first = Array.from(a);
  const second = Array.from(b);
  const length = first.length + second.length;
  return length === 0 ? 1 : (2 * matchingCharacters(first, second)) / length;
}

// --- Cases imprimees ---------------------------------------------------------------------

interface Choice {
  value: unknown;
  label: string;
  kind: 'option' | 'missing_reason';
}

/** Cases imprimees du champ, dans l'ordre : options (Oui/Non pour un booleen), puis raisons. */
function choicesOf(field: ReadField): Choice[] {
  let options: { value: unknown; label: string }[] = [];
  if (field.type === 'boolean') {
    options = [{ value: true, label: field.yesLabel }, { value: false, label: field.noLabel }];
  } else if (field.type === 'select' || field.type === 'multiselect') {
    options = field.options.map((o) => ({ value: o.value, label: o.label }));
  }
  return [
    ...options.map((o): Choice => ({ ...o, kind: 'option' })),
    ...field.missingReasons.map((r): Choice => ({ value: r.code, label: r.label, kind: 'missing_reason' })),
  ];
}

/** Indice du libelle imprime le plus proche, ou null (aucun assez proche, ou deux proches). */
function matchLabel(read: string, choices: Choice[]): number | null {
  const target = fold(read);
  const scored = choices.map((c, i): [number, number] => [similarity(target, fold(c.label)), i]);
  // Tri decroissant sur (ratio, indice), comme `sort(reverse=True)` sur des tuples.
  scored.sort((x, y) => y[0] - x[0] || y[1] - x[1]);
  if (scored.length === 0 || scored[0][0] < LABEL_MATCH) return null;
  if (scored.length > 1 && scored[1][0] >= LABEL_MATCH && scored[1][0] > scored[0][0] - 0.05) {
    return null; // deux libelles proches : ambigu
  }
  return scored[0][1];
}

// --- Conversions -------------------------------------------------------------------------

const UNIT_SUFFIX = new RegExp(`[${PY_SPACE}]*[a-zA-Z°%/²µ]+[a-zA-Z°%/²µ\\p{Nd}]*$`, 'u');
const INTEGER = /^[-+]?\p{Nd}+$/u;
const DECIMAL = /^[-+]?(\p{Nd}+(\.\p{Nd}*)?|\.\p{Nd}+)$/u;
const DATE_RE = new RegExp(
  `^(\\p{Nd}{1,2})[${PY_SPACE}]*[/.\\-][${PY_SPACE}]*(\\p{Nd}{1,2})[${PY_SPACE}]*[/.\\-][${PY_SPACE}]*` +
    `(\\p{Nd}{2}|\\p{Nd}{4})$`,
  'u',
);
const TIME_RE = new RegExp(`^(\\p{Nd}{1,2})[${PY_SPACE}]*[:hH.][${PY_SPACE}]*(\\p{Nd}{2})$`, 'u');

function toNumber(digits: string): number {
  return Number(asciiDigits(digits));
}

function parseNumber(text: string, integer: boolean): number {
  let cleaned = strip(text).replaceAll('\u00a0', ' ');
  cleaned = cleaned.replace(UNIT_SUFFIX, ''); // unite recopiee
  cleaned = cleaned.replaceAll(' ', '').replaceAll(',', '.');
  if (integer) {
    if (!INTEGER.test(cleaned)) throw new NoValue('format');
    return toNumber(cleaned) + 0; // `int('-0')` vaut 0
  }
  if (!DECIMAL.test(cleaned)) throw new NoValue('format');
  return toNumber(cleaned);
}

const pad = (value: number, width: number) => String(value).padStart(width, '0');

function parseDate(text: string): string {
  const match = DATE_RE.exec(strip(text));
  if (!match) throw new NoValue('format');
  const [, dayText, monthText, yearText] = match;
  if (Array.from(yearText).length === 2) throw new NoValue('annee_ambigue');
  const day = toNumber(dayText);
  const month = toNumber(monthText);
  const year = toNumber(yearText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) {
    throw new NoValue('date_impossible');
  }
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

function parseTime(text: string): string {
  const match = TIME_RE.exec(strip(text));
  if (!match) throw new NoValue('format');
  const hours = toNumber(match[1]);
  const minutes = toNumber(match[2]);
  if (hours > 23 || minutes > 59) throw new NoValue('heure_impossible');
  return `${pad(hours, 2)}:${pad(minutes, 2)}`;
}

// --- Decision ----------------------------------------------------------------------------

/** Valeur typee d'UNE lecture. `null` : lu comme vide. Leve `NoValue` sinon. */
export function typedValue(field: ReadField, read: ZoneRead): unknown {
  if (!read.lisible) throw new NoValue('illisible');
  const written = strip(read.ecrit ?? '');
  const ticked = (read.coches ?? []).filter((label) => strip(label) !== '');
  const choices = choicesOf(field);
  const matched = new Set<number>();
  for (const label of ticked) {
    const index = matchLabel(label, choices);
    if (index === null) throw new NoValue('case_inconnue');
    matched.add(index);
  }
  const ordered = [...matched].sort((x, y) => x - y).map((i) => choices[i]); // ordre imprime
  const reasons = ordered.filter((c) => c.kind === 'missing_reason');
  const options = ordered.filter((c) => c.kind === 'option');
  if (reasons.length > 0) {
    if (reasons.length > 1 || options.length > 0 || written) throw new NoValue('contradiction');
    return { [MISSING_KEY]: reasons[0].value };
  }

  const kind = field.type;
  if (kind === 'boolean' || kind === 'select' || kind === 'multiselect') {
    if (written) throw new NoValue('ecrit_hors_case');
    if (options.length === 0) return null;
    const values: unknown[] = [];
    for (const choice of options) if (!values.includes(choice.value)) values.push(choice.value);
    if (kind === 'multiselect') return values;
    if (values.length > 1) throw new NoValue('plusieurs_cases');
    return values[0];
  }
  if (options.length > 0) throw new NoValue('case_inattendue');
  if (!written) return null;
  if (kind === 'integer' || kind === 'number') {
    const value = parseNumber(written, kind === 'integer');
    const { minValue: low, maxValue: high } = field;
    if ((low !== null && low !== undefined && value < low) || (high !== null && high !== undefined && value > high)) {
      throw new NoValue('hors_bornes');
    }
    return value;
  }
  if (kind === 'date') return parseDate(written);
  if (kind === 'time') return parseTime(written);
  if (kind === 'datetime') {
    const parts = written.split(SPACE_RUN);
    if (parts.length < 2) throw new NoValue('format');
    return `${parseDate(parts.slice(0, -1).join(' '))}T${parseTime(parts[parts.length - 1])}`;
  }
  return collapseSpaces(written); // texte
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
      keys.every((k) =>
        Object.hasOwn(b, k) && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
      );
  }
  return false;
}

/** Deux valeurs typees concordent-elles ? Texte : similarite apres repli ; nombre : a 1e-9 pres. */
export function sameValue(field: ReadField, a: unknown, b: unknown): boolean {
  if (a === null || a === undefined || b === null || b === undefined) {
    return (a === null || a === undefined) && (b === null || b === undefined);
  }
  if (field.type === 'text' && typeof a === 'string' && typeof b === 'string') {
    return similarity(fold(a), fold(b)) >= TEXT_AGREEMENT;
  }
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
  return deepEqual(a, b);
}

/**
 * Proposition pour une zone a partir des deux lectures independantes. Statuts : `propose`
 * (valeur concordante), `vide` (les deux lectures voient une zone vide), `rien` (pas de
 * proposition, avec un motif). Seul `propose` remplit le brouillon.
 */
export function decide(field: ReadField, a: ZoneRead | null, b: ZoneRead | null): Decision {
  if (a === null || b === null) return { status: 'rien', reason: 'lecture_manquante' };
  let valueA: unknown;
  let valueB: unknown;
  try {
    valueA = typedValue(field, a);
    valueB = typedValue(field, b);
  } catch (error) {
    if (error instanceof NoValue) return { status: 'rien', reason: error.reason };
    throw error;
  }
  if (!sameValue(field, valueA, valueB)) return { status: 'rien', reason: 'desaccord' };
  if (valueA === null) return { status: 'vide' };
  return { status: 'propose', value: valueA };
}

// --- Tables Unicode (ne pas modifier a la main) ------------------------------------------
// Genere par scripts/num0/gen-decision-cases.py --tables : Unicode 15.1.0 (Python 3.13).
const COMBINING = [
  '300-34e,350-36f,483-487,591-5bd,5bf,5c1-5c2,5c4-5c5,5c7,610-61a,64b-65f,670,6d6-6dc,6df-6e4,6e7-6e8',
  '6ea-6ed,711,730-74a,7eb-7f3,7fd,816-819,81b-823,825-827,829-82d,859-85b,898-89f,8ca-8e1,8e3-8ff,93c',
  '94d,951-954,9bc,9cd,9fe,a3c,a4d,abc,acd,b3c,b4d,bcd,c3c,c4d,c55-c56,cbc,ccd,d3b-d3c,d4d,dca,e38-e3a',
  'e48-e4b,eb8-eba,ec8-ecb,f18-f19,f35,f37,f39,f71-f72,f74,f7a-f7d,f80,f82-f84,f86-f87,fc6,1037',
  '1039-103a,108d,135d-135f,1714-1715,1734,17d2,17dd,18a9,1939-193b,1a17-1a18,1a60,1a75-1a7c,1a7f',
  '1ab0-1abd,1abf-1ace,1b34,1b44,1b6b-1b73,1baa-1bab,1be6,1bf2-1bf3,1c37,1cd0-1cd2,1cd4-1ce0,1ce2-1ce8',
  '1ced,1cf4,1cf8-1cf9,1dc0-1dff,20d0-20dc,20e1,20e5-20f0,2cef-2cf1,2d7f,2de0-2dff,302a-302f,3099-309a',
  'a66f,a674-a67d,a69e-a69f,a6f0-a6f1,a806,a82c,a8c4,a8e0-a8f1,a92b-a92d,a953,a9b3,a9c0,aab0,aab2-aab4',
  'aab7-aab8,aabe-aabf,aac1,aaf6,abed,fb1e,fe20-fe2f,101fd,102e0,10376-1037a,10a0d,10a0f,10a38-10a3a',
  '10a3f,10ae5-10ae6,10d24-10d27,10eab-10eac,10efd-10eff,10f46-10f50,10f82-10f85,11046,11070,1107f',
  '110b9-110ba,11100-11102,11133-11134,11173,111c0,111ca,11235-11236,112e9-112ea,1133b-1133c,1134d',
  '11366-1136c,11370-11374,11442,11446,1145e,114c2-114c3,115bf-115c0,1163f,116b6-116b7,1172b',
  '11839-1183a,1193d-1193e,11943,119e0,11a34,11a47,11a99,11c3f,11d42,11d44-11d45,11d97,11f41-11f42',
  '16af0-16af4,16b30-16b36,16ff0-16ff1,1bc9e,1d165-1d169,1d16d-1d172,1d17b-1d182,1d185-1d18b',
  '1d1aa-1d1ad,1d242-1d244,1e000-1e006,1e008-1e018,1e01b-1e021,1e023-1e024,1e026-1e02a,1e08f',
  '1e130-1e136,1e2ae,1e2ec-1e2ef,1e4ec-1e4ef,1e8d0-1e8d6,1e944-1e94a',
].join(',');
const CASEFOLD = [
  'b5:3bc df:73.73 149:2bc.6e 17f:73 1f0:6a.30c 345:3b9 390:3b9.308.301 3b0:3c5.308.301 3c2:3c3 3d0:3b2',
  '3d1:3b8 3d5:3c6 3d6:3c0 3f0:3ba 3f1:3c1 3f5:3b5 587:565.582 13a0:13a0 13a1:13a1 13a2:13a2 13a3:13a3',
  '13a4:13a4 13a5:13a5 13a6:13a6 13a7:13a7 13a8:13a8 13a9:13a9 13aa:13aa 13ab:13ab 13ac:13ac 13ad:13ad',
  '13ae:13ae 13af:13af 13b0:13b0 13b1:13b1 13b2:13b2 13b3:13b3 13b4:13b4 13b5:13b5 13b6:13b6 13b7:13b7',
  '13b8:13b8 13b9:13b9 13ba:13ba 13bb:13bb 13bc:13bc 13bd:13bd 13be:13be 13bf:13bf 13c0:13c0 13c1:13c1',
  '13c2:13c2 13c3:13c3 13c4:13c4 13c5:13c5 13c6:13c6 13c7:13c7 13c8:13c8 13c9:13c9 13ca:13ca 13cb:13cb',
  '13cc:13cc 13cd:13cd 13ce:13ce 13cf:13cf 13d0:13d0 13d1:13d1 13d2:13d2 13d3:13d3 13d4:13d4 13d5:13d5',
  '13d6:13d6 13d7:13d7 13d8:13d8 13d9:13d9 13da:13da 13db:13db 13dc:13dc 13dd:13dd 13de:13de 13df:13df',
  '13e0:13e0 13e1:13e1 13e2:13e2 13e3:13e3 13e4:13e4 13e5:13e5 13e6:13e6 13e7:13e7 13e8:13e8 13e9:13e9',
  '13ea:13ea 13eb:13eb 13ec:13ec 13ed:13ed 13ee:13ee 13ef:13ef 13f0:13f0 13f1:13f1 13f2:13f2 13f3:13f3',
  '13f4:13f4 13f5:13f5 13f8:13f0 13f9:13f1 13fa:13f2 13fb:13f3 13fc:13f4 13fd:13f5 1c80:432 1c81:434',
  '1c82:43e 1c83:441 1c84:442 1c85:442 1c86:44a 1c87:463 1c88:a64b 1e96:68.331 1e97:74.308 1e98:77.30a',
  '1e99:79.30a 1e9a:61.2be 1e9b:1e61 1e9e:73.73 1f50:3c5.313 1f52:3c5.313.300 1f54:3c5.313.301',
  '1f56:3c5.313.342 1f80:1f00.3b9 1f81:1f01.3b9 1f82:1f02.3b9 1f83:1f03.3b9 1f84:1f04.3b9 1f85:1f05.3b9',
  '1f86:1f06.3b9 1f87:1f07.3b9 1f88:1f00.3b9 1f89:1f01.3b9 1f8a:1f02.3b9 1f8b:1f03.3b9 1f8c:1f04.3b9',
  '1f8d:1f05.3b9 1f8e:1f06.3b9 1f8f:1f07.3b9 1f90:1f20.3b9 1f91:1f21.3b9 1f92:1f22.3b9 1f93:1f23.3b9',
  '1f94:1f24.3b9 1f95:1f25.3b9 1f96:1f26.3b9 1f97:1f27.3b9 1f98:1f20.3b9 1f99:1f21.3b9 1f9a:1f22.3b9',
  '1f9b:1f23.3b9 1f9c:1f24.3b9 1f9d:1f25.3b9 1f9e:1f26.3b9 1f9f:1f27.3b9 1fa0:1f60.3b9 1fa1:1f61.3b9',
  '1fa2:1f62.3b9 1fa3:1f63.3b9 1fa4:1f64.3b9 1fa5:1f65.3b9 1fa6:1f66.3b9 1fa7:1f67.3b9 1fa8:1f60.3b9',
  '1fa9:1f61.3b9 1faa:1f62.3b9 1fab:1f63.3b9 1fac:1f64.3b9 1fad:1f65.3b9 1fae:1f66.3b9 1faf:1f67.3b9',
  '1fb2:1f70.3b9 1fb3:3b1.3b9 1fb4:3ac.3b9 1fb6:3b1.342 1fb7:3b1.342.3b9 1fbc:3b1.3b9 1fbe:3b9',
  '1fc2:1f74.3b9 1fc3:3b7.3b9 1fc4:3ae.3b9 1fc6:3b7.342 1fc7:3b7.342.3b9 1fcc:3b7.3b9 1fd2:3b9.308.300',
  '1fd3:3b9.308.301 1fd6:3b9.342 1fd7:3b9.308.342 1fe2:3c5.308.300 1fe3:3c5.308.301 1fe4:3c1.313',
  '1fe6:3c5.342 1fe7:3c5.308.342 1ff2:1f7c.3b9 1ff3:3c9.3b9 1ff4:3ce.3b9 1ff6:3c9.342 1ff7:3c9.342.3b9',
  '1ffc:3c9.3b9 ab70:13a0 ab71:13a1 ab72:13a2 ab73:13a3 ab74:13a4 ab75:13a5 ab76:13a6 ab77:13a7',
  'ab78:13a8 ab79:13a9 ab7a:13aa ab7b:13ab ab7c:13ac ab7d:13ad ab7e:13ae ab7f:13af ab80:13b0 ab81:13b1',
  'ab82:13b2 ab83:13b3 ab84:13b4 ab85:13b5 ab86:13b6 ab87:13b7 ab88:13b8 ab89:13b9 ab8a:13ba ab8b:13bb',
  'ab8c:13bc ab8d:13bd ab8e:13be ab8f:13bf ab90:13c0 ab91:13c1 ab92:13c2 ab93:13c3 ab94:13c4 ab95:13c5',
  'ab96:13c6 ab97:13c7 ab98:13c8 ab99:13c9 ab9a:13ca ab9b:13cb ab9c:13cc ab9d:13cd ab9e:13ce ab9f:13cf',
  'aba0:13d0 aba1:13d1 aba2:13d2 aba3:13d3 aba4:13d4 aba5:13d5 aba6:13d6 aba7:13d7 aba8:13d8 aba9:13d9',
  'abaa:13da abab:13db abac:13dc abad:13dd abae:13de abaf:13df abb0:13e0 abb1:13e1 abb2:13e2 abb3:13e3',
  'abb4:13e4 abb5:13e5 abb6:13e6 abb7:13e7 abb8:13e8 abb9:13e9 abba:13ea abbb:13eb abbc:13ec abbd:13ed',
  'abbe:13ee abbf:13ef fb00:66.66 fb01:66.69 fb02:66.6c fb03:66.66.69 fb04:66.66.6c fb05:73.74',
  'fb06:73.74 fb13:574.576 fb14:574.565 fb15:574.56b fb16:57e.576 fb17:574.56d',
].join(' ');
