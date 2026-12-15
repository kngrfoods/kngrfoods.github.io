// KNGR Foods — Admin: Restaurants & Menu (Part 1)
// Restaurants add/edit/remove, shop open/close, menu items (price, veg/non-veg, category, stock).

import { db } from "./firebase.js";
import {
  collection, doc, addDoc, updateDoc, getDocs, onSnapshot, query, orderBy, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, toast, to12h, isOpenNow, rupees, isValidIndianMobile } from "./ui.js";

const CATEGORIES = ["Biryani", "Fried Rice", "Meals", "Tiffin", "Roti & Curry", "Chinese", "Starters", "Snacks", "Sweets", "Drinks"];

let restaurants = [];
let onChange = () => {};
let view = null;            // <section id="view">
let mode = "list";          // "list" | "menu"
let selId = null;           // menu chuse restaurant
let editRestId = null;
let menu = [];
let unsubMenu = null;
let editItemId = null;

export const getRestaurants = () => restaurants;

// Admin open ayyinappudu okkasari: restaurants list realtime ga vintu untundhi
export function startRestaurants(cb) {
  onChange = cb || onChange;
  onSnapshot(
    query(collection(db, "restaurants"), orderBy("name")),
    (snap) => {
      restaurants = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onChange();
      if (view && document.body.contains(view)) {
        if (mode === "list") paintRestList();
        else paintMenuHeader();
      }
    },
    (ex) => toast("Restaurants load avvaledhu: " + (ex.code || ex.message), "bad")
  );
}

export function renderRestaurants(el) {
  view = el;
  if (mode === "menu" && selId && restaurants.some((r) => r.id === selId)) renderMenuPage();
  else renderListPage();
}

// =====================================================================
// Restaurants list
// =====================================================================
function renderListPage() {
  mode = "list";
  stopMenu();
  view.innerHTML = `
  <div class="grid" style="align-items:start">
    <form id="r-form" class="card stack rise" novalidate>
      <h2 class="h3" id="r-form-title">Kotha restaurant</h2>
      <label class="label" for="r-name">Restaurant peru</label>
      <input id="r-name" class="input" maxlength="50" placeholder="e.g. Ganesh Restaurant" required>
      <label class="label" for="r-phone">Phone (order confirm call kosam)</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="r-phone" class="input" type="tel" inputmode="numeric" maxlength="10" placeholder="10-digit number"></div>
      <label class="label" for="r-area">Area / address</label>
      <input id="r-area" class="input" maxlength="80" placeholder="e.g. Main Road, Kashinagar">
      <div class="row-2">
        <div class="stack"><label class="label" for="r-open">Open</label><input id="r-open" class="input" type="time" value="11:00"></div>
        <div class="stack"><label class="label" for="r-close">Close</label><input id="r-close" class="input" type="time" value="23:00"></div>
      </div>
      <label class="label" for="r-tag">Tagline (cards lo kanipisthundhi)</label>
      <input id="r-tag" class="input" maxlength="60" placeholder="e.g. Biryani · Chinese · Family restaurant">
      <div class="row-2">
        <div class="stack"><label class="label" for="r-comm">Commission %</label>
          <input id="r-comm" class="input" type="number" inputmode="numeric" min="0" max="50" step="1" value="10"></div>
        <div class="stack"><label class="label" for="r-prep">Avg prep time (min)</label>
          <input id="r-prep" class="input" type="number" inputmode="numeric" min="5" max="90" step="5" value="20"></div>
      </div>
      <fieldset class="slot-box">
        <legend><b>Delivery slots</b> (ee restaurant ki)</legend>
        <div class="row-2">
          <label class="check"><input id="r-sl-lunch" type="checkbox" checked> Lunch</label>
          <label class="check"><input id="r-sl-dinner" type="checkbox" checked> Dinner</label>
        </div>
        <div class="row-2">
          <div class="stack"><label class="label" for="r-lunch-last">Lunch last order</label><input id="r-lunch-last" class="input" type="time"></div>
          <div class="stack"><label class="label" for="r-dinner-last">Dinner last order</label><input id="r-dinner-last" class="input" type="time"></div>
        </div>
        <p class="muted" style="margin:0;font-size:12px">Khaali ga vadilesthe Settings lo time vasthundhi.</p>
      </fieldset>
      <label class="check"><input id="r-feat" type="checkbox"> ⭐ Featured (home lo paina)</label>
      <label class="check"><input id="r-pop" type="checkbox"> 🔥 Popular badge</label>
      <details class="more">
        <summary>Photos (links — optional)</summary>
        <label class="label" for="r-logo">Logo image link</label>
        <input id="r-logo" class="input" type="url" placeholder="https://…">
        <label class="label" for="r-cover">Cover photo link</label>
        <input id="r-cover" class="input" type="url" placeholder="https://…">
      </details>
      <button id="r-save" class="btn btn-primary btn-block" type="submit">Add restaurant</button>
      <button id="r-cancel" class="btn btn-ghost btn-block" type="button" hidden>Cancel</button>
      <p id="r-err" class="err" role="alert"></p>
    </form>
    <div class="stack rise d1">
      <h2 class="h3">Restaurants <span class="muted" id="r-count"></span></h2>
      <div id="r-list" class="list"></div>
    </div>
  </div>`;
  bindRestForm();
  paintRestList();
}

