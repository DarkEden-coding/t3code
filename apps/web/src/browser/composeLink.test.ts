import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { DEFAULT_CLIENT_SETTINGS, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";

import { insertComposeLink } from "./composeLink";

const environmentId = EnvironmentId.make("environment-compose");
const owner = scopeThreadRef(environmentId, ThreadId.make("thread-owner"));
const other = scopeThreadRef(environmentId, ThreadId.make("thread-other"));
const board = "https://board.example.ts.net:8767";
const link = (text: string, origin = "http://127.0.0.1:8767") => ({
  origin,
  url: `t3-compose:?text=${encodeURIComponent(text)}`,
});
const promptOf = (threadRef: typeof owner) =>
  useComposerDraftStore.getState().draftsByThreadKey[scopedThreadKey(threadRef)]?.prompt;

beforeEach(() => {
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, browserComposeLinkOrigins: [board] });
  useComposerDraftStore.setState({ draftsByThreadKey: {} });
});

describe("insertComposeLink", () => {
  it("appends to the owning thread's draft when its composer isn't open", () => {
    useComposerDraftStore.getState().setPrompt(owner, "Looking at");
    insertComposeLink(owner, link("Re LIN-D009 (Ship rc.4?): "));
    insertComposeLink(owner, link("and LIN-D010", board));

    expect(promptOf(owner)).toBe("Looking at Re LIN-D009 (Ship rc.4?): and LIN-D010");
    expect(promptOf(other)).toBeUndefined();
  });

  it("hands the text to the owning thread's open composer", () => {
    const ownerComposer = vi.fn(() => true);
    const otherComposer = vi.fn(() => true);
    const store = useComposerDraftStore.getState();
    const releaseOwner = store.setTextInsertionHandler(owner, ownerComposer);
    const releaseOther = store.setTextInsertionHandler(other, otherComposer);

    insertComposeLink(owner, link("Re LIN-D009: "));

    expect(ownerComposer).toHaveBeenCalledWith("Re LIN-D009: ");
    expect(otherComposer).not.toHaveBeenCalled();
    expect(promptOf(owner)).toBeUndefined();
    releaseOwner?.();
    releaseOther?.();
  });

  it("ignores links from origins that aren't loopback or listed", () => {
    insertComposeLink(owner, link("hi", "https://other.example.ts.net:8767"));
    insertComposeLink(owner, { origin: board, url: "t3-compose:?text=" });

    expect(promptOf(owner)).toBeUndefined();
  });
});
