import { createServer, Server as HttpServer } from "http";
import { afterEach, describe, expect, it } from "vitest";
import { io, Socket } from "socket.io-client";

import { BLACK, WHITE } from "../lib/go-engine";
import { registerLanGameServer } from "../server/lan-game-server";

type RoomState = {
  code: string;
  game: { board: number[][]; currentPlayer: number; passCount: number; status: string };
  players: { blackConnected: boolean; whiteConnected: boolean };
};

type Assignment = { room: RoomState; stone: number; resumeToken: string };

function once<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve) => socket.once(event, resolve));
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

  it("keeps the server authoritative while two LAN peers create, join and play", async () => {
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
    const hostAssignment = await created;
    expect(hostAssignment.stone).toBe(BLACK);

    const joined = once<Assignment>(guest, "room:joined");
    const hostReady = once<RoomState>(host, "room:state");
    const guestReady = once<RoomState>(guest, "room:state");
    guest.emit("room:join", { code: hostAssignment.room.code });
    const guestAssignment = await joined;
    expect(guestAssignment.stone).toBe(WHITE);
    expect((await hostReady).players.whiteConnected).toBe(true);
    expect((await guestReady).players.whiteConnected).toBe(true);

    const guestAfterMove = once<RoomState>(guest, "room:state");
    host.emit("game:move", { row: 4, col: 4 });
    const moved = await guestAfterMove;
    expect(moved.game.board[4][4]).toBe(BLACK);
    expect(moved.game.currentPlayer).toBe(WHITE);

    const invalidTurn = once<{ message: string }>(host, "room:error");
    host.emit("game:move", { row: 0, col: 0 });
    await expect(invalidTurn).resolves.toEqual({ message: "现在不是你的回合。" });

    const hostAfterGuestPass = once<RoomState>(host, "room:state");
    const guestAfterGuestPass = once<RoomState>(guest, "room:state");
    guest.emit("game:pass");
    expect((await hostAfterGuestPass).game.passCount).toBe(1);
    expect((await guestAfterGuestPass).game.passCount).toBe(1);

    const ended = once<RoomState>(guest, "room:state");
    host.emit("game:pass");
    const finished = await ended;
    expect(finished.game.status).toBe("finished");
    expect(finished.game.passCount).toBe(2);

    const guestAfterDisconnect = once<RoomState>(guest, "room:state");
    host.disconnect();
    expect((await guestAfterDisconnect).players.blackConnected).toBe(false);

    const reconnected = once<void>(host, "connect");
    host.connect();
    await reconnected;
    const resumed = once<Assignment>(host, "room:resumed");
    const guestAfterResume = once<RoomState>(guest, "room:state");
    host.emit("room:resume", { code: hostAssignment.room.code, resumeToken: hostAssignment.resumeToken });
    expect((await resumed).stone).toBe(BLACK);
    expect((await guestAfterResume).players.blackConnected).toBe(true);
  });
});