function paintRestList() {
  const list = document.getElementById("r-list");
  if (!list) return;
  document.getElementById("r-count").textContent = `(${restaurants.length})`;
  if (!restaurants.length) {
    list.innerHTML = `<div class="soon">Inka restaurants add cheyaledhu. Pakkana form lo first restaurant add cheyandi.</div>`;
    return;
  }
  list.innerHTML = restaurants.map((r) => {
    const open = isOpenNow(r);
    const shopOn = r.isOpen !== false;
    return `
    <div class="list-row ${editRestId === r.id ? "editing" : ""}">
      <div class="meta">
        <strong>${esc(r.name)}</strong>
        <span class="muted" style="margin:0">${esc(to12h(r.openTime))} – ${esc(to12h(r.closeTime))}${r.area ? " · " + esc(r.area) : ""}</span>
        <span>
          ${open ? '<span class="badge badge-delivery">● Open now</span>' : '<span class="badge badge-off">Closed</span>'}
          ${shopOn ? "" : '<span class="badge badge-off">Shop OFF</span>'}
          <span class="badge">${Number(r.commission || 0)}% commission</span>
          ${r.featured ? '<span class="badge badge-restaurant">⭐ Featured</span>' : ""}
          ${r.popular ? '<span class="badge badge-restaurant">🔥 Popular</span>' : ""}
          ${r.slotLunch === false ? '<span class="badge badge-off">No lunch</span>' : ""}
          ${r.slotDinner === false ? '<span class="badge badge-off">No dinner</span>' : ""}
        </span>
      </div>
      <div class="actions" style="flex-wrap:wrap">
        <button class="btn btn-primary btn-sm" type="button" data-menu="${esc(r.id)}">Menu</button>
        <button class="btn ${shopOn ? "btn-ghost" : "btn-ok"} btn-sm" type="button" data-shop="${esc(r.id)}">${shopOn ? "Shop OFF cheyi" : "Shop ON cheyi"}</button>
        <button class="btn btn-ghost btn-sm" type="button" data-edit="${esc(r.id)}">Edit</button>
        <button class="btn btn-danger btn-sm" type="button" data-del="${esc(r.id)}">Remove</button>
      </div>
    </div>`;
  }).join("");
}

