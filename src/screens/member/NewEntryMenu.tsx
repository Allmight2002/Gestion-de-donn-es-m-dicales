// Bouton « + » d'une base : nouvelle entree saisie a la main, ou selection de photos de feuilles
// papier, une photo donnant une fiche (spec dossier papier vers fiche, §2.1).
import { useRef, type ChangeEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Plus } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { Menu, MenuItem } from '../../components/Menu';
import { paperPhotoQueue } from '../../data/paperPhotoQueue';

/** Ouvre le selecteur de photos (plusieurs a la fois) puis la saisie de la premiere. */
function usePhotoPicker(baseId: string) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    paperPhotoQueue.start(baseId, files);
    if (paperPhotoQueue.current(baseId)) navigate(`/bases/${baseId}/patients/new/manual?photo=1`);
  };
  const input = (
    <input ref={inputRef} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden
      onChange={onChange} data-testid="new-entry-photos" />
  );
  return { input, pick: () => inputRef.current?.click() };
}

export function NewEntryMenu({ baseId, photos, trigger, triggerClassName, className }: {
  baseId: string;
  /** Faux hors ligne : la lecture d'une photo demande une connexion. */
  photos: boolean;
  trigger: ReactNode;
  triggerClassName: string;
  className?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const picker = usePhotoPicker(baseId);
  const manual = () => navigate(`/bases/${baseId}/patients/new/manual`);
  if (!photos) {
    return (
      <div className={className}>
        <button type="button" onClick={manual} className={triggerClassName} aria-label={t('patient.new')}>{trigger}</button>
      </div>
    );
  }
  return (
    <div className={className}>
      {picker.input}
      <Menu
        triggerLabel={t('patient.new')}
        triggerClassName={triggerClassName}
        triggerContent={trigger}
        panelClassName="card absolute right-0 z-30 mt-2 w-60 max-w-[calc(100vw-2rem)] p-2 shadow-lg"
      >
        <MenuItem onSelect={manual}>{t('newentry.manual')}</MenuItem>
        <MenuItem onSelect={picker.pick}>{t('newentry.photos')}</MenuItem>
      </Menu>
    </div>
  );
}

/** Base vide : les deux facons de commencer, cote a cote. */
export function NewEntryButtons({ baseId, photos }: { baseId: string; photos: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const picker = usePhotoPicker(baseId);
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <button type="button" onClick={() => navigate(`/bases/${baseId}/patients/new/manual`)} className="btn-primary">
        <Plus size={16} aria-hidden /> {t('newentry.manual')}
      </button>
      {photos && (
        <>
          {picker.input}
          <button type="button" onClick={picker.pick} className="btn-secondary">{t('newentry.photos')}</button>
        </>
      )}
    </div>
  );
}
