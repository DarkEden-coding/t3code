// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalTimers:off globalDate:off globalFetch:off
// Launches the built desktop app, opens a page with a `t3-compose:` link in a thread's browser
// panel, clicks the link, and checks the thread's composer got the text. The page's origin is
// listed under "Message box links". With --remote-server, it also pairs the app to a second
// backend and checks that environment's thread, whose tab the desktop renders itself.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";
import { chromium, type Browser, type Locator, type Page } from "playwright-core";

const FIXTURE_DB = NodePath.join(import.meta.dirname, "fixtures/desktop-launch/statev2.sqlite");
const THREAD_TITLE = "Release launch check";
const COMPOSE_TEXT = "Re [desktop] compose link reached the composer";
// A non-loopback address, like a page on another machine: compose links do not trust it by
// default, and a remote environment's tab loads it directly instead of through its tunnel.
const PAGE_HOST = Object.values(NodeOS.networkInterfaces())
  .flat()
  .find((entry) => entry?.family === "IPv4" && !entry.internal)?.address;
if (!PAGE_HOST) throw new Error("This check needs a non-loopback IPv4 address.");
const STEP_TIMEOUT_MS = 60_000;

const { values } = NodeUtil.parseArgs({
  options: {
    executable: { type: "string" },
    app: { type: "string" },
    "artifacts-dir": { type: "string" },
    // The built server entry (apps/server/dist/bin.mjs) to run as the remote environment.
    "remote-server": { type: "string" },
  },
});
const executable = values.executable;
if (!executable)
  throw new Error(
    "Usage: desktop-compose-link-e2e.ts --executable <electron> [--app <dir>] [--artifacts-dir <dir>] [--remote-server <bin.mjs>]",
  );
const artifactsDir = NodePath.resolve(values["artifacts-dir"] ?? "desktop-compose-link-e2e");

const pageServer = NodeHttp.createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  // The link fills the page, so a click anywhere on the guest lands on it.
  response.end(`<!doctype html><title>Compose link</title>
<a id="ref" href="t3-compose:?text=${encodeURIComponent(COMPOSE_TEXT)}"
  style="position:fixed;inset:0;display:block;background:#def">ref</a>`);
});
await new Promise<void>((resolve) => pageServer.listen(0, PAGE_HOST, resolve));
const address = pageServer.address();
if (address === null || typeof address === "string") throw new Error("No page server port.");
const pageOrigin = `http://${PAGE_HOST}:${address.port}`;

const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-compose-link-e2e-"));
const t3Home = NodePath.join(home, "t3");
NodeFS.mkdirSync(NodePath.join(t3Home, "userdata"), { recursive: true });
NodeFS.copyFileSync(FIXTURE_DB, NodePath.join(t3Home, "userdata/statev2.sqlite"));
NodeFS.writeFileSync(
  NodePath.join(t3Home, "userdata/client-settings.json"),
  JSON.stringify({ browserComposeLinkOrigins: [pageOrigin] }),
);

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = NodeHttp.createServer();
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

const startRemoteBackend = async (serverEntry: string) => {
  const remoteHome = NodePath.join(home, "remote");
  NodeFS.mkdirSync(NodePath.join(remoteHome, "userdata"), { recursive: true });
  NodeFS.copyFileSync(FIXTURE_DB, NodePath.join(remoteHome, "userdata/statev2.sqlite"));
  const port = await freePort();
  const env = { ...process.env, T3CODE_TELEMETRY_ENABLED: "false" };
  const server = NodeChildProcess.spawn(
    process.execPath,
    [serverEntry, "serve", "--base-dir", remoteHome, "--port", String(port), "--host", "127.0.0.1"],
    { stdio: ["ignore", "ignore", "inherit"], env },
  );
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (
    !(await fetch(`http://127.0.0.1:${port}/`).then(
      (r) => r.ok,
      () => false,
    ))
  ) {
    if (Date.now() > deadline) throw new Error("The remote backend did not start.");
    await NodeTimersPromises.setTimeout(250);
  }
  const pairing = NodeChildProcess.execFileSync(
    process.execPath,
    [serverEntry, "pair", "--base-dir", remoteHome],
    { encoding: "utf8", env },
  );
  const pairingUrl = /Pairing URL: (\S+)/u.exec(pairing)?.[1];
  if (!pairingUrl) throw new Error(`No pairing URL in:\n${pairing}`);
  const environmentId = NodeFS.readFileSync(
    NodePath.join(remoteHome, "userdata/environment-id"),
    "utf8",
  ).trim();
  return { server, pairingUrl, environmentId };
};

const waitForDevToolsEndpoint = (child: NodeChildProcess.ChildProcess) =>
  new Promise<string>((resolve, reject) => {
    let output = "";
    const onData = (chunk: Buffer) => {
      process.stderr.write(chunk);
      output += chunk.toString();
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
      if (match?.[1]) {
        clearTimeout(timer);
        child.off("exit", onExit);
        resolve(match[1]);
      }
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(timer);
      reject(new Error(`The app exited (code ${code}, signal ${signal}) before DevTools opened.`));
    };
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      reject(new Error(`DevTools did not open within ${STEP_TIMEOUT_MS}ms.`));
    }, STEP_TIMEOUT_MS);
    child.stderr?.on("data", onData);
    child.once("exit", onExit);
  });

const waitForGuestPage = (page: Page, url: string) =>
  page.waitForFunction(
    (url) =>
      [...document.querySelectorAll("webview[data-preview-tab]")].some((element) => {
        const webview = element as HTMLElement & { getURL: () => string; isLoading: () => boolean };
        try {
          return webview.getURL() === url && !webview.isLoading();
        } catch {
          // getURL throws until the guest attaches.
          return false;
        }
      }),
    url,
    { timeout: STEP_TIMEOUT_MS },
  );

