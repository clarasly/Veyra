/* =========================================================
   STORAGE.JS — Único lugar que conversa com o localStorage
   ========================================================= */

window.VeyraStorage = (function () {
    const KEYS = {
        theme: 'veyra2_theme',
        users: 'veyra2_users',
        session: 'veyra2_session',
        reviews: 'veyra2_reviews'
    };

    function readJSON(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (err) {
            return fallback;
        }
    }

    function writeJSON(key, value) {
        localStorage.setItem(key, JSON.stringify(value));
    }

    return {
        KEYS,
        getTheme() {
            return localStorage.getItem(KEYS.theme) || 'dark';
        },
        setTheme(theme) {
            localStorage.setItem(KEYS.theme, theme === 'light' ? 'light' : 'dark');
        },
        getUsers() {
            return readJSON(KEYS.users, []);
        },
        saveUsers(users) {
            writeJSON(KEYS.users, users);
        },
        getSession() {
            return readJSON(KEYS.session, null);
        },
        setSession(user) {
            writeJSON(KEYS.session, user);
        },
        clearSession() {
            localStorage.removeItem(KEYS.session);
        },
        getReviews() {
            return readJSON(KEYS.reviews, []);
        },
        saveReviews(reviews) {
            writeJSON(KEYS.reviews, reviews);
        }
    };
})();