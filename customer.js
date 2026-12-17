// KNGR Foods — Customer app (Part 2)
// Home → Restaurant menu → Cart → COD order → Live tracking. My orders, Profile.
// Login kevalam order pettetappudu maatrame adugutham (browse cheyadaniki login avasaram ledhu).

import { auth, db } from "./firebase.js";
import {
  onAuthStateChanged, signOut, GoogleAuthProvider, linkWithPopup, EmailAuthProvider,
  reauthenticateWithCredential, updatePassword, deleteUser
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, collectionGroup, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, writeBatch, onSnapshot, query, where, serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { renderLogin, phoneOf, isGoogleUser, GOOGLE_SVG, googleError } from "./auth.js";
import { esc, toast, to12h, isOpenNow, rupees, formatPhone, loadingHTML, isValidIndianMobile, DEFAULT_AREAS, SLOT_KEYS, minutesOf, dateKey, dayLabel, slotText, tripFor, etaFor, etaText as etaWin, distKm } from "./ui.js";
import { mergeSettings } from "./admin-settings.js";

const root = document.getElementById("app");

// ---------------------------------------------------------------------
// State
// ---------------------------------------------------------------------
const S = {
  user: null,
  profile: null,          // users/{uid}
  settings: mergeSettings(),
  coupons: [],            // R3 offers
  myReviews: {},          // R5: orderId -> review
  myComplaints: [],       // R5
  slotCounts: {},         // "2026-12-16_lunch" -> orders count
  restaurants: [],
  items: [],              // anni restaurants menu items (rid tho)
  orders: [],             // naa orders
  loaded: { r: false, m: false },
  home: { banners: [], categories: [], areas: [] },   // settings/home (admin)
  cat: "All",
  q: "",
  vegOnly: false,
  fOpen: false,
  fPrice: false,
  showFilters: false,
  areaAsked: false
};
let unsubOrders = null;
let unsubTrack = null;
let unsubMine = [];
let pendingDetails = null;   // login mundhu cart lo type chesina peru/address

// ---------------------------------------------------------------------
// Cart (phone lo save avuthundhi)
// ---------------------------------------------------------------------
const CART_KEY = "kngr_cart_v1";
let cart = { rid: null, items: {} };
try { cart = JSON.parse(localStorage.getItem(CART_KEY)) || cart; } catch (_) { /* ignore */ }
function saveCart() { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (_) { /* ignore */ } }
function clearCart() { cart = { rid: null, items: {} }; saveCart(); }
const cartCount = () => Object.values(cart.items).reduce((a, b) => a + b, 0);

function cartLines() {
  return Object.entries(cart.items).map(([id, qty]) => {
    const it = S.items.find((x) => x.id === id && x.rid === cart.rid);
    return it ? { ...it, qty } : null;
  }).filter(Boolean);
}

function setQty(item, qty) {
  if (cart.rid && cart.rid !== item.rid && cartCount() > 0) {
    const other = S.restaurants.find((r) => r.id === cart.rid);
    if (!window.confirm(`Cart lo ${other ? other.name : "vere restaurant"} items unnayi. Avi teesesi ee restaurant nunchi order cheyala?`)) return;
    cart = { rid: null, items: {} };
  }
  cart.rid = item.rid;
  if (qty <= 0) delete cart.items[item.id];
  else cart.items[item.id] = Math.min(qty, 20);
  if (!cartCount()) cart.rid = null;
  saveCart();
  paintCartBar();
}


// ---------------------------------------------------------------------
// Data (realtime)
// ---------------------------------------------------------------------
onSnapshot(doc(db, "settings", "app"), (d) => {
  S.settings = mergeSettings(d.exists() ? d.data() : {});
  refresh();
}, () => {});

onSnapshot(doc(db, "settings", "home"), (d) => {
  S.home = { banners: [], categories: [], areas: DEFAULT_AREAS, ...(d.exists() ? d.data() : {}) };
  if (!S.home.areas || !S.home.areas.length) S.home.areas = DEFAULT_AREAS;
  refresh();
}, () => { S.home.areas = DEFAULT_AREAS; });

onSnapshot(collection(db, "coupons"), (snap) => {
  S.coupons = snap.docs.map((d) => ({ code: d.id, ...d.data() }));
  refresh();
}, () => { S.coupons = []; });

onSnapshot(collection(db, "restaurants"), (snap) => {
  S.restaurants = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => Number(isOpenNow(b)) - Number(isOpenNow(a)) || a.name.localeCompare(b.name));
  S.loaded.r = true;
  refresh();
}, (ex) => toast("Restaurants load avvaledhu: " + (ex.code || ex.message), "bad"));

onSnapshot(collectionGroup(db, "menu"), (snap) => {
  S.items = snap.docs.map((d) => ({ id: d.id, rid: d.ref.parent.parent.id, ...d.data() }));
  S.loaded.m = true;
  refresh();
}, (ex) => toast("Menu load avvaledhu: " + (ex.code || ex.message), "bad"));

onAuthStateChanged(auth, async (user) => {
  // Main link nunchi staff login ayithe → vaalla panel ki
  if (user) {
    let go = null;
    try { go = sessionStorage.getItem("kngr_go"); sessionStorage.removeItem("kngr_go"); } catch (_) { /* ignore */ }
    if (go) { location.href = go; return; }
  }
  S.user = user;
  S.profile = null;
  if (unsubOrders) { unsubOrders(); unsubOrders = null; }
  S.orders = [];
  if (!user) { unsubMine.forEach((u) => u()); unsubMine = []; S.myReviews = {}; S.myComplaints = []; }
  if (user) {
    try {
      const p = await getDoc(doc(db, "users", user.uid));
      S.profile = p.exists() ? p.data() : null;
    } catch (_) { /* ignore */ }
    if (!S.profile || !S.profile.name) {
      // Kotha account: profile save avvadaniki konchem time padutundhi
      await new Promise((r) => setTimeout(r, 900));
      try { const p2 = await getDoc(doc(db, "users", user.uid)); if (p2.exists()) S.profile = p2.data(); } catch (_) { /* ignore */ }
      if (!S.profile?.name && user.displayName) S.profile = { ...(S.profile || {}), name: user.displayName };
    }
    if (pendingDetails) { S.profile = { ...(S.profile || {}), ...pendingDetails }; pendingDetails = null; }
    if (!prefApplied && S.profile && S.profile.foodPref === "veg") { S.vegOnly = true; prefApplied = true; }
    unsubMine.forEach((u) => u());
    unsubMine = [
      onSnapshot(query(collection(db, "reviews"), where("uid", "==", user.uid)), (snap) => {
        S.myReviews = {};
        snap.docs.forEach((d) => { S.myReviews[d.id] = d.data(); });
        refresh();
      }, () => {}),
      onSnapshot(query(collection(db, "complaints"), where("uid", "==", user.uid)), (snap) => {
        S.myComplaints = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (route().name === "order" && LIVE.o) { const box = document.getElementById("track"); if (box) paintTrack(box, LIVE.o); }
      }, () => {})
    ];
    unsubOrders = onSnapshot(query(collection(db, "orders"), where("uid", "==", user.uid)), (snap) => {
      S.orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
      refresh();
    }, (ex) => console.warn("orders:", ex.code));
    const r = route();
    authReady = true;
    if (r.name === "login") { location.hash = r.arg ? "#/" + decodeURIComponent(r.arg) : "#/"; return; }
  }
  authReady = true;
  render();
});

// ---------------------------------------------------------------------
// Router: #/  #/r/<id>  #/cart  #/orders  #/order/<id>  #/bill/<id>  #/profile  #/help  #/policy/<key>  #/login/<next>
// ---------------------------------------------------------------------
function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  return { name: parts[0] || "home", arg: parts.slice(1).join("/") };
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

let lastRoute = "";
let authReady = false;
// Customer mobile: password account lo login number, Google account lo profile lo ichina number
function custPhone() { return phoneOf(S.user) || ((S.profile || {}).phone || ""); }
let prefApplied = false;
function guestOK() { try { return sessionStorage.getItem("kngr_guest") === "1"; } catch (_) { return false; } }

function render() {
  const r = route();
  if (unsubTrack && r.name !== "order") { unsubTrack(); unsubTrack = null; }
  if (r.name !== "order") stopLive();
  lastRoute = r.name + "/" + r.arg;
  if (!authReady) { root.innerHTML = loadingHTML(); return; }
  if (r.name === "login") return renderLoginRoute(r.arg);
  if (S.user && !custPhone()) return renderPhoneSetup();
  if (!S.user && !guestOK()) return renderWelcomeLogin();
  shell();
  const screen = document.getElementById("screen");
  if (r.name === "r") renderRestaurant(screen, r.arg);
  else if (r.name === "cart") renderCart(screen);
  else if (r.name === "orders") renderOrders(screen);
  else if (r.name === "order") renderTrack(screen, r.arg);
  else if (r.name === "bill") renderBillPage(screen, r.arg);
  else if (r.name === "profile") renderProfile(screen);
  else if (r.name === "help") renderHelp(screen);
  else if (r.name === "policy") renderPolicy(screen, r.arg);
  else renderHome(screen);
  paintCartBar();
  paintNav(r.name);
}

