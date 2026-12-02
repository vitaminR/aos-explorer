/**
 * task-10339: no bare dash in visible copy, and a card vote count in words when it is not a number.
 *
 * How this spec runs the page: same harness as the task-10335 to 10340 specs. The repository is
 * served over a made-up local origin with page.route; only the three gstatic SDK modules and
 * js/firebase-config.js are stubbed; explorer.html, js/firebase-auth.js and
 * js/firebase-community.js run from disk; every other outbound request is aborted.
 *
 * AC1  Card vote count: loading, empty (zero) and unavailable each show words, never a dash and
 *      never a bare 0. Share text has no dash.
 * AC2  The community modal's "Join free" line has no dash.
 * AC3  Negative control: run this spec from an export of the base commit a411053; it must fail.
 * AC4  Text-only change: the computed styles of the card count are asserted unchanged, and the
 *      painted contrast at rest, hover and focus is logged as numbers for the request.
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10339";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const ARTIFACT_DIR = process.env.TASK10339_ARTIFACT_DIR ? path.resolve(process.env.TASK10339_ARTIFACT_DIR) : null;
const DASHES = /[–—]/;
const STATES = {
  loading: { text: "Loading", title: "Loading the community vote count" },
  empty: { text: "No votes", title: "No community votes yet" },
  unavailable: { text: "Unavailable", title: "The community vote count could not be loaded" },
};

const STUB_APP = `export function initializeApp(config) { return { options: config }; }`;
const STUB_AUTH = `
export function getAuth(app) { return { app, currentUser: null }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() { throw new Error("stub"); }
export async function signOut() {}
export function onAuthStateChanged(auth, callback) {
  const s = window.__t10339;
  const user = s.signedIn ? { uid: "uid-task-10339", displayName: "Test Person", email: "person@example.invalid", photoURL: "" } : null;
  auth.currentUser = user;
  queueMicrotask(() => { callback(user); s.authReady = true; });
  return () => {};
}
`;
// countsMode: "empty" | "seeded" | "malformed" | "throw" | "pending"
const STUB_FIRESTORE = `
const s = window.__t10339;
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
  if (q.kind === "collection" && q.name === "votes") {
    if (s.countsMode === "pending") return new Promise(() => {});
    if (s.countsMode === "throw") throw new Error("stub: votes read refused");
    if (s.countsMode === "seeded") return snapshot([{ id: s.pid, data: () => ({ count: 7 }) }]);
    if (s.countsMode === "one") return snapshot([{ id: s.pid, data: () => ({ count: 1 }) }]);
    if (s.countsMode === "malformed") return snapshot([{ id: s.pid, data: () => ({ count: "7" }) }]);
  }
  return snapshot([]);
}
export async function getDoc(ref) { return { id: ref.id, exists: () => false, data: () => undefined }; }
export async function getCountFromServer() { return { data: () => ({ count: 0 }) }; }
export async function setDoc(ref, data) { s.writes.push({ name: ref.name, id: ref.id }); }
export async function deleteDoc(ref) { s.writes.push({ name: ref.name, id: ref.id, del: true }); }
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

type Options = { signedIn?: boolean; countsMode?: string; configured?: boolean; preVoted?: boolean };

async function openExplorer(page: Page, o: Options) {
  const configured = o.configured !== false;
  await page.addInitScript((opts) => {
    localStorage.setItem("aosTourDone", "1");
    localStorage.setItem("aosVisitCount", "4");
    (window as any).__t10339 = {
      signedIn: !!opts.signedIn,
      countsMode: opts.countsMode || "empty",
      pid: localStorage.getItem("t10339_pid"),
      writes: [],
      opened: [],
      authReady: false,
    };
    // Capture share windows instead of opening them.
    window.open = ((url: string) => { (window as any).__t10339.opened.push(String(url)); return null; }) as any;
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
        body: configured
          ? `export const firebaseConfig = { apiKey: "stub-key", authDomain: "stub.invalid", projectId: "stub-project", appId: "stub-app" };`
          : `export const firebaseConfig = { apiKey: "FILL_IN_API_KEY", authDomain: "stub.invalid", projectId: "stub-project", appId: "FILL_IN_APP_ID" };`,
      });
    }
    const file = path.resolve(ROOT, relative);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, contentType: MIME[".txt"], body: "not found" });
    }
    return route.fulfill({ status: 200, contentType: MIME[path.extname(file).toLowerCase()] || "application/octet-stream", body: fs.readFileSync(file) });
  });

  // Tests that seed a count or a stored vote need a product id before the page runs.
  if (["seeded", "one", "malformed"].includes(o.countsMode || "") || o.preVoted) {
    await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".vote-btn[data-product-id]", { state: "attached" });
    const pid = await page.locator(".vote-btn[data-product-id]").first().getAttribute("data-product-id");
    await page.evaluate(({ pid, preVoted }) => {
      localStorage.setItem("t10339_pid", pid!);
      localStorage.setItem("aos7_votes", JSON.stringify(preVoted ? { [pid!]: 1 } : {}));
    }, { pid, preVoted: !!o.preVoted });
  }
  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  if (configured) await page.waitForFunction(() => (window as any).__t10339.authReady === true);
  await page.waitForSelector(".vote-btn .vote-count", { state: "attached" });
}

/** Every card count on the page as [text, data-state, title]. */
async function cardCounts(page: Page) {
  return page.locator(".vote-btn .vote-count").evaluateAll((els) =>
    els.map((el) => [el.textContent || "", (el as HTMLElement).dataset.state || "", el.getAttribute("title") || ""]),
  );
}

