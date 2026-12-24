/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { exitMs, prefersReducedMotion } from "./motion";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleHelpIcon,
  CircleIcon,
  ClockIcon,
  CloudIcon,
  CloudMoonIcon,
  CloudRainIcon,
  Columns2Icon,
  EllipsisIcon,
  EyeIcon,
  FileDiffIcon,
  FileTextIcon,
  FolderIcon,
  FolderTreeIcon,
  GitBranchIcon,
  HistoryIcon,
  HourglassIcon,
  ImageIcon,
  ImagesIcon,
  LaptopIcon,
  LayersIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  LockOpenIcon,
  Maximize2Icon,
  MessageSquareIcon,
  Minimize2Icon,
  MinusIcon,
  MonitorIcon,
  MoonIcon,
  MoveHorizontalIcon,
  NetworkIcon,
  PanelBottomIcon,
  PanelRightIcon,
  PencilIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  Rows3Icon,
  ScanIcon,
  SearchIcon,
  ServerIcon,
  SnowflakeIcon,
  SquareMenuIcon,
  SquarePenIcon,
  SunIcon,
  TriangleAlertIcon,
  TrophyIcon,
  Undo2Icon,
  WifiOffIcon,
  XIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";
import { isProviderDriverKind } from "@t3tools/contracts/providerInstance";
import DOMPurify from "dompurify";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ProviderInstanceIcon } from "../../components/chat/ProviderInstanceIcon";
import { observeResize } from "../../lib/observeResize";
import { PullRequestGlyph } from "../../components/pullRequest/pullRequestIcons";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { useProjects } from "../../state/entities";
import { MeridianLandscape } from "../MeridianLandscape";
import { knownThumb, useThumb } from "./artifacts/thumbs";
import type { MissionTone } from "./model";
import {
  useMissionDismissToast,
  useMissionToast,
  type MissionArtifactPreviewState,
  type MissionArtifactSwatchRow,
  type MissionTableRow,
  type MissionToast,
  type MissionWeather,
  useMissionMode,
} from "./source";
import "./ui.css";

let menuIdCounter = 0;
function nextMenuId(): number {
  menuIdCounter += 1;
  return menuIdCounter;
}
const menuOpenListeners = new Set<(id: number) => void>();
function notifyMenuOpen(id: number): void {
  for (const listener of menuOpenListeners) listener(id);
}

const ICON_COMPONENTS: Readonly<Record<string, LucideIcon>> = {
  "arrow-down": ArrowDownIcon,
  "arrow-left": ArrowLeftIcon,
  "arrow-right": ArrowRightIcon,
  "arrow-up": ArrowUpIcon,
  "arrow-up-right": ArrowUpRightIcon,
  "arrow-up-down": ArrowUpDownIcon,
  check: CheckIcon,
  "chevron-down": ChevronDownIcon,
  "chevron-left": ChevronLeftIcon,
  "chevron-right": ChevronRightIcon,
  circle: CircleIcon,
  "circle-check": CircleCheckIcon,
  "circle-dashed": CircleDashedIcon,
  "circle-help": CircleHelpIcon,
  clock: ClockIcon,
  cloud: CloudIcon,
  "cloud-moon": CloudMoonIcon,
  "cloud-rain": CloudRainIcon,
  "columns-2": Columns2Icon,
  ellipsis: EllipsisIcon,
  eye: EyeIcon,
  "file-diff": FileDiffIcon,
  "file-text": FileTextIcon,
  folder: FolderIcon,
  "folder-tree": FolderTreeIcon,
  "git-branch": GitBranchIcon,
  "git-merge": PullRequestGlyph.merged,
  "git-pull-request": PullRequestGlyph.pullRequest,
  history: HistoryIcon,
  hourglass: HourglassIcon,
  image: ImageIcon,
  images: ImagesIcon,
  laptop: LaptopIcon,
  layers: LayersIcon,
  "layout-dashboard": LayoutDashboardIcon,
  "list-todo": ListTodoIcon,
  "lock-open": LockOpenIcon,
  "maximize-2": Maximize2Icon,
  "message-square": MessageSquareIcon,
  "minimize-2": Minimize2Icon,
  minus: MinusIcon,
  monitor: MonitorIcon,
  moon: MoonIcon,
  "move-horizontal": MoveHorizontalIcon,
  network: NetworkIcon,
  "panel-bottom": PanelBottomIcon,
  "panel-right": PanelRightIcon,
  pencil: PencilIcon,
  pin: PinIcon,
  play: PlayIcon,
  plus: PlusIcon,
  "rotate-ccw": RotateCcwIcon,
  "rows-3": Rows3Icon,
  scan: ScanIcon,
  search: SearchIcon,
  server: ServerIcon,
  snowflake: SnowflakeIcon,
  "square-menu": SquareMenuIcon,
  "square-pen": SquarePenIcon,
  sun: SunIcon,
  "triangle-alert": TriangleAlertIcon,
  trophy: TrophyIcon,
  "undo-2": Undo2Icon,
  "wifi-off": WifiOffIcon,
  x: XIcon,
  zap: ZapIcon,
};

