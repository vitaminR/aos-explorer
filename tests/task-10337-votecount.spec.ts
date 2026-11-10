/**
 * task-10337: the detail-panel vote count must not show a bare dash when it cannot load.
 *
 * How this spec runs the page
 *   Same harness as tests/task-10335-live-cleanup.spec.ts. js/firebase-community.js is an ES
 *   module, which does not load from file://, so the repository is served over a made-up local
 *   origin with page.route. No server is started. Only third-party code and data are replaced:
 *   the three gstatic SDK modules and js/firebase-config.js. explorer.html, js/firebase-auth.js
 *   and js/firebase-community.js run as they are on disk. Every other request leaving the
 *   made-up origin is aborted. No account exists; the signed-in user is a stub object.
 *   The panel is opened the way a person opens it: the page's own selectProduct(id), which
 *   renders the side detail and calls window._communityProductSelected.
 *
 * AC1  No database, or a read error: the count shows plain words ("Unavailable"), carries
 *      data-state="unavailable" and a title that says the count could not be loaded, and the
 *      vote row shows no em or en dash. No vote record: "0". A real count: the number.
 * AC2  Negative control: TASK10337_CLIENT_JS=<file> serves that file as js/firebase-community.js.
 *      Pointed at the f08bbdd bytes, the two failure cases must FAIL.
 *
 * Optional evidence
 *   TASK10337_ARTIFACT_DIR=<folder> saves screenshots of the vote row in each state.
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10337";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const CLIENT_JS = process.env.TASK10337_CLIENT_JS
  ? path.resolve(process.env.TASK10337_CLIENT_JS)
  : path.join(ROOT, "js", "firebase-community.js");
const ARTIFACT_DIR = process.env.TASK10337_ARTIFACT_DIR
  ? path.resolve(process.env.TASK10337_ARTIFACT_DIR)
  : null;

const UNAVAILABLE = "Unavailable";
const UNAVAILABLE_TITLE = "The community vote count could not be loaded";
const DASHES = /[–—]/;

// ─── Third-party SDK stubs ─────────────────────────────────────────────────────────────────

const STUB_APP = `
export function initializeApp(config) { return { name: "[task-10337 stub]", options: config }; }
`;

const STUB_AUTH = `
export function getAuth(app) { return { app, currentUser: null }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() {
  throw Object.assign(new Error("stub: no sign-in in this test"), { code: "auth/popup-closed-by-user" });
}
export async function signOut() {}
export function onAuthStateChanged(auth, callback) {
  const user = { uid: "uid-task-10337", displayName: "Test Person", email: "person@example.invalid", photoURL: "" };
  auth.currentUser = user;
  queueMicrotask(() => { callback(user); window.__task10337.authReady = true; });
  return () => {};
}
`;

// state.vote: "none" (no vote record), "throw" (read error), or an object used as the record's data.
const STUB_FIRESTORE = `
const state = window.__task10337;
let sequence = 0;
const snapshot = (docs) => ({ empty: docs.length === 0, size: docs.length, docs, forEach(fn) { docs.forEach(fn); } });
export function getFirestore(app) { return { kind: "stub-firestore" }; }
export function collection(db, name) { return { kind: "collection", name }; }
export function doc(db, name, id) { return { kind: "doc", name, id }; }
export function query(ref, ...constraints) { return { kind: "query", name: ref.name, constraints }; }
export function where(field, op, value) { return { field, op, value }; }
export function serverTimestamp() { return { __serverTimestamp: true }; }
export function increment(n) { return { __increment: n }; }
export class Timestamp {
  constructor(ms = 0) { this.ms = ms; }
  static now() { return new Timestamp(Date.now()); }
  static fromMillis(ms) { return new Timestamp(ms); }
  static fromDate(d) { return new Timestamp(d.getTime()); }
  toMillis() { return this.ms; }
}
export async function getDocs(q) { return snapshot([]); }
export async function getDoc(ref) {
  if (ref.name === "votes") {
    state.voteReads += 1;
    const v = state.vote;
    if (v === "throw") throw new Error("stub: vote read refused");
    if (v && typeof v === "object") return { id: ref.id, exists: () => true, data: () => v };
  }
  return { id: ref.id, exists: () => false, data: () => undefined };
}
export async function getCountFromServer(q) { return { data: () => ({ count: 0 }) }; }
export async function setDoc(ref, data) { state.writes.push({ op: "setDoc", name: ref.name, id: ref.id, data }); }
export async function updateDoc(ref, data) { state.writes.push({ op: "updateDoc", name: ref.name, id: ref.id, data }); }
export async function deleteDoc(ref) { state.writes.push({ op: "deleteDoc", name: ref.name, id: ref.id }); }
export async function addDoc(ref, data) {
  const id = "stub-" + (++sequence);
  state.writes.push({ op: "addDoc", name: ref.name, id, data });
  return { id };
}
`;

const SDK_STUBS: Record<string, string> = {
  "firebase-app.js": STUB_APP,
  "firebase-auth.js": STUB_AUTH,
  "firebase-firestore.js": STUB_FIRESTORE,
};

const configStub = (configured: boolean) =>
  configured
    ? `export const firebaseConfig = { apiKey: "stub-key", authDomain: "stub.invalid", projectId: "stub-project", appId: "stub-app" };`
    : `export const firebaseConfig = { apiKey: "FILL_IN_API_KEY", authDomain: "stub.invalid", projectId: "stub-project", appId: "FILL_IN_APP_ID" };`;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

// ─── Page harness ────────────────────────────────────────────────────────────────────────────

async function openExplorer(page: Page, options: { configured: boolean; vote: unknown }) {
  await page.addInitScript((vote) => {
    localStorage.setItem("aosTourDone", "1");
    localStorage.setItem("aosVisitCount", "4");
    (window as any).__task10337 = { writes: [], vote, voteReads: 0, authReady: false };
  }, options.vote);

  await page.route("**/*", async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(SDK_PREFIX)) {
      const stub = SDK_STUBS[url.pathname.split("/").pop() || ""];
      if (stub === undefined) return route.abort();
      return route.fulfill({
        status: 200,
        contentType: MIME[".js"],
        headers: { "access-control-allow-origin": "*" },
        body: stub,
      });
    }
    if (url.host !== HOST) return route.abort();

    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (relative === "js/firebase-config.js") {
      return route.fulfill({ status: 200, contentType: MIME[".js"], body: configStub(options.configured) });
    }
    const file =
      relative === "js/firebase-community.js" ? CLIENT_JS : path.resolve(ROOT, relative);
    const insideRepo = file === CLIENT_JS || file.startsWith(ROOT + path.sep);
    if (!insideRepo || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, contentType: MIME[".txt"], body: "not found" });
    }
    return route.fulfill({
      status: 200,
      contentType: MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      body: fs.readFileSync(file),
    });
  });

  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  if (options.configured) {
    await page.waitForFunction(() => (window as any).__task10337.authReady === true);
  }
  await page.waitForFunction(
    () =>
      typeof (window as any)._communityProductSelected === "function" &&
      typeof (window as any).selectProduct === "function",
  );
}

