/**
 * task-10350: one vote write at a time per product; fast repeat clicks start nothing and flip nothing.
 *
 * Harness as in the task-10335 to 10353 specs: the repository is served over a made-up local origin
 * with page.route; only the three gstatic SDK modules and js/firebase-config.js are stubbed; every
 * other outbound request is aborted. The signed-in user is a stub object.
 *
 * The Firestore stub counts every write to user_votes (setDoc on a vote, deleteDoc on an unvote) as
 * an attempt. With voteMode "pending" each such write waits until the test settles it.
 *
 * Negative control (AC4): run from an export of the base 25f2ec1. Three fast clicks there start
 * three writes, so the first test fails with attempts 3.
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10350";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const ARTIFACT_DIR = process.env.TASK10350_ARTIFACT_DIR ? path.resolve(process.env.TASK10350_ARTIFACT_DIR) : null;
const VOTE_ERROR = "Your vote was not saved. Please try again.";

const STUB_APP = `export function initializeApp(config) { return { options: config }; }`;
const STUB_AUTH = `
export function getAuth(app) { return { app, currentUser: null }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() { throw new Error("stub"); }
export async function signOut() {}
export function onAuthStateChanged(auth, callback) {
  const s = window.__t10350;
  const user = s.signedIn ? { uid: "uid-task-10350", displayName: "Test Person", email: "person@example.invalid", photoURL: "" } : null;
  auth.currentUser = user;
  queueMicrotask(() => { callback(user); s.authReady = true; });
  return () => {};
}
`;
// voteMode: "ok" | "pending" (each user_votes write waits for settle(true|false)) | "throw"
const STUB_FIRESTORE = `
const s = window.__t10350;
const snapshot = (docs) => ({ empty: docs.length === 0, size: docs.length, docs, forEach(fn) { docs.forEach(fn); } });
export function getFirestore() { return { kind: "stub" }; }
export function collection(db, name) { return { kind: "collection", name }; }
export function doc(db, name, id) { return { kind: "doc", name, id }; }
export function query(ref, ...c) { return { kind: "query", name: ref.name, c }; }
export function where(f, o, v) { return { f, o, v }; }
export function serverTimestamp() { return { __ts: true }; }
export function increment(n) { return { __increment: n }; }
export class Timestamp {
  constructor(ms = 0) { this.ms = ms; }
  static now() { return new Timestamp(Date.now()); }
  static fromMillis(ms) { return new Timestamp(ms); }
  toMillis() { return this.ms; }
}
export async function getDocs(q) {
  if (q.kind === "collection" && q.name === "votes" && s.pid) return snapshot([{ id: s.pid, data: () => ({ count: 7 }) }]);
  return snapshot([]);
}
export async function getDoc(ref) { return { id: ref.id, exists: () => false, data: () => undefined }; }
export async function getCountFromServer() { return { data: () => ({ count: 0 }) }; }
async function write(op, ref, data) {
  if (ref.name !== "user_votes") { s.countWrites.push({ op, id: ref.id, data }); return; }
  s.attempts.push(op);
  if (s.voteMode === "throw") throw new Error("stub: vote write refused");
  if (s.voteMode === "pending") {
    const ok = await new Promise((resolve) => { s.pending.push(resolve); });
    if (!ok) throw new Error("stub: pending vote write refused");
  }
  s.writes.push(op);
}
export async function setDoc(ref, data) { return write("setDoc", ref, data); }
export async function deleteDoc(ref) { return write("deleteDoc", ref); }
export async function updateDoc() {}
export async function addDoc() { return { id: "x" }; }
`;
const SDK_STUBS: Record<string, string> = {
  "firebase-app.js": STUB_APP,
  "firebase-auth.js": STUB_AUTH,
  "firebase-firestore.js": STUB_FIRESTORE,
};
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

async function openExplorer(page: Page, o: { signedIn?: boolean; voteMode?: string }) {
  await page.addInitScript((opts) => {
    localStorage.setItem("aosTourDone", "1");
    localStorage.setItem("aosVisitCount", "4");
    (window as any).__t10350 = {
      signedIn: opts.signedIn !== false,
      voteMode: opts.voteMode || "ok",
      pid: localStorage.getItem("t10350_pid"),
      attempts: [],
      writes: [],
      countWrites: [],
      pending: [],
      authReady: false,
      settle(ok: boolean) { const next = this.pending.shift(); if (next) next(ok); },
    };
  }, o);
  await page.route("**/*", async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(SDK_PREFIX)) {
      const stub = SDK_STUBS[url.pathname.split("/").pop() || ""];
      if (stub === undefined) return route.abort();
      return route.fulfill({ status: 200, contentType: MIME[".js"], headers: { "access-control-allow-origin": "*" }, body: stub });
    }
    if (url.host !== HOST) return route.abort();
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (relative === "js/firebase-config.js") {
      return route.fulfill({
        status: 200,
        contentType: MIME[".js"],
        body: `export const firebaseConfig = { apiKey: "stub-key", authDomain: "stub.invalid", projectId: "stub-project", appId: "stub-app" };`,
      });
    }
    const file = path.resolve(ROOT, relative);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, contentType: MIME[".txt"], body: "not found" });
    }
    return route.fulfill({ status: 200, contentType: MIME[path.extname(file).toLowerCase()] || "application/octet-stream", body: fs.readFileSync(file) });
  });
  // Learn the first product id so the stub can seed its count at 7, then load again.
  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".vote-btn[data-product-id]", { state: "attached" });
  const pid = await page.locator(".vote-btn[data-product-id]").first().getAttribute("data-product-id");
  await page.evaluate((id) => { localStorage.setItem("t10350_pid", id!); localStorage.setItem("aos7_votes", "{}"); }, pid);
  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as any).__t10350.authReady === true);
  const btn = page.locator(".vote-btn[data-product-id]").first();
  await btn.scrollIntoViewIfNeeded();
  await expect(btn.locator(".vote-count")).toHaveText("7");
  return btn;
}

