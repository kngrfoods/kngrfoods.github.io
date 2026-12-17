// KNGR Foods — Restaurant panel (R4)
// Kotha order sound alert → Accept (prep time) / Reject → Cooking → Food ready
// Trip pickup times, item-wise cooking list, KOT print, Shop ON/OFF, item stock ON/OFF, ivvalti sales.

import { startApp } from "./auth.js";
import { db } from "./firebase.js";
import {
  collection, doc, getDocs, updateDoc, onSnapshot, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, topbarHTML, toast, rupees, to12h, minutesOf, hhmm, dayLabel, dateKey } from "./ui.js";

const root = document.getElementById("app");
const ACTIVE = ["placed", "accepted", "cooking", "ready", "picked_up"];
const LABEL = { placed: "New", accepted: "Accepted", cooking: "Cooking", ready: "Ready", picked_up: "Picked up", delivered: "Delivered", rejected: "Rejected", cancelled: "Cancelled" };
const TABS = [
  ["new", "New", ["placed"]],
  ["kitchen", "Kitchen", ["accepted", "cooking"]],
  ["ready", "Ready", ["ready", "picked_up"]],
  ["pickups", "🛵 Pickups", ["placed", "accepted", "cooking", "ready"]],
  ["done", "Ivvala done", ["delivered", "rejected", "cancelled"]],
  ["menu", "Menu stock", []],
  ["reviews", "⭐ Reviews", []],
  ["payouts", "💰 Payouts", []]
];

let me = null;
let rid = "";
let rest = null;
let restaurants = [];
let menu = [];
let tab = "new";
const src = { active: new Map(), today: new Map() };
let orders = new Map();
let unsubs = [];
let firstLoad = true;
const seen = new Set();
let openReject = null;

startApp({
  root,
  allowed: ["restaurant", "owner", "admin"],
  panel: "restaurant",
  title: "Restaurant login",
  subtitle: "KNGR Foods partner restaurants kosam. Owner add chesina Gmail tho login avvandi.",
  onReady: (who) => {
    me = who;
    if (me.role === "restaurant") {
      if (!me.restaurantId) {
        root.innerHTML = `${topbarHTML({ panel: "Restaurant", name: me.name, role: me.role })}
          <main class="wrap"><div class="soon">Mee Gmail ki inka restaurant link cheyaledhu.<br>KNGR Foods admin ki cheppandi (Admin → Team lo restaurant select chesi malli add cheyali).</div></main>`;
        return;
      }
      start(me.restaurantId);
    } else {
      // Owner / admin: ye restaurant panel chudali?
      onSnapshot(collection(db, "restaurants"), (s) => {
        restaurants = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
        if (!rid) pickScreen();
      });
    }
  }
});

function pickScreen() {
  root.innerHTML = `${topbarHTML({ panel: "Restaurant", name: me.name, role: me.role })}
  <main class="wrap stack">
    <h1 class="h2">Ye restaurant panel chudali?</h1>
    <p class="muted">Owner / admin ga meeru e restaurant panel ayina open cheyochu (test / help kosam).</p>
    <div class="list">${restaurants.map((r) => `<button class="list-row" type="button" data-pick="${esc(r.id)}" style="text-align:left;cursor:pointer"><strong>${esc(r.name)}</strong><span class="muted" style="margin:0">Open →</span></button>`).join("") || '<div class="soon">Restaurants levu.</div>'}</div>
  </main>`;
  root.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => start(b.dataset.pick)));
}

// ---------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------
function start(id) {
  rid = id;
  unsubs.forEach((u) => u());
  unsubs = [];
  shell();
  const err = (ex) => { console.error(ex); toast("Load avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (kotha rules Publish chesara?)" : ex.code || ex.message), "bad"); };
  unsubs.push(onSnapshot(doc(db, "restaurants", rid), (d) => { rest = d.exists() ? { id: d.id, ...d.data() } : null; paintHead(); paintStats(); }, err));
  unsubs.push(onSnapshot(collection(db, "restaurants", rid, "menu"), (s) => {
    menu = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.category || "").localeCompare(String(b.category || "")) || String(a.name).localeCompare(String(b.name)));
    if (tab === "menu") paintBoard();
  }, err));
  const merge = (k) => (s) => {
    src[k] = new Map(s.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    orders = new Map([...src.today, ...src.active]);
    afterData();
  };
  unsubs.push(onSnapshot(query(collection(db, "orders"), where("restaurantId", "==", rid), where("status", "in", ACTIVE)), merge("active"), err));
  unsubs.push(onSnapshot(query(collection(db, "orders"), where("restaurantId", "==", rid), where("day", "==", dateKey())), merge("today"), err));
  setInterval(paintBoard, 30000);
}

