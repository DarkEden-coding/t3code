import { describe, expect, it } from "vite-plus/test";

import {
  COMPOSE_LINK_TEXT_LIMIT,
  isTrustedComposeLinkOrigin,
  parseComposeLinkOrigins,
  parseComposeLinkText,
} from "./composeLink.ts";

const link = (text: string) => `t3-compose:?text=${encodeURIComponent(text)}`;

describe("parseComposeLinkText", () => {
  it("decodes the text a page encoded", () => {
    const text = "Re LIN-D009 (Ship rc.4 without Kabir's stacks?): ";
    expect(parseComposeLinkText(link(text))).toBe(text);
    expect(parseComposeLinkText("T3-Compose:?text=a+b%0Ac")).toBe("a b\nc");
  });

  it("ignores anything that isn't short plain text in a compose link", () => {
    for (const url of [
      "https://example.com/?text=hi",
      "t3-compose:",
      "t3-compose:?text=",
      "t3-compose:?text=%20%20",
      "t3-compose:?other=hi",
      link("bell\u0007"),
      link("x".repeat(COMPOSE_LINK_TEXT_LIMIT + 1)),
    ]) {
      expect(parseComposeLinkText(url)).toBeNull();
    }
    expect(parseComposeLinkText(link("x".repeat(COMPOSE_LINK_TEXT_LIMIT)))).toHaveLength(
      COMPOSE_LINK_TEXT_LIMIT,
    );
  });
});

describe("isTrustedComposeLinkOrigin", () => {
  it("trusts loopback pages and listed origins only", () => {
    const listed = ["https://box.tail0.ts.net:8767"];
    for (const origin of [
      "http://127.0.0.1:8767",
      "http://localhost:5173",
      "https://[::1]:3000",
      "https://box.tail0.ts.net:8767",
    ]) {
      expect(isTrustedComposeLinkOrigin(origin, listed)).toBe(true);
    }
    for (const origin of [
      "https://box.tail0.ts.net",
      "https://other.tail0.ts.net:8767",
      "http://127.0.0.2:8767",
      "http://localhost.example.com",
      "null",
      "file://",
    ]) {
      expect(isTrustedComposeLinkOrigin(origin, listed)).toBe(false);
    }
  });

  it("reads the setting's comma-separated list as origins", () => {
    expect(
      parseComposeLinkOrigins(
        "https://Box.example.com:8767/board, http://a.test http://a.test/, not a url",
      ),
    ).toEqual(["https://box.example.com:8767", "http://a.test"]);
  });
});
