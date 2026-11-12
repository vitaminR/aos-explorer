/**
 * task-10355: the enabled waitlist button label reaches 4.5:1 across its whole gradient.
 *
 * Harness as in the task-10335 to 10350 specs: the repository is served over a made-up local
 * origin; only the three gstatic SDK modules and js/firebase-config.js are stubbed; every other
 * outbound request is aborted.
 *
 * The button paints a gradient, so no single background colour dominates. The measurer samples the
 * painted background where the label never is (rows at 12% and 88% of the height, columns every 4%
 * from 6% to 94% of the width, and the side margins at mid-height) and compares the white label with
 * the darkest and the lightest sampled background. The label colour itself is read as the lightest
 * pixel in the button. The opacity of the button and every ancestor is multiplied and must be 1.
 * States: rest, hover, focus-visible, active (pointer held down). Screenshots at deviceScaleFactor 2.
 *
 * Negative control: run from an export of the base 11f6d35; the lightest end measures 3.14:1.
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10355";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const ARTIFACT_DIR = process.env.TASK10355_ARTIFACT_DIR ? path.resolve(process.env.TASK10355_ARTIFACT_DIR) : null;
const MIN = 4.5;

const STUB_APP = `export function initializeApp(config) { return { options: config }; }`;
const STUB_AUTH = `
export function getAuth(app) { return { app, currentUser: null }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() { throw new Error("stub"); }
export async function signOut() {}
export function onAuthStateChanged(auth, callback) { queueMicrotask(() => { callback(null); window.__t10355.authReady = true; }); return () => {}; }
`;
const STUB_FIRESTORE = `
const s = window.__t10355;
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
  await new Promise((resolve) => { s.settle = resolve; });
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

async function openModal(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("aosTourDone", "1");
    localStorage.setItem("aosVisitCount", "4");
    (window as any).__t10355 = { attempts: 0, settle: null, authReady: false };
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
  await page.waitForFunction(() => (window as any).__t10355.authReady === true);
  await page.evaluate(() => (window as any).openCommunityModal());
  const btn = page.locator("#waitlistSubmitBtn");
  await expect(btn).toBeVisible();
  await expect(btn).toBeEnabled();
  return btn;
}

type Sample = { state: string; darkest: number; lightest: number; darkestBg: string; lightestBg: string; ink: string; samples: number; opacity: number };

/** White-label contrast against the darkest and lightest painted background on a sample grid. */
async function gradientContrast(page: Page, locator: Locator, state: string): Promise<Sample> {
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
    const data = cx.getImageData(0, 0, bm.width, bm.height).data;
    const ch = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const L = (c: number[]) => 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
    const at = (x: number, y: number) => { const i = (y * bm.width + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    let ink = [0, 0, 0];
    for (let y = 0; y < bm.height; y += 1) for (let x = 0; x < bm.width; x += 1) { const c = at(x, y); if (L(c) > L(ink)) ink = c; }
    // Background only, never the label or its antialiased edges: the bands above and below the
    // label (12% and 88% of the height) across the width, and the side margins at mid-height.
    const backgrounds: number[][] = [];
    for (const fy of [0.12, 0.88]) {
      for (let fx = 0.06; fx <= 0.9401; fx += 0.04) backgrounds.push(at(Math.round(bm.width * fx), Math.round(bm.height * fy)));
    }
    for (const fx of [0.04, 0.08, 0.12, 0.88, 0.92, 0.96]) backgrounds.push(at(Math.round(bm.width * fx), Math.round(bm.height * 0.5)));
    backgrounds.sort((a, b) => L(a) - L(b));
    const dark = backgrounds[0], light = backgrounds[backgrounds.length - 1];
    const ratio = (bg: number[]) => Math.round(((L(ink) + 0.05) / (L(bg) + 0.05)) * 100) / 100;
    const hex = (c: number[]) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
    return { darkest: ratio(dark), lightest: ratio(light), darkestBg: hex(dark), lightestBg: hex(light), ink: hex(ink), samples: backgrounds.length };
  }, png);
  // "darkest" is the ratio on the darkest background (the best case); "lightest" the worst case.
  return { state, ...m, opacity };
}

function log(s: Sample) {
  console.log(`[task-10355] ${s.state.padEnd(30)} worst ${s.lightest.toFixed(2)}:1 on ${s.lightestBg}, best ${s.darkest.toFixed(2)}:1 on ${s.darkestBg}, ink ${s.ink}, ${s.samples} samples, opacity chain ${s.opacity}`);
}

