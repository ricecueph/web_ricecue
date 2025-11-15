import { initializeApp, getApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBljp-o0pUpjRWg8HFxueXydPu5e7yMYqI",
  authDomain: "ricecue-tayabas.firebaseapp.com",
  projectId: "ricecue-tayabas",
  storageBucket: "ricecue-tayabas.firebasestorage.app",
  messagingSenderId: "1012015254093",
  appId: "1:1012015254093:web:20c4388dfed1300a246a04",
  measurementId: "G-QH99JL2P7M"
};

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

const auth = getAuth(app);
const db = getFirestore(app);

export { auth, db };