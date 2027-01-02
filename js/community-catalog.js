/* COMMUNITY-CATALOG.JS — Cadastro de obras
                          + Painel Admin */

window.VeyraCommunityCatalog = (function () {
    const ADMIN_EMAIL = 'mariacta9000@gmail.com';

    let pendingCoverDataUrl = '';
    let modalsReady = false;

    function getFb() {
        return window.VeyraFirebase;
    }

    function getUi() {
        return window.VeyraUI;
    }

    function isAdmin() {
        const fb = getFb();
        if (!fb || !fb.auth || !fb.auth.currentUser) return false;
        const email = String(fb.auth.currentUser.email || '').trim().toLowerCase();
        return Boolean(email && email === ADMIN_EMAIL.trim().toLowerCase());
    }

    function isLoggedIn() {
        const fb = getFb();
        return Boolean(fb && fb.isConfigured && fb.auth && fb.auth.currentUser);
    }

    function syncCurrentUserPrivate() {
        const fb = getFb();
        if (!fb || !fb.isConfigured || !fb.auth || !fb.auth.currentUser) return;

        const user = fb.auth.currentUser;
        const session = (window.VeyraStorage && window.VeyraStorage.getSession()) || {};
        const createdIso = (user.metadata && user.metadata.creationTime)
            ? new Date(user.metadata.creationTime).toISOString()
            : new Date().toISOString();

        fb.db.collection('user_private').doc(user.uid).set(
            {
                uid: user.uid,
                name: session.name || user.displayName || 'Usuário Veyra',
                handle: session.handle || '@usuario',
                email: user.email || '',
                createdAt: createdIso,
                lastSeenAt: new Date().toISOString()
            },
            { merge: true }
        ).catch(() => {});
    }

    function toast(msg) {
        const ui = getUi();
        if (ui && typeof ui.toast === 'function') {
            ui.toast(msg);
        } else {
            alert(msg);
        }
    }

    function compressImage(file, maxDim, quality, onDone, onError) {
        if (!file || !file.type || !file.type.startsWith('image/')) {
            onError('Escolha um arquivo de imagem válido.');
            return;
        }
        const reader = new FileReader();
        reader.onerror = () => onError('Erro ao ler a imagem.');
        reader.onload = (e) => {
            const img = new Image();
            img.onerror = () => onError('Formato de imagem não suportado.');
            img.onload = () => {
                const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#111313';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                onDone(canvas.toDataURL('image/jpeg', quality));
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }

    function injectIntoMenu() {
        if (document.getElementById('cc-menu-add-btn')) return;

        const candidates = Array.from(document.querySelectorAll('a, button'));
        const configBtn = candidates.find((el) =>
            (el.textContent || '').trim().toLowerCase().includes('configura')
        );

        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.id = 'cc-menu-add-btn';
        addBtn.className = configBtn ? configBtn.className.replace(/\bactive\b/g, '').trim() + ' cc-menu-item' : 'cc-menu-item';
        addBtn.innerHTML = `
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="16"></line>
                <line x1="8" y1="12" x2="16" y2="12"></line>
            </svg>
            <span>Cadastrar obra</span>
        `;
        addBtn.addEventListener('click', () => {
            closeSidebarIfOpen();
            openAddModal();
        });

        const modBtn = document.createElement('button');
        modBtn.type = 'button';
        modBtn.id = 'cc-menu-mod-btn';
        modBtn.className = (configBtn ? configBtn.className.replace(/\bactive\b/g, '').trim() + ' ' : '') + 'cc-menu-item cc-menu-mod is-hidden';
        modBtn.innerHTML = `
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
            </svg>
            <span>Moderar</span>
        `;
        modBtn.addEventListener('click', () => {
            closeSidebarIfOpen();
            openModModal();
        });

        if (configBtn && configBtn.parentElement) {
            configBtn.insertAdjacentElement('afterend', modBtn);
            configBtn.insertAdjacentElement('afterend', addBtn);
        } else {
            const nav = document.querySelector('aside nav, nav, aside');
            if (nav) {
                nav.appendChild(addBtn);
                nav.appendChild(modBtn);
            }
        }
    }

    function closeSidebarIfOpen() {
        const closeBtn = document.querySelector('.sidebar-close, #close-menu-btn, .menu-close');
        if (closeBtn) closeBtn.click();
    }

    function ensureStylesAndModals() {
        if (modalsReady) return;
        modalsReady = true;

        injectIntoMenu();

        // Modal: Cadastrar nova obra
        const addModal = document.createElement('div');
        addModal.id = 'cc-add-modal';
        addModal.className = 'cc-modal-backdrop is-hidden';
        addModal.innerHTML = `
            <div class="cc-modal-card" role="dialog" aria-modal="true" aria-labelledby="cc-add-title">
                <div class="cc-modal-head">
                    <h2 id="cc-add-title">Cadastrar obra no Veyra</h2>
                    <button type="button" class="cc-close-btn" id="cc-add-close" aria-label="Fechar">&times;</button>
                </div>
                <p class="cc-modal-sub">A obra ficará disponível na busca para todos os usuários.</p>
                <form id="cc-add-form" class="cc-form">
                    <label>
                        <span>Categoria</span>
                        <select id="cc-category" required>
                            <option value="filme">Filme</option>
                            <option value="serie">Série</option>
                            <option value="livro">Livro</option>
                            <option value="musica">Música / Álbum</option>
                        </select>
                    </label>
                    <label>
                        <span>Título *</span>
                        <input type="text" id="cc-title" placeholder="Ex: Nome do filme, série, livro ou música" required maxlength="120">
                    </label>
                    <label>
                        <span>Artista / Autor / Diretor</span>
                        <input type="text" id="cc-subtitle" placeholder="Ex: Nome do artista, autor ou diretor" maxlength="100">
                    </label>
                    <label>
                        <span>Ano</span>
                        <input type="text" id="cc-year" placeholder="Ex: 2024" maxlength="4" inputmode="numeric">
                    </label>
                    <label>
                        <span>Capa (link https://)</span>
                        <input type="url" id="cc-cover-url" placeholder="https://...">
                    </label>
                    <div class="cc-file-field">
                        <span class="cc-file-label-text">Ou enviar capa do aparelho</span>
                        <label for="cc-cover-file" class="cc-file-trigger">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                <polyline points="17 8 12 3 7 8"></polyline>
                                <line x1="12" y1="3" x2="12" y2="15"></line>
                            </svg>
                            <span id="cc-file-btn-text">Escolher imagem</span>
                        </label>
                        <input type="file" id="cc-cover-file" accept="image/*" class="cc-file-input-hidden">
                    </div>
                    <div id="cc-cover-preview-wrap" class="cc-preview-wrap is-hidden">
                        <img id="cc-cover-preview" alt="Prévia da capa">
                    </div>
                    <div class="cc-modal-actions">
                        <button type="button" class="btn-secondary" id="cc-add-cancel">Cancelar</button>
                        <button type="submit" class="btn-primary" id="cc-add-submit">Salvar obra</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(addModal);

        // Modal: Painel Admin
        const modModal = document.createElement('div');
        modModal.id = 'cc-mod-modal';
        modModal.className = 'cc-modal-backdrop is-hidden';
        modModal.innerHTML = `
            <div class="cc-modal-card cc-mod-card" role="dialog" aria-modal="true" aria-labelledby="cc-mod-title">
                <div class="cc-modal-head">
                    <h2 id="cc-mod-title">Painel Admin</h2>
                    <button type="button" class="cc-close-btn" id="cc-mod-close" aria-label="Fechar">&times;</button>
                </div>
                <div class="cc-mod-tabs">
                    <button type="button" class="cc-mod-tab is-active" data-mod-tab="catalog">Catálogo</button>
                    <button type="button" class="cc-mod-tab" data-mod-tab="users">Usuários</button>
                </div>
                <div id="cc-mod-panel-catalog">
                    <p class="cc-modal-sub">Obras cadastradas pela comunidade. Clique em Excluir para remover.</p>
                    <div id="cc-mod-list" class="cc-mod-list"></div>
                </div>
                <div id="cc-mod-panel-users" class="is-hidden">
                    <p class="cc-modal-sub" id="cc-users-summary">Carregando usuários...</p>
                    <div id="cc-users-list" class="cc-mod-list"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modModal);

        // Modal: Confirmação personalizada
        const confirmModal = document.createElement('div');
        confirmModal.id = 'cc-confirm-modal';
        confirmModal.className = 'cc-modal-backdrop cc-confirm-backdrop is-hidden';
        confirmModal.innerHTML = `
            <div class="cc-modal-card cc-confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="cc-confirm-title">
                <h3 id="cc-confirm-title" class="cc-confirm-title">Remover obra?</h3>
                <p id="cc-confirm-text" class="cc-confirm-text"></p>
                <div class="cc-modal-actions">
                    <button type="button" class="btn-secondary" id="cc-confirm-cancel">Cancelar</button>
                    <button type="button" class="cc-confirm-del-btn" id="cc-confirm-ok">Excluir</button>
                </div>
            </div>
        `;
        document.body.appendChild(confirmModal);

        bindEvents();
    }

    function openAddModal() {
        if (!isLoggedIn()) {
            toast('Entre na sua conta para cadastrar uma obra.');
            const ui = getUi();
            if (ui && typeof ui.openModal === 'function') ui.openModal('auth-modal');
            return;
        }
        document.getElementById('cc-add-modal').classList.remove('is-hidden');
    }

    function closeAddModal() {
        document.getElementById('cc-add-modal').classList.add('is-hidden');
        document.getElementById('cc-add-form').reset();
        pendingCoverDataUrl = '';
        document.getElementById('cc-file-btn-text').textContent = 'Escolher imagem';
        document.getElementById('cc-cover-preview-wrap').classList.add('is-hidden');
        document.getElementById('cc-cover-preview').removeAttribute('src');
    }

    function openModModal() {
        if (!isAdmin()) {
            toast('Acesso restrito à administração.');
            return;
        }
        renderModList();
        document.getElementById('cc-mod-modal').classList.remove('is-hidden');
    }

    function closeModModal() {
        document.getElementById('cc-mod-modal').classList.add('is-hidden');
    }

    function showConfirm(title, message) {
        return new Promise((resolve) => {
            const modal = document.getElementById('cc-confirm-modal');
            const titleEl = document.getElementById('cc-confirm-title');
            const textEl = document.getElementById('cc-confirm-text');
            const okBtn = document.getElementById('cc-confirm-ok');
            const cancelBtn = document.getElementById('cc-confirm-cancel');

            titleEl.textContent = title;
            textEl.textContent = message;
            modal.classList.remove('is-hidden');

            function cleanup(result) {
                modal.classList.add('is-hidden');
                okBtn.removeEventListener('click', onOk);
                cancelBtn.removeEventListener('click', onCancel);
                modal.removeEventListener('click', onBackdrop);
                resolve(result);
            }

            function onOk() { cleanup(true); }
            function onCancel() { cleanup(false); }
            function onBackdrop(e) {
                if (e.target === modal) cleanup(false);
            }

            okBtn.addEventListener('click', onOk);
            cancelBtn.addEventListener('click', onCancel);
            modal.addEventListener('click', onBackdrop);
        });
    }

    function renderModList() {
        const listEl = document.getElementById('cc-mod-list');
        if (!listEl) return;

        const catalog = window.VeyraCatalog;
        const works = catalog && typeof catalog.getCustomWorks === 'function'
            ? catalog.getCustomWorks()
            : [];

        listEl.innerHTML = '';

        if (works.length === 0) {
            listEl.innerHTML = '<p class="cc-empty">Nenhuma obra cadastrada pela comunidade ainda.</p>';
            return;
        }

        works.forEach((w) => {
            const row = document.createElement('div');
            row.className = 'cc-mod-row';

            const imgHtml = w.cover
                ? `<img src="${w.cover}" alt="" class="cc-mod-thumb">`
                : `<div class="cc-mod-thumb cc-mod-thumb-empty">Sem capa</div>`;

            row.innerHTML = `
                ${imgHtml}
                <div class="cc-mod-info">
                    <strong></strong>
                    <span class="cc-mod-meta"></span>
                    <span class="cc-mod-author"></span>
                </div>
                <button type="button" class="cc-mod-del-btn">Excluir</button>
            `;

            row.querySelector('strong').textContent = w.title;
            row.querySelector('.cc-mod-meta').textContent =
                [catalog.getCategoryLabel(w.category), w.subtitle, w.year].filter(Boolean).join(' · ');
            row.querySelector('.cc-mod-author').textContent =
                'Por ' + (w.createdByName || 'Comunidade') + (w.createdByHandle ? ' (' + w.createdByHandle + ')' : '');

            row.querySelector('.cc-mod-del-btn').addEventListener('click', async () => {
                const confirmed = await showConfirm(
                    'Excluir obra?',
                    'Apagar "' + w.title + '" do catálogo da comunidade?'
                );
                if (!confirmed) return;

                try {
                    await catalog.deleteCustomWork(w.docId);
                    toast('Obra removida do catálogo.');
                    renderModList();
                } catch (err) {
                    toast('Não foi possível excluir. Confira as regras do Firestore.');
                }
            });

            listEl.appendChild(row);
        });
    }

    async function renderUsersList() {
        const listEl = document.getElementById('cc-users-list');
        const summaryEl = document.getElementById('cc-users-summary');
        if (!listEl || !summaryEl) return;

        if (!isAdmin()) {
            listEl.innerHTML = '';
            summaryEl.textContent = 'Acesso restrito.';
            return;
        }

        summaryEl.textContent = 'Buscando usuários...';
        listEl.innerHTML = '';

        try {
            const fb = getFb();
            const snap = await fb.db.collection('user_private')
                .orderBy('createdAt', 'asc')
                .get();

            if (snap.empty) {
                summaryEl.textContent = 'Nenhum usuário sincronizado ainda.';
                return;
            }

            summaryEl.textContent = snap.size + (snap.size === 1 ? ' usuário cadastrado' : ' usuários cadastrados') + ' (do mais antigo ao mais novo)';

            let rank = 1;
            snap.forEach((doc) => {
                const u = doc.data() || {};
                const row = document.createElement('div');
                row.className = 'cc-mod-row cc-user-row';

                let dateLabel = 'Data desconhecida';
                if (u.createdAt) {
                    const d = new Date(u.createdAt);
                    if (!Number.isNaN(d.getTime())) {
                        dateLabel = d.toLocaleDateString('pt-BR', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric'
                        });
                    }
                }

                row.innerHTML = `
                    <div class="cc-user-rank">#${rank}</div>
                    <div class="cc-mod-info">
                        <strong></strong>
                        <span class="cc-mod-meta"></span>
                        <span class="cc-mod-author"></span>
                    </div>
                `;

                row.querySelector('strong').textContent = (u.name || 'Sem nome') + ' (' + (u.handle || '@usuario') + ')';
                row.querySelector('.cc-mod-meta').textContent = u.email || 'Sem e-mail';
                row.querySelector('.cc-mod-author').textContent = 'Cadastro: ' + dateLabel;

                listEl.appendChild(row);
                rank += 1;
            });
        } catch (err) {
            summaryEl.textContent = 'Erro ao carregar usuários. Confira as regras de user_private no Firestore.';
        }
    }

    function syncAdminVisibility() {
        injectIntoMenu();
        const modBtn = document.getElementById('cc-menu-mod-btn');
        if (!modBtn) return;
        modBtn.classList.toggle('is-hidden', !isAdmin());
    }

    function bindEvents() {
        document.getElementById('cc-add-close').addEventListener('click', closeAddModal);
        document.getElementById('cc-add-cancel').addEventListener('click', closeAddModal);
        document.getElementById('cc-mod-close').addEventListener('click', closeModModal);

        document.getElementById('cc-add-modal').addEventListener('click', (e) => {
            if (e.target.id === 'cc-add-modal') closeAddModal();
        });
        document.getElementById('cc-mod-modal').addEventListener('click', (e) => {
            if (e.target.id === 'cc-mod-modal') closeModModal();
        });

        const urlInput = document.getElementById('cc-cover-url');
        const fileInput = document.getElementById('cc-cover-file');
        const fileBtnText = document.getElementById('cc-file-btn-text');
        const previewWrap = document.getElementById('cc-cover-preview-wrap');
        const previewImg = document.getElementById('cc-cover-preview');

        urlInput.addEventListener('input', () => {
            pendingCoverDataUrl = '';
            fileInput.value = '';
            fileBtnText.textContent = 'Escolher imagem';
            const val = urlInput.value.trim();
            if (val.startsWith('https://')) {
                previewImg.src = val;
                previewWrap.classList.remove('is-hidden');
            } else {
                previewWrap.classList.add('is-hidden');
            }
        });

        fileInput.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            fileBtnText.textContent = file.name;
            compressImage(
                file,
                480,
                0.76,
                (dataUrl) => {
                    pendingCoverDataUrl = dataUrl;
                    urlInput.value = '';
                    previewImg.src = dataUrl;
                    previewWrap.classList.remove('is-hidden');
                },
                (err) => {
                    fileInput.value = '';
                    fileBtnText.textContent = 'Escolher imagem';
                    toast(err);
                }
            );
        });

        document.getElementById('cc-add-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = document.getElementById('cc-add-submit');
            submitBtn.disabled = true;
            submitBtn.textContent = 'Salvando...';

            try {
                const category = document.getElementById('cc-category').value;
                const title = document.getElementById('cc-title').value.trim();
                const subtitle = document.getElementById('cc-subtitle').value.trim();
                const year = document.getElementById('cc-year').value.trim();
                const cover = pendingCoverDataUrl || urlInput.value.trim();

                await window.VeyraCatalog.addCustomWork({
                    category,
                    title,
                    subtitle,
                    year,
                    cover
                });

                toast('Obra cadastrada! Já aparece na busca para todos.');
                closeAddModal();
            } catch (err) {
                toast((err && err.message) || 'Erro ao cadastrar obra.');
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Salvar obra';
            }
        });

        document.querySelectorAll('.cc-mod-tab').forEach((tab) => {
            tab.addEventListener('click', () => {
                const target = tab.dataset.modTab;
                document.querySelectorAll('.cc-mod-tab').forEach((t) => {
                    t.classList.toggle('is-active', t === tab);
                });
                const catPanel = document.getElementById('cc-mod-panel-catalog');
                const usersPanel = document.getElementById('cc-mod-panel-users');
                if (target === 'users') {
                    catPanel.classList.add('is-hidden');
                    usersPanel.classList.remove('is-hidden');
                    renderUsersList();
                } else {
                    usersPanel.classList.add('is-hidden');
                    catPanel.classList.remove('is-hidden');
                    renderModList();
                }
            });
        });

        document.addEventListener('veyra:auth-changed', syncAdminVisibility);
        document.addEventListener('veyra:auth-changed', syncCurrentUserPrivate);
        document.addEventListener('veyra:custom-catalog-updated', () => {
            const modModal = document.getElementById('cc-mod-modal');
            if (modModal && !modModal.classList.contains('is-hidden')) {
                renderModList();
            }
        });

        syncAdminVisibility();
    }

    function init() {
        ensureStylesAndModals();
        setTimeout(syncAdminVisibility, 600);
        setTimeout(syncCurrentUserPrivate, 1000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        openAddModal,
        openModModal,
        isAdmin
    };
})();