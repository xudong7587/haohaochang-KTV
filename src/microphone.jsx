import React, { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { inWeChat } from "./api.js";
import { Modal } from "./components.jsx";
import {
  AudioContextClass,
  captureMicrophone,
  closeMicrophone,
  microphoneRoundTrip,
  startMicrophoneReceiver,
} from "./microphone.js";
import "./microphone.css";

export const mobileMicrophoneLabel = "手机麦克风（实验性）";
const receiveMicrophoneLabel = `接收${mobileMicrophoneLabel}`;

export function MobileMicrophone({ token }) {
  const session = useRef(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [roundTrip, setRoundTrip] = useState(null);
  const [copyLink, setCopyLink] = useState(false);
  const [copied, setCopied] = useState(false);
  const roomLink = `${location.origin}${location.pathname}${location.search}#${token}`;
  const supported =
    window.isSecureContext &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof RTCPeerConnection !== "undefined";

  function stop(message = "") {
    clearInterval(session.current?.stats);
    closeMicrophone(session.current);
    session.current = null;
    setStatus("");
    setRoundTrip(null);
    setError(message);
  }

  useEffect(() => {
    const hidden = () => {
      if (document.hidden && session.current)
        stop("页面已离开前台，麦克风已关闭");
    };
    const leave = () => stop();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leave);
      clearInterval(session.current?.stats);
      closeMicrophone(session.current);
      session.current = null;
    };
  }, [token]);

  async function start() {
    if (session.current || !supported) return;
    const current = { token };
    session.current = current;
    setError("");
    setStatus("connecting");
    try {
      await captureMicrophone(
        current,
        (peer) => {
          if (session.current !== current) return;
          setStatus("active");
          clearInterval(current.stats);
          const update = async () => {
            try {
              const time = await microphoneRoundTrip(peer);
              if (session.current === current) setRoundTrip(time);
            } catch {}
          };
          void update();
          current.stats = setInterval(update, 2000);
        },
        (message) => {
          if (session.current === current) stop(message);
        },
      );
    } catch (err) {
      if (session.current === current)
        stop(
          err.name === "NotAllowedError"
            ? "麦克风权限未开启，请在浏览器中允许使用麦克风"
            : err.name === "NotFoundError"
              ? "浏览器没有找到可用麦克风"
              : err.message,
        );
    }
  }

  async function copyRoomLink() {
    try {
      await navigator.clipboard.writeText(roomLink);
      setCopied(true);
    } catch {
      setCopyLink(true);
    }
  }

  const active = status === "active";
  return (
    <>
      <button
        className="mobile-microphone"
        aria-pressed={active}
        onClick={() => setOpen(true)}
      >
        <Mic size={17} />
        {active ? "麦克风已开" : mobileMicrophoneLabel}
      </button>
      {open && (
        <Modal title={mobileMicrophoneLabel} close={() => setOpen(false)}>
          <div className="microphone-panel">
            {inWeChat && (
              <div className="microphone-wechat">
                <p>
                  在微信扫码后，如需把手机当麦克风，请点右上角「···」，选择「在浏览器打开」，再允许使用麦克风。
                </p>
                <button onClick={copyRoomLink}>
                  {copied ? "已复制歌房链接" : "复制歌房链接"}
                </button>
                {copyLink && (
                  <input
                    value={roomLink}
                    readOnly
                    aria-label="歌房链接"
                    onFocus={(event) => event.target.select()}
                  />
                )}
              </div>
            )}
            {supported ? (
              <>
                <p>
                  手机与播放设备需要在同一个
                  Wi-Fi。也可以开启一台设备的热点，让另一台加入，两台设备都要能打开歌房。演唱时请保持此页面在前台。
                </p>
                <p>
                  在网页歌房使用时，先在播放画面选择「{receiveMicrophoneLabel}」。
                </p>
                <button
                  className="primary"
                  onClick={status ? () => stop() : start}
                >
                  {status ? <MicOff size={18} /> : <Mic size={18} />}
                  {status ? "关闭麦克风" : "开启麦克风"}
                </button>
                <output aria-live="polite">
                  {error ||
                    (active
                      ? "已直连 · 正在传送声音"
                      : status
                        ? "正在建立同网络直连…"
                        : "麦克风已关闭")}
                </output>
                {active && roundTrip !== null && (
                  <small>网络往返 {roundTrip} ms，出声延迟另计。</small>
                )}
              </>
            ) : (
              <p>
                {window.isSecureContext
                  ? "请用新版 Safari、Chrome 或系统默认浏览器打开歌房。"
                  : "手机麦克风需要受信任的 HTTPS 歌房地址，请用 HTTPS 地址扫码打开。"}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

export function MicrophoneReceiver({ lease, token, playerId, micKey, notify }) {
  const session = useRef(null);
  const [status, setStatus] = useState("");

  function stop() {
    closeMicrophone(session.current);
    session.current = null;
    setStatus("");
  }

  useEffect(() => {
    setStatus("");
    const leave = () => stop();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      closeMicrophone(session.current);
      session.current = null;
    };
  }, [lease, token, playerId, micKey]);

  async function enable() {
    if (session.current) return stop();
    const current = { token };
    session.current = current;
    setStatus("connecting");
    try {
      await startMicrophoneReceiver(current, playerId, micKey, (message) => {
        if (session.current !== current) return;
        stop();
        notify(message);
      });
      if (session.current === current) setStatus("active");
    } catch (error) {
      if (session.current !== current) return;
      stop();
      notify(error.message);
    }
  }

  if (
    !lease ||
    !micKey ||
    !AudioContextClass ||
    typeof RTCPeerConnection === "undefined"
  )
    return null;
  return (
    <button
      className="microphone-receiver"
      aria-pressed={status === "active"}
      onClick={enable}
    >
      {status === "active" ? <MicOff size={17} /> : <Mic size={17} />}
      {status === "active"
        ? "关闭手机麦克风接收"
        : status
          ? "取消连接"
          : receiveMicrophoneLabel}
    </button>
  );
}
