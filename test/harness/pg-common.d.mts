import type { Client } from 'pg';

export const CRED: string;
export const TEMPLATE_DB: string;
export const TEMPLATE_SEED_DB: string;
export function pickBindablePort(): Promise<number>;
export function listMigrations(): string[];
export function applySchema(
  admin: Client,
  opts?: { seed?: boolean; beforeMigration?: string },
): Promise<void>;
export function applySeed(admin: Client): Promise<void>;
export function newClient(port: number, database: string): Client;
