// Libelles IMPRIMES sur le formulaire papier, par langue : cases Oui/Non et raisons de valeur
// manquante. Le lecteur compare les libelles recopies a ceux-ci ; ils doivent donc rester ceux
// de l'application (`common.yes`, `common.no`, `missing.<code>` de src/i18n/messages.*.ts),
// ce que verifie labels_test.ts.

export type PaperLocale = 'fr' | 'en';

interface LocaleLabels {
  yes: string;
  no: string;
  missing: Record<string, string>;
}

const LABELS: Record<PaperLocale, LocaleLabels> = {
  fr: {
    yes: 'Oui',
    no: 'Non',
    missing: {
      non_fait: 'Non fait',
      inconnu: 'Inconnu',
      non_applicable: 'Non applicable',
      refus: 'Refus du patient',
      non_documente: 'Non documenté',
    },
  },
  en: {
    yes: 'Yes',
    no: 'No',
    missing: {
      non_fait: 'Not done',
      inconnu: 'Unknown',
      non_applicable: 'Not applicable',
      refus: 'Patient refusal',
      non_documente: 'Not documented',
    },
  },
};

export const PAPER_MISSING_CODES = Object.keys(LABELS.fr.missing);

/** Libelles imprimes d'une langue. Code de raison inconnu : le code lui-meme. */
export function paperLabels(locale: PaperLocale): { yes: string; no: string; missingReason(code: string): string } {
  const labels = LABELS[locale] ?? LABELS.fr;
  return {
    yes: labels.yes,
    no: labels.no,
    missingReason: (code) => (Object.hasOwn(labels.missing, code) ? labels.missing[code] : code),
  };
}
