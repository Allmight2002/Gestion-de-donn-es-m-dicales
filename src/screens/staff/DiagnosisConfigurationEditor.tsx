import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { DiagnosisConfiguration, FieldScope, TemplateField, TemplateSection, TemplateVersion, ValidationRule } from '../../data/types';
import type { TemplateRepository } from '../../data/templates';
import { findProposalField } from '../../domain/proposalField';
import { optionLabel } from '../../domain/fieldOptions';
import { visibilityRuleOf } from '../../domain/templateRules';
import { useI18n } from '../../i18n/useI18n';
import { HelpDetails } from '../../components/HelpTip';

/** Le responsable associe des codes ; la seule écriture d'association reste une règle L52. */
export function DiagnosisConfigurationEditor({ version, fields, rules, sections, repo, busy, run, onDirtyChange, onOpenField, onOpenRule }: {
  version: TemplateVersion; fields: TemplateField[]; rules: ValidationRule[]; sections: TemplateSection[];
  repo: TemplateRepository; busy: boolean; run: (action: () => Promise<unknown>) => Promise<boolean>;
  /** Signale au parent la saisie locale non accusee : pilote, codes communs, codes d'association. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Conduit a la variable pilote dans la structure, sans la deplacer ni la redefinir. */
  onOpenField?: (fieldKey: string) => void;
  /** Conduit a la regle d'activation DEJA existante, dans l'espace Regles. */
  onOpenRule?: (ruleId: string) => void;
}) {
  const { t } = useI18n();
  const [scope, setScope] = useState<FieldScope>('patient');
  const saved = version.diagnosisConfiguration?.find((c) => c.scope === scope);
  const [draft, setDraft] = useState<DiagnosisConfiguration | null>(null);
  const config = draft ?? saved ?? {scope,diagnosisFieldKey:'',terminologyReleaseId:null,commonOnlyCodes:[]};
  const [common, setCommon] = useState<string | null>(null);
  const [block, setBlock] = useState('');
  const [codes, setCodes] = useState('');
  const versionUsed = fields.some((f) => f.inUse);
  const editable = version.status === 'draft' && !versionUsed;
  const readOnlyMessage = version.status === 'draft'
    ? versionUsed ? t('diagnosis.readonly_used') : null
    : t('diagnosis.readonly_version');
  // UX-16 : UNE seule definition de l'eligibilite. La liste proposee et l'explication d'un
  // refus lisent la meme fonction, sinon l'ecran expliquerait autre chose que ce qu'il offre.
  // Le PLACEMENT n'y entre pas : une variable reste eligible quelle que soit sa rubrique.
  // Le motif le plus explicatif d'abord : une variable calculee est TOUJOURS numerique
  // (le serveur impose le type de sortie), donc l'annoncer « type incompatible » dirait vrai
  // sans rien apprendre. Ce qui bloque, c'est qu'elle n'est pas saisie.
  const refusal = (f: TemplateField) =>
    f.formula ? 'diagnosis.ineligible_reason_formula' as const
    : !['select','multiselect','terminology'].includes(f.type) ? 'diagnosis.ineligible_reason_type' as const
    : rules.some((r) => {
      const parsed = visibilityRuleOf(r.rule);
      return parsed !== null && 'field' in parsed.then && parsed.then.field === f.fieldKey;
    }) ? 'diagnosis.ineligible_reason_hidden' as const
    : null;
  const commonOfScope = fields.filter((f) => f.scope === scope && !f.section);
  const candidates = commonOfScope.filter((f) => refusal(f) === null);
  const refused = commonOfScope.filter((f) => refusal(f) !== null);
  // Une variable compatible rangee dans un bloc n'apparait pas dans la liste : le dire evite
  // de la chercher, et dit quoi faire pour la rendre eligible.
  const compatibleInBlocks = fields.filter((f) => f.scope === scope && f.section && refusal(f) === null).length;
  const selected = candidates.find((f) => f.fieldKey === config.diagnosisFieldKey);
  const companion = selected ? findProposalField(fields, selected) : undefined;
  const split = (text: string) => text.split('\n').map((v) => v.trim()).filter(Boolean);
  // Une règle déjà posée sur ce bloc n'est réécrite que si elle est DEJA l'association
  // canonique du pilote. Un bloc générique du responsable reste indépendant (§3.1) et le
  // serveur refuserait de toute façon un bloc portant deux conditions.
  const associationOf = (sectionKey: string) => {
    const found = sectionKey ? rules.filter((r) => {
      const parsed = visibilityRuleOf(r.rule);
      return parsed !== null && 'section' in parsed.then && parsed.then.section === sectionKey;
    }) : [];
    const parsed = found.length === 1 ? visibilityRuleOf(found[0].rule) : null;
    const own = parsed !== null && parsed.if.field === saved?.diagnosisFieldKey
      && parsed.if.operator === 'contains_any';
    return {
      rule: own ? found[0] : undefined,
      foreign: found.length > 0 && !own,
      codes: own && Array.isArray(parsed.if.value) ? parsed.if.value.join('\n') : '',
    };
  };
  const association = associationOf(block);
  // Saisie locale non accusee : choisir un bloc PREREMPLIT ses codes, ce n'est donc pas une
  // modification. Seul un ecart avec l'etat enregistre protege contre la perte de saisie.
  const configDirty = draft !== null || (common !== null && common !== config.commonOnlyCodes.join('\n'));
  const associationDirty = block !== '' && codes !== association.codes;
  const dirty = configDirty || associationDirty;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  // Les codes enregistres se lisent par leurs libelles quand la variable pilote les porte
  // (liste de choix) ; un code de terminologie reste affiche tel quel.
  const driver = saved ? fields.find((f) => f.fieldKey === saved.diagnosisFieldKey) : undefined;
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  return <div className="card space-y-3 p-4">
    {/* Audit UI mobile, lot 6 (5.13) : les explications passent derriere ⓘ ; les etats et
        avertissements restent visibles. */}
    <div className="flex items-center gap-1">
      <h3 className="font-semibold">{t('diagnosis.config_title')}</h3>
      <HelpDetails>{t('diagnosis.config_help')}</HelpDetails>
    </div>
    {readOnlyMessage && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      {readOnlyMessage}
    </p>}
    <label className="block">{t('diagnosis.scope')}
      <select className="input" value={scope} onChange={(e) => {setScope(e.target.value as FieldScope); setDraft(null); setCommon(null); setBlock(''); setCodes('');}}>
        <option value="patient">{t('scope.patient')}</option><option value="encounter">{t('scope.encounter')}</option>
      </select>
    </label>
    <fieldset disabled={busy || !editable} className="space-y-3">
      <label className="block">{t('diagnosis.driver')}
        <select className="input" value={config.diagnosisFieldKey} onChange={(e) => {
          setDraft({...config,diagnosisFieldKey:e.target.value,terminologyReleaseId:null,commonOnlyCodes:[]}); setCommon('');
        }}><option value="">{t('diagnosis.disabled')}</option>
          {candidates.map((f) => <option key={f.id} value={f.fieldKey}>{f.label} ({f.fieldKey})</option>)}
        </select>
      </label>
      <p className="text-sm text-slate-600">{t('diagnosis.driver_help')} <HelpDetails>{t('diagnosis.driver_help_details')}</HelpDetails></p>
      {selected?.type === 'terminology' && <label className="block">{t('diagnosis.release')}
        <input className="input" value={config.terminologyReleaseId ?? ''} onChange={(e) => setDraft({...config,terminologyReleaseId:e.target.value})} />
      </label>}
      {selected && <>
        <p className="text-sm">{companion ? `${t('diagnosis.proposal')}: ${companion.label} (${companion.fieldKey})` : t('diagnosis.proposal_missing')}</p>
        <label className="block">{t('diagnosis.common_codes')}
          <textarea className="input" rows={3} value={common ?? config.commonOnlyCodes.join('\n')} onChange={(e) => setCommon(e.target.value)} />
        </label>
      </>}
      {/* Un seul bouton plein a l'ecran : celui dont le formulaire porte une modification. */}
      <button type="button" className={configDirty ? 'btn-primary' : 'btn-secondary'} disabled={!repo.setDiagnosisConfiguration || (!!selected && !companion)} onClick={() => {
        const others = (version.diagnosisConfiguration ?? []).filter((c) => c.scope !== scope);
        const next = config.diagnosisFieldKey ? [...others,{...config,commonOnlyCodes:split(common ?? config.commonOnlyCodes.join('\n'))}] : others;
        void run(() => repo.setDiagnosisConfiguration!(version.id,next)).then((ok) => {if (ok) {setDraft(null); setCommon(null);}});
      }}>{t('diagnosis.save')}</button>
    </fieldset>
    {selected && onOpenField && <p className="text-sm">
      <span className="text-slate-600">{t('diagnosis.driver_location')} : </span>
      <button type="button" className="font-medium text-teal-700 underline underline-offset-2"
        onClick={() => onOpenField(selected.fieldKey)}>
        {[selected.section ? sections.find((s) => s.sectionKey === selected.section)?.label ?? selected.section : t('section.common'), selected.label].join(' / ')} →
      </button>
    </p>}
    {refused.length > 0 && <details className="text-sm text-slate-600">
      <summary className="min-h-11 cursor-pointer">{t('diagnosis.ineligible').replace('{n}', String(refused.length))}</summary>
      <ul className="mt-1 space-y-1">
        {refused.map((f) => <li key={f.id}>
          {f.label} <span className="font-mono text-xs">{f.fieldKey}</span> — {t(refusal(f)!)}
        </li>)}
      </ul>
    </details>}
    {compatibleInBlocks > 0 && <p className="text-sm text-slate-600">
      {t('diagnosis.ineligible_blocks').replace('{n}', String(compatibleInBlocks))}{' '}
        <HelpDetails>{t('diagnosis.ineligible_blocks_details')}</HelpDetails>
    </p>}
    {saved && <div className="space-y-3 border-t pt-3">
      <div className="flex items-center gap-1">
        <h4 className="font-medium">{t('diagnosis.associations')}</h4>
        <HelpDetails>{t('diagnosis.association_is_rule')}</HelpDetails>
      </div>
      {(() => {
        const savedAssociations = sections.filter((s) => !s.parentSectionKey)
          .map((s) => ({ section: s, association: associationOf(s.sectionKey) }))
          .filter((entry) => entry.association.rule);
        if (savedAssociations.length === 0) return <p className="text-sm text-slate-600">{t('diagnosis.no_association')}</p>;
        return <ul className="space-y-1 text-sm">
          {savedAssociations.map(({ section, association }) => <li key={section.id} className="flex flex-wrap items-center gap-2">
            <span className="flex flex-wrap gap-1">
              {association.codes.split('\n').filter(Boolean).map((code) => (
                <span key={code} title={code} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {optionLabel(driver, code)}
                </span>
              ))}
            </span>
            <span aria-hidden>→</span>
            <span>{section.label}</span>
            {onOpenRule && <button type="button" className="icon-button -my-2 text-teal-700"
              aria-label={`${t('diagnosis.open_association_rule')} · ${section.label}`} title={t('diagnosis.open_association_rule')}
              onClick={() => onOpenRule(association.rule!.id)}><ArrowUpRight size={16} aria-hidden /></button>}
          </li>)}
        </ul>;
      })()}
      <fieldset disabled={busy || !editable} className="space-y-3">
        <label className="block">{t('diagnosis.block')}
          <select className="input" value={block} onChange={(e) => {
            setBlock(e.target.value);
            setCodes(associationOf(e.target.value).codes);
          }}><option value="">—</option>{sections.filter((s) => !s.parentSectionKey).map((s) => <option key={s.id} value={s.sectionKey}>{s.label}</option>)}</select>
        </label>
        <label className="block">{t('diagnosis.block_codes')}<textarea className="input" value={codes} onChange={(e) => setCodes(e.target.value)} /></label>
        {association.foreign && <p className="text-sm text-amber-700 dark:text-amber-300">{t('diagnosis.block_taken')}</p>}
        <button type="button" className={associationDirty ? 'btn-primary' : 'btn-secondary'} disabled={!block || association.foreign || !split(codes).length} onClick={() => {
          const rule = {if:{field:saved.diagnosisFieldKey,operator:'contains_any',value:split(codes),
            ...(saved.terminologyReleaseId ? {terminologyReleaseId:saved.terminologyReleaseId} : {})},then:{section:block,operator:'visible'}};
          void run(() => association.rule ? repo.updateRule(association.rule.id,rule,association.rule.message ?? '',association.rule.severity)
            : repo.addRule(version.id,rule,'','block'));
        }}>{t('diagnosis.save_association')}</button>
      </fieldset>
    </div>}
  </div>;
}
