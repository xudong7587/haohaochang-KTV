import { randomBytes } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { fail } from "./http-utils.js";

const socketPath = "/api/mic/live";
const ticketLifetime = 20000;
const maxRooms = 40;
const maxSignalBytes = 16000;

function hostCandidate(candidate) {
  if (
    typeof candidate !== "string" ||
    candidate.length > 2048 ||
    !candidate.startsWith("candidate:") ||
    /[\r\n]/.test(candidate)
  )
    return false;
  const fields = candidate.trimEnd().split(/\s+/);
  return fields[6] === "typ" && fields[7] === "host";
}

function readSignal(frame, role) {
  try {
    const message = JSON.parse(frame);
    const { type, sdp, candidate, sdpMid, sdpMLineIndex } = message;
    if (type === (role === "sender" ? "offer" : "answer")) {
      if (typeof sdp !== "string" || !sdp.startsWith("v=0")) return null;
      const lines = sdp.split(/\r\n|[\r\n]/).map((line) => line.trim());
      const media = lines.filter((line) => line.startsWith("m="));
      const direction = lines.filter((line) =>
        /^a=(sendrecv|sendonly|recvonly|inactive)$/.test(line),
      );
      if (
        media.length !== 1 ||
        !media[0].startsWith("m=audio ") ||
        direction.length !== 1 ||
        direction[0] !== (role === "sender" ? "a=sendonly" : "a=recvonly") ||
        lines.some(
          (line) =>
            line.startsWith("a=remote-candidates:") ||
            (line.startsWith("a=candidate:") && !hostCandidate(line.slice(2))),
        )
      )
        return null;
      return { type, sdp };
    }
    if (
      type === "candidate" &&
      hostCandidate(candidate) &&
      (sdpMid === null ||
        (typeof sdpMid === "string" && sdpMid.length <= 64)) &&
      sdpMLineIndex === 0
    ) {
      const { usernameFragment } = message;
      return {
        type,
        candidate,
        sdpMid,
        sdpMLineIndex,
        ...(typeof usernameFragment === "string" &&
          usernameFragment.length <= 128 && { usernameFragment }),
      };
    }
  } catch {}
  return null;
}

const isOpen = (socket) => socket?.readyState === WebSocket.OPEN;

