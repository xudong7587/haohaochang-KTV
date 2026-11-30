import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createApp } from "../server/app.js";

function microphoneFixture() {
  const sampleRate = 48000;
  const samples = sampleRate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let frame = 0; frame < samples; frame++) {
    wav.writeInt16LE(
      Math.round(9000 * Math.sin((2 * Math.PI * 700 * frame) / sampleRate)),
      44 + frame * 2,
    );
  }
  return wav;
}

const fixture = await mkdtemp(join(tmpdir(), "ktv-mic-browser-"));
const audioFile = join(fixture, "microphone.wav");
await writeFile(audioFile, microphoneFixture());
const service = createApp({
  dataDir: join(fixture, "data"),
  roots: [join(fixture, "media")],
  downloads: join(fixture, "downloads"),
  adminToken: "mic-browser-password",
  worker: false,
  discovery: false,
});
const server = createServer(service.app);
service.attachMicrophone(server);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${audioFile}`,
  ],
});
try {
  const token = service.store.get("roomToken");
  const room = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  await room.addInitScript((roomToken) => {
    localStorage.setItem("roomToken", roomToken);
    const Peer = window.RTCPeerConnection;
    const connect = AudioNode.prototype.connect;
    window.micPeers = [];
    window.RTCPeerConnection = class extends Peer {
      constructor(...args) {
        super(...args);
        window.micPeers.push(this);
      }
    };
    AudioNode.prototype.connect = function (destination, ...args) {
      const connected = connect.call(this, destination, ...args);
      if (
        this instanceof MediaStreamAudioSourceNode &&
        destination instanceof GainNode
      ) {
        window.micAnalyser = this.context.createAnalyser();
        connect.call(destination, window.micAnalyser);
      }
      return connected;
    };
  }, token);
  const display = await room.newPage();
  const mobile = await phone.newPage();
  const errors = [];
  for (const page of [display, mobile])
    page.on("pageerror", (error) => errors.push(error.message));
  await display.goto(origin + "/play");
  await display
    .locator(".scan-card")
    .getByText("手机麦克风（实验性）", { exact: true })
    .waitFor();
  await display
    .getByRole("button", { name: "接收手机麦克风（实验性）", exact: true })
    .click();
  await display.getByRole("button", { name: "关闭手机麦克风接收" }).waitFor();
  await mobile.goto(`${origin}/mobile#${token}`);
  await mobile.setViewportSize({ width: 320, height: 700 });
  const mobileEntry = mobile.getByRole("button", {
    name: "手机麦克风（实验性）",
    exact: true,
  });
  await mobileEntry.waitFor();
  await mobile.getByText("NAS 在线", { exact: true }).waitFor();
  assert.ok(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobileEntry.click();
  await mobile
    .getByRole("heading", { name: "手机麦克风（实验性）", exact: true })
    .waitFor();
  assert.equal(new URL(mobile.url()).hash, "");
  assert.ok(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await mobile.getByRole("button", { name: "开启麦克风" }).click();
  await mobile.getByText("已直连 · 正在传送声音").waitFor();
  await display.waitForFunction(() => {
    if (!window.micAnalyser) return false;
    const samples = new Float32Array(window.micAnalyser.fftSize);
    window.micAnalyser.getFloatTimeDomainData(samples);
    return samples.some((sample) => Math.abs(sample) > 0.02);
  });
  const playback = await display.evaluate(async () => {
    const stats = await window.micPeers.at(-1).getStats();
    const rows = [...stats.values()];
    const transport = rows.find((row) => row.selectedCandidatePairId);
    const pair = stats.get(transport.selectedCandidatePairId);
    const inbound = rows.find(
      (row) => row.type === "inbound-rtp" && row.kind === "audio",
    );
    return {
      candidates: [
        stats.get(pair.localCandidateId).candidateType,
        stats.get(pair.remoteCandidateId).candidateType,
      ],
      protocol: stats.get(pair.localCandidateId).protocol,
      codec: stats.get(inbound.codecId).mimeType,
      packets: inbound.packetsReceived,
      jitterMs:
        (inbound.jitterBufferDelay * 1000) / inbound.jitterBufferEmittedCount,
      renderer: window.micAnalyser.context.state,
    };
  });
  assert.deepEqual(playback.candidates, ["host", "host"]);
  assert.equal(playback.protocol, "udp");
  assert.equal(playback.codec, "audio/opus");
  assert.ok(playback.packets > 0);
  assert.equal(playback.renderer, "running");
  await mobile.getByRole("button", { name: "关闭麦克风", exact: true }).click();
  await mobile.getByText("麦克风已关闭", { exact: true }).waitFor();
  await display.waitForFunction(
    () =>
      ![...document.querySelectorAll("audio")].some((audio) => audio.srcObject),
  );
  await display.getByRole("button", { name: "关闭手机麦克风接收" }).click();
  await mobile.getByRole("button", { name: "开启麦克风" }).click();
  await mobile.getByText(/先打开电视|开启手机麦克风接收/).waitFor();

  const wechat = await browser.newPage({
    userAgent: "Mozilla/5.0 MicroMessenger/8.0.60",
  });
  await wechat.goto(`${origin}/mobile#${token}`);
  await wechat
    .getByRole("button", { name: "手机麦克风（实验性）", exact: true })
    .click();
  await wechat.getByText(/右上角「···」/).waitFor();
  assert.equal(new URL(wechat.url()).hash, `#${token}`);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(playback));
} finally {
  await browser.close();
  await service.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(fixture, { recursive: true, force: true });
}