function afterData() {
  const fresh = [...orders.values()].filter((o) => o.status === "placed" && !seen.has(o.id));
  fresh.forEach((o) => seen.add(o.id));
  if (!firstLoad && fresh.length) alertNew(fresh[0]);
  firstLoad = false;
  paintStats();
  paintBoard();
}

const all = () => [...orders.values()].sort((a, b) => (a.createdAt?.seconds || 9e12) - (b.createdAt?.seconds || 9e12));

// ---------------------------------------------------------------------
// Sound
// ---------------------------------------------------------------------
let audioCtx = null;
let soundOn = false;
try { soundOn = localStorage.getItem("kngr_sound") === "1"; } catch (_) { /* ignore */ }
function beep() {
  if (!soundOn) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    [0, 0.25, 0.5, 0.9, 1.15, 1.4].forEach((off, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = i % 3 === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, t + off);
      g.gain.exponentialRampToValueAtTime(0.45, t + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.2);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + off);
      o.stop(t + off + 0.22);
    });
  } catch (_) { /* ignore */ }
}
let titleTimer = null;
function alertNew(o) {
  beep();
  try { navigator.vibrate && navigator.vibrate([300, 120, 300, 120, 300]); } catch (_) { /* ignore */ }
  toast(`🔔 Kotha order #${o.orderNo} · ${(o.items || []).length} items`);
  tab = "new";
  paintBoard();
  const base = document.title;
  let n = 0;
  clearInterval(titleTimer);
  titleTimer = setInterval(() => {
    document.title = n++ % 2 ? base : "🔔 NEW ORDER";
    if (n > 14) { clearInterval(titleTimer); document.title = base; }
  }, 800);
}

// ---------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------
function shell() {
  root.innerHTML = `
  ${topbarHTML({ panel: "Restaurant", name: me.name, role: me.role })}
  <main class="wrap stack">
    <section id="r-head" class="card card-dark rise"></section>
    <div id="r-stats" class="grid stats-4"></div>
    <nav id="r-tabs" class="tabs" role="tablist" aria-label="Orders"></nav>
    <section id="r-board" class="order-grid" aria-live="polite"></section>
  </main>`;
  document.getElementById("r-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    tab = b.dataset.tab;
    paintBoard();
  });
  document.getElementById("r-board").addEventListener("click", onClick);
  document.getElementById("r-head").addEventListener("click", onHeadClick);
}

function paintHead() {
  const el = document.getElementById("r-head");
  if (!el) return;
  const open = rest && rest.isOpen !== false;
  el.innerHTML = `
    <div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap">
      <div>
        <p class="muted" style="margin:0">Namaskaram ${esc(me.name || "")} 🙏</p>
        <h1 class="h1" style="margin:2px 0">${esc(rest ? rest.name : "…")}</h1>
        <p class="muted" style="margin:0"><span class="live-dot"></span>&nbsp; Kotha orders live ga vasthayi — ee page open ga unchandi</p>
      </div>
      <div class="row gap" style="flex-wrap:wrap">
        <button class="btn ${soundOn ? "btn-ok" : "btn-ghost"} btn-sm" type="button" data-sound>${soundOn ? "🔔 Sound ON" : "🔕 Sound OFF — on cheyandi"}</button>
        <button class="btn ${open ? "btn-ok" : "btn-danger"} btn-sm" type="button" data-shop>${open ? "🟢 Shop OPEN" : "🔴 Shop CLOSED"}</button>
        ${me.role !== "restaurant" ? `<button class="btn btn-ghost btn-sm" type="button" data-switch>Vere restaurant</button>` : ""}
      </div>
    </div>`;
}

