import type {
  LaunchedThreadGroup,
  LaunchedThreadNode,
  LaunchedThreadState,
} from "@t3tools/client-runtime/state/launched-threads";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  resolveSettledThreadTimestamp,
  resolveThreadActivityTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import { useGT, useMessages } from "gt-react-native";
import { memo, useState } from "react";
import { Pressable, View } from "react-native";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { relativeTime } from "../../lib/time";

const STATE_SYMBOL: Record<
  LaunchedThreadState,
  { readonly name: AppSymbolName; readonly tint: string }
> = {
  "needs-you": { name: "questionmark.bubble", tint: "accent-adaptive-indigo-600-300" },
  working: { name: "circle.dashed", tint: "accent-adaptive-sky-600-400" },
  waiting: { name: "circle.dashed.inset.filled", tint: "accent-foreground-muted" },
  done: { name: "checkmark.circle", tint: "accent-adaptive-emerald-700-300" },
  failed: { name: "exclamationmark.circle", tint: "accent-danger-foreground" },
};

type Thread = EnvironmentThreadShell;

const keyOf = (thread: Thread) => `${thread.environmentId}:${thread.id}`;

/**
 * Under a pinned card: a summary of the threads it launched, opening into 44pt rows.
 * Threads that need you are inset cards above it, so the summary leaves them out.
 */
export const ThreadListV2LaunchedBlock = memo(function ThreadListV2LaunchedBlock(props: {
  readonly group: LaunchedThreadGroup<Thread>;
  readonly expanded: boolean;
  readonly rootKey: string;
  readonly pane: "screen" | "sidebar";
  readonly selectedThreadKey: string | null;
  readonly onToggle: (rootKey: string) => void;
  readonly onSelectThread: (thread: Thread) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [settledOpen, setSettledOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const { group } = props;
  const inset = props.pane === "sidebar" ? "px-3" : "px-5";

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
  const doneToggle = group.live.length > 0 && group.done.length > 0;
  const settledToggle = group.live.length + group.done.length > 0 && group.settled.length > 0;

  const renderNode = (node: LaunchedThreadNode<Thread>, depth: number, settled: boolean) => {
    const thread = node.thread;
    const key = keyOf(thread);
    const expanded = expandedKeys.has(key);
    const symbol = STATE_SYMBOL[node.state];
    const timestamp = settled
      ? resolveSettledThreadTimestamp(thread)
      : resolveThreadActivityTimestamp(thread);
    return (
      <View key={key}>
        <View className="min-h-11 flex-row items-center" style={{ paddingLeft: 12 + depth * 16 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: props.selectedThreadKey === key }}
            className={cn(
              "min-h-11 flex-1 flex-row items-center gap-2.5 rounded-lg pr-2",
              props.selectedThreadKey === key && "bg-row-hover",
            )}
            onPress={() => props.onSelectThread(thread)}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <SymbolView name={symbol.name} size={14} tintColorClassName={symbol.tint} />
            <Text
              numberOfLines={1}
              className={cn(
                "flex-1 text-sm",
                settled || node.state === "done" ? "text-foreground-muted" : "text-foreground",
              )}
            >
              {thread.title}
            </Text>
            <Text className="text-xs text-foreground-muted">
              {relativeTime(timestamp ?? thread.createdAt, undefined, m)}
            </Text>
          </Pressable>
          {node.children.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Threads launched by ${{ title: thread.title }}`}
              accessibilityState={{ expanded }}
              className="size-11 items-center justify-center"
              onPress={() =>
                setExpandedKeys((current) => {
                  const next = new Set(current);
                  if (!next.delete(key)) next.add(key);
                  return next;
                })
              }
            >
              <SymbolView
                name="chevron.right"
                size={11}
                tintColorClassName="accent-foreground-muted"
                style={{ transform: [{ rotate: expanded ? "90deg" : "0deg" }] }}
              />
            </Pressable>
          ) : null}
        </View>
        {expanded
          ? node.children.map((child) =>
              renderNode(child, depth + 1, settled || child.thread.settledOverride === "settled"),
            )
          : null}
      </View>
    );
  };

  const doneShown = props.expanded && (doneOpen || !doneToggle) ? group.done : [];
  const settledShown =
    props.expanded && (settledOpen || !settledToggle) ? group.settled.slice(0, 10) : [];

  const shelfToggle = (shelf: {
    readonly expanded: boolean;
    readonly onToggle: () => void;
    readonly label: string;
  }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: shelf.expanded }}
      className="min-h-11 flex-row items-center gap-1.5 pl-3"
      onPress={shelf.onToggle}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <SymbolView
        name="chevron.right"
        size={10}
        tintColorClassName="accent-foreground-muted"
        style={{ transform: [{ rotate: shelf.expanded ? "90deg" : "0deg" }] }}
      />
      <Text className="text-xs text-foreground-muted">{shelf.label}</Text>
    </Pressable>
  );

  return (
    <View className={cn("pb-1", inset)}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: props.expanded }}
        className="min-h-11 flex-row items-center gap-1.5 pl-3"
        onPress={() => props.onToggle(props.rootKey)}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
      >
        <SymbolView
          name="chevron.right"
          size={11}
          tintColorClassName="accent-foreground-muted"
          style={{ transform: [{ rotate: props.expanded ? "90deg" : "0deg" }] }}
        />
        <Text numberOfLines={1} className="flex-1 text-xs text-foreground-muted">
          {parts.join(" · ")}
        </Text>
      </Pressable>
      {props.expanded ? group.live.map((node) => renderNode(node, 0, false)) : null}
      {props.expanded && doneToggle
        ? shelfToggle({
            expanded: doneOpen,
            onToggle: () => setDoneOpen((value) => !value),
            label: gt({
              context: "launched threads that finished",
            })`${{ count: group.done.length }} done`,
          })
        : null}
      {doneShown.map((node) => renderNode(node, 0, false))}
      {props.expanded && settledToggle
        ? shelfToggle({
            expanded: settledOpen,
            onToggle: () => setSettledOpen((value) => !value),
            label: gt`${{ count: group.settled.length }} settled`,
          })
        : null}
      {settledShown.map((node) => renderNode(node, 0, true))}
    </View>
  );
});
