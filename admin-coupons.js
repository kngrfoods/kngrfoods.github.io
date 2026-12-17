// KNGR Foods — Admin: Offers & Coupons (R3)
// Coupon types: % off, flat ₹ off, free delivery. Min order, max discount,
// first order only, okka restaurant ki maatrame, expiry date, per-customer limit.
// Firestore: coupons/{CODE}

import { db } from "./firebase.js";
import {
  collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, toast, rupees, dateKey } from "./ui.js";
import { getRestaurants } from "./admin-restaurants.js";

let coupons = [];
let unsub = null;
let view = null;
let editCode = null;

export function couponLabel(c) {
  if (c.type === "percent") return `${Number(c.value)}% OFF${c.maxDiscount ? ` (max ${rupees(c.maxDiscount)})` : ""}`;
  if (c.type === "flat") return `${rupees(c.value)} OFF`;
  return "FREE delivery";
}

export function renderCoupons(el) {
  view = el;
  const rs = getRestaurants();
  el.innerHTML = `
  <div class="grid" style="align-items:start">
    <form id="c-form" class="card stack rise" novalidate>
      <h2 class="h3" id="c-title">Kotha coupon</h2>
      <label class="label" for="c-code">Coupon code (A–Z, 0–9)</label>
      <input id="c-code" class="input" maxlength="15" placeholder="e.g. FIRST50" style="text-transform:uppercase" autocapitalize="characters">
      <label class="label" for="c-text">Customers ki chupinche text</label>
      <input id="c-text" class="input" maxlength="60" placeholder="e.g. First order ki ₹50 off">
      <div class="row-2">
        <div class="stack"><label class="label" for="c-type">Type</label>
          <select id="c-type" class="input">
            <option value="percent">% off</option>
            <option value="flat">Flat ₹ off</option>
            <option value="freedel">Free delivery</option>
          </select></div>
        <div class="stack" id="c-val-box"><label class="label" for="c-val">Value</label>
          <input id="c-val" class="input" type="number" inputmode="numeric" min="1" max="1000" value="10"></div>
      </div>
      <div class="row-2">
        <div class="stack"><label class="label" for="c-min">Min order (₹)</label>
          <input id="c-min" class="input" type="number" inputmode="numeric" min="0" max="5000" value="100"></div>
        <div class="stack" id="c-max-box"><label class="label" for="c-max">Max discount (₹, 0 = limit ledhu)</label>
          <input id="c-max" class="input" type="number" inputmode="numeric" min="0" max="1000" value="50"></div>
      </div>
      <label class="label" for="c-rest">Restaurant</label>
      <select id="c-rest" class="input">
        <option value="">Anni restaurants</option>
        ${rs.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("")}
      </select>
      <div class="row-2">
        <div class="stack"><label class="label" for="c-exp">Expiry date (khaali = expiry ledhu)</label>
          <input id="c-exp" class="input" type="date" min="${dateKey()}"></div>
        <div class="stack"><label class="label" for="c-per">Okka customer enni sarlu (0 = unlimited)</label>
          <input id="c-per" class="input" type="number" inputmode="numeric" min="0" max="50" value="1"></div>
      </div>
      <label class="check"><input id="c-first" type="checkbox"> First order ki maatrame</label>
      <label class="check"><input id="c-show" type="checkbox" checked> Cart lo "Offers" list lo chupinchu</label>
      <label class="check"><input id="c-active" type="checkbox" checked> Active</label>
      <button id="c-save" class="btn btn-primary btn-block" type="submit">Save coupon</button>
      <button id="c-cancel" class="btn btn-ghost btn-block" type="button" hidden>Cancel</button>
      <p id="c-err" class="err" role="alert"></p>
    </form>
    <div class="stack rise d1">
      <h2 class="h3">Coupons <span class="muted" id="c-count"></span></h2>
      <div id="c-list" class="list"></div>
      <p class="muted" style="font-size:13px">Coupon discount KNGR Foods commission nunchi vasthundhi — restaurant ki full item amount ivvali (R6 reports lo lekka vasthundhi).</p>
    </div>
  </div>`;
  bind();
  if (!unsub) {
    unsub = onSnapshot(collection(db, "coupons"), (snap) => {
      coupons = snap.docs.map((d) => ({ code: d.id, ...d.data() })).sort((a, b) => a.code.localeCompare(b.code));
      paintList();
    }, (ex) => toast("Coupons load avvaledhu: " + (ex.code || ex.message), "bad"));
  } else paintList();
}