// Data marinappudu: current screen ni malli chupistham (cart form lo type chesindhi poakunda)
function refresh() {
  const r = route();
  if (r.name === "login" || !authReady || (!S.user && !guestOK())) return;
  if (S.user && !custPhone()) return;   // phone setup form type chesthunnappudu disturb cheyakunda
  if (!document.getElementById("screen")) return render();
  if (r.name === "cart") {
    if (!document.getElementById("co-wrap")) return render();
    paintCartLines(); paintSlots(); paintAddrList(); paintCoupons(); paintBill(); paintPay(); paintCartBar(); return;
  }
  if (r.name === "order" || r.name === "policy") { paintCartBar(); return; }
  if (r.name === "profile") {
    // Type chesthunnappudu / details open unnappudu disturb cheyakunda
    const a = document.activeElement;
    const busy = (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || document.querySelector("#screen details[open]");
    if (busy) { paintCartBar(); return; }
  }
  if (r.name === "home") {
    // Search type chesthunnappudu input poakunda sections maatrame
    if (document.getElementById("home-sections")) { paintLiveOrder(); paintHomeSections(); paintCartBar(); return; }
  }
  render();
}

function shell() {
  if (document.getElementById("screen")) return;
  root.innerHTML = `
    <div id="screen" class="c-screen"></div>
    <a id="cart-bar" class="cart-bar" href="#/cart" hidden></a>
    <nav class="bottom-nav" aria-label="Main">
      <a href="#/" data-nav="home">${icon("home")}<span>Home</span></a>
      <a href="#/cart" data-nav="cart">${icon("bag")}<span>Cart</span><b id="nav-count" class="nav-count" hidden></b></a>
      <a href="#/orders" data-nav="orders">${icon("list")}<span>Orders</span></a>
      <a href="#/profile" data-nav="profile">${icon("user")}<span>Profile</span></a>
    </nav>`;
}

function paintNav(name) {
  document.querySelectorAll("[data-nav]").forEach((a) => {
    const on = a.dataset.nav === name || ((name === "order" || name === "bill") && a.dataset.nav === "orders") || (name === "r" && a.dataset.nav === "home") || ((name === "help" || name === "policy") && a.dataset.nav === "profile");
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}

function paintCartBar() {
  const n = cartCount();
  const nav = document.getElementById("nav-count");
  if (nav) { nav.hidden = !n; nav.textContent = n; }
  const bar = document.getElementById("cart-bar");
  if (!bar) return;
  const r = route().name;
  if (!n || r === "cart" || r === "order" || r === "bill") { bar.hidden = true; return; }
  const b = bill();
  const rest = S.restaurants.find((x) => x.id === cart.rid);
  bar.hidden = false;
  bar.innerHTML = `
    <span class="stack" style="gap:0"><small>${n} item${n > 1 ? "s" : ""} · ${esc(rest ? rest.name : "")}</small><strong>${rupees(b.itemTotal)}</strong></span>
    <span class="row" style="gap:6px;font-weight:700">View cart ${icon("arrow")}</span>`;
}

// ---------------------------------------------------------------------
// HOME (R2): area, search + filters, banners, categories, Today's Special,
// recently ordered, featured restaurants, recommended, all restaurants
// ---------------------------------------------------------------------
const AREA_KEY = "kngr_area";
function myArea() { try { return localStorage.getItem(AREA_KEY) || ""; } catch (_) { return ""; } }
function setArea(a) { try { localStorage.setItem(AREA_KEY, a); } catch (_) { /* ignore */ } }
function areaInfo() { return (S.home.areas || []).find((a) => a.name === myArea()) || null; }
function deliveryFee() { const a = areaInfo(); return a ? Number(a.charge || 0) : null; }
function etaText(r) {
  const prep = Number(r.prepMins || 20);
  const km = Number(areaInfo()?.km || 2);
  const lo = Math.round((prep + km * 3 + 5) / 5) * 5;
  return `${lo}–${lo + 10} min`;
}
const openRest = (rid) => { const r = S.restaurants.find((x) => x.id === rid); return r && canOrder(r); };

let bannerTimer = null;

function renderHome(el) {
  const s = S.settings;
  const area = myArea();
  el.innerHTML = `
  <header class="y-head">
    <div class="y-top">
      <div class="y-brand">
        <img src="logo.png" alt="KNGR Foods logo" width="46" height="46">
        <div>
          <div class="brand"><span>KNGR</span> <span class="brand-k">Foods</span></div>
          <button id="area-btn" class="area-btn" type="button">${icon("pin", 15)} ${area ? `Delivering to <b>${esc(area)}</b>` : "<b>Mee area select cheyandi</b>"} ${icon("down", 14)}</button>
        </div>
      </div>
      <a class="icon-btn" href="#/profile" aria-label="Profile">${icon("user")}</a>
    </div>
    <div class="search">
      ${icon("search")}
      <label class="sr-only" for="q">Search food or restaurant</label>
      <input id="q" type="search" placeholder="Biryani, meals, restaurant…" value="${esc(S.q)}" autocomplete="off">
      <button id="flt-btn" class="flt-btn ${S.showFilters ? "on" : ""}" type="button" aria-label="Filters" aria-expanded="${!!S.showFilters}">${icon("filter")}</button>
    </div>
    <div id="filters" class="chips flt-row" ${S.showFilters ? "" : "hidden"}></div>
  </header>

  ${s.acceptingOrders === false ? `<div class="notice rise">${esc(s.closedMessage)}</div>` : ""}
  <div id="live-order"></div>
  <div id="home-sections" class="stack" style="gap:20px"></div>`;

  const q = document.getElementById("q");
  q.addEventListener("input", () => { S.q = q.value; paintHomeSections(); });
  document.getElementById("area-btn").addEventListener("click", openAreaSheet);
  document.getElementById("flt-btn").addEventListener("click", (e) => {
    S.showFilters = !S.showFilters;
    document.getElementById("filters").hidden = !S.showFilters;
    e.currentTarget.classList.toggle("on", S.showFilters);
    e.currentTarget.setAttribute("aria-expanded", S.showFilters);
  });
  paintFilters();
  paintLiveOrder();
  paintHomeSections();
  if (!area && (S.home.areas || []).length && !S.areaAsked) { S.areaAsked = true; setTimeout(openAreaSheet, 600); }
}

function paintFilters() {
  const el = document.getElementById("filters");
  if (!el) return;
  const f = [
    ["veg", "🟢 Veg only", S.vegOnly],
    ["open", "Open now", S.fOpen],
    ["price", "Price: low → high", S.fPrice]
  ];
  el.innerHTML = f.map(([k, label, on]) => `<button type="button" class="chip ${on ? "on" : ""}" data-f="${k}" aria-pressed="${!!on}">${label}</button>`).join("");
  el.onclick = (e) => {
    const b = e.target.closest("[data-f]");
    if (!b) return;
    if (b.dataset.f === "veg") S.vegOnly = !S.vegOnly;
    if (b.dataset.f === "open") S.fOpen = !S.fOpen;
    if (b.dataset.f === "price") S.fPrice = !S.fPrice;
    paintFilters();
    paintHomeSections();
  };
}

function searching() { return !!S.q.trim() || S.cat !== "All" || S.fOpen || S.fPrice; }

function paintHomeSections() {
  const el = document.getElementById("home-sections");
  if (!el) return;
  clearInterval(bannerTimer);
  const items = visibleItems().filter((i) => i.available !== false);
  if (searching()) {
    el.innerHTML = `
      <section aria-label="Categories"><div id="cats" class="chips"></div></section>
      ${S.q.trim() ? itemResultsHTML(items) : ""}
      <section aria-label="Restaurants">
        <h2 class="c-h">${S.q.trim() ? "Restaurants" : S.cat !== "All" ? esc(S.cat) + " restaurants" : "Restaurants"}</h2>
        <div id="rest-list" class="stack" style="gap:12px"></div>
      </section>`;
    paintCats();
    paintRestList();
    return;
  }
  const specials = items.filter((i) => i.special).sort((a, b) => Number(openRest(b.rid)) - Number(openRest(a.rid)));
  const best = items.filter((i) => i.bestseller).sort((a, b) => Number(openRest(b.rid)) - Number(openRest(a.rid)));
  const featured = S.restaurants.filter((r) => r.featured);
  const recent = recentItems();
  el.innerHTML = `
    ${birthdayHTML()}
    ${bannersHTML()}
    <section class="rise d1" aria-label="Categories">
      <h2 class="c-h">What are you craving?</h2>
      <div id="cats" class="chips"></div>
    </section>
    ${specials.length ? hScroll("🔥 Today's Special", specials.slice(0, 12).map(foodCard).join(""), "d2") : ""}
    ${favRestsHome().length ? hScroll("❤️ Mee favourites", favRestsHome().map(featuredCard).join(""), "d2") : ""}
    ${recent.length ? hScroll("🔁 Recently ordered", recent.map(foodCard).join(""), "d2") : ""}
    ${featured.length ? hScroll("⭐ Featured restaurants", featured.map(featuredCard).join(""), "d3") : ""}
    ${best.length ? hScroll("👍 Recommended for you", best.slice(0, 12).map(foodCard).join(""), "d3") : ""}
    <section class="rise d4" aria-label="Restaurants">
      <h2 class="c-h">All restaurants</h2>
      <div id="rest-list" class="stack" style="gap:12px"></div>
    </section>`;
  paintCats();
  paintRestList();
  startBanners();
}

function favRestsHome() { return favList("favRests").map((id) => S.restaurants.find((r) => r.id === id)).filter(Boolean); }

function hScroll(title, inner, d) {
  return `<section class="rise ${d}"><h2 class="c-h">${title}</h2><div class="hscroll">${inner}</div></section>`;
}

function defaultBanners() {
  const s = S.settings;
  const b = [{ title: "Kashinagar lo mee favourite food", subtitle: "Local restaurants nunchi mee intiki", tag: "KNGR FOODS", bg: "yellow" }];
  if (s.freeDeliveryAbove > 0) b.push({ title: `Free delivery above ${rupees(s.freeDeliveryAbove)}`, subtitle: "Family orders ki best offer", tag: "OFFER", bg: "orange" });
  return b;
}

function bannersHTML() {
  const list = (S.home.banners || []).filter((b) => b.active !== false);
  const bs = list.length ? list : defaultBanners();
  return `
  <section class="rise" aria-label="Offers">
    <div id="bn" class="banners">
      ${bs.map((b) => `
        <a class="bn bn-${esc(b.bg || "yellow")}" href="${b.rid ? "#/r/" + esc(b.rid) : "#/"}">
          <div class="bn-body">
            ${b.tag ? `<div class="bn-k">${esc(b.tag)}</div>` : ""}
            <div class="bn-t">${esc(b.title || "")}</div>
            ${b.subtitle ? `<div class="bn-s">${esc(b.subtitle)}</div>` : ""}
            ${b.rid ? `<span class="bn-cta">Order now ${icon("arrow", 14)}</span>` : ""}
          </div>
          ${b.imageUrl ? `<img class="bn-img" src="${esc(b.imageUrl)}" alt="" loading="lazy">` : `<img class="bn-logo" src="logo.png" alt="" loading="lazy">`}
        </a>`).join("")}
    </div>
    ${bs.length > 1 ? `<div class="dots" aria-hidden="true">${bs.map((_, i) => `<span class="${i ? "" : "on"}"></span>`).join("")}</div>` : ""}
  </section>`;
}

function startBanners() {
  const bn = document.getElementById("bn");
  if (!bn || bn.children.length < 2) return;
  const dots = bn.parentElement.querySelectorAll(".dots span");
  const sync = () => {
    const i = Math.round(bn.scrollLeft / bn.clientWidth);
    dots.forEach((d, n) => d.classList.toggle("on", n === i));
  };
  bn.addEventListener("scroll", () => requestAnimationFrame(sync), { passive: true });
  bannerTimer = setInterval(() => {
    if (!document.body.contains(bn)) { clearInterval(bannerTimer); return; }
    const i = Math.round(bn.scrollLeft / bn.clientWidth);
    const next = (i + 1) % bn.children.length;
    bn.scrollTo({ left: next * bn.clientWidth, behavior: "smooth" });
  }, 4500);
}

function thumb(name, url, cls) {
  return url
    ? `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy">`
    : `<div class="${cls} tile" style="background:${tint(name)}"><span>${esc(initials(name))}</span></div>`;
}

function foodCard(it) {
  const r = S.restaurants.find((x) => x.id === it.rid);
  const open = r && canOrder(r);
  return `
  <a class="f-card ${open ? "" : "closed"}" href="#/r/${esc(it.rid)}">
    ${thumb(it.name, it.imageUrl, "f-img")}
    <div class="f-body">
      <div class="row" style="gap:6px;align-items:flex-start"><span class="veg-mark ${it.veg ? "" : "nonveg"}" style="margin-top:3px"></span><strong class="f-name">${esc(it.name)}</strong></div>
      <div class="f-sub">${esc(r ? r.name : "")}${open ? "" : " · Orders closed"}</div>
      <div class="row" style="justify-content:space-between"><span class="price">${rupees(it.price)}</span>${it.bestseller ? '<span class="tag-best">★ Bestseller</span>' : ""}</div>
    </div>
  </a>`;
}

function featuredCard(r) {
  const open = isOpenNow(r);
  const fee = deliveryFee();
  return `
  <a class="rf-card ${canOrder(r) ? "" : "closed"}" href="#/r/${esc(r.id)}">
    <div class="rf-cover" style="background:${tint(r.name)}">
      ${r.coverUrl ? `<img src="${esc(r.coverUrl)}" alt="" loading="lazy">` : `<span>${esc(initials(r.name))}</span>`}
      <em class="r-badge ${open ? "" : "off"}">${open ? "● Open" : closedText(r)}</em>
    </div>
    <div class="rf-body">
      <div class="r-name">${esc(r.name)}</div>
      <div class="r-sub">${esc(r.tagline || "")}</div>
      <div class="r-meta">${ratingHTML(r)} · ${icon("clock", 13)} ${etaText(r)}${fee != null ? ` · ${fee ? rupees(fee) + " delivery" : "Free delivery"}` : ""}</div>
    </div>
  </a>`;
}

function ratingHTML(r) {
  const n = Number(r.ratingCount || 0);
  if (!n) return `<span class="rating new">NEW</span>`;
  return `<span class="rating" title="${n} ratings">★ ${(Number(r.ratingSum || 0) / n).toFixed(1)}<small> (${n})</small></span>`;
}

function recentItems() {
  const seen = new Set();
  const out = [];
  S.orders.filter((o) => o.status === "delivered").forEach((o) => (o.items || []).forEach((oi) => {
    const it = S.items.find((x) => x.id === oi.id && x.rid === o.restaurantId && x.available !== false);
    if (it && !seen.has(it.rid + it.id)) { seen.add(it.rid + it.id); out.push(it); }
  }));
  return out.slice(0, 8);
}

function itemResultsHTML(items) {
  const q = S.q.trim().toLowerCase();
  let hits = items.filter((i) => i.name.toLowerCase().includes(q) || (i.category || "").toLowerCase().includes(q));
  if (S.cat !== "All") hits = hits.filter((i) => (i.category || "Others") === S.cat);
  if (S.fOpen) hits = hits.filter((i) => openRest(i.rid));
  if (S.fPrice) hits.sort((a, b) => a.price - b.price);
  if (!hits.length) return "";
  return hScroll(`Dishes (${hits.length})`, hits.slice(0, 20).map(foodCard).join(""), "");
}

function visibleItems() {
  return S.items.filter((it) => !S.vegOnly || it.veg);
}

function paintCats() {
  const el = document.getElementById("cats");
  if (!el) return;
  const have = new Set(visibleItems().map((i) => i.category || "Others"));
  const ordered = (S.home.categories || []).filter((c) => have.has(c));
  const rest = [...have].filter((c) => !ordered.includes(c)).sort();
  const cats = ["All", ...ordered, ...rest];
  if (!cats.includes(S.cat)) S.cat = "All";
  el.innerHTML = cats.map((c) => `<button type="button" class="chip ${c === S.cat ? "on" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("");
  el.onclick = (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    S.cat = b.dataset.cat;
    paintHomeSections();
  };
}

function paintRestList() {
  const el = document.getElementById("rest-list");
  if (!el) return;
  if (!S.loaded.r) {
    el.innerHTML = `<div class="skeleton" style="height:120px"></div><div class="skeleton" style="height:120px"></div>`;
    return;
  }
  const q = S.q.trim().toLowerCase();
  const items = visibleItems();
  let list = S.restaurants.filter((r) => {
    const its = items.filter((i) => i.rid === r.id);
    if (S.cat !== "All" && !its.some((i) => (i.category || "Others") === S.cat)) return false;
    if (S.vegOnly && !its.length) return false;
    if (S.fOpen && !isOpenNow(r)) return false;
    if (!q) return true;
    return r.name.toLowerCase().includes(q) || (r.tagline || "").toLowerCase().includes(q) || its.some((i) => i.name.toLowerCase().includes(q) || (i.category || "").toLowerCase().includes(q));
  });
  const minPrice = (r) => { const its = items.filter((i) => i.rid === r.id); return its.length ? Math.min(...its.map((i) => i.price)) : 9e9; };
  if (S.fPrice) list = [...list].sort((a, b) => minPrice(a) - minPrice(b));
  else list = [...list].sort((a, b) => Number(canOrder(b)) - Number(canOrder(a)) || Number(!!b.popular) - Number(!!a.popular) || a.name.localeCompare(b.name));
  if (!list.length) {
    el.innerHTML = `<div class="soon">${S.restaurants.length ? "Ee search ki restaurants dorakaledhu." : "Restaurants inka add avvaledhu. Twaralo vasthayi!"}</div>`;
    return;
  }
  const fee = deliveryFee();
  const minOrder = Number(S.settings.minOrder || 0);
  el.innerHTML = list.map((r, n) => {
    const open = isOpenNow(r);
    const its = items.filter((i) => i.rid === r.id);
    const cats = [...new Set(its.map((i) => i.category || "Others"))].slice(0, 3).join(" · ");
    const hit = q ? its.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 2).map((i) => i.name).join(", ") : "";
    return `
    <a class="r-card ${canOrder(r) ? "" : "closed"}" href="#/r/${esc(r.id)}" style="animation-delay:${Math.min(n, 8) * 0.04}s">
      <div class="r-tile" style="background:${tint(r.name)}">
        ${r.logoUrl ? `<img src="${esc(r.logoUrl)}" alt="" loading="lazy">` : `<span>${esc(initials(r.name))}</span>`}
        <em class="r-badge ${open ? "" : "off"}">${open ? "● Open" : closedText(r)}</em>
      </div>
      <div class="r-body">
        <div class="row" style="gap:6px;flex-wrap:wrap"><span class="r-name">${esc(r.name)}</span>${r.popular ? '<span class="tag-pop">Popular</span>' : ""}</div>
        <div class="r-sub">${esc(r.tagline || cats || "Menu twaralo")}</div>
        ${hit ? `<div class="r-hit">${icon("search", 14)} ${esc(hit)}</div>` : ""}
        <div class="r-meta">${ratingHTML(r)} · ${icon("clock", 13)} ${etaText(r)}</div>
        <div class="r-sub">${fee != null ? (fee ? rupees(fee) + " delivery" : "Free delivery") : "Delivery: area select cheyandi"}${minOrder ? ` · Min ${rupees(minOrder)}` : ""}</div>
      </div>
      <span class="r-go" aria-hidden="true">${icon("arrow")}</span>
    </a>`;
  }).join("");
}

// ---------- Area select (bottom sheet) ----------
function openAreaSheet() {
  const areas = S.home.areas || [];
  const cur = myArea();
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-t">
      <div class="sheet-grip" aria-hidden="true"></div>
      <h2 id="sheet-t" class="h2" style="margin:4px 0">Delivery area select cheyandi</h2>
      <p class="muted">Kashinagar nunchi ~6 km varaku deliver chestham.</p>
      <div class="area-list">
        ${areas.length ? areas.map((a) => `
          <button type="button" class="area-row ${a.name === cur ? "on" : ""}" data-area="${esc(a.name)}">
            <span>${icon("pin", 16)} <b>${esc(a.name)}</b> <small>${a.km ? esc(a.km) + " km" : ""}</small></span>
            <span class="price">${Number(a.charge) ? rupees(a.charge) : "Free"}</span>
          </button>`).join("") : `<div class="soon">Areas inka add avvaledhu.</div>`}
      </div>
      <button type="button" class="btn btn-ghost btn-block" data-close>Close</button>
    </div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add("show"));
  const close = () => { wrap.classList.remove("show"); setTimeout(() => wrap.remove(), 250); };
  window.addEventListener("hashchange", close, { once: true });
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap || e.target.closest("[data-close]")) return close();
    const b = e.target.closest("[data-area]");
    if (b) { setArea(b.dataset.area); close(); toast(`Area: ${b.dataset.area}`); render(); }
  });
}

function closedText(r) {
  if (r.isOpen === false) return "Closed today";
  return r.openTime ? `Opens ${to12h(r.openTime)}` : "Closed";
}

const ACTIVE = ["placed", "accepted", "cooking", "ready", "picked_up"];
function paintLiveOrder() {
  const el = document.getElementById("live-order");
  if (!el) return;
  const o = S.orders.find((x) => ACTIVE.includes(x.status));
  if (!o) { el.innerHTML = ""; return; }
  const st = STATUS[o.status];
  el.innerHTML = `
  <a class="live-card rise" href="#/order/${esc(o.id)}">
    <div class="row" style="justify-content:space-between">
      <span class="live-k"><span class="live-dot"></span> LIVE ORDER</span>
      <span class="muted" style="margin:0;color:#D6D3D1">#${esc(o.orderNo || "")}</span>
    </div>
    <div class="live-t">${esc(st.title)}</div>
    <div class="muted" style="margin:0;color:#D6D3D1">${esc(o.restaurantName)} · ${o.items.reduce((a, i) => a + i.qty, 0)} items · ${rupees(o.total)}</div>
    ${progressHTML(o.status, true)}
  </a>`;
}

// ---------------------------------------------------------------------
// RESTAURANT MENU (R2: cover, logo, rating, ETA, bestsellers, tags, images)
// ---------------------------------------------------------------------
function renderRestaurant(el, rid) {
  const r = S.restaurants.find((x) => x.id === rid);
  if (!r) {
    el.innerHTML = S.loaded.r ? `<div class="c-pad"><a class="btn btn-ghost btn-sm" href="#/">← Home</a><div class="soon" style="margin-top:14px">Ee restaurant dorakaledhu.</div></div>` : loadingHTML();
    return;
  }
  const open = isOpenNow(r);
  const can = canOrder(r);
  const next = S.settings.slotsEnabled ? slotsFor(r)[0] : null;
  const fee = deliveryFee();
  const its = S.items.filter((i) => i.rid === rid && (!S.vegOnly || i.veg)).sort((a, b) => a.name.localeCompare(b.name));
  const best = its.filter((i) => i.bestseller || i.special);
  const groups = {};
  its.forEach((i) => { (groups[i.category || "Others"] ||= []).push(i); });
  const order = (S.home.categories || []);
  const catKeys = Object.keys(groups).sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });

  el.innerHTML = `
  <div class="r-cover rise" style="background:${tint(r.name)}">
    ${r.coverUrl ? `<img src="${esc(r.coverUrl)}" alt="" loading="lazy">` : ""}
    <a class="icon-btn" href="#/" aria-label="Back">${icon("back")}</a>
    <span class="r-fav">${heartHTML("favRests", r.id, r.name)}</span>
  </div>
  <section class="r-info card rise d1">
    <div class="r-logo" style="background:${tint(r.name)}">${r.logoUrl ? `<img src="${esc(r.logoUrl)}" alt="">` : `<span>${esc(initials(r.name))}</span>`}</div>
    <h1 class="h1" style="margin:0">${esc(r.name)}</h1>
    ${r.tagline ? `<p class="muted" style="margin:2px 0 0">${esc(r.tagline)}</p>` : ""}
    <div class="r-stats">
      <div>${ratingHTML(r)}<small>Rating</small></div>
      <div><b>${etaText(r)}</b><small>Delivery time</small></div>
      <div><b>${fee != null ? (fee ? rupees(fee) : "Free") : "—"}</b><small>Delivery</small></div>
      <div><b>${S.settings.minOrder ? rupees(S.settings.minOrder) : "—"}</b><small>Min order</small></div>
    </div>
    <div class="row gap" style="margin-top:10px">
      <span class="badge ${open ? "badge-delivery" : "badge-off"}">${open ? "● Open now" : closedText(r)}</span>
      <span class="muted" style="margin:0;font-size:13px">${esc(to12h(r.openTime))} – ${esc(to12h(r.closeTime))}${r.area ? " · " + esc(r.area) : ""}</span>
    </div>
  </section>
  <div class="c-pad stack">
    ${can ? (next ? `<div class="slot-info">🕒 Next delivery: <b>${esc(slotText(next))}</b></div>` : "")
      : `<div class="notice">${r.isOpen === false ? "Ee restaurant ivvala closed. Menu chudochu." : S.settings.slotsEnabled ? "Ippudu orders teesukovatledhu. " + esc(slotHint()) : "Ee restaurant ippudu closed. Menu chudochu, kani order " + to12h(r.openTime) + " tarvatha maatrame."}</div>`}
    <div class="row gap">
      <button id="veg-only-r" type="button" class="chip ${S.vegOnly ? "on" : ""}" aria-pressed="${S.vegOnly}">🟢 Veg only</button>
    </div>
    <div id="menu-list">
      ${!S.loaded.m ? '<div class="skeleton" style="height:80px"></div>' :
        !its.length ? '<div class="soon">Menu inka add avvaledhu.</div>' : `
        ${best.length ? `<h2 class="cat-title">★ Bestsellers &amp; Specials</h2>${best.map((it) => itemRow(it, can)).join("")}` : ""}
        ${catKeys.map((cat) => `<h2 class="cat-title">${esc(cat)}</h2>${groups[cat].map((it) => itemRow(it, can)).join("")}`).join("")}`}
    </div>
    <div id="rv-list"></div>
  </div>`;

  document.getElementById("veg-only-r").addEventListener("click", () => { S.vegOnly = !S.vegOnly; render(); });
  loadReviews(rid);
  document.getElementById("menu-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-add],[data-inc],[data-dec]");
    if (!b) return;
    const id = b.dataset.add || b.dataset.inc || b.dataset.dec;
    const it = S.items.find((x) => x.id === id && x.rid === rid);
    if (!it) return;
    const cur = cart.rid === rid ? (cart.items[id] || 0) : 0;
    setQty(it, b.dataset.dec ? cur - 1 : cur + 1);
    // Same item rendu sections lo unte (Bestsellers + category) rendu update
    document.querySelectorAll(`.m-row[data-item="${CSS.escape(id)}"]`).forEach((row) => { row.outerHTML = itemRow(it, can); });
  });
}

function itemRow(it, open) {
  const qty = cart.rid === it.rid ? (cart.items[it.id] || 0) : 0;
  const out = it.available === false;
  let ctl;
  if (out) ctl = `<span class="badge badge-off">Sold out</span>`;
  else if (!open) ctl = `<span class="badge">Closed</span>`;
  else if (!qty) ctl = `<button class="add-btn" type="button" data-add="${esc(it.id)}" aria-label="Add ${esc(it.name)}">ADD</button>`;
  else ctl = `
    <div class="stepper" role="group" aria-label="${esc(it.name)} quantity">
      <button type="button" data-dec="${esc(it.id)}" aria-label="Remove one">−</button>
      <span aria-live="polite">${qty}</span>
      <button type="button" data-inc="${esc(it.id)}" aria-label="Add one">+</button>
    </div>`;
  return `
  <div class="m-row ${out ? "dim" : ""}" data-item="${esc(it.id)}">
    <div class="meta" style="flex:1;min-width:0">
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <span class="veg-mark ${it.veg ? "" : "nonveg"}" aria-label="${it.veg ? "Veg" : "Non-veg"}"></span>
        ${it.bestseller ? '<span class="tag-best">★ Bestseller</span>' : ""}
        ${it.special ? '<span class="tag-special">Today\'s Special</span>' : ""}
      </div>
      <div class="row" style="gap:6px;align-items:center;flex-wrap:nowrap"><strong style="font-size:16px">${esc(it.name)}</strong>${heartHTML("favItems", it.id, it.name)}</div>
      <span class="price">${rupees(it.price)}</span>
      ${it.description ? `<span class="muted" style="margin:0;font-size:13px">${esc(it.description)}</span>` : ""}
    </div>
    <div class="m-side">
      ${it.imageUrl ? `<img class="m-img" src="${esc(it.imageUrl)}" alt="" loading="lazy">` : ""}
      ${ctl}
    </div>
  </div>`;
}

// ---------------------------------------------------------------------
// CART + CHECKOUT (R3: time slots, saved addresses, area charge, coupons, COD rules)
// ---------------------------------------------------------------------
const CO = { slotId: "", addrId: "", adding: false, coupon: "", na: { label: "Home", area: "", address: "", landmark: "", lat: null, lng: null, acc: 0 }, save: true };

// ----- Time slots -----
function slotsFor(r, now = new Date()) {
  const s = S.settings;
  if (!s.slotsEnabled || !r) return [];
  const cur = now.getHours() * 60 + now.getMinutes();
  const today = dateKey(now);
  const t = new Date(now);
  t.setDate(t.getDate() + 1);
  const tomorrow = dateKey(t);
  const ok = (k) => s.slots[k] && s.slots[k].on && (k === "lunch" ? r.slotLunch !== false : r.slotDinner !== false);
  const mk = (k, date) => {
    const b = s.slots[k];
    const last = (k === "lunch" ? r.lunchLast : r.dinnerLast) || b.orderTo;
    return { id: `${date}_${k}`, key: k, label: b.label, date, orderFrom: b.orderFrom, orderTo: last, delFrom: b.delFrom, delTo: b.delTo, max: Number(b.max || 0) };
  };
  const out = [];
  SLOT_KEYS.forEach((k) => {
    if (!ok(k)) return;
    const sl = mk(k, today);
    if (cur < minutesOf(sl.orderTo) && (cur >= minutesOf(sl.orderFrom) || s.advanceOrders)) out.push(sl);
  });
  if (s.advanceOrders) SLOT_KEYS.forEach((k) => { if (ok(k)) out.push(mk(k, tomorrow)); });
  return out;
}
// Ee restaurant nunchi ippudu order cheyocha?
function canOrder(r) {
  if (!r || r.isOpen === false) return false;
  return S.settings.slotsEnabled ? slotsFor(r).length > 0 : isOpenNow(r);
}
const slotFull = (sl) => sl.max > 0 && (S.slotCounts[sl.id] || 0) >= sl.max;
function curSlot() {
  const r = S.restaurants.find((x) => x.id === cart.rid);
  return slotsFor(r).find((x) => x.id === CO.slotId) || null;
}
async function loadSlotCounts(list, force) {
  const need = list.filter((sl) => sl.max > 0 && (force || !(sl.id in S.slotCounts)));
  if (!need.length) return;
  await Promise.all(need.map(async (sl) => {
    try { const d = await getDoc(doc(db, "slotCounts", sl.id)); S.slotCounts[sl.id] = d.exists() ? Number(d.data().count || 0) : 0; }
    catch (_) { S.slotCounts[sl.id] = 0; }
  }));
  paintSlots();
}

// ----- Saved addresses -----
function addresses() {
  const p = S.profile || {};
  if (Array.isArray(p.addresses) && p.addresses.length) return p.addresses;
  if (p.address) return [{ id: "a1", label: "Home", area: p.area || myArea() || "", address: p.address, landmark: p.landmark || "" }];
  return [];
}
function selAddr() {
  const list = addresses();
  if (CO.adding || !list.length) return null;
  return list.find((a) => a.id === CO.addrId) || list.find((a) => a.id === (S.profile || {}).defaultAddr) || list[0];
}
const findArea = (name) => (S.home.areas || []).find((a) => a.name === name) || null;
function checkoutArea() {
  if (CO.adding || !addresses().length) return findArea(CO.na.area);
  const a = selAddr();
  return a ? findArea(a.area || myArea()) : null;
}

// ----- Coupons -----
function liveOrders() { return S.orders.filter((o) => !["cancelled", "rejected"].includes(o.status)); }
function couponError(c, itemTotal) {
  if (!c) return "Ee coupon code ledhu.";
  if (c.active === false) return "Ee coupon ippudu OFF lo undhi.";
  if (c.uid && (!S.user || c.uid !== S.user.uid)) return "Ee coupon vere customer di.";
  if (c.expires && c.expires < dateKey()) return "Ee coupon expire ayyindhi.";
  if (c.rid && c.rid !== cart.rid) {
    const r = S.restaurants.find((x) => x.id === c.rid);
    return `Ee coupon ${r ? r.name : "okka restaurant"} ki maatrame.`;
  }
  if (c.minOrder && itemTotal < c.minOrder) return `Ee coupon ki item total ${rupees(c.minOrder)} undali (inka ${rupees(c.minOrder - itemTotal)}).`;
  if (c.firstOnly && liveOrders().length) return "Ee coupon first order ki maatrame.";
  if (c.perUser > 0 && liveOrders().filter((o) => o.couponCode === c.code).length >= c.perUser) return "Meeru ee coupon already vaadesaru.";
  return "";
}
function couponDiscount(c, itemTotal) {
  if (c.type === "percent") {
    let d = Math.round((itemTotal * Number(c.value || 0)) / 100);
    if (c.maxDiscount) d = Math.min(d, Number(c.maxDiscount));
    return Math.min(d, itemTotal);
  }
  if (c.type === "flat") return Math.min(Number(c.value || 0), itemTotal);
  return 0;
}
function couponText(c) {
  if (c.type === "percent") return `${Number(c.value)}% OFF${c.maxDiscount ? ` up to ${rupees(c.maxDiscount)}` : ""}`;
  if (c.type === "flat") return `${rupees(c.value)} OFF`;
  return "FREE delivery";
}

function bill() {
  const lines = cartLines();
  const itemTotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
  const s = S.settings;
  const area = checkoutArea() || areaInfo();
  const baseDel = area ? Number(area.charge || 0) : Number(s.deliveryCharge || 0);
  const cpn = lines.length && CO.coupon ? S.coupons.find((c) => c.code === CO.coupon) : null;
  const coupon = cpn && !couponError(cpn, itemTotal) ? cpn : null;
  const freeDel = (s.freeDeliveryAbove > 0 && itemTotal >= s.freeDeliveryAbove) || (coupon && coupon.type === "freedel");
  const deliveryCharge = lines.length ? (freeDel ? 0 : baseDel) : 0;
  const packingCharge = lines.length ? Math.round(Number(s.packingCharge || 0)) : 0;
  const tax = lines.length ? Math.round((itemTotal * Number(s.taxPercent || 0)) / 100) : 0;
  const discount = coupon ? couponDiscount(coupon, itemTotal) : 0;
  return { lines, itemTotal, area, baseDel, deliveryCharge, freeDel: !!freeDel, packingCharge, tax, discount, coupon,
    total: itemTotal + deliveryCharge + packingCharge + tax - discount };
}

function renderCart(el) {
  const p = S.profile || {};
  if (!CO.na.area) CO.na.area = myArea();
  const areas = S.home.areas || [];
  el.innerHTML = `
  <header class="c-head rise">
    <div class="row" style="gap:10px"><a class="icon-btn" href="#/" aria-label="Back">${icon("back")}</a><h1 class="h2" style="margin:0">Your cart</h1></div>
  </header>
  <div class="c-pad stack">
    <section id="cart-lines" class="card stack rise"></section>
    <div id="co-wrap" class="stack">
      <section id="co-slot" class="card stack rise d1" aria-labelledby="slot-h">
        <h2 id="slot-h" class="h3">🕒 Delivery time</h2>
        <div id="slot-list" class="slot-grid"></div>
        <p id="slot-plan" class="slot-plan" aria-live="polite"></p>
      </section>

      <section class="card stack rise d1" aria-labelledby="addr-h">
        <h2 id="addr-h" class="h3">📍 Delivery address</h2>
        <label class="label" for="co-name">Mee peru</label>
        <input id="co-name" class="input" maxlength="40" autocomplete="name" value="${esc(p.name || "")}">
        <div id="addr-list" class="stack" style="gap:8px"></div>
        <div id="addr-new" class="stack addr-new">
          <span class="label">Address type</span>
          <div class="chips" id="na-lbl">${["Home", "Work", "Other"].map((l) => `<button type="button" class="chip ${CO.na.label === l ? "on" : ""}" data-lbl="${l}">${l === "Home" ? "🏠" : l === "Work" ? "💼" : "📌"} ${l}</button>`).join("")}</div>
          <label class="label" for="na-area">Area</label>
          <select id="na-area" class="input">
            <option value="">— Area select cheyandi —</option>
            ${areas.map((a) => `<option value="${esc(a.name)}" ${a.name === CO.na.area ? "selected" : ""}>${esc(a.name)}${a.km ? ` (${esc(a.km)} km)` : ""} · ${Number(a.charge) ? rupees(a.charge) : "Free"}</option>`).join("")}
          </select>
          <label class="label" for="na-addr">House / street</label>
          <textarea id="na-addr" class="input" rows="2" maxlength="160" autocomplete="street-address" style="padding-top:12px;min-height:72px">${esc(CO.na.address)}</textarea>
          <label class="label" for="na-land">Landmark</label>
          <input id="na-land" class="input" maxlength="60" placeholder="e.g. Temple daggara" value="${esc(CO.na.landmark)}">
          <button id="na-gps" class="btn btn-ghost btn-block" type="button">${icon("pin", 16)} Current location add cheyi (GPS)</button>
          <p id="na-gps-msg" class="muted" style="margin:0;font-size:13px"></p>
          <label class="check"><input id="na-save" type="checkbox" ${CO.save ? "checked" : ""}> Ee address save cheyi</label>
          <button id="na-back" class="btn btn-ghost btn-sm" type="button" hidden>← Saved address vaadu</button>
        </div>
      </section>

      <section id="co-coupon" class="card stack rise d2" aria-labelledby="cp-h">
        <h2 id="cp-h" class="h3">🏷 Offers &amp; coupons</h2>
        <div class="row" style="gap:8px">
          <label class="sr-only" for="cp-in">Coupon code</label>
          <input id="cp-in" class="input" maxlength="15" placeholder="Coupon code" style="text-transform:uppercase;flex:1" autocapitalize="characters">
          <button id="cp-apply" class="btn btn-primary" type="button">Apply</button>
        </div>
        <div id="cp-msg"></div>
        <div id="offer-list" class="stack" style="gap:8px"></div>
      </section>

      <section id="cart-bill" class="card rise d2"></section>

      <form id="co-form" class="card stack rise d3" novalidate>
        <label class="label" for="co-note">Restaurant ki note (optional)</label>
        <input id="co-note" class="input" maxlength="100" placeholder="e.g. Less spicy">
        <span class="label">Payment</span>
        <div id="pay-box" class="stack" style="gap:8px"></div>
        <button id="co-place" class="btn btn-primary btn-block btn-lg" type="submit">Place order</button>
        <p id="co-err" class="err" role="alert"></p>
        <p class="muted" style="margin:0;font-size:12px">Restaurant accept cheyakamundhu maatrame customer cancel cheyochu. Accept ayyaka cancel kosam support ki call cheyandi.</p>
      </form>
    </div>
  </div>`;
  paintCartLines();
  paintSlots();
  paintAddrList();
  paintCoupons();
  paintBill();
  paintPay();
  bindCheckout();
}

function paintCartLines() {
  const el = document.getElementById("cart-lines");
  if (!el) return;
  const lines = cartLines();
  const wrap = document.getElementById("co-wrap");
  if (!lines.length) {
    el.innerHTML = `<div class="soon" style="border:0">Cart khaali ga undhi.<br><a class="btn btn-primary" href="#/" style="margin-top:12px">Restaurants chudandi</a></div>`;
    if (wrap) wrap.hidden = true;
    return;
  }
  if (wrap) wrap.hidden = false;
  const r = S.restaurants.find((x) => x.id === cart.rid);
  el.innerHTML = `
    <div class="row" style="justify-content:space-between">
      <div><div class="h3" style="margin:0">${esc(r ? r.name : "")}</div>
      <div class="muted" style="margin:0;font-size:13px">${r && canOrder(r) ? (S.settings.slotsEnabled ? "Orders open" : "Open now") : "Ippudu orders levu"}</div></div>
      <a class="btn btn-ghost btn-sm" href="#/r/${esc(cart.rid)}">+ Add more</a>
    </div>
    ${lines.map((l) => `
      <div class="m-row" style="box-shadow:none;padding:8px 0;border-top:1px solid var(--line);border-radius:0">
        <div class="row" style="gap:10px;align-items:flex-start;min-width:0">
          <span class="veg-mark ${l.veg ? "" : "nonveg"}" style="margin-top:4px"></span>
          <div class="meta"><strong>${esc(l.name)}</strong><span class="muted" style="margin:0">${rupees(l.price)} × ${l.qty} = <b style="color:var(--ink)">${rupees(l.price * l.qty)}</b></span>
          ${l.available === false ? '<span class="badge badge-off">Out of stock — teeseyandi</span>' : ""}</div>
        </div>
        <div class="stepper" role="group" aria-label="${esc(l.name)} quantity">
          <button type="button" data-dec="${esc(l.id)}" aria-label="Remove one">−</button><span>${l.qty}</span><button type="button" data-inc="${esc(l.id)}" aria-label="Add one">+</button>
        </div>
      </div>`).join("")}`;
  el.onclick = (e) => {
    const b = e.target.closest("[data-inc],[data-dec]");
    if (!b) return;
    const id = b.dataset.inc || b.dataset.dec;
    const it = S.items.find((x) => x.id === id && x.rid === cart.rid);
    if (!it) return;
    setQty(it, (cart.items[id] || 0) + (b.dataset.inc ? 1 : -1));
    paintCartLines();
    paintCoupons();
    paintBill();
    paintPay();
  };
}

function paintSlots() {
  const box = document.getElementById("co-slot");
  const el = document.getElementById("slot-list");
  if (!box || !el) return;
  if (!S.settings.slotsEnabled) { box.hidden = true; return; }
  box.hidden = false;
  const r = S.restaurants.find((x) => x.id === cart.rid);
  const list = slotsFor(r);
  if (!list.length) {
    el.innerHTML = `<div class="notice" style="grid-column:1/-1">Ee restaurant ki ippudu delivery slots levu. ${esc(slotHint())}</div>`;
    CO.slotId = "";
    return;
  }
  if (!list.some((x) => x.id === CO.slotId && !slotFull(x))) CO.slotId = (list.find((x) => !slotFull(x)) || {}).id || "";
  el.innerHTML = list.map((sl) => {
    const full = slotFull(sl);
    return `
    <button type="button" class="slot-opt ${sl.id === CO.slotId ? "on" : ""}" data-slot="${esc(sl.id)}" ${full ? "disabled" : ""} aria-pressed="${sl.id === CO.slotId}">
      <b>${esc(dayLabel(sl.date))} · ${esc(sl.label)}</b>
      <small>${esc(to12h(sl.delFrom))} – ${esc(to12h(sl.delTo))}</small>
      <small class="${full ? "err" : "muted"}" style="margin:0">${full ? "Slot full" : `Last order ${esc(to12h(sl.orderTo))}`}</small>
    </button>`;
  }).join("");
  loadSlotCounts(list, false);
  const pl = document.getElementById("slot-plan");
  if (pl) pl.innerHTML = planText();
}

function slotHint() {
  const s = S.settings;
  return SLOT_KEYS.filter((k) => s.slots[k] && s.slots[k].on).map((k) => `${s.slots[k].label}: orders ${to12h(s.slots[k].orderFrom)}–${to12h(s.slots[k].orderTo)}`).join(" · ");
}

function paintAddrList() {
  const el = document.getElementById("addr-list");
  const form = document.getElementById("addr-new");
  if (!el || !form) return;
  const list = addresses();
  if (!list.length) CO.adding = true;
  const sel = selAddr();
  el.innerHTML = list.length && !CO.adding ? list.map((a) => {
    const area = a.area || myArea();
    return `
    <label class="addr-opt ${sel && sel.id === a.id ? "on" : ""}">
      <input type="radio" name="addr" value="${esc(a.id)}" ${sel && sel.id === a.id ? "checked" : ""}>
      <span class="meta">
        <b>${a.label === "Work" ? "💼" : a.label === "Other" ? "📌" : "🏠"} ${esc(a.label || "Home")}${area ? ` · ${esc(area)}` : ""}</b>
        <small>${esc(a.address)}${a.landmark ? ", " + esc(a.landmark) : ""}</small>
        ${!area ? '<small class="err" style="margin:0">Area ledhu — "+ New address" tho malli add cheyandi</small>' : ""}
        ${a.lat != null ? '<small class="hint-ok" style="margin:0">📍 GPS location undhi</small>' : ""}
      </span>
    </label>`;
  }).join("") + `<button id="addr-add" class="btn btn-ghost btn-sm" type="button">+ New address</button>` : "";
  form.hidden = !CO.adding;
  const back = document.getElementById("na-back");
  if (back) back.hidden = !list.length;
}

function paintCoupons() {
  const box = document.getElementById("co-coupon");
  const list = document.getElementById("offer-list");
  const msg = document.getElementById("cp-msg");
  if (!box || !list || !msg) return;
  const itemTotal = cartLines().reduce((a, l) => a + l.price * l.qty, 0);
  const today = dateKey();
  const offers = S.coupons.filter((c) => (!c.uid || (S.user && c.uid === S.user.uid)) && c.active !== false && c.show !== false && !(c.expires && c.expires < today) && (!c.rid || c.rid === cart.rid));
  if (CO.coupon) {
    const c = S.coupons.find((x) => x.code === CO.coupon);
    const e = couponError(c, itemTotal);
    msg.innerHTML = e
      ? `<div class="cp-applied bad"><span><b>${esc(CO.coupon)}</b> — ${esc(e)}</span><button type="button" class="btn btn-ghost btn-sm" data-cp-remove>Remove</button></div>`
      : `<div class="cp-applied"><span>✓ <b>${esc(c.code)}</b> applied · ${c.type === "freedel" ? "FREE delivery" : "You save " + rupees(couponDiscount(c, itemTotal))}</span><button type="button" class="btn btn-ghost btn-sm" data-cp-remove>Remove</button></div>`;
  } else msg.innerHTML = "";
  list.innerHTML = offers.length ? offers.map((c) => {
    const e = couponError(c, itemTotal);
    const on = CO.coupon === c.code && !e;
    return `
    <div class="offer ${e ? "dim" : ""}">
      <div class="meta">
        <span class="coupon-code">${esc(c.code)}</span>
        <b>${esc(couponText(c))}</b>
        <small class="muted" style="margin:0">${esc(c.text || "")}${c.minOrder ? ` · Min ${rupees(c.minOrder)}` : ""}${c.expires ? ` · Till ${esc(c.expires)}` : ""}</small>
        ${e && !on ? `<small class="muted" style="margin:0">${esc(e)}</small>` : ""}
      </div>
      ${on ? '<span class="badge badge-delivery">Applied</span>' : `<button type="button" class="btn btn-ghost btn-sm" data-cp="${esc(c.code)}" ${e ? "disabled" : ""}>Apply</button>`}
    </div>`;
  }).join("") : `<p class="muted" style="margin:0;font-size:13px">Ippudu offers levu. Coupon code unte paina type cheyandi.</p>`;
}

function paintBill() {
  const el = document.getElementById("cart-bill");
  if (!el) return;
  const pl = document.getElementById("slot-plan");
  if (pl) pl.innerHTML = planText();
  const b = bill();
  if (!b.lines.length) { el.hidden = true; return; }
  el.hidden = false;
  const s = S.settings;
  const short = s.minOrder > 0 && b.itemTotal < s.minOrder ? s.minOrder - b.itemTotal : 0;
  const freeGap = s.freeDeliveryAbove > 0 && !b.freeDel ? s.freeDeliveryAbove - b.itemTotal : 0;
  el.innerHTML = `
    <h2 class="h3">Bill details</h2>
    <div class="bill-row"><span>Item total</span><span>${rupees(b.itemTotal)}</span></div>
    <div class="bill-row"><span>Delivery${b.area ? ` (${esc(b.area.name)}${b.area.km ? ", " + esc(b.area.km) + " km" : ""})` : ""}</span><span>${b.freeDel && b.baseDel ? '<s class="muted">' + rupees(b.baseDel) + "</s> FREE" : b.deliveryCharge ? rupees(b.deliveryCharge) : "FREE"}</span></div>
    ${b.packingCharge ? `<div class="bill-row"><span>Packing</span><span>${rupees(b.packingCharge)}</span></div>` : ""}
    ${b.tax ? `<div class="bill-row"><span>GST (${Number(s.taxPercent)}%)</span><span>${rupees(b.tax)}</span></div>` : ""}
    ${b.discount ? `<div class="bill-row save"><span>Coupon ${esc(b.coupon.code)}</span><span>− ${rupees(b.discount)}</span></div>` : ""}
    <div class="bill-row total"><span>To pay</span><span>${rupees(b.total)}</span></div>
    ${b.discount || (b.freeDel && b.baseDel) ? `<p class="hint-ok">🎉 Meeru ${rupees(b.discount + (b.freeDel ? b.baseDel : 0))} save chesaru!</p>` : ""}
    ${!b.area ? `<p class="err" style="margin:8px 0 0">Delivery area select cheyandi — area batti delivery charge vasthundhi.</p>` : ""}
    ${freeGap > 0 ? `<p class="hint-ok">${rupees(freeGap)} inka add chesthe delivery FREE!</p>` : ""}
    ${short ? `<p class="err" style="margin:8px 0 0">Minimum order ${rupees(s.minOrder)}. Inka ${rupees(short)} add cheyandi.</p>` : ""}`;
}

function codBlock(b) {
  const s = S.settings;
  if (!s.codEnabled) return "Ippudu cash on delivery ledhu. Online payment twaralo vasthundhi.";
  if (s.codLimit > 0 && b.total > s.codLimit) return `Cash on delivery ${rupees(s.codLimit)} varaku maatrame. Konni items thagginchandi.`;
  return "";
}

function paintPay() {
  const el = document.getElementById("pay-box");
  if (!el) return;
  const b = bill();
  const block = codBlock(b);
  el.innerHTML = `
    <div class="pay-opt ${block ? "off" : "on"}" ${block ? 'aria-disabled="true"' : ""}>${icon("cash")}<div><strong>Cash on delivery</strong><div class="muted" style="margin:0;font-size:13px">${esc(block || "Delivery appudu cash / UPI ivvandi")}</div></div></div>
    <div class="pay-opt off" aria-disabled="true">${icon("card")}<div><strong>Online payment (UPI / Card)</strong><div class="muted" style="margin:0;font-size:13px">Twaralo vasthundhi</div></div></div>`;
}

function checkoutProblem() {
  const b = bill();
  const s = S.settings;
  const r = S.restaurants.find((x) => x.id === cart.rid);
  if (!b.lines.length) return "Cart khaali ga undhi.";
  if (s.acceptingOrders === false) return s.closedMessage;
  if (S.profile && S.profile.blocked) return "Mee account ki orders block ayyayi. KNGR Foods support ki call cheyandi.";
  if (!r) return "Restaurant dorakaledhu.";
  if (r.isOpen === false) return `${r.name} ivvala closed.`;
  if (s.slotsEnabled) {
    if (!slotsFor(r).length) return `${r.name} ki ippudu delivery slots levu. ${slotHint()}`;
    const sl = curSlot();
    if (!sl) return "Delivery time (slot) select cheyandi.";
    if (slotFull(sl)) return "Ee slot full ayyindhi. Vere slot select cheyandi.";
  } else if (!isOpenNow(r)) return `${r.name} ippudu closed. ${to12h(r.openTime)} tarvatha try cheyandi.`;
  if (b.lines.some((l) => l.available === false)) return "Out of stock items cart nunchi teeseyandi.";
  if (s.minOrder > 0 && b.itemTotal < s.minOrder) return `Minimum order ${rupees(s.minOrder)}.`;
  if (CO.coupon && !b.coupon) return "Coupon apply avvaledhu — Remove nokki order cheyandi.";
  return codBlock(b);
}

function bindCheckout() {
  const form = document.getElementById("co-form");
  if (!form) return;
  const $ = (id) => document.getElementById(id);
  const err = (m) => { $("co-err").textContent = m || ""; };
  const repaintMoney = () => { paintCoupons(); paintBill(); paintPay(); };

  $("slot-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-slot]");
    if (!b || b.disabled) return;
    CO.slotId = b.dataset.slot;
    paintSlots();
  });

  $("addr-list").addEventListener("change", (e) => {
    if (e.target.name !== "addr") return;
    CO.addrId = e.target.value;
    paintAddrList();
    repaintMoney();
  });
  $("addr-list").addEventListener("click", (e) => {
    if (!e.target.closest("#addr-add")) return;
    CO.adding = true;
    paintAddrList();
    repaintMoney();
    $("na-area").focus();
  });
  $("na-back").addEventListener("click", () => { CO.adding = false; paintAddrList(); repaintMoney(); });
  $("na-lbl").addEventListener("click", (e) => {
    const b = e.target.closest("[data-lbl]");
    if (!b) return;
    CO.na.label = b.dataset.lbl;
    $("na-lbl").querySelectorAll("[data-lbl]").forEach((x) => x.classList.toggle("on", x === b));
  });
  $("na-area").addEventListener("change", (e) => { CO.na.area = e.target.value; repaintMoney(); });
  $("na-addr").addEventListener("input", (e) => { CO.na.address = e.target.value; });
  $("na-land").addEventListener("input", (e) => { CO.na.landmark = e.target.value; });
  $("na-save").addEventListener("change", (e) => { CO.save = e.target.checked; });
  if (CO.na.lat != null) $("na-gps-msg").innerHTML = `<span class="hint-ok">📍 Location added ✓</span>`;
  $("na-gps").addEventListener("click", () => {
    const m = $("na-gps-msg");
    if (!navigator.geolocation) { m.textContent = "Ee phone lo GPS support ledhu."; return; }
    m.textContent = "Location teesukuntunnam…";
    navigator.geolocation.getCurrentPosition((pos) => {
      CO.na.lat = Number(pos.coords.latitude.toFixed(6));
      CO.na.lng = Number(pos.coords.longitude.toFixed(6));
      CO.na.acc = Math.round(pos.coords.accuracy || 0);
      m.innerHTML = `<span class="hint-ok">📍 Location added ✓${CO.na.acc ? ` (~${CO.na.acc} m)` : ""}</span> Delivery partner ki exact map vasthundhi.`;
    }, () => {
      m.textContent = "Location permission ivvaledhu. Phone lo Location ON chesi malli try cheyandi (leka address type cheste chalu).";
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });

  const applyCode = (code) => {
    code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!code) return;
    const c = S.coupons.find((x) => x.code === code);
    if (!c) { $("cp-msg").innerHTML = `<p class="err" style="margin:0">"${esc(code)}" coupon ledhu.</p>`; return; }
    CO.coupon = code;
    $("cp-in").value = "";
    repaintMoney();
    const e = couponError(c, cartLines().reduce((a, l) => a + l.price * l.qty, 0));
    toast(e ? e : `${code} applied 🎉`, e ? "bad" : "ok");
  };
  $("cp-in").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15); });
  $("cp-in").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); applyCode(e.target.value); } });
  $("cp-apply").addEventListener("click", () => applyCode($("cp-in").value));
  $("co-coupon").addEventListener("click", (e) => {
    const a = e.target.closest("[data-cp]");
    if (a) return applyCode(a.dataset.cp);
    if (e.target.closest("[data-cp-remove]")) { CO.coupon = ""; repaintMoney(); }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const name = $("co-name").value.trim();
    const note = $("co-note").value.trim();
    const problem = checkoutProblem();
    if (problem) return err(problem);
    if (name.length < 2) return err("Mee peru type cheyandi.");

    let addr;
    if (CO.adding || !addresses().length) {
      addr = { id: "a" + Date.now().toString(36), label: CO.na.label, area: CO.na.area, address: CO.na.address.trim(), landmark: CO.na.landmark.trim(), lat: CO.na.lat, lng: CO.na.lng };
      if (!addr.area) return err("Delivery area select cheyandi.");
      if (addr.address.length < 6) return err("House / street address poorthiga ivvandi.");
    } else {
      addr = { ...selAddr() };
      addr.area = addr.area || myArea();
      if (!addr.area || !findArea(addr.area)) return err("Ee address ki area ledhu. \"+ New address\" tho area select chesi add cheyandi.");
    }

    // Login lekapothe: details gurthupetti login ki → malli cart ki
    if (!S.user) {
      pendingDetails = { name };
      S.profile = { ...(S.profile || {}), name };
      toast("Order pettadaniki login avvandi");
      location.hash = "#/login/cart";
      return;
    }

    // Address ki GPS lekapothe: order pettetappude location adugu (okkasari, save avuthundhi)
    if (addr.lat == null && navigator.geolocation) {
      const loc = await askHomeLocation(addr);
      if (loc) { addr.lat = loc.lat; addr.lng = loc.lng; }
    }

    const btn = $("co-place");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner spinner-sm" aria-hidden="true"></span> Placing order…';
    const done = () => { btn.disabled = false; btn.textContent = "Place order"; };
    try {
      const r = S.restaurants.find((x) => x.id === cart.rid);
      const sl = S.settings.slotsEnabled ? curSlot() : null;
      if (sl && sl.max > 0) {
        await loadSlotCounts([sl], true);
        if (slotFull(sl)) { done(); return err("Sorry, ee slot ippude full ayyindhi. Vere slot select cheyandi."); }
      }
      const b = bill();
      const again = checkoutProblem();
      if (again) { done(); return err(again); }
      const phone = custPhone();

      // Address book update (max 6)
      let list = addresses().filter((a) => a.id !== addr.id);
      if (CO.adding || !addresses().length) { if (CO.save) list = [addr, ...list]; }
      else list = [addr, ...list];
      list = list.slice(0, 6).map((a) => ({ id: a.id, label: a.label || "Home", area: a.area || "", address: a.address || "", landmark: a.landmark || "", lat: a.lat ?? null, lng: a.lng ?? null }));
      const prof = { name, phone, addresses: list, defaultAddr: (CO.adding && !CO.save) ? ((S.profile || {}).defaultAddr || "") : addr.id, updatedAt: serverTimestamp() };
      await setDoc(doc(db, "users", S.user.uid), prof, { merge: true });
      S.profile = { ...(S.profile || {}), ...prof };

      // R4: trip, delivery time, rider auto-assign, delivery OTP
      const trip = sl ? tripFor(sl, S.settings.trips) : null;
      const eta = trip ? etaFor(trip, b.area ? b.area.km : 0) : null;
      const rider = await pickRider(b.area ? b.area.name : addr.area);
      const ref = doc(collection(db, "orders"));
      const batch = writeBatch(db);
      batch.set(ref, {
        orderNo: orderNo(),
        day: sl ? sl.date : dateKey(),
        trip: trip ? { no: trip.no, dep: trip.dep } : null,
        eta,
        assignedTo: rider ? rider.email : null,
        assignedName: rider ? rider.name || "" : null,
        assignedPhone: rider ? rider.phone || "" : null,
        ...(!liveOrders().length && (S.profile || {}).refBy ? { refCode: S.profile.refBy, refByUid: S.profile.refByUid || "" } : {}),
        uid: S.user.uid,
        phone,
        customerName: name,
        address: addr.address,
        landmark: addr.landmark || "",
        area: b.area ? b.area.name : addr.area,
        areaKm: b.area ? Number(b.area.km || 0) : 0,
        location: addr.lat != null ? { lat: addr.lat, lng: addr.lng } : null,
        note,
        restaurantId: r.id,
        restaurantName: r.name,
        restaurantPhone: r.phone || "",
        items: b.lines.map((l) => ({ id: l.id, name: l.name, price: l.price, qty: l.qty, veg: !!l.veg })),
        itemTotal: b.itemTotal,
        deliveryCharge: b.deliveryCharge,
        packingCharge: b.packingCharge,
        tax: b.tax,
        discount: b.discount,
        couponCode: b.coupon ? b.coupon.code : "",
        total: b.total,
        slot: sl ? { key: sl.key, label: sl.label, date: sl.date, delFrom: sl.delFrom, delTo: sl.delTo } : null,
        paymentMethod: "cod",
        paymentStatus: "pending",
        status: "placed",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      batch.set(doc(db, "orders", ref.id, "private", "otp"), { code: makeOtp(), uid: S.user.uid });
      await batch.commit();
      if (sl && sl.max > 0) {
        try { await setDoc(doc(db, "slotCounts", sl.id), { count: increment(1), updatedAt: serverTimestamp() }, { merge: true }); } catch (_) { /* count matrame, order ki problem ledhu */ }
        S.slotCounts[sl.id] = (S.slotCounts[sl.id] || 0) + 1;
      }
      clearCart();
      CO.coupon = "";
      CO.adding = false;
      CO.addrId = addr.id;
      CO.na = { label: "Home", area: "", address: "", landmark: "", lat: null, lng: null, acc: 0 };
      toast("Order placed! 🎉");
      location.hash = "#/order/" + ref.id;
    } catch (ex) {
      console.error(ex);
      err("Order save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (kotha Firestore rules Publish chesara?)" : ex.code || ex.message));
      done();
    }
  });
}

// "Meeru ippudu intlo unnara?" → avunu ayithe phone GPS teesukuntham
function askHomeLocation(addr) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "sheet-wrap loc-ask";
    wrap.innerHTML = `
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="la-h">
        <div class="la-pin" aria-hidden="true">📍</div>
        <h2 id="la-h" class="h3" style="margin:0">Meeru ippudu ikkade unnara?</h2>
        <p class="muted" style="margin:6px 0 0"><b>${esc(addr.label || "Home")}${addr.area ? " · " + esc(addr.area) : ""}</b><br>${esc(addr.address || "")}</p>
        <p style="margin:8px 0 0;font-size:14px">Intlo unte mee exact location teesukuntham — delivery partner direct ga mee intiki vastharu, call avasaram undadhu.</p>
        <button id="la-yes" class="btn btn-primary btn-block btn-lg" type="button" style="margin-top:12px">📍 Avunu, ikkade unna — location ivvu</button>
        <button id="la-no" class="btn btn-ghost btn-block" type="button" style="margin-top:8px">Kaadu, vere chota unna</button>
        <p id="la-msg" class="muted" style="margin:8px 0 0;font-size:13px" aria-live="polite"></p>
      </div>`;
    document.body.appendChild(wrap);
    const close = (v) => { wrap.remove(); resolve(v); };
    wrap.querySelector("#la-no").addEventListener("click", () => close(null));
    wrap.addEventListener("click", (e) => { if (e.target === wrap) close(null); });
    wrap.querySelector("#la-yes").addEventListener("click", (e) => {
      e.target.disabled = true;
      wrap.querySelector("#la-msg").textContent = "Location teesukuntunnam… phone lo \"Allow\" nokkandi";
      navigator.geolocation.getCurrentPosition((pos) => {
        const acc = Math.round(pos.coords.accuracy || 0);
        toast(`📍 Location added${acc ? ` (~${acc} m)` : ""} ✓`);
        close({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
      }, () => {
        toast("Location dorakaledhu — address tho order pedtham", "bad");
        close(null);
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
    wrap.querySelector("#la-yes").focus();
  });
}

function orderNo() {
  // e.g. 1215-4821 (month-day + random)
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${Math.floor(1000 + Math.random() * 9000)}`;
}

// 4-digit delivery OTP (customer delivery partner ki chepthadu)
function makeOtp() {
  try { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(1000 + (a[0] % 9000)); }
  catch (_) { return String(1000 + Math.floor(Math.random() * 9000)); }
}

// Area → rider (Admin Settings lo set chesindhi). Rider offline unte vere online rider.
async function pickRider(areaName) {
  try {
    if (!S.riders) { const d = await getDoc(doc(db, "config", "riders")); S.riders = d.exists() ? d.data() : {}; }
    const rc = S.riders;
    const areas = rc.areas || {};
    const ppl = rc.people || {};
    const info = (email) => ({ email, ...(ppl[email.replace(/\./g, ",")] || {}) });
    const want = areas[areaName];
    const cands = [...new Set([want, ...Object.values(areas)].filter(Boolean))];
    for (const email of cands) {
      let online = true;
      try { const l = await getDoc(doc(db, "riderLoc", email)); if (l.exists() && l.data().online === false) online = false; } catch (_) { /* ignore */ }
      if (online) return info(email);
    }
    return want ? info(want) : null;
  } catch (_) { return null; }
}

// Cart lo chupinche "mee order eppudu vasthundhi"
function planText() {
  const sl = S.settings.slotsEnabled ? curSlot() : null;
  if (!sl) return "";
  const trip = tripFor(sl, S.settings.trips);
  const a = checkoutArea() || areaInfo();
  const eta = etaFor(trip, a ? a.km : 0);
  return trip ? `🛵 Trip ${trip.no} · Mee order <b>${esc(dayLabel(sl.date))} ${esc(etaWin(eta))}</b> madhya vasthundhi` : "";
}

// Reorder: patha order items malli cart lo
function reorder(o) {
  const got = (o.items || []).map((i) => ({ it: S.items.find((x) => x.id === i.id && x.rid === o.restaurantId && x.available !== false), qty: i.qty })).filter((x) => x.it);
  if (!got.length) { toast("Ee items ippudu available levu", "bad"); return; }
  if (cartCount() && cart.rid !== o.restaurantId && !window.confirm("Cart lo vere restaurant items unnayi. Avi teesesi ee order malli pettala?")) return;
  cart = { rid: o.restaurantId, items: {} };
  got.forEach((x) => { cart.items[x.it.id] = Math.min(x.qty, 20); });
  saveCart();
  toast(got.length < (o.items || []).length ? "Konni items ippudu levu — migathavi cart lo pettam" : "Cart lo pettam ✓");
  location.hash = "#/cart";
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-reorder]");
  if (!b) return;
  e.preventDefault();
  const o = S.orders.find((x) => x.id === b.dataset.reorder);
  if (o) reorder(o);
});

// ---------------------------------------------------------------------
// ORDER TRACKING
// ---------------------------------------------------------------------
const STATUS = {
  placed:    { title: "Order placed", sub: "Restaurant confirm kosam waiting…" },
  accepted:  { title: "Restaurant accepted", sub: "Mee order confirm ayyindhi" },
  cooking:   { title: "Food prepare avuthondhi", sub: "Restaurant lo vantaa jaruguthondhi 🍳" },
  ready:     { title: "Food ready", sub: "Delivery partner pick up chestharu" },
  picked_up: { title: "On the way 🛵", sub: "Mee food daarilo undhi" },
  delivered: { title: "Delivered ✓", sub: "Enjoy your meal! KNGR Foods ni vaadinanduku thanks" },
  rejected:  { title: "Order reject ayyindhi", sub: "Restaurant ee order teesukoledhu. Sorry!" },
  cancelled: { title: "Order cancelled", sub: "Ee order cancel ayyindhi" }
};
const STEPS = [["placed", "Placed"], ["accepted", "Accepted"], ["cooking", "Cooking"], ["picked_up", "On the way"], ["delivered", "Delivered"]];

function stepIndex(status) {
  if (status === "ready") return 2.5;
  return STEPS.findIndex(([k]) => k === status);
}

function progressHTML(status, dark) {
  const i = stepIndex(status);
  if (i < 0) return "";
  const pct = Math.min(100, Math.max(4, (i / (STEPS.length - 1)) * 100));
  return `
  <div class="prog ${dark ? "dark" : ""}" aria-label="Progress">
    <div class="prog-track"><div class="prog-fill" style="width:${pct}%"></div>${status !== "delivered" ? `<div class="prog-bike" style="left:${pct}%">${icon("bike", 14)}</div>` : ""}</div>
    <div class="prog-labels">${STEPS.map(([k, label], n) => `<span class="${n <= i ? "done" : ""} ${Math.floor(i) === n ? "now" : ""}">${label}</span>`).join("")}</div>
  </div>`;
}

function renderTrack(el, id) {
  el.innerHTML = `
  <header class="c-head"><div class="row" style="gap:10px"><a class="icon-btn" href="#/orders" aria-label="Back">${icon("back")}</a><h1 class="h2" style="margin:0">Order status</h1></div></header>
  <div id="track" class="c-pad">${loadingHTML("Loading order…")}</div>`;
  if (!S.user) {
    document.getElementById("track").innerHTML = `<div class="soon">Order chudadaniki login avvandi.<br><a class="btn btn-primary" style="margin-top:12px" href="#/login/order%2F${esc(id)}">Login</a></div>`;
    return;
  }
  if (unsubTrack) unsubTrack();
  if (!LIVE.otp[id]) getDoc(doc(db, "orders", id, "private", "otp")).then((d) => {
    if (d.exists() && d.data().code) { LIVE.otp[id] = String(d.data().code); if (LIVE.o && LIVE.o.id === id) { const box = document.getElementById("track"); if (box) paintTrack(box, LIVE.o); } }
  }).catch(() => {});
  unsubTrack = onSnapshot(doc(db, "orders", id), (d) => {
    const box = document.getElementById("track");
    if (!box) return;
    if (!d.exists()) { box.innerHTML = `<div class="soon">Order dorakaledhu.</div>`; return; }
    LIVE.o = { id: d.id, ...d.data() };
    paintTrack(box, LIVE.o);
  }, (ex) => {
    const box = document.getElementById("track");
    if (box) box.innerHTML = `<div class="soon">Order load avvaledhu (${esc(ex.code || ex.message)}).</div>`;
  });
}

function billRowsHTML(o) {
  return `
    ${(o.items || []).map((i) => `<div class="bill-row"><span><span class="veg-mark ${i.veg ? "" : "nonveg"}" style="display:inline-flex;vertical-align:-2px;margin-right:6px"></span>${esc(i.name)} × ${i.qty}</span><span>${rupees(i.price * i.qty)}</span></div>`).join("")}
    <div class="bill-row"><span>Item total</span><span>${rupees(o.itemTotal)}</span></div>
    <div class="bill-row"><span>Delivery${o.area ? ` (${esc(o.area)})` : ""}</span><span>${o.deliveryCharge ? rupees(o.deliveryCharge) : "FREE"}</span></div>
    ${o.packingCharge ? `<div class="bill-row"><span>Packing</span><span>${rupees(o.packingCharge)}</span></div>` : ""}
    ${o.tax ? `<div class="bill-row"><span>GST</span><span>${rupees(o.tax)}</span></div>` : ""}
    ${o.discount ? `<div class="bill-row save"><span>Coupon ${esc(o.couponCode || "")}</span><span>− ${rupees(o.discount)}</span></div>` : ""}
    ${!o.discount && o.couponCode ? `<div class="bill-row save"><span>Coupon ${esc(o.couponCode)}</span><span>Free delivery</span></div>` : ""}
    <div class="bill-row total"><span>${o.paymentMethod === "cod" ? "Cash on delivery" : "Paid online"}</span><span>${rupees(o.total)}</span></div>`;
}

function paintTrack(box, o) {
  const st = STATUS[o.status] || { title: o.status, sub: "" };
  const bad = o.status === "rejected" || o.status === "cancelled";
  const live = ACTIVE.includes(o.status);
  const support = S.settings.supportPhone;
  box.innerHTML = `
  <div class="stack">
    <section class="card ${bad ? "" : "card-dark"} rise">
      <p class="muted" style="margin:0">${live ? '<span class="live-dot"></span>&nbsp; Live · ' : ""}#${esc(o.orderNo || "")}</p>
      <h2 class="h1" style="margin:6px 0 2px">${esc(st.title)}</h2>
      <p class="muted" style="margin:0">${esc(st.sub)}</p>
      ${o.slot && live ? `<p class="slot-line">🕒 Delivery: ${o.eta ? `${esc(dayLabel(o.slot.date))} · ${esc(etaWin(o.eta))}${o.trip ? ` · Trip ${Number(o.trip.no)}` : ""}` : esc(slotText(o.slot))}</p>` : ""}
      ${o.prepMins && ["accepted", "cooking"].includes(o.status) ? `<p class="muted" style="margin:6px 0 0">⏱ Approx ${Number(o.prepMins)} min lo food ready</p>` : ""}
      ${o.rejectReason || o.cancelReason ? `<p class="muted" style="margin:6px 0 0">Reason: ${esc(o.rejectReason || o.cancelReason)}</p>` : ""}
      ${bad ? "" : progressHTML(o.status, true)}
    </section>
    ${o.status === "picked_up" && o.assignedTo ? `<div id="map-slot"></div>` : ""}
    ${live && LIVE.otp[o.id] ? `
    <section class="card otp-card rise d1">
      <div class="muted" style="margin:0;font-size:13px">Delivery OTP — food teesukunnappudu delivery partner ki cheppandi</div>
      <div class="otp-num" aria-label="OTP ${esc(LIVE.otp[o.id].split("").join(" "))}">${esc(LIVE.otp[o.id])}</div>
    </section>` : ""}

    <section class="card rise d1">
      <div class="h3">${esc(o.restaurantName)}</div>
      ${billRowsHTML(o)}
    </section>

    ${o.assignedName && ["ready", "picked_up"].includes(o.status) ? `
    <section class="card rise d1 row" style="justify-content:space-between;gap:10px">
      <div><div class="muted" style="margin:0;font-size:13px">Delivery partner</div><div class="h3" style="margin:0">🛵 ${esc(o.assignedName)}</div></div>
      ${o.assignedPhone ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(o.assignedPhone)}">${icon("phone")} Call</a>` : ""}
    </section>` : ""}

    <section class="card rise d2">
      <div class="h3">Delivery to</div>
      <p class="muted" style="margin:0">${esc(o.customerName)} · ${esc(formatPhone(o.phone))}<br>${o.area ? `<b>${esc(o.area)}</b> · ` : ""}${esc(o.address)}${o.landmark ? "<br>Landmark: " + esc(o.landmark) : ""}${o.location ? "<br>📍 GPS location ichharu" : ""}</p>
      ${o.slot && !live ? `<p class="muted" style="margin:8px 0 0">Slot: ${esc(slotText(o.slot))}</p>` : ""}
      ${o.note ? `<p class="muted" style="margin:8px 0 0">Note: ${esc(o.note)}</p>` : ""}
    </section>

    ${rateHTML(o)}
    ${complaintHTML(o)}
    ${o.status === "placed" ? `<p class="muted" style="margin:0;font-size:13px">Restaurant accept cheyakamundhu maatrame cancel cheyochu.</p>` : ""}
    <div class="row gap" style="flex-wrap:wrap">
      ${support ? `<a class="btn btn-ghost" href="tel:${esc(support)}">${icon("phone")} Help / Call</a>` : ""}
      ${o.status === "placed" ? `<button id="cancel-order" class="btn btn-danger" type="button">Cancel order</button>` : ""}
      ${bad ? "" : `<a class="btn btn-ghost" href="#/bill/${esc(o.id)}">🧾 Bill</a>`}
      ${live ? "" : `<button class="btn btn-primary" type="button" data-reorder="${esc(o.id)}">🔁 Reorder</button>`}
      <a class="btn btn-ghost" href="#/">Home</a>
    </div>
  </div>`;
  mountLive(o);
  bindCareOnTrack(o);
  const c = document.getElementById("cancel-order");
  if (c) c.addEventListener("click", async () => {
    if (!window.confirm("Ee order cancel cheyala?")) return;
    try {
      await updateDoc(doc(db, "orders", o.id), { status: "cancelled", cancelledBy: "customer", updatedAt: serverTimestamp() });
      toast("Order cancelled");
    } catch (ex) {
      toast("Cancel avvaledhu: " + (ex.code === "permission-denied" ? "restaurant already accept chesindhi, help ki call cheyandi" : ex.code || ex.message), "bad");
    }
  });
}

// ---------------------------------------------------------------------
// R5: RATINGS ⭐, COMPLAINTS 🆘, REFER & EARN 🎁, BIRTHDAY 🎂
// ---------------------------------------------------------------------
const RATE = {};        // orderId -> { stars, rider, text }
const CMP = {};         // orderId -> { open, type, text }
const COMPLAINT_TYPES = ["Item miss ayyindhi", "Tappu item vachindhi", "Food baagaledhu / chalaripoyindhi", "Chala late ayyindhi", "Rider behaviour", "Payment / bill problem", "Vere problem"];

function rateHTML(o) {
  if (o.status !== "delivered") return "";
  const done = S.myReviews[o.id];
  if (done) return `<section class="card rise d1 rate-done">⭐ Meeru ${Number(done.stars)}/5 ichharu${done.text ? ` — "${esc(done.text)}"` : ""}. Thank you! 🙏</section>`;
  const st = RATE[o.id] || (RATE[o.id] = { stars: 0, rider: null, text: "" });
  return `
  <section class="card stack rise d1 rate-card" data-rate="${esc(o.id)}">
    <h2 class="h3" style="margin:0">Food ela undhi? ⭐</h2>
    <div class="stars" role="radiogroup" aria-label="${esc(o.restaurantName)} rating">
      ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star ${st.stars >= n ? "on" : ""}" data-star="${n}" role="radio" aria-checked="${st.stars === n}" aria-label="${n} star">★</button>`).join("")}
    </div>
    ${o.assignedName ? `
    <div class="row gap" style="flex-wrap:wrap">
      <span class="muted" style="margin:0">Delivery (${esc(o.assignedName)}):</span>
      <button type="button" class="chip ${st.rider === true ? "on" : ""}" data-rider="1" aria-pressed="${st.rider === true}">👍 Baagundhi</button>
      <button type="button" class="chip ${st.rider === false ? "on" : ""}" data-rider="0" aria-pressed="${st.rider === false}">👎 Baagaledhu</button>
    </div>` : ""}
    <label class="sr-only" for="rv-${esc(o.id)}">Review</label>
    <textarea id="rv-${esc(o.id)}" class="input" rows="2" maxlength="200" placeholder="Okka maata raayandi (optional)" style="padding-top:10px;min-height:64px">${esc(st.text)}</textarea>
    <button class="btn btn-primary btn-block" type="button" data-rate-send ${st.stars ? "" : "disabled"}>Submit rating</button>
  </section>`;
}

function complaintHTML(o) {
  if (o.status === "placed") return "";
  const mine = S.myComplaints.filter((c) => c.orderId === o.id);
  const st = CMP[o.id] || (CMP[o.id] = { open: false, type: "", text: "" });
  return `
  <section class="card stack rise d2" data-cmp="${esc(o.id)}">
    ${mine.map((c) => `
      <div class="cmp-item ${c.status === "resolved" ? "ok" : ""}">
        <b>${c.status === "resolved" ? "✓ Resolved" : "⏳ Check chesthunnam"}</b> · ${esc(c.type)}
        ${c.reply ? `<p style="margin:4px 0 0">KNGR Foods: ${esc(c.reply)}</p>` : ""}
        ${c.couponCode ? `<p style="margin:4px 0 0">🎁 Mee coupon: <span class="coupon-code">${esc(c.couponCode)}</span> (cart lo apply cheyandi)</p>` : ""}
        ${c.refundAmount ? `<p style="margin:4px 0 0">💸 Refund: ${rupees(c.refundAmount)}${c.refundNote ? " · " + esc(c.refundNote) : ""}</p>` : ""}
      </div>`).join("")}
    ${!st.open ? `<button class="btn btn-ghost btn-block" type="button" data-cmp-open>🆘 Ee order lo problem undhi?</button>` : `
      <h2 class="h3" style="margin:0">Emi problem?</h2>
      <div class="chips" style="flex-wrap:wrap">${COMPLAINT_TYPES.map((t) => `<button type="button" class="chip ${st.type === t ? "on" : ""}" data-cmp-type="${esc(t)}" aria-pressed="${st.type === t}">${esc(t)}</button>`).join("")}</div>
      <label class="sr-only" for="cm-${esc(o.id)}">Details</label>
      <textarea id="cm-${esc(o.id)}" class="input" rows="3" maxlength="400" placeholder="Konchem details raayandi (e.g. 1 Chicken Biryani raaledhu)" style="padding-top:10px;min-height:80px">${esc(st.text)}</textarea>
      <p class="muted" style="margin:0;font-size:12px">Photo unte ${waLink() ? `<a href="${waLink()}" target="_blank" rel="noopener">WhatsApp lo</a>` : "WhatsApp lo"} order number tho pampandi.</p>
      <div class="row gap"><button class="btn btn-primary" type="button" data-cmp-send>Send</button><button class="btn btn-ghost" type="button" data-cmp-close>Cancel</button></div>`}
  </section>`;
}

function bindCareOnTrack(o) {
  const rc = document.querySelector(`[data-rate="${CSS.escape(o.id)}"]`);
  if (rc) {
    const st = RATE[o.id];
    rc.addEventListener("input", (e) => { if (e.target.tagName === "TEXTAREA") st.text = e.target.value; });
    rc.addEventListener("click", async (e) => {
      const s = e.target.closest("[data-star]");
      const rd = e.target.closest("[data-rider]");
      if (s) { st.stars = Number(s.dataset.star); return paintTrack(document.getElementById("track"), o); }
      if (rd) { st.rider = rd.dataset.rider === "1"; return paintTrack(document.getElementById("track"), o); }
      if (!e.target.closest("[data-rate-send]") || !st.stars) return;
      e.target.disabled = true;
      try {
        const batch = writeBatch(db);
        const rv = {
          uid: S.user.uid, orderId: o.id, orderNo: o.orderNo || "", rid: o.restaurantId, restaurantName: o.restaurantName,
          stars: st.stars, text: st.text.trim().slice(0, 200), name: String((S.profile || {}).name || "Customer").split(" ")[0],
          riderEmail: o.assignedTo || "", riderName: o.assignedName || "", riderGood: st.rider, createdAt: serverTimestamp()
        };
        batch.set(doc(db, "reviews", o.id), rv);
        batch.update(doc(db, "restaurants", o.restaurantId), { ratingSum: increment(st.stars), ratingCount: increment(1), lastReview: o.id });
        await batch.commit();
        S.myReviews[o.id] = rv;
        toast("Thank you for rating! ⭐");
        paintTrack(document.getElementById("track"), o);
      } catch (ex) {
        console.error(ex);
        toast("Save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (kotha rules Publish chesara?)" : ex.code || ex.message), "bad");
        e.target.disabled = false;
      }
    });
  }
  const cc = document.querySelector(`[data-cmp="${CSS.escape(o.id)}"]`);
  if (cc) {
    const st = CMP[o.id];
    cc.addEventListener("input", (e) => { if (e.target.tagName === "TEXTAREA") st.text = e.target.value; });
    cc.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-cmp-type]");
      if (e.target.closest("[data-cmp-open]")) { st.open = true; return paintTrack(document.getElementById("track"), o); }
      if (e.target.closest("[data-cmp-close]")) { st.open = false; return paintTrack(document.getElementById("track"), o); }
      if (t) { st.type = t.dataset.cmpType; return paintTrack(document.getElementById("track"), o); }
      if (!e.target.closest("[data-cmp-send]")) return;
      if (!st.type) return toast("Problem type select cheyandi", "bad");
      if (st.text.trim().length < 5) return toast("Konchem details raayandi", "bad");
      e.target.disabled = true;
      try {
        const c = {
          uid: S.user.uid, orderId: o.id, orderNo: o.orderNo || "", rid: o.restaurantId, restaurantName: o.restaurantName,
          name: (S.profile || {}).name || "", phone: custPhone(), type: st.type, text: st.text.trim().slice(0, 400),
          total: Number(o.total || 0), status: "open", createdAt: serverTimestamp()
        };
        const ref = await addDoc(collection(db, "complaints"), c);
        S.myComplaints.push({ id: ref.id, ...c });
        CMP[o.id] = { open: false, type: "", text: "" };
        toast("Complaint pampamu. Twaralo call / reply chestham 🙏");
        paintTrack(document.getElementById("track"), o);
      } catch (ex) {
        console.error(ex);
        toast("Pampaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (kotha rules Publish chesara?)" : ex.code || ex.message), "bad");
        e.target.disabled = false;
      }
    });
  }
}

// ----- Refer & earn -----
function makeRefBase() {
  const nm = String((S.profile || {}).name || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  return (nm.length >= 3 ? nm : "KNGR") + custPhone().slice(-3);
}
async function ensureRefCode() {
  if (!S.user || (S.profile || {}).refCode || ensureRefCode.busy) return;
  ensureRefCode.busy = true;
  try {
    let code = makeRefBase();
    for (let i = 0; i < 4; i++) {
      const d = await getDoc(doc(db, "refCodes", code));
      if (!d.exists()) break;
      if (d.data().uid === S.user.uid) break;
      code = makeRefBase() + Math.floor(Math.random() * 10);
    }
    const ex = await getDoc(doc(db, "refCodes", code));
    if (!ex.exists()) await setDoc(doc(db, "refCodes", code), { uid: S.user.uid, name: String((S.profile || {}).name || "").split(" ")[0] });
    await setDoc(doc(db, "users", S.user.uid), { refCode: code, phone: custPhone() }, { merge: true });
    S.profile = { ...(S.profile || {}), refCode: code };
    if (route().name === "profile") render();
  } catch (ex) { console.warn("refcode:", ex.code || ex.message); }
  ensureRefCode.busy = false;
}
function referHTML() {
  const p = S.profile || {};
  const amt = Number(S.settings.referReward || 30);
  const code = p.refCode || "";
  const share = code ? `https://wa.me/?text=${encodeURIComponent(`KNGR Foods lo Kashinagar food intiki teppinchukondi 🍛\nNaa code ${code} first order lo ivvandi — iddariki ₹${amt} off!\nhttps://kngrfoods.github.io`)}` : "";
  const canAdd = !p.refBy && !liveOrders().length;
  return `
  <section class="card stack rise d2 refer-card">
    <h2 class="h3" style="margin:0">🎁 Refer &amp; earn</h2>
    <p class="muted" style="margin:0;font-size:13px">Friend mee code tho first order chesi delivery ayyaka, <b>iddariki ${rupees(amt)} off coupon</b>.</p>
    <div class="ref-code">${code ? esc(code) : "…"}</div>
    ${share ? `<a class="btn btn-primary btn-block" href="${share}" target="_blank" rel="noopener">💬 WhatsApp lo share cheyi</a>` : ""}
    ${p.refBy ? `<p class="muted" style="margin:0;font-size:13px">✓ Friend code <b>${esc(p.refBy)}</b> add ayyindhi. First order delivery ayyaka reward vasthundhi.</p>` : ""}
    ${canAdd ? `
      <details class="more"><summary>Friend code undha?</summary>
        <div class="row" style="gap:8px;margin-top:8px">
          <label class="sr-only" for="rf-in">Friend code</label>
          <input id="rf-in" class="input" maxlength="10" placeholder="e.g. RAVI123" style="text-transform:uppercase;flex:1">
          <button id="rf-add" class="btn btn-ghost" type="button">Add</button>
        </div>
      </details>` : ""}
  </section>`;
}
async function addFriendCode() {
  const inp = document.getElementById("rf-in");
  const code = String(inp ? inp.value : "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 4) return toast("Code sariga type cheyandi", "bad");
  if (code === (S.profile || {}).refCode) return toast("Mee own code vaadalemu 🙂", "bad");
  try {
    const d = await getDoc(doc(db, "refCodes", code));
    if (!d.exists()) return toast("Ee code ledhu", "bad");
    if (d.data().uid === S.user.uid) return toast("Mee own code vaadalemu 🙂", "bad");
    await setDoc(doc(db, "users", S.user.uid), { refBy: code, refByUid: d.data().uid, phone: custPhone() }, { merge: true });
    S.profile = { ...(S.profile || {}), refBy: code, refByUid: d.data().uid };
    toast(`${d.data().name || "Friend"} code add ayyindhi 🎉`);
    render();
  } catch (ex) { toast("Avvaledhu: " + (ex.code || ex.message), "bad"); }
}

// ----- Birthday -----
function isBirthday() {
  const dob = (S.profile || {}).dob || "";
  return dob.length === 10 && dob.slice(5) === dateKey().slice(5);
}
function birthdayHTML() {
  if (!S.user || !isBirthday()) return "";
  const mine = S.coupons.filter((c) => c.uid === S.user.uid && c.active !== false && !(c.expires && c.expires < dateKey()));
  return `
  <section class="bday rise" aria-label="Birthday">
    <div class="bday-cake" aria-hidden="true">🎂</div>
    <div><b>Happy Birthday ${esc(String(S.profile.name || "").split(" ")[0])}! 🎉</b>
    <p style="margin:2px 0 0;font-size:13px">${mine.length ? `Mee gift coupon <span class="coupon-code">${esc(mine[0].code)}</span> cart lo undhi.` : "KNGR Foods nunchi mee birthday gift twaralo vasthundhi 🎁"}</p></div>
  </section>`;
}

// ----- Restaurant reviews -----
const REVIEWS = {};
async function loadReviews(rid) {
  const el = document.getElementById("rv-list");
  if (!el) return;
  if (!REVIEWS[rid]) {
    try {
      const snap = await getDocs(query(collection(db, "reviews"), where("rid", "==", rid)));
      REVIEWS[rid] = snap.docs.map((d) => d.data()).filter((x) => x.text).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)).slice(0, 8);
    } catch (_) { REVIEWS[rid] = []; }
  }
  const box = document.getElementById("rv-list");
  if (!box) return;
  const list = REVIEWS[rid];
  box.innerHTML = list.length ? `<h2 class="cat-title">💬 Customers emantunnaru</h2>` + list.map((r) => `
    <div class="rv"><span class="rv-st">${"★".repeat(Number(r.stars))}<span class="rv-off">${"★".repeat(5 - Number(r.stars))}</span></span>
    <p style="margin:2px 0 0">"${esc(r.text)}"</p><small class="muted">— ${esc(r.name || "Customer")}</small></div>`).join("") : "";
}

