import { randomBytes } from "crypto";
import type { Server as HttpServer } from "http";
import { Server, Socket } from "socket.io";

import { BLACK, createGame, GoGame, Point, Stone, passTurn, tryPlaceStone, WHITE } from "../lib/go-engine";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;

type PlayerSlot = {
  socketId: string | null;
  connected: boolean;
  resumeToken: string | null;
};

type LanRoom = {
  code: string;
  boardSize: number;
  game: GoGame;
  black: PlayerSlot;
  white: PlayerSlot;
  createdAt: number;
  updatedAt: number;
};

type ClientMove = Point;

type PublicGameState = Omit<GoGame, "history">;

type RoomAssignment = { room: PublicRoomState; stone: Stone; resumeToken: string };

type PublicRoomState = {
  code: string;
  boardSize: number;
  game: PublicGameState;
  players: { blackConnected: boolean; whiteConnected: boolean };
};

const validBoardSize = (value: unknown): value is 9 | 13 | 19 => value === 9 || value === 13 || value === 19;

function makeResumeToken() {
  return randomBytes(18).toString("base64url");
}

function makeRoomCode(rooms: Map<string, LanRoom>) {
  let code = "";
  do {
    code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function normalizeRoomCode(value: unknown) {
  return typeof value === "string" ? value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
}

function normalizePoint(value: unknown): ClientMove | null {
  if (!value || typeof value !== "object") return null;
  const point = value as Partial<Point>;
  if (typeof point.row !== "number" || typeof point.col !== "number" || !Number.isInteger(point.row) || !Number.isInteger(point.col)) return null;
  return { row: point.row, col: point.col };
}

function roomState(room: LanRoom): PublicRoomState {
  const { history: _history, ...game } = room.game;
  return {
    code: room.code,
    boardSize: room.boardSize,
    game,
    players: {
      blackConnected: room.black.connected,
      whiteConnected: room.white.connected,
    },
  };
}

function stoneForSocket(room: LanRoom, socketId: string): Stone | null {
  if (room.black.socketId === socketId) return BLACK;
  if (room.white.socketId === socketId) return WHITE;
  return null;
}

function leaveCurrentRoom(socket: Socket, rooms: Map<string, LanRoom>, reserveSeat = false) {
  const code = socket.data.lanRoomCode as string | undefined;
  if (!code) return;
  const room = rooms.get(code);
  if (room) {
    if (room.black.socketId === socket.id) {
      room.black.socketId = null;
      room.black.connected = false;
      if (!reserveSeat) room.black.resumeToken = null;
    }
    if (room.white.socketId === socket.id) {
      room.white.socketId = null;
      room.white.connected = false;
      if (!reserveSeat) room.white.resumeToken = null;
    }
    room.updatedAt = Date.now();
    socket.to(code).emit("room:state", roomState(room));
  }
  socket.leave(code);
  delete socket.data.lanRoomCode;
}

function sendRoomState(io: Server, room: LanRoom) {
  io.to(room.code).emit("room:state", roomState(room));
}

/**
 * Registers an in-memory Socket.IO room service. The game server is the only
 * process allowed to apply moves, so both peers receive an authoritative board.
 */
export function registerLanGameServer(httpServer: HttpServer) {
  const rooms = new Map<string, LanRoom>();
  const io = new Server(httpServer, {
    path: "/api/lan/socket.io",
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 50_000,
  });

  const cleanup = setInterval(() => {
    const cutoff = Date.now() - ROOM_TTL_MS;
    for (const [code, room] of rooms.entries()) {
      if (!room.black.connected && !room.white.connected && room.updatedAt < cutoff) rooms.delete(code);
    }
  }, 30 * 60 * 1000);

  io.on("connection", (socket) => {
    socket.on("room:create", (payload: { boardSize?: unknown } = {}) => {
      if (!validBoardSize(payload.boardSize)) {
        socket.emit("room:error", { message: "棋盘大小仅支持 9、13 或 19 路。" });
        return;
      }
      leaveCurrentRoom(socket, rooms);
      const code = makeRoomCode(rooms);
      const resumeToken = makeResumeToken();
      const room: LanRoom = {
        code,
        boardSize: payload.boardSize,
        game: createGame(payload.boardSize),
        black: { socketId: socket.id, connected: true, resumeToken },
        white: { socketId: null, connected: false, resumeToken: null },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      rooms.set(code, room);
      socket.join(code);
      socket.data.lanRoomCode = code;
      socket.emit("room:created", { room: roomState(room), stone: BLACK, resumeToken } satisfies RoomAssignment);
    });

    socket.on("room:join", (payload: { code?: unknown } = {}) => {
      const code = normalizeRoomCode(payload.code);
      const room = rooms.get(code);
      if (!room) {
        socket.emit("room:error", { message: "未找到该房间，请核对房间号。" });
        return;
      }
      if (room.white.connected && room.white.socketId !== socket.id) {
        socket.emit("room:error", { message: "该房间已满。" });
        return;
      }
      leaveCurrentRoom(socket, rooms);
      const resumeToken = makeResumeToken();
      room.white = { socketId: socket.id, connected: true, resumeToken };
      room.updatedAt = Date.now();
      socket.join(code);
      socket.data.lanRoomCode = code;
      socket.emit("room:joined", { room: roomState(room), stone: WHITE, resumeToken } satisfies RoomAssignment);
      sendRoomState(io, room);
    });

    socket.on("room:resume", (payload: { code?: unknown; resumeToken?: unknown } = {}) => {
      const code = normalizeRoomCode(payload.code);
      const token = typeof payload.resumeToken === "string" ? payload.resumeToken : "";
      const room = rooms.get(code);
      if (!room || !token) {
        socket.emit("room:error", { message: "房间已失效，请重新加入。" });
        return;
      }
      const stone = room.black.resumeToken === token && !room.black.connected
        ? BLACK
        : room.white.resumeToken === token && !room.white.connected
          ? WHITE
          : null;
      if (!stone) {
        socket.emit("room:error", { message: "无法恢复该局域网会话。" });
        return;
      }
      leaveCurrentRoom(socket, rooms);
      const slot = stone === BLACK ? room.black : room.white;
      slot.socketId = socket.id;
      slot.connected = true;
      room.updatedAt = Date.now();
      socket.join(code);
      socket.data.lanRoomCode = code;
      socket.emit("room:resumed", { room: roomState(room), stone, resumeToken: token } satisfies RoomAssignment);
      sendRoomState(io, room);
    });

    socket.on("room:sync", () => {
      const code = socket.data.lanRoomCode as string | undefined;
      const room = code ? rooms.get(code) : undefined;
      if (room) socket.emit("room:state", roomState(room));
    });

    socket.on("game:move", (payload: unknown) => {
      const code = socket.data.lanRoomCode as string | undefined;
      const room = code ? rooms.get(code) : undefined;
      const point = normalizePoint(payload);
      const stone = room ? stoneForSocket(room, socket.id) : null;
      if (!room || !stone || !point) {
        socket.emit("room:error", { message: "无效的落子请求。" });
        return;
      }
      if (!room.white.connected) {
        socket.emit("room:error", { message: "请等待对手加入。" });
        return;
      }
      if (room.game.currentPlayer !== stone) {
        socket.emit("room:error", { message: "现在不是你的回合。" });
        return;
      }
      const attempt = tryPlaceStone(room.game, point);
      if ("error" in attempt) {
        const messages = { occupied: "此处已有棋子。", suicide: "禁入点：该棋串没有气。", ko: "打劫：不可立即还原局面。", finished: "本局已经结束。" };
        socket.emit("room:error", { message: messages[attempt.error] });
        return;
      }
      room.game = attempt.game;
      room.updatedAt = Date.now();
      sendRoomState(io, room);
    });

    socket.on("game:pass", () => {
      const code = socket.data.lanRoomCode as string | undefined;
      const room = code ? rooms.get(code) : undefined;
      const stone = room ? stoneForSocket(room, socket.id) : null;
      if (!room || !stone) {
        socket.emit("room:error", { message: "尚未加入对局房间。" });
        return;
      }
      if (!room.white.connected) {
        socket.emit("room:error", { message: "请等待对手加入。" });
        return;
      }
      if (room.game.currentPlayer !== stone) {
        socket.emit("room:error", { message: "现在不是你的回合。" });
        return;
      }
      room.game = passTurn(room.game);
      room.updatedAt = Date.now();
      sendRoomState(io, room);
    });

    socket.on("room:leave", () => leaveCurrentRoom(socket, rooms));
    socket.on("disconnect", () => leaveCurrentRoom(socket, rooms, true));
  });

  return {
    io,
    close() {
      clearInterval(cleanup);
      io.close();
    },
  };
}
