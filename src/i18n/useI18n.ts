import { useCallback, useContext, useLayoutEffect, useRef } from 'react';
import { errorMessage } from '../lib/errorMessage';
import { I18nContext, type I18nContextValue } from './I18nProvider';
import type { MessageKey } from './messages';

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n doit etre utilise dans <I18nProvider>');
  return ctx;
}

/**
 * L41 — traducteur de reference STABLE, qui lit toujours le dictionnaire courant.
 *
 * `t` change d'identite quand la langue change. Un chargement de donnees qui ne s'en sert que
 * pour libeller une erreur ne doit pas pour autant se relancer (requete reseau, ecran de
 * chargement) a chaque changement de langue : il depend de ce traducteur-ci, dont l'identite
 * ne change jamais. Pour un calcul AFFICHE qui doit suivre la langue (useMemo d'un libelle),
 * garder `t` en dependance.
 */
export function useStableTranslator(): (key: MessageKey) => string {
  const { t } = useI18n();
  const latest = useRef(t);
  useLayoutEffect(() => { latest.current = t; });
  return useCallback((key: MessageKey) => latest.current(key), []);
}

/** L41 — `errorMessage(e, t('common.error'))`, de reference stable (cf. `useStableTranslator`). */
export function useErrorMessage(): (error: unknown) => string {
  const translate = useStableTranslator();
  return useCallback((error: unknown) => errorMessage(error, translate('common.error')), [translate]);
}
