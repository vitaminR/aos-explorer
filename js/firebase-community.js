
window.showToast = (message, type = "info") => {
  document.getElementById("aosCommunityToast")?.remove();
  const toast = document.createElement("div");
  toast.id = "aosCommunityToast";
  toast.className = `community-toast community-toast-${type}`;
  const icon = type === "success" ? "✓" : type === "error" ? "✕" : "ℹ";
  toast.innerHTML = `<span class="toast-icon">${icon}</span> <span class="toast-msg"></span>`;
  toast.querySelector(".toast-msg").textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.classList.add("show"), 10);
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 250);
  }, 3500);
};

// {a}OS Explorer — Community Stratum
// ==================================
// Auth UI, voting, and waitlist. All onclick-reachable functions exposed on window.

import {
  auth, db, isConfigured,
  signInWithGoogle, signInWithGitHub, signOut,
  onAuthStateChanged,
} from "./firebase-auth.js";
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc,
  collection, query, where, getDocs, addDoc,
  serverTimestamp, increment, getCountFromServer, Timestamp,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ─── State ────────────────────────────────────────────────────────────────────
let currentUser = null;
let localVotes = JSON.parse(localStorage.getItem("aos7_votes") || "{}");

// ─── Referral tracking ────────────────────────────────────────────────────────
// Capture ?ref= on landing and persist for the sign-up flow
const _urlRef = new URLSearchParams(window.location.search).get("ref");
if (_urlRef && _urlRef !== "") localStorage.setItem("aos7_ref", _urlRef);
const storedRef = localStorage.getItem("aos7_ref") || null;

// ─── Window-exposed functions (required for onclick="" attrs) ─────────────────
window.authSignInGoogle = async () => {
  await signInWithGoogle();
  closeAuthMenu();
  closeCommunityModal();
};

window.authSignInGitHub = async () => {
  await signInWithGitHub();
  closeAuthMenu();
  closeCommunityModal();
};

window.openCommunityModal = openCommunityModal;
window.closeCommunityModal = closeCommunityModal;
window.openAuthMenu = openAuthMenu;
window.submitWaitlist = submitWaitlist;
window.copyReferralLink = copyReferralLink;

// ─── Auth menu (header dropdown) ─────────────────────────────────────────────
function openAuthMenu(event) {
  event?.stopPropagation();
  document.getElementById("authProviderMenu")?.classList.toggle("open");
}

function closeAuthMenu() {
  document.getElementById("authProviderMenu")?.classList.remove("open");
}

// ─── Community modal ──────────────────────────────────────────────────────────
function openCommunityModal() {
  const overlay = document.getElementById("communityOverlay");
  if (!overlay) return;
  overlay.classList.add("open");
  closeAuthMenu();

  const formView = document.getElementById("communityFormView");
  const successView = document.getElementById("communitySuccessView");
  const referralView = document.getElementById("communityReferralView");

  if (currentUser) {
    // Signed-in users see their referral dashboard
    if (formView) formView.style.display = "none";
    if (successView) successView.style.display = "none";
    if (referralView) referralView.style.display = "";
    loadReferralLink(currentUser.uid);
  } else {
    if (formView) formView.style.display = "";
    if (successView) successView.style.display = "none";
    if (referralView) referralView.style.display = "none";
    // A sign-up still saving keeps its "Joining…" state; re-enabling it here let a second click
    // start a second write (task-10340).
    const btn = document.getElementById("waitlistSubmitBtn");
    if (btn && !waitlistPending) { btn.disabled = false; btn.textContent = "Join the Community"; }
    loadMemberCount();
  }
}

function closeCommunityModal() {
  document.getElementById("communityOverlay")?.classList.remove("open");
}

async function loadMemberCount() {
  const el = document.getElementById("communityMemberCount");
  if (!el) return;
  if (!db) { el.textContent = "Be among the first"; return; }
  try {
    const snap = await getCountFromServer(collection(db, "waitlist"));
    const n = snap.data().count;
    el.textContent = n > 0 ? `${n.toLocaleString()}` : "Be among the first";
  } catch {
    el.textContent = "Be among the first";
  }
}

// ─── Waitlist form ────────────────────────────────────────────────────────────
// True while a waitlist write is in flight: one sign-up, one write (task-10340).
let waitlistPending = false;

