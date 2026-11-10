/**
 * task-10335: aOS Explorer live-lineage cleanup (port review findings F2, F3, F4).
 *
 * How this spec runs the page
 *   js/firebase-community.js is an ES module that imports the Firebase SDK from gstatic and
 *   ./firebase-auth.js. A module script does not load from file://, so this spec serves the
 *   repository over a made-up local origin with page.route. No server is started.
 *   Only third-party code and data are replaced: the three gstatic SDK modules and
 *   js/firebase-config.js. explorer.html, js/firebase-auth.js and js/firebase-community.js run
 *   exactly as they are on disk.
 *   Nothing leaves the machine: a request outside the made-up origin that is not one of the
 *   three SDK stubs is aborted. No account exists anywhere; the signed-in user is an object the
 *   auth stub hands to onAuthStateChanged.
 *
 * AC1 (F2)  For every origin-country input the page accepts, the value it writes passes the
 *           live rules check isAllyOriginCountry (pattern and size bounds read from
 *           firestore.rules). For every input the page rejects, nothing is written.
 * AC2 (F3)  The toast after a review submit says Review. The toast after a tool submit still
 *           says Tool.
 * AC3 (F4)  A failed activity-feed load renders a visible message that is not the zero-records
 *           message. Zero records still renders its own message. Records still render rows.
 *           The failure message is measured as painted (pixels sampled at 2x) and must reach
 *           4.5:1; the measurer carries its own control that must come out under 4.5:1.
 *
 * Negative control
 *   TASK10335_CLIENT_JS=<file> serves that file as js/firebase-community.js. Pointed at the
 *   1cdf8f8 bytes, the F2 padded and dotted cases, the F3 review toast and the two F4 failure
 *   cases must FAIL. If they pass there, this spec is broken.
 *
 * Optional evidence
 *   TASK10335_ARTIFACT_DIR=<folder> saves element screenshots of the toast and the feed states.
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10335";
const PAGE_URL = `http://${HOST}/explorer.html`;
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const CLIENT_JS = process.env.TASK10335_CLIENT_JS
  ? path.resolve(process.env.TASK10335_CLIENT_JS)
  : path.join(ROOT, "js", "firebase-community.js");
const ARTIFACT_DIR = process.env.TASK10335_ARTIFACT_DIR
  ? path.resolve(process.env.TASK10335_ARTIFACT_DIR)
  : null;

const FAILURE_COPY = "The community activity feed could not be loaded. Please try again later.";
const ZERO_COPY =
  "No recent community activity yet. Approved contributions and catalog updates will appear here.";

// ─── Third-party SDK stubs (served in place of the three gstatic modules) ────────────────────

const STUB_APP = `
export function initializeApp(config) { return { name: "[task-10335 stub]", options: config }; }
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
  const user = { uid: "uid-task-10335", displayName: "Test Person", email: "person@example.invalid", photoURL: "" };
  auth.currentUser = user;
  queueMicrotask(() => { callback(user); window.__task10335.authReady = true; });
  return () => {};
}
`;

const STUB_FIRESTORE = `
const state = window.__task10335;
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
export async function getDocs(q) {
  if (q.name === "activity") {
    if (state.activity === "throw") throw new Error("stub: activity read refused");
    if (state.activity === "items") {
      return snapshot(state.activityItems.map((data, i) => ({ id: "activity-" + i, data: () => data })));
    }
  }
  return snapshot([]);
}
export async function getDoc(ref) { return { id: ref.id, exists: () => false, data: () => undefined }; }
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

async function openExplorer(page: Page, options: { configured: boolean }) {
  await page.addInitScript(() => {
    localStorage.setItem("aosTourDone", "1");
    localStorage.setItem("aosVisitCount", "4");
    (window as any).__task10335 = { writes: [], activity: "empty", activityItems: [], authReady: false };
  });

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
    // Signed in, and the one sign-in write (the profile bootstrap) has landed, so every later
    // write in the log belongs to the call under test.
    await page.waitForFunction(() => {
      const state = (window as any).__task10335;
      return (
        state.authReady === true &&
        typeof (window as any).submitToolContribution === "function" &&
        state.writes.some((w: any) => w.name === "user_profiles")
      );
    });
  } else {
    await page.waitForFunction(() => typeof (window as any).renderRecentActivity === "function");
  }
}

async function addFeedContainer(page: Page) {
  await page.evaluate(() => {
    const section = document.createElement("section");
    section.id = "communityActivityFeed";
    section.setAttribute("aria-label", "Recent community activity");
    section.style.cssText =
      "position:fixed;top:16px;left:16px;width:560px;z-index:2147483000;background:var(--bg-primary, #0b0d12);padding:12px;";
    document.body.appendChild(section);
  });
  return page.locator("#communityActivityFeed");
}

async function saveArtifact(locator: Locator, name: string) {
  if (!ARTIFACT_DIR) return;
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  await locator.screenshot({ path: path.join(ARTIFACT_DIR, name) });
}

/**
 * Contrast of text as painted, not as styled. Screenshots the element, takes the most frequent
 * pixel colour as the background and the colour farthest from it in luminance (seen at least 12
 * times, so one stray pixel cannot decide) as the ink. Also returns the product of opacity from
 * the element up to the root; a painted sample already includes it, the number is reported so a
 * reader can see nothing is being dimmed.
 */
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
    return {
      ratio: (hi + 0.05) / (lo + 0.05),
      ink: rgb(ink),
      background: rgb(background),
      pixels: data.length / 4,
      colours: counts.size,
    };
  }, png);
  return { ...sample, opacityChain };
}

