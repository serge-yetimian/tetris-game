// --- SETUP ---
const canvas      = document.getElementById('game-canvas');
const ctx         = canvas.getContext('2d');
const nextCanvas  = document.getElementById('next-canvas');
const nCtx        = nextCanvas.getContext('2d');

const COLS       = 10;
const ROWS       = 20;
const BLOCK_SIZE = 30;

// --- STATE ---
let score        = 0;
let level        = 1;
let linesCleared = 0;
let gameRunning  = false;
let paused       = false;
let animatingRows = [];
let currentPiece  = null;
let nextPiece     = null;

// --- HIGH SCORE ---
let bestScore = parseInt(localStorage.getItem('tetris-best') || '0');
document.getElementById('best').textContent = bestScore;

// --- BOARD ---
function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}
let board = createBoard();

// --- COLORS ---
const COLORS = [
  '#0d0d1a',
  '#FF4C4C',
  '#FF944C',
  '#FFD84C',
  '#4CFF8F',
  '#4CC8FF',
  '#4C6CFF',
  '#C44CFF',
];

// --- SHAPES ---
const SHAPES = [
  null,
  [[1,1,1,1]],
  [[2,2],[2,2]],
  [[0,3,0],[3,3,3]],
  [[4,0],[4,0],[4,4]],
  [[0,5],[0,5],[5,5]],
  [[6,6,0],[0,6,6]],
  [[0,7,7],[7,7,0]],
];

// =====================
//   SOUND ENGINE
// =====================
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playTone(frequency, type, duration, volume = 0.15) {
  const osc      = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, audioCtx.currentTime);
  gainNode.gain.setValueAtTime(volume, audioCtx.currentTime);
  gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

const sounds = {
  move()     { playTone(220, 'square', 0.05, 0.06); },
  rotate()   { playTone(330, 'square', 0.08, 0.08); },
  land()     { playTone(150, 'square', 0.12, 0.12); },
  clear() {
    [523, 659, 784, 1046].forEach((f, i) => {
      setTimeout(() => playTone(f, 'square', 0.15, 0.18), i * 60);
    });
  },
  hardDrop() { playTone(180, 'sawtooth', 0.1, 0.1); },
  gameOver() {
    [440, 349, 294, 220].forEach((f, i) => {
      setTimeout(() => playTone(f, 'sawtooth', 0.3, 0.2), i * 120);
    });
  },
};

// =====================
//   DRAW HELPERS
// =====================
function drawBlock(context, x, y, colorIndex, alpha = 1) {
  context.globalAlpha = alpha;
  context.fillStyle   = COLORS[colorIndex];
  context.fillRect(x * BLOCK_SIZE, y * BLOCK_SIZE, BLOCK_SIZE - 1, BLOCK_SIZE - 1);
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(x * BLOCK_SIZE, y * BLOCK_SIZE, BLOCK_SIZE - 1, 4);
  context.globalAlpha = 1;
}

function drawBoard() {
  for (let row = 0; row < ROWS; row++) {
    if (animatingRows.includes(row)) continue;
    for (let col = 0; col < COLS; col++) {
      if (board[row][col]) {
        drawBlock(ctx, col, row, board[row][col]);
      } else {
        ctx.fillStyle = '#0d0d1a';
        ctx.fillRect(col * BLOCK_SIZE, row * BLOCK_SIZE, BLOCK_SIZE - 1, BLOCK_SIZE - 1);
      }
    }
  }
}

function drawPiece(piece) {
  piece.shape.forEach((row, rIdx) => {
    row.forEach((value, cIdx) => {
      if (value) drawBlock(ctx, piece.x + cIdx, piece.y + rIdx, value);
    });
  });
}

function drawGhost() {
  let ghostY = currentPiece.y;
  while (!collides({ ...currentPiece, y: ghostY + 1 }, board)) ghostY++;
  if (ghostY === currentPiece.y) return;
  currentPiece.shape.forEach((row, rIdx) => {
    row.forEach((value, cIdx) => {
      if (value) {
        ctx.globalAlpha = 0.2;
        ctx.fillStyle   = COLORS[value];
        ctx.fillRect(
          (currentPiece.x + cIdx) * BLOCK_SIZE,
          (ghostY + rIdx) * BLOCK_SIZE,
          BLOCK_SIZE - 1, BLOCK_SIZE - 1
        );
        ctx.globalAlpha = 1;
      }
    });
  });
}