async function submitWaitlist(event) {
  event.preventDefault();
  const btn = document.getElementById("waitlistSubmitBtn");
  const error = document.getElementById("waitlistError");
  const email = document.getElementById("waitlistEmail")?.value?.trim();
  const name = document.getElementById("waitlistName")?.value?.trim() || "";
  if (!email || waitlistPending) return;

  waitlistPending = true;
  btn.disabled = true;
  // Busy for assistive technology; the pending look itself is in explorer.html (task-10340 r2).
  btn.setAttribute("aria-busy", "true");
  btn.textContent = "Joining…";
  if (error) {
    error.textContent = "";
    error.hidden = true;
  }

  try {
    if (!db) throw new Error("Waitlist database is unavailable");
    await addDoc(collection(db, "waitlist"), {
      email, name, source: "explorer",
      ref: storedRef,
      joinedAt: serverTimestamp(),
    });

    const formView = document.getElementById("communityFormView");
    const successView = document.getElementById("communitySuccessView");
    if (formView) formView.style.display = "none";
    if (successView) successView.style.display = "";
  } catch (err) {
    console.warn("[{a}OS Community] Waitlist write error:", err.message);
    if (error) {
      error.textContent = "We could not save your sign-up. Please try again.";
      error.hidden = false;
    }
    btn.disabled = false;
    btn.textContent = "Join the Community";
  } finally {
    waitlistPending = false;
    btn.removeAttribute("aria-busy");
  }
}

// ─── Referral link helpers ────────────────────────────────────────────────────
function getReferralUrl(uid) {
  return `${window.location.origin}${window.location.pathname}?ref=${uid}`;
}

