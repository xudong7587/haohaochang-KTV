import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { createApp } from "../server/app.js";

const playerId = "fixture-player";
const micKey = "a".repeat(32);
const origin = "https://ktv.example.test:666";
const offer = {
  type: "offer",
  sdp: "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n",
};
const answer = {
  type: "answer",
  sdp: offer.sdp.replace("sendonly", "recvonly"),
};
const candidate = {
  type: "candidate",
  candidate: "candidate:1 1 udp 2113937151 fixture.local 43210 typ host",
  sdpMid: "0",
  sdpMLineIndex: 0,
};

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "ktv-mic-signal-"));
  const password = "fixture-admin-password";
  const service = createApp({
    dataDir: path.join(dir, "db"),
    roots: [path.join(dir, "media")],
    adminToken: password,
    worker: false,
    discovery: false,
  });
  service.store.set("publicUrl", origin);
  const server = service.attachMicrophone(service.app.listen(0, "127.0.0.1"));
  await once(server, "listening");
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/api`;
  const token = service.store.get("roomToken");
  const sockets = new Set();
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await service.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  async function call(route, body, { auth = token, pageOrigin, host } = {}) {
    const method = body === undefined ? "GET" : "POST";
    const headers = {
      Authorization: "Bearer " + auth,
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(pageOrigin && { Origin: pageOrigin }),
    };
    if (host) {
      // Fetch controls the Host header. Use a direct HTTP request to test the
      // request shape sent by a reverse proxy that preserves the public host.
      return new Promise((resolve, reject) => {
        const proxy = request(
          base + route,
          { method, headers: { ...headers, Host: host } },
          (response) => {
            response.resume();
            response.once("end", () =>
              resolve({ status: response.statusCode }),
            );
            response.once("error", reject);
          },
        );
        proxy.once("error", reject);
        proxy.end(JSON.stringify(body));
      });
    }
    const response = await fetch(base + route, {
      method,
      headers,
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  function socket(ticket, pageOrigin) {
    const connection = new WebSocket(
      `ws://127.0.0.1:${port}/api/mic/live?ticket=${ticket}`,
      { origin: pageOrigin },
    );
    sockets.add(connection);
    connection.once("close", () => sockets.delete(connection));
    connection.on("error", () => {});
    return connection;
  }
  const ticket = (body, options) => call("/mic/ticket", body, options);
  const claim = (body = {}, options) =>
    call(
      "/player/heartbeat",
      { id: playerId, type: "tv", claim: true, micKey, ...body },
      options,
    );
  const receiver = () => ticket({ role: "receiver", playerId, micKey });
  return { call, claim, receiver, socket, ticket, password };
}

const text = (socket) =>
  once(socket, "message").then(([data]) => data.toString());
const closeCode = (socket) => once(socket, "close").then(([code]) => code);
const ready = async (socket) => {
  assert.equal(await text(socket), "ready");
  return socket;
};
const upgradeStatus = (socket) =>
  once(socket, "unexpected-response").then(([, response]) => {
    response.resume();
    socket.terminate();
    return response.statusCode;
  });

