export const EMPTY = 0 as const;
export const BLACK = 1 as const;
export const WHITE = 2 as const;

export type Stone = typeof EMPTY | typeof BLACK | typeof WHITE;
export type Difficulty = "beginner" | "intermediate" | "master";
export type Point = { row: number; col: number };
export type Captures = { black: number; white: number };

export type PositionSnapshot = {
  board: Stone[][];
  currentPlayer: Stone;
  captures: Captures;
  lastMove: Point | null;
  passCount: number;
};

export type GoGame = PositionSnapshot & {
  boardSize: number;
  history: PositionSnapshot[];
  status: "playing" | "finished";
  result: GameResult | null;
};

export type GameResult = {
  black: number;
  white: number;
  winner: Stone;
  margin: number;
};

const directions = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

const cloneBoard = (board: Stone[][]) => board.map((row) => [...row]);

const cloneSnapshot = (snapshot: PositionSnapshot): PositionSnapshot => ({
  board: cloneBoard(snapshot.board),
  currentPlayer: snapshot.currentPlayer,
  captures: { ...snapshot.captures },
  lastMove: snapshot.lastMove ? { ...snapshot.lastMove } : null,
  passCount: snapshot.passCount,
});

const opponent = (stone: Stone): Stone => (stone === BLACK ? WHITE : BLACK);

const pointKey = ({ row, col }: Point) => `${row}:${col}`;

const inBounds = (size: number, row: number, col: number) =>
  row >= 0 && col >= 0 && row < size && col < size;

const sameBoard = (a: Stone[][], b: Stone[][]) =>
  a.every((row, rowIndex) => row.every((stone, colIndex) => stone === b[rowIndex][colIndex]));

export function createGame(boardSize: number): GoGame {
  const board = Array.from({ length: boardSize }, () => Array<Stone>(boardSize).fill(EMPTY));
  const initial: PositionSnapshot = {
    board,
    currentPlayer: BLACK,
    captures: { black: 0, white: 0 },
    lastMove: null,
    passCount: 0,
  };

  return {
    ...cloneSnapshot(initial),
    boardSize,
    history: [cloneSnapshot(initial)],
    status: "playing",
    result: null,
  };
}

export function groupAndLiberties(board: Stone[][], start: Point) {
  const size = board.length;
  const color = board[start.row][start.col];
  if (color === EMPTY) return { group: [] as Point[], liberties: [] as Point[] };

  const queue = [start];
  const visited = new Set<string>();
  const liberties = new Map<string, Point>();
  const group: Point[] = [];

  while (queue.length) {
    const current = queue.pop()!;
    const key = pointKey(current);
    if (visited.has(key)) continue;
    visited.add(key);
    group.push(current);

    for (const [rowOffset, colOffset] of directions) {
      const row = current.row + rowOffset;
      const col = current.col + colOffset;
      if (!inBounds(size, row, col)) continue;
      if (board[row][col] === EMPTY) liberties.set(`${row}:${col}`, { row, col });
      if (board[row][col] === color) queue.push({ row, col });
    }
  }

  return { group, liberties: [...liberties.values()] };
}

type MoveAttempt = { game: GoGame; captured: number } | { error: "occupied" | "suicide" | "ko" | "finished" };

