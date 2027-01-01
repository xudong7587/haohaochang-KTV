import {
  useEffect, useLayoutEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode,
} from "react";
import { ChevronLeft as CaretLeft, LayoutGrid as SquaresFour, Palette, SlidersHorizontal, X } from "lucide-react";
import { accents, cssStyle, materials, multi, single, studioCorners, useStudioAppearance } from "./AppearancePicker";
import { enhanceLiquidGlass } from "./liquid-glass";
import { createGlassCard, createGlassDock, glassControls, glassPresets, type GlassPreset, type GlassSettings } from "./dock-glass";
import { isRefinedMaterial, materialRefinementNotes } from "./material-refinements";

// Presentation alias only. Keep the source catalog, stable IDs and saved values untouched.
export const studioMaterials = materials.map(item => item.id === "glass" ? { ...item, name:"液态玻璃" } : item);
const tuningTitle = "主按钮微调";

export interface StudioItem {
  id: string;
  label: string;
  icon: ReactNode;
}
interface Selection {
  items: readonly StudioItem[];
  active: string;
  onSelect: (id: string) => void;
}

function useCompact() {
  const media = "(max-width: 960px)";
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && matchMedia(media).matches);
  useEffect(() => {
    const query = matchMedia(media);
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return compact;
}

export function GlassDock({ children, settings, dynamicInk = false, sample = false }: {
  children: ReactNode; settings: GlassSettings; dynamicInk?: boolean; sample?: boolean;
}) {
  const node = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof createGlassDock> | null>(null);
  const initial = useRef(settings);
  useEffect(() => {
    const lens = createGlassDock(node.current!, initial.current);
    controller.current = lens;
    return () => { lens.dispose(); controller.current = null; };
  }, []);
  useEffect(() => { controller.current?.setDynamicInk(dynamicInk); }, [dynamicInk]);
  useEffect(() => { controller.current?.update(settings); }, [settings]);
  return <div ref={node} className="sunny-dock-face sunny-glass-toolbar" inert={sample}
    role={sample ? undefined : "navigation"} aria-label={sample ? undefined : "移动导航"} aria-hidden={sample || undefined}>
    {children}
  </div>;
}

function Slider({ label, max = 100, value, text = value + "%", onChange }: {
  label: string; max?: number; value: number; text?: string; onChange: (value: number) => void;
}) {
  const id = useId();
  return <div className="sunny-slider">
    <div><label htmlFor={id}>{label}</label><output htmlFor={id}>{text}</output></div>
    <input id={id} type="range" min={0} max={max} step={1} value={value} aria-valuetext={text}
      style={{"--fill": 100 * value / max + "%"} as CSSProperties} onChange={e => onChange(e.currentTarget.valueAsNumber)} />
  </div>;
}

function arrowSelection(event: KeyboardEvent<HTMLDivElement>) {
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const current = buttons.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  const map: Record<string, number> = {
    ArrowUp: current - 1, ArrowLeft: current - 1, ArrowRight: current + 1, ArrowDown: current + 1,
    Home: 0, End: buttons.length - 1,
  };
  if (!Object.hasOwn(map, event.key)) return;
  event.preventDefault();
  const next = buttons[(map[event.key] + buttons.length) % buttons.length];
  next.click();
  next.focus();
}

const presetLabels: Record<GlassPreset,string> = { clear: "清透", light: "轻盈", mist: "柔雾" };

export function StudioAppearancePicker({ sample }: { sample?: ReactNode }) {
  const { theme, cornerLevel, material, color, dock, dynamicInk, setDynamicInk, change, setCorner, setGlass, cardOpacity, setCardOpacity } = useStudioAppearance();
  const compact = useCompact();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const previousScroll = useRef(0);
  const [open, setOpen] = useState(false);
  const [tuning, setTuning] = useState(false);
  // Native popover lives in the top layer. Manage its own lens instead of
  // inheriting the global chrome filter or attaching the classic enhancer.
  const lens = useRef<ReturnType<typeof createGlassCard> | null>(null);
  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    if (material === "frosted" || material === "aurora") return enhanceLiquidGlass(panel.current, {variant:material});
    if (material !== "glass") return;
    const controller = createGlassCard(panel.current, { ...dock, opacity:cardOpacity }, studioCorners[cornerLevel][1]);
    lens.current = controller;
    return () => { controller.dispose(); lens.current = null; };
  }, [open,material]);
  useLayoutEffect(() => {
    lens.current?.update({ ...dock, opacity:cardOpacity }, studioCorners[cornerLevel][1]);
  }, [dock,cardOpacity,cornerLevel]);
  function position() {
    if (!trigger.current || !panel.current) return;
    const rect = trigger.current.getBoundingClientRect();
    panel.current.style.setProperty("--picker-y", rect.bottom + 12 + "px");
    panel.current.style.setProperty("--picker-x", Math.max(12, Math.min(innerWidth - rect.right, innerWidth - 372)) + "px");
  }
  useEffect(() => {
    if (!open) return;
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    if (scroll.current) scroll.current.scrollTop = tuning ? 0 : previousScroll.current;
    action.current?.focus({ preventScroll: true });
  }, [open, tuning]);
  return <div className="appearance-anchor">
    <button ref={trigger} type="button" className="appearance-btn on-hero" aria-label="外观" aria-expanded={open}
      aria-haspopup="dialog" aria-controls={id} popoverTarget={id} onClick={position}><Palette size={18}/><span>外观</span></button>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-labelledby={id+"-title"}
      className={`appearance-pop sunny-studio-picker${material === "glass" ? " sunny-card-face" : ""}${tuning ? " tuning" : ""}`}
      onToggle={event => {
        const next = event.newState === "open";
        setOpen(next);
        if (!next) { setTuning(false); previousScroll.current = 0; }
      }}>
      <header className="pop-head">
        {tuning && <button type="button" ref={action} className="pop-close" aria-label="返回外观" onClick={() => setTuning(false)}><CaretLeft size={18}/></button>}
        <div><strong id={id+"-title"}>{tuning ? tuningTitle : "外观"}</strong>
          {!tuning && <small>{studioMaterials.find(m => m.id === material)?.name} · {accents.find(c => c.id === color)?.name}</small>}
        </div>
        {!tuning && <button ref={action} className="sunny-glass-open" type="button" onClick={() => {
          previousScroll.current = scroll.current?.scrollTop ?? 0; setTuning(true);
        }}><SlidersHorizontal size={16}/>{tuningTitle}</button>}
        <button type="button" className="pop-close" aria-label="关闭外观" onClick={() => {
          panel.current?.hidePopover(); trigger.current?.focus();
        }}><X size={16}/></button>
      </header>
      <div className="sunny-studio-scroll sunny-scroll-area" ref={scroll}>
        {tuning ? <>
          {sample && !compact && <div className="sunny-dock-scenery"><GlassDock sample settings={dock} dynamicInk={dynamicInk}>{sample}</GlassDock></div>}
          <div className="seg" role="group" aria-label="玻璃预设">
            {(Object.keys(glassPresets) as GlassPreset[]).map(key => <button key={key} type="button"
              aria-pressed={glassControls.every(([k]) => glassPresets[key][k] === dock[k])}
              onClick={() => setGlass(glassPresets[key])}>{presetLabels[key]}</button>)}
          </div>
          <button type="button" role="switch" className="sunny-ink-switch" aria-checked={dynamicInk}
            aria-labelledby={id+"-ink"} aria-describedby={id+"-ink-hint"} onClick={() => setDynamicInk(!dynamicInk)}>
            <span><strong id={id+"-ink"}>图标随背景变色</strong>
              <small id={id+"-ink-hint"}>按每枚图标下方占比更大的明暗区域选色，当前项和焦点使用主题色。</small></span>
            <i aria-hidden="true"/>
          </button>
          {glassControls.map(([key,label]) => <Slider key={key} label={label} value={dock[key]} onChange={v => setGlass({ [key]: v })}/>)}
          <div className="sunny-glass-caption"><small>磨砂、高光、阴影与折射同步到液态玻璃卡片。</small>
            <button type="button" onClick={() => { setGlass(glassPresets.clear); setDynamicInk(false); }}>恢复默认</button></div>
        </> : <>
          <div className="pop-group"><span>明暗</span><div className="seg" role="group" aria-label="明暗">
            {(["light","dark"] as const).map(mode => <button type="button" key={mode} aria-pressed={theme === mode}
              onClick={() => change("theme", mode)}>{mode === "light" ? "浅色" : "深色"}</button>)}
          </div></div>
          <Slider label="圆角" max={5} text={studioCorners[cornerLevel][0]} value={cornerLevel} onChange={setCorner}/>
          <div className="sunny-corner-ticks" aria-hidden="true">{studioCorners.map(([label]) => <span key={label}>{label}</span>)}</div>
          <div className="pop-group"><span>质感</span><div className="mat-grid" role="radiogroup" aria-label="质感" onKeyDown={arrowSelection}>
            {studioMaterials.map(item => <button type="button" className="mat-opt" role="radio" aria-checked={material === item.id}
              tabIndex={material === item.id ? 0 : -1} key={item.id}
              title={isRefinedMaterial(item.id) ? materialRefinementNotes[item.id] : item.note} onClick={() => change("material",item.id)}>
              <i className="ms" data-sunny-material-preview={isRefinedMaterial(item.id) ? item.id : undefined}
                style={isRefinedMaterial(item.id) ? undefined : cssStyle(item.sample)} /><b>{item.name}</b>
            </button>)}
          </div></div>
          <div role="radiogroup" aria-label="配色" onKeyDown={arrowSelection}>
            {[single, multi].map((items,i) => <div key={i} className="pop-group"><span>{i === 0 ? "单色" : "多色"}</span>
              <div className="col-row">{items.map(item => {
                const colors = item.id === "amber" && theme === "dark" ? "#e8c07c" : item[theme];
                return <button type="button" className={i ? "sw wheel" : "sw"} role="radio" key={item.id}
                  aria-label={item.name} title={item.name} aria-checked={color === item.id} tabIndex={color === item.id ? 0 : -1}
                  style={{"--sw": typeof colors === "string" ? `linear-gradient(135deg,${colors},${item[theme === "light" ? "dark" : "light"]})` : `conic-gradient(${colors.join(",")},${colors[0]})`} as CSSProperties}
                  onClick={() => change("color", item.id)} />;
              })}</div>
            </div>)}
          </div>
          <Slider label="卡片不透明度" value={cardOpacity} onChange={setCardOpacity}/>
          <div className="sunny-glass-caption"><small>{material === "glass" ? "仅调整卡片，底栏单独保存" : "仅用于液态玻璃卡片，切换后生效"}</small>
            <button type="button" onClick={() => setCardOpacity(0)}>恢复 0%</button></div>
        </>}
      </div>
    </div>
  </div>;
}

