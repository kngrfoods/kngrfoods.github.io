// KNGR Foods — Admin panel
// Part 0: dashboard + team management | Part 1: restaurants, menu, settings

import { startApp } from "./auth.js";
import { db, OWNERS, OWNER_EMAILS } from "./firebase.js";
import {
  collection, collectionGroup, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, where, serverTimestamp, Timestamp, deleteField
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, topbarHTML, toast, ROLE_LABEL, isValidIndianMobile, formatPhone, isOpenNow, rupees, slotText } from "./ui.js";
import { startRestaurants, renderRestaurants, getRestaurants } from "./admin-restaurants.js";
import { renderSettings } from "./admin-settings.js";
import { renderHomeSettings } from "./admin-home.js";
import { renderCoupons } from "./admin-coupons.js";
import { renderCare } from "./admin-care.js";
import { renderReports } from "./admin-reports.js";

const root = document.getElementById("app");
let me = null;
let staff = [];
let devices = [];          // anni staff devices (approve kosam)
let unsubStaff = null;

startApp({
  root,
  allowed: ["owner", "admin"],
  panel: "admin",
  title: "Admin login",
  subtitle: "KNGR Foods admin panel. Owner / Admin Gmail tho login avvandi.",
  onReady: (who) => {
    me = who;
    renderShell();
    listenStaff();
    listenDevices();
    startRestaurants(() => { if (current === "dashboard") renderView(); });
    listenTodayOrders();
  }
});

const TABS = [
  ["dashboard", "Dashboard"],
  ["reports", "💰 Reports"],
  ["restaurants", "Restaurants & Menu"],
  ["home", "Home & App"],
  ["offers", "Offers & Coupons"],
  ["care", "Customer care"],
  ["team", "Team"],
  ["settings", "Settings"]
];
let current = "dashboard";

function renderShell() {
  root.innerHTML = `
  ${topbarHTML({ panel: "Admin", name: me.name, role: me.role })}
  <main class="wrap">
    <nav class="tabs" role="tablist" aria-label="Admin sections">
      ${TABS.map(([id, label]) => `<button class="tab" role="tab" type="button" data-tab="${id}" aria-selected="${id === current}">${label}</button>`).join("")}
    </nav>
    <section id="view"></section>
  </main>`;
  root.querySelectorAll("[data-tab]").forEach((b) =>
    b.addEventListener("click", () => {
      current = b.dataset.tab;
      root.querySelectorAll("[data-tab]").forEach((x) => x.setAttribute("aria-selected", x.dataset.tab === current));
      renderView();
    })
  );
  renderView();
}

function renderView() {
  const v = document.getElementById("view");
  if (current === "dashboard") v.innerHTML = dashboardHTML();
  else if (current === "team") { v.innerHTML = teamHTML(); bindTeam(); }
  else if (current === "restaurants") renderRestaurants(v);
  else if (current === "home") renderHomeSettings(v);
  else if (current === "offers") renderCoupons(v);
  else if (current === "care") renderCare(v, me);
  else if (current === "reports") renderReports(v, me);
  else renderSettings(v);
}

function soonHTML(title, text) {
  return `<div class="soon rise"><div class="h3">${esc(title)}</div><p class="muted" style="margin:6px 0 0">${esc(text)}</p></div>`;
}

