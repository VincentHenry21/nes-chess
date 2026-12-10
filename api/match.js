// NES:Chess online match API. One endpoint, actions in the JSON body.
// POST /api/match  { action: 'create' | 'join' | 'state' | 'move' | 'resign' | 'rematch', ... }
// Moves are validated server-side with chess.js, so a client can never
// push an illegal move into a match. No auth keys live in this file.
const { Chess } = require('chess.js');
const store = require('./_lib/store');

function send(res, status, body) {
  res.status(status).json(body);
}

function publicMatch(row) {
  if (!row) return null;
  return {
    code: row.code,
    white_name: row.white_name,
    black_name: row.black_name,
    fen: row.fen,
    status: row.status,
    result: row.result,
    moves: row.moves || []
  };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'method' });
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return send(res, 400, { error: 'badjson' }); }
  }
  body = body || {};
  const action = body.action;
  try {
    if (action === 'create') {
      const name = String(body.name || 'Player').slice(0, 40);
      const row = await store.createMatch(name);
      return send(res, 200, { code: row.code, color: 'white', fen: row.fen, status: row.status });
    }
    if (action === 'join') {
      const code = String(body.code || '').toUpperCase();
      const name = String(body.name || 'Player').slice(0, 40);
      const row = await store.getMatch(code);
      if (!row) return send(res, 404, { error: 'notfound' });
      if (row.status !== 'waiting') return send(res, 409, { error: 'full' });
      const joined = await store.joinMatch(code, name);
      if (!joined) return send(res, 409, { error: 'full' });
      return send(res, 200, { code: joined.code, color: 'black', fen: joined.fen, status: joined.status });
    }
    if (action === 'state') {
      const row = await store.getMatch(String(body.code || ''));
      if (!row) return send(res, 404, { error: 'notfound' });
      return send(res, 200, publicMatch(row));
    }
    if (action === 'move') {
      const code = String(body.code || '');
      const color = body.color === 'black' ? 'black' : 'white';
      const row = await store.getMatch(code);
      if (!row) return send(res, 404, { error: 'notfound' });
      if (row.status !== 'active') return send(res, 409, { error: 'notactive' });
      const turn = store.parseTurn(row.fen);
      if ((color === 'white' && turn !== 'w') || (color === 'black' && turn !== 'b')) {
        return send(res, 409, { error: 'notturn' });
      }
      const game = new Chess();
      game.load(row.fen);
      const mv = game.move({ from: body.from, to: body.to, promotion: body.promotion || 'q' });
      if (!mv) return send(res, 400, { error: 'illegal' });
      const moves = (row.moves || []).concat([{ from: mv.from, to: mv.to, san: mv.san }]);
      let status = 'active';
      let result = null;
      if (game.in_checkmate()) {
        status = 'finished';
        result = (game.turn() === 'w' ? 'Black' : 'White') + ' wins by checkmate';
      } else if (game.in_stalemate()) {
        status = 'finished';
        result = 'Draw by stalemate';
      } else if (game.in_draw()) {
        status = 'finished';
        result = 'Draw';
      }
      const saved = await store.saveMove(code, game.fen(), moves, status, result);
      return send(res, 200, publicMatch(saved));
    }
    if (action === 'resign') {
      const code = String(body.code || '');
      const color = body.color === 'black' ? 'black' : 'white';
      const row = await store.resignMatch(code, color);
      if (!row) return send(res, 404, { error: 'notfound' });
      return send(res, 200, publicMatch(row));
    }
    if (action === 'rematch') {
      const code = String(body.code || '');
      const color = body.color === 'black' ? 'black' : 'white';
      const row = await store.rematchMatch(code, color);
      if (!row) return send(res, 404, { error: 'notfound' });
      const out = publicMatch(row);
      out.color = row.callerColor;
      return send(res, 200, out);
    }
    return send(res, 400, { error: 'badaction' });
  } catch (err) {
    console.error('nes-chess match api error', err);
    return send(res, 500, { error: 'server' });
  }
};
