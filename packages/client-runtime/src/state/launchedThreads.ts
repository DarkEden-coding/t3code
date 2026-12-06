import { isListedThreadLineage } from "@t3tools/contracts";

import { scopedThreadKey } from "../environment/scoped.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import { resolveThreadListRowStatus, type ThreadListRowStatusInput } from "./threadStatus.ts";

export type LaunchedThreadShell = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "lineage"
  | "launchedBy"
  | "delegatedFrom"
  | "archivedAt"
  | "settledOverride"
  | "settledAt"
  | "createdAt"
  | "updatedAt"
>;

/** How a launched thread reads in its launcher's block. */
export type LaunchedThreadState = "needs-you" | "working" | "waiting" | "done" | "failed";

/** How a launched thread reads under the pinned thread that launched it. */
export function classifyLaunchedThread(thread: ThreadListRowStatusInput): LaunchedThreadState {
  switch (resolveThreadListRowStatus(thread)) {
    case "approval":
    case "input":
    case "request":
      return "needs-you";
    case "preparing":
    case "working":
      return "working";
    case "failed":
    case "limited":
      return "failed";
    case "ready":
      return "done";
    default:
      return "waiting";
  }
}

export interface LaunchedThreadNode<T> {
  readonly thread: T;
  readonly state: LaunchedThreadState;
  /** The threads this one launched, live first. Threads that need you are not here. */
  readonly children: ReadonlyArray<LaunchedThreadNode<T>>;
}

export interface LaunchedThreadGroup<T> {
  /** Threads at any depth below the root that need you, newest first. */
  readonly needsYou: ReadonlyArray<T>;
  /** Unsettled direct children that don't need you, newest launch first. */
  readonly live: ReadonlyArray<LaunchedThreadNode<T>>;
  /** Settled direct children, most recently settled first. */
  readonly settled: ReadonlyArray<LaunchedThreadNode<T>>;
  readonly counts: Readonly<Record<Exclude<LaunchedThreadState, "needs-you">, number>>;
  /** Every thread shown in the block, for hiding them from the regular list. */
  readonly memberKeys: ReadonlySet<string>;
}

const threadKey = (thread: Pick<LaunchedThreadShell, "environmentId" | "id">) =>
  scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id });

/**
 * The thread that launched this one, as a scoped key: an agent in the same environment
 * (`launchedBy`), or, for a linked environment's delegated task, its parent there.
 */
export function launcherKey(thread: LaunchedThreadShell): string | null {
  if (!isListedThreadLineage(thread.lineage)) return null;
  if (thread.launchedBy != null) {
    return scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.launchedBy });
  }
  return thread.delegatedFrom == null ? null : scopedThreadKey(thread.delegatedFrom);
}

const isSettled = (thread: LaunchedThreadShell) => thread.settledOverride === "settled";
const newestLaunchFirst = (left: LaunchedThreadShell, right: LaunchedThreadShell) =>
  right.createdAt.localeCompare(left.createdAt);
const newestSettledFirst = (left: LaunchedThreadShell, right: LaunchedThreadShell) =>
  (right.settledAt ?? right.updatedAt).localeCompare(left.settledAt ?? left.updatedAt);

/**
 * The launched-thread block for each root (pinned) thread. Membership follows launches to any
 * depth, guarding against cycles. A root is never part of another root's block.
 */
export function groupLaunchedThreads<T extends LaunchedThreadShell>(input: {
  readonly threads: ReadonlyArray<T>;
  readonly roots: ReadonlyArray<T>;
  readonly classify: (thread: T) => LaunchedThreadState;
}): ReadonlyMap<string, LaunchedThreadGroup<T>> {
  const rootKeys = new Set(input.roots.map(threadKey));
  const childrenByLauncher = new Map<string, T[]>();
  for (const thread of input.threads) {
    if (thread.archivedAt !== null) continue;
    const launcher = launcherKey(thread);
    if (launcher === null || launcher === threadKey(thread) || rootKeys.has(threadKey(thread))) {
      continue;
    }
    const siblings = childrenByLauncher.get(launcher);
    if (siblings) siblings.push(thread);
    else childrenByLauncher.set(launcher, [thread]);
  }

  const groups = new Map<string, LaunchedThreadGroup<T>>();
  for (const root of input.roots) {
    const rootKey = threadKey(root);
    const memberKeys = new Set<string>();
    const needsYou: T[] = [];
    const visit = (launcher: string): LaunchedThreadNode<T>[] => {
      const nodes: LaunchedThreadNode<T>[] = [];
      for (const thread of childrenByLauncher.get(launcher) ?? []) {
        const key = threadKey(thread);
        if (key === rootKey || memberKeys.has(key)) continue;
        memberKeys.add(key);
        const state = input.classify(thread);
        const children = visit(key);
        if (state === "needs-you" && !isSettled(thread)) needsYou.push(thread);
        else nodes.push({ thread, state, children });
      }
      return nodes.sort(
        (left, right) =>
          Number(isSettled(left.thread)) - Number(isSettled(right.thread)) ||
          newestLaunchFirst(left.thread, right.thread),
      );
    };
    const direct = visit(rootKey);
    if (memberKeys.size === 0) continue;
    const live = direct.filter((node) => !isSettled(node.thread));
    const counts = { working: 0, waiting: 0, done: 0, failed: 0 };
    for (const node of live) if (node.state !== "needs-you") counts[node.state] += 1;
    groups.set(rootKey, {
      needsYou: needsYou.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
      live,
      settled: direct
        .filter((node) => isSettled(node.thread))
        .sort((left, right) => newestSettledFirst(left.thread, right.thread)),
      counts,
      memberKeys,
    });
  }
  return groups;
}