const stub = (page: Page) =>
  page.evaluate(() => {
    const s = (window as any).__t10350;
    return { attempts: s.attempts.length, writes: s.writes.length, ops: [...s.attempts], pending: s.pending.length };
  });

async function settle(page: Page, ok: boolean) {
  await page.evaluate((value) => (window as any).__t10350.settle(value), ok);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
}

async function painted(page: Page, locator: Locator) {
  const png = (await locator.screenshot()).toString("base64");
  const opacity = await locator.evaluate((el) => {
    let p = 1;
    for (let n: Element | null = el; n; n = n.parentElement) p *= Number(getComputedStyle(n).opacity);
    return p;
  });
  const m = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bm = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const cv = document.createElement("canvas");
    cv.width = bm.width;
    cv.height = bm.height;
    const cx = cv.getContext("2d", { willReadFrequently: true })!;
    cx.drawImage(bm, 0, 0);
    const d = cx.getImageData(0, 0, cv.width, cv.height).data;
    const counts = new Map<number, number>();
    for (let i = 0; i < d.length; i += 4) {
      const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const ch = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const L = (k: number) => 0.2126 * ch((k >> 16) & 255) + 0.7152 * ch((k >> 8) & 255) + 0.0722 * ch(k & 255);
    let bg = 0, most = -1;
    for (const [k, n] of counts) if (n > most) { most = n; bg = k; }
    let ink = bg, far = -1;
    for (const [k, n] of counts) {
      if (n < 12) continue;
      const dd = Math.abs(L(k) - L(bg));
      if (dd > far) { far = dd; ink = k; }
    }
    const hi = Math.max(L(ink), L(bg)), lo = Math.min(L(ink), L(bg));
    const hex = (k: number) => "#" + k.toString(16).padStart(6, "0");
    return { ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100, ink: hex(ink), bg: hex(bg) };
  }, png);
  return { ...m, opacity };
}

