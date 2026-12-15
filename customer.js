// KNGR Foods — Customer app (Part 0: login + profile test)
// Part 2 lo ikkada restaurants, menu, cart, orders vasthayi.

import { startApp } from "./auth.js";
import { db } from "./firebase.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, brandHTML, ROLE_LABEL, toast, formatPhone } from "./ui.js";

const root = document.getElementById("app");

startApp({
  root,
  title: "Welcome to KNGR Foods",
  subtitle: "Kashinagar lo mee favourite food, mee intiki. Mobile number tho login avvandi.",
  onReady: async (me) => {
    let dbOk = true;
    if (me.role === "customer") {
      const ref = doc(db, "users", me.user.uid);
      let snap = null;
      try { snap = await getDoc(ref); } catch (e) { dbOk = false; console.error(e); }
      if (dbOk && (!snap.exists() || !snap.data().name)) {
        askName(ref, me);
        return;
      }
      if (snap && snap.exists()) me.name = snap.data().name;
    }
    renderHome(me, dbOk);
  }
});

function askName(ref, me) {
  root.innerHTML = `
  <main class="login-screen">
    <form id="name-form" class="login-card rise" novalidate>
      ${brandHTML()}
      <h1 class="h2">Mee peru enti?</h1>
      <p class="muted">Delivery appudu mimmalni gurthu pattadaniki.</p>
      <div class="stack">
        <label class="label" for="nm">Full name</label>
        <input id="nm" class="input" type="text" maxlength="40" autocomplete="name" placeholder="e.g. Ravi Kumar" required>
        <button id="save" class="btn btn-primary btn-block" type="submit">Continue</button>
      </div>
      <p id="err" class="err" role="alert"></p>
    </form>
  </main>`;
  document.getElementById("nm").focus();
  document.getElementById("name-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("nm").value.trim();
    if (name.length < 2) {
      document.getElementById("err").textContent = "Peru type cheyandi.";
      return;
    }
    const btn = document.getElementById("save");
    btn.disabled = true;
    try {
      await setDoc(ref, { name, phone: me.phone, createdAt: serverTimestamp() }, { merge: true });
      me.name = name;
      renderHome(me, true);
      toast("Welcome, " + name + "!");
    } catch (ex) {
      console.error(ex);
      document.getElementById("err").textContent = "Save avvaledhu (" + (ex.code || ex.message) + "). Firestore rules check cheyandi.";
      btn.disabled = false;
    }
  });
}

function panelLinks(role) {
  const links = [];
  if (role === "owner" || role === "admin") links.push(["admin.html", "Admin panel", "Team, restaurants, settings"]);
  if (["owner", "admin", "team", "delivery"].includes(role)) links.push(["team.html", "Team & Delivery panel", "Live orders, delivery"]);
  if (["owner", "admin", "restaurant"].includes(role)) links.push(["restaurant.html", "Restaurant panel", "Orders accept, menu on/off"]);
  return links;
}

function renderHome(me, dbOk) {
  const name = me.name || "Friend";
  const links = panelLinks(me.role);
  root.innerHTML = `
  <header class="topbar">
    ${brandHTML()}
    <button class="btn btn-ghost btn-sm" data-logout type="button">Logout</button>
  </header>
  <main class="wrap-narrow stack">
    <section class="card card-dark rise">
      <p class="muted" style="margin:0">Namaskaram 👋</p>
      <h1 class="h1" style="margin:4px 0 6px">${esc(name)}</h1>
      <div class="row gap">
        <span class="badge badge-${esc(me.role)}">${esc(ROLE_LABEL[me.role] || me.role)}</span>
        <span class="muted" style="margin:0">${esc(formatPhone(me.phone))}</span>
      </div>
    </section>

    <section class="card rise d1">
      <h2 class="h3">Part 0 test</h2>
      <div class="list" style="margin-top:10px">
        <div class="list-row"><span>Phone OTP login</span><span class="badge badge-delivery">✓ Working</span></div>
        <div class="list-row"><span>Role check</span><span class="badge badge-delivery">✓ ${esc(ROLE_LABEL[me.role] || me.role)}</span></div>
        <div class="list-row"><span>Database (Firestore)</span>${dbOk
          ? '<span class="badge badge-delivery">✓ Connected</span>'
          : '<span class="badge badge-off">✗ Rules check cheyandi</span>'}</div>
      </div>
    </section>

    ${links.length ? `
    <section class="stack rise d2">
      <h2 class="h3" style="margin-top:6px">Mee panels</h2>
      ${links.map(([href, title, sub]) => `
        <a class="card hover" href="${href}" style="text-decoration:none;color:inherit">
          <div class="row" style="justify-content:space-between;gap:10px">
            <div><div class="h3">${esc(title)}</div><p class="muted" style="margin:0">${esc(sub)}</p></div>
            <span aria-hidden="true" style="font-size:22px;color:var(--brand)">›</span>
          </div>
        </a>`).join("")}
    </section>` : ""}

    <section class="soon rise d3">
      <div class="h3">🍛 Restaurants &amp; ordering</div>
      <p class="muted" style="margin:6px 0 0">Part 2 lo ikkada restaurants, menu, cart, live order tracking vasthayi.</p>
    </section>
  </main>`;
}
