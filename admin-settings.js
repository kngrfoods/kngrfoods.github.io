// KNGR Foods — Admin: App settings (Part 1)
// Delivery charge, minimum order, COD limit, orders on/off, support phone.
// Firestore lo "settings/app" document lo save avuthundhi. Customer app idhe chaduvuthundhi.

import { db } from "./firebase.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, toast, isValidIndianMobile } from "./ui.js";

export const DEFAULT_SETTINGS = {
  acceptingOrders: true,
  deliveryCharge: 25,
  minOrder: 100,
  freeDeliveryAbove: 0,   // 0 = free delivery offer ledhu
  codLimit: 500,
  supportPhone: "",
  closedMessage: "Ippudu orders teesukovatledhu. Konchem sepu tarvatha try cheyandi."
};

export async function renderSettings(view) {
  view.innerHTML = `<div class="card"><div class="skeleton" style="height:220px"></div></div>`;
  let s = { ...DEFAULT_SETTINGS };
  try {
    const snap = await getDoc(doc(db, "settings", "app"));
    if (snap.exists()) s = { ...s, ...snap.data() };
  } catch (ex) {
    toast("Settings load avvaledhu: " + (ex.code || ex.message), "bad");
  }

  view.innerHTML = `
  <form id="s-form" class="card stack rise" style="max-width:560px" novalidate>
    <h2 class="h3">App settings</h2>
    <p class="muted" style="margin:0">Ivi customers ki vente apply avuthayi.</p>

    <label class="check"><input id="s-accept" type="checkbox" ${s.acceptingOrders ? "checked" : ""}> Orders teesukuntunnam (app ON)</label>
    <label class="label" for="s-closed">App OFF unnappudu customers ki message</label>
    <input id="s-closed" class="input" maxlength="120" value="${esc(s.closedMessage)}">

    <div class="row-2">
      <div class="stack"><label class="label" for="s-dc">Delivery charge (₹)</label>
        <input id="s-dc" class="input" type="number" inputmode="numeric" min="0" max="200" value="${Number(s.deliveryCharge)}"></div>
      <div class="stack"><label class="label" for="s-min">Minimum order (₹)</label>
        <input id="s-min" class="input" type="number" inputmode="numeric" min="0" max="2000" value="${Number(s.minOrder)}"></div>
    </div>
    <div class="row-2">
      <div class="stack"><label class="label" for="s-free">Free delivery above (₹)</label>
        <input id="s-free" class="input" type="number" inputmode="numeric" min="0" max="5000" value="${Number(s.freeDeliveryAbove)}"></div>
      <div class="stack"><label class="label" for="s-cod">COD limit (₹)</label>
        <input id="s-cod" class="input" type="number" inputmode="numeric" min="0" max="10000" value="${Number(s.codLimit)}"></div>
    </div>
    <p class="muted" style="margin:0">Free delivery offer vaddu ante 0 pettandi.</p>
    <label class="label" for="s-phone">Customer support phone</label>
    <div class="phone-row"><span class="phone-cc">+91</span>
      <input id="s-phone" class="input" type="tel" inputmode="numeric" maxlength="10" value="${esc((s.supportPhone || "").replace(/^\+91/, ""))}" placeholder="10-digit number"></div>

    <button id="s-save" class="btn btn-primary btn-block" type="submit">Save settings</button>
    <p id="s-err" class="err" role="alert"></p>
  </form>`;

  const $ = (id) => document.getElementById(id);
  $("s-phone").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });
  $("s-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = (m) => { $("s-err").textContent = m || ""; };
    err("");
    const phone = $("s-phone").value.trim();
    const data = {
      acceptingOrders: $("s-accept").checked,
      closedMessage: $("s-closed").value.trim() || DEFAULT_SETTINGS.closedMessage,
      deliveryCharge: Math.round(Number($("s-dc").value || 0)),
      minOrder: Math.round(Number($("s-min").value || 0)),
      freeDeliveryAbove: Math.round(Number($("s-free").value || 0)),
      codLimit: Math.round(Number($("s-cod").value || 0)),
      supportPhone: phone ? "+91" + phone : ""
    };
    if (data.deliveryCharge < 0 || data.deliveryCharge > 200) return err("Delivery charge ₹0–₹200 madhya undali.");
    if (phone && !isValidIndianMobile(phone)) return err("Support phone 10 digits undali.");
    const btn = $("s-save");
    btn.disabled = true;
    try {
      await setDoc(doc(db, "settings", "app"), { ...data, updatedAt: serverTimestamp() }, { merge: true });
      toast("Settings saved ✓");
    } catch (ex) {
      console.error(ex);
      err("Save avvaledhu: " + (ex.code || ex.message));
    } finally {
      btn.disabled = false;
    }
  });
}
