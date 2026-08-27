import { io, Socket } from "socket.io-client";

import { GoGame, Point, Stone } from "./go-engine";

type LanGameSnapshot = Omit<GoGame, "history">;
export type GuessChoice = "odd" | "even";
export type LanRoomPhase = "waiting" | "guessing" | "playing";

export type LanConnectionStatus = "idle" | "connecting" | "connected" | "disconnected" | "error";

export type LanRoomState = {
  code: string;
  boardSize: number;
  game: LanGameSnapshot;
  phase: LanRoomPhase;
  players: { blackConnected: boolean; whiteConnected: boolean };
  guess: { status: LanRoomPhase; revealedCount?: number; guestGuess?: GuessChoice; guestWon?: boolean };
};

type RoomAssignment = { room: LanRoomState; stone: Stone; resumeToken: string };

type LanGameHandlers = {
  onConnection: (status: LanConnectionStatus, message?: string) => void;
  onAssigned: (assignment: RoomAssignment) => void;
  onRoomState: (room: LanRoomState) => void;
  onError: (message: string) => void;
};

function normalizeServerUrl(value: string) {
  const trimmed = value.trim().replace(/\/$/, "");
  if (!trimmed) throw new Error("请输入局域网服务器地址。");
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const url = new URL(withProtocol);
  if (!url.hostname || url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    throw new Error("请填写运行服务端电脑的局域网 IP，例如 192.168.1.20:3000；手机不能使用 localhost。 ");
  }
  return url.origin;
}

/** Transport-only LAN client. The host server remains authoritative for rooms, guess-first, and moves. */
export class LanGameClient {
  private socket: Socket;
  private resumeSession: { code: string; resumeToken: string } | null = null;

  constructor(serverUrl: string, private readonly handlers: LanGameHandlers) {
    const url = normalizeServerUrl(serverUrl);
    this.socket = io(url, {
      autoConnect: false,
      path: "/api/lan/socket.io",
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 800,
      timeout: 8000,
    });
    this.registerHandlers();
  }

  connect() {
    this.handlers.onConnection("connecting");
    this.socket.connect();
  }

  createRoom(boardSize: 9 | 13 | 19) {
    this.socket.emit("room:create", { boardSize });
  }

  joinRoom(code: string) {
    this.socket.emit("room:join", { code });
  }

  guessFirst(choice: GuessChoice) {
    this.socket.emit("room:guess-first", { choice });
  }

  resume() {
    if (this.resumeSession) this.socket.emit("room:resume", this.resumeSession);
  }

  sync() {
    this.socket.emit("room:sync");
  }

  play(point: Point) {
    this.socket.emit("game:move", point);
  }

  pass() {
    this.socket.emit("game:pass");
  }

  leave() {
    this.socket.emit("room:leave");
    this.socket.disconnect();
  }

  private registerHandlers() {
    this.socket.on("connect", () => this.handlers.onConnection("connected"));
    this.socket.on("disconnect", () => this.handlers.onConnection("disconnected", "与局域网服务器的连接已断开。"));
    this.socket.on("connect_error", () => this.handlers.onConnection("error", "无法连接服务器。请确认电脑服务端已启动、地址为电脑局域网 IP、端口一致且防火墙允许 TCP 3000。"));
    const assign = (assignment: RoomAssignment) => {
      this.resumeSession = { code: assignment.room.code, resumeToken: assignment.resumeToken };
      this.handlers.onAssigned(assignment);
    };
    this.socket.on("room:created", assign);
    this.socket.on("room:joined", assign);
    this.socket.on("room:resumed", assign);
    this.socket.on("room:assignment", assign);
    this.socket.on("room:state", (room: LanRoomState) => this.handlers.onRoomState(room));
    this.socket.on("room:error", (payload: { message?: unknown }) => this.handlers.onError(typeof payload?.message === "string" ? payload.message : "局域网对战请求失败。"));
  }
}
