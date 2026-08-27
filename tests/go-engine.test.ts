import { describe, expect, it } from "vitest";

import { BLACK, chooseAIMove, createGame, Difficulty, passTurn, Point, tryPlaceStone, WHITE } from "../lib/go-engine";

function place(game: ReturnType<typeof createGame>, point: Point) {
  const result = tryPlaceStone(game, point);
  if (!("game" in result)) throw new Error(`Expected legal move at ${point.row},${point.col}, received ${result.error}`);
  return result.game;
}

describe("go-engine", () => {
  it("removes a surrounded opponent stone and records the capture", () => {
    let game = createGame(5);
    game = place(game, { row: 0, col: 1 }); // black
    game = place(game, { row: 1, col: 1 }); // white target
    game = place(game, { row: 1, col: 0 }); // black
    game = place(game, { row: 4, col: 4 }); // white
    game = place(game, { row: 1, col: 2 }); // black
    game = place(game, { row: 4, col: 3 }); // white
    game = place(game, { row: 2, col: 1 }); // black captures white target

    expect(game.board[1][1]).toBe(0);
    expect(game.captures.black).toBe(1);
  });

  it("rejects a suicidal stone when it cannot capture", () => {
    let game = createGame(5);
    game = place(game, { row: 0, col: 1 });
    game = place(game, { row: 4, col: 4 });
    game = place(game, { row: 1, col: 0 });
    game = place(game, { row: 4, col: 3 });
    game = place(game, { row: 1, col: 2 });
    game = place(game, { row: 3, col: 4 });
    game = place(game, { row: 2, col: 1 });

    const result = tryPlaceStone(game, { row: 1, col: 1 });
    expect("error" in result && result.error).toBe("suicide");
  });

  it("rejects an immediate ko recapture", () => {
    const before = [
      [0, BLACK, WHITE, 0, 0],
      [BLACK, WHITE, 0, WHITE, 0],
      [0, BLACK, WHITE, 0, 0],
      [0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0],
    ] as const;
    const board = before.map((row) => [...row]);
    const game = {
      ...createGame(5),
      board,
      currentPlayer: BLACK,
      history: [
        { board: board.map((row) => [...row]), currentPlayer: WHITE, captures: { black: 0, white: 0 }, lastMove: { row: 1, col: 1 }, passCount: 0 },
        { board: board.map((row) => [...row]), currentPlayer: BLACK, captures: { black: 0, white: 0 }, lastMove: null, passCount: 0 },
      ],
    };
    const capture = tryPlaceStone(game, { row: 1, col: 2 });
    expect("game" in capture).toBe(true);
    if ("game" in capture) {
      const recapture = tryPlaceStone(capture.game, { row: 1, col: 1 });
      expect("error" in recapture && recapture.error).toBe("ko");
    }
  });

  it("finishes after two consecutive passes and applies komi", () => {
    const game = passTurn(passTurn(createGame(5)));
    expect(game.status).toBe("finished");
    expect(game.result?.white).toBe(6.5);
    expect(game.result?.winner).toBe(WHITE);
  });

  it.each(["beginner", "intermediate", "master"] as Difficulty[])("chooses a legal %s AI move", (difficulty) => {
    const game = createGame(9);
    const move = chooseAIMove(game, difficulty);
    expect(move).not.toBeNull();
    if (move) {
      const result = tryPlaceStone(game, move);
      expect("game" in result).toBe(true);
      if ("game" in result) expect(result.game.board[move.row][move.col]).toBe(BLACK);
    }
  });

  it("accepts a deterministic random source for reproducible difficulty tests", () => {
    const game = createGame(9);
    const first = chooseAIMove(game, "beginner", { random: () => 0.25 });
    const second = chooseAIMove(game, "beginner", { random: () => 0.25 });
    expect(second).toEqual(first);
  });

  it("uses a bounded shallow search when requested", () => {
    const game = createGame(9);
    const move = chooseAIMove(game, "master", { maxCandidates: 4, searchDepth: 1 });
    expect(move).not.toBeNull();
    if (move) expect("game" in tryPlaceStone(game, move)).toBe(true);
  });
});
