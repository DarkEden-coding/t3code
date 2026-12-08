import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  LaunchedThreadGroup,
  LaunchedThreadNode,
  LaunchedThreadState,
} from "@t3tools/client-runtime/state/launched-threads";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveSettledThreadTimestamp,
  resolveThreadActivityTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import type { ContextMenuSource, ScopedThreadRef } from "@t3tools/contracts";
import { ChevronRightIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState, type MouseEvent as ReactMouseEvent } from "react";
import * as Schema from "effect/Schema";

import { contextMenuSourceOf } from "../../contextMenuSource";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { resolveWorkingStartedAt } from "../Sidebar.logic";
import { RelativeTimeLabel, TopStatusIcon, WorkingDuration } from "./SidebarThreadRow";

const COLLAPSED_KEY = "t3code:sidebar:launched-collapsed";
const SETTLED_ROW_LIMIT = 10;
const CollapsedSchema = Schema.Record(Schema.String, Schema.Boolean);

const STATE_ICON = {
  "needs-you": { icon: "input", className: "text-indigo-600 dark:text-indigo-300" },
  working: { icon: "working", className: "text-info-foreground" },
  waiting: { icon: "waiting", className: "text-muted-foreground" },
  done: { icon: "done", className: "text-success-foreground" },
  failed: { icon: "failed", className: "text-error-foreground" },
} as const satisfies Record<LaunchedThreadState, { icon: string; className: string }>;

type Thread = EnvironmentThreadShell;

const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/**
 * Under a pinned card: what the threads it launched are doing, as a summary that opens a list.
 * Threads that need you render above this as inset cards, so the summary leaves them out.
 */
