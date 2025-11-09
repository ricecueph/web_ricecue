import { initializeApp, getApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyDFC61eu1fOLv5SPlKhGyBDcacH5C2su3k",
  authDomain: "ricecue-b0c8c.firebaseapp.com",
  projectId: "ricecue-b0c8c",
  storageBucket: "ricecue-b0c8c.firebasestorage.app",
  messagingSenderId: "520867882219",
  appId: "1:520867882219:web:cc6844e989dbe39c178aae",
  measurementId: "G-RXG2161PJY"
};

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

const auth = getAuth(app);
const db = getFirestore(app);

export { auth, db };