/** Opens the detail panel for the n-th catalog product through the page's own selectProduct. */
async function selectNthProduct(page: Page, n = 0) {
  const before = await page.evaluate(() => (window as any).__task10337.voteReads);
  const id = await page.evaluate((index) => {
    // PRODUCT_DETAILS is a top-level binding of the page's classic script.
    const ids = Object.keys((globalThis as any).PRODUCT_DETAILS || eval("PRODUCT_DETAILS"));
    const chosen = ids[index];
    (window as any).selectProduct(chosen, { toggleIfSame: false });
    return chosen;
  }, n);
  return { id, before };
}

/** Waits until the panel count has settled: the vote read (if any) has resolved or thrown. */
async function settled(page: Page, readsBefore: number, expectRead: boolean) {
  if (expectRead) {
    await page.waitForFunction(
      (b) => (window as any).__task10337.voteReads > b,
      readsBefore,
    );
  }
  // Let the awaiting continuation in _communityProductSelected run.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  return page.locator("#panelVoteCount");
}

async function saveArtifact(locator: Locator, name: string) {
  if (!ARTIFACT_DIR) return;
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  await locator.screenshot({ path: path.join(ARTIFACT_DIR, name) });
}

/**
 * The vote row as laid out: every visible child must sit inside the row and no two visible
 * children may overlap (the first build of this fix painted "Unavailable" over the label).
 */
async function expectRowLaidOutCleanly(page: Page) {
  expect(await rowLayoutProblems(page)).toEqual([]);
}

