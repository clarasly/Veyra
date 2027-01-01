/* =========================================================
   FIREBASE-CONFIG.JS — Conexão com Auth e Firestore
   ========================================================= */

window.VeyraFirebase = (function () {
    // Apague este bloco inteiro e cole o seu const firebaseConfig = { ... };
    // For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyD0E8Xtnf9JsbtPab4sidGQt-qGzphC5EU",
  authDomain: "veyra-ddc17.firebaseapp.com",
  projectId: "veyra-ddc17",
  storageBucket: "veyra-ddc17.firebasestorage.app",
  messagingSenderId: "588951427222",
  appId: "1:588951427222:web:f7978fbc03990287944ab7",
  measurementId: "G-1T28JYKS3W"
};

    const hasSdk = typeof window.firebase !== 'undefined';
    const hasValues = Boolean(
        firebaseConfig.apiKey &&
        firebaseConfig.apiKey !== 'COLE_SUA_API_KEY' &&
        firebaseConfig.projectId &&
        firebaseConfig.projectId !== 'SEU_PROJETO'
    );

    if (!hasSdk || !hasValues) {
        console.warn('VeyraFirebase não iniciou:', { hasSdk, hasValues });
        return {
            isConfigured: false,
            app: null,
            auth: null,
            db: null,
            serverTimestamp: () => new Date().toISOString(),
            arrayUnion: (val) => val,
            arrayRemove: (val) => val,
            createGoogleProvider: () => null
        };
    }

    try {
        const app = window.firebase.apps.length
            ? window.firebase.app()
            : window.firebase.initializeApp(firebaseConfig);

        const auth = window.firebase.auth();
        const db = window.firebase.firestore();

        return {
            isConfigured: true,
            app,
            auth,
            db,
            serverTimestamp: () => window.firebase.firestore.FieldValue.serverTimestamp(),
            arrayUnion: (val) => window.firebase.firestore.FieldValue.arrayUnion(val),
            arrayRemove: (val) => window.firebase.firestore.FieldValue.arrayRemove(val),
            createGoogleProvider: () => {
                const provider = new window.firebase.auth.GoogleAuthProvider();
                provider.setCustomParameters({ prompt: 'select_account' });
                return provider;
            }
        };
    } catch (err) {
        console.error('Erro ao iniciar o Firebase:', err);
        return {
            isConfigured: false,
            app: null,
            auth: null,
            db: null,
            serverTimestamp: () => new Date().toISOString(),
            arrayUnion: (val) => val,
            arrayRemove: (val) => val,
            createGoogleProvider: () => null
        };
    }
})();