function drawNextPiece() {
  nCtx.fillStyle = '#0d0d1a';
  nCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
  if (!nextPiece) return;
  const s     = nextPiece.shape;
  const bSize = 24;
  const ox    = Math.floor((nextCanvas.width  - s[0].length * bSize) / 2);
  const oy    = Math.floor((nextCanvas.height - s.length    * bSize) / 2);
  s.forEach((row, rIdx) => {
    row.forEach((value, cIdx) => {
      if (value) {
        nCtx.fillStyle = COLORS[value];
        nCtx.fillRect(ox + cIdx * bSize, oy + rIdx * bSize, bSize - 2, bSize - 2);
        nCtx.fillStyle = 'rgba(255,255,255,0.12)';
        nCtx.fillRect(ox + cIdx * bSize, oy + rIdx * bSize, bSize - 2, 3);
      }
    });
  });
}

// =====================
//   LINE CLEAR ANIMATION
// =====================
function drawAnimatingRows(progress) {
  animatingRows.forEach(row => {
    for (let col = 0; col < COLS; col++) {
      if (progress <= 0.5) {
        const wavePos      = (progress / 0.5) * (COLS + 2) - 1;
        const distFromWave = Math.abs(col - wavePos);
        const brightness   = Math.max(0, 1 - distFromWave / 2.5);
        const v = Math.round(180 + 75 * brightness);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(col * BLOCK_SIZE, row * BLOCK_SIZE, BLOCK_SIZE - 1, BLOCK_SIZE - 1);
      } else {
        const shrink = 1 - (progress - 0.5) / 0.5;
        const size   = Math.max(0, (BLOCK_SIZE - 1) * shrink);
        const offset = ((BLOCK_SIZE - 1) - size) / 2;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(col * BLOCK_SIZE + offset, row * BLOCK_SIZE + offset, size, size);
      }
    }
  });
}

function animateAndClear(fullRows, callback) {
  const duration  = 450;
  const startTime = performance.now();
  animatingRows   = fullRows;
  paused          = true;

  function frame(timestamp) {
    const progress = Math.min((timestamp - startTime) / duration, 1);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawBoard();
    drawAnimatingRows(progress);

    if (progress < 1) {
      requestAnimationFrame(frame);
    } else {
      for (let i = fullRows.length - 1; i >= 0; i--) {
        board.splice(fullRows[i], 1);
      }
      for (let i = 0; i < fullRows.length; i++) {
        board.unshift(new Array(COLS).fill(0));
      }
      animatingRows = [];
      paused        = false;
      callback();
    }
  }
  requestAnimationFrame(frame);
}

// =====================
//   GAME LOGIC
// =====================
function createPiece() {
  const t = Math.floor(Math.random() * 7) + 1;
  return { shape: SHAPES[t].map(r => [...r]), type: t, x: 3, y: 0 };
}

function collides(piece, board) {
  for (let r = 0; r < piece.shape.length; r++) {
    for (let c = 0; c < piece.shape[r].length; c++) {
      if (piece.shape[r][c]) {
        const nx = piece.x + c, ny = piece.y + r;
        if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
        if (ny >= 0 && board[ny][nx]) return true;
      }
    }
  }
  return false;
}

function lockPiece() {
  currentPiece.shape.forEach((row, rIdx) => {
    row.forEach((value, cIdx) => {
      if (value) board[currentPiece.y + rIdx][currentPiece.x + cIdx] = value;
    });
  });
}

