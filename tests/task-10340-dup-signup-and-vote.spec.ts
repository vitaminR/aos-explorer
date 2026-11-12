/**
 * task-10340: one waitlist sign-up makes one write, and a vote that failed to save is undone.
 *
 * How this spec runs the page
 *   Same harness as tests/task-10335-live-cleanup.spec.ts: the repository is served over a
 *   made-up local origin with page.route; only the three gstatic SDK modules and
 *   js/firebase-config.js are replaced. explorer.html, js/firebase-auth.js and
 *   js/firebase-community.js run from disk. Every other outbound request is aborted.
 *
 * AC1  Reopening the waitlist modal while a write is pending keeps the button disabled, and a
 *      second click or submit starts no second write: attempts 1, writes 1.
 * AC2  After the pending write settles the modal behaves as before: success on resolve; on
 *      reject the error shows, inputs are kept, the button re-enables and a retry writes once.
 * AC3  When the vote record write rejects, the vote button, the count and the stored vote go
 *      back to what they were, and an error toast says the vote was not saved.
 * AC4  Negative control: TASK10340_CLIENT_JS=<file> serves that file as js/firebase-community.js.
 *      Against abb36d7 the duplicate write (attempts 2) and the kept vote must FAIL.
 *
 * Optional evidence: TASK10340_ARTIFACT_DIR=<folder> saves screenshots.
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10340";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const CLIENT_JS = process.env.TASK10340_CLIENT_JS
  ? path.resolve(process.env.TASK10340_CLIENT_JS)
  : path.join(ROOT, "js", "firebase-community.js");
const ARTIFACT_DIR = process.env.TASK10340_ARTIFACT_DIR
  ? path.resolve(process.env.TASK10340_ARTIFACT_DIR)
  : null;

const WAITLIST_ERROR = "We could not save your sign-up. Please try again.";
const VOTE_ERROR = "Your vote was not saved. Please try again.";
const SEED_COUNT = 7;

// ─── Third-party SDK stubs ─────────────────────────────────────────────────────────────────

const STUB_APP = `export function initializeApp(config) { return { name: "[task-10340 stub]", options: config }; }`;

const STUB_AUTH = `
export function getAuth(app) { return { app, currentUser: null }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() { throw new Error("stub: no sign-in in this test"); }
export async function signOut() {}
export function onAuthStateChanged(auth, callback) {
  const s = window.__t10340;
  const user = s.signedIn ? { uid: "uid-task-10340", displayName: "Test Person", email: "person@example.invalid", photoURL: "" } : null;
  auth.currentUser = user;
  queueMicrotask(() => { callback(user); s.authReady = true; });
  return () => {};
}
`;

// waitlistMode: "ok" | "throw" | "pending" (settled by window.__t10340.settle(true|false))
// voteMode: "ok" | "throw" (vote record write fails) | "countThrow" (vote record saved, count update fails)
const STUB_FIRESTORE = `
const s = window.__t10340;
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
  if (q.kind === "collection" && q.name === "votes" && s.countsPending) return new Promise(() => {});
  if (q.kind === "collection" && q.name === "votes") {
    return snapshot(s.seedCountFor ? [{ id: s.seedCountFor, data: () => ({ count: s.seedCount }) }] : []);
  }
  return snapshot([]);
}
export async function getDoc(ref) { return { id: ref.id, exists: () => false, data: () => undefined }; }
export async function getCountFromServer() { return { data: () => ({ count: 0 }) }; }
async function voteWrite(op, ref, data) {
  s.voteCalls.push({ op, name: ref.name, id: ref.id });
  if (ref.name === "user_votes" && s.voteMode === "throw") throw new Error("stub: vote write refused");
  if (ref.name === "votes" && s.voteMode === "countThrow") throw new Error("stub: count write refused");
  s.writes.push({ op, name: ref.name, id: ref.id, data });
}
export async function setDoc(ref, data) { return voteWrite("setDoc", ref, data); }
export async function deleteDoc(ref) { return voteWrite("deleteDoc", ref, undefined); }
export async function updateDoc(ref, data) { s.writes.push({ op: "updateDoc", name: ref.name, id: ref.id, data }); }
export async function addDoc(ref, data) {
  if (ref.name !== "waitlist") { s.writes.push({ op: "addDoc", name: ref.name, data }); return { id: "x" }; }
  s.waitlistAttempts += 1;
  if (s.waitlistMode === "throw") throw new Error("stub: waitlist write refused");
  if (s.waitlistMode === "pending") {
    const ok = await new Promise((resolve) => { s.settle = resolve; });
    if (!ok) throw new Error("stub: pending waitlist write refused");
  }
  s.waitlistWrites += 1;
  return { id: "w" + s.waitlistWrites };
}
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

type Options = {
  signedIn: boolean;
  waitlistMode?: string;
  voteMode?: string;
  seedCount?: boolean;
  preVoted?: boolean;
  countsPending?: boolean;
};

async function openExplorer(page: Page, o: Options) {
  await page.addInitScript((opts) => {
    localStorage.setItem("aosTourDone", "1");
    localStorage.setItem("aosVisitCount", "4");
    (window as any).__t10340 = {
      signedIn: opts.signedIn,
      waitlistMode: opts.waitlistMode || "ok",
      voteMode: opts.voteMode || "ok",
      seedCountFor: localStorage.getItem("t10340_pid"),
      seedCount: opts.seedCount ? 7 : null,
      countsPending: !!opts.countsPending,
      waitlistAttempts: 0,
      waitlistWrites: 0,
      voteCalls: [],
      writes: [],
      settle: null,
      authReady: false,
    };
    if (!opts.seedCount) (window as any).__t10340.seedCountFor = null;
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
    const file = relative === "js/firebase-community.js" ? CLIENT_JS : path.resolve(ROOT, relative);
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

  // The vote tests need a product id before the page runs (seed count, pre-voted state).
  // Learn it once from a first load, store it, then load again with it in place.
  if (o.seedCount || o.preVoted) {
    await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".vote-btn[data-product-id]", { state: "attached" });
    const pid = await page.locator(".vote-btn[data-product-id]").first().getAttribute("data-product-id");
    await page.evaluate(({ pid, preVoted }) => {
      localStorage.setItem("t10340_pid", pid!);
      localStorage.setItem("aos7_votes", JSON.stringify(preVoted ? { [pid!]: 1 } : {}));
    }, { pid, preVoted: !!o.preVoted });
  }
  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as any).__t10340.authReady === true);
  await page.waitForFunction(() => typeof (window as any).openCommunityModal === "function");
}

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as any).__t10340;
    return { attempts: s.waitlistAttempts, writes: s.waitlistWrites };
  });

async function openWaitlist(page: Page) {
  await page.evaluate(() => (window as any).openCommunityModal());
  await expect(page.locator("#waitlistEmail")).toBeVisible();
}

async function fillAndSubmit(page: Page) {
  await page.locator("#waitlistName").fill("Sam Person");
  await page.locator("#waitlistEmail").fill("sam@example.invalid");
  await page.locator("#waitlistSubmitBtn").click();
}

async function reopen(page: Page) {
  await page.evaluate(() => {
    (window as any).closeCommunityModal?.();
    (window as any).openCommunityModal();
  });
}

async function saveArtifact(locator: Locator, name: string) {
  if (!ARTIFACT_DIR) return;
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  await locator.screenshot({ path: path.join(ARTIFACT_DIR, name) });
}

/** Painted contrast: most frequent pixel = background, farthest common colour = ink. */
async function paintedContrast(page: Page, locator: Locator) {
  const png = (await locator.screenshot()).toString("base64");
  const opacityChain = await locator.evaluate((el) => {
    let p = 1;
    for (let n: Element | null = el; n; n = n.parentElement) p *= Number(getComputedStyle(n).opacity);
    return p;
  });
  const sample = await page.evaluate(async (b64) => {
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
    return { ratio: (hi + 0.05) / (lo + 0.05), ink: hex(ink), bg: hex(bg), pixels: d.length / 4 };
  }, png);
  return { ...sample, opacityChain };
}

