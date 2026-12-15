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

// Owners (full control) — Google (Gmail) login. Ee list marchali ante firestore.rules lo isOwner() kooda marchali.
// javajiramakrishna5@gmail.com: app build/setup kosam temporary — tarvatha remove cheyali.
export const OWNERS = {
  "savananaveenkumar@gmail.com": "Savana Naveen Kumar",
  "javajiramakrishna5@gmail.com": "Javaji Ramakrishna"
};
export const OWNER_EMAILS = Object.keys(OWNERS);

export const APP_NAME = "KNGR Foods";
