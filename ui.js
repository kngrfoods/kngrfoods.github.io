// KNGR Foods — common UI helpers (toast, loader, topbar, escape)

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

export const ROLE_LABEL = {
  owner: "Owner",
  admin: "Admin",
  team: "Team",
  delivery: "Delivery",
  restaurant: "Restaurant",
  customer: "Customer",
  none: "No access"
};

export function loadingHTML(text = "Loading…") {
  return `<div class="center-screen"><div class="spinner" aria-hidden="true"></div><p class="muted">${esc(text)}</p></div>`;
}

let toastTimer;
export function toast(msg, type = "ok") {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.className = `toast toast-${type} show`;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

export function brandHTML(sub = "") {
  return `<div class="brand"><img class="brand-logo" src="logo.png" alt="" width="34" height="34"><span>KNGR</span> <span class="brand-k">Foods</span>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
}

export function topbarHTML({ panel, name, role }) {
  return `
  <header class="topbar">
    ${brandHTML(panel)}
    <div class="topbar-right">
      <div class="who">
        <strong>${esc(name || "")}</strong>
        <span class="badge badge-${esc(role)}">${esc(ROLE_LABEL[role] || role)}</span>
      </div>
      <button class="btn btn-ghost btn-sm" data-logout type="button">Logout</button>
    </div>
  </header>`;
}

export function isValidIndianMobile(d) {
  return /^[6-9]\d{9}$/.test(d);
}

export function formatPhone(p) {
  // +917735436363 -> +91 77354 36363
  const d = String(p || "").replace(/^\+91/, "");
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : p;
}

// ---------- Time helpers (restaurant timings) ----------
// "23:00" -> "11:00 PM"
export function to12h(t) {
  if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return "";
  let [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, "0")} ${ap}`;
}

export function minutesOf(t) {
  const [h, m] = String(t || "0:0").split(":").map(Number);
  return h * 60 + m;
}

// Restaurant ippudu open aa? (shop switch ON + timings lopala)
export function isOpenNow(r, now = new Date()) {
  if (!r || r.isOpen === false) return false;
  if (!r.openTime || !r.closeTime) return true;
  const cur = now.getHours() * 60 + now.getMinutes();
  const o = minutesOf(r.openTime), c = minutesOf(r.closeTime);
  return o <= c ? cur >= o && cur < c : cur >= o || cur < c; // raathri dhaati open unna support
}

export function rupees(n) {
  return "₹" + Number(n || 0).toLocaleString("en-IN");
}

// ---------- Delivery areas & categories (defaults; Admin → Home & App lo marchochu) ----------
// Kashinagar nunchi distance list (team ichina pic batti). Admin lo marchochu.
export const DEFAULT_AREAS = [
  { name: "Old Kashinagar", km: 1.1, charge: 20 },
  { name: "New Kashinagar", km: 1.3, charge: 20 },
  { name: "Kashinagar Colony", km: 1.0, charge: 20 },
  { name: "Raipur", km: 1.6, charge: 20 },
  { name: "Khurigan", km: 1.8, charge: 20 },
  { name: "Kaithabadar", km: 3.3, charge: 30 },
  { name: "Kidgam", km: 3.6, charge: 30 },
  { name: "Laxmipur", km: 3.7, charge: 30 },
  { name: "Karatam", km: 3.8, charge: 30 },
  { name: "Idudi", km: 4.2, charge: 40 },
  { name: "Hari Pur", km: 5.2, charge: 50 },
  { name: "Kadomu", km: 5.2, charge: 50 },
  { name: "Budura", km: 5.8, charge: 50 }
];

export const DEFAULT_CATEGORIES = ["Biryani", "Meals", "Fried Rice", "Curry", "Tiffin", "Roti & Curry", "Chinese", "Snacks", "Sweets", "Drinks"];


// ---------- R3: Delivery time slots (Admin → Settings lo marchochu) ----------
export const DEFAULT_SLOTS = {
  lunch:  { on: true, label: "Lunch",  orderFrom: "10:30", orderTo: "13:00", delFrom: "12:30", delTo: "14:00", max: 40 },
  dinner: { on: true, label: "Dinner", orderFrom: "17:00", orderTo: "20:00", delFrom: "19:30", delTo: "21:30", max: 40 }
};
export const SLOT_KEYS = ["lunch", "dinner"];

// Local date "2026-12-16"
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function dayLabel(key) {
  const t = new Date();
  if (key === dateKey(t)) return "Today";
  t.setDate(t.getDate() + 1);
  if (key === dateKey(t)) return "Tomorrow";
  const [y, m, d] = String(key).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
// "Lunch · Today · 12:30 PM – 2:00 PM"
export function slotText(sl) {
  if (!sl) return "ASAP";
  return `${sl.label} · ${dayLabel(sl.date)} · ${to12h(sl.delFrom)} – ${to12h(sl.delTo)}`;
}

// ---------- R4: Trips (prathi slot lo fixed rider trips) ----------
// cut = ee time varaku vachina orders ee trip lo; dep = rider bayaluderu time
export const DEFAULT_TRIPS = {
  lunch:  [{ cut: "12:10", dep: "12:30" }, { cut: "13:00", dep: "13:20" }],
  dinner: [{ cut: "19:10", dep: "19:30" }, { cut: "20:00", dep: "20:20" }]
};
export function hhmm(mins) {
  mins = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}
// Area dooram nunchi travel minutes (approx): km × 3 + 5
export const travelMins = (km) => Math.round(Number(km || 0) * 3 + 5);

// Order ye trip lo padutundhi (slot = {key, date}, trips = settings.trips)
export function tripFor(slot, trips, now = new Date()) {
  const list = (trips && trips[slot.key] && trips[slot.key].length ? trips[slot.key] : DEFAULT_TRIPS[slot.key]) || [];
  if (!list.length) return null;
  const pick = (i) => ({ no: i + 1, dep: list[i].dep, cut: list[i].cut });
  if (slot.date !== dateKey(now)) return pick(0);          // tomorrow pre-order → Trip 1
  const cur = now.getHours() * 60 + now.getMinutes();
  const i = list.findIndex((t) => cur < minutesOf(t.cut));
  return pick(i < 0 ? list.length - 1 : i);
}
// Customer ki chupinche delivery window
export function etaFor(trip, km) {
  if (!trip) return null;
  const from = minutesOf(trip.dep) + travelMins(km);
  return { from: hhmm(from), to: hhmm(from + 15) };
}
export const etaText = (eta) => (eta ? `${to12h(eta.from)} – ${to12h(eta.to)}` : "");

// Rendu GPS points madhya dooram (km)
export function distKm(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