export type MissionIconName = keyof typeof ICON_COMPONENTS;

function classNames(...values: readonly (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(" ");
}

export function MissionIcon({
  name,
  className,
}: {
  readonly name: string;
  readonly className?: string;
}) {
  const Icon = ICON_COMPONENTS[name];
  if (Icon === undefined) return null;
  return <Icon aria-hidden className={classNames("mission-icon", className)} />;
}

export interface ProviderMarkProps {
  readonly driverKind: string;
  readonly label: string;
  readonly size?: number;
  readonly accentColor?: string | null;
  readonly acpRegistryAgentId?: string | null;
  readonly acpRegistryIconUrl?: string | null;
  readonly removed?: boolean;
  readonly enabled?: boolean;
  readonly badge?: string | null;
  readonly title?: string;
}

export function ProviderMark({
  driverKind,
  label,
  size = 16,
  accentColor = null,
  acpRegistryAgentId = null,
  acpRegistryIconUrl = null,
  removed = false,
  enabled = true,
  badge = null,
  title,
}: ProviderMarkProps) {
  const off = removed || !enabled;
  return (
    <span
      className={classNames("mission-mark", off && "mission-mark-off")}
      style={{ width: size, height: size }}
      aria-label={title ?? `${label}${removed ? ", removed" : enabled ? "" : ", off"}`}
    >
      {isProviderDriverKind(driverKind) ? (
        <ProviderInstanceIcon
          driverKind={driverKind}
          displayName={label}
          accentColor={accentColor ?? undefined}
          acpRegistryAgentId={acpRegistryAgentId ?? undefined}
          acpRegistryIconUrl={acpRegistryIconUrl ?? undefined}
          size="compact"
          showBadge={false}
          className="mission-provider-icon"
        />
      ) : (
        <b>{label.slice(0, 1).toUpperCase()}</b>
      )}
      {badge ? <i>{badge}</i> : null}
    </span>
  );
}

export function StatusText({
  tone,
  children,
  className,
}: {
  readonly tone: MissionTone;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <span className={classNames("mission-status", `mission-tone-${tone}`, className)}>
      {children}
    </span>
  );
}

export interface GhostButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly icon?: string;
  readonly trail?: string;
}

export function GhostButton({
  icon,
  trail,
  children,
  className,
  type = "button",
  ...rest
}: GhostButtonProps) {
  return (
    <button type={type} className={classNames("mission-ghost", className)} {...rest}>
      {icon ? <MissionIcon name={icon} /> : null}
      {children !== undefined && children !== null && children !== false ? (
        <span>{children}</span>
      ) : null}
      {trail ? <MissionIcon name={trail} className="mission-icon-trail" /> : null}
    </button>
  );
}

export interface ControlButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly icon: string;
  readonly label: string;
  readonly pressed?: boolean;
}

export function ControlButton({
  icon,
  label,
  pressed,
  className,
  type = "button",
  ...rest
}: ControlButtonProps) {
  return (
    <button
      type={type}
      className={classNames("mission-ctl", className)}
      aria-label={label}
      {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
      {...rest}
    >
      <MissionIcon name={icon} />
    </button>
  );
}

export interface MissionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: "primary" | "secondary" | "quiet";
  readonly icon?: string;
}

export function MissionButton({
  variant = "secondary",
  icon,
  children,
  className,
  type = "button",
  ...rest
}: MissionButtonProps) {
  return (
    <button
      type={type}
      className={classNames("mission-btn", `mission-btn-${variant}`, className)}
      {...rest}
    >
      {icon ? <MissionIcon name={icon} /> : null}
      {children !== undefined && children !== null ? <span>{children}</span> : null}
    </button>
  );
}

export interface SegmentedOption {
  readonly value: string;
  readonly label: ReactNode;
  readonly count?: ReactNode;
}

