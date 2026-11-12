/**
 * task-10353: the vote count words on product cards reach 4.5:1 on painted pixels in every state.
 *
 * Harness as in the task-10335 to 10339 specs: the repository is served over a made-up local
 * origin with page.route; only the three gstatic SDK modules and js/firebase-config.js are stubbed;
 * every other outbound request is aborted.
 *
 * Matrix measured (AC1, AC2): count states Loading, a number, No votes, Unavailable; button states
 * rest, hover, focus-visible, voted, voted with hover; card surfaces default, studio, hybrid, glass
 * (the page's own setSurface). Contrast is read from screenshot pixels of the count text at
 * deviceScaleFactor 2: the most frequent colour is the background, the colour farthest from it
 * in luminance (at least 12 pixels) is the ink. The opacity of the text and every ancestor is
 * multiplied and must be 1 (so nothing dims the paint after the sample).
 *
 * Negative control (AC2): run from an export of the base 9b826cb; the rest state measures 1.88:1
 * and the spec fails.
 *
 * TASK10353_ARTIFACT_DIR=<folder> writes the measurement rows as JSON and a few screenshots.
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10353";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const ARTIFACT_DIR = process.env.TASK10353_ARTIFACT_DIR ? path.resolve(process.env.TASK10353_ARTIFACT_DIR) : null;
const SURFACES = ["default", "studio", "hybrid", "glass"];
const MIN_RATIO = 4.5;

const STUB_APP = `export function initializeApp(config) { return { options: config }; }`;
const STUB_AUTH = `
export function getAuth(app) { return { app, currentUser: null }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() { throw new Error("stub"); }
export async function signOut() {}
export function onAuthStateChanged(auth, callback) {
  queueMicrotask(() => { callback(null); window.__t10353.authReady = true; });
  return () => {};
}
`;
// countsMode: "pending" (Loading) | "throw" (Unavailable) | "seeded" (first card 7, the rest No votes)
const STUB_FIRESTORE = `
const s = window.__t10353;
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
  }
  return snapshot([]);
}
export async function getDoc(ref) { return { id: ref.id, exists: () => false, data: () => undefined }; }
export async function getCountFromServer() { return { data: () => ({ count: 0 }) }; }
export async function setDoc() {}
export async function deleteDoc() {}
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

async function openExplorer(page: Page, countsMode: string, votedPids: number[]) {
  await page.addInitScript((mode) => {
    localStorage.setItem("aosTourDone", "1");
    localStorage.setItem("aosVisitCount", "4");
    (window as any).__t10353 = { countsMode: mode, pid: localStorage.getItem("t10353_pid"), authReady: false };
  }, countsMode);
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
  // Learn the first product ids, store the seed id and the voted ids, then load again.
  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".vote-btn[data-product-id]", { state: "attached" });
  const ids = await page.locator(".vote-btn[data-product-id]").evaluateAll((els) => els.slice(0, 2).map((el) => (el as HTMLElement).dataset.productId!));
  await page.evaluate(({ ids, votedPids }) => {
    localStorage.setItem("t10353_pid", ids[0]);
    const votes: Record<string, number> = {};
    for (const index of votedPids) votes[ids[index]] = 1;
    localStorage.setItem("aos7_votes", JSON.stringify(votes));
  }, { ids, votedPids });
  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as any).__t10353.authReady === true);
  await page.waitForFunction(() => typeof (window as any).setSurface === "function" || document.body !== null);
  return ids;
}

async function setSurface(page: Page, surface: string) {
  await page.evaluate((name) => {
    if (name === "default") document.body.removeAttribute("data-surface");
    else if (typeof (window as any).setSurface === "function") (window as any).setSurface(name);
    else document.body.setAttribute("data-surface", name);
  }, surface);
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(350);
}

/** Painted contrast of a text element plus the multiplied opacity chain. */
async function painted(page: Page, locator: Locator) {
  const png = (await locator.screenshot()).toString("base64");
  const opacity = await locator.evaluate((el) => {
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
    return { ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100, ink: hex(ink), bg: hex(bg) };
  }, png);
  return { ...sample, opacity };
}

type Row = { countState: string; text: string; surface: string; buttonState: string; ratio: number; ink: string; bg: string; opacity: number };