// A click sent to the guest's own DevTools target: the page sees a trusted click, and it does
// not pass through the server's CDP relay, so nothing marks it as the agent's.
const clickGuest = async (browserEndpoint: string, url: string) => {
  const httpBase = new URL(browserEndpoint.replace(/^ws:/u, "http:")).origin;
  const targets = (await (await fetch(`${httpBase}/json/list`)).json()) as ReadonlyArray<{
    readonly type: string;
    readonly url: string;
    readonly webSocketDebuggerUrl: string;
  }>;
  const guest = targets.find((target) => target.type === "webview" && target.url === url);
  if (!guest) throw new Error("The browser panel's page has no DevTools target.");
  const socket = new WebSocket(guest.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let lastId = 0;
  const send = (method: string, params: object) =>
    new Promise<void>((resolve) => {
      const id = ++lastId;
      socket.addEventListener("message", function onMessage(event) {
        if (JSON.parse(String(event.data)).id !== id) return;
        socket.removeEventListener("message", onMessage);
        resolve();
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    const button = type === "mouseMoved" ? "none" : "left";
    await send("Input.dispatchMouseEvent", { type, x: 40, y: 40, button, clickCount: 1 });
  }
  socket.close();
};

let step = "launching the app";
let child: NodeChildProcess.ChildProcess | undefined;
let browser: Browser | undefined;
let remote: Awaited<ReturnType<typeof startRemoteBackend>> | undefined;
try {
  if (values["remote-server"]) {
    step = "starting the remote backend";
    remote = await startRemoteBackend(NodePath.resolve(values["remote-server"]));
  }
  child = NodeChildProcess.spawn(
    executable,
    [
      ...(values.app ? [NodePath.resolve(values.app)] : []),
      "--no-sandbox",
      "--remote-debugging-port=0",
    ],
    {
      stdio: ["ignore", "inherit", "pipe"],
      env: {
        ...process.env,
        XDG_CONFIG_HOME: NodePath.join(home, ".config"),
        XDG_DATA_HOME: NodePath.join(home, ".local/share"),
        T3CODE_HOME: t3Home,
        T3CODE_TELEMETRY_ENABLED: "false",
        T3CODE_DISABLE_AUTO_UPDATE: "true",
      },
    },
  );
  const endpoint = await waitForDevToolsEndpoint(child);
  browser = await chromium.connectOverCDP(endpoint, { timeout: STEP_TIMEOUT_MS });
  step = "waiting for the first window";
  const context = browser.contexts()[0];
  if (!context) throw new Error("The app exposed no browser context over DevTools.");
  const page =
    context.pages()[0] ?? (await context.waitForEvent("page", { timeout: STEP_TIMEOUT_MS }));
  const checkThread = async (thread: Locator, label: string) => {
    step = `opening the ${label} thread`;
    await thread.waitFor({ timeout: STEP_TIMEOUT_MS });
    await thread.click();
    await page.locator('[data-testid="composer-editor"]').waitFor({ timeout: STEP_TIMEOUT_MS });

    step = `opening the compose link page in the ${label} thread's browser panel`;
    const address = page.getByRole("textbox", { name: "Search or enter URL" }).first();
    if (!(await address.isVisible())) await page.keyboard.press("Control+Shift+J");
    await address.waitFor({ timeout: STEP_TIMEOUT_MS });
    const url = `${pageOrigin}/${label}`;
    await address.fill(url);
    await address.press("Enter");
    await waitForGuestPage(page, url);

    // Right after the load, as a person would; the server's own page reads happen then.
    step = `clicking the compose link in the ${label} thread`;
    await clickGuest(endpoint, url);

    step = `waiting for the ${label} thread's composer to show the link's text`;
    await page
      .locator('[data-testid="composer-editor"]', { hasText: COMPOSE_TEXT })
      .waitFor({ timeout: 10_000 });
    NodeFS.mkdirSync(artifactsDir, { recursive: true });
    await page.screenshot({ path: NodePath.join(artifactsDir, `${label}.png`) });
    console.log(`Compose link check passed in the ${label} thread.`);
  };

  try {
    await checkThread(page.locator("li[data-thread-item]", { hasText: THREAD_TITLE }), "local");
    if (remote) {
      step = "pairing the remote environment";
      await page.evaluate(() => {
        window.location.hash = "#/settings/connections";
      });
      await page.getByRole("button", { name: "Add environment" }).first().click();
      const host = page.getByPlaceholder("backend.example.com");
      const dialog = page.getByRole("dialog").filter({ has: host });
      await host.fill(remote.pairingUrl);
      await dialog.getByRole("button", { name: "Add environment" }).click();
      await dialog.waitFor({ state: "hidden", timeout: STEP_TIMEOUT_MS });
      // Settings is a dialog over the chat.
      await page.keyboard.press("Escape");
      await checkThread(
        page.locator(`li[data-thread-item^="${remote.environmentId}"]`, { hasText: THREAD_TITLE }),
        "remote",
      );
    }
  } catch (error) {
    NodeFS.mkdirSync(artifactsDir, { recursive: true });
    await page
      .screenshot({ path: NodePath.join(artifactsDir, "window.png"), timeout: 10_000 })
      .catch(() => {});
    throw error;
  }
} catch (error) {
  console.error(`Compose link check failed while ${step}.`);
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((resolve) => child?.once("exit", resolve));
    child.kill("SIGTERM");
    await Promise.race([exited, NodeTimersPromises.setTimeout(10_000, undefined, { ref: false })]);
    child.kill("SIGKILL");
  }
  remote?.server.kill("SIGTERM");
  pageServer.close();
  NodeFS.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
