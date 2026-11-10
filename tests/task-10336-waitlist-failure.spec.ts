import { test, expect, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10336";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const CLIENT_JS = process.env.TASK10336_CLIENT_JS
  ? path.resolve(process.env.TASK10336_CLIENT_JS)
  : path.join(ROOT, "js", "firebase-community.js");

const STUB_APP = `export function initializeApp(config) { return { options: config }; }`;
const STUB_AUTH = `
export function getAuth(app) { return { app }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() { throw new Error("stub: sign-in disabled"); }
export async function signOut() {}
export function onAuthStateChanged(auth, callback) { queueMicrotask(() => callback(null)); return () => {}; }
`;
const STUB_FIRESTORE = `
const state = window.__task10336;
export function getFirestore(app) { return { kind: "stub-firestore" }; }
export function collection(db, name) { return { db, name }; }
export function doc(db, name, id) { return { db, name, id }; }
export function query(ref, ...constraints) { return { ...ref, constraints }; }
export function where(field, op, value) { return { field, op, value }; }
export function serverTimestamp() { return { __serverTimestamp: true }; }
export function increment(value) { return { __increment: value }; }
export class Timestamp { static now() { return new Timestamp(); } toMillis() { return 0; } }
export async function getDocs() { return { empty: true, docs: [], forEach() {} }; }
export async function getDoc(ref) { return { id: ref.id, exists: () => false, data: () => undefined }; }
export async function getCountFromServer() { return { data: () => ({ count: 0 }) }; }
export async function setDoc() {}
export async function updateDoc() {}
export async function deleteDoc() {}
export async function addDoc(ref, data) {
  if (ref.name === "waitlist" && state.failWaitlist) throw new Error("stub: write refused");
  if (ref.name === "waitlist") state.waitlistWrites.push({ ...data });
  return { id: "stub-waitlist" };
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
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

async function openExplorer(page: Page, options: { configured: boolean; failWaitlist?: boolean }) {
  await page.addInitScript((state) => {
    localStorage.setItem("aosTourDone", "1");
    (window as any).__task10336 = { ...state, waitlistWrites: [] };
  }, options);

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
      const body = options.configured
        ? `export const firebaseConfig = { apiKey: "stub-key", authDomain: "stub.invalid", projectId: "stub", appId: "stub-app" };`
        : `export const firebaseConfig = { apiKey: "FILL_IN_API_KEY", authDomain: "stub.invalid", projectId: "stub", appId: "FILL_IN_APP_ID" };`;
      return route.fulfill({ status: 200, contentType: MIME[".js"], body });
    }
    const file = relative === "js/firebase-community.js" ? CLIENT_JS : path.resolve(ROOT, relative);
    const insideRepo = file === CLIENT_JS || file.startsWith(ROOT + path.sep);
    if (!insideRepo || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, contentType: "text/plain", body: "not found" });
    }
    return route.fulfill({
      status: 200,
      contentType: MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      body: fs.readFileSync(file),
    });
  });

  await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof (window as any).openCommunityModal === "function");
  await page.evaluate(() => (window as any).openCommunityModal());
}

async function paintedContrast(page: Page, locator: ReturnType<Page["locator"]>) {
  const png = (await locator.screenshot()).toString("base64");
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const counts = new Map<number, number>();
    for (let i = 0; i < pixels.length; i += 4) {
      const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const channel = (value: number) => {
      const scaled = value / 255;
      return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (key: number) =>
      0.2126 * channel((key >> 16) & 255) +
      0.7152 * channel((key >> 8) & 255) +
      0.0722 * channel(key & 255);
    let background = 0;
    let most = -1;
    for (const [key, count] of counts) {
      if (count > most) { background = key; most = count; }
    }
    const backgroundLuminance = luminance(background);
    let ink = background;
    let farthest = -1;
    for (const [key, count] of counts) {
      if (count < 12) continue;
      const distance = Math.abs(luminance(key) - backgroundLuminance);
      if (distance > farthest) { ink = key; farthest = distance; }
    }
    const lighter = Math.max(backgroundLuminance, luminance(ink));
    const darker = Math.min(backgroundLuminance, luminance(ink));
    return { ratio: (lighter + 0.05) / (darker + 0.05), background, ink };
  }, png);
}

test("waitlist shows success only after a successful write", async ({ page }) => {
  await openExplorer(page, { configured: true });
  await page.locator("#waitlistName").fill("Ari Example");
  await page.locator("#waitlistEmail").fill("ari@example.invalid");
  await page.locator("#waitlistSubmitBtn").click();

  await expect(page.locator("#communitySuccessView")).toBeVisible();
  await expect(page.locator("#communityFormView")).toBeHidden();
  await expect(page.locator("#waitlistError")).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as any).__task10336.waitlistWrites.length)).toBe(1);
});

test("waitlist write errors remain visible and retryable", async ({ page }) => {
  await openExplorer(page, { configured: true, failWaitlist: true });
  await page.locator("#waitlistName").fill("Ari Example");
  await page.locator("#waitlistEmail").fill("ari@example.invalid");
  await page.locator("#waitlistSubmitBtn").click();

  const error = page.locator("#waitlistError");
  await expect(error).toHaveText("We could not save your sign-up. Please try again.");
  await expect(error).toBeVisible();
  await expect(page.locator("#communityFormView")).toBeVisible();
  await expect(page.locator("#communitySuccessView")).toBeHidden();
  await expect(page.locator("#waitlistName")).toHaveValue("Ari Example");
  await expect(page.locator("#waitlistEmail")).toHaveValue("ari@example.invalid");
  await expect(page.locator("#waitlistSubmitBtn")).toBeEnabled();
  await expect(page.locator("#waitlistSubmitBtn")).toHaveText("Join the Community");
  const contrast = await paintedContrast(page, error);
  console.log(`[task-10336] waitlist error painted contrast=${contrast.ratio.toFixed(2)}:1 background=#${contrast.background.toString(16).padStart(6, "0")} ink=#${contrast.ink.toString(16).padStart(6, "0")}`);
  expect(contrast.ratio, `painted foreground/background ratio: ${contrast.ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
});

test("missing database shows a visible retryable error", async ({ page }) => {
  await openExplorer(page, { configured: false });
  await page.locator("#waitlistName").fill("Ari Example");
  await page.locator("#waitlistEmail").fill("ari@example.invalid");
  await page.locator("#waitlistSubmitBtn").click();

  await expect(page.locator("#waitlistError")).toHaveText("We could not save your sign-up. Please try again.");
  await expect(page.locator("#communityFormView")).toBeVisible();
  await expect(page.locator("#communitySuccessView")).toBeHidden();
  await expect(page.locator("#waitlistName")).toHaveValue("Ari Example");
  await expect(page.locator("#waitlistEmail")).toHaveValue("ari@example.invalid");
  await expect(page.locator("#waitlistSubmitBtn")).toBeEnabled();
});
