import * as XLSX from 'xlsx';
import { describe, expect, test } from 'vitest';
import { buildDictionary, buildEncounterExport, buildPatientExport, isIdentifyingField, mergeExportFields, neutralizeExportTable, neutralizeSpreadsheetFormula, referencedTemplateVersions, toCsv, type ExportEncounter, type ExportField, type ExportPatient } from '../src/domain/export';

const v1 = '00000000-0000-0000-0000-000000000001';
const v2 = '00000000-0000-0000-0000-000000000002';
const fields: ExportField[] = [
  { fieldKey: 'retired', label: 'Ancienne mesure', scope: 'patient', section: 'clinique', type: 'text', unit: null, allowedValues: null, templateVersionIds: [v1] },
  { fieldKey: 'weight', label: 'Poids initial', scope: 'patient', section: 'clinique', type: 'number', unit: 'kg', allowedValues: null, templateVersionIds: [v1] },
  { fieldKey: 'weight', label: 'Poids renomme', scope: 'patient', section: 'clinique', type: 'number', unit: 'kg', allowedValues: null, templateVersionIds: [v2] },
  { fieldKey: 'score_a', label: 'Score', scope: 'encounter', section: 'clinique', type: 'number', unit: null, allowedValues: null, templateVersionIds: [v1, v2] },
  { fieldKey: 'score_b', label: 'Score', scope: 'encounter', section: 'biologie', type: 'number', unit: null, allowedValues: null, templateVersionIds: [v2] },
];
const patients: ExportPatient[] = [
  { code: 'P-v2', templateVersionId: v2, data: { weight: 71 } },
  { code: 'P-v1', templateVersionId: v1, data: { retired: 'preservee', weight: 70 } },
];
const encounters: ExportEncounter[] = [
  { id: 'e-years', patientCode: 'P-v1', templateVersionId: v2, encounterDate: '2024-03-01', encounterType: 'suivi', ageValue: 42, ageUnit: 'years', data: { score_a: 2, score_b: 3 } },
  { id: 'e-days', patientCode: 'P-v2', templateVersionId: v2, encounterDate: '2024-01-01', encounterType: 'suivi', ageValue: 12, ageUnit: 'days', data: { score_a: 1, score_b: 4 } },
  { id: 'e-months', patientCode: 'P-v2', templateVersionId: v1, encounterDate: '2024-02-01', encounterType: 'suivi', ageValue: 6, ageUnit: 'months', data: { score_a: 5 } },
];