async function firstVoteButton(page: Page) {
  const btn = page.locator(".vote-btn[data-product-id]").first();
  await btn.scrollIntoViewIfNeeded();
  await expect(btn).toBeVisible();
  return btn;
}

async function waitVoteSettled(page: Page, calls: number) {
  await expect.poll(() => page.evaluate(() => (window as any).__t10340.voteCalls.length)).toBeGreaterThanOrEqual(calls);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
}

const storedVote = (page: Page, pid: string) =>
  page.evaluate((id) => !!JSON.parse(localStorage.getItem("aos7_votes") || "{}")[id], pid);

// ─── Waitlist (P3-6a) ──────────────────────────────────────────────────────────────────────

test.describe("task-10340 waitlist: one sign-up, one write", () => {
  test("reopen during a pending write keeps the button disabled; a second click writes nothing more", async ({ page }) => {
    await openExplorer(page, { signedIn: false, waitlistMode: "pending" });
    await openWaitlist(page);
    await fillAndSubmit(page);
    await expect.poll(async () => (await state(page)).attempts).toBe(1);

    await reopen(page);
    const btn = page.locator("#waitlistSubmitBtn");
    // Click first and count writes, so the old code fails on the number that matters (attempts 2).
    await btn.click({ force: true });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
    expect(await state(page)).toEqual({ attempts: 1, writes: 0 });
    await expect(btn).toBeDisabled();
    await expect(btn).toHaveText("Joining…");

    await page.evaluate(() => (window as any).__t10340.settle(true));
    await expect(page.locator("#communitySuccessView")).toBeVisible();
    expect(await state(page)).toEqual({ attempts: 1, writes: 1 });
  });

  test("a second submit event during the pending write (Enter key path) starts no second write", async ({ page }) => {
    await openExplorer(page, { signedIn: false, waitlistMode: "pending" });
    await openWaitlist(page);
    await fillAndSubmit(page);
    await expect.poll(async () => (await state(page)).attempts).toBe(1);
    // Fire and do not await: on the old code the second call would itself wait on a pending write.
    await page.evaluate(() => { (window as any).submitWaitlist(new Event("submit", { cancelable: true })); });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
    expect(await state(page)).toEqual({ attempts: 1, writes: 0 });
    await page.evaluate(() => (window as any).__t10340.settle(true));
    await expect.poll(async () => (await state(page)).writes).toBe(1);
    expect((await state(page)).attempts).toBe(1);
  });

  test("pending write rejected after a reopen: error, inputs kept, button enabled, retry writes once", async ({ page }) => {
    await openExplorer(page, { signedIn: false, waitlistMode: "pending" });
    await openWaitlist(page);
    await fillAndSubmit(page);
    await expect.poll(async () => (await state(page)).attempts).toBe(1);
    await reopen(page);
    await page.evaluate(() => (window as any).__t10340.settle(false));

    await expect(page.locator("#waitlistError")).toHaveText(WAITLIST_ERROR);
    await expect(page.locator("#waitlistError")).toBeVisible();
    await expect(page.locator("#waitlistName")).toHaveValue("Sam Person");
    await expect(page.locator("#waitlistEmail")).toHaveValue("sam@example.invalid");
    await expect(page.locator("#waitlistSubmitBtn")).toBeEnabled();
    await expect(page.locator("#waitlistSubmitBtn")).toHaveText("Join the Community");
    await expect(page.locator("#communitySuccessView")).toBeHidden();

    await page.evaluate(() => { (window as any).__t10340.waitlistMode = "ok"; });
    await page.locator("#waitlistSubmitBtn").click();
    await expect(page.locator("#communitySuccessView")).toBeVisible();
    await expect(page.locator("#waitlistError")).toBeHidden();
    expect(await state(page)).toEqual({ attempts: 2, writes: 1 });
  });

  test("a plain successful sign-up is unchanged: success view, one write", async ({ page }) => {
    await openExplorer(page, { signedIn: false, waitlistMode: "ok" });
    await openWaitlist(page);
    await fillAndSubmit(page);
    await expect(page.locator("#communitySuccessView")).toBeVisible();
    await expect(page.locator("#communityFormView")).toBeHidden();
    expect(await state(page)).toEqual({ attempts: 1, writes: 1 });
  });

  test("reopen with nothing pending re-enables the button as before", async ({ page }) => {
    await openExplorer(page, { signedIn: false, waitlistMode: "throw" });
    await openWaitlist(page);
    await fillAndSubmit(page);
    await expect(page.locator("#waitlistError")).toHaveText(WAITLIST_ERROR);
    await reopen(page);
    await expect(page.locator("#waitlistSubmitBtn")).toBeEnabled();
    await expect(page.locator("#waitlistSubmitBtn")).toHaveText("Join the Community");
  });
});