// ---------------------------------------------------------------------
// LIVE TRACKING MAP (OpenStreetMap + Leaflet, free)
// ---------------------------------------------------------------------
const LIVE = { map: null, el: null, rider: null, home: null, unsub: null, email: "", last: null, o: null, otp: {}, tick: null, p: null, fitted: false };
const KNGR_CENTER = [18.87, 84.02]; // Kashinagar daggara (approx) — rider/customer location vasthe akkadiki

function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (LIVE.p) return LIVE.p;
  LIVE.p = new Promise((res, rej) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
    document.head.appendChild(css);
    const sc = document.createElement("script");
    sc.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
    sc.onload = res;
    sc.onerror = () => { LIVE.p = null; rej(new Error("map load")); };
    document.head.appendChild(sc);
  });
  return LIVE.p;
}

function stopLive() {
  if (LIVE.unsub) LIVE.unsub();
  if (LIVE.map) { try { LIVE.map.remove(); } catch (_) { /* ignore */ } }
  clearInterval(LIVE.tick);
  Object.assign(LIVE, { map: null, el: null, rider: null, home: null, unsub: null, email: "", last: null, tick: null, fitted: false });
}

function mountLive(o) {
  const slot = document.getElementById("map-slot");
  if (!slot) { if (LIVE.el) stopLive(); return; }
  if (!LIVE.el) {
    LIVE.el = document.createElement("section");
    LIVE.el.className = "live-map rise";
    LIVE.el.innerHTML = `
      <div id="lm-map" class="lm-map" role="img" aria-label="Delivery partner live location map"></div>
      <span class="lm-live"><span class="lm-dot"></span>LIVE</span>
      <button id="lm-center" class="lm-center" type="button">◎ Center</button>
      <div id="lm-eta" class="lm-eta">Rider location kosam waiting…</div>`;
    LIVE.el.querySelector("#lm-center").addEventListener("click", () => { LIVE.fitted = false; paintLive(); });
    LIVE.tick = setInterval(paintLive, 10000);
  }
  slot.appendChild(LIVE.el);
  if (LIVE.email !== o.assignedTo) {
    if (LIVE.unsub) LIVE.unsub();
    LIVE.email = o.assignedTo;
    LIVE.unsub = onSnapshot(doc(db, "riderLoc", o.assignedTo), (d) => { LIVE.last = d.exists() ? d.data() : null; paintLive(); }, () => {});
  }
  loadLeaflet().then(() => {
    if (!LIVE.el) return;
    if (!LIVE.map) {
      LIVE.map = window.L.map(LIVE.el.querySelector("#lm-map"), { zoomControl: false, attributionControl: true }).setView(KNGR_CENTER, 14);
      window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(LIVE.map);
    } else LIVE.map.invalidateSize();
    paintLive();
  }).catch(() => {
    const e = document.getElementById("lm-eta");
    if (e) e.textContent = "Map load avvaledhu (internet check cheyandi). Rider ki call cheyochu.";
  });
}

