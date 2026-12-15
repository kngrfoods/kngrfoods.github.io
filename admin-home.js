// KNGR Foods — Admin: Home & App (R2)
// Banners (offers), category order, delivery areas (zones + charges).
// Firestore: settings/home  → customer app vente update avuthundhi.

import { db } from "./firebase.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, toast, rupees, DEFAULT_AREAS, DEFAULT_CATEGORIES } from "./ui.js";
export { DEFAULT_AREAS };
import { getRestaurants } from "./admin-restaurants.js";

const BG = [["yellow", "Yellow"], ["orange", "Orange"], ["dark", "Black"], ["green", "Green"]];

let H = null;          // settings/home data (edit chesthunnadhi)
let editBanner = -1;

export async function renderHomeSettings(view) {
  view.innerHTML = `<div class="card"><div class="skeleton" style="height:220px"></div></div>`;
  try {
    const snap = await getDoc(doc(db, "settings", "home"));
    H = { banners: [], categories: [...DEFAULT_CATEGORIES], areas: DEFAULT_AREAS.map((a) => ({ ...a })), ...(snap.exists() ? snap.data() : {}) };
    if (!H.areas || !H.areas.length) H.areas = DEFAULT_AREAS.map((a) => ({ ...a }));
  } catch (ex) {
    view.innerHTML = `<div class="soon">Load avvaledhu: ${esc(ex.code || ex.message)}</div>`;
    return;
  }
  editBanner = -1;
  view.innerHTML = `
  <div class="grid" style="align-items:start;grid-template-columns:repeat(auto-fit,minmax(340px,1fr))">
    <section class="card stack rise">
      <h2 class="h3">🎯 Home banners (offers)</h2>
      <p class="muted" style="margin:0">Customer app home lo paina slide avuthayi. Restaurant select chesthe "Order now" button vasthundhi.</p>
      <div id="bn-list" class="list"></div>
      <form id="bn-form" class="stack" novalidate style="border-top:1px solid var(--line);padding-top:12px">
        <h3 class="h3" id="bn-form-t">Kotha banner</h3>
        <label class="label" for="bn-tag">Chinna label (optional)</label>
        <input id="bn-tag" class="input" maxlength="20" placeholder="e.g. OFFER, NEW, WEEKEND">
        <label class="label" for="bn-title">Title</label>
        <input id="bn-title" class="input" maxlength="50" placeholder="e.g. Biryani Festival — 10% off" required>
        <label class="label" for="bn-sub">Subtitle (optional)</label>
        <input id="bn-sub" class="input" maxlength="70" placeholder="e.g. Ee Sunday maatrame">
        <div class="row-2">
          <div class="stack"><label class="label" for="bn-bg">Colour</label>
            <select id="bn-bg" class="input">${BG.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>
          <div class="stack"><label class="label" for="bn-rid">Restaurant (optional)</label>
            <select id="bn-rid" class="input"><option value="">— Ledhu —</option>${getRestaurants().map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("")}</select></div>
        </div>
        <label class="label" for="bn-img">Image link (optional — photos tarvatha)</label>
        <input id="bn-img" class="input" type="url" placeholder="https://…">
        <button id="bn-save" class="btn btn-primary btn-block" type="submit">Add banner</button>
        <button id="bn-cancel" class="btn btn-ghost btn-block" type="button" hidden>Cancel</button>
      </form>
    </section>

    <div class="stack">
      <section class="card stack rise d1">
        <h2 class="h3">📂 Categories order</h2>
        <p class="muted" style="margin:0">Customer app lo ee order lo kanipisthayi. Okka line ki okka category. Menu lo leni categories automatic ga hide.</p>
        <label class="sr-only" for="cat-text">Categories</label>
        <textarea id="cat-text" class="input" rows="7" style="padding-top:12px">${esc((H.categories || []).join("\n"))}</textarea>
      </section>

      <section class="card stack rise d2">
        <h2 class="h3">📍 Delivery areas &amp; charges</h2>
        <p class="muted" style="margin:0">Customer area select chesthe ee delivery charge apply avuthundhi (R3 checkout lo).</p>
        <div id="area-rows" class="stack" style="gap:8px"></div>
        <button id="area-add" class="btn btn-ghost btn-sm" type="button">+ Area add cheyi</button>
      </section>

      <button id="home-save" class="btn btn-primary btn-block btn-lg" type="button">💾 Save categories &amp; areas</button>
    </div>
  </div>`;
  paintBanners();
  paintAreas();
  bind();
}

function paintBanners() {
  const el = document.getElementById("bn-list");
  if (!el) return;
  const bs = H.banners || [];
  if (!bs.length) { el.innerHTML = `<div class="soon">Banners levu — app lo default welcome banner kanipisthundhi.</div>`; return; }
  const rs = getRestaurants();
  el.innerHTML = bs.map((b, i) => `
    <div class="list-row ${b.active === false ? "dim" : ""} ${editBanner === i ? "editing" : ""}">
      <div class="meta">
        <span class="bn-chip bn-${esc(b.bg || "yellow")}">${esc(b.tag || "BANNER")}</span>
        <strong>${esc(b.title)}</strong>
        <span class="muted" style="margin:0;font-size:13px">${esc(b.subtitle || "")}${b.rid ? " · → " + esc((rs.find((r) => r.id === b.rid) || {}).name || "restaurant") : ""}</span>
      </div>
      <div class="actions" style="flex-wrap:wrap">
        <button class="btn btn-ghost btn-sm" type="button" data-up="${i}" ${i ? "" : "disabled"} aria-label="Move up">↑</button>
        <button class="btn btn-ghost btn-sm" type="button" data-on="${i}">${b.active === false ? "Show" : "Hide"}</button>
        <button class="btn btn-ghost btn-sm" type="button" data-edit="${i}">Edit</button>
        <button class="btn btn-danger btn-sm" type="button" data-del="${i}">Delete</button>
      </div>
    </div>`).join("");
}