async function measureButton(page: Page, btn: Locator, countState: string, surface: string, voted: boolean, rows: Row[]) {
  const count = btn.locator(".vote-count");
  await btn.scrollIntoViewIfNeeded();
  const text = (await count.textContent()) || "";
  const states: Array<[string, () => Promise<void>]> = [
    [voted ? "voted" : "rest", async () => { await page.mouse.move(0, 0); }],
    [voted ? "voted+hover" : "hover", async () => { await btn.hover(); }],
    [voted ? "voted+focus-visible" : "focus-visible", async () => {
      await page.mouse.move(0, 0);
      await btn.evaluate((el) => (el as HTMLElement).focus({ focusVisible: true } as FocusOptions));
      expect(await btn.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
    }],
  ];
  for (const [buttonState, act] of states) {
    await act();
    await page.waitForTimeout(400); // past the 0.15 s colour transition and the card's 0.25 s
    const m = await painted(page, count);
    rows.push({ countState, text, surface, buttonState, ...m });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
}

function report(name: string, rows: Row[]) {
  for (const r of rows) {
    console.log(`[task-10353] ${r.countState.padEnd(11)} "${r.text}" ${r.surface.padEnd(7)} ${r.buttonState.padEnd(20)} ${r.ratio.toFixed(2)}:1 ink=${r.ink} bg=${r.bg} opacity=${r.opacity}`);
  }
  if (ARTIFACT_DIR) {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
    fs.writeFileSync(path.join(ARTIFACT_DIR, `measurements-${name}.json`), JSON.stringify(rows, null, 2) + "\n");
  }
}

function expectAllPass(rows: Row[]) {
  const failing = rows.filter((r) => r.opacity !== 1 || r.ratio < MIN_RATIO);
  expect(failing, JSON.stringify(failing, null, 1)).toEqual([]);
}

const CASES: Array<{ name: string; countsMode: string; expect: Record<number, string> }> = [
  { name: "loading", countsMode: "pending", expect: { 0: "Loading", 1: "Loading" } },
  { name: "unavailable", countsMode: "throw", expect: { 0: "Unavailable", 1: "Unavailable" } },
  { name: "number-and-no-votes", countsMode: "seeded", expect: { 0: "7", 1: "No votes" } },
];

test.describe("task-10353 vote count contrast, every state", () => {
  for (const c of CASES) {
    test(`${c.name}: every surface, rest, hover, focus-visible, voted`, async ({ browser }) => {
      test.slow();
      const rows: Row[] = [];
      for (const voted of [false, true]) {
        const context = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        try {
          await openExplorer(page, c.countsMode, voted ? [0, 1] : []);
          const buttons = page.locator(".vote-btn[data-product-id]");
          for (const [index, words] of Object.entries(c.expect)) {
            await expect(buttons.nth(Number(index)).locator(".vote-count")).toHaveText(words);
          }
          for (const surface of SURFACES) {
            await setSurface(page, surface);
            for (const index of Object.keys(c.expect)) {
              const btn = buttons.nth(Number(index));
              if (voted) await expect(btn).toHaveClass(/\bvoted\b/);
              const label = c.name === "number-and-no-votes" ? (index === "0" ? "number" : "no-votes") : c.name;
              await measureButton(page, btn, label, surface, voted, rows);
            }
          }
          if (ARTIFACT_DIR && !voted) {
            fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
            await setSurface(page, "default");
            await buttons.first().screenshot({ path: path.join(ARTIFACT_DIR, `button-${c.name}-rest.png`) });
          }
        } finally {
          await context.close();
        }
      }
      report(c.name, rows);
      expect(rows.length).toBeGreaterThanOrEqual(24);
      expectAllPass(rows);
    });
  }

  test("measurer control: the base colour (white at 0.2 alpha) measures under 4.5:1", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      await openExplorer(page, "throw", []);
      const btn = page.locator(".vote-btn[data-product-id]").first();
      await btn.scrollIntoViewIfNeeded();
      await btn.evaluate((el) => { (el as HTMLElement).style.color = "rgba(255, 255, 255, 0.2)"; (el as HTMLElement).style.transition = "none"; });
      const m = await painted(page, btn.locator(".vote-count"));
      console.log(`[task-10353] control white@0.2 ${m.ratio.toFixed(2)}:1 ink=${m.ink} bg=${m.bg}`);
      expect(m.ratio).toBeLessThan(MIN_RATIO);
    } finally {
      await context.close();
    }
  });
});