function updateScore(lines) {
  const points  = [0, 100, 300, 500, 800];
  score        += points[lines] * level;
  linesCleared += lines;
  level         = Math.floor(linesCleared / 10) + 1;
  dropInterval  = Math.max(100, 1000 - (level - 1) * 100);

  if (score > bestScore) {
    bestScore = score;
    localStorage.setItem('tetris-best', bestScore);
    document.getElementById('best').textContent = bestScore;
  }

  document.getElementById('score').textContent = score;
  document.getElementById('level').textContent = level;
  document.getElementById('lines').textContent = linesCleared;
}

function clearLines(onDone) {
  const fullRows = [];
  for (let r = 0; r < ROWS; r++) {
    if (board[r].every(c => c !== 0)) fullRows.push(r);
  }
  if (!fullRows.length) { onDone(); return; }
  sounds.clear();
  animateAndClear(fullRows, () => { updateScore(fullRows.length); onDone(); });
}

function isGameOver() {
  return board[0].some(c => c !== 0);
}

function spawnPiece() {
  currentPiece = nextPiece || createPiece();
  nextPiece    = createPiece();
  drawNextPiece();

  if (isGameOver()) {
    gameRunning = false;
    sounds.gameOver();
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem('tetris-best', bestScore);
    }
    document.getElementById('final-score').textContent = score;
    document.getElementById('final-best').textContent  = bestScore;
    document.getElementById('best').textContent        = bestScore;
    document.getElementById('gameover-screen').classList.add('visible');
    document.getElementById('start-btn').textContent   = 'RESTART';
    document.getElementById('pause-btn').disabled      = true;
  }
}

function movePiece(direction) {
  if (direction === 'left')  currentPiece.x--;
  if (direction === 'right') currentPiece.x++;
  if (direction === 'down')  currentPiece.y++;

  if (collides(currentPiece, board)) {
    if (direction === 'left')  { currentPiece.x++; return; }
    if (direction === 'right') { currentPiece.x--; return; }
    if (direction === 'down') {
      currentPiece.y--;
      sounds.land();
      lockPiece();
      clearLines(() => spawnPiece());
      return;
    }
  }
  if (direction === 'left' || direction === 'right') sounds.move();
}

function hardDrop() {
  while (!collides({ ...currentPiece, y: currentPiece.y + 1 }, board)) {
    currentPiece.y++;
  }
  sounds.hardDrop();
  lockPiece();
  clearLines(() => spawnPiece());
}

function rotatePiece() {
  const original = currentPiece.shape;
  const rotated  = currentPiece.shape[0].map((_, c) =>
    currentPiece.shape.map(row => row[c]).reverse()
  );
  currentPiece.shape = rotated;
  if (collides(currentPiece, board)) {
    currentPiece.x++;
    if (collides(currentPiece, board)) {
      currentPiece.x -= 2;
      if (collides(currentPiece, board)) {
        currentPiece.x++;
        currentPiece.shape = original;
        return;
      }
    }
  }
  sounds.rotate();
}

// =====================
//   DRAG TO MOVE TOUCH
// =====================
let touchStartX   = 0;
let touchStartY   = 0;
let touchStartTime = 0;
let pieceStartX   = 0;  // piece column when finger first touched
let lastCol       = 0;  // last column we moved the piece to

canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  if (!gameRunning || paused) return;

  const touch     = e.touches[0];
  touchStartX     = touch.clientX;
  touchStartY     = touch.clientY;
  touchStartTime  = Date.now();
  pieceStartX     = currentPiece.x; // remember where piece started
  lastCol         = currentPiece.x;
}, { passive: false });

canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  if (!gameRunning || paused) return;

  const touch = e.touches[0];
  const dx    = touch.clientX - touchStartX;

  // figure out how wide the canvas is on screen (it may be scaled on mobile)
  const scale       = canvas.getBoundingClientRect().width / canvas.width;
  const blockOnScreen = BLOCK_SIZE * scale;

  // how many columns has the finger moved from where it started?
  const colDelta = Math.round(dx / blockOnScreen);
  const targetCol = pieceStartX + colDelta;

  // only move if it's a new column
  if (targetCol === lastCol) return;

  // move piece one column at a time toward the target
  // so collision detection works properly along the way
  const direction = targetCol > lastCol ? 1 : -1;
  let moved = false;

  while (lastCol !== targetCol) {
    currentPiece.x += direction;
    if (collides(currentPiece, board)) {
      currentPiece.x -= direction; // blocked — stop here
      break;
    }
    lastCol += direction;
    moved = true;
  }

  if (moved) sounds.move();
}, { passive: false });