function paintLive() {
  const o = LIVE.o;
  const etaEl = document.getElementById("lm-eta");
  if (!o || !etaEl) return;
  const L = window.L;
  const loc = LIVE.last && typeof LIVE.last.lat === "number" ? { lat: LIVE.last.lat, lng: LIVE.last.lng } : null;
  const home = o.location && typeof o.location.lat === "number" ? o.location : null;
  const at = LIVE.last && LIVE.last.at && LIVE.last.at.seconds ? LIVE.last.at.seconds : 0;
  const ageS = at ? Math.max(0, Math.round(Date.now() / 1000 - at)) : null;
  if (L && LIVE.map) {
    const icon = (html, cls) => L.divIcon({ html, className: "lm-pin " + cls, iconSize: [40, 40], iconAnchor: [20, 20] });
    if (home && !LIVE.home) LIVE.home = L.marker([home.lat, home.lng], { icon: icon("🏠", "home"), title: "Mee illu" }).addTo(LIVE.map);
    if (loc) {
      if (!LIVE.rider) LIVE.rider = L.marker([loc.lat, loc.lng], { icon: icon("🛵", "rider"), title: o.assignedName || "Rider" }).addTo(LIVE.map);
      else LIVE.rider.setLatLng([loc.lat, loc.lng]);
    }
    if (!LIVE.fitted && (loc || home)) {
      const pts = [loc, home].filter(Boolean).map((p) => [p.lat, p.lng]);
      if (pts.length > 1) LIVE.map.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
      else LIVE.map.setView(pts[0], 15);
      LIVE.fitted = true;
    }
  }
  const ago = ageS == null ? "" : ageS < 60 ? `${ageS} sec munde` : `${Math.round(ageS / 60)} min munde`;
  if (!loc) etaEl.innerHTML = `🛵 ${esc(o.assignedName || "Rider")} bayaluderaaru. Location twaralo kanipisthundhi…`;
  else if (ageS != null && ageS > 180) etaEl.innerHTML = `⚠ Rider location ${esc(ago)} update ayyindhi (net / GPS problem undochu). Avasaram ayithe call cheyandi.`;
  else if (home) {
    const km = distKm(loc, home);
    etaEl.innerHTML = `Arrive in <b>~${Math.max(1, Math.ceil(km * 3 + 1))} min</b> · ${km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(1) + " km"} dooram<small>Updated ${esc(ago)}</small>`;
  } else etaEl.innerHTML = `🛵 ${esc(o.assignedName || "Rider")} mee vaipu vasthunnaru<small>Updated ${esc(ago)}</small>`;
}