async function rowLayoutProblems(page: Page): Promise<string[]> {
  return page.locator(".panel-vote-row").evaluate((row) => {
    // The area a person can actually see: the row, cut by the viewport and by every ancestor
    // that clips its overflow.
    const r = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const cut = (b: { left: number; top: number; right: number; bottom: number }) => {
      r.left = Math.max(r.left, b.left);
      r.top = Math.max(r.top, b.top);
      r.right = Math.min(r.right, b.right);
      r.bottom = Math.min(r.bottom, b.bottom);
    };
    cut(row.getBoundingClientRect());
    for (let a = row.parentElement; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") cut(a.getBoundingClientRect());
    }
    const kids = [...row.children]
      .filter((k) => getComputedStyle(k).display !== "none" && (k as HTMLElement).offsetWidth > 0)
      .map((k) => ({ el: k as HTMLElement, name: (k as HTMLElement).className || k.tagName, box: k.getBoundingClientRect() }));
    const problems: string[] = [];
    for (const k of kids) {
      // scrollWidth catches text that overflows its own box (a box can fit while its words do not).
      const textRight = k.box.left + Math.max(k.el.scrollWidth, k.box.width);
      if (k.box.left < r.left - 0.5 || textRight > r.right + 0.5) {
        problems.push(`${k.name} is cut off (right ${textRight.toFixed(1)} > visible ${r.right.toFixed(1)})`);
      }
    }
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].box;
        const b = kids[j].box;
        const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlap > 0.5 && vertical > 0.5) problems.push(`${kids[i].name} overlaps ${kids[j].name} by ${overlap.toFixed(1)}px`);
      }
    }
    return problems;
  });
}

async function expectUnavailable(page: Page, count: Locator) {
  await expect(count).toHaveText(UNAVAILABLE);
  await expect(count).toHaveAttribute("data-state", "unavailable");
  await expect(count).toHaveAttribute("title", UNAVAILABLE_TITLE);
  await expect(count).toHaveAttribute("data-loaded", "0");
  await expect(count).toBeVisible();
  await expect(page.locator(".panel-vote-row .panel-vote-label")).toBeHidden();
  const row = await page.locator(".panel-vote-row").innerText();
  expect(row).not.toMatch(DASHES);
  expect(row).not.toMatch(/\b0\b/);
  await expectRowLaidOutCleanly(page);
}

async function expectNumber(page: Page, count: Locator, text: string) {
  await expect(count).toHaveText(text);
  await expect(count).toHaveAttribute("data-loaded", "1");
  await expect(count).not.toHaveAttribute("data-state", /.*/);
  await expect(count).not.toHaveAttribute("title", /.*/);
  await expect(page.locator(".panel-vote-row .panel-vote-label")).toBeVisible();
  await expect(page.locator(".panel-vote-row .panel-vote-label")).toHaveText(/community votes/i);
  await expectRowLaidOutCleanly(page);
}

/** Painted contrast, same measurer as task-10335 (most frequent pixel = background). */
async function paintedContrast(page: Page, locator: Locator) {
  const png = (await locator.screenshot()).toString("base64");
  const opacityChain = await locator.evaluate((el) => {
    let product = 1;
    for (let node: Element | null = el; node; node = node.parentElement) {
      product *= Number(getComputedStyle(node).opacity);
    }
    return product;
  });
  const sample = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const counts = new Map<number, number>();
    for (let i = 0; i < data.length; i += 4) {
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const luminance = (key: number) => {
      const channel = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel((key >> 16) & 255) + 0.7152 * channel((key >> 8) & 255) + 0.0722 * channel(key & 255);
    };
    let background = 0;
    let most = -1;
    for (const [key, n] of counts) {
      if (n > most) { most = n; background = key; }
    }
    const backgroundLuminance = luminance(background);
    let ink = background;
    let farthest = -1;
    for (const [key, n] of counts) {
      if (n < 12) continue;
      const distance = Math.abs(luminance(key) - backgroundLuminance);
      if (distance > farthest) { farthest = distance; ink = key; }
    }
    const hi = Math.max(luminance(ink), backgroundLuminance);
    const lo = Math.min(luminance(ink), backgroundLuminance);
    const rgb = (key: number) => `rgb(${(key >> 16) & 255}, ${(key >> 8) & 255}, ${key & 255})`;
    return { ratio: (hi + 0.05) / (lo + 0.05), ink: rgb(ink), background: rgb(background), pixels: data.length / 4 };
  }, png);
  return { ...sample, opacityChain };
}