function NavButton({item, active, onClick}: {item:StudioItem; active:boolean; onClick?:()=>void}) {
  return <button type="button" aria-current={active ? "page" : undefined} aria-label={item.label} onClick={onClick}>
    {item.icon}<span>{item.label}</span>
  </button>;
}

export function StudioShell({ brand, items, active, onSelect, tools, children, footer }: Selection & {
  brand: ReactNode; tools?: ReactNode; children: ReactNode; footer?: ReactNode;
}) {
  const { dock, dynamicInk } = useStudioAppearance();
  const compact = useCompact();
  const more = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { if (!compact) setExpanded(false); }, [compact]);
  const hasMore = items.length > 4;
  const direct = hasMore ? items.slice(0,3) : items;
  const extra = hasMore ? items.slice(3) : [];
  const indirect = extra.some(item => item.id === active);
  function select(key: string) {
    if (more.current?.matches(":popover-open")) { more.current.hidePopover(); toggle.current?.focus(); }
    onSelect(key);
  }
  const entry = (item: StudioItem) => <NavButton key={item.id} item={item} active={item.id === active} onClick={() => select(item.id)}/>;
  const contents = (sample = false) => <>{direct.map(entry)}
    {hasMore && <button type="button" ref={sample ? undefined : toggle} popoverTarget={sample ? undefined : id}
      aria-label="更多" aria-controls={sample ? undefined : id} aria-expanded={expanded}
      aria-current={indirect ? "page" : undefined}><SquaresFour/><span>更多</span></button>}
  </>;
  return <div className="sunny-studio">
    <header className="sunny-studio-top"><div>
      <div className="sunny-brand">{brand}</div>
      {!compact && <nav aria-label="主导航">{items.map(entry)}</nav>}
      <div className="sunny-tools"><StudioAppearancePicker sample={contents(true)}/>{tools}</div>
    </div></header>
    <main className="sunny-main">{children}</main>
    {footer && <footer className="sunny-footer">{footer}</footer>}
    {compact && <>
      <GlassDock settings={dock} dynamicInk={dynamicInk}>{contents()}</GlassDock>
      {hasMore && <div className="sunny-more panel sunny-scroll-area" popover="auto" ref={more} id={id}
        onToggle={event => {
          const open = event.newState === "open";
          setExpanded(open);
          if (open) more.current?.querySelector("button")?.focus();
        }}><nav aria-label="更多页面">{extra.map(entry)}</nav></div>}
    </>}
  </div>;
}