// ---------------------------------------------------------------------
// BILL / INVOICE (print → "Save as PDF")
// ---------------------------------------------------------------------
function renderBillPage(el, id) {
  const o = S.orders.find((x) => x.id === id);
  if (!o) {
    el.innerHTML = `<div class="c-pad">${S.user ? loadingHTML("Bill load avuthondhi…") : `<div class="soon">Bill chudadaniki login avvandi.</div>`}</div>`;
    return;
  }
  const when = o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  el.innerHTML = `
  <header class="c-head no-print"><div class="row" style="gap:10px"><a class="icon-btn" href="#/order/${esc(o.id)}" aria-label="Back">${icon("back")}</a><h1 class="h2" style="margin:0">Bill</h1></div></header>
  <div class="c-pad stack">
    <article class="card invoice rise">
      <div class="inv-head">
        <img src="logo.png" alt="KNGR Foods" width="64" height="64">
        <div><div class="brand"><span>KNGR</span> <span class="brand-k">Foods</span></div>
        <div class="muted" style="margin:0;font-size:12px">Kashinagar, Odisha${S.settings.supportPhone ? " · " + esc(formatPhone(S.settings.supportPhone)) : ""}</div></div>
      </div>
      <div class="inv-meta">
        <div><small>Bill no</small><b>#${esc(o.orderNo || "")}</b></div>
        <div><small>Date</small><b>${esc(when)}</b></div>
        <div><small>Restaurant</small><b>${esc(o.restaurantName)}</b></div>
        <div><small>Status</small><b>${esc((STATUS[o.status] || {}).title || o.status)}</b></div>
      </div>
      <div class="inv-to"><small>Bill to</small><br><b>${esc(o.customerName)}</b> · ${esc(formatPhone(o.phone))}<br>${o.area ? esc(o.area) + " · " : ""}${esc(o.address)}${o.landmark ? ", " + esc(o.landmark) : ""}${o.slot ? `<br>Slot: ${esc(slotText(o.slot))}` : ""}</div>
      ${billRowsHTML(o)}
      <p class="muted" style="margin:12px 0 0;font-size:12px;text-align:center">Thank you for ordering with KNGR Foods! 🙏</p>
    </article>
    <button class="btn btn-primary btn-block no-print" type="button" onclick="window.print()">🖨 Print / Save as PDF</button>
    <p class="muted no-print" style="margin:0;font-size:12px">Phone lo: Print → "Save as PDF" select chesthe PDF ga save avuthundhi.</p>
  </div>`;
}