function bindRestForm() {
  const $ = (id) => document.getElementById(id);
  const err = (m) => { $("r-err").textContent = m || ""; };
  $("r-phone").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });

  const resetForm = () => {
    editRestId = null;
    $("r-form").reset();
    $("r-open").value = "11:00";
    $("r-close").value = "23:00";
    $("r-comm").value = "10";
    $("r-prep").value = "20";
    $("r-form-title").textContent = "Kotha restaurant";
    $("r-save").textContent = "Add restaurant";
    $("r-cancel").hidden = true;
    err("");
    paintRestList();
  };

  $("r-cancel").addEventListener("click", resetForm);

  $("r-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const data = {
      name: $("r-name").value.trim(),
      phone: $("r-phone").value.trim(),
      area: $("r-area").value.trim(),
      openTime: $("r-open").value,
      closeTime: $("r-close").value,
      commission: Number($("r-comm").value || 0),
      tagline: $("r-tag").value.trim(),
      prepMins: Math.round(Number($("r-prep").value || 20)),
      featured: $("r-feat").checked,
      popular: $("r-pop").checked,
      logoUrl: $("r-logo").value.trim(),
      coverUrl: $("r-cover").value.trim(),
      slotLunch: $("r-sl-lunch").checked,
      slotDinner: $("r-sl-dinner").checked,
      lunchLast: $("r-lunch-last").value || "",
      dinnerLast: $("r-dinner-last").value || ""
    };
    if (data.name.length < 2) return err("Restaurant peru type cheyandi.");
    if (data.phone && !isValidIndianMobile(data.phone)) return err("Phone number 10 digits undali (leka khaali ga vadileyandi).");
    if (!data.openTime || !data.closeTime) return err("Open, close timings ivvandi.");
    if (!(data.commission >= 0 && data.commission <= 50)) return err("Commission 0–50 madhya undali.");
    if (!(data.prepMins >= 5 && data.prepMins <= 90)) return err("Prep time 5–90 min madhya undali.");
    if ([data.logoUrl, data.coverUrl].some((u) => u && !/^https:\/\//.test(u))) return err("Photo links https:// tho start avvali.");
    data.phone = data.phone ? "+91" + data.phone : "";

    const btn = $("r-save");
    btn.disabled = true;
    try {
      if (editRestId) {
        await updateDoc(doc(db, "restaurants", editRestId), { ...data, updatedAt: serverTimestamp() });
        toast(`${data.name} update ayyindhi`);
      } else {
        await addDoc(collection(db, "restaurants"), { ...data, isOpen: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        toast(`${data.name} add ayyindhi`);
      }
      resetForm();
    } catch (ex) {
      console.error(ex);
      err("Save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (Firestore rules Publish chesara?)" : ex.code || ex.message));
    } finally {
      btn.disabled = false;
    }
  });

  $("r-list").addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const id = b.dataset.menu || b.dataset.shop || b.dataset.edit || b.dataset.del;
    const r = restaurants.find((x) => x.id === id);
    if (!r) return;
    try {
      if (b.dataset.menu) {
        selId = r.id;
        renderMenuPage();
      } else if (b.dataset.shop) {
        const on = r.isOpen === false;
        await updateDoc(doc(db, "restaurants", r.id), { isOpen: on, updatedAt: serverTimestamp() });
        toast(on ? `${r.name}: Shop ON` : `${r.name}: Shop OFF (orders raavu)`);
      } else if (b.dataset.edit) {
        editRestId = r.id;
        $("r-name").value = r.name || "";
        $("r-phone").value = (r.phone || "").replace(/^\+91/, "");
        $("r-area").value = r.area || "";
        $("r-open").value = r.openTime || "11:00";
        $("r-close").value = r.closeTime || "23:00";
        $("r-comm").value = Number(r.commission || 0);
        $("r-tag").value = r.tagline || "";
        $("r-prep").value = Number(r.prepMins || 20);
        $("r-feat").checked = !!r.featured;
        $("r-pop").checked = !!r.popular;
        $("r-logo").value = r.logoUrl || "";
        $("r-cover").value = r.coverUrl || "";
        $("r-sl-lunch").checked = r.slotLunch !== false;
        $("r-sl-dinner").checked = r.slotDinner !== false;
        $("r-lunch-last").value = r.lunchLast || "";
        $("r-dinner-last").value = r.dinnerLast || "";
        $("r-form-title").textContent = "Edit: " + r.name;
        $("r-save").textContent = "Save changes";
        $("r-cancel").hidden = false;
        paintRestList();
        $("r-form").scrollIntoView({ behavior: "smooth", block: "start" });
        $("r-name").focus();
      } else if (b.dataset.del) {
        if (!window.confirm(`${r.name} ni, daani menu motham remove cheyala? Idhi undo avvadhu.`)) return;
        const items = await getDocs(collection(db, "restaurants", r.id, "menu"));
        const batch = writeBatch(db);
        items.forEach((d) => batch.delete(d.ref));
        batch.delete(doc(db, "restaurants", r.id));
        await batch.commit();
        if (editRestId === r.id) resetForm();
        toast(`${r.name} removed`);
      }
    } catch (ex) {
      console.error(ex);
      toast("Avvaledhu: " + (ex.code || ex.message), "bad");
    }
  });
}