async function onHeadClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.sound !== undefined) {
    soundOn = !soundOn;
    try { localStorage.setItem("kngr_sound", soundOn ? "1" : "0"); } catch (_) { /* ignore */ }
    if (soundOn) { beep(); toast("Kotha order vasthe sound vasthundhi. Phone volume penchandi."); }
    paintHead();
  } else if (b.dataset.shop !== undefined) {
    const open = rest && rest.isOpen !== false;
    if (open && !window.confirm("Shop CLOSE cheyala? Customers ki ivvala ee restaurant nunchi orders raavu.")) return;
    try {
      await updateDoc(doc(db, "restaurants", rid), { isOpen: !open, updatedAt: serverTimestamp() });
      toast(open ? "Shop CLOSED — kotha orders raavu" : "Shop OPEN ✓");
    } catch (ex) { toast("Avvaledhu: " + (ex.code || ex.message), "bad"); }
  } else if (b.dataset.switch !== undefined) {
    unsubs.forEach((u) => u());
    unsubs = [];
    rid = "";
    pickScreen();
  }
}

function paintStats() {
  const el = document.getElementById("r-stats");
  if (!el) return;
  const today = dateKey();
  const t = all().filter((o) => (o.day || "") === today || ACTIVE.includes(o.status));
  const good = t.filter((o) => !["rejected", "cancelled"].includes(o.status));
  const sales = good.reduce((a, o) => a + Number(o.itemTotal || 0), 0);
  const com = Number((rest && rest.commission) ?? 10);
  const payout = Math.round(sales * (1 - com / 100));
  el.innerHTML = `
    <div class="card ${t.some((o) => o.status === "placed") ? "pulse-card" : ""}"><p class="muted">Kotha orders</p><div class="stat">${t.filter((o) => o.status === "placed").length}</div></div>
    <div class="card"><p class="muted">Ivvala orders</p><div class="stat">${good.length}</div></div>
    <div class="card"><p class="muted">Ivvala sales (items)</p><div class="stat">${rupees(sales)}</div></div>
    <div class="card card-dark"><p class="muted">Mee payout (−${com}%)</p><div class="stat">${rupees(payout)}</div></div>`;
}

// ---------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------
function paintBoard() {
  const board = document.getElementById("r-board");
  const tabsEl = document.getElementById("r-tabs");
  if (!board || !tabsEl) return;
  const list = all();
  const today = dateKey();
  const inTab = (id) => {
    const sts = TABS.find((x) => x[0] === id)[2];
    return list.filter((o) => sts.includes(o.status) && (id !== "done" || (o.day || "") === today));
  };
  tabsEl.innerHTML = TABS.map(([id, label]) => {
    const n = id === "menu" ? menu.filter((m) => m.available === false).length : id === "pickups" ? 0 : inTab(id).length;
    return `<button class="tab" role="tab" type="button" data-tab="${id}" aria-selected="${tab === id}">${label}${n ? ` <b class="tab-n ${id === "new" ? "hot" : ""}">${n}</b>` : ""}</button>`;
  }).join("");

  if (tab === "menu") return paintMenu(board);
  if (tab === "reviews") return paintReviews(board);
  if (tab === "payouts") return paintPayouts(board);
  if (tab === "pickups") return paintPickups(board, inTab("pickups"));
  const shown = inTab(tab);
  if (tab === "done") shown.reverse();
  board.innerHTML = shown.length ? shown.map(cardHTML).join("")
    : `<div class="soon" style="grid-column:1/-1">${tab === "new" ? "Kotha orders levu. Order vasthe sound tho ikkada vasthundhi 🔔" : "Ee list lo orders levu."}</div>`;
}

function pickupAt(o) {
  return o.trip && o.trip.dep ? to12h(hhmm(minutesOf(o.trip.dep) - 10)) : "";
}

