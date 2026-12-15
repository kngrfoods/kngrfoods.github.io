// KNGR Foods — Team & Delivery panel (Part 3)
// Live orders board: New → Accepted → Cooking → Ready → On the way → Delivered
// Team: anni orders manage. Delivery: thanaki assign chesina orders maatrame.

import { startApp } from "./auth.js";
import { db, OWNERS } from "./firebase.js";
import {
  collection, doc, updateDoc, onSnapshot, query, where, serverTimestamp, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, topbarHTML, toast, rupees, formatPhone, slotText } from "./ui.js";

const root = document.getElementById("app");
let me = null;
let isDelivery = false;

const ACTIVE = ["placed", "accepted", "cooking", "ready", "picked_up"];
const DONE = ["delivered", "rejected", "cancelled"];
const LABEL = { placed: "New", accepted: "Accepted", cooking: "Cooking", ready: "Ready", picked_up: "On the way", delivered: "Delivered", rejected: "Rejected", cancelled: "Cancelled" };
const TABS = [
  ["new", "New", ["placed"]],
  ["kitchen", "Kitchen", ["accepted", "cooking"]],
  ["ready", "Ready", ["ready"]],
  ["way", "On the way", ["picked_up"]],
  ["done", "Done", DONE]
];

let orders = new Map();      // id -> order (anni listeners kalipi)
const sources = {};          // listener peru -> Map
let staff = [];              // delivery ki assign cheyadaniki
let tab = "new";
let openPanel = {};          // orderId -> "reject" | "cancel"
let firstLoad = true;
let seenNew = new Set();

startApp({
  root,
  allowed: ["owner", "admin", "team", "delivery"],
  panel: "team",
  title: "Team login",
  subtitle: "KNGR Foods team & delivery panel. Mee registered number tho login avvandi.",
  onReady: (who) => {
    me = who;
    isDelivery = who.role === "delivery";
    if (isDelivery) tab = "mine";
    renderShell();
    listen();
    setInterval(paintBoard, 30000); // "5 min ago" update
  }
});

// ---------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------
function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return Timestamp.fromDate(d);
}

// Prathi listener ki separate map; tarvatha anni kalipi okka "orders" map
function merge(name, snap) {
  sources[name] = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
  orders = new Map();
  ["active", "today", "mine"].forEach((k) => { if (sources[k]) sources[k].forEach((v, id) => orders.set(id, v)); });
}

function listen() {
  const onErr = (ex) => { console.error(ex); toast("Orders load avvaledhu: " + (ex.code || ex.message), "bad"); };
  if (isDelivery) {
    onSnapshot(query(collection(db, "orders"), where("assignedTo", "==", me.email)), (s) => { merge("mine", s); afterData(); }, onErr);
    return;
  }
  // Active orders (ninna raathri vi kooda) + ivvalti anni orders
  onSnapshot(query(collection(db, "orders"), where("status", "in", ACTIVE)), (s) => { merge("active", s); afterData(); }, onErr);
  onSnapshot(query(collection(db, "orders"), where("createdAt", ">=", startOfToday())), (s) => { merge("today", s); afterData(); }, onErr);
  onSnapshot(collection(db, "staff"), (s) => {
    staff = s.docs.map((d) => ({ ...d.data(), email: d.id })).filter((x) => x.active !== false && ["delivery", "team", "admin", "owner"].includes(x.role));
    paintBoard();
  }, () => {});
}

function afterData() {
  // Kotha order vachindha? → sound + vibrate
  const news = [...orders.values()].filter((o) => o.status === "placed");
  const fresh = news.filter((o) => !seenNew.has(o.id));
  news.forEach((o) => seenNew.add(o.id));
  if (!firstLoad && fresh.length && !isDelivery) alertNew(fresh[0]);
  if (isDelivery && !firstLoad) {
    const mineNew = [...orders.values()].filter((o) => o.status === "ready" && !seenNew.has("d" + o.id));
    if (mineNew.length) alertNew(mineNew[0], true);
  }
  [...orders.values()].forEach((o) => { if (o.status === "ready") seenNew.add("d" + o.id); });
  firstLoad = false;
  paintStats();
  paintBoard();
}

