/**
 * CBS KITCHENWARE — Shared Firebase Configuration
 *
 * HOW TO SETUP (Only paste once here — works for BOTH index.html and admin.html):
 * 1. Go to https://console.firebase.google.com/ -> Create Free Project -> Add Web App (</>)
 * 2. Copy your firebaseConfig values and paste them below inside CBS_FIREBASE_CONFIG.
 * 3. Put your Admin login email in CBS_ADMIN_EMAIL (same email you create in Firebase Authentication).
 * 4. Save, upload to GitHub, and Netlify will automatically deploy with Live Cloud Sync!
 */

window.CBS_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDl-3PpsntJJMQqSHfZfhT8ROGVg7yKWLc",
  authDomain: "cbs-kitchenware-f235d.firebaseapp.com",
  projectId: "cbs-kitchenware-f235d",
  storageBucket: "cbs-kitchenware-f235d.firebasestorage.app",
  messagingSenderId: "1030494289569",
  appId: "1:1030494289569:web:edca9e3dbfc244113f3ae0",
  measurementId: "G-LJ9LZDZ9NW"
};

// Optional extra check: Only this Firebase Auth email will be allowed to unlock admin.html
// Replace with the exact email you add in Firebase Console -> Authentication -> Users
window.CBS_ADMIN_EMAIL = "aman.khanna619@gmail.com";

window.isCbsFirebaseConfigured = function () {
  const c = window.CBS_FIREBASE_CONFIG;
  return !!(
    c &&
    c.apiKey &&
    c.projectId &&
    !String(c.apiKey).includes("AIzaSyDl-3PpsntJJMQqSHfZfhT8ROGVg7yKWLc") &&
    !String(c.projectId).includes("cbs-kitchenware-f235d")
  );
};