function cardHTML(o) {
  const late = o.status === "placed" && o.createdAt?.seconds && Date.now() / 1000 - o.createdAt.seconds > 180;
  const when = o.createdAt?.toDate ? o.createdAt.toDate().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
  let actions = "";
  if (openReject === o.id) {
    actions = `
      <p class="o-step">Reject enduku?</p>
      <div class="o-chips">${["Item available ledhu", "Chala busy", "Shop closed", "Time saripodhu"].map((r) => `<button class="btn btn-danger btn-sm" type="button" data-reject="${esc(o.id)}" data-reason="${esc(r)}">${esc(r)}</button>`).join("")}</div>
      <button class="btn btn-ghost btn-sm" type="button" data-close>← Venakki</button>`;
  } else if (o.status === "placed") {
    actions = `
      <p class="o-step">Accept chesi food ready ayye time select cheyandi:</p>
      <div class="o-chips">${[10, 15, 20, 30, 45].map((m) => `<button class="btn btn-ok" type="button" data-accept="${esc(o.id)}" data-mins="${m}">✓ ${m} min</button>`).join("")}</div>
      <button class="btn btn-danger btn-sm" type="button" data-open-reject="${esc(o.id)}">✕ Reject</button>`;
  } else if (o.status === "accepted") {
    actions = `<button class="btn btn-primary btn-block btn-lg" type="button" data-set="cooking" data-id="${esc(o.id)}">🍳 Cooking start</button>`;
  } else if (o.status === "cooking") {
    actions = `<button class="btn btn-primary btn-block btn-lg" type="button" data-set="ready" data-id="${esc(o.id)}">✓ Food ready — pack chesam</button>`;
  } else if (o.status === "ready") {
    actions = `<p class="o-step">✓ Ready. ${o.assignedName ? `🛵 ${esc(o.assignedName)} pickup ki vastharu.` : "Rider pickup ki vastharu."}</p>`;
  }
  if (["accepted", "cooking", "ready"].includes(o.status)) actions += `<button class="btn btn-ghost btn-sm" type="button" data-print="${esc(o.id)}">🖨 Print KOT / bill</button>`;

  return `
  <article class="o-card ${o.status === "placed" ? "o-new" : ""} ${late ? "o-late" : ""} ${["delivered", "rejected", "cancelled"].includes(o.status) ? "o-done" : ""}">
    <header class="o-top">
      <div>
        <div class="o-no">#${esc(o.orderNo || "")} <span class="badge badge-${o.status === "placed" ? "restaurant" : "team"}">${esc(LABEL[o.status] || o.status)}</span></div>
        ${o.slot ? `<div class="o-slot">🕒 ${esc(dayLabel(o.slot.date))} · ${esc(o.slot.label)}${o.trip ? ` · Trip ${Number(o.trip.no)}` : ""}</div>` : ""}
        <div class="muted" style="margin:0;font-size:12px">${esc(when)}${o.prepMins && ["accepted", "cooking"].includes(o.status) ? ` · prep ${Number(o.prepMins)} min` : ""}</div>
        ${pickupAt(o) && ["placed", "accepted", "cooking"].includes(o.status) ? `<div class="pickup-at">📦 Rider pickup ~${esc(pickupAt(o))} — appatiki ready cheyandi</div>` : ""}
      </div>
      <div class="o-total">${rupees(o.itemTotal)}<small>items</small></div>
    </header>
    <div class="o-sec">
      <ul class="o-items kot">${(o.items || []).map((i) => `<li><span class="veg-mark ${i.veg ? "" : "nonveg"}"></span><b class="kq">${i.qty} ×</b> ${esc(i.name)}</li>`).join("")}</ul>
      ${o.note ? `<div class="o-note">📝 ${esc(o.note)}</div>` : ""}
      ${o.rejectReason || o.cancelReason ? `<div class="o-note bad">${esc(o.rejectReason || o.cancelReason)}</div>` : ""}
    </div>
    ${actions ? `<div class="o-actions">${actions}</div>` : ""}
  </article>`;
}