// ─── The live rules check, read from firestore.rules ─────────────────────────────────────────

function readRulesCheck() {
  const text = fs.readFileSync(path.join(ROOT, "firestore.rules"), "utf8");
  const fn = text.match(/function isAllyOriginCountry\(country\) \{([\s\S]*?)\n\s*\}/);
  if (!fn) throw new Error("isAllyOriginCountry not found in firestore.rules");
  const body = fn[1];
  const pattern = body.match(/country\.matches\('([^']*)'\)/)?.[1];
  if (!pattern) throw new Error("country.matches('...') not found in isAllyOriginCountry");
  if (!pattern.startsWith("(?i)^(") || !pattern.endsWith(")$")) {
    throw new Error("the rules pattern is no longer a case-insensitive whole-string alternation");
  }
  const core = pattern.slice("(?i)".length);
  // Only syntax that RE2 and JavaScript read the same way may appear.
  const foreign = core.match(/[^A-Za-z|()?[\] ._^$-]/);
  if (foreign) throw new Error(`unexpected character ${JSON.stringify(foreign[0])} in the rules pattern`);
  const min = Number(body.match(/country\.size\(\) >= (\d+)/)?.[1]);
  const max = Number(body.match(/country\.size\(\) <= (\d+)/)?.[1]);
  if (!(min >= 1) || !(max >= min)) throw new Error("size bounds not found in isAllyOriginCountry");

  const re = new RegExp(core, "iu");
  const accepts = (value: unknown) =>
    typeof value === "string" &&
    [...value].length >= min &&
    [...value].length <= max &&
    re.test(value);

  let depth = 0;
  let alternatives = 1;
  for (const ch of core.slice(2, -2)) {
    if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    else if (ch === "|" && depth === 0) alternatives += 1;
  }
  return { accepts, alternatives, min, max };
}

function readClientTerms() {
  const text = fs.readFileSync(CLIENT_JS, "utf8");
  const block = text.match(/const ALLY_ORIGIN_CODES = new Set\(\[([\s\S]*?)\]\);/)?.[1];
  if (!block) throw new Error("ALLY_ORIGIN_CODES not found in the client file");
  const terms = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  if (terms.length < 100) throw new Error(`only ${terms.length} client terms extracted`);
  return terms;
}

type InputCase = { input: string; form: string };

/** Every spelling here is one the page accepts, at 1cdf8f8 and after it. */
function acceptedInputs(terms: string[]): InputCase[] {
  const cases: InputCase[] = [];
  const add = (input: string, form: string) => cases.push({ input, form });
  for (const term of terms) {
    add(term, "as listed");
    add(term.toLowerCase(), "lower case");
    add(`  ${term}  `, "padded with spaces");
    add(`\t${term}\n`, "padded with a tab and a newline");
    if (term.includes(" ")) {
      add(term.replace(/ /g, "-"), "hyphen for space");
      add(term.replace(/ /g, "_"), "underscore for space");
      add(term.replace(/ /g, "."), "dot for space");
      add(term.replace(/ /g, "  "), "double space");
    } else if (term.length <= 3) {
      add(term.split("").join(".") + ".", "dotted with a trailing dot");
      add(term.split("").join("."), "dotted");
      add(term.split("").join(" "), "letters spaced");
    }
  }
  for (const input of [
    "U.S.", "U.K.", "U.S.A.", " US", "US ", " u.s. ", "u.k", "United  States",
    "united,states", "Great-Britain", "new_zealand", "  South   Korea ",
  ]) {
    add(input, "named in the ticket, or a near variant");
  }
  return cases;
}

