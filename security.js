// KNGR Foods — Staff security gate (R1)
// Google login tarvatha: 1) Device approval  2) 8-digit PIN  3) 30 min idle ayithe auto lock
// Admin / Team / Restaurant panels anni ee gate dhaati maatrame open avuthayi.

import { db } from "./firebase.js";
import {
  doc, getDoc, setDoc, updateDoc, collection, getDocs, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, brandHTML, loadingHTML, ROLE_LABEL } from "./ui.js";

const IDLE_MIN = 30;          // inni nimishalu emi cheyakapothe PIN malli adugutundhi
const MAX_FAILS = 5;          // inni saarlu tappu PIN → 15 min lock
const LOCK_MIN = 15;

// ---------- Device ID (ee browser ki okka random ID) ----------
function deviceId() {
  try {
    let id = localStorage.getItem("kngr_device_id");
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^a-zA-Z0-9-]/g, "");
      localStorage.setItem("kngr_device_id", id);
    }
    return id;
  } catch (_) {
    return "no-storage";
  }
}

export function deviceLabel() {
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone/iPad" : /Windows/i.test(ua) ? "Windows" : /Mac/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const mob = /Mobi/i.test(ua) ? " (phone)" : "";
  return `${os}${mob} · ${br}`;
}

// ---------- PIN hash (PBKDF2, 150,000 rounds — guess cheyadam kashtam) ----------
function toHex(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
function randomSalt() { const a = new Uint8Array(16); crypto.getRandomValues(a); return toHex(a.buffer); }
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 150000, hash: "SHA-256" }, key, 256);
  return toHex(bits);
}

// ---------- Session (ee tab lo PIN okkasari) ----------
const unlockKey = (uid) => "kngr_unlock_" + uid;
function isUnlocked(uid) {
  try {
    const t = Number(sessionStorage.getItem(unlockKey(uid)) || 0);
    return t && Date.now() - t < IDLE_MIN * 60000;
  } catch (_) { return false; }
}
function touch(uid) { try { sessionStorage.setItem(unlockKey(uid), String(Date.now())); } catch (_) { /* ignore */ } }
export function lockNow(uid) { try { sessionStorage.removeItem(unlockKey(uid)); } catch (_) { /* ignore */ } }

function failState(email) {
  try { return JSON.parse(localStorage.getItem("kngr_pinfail_" + email)) || { n: 0, until: 0 }; } catch (_) { return { n: 0, until: 0 }; }
}
function setFail(email, s) { try { localStorage.setItem("kngr_pinfail_" + email, JSON.stringify(s)); } catch (_) { /* ignore */ } }

function shell(root, inner) {
  root.innerHTML = `
  <main class="login-screen">
    <div class="login-card rise">
      ${brandHTML()}
      ${inner}
    </div>
  </main>`;
}

// =====================================================================
// Main gate
// =====================================================================
export async function staffGate(root, me, onPass) {
  try {
    await runGate(root, me, onPass);
  } catch (ex) {
    console.error(ex);
    const perm = ex && ex.code === "permission-denied";
    shell(root, `
      <h1 class="h2">Security check fail ayyindhi</h1>
      <p class="muted">${perm
        ? "Database permission ledhu. Firebase → Firestore → <b>Rules</b> lo kotha <b>firestore.rules</b> paste chesi <b>Publish</b> chesara? Publish chesaka ee page refresh cheyandi."
        : "Emaindho problem vachindhi. Internet check chesi page refresh cheyandi."}</p>
      <p class="muted" style="font-size:12px">Error: ${esc(ex.code || ex.message || String(ex))} · ${esc(me.email || "")}</p>
      <button class="btn btn-primary btn-block" type="button" onclick="location.reload()">Refresh</button>
      <button class="btn btn-ghost btn-block" data-logout type="button" style="margin-top:8px">Logout</button>`);
  }
}

