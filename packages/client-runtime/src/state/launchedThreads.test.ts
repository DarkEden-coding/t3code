import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  groupLaunchedThreads,
  launcherKey,
  type LaunchedThreadShell,
  type LaunchedThreadState,
} from "./launchedThreads.ts";

const LOCAL = EnvironmentId.make("local");
const MAC = EnvironmentId.make("mac");

type TestThread = LaunchedThreadShell & { readonly state: LaunchedThreadState };

function thread(id: string, overrides: Partial<TestThread> = {}): TestThread {
  return {
    environmentId: LOCAL,
    id: ThreadId.make(id),
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: ThreadId.make(id),
    },
    delegatedFrom: null,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    createdAt: "2026-12-03T10:00:00.000Z",
    updatedAt: "2026-12-03T10:00:00.000Z",
    latestUserMessageAt: null,
    latestRun: null,
    state: "working",
    ...overrides,
  };
}

const launched = (id: string, by: string, overrides: Partial<TestThread> = {}) =>
  thread(id, { launchedBy: ThreadId.make(by), ...overrides });

function group(threads: TestThread[], rootIds: string[]) {
  return groupLaunchedThreads({
    threads,
    roots: threads.filter((candidate) => rootIds.includes(candidate.id)),
    classify: (candidate) => candidate.state,
  });
}

describe("launcherKey", () => {
  it("prefers launchedBy and falls back to a delegated task's parent elsewhere", () => {
    expect(launcherKey(launched("child", "mega"))).toBe("local:mega");
    expect(
      launcherKey(
        thread("task", {
          delegatedFrom: { environmentId: MAC, threadId: ThreadId.make("mac-parent"), title: "" },
        }),
      ),
    ).toBe("mac:mac-parent");
    expect(launcherKey(thread("alone"))).toBeNull();
  });

  it("ignores subagents, which live inside their parent", () => {
    expect(
      launcherKey(
        launched("sub", "mega", {
          lineage: {
            parentThreadId: ThreadId.make("mega"),
            relationshipToParent: "subagent",
            rootThreadId: ThreadId.make("mega"),
          },
        }),
      ),
    ).toBeNull();
  });
});

describe("groupLaunchedThreads", () => {
  it("surfaces threads that need you, counts the rest, and folds settled ones", () => {
    const groups = group(
      [
        thread("mega"),
        launched("ocr", "mega", { createdAt: "2026-12-03T11:00:00.000Z" }),
        launched("factory", "mega", { state: "waiting" }),
        launched("work-graph", "mega", { state: "needs-you" }),
        launched("demo", "mega", {
          state: "done",
          settledOverride: "settled",
          settledAt: "2026-12-03T12:00:00.000Z",
        }),
        thread("unrelated"),
      ],
      ["mega"],
    );
    const mega = groups.get("local:mega")!;
    expect(mega.needsYou.map((entry) => entry.id)).toEqual(["work-graph"]);
    expect(mega.live.map((node) => node.thread.id)).toEqual(["ocr", "factory"]);
    expect(mega.settled.map((node) => node.thread.id)).toEqual(["demo"]);
    expect(mega.counts).toEqual({ working: 1, waiting: 1, done: 0, failed: 0 });
    expect([...mega.memberKeys].toSorted()).toEqual([
      "local:demo",
      "local:factory",
      "local:ocr",
      "local:work-graph",
    ]);
  });

  it("splits done from live and orders each shelf by latest action", () => {
    const at = (hour: number) => `2026-12-03T${hour}:00:00.000Z`;
    const groups = group(
      [
        thread("mega"),
        launched("old-working", "mega", { createdAt: at(15), updatedAt: at(11) }),
        launched("new-waiting", "mega", { state: "waiting", latestUserMessageAt: at(14) }),
        launched("old-done", "mega", { state: "done", updatedAt: at(12) }),
        launched("new-done", "mega", { state: "done", updatedAt: at(13) }),
        launched("old-settled", "mega", { settledOverride: "settled", settledAt: at(16) }),
        launched("new-settled", "mega", { settledOverride: "settled", settledAt: at(17) }),
      ],
      ["mega"],
    );
    const mega = groups.get("local:mega")!;
    const ids = (nodes: typeof mega.live) => nodes.map((node) => node.thread.id);
    expect(ids(mega.live)).toEqual(["new-waiting", "old-working"]);
    expect(ids(mega.done)).toEqual(["new-done", "old-done"]);
    expect(ids(mega.settled)).toEqual(["new-settled", "old-settled"]);
    expect(mega.counts).toEqual({ working: 1, waiting: 1, done: 2, failed: 0 });
  });

  it("nests depth 2 and lifts a grandchild that needs you to the root", () => {
    const groups = group(
      [
        thread("mega"),
        launched("release-lead", "mega", { state: "done" }),
        launched("verify-949", "release-lead", { state: "done", settledOverride: "settled" }),
        launched("tier-1", "release-lead", { state: "needs-you" }),
      ],
      ["mega"],
    );
    const mega = groups.get("local:mega")!;
    expect(mega.needsYou.map((entry) => entry.id)).toEqual(["tier-1"]);
    expect(mega.done[0]?.children.map((node) => node.thread.id)).toEqual(["verify-949"]);
    expect(mega.counts.done).toBe(1);
  });

  it("survives launch cycles and keeps other roots out of the block", () => {
    const groups = group(
      [
        launched("mega", "loop"),
        launched("loop", "mega"),
        launched("pinned-child", "mega"),
        archivedChild(),
      ],
      ["mega", "pinned-child"],
    );
    expect(groups.get("local:mega")?.live.map((node) => node.thread.id)).toEqual(["loop"]);
    expect(groups.has("local:pinned-child")).toBe(false);
  });

  it("has no block for a root that launched nothing", () => {
    expect(group([thread("mega")], ["mega"]).size).toBe(0);
  });
});

function archivedChild() {
  return launched("archived", "mega", { archivedAt: "2026-12-03T12:00:00.000Z" });
}
