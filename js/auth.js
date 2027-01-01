/* =========================================================
   AUTH.JS — Firebase Auth (E-mail/Senha + Google) + Firestore
   ========================================================= */

window.VeyraAuth = (function () {
    const storage = window.VeyraStorage || {
        getSession: () => null,
        setSession: () => {},
        clearSession: () => {}
    };
    const ui = window.VeyraUI || {
        toast: () => {},
        closeModal: () => {},
        closeDrawer: () => {},
        showView: () => {}
    };
    const fb = window.VeyraFirebase || { isConfigured: false };
    const fbReady = Boolean(fb.isConfigured && fb.auth && fb.db);

    let isManualAuthBusy = false;

    function isValidEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    }

    function normalizeHandle(raw) {
        const cleaned = String(raw || '').trim().replace(/^@+/, '').toLowerCase();
        if (!/^[a-z0-9._]{3,24}$/.test(cleaned)) return null;
        return '@' + cleaned;
    }

    function handleToDocKey(handle) {
        return String(handle || '').trim().replace(/^@+/, '').toLowerCase();
    }

    function isSafeHttpsUrl(src) {
        if (!src || typeof src !== 'string') return false;
        return src.startsWith('https://');
    }

    function showAlert(id, message, type) {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = message;
        el.classList.toggle('success', type === 'success');
        el.classList.remove('is-hidden');
    }

    function clearAlerts() {
        ['login-alert', 'reg-alert', 'forgot-alert'].forEach((id) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.textContent = '';
            el.classList.remove('success');
            el.classList.add('is-hidden');
        });
    }

    function setBtnBusy(btn, busy, busyLabel) {
        if (!btn) return;
        if (busy) {
            if (!btn.dataset.origText) btn.dataset.origText = btn.textContent;
            btn.disabled = true;
            btn.textContent = busyLabel;
        } else {
            btn.disabled = false;
            if (btn.dataset.origText) {
                btn.textContent = btn.dataset.origText;
                delete btn.dataset.origText;
            }
        }
    }

    function mapAuthError(err) {
        const code = (err && err.code) || '';
        if (code === 'auth/email-already-in-use') return 'Este e-mail já está cadastrado no Veyra.';
        if (code === 'auth/invalid-email') return 'Digite um e-mail válido.';
        if (code === 'auth/weak-password') return 'A senha precisa ter pelo menos 6 caracteres.';
        if (
            code === 'auth/invalid-credential' ||
            code === 'auth/user-not-found' ||
            code === 'auth/wrong-password'
        ) {
            return 'E-mail ou senha incorretos.';
        }
        if (code === 'auth/too-many-requests') {
            return 'Muitas tentativas seguidas. Aguarde um pouco e tente novamente.';
        }
        if (code === 'auth/popup-blocked') {
            return 'O navegador bloqueou a janela do Google. Permita pop-ups para este site.';
        }
        if (code === 'auth/unauthorized-domain') {
            return 'Adicione este domínio em Firebase → Authentication → Settings → Authorized domains.';
        }
        if (code === 'auth/operation-not-allowed') {
            return 'Ative esse método de login em Firebase → Authentication → Sign-in method.';
        }
        if (code === 'permission-denied') {
            return 'Permissão negada no Firestore. Confira se você publicou as regras.';
        }
        return 'Não foi possível concluir agora. Confira sua conexão e tente novamente.';
    }