describe('contrat export partage avec generate-export', () => {
  test('union multi-version conserve les anciennes valeurs, renommages et labels dupliques', () => {
    const merged = mergeExportFields(fields);
    expect(merged).toHaveLength(4);
    expect(referencedTemplateVersions(patients, encounters)).toEqual([v1, v2]);
    const table = buildPatientExport(patients, encounters, fields, 'last');
    expect(table.columns).toEqual(expect.arrayContaining(['patient__retired', 'patient__weight', 'encounter__score_a', 'encounter__score_b', 'age_value', 'age_unit']));
    expect(new Set(table.columns).size).toBe(table.columns.length);
    expect(table.rows.find((r) => r.patient_code === 'P-v1')).toMatchObject({ patient__retired: 'preservee', patient__weight: 70, age_value: 42, age_unit: 'years', encounter__score_a: 2, encounter__score_b: 3 });
    expect(table.rows.find((r) => r.patient_code === 'P-v2')).toMatchObject({ patient__retired: '', patient__weight: 71, age_value: 6, age_unit: 'months', encounter__score_a: 5, encounter__score_b: '' });
    const dictionary = buildDictionary(fields);
    expect(dictionary.rows.find((r) => r.column_id === 'patient__weight')).toMatchObject({ label: 'Poids initial', template_versions: `${v1}; ${v2}` });
  });

  test('CSV et XLSX sont reproductibles et portent age_value + age_unit', () => {
    const table = buildEncounterExport([...encounters].reverse(), [...fields].reverse());
    expect(table.rows.map((r) => [r.age_value, r.age_unit])).toEqual([[ 42, 'years' ], [ 12, 'days' ], [ 6, 'months' ]]);
    const csv = toCsv(table);
    expect(csv).toContain('age_value,age_unit');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(table.rows, { header: table.columns }), 'Export');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildDictionary(fields).rows), 'Dictionnaire');
    const parsed = XLSX.read(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }), { type: 'array' });
    expect(parsed.SheetNames).toEqual(['Export', 'Dictionnaire']);
    expect(XLSX.utils.sheet_to_json(parsed.Sheets.Export, { header: 1 })[0]).toEqual(table.columns);
  });

  test('preserve les nombres signes et neutralise les formules dangereuses en CSV et XLSX', () => {
    const safe = ['-3.5', '-1', '+2.4'];
    const dangerous = ['=SUM(A1:A2)', '@cmd', '-CMD()', '+SUM(A1:A2)'];
    for (const value of safe) expect(neutralizeSpreadsheetFormula(value)).toBe(value);
    for (const value of dangerous) expect(neutralizeSpreadsheetFormula(value)).toBe(`'${value}`);

    const table = { columns: ['value'], rows: [...safe, ...dangerous].map((value) => ({ value })) };
    expect(toCsv(table).split('\n').slice(1)).toEqual([...safe, ...dangerous.map((value) => `'${value}`)]);
    const xlsxRows = neutralizeExportTable(table).rows.map((row) => row.value);
    expect(xlsxRows).toEqual([...safe, ...dangerous.map((value) => `'${value}`)]);
  });

  test('preserve les trois valeurs manquantes codifiees en CSV et XLSX', () => {
    const missingValues = [
      { __missing__: 'non_fait' as const },
      { __missing__: 'inconnu' as const },
      { __missing__: 'non_applicable' as const },
    ];
    const exportFields: ExportField[] = [{ fieldKey: 'result', label: 'Resultat', scope: 'patient', section: 'clinique', type: 'text', unit: null, allowedValues: null }];
    const table = buildPatientExport(
      missingValues.map((value, index) => ({ code: `P${index + 1}`, data: { result: value } })),
      [],
      exportFields,
      'last',
    );
    expect(table.rows.map((row) => row.patient__result)).toEqual(['non_fait', 'inconnu', 'non_applicable']);
    expect(toCsv(table).split('\n').slice(1).map((row) => row.split(',')[1])).toEqual(['non_fait', 'inconnu', 'non_applicable']);

    const safeTable = neutralizeExportTable(table);
    const sheet = XLSX.utils.json_to_sheet(safeTable.rows, { header: safeTable.columns });
    const parsed = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true }) as unknown[][];
    expect(parsed.slice(1).map((row) => row[1])).toEqual(['non_fait', 'inconnu', 'non_applicable']);
  });

  test('rejette une sentinelle de valeur manquante dont le code est inconnu', () => {
    const exportFields: ExportField[] = [{ fieldKey: 'result', label: 'Resultat', scope: 'patient', section: 'clinique', type: 'text', unit: null, allowedValues: null }];
    expect(() => buildPatientExport([{ code: 'P1', data: { result: { __missing__: 'autre' } } }], [], exportFields, 'last'))
      .toThrow('Code de valeur manquante invalide');
  });
});

