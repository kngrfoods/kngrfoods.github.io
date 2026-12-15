// KNGR Foods — Firebase connection
// Ee file lo maatrame Firebase settings untayi. Migatha files anni ikkadi nunchi import chesthayi.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCpIrKqhf_zX_SXrNTR2YFjd286gU5k2Mg",
  authDomain: "kngr-foods.firebaseapp.com",
  projectId: "kngr-foods",
  storageBucket: "kngr-foods.firebasestorage.app",
  messagingSenderId: "353472268083",
  appId: "1:353472268083:web:79946f63a02f4dfd50a046"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = "en";
export const db = getFirestore(app);

// Owner (full control). Ee number marchali ante firestore.rules lo kooda marchali.
export const OWNERS = { "+917735436363": "Savana Naveen Kumar" };
export const OWNER_PHONES = Object.keys(OWNERS);

export const APP_NAME = "KNGR Foods";
