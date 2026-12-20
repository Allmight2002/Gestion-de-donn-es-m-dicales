// Fonction Edge Supabase (runtime Deno) : adaptateur mince. La logique et ses garanties sont
// dans handler.ts, testee sans deploiement.
//
// Appel cote client : invokeEdgeFunction('read-paper-form', { taskId, documentId, page, layout,
// homography, reprojectionMm, zones: [{ fieldKey, image }] }) pour la curation, ou la meme
// requete avec { baseId, templateVersionId, scope } a la place de { taskId, documentId } pour la
// saisie directe d'une fiche (patient ou rencontre).
//
// Le fournisseur de lecture est FACULTATIF : sans configuration, la fonction repond 503
// READER_UNAVAILABLE et l'ecran de curation l'indique ; la saisie manuelle reste entiere.
//   PAPER_READING_PROVIDER  : deepseek, anthropic ou none. Vide : deepseek si DEEPSEEK_API_KEY
//                             existe (la cle deja utilisee par code-terminology), sinon anthropic ;
//   PAPER_READING_MODEL     : modele de vision (defaut deepseek-flash ou claude-haiku-5-5) ;
//   PAPER_READING_REASONING : DeepSeek seulement, disabled (defaut), low, high ou max ;
//   DEEPSEEK_API_KEY / ANTHROPIC_API_KEY : secrets du projet, jamais dans le code ni le navigateur.
// La configuration retenue est journalisee une fois par instance, jamais la valeur d'une cle.
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { supabaseEnvironment } from '../_shared/contracts.ts';
import { handleReadPaperForm } from './handler.ts';
import { PROVIDERS, reasoningOptions } from '../code-terminology/openaiCompatible.ts';
import {
  type AnthropicLike,
  anthropicPaperReader,
  chosenProvider,
  openAICompatiblePaperReader,
  type PaperReader,
} from './reader.ts';

const ANTHROPIC_MODEL = 'claude-haiku-5-5';
const TIMEOUT_MS = 90_000;

let reader: PaperReader | null | undefined;
function configuredReader(): PaperReader | null {
  if (reader !== undefined) return reader;
  reader = null;
  const deepseek = PROVIDERS.deepseek;
  const provider = chosenProvider(Deno.env.get('PAPER_READING_PROVIDER'), Boolean(Deno.env.get(deepseek.keyEnv)));
  const declaredModel = Deno.env.get('PAPER_READING_MODEL')?.trim();
  if (provider === 'none') {
    console.log('read-paper-form: lecture automatique desactivee');
  } else if (provider === 'deepseek') {
    const apiKey = Deno.env.get(deepseek.keyEnv);
    // Recopier une zone ne demande pas de raisonnement : coupe par defaut (cout et delai).
    const reasoning = Deno.env.get('PAPER_READING_REASONING')?.trim() || 'disabled';
    const extraBody = reasoningOptions('deepseek', reasoning);
    if (!apiKey) {
      console.error(`read-paper-form: ${deepseek.keyEnv} absente, lecture automatique indisponible`);
    } else if (!extraBody) {
      console.error('read-paper-form: PAPER_READING_REASONING invalide, lecture automatique indisponible');
    } else {
      const model = declaredModel || deepseek.model;
      reader = openAICompatiblePaperReader({
        provider: 'deepseek',
        apiKey,
        baseUrl: deepseek.baseUrl,
        model,
        timeoutMs: TIMEOUT_MS,
        extraBody,
      });
      console.log(`read-paper-form: lecture deepseek / ${model}, raisonnement ${reasoning}`);
    }
  } else if (provider === 'anthropic') {
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (apiKey) {
      const model = declaredModel || ANTHROPIC_MODEL;
      const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 1 });
      reader = anthropicPaperReader(client as unknown as AnthropicLike, model);
      console.log(`read-paper-form: lecture anthropic / ${model}`);
    } else {
      console.error('read-paper-form: ANTHROPIC_API_KEY absente, lecture automatique indisponible');
    }
  } else {
    console.error('read-paper-form: PAPER_READING_PROVIDER inconnu, lecture automatique indisponible');
  }
  return reader;
}

Deno.serve(async (req: Request) => {
  try {
    const env = supabaseEnvironment();
    return await handleReadPaperForm(req, {
      asUser: (auth) =>
        createClient(env.url, env.anonKey, {
          global: { headers: { Authorization: auth } },
          auth: { persistSession: false },
        }),
      // Client SERVICE_ROLE : definition des champs et enregistrement des propositions.
      admin: () => createClient(env.url, env.serviceRoleKey, { auth: { persistSession: false } }),
      reader: configuredReader(),
      requireInspection: () => Deno.env.get('REQUIRE_SERVER_INSPECTION') === 'true',
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Configuration serveur indisponible' }), {
      status: 500,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers':
          'authorization, x-client-info, apikey, content-type, x-meddata-diagnosis-contract',
        'content-type': 'application/json',
      },
    });
  }
});