// Trip-wise pickup list + item totals (vanta plan kosam)
function paintPickups(board, list) {
  const groups = new Map();
  list.forEach((o) => {
    const k = o.slot ? `${o.slot.date}|${o.trip ? o.trip.dep : "99:99"}|${o.slot.label}|${o.trip ? o.trip.no : ""}` : "0|ASAP";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  });
  const keys = [...groups.keys()].sort();
  if (!keys.length) { board.innerHTML = `<div class="soon" style="grid-column:1/-1">Pending pickups levu.</div>`; return; }
  board.innerHTML = keys.map((k) => {
    const os = groups.get(k);
    const [date, dep, label, no] = k.split("|");
    const items = {};
    os.forEach((o) => (o.items || []).forEach((i) => { items[i.name] = (items[i.name] || 0) + Number(i.qty || 0); }));
    const done = os.filter((o) => o.status === "ready").length;
    return `
    <article class="card pick-card">
      <h2 class="h3" style="margin:0">${date === "0" ? "Ventane (ASAP)" : `${esc(dayLabel(date))} · ${esc(label)}${no ? ` · Trip ${esc(no)}` : ""}`}</h2>
      ${dep !== "99:99" && date !== "0" ? `<p class="pickup-at">📦 Rider pickup ~${esc(to12h(hhmm(minutesOf(dep) - 10)))}</p>` : ""}
      <p class="muted" style="margin:0">${os.length} orders · ${done} ready · ${os.filter((o) => o.status === "placed").length} accept cheyali</p>
      <ul class="o-items kot">${Object.entries(items).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<li><b class="kq">${q} ×</b> ${esc(n)}</li>`).join("")}</ul>
    </article>`;
  }).join("");
}

function paintMenu(board) {
  if (!menu.length) { board.innerHTML = `<div class="soon" style="grid-column:1/-1">Menu inka add avvaledhu. KNGR admin ki cheppandi.</div>`; return; }
  board.innerHTML = `
  <div class="card" style="grid-column:1/-1">
    <h2 class="h3">Ivvala ye items levu?</h2>
    <p class="muted" style="margin:0 0 8px">OFF chesina items customers ki "Sold out" ga kanipisthayi. Repu malli ON cheyandi. Price marchali ante KNGR admin ki cheppandi.</p>
    <div class="list">
      ${menu.map((m) => `
      <div class="list-row">
        <div class="meta"><strong><span class="veg-mark ${m.veg ? "" : "nonveg"}" style="display:inline-flex;vertical-align:-2px;margin-right:6px"></span>${esc(m.name)}</strong>
          <span class="muted" style="margin:0">${rupees(m.price)}${m.category ? " · " + esc(m.category) : ""}</span></div>
        <button class="btn ${m.available === false ? "btn-danger" : "btn-ok"} btn-sm" type="button" data-stock="${esc(m.id)}" aria-pressed="${m.available !== false}">${m.available === false ? "✕ Sold out" : "✓ Available"}</button>
      </div>`).join("")}
    </div>
  </div>`;
}

// R6: KNGR nunchi vachina payments (settlements)
let payouts = null;
async function paintPayouts(board) {
  if (!payouts) {
    board.innerHTML = `<div class="skeleton" style="height:80px;grid-column:1/-1"></div>`;
    try {
      const snap = await getDocs(query(collection(db, "settlements"), where("rid", "==", rid)));
      payouts = snap.docs.map((d) => d.data()).sort((a, b) => String(b.to).localeCompare(String(a.to)));
    } catch (_) { payouts = []; }
    if (tab !== "payouts") return;
  }
  const com = Number((rest && rest.commission) ?? 10);
  const total = payouts.reduce((a, p) => a + Number(p.amount || 0), 0);
  board.innerHTML = `
  <div class="card" style="grid-column:1/-1">
    <h2 class="h3">💰 KNGR Foods payments</h2>
    <p class="muted" style="margin:0 0 8px">Commission ${com}%. Prathi vaaram delivered orders food value − commission meeku istharu.</p>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Period</th><th class="r">Orders</th><th class="r">Food value</th><th class="r">Commission</th><th class="r">Meeku ichindhi</th><th>Mode</th></tr></thead>
      <tbody>${payouts.length ? payouts.map((p) => `<tr><td>${esc(p.from)} → ${esc(p.to)}</td><td class="r">${Number(p.orders || 0)}</td><td class="r">${rupees(p.items)}</td><td class="r">${rupees(p.commission)}</td><td class="r"><b>${rupees(p.amount)}</b></td><td>${esc(p.mode || "")}</td></tr>`).join("") : `<tr><td colspan="6" class="muted">Inka settlements levu.</td></tr>`}</tbody>
      ${payouts.length ? `<tfoot><tr><td>Total</td><td></td><td></td><td></td><td class="r"><b>${rupees(total)}</b></td><td></td></tr></tfoot>` : ""}
    </table></div>
  </div>`;
}

// R5: customers ichina ratings
let reviews = null;
async function paintReviews(board) {
  if (!reviews) {
    board.innerHTML = `<div class="skeleton" style="height:80px;grid-column:1/-1"></div>`;
    try {
      const snap = await getDocs(query(collection(db, "reviews"), where("rid", "==", rid)));
      reviews = snap.docs.map((d) => d.data()).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    } catch (_) { reviews = []; }
    if (tab !== "reviews") return;
  }
  const n = Number(rest && rest.ratingCount || 0);
  const avg = n ? (Number(rest.ratingSum || 0) / n).toFixed(1) : "—";
  board.innerHTML = `
  <div class="card" style="grid-column:1/-1">
    <h2 class="h3">⭐ ${avg} <span class="muted">(${n} ratings)</span></h2>
    <p class="muted" style="margin:0 0 8px">Customers ichina ratings. Takkuva stars vasthe food / packing improve cheyandi.</p>
    <div class="stack" style="gap:8px">
      ${reviews.length ? reviews.slice(0, 50).map((r) => `
        <div class="rv ${Number(r.stars) <= 2 ? "bad" : ""}">
          <span class="rv-st">${"★".repeat(Number(r.stars))}<span class="rv-off">${"★".repeat(5 - Number(r.stars))}</span></span> · #${esc(r.orderNo || "")} · ${esc(r.name || "")}
          ${r.text ? `<p style="margin:2px 0 0">"${esc(r.text)}"</p>` : ""}
        </div>`).join("") : `<p class="muted">Inka ratings levu.</p>`}
    </div>
  </div>`;
}

// ---------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------
const AT = { accepted: "acceptedAt", cooking: "cookingAt", ready: "readyAt", rejected: "rejectedAt" };
async function setStatus(id, status, extra = {}) {
  const o = orders.get(id);
  try {
    await updateDoc(doc(db, "orders", id), { status, statusBy: (rest ? rest.name : "Restaurant"), updatedAt: serverTimestamp(), [AT[status]]: serverTimestamp(), ...extra });
    toast(`#${o?.orderNo || ""} → ${LABEL[status]}`);
  } catch (ex) {
    console.error(ex);
    toast("Update avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (order already marindha? leka rules Publish cheyaledha?)" : ex.code || ex.message), "bad");
    paintBoard();
  }
}

