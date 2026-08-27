import { randomBytes, randomInt } from "crypto";
import type { Server as HttpServer } from "http";
import { Server, Socket } from "socket.io";

import { BLACK, createGame, GoGame, Point, Stone, passTurn, tryPlaceStone, WHITE } from "../lib/go-engine";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;

type GuessChoice = "odd" | "even";
type RoomPhase = "waiting" | "guessing" | "playing";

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
  phase: RoomPhase;
  heldStoneCount: number | null;
  guestGuess: GuessChoice | null;
  guestWonGuess: boolean | null;
  createdAt: number;
  updatedAt: number;
};

type PublicGameState = Omit<GoGame, "history">;
type PublicRoomState = {
  code: string;
  boardSize: number;
  game: PublicGameState;
  phase: RoomPhase;
  players: { blackConnected: boolean; whiteConnected: boolean };
  guess: { status: RoomPhase; revealedCount?: number; guestGuess?: GuessChoice; guestWon?: boolean };
};
type RoomAssignment = { room: PublicRoomState; stone: Stone; resumeToken: string };

const validBoardSize = (value: unknown): value is 9 | 13 | 19 => value === 9 || value === 13 || value === 19;
const validGuessChoice = (value: unknown): value is GuessChoice => value === "odd" || value === "even";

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

function normalizePoint(value: unknown): Point | null {
  if (!value || typeof value !== "object") return null;
  const point = value as Partial<Point>;
  if (typeof point.row !== "number" || typeof point.col !== "number" || !Number.isInteger(point.row) || !Number.isInteger(point.col)) return null;
  return { row: point.row, col: point.col };
}

function roomState(room: LanRoom): PublicRoomState {
  const { history: _history, ...game } = room.game;
  const guess = room.phase === "playing"
    ? { status: room.phase, revealedCount: room.heldStoneCount ?? undefined, guestGuess: room.guestGuess ?? undefined, guestWon: room.guestWonGuess ?? undefined }
    : { status: room.phase };
  return {
    code: room.code,
    boardSize: room.boardSize,
    game,
    phase: room.phase,
    players: { blackConnected: room.black.connected, whiteConnected: room.white.connected },
    guess,
  };
}

function stoneForSocket(room: LanRoom, socketId: string): Stone | null {
  if (room.black.socketId === socketId) return BLACK;
  if (room.white.socketId === socketId) return WHITE;
  return null;
}

function assignmentForSocket(room: LanRoom, socketId: string): RoomAssignment | null {
  const stone = stoneForSocket(room, socketId);
  if (!stone) return null;
  const slot = stone === BLACK ? room.black : room.white;
  if (!slot.resumeToken) return null;
  return { room: roomState(room), stone, resumeToken: slot.resumeToken };
}

function leaveCurrentRoom(socket: Socket, rooms: Map<string, LanRoom>, reserveSeat = false) {
  const code = socket.data.lanRoomCode as string | undefined;
  if (!code) return;
  const room = rooms.get(code);
  if (room) {
    const leftBlack = room.black.socketId === socket.id;
    const leftWhite = room.white.socketId === socket.id;
    if (leftBlack) {
      room.black.socketId = null;
      room.black.connected = false;
      if (!reserveSeat) room.black.resumeToken = null;
    }
    if (leftWhite) {
      room.white.socketId = null;
      room.white.connected = false;
      if (!reserveSeat) room.white.resumeToken = null;
    }
    // Leaving before the first move returns a pending room to a safe waiting state.
    if (!reserveSeat && room.phase === "guessing" && (leftBlack || leftWhite)) {
      room.phase = "waiting";
      room.heldStoneCount = null;
      room.guestGuess = null;
      room.guestWonGuess = null;
    }
    room.updatedAt = Date.now();
    if (!room.black.resumeToken && !room.white.resumeToken) rooms.delete(code);
    else socket.to(code).emit("room:state", roomState(room));
  }
  socket.leave(code);
  delete socket.data.lanRoomCode;
}

function sendRoomState(io: Server, room: LanRoom) {
  io.to(room.code).emit("room:state", roomState(room));
}

function sendAssignments(io: Server, room: LanRoom, event = "room:assignment") {
  [room.black, room.white].forEach((slot) => {
    if (!slot.socketId) return;
    const assignment = assignmentForSocket(room, slot.socketId);
    if (assignment) io.to(slot.socketId).emit(event, assignment);
  });
}

/**
 * In-memory LAN room service. All moves and the simulated guess-first result
 * are validated by the host server so every phone sees one authoritative game.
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
        phase: "waiting",
        heldStoneCount: null,
        guestGuess: null,
        guestWonGuess: null,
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
      if (room.phase !== "waiting") {
        socket.emit("room:error", { message: "该房间已开始猜先或对局，暂不能加入。" });
        return;
      }
      if (!room.black.connected || !room.black.resumeToken) {
        socket.emit("room:error", { message: "房主已离线或离开，请让房主重新创建房间。" });
        return;
      }
      if (room.white.connected || room.white.resumeToken) {
        socket.emit("room:error", { message: "该房间已有对手或正在等待对手恢复连接。" });
        return;
      }
      leaveCurrentRoom(socket, rooms);
      const resumeToken = makeResumeToken();
      room.white = { socketId: socket.id, connected: true, resumeToken };
      room.phase = "guessing";
      room.heldStoneCount = randomInt(1, 11);
      room.guestGuess = null;
      room.guestWonGuess = null;
      room.updatedAt = Date.now();
      socket.join(code);
      socket.data.lanRoomCode = code;
      socket.emit("room:joined", { room: roomState(room), stone: WHITE, resumeToken } satisfies RoomAssignment);
      sendRoomState(io, room);
    });

    socket.on("room:guess-first", (payload: { choice?: unknown } = {}) => {
      const code = socket.data.lanRoomCode as string | undefined;
      const room = code ? rooms.get(code) : undefined;
      if (!room || room.phase !== "guessing") {
        socket.emit("room:error", { message: "当前不在猜先阶段。" });
        return;
      }
      if (room.white.socketId !== socket.id) {
        socket.emit("room:error", { message: "请等待加入房间的一方进行猜先。" });
        return;
      }
      if (!validGuessChoice(payload.choice) || room.heldStoneCount === null) {
        socket.emit("room:error", { message: "猜先选项无效，请选择单或双。" });
        return;
      }
      const heldIsOdd = room.heldStoneCount % 2 === 1;
      const guestWon = payload.choice === (heldIsOdd ? "odd" : "even");
      room.guestGuess = payload.choice;
      room.guestWonGuess = guestWon;
      room.phase = "playing";
      if (guestWon) {
        const hostSlot = room.black;
        room.black = room.white;
        room.white = hostSlot;
      }
      room.updatedAt = Date.now();
      sendAssignments(io, room);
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
      if (room.phase !== "playing") {
        socket.emit("room:error", { message: "请先完成模拟猜先。" });
        return;
      }
      if (!room.black.connected || !room.white.connected) {
        socket.emit("room:error", { message: "请等待对手连接或恢复连接。" });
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
      if (room.phase !== "playing") {
        socket.emit("room:error", { message: "请先完成模拟猜先。" });
        return;
      }
      if (!room.black.connected || !room.white.connected) {
        socket.emit("room:error", { message: "请等待对手连接或恢复连接。" });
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