export function tryPlaceStone(game: GoGame, point: Point): MoveAttempt {
  if (game.status !== "playing") return { error: "finished" };
  if (!inBounds(game.boardSize, point.row, point.col) || game.board[point.row][point.col] !== EMPTY) {
    return { error: "occupied" };
  }

  const board = cloneBoard(game.board);
  const player = game.currentPlayer;
  board[point.row][point.col] = player;
  let captured = 0;
  const checked = new Set<string>();

  for (const [rowOffset, colOffset] of directions) {
    const row = point.row + rowOffset;
    const col = point.col + colOffset;
    if (!inBounds(game.boardSize, row, col) || board[row][col] !== opponent(player)) continue;
    const neighbor = { row, col };
    if (checked.has(pointKey(neighbor))) continue;
    const groupInfo = groupAndLiberties(board, neighbor);
    groupInfo.group.forEach((member) => checked.add(pointKey(member)));
    if (groupInfo.liberties.length === 0) {
      groupInfo.group.forEach((member) => {
        board[member.row][member.col] = EMPTY;
      });
      captured += groupInfo.group.length;
    }
  }

  if (groupAndLiberties(board, point).liberties.length === 0) return { error: "suicide" };
  const koReference = game.history.length >= 2 ? game.history[game.history.length - 2].board : null;
  if (koReference && sameBoard(board, koReference)) return { error: "ko" };

  const captures = { ...game.captures };
  if (player === BLACK) captures.black += captured;
  else captures.white += captured;

  const snapshot: PositionSnapshot = {
    board,
    currentPlayer: opponent(player),
    captures,
    lastMove: point,
    passCount: 0,
  };

  return {
    game: {
      ...game,
      ...cloneSnapshot(snapshot),
      history: [...game.history, cloneSnapshot(snapshot)],
    },
    captured,
  };
}

function countArea(board: Stone[][], color: Stone) {
  const size = board.length;
  let total = 0;
  const visited = new Set<string>();

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (board[row][col] === color) total += 1;
      if (board[row][col] !== EMPTY || visited.has(`${row}:${col}`)) continue;

      const queue = [{ row, col }];
      const region: Point[] = [];
      const borders = new Set<Stone>();
      while (queue.length) {
        const current = queue.pop()!;
        const key = pointKey(current);
        if (visited.has(key)) continue;
        visited.add(key);
        region.push(current);
        for (const [rowOffset, colOffset] of directions) {
          const nextRow = current.row + rowOffset;
          const nextCol = current.col + colOffset;
          if (!inBounds(size, nextRow, nextCol)) continue;
          const stone = board[nextRow][nextCol];
          if (stone === EMPTY) queue.push({ row: nextRow, col: nextCol });
          else borders.add(stone);
        }
      }
      if (borders.size === 1 && borders.has(color)) total += region.length;
    }
  }
  return total;
}

export function scoreGame(game: GoGame): GameResult {
  const black = countArea(game.board, BLACK);
  const white = countArea(game.board, WHITE) + 6.5;
  const winner = black > white ? BLACK : WHITE;
  return { black, white, winner, margin: Math.abs(black - white) };
}

export function passTurn(game: GoGame): GoGame {
  if (game.status !== "playing") return game;
  const nextPassCount = game.passCount + 1;
  const snapshot: PositionSnapshot = {
    board: cloneBoard(game.board),
    currentPlayer: opponent(game.currentPlayer),
    captures: { ...game.captures },
    lastMove: null,
    passCount: nextPassCount,
  };
  const base = {
    ...game,
    ...cloneSnapshot(snapshot),
    history: [...game.history, cloneSnapshot(snapshot)],
  };
  if (nextPassCount < 2) return base;
  return { ...base, status: "finished", result: scoreGame(base) };
}

export function undoRound(game: GoGame, steps = 2): GoGame {
  const index = Math.max(0, game.history.length - 1 - steps);
  const snapshot = game.history[index];
  return {
    ...game,
    ...cloneSnapshot(snapshot),
    history: game.history.slice(0, index + 1).map(cloneSnapshot),
    status: "playing",
    result: null,
  };
}

