import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import { env } from '../config/env.js';
import { logger } from '../common/logger.js';

const requiresSsl =
  env.DATABASE_URL.includes('sslmode=require') ||
  (!env.DATABASE_URL.includes('127.0.0.1') && !env.DATABASE_URL.includes('localhost'));

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: requiresSsl ? { rejectUnauthorized: false } : undefined,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 8_000,
  statement_timeout: 10_000,
});

pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected PostgreSQL pool error');
});

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function checkDbHealth(): Promise<{
  connected: boolean;
  postgisVersion: string | null;
  error?: string;
}> {
  try {
    const res = await pool.query<{ version: string }>('SELECT PostGIS_Version() AS version');
    return {
      connected: true,
      postgisVersion: res.rows[0]?.version ?? null,
    };
  } catch (err) {
    return {
      connected: false,
      postgisVersion: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