async function runGate(root, me, onPass) {
  root.innerHTML = loadingHTML("Security check…");
  const email = me.email;
  const ref = doc(db, "staff", email);

  // Owner ki staff document lekapothe create (PIN, devices kosam)
  let snap = await getDoc(ref);
  if ((!snap || !snap.exists()) && me.role === "owner") {
    await setDoc(ref, { name: me.name, email, role: "owner", active: true, createdAt: serverTimestamp() }, { merge: true });
    snap = await getDoc(ref);
  }
  const staffDoc = snap && snap.exists() ? snap.data() : {};

  // ---- 1. Device approval ----
  const did = deviceId();
  const dref = doc(db, "staff", email, "devices", did);
  let dsnap = await getDoc(dref);
  if (!dsnap || !dsnap.exists()) {
    let approved = false;
    if (me.role === "owner") {
      // Owner first device automatic ga approve; tarvatha devices approve cheyali
      const all = await getDocs(collection(db, "staff", email, "devices")).catch(() => null);
      approved = !all || all.docs.every((d) => d.data().approved !== true);
    }
    try {
      await setDoc(dref, { label: deviceLabel(), approved, createdAt: serverTimestamp(), lastSeenAt: serverTimestamp() });
      dsnap = await getDoc(dref);
    } catch (ex) {
      shell(root, `<h1 class="h2">Device register avvaledhu</h1><p class="muted">${esc(ex.code || ex.message)}</p>
        <button class="btn btn-ghost btn-block" data-logout type="button">Logout</button>`);
      return;
    }
  }
  if (dsnap.data().approved !== true) {
    renderPending(root, me, dref, () => staffGate(root, me, onPass));
    return;
  }

  // ---- 2. PIN ----
  const pass = () => {
    touch(me.user.uid);
    updateDoc(dref, { lastSeenAt: serverTimestamp() }).catch(() => {});
    startIdleLock(me.user.uid);
    onPass();
  };
  if (!staffDoc.pinHash) return renderSetPin(root, me, ref, pass);
  if (isUnlocked(me.user.uid)) return pass();
  renderEnterPin(root, me, staffDoc, pass);
}

// ---------- Device pending ----------
function renderPending(root, me, dref, retry) {
  shell(root, `
    <h1 class="h2">Device approval pending</h1>
    <p class="muted">Security kosam kotha phone/laptop nunchi login ayithe <b>Owner / Admin approve</b> cheyali.</p>
    <div class="card" style="background:var(--bg);box-shadow:none">
      <div class="label">Ee device</div>
      <strong>${esc(deviceLabel())}</strong>
      <div class="muted" style="margin:4px 0 0">${esc(me.email)} · ${esc(ROLE_LABEL[me.role] || me.role)}</div>
    </div>
    <p class="muted" style="margin-top:12px">Admin panel → <b>Team</b> tab → mee peru daggara <b>Approve device</b>. Approve ayina vente ee page automatic ga open avuthundhi.</p>
    <p class="muted"><span class="live-dot"></span>&nbsp; Waiting for approval…</p>
    <button class="btn btn-ghost btn-block" data-logout type="button">Logout</button>`);
  const unsub = onSnapshot(dref, (d) => {
    if (d.exists() && d.data().approved === true) { unsub(); retry(); }
  }, () => {});
}

