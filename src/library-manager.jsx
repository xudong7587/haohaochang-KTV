import { FavoriteBundles } from "./library/favorite-bundles.jsx";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Disc3,
  EyeOff,
  FileMusic,
  FolderInput,
  FolderClock,
  ListFilter,
  ListPlus,
  TextQuote,
  X,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  List,
  LayoutGrid,
} from "lucide-react";
import { StudioPageHeader } from "./admin/appearance/Studio";
import { Modal } from "./components.jsx";
import { Pagination } from "./workbench-controls.jsx";
import { ResourceRow } from "./library/resource-row.jsx";
import { HiddenSong } from "./library/hidden-song.jsx";
import { compareLibraryEntries, librarySorts } from "./library/sorting.js";
import { matchesResourceFilters, resourceFilters } from "./library/filters.js";
import "./library/controls.css";
import { VideoReview } from "./library/video-review.jsx";
import { SourceImport } from "./library/source-import.jsx";
import { BatchResults } from "./library/batch-results.jsx";
import {
  completeMetadataBatch,
  refreshMetadataBatch,
  organizeBatch,
  standardizeBatch,
} from "./library/batch.js";
export { LyricsSettings } from "./library/lyrics-settings.jsx";
const tiers = [
  ["pending", "待整理曲库", FolderClock, "还没有待整理的歌曲"],
  ["audio", "半标准曲库", FileMusic, "还没有半标准歌曲"],
  ["standard", "标准曲库", Disc3, "还没有标准歌曲"],
  ["hidden", "已隐藏", EyeOff, "没有隐藏的歌曲"],
];
export function LibraryManager({
  request,
  notify,
  onEdit,
  onImportMedia,
  children,
}) {
  const [confirmLyrics, setConfirmLyrics] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [ready, setReady] = useState(false);
  const [songs, setSongs] = useState([]),
    [hiddenSongs, setHiddenSongs] = useState([]),
    [reviews, setReviews] = useState([]);
  const [bundles, setBundles] = useState([]);
  const [batchArtist, setBatchArtist] = useState("");
  const [tab, setTab] = useState("pending"),
    [query, setQuery] = useState(""),
    [busy, setBusy] = useState(false),
    [results, setResults] = useState([]);
  const [page, setPage] = useState(1),
    [sort, setSort] = useState(() => {
      try {
        const value = localStorage.getItem("haohaochang.librarySort");
        return librarySorts.some(([id]) => id === value) ? value : "title";
      } catch {
        return "title";
      }
    }),
    [grouped, setGrouped] = useState(false);
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem("haohaochang.libraryView") === "posters"
        ? "posters"
        : "list";
    } catch {
      return "list";
    }
  });
  const [openGroups, setOpenGroups] = useState({}),
    [collapseKey, setCollapseKey] = useState(0),
    [selected, setSelected] = useState(new Set());
  const [importOpen, setImportOpen] = useState(false);
  // Retain opened editors for draft/conflict recovery, not every page ever rendered.
  const editors = useRef(new Set());
  const collection = useRef(null);
  const [missing, setMissing] = useState([]);
  const [resolution, setResolution] = useState("");
  const allCheckbox = useRef(null);
  async function refresh() {
    const [library, pending, inbox, hidden, groups] = await Promise.all([
      request("/admin/library"),
      request("/admin/reviews"),
      request("/admin/inbox"),
      request("/admin/library?hidden=true"),
      request("/admin/favorite-bundles").catch(() => []),
    ]).catch((error) => {
      setLoadError(error.message);
      throw error;
    });
    setReady(true);
    setLoadError("");
    setBundles(Array.isArray(groups) ? groups : []);
    setSongs(library);
    setReviews([...pending, ...inbox]);
    setHiddenSongs(hidden);
  }
  useEffect(() => {
    refresh().catch((error) => notify(error.message));
    const timer = setInterval(
      () => refresh().catch((error) => notify(error.message)),
      10000,
    );
    return () => clearInterval(timer);
  }, []);
  async function action(fn) {
    setBusy(true);
    try {
      return await fn();
    } catch (error) {
      notify(error.message);
    } finally {
      try {
        await refresh();
      } catch (error) {
        notify(error.message);
      }
      setBusy(false);
    }
  }
  const entries = useMemo(
    () => [
      ...reviews.map((row) => ({
        key: `review:${row.inbox ? "inbox" : "review"}:${row.id || row.file}`,
        row,
        review: true,
        tier: row.intakeStage === "staged" ? "audio" : "pending",
      })),
      ...songs.map((row) => ({ key: `song:${row.id}`, row, tier: row.tier })),
      ...hiddenSongs.map((row) => ({
        key: `hidden:${row.id}`,
        row,
        tier: "hidden",
      })),
    ],
    [reviews, songs, hiddenSongs],
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = ({ row }) =>
      `${row.title || ""} ${row.artist || ""}`.toLowerCase().includes(needle);
    return entries
      .filter(
        (e) =>
          e.tier === tab &&
          matches(e) &&
          matchesResourceFilters(e.row, missing, resolution),
      )
      .sort((a, b) => compareLibraryEntries(a, b, sort, grouped));
  }, [entries, tab, query, missing, resolution, sort, grouped]);
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / 20)),
  );
  const visible = filtered.slice((currentPage - 1) * 20, currentPage * 20);
  const visibleKeys = new Set(visible.map((e) => e.key));
  const rows = editors.current.size
    ? visible.concat(
        entries.filter(
          (entry) =>
            !visibleKeys.has(entry.key) && editors.current.has(entry.key),
        ),
      )
    : visible;
  const chosen = filtered.filter(
    (e) => selected.has(e.key) && e.tier === tab && e.tier !== "hidden",
  );
  const allSelected =
    filtered.length > 0 && filtered.every((e) => selected.has(e.key));
  useEffect(() => {
    if (allCheckbox.current)
      allCheckbox.current.indeterminate =
        !allSelected && filtered.some((e) => selected.has(e.key));
  }, [allSelected, selected, tab, query, songs, reviews, missing, resolution]);
  const missingLyrics = songs.filter((song) => !song.lyrics?.trim()).length;
  const batchEntries = chosen.length ? chosen : filtered;
  const batchSongs = batchEntries.filter((e) => !e.review).map((e) => e.row);
  const batchReviews = batchEntries.filter((e) => e.review).map((e) => e.row);
  const artists = [...new Set(visible.map((e) => e.row.artist || "未知歌手"))];
  const groupOpen = (artist) => openGroups[`${tab}:${artist}`] ?? true;
  function changeTab(id) {
    setTab(id);
    setBatchOpen(false);
    setPage(1);
    setSelected(new Set());
    setCollapseKey((v) => v + 1);
  }
  function expandAll(open) {
    setOpenGroups((v) => ({
      ...v,
      ...Object.fromEntries(artists.map((a) => [`${tab}:${a}`, open])),
    }));
    if (!open) setCollapseKey((v) => v + 1);
  }
  function choose(key) {
    setSelected((v) => {
      const next = new Set(v);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }
  function batch(fn) {
    return action(async () => {
      setResults([]);
      const result = await fn();
      notify(`本批 ${result.length} 首，提交结果可在下方查看`);
    });
  }
  const filterCount = missing.length + Number(!!resolution);
  const filtering = query.trim() || filterCount;
  const currentTier = tiers.find(([id]) => id === tab);
  const hasSelection = chosen.length > 0;
  const showBatch =
    tab !== "hidden" && filtered.length > 0 && (batchOpen || hasSelection);
  function clearFilters() {
    setMissing([]);
    setResolution("");
    setPage(1);
    setSelected(new Set());
  }

  return (
    <section className="library-workspace">
      <div className="library-cover">
        <div className="album-landscape" aria-hidden="true" />
        <div className="album-index">
          <StudioPageHeader
            title="曲库管理"
            actions={
              <>
                <button
                  className="compact-action"
                  aria-label="刷新列表"
                  title="刷新列表"
                  disabled={busy}
                  onClick={() => action(async () => {})}
                >
                  <RefreshCw size={17} />
                </button>
                <button
                  className="btn primary"
                  onClick={() => setImportOpen(!importOpen)}
                  aria-expanded={importOpen}
                >
                  {importOpen ? <X size={17} /> : <ListPlus size={18} />}
                  添加链接
                </button>
              </>
            }
          />
          <div className="sunny-summary">
            <div
              className="sunny-metrics library-tiers"
              role="group"
              aria-label="曲库分类"
              data-compact="true"
            >
              {tiers.map(([id, label, Icon]) => {
                const count =
                  entries.filter((e) => e.tier === id).length +
                  (id === "pending" ? bundles.length : 0);
                return (
                  <button
                    key={id}
                    className="sunny-metric"
                    aria-pressed={tab === id}
                    aria-label={label + " · " + count}
                    onClick={() => changeTab(id)}
                  >
                    <span>
                      <Icon size={15} aria-hidden="true" />
                      {label}
                    </span>
                    <b>{ready ? count : "—"}</b>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {children}
      <div hidden={!importOpen}>
        <SourceImport {...{ request, action, busy, notify }} />
      </div>
      {tab === "pending" && (
        <FavoriteBundles
          bundles={bundles}
          request={request}
          refresh={refresh}
          notify={notify}
        />
      )}
      <div
        className="panel library-collection"
        ref={collection}
        data-empty={
          ready &&
          !entries.length &&
          !bundles.length &&
          !filtering &&
          !loadError
        }
      >
        <div className="list-toolbar">
          <label className="list-search">
            <Search size={16} />
            <input
              type="search"
              aria-label="筛选曲库"
              placeholder="歌名或歌手"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
                setSelected(new Set());
              }}
            />
          </label>
          <button
            className="filters-toggle"
            aria-expanded={filtersOpen}
            aria-label="资源筛选"
            title="资源筛选"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <ListFilter size={17} />
            筛选{filterCount > 0 && <b>{filterCount}</b>}
          </button>
          <div className="library-extras">
            <button
              className="compact-action lyrics-batch"
              aria-label={`补充全部缺失歌词 · ${missingLyrics}`}
              disabled={busy || !missingLyrics}
              title="补充整个未隐藏曲库的缺失歌词，已有歌词保留；播放中或整理中的歌曲会跳过"
              aria-haspopup="dialog"
              onClick={() => setConfirmLyrics(true)}
            >
              <TextQuote size={17} />
              <span>补充全部缺失歌词 · {missingLyrics}</span>
            </button>
          </div>
          {confirmLyrics && (
            <Modal
              className="lyrics-confirm"
              title="补充全部缺失歌词"
              close={() => setConfirmLyrics(false)}
            >
              <p>
                将为未隐藏曲库中缺少歌词的 {missingLyrics}{" "}
                首歌查找歌词，范围包括其他分类和未勾选的歌曲。
              </p>
              <p>已有歌词会保留。播放队列中或正在整理的歌曲会跳过。</p>
              <div className="actions">
                <button onClick={() => setConfirmLyrics(false)}>取消</button>
                <button
                  className="btn primary"
                  disabled={busy || !missingLyrics}
                  onClick={() => {
                    setConfirmLyrics(false);
                    batch(async () => {
                      const response = await request(
                        "/admin/lyrics-batch",
                        { all: true },
                        "POST",
                      );
                      setResults(response.results);
                      return response.results;
                    });
                  }}
                >
                  开始补充
                </button>
              </div>
            </Modal>
          )}
          <div
            className="library-sort-buttons"
            role="group"
            aria-label="歌曲排序"
          >
            {[
              ["title", "歌名"],
              ["artist", "歌手"],
              ["created", "时间"],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-pressed={sort.split("-")[0] === id}
                data-sort={id}
                onClick={() => {
                  const next = sort === id ? `${id}-desc` : id;
                  setSort(next);
                  setPage(1);
                  try {
                    localStorage.setItem("haohaochang.librarySort", next);
                  } catch {}
                }}
              >
                {label}
                {sort.split("-")[0] === id
                  ? sort.endsWith("-desc")
                    ? "↓"
                    : "↑"
                  : ""}
              </button>
            ))}
          </div>
          <div
            className="library-view-switch"
            role="group"
            aria-label="曲库展示方式"
          >
            {[
              ["list", "行列表", List],
              ["posters", "海报墙", LayoutGrid],
            ].map(([id, label, Icon]) => (
              <button
                key={id}
                aria-label={label}
                title={label}
                aria-pressed={view === id}
                onClick={() => {
                  setView(id);
                  try {
                    localStorage.setItem("haohaochang.libraryView", id);
                  } catch {}
                }}
              >
                <Icon size={18} />
              </button>
            ))}
          </div>
        </div>
        <div
          className="library-resource-filters"
          role="group"
          aria-label="资源筛选"
          hidden={!filtersOpen}
        >
          <label className="checkbox">
            <input
              type="checkbox"
              checked={grouped}
              onChange={(e) => setGrouped(e.target.checked)}
            />
            按歌手分组
          </label>
          {resourceFilters.map(([id, label]) => (
            <button
              key={id}
              aria-pressed={missing.includes(id)}
              onClick={() => {
                setMissing((values) =>
                  values.includes(id)
                    ? values.filter((v) => v !== id)
                    : [...values, id],
                );
                setPage(1);
                setSelected(new Set());
              }}
            >
              {label}
            </button>
          ))}
          <label>
            视频分辨率
            <select
              aria-label="视频分辨率筛选"
              value={resolution}
              onChange={(event) => {
                setResolution(event.target.value);
                setPage(1);
                setSelected(new Set());
              }}
            >
              <option value="">全部分辨率</option>
              {[2160, 1440, 1080, 720, 480, 360].map((h) => (
                <option key={h} value={h}>
                  {h}p{h === 2160 ? "及以上" : "档"}
                </option>
              ))}
              <option value="low">低于360p</option>
              <option value="unknown">分辨率待识别</option>
              <option value="none">无视频</option>
            </select>
          </label>
          {(missing.length > 0 || resolution) && (
            <button onClick={clearFilters}>清除资源筛选</button>
          )}
          <small>多项筛选同时满足</small>
        </div>
        {loadError && (
          <p role="alert">
            {loadError}{" "}
            <button disabled={busy} onClick={() => action(async () => {})}>
              重试
            </button>
          </p>
        )}
        {(filtered.length > 0 || !!filtering) && (
          <div className="collection-actions">
            <div className="actions collection-selection">
              {tab !== "hidden" && (
                <label className="checkbox">
                  <input
                    type="checkbox"
                    ref={allCheckbox}
                    aria-label="全选当前筛选歌曲（所有分页）"
                    disabled={busy || !filtered.length}
                    checked={allSelected}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? new Set(filtered.map((item) => item.key))
                          : new Set(),
                      )
                    }
                  />
                  全选（跨页）
                </label>
              )}
              {tab !== "hidden" && (
                <label className="checkbox">
                  <input
                    type="checkbox"
                    aria-label="选择本页歌曲"
                    disabled={busy || !visible.length}
                    checked={
                      visible.length > 0 &&
                      visible.every((e) => selected.has(e.key))
                    }
                    onChange={(e) =>
                      setSelected((v) => {
                        const next = new Set(v);
                        visible.forEach((item) =>
                          e.target.checked
                            ? next.add(item.key)
                            : next.delete(item.key),
                        );
                        return next;
                      })
                    }
                  />
                  本页
                </label>
              )}
              <span
                className={
                  chosen.length
                    ? "result-count selection-active"
                    : "result-count"
                }
              >
                {chosen.length
                  ? `已选 ${chosen.length} 首（可跨页）`
                  : `筛选结果 ${filtered.length} 首`}
              </span>
              {tab !== "hidden" && filtered.length > 0 && !hasSelection && (
                <button
                  aria-expanded={batchOpen}
                  onClick={() => setBatchOpen(!batchOpen)}
                >
                  批量操作
                  {batchOpen ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronRight size={14} />
                  )}
                </button>
              )}
              {chosen.length > 0 && (
                <button onClick={() => setSelected(new Set())}>取消选择</button>
              )}
            </div>
            {grouped && (
              <div className="actions">
                <button
                  disabled={!grouped || !visible.length}
                  onClick={() => expandAll(true)}
                >
                  展开本页
                </button>
                <button onClick={() => expandAll(false)}>全部收起</button>
              </div>
            )}
          </div>
        )}
        {showBatch &&
          ["pending", "audio"].includes(tab) &&
          batchEntries.some(
            (e) => e.row.inbox || e.row.localIntakeAvailable,
          ) && (
            <div className="batch-toolbar">
              <label>
                统一歌手{" "}
                <input
                  aria-label="批量指定歌手"
                  value={batchArtist}
                  maxLength={120}
                  placeholder="例如：周杰伦"
                  onChange={(e) => setBatchArtist(e.target.value)}
                />
              </label>
              <button
                disabled={
                  busy ||
                  !batchArtist.trim() ||
                  !batchEntries.some(
                    (e) => e.row.inbox || e.row.localIntakeAvailable,
                  )
                }
                onClick={() => {
                  const snapshot = [...batchEntries];
                  const singer = batchArtist.trim();
                  if (
                    window.confirm(
                      `将${chosen.length ? "已选" : "当前筛选"}的 ${snapshot.length} 项本地文件统一为歌手“${singer}”，按各自 NFO 歌名整理到半标准曲库？`,
                    )
                  )
                    batch(() =>
                      completeMetadataBatch(
                        snapshot,
                        singer,
                        request,
                        setResults,
                      ),
                    );
                }}
              >
                统一歌手并自动整理
              </button>
              <small>
                范围：{chosen.length ? "已选" : "当前筛选"}{" "}
                {batchEntries.length} 项；各自保留歌名，核对后再入标准曲库。
              </small>
            </div>
          )}
        {showBatch && (
          <div className="batch-toolbar">
            <span>
              操作范围：{chosen.length ? "已选" : "当前筛选"}{" "}
              {batchEntries.length} 首
            </span>
            {["pending", "audio"].includes(tab) && (
              <button
                className="primary"
                disabled={busy || !batchEntries.length}
                onClick={() =>
                  batch(() =>
                    organizeBatch(
                      batchSongs,
                      batchReviews,
                      request,
                      setResults,
                    ),
                  )
                }
              >
                {chosen.length
                  ? "整理所选"
                  : filtering
                    ? "整理筛选结果"
                    : "全部整理"}
              </button>
            )}
            <button
              disabled={busy || !batchSongs.length}
              onClick={() =>
                batch(() =>
                  refreshMetadataBatch(batchSongs, request, setResults),
                )
              }
            >
              重新识别歌名与歌手
            </button>
            <button
              disabled={busy || !batchSongs.length}
              onClick={() =>
                batch(async () => {
                  const result = [];
                  for (let start = 0; start < batchSongs.length; start += 20) {
                    const response = await request(
                      "/admin/lyrics-batch",
                      {
                        items: batchSongs
                          .slice(start, start + 20)
                          .map((row) => ({
                            id: row.id,
                            expectedRevision: row.metadataRevision,
                          })),
                      },
                      "POST",
                    );
                    result.push(...response.results);
                    setResults([...result]);
                  }
                  return result;
                })
              }
            >
              补充{chosen.length ? "所选" : "筛选结果"}缺失歌词
            </button>
            <button
              disabled={busy || !batchSongs.length}
              onClick={() =>
                batch(async () => {
                  const result = [];
                  for (let start = 0; start < batchSongs.length; start += 20) {
                    const rows = batchSongs.slice(start, start + 20);
                    const response = await request(
                      "/admin/poster-batch",
                      {
                        items: rows.map((row) => ({
                          id: row.id,
                          expectedRevision: row.metadataRevision,
                        })),
                      },
                      "POST",
                    );
                    result.push(
                      ...response.results.map((item) => ({
                        ...item,
                        title:
                          rows.find((row) => row.id === item.id)?.title ||
                          "歌曲",
                      })),
                    );
                    setResults([...result]);
                  }
                  return result;
                })
              }
            >
              补充歌曲封面
            </button>
            <button
              disabled={busy || !chosen.length || !batchSongs.length}
              onClick={() =>
                batch(async () => {
                  const result = [];
                  for (const row of [...batchSongs]) {
                    try {
                      await request("/admin/library/" + row.id, {}, "DELETE");
                      result.push({
                        id: row.id,
                        title: row.title,
                        status: "success",
                        message: "已移出曲库，可恢复",
                      });
                    } catch (error) {
                      result.push({
                        id: row.id,
                        title: row.title,
                        status: "failed",
                        message: error.message,
                      });
                    }
                    setResults([...result]);
                  }
                  return result;
                })
              }
            >
              移出所选歌曲
            </button>
            {tab === "standard" && (
              <details className="library-tools">
                <summary>曲库维护</summary>
                <div>
                  <p>
                    每首只保留当前画面，保留音轨和歌词；播放中或已点入队列的歌曲会跳过。
                  </p>
                  <button
                    disabled={busy || !batchSongs.length}
                    onClick={() =>
                      batch(() =>
                        standardizeBatch(batchSongs, request, setResults),
                      )
                    }
                  >
                    老版本多视频合一
                  </button>
                </div>
              </details>
            )}
          </div>
        )}
        <div
          className={`library-rows ${view === "posters" ? "library-posters" : "library-list"}`}
        >
          {rows.map((entry) => {
            const { key, row, review } = entry;
            const artist = row.artist || "未知歌手";
            const onPage = visibleKeys.has(key);
            const first =
              onPage &&
              visible.find((e) => (e.row.artist || "未知歌手") === artist)
                ?.key === key;
            const hidden = !onPage || (grouped && !groupOpen(artist));
            return (
              <React.Fragment key={key}>
                {first && grouped && (
                  <button
                    className="group-heading artist-library"
                    aria-expanded={groupOpen(artist)}
                    onClick={() =>
                      setOpenGroups((v) => ({
                        ...v,
                        [`${tab}:${artist}`]: !groupOpen(artist),
                      }))
                    }
                  >
                    {groupOpen(artist) ? (
                      <ChevronDown size={16} />
                    ) : (
                      <ChevronRight size={16} />
                    )}
                    <strong>{artist}</strong>
                    <span>
                      本页{" "}
                      {
                        visible.filter(
                          (e) => (e.row.artist || "未知歌手") === artist,
                        ).length
                      }{" "}
                      首
                    </span>
                    <small>{groupOpen(artist) ? "收起" : "展开"}</small>
                  </button>
                )}
                {entry.tier === "hidden" ? (
                  <HiddenSong
                    {...{ row, hidden, request, action, busy, notify }}
                  />
                ) : review && row.kind === "find-video" ? (
                  <VideoReview
                    {...{
                      row,
                      request,
                      action,
                      busy,
                      notify,
                      hidden,
                      collapseKey,
                    }}
                    selected={selected.has(key)}
                    onSelect={() => choose(key)}
                  />
                ) : (
                  <ResourceRow
                    onOpen={() => editors.current.add(key)}
                    {...{
                      row,
                      request,
                      action,
                      busy,
                      notify,
                      hidden,
                      collapseKey,
                    }}
                    review={review}
                    selected={selected.has(key)}
                    onSelect={() => choose(key)}
                    onEdit={!review && onEdit ? () => onEdit(row) : undefined}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>
        {!filtered.length && !loadError && (
          <div className="admin-empty" role="status">
            {!ready ? (
              <p>正在读取曲库…</p>
            ) : filtering ? (
              <>
                <Search size={34} />
                <h3>没有符合条件的歌曲</h3>
                <button
                  onClick={() => {
                    setQuery("");
                    clearFilters();
                  }}
                >
                  清除筛选
                </button>
              </>
            ) : (
              <>
                <div className="sleeve" aria-hidden="true">
                  <i />
                </div>
                <h3>{currentTier[3]}</h3>
                <p>
                  {
                    {
                      pending: "添加下载链接，或扫描 NAS 上已有的歌曲。",
                      audio: "补齐本地歌曲资料后，就能在这里核对歌名和歌手。",
                      standard: "画面、原唱和伴奏准备好后，歌曲会出现在这里。",
                      hidden: "移出曲库的歌曲可在这里恢复或彻底删除。",
                    }[tab]
                  }
                </p>
                {tab === "pending" && onImportMedia && (
                  <button onClick={onImportMedia}>
                    <FolderInput size={17} />
                    查看媒体目录
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {filtered.length > 0 && (
          <Pagination
            total={filtered.length}
            page={currentPage}
            onPage={(value) => {
              setPage(value);
              collection.current?.scrollIntoView({ block: "start" });
              setCollapseKey((v) => v + 1);
            }}
          />
        )}
      </div>
      <BatchResults results={results} />
    </section>
  );
}