test.describe("task-10350 one vote write at a time", () => {
  test("three fast clicks while the write is pending: one attempt, one write, state flipped once", async ({ page }) => {
    const btn = await openExplorer(page, { voteMode: "pending" });
    const count = btn.locator(".vote-count");
    // Count the clicks that reach the button, so the control proves its input happened.
    await btn.evaluate((el) => {
      (window as any).__t10350.clicks = 0;
      el.addEventListener("click", () => { (window as any).__t10350.clicks += 1; }, { capture: true });
    });
    await btn.click();
    await btn.click();
    await btn.click();
    await page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
    expect(await page.evaluate(() => (window as any).__t10350.clicks)).toBe(3);
    // The guard: the second and third clicks start nothing (checked before anything settles).
    expect((await stub(page)).attempts).toBe(1);
    await expect(btn).toHaveClass(/\bvoted\b/);
    await expect(count).toHaveText("8");
    await expect(btn).toHaveAttribute("aria-busy", "true");
    await expect(btn).toHaveClass(/\bvote-pending\b/);
    // Let everything that was started settle (the base starts three).
    while ((await stub(page)).pending > 0) await settle(page, true);
    expect(await stub(page)).toMatchObject({ attempts: 1, writes: 1, ops: ["setDoc"] });
    await expect(btn).not.toHaveAttribute("aria-busy", /.*/);
    await expect(btn).not.toHaveClass(/\bvote-pending\b/);
    await expect(btn).toHaveClass(/\bvoted\b/);
    await expect(count).toHaveText("8");
  });

  test("after the write settles a later click toggles as before", async ({ page }) => {
    const btn = await openExplorer(page, { voteMode: "pending" });
    const count = btn.locator(".vote-count");
    await btn.click();
    await expect.poll(async () => (await stub(page)).pending).toBe(1);
    await settle(page, true);
    await expect(btn).not.toHaveAttribute("aria-busy", /.*/);
    await btn.click();
    await expect.poll(async () => (await stub(page)).pending).toBe(1);
    await expect(btn).not.toHaveClass(/\bvoted\b/);
    await expect(count).toHaveText("7");
    await settle(page, true);
    expect(await stub(page)).toMatchObject({ attempts: 2, writes: 2, ops: ["setDoc", "deleteDoc"] });
  });

  test("a failed pending write after extra clicks: state restored, visitor told, button works again", async ({ page }) => {
    const btn = await openExplorer(page, { voteMode: "pending" });
    const count = btn.locator(".vote-count");
    await btn.click();
    await btn.click();
    await btn.click();
    await expect.poll(async () => (await stub(page)).pending).toBe(1);
    expect((await stub(page)).attempts).toBe(1);
    await settle(page, false);
    await expect(btn).not.toHaveClass(/\bvoted\b/);
    await expect(count).toHaveText("7");
    await expect(page.locator("#aosCommunityToast .toast-msg")).toHaveText(VOTE_ERROR);
    await expect(btn).not.toHaveAttribute("aria-busy", /.*/);
    // Released: the next click starts a new write.
    await btn.click();
    await expect.poll(async () => (await stub(page)).attempts).toBe(2);
  });

  test("the panel vote button is guarded too while the card's write is pending", async ({ page }) => {
    const btn = await openExplorer(page, { voteMode: "pending" });
    const pid = (await btn.getAttribute("data-product-id"))!;
    await page.evaluate((id) => (window as any).selectProduct(id, { toggleIfSame: false }), pid);
    await expect(page.locator("#panelVoteBtn")).toBeVisible();
    await btn.click();
    await expect.poll(async () => (await stub(page)).pending).toBe(1);
    await expect(page.locator("#panelVoteBtn")).toHaveAttribute("aria-busy", "true");
    await page.evaluate(() => (window as any).togglePanelVote());
    await page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
    expect((await stub(page)).attempts).toBe(1);
    await settle(page, true);
    await expect(page.locator("#panelVoteBtn")).not.toHaveAttribute("aria-busy", /.*/);
  });

  test("signed out: clicks show the sign-in nudge and write nothing, as before", async ({ page }) => {
    const btn = await openExplorer(page, { signedIn: false });
    await btn.click();
    await expect(page.locator("#voteNudge")).toBeVisible();
    expect((await stub(page)).attempts).toBe(0);
    await expect(btn).not.toHaveAttribute("aria-busy", /.*/);
  });

  test("the pending state is a shape cue, and its words paint at 4.5:1 or better", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      const btn = await openExplorer(page, { voteMode: "pending" });
      await btn.click();
      await expect(btn).toHaveAttribute("aria-busy", "true");
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      const style = await btn.evaluate((el) => {
        const s = getComputedStyle(el);
        return { borderStyle: s.borderTopStyle, cursor: s.cursor };
      });
      expect(style).toEqual({ borderStyle: "dashed", cursor: "progress" });
      const m = await painted(page, btn.locator(".vote-count"));
      console.log(`[task-10350] pending (voted) count words painted ${m.ratio.toFixed(2)}:1 ink=${m.ink} bg=${m.bg} opacity=${m.opacity}; style ${JSON.stringify(style)}`);
      expect(m.opacity).toBe(1);
      expect(m.ratio).toBeGreaterThanOrEqual(4.5);
      if (ARTIFACT_DIR) {
        fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
        await btn.screenshot({ path: path.join(ARTIFACT_DIR, "vote-pending.png") });
      }
      // Unvote while pending is not possible; settle, then measure the unvoted pending state.
      await page.evaluate(() => (window as any).__t10350.settle(true));
      await expect(btn).not.toHaveAttribute("aria-busy", /.*/);
      await btn.click();
      await expect(btn).toHaveAttribute("aria-busy", "true");
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      const unvoted = await painted(page, btn.locator(".vote-count"));
      console.log(`[task-10350] pending (unvoted) count words painted ${unvoted.ratio.toFixed(2)}:1 ink=${unvoted.ink} bg=${unvoted.bg}`);
      expect(unvoted.ratio).toBeGreaterThanOrEqual(4.5);
    } finally {
      await context.close();
    }
  });
});
