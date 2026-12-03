import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { EyeIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { ThreadDetailsSection } from "../chat/ThreadDetailsSection";
import { THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS } from "../chat/threadDetailsPanelStyles";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Switch } from "../ui/switch";
import { threadFocusViewOn, useSetThreadFocusView, useSupportsFocusView } from "./focusViewState";

/** The thread's focus view switch. */
export function ThreadFocusViewPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const threadRef = scopeThreadRef(props.environmentId, props.threadId);
  const supportsFocus = useSupportsFocusView(props.environmentId);
  const shell = useQuietThreadShell(threadRef);
  const setFocusView = useSetThreadFocusView();
  const [focusBusy, setFocusBusy] = useState(false);
  if (!supportsFocus) return null;

  const toggleFocus = async (focusView: boolean) => {
    setFocusBusy(true);
    await setFocusView(threadRef, focusView);
    setFocusBusy(false);
  };

  return (
    <ThreadDetailsSection
      headingId="thread-details-focus-view-heading"
      title={gt({ context: "thread details section" })`Focus view`}
      showHeading={false}
      data-thread-focus-view-panel
    >
      <SharedTooltipTrigger
        render={
          <label
            className={cn(
              "flex h-8 cursor-pointer items-center rounded-lg",
              THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
            )}
            data-testid="thread-focus-view-toggle"
          />
        }
        label={<T>Your messages and replies</T>}
      >
        <EyeIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-xs text-foreground/80">
          <T>Focus view</T>
        </span>
        <Switch
          size="sm"
          checked={threadFocusViewOn(shell)}
          disabled={focusBusy}
          onCheckedChange={(checked) => void toggleFocus(checked)}
        />
      </SharedTooltipTrigger>
    </ThreadDetailsSection>
  );
}