function toSafeSession(profileDoc, fbUser) {
        const top1 = (profileDoc && profileDoc.top1) || {};
        return {
            id: fbUser.uid,
            name: (profileDoc && profileDoc.name) || fbUser.displayName || 'Usuário Veyra',
            handle: (profileDoc && profileDoc.handle) || '@usuario',
            email: fbUser.email || '',
            bio: (profileDoc && profileDoc.bio) || '',
            avatar: (profileDoc && profileDoc.avatar) || '',
            top1: {
                filme: top1.filme || '',
                serie: top1.serie || '',
                livro: top1.livro || '',
                musica: top1.musica || ''
            },
            favorites: (profileDoc && profileDoc.favorites) || {}
        };
    }

    function toPublicProfileDoc(uid, name, handle, avatar) {
        return {
            id: uid,
            name: name || 'Usuário Veyra',
            handle: handle || '@usuario',
            bio: 'Explorando obras na comunidade Veyra.',
            avatar: avatar || '',
            top1: { filme: '', serie: '', livro: '', musica: '' },
            favorites: { filme: [], serie: [], livro: [], musica: [] },
            createdAt: fb.serverTimestamp()
        };
    }
    
    function syncAuthMenu(user) {
        const openAuthBtn = document.getElementById('open-auth-btn');
        const logoutBtn = document.getElementById('logout-btn');
        const loggedIn = Boolean(user);

        if (openAuthBtn) openAuthBtn.classList.toggle('is-hidden', loggedIn);
        if (logoutBtn) logoutBtn.classList.toggle('is-hidden', !loggedIn);
    }

    function notifyAuthChanged(user) {
        document.dispatchEvent(new CustomEvent('veyra:auth-changed', {
            detail: { user: user || null }
        }));
    }

    async function findAvailableHandle(fbUser) {
        const emailPrefix = (fbUser.email || '').split('@')[0] || '';
        const nameSeed = (fbUser.displayName || '').toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, '');
        let base = (emailPrefix || nameSeed || 'veyra')
            .toLowerCase()
            .replace(/[^a-z0-9._]/g, '');
        if (base.length < 3) base = base + 'veyra';
        base = base.slice(0, 18);

        for (let attempt = 0; attempt < 6; attempt += 1) {
            const candidate = attempt === 0
                ? base
                : base + '_' + String(Math.floor(1000 + Math.random() * 9000));
            const snap = await fb.db.collection('handles').doc(candidate).get();
            if (!snap.exists) return candidate;
        }
        return 'u_' + fbUser.uid.slice(0, 10).toLowerCase();
    }

    async function loadOrEnsureUserProfile(fbUser) {
        const userRef = fb.db.collection('users').doc(fbUser.uid);
        const userSnap = await userRef.get();

        if (userSnap.exists) {
            return toSafeSession(userSnap.data(), fbUser);
        }

        const handleKey = await findAvailableHandle(fbUser);
        const handle = '@' + handleKey;
        const avatar = isSafeHttpsUrl(fbUser.photoURL) ? fbUser.photoURL : '';
        const displayName = (fbUser.displayName || '').trim() || handleKey;
        const profileDoc = toPublicProfileDoc(fbUser.uid, displayName, handle, avatar);

        const batch = fb.db.batch();
        batch.set(fb.db.collection('handles').doc(handleKey), { uid: fbUser.uid });
        batch.set(userRef, profileDoc);
        await batch.commit();

        return toSafeSession(profileDoc, fbUser);
    }

    function getCurrentUser() {
        if (!fbReady || !fb.auth.currentUser) return null;
        return storage.getSession();
    }

    function createGoogleIcon() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', '18');
        svg.setAttribute('height', '18');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');

        const paths = [
            ['#4285F4', 'M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z'],
            ['#34A853', 'M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z'],
            ['#FBBC05', 'M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z'],
            ['#EA4335', 'M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z']
        ];

        paths.forEach(([fill, d]) => {
            const p = document.createElementNS(ns, 'path');
            p.setAttribute('fill', fill);
            p.setAttribute('d', d);
            svg.appendChild(p);
        });
        return svg;
    }

    function injectGoogleButtons(onClickHandler) {
        ['login-form', 'register-form'].forEach((formId) => {
            const form = document.getElementById(formId);
            if (!form || form.querySelector('.google-auth-block')) return;

            const block = document.createElement('div');
            block.className = 'google-auth-block';

            const divider = document.createElement('div');
            divider.className = 'google-auth-divider';
            divider.textContent = 'ou';

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-google';
            btn.appendChild(createGoogleIcon());

            const label = document.createElement('span');
            label.textContent = 'Continuar com Google';
            btn.appendChild(label);

            const alertId = formId === 'login-form' ? 'login-alert' : 'reg-alert';
            btn.addEventListener('click', () => onClickHandler(btn, alertId));

            block.appendChild(divider);
            block.appendChild(btn);
            form.appendChild(block);
        });
    }

    function init() {
        const loginLabel = document.querySelector('label[for="login-email"]');
        const loginEmailInput = document.getElementById('login-email');
        if (loginLabel) loginLabel.textContent = 'E-mail';
        if (loginEmailInput) {
            loginEmailInput.type = 'email';
            loginEmailInput.placeholder = 'seuemail@exemplo.com';
        }

        ['open-auth-btn', 'tab-login', 'tab-register', 'to-forgot-btn', 'back-to-login'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', clearAlerts);
        });

        async function handleGoogleLogin(btn, alertId) {
            clearAlerts();
            if (!fbReady) {
                showAlert(alertId, 'Configure o js/firebase-config.js antes de entrar.');
                return;
            }

            isManualAuthBusy = true;
            btn.disabled = true;
            try {
                const provider = fb.createGoogleProvider();
                const cred = await fb.auth.signInWithPopup(provider);
                const safeUser = await loadOrEnsureUserProfile(cred.user);

                storage.setSession(safeUser);
                syncAuthMenu(safeUser);
                notifyAuthChanged(safeUser);
                ui.closeModal('auth-modal');

                const firstName = safeUser.name.split(' ')[0];
                ui.toast('Olá, ' + firstName + '! Você entrou com Google.');
            } catch (err) {
                if (err && err.code === 'auth/popup-closed-by-user') return;
                showAlert(alertId, mapAuthError(err));
            } finally {
                btn.disabled = false;
                isManualAuthBusy = false;
            }
        }

        injectGoogleButtons(handleGoogleLogin);

        if (!fbReady) {
            storage.clearSession();
            syncAuthMenu(null);
            notifyAuthChanged(null);
        } else {
            fb.auth.onAuthStateChanged(async (fbUser) => {
                if (isManualAuthBusy) return;
                if (!fbUser) {
                    storage.clearSession();
                    syncAuthMenu(null);
                    notifyAuthChanged(null);
                    return;
                }
                try {
                    const safeUser = await loadOrEnsureUserProfile(fbUser);
                    storage.setSession(safeUser);
                    syncAuthMenu(safeUser);
                    notifyAuthChanged(safeUser);
                } catch (err) {
                    ui.toast('Não foi possível carregar seu perfil agora.');
                }
            });
        }

        // --- Criar Conta ---
        const registerForm = document.getElementById('register-form');
        if (registerForm) {
            registerForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                clearAlerts();

                if (!fbReady) {
                    showAlert('reg-alert', 'Configure o js/firebase-config.js antes de criar conta.');
                    return;
                }

                const name = document.getElementById('reg-name').value.trim();
                const handle = normalizeHandle(document.getElementById('reg-handle').value);
                const email = document.getElementById('reg-email').value.trim().toLowerCase();
                const password = document.getElementById('reg-password').value;
                const submitBtn = registerForm.querySelector('button[type="submit"]');

                if (!name) {
                    showAlert('reg-alert', 'Informe seu nome para continuar.');
                    return;
                }
                if (!handle) {
                    showAlert('reg-alert', 'Use de 3 a 24 caracteres no @usuario (letras sem acento, números, ponto ou underline).');
                    return;
                }
                if (!isValidEmail(email)) {
                    showAlert('reg-alert', 'Digite um e-mail válido.');
                    return;
                }
                if (password.length < 6) {
                    showAlert('reg-alert', 'A senha precisa ter pelo menos 6 caracteres.');
                    return;
                }

                const handleKey = handleToDocKey(handle);
                isManualAuthBusy = true;
                setBtnBusy(submitBtn, true, 'Criando conta...');

                let createdUser = null;
                try {
                    const handleSnap = await fb.db.collection('handles').doc(handleKey).get();
                    if (handleSnap.exists) {
                        showAlert('reg-alert', 'Esse @usuario já está em uso. Escolha outro.');
                        return;
                    }

                    const cred = await fb.auth.createUserWithEmailAndPassword(email, password);
                    createdUser = cred.user;

                    const profileDoc = toPublicProfileDoc(createdUser.uid, name, handle, '');
                    const batch = fb.db.batch();
                    batch.set(fb.db.collection('handles').doc(handleKey), { uid: createdUser.uid });
                    batch.set(fb.db.collection('users').doc(createdUser.uid), profileDoc);
                    await batch.commit();

                    try {
                        await createdUser.updateProfile({ displayName: name });
                    } catch (ignore) {}

                    const safeUser = toSafeSession(profileDoc, createdUser);
                    storage.setSession(safeUser);
                    syncAuthMenu(safeUser);
                    notifyAuthChanged(safeUser);

                    registerForm.reset();
                    ui.closeModal('auth-modal');
                    ui.toast('Conta criada! Boas-vindas ao Veyra, ' + name.split(' ')[0] + '.');
                } catch (err) {
                    if (createdUser) {
                        try {
                            await createdUser.delete();
                        } catch (ignore) {}
                    }
                    showAlert('reg-alert', mapAuthError(err));
                } finally {
                    setBtnBusy(submitBtn, false);
                    isManualAuthBusy = false;
                }
            });
        }

        // --- Entrar ---
        const loginForm = document.getElementById('login-form');
        if (loginForm) {
            loginForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                clearAlerts();

                if (!fbReady) {
                    showAlert('login-alert', 'Configure o js/firebase-config.js antes de entrar.');
                    return;
                }

                const email = document.getElementById('login-email').value.trim().toLowerCase();
                const password = document.getElementById('login-password').value;
                const submitBtn = loginForm.querySelector('button[type="submit"]');

                if (!isValidEmail(email)) {
                    showAlert('login-alert', 'Use seu e-mail cadastrado para entrar (ou clique em Continuar com Google).');
                    return;
                }
                if (!password) {
                    showAlert('login-alert', 'Digite sua senha.');
                    return;
                }

                isManualAuthBusy = true;
                setBtnBusy(submitBtn, true, 'Entrando...');
                try {
                    const cred = await fb.auth.signInWithEmailAndPassword(email, password);
                    const safeUser = await loadOrEnsureUserProfile(cred.user);

                    storage.setSession(safeUser);
                    syncAuthMenu(safeUser);
                    notifyAuthChanged(safeUser);

                    loginForm.reset();
                    ui.closeModal('auth-modal');
                    ui.toast('Que bom te ver de volta, ' + safeUser.name.split(' ')[0] + '!');
                } catch (err) {
                    showAlert('login-alert', mapAuthError(err));
                } finally {
                    setBtnBusy(submitBtn, false);
                    isManualAuthBusy = false;
                }
            });
        }

        // --- Recuperar senha (e-mail real do Firebase) ---
        const forgotForm = document.getElementById('forgot-form');
        if (forgotForm) {
            forgotForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                clearAlerts();

                if (!fbReady) {
                    showAlert('forgot-alert', 'Configure o js/firebase-config.js primeiro.');
                    return;
                }

                const email = document.getElementById('forgot-email').value.trim().toLowerCase();
                const submitBtn = forgotForm.querySelector('button[type="submit"]');

                if (!isValidEmail(email)) {
                    showAlert('forgot-alert', 'Digite um e-mail válido.');
                    return;
                }

                setBtnBusy(submitBtn, true, 'Enviando...');
                try {
                    await fb.auth.sendPasswordResetEmail(email);
                    showAlert(
                        'forgot-alert',
                        'Se esse e-mail estiver cadastrado, enviamos o link de redefinição. Confira também a caixa de spam.',
                        'success'
                    );
                    forgotForm.reset();
                } catch (err) {
                    showAlert('forgot-alert', mapAuthError(err));
                } finally {
                    setBtnBusy(submitBtn, false);
                }
            });
        }

        // --- Sair ---
        const logoutBtn = document.getElementById('logout-btn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                try {
                    if (fbReady) {
                        await fb.auth.signOut();
                    }
                } catch (err) {
                    ui.toast('Erro ao sair da conta. Tente novamente.');
                    return;
                }
                storage.clearSession();
                syncAuthMenu(null);
                notifyAuthChanged(null);
                ui.closeDrawer();
                ui.showView('feed-view');
                ui.toast('Você saiu da sua conta.');
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        getCurrentUser,
        syncAuthMenu,
        clearAlerts
    };
})();