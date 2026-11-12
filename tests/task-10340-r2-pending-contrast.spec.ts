/**
 * task-10340 revision 2 (F-10340-01): the waitlist button while the sign-up is saving reads
 * "Joining…" at 4.5:1 or better on painted pixels, and the busy state does not rely on colour.
 *
 * Harness as in tests/task-10340-dup-signup-and-vote.spec.ts: the repository is served over a
 * made-up local origin; only the three gstatic SDK modules and js/firebase-config.js are stubbed;
 * every other outbound request is aborted. The waitlist addDoc stays pending until settled.
 *
 * Measured: the pending button at rest, with the pointer over it, after the modal is closed and
 * reopened mid-write, and whether it can take focus (a disabled button cannot). Contrast comes from
 * a screenshot of the button at deviceScaleFactor 2: the most frequent colour is the background,
 * the colour farthest from it in luminance (at least 12 pixels) is the ink. The opacity of the
 * button and every ancestor is multiplied and must be 1.
 *
 * Negative control: run from an export of dcc124c; the pending label measures 2.46:1 there.
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10341";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const ARTIFACT_DIR = process.env.TASK10340R2_ARTIFACT_DIR ? path.resolve(process.env.TASK10340R2_ARTIFACT_DIR) : null;
const MIN = 4.5;

const STUB_APP = `export function initializeApp(config) { return { options: config }; }`;
const STUB_AUTH = `
export function getAuth(app) { return { app, currentUser: null }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() { throw new Error("stub"); }
export async function signOut() {}
export function onAuthStateChanged(auth, callback) { queueMicrotask(() => { callback(null); window.__r2.authReady = true; }); return () => {}; }
`;
const STUB_FIRESTORE = `
const s = window.__r2;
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
export async function getDocs() { return snapshot([]); }
export async function getDoc(ref) { return { id: ref.id, exists: () => false, data: () => undefined }; }
export async function getCountFromServer() { return { data: () => ({ count: 0 }) }; }
export async function setDoc() {}
export async function deleteDoc() {}
export async function updateDoc() {}
export async function addDoc(ref) {
  if (ref.name !== "waitlist") return { id: "x" };
  s.attempts += 1;
  const ok = await new Promise((resolve) => { s.settle = resolve; });
  if (!ok) throw new Error("stub: waitlist write refused");
  return { id: "w" };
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

async function openPending(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("aosTourDone", "1");
    localStorage.setItem("aosVisitCount", "4");
    (window as any).__r2 = { attempts: 0, settle: null, authReady: false };
  });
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
  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as any).__r2.authReady === true);
  await page.evaluate(() => (window as any).openCommunityModal());
  await page.locator("#waitlistName").fill("Sam Person");
  await page.locator("#waitlistEmail").fill("sam@example.invalid");
  const btn = page.locator("#waitlistSubmitBtn");
  await btn.click();
  await expect.poll(() => page.evaluate(() => (window as any).__r2.attempts)).toBe(1);
  await expect(btn).toBeDisabled();
  await expect(btn).toHaveText("Joining…");
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400); // past the 0.2 s transition
  return btn;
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

function log(label: string, m: { ratio: number; ink: string; bg: string; opacity: number }) {
  console.log(`[task-10340-r2] ${label.padEnd(34)} ${m.ratio.toFixed(2)}:1 ink=${m.ink} bg=${m.bg} opacity chain=${m.opacity}`);
}

test.describe("task-10340 r2: the saving waitlist button", () => {
  test("pending label paints at 4.5:1 or better at rest, with the pointer over it, and after a reopen", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      const btn = await openPending(page);
      const rest = await painted(page, btn);
      log("pending, rest", rest);
      await btn.hover({ force: true });
      await page.waitForTimeout(400);
      const hover = await painted(page, btn);
      log("pending, pointer over it", hover);
      await page.mouse.move(0, 0);
      await page.evaluate(() => { (window as any).closeCommunityModal?.(); (window as any).openCommunityModal(); });
      await expect(btn).toHaveText("Joining…");
      await page.waitForTimeout(400);
      const reopened = await painted(page, btn);
      log("pending, after close and reopen", reopened);
      if (ARTIFACT_DIR) {
        fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
        await btn.screenshot({ path: path.join(ARTIFACT_DIR, "waitlist-pending.png") });
      }
      for (const m of [rest, hover, reopened]) {
        expect(m.opacity).toBe(1);
        expect(m.ratio).toBeGreaterThanOrEqual(MIN);
      }
    } finally {
      await context.close();
    }
  });

  test("busy without colour alone: words, aria-busy, progress cursor; not focusable while disabled", async ({ page }) => {
    const btn = await openPending(page);
    await expect(btn).toHaveText("Joining…");
    await expect(btn).toHaveAttribute("aria-busy", "true");
    expect(await btn.evaluate((el) => getComputedStyle(el).cursor)).toBe("progress");
    await btn.evaluate((el) => (el as HTMLElement).focus());
    expect(await btn.evaluate((el) => document.activeElement === el)).toBe(false);
    // After the write settles the busy marks go, whatever the outcome.
    await page.evaluate(() => (window as any).__r2.settle(false));
    await expect(btn).toBeEnabled();
    await expect(btn).not.toHaveAttribute("aria-busy", /.*/);
    await expect(btn).toHaveText("Join the Community");
  });

  test("measurer control: the old 0.55 fade on the same button measures under 4.5:1", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      const btn = await openPending(page);
      await btn.evaluate((el) => {
        const style = (el as HTMLElement).style;
        style.transition = "none";
        style.opacity = "0.55";
        style.background = "linear-gradient(135deg, #6366f1, #818cf8)";
      });
      const control = await painted(page, btn);
      log("control: old fade and gradient", control);
      expect(control.ratio).toBeLessThan(MIN);
    } finally {
      await context.close();
    }
  });

  test("for the record: the enabled button (not changed by this revision)", async ({ browser }) => {
    // The enabled button paints a gradient, so the most-frequent-colour method does not apply
    // (no single background colour dominates). Instead the painted background is sampled at the
    // left and right ends of the button, outside the label, and compared with the white label.
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      const btn = await openPending(page);
      await page.evaluate(() => (window as any).__r2.settle(false));
      await expect(btn).toBeEnabled();
      for (const [label, act] of [
        ["enabled, rest", async () => { await page.mouse.move(0, 0); }],
        ["enabled, hover", async () => { await btn.hover(); }],
      ] as Array<[string, () => Promise<void>]>) {
        await act();
        await page.waitForTimeout(400);
        const png = (await btn.screenshot()).toString("base64");
        const ends = await page.evaluate(async (b64) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const bm = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const cv = document.createElement("canvas");
          cv.width = bm.width;
          cv.height = bm.height;
          const cx = cv.getContext("2d")!;
          cx.drawImage(bm, 0, 0);
          const at = (fx: number) => Array.from(cx.getImageData(Math.round(bm.width * fx), Math.round(bm.height / 2), 1, 1).data.slice(0, 3));
          const ch = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
          const L = (c: number[]) => 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
          return [0.1, 0.9].map((fx) => { const c = at(fx); return { at: fx, rgb: c, whiteRatio: Math.round((1.05 / (L(c) + 0.05)) * 100) / 100 }; });
        }, png);
        console.log(`[task-10340-r2] ${label.padEnd(16)} (reference only) white label against the painted gradient: ${ends.map((e) => `${e.whiteRatio}:1 at ${e.at * 100}% rgb(${e.rgb.join(",")})`).join(", ")}`);
      }
    } finally {
      await context.close();
    }
  });
});
