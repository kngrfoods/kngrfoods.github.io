// KNGR Foods — Phone OTP login + role check
// Prathi panel (customer, admin, team, restaurant) ee file ni vaaduthundhi.

import { auth, db, OWNERS, OWNER_PHONES } from "./firebase.js";
import {
  RecaptchaVerifier, signInWithPhoneNumber, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, loadingHTML, brandHTML, isValidIndianMobile, ROLE_LABEL } from "./ui.js";

// ---------- Role ----------
// owner: firebase.js lo OWNER_PHONES
// admin / team / delivery / restaurant: Firestore "staff" collection (document ID = +91 phone)
// migatha andaru: customer
export async function getRole(user) {
  const phone = user.phoneNumber || "";
  if (OWNER_PHONES.includes(phone)) return { role: "owner", name: OWNERS[phone] || "Owner", phone };
  try {
    const snap = await getDoc(doc(db, "staff", phone));
    if (snap.exists()) {
      const s = snap.data();
      if (s.active !== false) return { ...s, role: s.role, name: s.name, phone };
    }
  } catch (e) {
    console.warn("Role check failed:", e.code || e.message);
  }
  return { role: "customer", name: "", phone };
}

export async function logout() {
  await signOut(auth);
}

// Page lo ekkada "Logout" button unna (data-logout) pani chesthundhi
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-logout]")) logout();
});

// ---------- App start ----------
// allowed: e roles ee page open cheyochu (null = andaru)
export function startApp({ root, allowed = null, title, subtitle, onReady }) {
  root.innerHTML = loadingHTML();
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      renderLogin(root, { title, subtitle });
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

// ---------- Screens ----------
function renderNoAccess(root, who) {
  root.innerHTML = `
  <main class="center-screen rise">
    ${brandHTML()}
    <div class="card narrow">
      <h1 class="h2">Access ledhu</h1>
      <p class="muted">Ee number (<b>${esc(who.phone)}</b>) ki ee panel open chese permission ledhu.
      Mee role: <b>${esc(ROLE_LABEL[who.role] || who.role)}</b>.</p>
      <p class="muted">Admin ni adigi team lo add cheyamandi.</p>
      <div class="row gap">
        <a class="btn btn-primary" href="./">Home ki vellandi</a>
        <button class="btn btn-ghost" data-logout type="button">Logout</button>
      </div>
    </div>
  </main>`;
}

let verifier = null;
let confirmation = null;

function resetVerifier() {
  try { verifier && verifier.clear(); } catch (_) { /* ignore */ }
  verifier = null;
  const box = document.getElementById("recaptcha-wrap");
  if (box) box.innerHTML = '<div id="recaptcha-box"></div>';
}

function friendlyError(e) {
  const code = e && e.code ? e.code : "";
  const map = {
    "auth/invalid-phone-number": "Phone number tappu. 10 digits check cheyandi.",
    "auth/too-many-requests": "Chala saarlu try chesaru. Konchem sepu aagi malli try cheyandi.",
    "auth/invalid-verification-code": "OTP tappu. Malli check chesi type cheyandi.",
    "auth/code-expired": "OTP expire ayyindhi. 'Change number' nokki malli OTP theesukondi.",
    "auth/unauthorized-domain": "Ee website Firebase lo add avvaledhu (Authorized domains check cheyandi).",
    "auth/operation-not-allowed": "Firebase lo Phone login enable avvaledhu.",
    "auth/billing-not-enabled": "Real SMS kosam Firebase Blaze plan kavali. Testing ki test numbers (123456) vaadandi.",
    "auth/quota-exceeded": "Ivvalti SMS limit ayipoyindhi. Repu try cheyandi leka test number vaadandi.",
    "auth/network-request-failed": "Internet connection check cheyandi.",
    "auth/captcha-check-failed": "Security check fail ayyindhi. Page refresh chesi malli try cheyandi."
  };
  return map[code] || `Emaindho problem vachindhi (${code || e.message}). Malli try cheyandi.`;
}

export function renderLogin(root, { title = "Login", subtitle = "Mee mobile number tho login avvandi" } = {}) {
  root.innerHTML = `
  <main class="login-screen">
    <div class="login-card rise">
      ${brandHTML()}
      <h1 class="h2">${esc(title)}</h1>
      <p class="muted">${esc(subtitle)}</p>

      <form id="step-phone" class="stack" novalidate>
        <label class="label" for="ph">Mobile number</label>
        <div class="phone-row">
          <span class="phone-cc">+91</span>
          <input id="ph" class="input" type="tel" inputmode="numeric" maxlength="10"
                 autocomplete="tel-national" placeholder="10-digit number" required>
        </div>
        <button id="send" class="btn btn-primary btn-block" type="submit">Send OTP</button>
      </form>

      <form id="step-otp" class="stack" hidden novalidate>
        <label class="label" for="otp">OTP <b id="ph-show"></b> ki vachindhi</label>
        <input id="otp" class="input otp" type="text" inputmode="numeric" maxlength="6"
               autocomplete="one-time-code" placeholder="••••••" required>
        <button id="verify" class="btn btn-primary btn-block" type="submit">Verify &amp; Login</button>
        <button id="change" class="btn btn-ghost btn-block" type="button">Change number</button>
      </form>

      <p id="err" class="err" role="alert"></p>
      <div id="recaptcha-wrap"><div id="recaptcha-box"></div></div>
    </div>
  </main>`;

  const $ = (id) => document.getElementById(id);
  const err = (m) => { $("err").textContent = m || ""; };
  const busy = (btn, on, label) => {
    btn.disabled = on;
    btn.innerHTML = on ? '<span class="spinner spinner-sm" aria-hidden="true"></span> Please wait…' : label;
  };

  $("ph").addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10);
  });
  $("otp").addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6);
  });

  $("step-phone").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const digits = $("ph").value.trim();
    if (!isValidIndianMobile(digits)) {
      err("Sariaina 10-digit mobile number ivvandi (6, 7, 8, 9 tho start avvali).");
      return;
    }
    const btn = $("send");
    busy(btn, true);
    try {
      if (!verifier) {
        verifier = new RecaptchaVerifier(auth, "recaptcha-box", { size: "invisible" });
      }
      confirmation = await signInWithPhoneNumber(auth, "+91" + digits, verifier);
      $("ph-show").textContent = "+91 " + digits;
      $("step-phone").hidden = true;
      $("step-otp").hidden = false;
      $("step-otp").classList.add("rise");
      $("otp").focus();
    } catch (ex) {
      console.error(ex);
      err(friendlyError(ex));
      resetVerifier();
    } finally {
      busy(btn, false, "Send OTP");
    }
  });

  $("step-otp").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const code = $("otp").value.trim();
    if (code.length !== 6) { err("6-digit OTP type cheyandi."); return; }
    const btn = $("verify");
    busy(btn, true);
    try {
      await confirmation.confirm(code);
      // onAuthStateChanged automatic ga next screen chupisthundhi
    } catch (ex) {
      console.error(ex);
      err(friendlyError(ex));
      busy(btn, false, "Verify &amp; Login");
    }
  });

  $("change").addEventListener("click", () => {
    err("");
    confirmation = null;
    resetVerifier();
    $("otp").value = "";
    $("step-otp").hidden = true;
    $("step-phone").hidden = false;
    $("ph").focus();
  });
}
