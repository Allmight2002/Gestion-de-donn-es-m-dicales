import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n, useErrorMessage } from '../../i18n/useI18n';
import type { MessageKey } from '../../i18n/messages';
import { useAdminRepository } from '../../data/RepositoryProvider';
import { ASSIGNABLE_ROLES, type AdminProfile } from '../../data/admin';
import type { GlobalRole } from '../../auth/types';
import { SkeletonList } from '../../components/Skeleton';

// Administration des roles globaux (cahier v3.0) : l'admin systeme attribue medecin ou
// curateur. Les roles staff (curation) sont definis ICI, jamais par un medecin. Le
// system_admin est affiche en lecture seule (seede, non modifiable ici).
export function RoleAdmin() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const admin = useAdminRepository();

  const [profiles, setProfiles] = useState<AdminProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const msg = useErrorMessage();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setProfiles(await admin.listProfiles());
      setError(null);
    } catch (e) {
      setError(msg(e));
    } finally {
      setLoading(false);
    }
  }, [admin, msg]);

  useEffect(() => {
    void load();
  }, [load]);

  async function change(userId: string, role: GlobalRole) {
    setBusy(userId);
    try {
      await admin.setGlobalRole(userId, role);
      await load();
      setError(null);
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="max-w-2xl space-y-5">
      <div>
        <button onClick={() => navigate('/admin')} className="text-sm font-medium text-slate-500 hover:text-teal-700">
          ← {t('admin.back')}
        </button>
        <h1 className="page-title mt-2">{t('roleadmin.title')}</h1>
        <p className="mt-1 text-sm text-slate-500">{t('roleadmin.hint')}</p>
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {loading ? (
        <SkeletonList rows={5} label={t('common.loading')} />
      ) : (
        <div className="data-table-shell">
          <table className="data-table">
            <thead>
              <tr>
                <th className="px-4 py-2.5">{t('roleadmin.user')}</th>
                <th className="px-4 py-2.5">{t('roleadmin.role')}</th>
              </tr>
            </thead>
            <tbody>
              {profiles.map((p) => (
                <tr key={p.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-2.5">{p.fullName || <span className="font-mono text-xs text-slate-400">{p.id.slice(0, 8)}</span>}</td>
                  <td className="px-4 py-2.5">
                    {/* Le role d'un compte de mission se gere depuis sa base (duree, revocation) :
                        un menu limite a medecin/curateur l'affichait « Medecin » et permettait de
                        le promouvoir par megarde. */}
                    {p.globalRole === 'system_admin' || p.globalRole === 'saisisseur' ? (
                      <span className="badge">{t(`role.${p.globalRole}`)}</span>
                    ) : (
                      <select
                        className="input max-w-xs"
                        value={p.globalRole}
                        disabled={busy === p.id}
                        onChange={(e) => void change(p.id, e.target.value as GlobalRole)}
                      >
                        {ASSIGNABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {t(`role.${r}` as MessageKey)}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