// =====================================================================
// Menu (okka restaurant)
// =====================================================================
function stopMenu() {
  if (unsubMenu) { unsubMenu(); unsubMenu = null; }
  menu = [];
  editItemId = null;
}

function renderMenuPage() {
  mode = "menu";
  stopMenu();
  view.innerHTML = `
  <div class="stack">
    <div><button id="m-back" class="btn btn-ghost btn-sm" type="button">← Restaurants</button></div>
    <section id="m-head" class="card card-dark rise"></section>
    <div class="grid" style="align-items:start">
      <form id="i-form" class="card stack rise d1" novalidate>
        <h2 class="h3" id="i-form-title">Kotha item</h2>
        <label class="label" for="i-name">Item peru</label>
        <input id="i-name" class="input" maxlength="50" placeholder="e.g. Chicken Biryani" required>
        <div class="row-2">
          <div class="stack"><label class="label" for="i-price">Price (₹)</label>
            <input id="i-price" class="input" type="number" inputmode="numeric" min="1" max="5000" step="1" placeholder="100" required></div>
          <div class="stack"><label class="label" for="i-cat">Category</label>
            <input id="i-cat" class="input" list="cat-list" maxlength="30" placeholder="Biryani">
            <datalist id="cat-list">${CATEGORIES.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></div>
        </div>
        <span class="label">Type</span>
        <div class="seg" role="radiogroup" aria-label="Veg or non-veg">
          <input type="radio" name="i-type" id="i-veg" value="veg"><label for="i-veg"><span class="veg-mark"></span>Veg</label>
          <input type="radio" name="i-type" id="i-nonveg" value="nonveg" checked><label for="i-nonveg"><span class="veg-mark nonveg"></span>Non-veg</label>
        </div>
        <label class="label" for="i-desc">Description (optional)</label>
        <input id="i-desc" class="input" maxlength="80" placeholder="e.g. Full plate, raita tho">
        <label class="check"><input id="i-avail" type="checkbox" checked> Available (stock lo undhi)</label>
        <label class="check"><input id="i-best" type="checkbox"> ★ Bestseller (Recommended lo vasthundhi)</label>
        <label class="check"><input id="i-spec" type="checkbox"> 🔥 Today's Special (home lo paina)</label>
        <details class="more"><summary>Food photo link (optional)</summary>
          <label class="label" for="i-img">Image link</label>
          <input id="i-img" class="input" type="url" placeholder="https://…">
        </details>
        <button id="i-save" class="btn btn-primary btn-block" type="submit">Add item</button>
        <button id="i-cancel" class="btn btn-ghost btn-block" type="button" hidden>Cancel</button>
        <p id="i-err" class="err" role="alert"></p>
      </form>
      <div class="stack rise d2">
        <h2 class="h3">Menu <span class="muted" id="i-count"></span></h2>
        <div id="i-list" class="list"><div class="skeleton" style="height:64px"></div><div class="skeleton" style="height:64px"></div></div>
      </div>
    </div>
  </div>`;
  document.getElementById("m-back").addEventListener("click", () => { selId = null; renderListPage(); });
  paintMenuHeader();
  bindItemForm();

  unsubMenu = onSnapshot(
    query(collection(db, "restaurants", selId, "menu"), orderBy("name")),
    (snap) => {
      menu = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      paintMenuList();
    },
    (ex) => toast("Menu load avvaledhu: " + (ex.code || ex.message), "bad")
  );
}

