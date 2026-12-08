/**
 * Compose links (`t3-compose:?text=...`) let a trusted page in the browser panel put text in the
 * owning thread's composer when the user clicks one. They never send and never leave the app.
 */
export const COMPOSE_LINK_PROTOCOL = "t3-compose:";
export const COMPOSE_LINK_TEXT_LIMIT = 2_000;
/** Generous bound on the raw href: percent-encoding can take 9 bytes per character. */
export const COMPOSE_LINK_URL_LIMIT = 32_768;

const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);
// Plain text: tabs and line breaks are fine, other control characters are not.
const DISALLOWED_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;

export const isComposeLinkUrl = (url: string): boolean =>
  url.slice(0, COMPOSE_LINK_PROTOCOL.length).toLowerCase() === COMPOSE_LINK_PROTOCOL;

/** The text a compose link carries, or null when the link is not one T3 Code accepts. */
export function parseComposeLinkText(url: string): string | null {
  if (url.length > COMPOSE_LINK_URL_LIMIT || !isComposeLinkUrl(url)) return null;
  const text = URL.parse(url)?.searchParams.get("text");
  if (!text || text.length > COMPOSE_LINK_TEXT_LIMIT || DISALLOWED_CHARACTERS.test(text)) {
    return null;
  }
  return text.trim().length === 0 ? null : text;
}

/** `http://host:port` form of a user-entered origin, or null when it isn't an http(s) origin. */
function normalizeComposeLinkOrigin(value: string): string | null {
  const url = URL.parse(value.trim());
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) return null;
  return url.origin;
}

/** The valid origins in a comma- or space-separated list, normalized and without repeats. */
export function parseComposeLinkOrigins(value: string): ReadonlyArray<string> {
  const origins = value.split(/[\s,]+/u).map(normalizeComposeLinkOrigin);
  return [...new Set(origins.filter((origin) => origin !== null))];
}

/** Loopback pages are trusted by default; anything else must be listed exactly. */
export function isTrustedComposeLinkOrigin(
  origin: string,
  trustedOrigins: ReadonlyArray<string>,
): boolean {
  const normalized = normalizeComposeLinkOrigin(origin);
  if (normalized === null) return false;
  if (LOOPBACK_HOSTNAMES.has(new URL(normalized).hostname)) return true;
  return trustedOrigins.some((trusted) => normalizeComposeLinkOrigin(trusted) === normalized);
}