async function onClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.accept) {
    b.disabled = true;
    setStatus(b.dataset.accept, "accepted", { prepMins: Number(b.dataset.mins) });
  } else if (b.dataset.set) {
    b.disabled = true;
    setStatus(b.dataset.id, b.dataset.set);
  } else if (b.dataset.openReject) {
    openReject = b.dataset.openReject;
    paintBoard();
  } else if (b.dataset.close !== undefined) {
    openReject = null;
    paintBoard();
  } else if (b.dataset.reject) {
    if (!window.confirm("Ee order reject cheyala? Customer ki teliyajestham.")) return;
    openReject = null;
    setStatus(b.dataset.reject, "rejected", { rejectReason: b.dataset.reason });
  } else if (b.dataset.print) {
    printKOT(orders.get(b.dataset.print));
  } else if (b.dataset.stock) {
    const m = menu.find((x) => x.id === b.dataset.stock);
    if (!m) return;
    b.disabled = true;
    try {
      await updateDoc(doc(db, "restaurants", rid, "menu", m.id), { available: m.available === false, updatedAt: serverTimestamp() });
      toast(m.available === false ? `${m.name} ✓ Available` : `${m.name} — Sold out`);
    } catch (ex) { toast("Avvaledhu: " + (ex.code || ex.message), "bad"); b.disabled = false; }
  }
}

// Chinna KOT / bill print (thermal printer / normal printer / Save as PDF)
function printKOT(o) {
  if (!o) return;
  const w = window.open("", "_blank", "width=380,height=600");
  if (!w) { toast("Popup block ayyindhi — allow chesi malli try cheyandi", "bad"); return; }
  const when = o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>KOT #${esc(o.orderNo)}</title>
  <style>body{font-family:monospace;width:72mm;margin:0 auto;padding:6px;font-size:13px}h1{font-size:16px;text-align:center;margin:4px 0}
  .c{text-align:center}hr{border:0;border-top:1px dashed #000}table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}.r{text-align:right}.b{font-weight:bold;font-size:15px}</style></head><body>
  <h1>KNGR Foods</h1><div class="c">${esc(rest ? rest.name : "")}</div><hr>
  <div class="b">Order #${esc(o.orderNo)}</div><div>${esc(when)}</div>
  ${o.slot ? `<div>${esc(dayLabel(o.slot.date))} · ${esc(o.slot.label)}${o.trip ? ` · Trip ${Number(o.trip.no)} · pickup ${esc(pickupAt(o))}` : ""}</div>` : ""}<hr>
  <table>${(o.items || []).map((i) => `<tr><td class="b">${i.qty} x</td><td>${esc(i.name)}${i.veg ? " (V)" : ""}</td><td class="r">${Number(i.price) * Number(i.qty)}</td></tr>`).join("")}</table><hr>
  <table><tr><td>Item total</td><td class="r b">Rs ${Number(o.itemTotal)}</td></tr></table>
  ${o.note ? `<hr><div><b>Note:</b> ${esc(o.note)}</div>` : ""}
  <hr><div class="c">KNGR Foods delivery</div>
  <script>window.onload=function(){window.print();}<\/script></body></html>`);
  w.document.close();
}
