import { WebSocketServer, WebSocket } from 'ws';
import { createServer } from 'http';
import { Chess } from 'chess.js';

const PORT = parseInt(process.env.PORT ?? '8080');

type Color  = 'white' | 'black';
type Status = 'waiting' | 'ongoing' | 'checkmate' | 'stalemate' | 'draw' | 'resigned';

interface Player { ws: WebSocket; color: Color; }

interface Room {
  chess:    Chess;
  players:  Player[];
  moves:    string[];
  status:   Status;
  winner:   Color | null;
  lastMove: { from: string; to: string } | null;
}

const rooms = new Map<string, Room>();

function makeRoom(): Room {
  return { chess: new Chess(), players: [], moves: [], status: 'waiting', winner: null, lastMove: null };
}

function send(ws: WebSocket, msg: object) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(room: Room, msg: object, exclude?: WebSocket) {
  const data = JSON.stringify(msg);
  for (const p of room.players) {
    if (p.ws !== exclude && p.ws.readyState === WebSocket.OPEN) p.ws.send(data);
  }
}

function stateMsg(room: Room) {
  return {
    type:     room.status === 'ongoing' ? 'state' : 'end',
    fen:      room.chess.fen(),
    turn:     room.chess.turn(),
    lastMove: room.lastMove,
    moves:    room.moves,
    status:   room.status,
    winner:   room.winner,
  };
}

const http = createServer((_req, res) => {
  // Health check so Render free tier stays awake
  res.writeHead(200);
  res.end('ok');
});

const wss = new WebSocketServer({ server: http });

wss.on('connection', (ws, req) => {
  // Room code comes from the URL path: ws://host/XK7Q
  const roomCode = (req.url ?? '/').slice(1).toUpperCase() || 'DEFAULT';

  if (!rooms.has(roomCode)) rooms.set(roomCode, makeRoom());
  const room = rooms.get(roomCode)!;

  function joinAsBlack() {
    if (room.players.find(p => p.ws === ws)) return;
    if (room.players.length >= 2) { send(ws, { type: 'error', message: 'Room is full' }); return; }
    if (room.players.length === 0) { joinAsWhite(); return; }

    room.players.push({ ws, color: 'black' });
    room.status = 'ongoing';
    send(ws, { type: 'joined', color: 'black', fen: room.chess.fen(), status: 'ongoing' });
    const white = room.players.find(p => p.color === 'white');
    if (white) send(white.ws, { type: 'started' });
  }

  function joinAsWhite() {
    if (room.players.find(p => p.ws === ws)) return;
    room.players.push({ ws, color: 'white' });
    send(ws, { type: 'created', room: roomCode, color: 'white' });
  }

  ws.on('message', raw => {
    let msg: { type: string; from?: string; to?: string };
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    const player = room.players.find(p => p.ws === ws);

    switch (msg.type) {
      case 'create': room.players.length === 0 ? joinAsWhite() : joinAsBlack(); break;
      case 'join':   joinAsBlack(); break;

      case 'move': {
        if (room.status !== 'ongoing' || !player) return;
        const expected: Color = room.chess.turn() === 'w' ? 'white' : 'black';
        if (player.color !== expected) { send(ws, { type: 'error', message: 'Not your turn' }); return; }
        try {
          const move = room.chess.move({ from: msg.from!, to: msg.to!, promotion: 'q' });
          room.moves.push(move.san);
          room.lastMove = { from: msg.from!, to: msg.to! };
          if      (room.chess.isCheckmate()) { room.status = 'checkmate'; room.winner = player.color; }
          else if (room.chess.isStalemate()) { room.status = 'stalemate'; }
          else if (room.chess.isDraw())      { room.status = 'draw'; }
          broadcast(room, stateMsg(room));
        } catch { send(ws, { type: 'error', message: 'Illegal move' }); }
        break;
      }

      case 'resign': {
        if (room.status !== 'ongoing' || !player) return;
        room.status = 'resigned';
        room.winner = player.color === 'white' ? 'black' : 'white';
        broadcast(room, stateMsg(room));
        break;
      }

      case 'new_game': {
        room.chess    = new Chess();
        room.moves    = [];
        room.status   = 'ongoing';
        room.winner   = null;
        room.lastMove = null;
        broadcast(room, stateMsg(room));
        break;
      }
    }
  });

  ws.on('close', () => {
    if (room.status === 'ongoing') broadcast(room, { type: 'opponent_disconnected' }, ws);
    const idx = room.players.findIndex(p => p.ws === ws);
    if (idx !== -1) room.players.splice(idx, 1);
    if (room.players.length === 0) rooms.delete(roomCode);
  });
});

http.listen(PORT, () => console.log(`Chess server on port ${PORT}`));
