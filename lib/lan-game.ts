import { io, Socket } from "socket.io-client";

import { GoGame, Point, Stone } from "./go-engine";

type LanGameSnapshot = Omit<GoGame, "history">;

export type LanConnectionStatus = "idle" | "connecting" | "connected" | "disconnected" | "error";

export type LanRoomState = {
  code: string;
  boardSize: number;
  game: LanGameSnapshot;
  players: { blackConnected: boolean; whiteConnected: boolean };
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
  if (!url.hostname) throw new Error("服务器地址格式不正确。");
  return url.origin;
}

/** A thin, transport-only client. Game rules stay authoritative on the host server. */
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
      timeout: 7000,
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
    this.socket.on("connect_error", () => this.handlers.onConnection("error", "无法连接服务器，请确认地址、端口和防火墙设置。"));
    const assign = (assignment: RoomAssignment) => {
      this.resumeSession = { code: assignment.room.code, resumeToken: assignment.resumeToken };
      this.handlers.onAssigned(assignment);
    };
    this.socket.on("room:created", assign);
    this.socket.on("room:joined", assign);
    this.socket.on("room:resumed", assign);
    this.socket.on("room:state", (room: LanRoomState) => this.handlers.onRoomState(room));
    this.socket.on("room:error", (payload: { message?: unknown }) => this.handlers.onError(typeof payload?.message === "string" ? payload.message : "局域网对战请求失败。"));
  }
}