// ---------------------------------------------------------------------
// MY ORDERS
// ---------------------------------------------------------------------
function renderOrders(el) {
  el.innerHTML = `
  <header class="c-head"><h1 class="h2" style="margin:0">My orders</h1></header>
  <div class="c-pad stack">
    ${!S.user ? `<div class="soon">Mee orders chudadaniki login avvandi.<br><a class="btn btn-primary" style="margin-top:12px" href="#/login/orders">Login</a></div>` :
      !S.orders.length ? `<div class="soon">Inka orders levu.<br><a class="btn btn-primary" style="margin-top:12px" href="#/">Order cheyandi</a></div>` :
      S.orders.map((o, n) => {
        const active = ACTIVE.includes(o.status);
        const st = STATUS[o.status] || { title: o.status };
        const when = o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "ippude";
        return `
        <div class="card hover rise o-item" style="animation-delay:${Math.min(n, 6) * 0.05}s">
          <a class="o-link" href="#/order/${esc(o.id)}">
            <div class="row" style="justify-content:space-between;gap:10px">
              <div><div class="h3" style="margin:0">${esc(o.restaurantName)}</div>
              <div class="muted" style="margin:0;font-size:13px">#${esc(o.orderNo || "")} · ${esc(when)}</div></div>
              <span class="badge ${active ? "badge-restaurant" : o.status === "delivered" ? "badge-delivery" : "badge-off"}">${active ? "● " : ""}${esc(st.title)}</span>
            </div>
            <p class="muted" style="margin:8px 0 0">${esc(o.items.map((i) => `${i.name} × ${i.qty}`).join(", "))}</p>
            ${o.slot && active ? `<p class="muted" style="margin:4px 0 0;font-size:13px">🕒 ${esc(slotText(o.slot))}</p>` : ""}
          </a>
          <div class="row" style="justify-content:space-between;margin-top:6px">
            <span class="price">${rupees(o.total)}</span>
            <span class="row" style="gap:6px">
              ${o.status === "delivered" && !S.myReviews[o.id] ? `<a class="btn btn-primary btn-sm" href="#/order/${esc(o.id)}">⭐ Rate</a>` : ""}
              ${active ? "" : `<button class="btn btn-ghost btn-sm" type="button" data-reorder="${esc(o.id)}">🔁 Reorder</button>`}
            </span>
          </div>
        </div>`;
      }).join("")}
  </div>`;
}

