import { assert, assertEquals, assertNotEquals, assertRejects } from '@std/assert';
import type Anthropic from '@anthropic-ai/sdk';
import type { ReadField } from './decide.ts';
import {
  type AnthropicLike,
  anthropicPaperReader,
  MAX_ZONES_PER_CALL,
  ReaderError,
  type ReaderZone,
  SCHEMA,
  SYSTEM,
} from './reader.ts';

type Params = Parameters<AnthropicLike['messages']['create']>[0];
type Response = Awaited<ReturnType<AnthropicLike['messages']['create']>>;

// Le vrai client du SDK doit convenir a la forme minimale (verification de type seulement).
const fromSdk: (client: Anthropic) => AnthropicLike = (client) => client;

function field(fieldKey: string, label: string, type: ReadField['type'], unit: string | null = null): ReadField {
  return {
    fieldKey,
    label,
    type,
    unit,
    minValue: null,
    maxValue: null,
    options: [],
    missingReasons: [],
    yesLabel: 'Oui',
    noLabel: 'Non',
  };
}

const IMAGE = 'AAAA';
const zone = (f: ReadField): ReaderZone => ({ fieldKey: f.fieldKey, field: f, image: IMAGE });
const ZONES = [
  zone(field('poids', 'Poids', 'number', 'kg')),
  zone(field('douleur', 'Douleur thoracique', 'boolean')),
  zone(field('date_consultation', 'Date de consultation', 'date')),
  zone(field('motif', 'Motif de consultation', 'text')),
  zone(field('cote', 'Côté atteint', 'select')),
];

class FakeClient implements AnthropicLike {
  calls: Params[] = [];
  constructor(
    private answer: (params: Params) => Partial<Response> | Promise<never>,
  ) {}
  messages = {
    create: async (params: Params): Promise<Response> => {
      this.calls.push(params);
      const partial = await this.answer(params);
      return {
        stop_reason: 'end_turn',
        usage: { input_tokens: 2000, output_tokens: 300 },
        content: [],
        ...partial,
      };
    },
  };
}

const json = (payload: unknown): Partial<Response> => ({ content: [{ type: 'text', text: JSON.stringify(payload) }] });
const texts = (params: Params) =>
  params.messages[0].content.flatMap((block) => (block.type === 'text' ? [block.text] : []));
