/**
 * task-10356: audit every --accent-indigo (and derived indigo) text/icon consumer in 7.aOS-Explorer
 * on painted pixels at rest, hover, focus-visible, and active, and verify every consumer reaches
 * 4.5:1 for normal text (3.0:1 for stated large text, icons, and UI graphics) with opacity chain 1.
 *
 * Harness matches task-10335..10355: repository served over a local origin via page.route; only the
 * three gstatic Firebase SDK modules and js/firebase-config.js are stubbed; all other outbound
 * traffic is aborted. Screenshots captured at deviceScaleFactor 2.
 *
 * Negative control (AC3): run from an export of base d1a23f8; .suggest-modal .btn-submit fails at
 * 2.98:1, and every control asserts expect(after).not.toBe(before).
 */

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1:10356";
const SDK_PREFIX = "https://www.gstatic.com/firebasejs/10.12.0/";
const ARTIFACT_DIR = process.env.TASK10356_ARTIFACT_DIR ? path.resolve(process.env.TASK10356_ARTIFACT_DIR) : null;

const STUB_APP = `export function initializeApp(config) { return { options: config }; }`;
const STUB_AUTH = `
export function getAuth(app) { return { app, currentUser: null }; }
export class GoogleAuthProvider {}
export class GithubAuthProvider {}
export async function signInWithPopup() { throw new Error("stub"); }
export async function signOut() {}
export function onAuthStateChanged(auth, callback) {
  queueMicrotask(() => { callback(null); window.__t10356AuthReady = true; });
  return () => {};
}
`;
const STUB_FIRESTORE = `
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
  if (ref && ref.name === "waitlist" && window.__t10356WaitlistHold) {
    window.__t10356WaitlistAttempts = (window.__t10356WaitlistAttempts || 0) + 1;
    await new Promise((resolve) => { window.__t10356WaitlistSettle = resolve; });
  }
  return { id: "stub-doc" };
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

async function attachLocalRoutes(page: Page) {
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
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "explorer.html";
    if (relative === "js/firebase-config.js") {
      return route.fulfill({
        status: 200,
        contentType: MIME[".js"],
        body: `export const firebaseConfig = { apiKey: "stub-key", authDomain: "stub.invalid", projectId: "stub-project", appId: "stub-app" };`,
      });
    }
    if (relative === "api/v1/products.json") {
      const pFile = path.resolve(ROOT, "data/products.json");
      if (fs.existsSync(pFile)) {
        return route.fulfill({ status: 200, contentType: MIME[".json"], body: fs.readFileSync(pFile) });
      }
    }
    const file = path.resolve(ROOT, relative);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, contentType: MIME[".txt"], body: "not found" });
    }
    return route.fulfill({
      status: 200,
      contentType: MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      body: fs.readFileSync(file),
    });
  });
}

type MeasureOpts = {
  forceMode?: "gradient" | "histogram";
  interactiveLocator?: Locator;
  keepHoverLocator?: Locator;
  parentLocator?: Locator;
  pseudo?: string;
  clipWidth?: number;
};

type StateSample = {
  ratio: number;
  bestRatio: number;
  ink: string;
  bg: string;
  bestBg: string;
  opacity: number;
  mode: string;
  text: string;
  fontSize: string;
  fontWeight: string;
};

async function measureLocator(page: Page, locator: Locator, opts: MeasureOpts = {}): Promise<StateSample> {
  let png: string;
  if (opts.clipWidth) {
    const b = (await locator.boundingBox())!;
    png = (
      await page.screenshot({
        clip: { x: b.x, y: b.y, width: Math.min(b.width, opts.clipWidth), height: b.height },
        animations: "disabled",
      })
    ).toString("base64");
  } else {
    png = (await locator.screenshot({ animations: "disabled" })).toString("base64");
  }

  const meta = await locator.evaluate((el, pseudo) => {
    let opacity = 1;
    for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
    const s = pseudo ? getComputedStyle(el, pseudo) : getComputedStyle(el);
    if (pseudo) opacity *= Number(s.opacity);
    let bgImg = s.backgroundImage;
    let bgCol = s.backgroundColor;
    if ((bgImg === "none" || !bgImg) && (bgCol === "rgba(0, 0, 0, 0)" || bgCol === "transparent") && el.parentElement) {
      const ps = getComputedStyle(el.parentElement);
      bgImg = ps.backgroundImage;
      bgCol = ps.backgroundColor;
    }
    const parsePx = (v: string) => {
      const n = parseFloat(v || "0");
      return Number.isFinite(n) ? n : 0;
    };
    const outlineStyle = s.outlineStyle;
    const outlineWidth = outlineStyle && outlineStyle !== "none" ? parsePx(s.outlineWidth) : 0;
    const outlineOffset = parsePx(s.outlineOffset);
    const insetOutline = outlineWidth > 0 && outlineOffset < 0 ? Math.max(0, -outlineOffset + outlineWidth) : 0;
    const borderW = Math.max(parsePx(s.borderTopWidth), parsePx(s.borderLeftWidth));
    const rawRad = s.borderTopLeftRadius || "0";
    const hEl = el as HTMLElement;
    const radius = rawRad.endsWith("%")
      ? (parseFloat(rawRad) / 100) * Math.min(hEl.offsetWidth || 0, hEl.offsetHeight || 0)
      : parsePx(rawRad);
    const rgbMatch = (s.color || "").match(/\d+(\.\d+)?/g);
    const cssInk = rgbMatch ? [Number(rgbMatch[0]), Number(rgbMatch[1]), Number(rgbMatch[2])] : [255, 255, 255];
    const rawText = pseudo
      ? (s.content || "").replace(/^["']|["']$/g, "").trim()
      : (el.textContent || "").trim().replace(/\s+/g, " ");
    const hasAsciiText = /[A-Za-z0-9+✓×{?]/.test(rawText);
    return {
      opacity: Math.round(opacity * 10000) / 10000,
      text: rawText.slice(0, 40),
      hasAsciiText,
      fontSize: s.fontSize,
      fontWeight: s.fontWeight,
      bgImg,
      borderW,
      insetOutline,
      radius,
      cssInk,
    };
  }, opts.pseudo || null);

  const parentBgPng = opts.parentLocator
    ? (await opts.parentLocator.screenshot({ animations: "disabled" })).toString("base64")
    : null;

  const sample = await page.evaluate(
    async ({ b64, meta, forceMode, parentBgPng }) => {
      const decode = async (b: string) => {
        const bytes = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
        const bm = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const cv = document.createElement("canvas");
        cv.width = bm.width;
        cv.height = bm.height;
        const cx = cv.getContext("2d", { willReadFrequently: true })!;
        cx.drawImage(bm, 0, 0);
        return { W: bm.width, H: bm.height, d: cx.getImageData(0, 0, bm.width, bm.height).data };
      };
      const { W, H, d } = await decode(b64);
      const ch = (v: number) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      const L = (c: number[]) => 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
      const at = (x: number, y: number) => {
        const xx = Math.max(0, Math.min(W - 1, x));
        const yy = Math.max(0, Math.min(H - 1, y));
        const i = (yy * W + xx) * 4;
        return [d[i], d[i + 1], d[i + 2]];
      };
      const hex = (c: number[]) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
      const cr = (c1: number[], c2: number[]) => {
        const l1 = L(c1);
        const l2 = L(c2);
        return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
      };
      const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

      const dpr = 2;
      const isTiny = W < 56 || H < 32;
      const rawInset = Math.ceil((meta.borderW + meta.insetOutline) * dpr) + (isTiny ? 1 : 3);
      const inset = Math.min(Math.floor(Math.min(W, H) * 0.2), Math.max(1, rawInset));
      const R = Math.min(Math.floor(Math.min(W, H) / 2), Math.ceil(meta.radius * dpr));

      const inside = (x: number, y: number) => {
        if (x < inset || x >= W - inset || y < inset || y >= H - inset) return false;
        if (R > inset) {
          const innerR = Math.max(1, R - inset);
          let dx = 0;
          let dy = 0;
          if (x < R && y < R) {
            dx = R - x;
            dy = R - y;
          } else if (x >= W - R && y < R) {
            dx = x - (W - 1 - R);
            dy = R - y;
          } else if (x < R && y >= H - R) {
            dx = R - x;
            dy = y - (H - 1 - R);
          } else if (x >= W - R && y >= H - R) {
            dx = x - (W - 1 - R);
            dy = y - (H - 1 - R);
          }
          if (dx > 0 && dy > 0 && dx * dx + dy * dy > innerR * innerR) return false;
        }
        return true;
      };

      const counts = new Map<number, number>();
      for (let y = inset; y < H - inset; y++) {
        for (let x = inset; x < W - inset; x++) {
          if (!inside(x, y)) continue;
          const c = at(x, y);
          const k = (c[0] << 16) | (c[1] << 8) | c[2];
          counts.set(k, (counts.get(k) || 0) + 1);
        }
      }

      const pickInk = (refBg: number[]) => {
        const expected = [
          Math.round(meta.cssInk[0] * meta.opacity + refBg[0] * (1 - meta.opacity)),
          Math.round(meta.cssInk[1] * meta.opacity + refBg[1] * (1 - meta.opacity)),
          Math.round(meta.cssInk[2] * meta.opacity + refBg[2] * (1 - meta.opacity)),
        ];
        if (meta.hasAsciiText) {
          let best: number[] | null = null;
          let bestD = 999;
          for (const [k, n] of counts) {
            if (n < 2) continue;
            const c = [(k >> 16) & 255, (k >> 8) & 255, k & 255];
            const dd = dist(c, expected);
            if (dd <= 42 && dist(c, refBg) > 8 && dd < bestD) {
              bestD = dd;
              best = c;
            }
          }
          if (best) return best;
        }
        let ink = refBg;
        let far = -1;
        for (const [k, n] of counts) {
          if (n < 2) continue;
          const c = [(k >> 16) & 255, (k >> 8) & 255, k & 255];
          const dd = Math.abs(L(c) - L(refBg));
          if (dd > far) {
            far = dd;
            ink = c;
          }
        }
        return ink;
      };

      const isGradient =
        forceMode === "gradient" || (forceMode !== "histogram" && Boolean(meta.bgImg && meta.bgImg.includes("gradient")));

      if (isGradient) {
        const bgs: number[][] = [];
        if (parentBgPng) {
          const p = await decode(parentBgPng);
          const pAt = (x: number, y: number) => {
            const i = (y * p.W + x) * 4;
            return [p.d[i], p.d[i + 1], p.d[i + 2]];
          };
          for (const fy of [0.12, 0.88]) {
            for (let fx = 0.12; fx <= 0.8801; fx += 0.08) {
              bgs.push(pAt(Math.round(p.W * fx), Math.round(p.H * fy)));
            }
          }
        } else {
          const yTop = Math.max(inset, Math.round(H * 0.14));
          const yBot = Math.min(H - 1 - inset, Math.round(H * 0.86));
          for (const yy of [yTop, yBot]) {
            for (let fx = 0.08; fx <= 0.9201; fx += 0.04) {
              const xx = Math.round(W * fx);
              if (inside(xx, yy)) bgs.push(at(xx, yy));
            }
          }
          for (const fx of [0.08, 0.12, 0.88, 0.92]) {
            const xx = Math.round(W * fx);
            const yy = Math.round(H * 0.5);
            if (inside(xx, yy)) bgs.push(at(xx, yy));
          }
        }
        if (bgs.length === 0) bgs.push(at(inset, inset));
        bgs.sort((a, b) => L(a) - L(b));
        const darkBg = bgs[0];
        const lightBg = bgs[bgs.length - 1];
        const midBg = bgs[Math.floor(bgs.length / 2)];
        const bestInk = pickInk(midBg);
        const rDark = cr(bestInk, darkBg);
        const rLight = cr(bestInk, lightBg);
        const worst =
          rDark <= rLight
            ? { ratio: rDark, bg: hex(darkBg), bestRatio: rLight, bestBg: hex(lightBg) }
            : { ratio: rLight, bg: hex(lightBg), bestRatio: rDark, bestBg: hex(darkBg) };
        return { mode: "gradient", ...worst, ink: hex(bestInk) };
      }

      let bgK = 0;
      let most = -1;
      for (const [k, n] of counts) {
        if (n > most) {
          most = n;
          bgK = k;
        }
      }
      const bg = [(bgK >> 16) & 255, (bgK >> 8) & 255, bgK & 255];
      const ink = pickInk(bg);
      const r = cr(ink, bg);
      return { mode: "histogram", ratio: r, bg: hex(bg), bestRatio: r, bestBg: hex(bg), ink: hex(ink) };
    },
    { b64: png, meta, forceMode: opts.forceMode || null, parentBgPng },
  );

  return {
    ratio: sample.ratio,
    bestRatio: sample.bestRatio,
    ink: sample.ink,
    bg: sample.bg,
    bestBg: sample.bestBg,
    opacity: meta.opacity,
    mode: sample.mode,
    text: meta.text,
    fontSize: meta.fontSize,
    fontWeight: meta.fontWeight,
  };
}

async function measureFourStates(page: Page, targetLocator: Locator, opts: MeasureOpts = {}) {
  const actLoc = opts.interactiveLocator || targetLocator;
  const keepHoverLoc = opts.keepHoverLocator || null;
  await actLoc.evaluate((el) => { document.documentElement.style.scrollBehavior = "auto"; el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" as ScrollBehavior }); }).catch(() => {});
  await page.waitForTimeout(80);

  const parkPointer = async () => {
    if (keepHoverLoc) {
      const hb = await keepHoverLoc.boundingBox();
      if (hb) {
        await page.mouse.move(hb.x + 8, hb.y + hb.height - 8);
        return;
      }
    }
    await page.mouse.move(1, 1);
  };

  await parkPointer();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.waitForTimeout(240);
  const rest = await measureLocator(page, targetLocator, opts);

  await actLoc.hover({ force: true });
  await page.waitForTimeout(240);
  const hover = await measureLocator(page, targetLocator, opts);

  await parkPointer();
  const addedTabIndex = await actLoc.evaluate((el) => {
    const h = el as HTMLElement;
    const natural = h.tabIndex >= 0 || /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(h.tagName);
    if (!natural) h.setAttribute("tabindex", "-1");
    h.focus({ focusVisible: true } as FocusOptions);
    return !natural;
  });
  await page.waitForTimeout(240);
  const focusVisible = await measureLocator(page, targetLocator, opts);
  await actLoc.evaluate((el, removeTi) => {
    (el as HTMLElement).blur();
    if (removeTi) el.removeAttribute("tabindex");
  }, addedTabIndex);

  let active = hover;
  const box = await actLoc.boundingBox();
  if (box) {
    await page.evaluate(() => {
      window.addEventListener(
        "click",
        (e) => {
          e.stopImmediatePropagation();
          e.preventDefault();
        },
        { capture: true, once: true },
      );
    });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(220);
    active = await measureLocator(page, targetLocator, opts);
    await page.mouse.up();
    await parkPointer();
  }

  return { rest, hover, focusVisible, active };
}

type AuditRow = {
  id: string;
  file: string;
  line: string;
  selector: string;
  kind: "normal-text" | "large-text" | "icon" | "ui-graphic";
  threshold: number;
  minMeasured: number;
  minOpacity: number;
  states: Record<string, StateSample>;
};

test.describe("task-10356 accent-indigo consumer contrast audit and fix", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(420_000);

  test("AC1 + AC2: every accent-indigo text and icon consumer reaches contrast threshold at rest, hover, focus-visible, and active with opacity 1", async ({
    browser,
  }) => {
    const rows: AuditRow[] = [];
    const record = (
      info: Omit<AuditRow, "minMeasured" | "minOpacity" | "states">,
      states: Record<string, StateSample>,
    ) => {
      const vals = Object.values(states).map((s) => s.ratio);
      const ops = Object.values(states).map((s) => s.opacity);
      const minMeasured = Math.min(...vals);
      const minOpacity = Math.min(...ops);
      rows.push({ ...info, minMeasured, minOpacity, states });
      const fmt = (s?: StateSample) =>
        s ? `${s.ratio.toFixed(2)}:1 (${s.ink}/${s.bg}${s.opacity !== 1 ? ` op=${s.opacity}` : ""})` : "n/a";
      console.log(
        `[task-10356] ${info.id.padEnd(36)} | min=${minMeasured.toFixed(2)}:1 (req ${info.threshold.toFixed(1)}) | rest=${fmt(states.rest)} | hover=${fmt(states.hover)} | focus=${fmt(states.focusVisible)} | active=${fmt(states.active)}`,
      );
    };

    // 1. explorer.html (desktop 1920x1080 so header .nav-action .nav-label text is uncollapsed across all 4 states)
    {
      const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1920, height: 1080 } });
      const page = await ctx.newPage();
      try {
        await page.addInitScript(() => {
          localStorage.setItem("aosTourDone", "1");
          localStorage.setItem("aosVisitCount", "4");
        });
        await attachLocalRoutes(page);
        await page.goto(`http://${HOST}/explorer.html`, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => (window as any).__t10356AuthReady === true);
        await page.waitForTimeout(250);

        // Suggest modal: Submit Suggestion + all 7 checked stratum chips + Suggest Another
        await page.evaluate(() => (window as any).openSuggestModal());
        await page.waitForTimeout(250);
        const sgSubmit = page.locator("#suggestFormView .btn-submit");
        if (ARTIFACT_DIR) {
          fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
          await sgSubmit.screenshot({ path: path.join(ARTIFACT_DIR, "suggest-submit-rest.png"), animations: "disabled" });
        }
        record(
          {
            id: "explorer:suggest-submit",
            file: "explorer.html",
            line: "6814-6827",
            selector: ".suggest-modal #suggestFormView .btn-submit",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, sgSubmit),
        );

        const strataLabels = page.locator(".suggest-modal .strata-checks label");
        const slCount = await strataLabels.count();
        for (let si = 0; si < slCount; si++) {
          const lbl = strataLabels.nth(si);
          const sTag = await lbl.evaluate((el) => {
            const inp = el.querySelector("input") as HTMLInputElement | null;
            if (inp) inp.checked = true;
            return (el.textContent || "").trim().split(/\s+/)[0].toLowerCase();
          });
          record(
            {
              id: `explorer:suggest-strata-checked-${sTag}`,
              file: "explorer.html",
              line: "6784-6788",
              selector: `.suggest-modal .strata-checks label:has(input:checked) [${sTag.toUpperCase()}]`,
              kind: "normal-text",
              threshold: 4.5,
            },
            await measureFourStates(page, lbl),
          );
        }

        await page.evaluate(() => {
          document.getElementById("suggestFormView")!.style.display = "none";
          document.getElementById("suggestSuccessView")!.style.display = "block";
        });
        await page.waitForTimeout(150);
        record(
          {
            id: "explorer:suggest-another",
            file: "explorer.html",
            line: "6814-6827",
            selector: ".suggest-modal #suggestSuccessView .btn-submit",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#suggestSuccessView .btn-submit")),
        );
        await page.evaluate(() => {
          document.getElementById("suggestFormView")!.style.display = "";
          document.getElementById("suggestSuccessView")!.style.display = "none";
          (window as any).closeSuggestModal();
        });

        // Suggestions Inbox "Close"
        await page.evaluate(() => (window as any).openSuggestionsInbox());
        await page.waitForTimeout(250);
        record(
          {
            id: "explorer:suggestions-inbox-close",
            file: "explorer.html",
            line: "6814-6827",
            selector: "#suggestionsInboxOverlay .suggest-modal .btn-submit",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#suggestionsInboxOverlay .btn-submit")),
        );
        await page.evaluate(() => (window as any).closeSuggestionsInbox());

        // Skip link (#skipLink)
        const skipLink = page.locator("#skipLink");
        await skipLink.evaluate((el) => {
          (el as HTMLElement).style.top = "0px";
          (el as HTMLElement).style.transition = "none";
        });
        record(
          {
            id: "explorer:skip-link",
            file: "explorer.html",
            line: "7052-7068",
            selector: ".skip-link (#skipLink)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, skipLink),
        );
        await skipLink.evaluate((el) => {
          (el as HTMLElement).style.top = "";
          (el as HTMLElement).style.transition = "";
        });

        // Coachmark primary button (#coachNext)
        await page.evaluate(() => {
          const ov = document.getElementById("coachOverlay") || document.querySelector(".coachmark-overlay");
          if (ov) {
            (ov as HTMLElement).style.display = "flex";
            ov.classList.remove("hidden");
            ov.classList.add("open", "visible", "active");
          }
        });
        await page.waitForTimeout(150);
        record(
          {
            id: "explorer:coach-btn-primary",
            file: "explorer.html",
            line: "4713-4719",
            selector: ".coach-btn.primary (#coachNext)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#coachNext")),
        );
        await page.evaluate(() => {
          (window as any).dismissCoach?.();
          const ov = document.getElementById("coachOverlay") || document.querySelector(".coachmark-overlay");
          if (ov) {
            (ov as HTMLElement).style.display = "";
            ov.classList.remove("open", "visible", "active");
          }
        });

        // Product card .add-compare-btn (unselected + .added) and header #compareBadge + compare overlay
        const firstCard = page.locator(".product-card").first();
        const addCompareBtn = firstCard.locator(".add-compare-btn");
        record(
          {
            id: "explorer:add-compare-unselected",
            file: "explorer.html",
            line: "4375-4391",
            selector: ".add-compare-btn (card hovered)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, addCompareBtn, { keepHoverLocator: firstCard }),
        );
        await page.evaluate(() => {
          const btns = document.querySelectorAll(".add-compare-btn");
          (window as any).addToCompare(btns[0], "Azure AI Foundry");
          (window as any).addToCompare(btns[1], "GitHub Copilot");
        });
        await page.waitForTimeout(200);
        record(
          {
            id: "explorer:add-compare-added",
            file: "explorer.html",
            line: "4416-4429",
            selector: ".add-compare-btn.added",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, addCompareBtn, { keepHoverLocator: firstCard }),
        );
        record(
          {
            id: "explorer:compare-basket-badge",
            file: "explorer.html",
            line: "298-305",
            selector: ".compare-basket-btn .badge (#compareBadge)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#compareBadge"), {
            interactiveLocator: page.locator(".compare-basket-btn").first(),
          }),
        );
        record(
          {
            id: "explorer:compare-trigger-btn",
            file: "explorer.html",
            line: "4791-4812",
            selector: ".compare-trigger-btn (#compareTriggerBtn)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#compareTriggerBtn")),
        );

        await page.evaluate(() => (window as any).toggleCompare(true));
        await page.waitForTimeout(200);
        record(
          {
            id: "explorer:compare-tab-active",
            file: "explorer.html",
            line: "4858-4862",
            selector: ".compare-tab-btn.active",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".compare-tab-btn.active").first()),
        );
        record(
          {
            id: "explorer:compare-export-btn",
            file: "explorer.html",
            line: "29748",
            selector: 'button[onclick="exportCompareMarkdown()"]',
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator('button[onclick="exportCompareMarkdown()"]')),
        );
        await page.evaluate(() => (window as any).toggleCompare(false));

        // Collapsed stratum "Explore" pseudo-element (both untoured and data-toured="1")
        await page.evaluate(() => {
          document.body.removeAttribute("data-toured");
          const l6 = document.getElementById("l6");
          if (l6) {
            l6.classList.remove("expanded");
            const st = document.createElement("style");
            st.id = "__t10356Explore";
            st.textContent =
              "#l6 .stratum-meta::before { animation-play-state: paused !important; animation-delay: 0s !important; } #l6 .stratum-meta > * { visibility: hidden !important; }";
            document.head.appendChild(st);
          }
        });
        await page.waitForTimeout(120);
        const l6Meta = page.locator("#l6 .stratum-meta");
        record(
          {
            id: "explorer:stratum-explore-untoured",
            file: "explorer.html",
            line: "3210-3241",
            selector: ".stratum-card:not(.expanded) .stratum-meta::before [untoured]",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, l6Meta, { pseudo: "::before", clipWidth: 64 }),
        );
        await page.evaluate(() => document.body.setAttribute("data-toured", "1"));
        await page.waitForTimeout(120);
        record(
          {
            id: "explorer:stratum-explore-toured",
            file: "explorer.html",
            line: "3226-3231",
            selector: 'body[data-toured="1"] .stratum-card:not(.expanded) .stratum-meta::before',
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, l6Meta, { pseudo: "::before", clipWidth: 64 }),
        );
        await page.evaluate(() => document.getElementById("__t10356Explore")?.remove());

        // #l7 .product-dot ("PC") and showPrimitiveParent active .primitive-chip
        await page.evaluate(() => {
          const l7 = document.getElementById("l7");
          if (l7 && !l7.classList.contains("expanded")) (l7.querySelector(".stratum-header") as HTMLElement | null)?.click();
          const keys = typeof (window as any).PRIMITIVE_DETAILS !== "undefined" ? Object.keys((window as any).PRIMITIVE_DETAILS) : [];
          if (keys[0]) (window as any).showPrimitiveParent(keys[0]);
        });
        // PRIMITIVE_DETAILS is top-level const; evaluate directly in script scope
        await page.evaluate(`(() => { const k = typeof PRIMITIVE_DETAILS !== "undefined" ? Object.keys(PRIMITIVE_DETAILS) : []; if (k[0]) showPrimitiveParent(k[0]); })()`);
        await page.waitForTimeout(250);
        record(
          {
            id: "explorer:product-dot-pc",
            file: "explorer.html",
            line: "9572",
            selector: '#l7 .product-dot ("PC")',
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#l7 .product-dot", { hasText: "PC" }).first()),
        );
        record(
          {
            id: "explorer:active-primitive-chip",
            file: "explorer.html",
            line: "28383",
            selector: "#detailPanel .primitive-chip (active)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(
            page,
            page.locator('#detailPanel .primitive-chip[style*="color:white"], #detailPanel .primitive-chip[style*="color: white"]').first(),
          ),
        );

        // .lens-clear-btn.visible & base .toggle-switch.on (stated non-text UI graphic threshold 3.0:1)
        await page.evaluate(() => {
          document.getElementById("lensClearBtn")?.classList.add("visible");
          const host = document.querySelector(".left-rail") || document.body;
          const wrap = document.createElement("button");
          wrap.id = "__t10356BaseToggle";
          wrap.type = "button";
          wrap.style.cssText = "background:transparent;border:0;padding:4px;";
          wrap.innerHTML = '<div class="toggle-switch on"></div>';
          host.prepend(wrap);
        });
        record(
          {
            id: "explorer:lens-clear-btn",
            file: "explorer.html",
            line: "3382-3401",
            selector: ".lens-clear-btn.visible (#lensClearBtn)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#lensClearBtn")),
        );
        record(
          {
            id: "explorer:toggle-switch-on-base",
            file: "explorer.html",
            line: "446-453",
            selector: ".toggle-switch.on (white ::after thumb vs track)",
            kind: "ui-graphic",
            threshold: 3.0,
          },
          await measureFourStates(page, page.locator("#__t10356BaseToggle .toggle-switch.on"), {
            interactiveLocator: page.locator("#__t10356BaseToggle"),
          }),
        );
        await page.evaluate(() => {
          document.getElementById("lensClearBtn")?.classList.remove("visible");
          document.getElementById("__t10356BaseToggle")?.remove();
        });

        // Stack Builder: .build-stack-btn, .sb-brand-mark, .sb-btn.primary, .help-dot:hover
        record(
          {
            id: "explorer:build-stack-btn",
            file: "explorer.html",
            line: "1699-1718",
            selector: ".build-stack-btn",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".build-stack-btn").first()),
        );
        await page.evaluate(() => (window as any).openStackBuilder());
        await page.waitForTimeout(250);
        if (ARTIFACT_DIR) {
          await page
            .locator(".sb-brand-mark")
            .screenshot({ path: path.join(ARTIFACT_DIR, "sb-brand-mark.png"), animations: "disabled" });
        }
        record(
          {
            id: "explorer:sb-brand-mark",
            file: "explorer.html",
            line: "1504-1517",
            selector: ".sb-brand-mark",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".sb-brand-mark"), { forceMode: "gradient" }),
        );
        record(
          {
            id: "explorer:sb-btn-primary",
            file: "explorer.html",
            line: "1682-1690",
            selector: ".sb-btn.primary",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".sb-btn.primary").first()),
        );
        const hd = page.locator("#stackBuilderOverlay .help-dot").first();
        if ((await hd.count()) > 0 && (await hd.isVisible())) {
          const hdStates = await measureFourStates(page, hd);
          record(
            {
              id: "explorer:sb-help-dot-hover",
              file: "explorer.html",
              line: "1490-1494",
              selector: ".help-dot:hover",
              kind: "normal-text",
              threshold: 4.5,
            },
            { hover: hdStates.hover, active: hdStates.active },
          );
        }
        await page.evaluate(() => (window as any).closeStackBuilder());

        // Community modal waitlist button (AC4) + Referral copy button
        await page.evaluate(() => (window as any).openCommunityModal());
        await page.waitForTimeout(250);
        record(
          {
            id: "explorer:waitlist-submit-ac4",
            file: "explorer.html",
            line: "8486-8515",
            selector: ".community-submit-btn (#waitlistSubmitBtn)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#waitlistSubmitBtn"), { forceMode: "gradient" }),
        );
        await page.evaluate(() => {
          const rf = document.getElementById("communityReferralView");
          if (rf && rf.parentElement) {
            for (const ch of Array.from(rf.parentElement.children) as HTMLElement[]) {
              if (ch !== rf) {
                ch.dataset.prevDisplay = ch.style.display;
                ch.style.display = "none";
              }
            }
            rf.style.display = "block";
          }
        });
        await page.waitForTimeout(150);
        record(
          {
            id: "explorer:referral-copy-btn",
            file: "explorer.html",
            line: "7597-7611",
            selector: ".referral-copy-btn (#referralCopyBtn)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#referralCopyBtn")),
        );
        await page.evaluate(() => {
          const rf = document.getElementById("communityReferralView");
          if (rf && rf.parentElement) {
            for (const ch of Array.from(rf.parentElement.children) as HTMLElement[]) {
              if (ch !== rf && "prevDisplay" in ch.dataset) {
                ch.style.display = ch.dataset.prevDisplay!;
                delete ch.dataset.prevDisplay;
              }
            }
            rf.style.display = "none";
          }
          (window as any).closeCommunityModal();
        });

        // Tinted indigo pills, tags, and modal buttons on explorer.html
        for (const [id, line, sel] of [
          ["explorer:mode-pill-active", "267-271", ".mode-pill.active"],
          ["explorer:rail-item-active", "388-392", ".rail-item.active"],
          ["explorer:whats-new-tag", "7902-7905", ".whats-new-tag"],
          ["explorer:find-stack-btn", "8057-8067", ".find-stack-btn"],
          ["explorer:community-join-btn", "8078-8097", ".community-join-btn"],
          ["explorer:suggest-cta", "6565-6585", ".suggest-cta"],
        ] as const) {
          const loc = page.locator(sel).first();
          if ((await loc.count()) > 0 && (await loc.isVisible())) {
            if (sel === ".community-join-btn") {
              await page.evaluate(() => {
                document.documentElement.style.scrollBehavior = "auto"; window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
                const ic = document.querySelector(".community-join-btn .nav-icon") as HTMLElement | null;
                if (ic) ic.style.display = "none";
              });
            }
            record({ id, file: "explorer.html", line, selector: sel, kind: "normal-text", threshold: 4.5 }, await measureFourStates(page, loc));
            if (sel === ".community-join-btn") {
              await page.evaluate(() => {
                const ic = document.querySelector(".community-join-btn .nav-icon") as HTMLElement | null;
                if (ic) ic.style.display = "";
              });
            }
          }
        }

        await page.evaluate(() => (window as any).openChangelog());
        await page.waitForTimeout(200);
        record(
          {
            id: "explorer:cl-version-badge",
            file: "explorer.html",
            line: "2028-2036",
            selector: ".cl-version-badge",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".cl-version-badge").first()),
        );
        await page.evaluate(() => (window as any).closeChangelog());

        await page.evaluate(() => (window as any).openWeekly());
        await page.waitForTimeout(200);
        record(
          {
            id: "explorer:weekly-chip",
            file: "explorer.html",
            line: "2264-2274",
            selector: ".weekly-chip",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".weekly-chip").first()),
        );
        await page.evaluate(() => (window as any).closeWeekly());

        await page.evaluate(() => (window as any).openCiteModal("af"));
        await page.waitForTimeout(200);
        record(
          {
            id: "explorer:cite-format-tab-active",
            file: "explorer.html",
            line: "2144-2149",
            selector: ".cite-format-tab.active",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".cite-format-tab.active").first()),
        );
        record(
          {
            id: "explorer:cite-copy-btn",
            file: "explorer.html",
            line: "2162-2177",
            selector: ".cite-copy-btn",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".cite-copy-btn").first()),
        );
        await page.evaluate(() => (window as any).closeCiteModal());

        await page.evaluate(() => (window as any).openEmbedModal("af"));
        await page.waitForTimeout(200);
        record(
          {
            id: "explorer:embed-copy-btn",
            file: "explorer.html",
            line: "7877-7883",
            selector: ".embed-copy-btn",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".embed-copy-btn").first()),
        );
        await page.evaluate(() => (window as any).closeEmbedModal());

        await page.evaluate(() => {
          (window as any).openWizard();
          (window as any).wizardAnswer(0, "coding");
          (window as any).wizardAnswer(1, "solo");
          (window as any).wizardAnswer(2, "speed");
        });
        await page.waitForTimeout(250);
        record(
          {
            id: "explorer:wizard-product-stratum",
            file: "explorer.html",
            line: "8019-8023",
            selector: ".wizard-product-stratum",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".wizard-product-stratum").first()),
        );
        record(
          {
            id: "explorer:wizard-stack-btn",
            file: "explorer.html",
            line: "8035-8044",
            selector: ".wizard-stack-btn",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".wizard-stack-btn").first()),
        );
        await page.evaluate(() => (window as any).closeWizard());

        // Filter bar, panel vote, auth XP, and surfaces (studio, hybrid, glass)
        await page.evaluate(() => (document.querySelector(".qf-chip") as HTMLElement | null)?.click());
        await page.waitForTimeout(150);
        for (const [id, line, sel] of [
          ["explorer:qf-chip-active", "6022-6026", ".qf-chip.active"],
          ["explorer:filter-active", "4496-4500", ".filter-active"],
          ["explorer:afb-tag", "7335-7345", ".active-filter-bar .afb-tag"],
        ] as const) {
          const loc = page.locator(sel).first();
          if ((await loc.count()) > 0 && (await loc.isVisible())) {
            record({ id, file: "explorer.html", line, selector: sel, kind: "normal-text", threshold: 4.5 }, await measureFourStates(page, loc));
          }
        }
        await page.evaluate(() => {
          (window as any).clearAllFilters?.();
          document.querySelector(".vote-btn")?.classList.add("voted");
          (window as any).selectProduct("af");
        });
        await page.waitForTimeout(150);
        await page.evaluate(() => {
          document.querySelector(".panel-vote-btn")?.classList.add("voted");
          const up = document.getElementById("auth-user-panel");
          if (up) up.style.display = "flex";
        });
        await page.waitForTimeout(150);
        for (const [id, line, sel] of [
          ["explorer:vote-btn-voted", "8222-8226", ".vote-btn.voted"],
          ["explorer:panel-vote-btn-voted", "7664-7668", ".panel-vote-btn.voted"],
          ["explorer:auth-xp-badge", "8172-8181", ".auth-xp-badge"],
        ] as const) {
          const loc = page.locator(sel).first();
          if ((await loc.count()) > 0 && (await loc.isVisible())) {
            record({ id, file: "explorer.html", line, selector: sel, kind: "normal-text", threshold: 4.5 }, await measureFourStates(page, loc));
          }
        }

        await page.evaluate(() => {
          const up = document.getElementById("auth-user-panel");
          if (up) up.style.display = "none";
          (window as any).closePanel?.();
          (window as any).closeDetail?.();
          document.documentElement.style.scrollBehavior = "auto"; window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
        });
        await page.waitForTimeout(150);

        for (const surf of ["studio", "hybrid", "glass"] as const) {
          await page.evaluate((s) => (window as any).setSurface(s), surf);
          await page.waitForTimeout(200);
          for (const [id, line, sel] of [
            [`explorer:find-stack-btn:${surf}`, "8057-8067", ".find-stack-btn"],
            [`explorer:community-join-btn:${surf}`, "8078-8097", ".community-join-btn"],
            [`explorer:mode-pill-active:${surf}`, "267-271", ".mode-pill.active"],
          ] as const) {
            const loc = page.locator(sel).first();
            if ((await loc.count()) > 0 && (await loc.isVisible())) {
              if (sel === ".community-join-btn" || sel === ".mode-pill.active") {
                await page.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior }); });
                await page.waitForTimeout(150);
              }
              if (sel === ".community-join-btn") {
                await page.evaluate(() => {
                  const ic = document.querySelector(".community-join-btn .nav-icon") as HTMLElement | null;
                  if (ic) ic.style.display = "none";
                });
              }
              record({ id, file: "explorer.html", line, selector: `${sel} [${surf}]`, kind: "normal-text", threshold: 4.5 }, await measureFourStates(page, loc));
              if (sel === ".community-join-btn") {
                await page.evaluate(() => {
                  const ic = document.querySelector(".community-join-btn .nav-icon") as HTMLElement | null;
                  if (ic) ic.style.display = "";
                });
              }
            }
          }
        }
      } finally {
        await ctx.close();
      }
    }

    // 2. explorer.html (mobile 390x844 -> #suggestFab, .mobile-loc-pill, .mobile-controls-toggle)
    {
      const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      try {
        await page.addInitScript(() => {
          localStorage.setItem("aosTourDone", "1");
          localStorage.setItem("aosVisitCount", "4");
        });
        await attachLocalRoutes(page);
        await page.goto(`http://${HOST}/explorer.html`, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => (window as any).__t10356AuthReady === true);
        await page.waitForTimeout(250);
        const fab = page.locator("#suggestFab");
        if (ARTIFACT_DIR) {
          await fab.screenshot({ path: path.join(ARTIFACT_DIR, "mobile-suggest-fab.png"), animations: "disabled" });
        }
        record(
          {
            id: "explorer:mobile-suggest-fab",
            file: "explorer.html",
            line: "5518-5549",
            selector: ".suggest-fab (#suggestFab @ <=640px, 22px icon)",
            kind: "icon",
            threshold: 3.0,
          },
          await measureFourStates(page, fab, { forceMode: "gradient" }),
        );
        for (const [id, line, sel] of [
          ["explorer:mobile-loc-pill", "7198-7209", ".mobile-loc-pill"],
          ["explorer:mobile-controls-toggle", "7211-7231", ".mobile-controls-toggle"],
        ] as const) {
          const loc = page.locator(sel).first();
          if ((await loc.count()) > 0 && (await loc.isVisible())) {
            record({ id, file: "explorer.html", line, selector: sel, kind: "normal-text", threshold: 4.5 }, await measureFourStates(page, loc));
          }
        }
      } finally {
        await ctx.close();
      }
    }

    // 3. build.html (/build Stack Mapper)
    {
      const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      try {
        await attachLocalRoutes(page);
        await page.goto(`http://${HOST}/build.html`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(250);
        await page.evaluate(() => {
          (document.getElementById("stackName") as HTMLInputElement).value = "Demo Stack";
          (window as any).saveStack();
        });
        await page.waitForTimeout(200);

        const rankABadge = page.locator('.rank-tier[data-rank="A"] .rank-badge');
        await page.evaluate(() => {
          (document.querySelector('.rank-tier[data-rank="A"] .rank-lv') as HTMLElement).style.visibility = "hidden";
        });
        record(
          {
            id: "build:rank-a-badge-letter",
            file: "build.html",
            line: "231-235",
            selector: '.rank-tier[data-rank="A"] .rank-badge ("A" 16px/800 large text)',
            kind: "large-text",
            threshold: 3.0,
          },
          await measureFourStates(page, rankABadge, { forceMode: "gradient" }),
        );
        await page.evaluate(() => {
          (document.querySelector('.rank-tier[data-rank="A"] .rank-lv') as HTMLElement).style.visibility = "";
        });
        const rankALv = page.locator('.rank-tier[data-rank="A"] .rank-badge .rank-lv');
        record(
          {
            id: "build:rank-a-badge-lv",
            file: "build.html",
            line: "236-238",
            selector: '.rank-tier[data-rank="A"] .rank-badge .rank-lv ("Lv.4")',
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, rankALv, {
            interactiveLocator: rankABadge,
            forceMode: "gradient",
            parentLocator: rankABadge,
          }),
        );
        record(
          {
            id: "build:catalog-filter-active",
            file: "build.html",
            line: "389-393",
            selector: ".catalog-filter-btn.active",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".catalog-filter-btn.active").first()),
        );
        record(
          {
            id: "build:stack-btn-primary",
            file: "build.html",
            line: "669-673",
            selector: ".stack-btn.primary",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".stack-btn.primary").first(), { forceMode: "gradient" }),
        );
        record(
          {
            id: "build:saved-stack-chip-active",
            file: "build.html",
            line: "711-715",
            selector: ".saved-stack-chip.active",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".saved-stack-chip.active").first()),
        );
      } finally {
        await ctx.close();
      }
    }

    // 4. index.html
    {
      const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      try {
        await attachLocalRoutes(page);
        await page.goto(`http://${HOST}/index.html`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(250);
        await page.evaluate(() => {
          const ov = document.getElementById("coachOverlay") || document.querySelector(".coachmark-overlay");
          if (ov) {
            (ov as HTMLElement).style.display = "flex";
            ov.classList.remove("hidden");
            ov.classList.add("open", "visible", "active");
          }
        });
        await page.waitForTimeout(150);
        record(
          {
            id: "index:coach-btn-primary",
            file: "index.html",
            line: "1852-1858",
            selector: ".coach-btn.primary",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".coach-btn.primary").first()),
        );
        await page.evaluate(() => {
          (window as any).dismissCoach?.();
          const ov = document.getElementById("coachOverlay") || document.querySelector(".coachmark-overlay");
          if (ov) {
            (ov as HTMLElement).style.display = "";
            ov.classList.remove("open", "visible", "active");
          }
        });

        const idxCard = page.locator(".product-card").first();
        const idxAddBtn = idxCard.locator(".add-compare-btn");
        record(
          {
            id: "index:add-compare-unselected",
            file: "index.html",
            line: "1532-1548",
            selector: ".add-compare-btn (card hovered)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, idxAddBtn, { keepHoverLocator: idxCard }),
        );
        await page.evaluate(() => {
          const btns = document.querySelectorAll(".add-compare-btn");
          (window as any).addToCompare(btns[0], "Azure AI Foundry");
          (window as any).addToCompare(btns[1], "GitHub Copilot");
        });
        await page.waitForTimeout(150);
        record(
          {
            id: "index:add-compare-added",
            file: "index.html",
            line: "1557-1570",
            selector: ".add-compare-btn.added",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, idxAddBtn, { keepHoverLocator: idxCard }),
        );
        record(
          {
            id: "index:compare-basket-badge",
            file: "index.html",
            line: "280-287",
            selector: ".compare-basket-btn .badge (#compareBadge)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#compareBadge"), {
            interactiveLocator: page.locator(".compare-basket-btn").first(),
          }),
        );
        await page.evaluate(() => (window as any).toggleCompare(true));
        await page.waitForTimeout(150);
        record(
          {
            id: "index:compare-export-btn",
            file: "index.html",
            line: "19456",
            selector: 'button[onclick="exportCompareMarkdown()"]',
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator('button[onclick="exportCompareMarkdown()"]')),
        );
        await page.evaluate(() => (window as any).toggleCompare(false));

        await page.evaluate(() => {
          const l7 = document.getElementById("l7");
          if (l7 && !l7.classList.contains("expanded")) (l7.querySelector(".stratum-header") as HTMLElement | null)?.click();
          const host = document.querySelector(".left-rail") || document.body;
          const wrap = document.createElement("button");
          wrap.id = "__t10356IdxToggle";
          wrap.type = "button";
          wrap.style.cssText = "background:transparent;border:0;padding:4px;";
          wrap.innerHTML = '<div class="toggle-switch on"></div>';
          host.prepend(wrap);
        });
        await page.evaluate(`(() => { const k = typeof PRIMITIVE_DETAILS !== "undefined" ? Object.keys(PRIMITIVE_DETAILS) : []; if (k[0]) showPrimitiveParent(k[0]); })()`);
        await page.waitForTimeout(200);
        record(
          {
            id: "index:product-dot-pc",
            file: "index.html",
            line: "3664",
            selector: '#l7 .product-dot ("PC")',
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator("#l7 .product-dot", { hasText: "PC" }).first()),
        );
        record(
          {
            id: "index:active-primitive-chip",
            file: "index.html",
            line: "18829",
            selector: "#detailPanel .primitive-chip (active)",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(
            page,
            page.locator('#detailPanel .primitive-chip[style*="color:white"], #detailPanel .primitive-chip[style*="color: white"]').first(),
          ),
        );
        record(
          {
            id: "index:toggle-switch-on-base",
            file: "index.html",
            line: "408-415",
            selector: ".toggle-switch.on (white ::after thumb vs track)",
            kind: "ui-graphic",
            threshold: 3.0,
          },
          await measureFourStates(page, page.locator("#__t10356IdxToggle .toggle-switch.on"), {
            interactiveLocator: page.locator("#__t10356IdxToggle"),
          }),
        );
        await page.evaluate(() => document.getElementById("__t10356IdxToggle")?.remove());
      } finally {
        await ctx.close();
      }
    }

    // 5. docs.html, embed.html, fingerprint.html, docs/infographic-tracker.html, concepts/heartbeat.html
    {
      const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      try {
        await attachLocalRoutes(page);
        await page.goto(`http://${HOST}/docs.html`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(150);
        record(
          {
            id: "docs:sidebar-link-active",
            file: "docs.html",
            line: "227-230",
            selector: ".sidebar-link.active",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".sidebar-link.active").first()),
        );

        await page.goto(`http://${HOST}/embed.html?product=0`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(250);
        record(
          {
            id: "embed:view-link",
            file: "embed.html",
            line: "35-41",
            selector: ".view-link",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".view-link").first()),
        );

        await page.goto(`http://${HOST}/fingerprint.html`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(200);
        await page.evaluate(() => {
          (document.getElementById("inputName") as HTMLInputElement).value = "Jane Doe";
          (document.getElementById("inputVotes") as HTMLInputElement).value = "crewai,langgraph,mem0";
          (window as any).applyInputs();
        });
        await page.waitForTimeout(200);
        record(
          {
            id: "fingerprint:update-btn",
            file: "fingerprint.html",
            line: "163-177",
            selector: ".update-btn",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".update-btn").first()),
        );
        record(
          {
            id: "fingerprint:btn-copy",
            file: "fingerprint.html",
            line: "238-243",
            selector: ".btn-copy",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".btn-copy").first()),
        );

        await page.goto(`http://${HOST}/docs/infographic-tracker.html`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(150);
        record(
          {
            id: "tracker:stratum-badge-s7",
            file: "docs/infographic-tracker.html",
            line: "391-394",
            selector: '.stratum-badge[style*="#818cf8"]',
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator('.stratum-badge[style*="818cf8"]').first()),
        );

        await page.goto(`http://${HOST}/concepts/heartbeat.html`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(150);
        record(
          {
            id: "concepts:callout-note",
            file: "concepts/heartbeat.html",
            line: "44-47",
            selector: ".callout-note",
            kind: "normal-text",
            threshold: 4.5,
          },
          await measureFourStates(page, page.locator(".callout-note").first()),
        );
      } finally {
        await ctx.close();
      }
    }

    if (ARTIFACT_DIR) {
      fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
      fs.writeFileSync(path.join(ARTIFACT_DIR, "measurements-audit.json"), JSON.stringify(rows, null, 2) + "\n", "utf8");
    }

    // Assert suggest modal rest contrast explicitly first so AC3 base export fails right at 2.98:1!
    const suggestSubmit = rows.find((r) => r.id === "explorer:suggest-submit")!;
    expect(suggestSubmit, "suggest-submit row recorded").toBeTruthy();
    expect(suggestSubmit.states.rest.ratio, "suggest-modal .btn-submit rest contrast").toBeGreaterThanOrEqual(4.5);

    for (const row of rows) {
      for (const [stateName, sample] of Object.entries(row.states)) {
        expect(sample.opacity, `${row.id} [${stateName}] opacity chain`).toBe(1);
        expect(sample.ratio, `${row.id} [${stateName}] contrast (${sample.ink} on ${sample.bg})`).toBeGreaterThanOrEqual(
          row.threshold,
        );
      }
    }
  });

  test("AC5: suggest modal :disabled rule is unreachable in code, unchanged, and reported", async ({ browser }) => {
    // 1. Static reachability audit across explorer.html and js/*.js
    const htmlSrc = fs.readFileSync(path.join(ROOT, "explorer.html"), "utf8");
    const jsFiles = fs
      .readdirSync(path.join(ROOT, "js"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => ({ name: f, src: fs.readFileSync(path.join(ROOT, "js", f), "utf8") }));

    // Verify no code path disables .btn-submit / suggest buttons
    expect(htmlSrc).not.toMatch(/suggestFormView[^;]*\.disabled\s*=\s*true/);
    expect(htmlSrc).not.toMatch(/btn-submit[^;]*\.disabled\s*=\s*true/);
    for (const jf of jsFiles) {
      expect(jf.src, `${jf.name} never disables .btn-submit`).not.toMatch(/btn-submit[^;]*\.disabled\s*=\s*true/);
    }

    // 2. Runtime verification: enabled vs forced :disabled
    const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    try {
      await page.addInitScript(() => {
        localStorage.setItem("aosTourDone", "1");
        localStorage.setItem("aosVisitCount", "4");
      });
      await attachLocalRoutes(page);
      await page.goto(`http://${HOST}/explorer.html`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => (window as any).__t10356AuthReady === true);
      await page.evaluate(() => (window as any).openSuggestModal());
      const btn = page.locator("#suggestFormView .btn-submit");
      await expect(btn).toBeVisible();
      await expect(btn).toBeEnabled();

      const enabledSample = await measureLocator(page, btn);
      expect(enabledSample.opacity).toBe(1);
      expect(enabledSample.ratio).toBeGreaterThanOrEqual(4.5);

      await btn.evaluate((el) => {
        (el as HTMLButtonElement).disabled = true;
        (el as HTMLElement).style.transition = "none";
      });
      const disabledMeta = await btn.evaluate((el) => {
        const s = getComputedStyle(el);
        return { opacity: Number(s.opacity), cursor: s.cursor };
      });
      const disabledSample = await measureLocator(page, btn);
      console.log(
        `[task-10356] suggest .btn-submit enabled=${enabledSample.ratio.toFixed(2)}:1 (op=${enabledSample.opacity}), force-disabled=${disabledSample.ratio.toFixed(2)}:1 (op=${disabledSample.opacity}, cursor=${disabledMeta.cursor})`,
      );
      // AC5: unreachable :disabled rule remains unchanged (opacity 0.4, cursor not-allowed)
      expect(disabledMeta).toEqual({ opacity: 0.4, cursor: "not-allowed" });

      if (ARTIFACT_DIR) {
        fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
        fs.writeFileSync(
          path.join(ARTIFACT_DIR, "suggest-disabled-report.json"),
          JSON.stringify({ enabled: enabledSample, forceDisabled: disabledSample, disabledMeta }, null, 2) + "\n",
          "utf8",
        );
      }
    } finally {
      await ctx.close();
    }
  });

  test("AC4: waitlist button from task-10340 r2 and task-10355 is unchanged in enabled and saving states", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    try {
      await page.addInitScript(() => {
        localStorage.setItem("aosTourDone", "1");
        localStorage.setItem("aosVisitCount", "4");
        (window as any).__t10356WaitlistHold = true;
      });
      await attachLocalRoutes(page);
      await page.goto(`http://${HOST}/explorer.html`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => (window as any).__t10356AuthReady === true);
      await page.evaluate(() => (window as any).openCommunityModal());
      const btn = page.locator("#waitlistSubmitBtn");
      await expect(btn).toBeVisible();

      const enabledCues = await btn.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          text: el.textContent!.trim(),
          bgImage: s.backgroundImage,
          outline: s.outlineStyle,
          cursor: s.cursor,
          busy: el.getAttribute("aria-busy"),
        };
      });
      expect(enabledCues.text).toBe("Join the Community");
      expect(enabledCues.bgImage).toContain("rgb(67, 56, 202)");
      expect(enabledCues.bgImage).toContain("rgb(79, 70, 229)");
      expect(enabledCues.outline).toBe("none");
      expect(enabledCues.cursor).toBe("pointer");
      expect(enabledCues.busy).toBeNull();

      const enabledStates = await measureFourStates(page, btn, { forceMode: "gradient" });
      for (const s of Object.values(enabledStates)) {
        expect(s.opacity).toBe(1);
        expect(s.ratio).toBeGreaterThanOrEqual(4.5);
      }

      await page.locator("#waitlistName").fill("Sam Person");
      await page.locator("#waitlistEmail").fill("sam@example.invalid");
      await btn.click();
      await expect.poll(() => page.evaluate(() => (window as any).__t10356WaitlistAttempts)).toBe(1);
      await page.mouse.move(1, 1);
      await expect.poll(() => btn.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(67, 56, 202)");

      const savingCues = await btn.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          text: el.textContent!.trim(),
          bgColor: s.backgroundColor,
          outline: s.outlineStyle,
          cursor: s.cursor,
          busy: el.getAttribute("aria-busy"),
        };
      });
      expect(savingCues).toEqual({
        text: "Joining\u2026",
        bgColor: "rgb(67, 56, 202)",
        outline: "dashed",
        cursor: "progress",
        busy: "true",
      });
      const savingSample = await measureLocator(page, btn, { forceMode: "gradient" });
      expect(savingSample.opacity).toBe(1);
      expect(savingSample.ratio).toBeGreaterThanOrEqual(4.5);
    } finally {
      await ctx.close();
    }
  });

  test("AC3: measurer negative controls assert input changed and detect pre-fix contrast failures", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    try {
      await page.addInitScript(() => {
        localStorage.setItem("aosTourDone", "1");
        localStorage.setItem("aosVisitCount", "4");
      });
      await attachLocalRoutes(page);
      await page.goto(`http://${HOST}/explorer.html`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => (window as any).__t10356AuthReady === true);

      // Control 1: .suggest-modal .btn-submit forced back to #818cf8 -> 2.98:1 (< 4.5:1)
      await page.evaluate(() => (window as any).openSuggestModal());
      const sgBtn = page.locator("#suggestFormView .btn-submit");
      await expect(sgBtn).toBeVisible();
      const beforeSg = await sgBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
      await sgBtn.evaluate((el) => {
        (el as HTMLElement).style.transition = "none";
        (el as HTMLElement).style.background = "#818cf8";
      });
      const afterSg = await sgBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(afterSg, "control 1 changed suggest button background").not.toBe(beforeSg);
      const oldSg = await measureLocator(page, sgBtn);
      console.log(`[task-10356] control 1 (.suggest-modal .btn-submit old #818cf8): ${oldSg.ratio.toFixed(2)}:1`);
      expect(oldSg.ratio).toBeCloseTo(2.98, 1);
      expect(oldSg.ratio).toBeLessThan(4.5);
      await page.evaluate(() => (window as any).closeSuggestModal());

      // Control 2: .sb-brand-mark forced back to old #818cf8 -> #c084fc gradient (< 4.5:1)
      await page.evaluate(() => (window as any).openStackBuilder());
      const brandMark = page.locator(".sb-brand-mark");
      await expect(brandMark).toBeVisible();
      const beforeBm = await brandMark.evaluate((el) => getComputedStyle(el).backgroundImage);
      await brandMark.evaluate((el) => {
        (el as HTMLElement).style.backgroundImage = "linear-gradient(135deg, #818cf8 0%, #c084fc 100%)";
      });
      const afterBm = await brandMark.evaluate((el) => getComputedStyle(el).backgroundImage);
      expect(afterBm, "control 2 changed .sb-brand-mark gradient").not.toBe(beforeBm);
      const oldBm = await measureLocator(page, brandMark, { forceMode: "gradient" });
      console.log(`[task-10356] control 2 (.sb-brand-mark old gradient): ${oldBm.ratio.toFixed(2)}:1`);
      expect(oldBm.ratio).toBeLessThan(4.5);
      await page.evaluate(() => (window as any).closeStackBuilder());

      // Control 3: build.html .stack-btn.primary forced back to old gradient (< 4.5:1)
      await page.goto(`http://${HOST}/build.html`, { waitUntil: "domcontentloaded" });
      const stackPrimary = page.locator(".stack-btn.primary").first();
      await expect(stackPrimary).toBeVisible();
      const beforeSp = await stackPrimary.evaluate((el) => getComputedStyle(el).backgroundImage);
      await stackPrimary.evaluate((el) => {
        (el as HTMLElement).style.transition = "none";
        (el as HTMLElement).style.backgroundImage = "linear-gradient(135deg, #818cf8, #a78bfa)";
      });
      const afterSp = await stackPrimary.evaluate((el) => getComputedStyle(el).backgroundImage);
      expect(afterSp, "control 3 changed build.html .stack-btn.primary gradient").not.toBe(beforeSp);
      const oldSp = await measureLocator(page, stackPrimary, { forceMode: "gradient" });
      console.log(`[task-10356] control 3 (build.html .stack-btn.primary old gradient): ${oldSp.ratio.toFixed(2)}:1`);
      expect(oldSp.ratio).toBeLessThan(4.5);

      // Control 4: fingerprint.html .update-btn hover forced back to #818cf8 ink on 0.22 alpha bg (< 4.5:1)
      await page.goto(`http://${HOST}/fingerprint.html`, { waitUntil: "domcontentloaded" });
      const upBtn = page.locator(".update-btn").first();
      await expect(upBtn).toBeVisible();
      await upBtn.hover();
      await page.waitForTimeout(200);
      const beforeUp = await upBtn.evaluate((el) => getComputedStyle(el).color);
      await upBtn.evaluate((el) => {
        (el as HTMLElement).style.transition = "none";
        (el as HTMLElement).style.color = "#818cf8";
      });
      const afterUp = await upBtn.evaluate((el) => getComputedStyle(el).color);
      expect(afterUp, "control 4 changed fingerprint.html .update-btn:hover color").not.toBe(beforeUp);
      const oldUp = await measureLocator(page, upBtn);
      console.log(`[task-10356] control 4 (fingerprint.html .update-btn:hover old #818cf8): ${oldUp.ratio.toFixed(2)}:1`);
      expect(oldUp.ratio).toBeLessThan(4.5);
    } finally {
      await ctx.close();
    }
  });
});