// L33 : la saisie et l'export doivent parler des MEMES raisons. Deux listes maintenues en
// parallele finissent par diverger, et une raison saisissable mais inconnue de l'export
// produit une colonne que personne ne sait relire.
describe('raisons de valeur manquante : une seule liste (L33)', () => {
  test('le domaine de saisie et le contrat d export exposent LA MEME liste', async () => {
    const domaine = await import('../src/domain/validation');
    const contrat = await import('../supabase/functions/generate-export/exportContract');
    // Identite de reference, pas seulement egalite de contenu : le domaine IMPORTE la liste
    // du contrat au lieu de la recopier. Ce test echouerait si quelqu'un la redupliquait.
    expect(domaine.MISSING_CODES).toBe(contrat.MISSING_CODES);
    expect([...domaine.MISSING_CODES]).toEqual(['non_fait', 'inconnu', 'non_applicable', 'refus', 'non_documente']);
  });

  test('les trois codes historiques sont un sous-ensemble, et gardent leur rang', async () => {
    const { HISTORIC_MISSING_CODES, MISSING_CODES } = await import('../src/domain/validation');
    for (const c of HISTORIC_MISSING_CODES) expect(MISSING_CODES).toContain(c);
    expect([...MISSING_CODES].slice(0, 3)).toEqual([...HISTORIC_MISSING_CODES]);
  });

  test('le dictionnaire documente les raisons autorisees par variable', () => {
    const dictionary = buildDictionary([
      { fieldKey: 'serologie', label: 'Sérologie', scope: 'encounter', section: 'biologie', type: 'text', unit: null, allowedValues: null, missingReasons: ['refus', 'non_documente'], templateVersionIds: [v1] },
      { fieldKey: 'sexe', label: 'Sexe', scope: 'patient', section: 'clinique', type: 'select', unit: null, allowedValues: ['f', 'm'], missingReasons: [], templateVersionIds: [v1] },
    ]);
    expect(dictionary.columns).toContain('missing_reasons');
    const bySexe = dictionary.rows.find((r) => r.field_key === 'sexe');
    const bySero = dictionary.rows.find((r) => r.field_key === 'serologie');
    expect(bySero?.missing_reasons).toBe('refus; non_documente');
    expect(bySexe?.missing_reasons).toBe('');
  });

  test('une colonne traversant deux versions documente TOUTES les raisons qu elle peut contenir', () => {
    // Sinon un code lu en face d une fiche ancienne reste inexplique dans le dictionnaire.
    const dictionary = buildDictionary([
      { fieldKey: 'examen', label: 'Examen', scope: 'encounter', section: 'clinique', type: 'text', unit: null, allowedValues: null, missingReasons: ['non_fait'], templateVersionIds: [v1] },
      { fieldKey: 'examen', label: 'Examen', scope: 'encounter', section: 'clinique', type: 'text', unit: null, allowedValues: null, missingReasons: ['non_fait', 'refus'], templateVersionIds: [v2] },
    ]);
    expect(dictionary.rows.find((r) => r.field_key === 'examen')?.missing_reasons).toBe('non_fait; refus');
  });

  test('les nouveaux codes partent TELS QUELS dans la colonne de donnees', () => {
    const table = buildPatientExport(
      [{ code: 'P-1', templateVersionId: v1, data: { refus_test: { __missing__: 'refus' }, nd_test: { __missing__: 'non_documente' } } }],
      [],
      [
        { fieldKey: 'refus_test', label: 'A', scope: 'patient', section: 'clinique', type: 'text', unit: null, allowedValues: null, templateVersionIds: [v1] },
        { fieldKey: 'nd_test', label: 'B', scope: 'patient', section: 'clinique', type: 'text', unit: null, allowedValues: null, templateVersionIds: [v1] },
      ],
      'first',
    );
    expect(table.rows[0]['patient__refus_test']).toBe('refus');
    expect(table.rows[0]['patient__nd_test']).toBe('non_documente');
  });
});