const sentIds = (params: Params) => texts(params).flatMap((text) => text.match(/`([^`]+)`/)?.[1] ?? []);

/** Repond « Oui » coche pour chaque zone recue, plus une zone inconnue. */
const answerAll = (params: Params) =>
  json({
    zones: [
      ...sentIds(params).map((id) => ({ zone: id, ecrit: id, coches: ['Oui'], lisible: true })),
      { zone: 'inconnue', ecrit: 'x', coches: [], lisible: true },
    ],
  });

Deno.test('lecture A : ordre de la page, question imprimee et type attendu', async () => {
  const client = new FakeClient(answerAll);
  const reader = anthropicPaperReader(client, 'modele-test');
  const result = await reader.read(ZONES, 'A', 0);
  const params = client.calls[0];
  assertEquals(reader.provider, 'anthropic');
  assertEquals(params.model, 'modele-test');
  assertEquals(params.system, SYSTEM);
  assertEquals(params.output_config, { format: { type: 'json_schema', schema: SCHEMA } });
  assertEquals(sentIds(params), ZONES.map((z) => z.fieldKey));
  const all = texts(params);
  assertEquals(all[0], 'Zone `poids` : question imprimée « Poids (kg) », réponse attendue : un nombre.');
  assert(all[1].includes('« Douleur thoracique »') && all[1].includes('une case Oui ou Non'));
  assertEquals(all.at(-1), "Rends une entrée par zone (5 zones), avec l'identifiant de zone exact.");
  // Texte, image, texte, image... : chaque decoupe part en JPEG, telle quelle.
  const images = params.messages[0].content.filter((b) => b.type === 'image');
  assertEquals(images.length, 5);
  assertEquals(images[0], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: IMAGE } });
  assertEquals(result.reads.poids, { ecrit: 'poids', coches: ['Oui'], lisible: true });
  assertEquals(Object.keys(result.reads).sort(), ZONES.map((z) => z.fieldKey).sort());
});

Deno.test('lecture B : aveugle, melangee selon la graine, identifiants remis en cle de champ', async () => {
  const client = new FakeClient(answerAll);
  const reader = anthropicPaperReader(client, 'modele-test', { effort: 'low' });
  const result = await reader.read(ZONES, 'B', 7);
  const params = client.calls[0];
  assertEquals(params.output_config.effort, 'low');
  assertEquals(sentIds(params), ['z1', 'z2', 'z3', 'z4', 'z5']);
  const prompt = texts(params).join('\n');
  for (const z of ZONES) {
    assert(!prompt.includes(z.field.label), `libelle « ${z.field.label} » envoye en B`);
    assert(!prompt.includes(z.fieldKey), `cle « ${z.fieldKey} » envoyee en B`);
  }
  for (const hint of ['nombre', 'date', 'case', 'texte', 'question', 'kg']) assert(!prompt.includes(hint), hint);
  // Chaque zN est relu sous la cle de la zone envoyee a cette place.
  assertEquals(Object.keys(result.reads).sort(), ZONES.map((z) => z.fieldKey).sort());
  const order = await orderFor(7);
  for (const [index, key] of order.entries()) assertEquals(result.reads[key].ecrit, `z${index + 1}`);

  // Ordre melange, deterministe pour une graine, different selon la graine.
  assertEquals(await orderFor(7), order);
  assertNotEquals(order, ZONES.map((z) => z.fieldKey));
  const orders = new Set(await Promise.all([1, 2, 3, 4, 5, 6].map(async (seed) => (await orderFor(seed)).join())));
  assert(orders.size > 1);
});

const sentImages = (params: Params) =>
  params.messages[0].content.flatMap((block) => (block.type === 'image' ? [block.source.data] : []));

/** Ordre des zones envoye en B pour une graine (chaque zone porte une image distincte). */
async function orderFor(seed: number): Promise<string[]> {
  const zones = ZONES.map((z, index) => ({ ...z, image: `IMG${index}` }));
  // Le faux modele « lit » dans chaque zone le nom de son image.
  const client = new FakeClient((params) => {
    const images = sentImages(params);
    return json({ zones: sentIds(params).map((id, i) => ({ zone: id, ecrit: images[i], coches: [], lisible: true })) });
  });
  const result = await anthropicPaperReader(client, 'm').read(zones, 'B', seed);
  // Remise en ordre : chaque champ retrouve la lecture de sa propre image.
  for (const [index, z] of zones.entries()) assertEquals(result.reads[z.fieldKey].ecrit, `IMG${index}`);
  return sentImages(client.calls[0]).map((data) => zones[Number(data.slice(3))].fieldKey);
}

Deno.test('reponse partielle : zones absentes, doublons et zones inconnues ignores', async () => {
  const client = new FakeClient(() =>
    json({
      zones: [
        { zone: 'poids', ecrit: '72,5', coches: [], lisible: true },
        { zone: 'poids', ecrit: '12', coches: [], lisible: true },
        { zone: 'z1', ecrit: '1', coches: [], lisible: true },
      ],
    })
  );
  const result = await anthropicPaperReader(client, 'modele-test').read(ZONES, 'A', 0);
  assertEquals(result, {
    reads: { poids: { ecrit: '72,5', coches: [], lisible: true } },
    inputTokens: 2000,
    outputTokens: 300,
    model: 'modele-test',
  });
});

Deno.test('erreurs : code court, jetons comptes, jamais le texte du fournisseur', async () => {
  const cases: [Partial<Response> | (() => Promise<never>), string][] = [
    [{ stop_reason: 'max_tokens', ...json({ zones: [] }) }, 'arret_max_tokens'],
    [{ stop_reason: 'refusal', content: [{ type: 'text', text: 'Je refuse : Poids 72 kg' }] }, 'arret_refusal'],
    [{ stop_reason: 'Texte LIBRE du fournisseur' }, 'arret_inconnu'],
    [{ content: [] }, 'reponse_vide'],
    [{ content: [{ type: 'text', text: 'Poids 72 kg' }] }, 'json_invalide'],
    [json([]), 'schema_invalide'],
    [json({ zones: [{ zone: 'poids', ecrit: 72, coches: [], lisible: true }] }), 'schema_invalide'],
    [json({ zones: [{ zone: 'poids', ecrit: '72', coches: [], lisible: true, note: 'x' }] }), 'schema_invalide'],
    [json({ zones: [{ zone: 'poids', ecrit: '72', coches: [1], lisible: true }] }), 'schema_invalide'],
    [json({ zones: [], autre: 1 }), 'schema_invalide'],
  ];
  for (const [answer, code] of cases) {
    const client = new FakeClient(() => (typeof answer === 'function' ? answer() : answer));
    const error = await assertRejects(() => anthropicPaperReader(client, 'm').read(ZONES, 'A', 0), ReaderError);
    assertEquals(error.message, code);
    assertEquals(error.usage, { inputTokens: 2000, outputTokens: 300 }, code);
  }

  const failing = new FakeClient(() =>
    Promise.reject(Object.assign(new Error('400 {"error":"Poids 72 kg, image AAAA"}'), { status: 400 }))
  );
  const error = await assertRejects(() => anthropicPaperReader(failing, 'm').read(ZONES, 'A', 0), ReaderError);
  assertEquals([error.message, error.status, error.usage], ['appel_echoue', 400, null]);
  assert(!String(error.stack).includes('Poids'));
});

Deno.test('entrees refusees avant tout appel', async () => {
  const client = new FakeClient(answerAll);
  const reader = anthropicPaperReader(client, 'm');
  const many = Array.from({ length: MAX_ZONES_PER_CALL + 1 }, (_, i) => zone(field(`f${i}`, `Champ ${i}`, 'text')));
  assertEquals((await assertRejects(() => reader.read(many, 'A', 0), ReaderError)).message, 'trop_de_zones');
  const twice = [ZONES[0], ZONES[0]];
  assertEquals((await assertRejects(() => reader.read(twice, 'A', 0), ReaderError)).message, 'zones_dupliquees');
  const prefixed = [{ ...ZONES[0], image: 'data:image/jpeg;base64,AAAA' }];
  assertEquals((await assertRejects(() => reader.read(prefixed, 'A', 0), ReaderError)).message, 'image_invalide');
  assertEquals(await reader.read([], 'B', 0), { reads: {}, inputTokens: 0, outputTokens: 0, model: 'm' });
  assertEquals(client.calls.length, 0);
  // 80 zones passent en un appel.
  await reader.read(many.slice(0, MAX_ZONES_PER_CALL), 'B', 3);
  assertEquals(client.calls.length, 1);
  assertEquals(typeof fromSdk, 'function');
});