const REJECTED_STRINGS = [
  "CN", "China", "PRC", "RU", "Russia", "IR", "Iran", "KP", "North Korea", "DPRK", "BY",
  "Belarus", "SY", "Syria", "CU", "Cuba", "VE", "Venezuela", "HK", "Hong Kong",
  "X", "U", "ZZ", "USA1", "US;DROP", "Untied States", "unitedstates", "U.S.S.R.", "U.S.X",
  "..", "--", "  ", "\t", "A".repeat(65), "United States of Americas",
];

async function submitTools(page: Page, inputs: unknown[]) {
  return page.evaluate(async (values) => {
    const state = (window as any).__task10335;
    const results: { threw: string | null; written: unknown[]; otherWrites: number }[] = [];
    for (const value of values) {
      const before = state.writes.length;
      let threw: string | null = null;
      try {
        await (window as any).submitToolContribution({ name: "Probe tool", stratum: "l1", originCountry: value });
      } catch (err: any) {
        threw = String((err && err.message) || err);
      }
      const added = state.writes.slice(before);
      const tools = added.filter((w: any) => w.op === "addDoc" && w.name === "tools");
      results.push({
        threw,
        written: tools.map((w: any) => w.data.originCountry),
        otherWrites: added.length - tools.length,
      });
    }
    return results;
  }, inputs);
}

function report(failures: string[], total: number) {
  return `${failures.length} of ${total} cases failed. First ${Math.min(failures.length, 30)}:\n` +
    failures.slice(0, 30).join("\n");
}

// ─── AC1 (F2) ────────────────────────────────────────────────────────────────────────────────

test.describe("task-10335 F2: the origin country the page writes passes the live rules", () => {
  test("the allowlist and the rules agree: every client term passes the rules check", () => {
    const rules = readRulesCheck();
    const terms = readClientTerms();
    const refused = terms.filter((term) => !rules.accepts(term));
    console.log(
      `[task-10335] client terms=${terms.length} rules top-level alternatives=${rules.alternatives} size=${rules.min}..${rules.max}`,
    );
    expect(rules.alternatives).toBeGreaterThan(100);
    expect(refused, `client terms the rules refuse: ${refused.join(", ")}`).toEqual([]);
  });

  test("every accepted input is written as a value the rules accept", async ({ page }) => {
    const rules = readRulesCheck();
    const cases = acceptedInputs(readClientTerms());
    await openExplorer(page, { configured: true });
    const results = await submitTools(page, cases.map((c) => c.input));

    const failures: string[] = [];
    const byForm: Record<string, { total: number; failed: number }> = {};
    results.forEach((result, i) => {
      const { input, form } = cases[i];
      const bucket = (byForm[form] ||= { total: 0, failed: 0 });
      bucket.total += 1;
      let problem: string | null = null;
      if (result.threw !== null) problem = `page refused it: ${result.threw}`;
      else if (result.written.length !== 1) problem = `${result.written.length} tool documents written`;
      else if (result.otherWrites !== 0) problem = `${result.otherWrites} unexpected other writes`;
      else if (!rules.accepts(result.written[0])) {
        problem = `wrote ${JSON.stringify(result.written[0])}, which the rules refuse`;
      }
      if (problem) {
        bucket.failed += 1;
        failures.push(`${JSON.stringify(input)} (${form}): ${problem}`);
      }
    });
    console.log(`[task-10335] accepted-input cases=${cases.length} by form=${JSON.stringify(byForm)}`);
    expect(failures, report(failures, cases.length)).toEqual([]);
  });

  test("an accepted input is written as the allowlist token it matched", async ({ page }) => {
    const expected: [string, string][] = [
      ["U.S.", "US"],
      ["U.K.", "UK"],
      ["U.S.A.", "USA"],
      [" us ", "US"],
      ["united states", "UNITED STATES"],
      ["Great-Britain", "GREAT BRITAIN"],
      ["  South   Korea ", "SOUTH KOREA"],
      ["Canada", "CANADA"],
    ];
    await openExplorer(page, { configured: true });
    const results = await submitTools(page, expected.map(([input]) => input));
    const got = results.map((r, i) => [expected[i][0], r.threw ?? r.written[0]]);
    expect(got).toEqual(expected);
  });

  test("the tool document keeps its shape and its owner fields", async ({ page }) => {
    await openExplorer(page, { configured: true });
    const doc = await page.evaluate(async () => {
      const state = (window as any).__task10335;
      await (window as any).submitToolContribution({
        name: "Probe tool", category: "agents", stratum: "l4", originCountry: "U.S.",
        description: "A probe.", link: "https://example.invalid/tool",
      });
      return state.writes.filter((w: any) => w.op === "addDoc" && w.name === "tools").pop().data;
    });
    expect(Object.keys(doc).sort()).toEqual(
      ["category", "createdAt", "description", "link", "name", "originCountry", "status", "stratum", "submittedBy"],
    );
    expect(doc).toMatchObject({
      name: "Probe tool", category: "agents", stratum: "l4", description: "A probe.",
      link: "https://example.invalid/tool", submittedBy: "uid-task-10335", status: "pending",
    });
    expect(readRulesCheck().accepts(doc.originCountry)).toBe(true);
  });

  test("a rejected input writes nothing", async ({ page }) => {
    await openExplorer(page, { configured: true });
    const inputs: unknown[] = [...REJECTED_STRINGS, "", null, undefined, 0, 42, true, {}, ["US"]];
    const results = await submitTools(page, inputs);
    const failures: string[] = [];
    results.forEach((result, i) => {
      const label = typeof inputs[i] === "string" ? JSON.stringify(inputs[i]) : String(JSON.stringify(inputs[i]));
      if (result.threw === null) failures.push(`${label}: the page accepted it and wrote ${JSON.stringify(result.written)}`);
      else if (result.written.length !== 0 || result.otherWrites !== 0) {
        failures.push(`${label}: refused, yet ${result.written.length + result.otherWrites} writes happened`);
      }
    });
    expect(failures, report(failures, inputs.length)).toEqual([]);
  });

  test("with no database nothing is written and the caller is told to sign in", async ({ page }) => {
    await openExplorer(page, { configured: false });
    const results = await submitTools(page, ["US", "U.S."]);
    for (const result of results) {
      expect(result.threw).toBe("Sign-in required to submit a tool contribution.");
      expect(result.written).toEqual([]);
      expect(result.otherWrites).toBe(0);
    }
  });
});

