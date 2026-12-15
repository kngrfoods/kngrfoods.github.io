// KNGR Foods — Login (customer password + staff OTP) + role check
// Customer: mobile + password (register / login). Staff (Admin, Team, Restaurant): mobile OTP.

import { auth, db, OWNERS, OWNER_PHONES } from "./firebase.js";
import {
  RecaptchaVerifier, signInWithPhoneNumber, onAuthStateChanged, signOut,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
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
// owner: firebase.js lo OWNERS (OTP tho verify ayina number maatrame)
// admin / team / delivery / restaurant: Firestore "staff" (OTP login, leka admin set chesina uid)
// migatha andaru: customer
export async function getRole(user) {
  const phone = phoneOf(user);
  const verified = !!user.phoneNumber;
  if (verified && OWNER_PHONES.includes(phone)) return { role: "owner", name: OWNERS[phone] || "Owner", phone };
  if (phone) {
    try {
      const snap = await getDoc(doc(db, "staff", phone));
      if (snap.exists()) {
        const s = snap.data();
        if (s.active !== false && (verified || s.uid === user.uid)) return { ...s, role: s.role, name: s.name, phone };
      }
    } catch (e) {
      console.warn("Role check failed:", e.code || e.message);
    }
  }
  return { role: "customer", name: user.displayName || "", phone };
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
    onReady({ user, ...who });
  });
}

function renderNoAccess(root, who) {
  root.innerHTML = `
  <main class="center-screen rise">
    ${brandHTML()}
    <div class="card narrow">
      <h1 class="h2">Access ledhu</h1>
      <p class="muted">Ee number (<b>${esc(who.phone)}</b>) ki ee panel open chese permission ledhu.
      Mee role: <b>${esc(ROLE_LABEL[who.role] || who.role)}</b>.</p>
      <p class="muted">Staff ayithe Admin ni adigi team lo add cheyamandi, tarvatha <b>OTP</b> tho login avvandi.</p>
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
let verifier = null;
let confirmation = null;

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

// ----- Customer: Login / Register (password) -----
function renderCustomer(root, opts) {
  const box = root.querySelector("#lg-cust");
  box.innerHTML = `
    <h1 class="h2">${esc(opts.title || "Welcome to KNGR Foods")}</h1>
    <p class="muted">${esc(opts.subtitle || "Kashinagar lo mee favourite food, mee intiki.")}</p>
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
      <p class="muted" style="margin:0;font-size:13px">Password marchipoyara? KNGR Foods support ki call cheyandi.</p>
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

// ----- Staff: OTP (Admin / Team / Restaurant) -----
function resetVerifier(root) {
  try { verifier && verifier.clear(); } catch (_) { /* ignore */ }
  verifier = null;
  const w = root.querySelector("#recaptcha-wrap");
  if (w) w.innerHTML = '<div id="recaptcha-box"></div>';
}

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
    <p class="muted">${esc(opts.subtitle && !fromMain ? opts.subtitle : "Admin add chesina mobile number ki OTP vasthundhi.")}</p>
    <form id="s-phone" class="stack" novalidate>
      <label class="label" for="s-ph">Mobile number</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="s-ph" class="input" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" placeholder="10-digit number" required></div>
      <button id="s-send" class="btn btn-primary btn-block" type="submit">Send OTP</button>
    </form>
    <form id="s-otp" class="stack" hidden novalidate>
      <label class="label" for="s-code">OTP <b id="s-show"></b> ki vachindhi</label>
      <input id="s-code" class="input otp" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••" required>
      <button id="s-verify" class="btn btn-primary btn-block" type="submit">Verify &amp; Login</button>
      <button id="s-change" class="btn btn-ghost btn-block" type="button">Change number</button>
    </form>
    <p id="s-err" class="err" role="alert"></p>`;

  const $ = (id) => box.querySelector("#" + id);
  const err = (m) => { $("s-err").textContent = m || ""; };
  const busy = (btn, on, label) => {
    btn.disabled = on;
    btn.innerHTML = on ? '<span class="spinner spinner-sm" aria-hidden="true"></span> Please wait…' : label;
  };
  $("s-ph").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });
  $("s-code").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6); });
  $("s-ph").focus();

  if (fromMain) {
    $("s-back").addEventListener("click", () => {
      box.hidden = true;
      if (cust) cust.hidden = false;
      if (pick) pick.hidden = false;
    });
  }

  $("s-phone").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const d = $("s-ph").value.trim();
    if (!isValidIndianMobile(d)) return err("Sariaina 10-digit mobile number ivvandi.");
    const btn = $("s-send");
    busy(btn, true);
    try {
      if (!verifier) verifier = new RecaptchaVerifier(auth, "recaptcha-box", { size: "invisible" });
      confirmation = await signInWithPhoneNumber(auth, "+91" + d, verifier);
      $("s-show").textContent = "+91 " + d;
      $("s-phone").hidden = true;
      $("s-otp").hidden = false;
      $("s-code").focus();
    } catch (ex) {
      console.error(ex);
      err(friendlyError(ex));
      resetVerifier(root);
    } finally {
      busy(btn, false, "Send OTP");
    }
  });

  $("s-otp").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const code = $("s-code").value.trim();
    if (code.length !== 6) return err("6-digit OTP type cheyandi.");
    const btn = $("s-verify");
    busy(btn, true);
    try {
      // Main link nunchi vachina staff ni login tarvatha vaalla panel ki pampistham
      if (fromMain && STAFF[key]) {
        try { sessionStorage.setItem("kngr_go", STAFF[key].page); } catch (_) { /* ignore */ }
      }
      await confirmation.confirm(code);
    } catch (ex) {
      console.error(ex);
      try { sessionStorage.removeItem("kngr_go"); } catch (_) { /* ignore */ }
      err(friendlyError(ex));
      busy(btn, false, "Verify &amp; Login");
    }
  });

  $("s-change").addEventListener("click", () => {
    err("");
    confirmation = null;
    resetVerifier(root);
    $("s-code").value = "";
    $("s-otp").hidden = true;
    $("s-phone").hidden = false;
    $("s-ph").focus();
  });
}