function candidateScore(game: GoGame, point: Point) {
  const attempt = tryPlaceStone(game, point);
  if ("error" in attempt) return Number.NEGATIVE_INFINITY;
  const board = attempt.game.board;
  const player = game.currentPlayer;
  const liberties = groupAndLiberties(board, point).liberties.length;
  let friendly = 0;
  let enemyAtari = 0;

  for (const [rowOffset, colOffset] of directions) {
    const row = point.row + rowOffset;
    const col = point.col + colOffset;
    if (!inBounds(game.boardSize, row, col)) continue;
    if (game.board[row][col] === player) friendly += 1;
    if (game.board[row][col] === opponent(player)) {
      const other = groupAndLiberties(board, { row, col });
      if (other.liberties.length === 1) enemyAtari += 1;
    }
  }

  const center = (game.boardSize - 1) / 2;
  const distance = Math.abs(point.row - center) + Math.abs(point.col - center);
  const centerBonus = Math.max(0, 4 - distance * 0.45);
  return attempt.captured * 32 + enemyAtari * 12 + friendly * 4 + Math.min(liberties, 6) * 1.8 + centerBonus;
}

function strategicPoints(boardSize: number) {
  const center = Math.floor((boardSize - 1) / 2);
  const cornerOffset = boardSize >= 13 ? 3 : 2;
  return [
    { row: center, col: center },
    { row: cornerOffset, col: cornerOffset },
    { row: cornerOffset, col: boardSize - 1 - cornerOffset },
    { row: boardSize - 1 - cornerOffset, col: cornerOffset },
    { row: boardSize - 1 - cornerOffset, col: boardSize - 1 - cornerOffset },
  ];
}

/**
 * AI does not need to evaluate every empty point on a large board. Legal moves
 * around existing stones contain tactical responses, while the center and star
 * areas supply sensible opening candidates. The exhaustive fallback preserves
 * correctness when a deliberately sparse candidate set has no legal move.
 */
function buildAICandidates(game: GoGame) {
  const candidates = new Map<string, Point>();
  const add = (row: number, col: number) => {
    if (inBounds(game.boardSize, row, col) && game.board[row][col] === EMPTY) {
      candidates.set(`${row}:${col}`, { row, col });
    }
  };

  strategicPoints(game.boardSize).forEach((point) => add(point.row, point.col));
  for (let row = 0; row < game.boardSize; row += 1) {
    for (let col = 0; col < game.boardSize; col += 1) {
      if (game.board[row][col] === EMPTY) continue;
      for (let rowOffset = -2; rowOffset <= 2; rowOffset += 1) {
        for (let colOffset = -2; colOffset <= 2; colOffset += 1) {
          if (Math.abs(rowOffset) + Math.abs(colOffset) <= 2) add(row + rowOffset, col + colOffset);
        }
      }
    }
  }
  return [...candidates.values()];
}

function scoreAICandidatePoints(game: GoGame, points: Point[]) {
  return points
    .map((point) => ({ point, score: candidateScore(game, point) }))
    .filter((candidate) => Number.isFinite(candidate.score))
    .sort((a, b) => b.score - a.score);
}

export function chooseAIMove(game: GoGame, difficulty: Difficulty): Point | null {
  let candidates = scoreAICandidatePoints(game, buildAICandidates(game));
  if (!candidates.length) {
    const everyEmptyPoint: Point[] = [];
    for (let row = 0; row < game.boardSize; row += 1) {
      for (let col = 0; col < game.boardSize; col += 1) {
        if (game.board[row][col] === EMPTY) everyEmptyPoint.push({ row, col });
      }
    }
    candidates = scoreAICandidatePoints(game, everyEmptyPoint);
  }
  if (!candidates.length) return null;

  if (difficulty === "master") return candidates[0].point;
  const poolSize = difficulty === "intermediate" ? Math.min(4, candidates.length) : Math.min(10, candidates.length);
  const weighted = candidates.slice(0, poolSize);
  const bias = difficulty === "intermediate" ? 0.9 : 0.32;
  const weights = weighted.map((candidate, index) => Math.exp(-(index * bias)));
  const total = weights.reduce((sum, value) => sum + value, 0);
  let cursor = Math.random() * total;
  for (let index = 0; index < weighted.length; index += 1) {
    cursor -= weights[index];
    if (cursor <= 0) return weighted[index].point;
  }
  return weighted[0].point;
}