test.describe("task-10355 enabled waitlist button", () => {
  test("label reaches 4.5:1 across the gradient at rest, hover, focus-visible and active", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      const btn = await openModal(page);
      const rows: Sample[] = [];
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      rows.push(await gradientContrast(page, btn, "enabled, rest"));
      await btn.hover();
      await page.waitForTimeout(400);
      rows.push(await gradientContrast(page, btn, "enabled, hover"));
      await page.mouse.move(0, 0);
      await btn.evaluate((el) => (el as HTMLElement).focus({ focusVisible: true } as FocusOptions));
      expect(await btn.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
      await page.waitForTimeout(400);
      rows.push(await gradientContrast(page, btn, "enabled, focus-visible"));
      await btn.evaluate((el) => (el as HTMLElement).blur());
      const box = (await btn.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      expect(await btn.evaluate((el) => el.matches(":active"))).toBe(true);
      await page.waitForTimeout(250);
      rows.push(await gradientContrast(page, btn, "enabled, active (pointer down)"));
      await page.mouse.move(0, 0);
      await page.mouse.up();
      if (ARTIFACT_DIR) {
        fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
        await btn.screenshot({ path: path.join(ARTIFACT_DIR, "waitlist-enabled.png") });
        fs.writeFileSync(path.join(ARTIFACT_DIR, "measurements-enabled.json"), JSON.stringify(rows, null, 2) + "\n");
      }
      rows.forEach(log);
      for (const r of rows) {
        expect(r.samples).toBeGreaterThan(30);
        expect(r.opacity).toBe(1);
        expect(r.lightest).toBeGreaterThanOrEqual(MIN);
      }
    } finally {
      await context.close();
    }
  });

  test("the saving state still reads 4.5:1 and differs from enabled by more than colour", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      const btn = await openModal(page);
      const enabled = await btn.evaluate((el) => {
        const s = getComputedStyle(el);
        return { text: el.textContent!.trim(), outline: s.outlineStyle, cursor: s.cursor, busy: el.getAttribute("aria-busy") };
      });
      await page.locator("#waitlistName").fill("Sam Person");
      await page.locator("#waitlistEmail").fill("sam@example.invalid");
      await btn.click();
      await expect.poll(() => page.evaluate(() => (window as any).__t10355.attempts)).toBe(1);
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      const saving = await btn.evaluate((el) => {
        const s = getComputedStyle(el);
        return { text: el.textContent!.trim(), outline: s.outlineStyle, cursor: s.cursor, busy: el.getAttribute("aria-busy") };
      });
      console.log(`[task-10355] enabled cues ${JSON.stringify(enabled)}; saving cues ${JSON.stringify(saving)}`);
      expect(enabled).toEqual({ text: "Join the Community", outline: "none", cursor: "pointer", busy: null });
      expect(saving).toEqual({ text: "Joining…", outline: "dashed", cursor: "progress", busy: "true" });
      const m = await gradientContrast(page, btn, "saving (aria-busy, disabled)");
      log(m);
      expect(m.opacity).toBe(1);
      expect(m.lightest).toBeGreaterThanOrEqual(MIN);
      if (ARTIFACT_DIR) {
        fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
        await btn.screenshot({ path: path.join(ARTIFACT_DIR, "waitlist-saving.png") });
      }
    } finally {
      await context.close();
    }
  });

  test("measurer control: the old gradient on the same button measures under 4.5:1 at its light end", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      const btn = await openModal(page);
      const before = await btn.evaluate((el) => getComputedStyle(el).backgroundImage);
      await btn.evaluate((el) => {
        (el as HTMLElement).style.transition = "none";
        (el as HTMLElement).style.background = "linear-gradient(135deg, #6366f1, #818cf8)";
      });
      const after = await btn.evaluate((el) => getComputedStyle(el).backgroundImage);
      expect(after).not.toBe(before);
      await page.mouse.move(0, 0);
      const m = await gradientContrast(page, btn, "control: old gradient");
      log(m);
      expect(m.lightest).toBeLessThan(MIN);
    } finally {
      await context.close();
    }
  });

  test("for the record: the suggest modal submit button, enabled and force-disabled", async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      await openModal(page);
      await page.evaluate(() => { (window as any).closeCommunityModal?.(); (window as any).openSuggestModal(); });
      const submit = page.locator(".suggest-modal .btn-submit").first();
      await expect(submit).toBeVisible();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      const enabled = await gradientContrast(page, submit, "suggest submit, enabled");
      log(enabled);
      // Nothing in the page disables this button; the :disabled rule is measured by forcing it.
      await submit.evaluate((el) => { (el as HTMLButtonElement).disabled = true; (el as HTMLElement).style.transition = "none"; });
      const disabled = await gradientContrast(page, submit, "suggest submit, force-disabled");
      log(disabled);
      if (ARTIFACT_DIR) {
        fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
        fs.writeFileSync(path.join(ARTIFACT_DIR, "measurements-suggest.json"), JSON.stringify([enabled, disabled], null, 2) + "\n");
      }
    } finally {
      await context.close();
    }
  });
});