const list = () => [...orders.values()].sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
const todayList = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const t = d.getTime() / 1000;
  return list().filter((o) => !o.createdAt || o.createdAt.seconds >= t || ACTIVE.includes(o.status));
};

// ---------------------------------------------------------------------
// Sound alert
// ---------------------------------------------------------------------
let audioCtx = null;
let soundOn = false;
try { soundOn = localStorage.getItem("kngr_sound") === "1"; } catch (_) { /* ignore */ }

function beep() {
  if (!soundOn) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    [0, 0.25, 0.5].forEach((off, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = "sine";
      o.frequency.value = i === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, t + off);
      g.gain.exponentialRampToValueAtTime(0.4, t + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.2);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + off);
      o.stop(t + off + 0.22);
    });
  } catch (_) { /* ignore */ }
}

let titleTimer = null;
function alertNew(o, forDelivery = false) {
  beep();
  try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (_) { /* ignore */ }
  toast(forDelivery ? `Pickup ready: #${o.orderNo} · ${o.restaurantName}` : `🔔 Kotha order #${o.orderNo} · ${o.restaurantName} · ${rupees(o.total)}`);
  const base = document.title;
  let n = 0;
  clearInterval(titleTimer);
  titleTimer = setInterval(() => {
    document.title = n++ % 2 ? base : "🔔 NEW ORDER";
    if (n > 12) { clearInterval(titleTimer); document.title = base; }
  }, 800);
}

// ---------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------
function renderShell() {
  root.innerHTML = `
  ${topbarHTML({ panel: isDelivery ? "Delivery" : "Team", name: me.name, role: me.role })}
  <main class="wrap stack">
    <div class="row gap" style="justify-content:space-between">
      <div>
        <h1 class="h2" style="margin:0">${isDelivery ? "Naa deliveries" : "Live orders"}</h1>
        <p class="muted" style="margin:0"><span class="live-dot"></span>&nbsp; Realtime — refresh avasaram ledhu</p>
      </div>
      <button id="sound" class="btn ${soundOn ? "btn-ok" : "btn-ghost"} btn-sm" type="button">${soundOn ? "🔔 Sound ON" : "🔕 Sound OFF — on cheyandi"}</button>
    </div>
    <div id="stats" class="grid stats-4"></div>
    ${isDelivery ? "" : `<nav id="otabs" class="tabs" role="tablist" aria-label="Order status"></nav>`}
    <section id="board" class="order-grid" aria-live="polite"></section>
    <section id="cod" class="card"></section>
  </main>`;

  document.getElementById("sound").addEventListener("click", (e) => {
    soundOn = !soundOn;
    try { localStorage.setItem("kngr_sound", soundOn ? "1" : "0"); } catch (_) { /* ignore */ }
    e.target.className = `btn ${soundOn ? "btn-ok" : "btn-ghost"} btn-sm`;
    e.target.textContent = soundOn ? "🔔 Sound ON" : "🔕 Sound OFF — on cheyandi";
    if (soundOn) { beep(); toast("Kotha order vasthe sound vasthundhi. Ee tab open ga unchandi."); }
  });

  const tabs = document.getElementById("otabs");
  if (tabs) tabs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-otab]");
    if (!b) return;
    tab = b.dataset.otab;
    paintBoard();
  });

  document.getElementById("board").addEventListener("click", onBoardClick);
  document.getElementById("board").addEventListener("change", onBoardChange);
  paintStats();
  paintBoard();
}

