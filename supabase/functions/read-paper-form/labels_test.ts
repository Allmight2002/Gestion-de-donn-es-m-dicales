import { assertEquals } from '@std/assert';
import { messages as fr } from '../../../src/i18n/messages.fr.ts';
import { MISSING_CODES } from '../generate-export/exportContract.ts';
import { PAPER_MISSING_CODES, paperLabels } from './labels.ts';

Deno.test('libelles imprimes : identiques a ceux de l application (fr)', () => {
  const labels = paperLabels('fr');
  assertEquals(labels.yes, fr['common.yes']);
  assertEquals(labels.no, fr['common.no']);
  for (const code of MISSING_CODES) assertEquals(labels.missingReason(code), fr[`missing.${code}`]);
  assertEquals([...PAPER_MISSING_CODES].sort(), [...MISSING_CODES].sort());
});

Deno.test('libelles imprimes : anglais et code inconnu', () => {
  const labels = paperLabels('en');
  assertEquals([labels.yes, labels.no, labels.missingReason('refus')], ['Yes', 'No', 'Patient refusal']);
  assertEquals(labels.missingReason('autre'), 'autre');
  assertEquals(labels.missingReason('toString'), 'toString');
});