// ─── Tests ───────────────────────────────────────────────────────────────────────────────────

test.describe("task-10337 panel vote count states", () => {
  test("no database: the count says Unavailable, never a dash", async ({ page }) => {
    await openExplorer(page, { configured: false, vote: "none" });
    const { before } = await selectNthProduct(page);
    const count = await settled(page, before, false);
    await expectUnavailable(page, count);
    await saveArtifact(page.locator(".panel-vote-row"), "votecount-no-database.png");
  });

  test("read error: the count says Unavailable, never a dash", async ({ page }) => {
    await openExplorer(page, { configured: true, vote: "throw" });
    const { before } = await selectNthProduct(page);
    const count = await settled(page, before, true);
    await expectUnavailable(page, count);
    await saveArtifact(page.locator(".panel-vote-row"), "votecount-read-error.png");

    // Control for the layout check: the words at the count's own size (18px bold, the first
    // build of this fix) do not fit the desktop panel, and the check must say so.
    await page.addStyleTag({
      content: '.panel-vote-count[data-state="unavailable"] { font-size: 18px !important; font-weight: 700 !important; }',
    });
    const problems = await rowLayoutProblems(page);
    console.log(`[task-10337] layout control at 18px bold: ${JSON.stringify(problems)}`);
    expect(problems.length).toBeGreaterThan(0);
  });

  test("no vote record: a genuine zero renders 0", async ({ page }) => {
    await openExplorer(page, { configured: true, vote: "none" });
    const { before } = await selectNthProduct(page);
    const count = await settled(page, before, true);
    await expectNumber(page, count, "0");
    await saveArtifact(page.locator(".panel-vote-row"), "votecount-zero.png");
  });

  test("a real count renders the number", async ({ page }) => {
    await openExplorer(page, { configured: true, vote: { count: 42 } });
    const { before } = await selectNthProduct(page);
    const count = await settled(page, before, true);
    await expectNumber(page, count, "42");
    await saveArtifact(page.locator(".panel-vote-row"), "votecount-42.png");
  });

  test("a vote record without a numeric count is Unavailable, not stuck loading", async ({ page }) => {
    await openExplorer(page, { configured: true, vote: { count: "7" } });
    const { before } = await selectNthProduct(page);
    const count = await settled(page, before, true);
    await expectUnavailable(page, count);
  });

  test("after a failure, the next product with a count shows its number", async ({ page }) => {
    await openExplorer(page, { configured: true, vote: "throw" });
    let { before } = await selectNthProduct(page, 0);
    let count = await settled(page, before, true);
    await expectUnavailable(page, count);
    await page.evaluate(() => { (window as any).__task10337.vote = { count: 5 }; });
    ({ before } = await selectNthProduct(page, 1));
    count = await settled(page, before, true);
    await expectNumber(page, count, "5");
  });

  test("phone width: Unavailable fits the row without overlap", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    try {
      await openExplorer(page, { configured: true, vote: "throw" });
      const { before } = await selectNthProduct(page);
      const count = await settled(page, before, true);
      await expectUnavailable(page, count);
      await saveArtifact(page.locator(".panel-vote-row"), "votecount-read-error-375.png");
    } finally {
      await context.close();
    }
  });

  test("Unavailable paints at 4.5:1 or better", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      await openExplorer(page, { configured: true, vote: "throw" });
      const { before } = await selectNthProduct(page);
      const count = await settled(page, before, true);
      await expect(count).toHaveText(UNAVAILABLE);
      const painted = await paintedContrast(page, count);
      console.log(
        `[task-10337] Unavailable painted contrast=${painted.ratio.toFixed(2)}:1 ink=${painted.ink} ` +
          `background=${painted.background} opacity chain=${painted.opacityChain} pixels=${painted.pixels}`,
      );
      expect(painted.opacityChain).toBe(1);
      expect(painted.ratio).toBeGreaterThanOrEqual(4.5);

      // Measurer control: white at 0.4 alpha on the same element must come out under 4.5:1.
      await count.evaluate((el) => { (el as HTMLElement).style.color = "rgba(255, 255, 255, 0.4)"; });
      const control = await paintedContrast(page, count);
      console.log(`[task-10337] measurer control (white at 0.4 alpha) painted contrast=${control.ratio.toFixed(2)}:1`);
      expect(control.ratio).toBeLessThan(4.5);
    } finally {
      await context.close();
    }
  });
});