export function microphoneApi({
  app,
  member,
  allowedOrigin,
  player,
  ownsMicrophone,
}) {
  const tickets = new Map();
  const links = new Map();
  const servers = new WeakSet();
  const relay = new WebSocketServer({
    noServer: true,
    maxPayload: maxSignalBytes,
    perMessageDeflate: false,
  });
  function authorized(endpoint) {
    const owner = player(endpoint.roomId);
    return (
      !!owner &&
      owner.id === endpoint.playerId &&
      owner.revision === endpoint.revision
    );
  }
  function sweepTickets(now) {
    for (const [key, ticket] of tickets)
      if (ticket.expires <= now) tickets.delete(key);
  }

  app.post("/api/mic/ticket", member, (req, res) => {
    const origin = req.get("origin");
    if (origin && !allowedOrigin(req, origin))
      throw fail(403, "请在当前歌房页面打开手机麦克风");
    const { role, playerId, micKey } = req.body || {};
    const { roomId } = req;
    const link = links.get(roomId);
    const owner = player(roomId);
    if (role === "receiver") {
      if (!owner || !ownsMicrophone(roomId, playerId, micKey))
        throw fail(409, "此设备尚未取得当前歌房的麦克风接收权");
    } else if (role === "sender") {
      if (!isOpen(link?.receiver) || !authorized(link.receiver))
        throw fail(409, "请先打开电视歌房，或在网页歌房开启手机麦克风接收");
      if (link.sender) throw fail(409, "歌房里已有一部手机正在使用麦克风");
    } else throw fail(400, "未知麦克风角色");
    const now = Date.now();
    sweepTickets(now);
    if (tickets.size >= maxRooms * 4)
      throw fail(429, "麦克风连接较多，请稍后再试");
    const ticket = randomBytes(24).toString("hex");
    tickets.set(ticket, {
      roomId,
      role,
      playerId: owner.id,
      revision: owner.revision,
      origin,
      expires: now + ticketLifetime,
    });
    res.set("Cache-Control", "no-store").json({ ticket });
  });

  function disconnect(link, socket) {
    if (link.receiver === socket) {
      link.receiver = null;
      links.delete(socket.roomId);
      const sender = link.sender;
      link.sender = null;
      sender?.close(4001, "播放端已断开");
    } else if (link.sender === socket) {
      link.sender = null;
      if (isOpen(link.receiver)) link.receiver.send("idle");
    }
  }

  function connect(ws, ticket) {
    const { roomId, role, playerId, revision } = ticket;
    const link = links.get(roomId) || {};
    if (!authorized(ticket)) return ws.close(4001, "歌房播放设备已更换");
    if (role === "sender") {
      if (!isOpen(link.receiver) || !authorized(link.receiver))
        return ws.close(4001, "播放端已断开");
      if (link.sender) return ws.close(4002, "歌房已有手机麦克风");
      link.signals = { sender: 0, receiver: 0 };
    } else {
      if (!links.has(roomId) && links.size >= maxRooms)
        return ws.close(4002, "麦克风连接数已达上限");
      if (link.receiver) {
        const previous = link.receiver;
        disconnect(link, previous);
        previous.close(4001, "播放端已重新连接");
      }
    }
    Object.assign(ws, { roomId, playerId, revision, alive: true });
    link[role] = ws;
    links.set(roomId, link);
    ws.on("pong", () => {
      ws.alive = true;
    });
    ws.on("close", () => disconnect(link, ws));
    ws.on("message", (frame, binary) => {
      if (link[role] !== ws) return;
      if (!authorized(ws)) return ws.close(4001, "播放端已断开");
      const signal = !binary && readSignal(frame, role);
      if (!signal) return ws.close(1008, "无效麦克风信令");
      const peer = role === "sender" ? link.receiver : link.sender;
      if (!isOpen(peer)) return;
      if (++link.signals[role] > 80) return ws.close(1008, "麦克风信令过多");
      if (peer.bufferedAmount < maxSignalBytes * 3)
        peer.send(JSON.stringify(signal));
    });
    ws.send("ready");
  }

  function attach(server) {
    if (servers.has(server)) return server;
    servers.add(server);
    const upgrade = (req, socket, head) => {
      let url;
      try {
        url = new URL(req.url, "http://localhost");
      } catch {
        socket.destroy();
        return;
      }
      if (url.pathname !== socketPath) return socket.destroy();
      const key = url.searchParams.get("ticket");
      const ticket = tickets.get(key);
      if (
        !ticket ||
        ticket.expires <= Date.now() ||
        ticket.origin !== req.headers.origin ||
        !authorized(ticket)
      ) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      tickets.delete(key);
      relay.handleUpgrade(req, socket, head, (ws) => {
        ws.on("error", () => ws.terminate());
        connect(ws, ticket);
      });
    };
    server.on("upgrade", upgrade);
    server.once("close", () => server.off("upgrade", upgrade));
    return server;
  }

  function revalidateRoom(roomId) {
    const link = links.get(roomId);
    const receiver = link?.receiver;
    if (receiver && !authorized(receiver)) {
      disconnect(link, receiver);
      receiver.close(4001, "歌房播放设备已更换");
    }
  }

  const heartbeat = setInterval(() => {
    sweepTickets(Date.now());
    for (const roomId of links.keys()) revalidateRoom(roomId);
    for (const ws of relay.clients) {
      if (!isOpen(ws)) continue;
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 5000);
  heartbeat.unref();

  function reset() {
    tickets.clear();
    for (const link of links.values()) {
      link.sender = null;
      link.receiver = null;
    }
    links.clear();
    for (const socket of relay.clients) socket.terminate();
  }
  return {
    attach,
    revalidateRoom,
    reset,
    close() {
      clearInterval(heartbeat);
      reset();
      relay.close();
    },
  };
}