// ─── AC2 (F3) ────────────────────────────────────────────────────────────────────────────────

test.describe("task-10335 F3: the toast names what was submitted", () => {
  test("a review submit shows a Review toast", async ({ page }) => {
    await openExplorer(page, { configured: true });
    const written = await page.evaluate(async () => {
      const state = (window as any).__task10335;
      const before = state.writes.length;
      const result = await (window as any).submitReviewContribution({
        productId: "probe-product", rating: 4, comment: "A probe review.",
      });
      return { result, added: state.writes.slice(before) };
    });
    const toast = page.locator("#aosCommunityToast");
    await expect(toast.locator(".toast-msg")).toHaveText("Review submitted for moderation queue");
    await expect(toast).toHaveClass(/community-toast-success/);
    await expect(toast).toHaveClass(/\bshow\b/);
    await expect.poll(() => toast.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await expect(toast).toBeVisible();
    await saveArtifact(toast, "toast-review.png");

    expect(written.result.status).toBe("pending");
    expect(written.added).toHaveLength(1);
    expect(written.added[0]).toMatchObject({
      op: "addDoc", name: "reviews",
      data: { productId: "probe-product", rating: 4, comment: "A probe review.", userId: "uid-task-10335", status: "pending" },
    });
  });

  test("a tool submit still shows a Tool toast", async ({ page }) => {
    await openExplorer(page, { configured: true });
    await page.evaluate(() =>
      (window as any).submitToolContribution({ name: "Probe tool", stratum: "l1", originCountry: "US" }),
    );
    const toast = page.locator("#aosCommunityToast");
    await expect(toast.locator(".toast-msg")).toHaveText("Tool submitted for moderation queue");
    await expect.poll(() => toast.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await saveArtifact(toast, "toast-tool.png");
  });
});

// ─── AC3 (F4) ────────────────────────────────────────────────────────────────────────────────

test.describe("task-10335 F4: a failed feed load is not shown as an empty feed", () => {
  test("a read error renders the failure message, not the zero-records message", async ({ page }) => {
    await openExplorer(page, { configured: true });
    const feed = await addFeedContainer(page);
    await page.evaluate(async () => {
      (window as any).__task10335.activity = "throw";
      await (window as any).renderRecentActivity();
    });
    const failed = feed.locator(".activity-load-error");
    await expect(failed).toHaveCount(1);
    await expect(failed).toBeVisible();
    await expect(failed).toHaveText(FAILURE_COPY);
    await expect(failed).toHaveAttribute("role", "status");
    await expect(feed).not.toContainText("No recent community activity yet");
    await expect(feed.locator(".activity-item")).toHaveCount(0);
    await expect(feed.locator(":scope > *")).toHaveCount(1);
    await saveArtifact(feed, "feed-load-failed.png");
  });

  test("the failure message paints at 4.5:1 or better", async ({ browser }) => {
    // 2x so glyph cores reach the full ink colour; at 1x thin strokes are all antialiased edge.
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      await openExplorer(page, { configured: true });
      const feed = await addFeedContainer(page);
      await page.evaluate(async () => {
        (window as any).__task10335.activity = "throw";
        await (window as any).renderRecentActivity();
      });
      const box = feed.locator(".activity-load-error");
      const text = box.locator("p");
      await expect(text).toHaveText(FAILURE_COPY);

      const painted = await paintedContrast(page, text);
      console.log(
        `[task-10335] failure message painted contrast=${painted.ratio.toFixed(2)}:1 ink=${painted.ink} ` +
          `background=${painted.background} opacity chain=${painted.opacityChain} pixels=${painted.pixels}`,
      );
      expect(painted.opacityChain).toBe(1);
      expect(painted.ratio).toBeGreaterThanOrEqual(4.5);

      // Control for the measurer: white at 0.4 alpha (the tertiary text token at 1cdf8f8) on the
      // same box must measure under 4.5:1. If it does not, the measurer is broken.
      await box.evaluate((el) => {
        (el as HTMLElement).style.color = "rgba(255, 255, 255, 0.4)";
      });
      const control = await paintedContrast(page, text);
      console.log(
        `[task-10335] measurer control (white at 0.4 alpha) painted contrast=${control.ratio.toFixed(2)}:1 ink=${control.ink}`,
      );
      expect(control.ratio).toBeLessThan(4.5);
    } finally {
      await context.close();
    }
  });

  test("no database renders the failure message, not the zero-records message", async ({ page }) => {
    await openExplorer(page, { configured: false });
    const feed = await addFeedContainer(page);
    await page.evaluate(() => (window as any).renderRecentActivity());
    await expect(feed.locator(".activity-load-error")).toHaveText(FAILURE_COPY);
    await expect(feed).not.toContainText("No recent community activity yet");
  });

  test("zero records still renders the zero-records message", async ({ page }) => {
    await openExplorer(page, { configured: true });
    const feed = await addFeedContainer(page);
    await page.evaluate(async () => {
      (window as any).__task10335.activity = "empty";
      await (window as any).renderRecentActivity();
    });
    const empty = feed.locator(".activity-empty-state");
    await expect(empty).toHaveCount(1);
    await expect(empty).toBeVisible();
    await expect(empty).toHaveText(ZERO_COPY);
    await expect(feed.locator(".activity-load-error")).toHaveCount(0);
    await expect(feed).not.toContainText("could not be loaded");
    await saveArtifact(feed, "feed-zero-records.png");
  });

  test("records still render one row each, newest first", async ({ page }) => {
    await openExplorer(page, { configured: true });
    const feed = await addFeedContainer(page);
    await page.evaluate(async () => {
      const state = (window as any).__task10335;
      state.activity = "items";
      state.activityItems = [
        { type: "Tool", title: "Older entry", description: "First", timestamp: 1000 },
        { type: "Review", title: "Newer entry", description: "Second", timestamp: 2000 },
      ];
      await (window as any).renderRecentActivity();
    });
    await expect(feed.locator(".activity-item")).toHaveCount(2);
    await expect(feed.locator(".activity-item .activity-title")).toHaveText(["Newer entry", "Older entry"]);
    await expect(feed.locator(".activity-empty-state")).toHaveCount(0);
    await expect(feed.locator(".activity-load-error")).toHaveCount(0);
    await saveArtifact(feed, "feed-two-records.png");
  });

  test("a failure after a good load replaces the rows with the failure message", async ({ page }) => {
    await openExplorer(page, { configured: true });
    const feed = await addFeedContainer(page);
    await page.evaluate(async () => {
      const state = (window as any).__task10335;
      state.activity = "items";
      state.activityItems = [{ type: "Tool", title: "Entry", description: "", timestamp: 1 }];
      await (window as any).renderRecentActivity();
      state.activity = "throw";
      await (window as any).renderRecentActivity();
    });
    await expect(feed.locator(".activity-item")).toHaveCount(0);
    await expect(feed.locator(".activity-load-error")).toHaveText(FAILURE_COPY);
  });
});
