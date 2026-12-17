// Lecture assistee des feuilles papier (spec « dossier papier vers fiche », parcours A).
//
// Le navigateur reconnait et redresse la photo puis decoupe les zones (src/domain/paperScan,
// src/domain/paperReading) ; la fonction serveur `read-paper-form` les lit et ENREGISTRE les
// propositions (service seul). Ici : l'appel a cette fonction, la relecture des propositions
// (RLS : curateur affecte, cas en cours) et la decision du curateur sur chacune (provenance).
// Rien n'ecrit dans le brouillon : seule la confirmation du curateur le remplit.
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { invokeEdgeFunction } from '../lib/edgeFunctionError';
import type { MarkedLayoutSettings } from '../domain/paperReading';

export type ProposalOutcome = 'proposed' | 'blank' | 'none';
export type ReviewStatus = 'pending' | 'accepted' | 'corrected' | 'dismissed';

export interface ReadPageInput {
  taskId: string;
  documentId: string;
  page: number;
  layout: MarkedLayoutSettings;
  homography: number[];
  reprojectionMm: number;
  /** Decoupes JPEG en base64, sans prefixe `data:`. */
  zones: { fieldKey: string; image: string }[];
}

export interface ReadPageResult {
  readingId: string;
  results: { fieldKey: string; outcome: ProposalOutcome; value: unknown; reason: string | null }[];
}

export interface PaperProposal {
  id: string;
  readingId: string;
  fieldKey: string;
  outcome: ProposalOutcome;
  value: unknown;
  reason: string | null;
  readText: string | null;
  reviewStatus: ReviewStatus;
}

export interface PaperReadingSummary {
  id: string;
  documentId: string;
  page: number;
  createdAt: string;
}

export interface PaperReadingRepository {
  /** Lit une page : la fonction serveur enregistre les propositions et les renvoie. */
  readPage(input: ReadPageInput): Promise<ReadPageResult>;
  /** Lectures deja faites sur ce cas (curateur affecte seulement). */
  listReadings(taskId: string): Promise<PaperReadingSummary[]>;
  listProposals(readingId: string): Promise<PaperProposal[]>;
  /** Decision du curateur sur chaque proposition. Renvoie le nombre de lignes changees. */
  reviewProposals(taskId: string, reviews: { id: string; status: ReviewStatus }[]): Promise<number>;
}

/** Refus de la base traduit en erreur lisible ; jamais le detail technique. */
export class PaperReviewError extends Error {
  constructor(readonly outcome: string) {
    super(outcome === 'forbidden'
      ? "Ce cas n'est pas réservé par vous."
      : outcome === 'not_in_progress'
        ? "Le cas n'est plus en cours."
        : 'Décision de relecture refusée.');
    this.name = 'PaperReviewError';
  }
}

interface ProposalRow {
  id: string;
  reading_id: string;
  field_key: string;
  outcome: ProposalOutcome;
  value: unknown;
  reason: string | null;
  read_text: string | null;
  review_status: ReviewStatus;
}

export function makePaperReadingRepository(client: SupabaseClient | null): PaperReadingRepository {
  if (!client) {
    const fail = async (): Promise<never> => { throw new Error('Supabase non configure'); };
    return { readPage: fail, listReadings: fail, listProposals: fail, reviewProposals: fail };
  }
  return {
    async readPage(input) {
      const data = await invokeEdgeFunction<ReadPageResult>(client, 'read-paper-form', { ...input });
      if (!data || typeof data.readingId !== 'string' || !Array.isArray(data.results)) {
        throw new Error('Réponse de lecture invalide');
      }
      return data;
    },

    async listReadings(taskId) {
      const { data, error } = await client
        .from('paper_reading')
        .select('id, document_id, page, created_at')
        .eq('task_id', taskId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return ((data ?? []) as Array<{ id: string; document_id: string; page: number; created_at: string }>).map((r) => ({
        id: r.id, documentId: r.document_id, page: r.page, createdAt: r.created_at,
      }));
    },

    async listProposals(readingId) {
      const { data, error } = await client
        .from('paper_field_proposal')
        .select('id, reading_id, field_key, outcome, value, reason, read_text, review_status')
        .eq('reading_id', readingId);
      if (error) throw error;
      return ((data ?? []) as ProposalRow[]).map((r) => ({
        id: r.id,
        readingId: r.reading_id,
        fieldKey: r.field_key,
        outcome: r.outcome,
        value: r.value,
        reason: r.reason,
        readText: r.read_text,
        reviewStatus: r.review_status,
      }));
    },

    async reviewProposals(taskId, reviews) {
      if (reviews.length === 0) return 0;
      const { data, error } = await client.rpc('review_paper_proposals', { p_task_id: taskId, p_reviews: reviews });
      if (error) throw error;
      const row = (data as Array<{ outcome: string; updated: number }> | null)?.[0];
      if (!row || row.outcome !== 'ok') throw new PaperReviewError(row?.outcome ?? 'invalid');
      return row.updated;
    },
  };
}

export const paperReadingRepository: PaperReadingRepository = makePaperReadingRepository(supabase);
