import { assertEquals, assertThrows } from '@std/assert';
import cases from '../../../scripts/num0/decision-cases.json' with { type: 'json' };
import {
  decide,
  type Decision,
  fold,
  NoValue,
  type ReadField,
  sameValue,
  similarity,
  typedValue,
  type ZoneRead,
} from './decide.ts';
import { paperLabels } from './labels.ts';

const fr = paperLabels('fr');
const REASONS = ['non_fait', 'inconnu', 'non_applicable', 'refus', 'non_documente'].map((code) => ({
  code,
  label: fr.missingReason(code),
}));

function field(fieldKey: string, type: ReadField['type'], extra: Partial<ReadField> = {}): ReadField {
  return {
    fieldKey,
    label: fieldKey,
    type,
    unit: null,
    minValue: null,
    maxValue: null,
    options: [],
    missingReasons: REASONS,
    yesLabel: fr.yes,
    noLabel: fr.no,
    ...extra,
  };
}

const lu = (ecrit = '', coches: string[] = [], lisible = true): ZoneRead => ({ ecrit, coches, lisible });

const POIDS = field('poids', 'number', { unit: 'kg', minValue: 0, maxValue: 300 });
const AGE = field('age', 'integer', { minValue: 0, maxValue: 120 });
const MOTIF = field('motif', 'text');
const DATE = field('date', 'date');
const HEURE = field('heure', 'time');
const NAISSANCE = field('naissance', 'datetime');
const DOULEUR = field('douleur', 'boolean');
const COTE = field('cote', 'select', {
  options: [{ value: 'droit', label: 'Droit' }, { value: 'gauche', label: 'Gauche' }, {
    value: 'bilateral',
    label: 'Bilatéral',
  }],
});
const STADE = field('stade', 'select', {
  options: [{ value: 's1', label: 'Stade 1' }, { value: 's2', label: 'Stade 2' }],
  missingReasons: [],
});
const COMPLICATIONS = field('complications', 'multiselect', {
  options: [
    { value: 'infection', label: 'Infection' },
    { value: 'hemorragie', label: 'Hémorragie' },
    { value: 'thrombose', label: 'Thrombose' },
  ],
});

function reason(f: ReadField, read: ZoneRead): string {
  const error = assertThrows(() => typedValue(f, read), NoValue);
  return error.reason;
}

Deno.test('nombres : virgule, unite recopiee, bornes et format', () => {
  assertEquals(typedValue(POIDS, lu('72,5')), 72.5);
  assertEquals(typedValue(POIDS, lu('72.5 kg')), 72.5);
  assertEquals(typedValue(POIDS, lu('1 07,5')), 107.5);
  assertEquals(typedValue(POIDS, lu('٧٢')), 72);
  assertEquals(reason(POIDS, lu('725,0')), 'hors_bornes');
  assertEquals(reason(POIDS, lu('-1')), 'hors_bornes');
  assertEquals(reason(POIDS, lu('7?')), 'format');
  assertEquals(typedValue(POIDS, lu('')), null);
});

Deno.test('entiers : format strict et bornes', () => {
  assertEquals(typedValue(AGE, lu('42 ans')), 42);
  assertEquals(Object.is(typedValue(AGE, lu('-0')), 0), true);
  assertEquals(reason(AGE, lu('42,5')), 'format');
  assertEquals(reason(AGE, lu('121')), 'hors_bornes');
});

Deno.test('dates, heures, dates et heures', () => {
  assertEquals(typedValue(DATE, lu('12/03/2025')), '2025-03-12');
  assertEquals(typedValue(DATE, lu('1.3.2024')), '2024-03-01');
  assertEquals(typedValue(DATE, lu('29 / 02 / 2024')), '2024-02-29');
  assertEquals(reason(DATE, lu('12/03/25')), 'annee_ambigue');
  assertEquals(reason(DATE, lu('31/02/2025')), 'date_impossible');
  assertEquals(reason(DATE, lu('29/02/1900')), 'date_impossible');
  assertEquals(reason(DATE, lu('mars 2025')), 'format');
  assertEquals(typedValue(HEURE, lu('8h30')), '08:30');
  assertEquals(reason(HEURE, lu('24:00')), 'heure_impossible');
  assertEquals(typedValue(NAISSANCE, lu('12/03/2025 8h05')), '2025-03-12T08:05');
  assertEquals(reason(NAISSANCE, lu('12/03/2025')), 'format');
  assertEquals(reason(NAISSANCE, lu('12/03/2025 25h00')), 'heure_impossible');
});

