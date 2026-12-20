import React, { useEffect, useState } from "react";
import { api, acceptLogin, selectRoom } from "./api.js";
import {
  Mic2,
  Smartphone,
  Check,
  RefreshCw,
  Monitor,
  ArrowRight,
} from "lucide-react";
import { TvQr } from "./playback/tv-appearance.jsx";
import "./tv-welcome.css";

async function pairingRequest(path, body, token) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    return await api(
      "/tv-pairing" + path,
      body,
      "POST",
      false,
      token,
      controller.signal,
    );
  } finally {
    clearTimeout(timer);
  }
}

async function acknowledge(id, result) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await pairingRequest(
        `/${id}/connected`,
        { receipt: result.receipt },
        result.token,
      );
      return;
    } catch (error) {
      if (error.status < 500) return;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

export function TvLoginQr({ onLogin, children, style }) {
  const handheld =
    location.pathname === "/play" &&
    window.matchMedia(
      "(max-width: 700px), (max-width: 950px) and (max-height: 500px)",
    ).matches;
  const [pair, setPair] = useState(null),
    [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let stopped = false,
      timer;
    setPair(null);
    setHint("");
    setError("");
    async function start() {
      try {
        const value = await pairingRequest("", {
          origin: location.origin,
          receipts: true,
        });
        if (stopped) return;
        setPair(value);
        async function poll() {
          try {
            const result = await pairingRequest(`/${value.id}/check`, {
              pollKey: value.pollKey,
            });
            if (stopped) return;
            if (result.status === "approved" && result.token) {
              if (result.independent) selectRoom({ token: result.token });
              else acceptLogin(result.token);
              onLogin();
              if (result.receipt) void acknowledge(value.id, result);
              return;
            }
            setHint(result.scanned ? "已扫码，请在手机上确认登录" : "");
            timer = setTimeout(poll, 1000);
          } catch (e) {
            if (stopped) return;
            if (e.status === 410 || e.status === 403) {
              setGeneration((n) => n + 1);
              return;
            }
            setHint("连接中断，正在自动重试…");
            timer = setTimeout(poll, 2000);
          }
        }
        timer = setTimeout(poll, 1000);
      } catch (e) {
        if (!stopped) setError(e.message);
      }
    }
    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [generation]);
  return (
    <main className="tv-welcome login" style={style}>
      <header className="tv-welcome-brand">
        <Mic2 size={24} />
        <strong>好好唱</strong>
        <span>HOME KARAOKE</span>
      </header>
      <div className="tv-welcome-body">
        <section className="tv-welcome-copy">
          <div className="tv-server-state">
            <Check size={16} /> 已连接家庭歌房
          </div>
          <h1>
            {handheld ? (
              <>
                你的音乐，
                <br />
                随身开唱。
              </>
            ) : (
              <>
                今晚，
                <br />
                你是主唱。
              </>
            )}
          </h1>
          <p className="tv-welcome-description">
            {handheld ? (
              <>
                在这台手机上，点歌也能直接唱。
                <br />
                输入歌房密码，开启你的音乐现场。
              </>
            ) : (
              <>
                手机扫码，核对六位连接码。
                <br />
                在手机上确认，电视自动进入歌房。
              </>
            )}
          </p>
          {/HaohaochangTV/.test(navigator.userAgent) && (
            <a className="tv-change-server" href="haohaochang://connection">
              更换服务器 <ArrowRight size={16} />
            </a>
          )}
        </section>
        <section
          className={`tv-pair-card tv-login-qr ${handheld ? "handheld-login" : ""}`}
          aria-label="电视扫码登录"
        >
          <div className="tv-pair-card-title">
            <Smartphone size={22} />
            <h2>{handheld ? "也可用另一台手机扫码" : "扫码登录电视"}</h2>
          </div>
          <div className="tv-qr-frame">
            {pair ? (
              <TvQr
                src={pair.qr}
                width="280"
                height="280"
                alt="扫码登录电视并点歌"
              />
            ) : (
              <div className="tv-qr-status" role="status">
                <Monitor size={40} />
                <p>{error || "正在生成二维码…"}</p>
              </div>
            )}
          </div>
          <div className="tv-pair-code">
            <span>连接码</span>
            <strong>{pair?.code || "······"}</strong>
          </div>
          <p className="tv-pair-hint" role="status">
            {hint || "请确认手机与电视显示的数字相同"}
          </p>
          <button
            type="button"
            className="tv-refresh-qr"
            onClick={() => setGeneration((n) => n + 1)}
          >
            <RefreshCw size={16} />
            刷新二维码
          </button>
          {children && (
            <details className="tv-password-fallback" open={handheld}>
              <summary>
                {handheld ? "在本机登录并播放" : "改用密码登录"}
              </summary>
              {children}
            </details>
          )}
        </section>
      </div>
      <footer className="tv-welcome-footer">
        <span>{location.host}</span>
        <span>手机和电视请连接同一个家庭网络</span>
      </footer>
    </main>
  );
}

export function PhonePairing({ pair, done, onAuthRequired }) {
  const [id, approvalKey] = pair.split(".");
  const [code, setCode] = useState("");
  const [phase, setPhase] = useState("loading");
  const [error, setError] = useState("");
  const [action, setAction] = useState("info");
  useEffect(() => {
    let live = true,
      timer;
    const deadline = Date.now() + 20000;
    async function request(action) {
      try {
        const result = await pairingRequest(`/${id}/${action}`, {
          approvalKey,
        });
        if (!live) return;
        if (result.code) setCode(result.code);
        if (["connected", "delivered"].includes(result.status)) {
          setPhase(result.status);
          timer = setTimeout(() => done(), 1200);
          return;
        }
        if (action === "info" && result.status !== "approved") {
          setPhase("ready");
          return;
        }
        setPhase("waiting");
        if (Date.now() < deadline) {
          timer = setTimeout(() => request("info"), 700);
          return;
        }
        setError("还没收到电视回执，请查看电视或重新扫码。");
      } catch (e) {
        if (!live) return;
        if (e.status === 401) return onAuthRequired();
        if ((!e.status || e.status >= 500) && Date.now() < deadline) {
          timer = setTimeout(() => request(action), 1200);
          return;
        }
        setError(e.status ? e.message : "连接超时，请检查网络后重试。");
      }
      setPhase("error");
      setAction("");
    }
    if (action) request(action);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [pair, action]);

  const complete = phase === "connected" || phase === "delivered";
  return (
    <div className="login">
      <div className="login-card phone-pair">
        <Monitor size={36} />
        <h1 role="status">
          {phase === "connected"
            ? "电视已登录"
            : phase === "delivered"
              ? "电视已领取凭据"
              : phase === "waiting"
                ? "等待电视回应"
                : "连接这台电视"}
        </h1>
        {complete ? (
          <p>即将进入手机点歌页…</p>
        ) : (
          <>
            <p>
              请核对电视上的连接码<strong>{code || "…"}</strong>
            </p>
            {error ? (
              <p className="error" role="alert">
                {error}
              </p>
            ) : (
              <p className="muted">确认后，电视和手机将进入同一歌房。</p>
            )}
            {error ? (
              <button
                className="primary"
                onClick={() => {
                  setError("");
                  setPhase("loading");
                  setAction("info");
                }}
              >
                重新检查连接
              </button>
            ) : (
              <button
                className="primary"
                disabled={phase !== "ready"}
                onClick={() => {
                  setPhase("waiting");
                  setAction("approve");
                }}
              >
                {phase === "waiting" ? "正在连接…" : "确认登录电视并点歌"}
              </button>
            )}
            <button onClick={() => done()}>
              {phase === "waiting" || error ? "先去点歌" : "取消，直接点歌"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
