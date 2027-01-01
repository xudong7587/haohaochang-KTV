import { TaskList } from "./task-list.jsx";
import { TaskActions } from "./task-actions.jsx";
import React, { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";

function ResourceMeter({ label, percent }) {
  const valid = Number.isFinite(percent);
  return (
    <div>
      <span>{label}</span>
      <strong>{valid ? percent + "%" : "—"}</strong>
      {valid && <meter aria-label={label} min={0} max={100} value={percent} />}
    </div>
  );
}

function PcMonitor({ data, error }) {
  const { worker, discovery, endpoint } = data;
  const unconfigured = data.status === "unconfigured";
  const gpu = worker?.gpu;
  const engines = [
    ["计算", gpu?.utilization],
    ["编码", gpu?.encoder],
    ["解码", gpu?.decoder],
  ].filter(([, value]) => Number.isFinite(value));
  return (
    <section className="panel pc-monitor" aria-label="PC 连接和负载">
      <div className="pc-status">
        <strong data-online={data.connected && !error}>
          {unconfigured ? "尚未连接 PC 整理器" : data.message}
        </strong>
        {worker && (
          <span>
            {worker.device === "cuda" ? "GPU 加速" : "CPU 模式"}
            {" · "}最多同时处理 {worker.concurrency} 首
          </span>
        )}
      </div>
      {worker ? (
        <>
          <div className="pc-meters">
            <ResourceMeter label="CPU" percent={worker.cpu} />
            <ResourceMeter label="内存" percent={worker.memory.percent} />
            <ResourceMeter
              label="GPU"
              percent={gpu?.busiest ?? gpu?.utilization}
            />
          </div>
          <details className="pc-hardware">
            <summary>连接与硬件详情</summary>
            <p>
              {[worker.name, worker.version, endpoint]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p>
              内存 {worker.memory.used_gb} / {worker.memory.total_gb} GB
            </p>
            {worker.gpu_name && <p>{worker.gpu_name}</p>}
            {engines.length > 0 && (
              <p>
                {engines
                  .map(([name, value]) => name + " " + value + "%")
                  .join(" · ")}
              </p>
            )}
          </details>
        </>
      ) : (
        <div className="pc-guidance">
          {endpoint && <p>当前检测地址：{endpoint}</p>}
          {unconfigured && (
            <>
              <p>
                {discovery?.status === "manual"
                  ? "自动发现已关闭"
                  : discovery?.message}
              </p>
              <p>
                在同一局域网的电脑上运行
                start.cmd。首次连接时，核对配对码并在电脑上确认。
              </p>
            </>
          )}
          <a href="#ai">前往人声分离，检查自动发现和配对设置</a>
        </div>
      )}
    </section>
  );
}

export function PcDashboard({ embedded = false }) {
  const [token, setToken] = useState(
      sessionStorage.getItem("adminToken") || "",
    ),
    [password, setPassword] = useState(""),
    [data, setData] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [reload, setReload] = useState(0);
  useEffect(() => {
    if (!embedded) document.title = "好好唱 · PC 整理状态";
  }, []);
  // The admin workspace authenticates with the same-origin HttpOnly cookie.
  // Standalone /pc keeps its own password form and session token.
  const request = useCallback(
    async (path, options = {}) => {
      const response = await fetch("/api" + path, {
        ...options,
        headers: {
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...options.headers,
        },
      });
      if (embedded && response.status === 401 && !options.signal?.aborted) {
        sessionStorage.removeItem("adminToken");
        setExpired(true);
      }
      return response;
    },
    [embedded, token],
  );
  useEffect(() => {
    if (expired || (!embedded && !token)) return;
    let live = true,
      timer;
    const abort = new AbortController();
    async function read() {
      try {
        const r = await request("/admin/pc/status", { signal: abort.signal });
        if (r.status === 401) {
          if (live && !embedded) {
            sessionStorage.removeItem("adminToken");
            setToken("");
            setError("请输入正确的 NAS 管理密码");
          }
          return;
        }
        if (!r.ok) throw new Error("NAS 状态暂时无法读取");
        const next = await r.json();
        if (live) {
          if (!embedded) sessionStorage.setItem("adminToken", token);
          setData(next);
          setError("");
        }
      } catch (e) {
        if (live) {
          setError(e.message);
          // Retain the last useful progress while a poll is temporarily unavailable.
        }
      } finally {
        if (live) {
          setBusy(false);
          timer = setTimeout(read, 5000);
        }
      }
    }
    read();
    return () => {
      live = false;
      abort.abort();
      clearTimeout(timer);
    };
  }, [token, reload, embedded, expired, request]);
  if (expired)
    return (
      <section className="panel pc-monitor">
        <p role="alert">管理登录已失效，请重新登录后查看 PC 状态。</p>
        <button className="primary" onClick={() => location.reload()}>
          重新登录
        </button>
      </section>
    );
  if (!embedded && !token)
    return (
      <main className="pc-login login-card">
        <h1>PC 整理状态</h1>
        <p>使用 NAS 管理密码登录。</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            setToken(password);
          }}
        >
          <label>
            管理密码
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy}>
            查看状态
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        <a href="/admin">返回管理页面</a>
      </main>
    );
  const worker = data?.worker;
  const controls = (
    <>
      <button onClick={() => setReload((v) => v + 1)}>
        {embedded && <RefreshCw size={16} />}刷新状态
      </button>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const response = await request("/admin/pc/logs");
            if (!response.ok)
              throw new Error("日志导出失败，请检查管理登录状态");
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement("a");
            link.href = url;
            link.download = `好好唱诊断-${new Date().toISOString().slice(0, 10)}.json`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch (e) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {embedded && <Download size={16} />}导出诊断日志
      </button>
    </>
  );
  const tasks = (
    <section className={embedded ? "panel pc-tasks" : "settings-card"}>
      <h2>整理任务中心</h2>
      {!embedded && (
        <p>
          NAS 负责完整入库，PC 显示本机执行步骤。PC 同时处理上限：
          {worker?.concurrency || 1} 首。
        </p>
      )}
      <TaskList
        label="整理任务"
        showAttentionStatus={embedded}
        jobs={[
          ...(data?.tasks || []).map((j) => ({
            ...j,
            id: "nas-" + j.id,
            sourceId: j.id,
            origin: "NAS",
          })),
          ...(worker?.jobs || []).map((j) => ({
            ...j,
            id: "pc-" + j.id,
            origin: "PC",
          })),
        ]}
        actions={(job) =>
          job.origin === "NAS" && (
            <TaskActions
              job={{ ...job, id: job.sourceId }}
              refresh={() => setReload((value) => value + 1)}
              request={async (url, body, method) => {
                const response = await request(url, {
                  method,
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(body),
                });
                const result = await response.json();
                if (!response.ok)
                  throw new Error(result.error || "任务操作失败，请重试");
                return result;
              }}
            />
          )
        }
      />
    </section>
  );
  if (embedded)
    return (
      <div className="pc-dashboard pc-embedded">
        <div className="sunny-page-heading">
          <h1>PC 整理状态</h1>
          <div className="sunny-actions">{controls}</div>
        </div>
        {error && (
          <p role="alert">
            {error}
            {data && "，下方保留上次读取的状态。"}
          </p>
        )}
        {data ? (
          <>
            <PcMonitor data={data} error={error} />
            {tasks}
          </>
        ) : (
          !error && <p role="status">正在读取状态…</p>
        )}
      </div>
    );
  return (
    <main className="pc-dashboard">
      <div className="section-heading">
        <div>
          <h1>PC 整理状态</h1>
          <p>下载 → 按需裁剪 → 提取音频 → 去除人声 → 入库</p>
        </div>
        <a href="/admin">返回管理页面</a>
      </div>
      {error && <p role="alert">{error}</p>}
      {tasks}
      {worker && (
        <>
          {" "}
          <div className="stats">
            <div>
              <span>CPU</span>
              <strong>{worker.cpu}%</strong>
            </div>
            <div>
              <span>内存</span>
              <strong>{worker.memory.used_gb} GB</strong>
              <small>共 {worker.memory.total_gb} GB</small>
            </div>
            <div>
              <span>{worker.device === "cuda" ? "GPU 加速" : "CPU 模式"}</span>
              <strong>
                {worker.gpu
                  ? (worker.gpu.busiest ?? worker.gpu.utilization ?? "—") + "%"
                  : "—"}
              </strong>
              <small>{worker.gpu_name}</small>
              {worker.gpu && (
                <small>
                  计算 {worker.gpu.utilization ?? "—"}% · 编码{" "}
                  {worker.gpu.encoder ?? "—"}% · 解码{" "}
                  {worker.gpu.decoder ?? "—"}%
                </small>
              )}
            </div>
          </div>
        </>
      )}{" "}
      <section className="settings-card pc-connection">
        <strong>{data?.message || "正在读取状态…"}</strong>
        {data?.endpoint && <p>当前检测地址：{data.endpoint}</p>}
        <p>
          在电脑上运行 start.cmd 后即可离开；在此页面查看任务，无需打开 PC
          浏览器。
        </p>
        {controls}
      </section>
      <p className="muted">
        分离服务开关和自动发现设置已集中到管理页面的“人声分离”。
      </p>
    </main>
  );
}