// ---------- Dashboard ----------
function dashboardHTML() {
  const count = (r) => staff.filter((s) => s.role === r && s.active !== false).length;
  const rs = getRestaurants();
  const openNow = rs.filter((r) => isOpenNow(r)).length;
  return `
  <div class="grid">
    <div class="card rise"><p class="muted">Restaurants</p><div class="stat">${rs.length}</div><p class="muted" style="margin:4px 0 0">${openNow} open now</p></div>
    <div class="card rise d1"><p class="muted">Team members</p><div class="stat" id="st-team">${count("team") + count("admin")}</div></div>
    <div class="card rise d2"><p class="muted">Delivery</p><div class="stat">${count("delivery")}</div></div>
    <div class="card card-dark rise d3"><p class="muted"><span class="live-dot"></span>&nbsp; Ivvala orders</p><div class="stat">${todayOrders.length}</div>
      <p class="muted" style="margin:4px 0 0">Sales ${rupees(todaySales())} · ${todayOrders.filter((o) => ACTIVE.includes(o.status)).length} active</p></div>
  </div>
  <h2 class="h3" style="margin:18px 0 8px">Ivvalti orders (live)</h2>
  <div class="list rise d4">${todayOrders.length ? todayOrders.slice(0, 15).map(orderRowHTML).join("") :
    '<div class="soon">Ivvala inka orders raaledhu. Customer app lo test order pettandi.</div>'}</div>
  <p class="muted" style="margin:10px 0 0">Orders Accept / Cooking / Delivered cheyadaniki <a href="team.html">Team panel</a> open cheyandi.</p>`;
}

// ---------- Ivvalti orders ----------
const ACTIVE = ["placed", "accepted", "cooking", "ready", "picked_up"];
const ST_LABEL = { placed: "New", accepted: "Accepted", cooking: "Cooking", ready: "Ready", picked_up: "On the way", delivered: "Delivered", rejected: "Rejected", cancelled: "Cancelled" };
let todayOrders = [];
const todaySales = () => todayOrders.filter((o) => !["rejected", "cancelled"].includes(o.status)).reduce((a, o) => a + Number(o.total || 0), 0);

function listenTodayOrders() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  onSnapshot(
    query(collection(db, "orders"), where("createdAt", ">=", Timestamp.fromDate(start))),
    (snap) => {
      todayOrders = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      if (current === "dashboard") renderView();
    },
    (ex) => console.warn("orders:", ex.code)
  );
}

function orderRowHTML(o) {
  const t = o.createdAt?.toDate ? o.createdAt.toDate().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
  const cls = ACTIVE.includes(o.status) ? "badge-restaurant" : o.status === "delivered" ? "badge-delivery" : "badge-off";
  return `
  <div class="list-row">
    <div class="meta">
      <strong>#${esc(o.orderNo || "")} · ${esc(o.restaurantName)}</strong>
      <span class="muted" style="margin:0">${esc(o.customerName)} · ${esc(formatPhone(o.phone))} · ${esc(t)}</span>
      <span class="muted" style="margin:0">${esc((o.items || []).map((i) => i.name + " × " + i.qty).join(", "))}</span>
      <span>${o.slot ? `<span class="badge badge-team">🕒 ${esc(slotText(o.slot))}</span>` : ""}${o.area ? ` <span class="badge">📍 ${esc(o.area)}</span>` : ""}${o.couponCode ? ` <span class="badge">🏷 ${esc(o.couponCode)}</span>` : ""}</span>
    </div>
    <div class="meta" style="align-items:flex-end">
      <span class="badge ${cls}">${esc(ST_LABEL[o.status] || o.status)}</span>
      <strong>${rupees(o.total)}</strong>
    </div>
  </div>`;
}

// ---------- Team (Gmail based) ----------
const EMAIL_RE = /^[a-z0-9._%+-]+@gmail\.com$/;

function canEdit(s) {
  // Owner andarini marchagaladu; Admin → team / delivery / restaurant maatrame
  if (OWNER_EMAILS.includes(s.id)) return false;
  return me.role === "owner" || !["admin", "owner"].includes(s.role);
}

function roleOptions() {
  const roles = ["team", "delivery", "restaurant"];
  if (me.role === "owner") roles.push("admin");
  return roles.map((r) => `<option value="${r}">${ROLE_LABEL[r]}</option>`).join("");
}