function paintList() {
  const el = document.getElementById("c-list");
  if (!el || !document.body.contains(view)) return;
  document.getElementById("c-count").textContent = `(${coupons.length})`;
  if (!coupons.length) { el.innerHTML = `<div class="soon">Inka coupons levu. Pakkana form lo create cheyandi.</div>`; return; }
  const today = dateKey();
  const rs = getRestaurants();
  el.innerHTML = coupons.map((c) => {
    const expired = c.expires && c.expires < today;
    const r = c.rid ? rs.find((x) => x.id === c.rid) : null;
    return `
    <div class="list-row">
      <div class="meta">
        <strong class="coupon-code">${esc(c.code)}</strong>
        <span>${esc(couponLabel(c))}${c.minOrder ? ` · min ${rupees(c.minOrder)}` : ""}</span>
        <span class="muted" style="margin:0;font-size:13px">${esc(c.text || "")}</span>
        <span>
          ${c.active === false ? '<span class="badge badge-off">OFF</span>' : expired ? '<span class="badge badge-off">Expired</span>' : '<span class="badge badge-delivery">● Active</span>'}
          ${c.firstOnly ? '<span class="badge">First order</span>' : ""}
          ${r ? `<span class="badge">${esc(r.name)}</span>` : ""}
          ${c.expires ? `<span class="badge">Till ${esc(c.expires)}</span>` : ""}
          ${c.perUser ? `<span class="badge">${Number(c.perUser)}×/customer</span>` : ""}
          ${c.show === false ? '<span class="badge">Hidden</span>' : ""}
          ${c.uid ? '<span class="badge">👤 Personal (okka customer ki)</span>' : ""}
        </span>
      </div>
      <div class="actions" style="flex-wrap:wrap">
        <button class="btn ${c.active === false ? "btn-ok" : "btn-ghost"} btn-sm" type="button" data-toggle="${esc(c.code)}">${c.active === false ? "ON cheyi" : "OFF cheyi"}</button>
        <button class="btn btn-ghost btn-sm" type="button" data-edit="${esc(c.code)}">Edit</button>
        <button class="btn btn-danger btn-sm" type="button" data-del="${esc(c.code)}">Delete</button>
      </div>
    </div>`;
  }).join("");
}

function bind() {
  const $ = (id) => document.getElementById(id);
  const err = (m) => { $("c-err").textContent = m || ""; };
  const syncType = () => {
    const t = $("c-type").value;
    $("c-val-box").hidden = t === "freedel";
    $("c-max-box").hidden = t !== "percent";
  };
  $("c-type").addEventListener("change", syncType);
  $("c-code").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15); });
  syncType();

  const reset = () => {
    editCode = null;
    $("c-form").reset();
    $("c-code").disabled = false;
    $("c-title").textContent = "Kotha coupon";
    $("c-cancel").hidden = true;
    syncType();
    err("");
  };
  $("c-cancel").addEventListener("click", reset);

  $("c-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    const code = $("c-code").value.trim().toUpperCase();
    const type = $("c-type").value;
    const data = {
      code,
      text: $("c-text").value.trim(),
      type,
      value: type === "freedel" ? 0 : Math.round(Number($("c-val").value || 0)),
      minOrder: Math.round(Number($("c-min").value || 0)),
      maxDiscount: type === "percent" ? Math.round(Number($("c-max").value || 0)) : 0,
      rid: $("c-rest").value,
      expires: $("c-exp").value || "",
      perUser: Math.round(Number($("c-per").value || 0)),
      firstOnly: $("c-first").checked,
      show: $("c-show").checked,
      active: $("c-active").checked
    };
    if (!/^[A-Z0-9]{4,15}$/.test(code)) return err("Code 4–15 letters/numbers undali (e.g. FIRST50).");
    if (!editCode && coupons.some((c) => c.code === code)) return err("Ee code already undhi.");
    if (type === "percent" && !(data.value >= 1 && data.value <= 90)) return err("% 1–90 madhya undali.");
    if (type === "flat" && !(data.value >= 1 && data.value <= 1000)) return err("Flat discount ₹1–₹1000 madhya undali.");
    if (type === "flat" && data.minOrder && data.value >= data.minOrder) return err("Flat discount min order kanna takkuva undali.");
    const btn = $("c-save");
    btn.disabled = true;
    try {
      await setDoc(doc(db, "coupons", code), { ...data, updatedAt: serverTimestamp() }, { merge: true });
      toast(`${code} saved ✓`);
      reset();
    } catch (ex) {
      console.error(ex);
      err("Save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (kotha Firestore rules Publish chesara?)" : ex.code || ex.message));
    } finally {
      btn.disabled = false;
    }
  });

  $("c-list").addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const code = b.dataset.toggle || b.dataset.edit || b.dataset.del;
    const c = coupons.find((x) => x.code === code);
    if (!c) return;
    try {
      if (b.dataset.toggle) {
        await updateDoc(doc(db, "coupons", code), { active: c.active === false, updatedAt: serverTimestamp() });
        toast(`${code} ${c.active === false ? "ON" : "OFF"}`);
      } else if (b.dataset.edit) {
        editCode = code;
        $("c-code").value = code;
        $("c-code").disabled = true;
        $("c-text").value = c.text || "";
        $("c-type").value = c.type || "percent";
        $("c-val").value = Number(c.value || 0) || 10;
        $("c-min").value = Number(c.minOrder || 0);
        $("c-max").value = Number(c.maxDiscount || 0);
        $("c-rest").value = c.rid || "";
        $("c-exp").value = c.expires || "";
        $("c-per").value = Number(c.perUser || 0);
        $("c-first").checked = !!c.firstOnly;
        $("c-show").checked = c.show !== false;
        $("c-active").checked = c.active !== false;
        $("c-title").textContent = "Edit: " + code;
        $("c-cancel").hidden = false;
        syncType();
        $("c-form").scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (b.dataset.del) {
        if (!window.confirm(`${code} coupon delete cheyala?`)) return;
        await deleteDoc(doc(db, "coupons", code));
        if (editCode === code) reset();
        toast(`${code} deleted`);
      }
    } catch (ex) {
      toast("Avvaledhu: " + (ex.code || ex.message), "bad");
    }
  });
}