// ---------- First time: PIN set ----------
function renderSetPin(root, me, ref, pass) {
  shell(root, `
    <h1 class="h2">8-digit PIN set cheyandi</h1>
    <p class="muted">Prathi saari login appudu ee PIN adugutundhi. Evariki cheppakandi.</p>
    <form id="pf" class="stack" novalidate>
      <label class="label" for="p1">Kotha PIN (8 numbers)</label>
      <input id="p1" class="input otp" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="••••••••">
      <label class="label" for="p2">PIN malli type cheyandi</label>
      <input id="p2" class="input otp" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="••••••••">
      <button id="pgo" class="btn btn-primary btn-block" type="submit">Save PIN</button>
      <p id="perr" class="err" role="alert"></p>
    </form>`);
  const $ = (id) => document.getElementById(id);
  ["p1", "p2"].forEach((i) => $(i).addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 8); }));
  $("p1").focus();
  $("pf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = $("p1").value, b = $("p2").value;
    if (!/^\d{8}$/.test(a)) return ($("perr").textContent = "PIN exact ga 8 numbers undali.");
    if (/^(\d)\1{7}$/.test(a) || a === "12345678" || a === "87654321") return ($("perr").textContent = "Easy PIN vaddu (11111111, 12345678 laantivi). Vere PIN pettandi.");
    if (a !== b) return ($("perr").textContent = "Rendu PINs match avvaledhu.");
    $("pgo").disabled = true;
    try {
      const salt = randomSalt();
      const pinHash = await hashPin(a, salt);
      await updateDoc(ref, { pinHash, pinSalt: salt, pinSetAt: serverTimestamp() });
      pass();
    } catch (ex) {
      $("perr").textContent = "PIN save avvaledhu: " + (ex.code || ex.message);
      $("pgo").disabled = false;
    }
  });
}

// ---------- PIN enter ----------
function renderEnterPin(root, me, staffDoc, pass) {
  const email = me.email;
  shell(root, `
    <h1 class="h2">PIN enter cheyandi</h1>
    <p class="muted">${esc(me.name || "")} · ${esc(email)}</p>
    <form id="pf" class="stack" novalidate>
      <label class="label" for="p1">8-digit PIN</label>
      <input id="p1" class="input otp" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password" placeholder="••••••••">
      <button id="pgo" class="btn btn-primary btn-block" type="submit">Unlock</button>
      <p id="perr" class="err" role="alert"></p>
      <p class="muted" style="margin:0;font-size:13px">PIN marchipothe Owner ki cheppandi — vaallu <b>Reset PIN</b> chestharu.</p>
      <button class="btn btn-ghost btn-block" data-logout type="button">Logout</button>
    </form>`);
  const $ = (id) => document.getElementById(id);
  $("p1").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 8); });
  $("p1").focus();

  const showLock = () => {
    const s = failState(email);
    if (s.until > Date.now()) {
      const m = Math.ceil((s.until - Date.now()) / 60000);
      $("perr").textContent = `Chala saarlu tappu PIN. ${m} min tarvatha try cheyandi.`;
      $("pgo").disabled = true;
      setTimeout(showLock, 15000);
      return true;
    }
    $("pgo").disabled = false;
    return false;
  };
  showLock();

  $("pf").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (showLock()) return;
    const pin = $("p1").value;
    if (!/^\d{8}$/.test(pin)) return ($("perr").textContent = "8 numbers type cheyandi.");
    $("pgo").disabled = true;
    $("pgo").innerHTML = '<span class="spinner spinner-sm" aria-hidden="true"></span> Checking…';
    const h = await hashPin(pin, staffDoc.pinSalt || "");
    if (h === staffDoc.pinHash) {
      setFail(email, { n: 0, until: 0 });
      pass();
      return;
    }
    const s = failState(email);
    s.n += 1;
    if (s.n >= MAX_FAILS) { s.until = Date.now() + LOCK_MIN * 60000; s.n = 0; }
    setFail(email, s);
    $("p1").value = "";
    $("pgo").textContent = "Unlock";
    $("perr").textContent = s.until > Date.now() ? `${MAX_FAILS} saarlu tappu PIN. ${LOCK_MIN} min lock.` : `PIN tappu. Inka ${MAX_FAILS - s.n} chances.`;
    showLock();
  });
}

// ---------- Idle auto-lock ----------
let idleTimer = null;
function startIdleLock(uid) {
  const bump = () => touch(uid);
  ["click", "keydown", "touchstart", "scroll"].forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
  clearInterval(idleTimer);
  idleTimer = setInterval(() => {
    if (!isUnlocked(uid)) { lockNow(uid); location.reload(); }
  }, 60000);
}
