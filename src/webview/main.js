import { Chess } from 'chess.js';

// ── Config injected by extension ─────────────────────────────────────────────
const { serverUrl, mode, roomCode: initialRoomCode } = window.__CHESS__;

// ── State ─────────────────────────────────────────────────────────────────────
let chess = new Chess();
let myColor = null;      // 'white' | 'black'
let roomCode = initialRoomCode;
let selectedSq = null;
let legalTargets = [];
let ws = null;
let gameActive = false;

// ── DOM ───────────────────────────────────────────────────────────────────────
const boardEl     = document.getElementById('board');
const statusEl    = document.getElementById('status-text');
const roomCodeEl  = document.getElementById('room-code');
const moveListEl  = document.getElementById('move-list');
const resignBtn   = document.getElementById('resign-btn');
const overlay     = document.getElementById('overlay');
const overlayText = document.getElementById('overlay-text');
const newGameBtn  = document.getElementById('new-game-btn');

// ── Piece glyphs ──────────────────────────────────────────────────────────────
const GLYPHS = {
  wK:'♔', wQ:'♕', wR:'♖', wB:'♗', wN:'♘', wP:'♙',
  bK:'♚', bQ:'♛', bR:'♜', bB:'♝', bN:'♞', bP:'♟',
};

// ── Board rendering ───────────────────────────────────────────────────────────
function buildBoard(flipped) {
  boardEl.innerHTML = '';
  const ranks = flipped ? [1,2,3,4,5,6,7,8]         : [8,7,6,5,4,3,2,1];
  const files = flipped ? ['h','g','f','e','d','c','b','a'] : ['a','b','c','d','e','f','g','h'];

  for (const rank of ranks) {
    for (const file of files) {
      const sq = `${file}${rank}`;
      const fileIdx = 'abcdefgh'.indexOf(file);
      const cell = document.createElement('div');
      cell.className = `sq ${(fileIdx + rank) % 2 === 1 ? 'dark' : 'light'}`;
      cell.dataset.sq = sq;
      cell.addEventListener('click', () => onSqClick(sq));
      boardEl.appendChild(cell);
    }
  }
}

function renderBoard(lastMove) {
  const grid = chess.board();

  boardEl.querySelectorAll('.sq').forEach(cell => {
    const sq = cell.dataset.sq;
    const fileIdx = 'abcdefgh'.indexOf(sq[0]);
    const rankIdx = 8 - parseInt(sq[1]);
    const piece = grid[rankIdx][fileIdx];

    cell.textContent = piece ? GLYPHS[piece.color + piece.type.toUpperCase()] : '';
    cell.classList.remove('selected', 'legal', 'legal-capture', 'last-move', 'in-check');

    if (lastMove && (sq === lastMove.from || sq === lastMove.to)) {
      cell.classList.add('last-move');
    }
    if (sq === selectedSq)          cell.classList.add('selected');
    if (legalTargets.includes(sq))  {
      cell.classList.add(piece ? 'legal-capture' : 'legal');
    }
  });

  // King in check highlight
  if (chess.inCheck()) {
    const kSq = findKing(chess.turn());
    if (kSq) boardEl.querySelector(`[data-sq="${kSq}"]`)?.classList.add('in-check');
  }
}

function findKing(color) {
  const grid = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (p && p.type === 'k' && p.color === color) {
        return `${'abcdefgh'[f]}${8 - r}`;
      }
    }
  }
  return null;
}

// ── Square click ──────────────────────────────────────────────────────────────
function onSqClick(sq) {
  if (!gameActive || !myColor) return;
  if (chess.turn() !== myColor[0]) return; // not your turn

  // Execute a pending move
  if (selectedSq && legalTargets.includes(sq)) {
    ws?.send(JSON.stringify({ type: 'move', from: selectedSq, to: sq }));
    selectedSq = null;
    legalTargets = [];
    renderBoard(null);
    return;
  }

  // Select a piece
  const piece = chess.get(sq);
  if (piece && piece.color === myColor[0]) {
    selectedSq = sq;
    legalTargets = chess.moves({ square: sq, verbose: true }).map(m => m.to);
  } else {
    selectedSq = null;
    legalTargets = [];
  }
  renderBoard(null);
}