async function expectAllCards(page: Page, state: keyof typeof STATES) {
  await expect.poll(async () => new Set((await cardCounts(page)).map((c) => c[1])).size === 1 &&
    (await cardCounts(page))[0][1] === state).toBe(true);
  const counts = await cardCounts(page);
  expect(counts.length).toBeGreaterThan(10);
  for (const [text, dataState, title] of counts) {
    expect(text).toBe(STATES[state].text);
    expect(dataState).toBe(state);
    expect(title).toBe(STATES[state].title);
    expect(text).not.toMatch(DASHES);
    expect(text).not.toMatch(/^\s*\d*\s*$/);
  }
}

async function firstCard(page: Page) {
  const btn = page.locator(".vote-btn[data-product-id]").first();
  await btn.scrollIntoViewIfNeeded();
  return btn;
}

async function painted(page: Page, locator: Locator) {
  const png = (await locator.screenshot()).toString("base64");
  return page.evaluate(async (b64) => {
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
      if (n < 6) continue;
      const dd = Math.abs(L(k) - L(bg));
      if (dd > far) { far = dd; ink = k; }
    }
    const hi = Math.max(L(ink), L(bg)), lo = Math.min(L(ink), L(bg));
    const hex = (k: number) => "#" + k.toString(16).padStart(6, "0");
    return { ratio: (hi + 0.05) / (lo + 0.05), ink: hex(ink), bg: hex(bg) };
  }, png);
}

// AC1: card vote count states ---------------------------------------------------------------------

test.describe("task-10339 card vote count in words", () => {
  test("while the counts load, every card says Loading", async ({ page }) => {
    await openExplorer(page, { countsMode: "pending" });
    await expectAllCards(page, "loading");
  });

  test("loaded with no vote records: every card says No votes, never 0", async ({ page }) => {
    await openExplorer(page, { countsMode: "empty" });
    await expectAllCards(page, "empty");
    expect(await page.locator(".vote-btn .vote-count").first().getAttribute("data-count")).toBe("0");
  });

  test("the read fails: every card says Unavailable", async ({ page }) => {
    await openExplorer(page, { countsMode: "throw" });
    await expectAllCards(page, "unavailable");
  });

  test("no database: every card says Unavailable", async ({ page }) => {
    await openExplorer(page, { configured: false });
    await expectAllCards(page, "unavailable");
  });

  test("a real count shows the number; the others say No votes", async ({ page }) => {
    await openExplorer(page, { countsMode: "seeded" });
    const count = (await firstCard(page)).locator(".vote-count");
    await expect(count).toHaveText("7");
    await expect(count).not.toHaveAttribute("data-state", /.*/);
    const others = (await cardCounts(page)).slice(1);
    expect(others.every(([text, state]) => text === "No votes" && state === "empty")).toBe(true);
  });

  test("a vote record without a numeric count says Unavailable", async ({ page }) => {
    await openExplorer(page, { countsMode: "malformed" });
    const count = (await firstCard(page)).locator(".vote-count");
    await expect(count).toHaveText(STATES.unavailable.text);
    await expect(count).toHaveAttribute("data-state", "unavailable");
  });

  test("voting on No votes shows 1; removing it shows No votes again, not 0", async ({ page }) => {
    await openExplorer(page, { signedIn: true, countsMode: "empty" });
    const btn = await firstCard(page);
    const count = btn.locator(".vote-count");
    await expect(count).toHaveText("No votes");
    await btn.click();
    await expect(count).toHaveText("1");
    await btn.click();
    await expect(count).toHaveText("No votes");
    await expect(count).toHaveAttribute("data-state", "empty");
  });

  test("removing the only vote from a loaded 1 shows No votes", async ({ page }) => {
    await openExplorer(page, { signedIn: true, countsMode: "one", preVoted: true });
    const btn = await firstCard(page);
    const count = btn.locator(".vote-count");
    await expect(count).toHaveText("1");
    await btn.click();
    await expect(count).toHaveText("No votes");
  });

  test("voting while the count is still loading keeps the words, no made-up number", async ({ page }) => {
    await openExplorer(page, { signedIn: true, countsMode: "pending" });
    const btn = await firstCard(page);
    const count = btn.locator(".vote-count");
    await btn.click();
    await expect(btn).toHaveClass(/\bvoted\b/);
    await expect(count).toHaveText("Loading");
    await expect(count).toHaveAttribute("data-state", "loading");
  });
});

