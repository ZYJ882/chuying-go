import { chooseAIMove, Difficulty, GoGame, Point } from "./go-engine";

export type AIProviderId = "local-search" | "katago-lan";

export type AIMoveRequest = {
  game: GoGame;
  difficulty: Difficulty;
  requestId?: string;
};

export type AIProvider = {
  id: AIProviderId;
  label: string;
  chooseMove(request: AIMoveRequest): Promise<Point | null>;
};

/**
 * Shared request shape for the future LAN KataGo bridge.
 * The bridge can translate this payload to GTP/JSON without coupling the UI
 * to a particular engine binary or model format.
 */
export type KataGoAnalysisRequest = {
  board: number[][];
  boardSize: number;
  currentPlayer: "B" | "W";
  komi: number;
  rules: "chinese" | "japanese";
  visits?: number;
};

export function toKataGoAnalysisRequest(game: GoGame, visits?: number): KataGoAnalysisRequest {
  return {
    board: game.board,
    boardSize: game.boardSize,
    currentPlayer: game.currentPlayer === 1 ? "B" : "W",
    komi: 6.5,
    rules: "chinese",
    visits,
  };
}

export class LocalSearchAIProvider implements AIProvider {
  readonly id = "local-search" as const;
  readonly label = "本地策略 AI";

  constructor(private readonly random: () => number = Math.random) {}

  async chooseMove({ game, difficulty }: AIMoveRequest): Promise<Point | null> {
    return chooseAIMove(game, difficulty, { random: this.random });
  }
}

export type KataGoLanAIConfig = {
  endpoint: string;
  timeoutMs?: number;
};

/**
 * Transport contract for a server-side KataGo adapter. It intentionally does
 * not silently fall back to local play: the caller can decide whether to show
 * an error or switch providers when the LAN service is unavailable.
 */
export type KataGoLanAIProviderContract = AIProvider & {
  config: KataGoLanAIConfig;
  request: (payload: KataGoAnalysisRequest, signal: AbortSignal) => Promise<Point | null>;
};
