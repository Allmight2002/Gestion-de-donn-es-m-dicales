import { useI18n } from '../i18n/useI18n';

const BUTTON = 'rounded-md border border-slate-200 px-2 py-1 font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

/** « 1-20 sur 45 · Précédent · Suivant » des listes paginées d'une base. */
export function Pager({ page, pageSize, total, onPageChange }: {
  page: number; pageSize: number; total: number; onPageChange: (page: number) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
      <span>
        {page * pageSize + 1}-{Math.min((page + 1) * pageSize, total)} {t('pager.of')} {total}
      </span>
      <span className="inline-flex gap-2">
        <button type="button" disabled={page === 0} onClick={() => onPageChange(Math.max(0, page - 1))} className={BUTTON}>
          {t('pager.prev')}
        </button>
        <button type="button" disabled={(page + 1) * pageSize >= total} onClick={() => onPageChange(page + 1)} className={BUTTON}>
          {t('pager.next')}
        </button>
      </span>
    </div>
  );
}
