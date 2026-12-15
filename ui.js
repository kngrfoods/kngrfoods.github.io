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
  customer: "Customer"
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
