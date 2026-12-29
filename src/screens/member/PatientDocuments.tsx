import { useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, FileText, Image as ImageIcon, Maximize2, X } from 'lucide-react';
import { InspectionStatusBadge, RetryInspectionButton } from '../../components/InspectionStatusBadge';
import { useModalFocus } from '../../components/useModalFocus';
import type { AttachmentItem } from '../../data/attachments';
import { isInspectionReadable, isInspectionRetryable } from '../../data/inspection';
import { useAttachmentRepository, useAuditRepository } from '../../data/RepositoryProvider';
import { useI18n } from '../../i18n/useI18n';
import { errorMessage } from '../../lib/errorMessage';
import { DeleteWithReason } from './DeleteWithReason';

// Meme seuil que la barre laterale : a partir de la, il y a la place d'afficher a cote.
const WIDE = '(min-width: 1024px)';

const isImage = (a: AttachmentItem) => (a.mimeType ?? '').startsWith('image/');

/** Le document ouvert. `beside` : affiche dans la colonne ; `full` : par-dessus la page. */
type Viewer = { id: string; url: string | null; error: string | null; beside: boolean; full: boolean };

// §11 — Documents d'une fiche. Toute la ligne se touche et le document s'affiche a l'ecran :
// en plein ecran sur telephone, dans la colonne de droite sur ordinateur. L'URL signee (et
// l'audit) ne sont generes qu'a l'ouverture, et a chaque ouverture : elle expire vite.
export function PatientDocuments({
  patientId, attachments, canEdit, busy, onAdd, onRetry, onDeleted, className = '',
}: {
  patientId: string;
  attachments: AttachmentItem[];
  canEdit: boolean;
  busy: boolean;
  onAdd: () => void;
  onRetry: (id: string) => void;
  onDeleted: () => void | Promise<void>;
  className?: string;
}) {
  const { t } = useI18n();
  const repo = useAttachmentRepository();
  const audit = useAuditRepository();
  const [viewer, setViewer] = useState<Viewer | null>(null);
  // Une reponse tardive (autre document touche, document referme) est ignoree.
  const request = useRef(0);
  const shown = attachments.find((a) => a.id === viewer?.id);

  const close = () => { request.current += 1; setViewer(null); };
  const setFull = (full: boolean) => setViewer((current) => current && { ...current, full });

  async function open(a: AttachmentItem) {
    if (viewer?.id === a.id && !viewer.error) { close(); return; }
    const ticket = ++request.current;
    const beside = typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches;
    setViewer({ id: a.id, url: null, error: null, beside, full: !beside });
    try {
      const url = await repo.attachmentUrl(a.id, a.filePath);
      if (ticket !== request.current) return;
      if (url) void audit.logAttachmentRead(a.id);
      setViewer((current) => current && { ...current, url, error: url ? null : t('common.error') });
    } catch (e) {
      if (ticket !== request.current) return;
      setViewer((current) => current && { ...current, error: errorMessage(e, t('common.error')) });
    }
  }

  const content = (a: AttachmentItem, current: Viewer, imageClassName: string): ReactNode => {
    if (current.error) return <p role="alert" className="break-words text-sm text-red-600">{current.error}</p>;
    if (!current.url) return <p role="status" className="text-sm text-slate-500">{t('common.loading')}</p>;
    if (!isImage(a)) {
      // Un vrai lien, touche par la personne : aucun navigateur ne le bloque, contrairement a
      // une fenetre ouverte apres l'attente de l'URL.
      return (
        <a href={current.url} target="_blank" rel="noopener noreferrer" className="btn-secondary">
          {t('image.open')}
        </a>
      );
    }
    return (
      <img
        src={current.url}
        alt={a.label ?? a.kind ?? ''}
        onError={() => setViewer((v) => v && { ...v, error: t('common.error') })}
        className={imageClassName}
      />
    );
  };

  return (
    <div className={className}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-700">{t('image.section')}</h2>
        {canEdit && (
          <button type="button" onClick={onAdd} className="text-sm text-teal-700 hover:underline">
            + {t('image.add')}
          </button>
        )}
      </div>
      {attachments.length === 0 ? (
        <p className="text-sm text-slate-500">{t('image.none')}</p>
      ) : (
        <ul className="space-y-3">
          {attachments.map((a) => {
            const readable = isInspectionReadable(a.inspectionStatus);
            const current = viewer?.id === a.id ? viewer : null;
            const Icon = isImage(a) ? ImageIcon : FileText;
            return (
              <li key={a.id}>
                <button
                  type="button"
                  disabled={!readable}
                  aria-expanded={!!current}
                  onClick={() => void open(a)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Icon size={20} aria-hidden className="shrink-0 text-slate-500" />
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{a.label ?? a.kind}</span>
                  <span className="shrink-0 text-xs font-medium text-teal-700">
                    {readable ? t('image.view') : t('inspection.blocked')}
                  </span>
                  {readable && (
                    <ChevronRight size={16} aria-hidden className={`shrink-0 text-slate-400 transition motion-reduce:transition-none ${current?.beside ? 'rotate-90' : ''}`} />
                  )}
                </button>
                {current?.beside && (
                  <div className="mt-2">
                    {isImage(a) && current.url && !current.error ? (
                      <button type="button" onClick={() => setFull(true)} className="block w-full cursor-zoom-in">
                        {content(a, current, 'max-h-[60vh] w-full rounded-xl border border-slate-200 object-contain')}
                        <span className="mt-1 flex items-center justify-center gap-1 text-xs font-medium text-teal-700">
                          <Maximize2 size={14} aria-hidden /> {t('image.enlarge')}
                        </span>
                      </button>
                    ) : content(a, current, '')}
                  </div>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-2 px-1">
                  <InspectionStatusBadge status={a.inspectionStatus} />
                  {canEdit && isInspectionRetryable(a.inspectionStatus) && (
                    <RetryInspectionButton disabled={busy} onClick={() => onRetry(a.id)} />
                  )}
                  {canEdit && (
                    <DeleteWithReason
                      onConfirm={(reason) => repo.softDeleteAttachment(a.id, reason)}
                      onSuccess={async () => {
                        if (viewer?.id === a.id) close();
                        await onDeleted();
                      }}
                      verifyDeletedAfterError={async () => !(await repo.listAttachments(patientId)).some((other) => other.id === a.id)}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {shown && viewer?.full && (
        <FullScreenDocument
          title={shown.label ?? shown.kind ?? ''}
          onClose={() => { if (viewer.beside) setFull(false); else close(); }}
        >
          {content(shown, viewer, 'max-h-full max-w-full object-contain')}
        </FullScreenDocument>
      )}
    </div>
  );
}

/** Monte = ouvert. Meme contrat que les autres fenetres (Echap, focus garde puis rendu). */
function FullScreenDocument({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalFocus(true, panel, onClose, { initialFocus: '[data-viewer-close]' });
  return createPortal(
    <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-700">{title}</h2>
        <button type="button" data-viewer-close onClick={onClose} aria-label={t('common.close')} className="icon-button shrink-0">
          <X size={20} aria-hidden />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-3">{children}</div>
    </div>,
    document.body,
  );
}
