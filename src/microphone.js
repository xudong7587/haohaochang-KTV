import { api } from "./api.js";

export const AudioContextClass =
  window.AudioContext || window.webkitAudioContext;
export const directConnectionHint =
  "请把手机和播放设备接入同一个 Wi-Fi，或打开一台设备的热点，让另一台加入。两台设备都要能打开歌房。";

export function closeMicrophone(session) {
  if (!session) return;
  session.closed = true;
  clearTimeout(session.timeout);
  session.stream?.getTracks().forEach((track) => track.stop());
  session.releaseOutput?.();
  session.peer?.close();
  session.socket?.close();
  session.context?.close().catch(() => {});
}

export async function openMicSocket(session, identity, onMessage, onClose) {
  const { ticket } = await api(
    "/mic/ticket",
    identity,
    "POST",
    false,
    session.token,
  );
  if (session.closed) return;
  const url = new URL("/api/mic/live", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("ticket", ticket);
  const socket = new WebSocket(url);
  session.socket = socket;
  return new Promise((resolve, reject) => {
    let ready = false;
    const timeout = setTimeout(() => socket.close(), 5000);
    socket.onclose = (event) => {
      clearTimeout(timeout);
      const message = event.reason || "麦克风连接已断开，请检查歌房和网络";
      if (!ready) reject(new Error(message));
      else if (!session.closed) onClose(message);
    };
    socket.onmessage = (event) => {
      if (session.closed) return;
      if (!ready && event.data === "ready") {
        ready = true;
        clearTimeout(timeout);
        resolve(socket);
      } else if (ready) onMessage(event.data);
    };
  });
}

function microphonePeer(socket) {
  // Only exchange host candidates. The NAS carries signaling, never audio.
  const peer = new RTCPeerConnection({ iceServers: [] });
  let announced = false;
  const local = [],
    remote = [];
  const send = (signal) => {
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify(signal));
  };
  peer.onicecandidate = ({ candidate }) => {
    if (!candidate || !/\btyp host\b/.test(candidate.candidate)) return;
    const data = { type: "candidate", ...candidate.toJSON() };
    if (announced) send(data);
    else local.push(data);
  };
  return {
    peer,
    async announce(description) {
      await peer.setLocalDescription(description);
      send(description);
      announced = true;
      local.splice(0).forEach(send);
    },
    async receive(message) {
      if (message.type === "candidate") {
        if (peer.remoteDescription) await peer.addIceCandidate(message);
        else remote.push(message);
      } else {
        await peer.setRemoteDescription(message);
        for (const candidate of remote.splice(0))
          await peer.addIceCandidate(candidate);
      }
    },
  };
}

export async function captureMicrophone(session, onConnected, onClose) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  if (session.closed) {
    stream.getTracks().forEach((track) => track.stop());
    return;
  }
  session.stream = stream;
  const track = stream.getAudioTracks()[0];
  track.addEventListener("ended", () => {
    if (!session.closed) onClose("系统已停止麦克风，请重新开启");
  });
  let transport,
    pending = Promise.resolve();
  const failDirect = () => {
    if (!session.closed) onClose("未能保持麦克风直连。" + directConnectionHint);
  };
  const socket = await openMicSocket(
    session,
    { role: "sender" },
    (data) => {
      pending = pending
        .then(() => {
          if (!session.closed) return transport.receive(JSON.parse(data));
        })
        .catch(failDirect);
    },
    onClose,
  );
  if (session.closed || !socket) return;
  transport = microphonePeer(socket);
  const peer = (session.peer = transport.peer);
  session.timeout = setTimeout(failDirect, 9000);
  peer.onconnectionstatechange = () => {
    if (session.closed) return;
    if (peer.connectionState === "connected") {
      clearTimeout(session.timeout);
      onConnected(peer);
    } else if (["failed", "closed"].includes(peer.connectionState))
      failDirect();
    else if (peer.connectionState === "disconnected") {
      clearTimeout(session.timeout);
      session.timeout = setTimeout(failDirect, 2000);
    }
  };
  peer.addTransceiver(track, { direction: "sendonly", streams: [stream] });
  await transport.announce(await peer.createOffer());
}

export async function startMicrophoneReceiver(
  session,
  playerId,
  micKey,
  onClose,
) {
  const context = (session.context = new AudioContextClass({
    latencyHint: "interactive",
  }));
  await context.resume();
  if (session.closed) return;
  const gain = context.createGain();
  gain.gain.value = 0.55;
  gain.connect(context.destination);
  let transport,
    source,
    output,
    pending = Promise.resolve();
  function releaseOutput() {
    source?.disconnect();
    source = null;
    if (output) {
      output.pause();
      output.srcObject = null;
      output.remove();
      output = null;
    }
  }
  session.releaseOutput = releaseOutput;
  function reset() {
    transport?.peer.close();
    releaseOutput();
    transport = null;
    session.peer = null;
  }
  const socket = await openMicSocket(
    session,
    { role: "receiver", playerId, micKey },
    (data) => {
      pending = pending
        .then(async () => {
          if (session.closed) return;
          if (data === "idle") return reset();
          const message = JSON.parse(data);
          if (message.type === "offer") {
            reset();
            transport = microphonePeer(socket);
            const peer = (session.peer = transport.peer);
            peer.ontrack = ({ track, receiver, streams }) => {
              if (
                session.closed ||
                session.peer !== peer ||
                track.kind !== "audio"
              )
                return;
              if ("jitterBufferTarget" in receiver)
                receiver.jitterBufferTarget = 0;
              const stream = streams[0] || new MediaStream([track]);
              // Chromium may only start playout for this remote track once a media
              // element is playing it. Keep that element muted and mix once in Web Audio.
              output = document.createElement("audio");
              output.hidden = true;
              output.muted = true;
              output.autoplay = true;
              output.srcObject = stream;
              document.body.append(output);
              output.play().catch(() => {});
              source = context.createMediaStreamSource(stream);
              source.connect(gain);
            };
          }
          if (!transport) return;
          await transport.receive(message);
          if (message.type === "offer") {
            const answer = await transport.peer.createAnswer();
            // One audio section. Request 10 ms Opus packets to shorten sender buffering.
            const sdp =
              answer.sdp.replace(/^a=(?:max)?ptime:[^\r\n]*\r?\n/gm, "") +
              "a=ptime:10\r\na=maxptime:10\r\n";
            try {
              await transport.announce({ type: answer.type, sdp });
            } catch {
              await transport.announce(answer);
            }
          }
        })
        .catch(() => reset());
    },
    onClose,
  );
}

export async function microphoneRoundTrip(peer) {
  const stats = await peer.getStats();
  const transport = [...stats.values()].find(
    (row) => row.selectedCandidatePairId,
  );
  const pair = stats.get(transport?.selectedCandidatePairId);
  return Number.isFinite(pair?.currentRoundTripTime)
    ? Math.round(pair.currentRoundTripTime * 1000)
    : null;
}