// ---------------------------------------------------------------------
// PROFILE (R3: saved addresses)
// ---------------------------------------------------------------------
function renderProfile(el) {
  const p = S.profile || {};
  const list = addresses();
  const areas = S.home.areas || [];
  const g = S.user && isGoogleUser(S.user);
  const hasPw = S.user && (S.user.providerData || []).some((x) => x.providerId === "password");
  const done = S.orders.filter((o) => o.status === "delivered");
  const spent = done.reduce((a, o) => a + Number(o.total || 0), 0);
  const saved = done.reduce((a, o) => a + Number(o.discount || 0), 0);
  const photo = p.photoURL || (S.user && S.user.photoURL) || "";
  const email = p.email || (g && S.user.email && !/@kngrfoods\.app$/.test(S.user.email) ? S.user.email : "") || "";
  const favR = favList("favRests").map((id) => S.restaurants.find((r) => r.id === id)).filter(Boolean);
  const favI = favList("favItems").map((id) => S.items.find((i) => i.id === id)).filter(Boolean);

  el.innerHTML = `
  <header class="c-head"><h1 class="h2" style="margin:0">Profile</h1></header>
  <div class="c-pad stack">
    ${!S.user ? `<div class="soon">Login ayithe mee address save avuthundhi, orders track cheyochu.<br><a class="btn btn-primary" style="margin-top:12px" href="#/login/profile">Login</a></div>` : `
    <section class="card card-dark rise pf-head">
      <div class="pf-ava">${photo ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer">` : `<span>${esc(initials(p.name || "K F"))}</span>`}</div>
      <div style="min-width:0">
        <p class="muted" style="margin:0">Namaskaram 👋</p>
        <h2 class="h1" style="margin:2px 0">${esc(p.name || "Friend")}</h2>
        <p class="muted" style="margin:0;font-size:13px">${esc(formatPhone(custPhone()))}${email ? " · " + esc(email) : ""}</p>
      </div>
    </section>
    <section class="pf-stats rise d1">
      <div><b>${done.length}</b><small>Orders</small></div>
      <div><b>${rupees(spent)}</b><small>Spent</small></div>
      <div><b>${rupees(saved)}</b><small>Saved 🎉</small></div>
    </section>

    <form id="pf" class="card stack rise d1" novalidate>
      <h2 class="h3">Mee details</h2>
      <label class="label" for="pf-name">Peru</label>
      <input id="pf-name" class="input" maxlength="40" autocomplete="name" value="${esc(p.name || "")}">
      <label class="label" for="pf-phone">Mobile number</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="pf-phone" class="input" type="tel" inputmode="numeric" maxlength="10" value="${esc(custPhone().replace(/^\+91/, ""))}" ${hasPw ? "disabled" : ""}></div>
      ${hasPw ? `<p class="muted" style="margin:0;font-size:12px">Login number marchalemu. Vere number kosam kinda "Alternate phone" ivvandi.</p>` : ""}
      <label class="label" for="pf-alt">Alternate phone (optional)</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="pf-alt" class="input" type="tel" inputmode="numeric" maxlength="10" value="${esc((p.altPhone || "").replace(/^\+91/, ""))}" placeholder="Intlo vere number"></div>
      <label class="label" for="pf-email">Email (optional)</label>
      <input id="pf-email" class="input" type="email" maxlength="60" autocomplete="email" value="${esc(email)}" ${g && email ? "readonly" : ""} placeholder="name@gmail.com">
      <div class="row-2">
        <div class="stack"><label class="label" for="pf-dob">Birthday 🎂</label>
          <input id="pf-dob" class="input" type="date" max="${dateKey()}" value="${esc(p.dob || "")}"></div>
        <div class="stack"><label class="label" for="pf-food">Food preference</label>
          <select id="pf-food" class="input">
            <option value="all" ${p.foodPref !== "veg" ? "selected" : ""}>Veg + Non-veg</option>
            <option value="veg" ${p.foodPref === "veg" ? "selected" : ""}>🟢 Veg only</option>
          </select></div>
      </div>
      <p class="muted" style="margin:0;font-size:12px">Birthday roju special offer vasthundhi. Veg only select chesthe app lo veg items maatrame mundhu chupistham.</p>
      <button class="btn btn-primary btn-block" type="submit">Save details</button>
      <p id="pf-err" class="err" role="alert"></p>
    </form>

    ${referHTML()}

    <section class="card stack rise d2">
      <h2 class="h3">❤️ Favourites</h2>
      ${!favR.length && !favI.length ? `<p class="muted" style="margin:0;font-size:13px">Restaurant / dish pakkana ♡ nokkithe ikkada save avuthundhi.</p>` : ""}
      ${favR.map((r) => `
        <div class="fav-row">
          <a href="#/r/${esc(r.id)}" class="fav-link"><span class="fav-ic" style="background:${tint(r.name)}">${esc(initials(r.name))}</span><span><b>${esc(r.name)}</b><small>${esc(r.tagline || "Restaurant")}</small></span></a>
          <button class="heart on" type="button" data-fav="favRests" data-id="${esc(r.id)}" aria-label="Remove favourite">❤️</button>
        </div>`).join("")}
      ${favI.map((i) => {
        const r = S.restaurants.find((x) => x.id === i.rid);
        return `
        <div class="fav-row">
          <a href="#/r/${esc(i.rid)}" class="fav-link"><span class="fav-ic" style="background:${tint(i.name)}">${esc(initials(i.name))}</span><span><b>${esc(i.name)}</b><small>${rupees(i.price)} · ${esc(r ? r.name : "")}</small></span></a>
          <button class="heart on" type="button" data-fav="favItems" data-id="${esc(i.id)}" aria-label="Remove favourite">❤️</button>
        </div>`;
      }).join("")}
    </section>

    <section class="card stack rise d2">
      <h2 class="h3">📍 Saved addresses</h2>
      <div id="pf-addrs" class="stack" style="gap:8px">
        ${list.length ? list.map((a) => `
          <div class="addr-opt ${a.id === (p.defaultAddr || list[0].id) ? "on" : ""}">
            <span class="meta">
              <b>${a.label === "Work" ? "💼" : a.label === "Other" ? "📌" : "🏠"} ${esc(a.label || "Home")}${a.area ? " · " + esc(a.area) : ""}${a.id === (p.defaultAddr || list[0].id) ? ' <span class="badge">Default</span>' : ""}</b>
              <small>${esc(a.address)}${a.landmark ? ", " + esc(a.landmark) : ""}</small>
            </span>
            <span class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">
              ${a.id === (p.defaultAddr || list[0].id) ? "" : `<button class="btn btn-ghost btn-sm" type="button" data-def="${esc(a.id)}">Default</button>`}
              <button class="btn btn-danger btn-sm" type="button" data-rm="${esc(a.id)}">Delete</button>
            </span>
          </div>`).join("") : `<p class="muted" style="margin:0">Inka address levu.</p>`}
      </div>
      <details class="more">
        <summary>+ Kotha address add cheyi</summary>
        <div class="stack" style="margin-top:8px">
          <label class="label" for="pa-lbl">Type</label>
          <select id="pa-lbl" class="input"><option>Home</option><option>Work</option><option>Other</option></select>
          <label class="label" for="pa-area">Area</label>
          <select id="pa-area" class="input"><option value="">— Area —</option>${areas.map((a) => `<option value="${esc(a.name)}">${esc(a.name)}</option>`).join("")}</select>
          <label class="label" for="pa-addr">House / street</label>
          <textarea id="pa-addr" class="input" rows="2" maxlength="160" style="padding-top:12px;min-height:72px"></textarea>
          <label class="label" for="pa-land">Landmark</label>
          <input id="pa-land" class="input" maxlength="60">
          <button id="pa-add" class="btn btn-primary btn-block" type="button">Add address</button>
        </div>
      </details>
    </section>

    <section class="card stack rise d3">
      <h2 class="h3">🔐 Account</h2>
      ${!g ? `
      <button id="pf-link" class="btn btn-google btn-block" type="button">${GOOGLE_SVG} Google account link cheyi</button>
      <p class="muted" style="margin:0;font-size:12px">Link chesthe password marchipoyina "Continue with Google" tho login avvochu.</p>` :
      `<p class="muted" style="margin:0;font-size:13px">✓ Google account tho login ayyaru${hasPw ? " (password kuda undhi)" : ""}.</p>`}
      ${hasPw ? `
      <details class="more">
        <summary>Password marchu</summary>
        <form id="pw-form" class="stack" style="margin-top:8px" novalidate>
          <label class="label" for="pw-old">Ippati password</label>
          <input id="pw-old" class="input" type="password" autocomplete="current-password">
          <label class="label" for="pw-new">Kotha password (kanisam 6)</label>
          <input id="pw-new" class="input" type="password" autocomplete="new-password">
          <label class="label" for="pw-new2">Kotha password malli</label>
          <input id="pw-new2" class="input" type="password" autocomplete="new-password">
          <button class="btn btn-primary btn-block" type="submit">Change password</button>
          <p id="pw-err" class="err" role="alert"></p>
        </form>
      </details>` : ""}
      <button id="pf-out" class="btn btn-ghost btn-block" type="button">Logout</button>
    </section>`}

    <section class="card stack rise d3">
      <h2 class="h3">🙋 Help &amp; support</h2>
      <div class="help-grid">
        ${waLink() ? `<a class="btn btn-ghost" href="${waLink()}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ""}
        ${S.settings.supportPhone ? `<a class="btn btn-ghost" href="tel:${esc(S.settings.supportPhone)}">${icon("phone", 16)} Call</a>` : ""}
        <a class="btn btn-ghost" href="#/help">❓ FAQ</a>
      </div>
      <div class="policy-links">
        <a href="#/policy/terms">Terms</a> · <a href="#/policy/privacy">Privacy</a> · <a href="#/policy/refund">Refund &amp; cancellation</a> · <a href="#/policy/delivery">Delivery</a> · <a href="#/policy/contact">Contact us</a>
      </div>
    </section>

    ${S.user ? `<button id="pf-del" class="btn btn-ghost btn-block btn-sm danger-text" type="button">Delete my account</button>` : ""}
    <p class="muted" style="margin:0;text-align:center;font-size:12px">KNGR Foods · Kashinagar</p>
  </div>`;
  if (!S.user) return;

  const $ = (id) => document.getElementById(id);
  const clean = (arr) => arr.map((a) => ({ id: a.id, label: a.label || "Home", area: a.area || "", address: a.address || "", landmark: a.landmark || "", lat: a.lat ?? null, lng: a.lng ?? null }));
  const saveProfile = async (extra, msg) => {
    const data = { name: (S.profile || {}).name || "", phone: custPhone(), ...extra, updatedAt: serverTimestamp() };
    try {
      await setDoc(doc(db, "users", S.user.uid), data, { merge: true });
      S.profile = { ...(S.profile || {}), ...data };
      toast(msg || "Saved ✓");
      render();
      return true;
    } catch (ex) { toast("Save avvaledhu: " + (ex.code || ex.message), "bad"); return false; }
  };
  const digits = (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); };
  $("pf-phone").addEventListener("input", digits);
  $("pf-alt").addEventListener("input", digits);

  $("pf").addEventListener("submit", (e) => {
    e.preventDefault();
    const err = (m) => { $("pf-err").textContent = m || ""; };
    err("");
    const name = $("pf-name").value.trim();
    const ph = $("pf-phone").value.trim();
    const alt = $("pf-alt").value.trim();
    const mail = $("pf-email").value.trim();
    if (name.length < 2) return err("Peru type cheyandi.");
    if (!hasPw && !isValidIndianMobile(ph)) return err("Sariaina 10-digit mobile number ivvandi.");
    if (alt && !isValidIndianMobile(alt)) return err("Alternate phone 10 digits undali.");
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return err("Email sariga ledhu.");
    const dob = $("pf-dob").value || "";
    const extra = { name, altPhone: alt ? "+91" + alt : "", email: mail, dob, bday: dob ? dob.slice(5) : "", foodPref: $("pf-food").value };
    if (!hasPw) extra.phone = "+91" + ph;
    if (extra.foodPref === "veg") S.vegOnly = true;
    saveProfile(extra, "Details saved ✓");
  });

  $("pf-addrs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-def],[data-rm]");
    if (!b) return;
    if (b.dataset.def) return saveProfile({ addresses: clean(list), defaultAddr: b.dataset.def }, "Default address marchamu ✓");
    if (!window.confirm("Ee address delete cheyala?")) return;
    const rest = clean(list.filter((a) => a.id !== b.dataset.rm));
    saveProfile({ addresses: rest, defaultAddr: rest[0] ? rest[0].id : "", address: "", landmark: "" }, "Address deleted");
  });
  $("pa-add").addEventListener("click", () => {
    const a = {
      id: "a" + Date.now().toString(36),
      label: $("pa-lbl").value,
      area: $("pa-area").value,
      address: $("pa-addr").value.trim(),
      landmark: $("pa-land").value.trim(),
      lat: null, lng: null
    };
    if (!a.area) return toast("Area select cheyandi", "bad");
    if (a.address.length < 6) return toast("Address poorthiga ivvandi", "bad");
    saveProfile({ addresses: clean([...list, a]).slice(-6), defaultAddr: p.defaultAddr || a.id }, "Address added ✓");
  });

  const link = $("pf-link");
  if (link) link.addEventListener("click", async () => {
    link.disabled = true;
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const res = await linkWithPopup(S.user, provider);
      const ge = (res.user.providerData || []).find((x) => x.providerId === "google.com");
      await saveProfile({ email: (ge && ge.email) || "", photoURL: (ge && ge.photoURL) || "" }, "Google account link ayyindhi ✓");
    } catch (ex) {
      console.error(ex);
      toast(googleError(ex), "bad");
      link.disabled = false;
    }
  });

  const pwf = $("pw-form");
  if (pwf) pwf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = (m) => { $("pw-err").textContent = m || ""; };
    err("");
    const old = $("pw-old").value, nw = $("pw-new").value, nw2 = $("pw-new2").value;
    if (!old) return err("Ippati password type cheyandi.");
    if (nw.length < 6) return err("Kotha password kanisam 6 characters undali.");
    if (nw !== nw2) return err("Rendu kotha passwords match avvaledhu.");
    if (nw === old) return err("Kotha password patha daaniki veru ga undali.");
    try {
      await reauthenticateWithCredential(S.user, EmailAuthProvider.credential(S.user.email, old));
      await updatePassword(S.user, nw);
      pwf.reset();
      toast("Password marchamu ✓");
    } catch (ex) {
      const c = ex.code || "";
      err(c === "auth/wrong-password" || c === "auth/invalid-credential" || c === "auth/invalid-login-credentials" ? "Ippati password tappu." : c === "auth/too-many-requests" ? "Chala sarlu try chesaru. Konchem sepu tarvatha try cheyandi." : "Avvaledhu: " + (c || ex.message));
    }
  });

  $("pf-out").addEventListener("click", () => signOut(auth));
  const rfa = $("rf-add");
  if (rfa) rfa.addEventListener("click", addFriendCode);
  if (!p.refCode && custPhone()) ensureRefCode();

  $("pf-del").addEventListener("click", async () => {
    if (!window.confirm("Mee KNGR Foods account, saved addresses, favourites anni delete avuthayi. Idhi malli raadhu. Delete cheyala?")) return;
    if (window.prompt('Confirm cheyadaniki DELETE ani type cheyandi') !== "DELETE") return toast("Cancel chesamu");
    try {
      try { await deleteDoc(doc(db, "users", S.user.uid)); } catch (_) { /* profile ledhu */ }
      await deleteUser(S.user);
      clearCart();
      toast("Account delete ayyindhi. Thank you 🙏");
      location.hash = "#/";
    } catch (ex) {
      console.error(ex);
      toast(ex.code === "auth/requires-recent-login" ? "Security kosam: Logout chesi malli login ayyi ventane Delete try cheyandi." : "Delete avvaledhu: " + (ex.code || ex.message), "bad");
    }
  });
}

// ---------------------------------------------------------------------
// FAVOURITES ❤️ (users/{uid}.favRests, favItems)
// ---------------------------------------------------------------------
function favList(key) { return Array.isArray((S.profile || {})[key]) ? S.profile[key] : []; }
function isFav(key, id) { return favList(key).includes(id); }
function heartHTML(key, id, label) {
  const on = isFav(key, id);
  return `<button class="heart ${on ? "on" : ""}" type="button" data-fav="${key}" data-id="${esc(id)}" aria-pressed="${on}" aria-label="${on ? "Remove" : "Add"} ${esc(label)} favourite">${on ? "❤️" : "♡"}</button>`;
}
async function toggleFav(key, id) {
  if (!S.user) { toast("Favourites save cheyadaniki login avvandi"); location.hash = "#/login/" + encodeURIComponent(location.hash.replace(/^#\//, "")); return; }
  const cur = favList(key);
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur].slice(0, 50);
  S.profile = { ...(S.profile || {}), [key]: next };
  document.querySelectorAll(`.heart[data-fav="${key}"][data-id="${CSS.escape(id)}"]`).forEach((b) => {
    const on = next.includes(id);
    b.classList.toggle("on", on);
    b.textContent = on ? "❤️" : "♡";
    b.setAttribute("aria-pressed", on);
  });
  toast(next.includes(id) ? "Favourites lo add chesamu ❤️" : "Favourites nunchi teesesamu");
  try {
    await setDoc(doc(db, "users", S.user.uid), { [key]: next, phone: custPhone(), updatedAt: serverTimestamp() }, { merge: true });
  } catch (ex) { toast("Save avvaledhu: " + (ex.code || ex.message), "bad"); }
  if (route().name === "profile" || route().name === "home") render();
}
document.addEventListener("click", (e) => {
  const b = e.target.closest(".heart[data-fav]");
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  toggleFav(b.dataset.fav, b.dataset.id);
}, true);

// ---------------------------------------------------------------------
// GOOGLE CUSTOMER — first time mobile number
// ---------------------------------------------------------------------
function renderPhoneSetup() {
  const p = S.profile || {};
  root.innerHTML = `
  <main class="login-screen">
    <form id="ps" class="login-card stack rise" novalidate>
      <div>${S.user.photoURL ? `<img src="${esc(S.user.photoURL)}" alt="" width="56" height="56" style="border-radius:50%" referrerpolicy="no-referrer">` : ""}</div>
      <h1 class="h2" style="margin:0">Okka step inka 🙂</h1>
      <p class="muted" style="margin:0">Delivery partner meeku call cheyadaniki mee mobile number kavali.</p>
      <label class="label" for="ps-name">Mee peru</label>
      <input id="ps-name" class="input" maxlength="40" autocomplete="name" value="${esc(p.name || S.user.displayName || "")}">
      <label class="label" for="ps-ph">Mobile number</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="ps-ph" class="input" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" placeholder="10-digit number"></div>
      <button id="ps-go" class="btn btn-primary btn-block" type="submit">Continue</button>
      <p id="ps-err" class="err" role="alert"></p>
      <button class="btn btn-ghost btn-sm" type="button" data-logout>Vere account tho login</button>
    </form>
  </main>`;
  const $ = (id) => document.getElementById(id);
  $("ps-ph").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });
  $("ps-ph").focus();
  $("ps").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("ps-name").value.trim();
    const d = $("ps-ph").value.trim();
    if (name.length < 2) return ($("ps-err").textContent = "Mee peru type cheyandi.");
    if (!isValidIndianMobile(d)) return ($("ps-err").textContent = "Sariaina 10-digit mobile number ivvandi (6, 7, 8, 9 tho start).");
    $("ps-go").disabled = true;
    const data = { name, phone: "+91" + d, email: S.user.email || "", photoURL: S.user.photoURL || "", provider: "google", updatedAt: serverTimestamp() };
    if (!S.profile) data.createdAt = serverTimestamp();
    try {
      await setDoc(doc(db, "users", S.user.uid), data, { merge: true });
      S.profile = { ...(S.profile || {}), ...data };
      toast("Welcome " + name + " 🎉");
      render();
    } catch (ex) {
      console.error(ex);
      $("ps-err").textContent = "Save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (kotha Firestore rules Publish chesara?)" : ex.code || ex.message);
      $("ps-go").disabled = false;
    }
  });
}

// ---------------------------------------------------------------------
// HELP / FAQ + POLICIES (Cashfree approval ki kuda ee pages kavali)
// ---------------------------------------------------------------------
function waLink() {
  const ph = (S.settings.whatsappPhone || S.settings.supportPhone || "").replace(/\D/g, "");
  if (ph.length < 10) return "";
  return `https://wa.me/${ph.length === 10 ? "91" + ph : ph}?text=${encodeURIComponent("Hi KNGR Foods, naku help kavali.")}`;
}
function renderHelp(el) {
  const s = S.settings;
  const slotLine = s.slotsEnabled ? SLOT_KEYS.filter((k) => s.slots[k] && s.slots[k].on).map((k) => `${s.slots[k].label}: orders ${to12h(s.slots[k].orderFrom)}–${to12h(s.slots[k].orderTo)}, delivery ${to12h(s.slots[k].delFrom)}–${to12h(s.slots[k].delTo)}`).join(". ") : "Restaurant open unnappudu order cheyochu.";
  const pay = s.codEnabled ? "Ippudu cash on delivery (cash / UPI at door) undhi. Online payment twaralo vasthundhi." : "Online payment (UPI / card) maatrame. Order pettetappudu pay cheyali.";
  const faq = [
    ["Order ela pettali?", "Home lo restaurant select chesi items ADD cheyandi → Cart → delivery time, address select chesi Place order."],
    ["Delivery eppudu vasthundhi?", slotLine + " Cart lo mee order ye time ki vasthundho chupistham."],
    ["Delivery charge entha?", "Mee area dooram batti: " + (S.home.areas || []).slice(0, 4).map((a) => `${a.name} ${Number(a.charge) ? rupees(a.charge) : "Free"}`).join(", ") + "… Cart bill lo clear ga kanipisthundhi."],
    ["Minimum order entha?", s.minOrder ? `Item total kanisam ${rupees(s.minOrder)} undali.` : "Minimum order ledhu."],
    ["Payment ela?", pay],
    ["Order cancel cheyocha?", "Restaurant accept cheyakamundhu Order status page lo Cancel cheyochu. Accept ayyaka food prepare avuthundhi kabatti cancel avvadhu — support ki call cheyandi."],
    ["Food lo problem / item miss ayithe?", "Delivery ayina 1 ganta lopu WhatsApp lo order number + photo pampandi. Check chesi refund / coupon istham."],
    ["Coupon ela vaadali?", "Cart lo 'Offers & coupons' lo Apply nokkandi leka code type cheyandi."]
  ];
  el.innerHTML = `
  <header class="c-head"><div class="row" style="gap:10px"><a class="icon-btn" href="#/profile" aria-label="Back">${icon("back")}</a><h1 class="h2" style="margin:0">Help &amp; FAQ</h1></div></header>
  <div class="c-pad stack">
    <section class="card stack rise">
      <h2 class="h3">Maaku contact cheyandi</h2>
      <div class="help-grid">
        ${waLink() ? `<a class="btn btn-primary" href="${waLink()}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ""}
        ${s.supportPhone ? `<a class="btn btn-ghost" href="tel:${esc(s.supportPhone)}">${icon("phone", 16)} ${esc(formatPhone(s.supportPhone))}</a>` : ""}
      </div>
      <p class="muted" style="margin:0;font-size:13px">Support time: 10:00 AM – 10:00 PM</p>
    </section>
    <section class="stack rise d1" style="gap:8px">
      ${faq.map(([q, a]) => `<details class="card faq"><summary>${esc(q)}</summary><p class="muted" style="margin:8px 0 0">${esc(a)}</p></details>`).join("")}
    </section>
    <div class="policy-links">
      <a href="#/policy/terms">Terms</a> · <a href="#/policy/privacy">Privacy</a> · <a href="#/policy/refund">Refund &amp; cancellation</a> · <a href="#/policy/delivery">Delivery</a> · <a href="#/policy/contact">Contact us</a>
    </div>
  </div>`;
}

function renderPolicy(el, key) {
  const s = S.settings;
  const phone = s.supportPhone ? formatPhone(s.supportPhone) : "—";
  const mail = s.supportEmail || "kngrfoods@gmail.com";
  const P = {
    terms: ["Terms & Conditions", `
      <p>These terms apply to orders placed on KNGR Foods (kngrfoods.github.io), a local food ordering and delivery service operating in and around Kashinagar, Odisha.</p>
      <h3>1. The service</h3><p>KNGR Foods lists partner restaurants, takes your order and delivers it to your address. Food is prepared by the restaurant; KNGR Foods handles ordering, delivery and customer support.</p>
      <h3>2. Account</h3><p>You must give a correct name, mobile number and address. You are responsible for activity on your account. We may suspend accounts used for fake orders or misuse.</p>
      <h3>3. Orders and prices</h3><p>Prices are set by restaurants and shown in the app. The final amount (items, delivery charge, packing, taxes and discounts) is shown before you place the order. An order is confirmed only after the restaurant accepts it.</p>
      <h3>4. Delivery</h3><p>We deliver within our service area in the time slot shown at checkout. Times are estimates and may change due to weather, traffic or restaurant delays.</p>
      <h3>5. Coupons</h3><p>Coupons have conditions (minimum order, expiry, usage limit) and may be changed or withdrawn at any time. Coupons cannot be exchanged for cash.</p>
      <h3>6. Food quality</h3><p>Restaurants are responsible for food quality, hygiene and ingredients. Please tell us about any problem within 1 hour of delivery.</p>
      <h3>7. Changes</h3><p>We may update these terms. Continued use of the app means you accept the updated terms.</p>`],
    privacy: ["Privacy Policy", `
      <p>KNGR Foods respects your privacy. This policy explains what we collect and why.</p>
      <h3>What we collect</h3><p>Name, mobile number, email (if you sign in with Google or add it), delivery addresses, optional GPS location for an address, birthday and food preference (if you add them), and your order history.</p>
      <h3>Why we use it</h3><p>To deliver your orders, contact you about an order, show your order history, give offers, and improve our service.</p>
      <h3>Who sees it</h3><p>The restaurant sees your order items. Our delivery partner sees your name, phone and address for that order. We do not sell your data to anyone.</p>
      <h3>Payments</h3><p>Online payments are processed by our payment partner. We do not store your card or UPI details.</p>
      <h3>Storage</h3><p>Data is stored securely on Google Firebase.</p>
      <h3>Your choices</h3><p>You can edit your details or delete your account any time from Profile → Delete my account. Order records needed for accounts and law may be kept.</p>`],
    refund: ["Refund & Cancellation Policy", `
      <h3>Cancellation by you</h3><p>You can cancel an order from the Order status page until the restaurant accepts it. After acceptance the food is being prepared, so the order cannot be cancelled.</p>
      <h3>Cancellation by restaurant / KNGR Foods</h3><p>If the restaurant rejects your order or an item is not available, the order is cancelled and any amount you paid online is refunded in full.</p>
      <h3>Problems with your order</h3><p>If an item is missing, wrong or spoiled, contact us on WhatsApp or phone within 1 hour of delivery with your order number and a photo. After checking we will give a full or partial refund or a coupon.</p>
      <h3>Refund time</h3><p>Online refunds go back to the original payment method (UPI / card / bank) usually within 5–7 working days, depending on your bank.</p>
      <h3>Non-refundable</h3><p>Orders cancelled after acceptance, wrong address or phone not answered at delivery, and change of mind after delivery.</p>`],
    delivery: ["Delivery Policy", `
      <p>KNGR Foods delivers cooked food from partner restaurants in Kashinagar to nearby areas (up to about 6 km).</p>
      <h3>Delivery slots</h3><p>Orders are delivered in time slots shown at checkout (for example Lunch and Dinner). The expected delivery time is shown before you order.</p>
      <h3>Delivery charge</h3><p>Delivery charge depends on your area's distance and is shown in the bill before you pay.</p>
      <h3>At delivery</h3><p>Please keep your phone reachable. If we cannot reach you or the address is wrong, the order may be marked as undelivered and is not refundable.</p>`],
    contact: ["Contact Us", `
      <p><b>KNGR Foods</b><br>${esc(s.businessAddress || "Kashinagar, Odisha, India")}</p>
      <p>Phone / WhatsApp: ${esc(phone)}<br>Email: ${esc(mail)}</p>
      <p>Support time: 10:00 AM – 10:00 PM, all days.</p>`]
  };
  const pg = P[key] || P.terms;
  el.innerHTML = `
  <header class="c-head"><div class="row" style="gap:10px"><a class="icon-btn" href="#/help" aria-label="Back">${icon("back")}</a><h1 class="h2" style="margin:0">${esc(pg[0])}</h1></div></header>
  <div class="c-pad">
    <article class="card policy rise">${pg[1]}
      <p class="muted" style="font-size:12px">Last updated: December 2026 · Questions: ${esc(mail)}</p>
    </article>
  </div>`;
}

// ---------------------------------------------------------------------
// LOGIN (order pettetappudu)
// ---------------------------------------------------------------------
function renderWelcomeLogin() {
  renderLogin(root, { mode: "all" });
  const card = root.querySelector("#lg-cust");
  if (card) card.insertAdjacentHTML("beforeend",
    `<button id="guest" class="btn btn-ghost btn-block btn-sm" type="button" style="margin-top:4px">Login lekunda menu chudandi →</button>`);
  const g = document.getElementById("guest");
  if (g) g.addEventListener("click", () => { try { sessionStorage.setItem("kngr_guest", "1"); } catch (_) { /* ignore */ } render(); });
}

function renderLoginRoute(next) {
  if (S.user) { location.hash = "#/" + decodeURIComponent(next || ""); return; }
  renderLogin(root, { mode: "customer", title: "Login to order", subtitle: "Order pettadaniki login avvandi leka kotha account create cheyandi." });
  const card = root.querySelector(".login-card");
  if (card) card.insertAdjacentHTML("afterbegin", `<a class="btn btn-ghost btn-sm" href="#/${esc(decodeURIComponent(next || ""))}" style="margin-bottom:10px">← Back</a>`);
}

// ---------------------------------------------------------------------
// Small helpers: icons, colours
// ---------------------------------------------------------------------
function initials(name) {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}
function tint(name) {
  const tints = ["#FED7AA", "#FDE68A", "#BBF7D0", "#BFDBFE", "#FBCFE8", "#DDD6FE", "#FECACA", "#A7F3D0"];
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return tints[h % tints.length];
}
function icon(n, size = 20) {
  const P = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    bag: '<path d="M6 7h12l1 14H5z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    pin: '<path d="M12 22s7-7.4 7-12.5A7 7 0 0 0 5 9.5C5 14.6 12 22 12 22z"/><circle cx="12" cy="9.5" r="2.5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17l4-7h5l3 7M13 6h3"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    bowl: '<circle cx="12" cy="12" r="11" fill="#FDBA74" stroke="none"/><path d="M5 12.5h14a7 7 0 0 1-14 0z" fill="#fff"/><path d="M9.5 10c0-1.5 1.5-1.5 1.5-3M13.5 10c0-1.5 1.5-1.5 1.5-3"/>'
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ""}</svg>`;
}

render();
