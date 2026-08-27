import { createServer, Server as HttpServer } from "http";
import { afterEach, describe, expect, it } from "vitest";
import { io, Socket } from "socket.io-client";

import { BLACK, WHITE } from "../lib/go-engine";
import { registerLanGameServer } from "../server/lan-game-server";

type RoomState = {
  code: string;
  game: { board: number[][]; currentPlayer: number; passCount: number; status: string };
  phase: "waiting" | "guessing" | "playing";
  players: { blackConnected: boolean; whiteConnected: boolean };
  guess: { status: string; revealedCount?: number; guestGuess?: string; guestWon?: boolean };
};

type Assignment = { room: RoomState; stone: number; resumeToken: string };

function once<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve) => socket.once(event, resolve));
}

function onceWhere<T>(socket: Socket, event: string, predicate: (value: T) => boolean): Promise<T> {
  return new Promise((resolve) => {
    const receive = (value: T) => {
      if (predicate(value)) resolve(value);
      else socket.once(event, receive);
    };
    socket.once(event, receive);
  });
}

function listen(server: HttpServer): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
  });
}

describe("lan game server", () => {
  let httpServer: HttpServer | null = null;
  let closeLanServer: (() => void) | null = null;
  const sockets: Socket[] = [];

  afterEach(async () => {
    sockets.splice(0).forEach((socket) => socket.disconnect());
    closeLanServer?.();
    if (httpServer?.listening) await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    closeLanServer = null;
    httpServer = null;
  });

  it("keeps the server authoritative through room creation, simulated guess-first, play and resume", async () => {
    httpServer = createServer();
    closeLanServer = registerLanGameServer(httpServer).close;
    const port = await listen(httpServer);
    const endpoint = `http://127.0.0.1:${port}`;
    const host = io(endpoint, { path: "/api/lan/socket.io", transports: ["websocket"], forceNew: true });
    const guest = io(endpoint, { path: "/api/lan/socket.io", transports: ["websocket"], forceNew: true });
    sockets.push(host, guest);

    await Promise.all([once<void>(host, "connect"), once<void>(guest, "connect")]);
    const created = once<Assignment>(host, "room:created");
    host.emit("room:create", { boardSize: 9 });
    const hostCreated = await created;
    expect(hostCreated.stone).toBe(BLACK);
    expect(hostCreated.room.phase).toBe("waiting");

    const joined = once<Assignment>(guest, "room:joined");
    const hostGuessing = once<RoomState>(host, "room:state");
    const guestGuessing = once<RoomState>(guest, "room:state");
    guest.emit("room:join", { code: hostCreated.room.code });
    const guestJoined = await joined;
    expect(guestJoined.stone).toBe(WHITE);
    expect((await hostGuessing).phase).toBe("guessing");
    expect((await guestGuessing).phase).toBe("guessing");

    const hostReassigned = once<Assignment>(host, "room:assignment");
    const guestReassigned = once<Assignment>(guest, "room:assignment");
    const hostPlaying = once<RoomState>(host, "room:state");
    const guestPlaying = once<RoomState>(guest, "room:state");
    guest.emit("room:guess-first", { choice: "odd" });
    const [hostAssignment, guestAssignment, hostReady, guestReady] = await Promise.all([hostReassigned, guestReassigned, hostPlaying, guestPlaying]);
    expect([hostAssignment.stone, guestAssignment.stone].sort()).toEqual([BLACK, WHITE]);
    expect(hostReady.phase).toBe("playing");
    expect(guestReady.phase).toBe("playing");
    expect(hostReady.guess.revealedCount).toBeGreaterThanOrEqual(1);
    expect(hostReady.guess.revealedCount).toBeLessThanOrEqual(10);

    const blackSocket = hostAssignment.stone === BLACK ? host : guest;
    const whiteSocket = hostAssignment.stone === WHITE ? host : guest;
    const blackAssignment = hostAssignment.stone === BLACK ? hostAssignment : guestAssignment;
    const whiteAfterMove = once<RoomState>(whiteSocket, "room:state");
    blackSocket.emit("game:move", { row: 4, col: 4 });
    const moved = await whiteAfterMove;
    expect(moved.game.board[4][4]).toBe(BLACK);
    expect(moved.game.currentPlayer).toBe(WHITE);

    const invalidTurn = once<{ message: string }>(blackSocket, "room:error");
    blackSocket.emit("game:move", { row: 0, col: 0 });
    await expect(invalidTurn).resolves.toEqual({ message: "现在不是你的回合。" });

    const blackAfterWhitePass = once<RoomState>(blackSocket, "room:state");
    whiteSocket.emit("game:pass");
    expect((await blackAfterWhitePass).game.passCount).toBe(1);

    const whiteAfterBlackPass = onceWhere<RoomState>(whiteSocket, "room:state", (state) => state.game.passCount === 2 && state.game.status === "finished");
    blackSocket.emit("game:pass");
    const finished = await whiteAfterBlackPass;
    expect(finished.game.status).toBe("finished");
    expect(finished.game.passCount).toBe(2);

    const whiteAfterDisconnect = once<RoomState>(whiteSocket, "room:state");
    blackSocket.disconnect();
    expect((await whiteAfterDisconnect).players.blackConnected).toBe(false);

    const reconnected = once<void>(blackSocket, "connect");
    blackSocket.connect();
    await reconnected;
    const resumed = once<Assignment>(blackSocket, "room:resumed");
    const whiteAfterResume = once<RoomState>(whiteSocket, "room:state");
    blackSocket.emit("room:resume", { code: hostCreated.room.code, resumeToken: blackAssignment.resumeToken });
    expect((await resumed).stone).toBe(BLACK);
    expect((await whiteAfterResume).players.blackConnected).toBe(true);
  });
});


