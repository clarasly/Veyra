/* =========================================================
   UI.JS — Splash screen, menu lateral, telas, modais, tema e toasts
   ========================================================= */

window.VeyraUI = (function () {
    const storage = window.VeyraStorage || {
        getTheme: () => 'dark',
        setTheme: () => {}
    };
    const html = document.documentElement;
    const body = document.body;
    let updateStarRatingUI = () => {};

    function safeGetTheme() {
        try {
            return storage.getTheme ? storage.getTheme() : 'dark';
        } catch (err) {
            return 'dark';
        }
    }

    function safeSetTheme(theme) {
        try {
            if (storage.setTheme) storage.setTheme(theme);
        } catch (err) {}
    }

    // Remove a tela de abertura mesmo se algum estilo CSS falhar
    function dismissSplash() {
        const splash = document.getElementById('splash-screen');
        if (!splash || splash.dataset.dismissed === 'true') return;
        splash.dataset.dismissed = 'true';

        setTimeout(() => {
            splash.classList.add('is-leaving');
            splash.style.pointerEvents = 'none';
            setTimeout(() => {
                splash.classList.add('is-gone');
                splash.style.display = 'none';
                splash.setAttribute('aria-hidden', 'true');
            }, 800);
        }, 2500);
    }

    // Helpers de estrelas (SVG simétrico para cortar exatamente no meio)
    function createStarSvg() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'currentColor');
        svg.setAttribute('aria-hidden', 'true');

        const path = document.createElementNS(ns, 'path');
        path.setAttribute(
            'd',
            'M12 2.4L14.92 8.32L21.45 9.27L16.73 13.87L17.84 20.37L12 17.3L6.16 20.37L7.27 13.87L2.55 9.27L9.08 8.32Z'
        );
        svg.appendChild(path);
        return svg;
    }

    function normalizeRating(raw) {
        const num = parseFloat(raw);
        if (Number.isNaN(num)) return 5;
        return Math.min(5, Math.max(0.5, Math.round(num * 2) / 2));
    }

    function formatRating(val) {
        return val.toFixed(1).replace('.', ',');
    }

    function formatRatingAria(val) {
        const numText = Number.isInteger(val) ? String(val) : formatRating(val);
        return numText + (val <= 1 ? ' estrela' : ' estrelas');
    }

    // 1. Tema (padrão é 'dark')
    function applyTheme(theme) {
        const safeTheme = theme === 'light' ? 'light' : 'dark';
        html.dataset.theme = safeTheme;
        const toggle = document.getElementById('light-mode-toggle');
        if (toggle) toggle.checked = safeTheme === 'light';
    }

    applyTheme(safeGetTheme());

    // Mantém o bloqueio de scroll sincronizado entre drawer e modais
    function syncScrollLock() {
        const drawerOpen = Boolean(document.querySelector('.side-drawer.open'));
        const modalOpen = Boolean(document.querySelector('.modal-backdrop.open'));
        body.classList.toggle('no-scroll', drawerOpen || modalOpen);
    }

    // 2. Menu lateral (Drawer)
    function openDrawer() {
        const drawer = document.getElementById('side-drawer');
        const overlay = document.getElementById('drawer-overlay');
        const hamburger = document.getElementById('hamburger-btn');

        if (drawer) {
            drawer.classList.add('open');
            drawer.setAttribute('aria-hidden', 'false');
        }
        if (overlay) {
            overlay.classList.add('open');
            overlay.setAttribute('aria-hidden', 'false');
        }
        if (hamburger) hamburger.setAttribute('aria-expanded', 'true');
        syncScrollLock();
    }

    function closeDrawer() {
        const drawer = document.getElementById('side-drawer');
        const overlay = document.getElementById('drawer-overlay');
        const hamburger = document.getElementById('hamburger-btn');

        if (drawer) {
            drawer.classList.remove('open');
            drawer.setAttribute('aria-hidden', 'true');
        }
        if (overlay) {
            overlay.classList.remove('open');
            overlay.setAttribute('aria-hidden', 'true');
        }
        if (hamburger) hamburger.setAttribute('aria-expanded', 'false');
        syncScrollLock();
    }

    // 3. Abas do modal de autenticação
    function switchAuthTab(tabName) {
        const tabLogin = document.getElementById('tab-login');
        const tabRegister = document.getElementById('tab-register');
        const loginForm = document.getElementById('login-form');
        const registerForm = document.getElementById('register-form');
        const forgotForm = document.getElementById('forgot-form');
        const tabsBox = document.querySelector('#auth-modal .auth-tabs');

        if (!loginForm || !registerForm || !forgotForm) return;

        const isLogin = tabName === 'login';
        const isRegister = tabName === 'register';
        const isForgot = tabName === 'forgot';

        loginForm.classList.toggle('active', isLogin);
        registerForm.classList.toggle('active', isRegister);
        forgotForm.classList.toggle('active', isForgot);

        if (tabLogin) {
            tabLogin.classList.toggle('active', isLogin);
            tabLogin.setAttribute('aria-selected', String(isLogin));
        }
        if (tabRegister) {
            tabRegister.classList.toggle('active', isRegister);
            tabRegister.setAttribute('aria-selected', String(isRegister));
        }
        if (tabsBox) {
            tabsBox.classList.toggle('is-hidden', isForgot);
        }
    }

    // 4. Controle dos modais
    function openModal(modalId) {
        const modal = document.getElementById(modalId);
        if (!modal) return;
        if (modalId === 'auth-modal') switchAuthTab('login');
        modal.classList.add('open');
        modal.setAttribute('aria-hidden', 'false');
        syncScrollLock();
    }

    function closeModal(modalId) {
        const modal = document.getElementById(modalId);
        if (!modal) return;
        modal.classList.remove('open');
        modal.setAttribute('aria-hidden', 'true');
        syncScrollLock();
    }

    function closeAllModals() {
        document.querySelectorAll('.modal-backdrop.open').forEach((m) => {
            m.classList.remove('open');
            m.setAttribute('aria-hidden', 'true');
        });
        syncScrollLock();
    }

    // 5. Troca de telas
    function showView(viewId) {
        const views = document.querySelectorAll('.view');
        const target = document.getElementById(viewId);
        if (!target) return;

        views.forEach((view) => {
            view.classList.toggle('active', view === target);
        });

        document.querySelectorAll('.drawer-item[data-view]').forEach((item) => {
            item.classList.toggle('is-active', item.dataset.view === viewId);
        });

        closeDrawer();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // 6. Avisos rápidos (Toasts)
    function toast(message) {
        const container = document.getElementById('toast-container');
        if (!container || !message) return;

        const el = document.createElement('div');
        el.className = 'toast';
        el.textContent = message;
        container.appendChild(el);

        requestAnimationFrame(() => el.classList.add('show'));

        setTimeout(() => {
            el.classList.remove('show');
            setTimeout(() => el.remove(), 250);
        }, 2600);
    }

    // 7. Fallback individual para cada logo
    function setupLogoFallbacks() {
        document.querySelectorAll('img.brand-logo').forEach((img) => {
            const markMissing = () => {
                img.dataset.broken = 'true';
                img.style.display = 'none';
                const parent = img.parentElement;
                if (!parent) return;
                const logos = Array.from(parent.querySelectorAll('img.brand-logo'));
                if (logos.every((el) => el.dataset.broken === 'true')) {
                    parent.classList.add('logo-missing');
                }
            };
            img.addEventListener('error', markMissing);
            if (img.complete && img.naturalWidth === 0) markMissing();
        });
    }

    // 8. Inicialização
    function init() {
        // Prioridade máxima: agenda a saída da splash antes de qualquer outro passo
        dismissSplash();

        applyTheme(safeGetTheme());
        setupLogoFallbacks();

        // Drawer
        const hamburger = document.getElementById('hamburger-btn');
        const closeBtn = document.getElementById('close-drawer-btn');
        const overlay = document.getElementById('drawer-overlay');

        if (hamburger) hamburger.addEventListener('click', openDrawer);
        if (closeBtn) closeBtn.addEventListener('click', closeDrawer);
        if (overlay) overlay.addEventListener('click', closeDrawer);

        // Tecla Esc fecha drawer e modais
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeDrawer();
                closeAllModals();
            }
        });

        // Botões que abrem os modais
        const openAuthBtn = document.getElementById('open-auth-btn');
        const openReviewBtn = document.getElementById('open-review-btn');
        const editProfileBtn = document.getElementById('edit-profile-btn');

        if (openAuthBtn) {
            openAuthBtn.addEventListener('click', (e) => {
                e.preventDefault();
                closeDrawer();
                openModal('auth-modal');
            });
        }

        if (openReviewBtn) {
            openReviewBtn.addEventListener('click', (e) => {
                e.preventDefault();
                openModal('review-modal');
            });
        }

        if (editProfileBtn) {
            editProfileBtn.addEventListener('click', (e) => {
                e.preventDefault();
                openModal('edit-profile-modal');
            });
        }

        // Fechar modais (X, Cancelar ou clique no fundo escuro)
        document.querySelectorAll('.modal-backdrop').forEach((modal) => {
            const closeX = modal.querySelector('.modal-close');
            const cancelBtn = modal.querySelector('.modal-cancel');
            const handleClose = () => closeModal(modal.id);

            if (closeX) closeX.addEventListener('click', handleClose);
            if (cancelBtn) cancelBtn.addEventListener('click', handleClose);
            modal.addEventListener('click', (e) => {
                if (e.target === modal) handleClose();
            });
        });

        // Navegação entre telas
        document.querySelectorAll('[data-view]').forEach((trigger) => {
            trigger.addEventListener('click', (e) => {
                e.preventDefault();
                showView(trigger.dataset.view);
            });
        });

        // Aviso apenas nos botões que ainda não ganharam módulo próprio
        const activeModalIds = new Set(['open-auth-btn', 'open-review-btn', 'edit-profile-btn']);
        document.querySelectorAll('[data-placeholder]').forEach((trigger) => {
            if (activeModalIds.has(trigger.id)) return;
            trigger.addEventListener('click', (e) => {
                e.preventDefault();
                closeDrawer();
                toast(trigger.dataset.placeholder);
            });
        });

        // Abas do modal de autenticação
        const tabLogin = document.getElementById('tab-login');
        const tabRegister = document.getElementById('tab-register');
        const toForgotBtn = document.getElementById('to-forgot-btn');
        const backToLogin = document.getElementById('back-to-login');

        if (tabLogin) tabLogin.addEventListener('click', () => switchAuthTab('login'));
        if (tabRegister) tabRegister.addEventListener('click', () => switchAuthTab('register'));
        if (toForgotBtn) toForgotBtn.addEventListener('click', (e) => { e.preventDefault(); switchAuthTab('forgot'); });
        if (backToLogin) backToLogin.addEventListener('click', (e) => { e.preventDefault(); switchAuthTab('login'); });

        // Estrelas clicáveis com meia estrela (0,5 a 5,0)
        const starPicker = document.getElementById('star-picker');
        if (starPicker) {
            starPicker.setAttribute('aria-label', 'Avaliação de 0,5 a 5 estrelas');
            starPicker.innerHTML = '';

            let selectedRating = 5;
            const slots = [];
            const hitButtons = [];

            for (let i = 1; i <= 5; i += 1) {
                const slot = document.createElement('div');
                slot.className = 'star-slot is-full';

                const bg = document.createElement('span');
                bg.className = 'star-layer star-bg';
                bg.appendChild(createStarSvg());

                const fg = document.createElement('span');
                fg.className = 'star-layer star-fg';
                fg.appendChild(createStarSvg());

                const leftBtn = document.createElement('button');
                leftBtn.type = 'button';
                leftBtn.className = 'star-hit is-left';
                leftBtn.dataset.val = String(i - 0.5);
                leftBtn.setAttribute('role', 'radio');
                leftBtn.setAttribute('aria-label', formatRatingAria(i - 0.5));

                const rightBtn = document.createElement('button');
                rightBtn.type = 'button';
                rightBtn.className = 'star-hit is-right';
                rightBtn.dataset.val = String(i);
                rightBtn.setAttribute('role', 'radio');
                rightBtn.setAttribute('aria-label', formatRatingAria(i));

                slot.appendChild(bg);
                slot.appendChild(fg);
                slot.appendChild(leftBtn);
                slot.appendChild(rightBtn);
                starPicker.appendChild(slot);

                slots.push(slot);
                hitButtons.push(leftBtn, rightBtn);
            }

            const valueBadge = document.createElement('span');
            valueBadge.className = 'star-rating-value';
            valueBadge.setAttribute('aria-live', 'polite');
            starPicker.appendChild(valueBadge);

            const paintStars = (val) => {
                slots.forEach((slot, idx) => {
                    const pos = idx + 1;
                    slot.classList.toggle('is-full', val >= pos);
                    slot.classList.toggle('is-half', val >= pos - 0.5 && val < pos);
                });
                valueBadge.textContent = formatRating(val);
            };

            const applyRating = (rawVal) => {
                selectedRating = normalizeRating(rawVal);
                starPicker.dataset.rating = String(selectedRating);
                hitButtons.forEach((btn) => {
                    btn.setAttribute('aria-checked', String(parseFloat(btn.dataset.val) === selectedRating));
                });
                paintStars(selectedRating);
            };

            hitButtons.forEach((btn) => {
                const val = parseFloat(btn.dataset.val);
                btn.addEventListener('click', () => applyRating(val));
                btn.addEventListener('pointerenter', (e) => {
                    if (e.pointerType === 'mouse') paintStars(val);
                });
            });

            starPicker.addEventListener('mouseleave', () => paintStars(selectedRating));
            updateStarRatingUI = applyRating;
            applyRating(5);
        }

        // Modo claro
        const lightModeToggle = document.getElementById('light-mode-toggle');
        if (lightModeToggle) {
            lightModeToggle.addEventListener('change', () => {
                const nextTheme = lightModeToggle.checked ? 'light' : 'dark';
                applyTheme(nextTheme);
                safeSetTheme(nextTheme);
            });
        }

        // Chips de filtro
        const chips = document.querySelectorAll('#filter-chips .chip');
        chips.forEach((chip) => {
            chip.addEventListener('click', () => {
                chips.forEach((c) => c.classList.remove('active'));
                chip.classList.add('active');
            });
        });

        // Abas do perfil
        const profileTabs = document.querySelectorAll('.p-tab-btn');
        profileTabs.forEach((tab) => {
            tab.addEventListener('click', () => {
                profileTabs.forEach((t) => t.classList.remove('active'));
                tab.classList.add('active');
            });
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        applyTheme,
        openDrawer,
        closeDrawer,
        openModal,
        closeModal,
        closeAllModals,
        switchAuthTab,
        setStarRating: (val) => updateStarRatingUI(val),
        showView,
        toast
    };
})();