function loadReferralLink(uid) {
  const url = getReferralUrl(uid);
  const mainInput = document.getElementById("referralLinkInput");
  if (mainInput) mainInput.value = url;

  // Wire share buttons
  const twitterBtn = document.getElementById("referralTwitterBtn");
  if (twitterBtn) {
    const tweet = encodeURIComponent(
      `I'm using {a}OS Explorer, the OSI model for AI. Maps every major agentic tool across 7 strata. Check it out: ${url}`
    );
    twitterBtn.onclick = () => window.open(`https://twitter.com/intent/tweet?text=${tweet}`, "_blank");
  }
  const liBtn = document.getElementById("referralLinkedinBtn");
  if (liBtn) {
    liBtn.onclick = () => window.open(
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`, "_blank"
    );
  }
}

function copyReferralLink(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  navigator.clipboard.writeText(input.value).then(() => {
    const orig = btn.textContent;
    btn.textContent = "Copied!";
    btn.classList.add("copied");
    setTimeout(() => { btn.textContent = orig; btn.classList.remove("copied"); }, 2000);
  }).catch(() => {
    input.select();
    document.execCommand("copy");
  });
}

// ─── Auth state → header UI ───────────────────────────────────────────────────
function updateAuthUI(user) {
  currentUser = user;
  const btnSignIn = document.getElementById("auth-signin-btn");
  const joinBtn = document.getElementById("communityJoinNavBtn");
  const userPanel = document.getElementById("auth-user-panel");
  const avatar = document.getElementById("auth-avatar");
  const username = document.getElementById("auth-username");
  const xpBadge = document.getElementById("auth-xp-badge");

  if (user) {
    if (btnSignIn) btnSignIn.style.display = "none";
    if (joinBtn) joinBtn.style.display = "none";
    if (userPanel) userPanel.style.display = "flex";
    if (avatar) { avatar.src = user.photoURL || ""; avatar.alt = user.displayName || "User"; }
    if (username) username.textContent = user.displayName?.split(" ")[0] || user.email?.split("@")[0] || "User";
    loadUserXP(user.uid, xpBadge);
    syncVotesFromFirestore(user.uid);
    // Wire referral link in success view (if it's visible from email signup flow)
    const successRow = document.getElementById("successReferralRow");
    const successInput = document.getElementById("successReferralInput");
    if (successRow && successInput) {
      successInput.value = getReferralUrl(user.uid);
      successRow.style.display = "flex";
    }
  } else {
    if (btnSignIn) btnSignIn.style.display = "";
    if (joinBtn) joinBtn.style.display = "";
    if (userPanel) userPanel.style.display = "none";
    if (xpBadge) xpBadge.textContent = "0 XP";
  }
}

async function bootstrapUserProfile(user) {
  if (!db) return;
  const profileRef = doc(db, "user_profiles", user.uid);
  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      // SECURITY (F-0310-D Setzer): never write role from client.
      // firestore.rules bans role on create; default non-admin = no role field.
      await setDoc(profileRef, {
        username: user.displayName || user.email?.split("@")[0] || "Anonymous",
        avatarUrl: user.photoURL || "",
        xp: 0, level: 1, streakDays: 0,
        badges: ["early_adopter"],
        referredBy: storedRef || null,
        lastActive: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
      // Clear ref — one-time attribution only
      if (storedRef) localStorage.removeItem("aos7_ref");
    } else {
      await setDoc(profileRef, { lastActive: serverTimestamp() }, { merge: true });
    }
  } catch (err) {
    console.warn("[{a}OS Community] Profile bootstrap error:", err.message);
  }
}

async function loadUserXP(uid, el) {
  if (!el || !db) return;
  try {
    const snap = await getDoc(doc(db, "user_profiles", uid));
    if (snap.exists()) el.textContent = `${snap.data().xp ?? 0} XP`;
  } catch { /* non-fatal */ }
}

// ─── Vote buttons ─────────────────────────────────────────────────────────────
function injectVoteButtons() {
  document.querySelectorAll(".product-card").forEach((card) => {
    if (card.querySelector(".vote-btn")) return;
    const onclickAttr = card.getAttribute("onclick") || "";
    const match = onclickAttr.match(/selectProduct\(['"]([^'"]+)['"]\)/);
    if (!match) return;
    const productId = match[1];

    const btn = document.createElement("button");
    btn.className = "vote-btn" + (localVotes[productId] ? " voted" : "");
    btn.dataset.productId = productId;
    btn.title = localVotes[productId] ? "Remove your vote" : "Upvote this tool";
    // Empty-vs-zero (Terra QA): never stamp a bare numeral before a count is known; the
    // card says in words that it is loading until the counts arrive (task-10339).
    btn.innerHTML = `<span class="vote-arrow">▲</span><span class="vote-count"></span>`;
    setCardCountState(btn.querySelector(".vote-count"), "loading");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleVote(productId, btn);
    });
    card.appendChild(btn);
  });
}

// Card vote count states that are not a number, in words (task-10339). A count of zero is
// the "empty" state: known, but shown as words, never a bare 0 and never a dash.
const CARD_COUNT_STATES = {
  loading: { text: "Loading", title: "Loading the community vote count" },
  empty: { text: "No votes", title: "No community votes yet" },
  unavailable: { text: "Unavailable", title: "The community vote count could not be loaded" },
};

function setCardCountState(el, state) {
  if (!el || !CARD_COUNT_STATES[state]) return;
  el.textContent = CARD_COUNT_STATES[state].text;
  el.title = CARD_COUNT_STATES[state].title;
  el.dataset.state = state;
  if (state === "empty") {
    el.dataset.loaded = "1";
    el.dataset.count = "0";
  } else {
    el.dataset.loaded = "0";
    delete el.dataset.count;
  }
}

function setVoteCountDisplay(el, count) {
  if (!el || typeof count !== "number" || !Number.isFinite(count)) return;
  if (count === 0 && el.classList.contains("vote-count")) {
    setCardCountState(el, "empty");
    return;
  }
  el.textContent = String(count);
  el.dataset.loaded = "1";
  el.dataset.count = String(count);
  if (el.classList.contains("vote-count")) {
    delete el.dataset.state;
    el.removeAttribute("title");
  } else if (el.dataset.state === "unavailable") {
    delete el.dataset.state;
    el.removeAttribute("title");
    const label = el.parentElement?.querySelector(".panel-vote-label");
    if (label) label.hidden = false;
  }
}

// The count could not be known (no database, read error, or a vote record without a
// numeric count). Say so in plain words: a failed load is neither zero nor a number,
// and a placeholder glyph is not a state (empty ≠ zero). The panel row is narrow, so
// the "community votes" label steps aside while the words take the count's place.
function setVoteCountUnavailable(el) {
  if (!el) return;
  el.textContent = "Unavailable";
  el.dataset.loaded = "0";
  el.dataset.state = "unavailable";
  el.title = "The community vote count could not be loaded";
  const label = el.parentElement?.querySelector(".panel-vote-label");
  if (label) label.hidden = true;
}

function setAllCardCountsUnavailable() {
  document.querySelectorAll(".vote-btn .vote-count").forEach((el) => setCardCountState(el, "unavailable"));
}

async function loadAllVoteCounts() {
  if (!db) {
    setAllCardCountsUnavailable();
    return;
  }
  try {
    const snap = await getDocs(collection(db, "votes"));
    const counts = new Map();
    snap.forEach((d) => counts.set(d.id, d.data().count));
    document.querySelectorAll(".vote-btn[data-product-id]").forEach((btn) => {
      const el = btn.querySelector(".vote-count");
      if (!el) return;
      if (!counts.has(btn.dataset.productId)) {
        // Loaded, and this tool has no vote record: a genuine zero, shown as words.
        setVoteCountDisplay(el, 0);
        return;
      }
      const c = counts.get(btn.dataset.productId);
      // Only a real number is a count; anything else is an unknown, not zero (empty ≠ zero).
      if (typeof c === "number" && Number.isFinite(c)) setVoteCountDisplay(el, c);
      else setCardCountState(el, "unavailable");
    });
  } catch (err) {
    console.warn("[{a}OS Community] Vote count load error:", err.message);
    setAllCardCountsUnavailable();
  }
}

// Products whose vote write is still in flight: one write at a time per product, so fast
// repeat clicks cannot start a second write or flip the shown state (task-10350).
const votesInFlight = new Set();

function setVotePending(productId, pending) {
  const buttons = [document.querySelector(`.vote-btn[data-product-id="${productId}"]`)];
  const panelBtn = document.getElementById("panelVoteBtn");
  if (panelBtn && panelBtn.dataset.productId === productId) buttons.push(panelBtn);
  for (const button of buttons) {
    if (!button) continue;
    button.classList.toggle("vote-pending", pending);
    if (pending) button.setAttribute("aria-busy", "true");
    else button.removeAttribute("aria-busy");
  }
}

async function toggleVote(productId, btn) {
  if (votesInFlight.has(productId)) return; // a write for this product is still pending
  const wasVoted = !!localVotes[productId];
  const countEl = btn.querySelector(".vote-count");
  const loaded = countEl?.dataset.loaded === "1";
  const known = Number(countEl?.dataset.count);
  // The count is only adjusted when it is known; a loading or unavailable count keeps its
  // words instead of showing a made-up number (task-10339).
  const currentCount = loaded && Number.isFinite(known) ? known : null;
  // What the button showed before the click, so a failed save can put it back (task-10340).
  const before = {
    voted: localVotes[productId],
    title: btn.title,
    countText: countEl?.textContent,
    countLoaded: countEl?.dataset.loaded,
    countValue: countEl?.dataset.count,
    countState: countEl?.dataset.state,
    countTitle: countEl?.getAttribute("title"),
  };

  // Optimistic update
  if (wasVoted) {
    delete localVotes[productId];
    btn.classList.remove("voted");
    btn.title = "Upvote this tool";
    if (countEl && currentCount !== null) setVoteCountDisplay(countEl, Math.max(0, currentCount - 1));
  } else {
    localVotes[productId] = Date.now();
    btn.classList.add("voted");
    btn.title = "Remove your vote";
    if (countEl && currentCount !== null) setVoteCountDisplay(countEl, currentCount + 1);
  }
  localStorage.setItem("aos7_votes", JSON.stringify(localVotes));
  syncPanelVoteBtn(productId);

  if (currentUser && db) {
    const voteDocId = `${currentUser.uid}_${productId}`;
    const voteRef = doc(db, "user_votes", voteDocId);
    const countRef = doc(db, "votes", productId);
    // The user's vote is the user_votes record. If writing it fails, nothing was saved: put the
    // button, the count and the stored vote back as they were and say so. If only the count
    // update after it fails, the vote itself was saved, so the vote stays (logged as before).
    let voteRecordSaved = false;
    votesInFlight.add(productId);
    setVotePending(productId, true);
    try {
      if (wasVoted) {
        await deleteDoc(voteRef);
        voteRecordSaved = true;
        await setDoc(countRef, { count: increment(-1) }, { merge: true });
      } else {
        await setDoc(voteRef, { uid: currentUser.uid, productId, votedAt: serverTimestamp() });
        voteRecordSaved = true;
        await setDoc(countRef, { count: increment(1) }, { merge: true });
      }
    } catch (err) {
      console.warn("[{a}OS Community] Vote sync error:", err.message);
      if (!voteRecordSaved) {
        if (before.voted) localVotes[productId] = before.voted;
        else delete localVotes[productId];
        btn.classList.toggle("voted", !!before.voted);
        btn.title = before.title;
        if (countEl) {
          countEl.textContent = before.countText;
          for (const [key, value] of [
            ["loaded", before.countLoaded],
            ["count", before.countValue],
            ["state", before.countState],
          ]) {
            if (value === undefined) delete countEl.dataset[key];
            else countEl.dataset[key] = value;
          }
          if (before.countTitle === null) countEl.removeAttribute("title");
          else countEl.title = before.countTitle;
        }
        localStorage.setItem("aos7_votes", JSON.stringify(localVotes));
        syncPanelVoteBtn(productId);
        window.showToast("Your vote was not saved. Please try again.", "error");
      }
    } finally {
      votesInFlight.delete(productId);
      setVotePending(productId, false);
    }
  } else if (!currentUser) {
    showVoteNudge();
  }
}

function showVoteNudge() {
  document.getElementById("voteNudge")?.remove();
  const nudge = document.createElement("div");
  nudge.id = "voteNudge";
  nudge.className = "vote-nudge";
  nudge.innerHTML = `Sign in to make your votes count &nbsp;<button onclick="openCommunityModal()">Join free</button>`;
  document.body.appendChild(nudge);
  setTimeout(() => nudge.remove(), 4000);
}

async function syncVotesFromFirestore(uid) {
  if (!db) return;
  try {
    const q = query(collection(db, "user_votes"), where("uid", "==", uid));
    const snap = await getDocs(q);
    snap.forEach((d) => {
      const { productId } = d.data();
      if (productId && !localVotes[productId]) {
        localVotes[productId] = Date.now();
      }
    });
    localStorage.setItem("aos7_votes", JSON.stringify(localVotes));
    // Refresh button states
    document.querySelectorAll(".vote-btn").forEach((btn) => {
      const pid = btn.dataset.productId;
      btn.classList.toggle("voted", !!localVotes[pid]);
      btn.title = localVotes[pid] ? "Remove your vote" : "Upvote this tool";
    });
  } catch (err) {
    console.warn("[{a}OS Community] Vote sync error:", err.message);
  }
}

// ─── Detail panel vote integration ───────────────────────────────────────────
// Called by selectProduct() in explorer.html after the panel renders.
window._communityProductSelected = async (productId) => {
  const panelBtn = document.getElementById("panelVoteBtn");
  const panelCount = document.getElementById("panelVoteCount");
  if (!panelBtn) return;

  // Mark product on button for cross-sync
  panelBtn.dataset.productId = productId;

  // Immediate local state from localStorage
  panelBtn.classList.toggle("voted", !!localVotes[productId]);
  panelBtn.textContent = localVotes[productId] ? "▲ Voted" : "▲ Vote";

  // Wire panel vote button to reuse card toggle logic
  window.togglePanelVote = () => {
    const cardBtn = document.querySelector(`.vote-btn[data-product-id="${productId}"]`);
    if (cardBtn) {
      cardBtn.click();
    } else {
      // Card not visible (filtered out) — call toggleVote directly
      toggleVote(productId, panelBtn);
    }
    // Sync panel button state after a tick
    setTimeout(() => {
      panelBtn.classList.toggle("voted", !!localVotes[productId]);
      panelBtn.textContent = localVotes[productId] ? "▲ Voted" : "▲ Vote";
    }, 60);
  };

  // Load real count from Firestore
  if (!db) {
    setVoteCountUnavailable(panelCount);
    return;
  }
  try {
    const snap = await getDoc(doc(db, "votes", productId));
    if (panelCount) {
      if (snap.exists()) {
        const c = snap.data().count;
        // Real number only; a record without a numeric count is an unknown, not zero.
        if (typeof c === "number" && Number.isFinite(c)) setVoteCountDisplay(panelCount, c);
        else setVoteCountUnavailable(panelCount);
      } else {
        // Loaded, no vote doc → genuine zero.
        setVoteCountDisplay(panelCount, 0);
      }
    }
  } catch {
    setVoteCountUnavailable(panelCount);
  }
};

// Keep panel button in sync when card vote button is toggled
function syncPanelVoteBtn(productId) {
  const panelBtn = document.getElementById("panelVoteBtn");
  if (panelBtn && panelBtn.dataset.productId === productId) {
    panelBtn.classList.toggle("voted", !!localVotes[productId]);
    panelBtn.textContent = localVotes[productId] ? "▲ Voted" : "▲ Vote";
  }
}

// ─── Trending products ────────────────────────────────────────────────────────
async function loadTrendingProducts() {
  if (!db) return;
  try {
    const sevenDaysAgo = Timestamp.fromMillis(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const q = query(collection(db, "user_votes"), where("votedAt", ">=", sevenDaysAgo));
    const snap = await getDocs(q);
    const counts = {};
    snap.forEach(d => {
      const pid = d.data().productId;
      if (pid) counts[pid] = (counts[pid] || 0) + 1;
    });
    const top5 = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id]) => id);
    if (window.renderTrendingBanner) window.renderTrendingBanner(top5);
  } catch (err) {
    console.warn("[{a}OS Community] Trending load error:", err.message);
  }
}

// ─── Stratum Watchlist (Firestore sync) ──────────────────────────────────────
async function syncWatchlistFromFirestore(uid) {
  if (!db) return;
  try {
    const snap = await getDocs(query(collection(db, "watchlists"), where("uid", "==", uid)));
    const watched = {};
    // Old docs used {stratum}; hardened-rules docs use {itemId, itemType}.
    snap.forEach(d => {
      const data = d.data();
      const stratum = data.stratum || (data.itemType === "stratum" ? data.itemId : null);
      if (stratum) watched[stratum] = true;
    });
    localStorage.setItem("aos7_watched", JSON.stringify(watched));
    if (window._syncWatchButtons) window._syncWatchButtons(watched);
  } catch (err) {
    console.warn("[{a}OS Community] Watchlist sync error:", err.message);
  }
}

window._firestoreToggleWatch = async (stratumId, isWatching) => {
  if (!db || !currentUser) return;
  const docId = `${currentUser.uid}_${stratumId}`;
  const ref = doc(db, "watchlists", docId);
  try {
    if (isWatching) {
      // Schema matches the hardened firestore.rules watchlists block:
      // docId must be `${uid}_${itemId}` and the doc must carry these four keys.
      await setDoc(ref, {
        uid: currentUser.uid,
        itemId: stratumId,
        itemType: "stratum",
        savedAt: serverTimestamp(),
      });
      window.showToast("Saved to your account watchlist", "success");
    } else {
      await deleteDoc(ref);
      window.showToast("Removed from watchlist", "info");
    }
  } catch (err) {
    console.warn("[{a}OS Community] Watchlist toggle error:", err.message);
  }
};


// ─── Return Hooks: Recent Activity Feed (task-0312) ──────────────────────────
// Resolves to an array when the feed was read (an empty array means zero records) and to null
// when it could not be read (no database, or a read error). Empty is not zero: a caller must
// not show a failed load as an empty feed (task-10335 F4).
window.loadRecentActivityFeed = async (limitCount = 10) => {
  if (!db) return null;
  try {
    const snap = await getDocs(query(collection(db, "activity")));
    const items = [];
    snap.forEach(d => {
      const data = d.data();
      items.push({ id: d.id, ...data });
    });
    items.sort((a, b) => {
      const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : (a.timestamp || 0);
      const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : (b.timestamp || 0);
      return tB - tA;
    });
    return items.slice(0, limitCount);
  } catch (err) {
    console.warn("[{a}OS Community] Activity feed load error:", err.message);
    return null;
  }
};

// SECURITY (task-0312 F-0312-C Setzer): never interpolate untrusted activity fields into
// innerHTML. Admin-written activity is still attacker-shaped if an admin account is
// compromised or a future rule slip lets non-admin write. Use textContent + DOM nodes.
window.renderRecentActivity = async (containerId = "communityActivityFeed") => {
  const container = document.getElementById(containerId);
  if (!container) return;
  const items = await window.loadRecentActivityFeed(10);
  container.replaceChildren();
  if (!Array.isArray(items)) {
    // The feed could not be read. Say so, in words that are not the zero-records message.
    const failed = document.createElement("div");
    failed.className = "activity-empty-state activity-load-error";
    failed.setAttribute("role", "status");
    // The box style inherits --text-tertiary, which paints under 4.5:1 on --bg-card at this
    // commit. A failure message has to be readable, so it takes the primary text token.
    failed.style.color = "var(--text-primary)";
    const p = document.createElement("p");
    p.textContent = "The community activity feed could not be loaded. Please try again later.";
    failed.appendChild(p);
    container.appendChild(failed);
    return;
  }
  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "activity-empty-state";
    const p = document.createElement("p");
    p.textContent = "No recent community activity yet. Approved contributions and catalog updates will appear here.";
    empty.appendChild(p);
    container.appendChild(empty);
    return;
  }
  const frag = document.createDocumentFragment();
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "activity-item";
    row.dataset.id = String(item.id ?? "");

    const typeEl = document.createElement("span");
    typeEl.className = "activity-type-badge";
    typeEl.textContent = item.type || "Update";

    const titleEl = document.createElement("span");
    titleEl.className = "activity-title";
    titleEl.textContent = item.title || item.name || "Catalog Item";

    const descEl = document.createElement("span");
    descEl.className = "activity-desc";
    descEl.textContent = item.description || "";

    row.append(typeEl, titleEl, descEl);
    frag.appendChild(row);
  }
  container.appendChild(frag);
};
// ─── Ally-Only AI Policy Gate (task-0311 / F-0311-D) ─────────────────────────
// ALLOWLIST (fail-closed). Must stay aligned with firestore.rules isAllyOriginCountry.
// Terra QA 2026-08-03: denylist was wrong control shape + broken \b escapes.
const ALLY_ORIGIN_CODES = new Set([
  "US", "USA", "UNITED STATES", "UNITED STATES OF AMERICA", "AMERICA",
  "CA", "CAN", "CANADA",
  "GB", "UK", "UNITED KINGDOM", "GREAT BRITAIN", "ENGLAND", "SCOTLAND", "WALES",
  "AU", "AUS", "AUSTRALIA",
  "NZ", "NEW ZEALAND",
  "JP", "JPN", "JAPAN",
  "KR", "KOR", "KOREA", "SOUTH KOREA", "REPUBLIC OF KOREA",
  "DE", "DEU", "GERMANY",
  "FR", "FRA", "FRANCE",
  "IT", "ITA", "ITALY",
  "ES", "ESP", "SPAIN",
  "NL", "NLD", "NETHERLANDS",
  "BE", "BEL", "BELGIUM",
  "PL", "POL", "POLAND",
  "NO", "NOR", "NORWAY",
  "SE", "SWE", "SWEDEN",
  "DK", "DNK", "DENMARK",
  "FI", "FIN", "FINLAND",
  "IE", "IRL", "IRELAND",
  "PT", "PRT", "PORTUGAL",
  "CZ", "CZE", "CZECH", "CZECH REPUBLIC",
  "AT", "AUT", "AUSTRIA",
  "CH", "CHE", "SWITZERLAND",
  "IL", "ISR", "ISRAEL",
  "TW", "TWN", "TAIWAN",
  "SG", "SGP", "SINGAPORE",
  "IN", "IND", "INDIA",
  "MX", "MEX", "MEXICO",
  "BR", "BRA", "BRAZIL",
  "PH", "PHL", "PHILIPPINES",
  "TH", "THA", "THAILAND",
  "MY", "MYS", "MALAYSIA",
  "ID", "IDN", "INDONESIA",
  "UA", "UKR", "UKRAINE",
  "RO", "ROU", "ROMANIA",
  "HU", "HUN", "HUNGARY",
  "GR", "GRC", "GREECE",
  "TR", "TUR", "TURKEY", "TURKIYE",
  "ZA", "ZAF", "SOUTH AFRICA",
  "LT", "LTU", "LITHUANIA",
  "LV", "LVA", "LATVIA",
  "EE", "EST", "ESTONIA",
  "SK", "SVK", "SLOVAKIA",
  "SI", "SVN", "SLOVENIA",
  "HR", "HRV", "CROATIA",
  "BG", "BGR", "BULGARIA",
  "LU", "LUX", "LUXEMBOURG",
  "IS", "ISL", "ICELAND",
  "MT", "MLT", "MALTA",
  "CY", "CYP", "CYPRUS",
]);

// Returns the allowlist token an accepted input matched (for example "US" for "U.S." or " us "),
// or null when the input is not an ally origin. submitToolContribution writes this token, never
// the raw input: every token passes the firestore.rules check isAllyOriginCountry, while a raw
// dotted or padded spelling does not (task-10335 F2).
function canonicalAllyOrigin(originCountry) {
  if (!originCountry || typeof originCountry !== "string") return null;
  // Terra QA: trim AFTER punctuation→space so trailing '.' / '-' cannot leave a sticky space.
  // Collapse spaces, then also try code-form (no spaces) so "U.S." / "U.K." / "U.S.A." match US/UK/USA.
  const normalized = originCountry
    .toUpperCase()
    .replace(/[.,;:_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (normalized.length < 2 || normalized.length > 64) return null;
  if (ALLY_ORIGIN_CODES.has(normalized)) return normalized;
  const codeForm = normalized.replace(/\s+/g, "");
  if (codeForm.length >= 2 && codeForm.length <= 64 && ALLY_ORIGIN_CODES.has(codeForm)) return codeForm;
  return null;
}

function isAllyOrigin(originCountry) {
  return canonicalAllyOrigin(originCountry) !== null;
}

// ─── Contribution Flow & Moderation Queue (task-0311) ─────────────────────────
window.isAllyOrigin = isAllyOrigin;

window.submitToolContribution = async (toolData) => {
  if (!db || !currentUser) {
    throw new Error("Sign-in required to submit a tool contribution.");
  }
  const { name, category, stratum, originCountry, description, link } = toolData || {};
  if (!name || !stratum || !originCountry) {
    throw new Error("Missing required fields: name, stratum, and originCountry are required.");
  }
  const canonicalOrigin = canonicalAllyOrigin(originCountry);
  if (canonicalOrigin === null) {
    throw new Error("Ally-Only AI Policy violation: non-ally origin products are strictly excluded from {a}OS.");
  }

  const ref = await addDoc(collection(db, "tools"), {
    name,
    category: category || "general",
    stratum,
    originCountry: canonicalOrigin,
    description: description || "",
    link: link || "",
    submittedBy: currentUser.uid,
    status: "pending",
    createdAt: serverTimestamp(),
  });
  window.showToast("Tool submitted for moderation queue", "success");
  return { id: ref.id, status: "pending" };
};

window.submitReviewContribution = async (reviewData) => {
  if (!db || !currentUser) {
    throw new Error("Sign-in required to submit a review.");
  }
  const { productId, rating, comment } = reviewData || {};
  if (!productId || !comment) {
    throw new Error("Missing required fields: productId and comment are required.");
  }

  const ref = await addDoc(collection(db, "reviews"), {
    productId,
    rating: Number(rating) || 5,
    comment,
    userId: currentUser.uid,
    status: "pending",
    createdAt: serverTimestamp(),
  });
  window.showToast("Review submitted for moderation queue", "success");
  return { id: ref.id, status: "pending" };
};

window.checkIsAdmin = async (uid) => {
  if (!db || !uid) return false;
  try {
    const snap = await getDoc(doc(db, "user_profiles", uid));
    return snap.exists() && snap.data().role === "admin";
  } catch {
    return false;
  }
};

window.loadAdminModerationQueue = async () => {
  if (!db || !currentUser) return { tools: [], reviews: [] };
  const isAdmin = await window.checkIsAdmin(currentUser.uid);
  if (!isAdmin) {
    throw new Error("Admin access required to view moderation queue.");
  }
  try {
    const toolsSnap = await getDocs(query(collection(db, "tools"), where("status", "==", "pending")));
    const reviewsSnap = await getDocs(query(collection(db, "reviews"), where("status", "==", "pending")));
    const tools = [];
    const reviews = [];
    toolsSnap.forEach(d => tools.push({ id: d.id, ...d.data() }));
    reviewsSnap.forEach(d => reviews.push({ id: d.id, ...d.data() }));
    return { tools, reviews };
  } catch (err) {
    console.warn("[{a}OS Community] Moderation queue load error:", err.message);
    return { tools: [], reviews: [] };
  }
};

window.approveSubmission = async (collectionName, docId) => {
  if (!db || !currentUser) return;
  const isAdmin = await window.checkIsAdmin(currentUser.uid);
  if (!isAdmin) throw new Error("Admin access required to approve submissions.");
  await updateDoc(doc(db, collectionName, docId), {
    status: "approved",
    approvedAt: serverTimestamp(),
    approvedBy: currentUser.uid,
  });
  window.showToast("Submission approved & published", "success");
};

window.rejectSubmission = async (collectionName, docId) => {
  if (!db || !currentUser) return;
  const isAdmin = await window.checkIsAdmin(currentUser.uid);
  if (!isAdmin) throw new Error("Admin access required to reject submissions.");
  await updateDoc(doc(db, collectionName, docId), {
    status: "rejected",
    rejectedAt: serverTimestamp(),
    rejectedBy: currentUser.uid,
  });
  window.showToast("Submission rejected", "info");
};

// ─── DOM ready ────────────────────────────────────────────────────────────────
// type="module" scripts are deferred — DOM may already be ready when this runs
function init() {
  injectVoteButtons();
  loadAllVoteCounts();
  loadTrendingProducts();

  // Close auth menu when clicking outside the auth zone
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#authZone")) closeAuthMenu();
  });

  // Close community modal on Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeCommunityModal();
      closeAuthMenu();
    }
  });

  // Sign-out button
  document.getElementById("auth-signout-btn")?.addEventListener("click", async () => {
    await signOut();
    localVotes = {};
    localStorage.removeItem("aos7_votes");
    document.querySelectorAll(".vote-btn").forEach((btn) => {
      btn.classList.remove("voted");
      btn.title = "Upvote this tool";
    });
  });

  if (!isConfigured) {
    document.getElementById("auth-signin-btn")?.style &&
      (document.getElementById("auth-signin-btn").style.display = "none");
    return;
  }

  onAuthStateChanged(auth, (user) => {
    updateAuthUI(user);
    if (user) bootstrapUserProfile(user);
    if (user) syncWatchlistFromFirestore(user.uid);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