describe("lan room lifecycle", () => {
  let httpServer: HttpServer | null = null;
  let closeLanServer: (() => void) | null = null;
  const sockets: Socket[] = [];

  afterEach(async () => {
    sockets.splice(0).forEach((socket) => socket.disconnect());
    closeLanServer?.();
    if (httpServer?.listening) await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    closeLanServer = null;
    httpServer = null;
  });

  it("reopens a room when the joining player leaves before guessing", async () => {
    httpServer = createServer();
    closeLanServer = registerLanGameServer(httpServer).close;
    const port = await listen(httpServer);
    const endpoint = `http://127.0.0.1:${port}`;
    const host = io(endpoint, { path: "/api/lan/socket.io", transports: ["websocket"], forceNew: true });
    const firstGuest = io(endpoint, { path: "/api/lan/socket.io", transports: ["websocket"], forceNew: true });
    const replacementGuest = io(endpoint, { path: "/api/lan/socket.io", transports: ["websocket"], forceNew: true });
    sockets.push(host, firstGuest, replacementGuest);
    await Promise.all([once<void>(host, "connect"), once<void>(firstGuest, "connect"), once<void>(replacementGuest, "connect")]);

    const created = once<Assignment>(host, "room:created");
    host.emit("room:create", { boardSize: 9 });
    const room = await created;

    const firstJoined = once<Assignment>(firstGuest, "room:joined");
    firstGuest.emit("room:join", { code: room.room.code });
    await firstJoined;

    const hostWaitingAgain = onceWhere<RoomState>(host, "room:state", (state) => state.phase === "waiting" && !state.players.whiteConnected);
    firstGuest.emit("room:leave");
    const waitingAgain = await hostWaitingAgain;
    expect(waitingAgain.phase).toBe("waiting");
    expect(waitingAgain.players.whiteConnected).toBe(false);

    const replacementJoined = once<Assignment>(replacementGuest, "room:joined");
    replacementGuest.emit("room:join", { code: room.room.code });
    const replacement = await replacementJoined;
    expect(replacement.room.phase).toBe("guessing");
  });
});
