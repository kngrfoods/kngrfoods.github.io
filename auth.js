// KNGR Foods — Login (customer password + staff Google) + role check
// Customer: mobile + password (register / login).
// Staff (Owner, Admin, Team, Delivery, Restaurant): Google (Gmail) login → device approval → 8-digit PIN.

import { auth, db, OWNERS, OWNER_EMAILS } from "./firebase.js";
import {
  onAuthStateChanged, signOut, GoogleAuthProvider, signInWithPopup,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { staffGate } from "./security.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, loadingHTML, brandHTML, isValidIndianMobile, ROLE_LABEL } from "./ui.js";

// ---------- Phone helpers ----------
// Password accounts lo mobile number ni ila email ga save chestham: 919776933614@kngrfoods.app
const EMAIL_DOMAIN = "kngrfoods.app";
const emailOf = (digits) => `91${digits}@${EMAIL_DOMAIN}`;

// User mobile number (+91…) — OTP login ayina, password login ayina
export function phoneOf(user) {
  if (!user) return "";
  if (user.phoneNumber) return user.phoneNumber;
  const m = /^91([6-9]\d{9})@/.exec(user.email || "");
  return m ? "+91" + m[1] : "";
}

// ---------- Role ----------
// Google login: owner (firebase.js OWNERS) leka "staff/{gmail}" document lo role
// Password login (mobile): customer
export const isGoogleUser = (user) => !!user && (user.providerData || []).some((p) => p.providerId === "google.com");

export async function getRole(user) {
  if (isGoogleUser(user) && user.email) {
    const email = user.email.toLowerCase();
    if (OWNER_EMAILS.includes(email)) return { role: "owner", name: OWNERS[email], email, phone: "" };
    try {
      const snap = await getDoc(doc(db, "staff", email));
      if (snap.exists() && snap.data().active !== false) {
        const s = snap.data();
        return { ...s, role: s.role, name: s.name, email, phone: s.phone || "" };
      }
    } catch (e) {
      console.warn("Role check failed:", e.code || e.message);
    }
    return { role: "none", name: user.displayName || "", email, phone: "" };
  }
  return { role: "customer", name: user.displayName || "", email: "", phone: phoneOf(user) };
}

export async function logout() {
  await signOut(auth);
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-logout]")) logout();
});

// ---------- Panel pages (admin / team / restaurant) ----------
export function startApp({ root, allowed = null, title, subtitle, onReady, panel }) {
  root.innerHTML = loadingHTML();
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      renderLogin(root, { mode: "staff", staffPanel: panel, title, subtitle });
      return;
    }
    root.innerHTML = loadingHTML("Checking access…");
    const who = await getRole(user);
    if (allowed && !allowed.includes(who.role)) {
      renderNoAccess(root, who);
      return;
    }
    const me = { user, ...who };
    if (["owner", "admin", "team", "delivery", "restaurant"].includes(who.role)) {
      staffGate(root, me, () => onReady(me));   // device approval + 8-digit PIN
    } else {
      onReady(me);
    }
  });
}

function renderNoAccess(root, who) {
  root.innerHTML = `
  <main class="center-screen rise">
    ${brandHTML()}
    <div class="card narrow">
      <h1 class="h2">Access ledhu</h1>
      <p class="muted">${who.email ? `Ee Gmail (<b>${esc(who.email)}</b>)` : `Ee account (<b>${esc(who.phone)}</b>)`} ki ee panel open chese permission ledhu.
      ${who.role !== "none" ? `Mee role: <b>${esc(ROLE_LABEL[who.role] || who.role)}</b>.` : ""}</p>
      <p class="muted">Staff ayithe Owner ni adigi mee <b>Gmail</b> ni Team lo add cheyamandi, tarvatha "Continue with Google" tho login avvandi.</p>
      <div class="row gap">
        <a class="btn btn-primary" href="./">Home ki vellandi</a>
        <button class="btn btn-ghost" data-logout type="button">Logout</button>
      </div>
    </div>
  </main>`;
}