function paintAreas() {
  const el = document.getElementById("area-rows");
  if (!el) return;
  el.innerHTML = `
    <div class="area-grid head"><span>Area</span><span>km</span><span>Charge ₹</span><span></span></div>
    ${H.areas.map((a, i) => `
    <div class="area-grid">
      <input class="input" data-a="name" data-i="${i}" value="${esc(a.name)}" maxlength="30" aria-label="Area name">
      <input class="input" data-a="km" data-i="${i}" type="number" step="0.1" min="0" max="20" value="${esc(a.km)}" aria-label="Distance km">
      <input class="input" data-a="charge" data-i="${i}" type="number" step="1" min="0" max="200" value="${esc(a.charge)}" aria-label="Delivery charge">
      <button class="btn btn-danger btn-sm" type="button" data-adel="${i}" aria-label="Remove ${esc(a.name)}">✕</button>
    </div>`).join("")}`;
}

async function saveHome(msg) {
  await setDoc(doc(db, "settings", "home"), { ...H, updatedAt: serverTimestamp() }, { merge: true });
  toast(msg || "Saved ✓");
}

function bind() {
  const $ = (id) => document.getElementById(id);

  const resetBanner = () => {
    editBanner = -1;
    $("bn-form").reset();
    $("bn-form-t").textContent = "Kotha banner";
    $("bn-save").textContent = "Add banner";
    $("bn-cancel").hidden = true;
    paintBanners();
  };
  $("bn-cancel").addEventListener("click", resetBanner);

  $("bn-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = {
      tag: $("bn-tag").value.trim(),
      title: $("bn-title").value.trim(),
      subtitle: $("bn-sub").value.trim(),
      bg: $("bn-bg").value,
      rid: $("bn-rid").value,
      imageUrl: $("bn-img").value.trim(),
      active: true
    };
    if (b.title.length < 3) return toast("Banner title type cheyandi", "bad");
    if (b.imageUrl && !/^https:\/\//.test(b.imageUrl)) return toast("Image link https:// tho start avvali", "bad");
    if (editBanner >= 0) { b.active = H.banners[editBanner].active; H.banners[editBanner] = b; }
    else H.banners = [...(H.banners || []), b];
    try { await saveHome(editBanner >= 0 ? "Banner update ayyindhi" : "Banner add ayyindhi"); resetBanner(); }
    catch (ex) { toast("Save avvaledhu: " + (ex.code || ex.message), "bad"); }
  });

  $("bn-list").addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    const i = Number(t.dataset.up ?? t.dataset.on ?? t.dataset.edit ?? t.dataset.del);
    const bs = H.banners;
    if (t.dataset.edit !== undefined) {
      const b = bs[i];
      editBanner = i;
      $("bn-tag").value = b.tag || ""; $("bn-title").value = b.title || ""; $("bn-sub").value = b.subtitle || "";
      $("bn-bg").value = b.bg || "yellow"; $("bn-rid").value = b.rid || ""; $("bn-img").value = b.imageUrl || "";
      $("bn-form-t").textContent = "Edit banner"; $("bn-save").textContent = "Save changes"; $("bn-cancel").hidden = false;
      paintBanners();
      $("bn-form").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (t.dataset.up !== undefined && i > 0) [bs[i - 1], bs[i]] = [bs[i], bs[i - 1]];
    if (t.dataset.on !== undefined) bs[i].active = bs[i].active === false;
    if (t.dataset.del !== undefined) { if (!window.confirm("Ee banner delete cheyala?")) return; bs.splice(i, 1); if (editBanner === i) resetBanner(); }
    try { await saveHome(); paintBanners(); } catch (ex) { toast("Save avvaledhu: " + (ex.code || ex.message), "bad"); }
  });

  $("area-rows").addEventListener("input", (e) => {
    const inp = e.target.closest("[data-a]");
    if (!inp) return;
    const a = H.areas[Number(inp.dataset.i)];
    a[inp.dataset.a] = inp.dataset.a === "name" ? inp.value : Number(inp.value);
  });
  $("area-rows").addEventListener("click", (e) => {
    const b = e.target.closest("[data-adel]");
    if (!b) return;
    H.areas.splice(Number(b.dataset.adel), 1);
    paintAreas();
  });
  $("area-add").addEventListener("click", () => { H.areas.push({ name: "", km: 1, charge: 20 }); paintAreas(); });

  $("home-save").addEventListener("click", async () => {
    H.categories = $("cat-text").value.split("\n").map((c) => c.trim()).filter(Boolean).slice(0, 30);
    H.areas = H.areas.filter((a) => a.name && a.name.trim()).map((a) => ({ name: a.name.trim(), km: Number(a.km) || 0, charge: Math.max(0, Math.round(Number(a.charge) || 0)) }));
    try { await saveHome("Categories & areas saved ✓"); paintAreas(); }
    catch (ex) { toast("Save avvaledhu: " + (ex.code || ex.message), "bad"); }
  });
}

export const fmtCharge = (n) => (Number(n) ? rupees(n) : "Free");
