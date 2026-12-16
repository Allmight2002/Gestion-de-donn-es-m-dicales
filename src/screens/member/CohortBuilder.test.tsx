// @vitest-environment jsdom
// Tests de rendu du constructeur de cohorte (cahier §8.9) avec repos INJECTES.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { CohortBuilder } from './CohortBuilder';
import type { BaseRepository, BaseListing } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { CohortRepository, FilterDefinition } from '../../data/cohorts';
import type { TerminologyRepository } from '../../data/terminology';
import type { TemplateField } from '../../data/types';

const baseListing: BaseListing = {
  base: { id: 'b1', name: 'Base', specialty: null, ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner', permissions: { canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true, canExportData: true, canManageAccess: true }, templateName: 'Neuro', versionNumber: 1,
};
function field(p: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'label' | 'type' | 'scope'>): TemplateField {
  return { id: p.fieldKey, section: 'clinique', unit: null, allowedValues: null, required: false, minValue: null, maxValue: null, allowMissingCodes: false, displayOrder: 0, ...p };
}
const baseRepo = { async getBase() { return baseListing; } } as unknown as BaseRepository;
// L23 : les deux diagnostics sont ajoutes EN FIN de liste -- « Sexe » reste la premiere
// variable, dont depend le reste du fichier.
const DIAGNOSTICS = field({
  fieldKey: 'diagnostics', label: 'Diagnostics', scope: 'encounter', type: 'terminology', isMultiple: true,
});
const DIAGNOSTIC_UNIQUE = field({
  fieldKey: 'diagnostic_unique', label: 'Diagnostic principal', scope: 'encounter', type: 'terminology',
});

function makeTemplates(fields: TemplateField[]): TemplateRepository {
  return {
    async getVersion() {
      return {
        version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
        fields,
        rules: [],
      };
    },
  } as unknown as TemplateRepository;
}

const templateRepo = makeTemplates([
  field({ fieldKey: 'sexe', label: 'Sexe', scope: 'patient', type: 'select', allowedValues: ['M', 'F'] }),
  field({ fieldKey: 'poids', label: 'Poids', scope: 'patient', type: 'number' }),
  DIAGNOSTICS,
  DIAGNOSTIC_UNIQUE,
]);

const HEMATOME = { id: 'c1', code: 'S06.4', label: 'Hématome extradural', kind: 'category', depth: 3 };
const FRACTURE = { id: 'c2', code: 'S72.0', label: 'Fracture du fémur', kind: 'category', depth: 3 };
// Depot de terminologie sans copie locale : la recherche passe par le serveur simule.
const terminologyRepo = {
  search: async (needle: string) => [HEMATOME, FRACTURE].filter((c) => c.label.toLowerCase().includes(needle.toLowerCase())),
  activeRelease: async () => null,
  listEntries: async () => ({ entries: [], total: 0 }),
} as unknown as TerminologyRepository;

function makeCohorts(over: Partial<CohortRepository> = {}): CohortRepository {
  return {
    async listCohorts() { return []; },
    async preview() { return { patientCount: 5, encounterCount: 6 }; },
    async createDynamic() { return { id: 'c1' }; },
    async createSnapshot() { return { id: 'c1' }; },
    async deleteCohort() {},
    ...over,
  } as unknown as CohortRepository;
}

function renderBuilder(cohorts: CohortRepository, templates: TemplateRepository = templateRepo) {
  return render(
    <I18nProvider>
      <RepositoryProvider bases={baseRepo} templates={templates} cohorts={cohorts} terminology={terminologyRepo}>
        <MemoryRouter initialEntries={['/bases/b1/cohorts']}>
          <Routes>
            <Route path="/bases/:id/cohorts" element={<CohortBuilder />} />
          </Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

describe('CohortBuilder', () => {
  test('ajoute un filtre, calcule les effectifs, et enregistre une cohorte figee', async () => {
    const preview = vi.fn(async (_b: string, _f: FilterDefinition) => ({ patientCount: 5, encounterCount: 6 }));
    const createSnapshot = vi.fn(async (_b: string, _n: string, _f: FilterDefinition) => ({ id: 'c1' }));
    renderBuilder(makeCohorts({ preview, createSnapshot }));

    await screen.findByRole('heading', { name: 'Cohortes' });
    fireEvent.change(await screen.findByLabelText('Valeur'), { target: { value: 'M' } });
    await userEvent.click(screen.getByRole('button', { name: /ajouter ce critère/i }));
    expect(screen.getByRole('button', { name: 'Retirer' })).toBeInTheDocument(); // filtre ajoute

    await userEvent.click(screen.getByRole('button', { name: 'Voir le résultat' }));
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    expect((preview.mock.calls[0][1] as FilterDefinition).conditions).toHaveLength(1);

    fireEvent.change(screen.getByLabelText('Nom de la cohorte'), { target: { value: 'Cohorte M' } });
    await userEvent.click(screen.getByRole('button', { name: 'Créer la cohorte' }));
    expect(createSnapshot).toHaveBeenCalledTimes(1);
    expect(createSnapshot.mock.calls[0][1]).toBe('Cohorte M');
  });

  test('audit externe : une valeur non numerique sur un champ nombre est refusee AVANT l ajout', async () => {
    renderBuilder(makeCohorts());
    await screen.findByRole('heading', { name: 'Cohortes' });

    // Champ « Poids » (number) + valeur texte -> erreur explicite, PAS de filtre ajoute
    // (cote base, value_cmp replierait en tri lexical silencieux).
    await screen.findByLabelText('Valeur');
    fireEvent.change(screen.getByLabelText('Variable'), { target: { value: 'poids' } });
    fireEvent.change(screen.getByLabelText('Valeur'), { target: { value: 'abc' } });
    await userEvent.click(screen.getByRole('button', { name: /ajouter ce critère/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Poids.*num/i);
    expect(screen.queryByRole('button', { name: 'Retirer' })).toBeNull();

    // Virgule decimale toleree : « 12,5 » passe et est normalisee en « 12.5 ».
    fireEvent.change(screen.getByLabelText('Valeur'), { target: { value: '12,5' } });
    await userEvent.click(screen.getByRole('button', { name: /ajouter ce critère/i }));
    expect(screen.getByRole('button', { name: 'Retirer' })).toBeInTheDocument();
    expect(screen.getByText(/12\.5/)).toBeInTheDocument();
  });

  test('modifier les criteres invalide les effectifs avant l enregistrement', async () => {
    renderBuilder(makeCohorts());
    await screen.findByRole('heading', { name: 'Cohortes' });

    fireEvent.change(await screen.findByLabelText('Valeur'), { target: { value: 'F' } });
    await userEvent.click(screen.getByRole('button', { name: /ajouter ce critère/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Voir le résultat' }));

    expect(await screen.findByLabelText('Nom de la cohorte')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retirer' }));

    expect(screen.queryByLabelText('Nom de la cohorte')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Voir le résultat' })).toHaveClass('btn-primary');
  });

  test('une cohorte dynamique affiche son effectif vivant et peut etre figee sous un nom modifiable', async () => {
    const filter: FilterDefinition = { conditions: [{ scope: 'patient', field: 'sexe', op: 'eq', value: 'F' }] };
    const preview = vi.fn(async () => ({ patientCount: 7, encounterCount: 9 }));
    const createSnapshot = vi.fn(async (_b: string, _n: string, _f: FilterDefinition) => ({ id: 'frozen' }));
    renderBuilder(makeCohorts({
      preview,
      createSnapshot,
      async listCohorts() {
        return [{ id: 'dynamic-1', name: 'Suivi F', cohortType: 'dynamic', snapshotAt: null, memberCount: 0, filterDefinition: filter, validatedOnly: true }];
      },
    }));

    expect(await screen.findByText((_, element) => element?.textContent === '7 patients · 9 rencontres')).toBeInTheDocument();
    // Audit UI mobile, lot 4 (5.8-A) : deux lignes ; l'aide derriere un ⓘ, les actions dans « ⋯ ».
    const card = screen.getByRole('heading', { name: 'Suivi F' }).closest('li') as HTMLLIElement;
    expect(card).toHaveTextContent('Population mise à jour automatiquement · 7 patients · 9 rencontres');
    expect(screen.queryByText(/figez-la avant de l’exporter/i)).toBeNull();
    await userEvent.click(within(card).getByRole('button', { name: 'En savoir plus' }));
    expect(screen.getByRole('dialog', { name: 'En savoir plus' })).toHaveTextContent(/figez-la avant de l’exporter/i);
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    await userEvent.click(within(card).getByRole('button', { name: 'Actions · Suivi F' }));
    // Une cohorte dynamique ne s'exporte pas telle quelle : « ⋯ » propose de la figer.
    expect(within(card).queryByRole('button', { name: 'Exporter' })).toBeNull();
    await userEvent.click(within(card).getByRole('button', { name: 'Figer maintenant' }));

    const name = await screen.findByLabelText('Nom de la cohorte figée');
    expect((name as HTMLInputElement).value).toContain('Suivi F');
    await userEvent.clear(name);
    await userEvent.type(name, 'Analyse F figée');
    await userEvent.click(screen.getByRole('button', { name: 'Créer la cohorte figée' }));

    await waitFor(() => expect(createSnapshot).toHaveBeenCalledWith('b1', 'Analyse F figée', filter, true));
  });

  // Le figeage ne trie plus : il fige la population telle qu'elle est, et l'export ecarte
  // lui-meme les fiches incompletes. L'avertissement « non exportable en l'etat » n'a donc
  // plus d'objet, et la case « donnees verifiees » n'est plus qu'un filtre facultatif.
  test('la cohorte fige toute la population, sans avertissement ni etape de plus', async () => {
    const createSnapshot = vi.fn(async () => ({ id: 'snapshot' }));
    renderBuilder(makeCohorts({ createSnapshot }));

    await screen.findByRole('heading', { name: 'Cohortes' });
    expect(screen.getByRole('checkbox', { name: /inclure uniquement les données vérifiées/i })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Voir le résultat' }));
    fireEvent.change(await screen.findByLabelText('Nom de la cohorte'), { target: { value: 'Avec brouillons' } });
    await userEvent.click(screen.getByRole('button', { name: 'Créer la cohorte' }));

    await waitFor(() => expect(createSnapshot).toHaveBeenCalledWith('b1', 'Avec brouillons', { conditions: [] }, false));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('supprime une cohorte apres confirmation et la retire de la liste', async () => {
    const deleteCohort = vi.fn(async () => {});
    let listed = true;
    renderBuilder(makeCohorts({
      deleteCohort,
      async listCohorts() {
        return listed
          ? [{ id: 'snapshot-1', name: 'Doublon', cohortType: 'snapshot', snapshotAt: '2026-08-13T00:00:00Z', memberCount: 2, filterDefinition: { conditions: [] }, validatedOnly: true }]
          : [];
      },
    }));

    expect(await screen.findByText('Doublon')).toBeInTheDocument();
    // Deux lignes : le nom, puis la date de figeage et l'effectif ; les actions dans « ⋯ ».
    expect(screen.getByText('Doublon').closest('li')).toHaveTextContent(/Figée le .+ · 2 patients/);
    expect(screen.queryByRole('button', { name: 'Supprimer' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Actions · Doublon' }));
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    expect(await screen.findByRole('dialog', { name: 'Supprimer cette cohorte ?' })).toHaveTextContent(/exports.*conserv/i);
    listed = false;
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la cohorte' }));
    await waitFor(() => expect(deleteCohort).toHaveBeenCalledWith('snapshot-1'));
    expect(await screen.findByText('Aucune cohorte enregistrée')).toBeInTheDocument();
  });

  test('« ⋯ » d une cohorte figee ouvre son export', async () => {
    const cohorts = makeCohorts({
      async listCohorts() {
        return [{ id: 'snapshot-1', name: 'Analyse', cohortType: 'snapshot', snapshotAt: '2026-08-13T00:00:00Z', memberCount: 1, filterDefinition: { conditions: [] }, validatedOnly: false }];
      },
    });
    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} cohorts={cohorts} terminology={terminologyRepo}>
          <MemoryRouter initialEntries={['/bases/b1/cohorts']}>
            <Routes>
              <Route path="/bases/:id/cohorts" element={<CohortBuilder />} />
              <Route path="/bases/:id/cohorts/:cohortId/export" element={<p>Export de la cohorte</p>} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Actions · Analyse' }));
    await userEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    expect(await screen.findByText('Export de la cohorte')).toBeInTheDocument();
  });

  test('sur telephone, les etapes tiennent en une ligne', async () => {
    renderBuilder(makeCohorts());
    await screen.findByRole('heading', { name: 'Cohortes' });
    // Liste vide : le constructeur est ouvert d'emblee, a l'etape 1.
    expect(await screen.findByText('Étape 1/3')).toBeInTheDocument();
    expect(screen.getByText('Étape 1/3').closest('p')).toHaveTextContent('Étape 1/3 · Définir la population');
    expect(screen.getByText('Étape 1/3').closest('p')).toHaveClass('sm:hidden');
    expect(screen.getByRole('list', { name: 'Progression' })).toHaveClass('max-sm:hidden');
  });
});

// L23 — une egalite sur une liste de diagnostics produirait un resultat faux SANS le
// signaler, et une cohorte fausse ne se voit pas : elle se publie. L'interface ne doit donc
// offrir que la presence.
describe('CohortBuilder — variables multivaluees (L23)', () => {
  async function chooseField(fieldKey: string) {
    await screen.findByRole('heading', { name: 'Cohortes' });
    fireEvent.change(screen.getByLabelText('Variable'), { target: { value: fieldKey } });
  }

  test('un diagnostic multivalue n offre que la presence, jamais l egalite', async () => {
    renderBuilder(makeCohorts());
    await chooseField('diagnostics');

    const comparaison = screen.getByLabelText('Comparaison');
    expect(within(comparaison).getByRole('option', { name: 'porte au moins un de' })).toBeInTheDocument();
    expect(within(comparaison).getByRole('option', { name: 'ne porte aucun de' })).toBeInTheDocument();
    expect(within(comparaison).getAllByRole('option')).toHaveLength(2);
    expect(within(comparaison).queryByRole('option', { name: 'est' })).toBeNull();
    expect(within(comparaison).queryByRole('option', { name: 'figure dans la liste' })).toBeNull();
  });

  test('le critere enregistre porte les CODES choisis dans le referentiel', async () => {
    const preview = vi.fn(async (_b: string, _f: FilterDefinition) => ({ patientCount: 3, encounterCount: 4 }));
    renderBuilder(makeCohorts({ preview }));
    await chooseField('diagnostics');

    await userEvent.type(screen.getByRole('combobox', { name: 'Valeur' }), 'extra');
    await userEvent.click(await screen.findByRole('option', { name: 'Hématome extradural' }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Valeur' }), 'fract');
    await userEvent.click(await screen.findByRole('option', { name: 'Fracture du fémur' }));
    await userEvent.click(screen.getByRole('button', { name: /ajouter ce critère/i }));

    await userEvent.click(screen.getByRole('button', { name: 'Voir le résultat' }));
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    expect((preview.mock.calls[0][1] as FilterDefinition).conditions).toEqual([
      { scope: 'encounter', field: 'diagnostics', op: 'has_any', value: ['S06.4', 'S72.0'] },
    ]);
  });

  // Le piege : `draftOp` vaut `eq` a l'initialisation et n'est recalcule que par le
  // changement de variable. Si la PREMIERE variable de la base est un diagnostic multivalue,
  // l'ecran doit quand meme produire un critere de presence.
  test('quand la premiere variable est multivaluee, le critere reste un critere de presence', async () => {
    const preview = vi.fn(async (_b: string, _f: FilterDefinition) => ({ patientCount: 1, encounterCount: 1 }));
    renderBuilder(makeCohorts({ preview }), makeTemplates([DIAGNOSTICS]));
    await screen.findByRole('heading', { name: 'Cohortes' });

    await userEvent.type(await screen.findByRole('combobox', { name: 'Valeur' }), 'extra');
    await userEvent.click(await screen.findByRole('option', { name: 'Hématome extradural' }));
    await userEvent.click(screen.getByRole('button', { name: /ajouter ce critère/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Voir le résultat' }));

    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    expect((preview.mock.calls[0][1] as FilterDefinition).conditions[0].op).toBe('has_any');
  });

  // L34 : le serveur compare desormais le CODE du couple { code, libelle }. Le diagnostic
  // unitaire retrouve « est », « n'est pas » et « figure dans », la valeur venant du referentiel.
  test('un diagnostic a valeur unique offre est, n est pas et figure dans', async () => {
    renderBuilder(makeCohorts());
    await chooseField('diagnostic_unique');

    const comparaison = screen.getByLabelText('Comparaison');
    expect(within(comparaison).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['est', 'n’est pas', 'figure dans la liste']);
    expect(screen.queryByText(/non filtrable/i)).toBeNull();
  });

  test('« n est pas » sur un diagnostic unitaire envoie le CODE choisi dans le referentiel', async () => {
    const preview = vi.fn(async (_b: string, _f: FilterDefinition) => ({ patientCount: 2, encounterCount: 2 }));
    renderBuilder(makeCohorts({ preview }));
    await chooseField('diagnostic_unique');
    fireEvent.change(screen.getByLabelText('Comparaison'), { target: { value: 'neq' } });

    await userEvent.type(screen.getByRole('combobox', { name: 'Valeur' }), 'extra');
    await userEvent.click(await screen.findByRole('option', { name: 'Hématome extradural' }));
    await userEvent.click(screen.getByRole('button', { name: /ajouter ce critère/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Voir le résultat' }));

    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    expect((preview.mock.calls[0][1] as FilterDefinition).conditions).toEqual([
      { scope: 'encounter', field: 'diagnostic_unique', op: 'neq', value: 'S06.4' },
    ]);
  });

  test('« figure dans » sur un diagnostic unitaire envoie la liste des codes', async () => {
    const preview = vi.fn(async (_b: string, _f: FilterDefinition) => ({ patientCount: 2, encounterCount: 2 }));
    renderBuilder(makeCohorts({ preview }));
    await chooseField('diagnostic_unique');
    fireEvent.change(screen.getByLabelText('Comparaison'), { target: { value: 'in' } });

    await userEvent.type(screen.getByRole('combobox', { name: 'Valeur' }), 'extra');
    await userEvent.click(await screen.findByRole('option', { name: 'Hématome extradural' }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Valeur' }), 'fract');
    await userEvent.click(await screen.findByRole('option', { name: 'Fracture du fémur' }));
    await userEvent.click(screen.getByRole('button', { name: /ajouter ce critère/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Voir le résultat' }));

    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    expect((preview.mock.calls[0][1] as FilterDefinition).conditions).toEqual([
      { scope: 'encounter', field: 'diagnostic_unique', op: 'in', value: ['S06.4', 'S72.0'] },
    ]);
    // La consigne « valeurs separees par des virgules » ne vaut pas pour un choix au referentiel.
    expect(screen.queryByText(/séparées par des virgules/i)).toBeNull();
  });

  test('les autres types gardent exactement leurs comparaisons', async () => {
    renderBuilder(makeCohorts());
    await chooseField('poids');

    const comparaison = screen.getByLabelText('Comparaison');
    expect(within(comparaison).getAllByRole('option')).toHaveLength(8);
    expect(within(comparaison).getByRole('option', { name: 'est compris entre' })).toBeInTheDocument();
  });
});

// L35 : `jsonb_matches` compare « p_data ->> field ». La cle d'une variable calculee n'existe
// dans aucune fiche : le filtre serait MUET, pas faux -- il rendrait zero dossier sans que
// rien ne l'explique. La variable est donc absente de la liste, et l'ecran dit pourquoi.
describe('CohortBuilder — variables calculees (L35)', () => {
  const DUREE = field({
    fieldKey: 'duree_sejour', label: 'Durée de séjour', scope: 'encounter', type: 'integer',
    formula: 'date_sortie - date_entree',
  });

  test('la variable calculee n’est PAS proposee comme critere', async () => {
    renderBuilder(makeCohorts(), makeTemplates([
      field({ fieldKey: 'sexe', label: 'Sexe', scope: 'patient', type: 'select', allowedValues: ['M', 'F'] }),
      DUREE,
    ]));
    await screen.findByRole('heading', { name: 'Cohortes' });
    const variable = screen.getByLabelText('Variable');
    expect(within(variable).getByRole('option', { name: /Sexe/ })).toBeInTheDocument();
    expect(within(variable).queryByRole('option', { name: /Durée de séjour/ })).toBeNull();
  });

  test('l’ecran EXPLIQUE l’absence, au lieu de la laisser passer pour un oubli', async () => {
    renderBuilder(makeCohorts(), makeTemplates([
      field({ fieldKey: 'sexe', label: 'Sexe', scope: 'patient', type: 'select', allowedValues: ['M', 'F'] }),
      DUREE,
    ]));
    await screen.findByRole('heading', { name: 'Cohortes' });
    const notice = await screen.findByText(/Variables calculées exclues des filtres/);
    expect(notice).toHaveTextContent('Durée de séjour');
    // Lot 3 : le pourquoi et le geste utile s'ouvrent derriere ⓘ.
    await userEvent.click(within(notice).getByRole('button', { name: 'En savoir plus' }));
    expect(screen.getByRole('dialog', { name: 'En savoir plus' })).toHaveTextContent(/Filtrez plutôt sur les variables qui servent à leur calcul/);
  });

  test('sans variable calculee, aucune explication n’encombre l’ecran', async () => {
    renderBuilder(makeCohorts());
    await screen.findByRole('heading', { name: 'Cohortes' });
    expect(screen.queryByText(/Variables calculées exclues des filtres/)).toBeNull();
  });
});
