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
  return `<div class="brand"><span class="brand-k">KNGR</span> Foods${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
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

function minutesOf(t) {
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
