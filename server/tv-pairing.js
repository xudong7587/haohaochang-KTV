import { LEGACY_ROOM } from "./room-registry.js";
import { randomBytes, randomInt } from "node:crypto";
import QRCode from "qrcode";
import { equal, fail } from "./http-utils.js";

// The phone's approval capability cannot collect the TV's room token.
export function tvPairingApi({
  app,
  member,
  rooms,
  get,
  allowedOrigin,
  now = Date.now,
}) {
  const sessions = new Map();
  const secret = () => randomBytes(24).toString("hex");
  function session(id) {
    const item = sessions.get(id);
    if (!item || item.expires <= now()) {
      sessions.delete(id);
      throw fail(410, "二维码已过期，请在电视上刷新");
    }
    return item;
  }
  app.post("/api/tv-pairing", async (req, res) => {
    for (const [id, item] of sessions)
      if (item.expires <= now()) sessions.delete(id);
    if (sessions.size >= 40) throw fail(429, "连接请求较多，请稍后再试");
    const origin =
      get("publicUrl", "").replace(/\/$/, "") ||
      (allowedOrigin(req, req.body.origin)
        ? req.body.origin
        : `${req.protocol}://${req.get("host")}`);
    const id = secret(),
      pollKey = secret(),
      approvalKey = secret();
    const item = {
      pollKey,
      receipts: req.body.receipts === true,
      approvalKey,
      code: String(randomInt(100000, 1000000)),
      expires: now() + 180000,
    };
    sessions.set(id, item);
    const url = `${origin}/mobile#pair=${id}.${approvalKey}`;
    res.set("Cache-Control", "no-store").json({
      id,
      pollKey,
      code: item.code,
      expiresIn: 180,
      qr: await QRCode.toDataURL(url, { width: 280, margin: 2 }),
    });
  });
  app.post("/api/tv-pairing/:id/check", (req, res) => {
    const item = session(req.params.id);
    if (!equal(req.body.pollKey, item.pollKey)) throw fail(403, "连接凭据无效");
    res.set("Cache-Control", "no-store");
    if (!item.approved)
      return res.json({ status: "waiting", scanned: !!item.scanned });
    if (item.status === "connected" || item.status === "delivered")
      throw fail(410, "这台电视已领取登录凭据");
    if (!item.receipts) {
      // Old TVs collect once and cannot confirm that they saved the token.
      item.status = "delivered";
      item.expires = now() + 20000;
      return res.json({ status: "approved", token: item.token });
    }
    // Retry a lost response with the same private poll key until acknowledged.
    item.receipt ||= secret();
    res.json({
      status: "approved",
      token: item.token,
      independent: item.roomId !== LEGACY_ROOM,
      receipt: item.receipt,
    });
  });
  app.post("/api/tv-pairing/:id/connected", member, (req, res) => {
    const item = session(req.params.id);
    if (
      !item.receipt ||
      !equal(req.body.receipt, item.receipt) ||
      item.roomId !== req.roomId
    )
      throw fail(403, "电视回执无效");
    item.status = "connected";
    item.expires = now() + 20000;
    res.json({ ok: true });
  });
  function phoneSession(req) {
    const item = session(req.params.id);
    if (
      !equal(req.body.approvalKey, item.approvalKey) ||
      (item.approved && item.roomId !== req.roomId)
    )
      throw fail(403, "二维码无效，请重新扫码");
    return item;
  }
  app.post("/api/tv-pairing/:id/info", member, (req, res) => {
    const item = phoneSession(req);
    item.scanned = true;
    res.set("Cache-Control", "no-store").json({
      code: item.code,
      status: item.status || "scanned",
    });
  });
  app.post("/api/tv-pairing/:id/approve", member, (req, res) => {
    const item = phoneSession(req);
    if (!item.approved) {
      item.approved = true;
      item.roomId = req.roomId;
      item.token = rooms ? rooms.byId(req.roomId).token : get("roomToken");
      item.status = "approved";
      item.expires = now() + 30000;
    }
    res.json({ ok: true, status: item.status });
  });
  return () => sessions.clear();
}
