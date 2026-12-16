import { errorMessage } from '../../lib/errorMessage';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useI18n, useStableTranslator } from '../../i18n/useI18n';
import { useBaseRepository } from '../../data/RepositoryProvider';
import type { BaseListing } from '../../data/bases';
import { PageHeader } from '../../components/PageHeader';
import { SkeletonList } from '../../components/Skeleton';
import { FormPreparationEditor } from './FormPreparationEditor';
import { useBaseFocus } from './baseFocus';

// Edition LIBRE du gabarit d'une base par son medecin proprietaire (cahier v3.0) :
// ajouter / modifier / supprimer des variables. Reutilise l'editeur de version (sans les
// actions admin publier/dupliquer). Le gabarit est une copie personnelle propre a la base.
export function BaseTemplateEditor() {
  const { id: baseId } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const tr = useStableTranslator();
  const bases = useBaseRepository();

  const [listing, setListing] = useState<BaseListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Audit UI mobile, lot 5 (5.9 Formulaire B) : pendant l'edition, l'editeur prend tout l'ecran
  // (ni en-tete de page, ni onglets de la base) ; la page d'une base reprend ses onglets ensuite.
  const [editing, setEditing] = useState(false);
  useBaseFocus(editing);

  const load = useCallback(async () => {
    if (!baseId) return;
    setLoading(true);
    try {
      setListing(await bases.getBase(baseId));
      setError(null);
    } catch (e) {
      setError(errorMessage(e, tr('common.error')));
    } finally {
      setLoading(false);
    }
  }, [baseId, bases, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <SkeletonList rows={5} label={t('common.loading')} />;
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!listing) return <p className="text-slate-500">{t('notfound.title')}</p>;

  const back = () => navigate(`/bases/${baseId}`);

  if (listing.role !== 'owner') return <p className="text-slate-500">{t('access.owner_only')}</p>;
  if (!listing.base.currentTemplateVersionId) return <p className="text-slate-500">{t('common.error')}</p>;

  return (
    <section className="space-y-4">
      {!editing && <PageHeader title={t('formprep.page_title')} description={t('formprep.page_description')} />}
      <FormPreparationEditor baseId={baseId!} listing={listing} onBack={back} onEditingChange={setEditing} />
    </section>
  );
}
