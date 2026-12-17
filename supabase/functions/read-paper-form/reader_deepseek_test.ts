import { assert, assertEquals, assertRejects } from '@std/assert';
import type { ReadField } from './decide.ts';
import {
  chosenProvider,
  JSON_OBJECT_FORMAT,
  openAICompatiblePaperReader,
  ReaderError,
  type ReaderZone,
  SYSTEM,
} from './reader.ts';

// Lecteur DeepSeek (API compatible OpenAI) : meme prompt et meme validation que Claude,
// images en URL `data:`, raisonnement transmis tel quel, jamais le corps d'une erreur.

function field(fieldKey: string, label: string, type: ReadField['type']): ReadField {
  return {
    fieldKey,
    label,
    type,
    unit: null,
    minValue: null,
    maxValue: null,
    options: [],
    missingReasons: [],
    yesLabel: 'Oui',
    noLabel: 'Non',
  };
}
const ZONES: ReaderZone[] = [
  { fieldKey: 'poids', field: field('poids', 'Poids', 'number'), image: 'AAAA' },
  { fieldKey: 'douleur', field: field('douleur', 'Douleur thoracique', 'boolean'), image: 'BBBB' },
];

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: {
    model: string;
    max_tokens: number;
    response_format: unknown;
    thinking?: unknown;
    messages: { role: string; content: unknown }[];
  };
}

function fakeFetch(answer: (sent: Sent) => Response) {
  const calls: Sent[] = [];
  const doFetch = ((url: string, init: RequestInit) => {
    const sent = { url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) };
    calls.push(sent);
    return Promise.resolve(answer(sent));
  }) as unknown as typeof fetch;
  return { calls, doFetch };
}

const chat = (content: unknown, finish = 'stop', status = 200) =>
  new Response(
    JSON.stringify({
      choices: [{
        finish_reason: finish,
        message: { content: typeof content === 'string' ? content : JSON.stringify(content) },
      }],
      usage: { prompt_tokens: 1500, completion_tokens: 200 },
    }),
    { status },
  );

const reader = (doFetch: typeof fetch) =>
  openAICompatiblePaperReader({
    provider: 'deepseek',
    apiKey: 'cle-test',
    baseUrl: 'https://api.example.test/',
    model: 'deepseek-flash',
    timeoutMs: 1000,
    extraBody: { thinking: { type: 'disabled' } },
    fetch: doFetch,
  });

Deno.test('deepseek : requete Chat Completions, JSON, images en data URL, raisonnement coupe', async () => {
  const { calls, doFetch } = fakeFetch(() =>
    chat({
      zones: [
        { zone: 'poids', ecrit: '72', coches: [], lisible: true },
        { zone: 'douleur', ecrit: '', coches: ['Oui'], lisible: true },
      ],
    })
  );
  const result = await reader(doFetch).read(ZONES, 'A', 0);
  assertEquals(result, {
    reads: {
      poids: { ecrit: '72', coches: [], lisible: true },
      douleur: { ecrit: '', coches: ['Oui'], lisible: true },
    },
    inputTokens: 1500,
    outputTokens: 200,
    model: 'deepseek-flash',
  });
  const [sent] = calls;
  assertEquals(sent.url, 'https://api.example.test/chat/completions');
  assertEquals(sent.headers.authorization, 'Bearer cle-test');
  assertEquals(sent.body.model, 'deepseek-flash');
  assertEquals(sent.body.response_format, { type: 'json_object' });
  assertEquals(sent.body.thinking, { type: 'disabled' });
  assertEquals(sent.body.messages[0], { role: 'system', content: SYSTEM + JSON_OBJECT_FORMAT });
  assert(JSON_OBJECT_FORMAT.includes('JSON'));
  const parts = sent.body.messages[1].content as { type: string; text?: string; image_url?: { url: string } }[];
  assertEquals(parts.filter((p) => p.type === 'image_url').map((p) => p.image_url!.url), [
    'data:image/jpeg;base64,AAAA',
    'data:image/jpeg;base64,BBBB',
  ]);
  assert(parts.some((p) => p.text?.includes('Poids')));
});

Deno.test('deepseek : lecture B aveugle remise en cle de champ', async () => {
  const { calls, doFetch } = fakeFetch((sent) => {
    const ids = (sent.body.messages[1].content as { text?: string }[])
      .flatMap((p) => p.text?.match(/`([^`]+)`/)?.[1] ?? []);
    return chat({ zones: ids.map((id) => ({ zone: id, ecrit: id, coches: [], lisible: true })) });
  });
  const result = await reader(doFetch).read(ZONES, 'B', 7);
  assertEquals(Object.keys(result.reads).sort(), ['douleur', 'poids']);
  const text = JSON.stringify(calls[0].body.messages[1].content);
  assert(!text.includes('Poids') && !text.includes('douleur'));
});

Deno.test('deepseek : erreurs en code court, jamais le texte du fournisseur', async () => {
  const cases: [Response, string, number | null][] = [
    [chat({ zones: [] }, 'length'), 'arret_length', null],
    [chat({ zones: [] }, 'Texte LIBRE'), 'arret_inconnu', null],
    [chat('Poids 72 kg'), 'json_invalide', null],
    [chat({ zones: [{ zone: 'poids', ecrit: 72, coches: [], lisible: true }] }), 'schema_invalide', null],
    [chat(''), 'reponse_vide', null],
    [new Response('{"error":"Poids 72 kg, image AAAA"}', { status: 401 }), 'appel_echoue', 401],
    [new Response('pas du json'), 'json_invalide', null],
  ];
  for (const [response, code, status] of cases) {
    const { doFetch } = fakeFetch(() => response);
    const error = await assertRejects(() => reader(doFetch).read(ZONES, 'A', 0), ReaderError);
    assertEquals([error.message, error.status], [code, status], code);
    assert(!String(error.stack).includes('Poids'), code);
  }
  const offline = (() => Promise.reject(new Error('Poids 72 kg'))) as unknown as typeof fetch;
  const error = await assertRejects(() => reader(offline).read(ZONES, 'A', 0), ReaderError);
  assertEquals(error.message, 'appel_echoue');
});

Deno.test('deepseek : entrees refusees avant tout appel', async () => {
  const { calls, doFetch } = fakeFetch(() => chat({ zones: [] }));
  const bad = [{ ...ZONES[0], image: 'data:image/jpeg;base64,AAAA' }];
  assertEquals((await assertRejects(() => reader(doFetch).read(bad, 'A', 0), ReaderError)).message, 'image_invalide');
  assertEquals(await reader(doFetch).read([], 'A', 0), {
    reads: {},
    inputTokens: 0,
    outputTokens: 0,
    model: 'deepseek-flash',
  });
  assertEquals(calls.length, 0);
});

Deno.test('fournisseur : declare, sinon DeepSeek si sa cle existe, sinon Anthropic', () => {
  assertEquals(chosenProvider(undefined, true), 'deepseek');
  assertEquals(chosenProvider('', false), 'anthropic');
  assertEquals(chosenProvider(' Anthropic ', true), 'anthropic');
  assertEquals(chosenProvider('none', true), 'none');
});