/** Place actions next to the title when they fit. Long titles keep their full text. */
export function StudioPageHeader({title, description, actions}: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode;
}) {
  return <header className="sunny-page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {actions && <div className="sunny-actions">{actions}</div>}
  </header>;
}

/** One shared surface with a wrapping tool row. The host owns query and item state. */
export function StudioCollection({title, count, tools, view="grid", children, empty}: {
  title: ReactNode; count?: number; tools?: ReactNode; view?: "grid"|"list";
  children: ReactNode; empty?: ReactNode;
}) {
  const id = useId();
  return <section className="panel sunny-collection" aria-labelledby={id}>
    <header><h2 id={id}>{title}{count != null && <span>{count}</span>}</h2>
      {tools && <div className="sunny-actions">{tools}</div>}</header>
    {count === 0 ? <div role="status" className="sunny-empty">{empty ?? "暂无内容"}</div>
      : <div className={"sunny-collection-" + view}>{children}</div>}
  </section>;
}

export function StudioBadge({ count }: { count: number }) {
  if (!Number.isFinite(count) || count < 1) return null;
  const value = Math.floor(count);
  return <span className="sunny-toolbar-badge" title={String(value)}>{Math.min(99, value)}</span>;
}

export function StudioSections({ items, active, onSelect, children, ariaLabel = "页面分区" }: Selection & {children: ReactNode; ariaLabel?: string}) {
  return <div className="sunny-columns">
    <nav className="sunny-sections" aria-label={ariaLabel}>{items.map(item =>
      <button type="button" key={item.id} aria-pressed={active === item.id} onClick={() => onSelect(item.id)}>
        {item.icon}<span>{item.label}</span>
      </button>)}</nav>
    <div>{children}</div>
  </div>;
}