function teamHTML() {
  return `
  <div class="grid" style="align-items:start">
    <form id="add-form" class="card stack rise" novalidate>
      <h2 class="h3">Kotha member add cheyandi</h2>
      <p class="muted" style="margin:0">Member <b>aa Gmail tho</b> "Continue with Google" login avvali. Tarvatha device approve chesi, vaallu 8-digit PIN set chestharu.</p>
      <label class="label" for="m-name">Peru</label>
      <input id="m-name" class="input" maxlength="40" placeholder="e.g. Mani Behera" required>
      <label class="label" for="m-email">Gmail ID</label>
      <input id="m-email" class="input" type="email" inputmode="email" autocomplete="off" placeholder="name@gmail.com" required>
      <label class="label" for="m-phone">Mobile (calls kosam)</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="m-phone" class="input" type="tel" inputmode="numeric" maxlength="10" placeholder="10-digit number"></div>
      <label class="label" for="m-role">Role</label>
      <select id="m-role" class="input">${roleOptions()}</select>
      <div id="m-rest-box" class="stack" hidden>
        <label class="label" for="m-rest">Ye restaurant?</label>
        <select id="m-rest" class="input">
          <option value="">— Restaurant select cheyandi —</option>
          ${getRestaurants().map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("")}
        </select>
      </div>
      <p class="muted" style="margin:0;font-size:13px"><b>Team</b>: anni orders manage · <b>Delivery</b>: thanaki assign chesinavi maatrame · <b>Restaurant</b>: aa restaurant orders, stock · <b>Admin</b>: menu, settings, team (owner maatrame ivvagalaru)</p>
      <button id="m-add" class="btn btn-primary btn-block" type="submit">Add member</button>
      <p id="m-err" class="err" role="alert"></p>
    </form>

    <div class="stack rise d1">
      <div id="dev-pending"></div>
      <h2 class="h3">Members <span class="muted" id="m-count"></span></h2>
      <div id="m-list" class="list">${staffListHTML()}</div>
    </div>
  </div>`;
}

function devicesOf(email) {
  return devices.filter((d) => d.email === email).sort((a, b) => Number(a.approved === true) - Number(b.approved === true));
}

function deviceRows(email, editable) {
  const ds = devicesOf(email);
  if (!ds.length) return `<span class="muted" style="margin:0;font-size:12px">Inka login avvaledhu</span>`;
  return ds.map((d) => `
    <div class="dev-row">
      <span>${d.approved ? "✅" : "⏳"} ${esc(d.label || "Device")}</span>
      ${editable ? `<span class="row" style="gap:6px">
        ${d.approved ? "" : `<button class="btn btn-ok btn-sm" type="button" data-dapprove="${esc(d.path)}">Approve device</button>`}
        <button class="btn btn-ghost btn-sm" type="button" data-dremove="${esc(d.path)}">${d.approved ? "Remove" : "Reject"}</button>
      </span>` : ""}
    </div>`).join("");
}