function paintStats() {
  const el = document.getElementById("stats");
  if (!el) return;
  const all = todayList();
  const cnt = (sts) => all.filter((o) => sts.includes(o.status)).length;
  const cod = all.filter((o) => o.status === "delivered" && o.paymentMethod === "cod" && (!isDelivery || o.assignedTo === me.email));
  const cash = cod.reduce((a, o) => a + Number(o.codCollected ?? o.total ?? 0), 0);
  el.innerHTML = isDelivery ? `
    <div class="card"><p class="muted">Pickup cheyali</p><div class="stat">${cnt(["accepted", "cooking", "ready"])}</div></div>
    <div class="card"><p class="muted">On the way</p><div class="stat">${cnt(["picked_up"])}</div></div>
    <div class="card"><p class="muted">Delivered ivvala</p><div class="stat">${cod.length}</div></div>
    <div class="card card-dark"><p class="muted">Naa daggara COD cash</p><div class="stat">${rupees(cash)}</div></div>` : `
    <div class="card ${cnt(["placed"]) ? "pulse-card" : ""}"><p class="muted">New</p><div class="stat">${cnt(["placed"])}</div></div>
    <div class="card"><p class="muted">Kitchen / Ready</p><div class="stat">${cnt(["accepted", "cooking", "ready"])}</div></div>
    <div class="card"><p class="muted">On the way</p><div class="stat">${cnt(["picked_up"])}</div></div>
    <div class="card card-dark"><p class="muted">Ivvala COD cash</p><div class="stat">${rupees(cash)}</div><p class="muted" style="margin:4px 0 0">${cnt(["delivered"])} delivered</p></div>`;
  paintCod(all);
}

function paintCod(all) {
  const el = document.getElementById("cod");
  if (!el) return;
  const done = all.filter((o) => o.status === "delivered" && (!isDelivery || o.assignedTo === me.email));
  if (!done.length) { el.hidden = true; return; }
  el.hidden = false;
  const by = {};
  done.forEach((o) => {
    const k = o.deliveredBy || o.assignedName || "—";
    by[k] ||= { n: 0, cash: 0 };
    by[k].n++;
    if (o.paymentMethod === "cod") by[k].cash += Number(o.codCollected ?? o.total ?? 0);
  });
  el.innerHTML = `
    <h2 class="h3">Ivvalti COD cash summary</h2>
    ${Object.entries(by).map(([k, v]) => `<div class="bill-row"><span>${esc(k)} · ${v.n} orders</span><strong>${rupees(v.cash)}</strong></div>`).join("")}
    <div class="bill-row total"><span>Total</span><span>${rupees(Object.values(by).reduce((a, v) => a + v.cash, 0))}</span></div>
    <p class="muted" style="margin:6px 0 0">Raathri cash lekka ee summary tho match cheyandi.</p>`;
}

// ---------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------
function paintBoard() {
  const board = document.getElementById("board");
  if (!board) return;
  const all = todayList();
  let shown;
  if (isDelivery) {
    shown = all.filter((o) => o.assignedTo === me.email && (ACTIVE.includes(o.status) || o.status === "delivered"))
      .sort((a, b) => Number(DONE.includes(a.status)) - Number(DONE.includes(b.status)));
  } else {
    const tabsEl = document.getElementById("otabs");
    if (tabsEl) tabsEl.innerHTML = TABS.map(([id, label, sts]) => {
      const n = all.filter((o) => sts.includes(o.status)).length;
      return `<button class="tab" role="tab" type="button" data-otab="${id}" aria-selected="${tab === id}">${label}${n ? ` <b class="tab-n ${id === "new" ? "hot" : ""}">${n}</b>` : ""}</button>`;
    }).join("");
    const sts = TABS.find((t) => t[0] === tab)[2];
    shown = all.filter((o) => sts.includes(o.status));
    if (tab !== "done") shown.reverse(); // paatha order mundu
  }
  if (!shown.length) {
    board.innerHTML = `<div class="soon" style="grid-column:1/-1">${isDelivery ? "Meeku assign chesina orders levu. Ready ayyaka ikkada vasthayi." : tab === "new" ? "Kotha orders levu. Order vasthe sound tho ikkada kanipisthundhi." : "Ee list lo orders levu."}</div>`;
    return;
  }
  board.innerHTML = shown.map(cardHTML).join("");
}