// ---------- Errors ----------
function friendlyError(e) {
  const code = e && e.code ? e.code : "";
  const map = {
    "auth/invalid-phone-number": "Phone number tappu. 10 digits check cheyandi.",
    "auth/too-many-requests": "Chala saarlu try chesaru. Konchem sepu aagi malli try cheyandi.",
    "auth/invalid-verification-code": "OTP tappu. Malli check chesi type cheyandi.",
    "auth/code-expired": "OTP expire ayyindhi. 'Change number' nokki malli OTP theesukondi.",
    "auth/unauthorized-domain": "Ee website Firebase lo add avvaledhu (Authorized domains check cheyandi).",
    "auth/operation-not-allowed": "Firebase lo ee login method enable avvaledhu (Authentication → Sign-in method).",
    "auth/billing-not-enabled": "Real SMS kosam Firebase Blaze plan kavali. Testing ki test numbers (123456) vaadandi.",
    "auth/quota-exceeded": "Ivvalti SMS limit ayipoyindhi. Repu try cheyandi leka test number vaadandi.",
    "auth/network-request-failed": "Internet connection check cheyandi.",
    "auth/captcha-check-failed": "Security check fail ayyindhi. Page refresh chesi malli try cheyandi.",
    "auth/email-already-in-use": "Ee mobile number tho already account undhi. 'Login' tab lo login avvandi.",
    "auth/invalid-credential": "Mobile number leka password tappu.",
    "auth/wrong-password": "Password tappu.",
    "auth/user-not-found": "Ee number tho account ledhu. 'New account' create cheyandi.",
    "auth/weak-password": "Password kanisam 6 characters undali."
  };
  return map[code] || `Emaindho problem vachindhi (${code || e.message}). Malli try cheyandi.`;
}

// ---------- Login screen ----------
// mode: "all" (main link: customer + staff buttons) | "customer" | "staff"
const STAFF = {
  admin: { label: "Admin", page: "admin.html", title: "Admin login" },
  team: { label: "Team / Delivery", page: "team.html", title: "Team & Delivery login" },
  restaurant: { label: "Restaurant", page: "restaurant.html", title: "Restaurant login" }
};

export function renderLogin(root, opts = {}) {
  const mode = opts.mode || "all";
  root.innerHTML = `
  <main class="login-screen">
    <div class="login-card rise">
      <div id="lg-top">${brandHTML()}</div>
      <section id="lg-cust" ${mode === "staff" ? "hidden" : ""}></section>
      <section id="lg-staff" ${mode === "staff" ? "" : "hidden"}></section>
      ${mode === "all" ? `
      <section id="lg-staff-pick" class="staff-pick">
        <div class="divider"><span>KNGR team login</span></div>
        <div class="staff-btns">
          ${Object.entries(STAFF).map(([k, v]) => `<button class="btn btn-ghost btn-sm" type="button" data-staff="${k}">${v.label}</button>`).join("")}
        </div>
      </section>` : ""}
      <div id="recaptcha-wrap"><div id="recaptcha-box"></div></div>
    </div>
  </main>`;

  if (mode !== "staff") renderCustomer(root, opts);
  if (mode === "staff") renderStaff(root, opts.staffPanel, opts, false);

  const pick = root.querySelector("#lg-staff-pick");
  if (pick) pick.addEventListener("click", (e) => {
    const b = e.target.closest("[data-staff]");
    if (!b) return;
    renderStaff(root, b.dataset.staff, opts, true);
  });
}

