// NES:Chess match store. The pool connects with DATABASE_URL only.
// DATABASE_URL lives in the Vercel project env vars, never in this file.
const { Pool } = require('pg');

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// 6 characters, no I or O so a code read aloud is never confused.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function genCode() {
  let out = '';
  for (let i = 0; i < 6; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return out;
}

function parseTurn(fen) {
  const parts = String(fen || '').split(' ');
  return parts[1] === 'b' ? 'b' : 'w';
}

let pool = null;
function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      max: 5
    });
  }
  return pool;
}

async function createMatch(whiteName) {
  const db = getPool();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = genCode();
    try {
      const res = await db.query(
        'INSERT INTO matches (code, white_name, fen, status) VALUES ($1, $2, $3, $4) RETURNING *',
        [code, whiteName, START_FEN, 'waiting']
      );
      return res.rows[0];
    } catch (err) {
      if (err.code !== '23505') throw err; // not a code collision, rethrow
    }
  }
  throw new Error('could not create a match code');
}

async function getMatch(code) {
  const db = getPool();
  const res = await db.query('SELECT * FROM matches WHERE code = $1', [String(code).toUpperCase()]);
  return res.rows[0] || null;
}

async function joinMatch(code, blackName) {
  const db = getPool();
  const res = await db.query(
    "UPDATE matches SET black_name = $2, status = 'active', updated_at = now() WHERE code = $1 AND status = 'waiting' RETURNING *",
    [String(code).toUpperCase(), blackName]
  );
  return res.rows[0] || null;
}

async function saveMove(code, fen, moves, status, result) {
  const db = getPool();
  const res = await db.query(
    'UPDATE matches SET fen = $2, moves = $3, status = $4, result = $5, updated_at = now() WHERE code = $1 RETURNING *',
    [String(code).toUpperCase(), fen, JSON.stringify(moves), status, result]
  );
  return res.rows[0] || null;
}

async function resignMatch(code, color) {
  const db = getPool();
  const winner = color === 'white' ? 'Black' : 'White';
  const res = await db.query(
    "UPDATE matches SET status = 'finished', result = $2, updated_at = now() WHERE code = $1 AND status = 'active' RETURNING *",
    [String(code).toUpperCase(), winner + ' wins by resignation']
  );
  return res.rows[0] || null;
}

async function rematchMatch(code, color) {
  const db = getPool();
  // Swap colors so the loser gets White next time, then restart the board.
  const res = await db.query(
    "UPDATE matches SET white_name = black_name, black_name = white_name, fen = $2, moves = '[]', status = 'active', result = NULL, updated_at = now() WHERE code = $1 AND status = 'finished' RETURNING *",
    [String(code).toUpperCase(), START_FEN]
  );
  const row = res.rows[0] || null;
  if (row) row.callerColor = color === 'white' ? 'black' : 'white';
  return row;
}

module.exports = {
  START_FEN: START_FEN,
  genCode: genCode,
  parseTurn: parseTurn,
  getPool: getPool,
  createMatch: createMatch,
  getMatch: getMatch,
  joinMatch: joinMatch,
  saveMove: saveMove,
  resignMatch: resignMatch,
  rematchMatch: rematchMatch
};
