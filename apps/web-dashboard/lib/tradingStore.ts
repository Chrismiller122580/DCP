import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DCP_DB_DATABASE_URL || process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

let ready = false;

async function ensureTable() {
  if (ready) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trading_state (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  ready = true;
}

export async function getTrading(key: string, fallback: any) {
  try {
    await ensureTable();
    const res = await pool.query('SELECT value FROM trading_state WHERE key = $1', [key]);
    return res.rows[0]?.value ?? fallback;
  } catch (e) {
    console.error('getTrading error', e);
    return fallback;
  }
}

export async function setTrading(key: string, value: any) {
  try {
    await ensureTable();
    await pool.query(
      `INSERT INTO trading_state (key, value, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
      [key, JSON.stringify(value)]
    );
    return true;
  } catch (e) {
    console.error('setTrading error', e);
    return false;
  }
}