function ago(o) {
  if (!o.createdAt?.seconds) return "ippude";
  const m = Math.floor((Date.now() / 1000 - o.createdAt.seconds) / 60);
  if (m < 1) return "ippude";
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} hr ${m % 60} min ago`;
}

function mapsLink(o) {
  if (o.location && typeof o.location.lat === "number") return `https://www.google.com/maps/search/?api=1&query=${o.location.lat},${o.location.lng}`;
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${o.address}${o.landmark ? ", " + o.landmark : ""}, Kashinagar, Odisha`);
}

function people() {
  const all = [
    ...Object.entries(OWNERS).map(([email, name]) => ({ email, name, role: "owner", phone: (staff.find((s) => s.email === email) || {}).phone || "" })),
    ...staff.filter((s) => !OWNERS[s.email])
  ];
  return all.filter((p, i) => all.findIndex((x) => x.email === p.email) === i);
}

function assignOptions(o) {
  return `<option value="">— Delivery evaru? —</option>` + people().map((p) =>
    `<option value="${esc(p.email)}" ${o.assignedTo === p.email ? "selected" : ""}>${esc(p.name)}${p.email === me.email ? " (nenu)" : ""} · ${esc(p.role)}</option>`).join("");
}

function cardHTML(o) {
  const n = (o.items || []).reduce((a, i) => a + i.qty, 0);
  const cls = o.status === "placed" ? "o-new" : DONE.includes(o.status) ? "o-done" : "";
  const panel = openPanel[o.id];
  let actions = "";

  if (!isDelivery) {
    if (o.status === "placed") {
      actions = `
        <p class="o-step">1. Restaurant ki call chesi order confirm cheyandi → prep time select:</p>
        <div class="o-chips">${[10, 15, 20, 30, 45].map((m) => `<button class="btn btn-ok btn-sm" type="button" data-accept="${esc(o.id)}" data-mins="${m}">✓ ${m} min</button>`).join("")}</div>
        <button class="btn btn-danger btn-sm" type="button" data-open="reject" data-id="${esc(o.id)}">✕ Reject</button>`;
    } else if (o.status === "accepted") {
      actions = `<button class="btn btn-primary btn-block" type="button" data-set="cooking" data-id="${esc(o.id)}">🍳 Cooking start ayyindhi</button>`;
    } else if (o.status === "cooking") {
      actions = `<button class="btn btn-primary btn-block" type="button" data-set="ready" data-id="${esc(o.id)}">✓ Food ready</button>`;
    }
    if (["accepted", "cooking", "ready"].includes(o.status)) {
      actions += `
        <label class="label" for="as-${esc(o.id)}" style="margin-top:4px">Delivery person</label>
        <select id="as-${esc(o.id)}" class="input" data-assign="${esc(o.id)}">${assignOptions(o)}</select>`;
    }
    if (o.status === "ready") {
      actions += `<button class="btn btn-primary btn-block" type="button" data-set="picked_up" data-id="${esc(o.id)}" ${o.assignedTo ? "" : "disabled"}>🛵 Picked up — bayaluderindhi</button>`;
    }
    if (o.status === "picked_up") actions = deliveredBtn(o);
    if (ACTIVE.includes(o.status) && o.status !== "placed") {
      actions += `<button class="btn btn-ghost btn-sm" type="button" data-open="cancel" data-id="${esc(o.id)}">Cancel order</button>`;
    }
  } else {
    if (["accepted", "cooking"].includes(o.status)) actions = `<p class="o-step">Restaurant lo food prepare avuthondhi. Ready ayyaka pickup cheyandi.</p>`;
    if (o.status === "ready") actions = `<button class="btn btn-primary btn-block" type="button" data-set="picked_up" data-id="${esc(o.id)}">🛵 Picked up</button>`;
    if (o.status === "picked_up") actions = deliveredBtn(o);
  }

  if (panel) {
    const reasons = panel === "reject"
      ? ["Item available ledhu", "Restaurant closed", "Chala busy", "Restaurant response ledhu"]
      : ["Customer cancel chesaru", "Customer phone ethatledhu", "Address dorakaledhu", "Delivery possible kaadhu"];
    actions = `
      <p class="o-step">${panel === "reject" ? "Reject" : "Cancel"} reason select cheyandi:</p>
      <div class="o-chips">${reasons.map((r) => `<button class="btn btn-danger btn-sm" type="button" data-reason="${esc(r)}" data-kind="${panel}" data-id="${esc(o.id)}">${esc(r)}</button>`).join("")}</div>
      <button class="btn btn-ghost btn-sm" type="button" data-close="${esc(o.id)}">← Venakki</button>`;
  }

  const when = o.createdAt?.toDate ? o.createdAt.toDate().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
  return `
  <article class="o-card ${cls}">
    <header class="o-top">
      <div>
        <div class="o-no">#${esc(o.orderNo || "")} <span class="badge badge-${o.status === "placed" ? "restaurant" : DONE.includes(o.status) ? (o.status === "delivered" ? "delivery" : "off") : "team"}">${esc(LABEL[o.status] || o.status)}</span></div>
        ${o.slot ? `<div class="o-slot">🕒 ${esc(slotText(o.slot))}</div>` : ""}
        <div class="muted" style="margin:0;font-size:12px">${esc(when)} · ${esc(ago(o))}${o.prepMins && ["accepted", "cooking"].includes(o.status) ? ` · prep ${o.prepMins} min` : ""}</div>
      </div>
      <div class="o-total">${rupees(o.total)}<small>${o.paymentMethod === "cod" ? "COD" : "Paid"}</small></div>
    </header>

    <div class="o-sec">
      <div class="row" style="justify-content:space-between;gap:8px">
        <strong>${esc(o.restaurantName)}</strong>
        ${o.restaurantPhone ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(o.restaurantPhone)}">📞 Restaurant</a>` : ""}
      </div>
      <ul class="o-items">${(o.items || []).map((i) => `<li><span class="veg-mark ${i.veg ? "" : "nonveg"}"></span>${esc(i.name)} <b>× ${i.qty}</b></li>`).join("")}</ul>
      <div class="muted" style="margin:0;font-size:12px">${n} items · item total ${rupees(o.itemTotal)} + delivery ${rupees(o.deliveryCharge)}${o.packingCharge ? ` + packing ${rupees(o.packingCharge)}` : ""}${o.tax ? ` + tax ${rupees(o.tax)}` : ""}${o.discount ? ` − discount ${rupees(o.discount)}` : ""}</div>
      ${o.couponCode ? `<div class="muted" style="margin:0;font-size:12px">🏷 Coupon <b>${esc(o.couponCode)}</b></div>` : ""}
      ${o.note ? `<div class="o-note">Note: ${esc(o.note)}</div>` : ""}
    </div>

    <div class="o-sec">
      <div class="row" style="justify-content:space-between;gap:8px">
        <strong>${esc(o.customerName)}</strong>
        <a class="btn btn-ghost btn-sm" href="tel:${esc(o.phone)}">📞 ${esc(formatPhone(o.phone))}</a>
      </div>
      ${o.area ? `<div><span class="badge">📍 ${esc(o.area)}</span></div>` : ""}
      <div class="muted" style="margin:0">${esc(o.address)}${o.landmark ? " · " + esc(o.landmark) : ""}</div>
      <a class="o-map" href="${mapsLink(o)}" target="_blank" rel="noopener">📍 ${o.location ? "Exact location (GPS) map lo" : "Map lo chudandi"}</a>
      ${o.assignedName ? `<div class="muted" style="margin:0;font-size:13px">🛵 Delivery: <b>${esc(o.assignedName)}</b></div>` : ""}
      ${o.rejectReason || o.cancelReason ? `<div class="o-note bad">${esc(o.rejectReason || o.cancelReason)}</div>` : ""}
    </div>

    ${actions ? `<div class="o-actions">${actions}</div>` : ""}
  </article>`;
}

function deliveredBtn(o) {
  return `<button class="btn btn-primary btn-block btn-lg" type="button" data-delivered="${esc(o.id)}">✓ Delivered${o.paymentMethod === "cod" ? ` · ${rupees(o.total)} cash collected` : ""}</button>`;
}

// ---------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------
const AT = { accepted: "acceptedAt", cooking: "cookingAt", ready: "readyAt", picked_up: "pickedAt", delivered: "deliveredAt", rejected: "rejectedAt", cancelled: "cancelledAt" };

async function setStatus(id, status, extra = {}) {
  const o = orders.get(id);
  const data = { status, statusBy: me.name || me.email, updatedAt: serverTimestamp(), [AT[status]]: serverTimestamp(), ...extra };
  try {
    await updateDoc(doc(db, "orders", id), data);
    delete openPanel[id];
    toast(`#${o?.orderNo || ""} → ${LABEL[status]}`);
  } catch (ex) {
    console.error(ex);
    toast("Update avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (rules Publish chesara?)" : ex.code || ex.message), "bad");
  }
}

function onBoardClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  const id = b.dataset.id || b.dataset.accept || b.dataset.delivered || b.dataset.close;
  const o = orders.get(id);
  if (!o) return;
  if (b.dataset.accept) {
    b.disabled = true;
    setStatus(id, "accepted", { prepMins: Number(b.dataset.mins) });
  } else if (b.dataset.set) {
    b.disabled = true;
    const extra = {};
    if (b.dataset.set === "picked_up" && isDelivery && !o.assignedTo) Object.assign(extra, { assignedTo: me.email, assignedName: me.name, assignedPhone: me.phone || "" });
    setStatus(id, b.dataset.set, extra);
  } else if (b.dataset.delivered) {
    if (!window.confirm(o.paymentMethod === "cod" ? `#${o.orderNo} delivered, ${rupees(o.total)} cash teesukunnara?` : `#${o.orderNo} delivered?`)) return;
    b.disabled = true;
    setStatus(id, "delivered", {
      deliveredBy: me.name || me.email,
      paymentStatus: "paid",
      codCollected: o.paymentMethod === "cod" ? Number(o.total) : 0
    });
  } else if (b.dataset.open) {
    openPanel[id] = b.dataset.open;
    paintBoard();
  } else if (b.dataset.close) {
    delete openPanel[id];
    paintBoard();
  } else if (b.dataset.reason) {
    const kind = b.dataset.kind;
    b.disabled = true;
    setStatus(id, kind === "reject" ? "rejected" : "cancelled",
      kind === "reject" ? { rejectReason: b.dataset.reason } : { cancelReason: b.dataset.reason, cancelledBy: "team" });
  }
}

async function onBoardChange(e) {
  const sel = e.target.closest("[data-assign]");
  if (!sel) return;
  const id = sel.dataset.assign;
  const email = sel.value;
  const p = people().find((x) => x.email === email);
  try {
    await updateDoc(doc(db, "orders", id), {
      assignedTo: email || null,
      assignedName: p ? p.name : null,
      assignedPhone: p ? p.phone || "" : null,
      updatedAt: serverTimestamp()
    });
    toast(p ? `Delivery: ${p.name}` : "Delivery assign teesesam");
  } catch (ex) {
    toast("Assign avvaledhu: " + (ex.code || ex.message), "bad");
  }
}