export interface StudioMetric {
  label: string; value: string | number; icon: ReactNode; detail?: string;
  progress?: number; onClick?: () => void;
}
export function StudioMetrics({ items, compact = false }: { items: readonly StudioMetric[]; compact?: boolean }) {
  // Compact is opt-in, and never suppresses a supplied explanation or a long value.
  const concise = compact && items.length === 4 && items.every(item =>
    !item.detail && [...item.label].length <= 3 && String(item.value).length <= 4);
  return <div className="sunny-summary"><section className="sunny-metrics panel" data-compact={concise || undefined} aria-label="概览">
    {items.map(({ label, value, icon, detail, progress, onClick }) => {
      const ratio = progress != null && Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : null;
      const content = <><span>{label}</span><b>{value}</b>{detail && <small>{detail}</small>}
        <i aria-hidden="true">{icon}{ratio != null && <svg viewBox="0 0 48 48" className="sunny-ring">
          <circle cx="24" cy="24" r="21" opacity=".15"/><circle cx="24" cy="24" r="21" pathLength="100"
            strokeDasharray={ratio+" 100"} transform="rotate(-90 24 24)"/></svg>}</i></>;
      return onClick ? <button type="button" key={label} className="sunny-metric" onClick={onClick}>{content}</button>
        : <article key={label} className="sunny-metric">{content}</article>;
    })}
  </section></div>;
}

/** Native dialog with pinned actions. The host owns every draft and action. */
export function StudioEditor({ title, preview, actions, children, onClose }: {
  title: string; preview: ReactNode; actions: ReactNode; children: ReactNode; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="sunny-editor" aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2 id={id}>{title}</h2><button type="button" className="pop-close" aria-label="关闭" onClick={onClose}><X size={16}/></button></header>
    <div className="sunny-editor-body sunny-scroll-area"><aside>{preview}</aside>
      <section className="sunny-scroll-area">{children}</section></div>
    <footer>{actions}</footer>
  </dialog>;
}
