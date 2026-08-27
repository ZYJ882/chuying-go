import { BLACK, chooseAIMove, createGame, GoGame, passTurn, Point, Stone, tryPlaceStone, WHITE } from "../lib/go-engine";

type SeriesResult = {
  aiStone: "black" | "white";
  games: number;
  aiWins: number;
  randomWins: number;
  aiWinRate: number;
  averageMargin: number;
  averageMoves: number;
};

function makeRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function legalMoves(game: GoGame): Point[] {
  const moves: Point[] = [];
  for (let row = 0; row < game.boardSize; row += 1) {
    for (let col = 0; col < game.boardSize; col += 1) {
      const point = { row, col };
      if ("game" in tryPlaceStone(game, point)) moves.push(point);
    }
  }
  return moves;
}

function playGame(seed: number, boardSize: number, aiStone: Stone): { winner: Stone; margin: number; moves: number } {
  const random = makeRng(seed);
  let game = createGame(boardSize);
  let moves = 0;
  const safetyLimit = boardSize * boardSize * 3;

  while (game.status === "playing" && moves < safetyLimit) {
    const move = game.currentPlayer === aiStone
      ? chooseAIMove(game, "master", { random })
      : (() => {
          const options = legalMoves(game);
          return options.length ? options[Math.floor(random() * options.length)] : null;
        })();

    if (move) {
      const attempt = tryPlaceStone(game, move);
      game = "game" in attempt ? attempt.game : passTurn(game);
    } else {
      game = passTurn(game);
    }
    moves += 1;
  }

  if (game.status !== "finished") game = passTurn(passTurn(game));
  return { winner: game.result?.winner ?? WHITE, margin: game.result?.margin ?? 0, moves };
}

function runSeries(aiStone: Stone, seedOffset: number): SeriesResult {
  const games = 30;
  let aiWins = 0;
  let randomWins = 0;
  let marginTotal = 0;
  let movesTotal = 0;

  for (let index = 0; index < games; index += 1) {
    const result = playGame(0xC0FFEE + seedOffset + index * 97, 9, aiStone);
    if (result.winner === aiStone) aiWins += 1;
    else randomWins += 1;
    marginTotal += result.margin;
    movesTotal += result.moves;
  }

  return {
    aiStone: aiStone === BLACK ? "black" : "white",
    games,
    aiWins,
    randomWins,
    aiWinRate: Number((aiWins / games).toFixed(3)),
    averageMargin: Number((marginTotal / games).toFixed(2)),
    averageMoves: Number((movesTotal / games).toFixed(2)),
  };
}

console.log(JSON.stringify({
  scenario: "9路：当前策略 AI 对均匀随机合法着法；固定种子，每色 30 局",
  blackSeries: runSeries(BLACK, 0),
  whiteSeries: runSeries(WHITE, 10_000),
}, null, 2));