describe('variable masquee par une regle d\'affichage (L32)', () => {
  // L'export n'evalue AUCUNE regle, et c'est voulu : une regle d'affichage ne peut pas etre
  // ajoutee a une version de gabarit qui porte deja des donnees (`guard_validation_rule_inuse`),
  // et une fiche finalisee ne peut pas porter la valeur d'un champ masque (controle serveur).
  // La colonne masquee arrive donc simplement ABSENTE des donnees.
  const imagerie: ExportField[] = [
    { fieldKey: 'imagerie_faite', label: 'Imagerie faite', scope: 'encounter', section: 'paraclinique', type: 'boolean', unit: null, allowedValues: null, templateVersionIds: [v1] },
    { fieldKey: 'imagerie_type', label: 'Type d imagerie', scope: 'encounter', section: 'paraclinique', type: 'text', unit: null, allowedValues: null, templateVersionIds: [v1] },
  ];
  const rows: ExportEncounter[] = [
    { id: 'e-avec', patientCode: 'P-1', templateVersionId: v1, encounterDate: '2026-01-01', encounterType: 'consultation', data: { imagerie_faite: true, imagerie_type: 'scanner' } },
    { id: 'e-sans', patientCode: 'P-1', templateVersionId: v1, encounterDate: '2026-01-02', encounterType: 'consultation', data: { imagerie_faite: false } },
  ];

  test('la colonne reste presente, et la cellule masquee est VIDE', () => {
    const table = buildEncounterExport(rows, imagerie);
    // La colonne ne disparait pas : d'autres fiches montrent la variable, et une forme de
    // fichier qui change d'un export a l'autre casse le script d'analyse.
    expect(table.columns).toContain('encounter__imagerie_type');
    expect(table.rows.find((r) => r.encounter_id === 'e-avec')).toMatchObject({ encounter__imagerie_type: 'scanner' });
    expect(table.rows.find((r) => r.encounter_id === 'e-sans')).toMatchObject({ encounter__imagerie_type: '' });
  });

  test('la cellule vide ne se confond pas avec un code de valeur manquante', () => {
    const csv = toCsv(buildEncounterExport(rows, imagerie));
    // Une cellule vide dit « sans objet » par construction ; elle ne doit pas emprunter le
    // vocabulaire des raisons de valeur manquante, qui decrivent une saisie deliberee.
    expect(csv).not.toMatch(/non_applicable|non_documente/);
  });
});

describe('variables de formulaire identifiantes', () => {
  const field = (fieldKey: string, label: string, type: ExportField['type'] = 'text') => ({ fieldKey, label, type });

  test('noms, telephones et adresses sont reconnus', () => {
    for (const f of [
      field('Nom_prénom', 'Nom et prénom'),
      field('v1', 'Nom du patient'),
      field('Telephone', 'Numéro de téléphone'),
      field('tel', 'Tél.'),
      field('v2', 'Contact d’un parent'),
      field('Adresse', 'Adresse'),
      field('v3', 'N° de dossier'),
      field('email', 'E-mail'),
    ]) expect(isIdentifyingField(f), f.label).toBe(true);
  });

  test('les variables cliniques voisines restent exportees', () => {
    for (const f of [
      field('structure_reference', 'Nom de la structure'),
      field('residence', 'Résidence/quartier'),
      field('adresse_par', 'Adressé par'),
      field('adresse', 'Adressé'),
      field('duree_pci', 'Durée de la perte de connaissance initiale', 'integer'),
      field('poids_naissance', 'Poids de naissance', 'number'),
      field('consultation_telephone', 'Consultation par téléphone', 'boolean'),
      field('contact_tb', 'Contact avec un tuberculeux'),
      field('nom_medicament', 'Nom du médicament'),
      field('Date_naissance', 'Date de naissance', 'date'),
      field('dob', 'Date de naissance'),
    ]) expect(isIdentifyingField(f), f.label).toBe(false);
  });

  test('la date de naissance d’un formulaire sort dans le fichier, pas le nom', () => {
    const variable = (fieldKey: string, label: string, type: ExportField['type']): ExportField => ({
      fieldKey, label, type, scope: 'patient', section: 'clinique', unit: null, allowedValues: null, templateVersionIds: [v1],
    });
    const kept = [variable('nom_prenom', 'Nom et prénom', 'text'), variable('date_naissance', 'Date de naissance', 'date')]
      .filter((f) => !isIdentifyingField(f));
    const table = buildPatientExport(
      [{ code: 'P1', templateVersionId: v1, data: { nom_prenom: 'FICTIF', date_naissance: '1990-01-01' } }],
      [], kept, 'last', 'analysis',
    );
    expect(table.columns).toContain('patient__date_naissance');
    expect(table.columns).not.toContain('patient__nom_prenom');
    expect(toCsv(table)).toContain('1990-01-01');
  });
});