export function Segmented({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  readonly options: readonly SegmentedOption[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly ariaLabel?: string;
  readonly className?: string;
}) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const visibleRef = useRef(false);
  const activeIndex = options.findIndex((option) => option.value === value);
  const optionCount = options.length;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- slides the active pill thumb to match the selected button geometry across changes and resizes
  useLayoutEffect(() => {
    const group = groupRef.current;
    const thumb = thumbRef.current;
    if (group === null || thumb === null) return;
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>("button")).slice(
      0,
      optionCount,
    );

    let readyFrame = 0;
    const place = (instant: boolean) => {
      if (readyFrame !== 0) {
        cancelAnimationFrame(readyFrame);
        readyFrame = 0;
      }
      const active = activeIndex >= 0 ? (buttons[activeIndex] ?? null) : null;
      if (active === null) {
        thumb.style.opacity = "0";
        visibleRef.current = false;
        return;
      }
      const snap = instant || !visibleRef.current || prefersReducedMotion();
      if (snap) delete thumb.dataset.ready;
      thumb.style.width = `${active.offsetWidth}px`;
      thumb.style.height = `${active.offsetHeight}px`;
      thumb.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
      thumb.style.opacity = "1";
      if (snap) {
        readyFrame = requestAnimationFrame(() => {
          readyFrame = 0;
          thumb.dataset.ready = "";
        });
      }
      visibleRef.current = true;
    };

    place(false);
    const disconnect = observeResize(group, () => place(true));
    return () => {
      if (readyFrame !== 0) cancelAnimationFrame(readyFrame);
      disconnect();
    };
  }, [activeIndex, optionCount]);

  return (
    <div
      ref={groupRef}
      className={classNames("mission-seg", "mission-seg-sliding", className)}
      role="group"
      aria-label={ariaLabel}
    >
      <span ref={thumbRef} className="mission-seg-thumb" aria-hidden="true" />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && option.count !== null ? <i>{option.count}</i> : null}
        </button>
      ))}
    </div>
  );
}

export interface PageHeaderProps {
  readonly left?: ReactNode;
  readonly crumbs?: readonly ReactNode[];
  readonly title?: ReactNode;
  readonly actions?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
}

export function PageHeader({ left, crumbs, title, actions, children, className }: PageHeaderProps) {
  const items = crumbs ?? [];
  return (
    <header className={classNames("mission-page-header", className)}>
      {left}
      <nav aria-label="Breadcrumb">
        {items.map((crumb, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- positional breadcrumb nodes have no stable identifier
          <span key={index} className="mission-page-header-crumb">
            {index > 0 ? <i>/</i> : null}
            {crumb}
          </span>
        ))}
        {children}
        {title !== undefined && title !== null ? <h2>{title}</h2> : null}
      </nav>
      {actions !== undefined && actions !== null ? (
        <div className="mission-page-header-actions">{actions}</div>
      ) : null}
    </header>
  );
}

export function Kbd({ children }: { readonly children: ReactNode }) {
  return <kbd className="mission-kbd">{children}</kbd>;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
}: {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="mission-switch"
      onClick={() => onCheckedChange(!checked)}
    >
      <i />
    </button>
  );
}

export function CheckboxMark({ checked }: { readonly checked: boolean }) {
  return (
    <span className="mission-check" aria-hidden="true" data-checked={checked ? "" : undefined}>
      <CheckIcon className="mission-icon mission-check-icon" />
    </span>
  );
}

export interface MissionMenuItem {
  readonly key: string;
  readonly label?: ReactNode;
  readonly description?: ReactNode;
  readonly header?: ReactNode;
  readonly separator?: boolean;
  readonly icon?: string;
  readonly logo?: ReactNode;
  readonly trailing?: ReactNode;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly tone?: MissionTone;
  readonly onSelect?: () => void;
}

interface MenuSnapshot {
  readonly anchor: HTMLElement;
  readonly items: readonly MissionMenuItem[];
  readonly width: number | undefined;
  readonly up: boolean | undefined;
  readonly end: boolean | undefined;
}

const noopSubscribe = () => () => {};

function createSnapshotBox<T>() {
  let current: T | null = null;
  return {
    get: () => current,
    set: (next: T | null) => {
      current = next;
    },
  };
}