function memberRow(s, isOwnerRow) {
  const off = s.active === false;
  const editable = isOwnerRow ? me.role === "owner" : canEdit(s);
  const devEditable = isOwnerRow ? me.role === "owner" : (me.role === "owner" || !["admin", "owner"].includes(s.role));
  return `
  <div class="list-row" style="align-items:flex-start">
    <div class="meta" style="flex:1;min-width:220px">
      <strong>${esc(s.name || s.id)}</strong>
      <span class="muted" style="margin:0">${esc(s.id)}${s.phone ? " · " + esc(formatPhone(s.phone)) : ""}</span>
      <span><span class="badge badge-${esc(isOwnerRow ? "owner" : s.role)}">${esc(isOwnerRow ? "Owner" : ROLE_LABEL[s.role] || s.role)}</span>
      ${s.role === "restaurant" ? `<span class="badge">🍛 ${esc((getRestaurants().find((r) => r.id === s.restaurantId) || {}).name || "Restaurant ledhu!")}</span>` : ""}
      ${off ? '<span class="badge badge-off">Paused</span>' : ""}
      ${s.pinHash ? '<span class="badge">PIN ✓</span>' : '<span class="badge badge-off">PIN set avvaledhu</span>'}</span>
      <div class="dev-list">${deviceRows(s.id, devEditable)}</div>
    </div>
    ${editable || (isOwnerRow && me.role === "owner") ? `
    <div class="actions" style="flex-wrap:wrap">
      ${s.pinHash ? `<button class="btn btn-ghost btn-sm" type="button" data-pinreset="${esc(s.id)}">Reset PIN</button>` : ""}
      ${isOwnerRow ? "" : `
      <label class="sr-only" for="rl-${esc(s.id)}">Role marchu</label>
      <select id="rl-${esc(s.id)}" class="input input-sm role-sel" data-role-of="${esc(s.id)}">
        ${["team", "delivery", "restaurant", ...(me.role === "owner" ? ["admin"] : [])].map((r) => `<option value="${r}" ${s.role === r ? "selected" : ""}>${ROLE_LABEL[r]}</option>`).join("")}
      </select>
      ${s.role === "restaurant" ? `<select class="input input-sm role-sel" data-rest-of="${esc(s.id)}" aria-label="Restaurant">
        <option value="">— Restaurant —</option>
        ${getRestaurants().map((r) => `<option value="${esc(r.id)}" ${s.restaurantId === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}
      </select>` : ""}
      <button class="btn btn-ghost btn-sm" type="button" data-toggle="${esc(s.id)}">${off ? "Activate" : "Pause"}</button>
      <button class="btn btn-danger btn-sm" type="button" data-remove="${esc(s.id)}">Remove</button>`}
    </div>` : ""}
  </div>`;
}

function staffListHTML() {
  const ownerRows = OWNER_EMAILS.map((e) => {
    const d = staff.find((x) => x.id === e) || {};
    return memberRow({ ...d, id: e, name: OWNERS[e] }, true);
  }).join("");
  const others = staff.filter((s) => !OWNER_EMAILS.includes(s.id));
  return ownerRows + (others.length ? others.map((s) => memberRow(s, false)).join("") : `<div class="soon">Inka members add cheyaledhu.</div>`);
}

function paintPending() {
  const el = document.getElementById("dev-pending");
  if (!el) return;
  const pend = devices.filter((d) => d.approved !== true);
  el.innerHTML = pend.length ? `
    <div class="card pulse-card" style="margin-bottom:10px">
      <div class="h3">🔐 ${pend.length} device approval pending</div>
      <p class="muted" style="margin:0">Kinda member daggara <b>Approve device</b> nokkandi. Mee team member kaakapothe <b>Reject</b>.</p>
    </div>` : "";
}

function refreshTeamList() {
  const list = document.getElementById("m-list");
  if (list) list.innerHTML = staffListHTML();
  const c = document.getElementById("m-count");
  if (c) c.textContent = `(${staff.filter((s) => !OWNER_EMAILS.includes(s.id)).length})`;
  paintPending();
  if (current === "dashboard") renderView();
}

function bindTeam() {
  refreshTeamList();
  const $ = (id) => document.getElementById(id);
  $("m-phone").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });
  $("m-role").addEventListener("change", () => { $("m-rest-box").hidden = $("m-role").value !== "restaurant"; });

  $("add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = (m) => { $("m-err").textContent = m || ""; };
    err("");
    const name = $("m-name").value.trim();
    const email = $("m-email").value.trim().toLowerCase();
    const digits = $("m-phone").value.trim();
    const role = $("m-role").value;
    if (name.length < 2) return err("Peru type cheyandi.");
    if (!EMAIL_RE.test(email)) return err("Sariaina Gmail ivvandi (…@gmail.com).");
    if (digits && !isValidIndianMobile(digits)) return err("Mobile 10 digits undali (leka khaali ga vadileyandi).");
    if (OWNER_EMAILS.includes(email)) return err("Ee Gmail already Owner.");
    const restaurantId = role === "restaurant" ? $("m-rest").value : "";
    if (role === "restaurant" && !restaurantId) return err("Ye restaurant ki ee member? Select cheyandi.");
    const btn = $("m-add");
    btn.disabled = true;
    try {
      const ref = doc(db, "staff", email);
      const old = await getDoc(ref);
      if (old.exists()) return err(`Ee Gmail already "${old.data().name}" peru tho undhi.`);
      await setDoc(ref, { name, email, phone: digits ? "+91" + digits : "", role, ...(restaurantId ? { restaurantId } : {}), active: true, createdAt: serverTimestamp(), addedBy: me.email });
      $("add-form").reset();
      $("m-rest-box").hidden = true;
      toast(`${name} added (${ROLE_LABEL[role]}). Ippudu vaallu Gmail tho login avvali.`);
    } catch (ex) {
      console.error(ex);
      err("Save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (rules Publish chesara?)" : ex.code || ex.message));
    } finally {
      btn.disabled = false;
    }
  });

  // Role marchu (e.g. Team → Delivery) — PIN, device approval alage untayi
  $("m-list").addEventListener("change", async (e) => {
    const rs = e.target.closest("[data-role-of]");
    const rr = e.target.closest("[data-rest-of]");
    if (!rs && !rr) return;
    const id = (rs || rr).dataset.roleOf || (rs || rr).dataset.restOf;
    const s = staff.find((x) => x.id === id);
    if (!s) return;
    try {
      if (rs) {
        const role = rs.value;
        if (role === s.role) return;
        if (!window.confirm(`${s.name} role: ${ROLE_LABEL[s.role]} → ${ROLE_LABEL[role]} marchala?`)) { rs.value = s.role; return; }
        await updateDoc(doc(db, "staff", id), { role, updatedAt: serverTimestamp() });
        toast(`${s.name} ippudu ${ROLE_LABEL[role]}.${role === "restaurant" ? " Restaurant kuda select cheyandi." : " Vaallu page refresh cheyali."}`);
      } else {
        await updateDoc(doc(db, "staff", id), { restaurantId: rr.value, updatedAt: serverTimestamp() });
        toast(`${s.name} → ${rr.options[rr.selectedIndex].text}`);
      }
    } catch (ex) {
      toast("Marchaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (Admin → Admin role owner maatrame marchagalaru)" : ex.code || ex.message), "bad");
    }
  });

  $("m-list").addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    try {
      if (b.dataset.toggle) {
        const s = staff.find((x) => x.id === b.dataset.toggle);
        await updateDoc(doc(db, "staff", s.id), { active: s.active === false });
        toast(s.active === false ? `${s.name} activated` : `${s.name} paused — login avvaleru`);
      } else if (b.dataset.remove) {
        const s = staff.find((x) => x.id === b.dataset.remove);
        if (!window.confirm(`${s.name} (${s.id}) ni team nunchi remove cheyala?`)) return;
        await deleteDoc(doc(db, "staff", s.id));
        toast(`${s.name} removed`);
      } else if (b.dataset.pinreset) {
        const id = b.dataset.pinreset;
        if (!window.confirm(`${id} PIN reset cheyala? Next login lo vaallu kotha PIN set chestharu.`)) return;
        await updateDoc(doc(db, "staff", id), { pinHash: deleteField(), pinSalt: deleteField() });
        toast("PIN reset ayyindhi");
      } else if (b.dataset.dapprove) {
        await updateDoc(doc(db, b.dataset.dapprove), { approved: true, approvedBy: me.email, approvedAt: serverTimestamp() });
        toast("Device approved ✓");
      } else if (b.dataset.dremove) {
        if (!window.confirm("Ee device ni remove cheyala? Aa device nunchi login ayithe malli approval kavali.")) return;
        await deleteDoc(doc(db, b.dataset.dremove));
        toast("Device removed");
      }
    } catch (ex) {
      console.error(ex);
      toast("Avvaledhu: " + (ex.code || ex.message), "bad");
    }
  });
}

// Realtime: members list marithe anni admin screens lo vente update avuthundhi
function listenStaff() {
  if (unsubStaff) unsubStaff();
  unsubStaff = onSnapshot(
    collection(db, "staff"),
    (snap) => {
      staff = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      refreshTeamList();
    },
    (ex) => {
      console.error(ex);
      toast("Team list load avvaledhu: " + (ex.code || ex.message), "bad");
    }
  );
}

function listenDevices() {
  onSnapshot(collectionGroup(db, "devices"), (snap) => {
    devices = snap.docs.map((d) => ({ id: d.id, path: d.ref.path, email: d.ref.parent.parent.id, ...d.data() }));
    refreshTeamList();
  }, (ex) => console.warn("devices:", ex.code));
}
