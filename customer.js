// KNGR Foods — Customer app (Part 2)
// Home → Restaurant menu → Cart → COD order → Live tracking. My orders, Profile.
// Login kevalam order pettetappudu maatrame adugutham (browse cheyadaniki login avasaram ledhu).

import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, collectionGroup, doc, getDoc, setDoc, addDoc, updateDoc, onSnapshot, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { renderLogin, phoneOf } from "./auth.js";
import { esc, toast, to12h, isOpenNow, rupees, formatPhone, loadingHTML, DEFAULT_AREAS } from "./ui.js";
import { DEFAULT_SETTINGS } from "./admin-settings.js";

const root = document.getElementById("app");

// ---------------------------------------------------------------------
// State
// ---------------------------------------------------------------------
const S = {
  user: null,
  profile: null,          // users/{uid}
  settings: { ...DEFAULT_SETTINGS },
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

function bill() {
  const lines = cartLines();
  const itemTotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
  const s = S.settings;
  const freeDel = s.freeDeliveryAbove > 0 && itemTotal >= s.freeDeliveryAbove;
  const deliveryCharge = lines.length ? (freeDel ? 0 : Number(s.deliveryCharge || 0)) : 0;
  return { lines, itemTotal, deliveryCharge, freeDel, total: itemTotal + deliveryCharge };
}

// ---------------------------------------------------------------------
// Data (realtime)
// ---------------------------------------------------------------------
onSnapshot(doc(db, "settings", "app"), (d) => {
  S.settings = { ...DEFAULT_SETTINGS, ...(d.exists() ? d.data() : {}) };
  refresh();
}, () => {});

onSnapshot(doc(db, "settings", "home"), (d) => {
  S.home = { banners: [], categories: [], areas: DEFAULT_AREAS, ...(d.exists() ? d.data() : {}) };
  if (!S.home.areas || !S.home.areas.length) S.home.areas = DEFAULT_AREAS;
  refresh();
}, () => { S.home.areas = DEFAULT_AREAS; });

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
// Router: #/  #/r/<id>  #/cart  #/orders  #/order/<id>  #/profile  #/login/<next>
// ---------------------------------------------------------------------
function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  return { name: parts[0] || "home", arg: parts.slice(1).join("/") };
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

let lastRoute = "";
let authReady = false;
function guestOK() { try { return sessionStorage.getItem("kngr_guest") === "1"; } catch (_) { return false; } }

function render() {
  const r = route();
  if (unsubTrack && r.name !== "order") { unsubTrack(); unsubTrack = null; }
  lastRoute = r.name + "/" + r.arg;
  if (!authReady) { root.innerHTML = loadingHTML(); return; }
  if (r.name === "login") return renderLoginRoute(r.arg);
  if (!S.user && !guestOK()) return renderWelcomeLogin();
  shell();
  const screen = document.getElementById("screen");
  if (r.name === "r") renderRestaurant(screen, r.arg);
  else if (r.name === "cart") renderCart(screen);
  else if (r.name === "orders") renderOrders(screen);
  else if (r.name === "order") renderTrack(screen, r.arg);
  else if (r.name === "profile") renderProfile(screen);
  else renderHome(screen);
  paintCartBar();
  paintNav(r.name);
}

// Data marinappudu: current screen ni malli chupistham (cart form lo type chesindhi poakunda)
function refresh() {
  const r = route();
  if (r.name === "login" || !authReady || (!S.user && !guestOK())) return;
  if (!document.getElementById("screen")) return render();
  if (r.name === "cart") { paintCartLines(); paintBill(); paintCartBar(); return; }
  if (r.name === "profile" || r.name === "order") { paintCartBar(); return; }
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
    const on = a.dataset.nav === name || (name === "order" && a.dataset.nav === "orders") || (name === "r" && a.dataset.nav === "home");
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
  if (!n || r === "cart" || r === "order") { bar.hidden = true; return; }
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
const openRest = (rid) => { const r = S.restaurants.find((x) => x.id === rid); return r && isOpenNow(r); };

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
    ${bannersHTML()}
    <section class="rise d1" aria-label="Categories">
      <h2 class="c-h">What are you craving?</h2>
      <div id="cats" class="chips"></div>
    </section>
    ${specials.length ? hScroll("🔥 Today's Special", specials.slice(0, 12).map(foodCard).join(""), "d2") : ""}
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
  const open = r && isOpenNow(r);
  return `
  <a class="f-card ${open ? "" : "closed"}" href="#/r/${esc(it.rid)}">
    ${thumb(it.name, it.imageUrl, "f-img")}
    <div class="f-body">
      <div class="row" style="gap:6px;align-items:flex-start"><span class="veg-mark ${it.veg ? "" : "nonveg"}" style="margin-top:3px"></span><strong class="f-name">${esc(it.name)}</strong></div>
      <div class="f-sub">${esc(r ? r.name : "")}${open ? "" : " · Closed"}</div>
      <div class="row" style="justify-content:space-between"><span class="price">${rupees(it.price)}</span>${it.bestseller ? '<span class="tag-best">★ Bestseller</span>' : ""}</div>
    </div>
  </a>`;
}

function featuredCard(r) {
  const open = isOpenNow(r);
  const fee = deliveryFee();
  return `
  <a class="rf-card ${open ? "" : "closed"}" href="#/r/${esc(r.id)}">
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
  return r.rating ? `<span class="rating">★ ${Number(r.rating).toFixed(1)}</span>` : `<span class="rating new">NEW</span>`;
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
  else list = [...list].sort((a, b) => Number(isOpenNow(b)) - Number(isOpenNow(a)) || Number(!!b.popular) - Number(!!a.popular) || a.name.localeCompare(b.name));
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
    <a class="r-card ${open ? "" : "closed"}" href="#/r/${esc(r.id)}" style="animation-delay:${Math.min(n, 8) * 0.04}s">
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
    ${open ? "" : `<div class="notice">Ee restaurant ippudu closed. Menu chudochu, kani order ${r.isOpen === false ? "ivvala" : to12h(r.openTime) + " tarvatha"} maatrame.</div>`}
    <div class="row gap">
      <button id="veg-only-r" type="button" class="chip ${S.vegOnly ? "on" : ""}" aria-pressed="${S.vegOnly}">🟢 Veg only</button>
    </div>
    <div id="menu-list">
      ${!S.loaded.m ? '<div class="skeleton" style="height:80px"></div>' :
        !its.length ? '<div class="soon">Menu inka add avvaledhu.</div>' : `
        ${best.length ? `<h2 class="cat-title">★ Bestsellers &amp; Specials</h2>${best.map((it) => itemRow(it, open)).join("")}` : ""}
        ${catKeys.map((cat) => `<h2 class="cat-title">${esc(cat)}</h2>${groups[cat].map((it) => itemRow(it, open)).join("")}`).join("")}`}
    </div>
  </div>`;

  document.getElementById("veg-only-r").addEventListener("click", () => { S.vegOnly = !S.vegOnly; render(); });
  document.getElementById("menu-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-add],[data-inc],[data-dec]");
    if (!b) return;
    const id = b.dataset.add || b.dataset.inc || b.dataset.dec;
    const it = S.items.find((x) => x.id === id && x.rid === rid);
    if (!it) return;
    const cur = cart.rid === rid ? (cart.items[id] || 0) : 0;
    setQty(it, b.dataset.dec ? cur - 1 : cur + 1);
    // Same item rendu sections lo unte (Bestsellers + category) rendu update
    document.querySelectorAll(`.m-row[data-item="${CSS.escape(id)}"]`).forEach((row) => { row.outerHTML = itemRow(it, open); });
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
      <strong style="font-size:16px">${esc(it.name)}</strong>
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
// CART + CHECKOUT
// ---------------------------------------------------------------------
function renderCart(el) {
  const p = S.profile || {};
  el.innerHTML = `
  <header class="c-head rise">
    <div class="row" style="gap:10px"><a class="icon-btn" href="#/" aria-label="Back">${icon("back")}</a><h1 class="h2" style="margin:0">Your cart</h1></div>
  </header>
  <div class="c-pad stack">
    <section id="cart-lines" class="card stack rise"></section>
    <section id="cart-bill" class="card rise d1"></section>

    <form id="co-form" class="card stack rise d2" novalidate>
      <h2 class="h3">Delivery details</h2>
      <label class="label" for="co-name">Mee peru</label>
      <input id="co-name" class="input" maxlength="40" autocomplete="name" value="${esc(p.name || "")}" required>
      <label class="label" for="co-addr">Address (house / street)</label>
      <textarea id="co-addr" class="input" rows="2" maxlength="160" autocomplete="street-address" required style="padding-top:12px;min-height:72px">${esc(p.address || "")}</textarea>
      <label class="label" for="co-land">Landmark</label>
      <input id="co-land" class="input" maxlength="60" placeholder="e.g. Temple daggara" value="${esc(p.landmark || "")}">
      <label class="label" for="co-note">Restaurant ki note (optional)</label>
      <input id="co-note" class="input" maxlength="100" placeholder="e.g. Less spicy">
      <span class="label">Payment</span>
      <div class="pay-opt on">${icon("cash")}<div><strong>Cash on delivery</strong><div class="muted" style="margin:0;font-size:13px">Delivery appudu cash / UPI ivvandi</div></div></div>
      <div class="pay-opt off" aria-disabled="true">${icon("card")}<div><strong>Online payment</strong><div class="muted" style="margin:0;font-size:13px">Twaralo vasthundhi</div></div></div>
      <button id="co-place" class="btn btn-primary btn-block btn-lg" type="submit">Place order</button>
      <p id="co-err" class="err" role="alert"></p>
      <p class="muted" style="margin:0;font-size:12px">Order pettaka restaurant confirm chesthundhi. Status ee app lo live ga kanipisthundhi.</p>
    </form>
  </div>`;
  paintCartLines();
  paintBill();
  bindCheckout();
}

function paintCartLines() {
  const el = document.getElementById("cart-lines");
  if (!el) return;
  const lines = cartLines();
  const form = document.getElementById("co-form");
  if (!lines.length) {
    el.innerHTML = `<div class="soon" style="border:0">Cart khaali ga undhi.<br><a class="btn btn-primary" href="#/" style="margin-top:12px">Restaurants chudandi</a></div>`;
    if (form) form.hidden = true;
    const billEl = document.getElementById("cart-bill");
    if (billEl) billEl.hidden = true;
    return;
  }
  if (form) form.hidden = false;
  const r = S.restaurants.find((x) => x.id === cart.rid);
  el.innerHTML = `
    <div class="row" style="justify-content:space-between">
      <div><div class="h3" style="margin:0">${esc(r ? r.name : "")}</div>
      <div class="muted" style="margin:0;font-size:13px">${r && isOpenNow(r) ? "Open now" : "Ippudu closed"}</div></div>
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
    paintBill();
  };
}

function paintBill() {
  const el = document.getElementById("cart-bill");
  if (!el) return;
  const b = bill();
  if (!b.lines.length) { el.hidden = true; return; }
  el.hidden = false;
  const s = S.settings;
  const short = s.minOrder > 0 && b.itemTotal < s.minOrder ? s.minOrder - b.itemTotal : 0;
  const freeGap = s.freeDeliveryAbove > 0 && !b.freeDel ? s.freeDeliveryAbove - b.itemTotal : 0;
  el.innerHTML = `
    <h2 class="h3">Bill details</h2>
    <div class="bill-row"><span>Item total</span><span>${rupees(b.itemTotal)}</span></div>
    <div class="bill-row"><span>Delivery charge</span><span>${b.freeDel ? '<s class="muted">' + rupees(s.deliveryCharge) + "</s> FREE" : rupees(b.deliveryCharge)}</span></div>
    <div class="bill-row total"><span>To pay</span><span>${rupees(b.total)}</span></div>
    ${freeGap > 0 ? `<p class="hint-ok">${rupees(freeGap)} inka add chesthe delivery FREE!</p>` : ""}
    ${short ? `<p class="err" style="margin:8px 0 0">Minimum order ${rupees(s.minOrder)}. Inka ${rupees(short)} add cheyandi.</p>` : ""}`;
}

function checkoutProblem() {
  const b = bill();
  const s = S.settings;
  const r = S.restaurants.find((x) => x.id === cart.rid);
  if (!b.lines.length) return "Cart khaali ga undhi.";
  if (s.acceptingOrders === false) return s.closedMessage;
  if (!r) return "Restaurant dorakaledhu.";
  if (!isOpenNow(r)) return `${r.name} ippudu closed. ${r.isOpen === false ? "" : to12h(r.openTime) + " tarvatha try cheyandi."}`;
  if (b.lines.some((l) => l.available === false)) return "Out of stock items cart nunchi teeseyandi.";
  if (s.minOrder > 0 && b.itemTotal < s.minOrder) return `Minimum order ${rupees(s.minOrder)}.`;
  if (s.codLimit > 0 && b.total > s.codLimit) return `Cash on delivery limit ${rupees(s.codLimit)}. Konni items thagginchandi.`;
  return "";
}

function bindCheckout() {
  const form = document.getElementById("co-form");
  if (!form) return;
  const $ = (id) => document.getElementById(id);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = (m) => { $("co-err").textContent = m || ""; };
    err("");
    const name = $("co-name").value.trim();
    const address = $("co-addr").value.trim();
    const landmark = $("co-land").value.trim();
    const note = $("co-note").value.trim();
    const problem = checkoutProblem();
    if (problem) return err(problem);
    if (name.length < 2) return err("Mee peru type cheyandi.");
    if (address.length < 6) return err("Delivery address poorthiga ivvandi.");

    // Login lekapothe: details save chesi, login ki pampisthamu, malli ikkadike vasthamu
    if (!S.user) {
      pendingDetails = { name, address, landmark };
      S.profile = { ...(S.profile || {}), ...pendingDetails };
      toast("Order pettadaniki login avvandi");
      location.hash = "#/login/cart";
      return;
    }

    const btn = $("co-place");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner spinner-sm" aria-hidden="true"></span> Placing order…';
    try {
      const b = bill();
      const r = S.restaurants.find((x) => x.id === cart.rid);
      const phone = phoneOf(S.user);
      await setDoc(doc(db, "users", S.user.uid), { name, phone, address, landmark, updatedAt: serverTimestamp() }, { merge: true });
      S.profile = { ...(S.profile || {}), name, phone, address, landmark };
      const ref = await addDoc(collection(db, "orders"), {
        orderNo: orderNo(),
        uid: S.user.uid,
        phone,
        customerName: name,
        address,
        landmark,
        note,
        restaurantId: r.id,
        restaurantName: r.name,
        restaurantPhone: r.phone || "",
        items: b.lines.map((l) => ({ id: l.id, name: l.name, price: l.price, qty: l.qty, veg: !!l.veg })),
        itemTotal: b.itemTotal,
        deliveryCharge: b.deliveryCharge,
        total: b.total,
        paymentMethod: "cod",
        paymentStatus: "pending",
        status: "placed",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      clearCart();
      toast("Order placed! 🎉");
      location.hash = "#/order/" + ref.id;
    } catch (ex) {
      console.error(ex);
      err("Order save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (Firestore rules Publish chesara?)" : ex.code || ex.message));
      btn.disabled = false;
      btn.textContent = "Place order";
    }
  });
}

function orderNo() {
  // e.g. 1215-4821 (month-day + random)
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${Math.floor(1000 + Math.random() * 9000)}`;
}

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
  unsubTrack = onSnapshot(doc(db, "orders", id), (d) => {
    const box = document.getElementById("track");
    if (!box) return;
    if (!d.exists()) { box.innerHTML = `<div class="soon">Order dorakaledhu.</div>`; return; }
    paintTrack(box, { id: d.id, ...d.data() });
  }, (ex) => {
    const box = document.getElementById("track");
    if (box) box.innerHTML = `<div class="soon">Order load avvaledhu (${esc(ex.code || ex.message)}).</div>`;
  });
}

function paintTrack(box, o) {
  const st = STATUS[o.status] || { title: o.status, sub: "" };
  const bad = o.status === "rejected" || o.status === "cancelled";
  const support = S.settings.supportPhone;
  box.innerHTML = `
  <div class="stack">
    <section class="card ${bad ? "" : "card-dark"} rise">
      ${bad ? "" : `<p class="muted" style="margin:0"><span class="live-dot"></span>&nbsp; Live · #${esc(o.orderNo || "")}</p>`}
      <h2 class="h1" style="margin:6px 0 2px">${esc(st.title)}</h2>
      <p class="muted" style="margin:0">${esc(st.sub)}</p>
      ${o.prepMins && ["accepted", "cooking"].includes(o.status) ? `<p class="muted" style="margin:6px 0 0">⏱ Approx ${Number(o.prepMins)} min lo food ready</p>` : ""}
      ${o.rejectReason || o.cancelReason ? `<p class="muted" style="margin:6px 0 0">Reason: ${esc(o.rejectReason || o.cancelReason)}</p>` : ""}
      ${bad ? "" : progressHTML(o.status, true)}
    </section>

    <section class="card rise d1">
      <div class="h3">${esc(o.restaurantName)}</div>
      ${o.items.map((i) => `<div class="bill-row"><span><span class="veg-mark ${i.veg ? "" : "nonveg"}" style="display:inline-flex;vertical-align:-2px;margin-right:6px"></span>${esc(i.name)} × ${i.qty}</span><span>${rupees(i.price * i.qty)}</span></div>`).join("")}
      <div class="bill-row"><span>Delivery charge</span><span>${o.deliveryCharge ? rupees(o.deliveryCharge) : "FREE"}</span></div>
      <div class="bill-row total"><span>${o.paymentMethod === "cod" ? "Cash on delivery" : "Paid"}</span><span>${rupees(o.total)}</span></div>
    </section>

    ${o.assignedName && ["ready", "picked_up"].includes(o.status) ? `
    <section class="card rise d1 row" style="justify-content:space-between;gap:10px">
      <div><div class="muted" style="margin:0;font-size:13px">Delivery partner</div><div class="h3" style="margin:0">🛵 ${esc(o.assignedName)}</div></div>
      ${o.assignedPhone ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(o.assignedPhone)}">${icon("phone")} Call</a>` : ""}
    </section>` : ""}

    <section class="card rise d2">
      <div class="h3">Delivery to</div>
      <p class="muted" style="margin:0">${esc(o.customerName)} · ${esc(formatPhone(o.phone))}<br>${esc(o.address)}${o.landmark ? "<br>Landmark: " + esc(o.landmark) : ""}</p>
      ${o.note ? `<p class="muted" style="margin:8px 0 0">Note: ${esc(o.note)}</p>` : ""}
    </section>

    <div class="row gap">
      ${support ? `<a class="btn btn-ghost" href="tel:${esc(support)}">${icon("phone")} Help / Call</a>` : ""}
      ${o.status === "placed" ? `<button id="cancel-order" class="btn btn-danger" type="button">Cancel order</button>` : ""}
      <a class="btn btn-ghost" href="#/">Home</a>
    </div>
  </div>`;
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
        <a class="card hover rise" style="text-decoration:none;color:inherit;animation-delay:${Math.min(n, 6) * 0.05}s" href="#/order/${esc(o.id)}">
          <div class="row" style="justify-content:space-between;gap:10px">
            <div><div class="h3" style="margin:0">${esc(o.restaurantName)}</div>
            <div class="muted" style="margin:0;font-size:13px">#${esc(o.orderNo || "")} · ${esc(when)}</div></div>
            <span class="badge ${active ? "badge-restaurant" : o.status === "delivered" ? "badge-delivery" : "badge-off"}">${active ? "● " : ""}${esc(st.title)}</span>
          </div>
          <p class="muted" style="margin:8px 0 0">${esc(o.items.map((i) => `${i.name} × ${i.qty}`).join(", "))}</p>
          <div class="price" style="margin-top:4px">${rupees(o.total)}</div>
        </a>`;
      }).join("")}
  </div>`;
}

// ---------------------------------------------------------------------
// PROFILE
// ---------------------------------------------------------------------
function renderProfile(el) {
  const p = S.profile || {};
  el.innerHTML = `
  <header class="c-head"><h1 class="h2" style="margin:0">Profile</h1></header>
  <div class="c-pad stack">
    ${!S.user ? `<div class="soon">Login ayithe mee address save avuthundhi, orders track cheyochu.<br><a class="btn btn-primary" style="margin-top:12px" href="#/login/profile">Login</a></div>` : `
    <section class="card card-dark rise">
      <p class="muted" style="margin:0">Namaskaram 👋</p>
      <h2 class="h1" style="margin:4px 0">${esc(p.name || "Friend")}</h2>
      <p class="muted" style="margin:0">${esc(formatPhone(phoneOf(S.user)))}</p>
    </section>
    <form id="pf" class="card stack rise d1" novalidate>
      <h2 class="h3">Saved details</h2>
      <label class="label" for="pf-name">Peru</label>
      <input id="pf-name" class="input" maxlength="40" value="${esc(p.name || "")}">
      <label class="label" for="pf-addr">Address</label>
      <textarea id="pf-addr" class="input" rows="2" maxlength="160" style="padding-top:12px;min-height:72px">${esc(p.address || "")}</textarea>
      <label class="label" for="pf-land">Landmark</label>
      <input id="pf-land" class="input" maxlength="60" value="${esc(p.landmark || "")}">
      <button class="btn btn-primary btn-block" type="submit">Save</button>
    </form>
    <button id="pf-out" class="btn btn-ghost btn-block" type="button">Logout</button>`}
    ${S.settings.supportPhone ? `<a class="btn btn-ghost btn-block" href="tel:${esc(S.settings.supportPhone)}">${icon("phone")} KNGR Foods support</a>` : ""}
  </div>`;
  const f = document.getElementById("pf");
  if (f) f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("pf-name").value.trim();
    if (name.length < 2) return toast("Peru type cheyandi", "bad");
    const data = { name, phone: phoneOf(S.user), address: document.getElementById("pf-addr").value.trim(), landmark: document.getElementById("pf-land").value.trim(), updatedAt: serverTimestamp() };
    try {
      await setDoc(doc(db, "users", S.user.uid), data, { merge: true });
      S.profile = { ...p, ...data };
      toast("Saved ✓");
      render();
    } catch (ex) { toast("Save avvaledhu: " + (ex.code || ex.message), "bad"); }
  });
  const out = document.getElementById("pf-out");
  if (out) out.addEventListener("click", () => signOut(auth));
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
