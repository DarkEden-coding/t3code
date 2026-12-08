import type { ScopedThreadRef } from "@t3tools/contracts";
import { isTrustedComposeLinkOrigin, parseComposeLinkText } from "@t3tools/shared/composeLink";

import { useComposerDraftStore } from "~/composerDraftStore";
import { getClientSettings } from "~/hooks/useSettings";

/**
 * Puts a clicked `t3-compose:` link's text in the composer of the thread that owns the preview.
 * Both preview runtimes only report trusted clicks; the origin and text are checked here.
 */
export function insertComposeLink(
  threadRef: ScopedThreadRef,
  link: { readonly origin: string; readonly url: string },
): void {
  if (!isTrustedComposeLinkOrigin(link.origin, getClientSettings().browserComposeLinkOrigins)) {
    return;
  }
  const text = parseComposeLinkText(link.url);
  if (text !== null) useComposerDraftStore.getState().insertText(threadRef, text);
}