export function SidebarLaunchedThreads(props: {
  rootKey: string;
  group: LaunchedThreadGroup<Thread>;
  routeThreadKey: string | null;
  onOpen: (threadRef: ScopedThreadRef) => void;
  onContextMenu: (
    threadRef: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const [collapsed, setCollapsed] = useLocalStorage(COLLAPSED_KEY, {}, CollapsedSchema);
  const [settledOpen, setSettledOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const { group, rootKey } = props;
  const open = collapsed[rootKey] !== true;
  const stripId = `launched:${rootKey}`;

  const { working, waiting, done, failed } = group.counts;
  const parts = [
    working > 0 ? gt`${{ count: working }} working` : null,
    waiting > 0 ? gt`${{ count: waiting }} waiting` : null,
    done > 0 ? gt({ context: "launched threads that finished" })`${{ count: done }} done` : null,
    failed > 0 ? gt`${{ count: failed }} failed` : null,
  ].filter((part) => part !== null);
  if (parts.length === 0 && group.settled.length > 0) {
    parts.push(gt`${{ count: group.settled.length }} settled`);
  }
  if (parts.length === 0) return null;

  const toggleExpanded = (key: string) =>
    setExpandedKeys((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const renderNode = (node: LaunchedThreadNode<Thread>, depth: number, settled: boolean) => {
    const thread = node.thread;
    const key = keyOf(thread);
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const expanded = expandedKeys.has(key);
    const status = STATE_ICON[node.state];
    const handleContextMenu = (event: ReactMouseEvent) => {
      event.preventDefault();
      props.onContextMenu(ref, { x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
    };
    return (
      <div key={key}>
        <div className="flex items-center" style={{ paddingInlineStart: `${1.25 + depth}rem` }}>
          {node.children.length > 0 ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={gt`Threads launched by ${{ title: thread.title }}`}
              onClick={() => toggleExpanded(key)}
              className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
            >
              <ChevronRightIcon
                aria-hidden
                className={cn("size-3.5 transition-transform", expanded && "rotate-90")}
              />
            </button>
          ) : (
            <span className="size-5 shrink-0" />
          )}
          <button
            type="button"
            data-sidebar-row={`${stripId}:${key}`}
            data-sidebar-parent={stripId}
            data-testid="sidebar-launched-row"
            aria-current={props.routeThreadKey === key ? "page" : undefined}
            onClick={() => props.onOpen(ref)}
            onContextMenu={handleContextMenu}
            className={cn(
              "flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md pe-2.5 ps-1 text-start text-sm outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              props.routeThreadKey === key && "bg-sidebar-row-active",
            )}
          >
            <TopStatusIcon icon={status.icon} className={cn("size-3.5", status.className)} />
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                (settled || node.state === "done") && "text-secondary-label",
              )}
            >
              {thread.title}
            </span>
            {node.children.length > 0 ? (
              <span className="shrink-0 text-xs text-secondary-label tabular-nums">
                {node.children.length}
              </span>
            ) : null}
            <span className="shrink-0 text-xs text-secondary-label tabular-nums">
              {settled ? (
                <RelativeTimeLabel timestamp={resolveSettledThreadTimestamp(thread)} />
              ) : node.state === "working" ? (
                <WorkingDuration
                  environmentId={thread.environmentId}
                  startedAt={resolveWorkingStartedAt(thread)}
                />
              ) : (
                <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
              )}
            </span>
          </button>
        </div>
        {expanded
          ? node.children.map((child) =>
              renderNode(child, depth + 1, settled || child.thread.settledOverride === "settled"),
            )
          : null}
      </div>
    );
  };

  // Collapsed, the open thread still shows, like the shelves below.
  const routeOnly = (nodes: ReadonlyArray<LaunchedThreadNode<Thread>>) =>
    nodes.filter((node) => keyOf(node.thread) === props.routeThreadKey);
  const live = open ? group.live : routeOnly(group.live);
  // With nothing live, the summary already reads "N done", so opening it lists them.
  const doneToggle = group.live.length > 0 && group.done.length > 0;
  const doneShown = open && (doneOpen || !doneToggle) ? group.done : routeOnly(group.done);
  // With nothing unsettled, the summary already reads "N settled", so opening it lists them.
  const settledToggle = group.live.length + group.done.length > 0 && group.settled.length > 0;
  const settled =
    open && (settledOpen || !settledToggle) ? group.settled : routeOnly(group.settled);
  const settledShown = settled.slice(0, SETTLED_ROW_LIMIT);

  const shelfToggle = (shelf: {
    name: "done" | "settled";
    expanded: boolean;
    onToggle: () => void;
    label: string;
  }) => (
    <button
      type="button"
      data-sidebar-row={`${stripId}:${shelf.name}`}
      data-sidebar-parent={stripId}
      aria-expanded={shelf.expanded}
      onClick={shelf.onToggle}
      className="flex h-7 w-full cursor-pointer items-center gap-1 rounded-md ps-6 pe-2.5 text-start text-xs text-secondary-label outline-none hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <ChevronRightIcon
        aria-hidden
        className={cn("size-3 shrink-0 transition-transform", shelf.expanded && "rotate-90")}
      />
      {shelf.label}
    </button>
  );

  return (
    <li className="list-none" data-testid="sidebar-launched-threads">
      <button
        type="button"
        data-sidebar-row={stripId}
        data-sidebar-parent={rootKey}
        aria-expanded={open}
        onClick={() => setCollapsed((current) => ({ ...current, [rootKey]: open }))}
        className="flex h-6 w-full cursor-pointer items-center gap-1 overflow-hidden rounded-md ps-6 pe-2 text-start text-xs whitespace-nowrap text-secondary-label outline-none hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ChevronRightIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
        />
        <span className="truncate tabular-nums">{parts.join(" · ")}</span>
      </button>
      {live.map((node) => renderNode(node, 0, false))}
      {open && doneToggle
        ? shelfToggle({
            name: "done",
            expanded: doneOpen,
            onToggle: () => setDoneOpen((value) => !value),
            label: gt({
              context: "launched threads that finished",
            })`${{ count: group.done.length }} done`,
          })
        : null}
      {doneShown.map((node) => renderNode(node, 0, false))}
      {open && settledToggle
        ? shelfToggle({
            name: "settled",
            expanded: settledOpen,
            onToggle: () => setSettledOpen((value) => !value),
            label: gt`${{ count: group.settled.length }} settled`,
          })
        : null}
      {settledShown.map((node) => renderNode(node, 0, true))}
      {settled.length > settledShown.length ? (
        <div className="h-6 ps-12 text-xs leading-6 text-secondary-label">
          {gt`${{ count: settled.length - settledShown.length }} more in Settled`}
        </div>
      ) : null}
    </li>
  );
}