Deno.test('texte : espaces reduits, concordance apres repli des accents et de la casse', () => {
  assertEquals(typedValue(MOTIF, lu('  Douleur   thoracique ')), 'Douleur thoracique');
  assertEquals(fold(' Céphalées  Straße '), 'cephalees strasse');
  assertEquals(sameValue(MOTIF, 'Toux et fièvre', 'TOUX ET FIEVRE'), true);
  assertEquals(sameValue(MOTIF, 'Toux et fièvre', 'Toux sèche'), false);
  assertEquals(similarity('', ''), 1);
  assertEquals(similarity('abcd', 'abce'), 0.75);
});

Deno.test('cases : booleen, liste, choix multiple dans l ordre imprime', () => {
  assertEquals(typedValue(DOULEUR, lu('', ['oui'])), true);
  assertEquals(typedValue(DOULEUR, lu('', ['Non'])), false);
  assertEquals(typedValue(DOULEUR, lu()), null);
  assertEquals(reason(DOULEUR, lu('', ['Oui', 'Non'])), 'plusieurs_cases');
  assertEquals(reason(DOULEUR, lu('oui')), 'ecrit_hors_case');
  assertEquals(reason(DOULEUR, lu('', ['Peut-être'])), 'case_inconnue');
  assertEquals(typedValue(COTE, lu('', ['Bilateral'])), 'bilateral');
  assertEquals(reason(COTE, lu('', ['Droit', 'Gauche'])), 'plusieurs_cases');
  assertEquals(typedValue(COMPLICATIONS, lu('', ['Thrombose', 'Infection', 'thrombose'])), ['infection', 'thrombose']);
  // « Stade 12 » est aussi proche de « Stade 1 » que de « Stade 2 » : ambigu, donc inconnu.
  assertEquals(reason(STADE, lu('', ['Stade 12'])), 'case_inconnue');
  assertEquals(typedValue(STADE, lu('', ['stade 2'])), 's2');
});

Deno.test('raisons de valeur manquante', () => {
  assertEquals(typedValue(POIDS, lu('', ['Inconnu'])), { __missing__: 'inconnu' });
  assertEquals(typedValue(COMPLICATIONS, lu('', ['Refus du patient'])), { __missing__: 'refus' });
  assertEquals(typedValue(DOULEUR, lu('', ['Non documente'])), { __missing__: 'non_documente' });
  assertEquals(reason(DOULEUR, lu('', ['Inconnu', 'Oui'])), 'contradiction');
  assertEquals(reason(POIDS, lu('72', ['Inconnu'])), 'contradiction');
  assertEquals(reason(POIDS, lu('', ['Inconnu', 'Non fait'])), 'contradiction');
  assertEquals(reason(STADE, lu('', ['Inconnu'])), 'case_inconnue');
});

Deno.test('decision par concordance de deux lectures', () => {
  const check = (f: ReadField, a: ZoneRead | null, b: ZoneRead | null, expected: Decision) =>
    assertEquals(decide(f, a, b), expected);
  check(POIDS, lu('72,5'), lu('72.5'), { status: 'propose', value: 72.5 });
  check(POIDS, lu('72,5'), lu('12,5'), { status: 'rien', reason: 'desaccord' });
  check(POIDS, lu(''), lu(''), { status: 'vide' });
  check(POIDS, lu(''), lu('72'), { status: 'rien', reason: 'desaccord' });
  check(POIDS, lu('', ['Inconnu']), lu('72'), { status: 'rien', reason: 'desaccord' });
  check(POIDS, lu('72'), null, { status: 'rien', reason: 'lecture_manquante' });
  check(POIDS, null, null, { status: 'rien', reason: 'lecture_manquante' });
  check(POIDS, lu('72', [], false), lu('72'), { status: 'rien', reason: 'illisible' });
  check(POIDS, lu('72'), lu('72', [], false), { status: 'rien', reason: 'illisible' });
  check(MOTIF, lu('Toux et fièvre'), lu('Toux et fievre'), { status: 'propose', value: 'Toux et fièvre' });
  check(DOULEUR, lu('', ['Oui']), lu('', ['Non']), { status: 'rien', reason: 'desaccord' });
  check(COMPLICATIONS, lu('', ['Thrombose', 'Infection']), lu('', ['Infection', 'Thrombose']), {
    status: 'propose',
    value: ['infection', 'thrombose'],
  });
});

Deno.test('parite avec values.py : decision-cases.json', () => {
  const all = cases as unknown as { field: ReadField; a: ZoneRead | null; b: ZoneRead | null; expected: Decision }[];
  assertEquals(all.length >= 60, true);
  for (const [index, item] of all.entries()) {
    assertEquals({ index, decision: decide(item.field, item.a, item.b) }, { index, decision: item.expected });
  }
});