// AC1 share text and AC2 Join free line ---------------------------------------------------------

test.describe("task-10339 copy without dashes", () => {
  test("the share text on X has no dash", async ({ page }) => {
    await openExplorer(page, { signedIn: true, countsMode: "empty" });
    await page.evaluate(() => (window as any).openCommunityModal());
    await page.locator("#referralTwitterBtn").click();
    const opened = await page.evaluate(() => (window as any).__t10339.opened as string[]);
    expect(opened.length).toBe(1);
    const text = decodeURIComponent(new URL(opened[0]).searchParams.get("text") || "");
    expect(text).toContain("I'm using {a}OS Explorer, the OSI model for AI.");
    expect(text).not.toMatch(DASHES);
  });

  test("the Join free line in the community modal has no dash", async ({ page }) => {
    await openExplorer(page, { countsMode: "empty" });
    await page.evaluate(() => (window as any).openCommunityModal());
    const tagline = page.locator("#communityFormView .modal-tagline");
    await expect(tagline).toBeVisible();
    await expect(tagline).toContainText("Join free. Perks start on day one.");
    expect(await tagline.innerText()).not.toMatch(DASHES);
    if (ARTIFACT_DIR) {
      fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
      await tagline.screenshot({ path: path.join(ARTIFACT_DIR, "join-free-line.png") });
    }
  });
});

// AC4: text only, styles unchanged, numbers measured -------------------------------------------

test.describe("task-10339 styles", () => {
  test("card count and tagline keep their computed styles; painted contrast logged", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      await openExplorer(page, { countsMode: "empty" });
      const btn = await firstCard(page);
      const count = btn.locator(".vote-count");
      await expect(count).toHaveText("No votes");
      const style = await count.evaluate((el) => {
        const s = getComputedStyle(el);
        return { color: s.color, fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight };
      });
      console.log(`[task-10339] card count computed style ${JSON.stringify(style)}`);
      // task-10339 changed copy only. task-10353 then raised the rest colour on purpose from
      // --text-quaternary (0.2) to --text-secondary (0.6 then, 0.72 since task-10331); size, weight and line height unchanged.
      expect(style).toEqual({ color: "rgba(255, 255, 255, 0.72)", fontSize: "11px", fontWeight: "600", lineHeight: "15.4px" });

      // The words themselves (the span), so the button border and focus ring are not sampled.
      const rest = await painted(page, count);
      await btn.hover();
      await page.waitForTimeout(250);
      const hover = await painted(page, count);
      await page.mouse.move(0, 0);
      await btn.focus();
      await page.waitForTimeout(250);
      const focus = await painted(page, count);
      const ring = await painted(page, btn);
      console.log(
        `[task-10339] card count words painted contrast rest=${rest.ratio.toFixed(2)}:1 (${rest.ink} on ${rest.bg}) ` +
          `hover=${hover.ratio.toFixed(2)}:1 (${hover.ink} on ${hover.bg}) focus=${focus.ratio.toFixed(2)}:1 (${focus.ink} on ${focus.bg}); ` +
          `whole button focused, strongest colour=${ring.ink} at ${ring.ratio.toFixed(2)}:1`,
      );
      if (ARTIFACT_DIR) {
        fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
        await btn.screenshot({ path: path.join(ARTIFACT_DIR, "card-count-no-votes-focus.png") });
      }

      await page.evaluate(() => (window as any).openCommunityModal());
      const tagline = page.locator("#communityFormView .modal-tagline");
      const taglineStyle = await tagline.evaluate((el) => {
        const s = getComputedStyle(el);
        return { color: s.color, fontSize: s.fontSize, fontWeight: s.fontWeight };
      });
      const taglineContrast = await painted(page, tagline);
      console.log(`[task-10339] tagline computed style ${JSON.stringify(taglineStyle)} painted contrast=${taglineContrast.ratio.toFixed(2)}:1 (${taglineContrast.ink} on ${taglineContrast.bg})`);
    } finally {
      await context.close();
    }
  });
});
