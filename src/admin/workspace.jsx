import React, { useEffect, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  Eye,
  EyeOff,
  Globe2,
  ListMusic,
  ListChecks,
  LogOut,
  Mic2,
  Monitor,
  Music2,
  Pause,
  Play,
  QrCode,
  Search,
  Settings2,
  SkipForward,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { configureStudio } from "./appearance/AppearancePicker";
import { TaskDrawer } from "./task-monitor.jsx";
import { completedTask } from "../task-list.jsx";
import {
  StudioShell,
  StudioPageHeader,
  StudioBadge,
} from "./appearance/Studio";
import { api, logout, roomToken } from "../api.js";
import { version } from "../../package.json";
import { statusNames } from "../view-constants.js";
import { Settings } from "../admin-settings.jsx";
import { LibraryManager } from "../library-manager.jsx";
import { ArtistArtwork } from "../artist-artwork.jsx";
import { ArtistLibrary } from "../artist-library.jsx";
import { SongArtwork } from "../song-artwork.jsx";
import { Editor } from "../song-editor.jsx";
import { OnlineSongs } from "../online-songs.jsx";
import { PcDashboard } from "../pc-dashboard.jsx";
import { SeparationSettings } from "../separation-settings.jsx";
import { Modal } from "../components.jsx";
import { FeedbackToast } from "../feedback-toast.jsx";
import "./reset.css";
import "./appearance/appearance.css";
import "./workspace.css";
import "./library.css";
import "./settings.css";
import "./monitor.css";
import "./record.css";

configureStudio({ storagePrefix: "haohaochang.admin" });
document.title = "好好唱 · 管理后台";

const pages = [
  { id: "songs", label: "曲库管理", icon: <Music2 /> },
  { id: "artists", label: "歌星管理", icon: <Users /> },
  { id: "online", label: "在线找歌", icon: <Globe2 /> },
  { id: "queue", label: "已点歌曲", icon: <ListMusic /> },
  { id: "pc", label: "PC 整理器", icon: <Monitor /> },
  { id: "ai", label: "人声分离", icon: <SlidersHorizontal /> },
  { id: "settings", label: "设置与任务", icon: <Settings2 /> },
];
const request = (url, body, method) => api(url, body, method, true);

function Brand() {
  return (
    <a className="admin-brand" href="/admin">
      <img src="/brand-icon.svg" alt="" />
      好好唱
    </a>
  );
}

function Login({ login, password, setPassword, loginBusy, message }) {
  const [visible, setVisible] = useState(false);
  return (
    <main className="admin-login">
      <section className="login-album">
        <div className="album-art" aria-hidden="true" />
        <form onSubmit={login}>
          <Brand />
          <h1>管理后台</h1>
          <label htmlFor="admin-pass">管理密码</label>
          <div className="password-field">
            <input
              id="admin-pass"
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="输入 NAS 管理密码"
              autoFocus
              required
            />
            <button
              type="button"
              aria-label={visible ? "隐藏密码" : "显示密码"}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {message && <p role="alert">{message}</p>}
          <button className="btn primary" disabled={loginBusy}>
            {loginBusy ? "正在连接…" : "进入好好唱"}
            <ArrowUpRight size={17} />
          </button>
          <a href="/play" target="_blank" rel="noopener">
            <Monitor size={16} />
            打开网页歌房
          </a>
        </form>
      </section>
    </main>
  );
}

function Artists({ artists, notify, add, refresh }) {
  const [artist, setArtist] = useState("");
  const [search, setSearch] = useState("");
  const results = artists.filter((item) =>
    item.artist.toLowerCase().includes(search.trim().toLowerCase()),
  );
  if (artist)
    return (
      <ArtistLibrary
        artist={artist}
        request={request}
        token={roomToken}
        back={() => setArtist("")}
        add={add}
        notify={notify}
        refreshProfile={refresh}
      />
    );
  return (
    <>
      <StudioPageHeader
        title="歌星管理"
        actions={
          <label className="list-search">
            <Search size={16} />
            <input
              type="search"
              aria-label="搜索歌星"
              placeholder="搜索歌星"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        }
      />
      <div className="panel admin-artists">
        {results.map((item) => (
          <button
            className="artist-card artist-photo-card"
            key={item.artist}
            data-artist={item.artist}
            onClick={() => {
              setArtist(item.artist);
              window.scrollTo(0, 0);
            }}
          >
            <span className="artist-card-photo">
              <ArtistArtwork profile={item} token={roomToken} />
            </span>
            <span className="artist-card-caption">
              <strong>{item.artist}</strong>
              <small>{item.count} 首歌曲</small>
            </span>
          </button>
        ))}
        {!results.length && (
          <div className="admin-empty">
            <Users size={36} />
            <h3>{search ? "没有匹配的歌星" : "暂无歌星"}</h3>
            {search ? (
              <button onClick={() => setSearch("")}>清除搜索</button>
            ) : (
              <p>歌曲入库后，歌星会自动出现在这里。</p>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function Queue({ state, attempt, onScan }) {
  return (
    <section className="panel admin-queue">
      {state.pending?.map((job) => (
        <p key={job.id}>
          {job.title} · {statusNames[job.status]}，准备完成后自动排入队列
        </p>
      ))}
      {state.queue.map((song, i) => (
        <div className="admin-track" key={song.id}>
          <span className="track-no">
            {i === 0 ? (
              <AudioLines size={18} />
            ) : (
              String(i + 1).padStart(2, "0")
            )}
          </span>
          <span className="track-cover">
            <SongArtwork
              song={{ ...song, id: song.song_id }}
              token={roomToken}
              size={26}
            />
          </span>
          <div>
            <strong>{song.title}</strong>
            <small>
              {song.artist} · {song.name} 点的
            </small>
          </div>
          {i === 0 ? (
            <span>{state.playback.paused ? "已暂停" : "当前歌曲"}</span>
          ) : (
            <>
              <button
                aria-label={`置顶 ${song.title}`}
                onClick={() =>
                  attempt(() => api(`/queue/${song.id}/top`, {}, "POST"))
                }
              >
                <ArrowUp size={18} />
              </button>
              <button
                aria-label={`移除 ${song.title}`}
                onClick={() =>
                  attempt(() => api(`/queue/${song.id}`, undefined, "DELETE"))
                }
              >
                <X size={18} />
              </button>
            </>
          )}
        </div>
      ))}
      {!state.queue.length && (
        <div className="admin-empty">
          <div className="sleeve" aria-hidden="true">
            <i />
          </div>
          <h3>还没有已点歌曲</h3>
          <button onClick={onScan}>
            <QrCode size={17} />
            用手机点歌
          </button>
        </div>
      )}
    </section>
  );
}

function RoomControls({ state, control, openQueue }) {
  const song = state.queue[0];
  if (!song) return null;
  const { paused, vocal } = state.playback;
  return (
    <div className="admin-player panel">
      <AudioLines size={20} />
      <button
        onClick={openQueue}
        aria-label={`查看已点歌曲，共 ${state.queue.length} 首`}
      >
        <strong>{song.title}</strong>
        <span>{song.artist}</span>
        <ListMusic size={17} />
        {state.queue.length}
      </button>
      <button
        className={vocal ? "active-control" : ""}
        aria-label="切换原唱伴奏"
        onClick={() => control("vocal")}
      >
        <Mic2 size={16} />
        {song.mode === "original" ? "原始音频" : vocal ? "原唱" : "伴奏"}
      </button>
      <button
        aria-label={paused ? "播放" : "暂停"}
        onClick={() => control("pause")}
      >
        {paused ? <Play size={18} /> : <Pause size={18} />}
      </button>
      <button aria-label="切歌" onClick={() => control("next")}>
        <SkipForward size={18} />
      </button>
    </div>
  );
}

export default function AdminWorkspace(props) {
  const {
    authenticated,
    message,
    tab,
    setTab,
    connected,
    state,
    join,
    admin,
    artists,
    add,
    control,
    attempt,
    notify,
    refresh,
    refreshTasks,
  } = props;
  const [monitor, setMonitor] = useState(false);
  const pending = admin?.jobs.filter((job) => !completedTask(job)).length || 0;
  // The drawer and the settings page share one live view of the same NAS jobs.
  useEffect(() => {
    if (!authenticated || (!monitor && tab !== "settings")) return;
    refreshTasks();
    const timer = setInterval(refreshTasks, 5000);
    return () => clearInterval(timer);
  }, [authenticated, monitor, tab, refreshTasks]);
  const [qr, setQr] = useState(false);
  const [editing, setEditing] = useState(null);
  const [settingsSection, setSettingsSection] = useState("tasks");
  useEffect(() => {
    function restore() {
      const id = location.hash.slice(1);
      setTab(pages.some((page) => page.id === id) ? id : "songs");
      setSettingsSection("tasks");
    }
    restore();
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, [setTab]);
  function select(id, section = "tasks") {
    if (id === tab) return;
    setSettingsSection(section);
    history.pushState(
      null,
      "",
      location.pathname + location.search + (id === "songs" ? "" : "#" + id),
    );
    setTab(id);
    window.scrollTo(0, 0);
  }
  if (!authenticated) return <Login {...props} />;
  const onScan = () => setQr(true);
  const controls = (
    <RoomControls
      state={state}
      control={control}
      openQueue={() => select("queue")}
    />
  );
  return (
    <div className="hhc-admin">
      <StudioShell
        brand={<Brand />}
        items={pages}
        active={tab}
        onSelect={select}
        tools={
          <>
            <button
              className="open-monitor"
              title="后台任务"
              aria-haspopup="dialog"
              aria-label={`后台任务，${pending} 项未完成`}
              onClick={() => setMonitor(true)}
            >
              <ListChecks size={19} />
              <span className="monitor-label">任务</span>
              <StudioBadge count={pending} />
            </button>
            <a
              className="admin-play"
              aria-label="打开网页歌房"
              title="打开网页歌房"
              href="/play"
              target="_blank"
              rel="noopener"
            >
              <Monitor size={18} />
              <span>网页歌房</span>
            </a>
            <button aria-label="扫码点歌" title="扫码点歌" onClick={onScan}>
              <QrCode size={18} />
            </button>
            <button aria-label="退出" title="退出管理后台" onClick={logout}>
              <LogOut size={18} />
            </button>
          </>
        }
        footer={
          <>
            <span className="admin-status">
              <i className={connected ? "dot" : "dot offline"} />
              {connected ? "NAS 在线" : "正在连接 NAS"}
              {state.room?.code && ` · 歌房 ${state.room.code}`}
            </span>
            <span>好好唱 v{admin?.version || version}</span>
            <a
              href="https://github.com/xudong7587/haohaochang-KTV"
              target="_blank"
              rel="noreferrer"
            >
              GitHub ↗
            </a>
          </>
        }
      >
        {admin?.readOnlyMedia && (
          <p className="preview-mode-banner">
            本地预览 · NAS 媒体只读，任务仅展示快照
          </p>
        )}
        {tab !== "songs" && controls}
        <div className="admin-page" data-page={tab}>
          {!["songs", "artists", "pc"].includes(tab) && (
            <StudioPageHeader
              title={pages.find((page) => page.id === tab).label}
              actions={
                tab === "settings" && admin ? (
                  <span className="catalogue-stats">
                    收录 {admin.songs} 首 · 可点播 {admin.ready} 首
                  </span>
                ) : null
              }
            />
          )}
          {tab === "songs" && (
            <LibraryManager
              request={request}
              notify={notify}
              onEdit={setEditing}
              onImportMedia={() => select("settings", "media")}
            >
              {controls}
            </LibraryManager>
          )}
          {tab === "artists" && (
            <Artists {...{ artists, add, notify, refresh }} />
          )}
          {tab === "online" && (
            <div className="panel admin-search">
              <OnlineSongs
                name={props.name}
                initialTitle=""
                notify={notify}
                canLogin
                mobile={false}
              />
            </div>
          )}
          {tab === "queue" && <Queue {...{ state, attempt, onScan }} />}
          {tab === "pc" && <PcDashboard embedded />}
          {tab === "ai" && <SeparationSettings />}
          {tab === "settings" &&
            (admin ? (
              <Settings
                admin={admin}
                attempt={attempt}
                refresh={refreshTasks}
                taskError={props.adminError}
                initialSection={settingsSection}
              />
            ) : (
              <button onClick={refreshTasks}>重新读取设置</button>
            ))}
        </div>
        {monitor && (
          <TaskDrawer
            error={props.adminError}
            jobs={admin?.jobs}
            refresh={refreshTasks}
            close={() => setMonitor(false)}
          />
        )}
        {qr && (
          <Modal title="手机扫码，一起点歌" close={() => setQr(false)}>
            {join ? (
              <div className="join-modal">
                <img src={join.qr} alt="手机扫码点歌" />
                <p>扫码即可加入歌房，点歌、切歌或切换原唱和伴奏。</p>
                <p className="fine">二维码连接 NAS，请只分享给一起唱歌的人。</p>
              </div>
            ) : (
              <p>二维码暂时不可用，请检查 NAS 连接。</p>
            )}
          </Modal>
        )}
        {editing && (
          <Editor
            song={editing}
            close={() => setEditing(null)}
            attempt={attempt}
            refresh={refresh}
          />
        )}
        <FeedbackToast message={message} />
      </StudioShell>
    </div>
  );
}
