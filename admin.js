// KNGR Foods — Admin panel
// Part 0: dashboard + team management | Part 1: restaurants, menu, settings

import { startApp } from "./auth.js";
import { db, OWNERS, OWNER_PHONES } from "./firebase.js";
import {
  collection, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, where, serverTimestamp, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, topbarHTML, toast, ROLE_LABEL, isValidIndianMobile, formatPhone, isOpenNow, rupees } from "./ui.js";
import { startRestaurants, renderRestaurants, getRestaurants } from "./admin-restaurants.js";
import { renderSettings } from "./admin-settings.js";

const root = document.getElementById("app");
let me = null;
let staff = [];
let unsubStaff = null;

startApp({
  root,
  allowed: ["owner", "admin"],
  panel: "admin",
  title: "Admin login",
  subtitle: "KNGR Foods admin panel. Owner / Admin number tho login avvandi.",
  onReady: (who) => {
    me = who;
    renderShell();
    listenStaff();
    startRestaurants(() => { if (current === "dashboard") renderView(); });
    listenTodayOrders();
  }
});

const TABS = [
  ["dashboard", "Dashboard"],
  ["restaurants", "Restaurants & Menu"],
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
    </div>
    <div class="meta" style="align-items:flex-end">
      <span class="badge ${cls}">${esc(ST_LABEL[o.status] || o.status)}</span>
      <strong>${rupees(o.total)}</strong>
    </div>
  </div>`;
}

// ---------- Team ----------
function canEdit(s) {
  // Owner andarini marchagaladu; Admin -> admin kaani vaallani maatrame
  return me.role === "owner" || s.role !== "admin";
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
      <p class="muted" style="margin:0">Add chesina number tho login ayithe, vaari panel open avuthundhi.</p>
      <label class="label" for="m-name">Peru</label>
      <input id="m-name" class="input" maxlength="40" placeholder="e.g. Mani Behera" required>
      <label class="label" for="m-phone">Mobile number</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="m-phone" class="input" type="tel" inputmode="numeric" maxlength="10" placeholder="10-digit number" required></div>
      <label class="label" for="m-role">Role</label>
      <select id="m-role" class="input">${roleOptions()}</select>
      <button id="m-add" class="btn btn-primary btn-block" type="submit">Add member</button>
      <p id="m-err" class="err" role="alert"></p>
    </form>

    <div class="stack rise d1">
      <h2 class="h3">Members <span class="muted" id="m-count"></span></h2>
      <div id="m-list" class="list">${staffListHTML()}</div>
    </div>
  </div>`;
}

function staffListHTML() {
  const ownerRows = OWNER_PHONES.map((p) => `
    <div class="list-row">
      <div class="meta"><strong>${esc(OWNERS[p] || "Owner")}</strong><span class="muted" style="margin:0">${esc(formatPhone(p))}</span></div>
      <span class="badge badge-owner">Owner</span>
    </div>`).join("");
  if (!staff.length) {
    return ownerRows + `<div class="soon">Inka members add cheyaledhu.</div>`;
  }
  return ownerRows + staff.map((s) => {
    const off = s.active === false;
    const editable = canEdit(s);
    return `
    <div class="list-row">
      <div class="meta">
        <strong>${esc(s.name)}</strong>
        <span class="muted" style="margin:0">${esc(formatPhone(s.id))}</span>
        <span><span class="badge badge-${esc(s.role)}">${esc(ROLE_LABEL[s.role] || s.role)}</span>
        ${off ? '<span class="badge badge-off">Paused</span>' : ""}</span>
      </div>
      ${editable ? `
      <div class="actions">
        <button class="btn btn-ghost btn-sm" type="button" data-toggle="${esc(s.id)}">${off ? "Activate" : "Pause"}</button>
        <button class="btn btn-danger btn-sm" type="button" data-remove="${esc(s.id)}">Remove</button>
      </div>` : ""}
    </div>`;
  }).join("");
}

function refreshTeamList() {
  const list = document.getElementById("m-list");
  if (list) list.innerHTML = staffListHTML();
  const c = document.getElementById("m-count");
  if (c) c.textContent = `(${staff.length})`;
  if (current === "dashboard") renderView();
}

function bindTeam() {
  refreshTeamList();
  const $ = (id) => document.getElementById(id);
  $("m-phone").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });

  $("add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = (m) => { $("m-err").textContent = m || ""; };
    err("");
    const name = $("m-name").value.trim();
    const digits = $("m-phone").value.trim();
    const role = $("m-role").value;
    if (name.length < 2) return err("Peru type cheyandi.");
    if (!isValidIndianMobile(digits)) return err("Sariaina 10-digit mobile number ivvandi.");
    const phone = "+91" + digits;
    if (OWNER_PHONES.includes(phone)) return err("Ee number Owner. Malli add cheyakkarledhu.");

    const btn = $("m-add");
    btn.disabled = true;
    try {
      const ref = doc(db, "staff", phone);
      const old = await getDoc(ref);
      if (old.exists()) {
        err(`Ee number already "${old.data().name}" peru tho undhi.`);
        return;
      }
      await setDoc(ref, { name, role, active: true, createdAt: serverTimestamp(), addedBy: me.phone });
      $("add-form").reset();
      toast(`${name} added (${ROLE_LABEL[role]})`);
    } catch (ex) {
      console.error(ex);
      err("Save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (rules check cheyandi)." : ex.code || ex.message));
    } finally {
      btn.disabled = false;
    }
  });

  $("m-list").addEventListener("click", async (e) => {
    const t = e.target.closest("[data-toggle]");
    const r = e.target.closest("[data-remove]");
    try {
      if (t) {
        const s = staff.find((x) => x.id === t.dataset.toggle);
        await updateDoc(doc(db, "staff", s.id), { active: s.active === false });
        toast(s.active === false ? `${s.name} activated` : `${s.name} paused`);
      } else if (r) {
        const s = staff.find((x) => x.id === r.dataset.remove);
        if (!window.confirm(`${s.name} (${formatPhone(s.id)}) ni remove cheyala?`)) return;
        await deleteDoc(doc(db, "staff", s.id));
        toast(`${s.name} removed`);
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
    query(collection(db, "staff"), orderBy("createdAt", "desc")),
    (snap) => {
      staff = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      refreshTeamList();
    },
    (ex) => {
      console.error(ex);
      toast("Team list load avvaledhu: " + (ex.code || ex.message), "bad");
    }
  );
}