export const GOOGLE_SVG = `<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

// Google popup errors → simple message
export function googleError(ex) {
  const c = ex.code || "";
  return c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request" ? "Google window close chesaru. Malli try cheyandi."
    : c === "auth/popup-blocked" ? "Browser popup block chesindhi. Popups allow chesi malli try cheyandi (Chrome lo open cheyandi)."
    : c === "auth/operation-not-allowed" ? "Firebase lo Google sign-in enable avvaledhu."
    : c === "auth/unauthorized-domain" ? "Ee website Firebase Authorized domains lo ledhu."
    : c === "auth/credential-already-in-use" || c === "auth/email-already-in-use" ? "Ee Gmail tho already vere KNGR account undhi. Logout chesi 'Continue with Google' tho aa account lo login avvandi."
    : c === "auth/provider-already-linked" ? "Ee account ki Google already link ayyindhi."
    : friendlyError(ex);
}

// ----- Customer: Login / Register (password + Google) -----
function renderCustomer(root, opts) {
  const box = root.querySelector("#lg-cust");
  box.innerHTML = `
    <h1 class="h2">${esc(opts.title || "Welcome to KNGR Foods")}</h1>
    <p class="muted">${esc(opts.subtitle || "Kashinagar lo mee favourite food, mee intiki.")}</p>
    <button id="cg-go" class="btn btn-google btn-block" type="button">${GOOGLE_SVG} Continue with Google</button>
    <div class="divider"><span>leka mobile number tho</span></div>
    <div class="seg2" role="tablist" aria-label="Login or register">
      <button type="button" role="tab" data-m="login" aria-selected="true">Login</button>
      <button type="button" role="tab" data-m="register" aria-selected="false">New account</button>
    </div>

    <form id="f-login" class="stack" novalidate>
      <label class="label" for="l-ph">Mobile number</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="l-ph" class="input" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" placeholder="10-digit number" required></div>
      <label class="label" for="l-pw">Password</label>
      <div class="pw-row"><input id="l-pw" class="input" type="password" autocomplete="current-password" placeholder="Password" required>
        <button class="pw-eye" type="button" data-eye="l-pw" aria-label="Show password">Show</button></div>
      <button id="l-go" class="btn btn-primary btn-block" type="submit">Login</button>
      <details class="more forgot"><summary>Password marchipoyara?</summary>
        <p class="muted" style="margin:6px 0 0;font-size:13px">Mee account ki Profile lo Google link chesi unte, paina <b>Continue with Google</b> tho login avvandi. Lekapothe KNGR Foods support ki call / WhatsApp cheyandi — mee account check chesi help chestharu.</p>
      </details>
    </form>

    <form id="f-reg" class="stack" hidden novalidate>
      <label class="label" for="r-nm">Mee peru</label>
      <input id="r-nm" class="input" maxlength="40" autocomplete="name" placeholder="e.g. Ravi Kumar" required>
      <label class="label" for="r-ph">Mobile number</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="r-ph" class="input" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" placeholder="10-digit number" required></div>
      <label class="label" for="r-pw">Password (kanisam 6 letters)</label>
      <div class="pw-row"><input id="r-pw" class="input" type="password" autocomplete="new-password" placeholder="Password" required>
        <button class="pw-eye" type="button" data-eye="r-pw" aria-label="Show password">Show</button></div>
      <label class="label" for="r-pw2">Confirm password</label>
      <input id="r-pw2" class="input" type="password" autocomplete="new-password" placeholder="Password malli type cheyandi" required>
      <button id="r-go" class="btn btn-primary btn-block" type="submit">Create account</button>
    </form>
    <p id="c-err" class="err" role="alert"></p>`;

  const $ = (id) => box.querySelector("#" + id);
  const err = (m) => { $("c-err").textContent = m || ""; };
  const digitsOnly = (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); };
  $("l-ph").addEventListener("input", digitsOnly);
  $("r-ph").addEventListener("input", digitsOnly);

  box.querySelectorAll("[data-m]").forEach((t) => t.addEventListener("click", () => {
    const reg = t.dataset.m === "register";
    box.querySelectorAll("[data-m]").forEach((x) => x.setAttribute("aria-selected", x === t));
    $("f-login").hidden = reg;
    $("f-reg").hidden = !reg;
    err("");
    (reg ? $("r-nm") : $("l-ph")).focus();
  }));

  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-eye]");
    if (!b) return;
    const inp = $(b.dataset.eye);
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    b.textContent = show ? "Hide" : "Show";
  });

  const busy = (btn, on, label) => {
    btn.disabled = on;
    btn.innerHTML = on ? '<span class="spinner spinner-sm" aria-hidden="true"></span> Please wait…' : label;
  };

  $("cg-go").addEventListener("click", async () => {
    err("");
    const btn = $("cg-go");
    btn.disabled = true;
    try {
      try { sessionStorage.removeItem("kngr_go"); } catch (_) { /* ignore */ }
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(auth, provider);
    } catch (ex) {
      console.error(ex);
      err(googleError(ex));
      btn.disabled = false;
    }
  });

  $("f-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const d = $("l-ph").value.trim();
    const pw = $("l-pw").value;
    if (!isValidIndianMobile(d)) return err("Sariaina 10-digit mobile number ivvandi.");
    if (!pw) return err("Password type cheyandi.");
    const btn = $("l-go");
    busy(btn, true);
    try {
      await signInWithEmailAndPassword(auth, emailOf(d), pw);
    } catch (ex) {
      console.error(ex);
      err(friendlyError(ex));
      busy(btn, false, "Login");
    }
  });

  $("f-reg").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const name = $("r-nm").value.trim();
    const d = $("r-ph").value.trim();
    const pw = $("r-pw").value;
    const pw2 = $("r-pw2").value;
    if (name.length < 2) return err("Mee peru type cheyandi.");
    if (!isValidIndianMobile(d)) return err("Sariaina 10-digit mobile number ivvandi (6, 7, 8, 9 tho start).");
    if (pw.length < 6) return err("Password kanisam 6 characters undali.");
    if (pw !== pw2) return err("Rendu passwords match avvaledhu.");
    const btn = $("r-go");
    busy(btn, true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, emailOf(d), pw);
      try { await updateProfile(cred.user, { displayName: name }); } catch (_) { /* ignore */ }
      try {
        await setDoc(doc(db, "users", cred.user.uid), { name, phone: "+91" + d, createdAt: serverTimestamp() }, { merge: true });
      } catch (ex) { console.warn("profile save:", ex.code); }
    } catch (ex) {
      console.error(ex);
      err(friendlyError(ex));
      busy(btn, false, "Create account");
    }
  });
}

// ----- Staff: Google login (Admin / Team / Restaurant) -----
function renderStaff(root, key, opts, fromMain) {
  const info = STAFF[key] || { title: opts.title || "Staff login" };
  const box = root.querySelector("#lg-staff");
  const cust = root.querySelector("#lg-cust");
  const pick = root.querySelector("#lg-staff-pick");
  if (cust) cust.hidden = true;
  if (pick) pick.hidden = true;
  box.hidden = false;
  box.innerHTML = `
    ${fromMain ? `<button id="s-back" class="btn btn-ghost btn-sm" type="button" style="margin-bottom:6px">← Customer login</button>` : ""}
    <h1 class="h2">${esc(fromMain ? info.title : (opts.title || info.title))}</h1>
    <p class="muted">Owner add chesina <b>Gmail</b> tho maatrame login avuthundhi. Tarvatha device check + 8-digit PIN.</p>
    <button id="g-go" class="btn btn-google btn-block" type="button">
      <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
      Continue with Google
    </button>
    <p id="s-err" class="err" role="alert"></p>`;

  const $ = (id) => box.querySelector("#" + id);
  if (fromMain) {
    $("s-back").addEventListener("click", () => {
      box.hidden = true;
      if (cust) cust.hidden = false;
      if (pick) pick.hidden = false;
    });
  }
  $("g-go").addEventListener("click", async () => {
    $("s-err").textContent = "";
    const btn = $("g-go");
    btn.disabled = true;
    try {
      if (fromMain && STAFF[key]) {
        try { sessionStorage.setItem("kngr_go", STAFF[key].page); } catch (_) { /* ignore */ }
      }
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(auth, provider);
    } catch (ex) {
      console.error(ex);
      try { sessionStorage.removeItem("kngr_go"); } catch (_) { /* ignore */ }
      $("s-err").textContent = googleError(ex);
      btn.disabled = false;
    }
  });
}