export function MissionMenu({
  open,
  anchor,
  items,
  onClose,
  width,
  up,
  end,
}: {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly items: readonly MissionMenuItem[];
  readonly onClose: () => void;
  readonly width?: number;
  readonly up?: boolean;
  readonly end?: boolean;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const idRef = useRef<number | null>(null);
  const [snapshotBox] = useState(() => createSnapshotBox<MenuSnapshot>());
  const retained = useSyncExternalStore(noopSubscribe, snapshotBox.get);
  const isOpen = open && anchor !== null;
  const [wasOpen, setWasOpen] = useState(isOpen);
  const [leaving, setLeaving] = useState(false);

  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setLeaving(false);
    } else if (!prefersReducedMotion()) {
      setLeaving(true);
    } else {
      setLeaving(false);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- coordinates menu replacement so switching menus snaps the exiting one out
  useEffect(() => {
    if (idRef.current === null) idRef.current = nextMenuId();
    const id = idRef.current;
    const onOtherOpen = (otherId: number) => {
      if (otherId !== id) setLeaving(false);
    };
    menuOpenListeners.add(onOtherOpen);
    return () => {
      menuOpenListeners.delete(onOtherOpen);
    };
  }, []);

  const itemCount = items.length;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves the last open snapshot for exit animation without forcing layout
  useLayoutEffect(() => {
    if (!isOpen) return;
    snapshotBox.set({ anchor, items, width, up, end });
  }, [isOpen, anchor, items, width, up, end, snapshotBox]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- positions the portal before first paint when open state, geometry, or item count changes
  useLayoutEffect(() => {
    if (!isOpen) return;
    if (idRef.current === null) idRef.current = nextMenuId();
    const id = idRef.current;
    notifyMenuOpen(id);
    const menu = menuRef.current;
    if (menu === null) return;
    const rect = anchor.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const flippedUp = up === true || rect.bottom + box.height + 8 > window.innerHeight;
    const top = flippedUp ? Math.max(8, rect.top - box.height - 6) : rect.bottom + 6;
    const left = Math.max(
      8,
      Math.min(
        window.innerWidth - box.width - 8,
        end === true ? rect.right - box.width : rect.left,
      ),
    );
    menu.dataset.side = flippedUp ? "top" : "bottom";
    menu.style.transformOrigin = `${end === true ? "right" : "left"} ${flippedUp ? "bottom" : "top"}`;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    anchor.setAttribute("aria-expanded", "true");
    return () => {
      if (anchor.isConnected) anchor.setAttribute("aria-expanded", "false");
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- reposition when width or itemCount changes without re-measuring on new items array references
  }, [isOpen, anchor, itemCount, width, up, end]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the first item when a menu opens or switches anchor
  useLayoutEffect(() => {
    if (!isOpen || anchor === null) return;
    const menu = menuRef.current;
    if (menu === null) return;
    const first = menu.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus({ preventScroll: true });
  }, [isOpen, anchor]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- unmounts the exiting menu once its opacity transition finishes
  useEffect(() => {
    if (!leaving || isOpen) return;
    const menu = menuRef.current;
    const done = () => setLeaving(false);
    const timer = window.setTimeout(done, exitMs(145));
    const onEnd = (event: TransitionEvent) => {
      if (event.target === menu && event.propertyName === "opacity") done();
    };
    menu?.addEventListener("transitionend", onEnd);
    return () => {
      window.clearTimeout(timer);
      menu?.removeEventListener("transitionend", onEnd);
    };
  }, [leaving, isOpen]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the menu on outside pointer presses
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const menu = menuRef.current;
      if (menu === null) return;
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menu.contains(target) || anchor.contains(target)) return;
      onClose();
      if (document.activeElement === null || document.activeElement === document.body) {
        anchor.focus?.({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [isOpen, anchor, onClose]);

  const active = isOpen ? { anchor, items, width, up, end } : leaving ? retained : null;
  if (active === null || typeof document === "undefined") return null;
  const isLeaving = !isOpen;
  const closeAndReturn = () => {
    onClose();
    if (document.activeElement === null || document.activeElement === document.body) {
      active.anchor.focus({ preventScroll: true });
    }
  };
  return createPortal(
    <div
      className="mission-root"
      style={{ position: "fixed", zIndex: 180 }}
      aria-hidden={isLeaving || undefined}
      inert={isLeaving || undefined}
    >
      <div
        ref={menuRef}
        role="menu"
        className="mission-menu"
        data-leaving={isLeaving ? "" : undefined}
        style={{
          position: "fixed",
          ...(active.width !== undefined ? { width: active.width } : {}),
        }}
        onKeyDown={(event) => {
          if (isLeaving) return;
          event.stopPropagation();
          const buttons = [
            ...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
          ];
          if (buttons.length === 0) {
            if (event.key === "Escape") closeAndReturn();
            return;
          }
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (event.key === "ArrowDown") {
            event.preventDefault();
            buttons[(current + 1 + buttons.length) % buttons.length]?.focus();
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            buttons[(current - 1 + buttons.length) % buttons.length]?.focus();
          } else if (event.key === "Home") {
            event.preventDefault();
            buttons[0]?.focus();
          } else if (event.key === "End") {
            event.preventDefault();
            buttons.at(-1)?.focus();
          } else if (event.key === "Escape") {
            event.preventDefault();
            closeAndReturn();
          }
        }}
      >
        {active.items.map((item) => {
          if (item.separator === true) {
            return <hr key={item.key} className="mission-menu-sep" />;
          }
          if (item.header !== undefined) {
            return (
              <p key={item.key} className="mission-menu-head">
                {item.header}
              </p>
            );
          }
          return (
            <button
              key={item.key}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              {...(item.checked === undefined ? {} : { "aria-checked": item.checked })}
              className={classNames(
                "mission-menu-item",
                item.tone === "bad" && "mission-menu-item-bad",
              )}
              disabled={item.disabled === true}
              onClick={() => {
                if (item.disabled === true || isLeaving) return;
                closeAndReturn();
                item.onSelect?.();
              }}
            >
              <span className="mission-menu-icon">
                {item.logo ?? (item.icon !== undefined ? <MissionIcon name={item.icon} /> : null)}
              </span>
              <span className="mission-menu-label">
                {item.label}
                {item.description !== undefined && item.description !== null ? (
                  <small>{item.description}</small>
                ) : null}
              </span>
              <span className="mission-menu-end">
                {item.checked === true ? <MissionIcon name="check" /> : (item.trailing ?? null)}
              </span>
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}

export function UndoToast({
  message,
  undoLabel = "Undo",
  onUndo,
  onDismiss,
  className,
}: {
  readonly message: ReactNode;
  readonly undoLabel?: string;
  readonly onUndo?: (() => void) | undefined;
  readonly onDismiss?: (() => void) | undefined;
  readonly className?: string;
}) {
  return (
    <div className={classNames("mission-toast", className)} role="status">
      <span>{message}</span>
      {onUndo ? <GhostButton onClick={onUndo}>{undoLabel}</GhostButton> : null}
      {onDismiss && !onUndo ? (
        <GhostButton onClick={onDismiss} aria-label="Dismiss">
          <MissionIcon name="x" />
        </GhostButton>
      ) : null}
    </div>
  );
}

export function MissionToastHost() {
  const toast: MissionToast | null = useMissionToast();
  const dismiss = useMissionDismissToast();
  const [undoing, setUndoing] = useState<MissionToast | null>(null);
  const [undoFailed, setUndoFailed] = useState<MissionToast | null>(null);
  const [shown, setShown] = useState<MissionToast | null>(toast);
  const [leaving, setLeaving] = useState(false);
  const [swap, setSwap] = useState<0 | 1 | null>(null);
  const [prevId, setPrevId] = useState<number | null>(toast?.id ?? null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const currentId = toast?.id ?? null;

  if (currentId !== prevId) {
    setPrevId(currentId);
    if (toast !== null) {
      setLeaving(false);
      setShown(toast);
      if (prevId !== null && !prefersReducedMotion()) {
        setSwap((current) => (current === 0 ? 1 : 0));
      } else if (prevId === null) {
        setSwap(null);
      }
    } else if (prevId !== null) {
      if (prefersReducedMotion()) {
        setShown(null);
        setLeaving(false);
        setSwap(null);
      } else {
        setLeaving(true);
      }
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- unmounts the exiting toast after its opacity transition ends
  useEffect(() => {
    if (!leaving || toast !== null) return;
    const node = hostRef.current?.querySelector(".mission-toast");
    const done = () => {
      setShown(null);
      setLeaving(false);
      setSwap(null);
    };
    const timer = window.setTimeout(done, exitMs(150));
    const onEnd = (event: Event) => {
      const transition = event as TransitionEvent;
      if (transition.target === node && transition.propertyName === "opacity") done();
    };
    node?.addEventListener("transitionend", onEnd);
    return () => {
      window.clearTimeout(timer);
      node?.removeEventListener("transitionend", onEnd);
    };
  }, [leaving, toast]);

  if (shown === null) return null;
  const active = toast ?? shown;
  const isLeaving = toast === null && leaving;
  return (
    <div
      ref={hostRef}
      className="mission-root"
      data-toast-leaving={isLeaving ? "" : undefined}
      data-toast-swap={swap === null ? undefined : String(swap)}
      data-toast-undoing={undoing === active ? "" : undefined}
      aria-hidden={isLeaving || undefined}
      inert={isLeaving || undefined}
    >
      <UndoToast
        message={undoFailed === active ? "Undo failed. Try it again." : active.message}
        undoLabel={undoing === active ? "Undoing" : (active.undoLabel ?? "Undo")}
        onUndo={
          active.undo === null
            ? undefined
            : () => {
                if (isLeaving || undoing === active) return;
                setUndoing(active);
                setUndoFailed(null);
                void Promise.resolve(active.undo?.run()).then(
                  () => {
                    setUndoing(null);
                    dismiss();
                  },
                  () => {
                    setUndoing(null);
                    setUndoFailed(active);
                  },
                );
              }
        }
        onDismiss={active.undo === null ? dismiss : undefined}
      />
    </div>
  );
}

function previewWeather(weather: MissionWeather): "clear" | "snow" | "rain" {
  return weather;
}

function weatherLabel(weather: MissionWeather): string {
  return weather === "clear" ? "Clear" : weather === "snow" ? "Snow" : "Rain";
}

function weatherIcon(weather: MissionWeather): string {
  return weather === "clear" ? "moon" : weather === "snow" ? "snowflake" : "cloud";
}

const RULER_TICKS = Array.from({ length: 61 }, (_, index) => index);

function MeridianPreview({
  weather,
  menuOpen,
  menuLabel,
}: {
  readonly weather: MissionWeather;
  readonly menuOpen: boolean;
  readonly menuLabel: string | null;
}) {
  return (
    <div className="mission-scene" data-w={weather}>
      <MeridianLandscape period="night" weather={previewWeather(weather)} />
      <div className="mission-clock">
        <span className="mission-clock-date">
          Friday, December 18
          <i />
          <b>
            <MissionIcon name={weatherIcon(weather)} className="mission-clock-weather-icon" />
            {weatherLabel(weather)}
          </b>
        </span>
        <span className="mission-clock-time">
          01<em>:</em>57<small>AM</small>
        </span>
        <svg className="mission-ruler" viewBox="0 0 320 24" aria-hidden="true">
          <g stroke="currentColor">
            {RULER_TICKS.map((index) => (
              <path
                key={index}
                d={`M${10 + index * 5} ${index % 5 ? 10 : 4}V15`}
                opacity={1 - Math.abs(index - 30) / 36}
              />
            ))}
          </g>
          <path d="M157 19h6l-3 4Z" fill="currentColor" />
        </svg>
      </div>
      {menuOpen ? (
        <div className="mission-weather-menu">
          <b>
            <MissionIcon name="cloud-moon" />
            {menuLabel ?? "Weather"}
          </b>
        </div>
      ) : null}
    </div>
  );
}

function TablePreview({
  variant,
  big,
  headers,
  rows,
}: {
  readonly variant: "old" | "new";
  readonly big: boolean;
  readonly headers: readonly string[];
  readonly rows: readonly MissionTableRow[];
}) {
  const columns = `1.6fr ${headers
    .slice(1)
    .map(() => "1fr")
    .join(" ")}`.trim();
  return (
    <div className={classNames("mission-table-demo", variant, big && "mission-table-demo-big")}>
      <div className="mission-table-box">
        <div style={{ gridTemplateColumns: columns }}>
          {headers.map((header) => (
            <b key={header}>{header}</b>
          ))}
        </div>
        {rows.map((row, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- preview rows carry no identity
          <div key={index} style={{ gridTemplateColumns: columns }}>
            {row.cells.map((cell, cellIndex) => (
              // oxlint-disable-next-line react/no-array-index-key -- cells are positional columns
              <span key={cellIndex}>{cell}</span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function SwatchPreview({
  ok,
  rows,
}: {
  readonly ok: boolean;
  readonly rows: readonly MissionArtifactSwatchRow[];
}) {
  return (
    <div className="mission-swatch">
      {rows.map((row) => (
        <span key={row.label} style={{ color: ok ? row.afterColor : row.beforeColor }}>
          <b>{row.label}</b>
          <i className={ok ? "good" : "bad"}>{ok ? "5.1:1" : row.ratio}</i>
        </span>
      ))}
    </div>
  );
}

function PhonePreview({
  open,
  title,
  items,
  activeItem,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly items: readonly string[];
  readonly activeItem: string | null;
}) {
  return (
    <div className="mission-phone-frame">
      <div className={classNames("mission-phone", open && "mission-phone-open")}>
        <div>
          <b>{title}</b>
          <MissionIcon name={open ? "x" : "rows-3"} />
        </div>
        {items.map((item) => (
          <span
            key={item}
            className={classNames(
              activeItem === item && "on",
              !open && items.indexOf(item) < 4 && "ct",
            )}
          >
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

function FocusLogPreview({
  lines,
}: {
  readonly lines: readonly {
    readonly text: string;
    readonly status: "good" | "bad" | "info" | "normal";
  }[];
}) {
  return (
    <pre className="mission-terminal-preview">
      {lines.map((line, index) => (
        <span key={line.text}>
          {index > 0 ? "\n" : ""}
          {line.status === "good" ? <i className="g">✓</i> : null}
          {line.status === "bad" ? <i className="r">✗</i> : null}
          {line.status === "info" ? <i className="b">●</i> : null}
          {`${line.status === "normal" ? "" : " "}${line.text}`}
        </span>
      ))}
    </pre>
  );
}

function CacheReportPreview({
  quote,
  bars,
}: {
  readonly quote: string;
  readonly bars: readonly {
    readonly harnessId: string;
    readonly driverKind?: string;
    readonly label: string;
    readonly percent: number;
  }[];
}) {
  return (
    <div className="mission-cache-report">
      <blockquote>{quote}</blockquote>
      <div className="mission-bars">
        {bars.map((bar) => (
          <span key={bar.harnessId}>
            {bar.driverKind !== undefined ? (
              <ProviderMark driverKind={bar.driverKind} label={bar.label} size={15} />
            ) : (
              <span />
            )}
            <em>{bar.label}</em>
            <u>
              <i
                style={{ width: `${bar.percent}%` }}
                className={bar.percent < 50 ? "lo" : undefined}
              />
            </u>
            <b>{bar.percent}%</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function DocumentPreview({
  title,
  paragraphs,
}: {
  readonly title: string;
  readonly paragraphs: readonly string[];
}) {
  return (
    <div className="mission-document">
      <b>{title}</b>
      {paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </div>
  );
}

export function DiffBlock({
  file,
  additions,
  deletions,
  lines,
}: {
  readonly file: string;
  readonly additions: number;
  readonly deletions: number;
  readonly lines: readonly string[];
}) {
  return (
    <div className={lines.length > 80 ? "mission-diff mission-diff-large" : "mission-diff"}>
      <div className="h">
        <MissionIcon name="file-diff" className="mission-icon-small" />
        <span>{file}</span>
        <b className="mission-add">+{additions}</b>
        <b className="mission-del">-{deletions}</b>
      </div>
      <pre>
        {lines
          .map((line, lineIndex) => ({ id: `${lineIndex}:${line}`, line }))
          .map(({ id, line }) => {
            const kind = line.startsWith("+")
              ? "a"
              : line.startsWith("-")
                ? "r"
                : line.startsWith("@@")
                  ? "h"
                  : "";
            return (
              <span key={id} className={kind}>
                {line || " "}
              </span>
            );
          })}
      </pre>
    </div>
  );
}

function previewDefaultSize(state: MissionArtifactPreviewState): { width: number; height: number } {
  if (state.status !== "ready") return { width: 640, height: 300 };
  switch (state.preview.type) {
    case "scene":
      return { width: 960, height: 480 };
    case "window":
      return { width: 560, height: 330 };
    case "table":
      return { width: 640, height: 300 };
    case "swatch":
      return { width: 470, height: 300 };
    case "phone":
      return { width: 300, height: 300 };
    case "focusLog":
      return { width: 440, height: 190 };
    case "cacheReport":
      return { width: 470, height: 330 };
    case "document":
      return { width: 470, height: 300 };
    case "diff":
      return { width: 640, height: 260 };
    default:
      return { width: 640, height: 360 };
  }
}

type MissionArtifactPreviewProps = {
  readonly state: MissionArtifactPreviewState;
  readonly width: number;
  readonly height: number;
  readonly designWidth?: number | undefined;
  readonly designHeight?: number | undefined;
  readonly fill?: boolean;
  /** Shows the content at its own size instead of scaling a fixed-size sheet to the box. */
  readonly natural?: boolean;
  readonly className?: string | undefined;
};

export function MissionArtifactPreview(props: MissionArtifactPreviewProps) {
  const { state, width, height, fill = false, className } = props;
  if (state.status === "idle" || state.status === "loading") {
    return (
      <div
        className={classNames("mission-preview mission-preview-wait", className)}
        style={{ width: fill ? "100%" : width, height: fill ? "100%" : height }}
        aria-busy={state.status === "loading"}
      >
        {state.status === "loading" ? "Loading" : null}
      </div>
    );
  }
  if (state.status === "unavailable") {
    return (
      <div
        className={classNames("mission-preview mission-preview-unavailable", className)}
        style={{ width: fill ? "100%" : width, height: fill ? "100%" : height }}
      >
        {state.reason}
      </div>
    );
  }
  return (
    <ArtifactPreviewBody
      state={state}
      width={width}
      height={height}
      designWidth={props.designWidth}
      designHeight={props.designHeight}
      fill={fill}
      natural={props.natural === true}
      className={className}
    />
  );
}

/** A card draws the thumbnail. A full view holds its size with it until the original is ready. */
function ImagePreview({
  url,
  alt,
  small,
}: {
  readonly url: string;
  readonly alt: string;
  readonly small: boolean;
}) {
  const thumb = useThumb(small ? url : null, "image");
  if (small && thumb === null) return null;
  const known = small ? null : knownThumb(url);
  return (
    <img
      className="mission-image-preview"
      src={small && thumb !== null && thumb !== "failed" ? thumb.src : url}
      alt={alt}
      decoding="async"
      {...(known
        ? {
            width: known.width,
            height: known.height,
            style: { background: `center / contain no-repeat url("${known.src}")` },
          }
        : {})}
    />
  );
}

function ArtifactPreviewBody({
  state,
  width,
  height,
  designWidth,
  designHeight,
  fill = false,
  natural = false,
  className,
}: MissionArtifactPreviewProps & {
  readonly state: Extract<MissionArtifactPreviewState, { readonly status: "ready" }>;
}) {
  const preview = state.preview;
  const defaults = previewDefaultSize(state);
  const dw = designWidth ?? defaults.width;
  const dh = designHeight ?? defaults.height;
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const [fillBox, setFillBox] = useState<{
    readonly width: number;
    readonly height: number;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the preview content scaled to the measured fill container
  useLayoutEffect(() => {
    if (!fill) return;
    const node = containerRef.current;
    if (node === null) return;
    return observeResize(node, (entries) => {
      const entry = entries[0];
      if (!entry) return;
      const next = { width: entry.contentRect.width, height: entry.contentRect.height };
      if (next.width === 0 || next.height === 0) return;
      setFillBox((current) =>
        current !== null && current.width === next.width && current.height === next.height
          ? current
          : next,
      );
    });
  }, [fill]);
  const scaleWidth = fill ? (fillBox?.width ?? width) : width;
  const scaleHeight = fill ? (fillBox?.height ?? height) : height;
  const scale = fill
    ? Math.max(scaleWidth / dw, scaleHeight / dh)
    : Math.min(scaleWidth / dw, scaleHeight / dh);
  const designLeft = fill ? (scaleWidth - dw * scale) / 2 : 0;
  const designTop = fill ? (scaleHeight - dh * scale) / 2 : 0;
  let content: ReactNode = null;

  switch (preview.type) {
    case "scene":
      content = <MeridianPreview weather={preview.weather} menuOpen={false} menuLabel={null} />;
      break;
    case "window":
      content = (
        <div className="mission-window-preview">
          <div className="mission-window-body">
            <MeridianPreview
              weather={preview.weather}
              menuOpen={preview.weatherMenuOpen}
              menuLabel={preview.weatherMenuLabel}
            />
          </div>
        </div>
      );
      break;
    case "table":
      content = (
        <TablePreview
          variant={preview.variant}
          big={preview.big}
          headers={preview.headers}
          rows={preview.rows}
        />
      );
      break;
    case "swatch":
      content = <SwatchPreview ok={preview.ok} rows={preview.rows} />;
      break;
    case "phone":
      content = <PhonePreview {...preview} />;
      break;
    case "focusLog":
      content = <FocusLogPreview lines={preview.lines} />;
      break;
    case "cacheReport":
      content = <CacheReportPreview quote={preview.quote} bars={preview.bars} />;
      break;
    case "document":
      content = <DocumentPreview title={preview.title} paragraphs={preview.paragraphs} />;
      break;
    case "html":
      content = (
        <div
          className="mission-html-preview"
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(preview.html) }}
        />
      );
      break;
    case "diff":
      content = (
        <DiffBlock
          file={preview.file}
          additions={preview.additions}
          deletions={preview.deletions}
          lines={preview.lines}
        />
      );
      break;
    case "text":
      content = <pre className="mission-text-preview">{preview.text}</pre>;
      break;
    case "image":
      content = <ImagePreview url={preview.url} alt={preview.alt ?? ""} small={!natural} />;
      break;
    case "link":
      content = (
        <div className="mission-link-preview">
          <a href={preview.url} target="_blank" rel="noreferrer">
            {preview.title ?? preview.url}
          </a>
          <span>{preview.url}</span>
        </div>
      );
      break;
  }
  if (natural)
    return (
      <div className={classNames("mission-preview mission-preview-natural", className)}>
        {content}
      </div>
    );
  return (
    <span
      ref={containerRef}
      className={classNames("mission-preview", className)}
      style={
        fill
          ? { width: "100%", height: "100%" }
          : { width, height, display: "block", position: "relative", overflow: "hidden" }
      }
    >
      <span
        className="mission-preview-design"
        style={{
          width: dw,
          height: dh,
          left: designLeft,
          top: designTop,
          transform: `scale(${scale})`,
        }}
      >
        {content}
      </span>
    </span>
  );
}

export { ICON_COMPONENTS };

export function MissionProjectMark({
  project,
  environmentId,
  size,
}: {
  readonly project: { readonly id: string; readonly name: string } | null;
  readonly environmentId: string;
  readonly size: number;
}) {
  const live = useMissionMode() === "live";
  const known = useProjects().find(
    (entry) => entry.id === project?.id && entry.environmentId === environmentId,
  );
  if (project === null) return <MissionIcon name="folder" />;
  if (live && known)
    return <ProjectFavicon project={known} className={size > 16 ? "size-4.5" : "size-4"} />;
  if (project.id === "t3code")
    return <img src="/favicon-32x32.png" width={size} height={size} alt="" />;
  return (
    <span
      className={`mission-pj ${project.id === "server" ? "mission-pj-server" : ""}`}
      style={{ width: size, height: size, fontSize: size * 0.52 }}
    >
      {project.name.slice(0, 1)}
    </span>
  );
}