test(
  "microphone tickets bind the room, private receiver key, and reverse-proxy origin",
  { timeout: 5000 },
  async (t) => {
    const f = await fixture(t);
    assert.equal(
      (await f.ticket({ role: "sender" }, { auth: "invalid" })).status,
      401,
    );
    assert.equal((await f.ticket({ role: "sender" })).status, 409);
    assert.equal((await f.claim()).status, 200);
    assert.equal((await f.claim({ micKey: "b".repeat(32) })).status, 409);
    assert.equal((await f.ticket({ role: "receiver", playerId })).status, 409);
    const state = await f.call("/state");
    assert.equal(state.data.player.id, playerId);
    assert.equal(JSON.stringify(state).includes(micKey), false);
    assert.equal(
      (
        await f.ticket(
          { role: "receiver", playerId, micKey },
          { pageOrigin: "https://other.test" },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await f.ticket(
          { role: "receiver", playerId, micKey },
          {
            host: "proxy-host.example.test:8443",
            pageOrigin: "https://proxy-host.example.test:8443",
          },
        )
      ).status,
      200,
    );
    const challenge = await f.receiver();
    assert.equal(challenge.status, 200);
    assert.equal(
      await upgradeStatus(f.socket(challenge.data.ticket, origin)),
      403,
    );
    const receiver = await ready(f.socket(challenge.data.ticket));
    assert.equal(await upgradeStatus(f.socket(challenge.data.ticket)), 403);
    const other = await f.call("/rooms", {});
    assert.equal(
      (await f.ticket({ role: "sender" }, { auth: other.data.token })).status,
      409,
    );
    const oldPlayer = await f.claim(
      { id: "legacy-client", micKey: undefined },
      { auth: other.data.token },
    );
    assert.equal(oldPlayer.status, 200);
    assert.equal(
      (await f.claim({ id: "legacy-client" }, { auth: other.data.token }))
        .status,
      200,
    );
    assert.equal(
      (
        await f.ticket(
          { role: "receiver", playerId: "legacy-client", micKey },
          { auth: other.data.token },
        )
      ).status,
      409,
    );

    const browser = { pageOrigin: origin };
    const first = await f.ticket({ role: "sender" }, browser);
    const concurrent = await f.ticket({ role: "sender" }, browser);
    assert.equal(first.status, 200);
    assert.equal(await upgradeStatus(f.socket(first.data.ticket)), 403);
    const sender = await ready(f.socket(first.data.ticket, origin));
    assert.equal(
      await closeCode(f.socket(concurrent.data.ticket, origin)),
      4002,
    );

    const closeReceiver = closeCode(receiver),
      closeSender = closeCode(sender);
    assert.equal((await f.claim({ id: "new-owner" })).status, 200);
    assert.deepEqual(
      await Promise.all([closeReceiver, closeSender]),
      [4001, 4001],
    );
  },
);

test(
  "microphone passes only audio offer, answer and host ICE signaling",
  { timeout: 5000 },
  async (t) => {
    const f = await fixture(t);
    await f.claim();
    const receiver = await ready(f.socket((await f.receiver()).data.ticket));
    const pair = async () => {
      const result = await f.ticket({ role: "sender" });
      assert.equal(result.status, 200);
      return ready(f.socket(result.data.ticket));
    };
    const sender = await pair();
    async function forward(from, to, value) {
      const next = text(to);
      from.send(JSON.stringify(value));
      assert.deepEqual(JSON.parse(await next), value);
    }
    await forward(sender, receiver, offer);
    await forward(receiver, sender, answer);
    await forward(sender, receiver, candidate);
    await forward(receiver, sender, candidate);

    async function reject(peer, data) {
      const idle = text(receiver),
        closed = closeCode(peer);
      peer.send(data);
      assert.equal(await idle, "idle");
      assert.equal(await closed, 1008);
    }
    await reject(sender, Buffer.alloc(1920));
    await reject(
      await pair(),
      JSON.stringify({
        ...candidate,
        candidate: candidate.candidate.replace(
          "typ host",
          "typ relay foo typ host",
        ),
      }),
    );
    await reject(
      await pair(),
      JSON.stringify({
        ...offer,
        sdp:
          offer.sdp +
          "a=" +
          candidate.candidate.replace("typ host", "typ srflx") +
          "\r\n",
      }),
    );
    await reject(
      await pair(),
      JSON.stringify({
        ...offer,
        sdp: offer.sdp + "m=video 9 UDP/TLS/RTP/SAVPF 96\r\n",
      }),
    );

    const activeSender = await pair();
    const closeReceiver = closeCode(receiver),
      closeSender = closeCode(activeSender);
    assert.equal(
      (await f.call("/admin/sessions/revoke", {}, { auth: f.password })).status,
      200,
    );
    await Promise.all([closeReceiver, closeSender]);
    assert.equal((await f.ticket({ role: "sender" })).status, 401);
  },
);