canvas.addEventListener('touchend', e => {
  e.preventDefault();
  if (!gameRunning || paused) return;

  const touch  = e.changedTouches[0];
  const dx     = Math.abs(touch.clientX - touchStartX);
  const dy     = touch.clientY - touchStartY;
  const dt     = Date.now() - touchStartTime;

  // quick tap with barely any movement = rotate
  if (dx < 10 && Math.abs(dy) < 10 && dt < 200) {
    rotatePiece();
    return;
  }

  // swipe down = hard drop
  if (dy > 60 && dy > dx) {
    hardDrop();
  }
}, { passive: false });

// =====================
//   TOUCH BUTTONS
// =====================
function setupMobileButton(id, action) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.addEventListener('touchstart', e => {
    e.preventDefault();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    if (gameRunning && !paused) action();
  }, { passive: false });
}

setupMobileButton('mob-rotate', () => rotatePiece());
setupMobileButton('mob-drop',   () => hardDrop());
setupMobileButton('mob-left',   () => movePiece('left'));
setupMobileButton('mob-right',  () => movePiece('right'));
setupMobileButton('mob-down',   () => movePiece('down'));

// =====================
//   KEYBOARD
// =====================
document.addEventListener('keydown', e => {
  if (e.key === 'p' || e.key === 'P') { togglePause(); return; }
  if (!gameRunning || paused) return;
  if (e.key === 'ArrowLeft')  movePiece('left');
  if (e.key === 'ArrowRight') movePiece('right');
  if (e.key === 'ArrowDown')  movePiece('down');
  if (e.key === 'ArrowUp')    rotatePiece();
  if (e.key === ' ')          { e.preventDefault(); hardDrop(); }
});

// =====================
//   GAME LOOP
// =====================
let dropCounter  = 0;
let dropInterval = 1000;
let lastTime     = 0;

function gameLoop(timestamp) {
  if (!gameRunning) return;

  if (!paused) {
    const dt = timestamp - lastTime;
    dropCounter += dt;
    if (dropCounter >= dropInterval) {
      movePiece('down');
      dropCounter = 0;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawBoard();
    drawGhost();
    drawPiece(currentPiece);
  }

  lastTime = timestamp;
  requestAnimationFrame(gameLoop);
}

// =====================
//   START / PAUSE
// =====================
function startGame() {
  board         = createBoard();
  score         = 0;
  level         = 1;
  linesCleared  = 0;
  dropInterval  = 1000;
  dropCounter   = 0;
  animatingRows = [];
  paused        = false;
  gameRunning   = true;

  document.getElementById('score').textContent     = '0';
  document.getElementById('level').textContent     = '1';
  document.getElementById('lines').textContent     = '0';
  document.getElementById('pause-btn').disabled    = false;
  document.getElementById('pause-btn').textContent = 'PAUSE';
  document.getElementById('start-btn').textContent = 'RESTART';
  document.getElementById('gameover-screen').classList.remove('visible');

  if (audioCtx.state === 'suspended') audioCtx.resume();

  nextPiece = createPiece();
  spawnPiece();
  lastTime = 0;
  requestAnimationFrame(gameLoop);
}

function togglePause() {
  if (!gameRunning) return;
  paused = !paused;
  document.getElementById('pause-btn').textContent = paused ? 'RESUME' : 'PAUSE';
  if (!paused) { lastTime = 0; requestAnimationFrame(gameLoop); }
}

// =====================
//   BUTTONS
// =====================
document.getElementById('start-btn').addEventListener('click', startGame);
document.getElementById('pause-btn').addEventListener('click', togglePause);
document.getElementById('gameover-restart').addEventListener('click', startGame);

// --- IDLE SCREEN ---
ctx.fillStyle = '#0d0d1a';
ctx.fillRect(0, 0, canvas.width, canvas.height);