function paintMenuHeader() {
  const head = document.getElementById("m-head");
  const r = restaurants.find((x) => x.id === selId);
  if (!head) return;
  if (!r) { selId = null; renderListPage(); return; }
  const open = isOpenNow(r);
  head.innerHTML = `
    <div class="row" style="justify-content:space-between;gap:12px;flex-wrap:wrap">
      <div>
        <p class="muted" style="margin:0">${open ? '<span class="live-dot"></span>&nbsp; Open now' : "Closed ippudu"}</p>
        <h1 class="h1" style="margin:4px 0">${esc(r.name)}</h1>
        <p class="muted" style="margin:0">${esc(to12h(r.openTime))} – ${esc(to12h(r.closeTime))}${r.phone ? " · " + esc(r.phone) : ""}</p>
      </div>
      <button id="m-shop" class="btn ${r.isOpen === false ? "btn-ok" : "btn-ghost"}" style="${r.isOpen === false ? "" : "color:#fff;border-color:#57534E"}" type="button">
        ${r.isOpen === false ? "Shop ON cheyi" : "Shop OFF cheyi"}</button>
    </div>`;
  document.getElementById("m-shop").addEventListener("click", async () => {
    try {
      const on = r.isOpen === false;
      await updateDoc(doc(db, "restaurants", r.id), { isOpen: on, updatedAt: serverTimestamp() });
      toast(on ? "Shop ON" : "Shop OFF — customers ki 'Closed' kanipisthundhi");
    } catch (ex) { toast("Avvaledhu: " + (ex.code || ex.message), "bad"); }
  });
}

function paintMenuList() {
  const list = document.getElementById("i-list");
  if (!list) return;
  document.getElementById("i-count").textContent = `(${menu.length} items)`;
  if (!menu.length) {
    list.innerHTML = `<div class="soon">Inka items levu. Pakkana form lo first item add cheyandi.</div>`;
    return;
  }
  const groups = {};
  menu.forEach((it) => { (groups[it.category || "Others"] ||= []).push(it); });
  list.innerHTML = Object.keys(groups).sort().map((cat) => `
    <div class="cat-title">${esc(cat)}</div>
    ${groups[cat].map((it) => `
      <div class="list-row ${it.available === false ? "dim" : ""} ${editItemId === it.id ? "editing" : ""}">
        <div class="row" style="gap:10px;align-items:flex-start">
          <span class="veg-mark ${it.veg ? "" : "nonveg"}" style="margin-top:4px" aria-label="${it.veg ? "Veg" : "Non-veg"}"></span>
          <div class="meta">
            <strong>${esc(it.name)}</strong>
            ${it.description ? `<span class="muted" style="margin:0">${esc(it.description)}</span>` : ""}
            <span class="price">${rupees(it.price)}</span>
            <span>${it.bestseller ? '<span class="tag-best">★ Bestseller</span> ' : ""}${it.special ? '<span class="tag-special">Today\'s Special</span>' : ""}</span>
          </div>
        </div>
        <div class="actions" style="flex-wrap:wrap">
          <button class="btn ${it.available === false ? "btn-ok" : "btn-ghost"} btn-sm" type="button" data-avail="${esc(it.id)}">${it.available === false ? "Stock ON" : "Out of stock"}</button>
          <button class="btn ${it.special ? "btn-ok" : "btn-ghost"} btn-sm" type="button" data-spec="${esc(it.id)}" aria-pressed="${!!it.special}">${it.special ? "✓ Special" : "Special"}</button>
          <button class="btn btn-ghost btn-sm" type="button" data-iedit="${esc(it.id)}">Edit</button>
          <button class="btn btn-danger btn-sm" type="button" data-idel="${esc(it.id)}">Delete</button>
        </div>
      </div>`).join("")}`).join("");
}

