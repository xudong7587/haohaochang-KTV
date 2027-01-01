import React, { useLayoutEffect, useRef } from "react";
import { RefreshCw, X } from "lucide-react";
import { TaskList } from "../task-list.jsx";
import { TaskActions } from "../task-actions.jsx";
import { api } from "../api.js";

export function TaskMonitor({ jobs, refresh, close, error }) {
  return (
    <>
      <div className="monitor-heading">
        <h2>后台任务</h2>
        <small>每 5 秒刷新</small>
        <button aria-label="刷新任务" title="刷新任务" onClick={refresh}>
          <RefreshCw size={16} />
        </button>
        {close && (
          <button aria-label="关闭任务" onClick={close}>
            <X size={18} />
          </button>
        )}
      </div>
      {error && (
        <p role="alert">
          任务刷新失败，{error}
          {jobs ? "。下方保留上次读取的状态。" : ""}
        </p>
      )}
      {jobs ? (
        <TaskList
          showAttentionStatus
          jobs={jobs}
          label="后台任务"
          actions={(job) => (
            <TaskActions
              job={job}
              request={(url, body, method) => api(url, body, method, true)}
              refresh={refresh}
            />
          )}
        />
      ) : (
        !error && <p role="status">正在读取任务…</p>
      )}
    </>
  );
}

export function TaskDrawer({ jobs, refresh, close, error }) {
  const drawer = useRef(null);
  useLayoutEffect(() => {
    const prior = document.activeElement;
    const node = drawer.current;
    node.showModal();
    return () => {
      node.close();
      prior?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className="monitor-drawer admin-page"
      ref={drawer}
      aria-label="后台任务"
      onCancel={close}
      onClick={(event) => {
        if (
          event.target === drawer.current &&
          event.clientX < drawer.current.getBoundingClientRect().left
        )
          close();
      }}
    >
      <TaskMonitor error={error} jobs={jobs} refresh={refresh} close={close} />
    </dialog>
  );
}