// ── Move list ─────────────────────────────────────────────────────────────────
function renderMoveList(moves) {
  moveListEl.innerHTML = '';
  for (let i = 0; i < moves.length; i += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';
    const num = document.createElement('span');
    num.className = 'move-num';
    num.textContent = `${Math.floor(i / 2) + 1}.`;
    row.appendChild(num);
    const w = document.createElement('span');
    w.textContent = moves[i];
    row.appendChild(w);
    if (moves[i + 1]) {
      const b = document.createElement('span');
      b.textContent = moves[i + 1];
      row.appendChild(b);
    }
    moveListEl.appendChild(row);
  }
  moveListEl.scrollTop = moveListEl.scrollHeight;
}

// ── Game end overlay ──────────────────────────────────────────────────────────
function showResult(msg) {
  gameActive = false;
  resignBtn.disabled = true;
  overlayText.textContent = msg;
  overlay.classList.remove('hidden');
}

function resultMessage(status, winner) {
  if (status === 'checkmate') {
    return winner === myColor ? '♟ You win by checkmate!' : '♙ You lose by checkmate.';
  }
  if (status === 'resigned') {
    return winner === myColor ? 'Opponent resigned — you win!' : 'You resigned.';
  }
  if (status === 'draw' || status === 'stalemate') {
    return 'Draw!';
  }
  return 'Game over.';
}

// ── Apply server state ────────────────────────────────────────────────────────
function applyState(msg) {
  chess.load(msg.fen);
  renderBoard(msg.lastMove ?? null);
  if (msg.moves) renderMoveList(msg.moves);

  if (msg.status === 'ongoing') {
    statusEl.textContent = chess.turn() === myColor?.[0] ? 'Your turn' : "Opponent's turn";
  } else {
    showResult(resultMessage(msg.status, msg.winner));
  }
}

// ── WebSocket ─────────────────────────────────────────────────────────────────
function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function setStatus(text) { statusEl.textContent = text; }

function connect() {
  if (!serverUrl) {
    setStatus('⚠ Set chess.serverUrl in VS Code settings, then reopen.');
    return;
  }

  // Determine the room ID: reuse provided code or mint a new one for the creator
  const roomId = (mode === 'join' ? roomCode : generateCode()) || generateCode();
  roomCode = roomId;

  // Room code is the URL path: wss://host/XK7Q
  const url = `${serverUrl.replace(/\/$/, '')}/${roomId}`;
  ws = new WebSocket(url);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: mode })); // 'create' or 'join'
  };

  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);

    switch (msg.type) {
      case 'created':
        myColor = msg.color;
        roomCodeEl.textContent = `Room: ${msg.room}`;
        setStatus(`Waiting for opponent — share code: ${msg.room}`);
        buildBoard(false); // white always unflipped at creation
        renderBoard(null);
        break;

      case 'joined':
        myColor = msg.color;
        roomCodeEl.textContent = `Room: ${roomCode}`;
        chess.load(msg.fen);
        buildBoard(msg.color === 'black');
        renderBoard(null);
        // game starts when server sends 'started' or immediately if joining an ongoing game
        if (msg.status === 'ongoing') {
          gameActive = true;
          resignBtn.disabled = false;
          setStatus("White's turn");
        } else {
          setStatus('Waiting for opponent...');
        }
        break;

      case 'started':
        gameActive = true;
        resignBtn.disabled = false;
        setStatus("White's turn");
        buildBoard(myColor === 'black');
        renderBoard(null);
        break;

      case 'state':
        applyState(msg);
        break;

      case 'end':
        applyState(msg);
        break;

      case 'error':
        setStatus(`Error: ${msg.message}`);
        break;

      case 'opponent_disconnected':
        setStatus('Opponent disconnected — waiting for reconnect...');
        break;

      case 'opponent_reconnected':
        setStatus(chess.turn() === myColor?.[0] ? 'Your turn' : "Opponent's turn");
        break;
    }
  };

  ws.onclose = () => setStatus('Disconnected. Close and reopen to reconnect.');
  ws.onerror = () => setStatus('Connection error. Check chess.serverUrl setting.');
}

// ── Controls ──────────────────────────────────────────────────────────────────
resignBtn.addEventListener('click', () => {
  if (confirm('Resign this game?')) {
    ws?.send(JSON.stringify({ type: 'resign' }));
  }
});

newGameBtn.addEventListener('click', () => {
  overlay.classList.add('hidden');
  chess.reset();
  selectedSq = null;
  legalTargets = [];
  gameActive = false;
  ws?.send(JSON.stringify({ type: 'new_game' }));
});

// ── Init ──────────────────────────────────────────────────────────────────────
buildBoard(false);
renderBoard(null);
connect();