// ─── Vote (P3-6b) ──────────────────────────────────────────────────────────────────────────

test.describe("task-10340 vote: a vote that failed to save is undone", () => {
  test("vote record write fails: button, count and stored vote return; error toast", async ({ page }) => {
    await openExplorer(page, { signedIn: true, voteMode: "throw", seedCount: true });
    const btn = await firstVoteButton(page);
    const pid = (await btn.getAttribute("data-product-id"))!;
    const count = btn.locator(".vote-count");
    await expect(count).toHaveText(String(SEED_COUNT));
    await expect(btn).not.toHaveClass(/\bvoted\b/);

    await btn.click();
    await waitVoteSettled(page, 1);

    await expect(count).toHaveText(String(SEED_COUNT));
    await expect(count).toHaveAttribute("data-loaded", "1");
    await expect(btn).not.toHaveClass(/\bvoted\b/);
    await expect(btn).toHaveAttribute("title", "Upvote this tool");
    expect(await storedVote(page, pid)).toBe(false);
    const toast = page.locator("#aosCommunityToast");
    await expect(toast).toHaveClass(/community-toast-error/);
    await expect(toast.locator(".toast-msg")).toHaveText(VOTE_ERROR);
  });

  test("removing a vote fails: the vote stays, the count returns; error toast", async ({ page }) => {
    await openExplorer(page, { signedIn: true, voteMode: "throw", seedCount: true, preVoted: true });
    const btn = await firstVoteButton(page);
    const pid = (await btn.getAttribute("data-product-id"))!;
    const count = btn.locator(".vote-count");
    await expect(btn).toHaveClass(/\bvoted\b/);
    await expect(count).toHaveText(String(SEED_COUNT));

    await btn.click();
    await waitVoteSettled(page, 1);

    await expect(btn).toHaveClass(/\bvoted\b/);
    await expect(btn).toHaveAttribute("title", "Remove your vote");
    await expect(count).toHaveText(String(SEED_COUNT));
    expect(await storedVote(page, pid)).toBe(true);
    await expect(page.locator("#aosCommunityToast .toast-msg")).toHaveText(VOTE_ERROR);
  });

  test("count not loaded yet and the save fails: the placeholder comes back, not a zero", async ({ page }) => {
    // The counts never arrive (task-10339: an empty read now means a genuine zero, so "not
    // loaded yet" is a read that is still pending).
    await openExplorer(page, { signedIn: true, voteMode: "throw", countsPending: true });
    const btn = await firstVoteButton(page);
    const count = btn.locator(".vote-count");
    const placeholder = await count.textContent();
    await expect(count).toHaveAttribute("data-loaded", "0");

    await btn.click();
    await waitVoteSettled(page, 1);

    await expect(count).toHaveText(placeholder!);
    await expect(count).toHaveAttribute("data-loaded", "0");
    await expect(btn).not.toHaveClass(/\bvoted\b/);
  });

  test("vote saved but the count update fails: the vote stays, no error toast", async ({ page }) => {
    await openExplorer(page, { signedIn: true, voteMode: "countThrow", seedCount: true });
    const btn = await firstVoteButton(page);
    const pid = (await btn.getAttribute("data-product-id"))!;
    await btn.click();
    await waitVoteSettled(page, 2);
    await expect(btn).toHaveClass(/\bvoted\b/);
    await expect(btn.locator(".vote-count")).toHaveText(String(SEED_COUNT + 1));
    expect(await storedVote(page, pid)).toBe(true);
    await expect(page.locator("#aosCommunityToast")).toHaveCount(0);
  });

  test("a vote that saves is unchanged: voted, count up by one, no toast", async ({ page }) => {
    await openExplorer(page, { signedIn: true, voteMode: "ok", seedCount: true });
    const btn = await firstVoteButton(page);
    await btn.click();
    await waitVoteSettled(page, 2);
    await expect(btn).toHaveClass(/\bvoted\b/);
    await expect(btn.locator(".vote-count")).toHaveText(String(SEED_COUNT + 1));
    await expect(page.locator("#aosCommunityToast")).toHaveCount(0);
  });

  test("the vote error toast paints at 4.5:1 or better (text) and 3:1 or better (icon)", async ({ browser }) => {
    // Two page loads plus four 2x screenshots: under a loaded parallel run this passes 30 s.
    test.slow();
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      await openExplorer(page, { signedIn: true, voteMode: "throw", seedCount: true });
      const btn = await firstVoteButton(page);
      // The toast hides itself after 3.5 s. Under a loaded parallel run the two measurements can
      // take longer than that, so for this one test timers of 3 s or more are not started: the
      // toast stays shown exactly as painted. Any other 3 s+ timer on the page is skipped too during
      // this test, which only measures the toast.
      await page.evaluate(() => {
        const original = window.setTimeout;
        (window as any).setTimeout = (fn: TimerHandler, ms?: number, ...rest: unknown[]) =>
          (ms ?? 0) >= 3000 ? 0 : original(fn, ms, ...(rest as []));
      });
      await btn.click();
      const toast = page.locator("#aosCommunityToast.show");
      await expect(toast).toBeVisible();
      // Wait out the 0.25s entrance so the opacity chain is 1 when the pixels are read.
      await expect.poll(() => toast.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
      await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));

      const msg = toast.locator(".toast-msg");
      await expect(msg).toHaveText(VOTE_ERROR);
      expect(await msg.innerText()).not.toMatch(/[–—]/);
      const text = await paintedContrast(page, msg);
      const icon = await paintedContrast(page, toast.locator(".toast-icon"));
      console.log(
        `[task-10340] vote error toast text contrast=${text.ratio.toFixed(2)}:1 ink=${text.ink} bg=${text.bg} ` +
          `opacity chain=${text.opacityChain}; icon contrast=${icon.ratio.toFixed(2)}:1 ink=${icon.ink} bg=${icon.bg}`,
      );
      expect(text.opacityChain).toBe(1);
      expect(text.ratio).toBeGreaterThanOrEqual(4.5);
      expect(icon.ratio).toBeGreaterThanOrEqual(3);

      // Measurer control: white at 0.4 alpha on the same toast must come out under 4.5:1.
      await msg.evaluate((el) => { (el as HTMLElement).style.color = "rgba(255, 255, 255, 0.4)"; });
      const control = await paintedContrast(page, msg);
      console.log(`[task-10340] measurer control (white at 0.4 alpha) contrast=${control.ratio.toFixed(2)}:1`);
      expect(control.ratio).toBeLessThan(4.5);
      await msg.evaluate((el) => { (el as HTMLElement).style.color = ""; });
      await saveArtifact(toast, "vote-error-toast.png");
    } finally {
      await context.close();
    }
  });
});