function bindItemForm() {
  const $ = (id) => document.getElementById(id);
  const err = (m) => { $("i-err").textContent = m || ""; };

  const resetItem = () => {
    editItemId = null;
    const keepCat = $("i-cat").value;
    $("i-form").reset();
    $("i-cat").value = keepCat;      // malli malli same category type cheyakkarledhu
    $("i-avail").checked = true;
    $("i-form-title").textContent = "Kotha item";
    $("i-save").textContent = "Add item";
    $("i-cancel").hidden = true;
    err("");
    paintMenuList();
  };
  $("i-cancel").addEventListener("click", resetItem);

  $("i-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const data = {
      name: $("i-name").value.trim(),
      price: Math.round(Number($("i-price").value)),
      category: $("i-cat").value.trim() || "Others",
      veg: $("i-veg").checked,
      description: $("i-desc").value.trim(),
      available: $("i-avail").checked,
      bestseller: $("i-best").checked,
      special: $("i-spec").checked,
      imageUrl: $("i-img").value.trim()
    };
    if (data.name.length < 2) return err("Item peru type cheyandi.");
    if (!(data.price >= 1 && data.price <= 5000)) return err("Price ₹1 – ₹5000 madhya undali.");
    if (data.imageUrl && !/^https:\/\//.test(data.imageUrl)) return err("Photo link https:// tho start avvali.");
    const btn = $("i-save");
    btn.disabled = true;
    try {
      if (editItemId) {
        await updateDoc(doc(db, "restaurants", selId, "menu", editItemId), { ...data, updatedAt: serverTimestamp() });
        toast(`${data.name} update ayyindhi`);
      } else {
        await addDoc(collection(db, "restaurants", selId, "menu"), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        toast(`${data.name} — ${rupees(data.price)} add ayyindhi`);
      }
      resetItem();
      $("i-name").focus();
    } catch (ex) {
      console.error(ex);
      err("Save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (Firestore rules Publish chesara?)" : ex.code || ex.message));
    } finally {
      btn.disabled = false;
    }
  });

  $("i-list").addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const id = b.dataset.avail || b.dataset.iedit || b.dataset.idel || b.dataset.spec;
    const it = menu.find((x) => x.id === id);
    if (!it) return;
    const ref = doc(db, "restaurants", selId, "menu", it.id);
    try {
      if (b.dataset.spec) {
        await updateDoc(ref, { special: !it.special, updatedAt: serverTimestamp() });
        toast(!it.special ? `${it.name}: Today's Special ✓` : `${it.name}: Special teesesam`);
      } else if (b.dataset.avail) {
        const on = it.available === false;
        await updateDoc(ref, { available: on, updatedAt: serverTimestamp() });
        toast(on ? `${it.name}: stock ON` : `${it.name}: out of stock`);
      } else if (b.dataset.iedit) {
        editItemId = it.id;
        $("i-name").value = it.name || "";
        $("i-price").value = it.price || "";
        $("i-cat").value = it.category || "";
        $(it.veg ? "i-veg" : "i-nonveg").checked = true;
        $("i-desc").value = it.description || "";
        $("i-avail").checked = it.available !== false;
        $("i-best").checked = !!it.bestseller;
        $("i-spec").checked = !!it.special;
        $("i-img").value = it.imageUrl || "";
        $("i-form-title").textContent = "Edit: " + it.name;
        $("i-save").textContent = "Save changes";
        $("i-cancel").hidden = false;
        paintMenuList();
        $("i-form").scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (b.dataset.idel) {
        if (!window.confirm(`${it.name} delete cheyala?`)) return;
        const batch = writeBatch(db);
        batch.delete(ref);
        await batch.commit();
        if (editItemId === it.id) resetItem();
        toast(`${it.name} deleted`);
      }
    } catch (ex) {
      console.error(ex);
      toast("Avvaledhu: " + (ex.code || ex.message), "bad");
    }
  });
}
