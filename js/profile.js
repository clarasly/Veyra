/* =========================================================
   PROFILE.JS — Perfil v2.1: Favoritos + Visitar amigo + Seguir
   ========================================================= */

window.VeyraProfile = (function () {
    const storage = window.VeyraStorage;
    const ui = window.VeyraUI;
    const fb = window.VeyraFirebase;

    const FAV_CATS = [
        { key: 'filme', label: 'Filmes favoritos', catalogCat: 'Filme', square: false },
        { key: 'serie', label: 'Séries favoritas', catalogCat: 'Série', square: false },
        { key: 'livro', label: 'Livros preferidos', catalogCat: 'Livro', square: false },
        { key: 'musica', label: 'Músicas preferidas', catalogCat: 'Música', square: true }
    ];

    let pendingAvatar = '';
    let activeFavModalCat = null;
    let activeFavDraft = [];

    // Perfil atualmente exibido na tela (null = próprio perfil)
    let viewingUserId = null;
    let viewingUserObj = null;
    let unsubFollowers = null;
    let unsubFollowing = null;
    let isFollowingViewing = false;
    let followBusy = false;

    function getInitial(name) {
        const clean = (name || '').trim();
        return clean ? clean.charAt(0).toUpperCase() : 'V';
    }

    function escapeXml(ch) {
        return ch.replace(/[&<>"']/g, (c) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function normalizeHandle(raw) {
        const cleaned = String(raw || '').trim().replace(/^@+/, '').toLowerCase();
        if (!/^[a-z0-9._]{3,24}$/.test(cleaned)) return null;
        return '@' + cleaned;
    }

    function handleToDocKey(handle) {
        return String(handle || '').trim().replace(/^@+/, '').toLowerCase();
    }

    function isSafeImgSrc(src) {
        if (!src || typeof src !== 'string') return false;
        return src.startsWith('data:image/') || src.startsWith('img/') || src.startsWith('https://');
    }

    function buildMonogramDataUrl(name) {
        const letter = escapeXml(getInitial(name));
        const svg =
            "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>" +
            "<rect width='100' height='100' fill='#047857'/>" +
            "<text x='50' y='64' text-anchor='middle' font-family='Georgia,serif' font-size='46' fill='#ffffff'>" +
            letter +
            "</text></svg>";
        return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
    }

    function compressAvatar(file, size, quality, onDone, onError) {
        if (!file || !file.type || !file.type.startsWith('image/')) {
            onError('Escolha um arquivo de imagem válido.');
            return;
        }
        if (file.size > 12 * 1024 * 1024) {
            onError('A imagem é muito grande. Tente uma foto menor que 12 MB.');
            return;
        }
        const reader = new FileReader();
        reader.onerror = () => onError('Não foi possível ler a imagem.');
        reader.onload = (event) => {
            const img = new Image();
            img.onerror = () => onError('Formato de imagem não suportado pelo navegador.');
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext('2d');
                const side = Math.min(img.width, img.height);
                ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
                onDone(canvas.toDataURL('image/jpeg', quality));
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    }

    function normalizeFavs(user) {
        const rawFavs = (user && user.favorites) || {};
        const top1 = (user && user.top1) || {};
        const out = {};
        FAV_CATS.forEach(({ key }) => {
            const arr = Array.isArray(rawFavs[key]) ? rawFavs[key].slice(0, 3) : [];
            while (arr.length < 3) arr.push({ title: '', cover: '' });
            if (!arr[0].title && top1[key]) {
                arr[0] = { title: String(top1[key]), cover: '' };
            }
            out[key] = arr.map((it) => ({
                title: (it && it.title) ? String(it.title) : '',
                cover: (it && isSafeImgSrc(it.cover)) ? String(it.cover) : ''
            }));
        });
        return out;
    }

    function createPlaceholderAvatar(name) {
        const div = document.createElement('div');
        div.className = 'profile-avatar-placeholder';
        div.setAttribute('aria-hidden', 'true');
        div.textContent = getInitial(name);
        return div;
    }

    function getActiveUser() {
        if (!fb.isConfigured || !fb.auth || !fb.auth.currentUser) return null;
        return storage.getSession();
    }

    function isOwnProfile(user) {
        const session = getActiveUser();
        if (!session || !user) return false;
        return session.id === user.id;
    }

    function getDisplayedUser() {
        if (viewingUserId && viewingUserObj) return viewingUserObj;
        return getActiveUser();
    }

    // --- Botões de Voltar / Seguir dinâmicos no cabeçalho do perfil ---
    function ensureProfileVisitControls() {
        const profileView = document.getElementById('profile-view');
        if (!profileView) return {};

        let backBtn = document.getElementById('profile-back-btn');
        if (!backBtn) {
            backBtn = document.createElement('button');
            backBtn.type = 'button';
            backBtn.id = 'profile-back-btn';
            backBtn.className = 'profile-back-btn is-hidden';
            backBtn.textContent = '← Voltar para o meu perfil';
            backBtn.addEventListener('click', () => {
                viewingUserId = null;
                viewingUserObj = null;
                renderProfile(getActiveUser());
                document.dispatchEvent(new CustomEvent('veyra:profile-target-changed', {
                    detail: { userId: (getActiveUser() || {}).id || null }
                }));
            });
            profileView.insertBefore(backBtn, profileView.firstChild);
        }

        const editBtn = document.getElementById('edit-profile-btn');
        let followBtn = document.getElementById('profile-follow-btn');
        if (!followBtn && editBtn && editBtn.parentElement) {
            followBtn = document.createElement('button');
            followBtn.type = 'button';
            followBtn.id = 'profile-follow-btn';
            followBtn.className = 'follow-btn is-hidden';
            followBtn.textContent = 'Seguir';
            followBtn.addEventListener('click', handleFollowToggle);
            editBtn.insertAdjacentElement('afterend', followBtn);
        }

        return { backBtn, editBtn, followBtn };
    }

    function syncFollowButton() {
        const { backBtn, editBtn, followBtn } = ensureProfileVisitControls();
        const displayed = getDisplayedUser();
        const own = !displayed || isOwnProfile(displayed);

        if (backBtn) backBtn.classList.toggle('is-hidden', !viewingUserId || own);
        if (editBtn) editBtn.classList.toggle('is-hidden', !own);
        if (followBtn) {
            followBtn.classList.toggle('is-hidden', own);
            followBtn.textContent = isFollowingViewing ? 'Seguindo' : 'Seguir';
            followBtn.classList.toggle('is-following', isFollowingViewing);
            followBtn.disabled = followBusy;
        }
    }

    function stopFollowListeners() {
        if (unsubFollowers) { unsubFollowers(); unsubFollowers = null; }
        if (unsubFollowing) { unsubFollowing(); unsubFollowing = null; }
    }

    function startFollowListeners(targetUid) {
        stopFollowListeners();
        const followersEl = document.getElementById('profile-followers-count');
        const followingEl = document.getElementById('profile-following-count');

        if (!fb.isConfigured || !targetUid) {
            if (followersEl) followersEl.textContent = '0';
            if (followingEl) followingEl.textContent = '0';
            isFollowingViewing = false;
            syncFollowButton();
            return;
        }

        const myUid = (fb.auth && fb.auth.currentUser) ? fb.auth.currentUser.uid : null;

        unsubFollowers = fb.db.collection('users').doc(targetUid).collection('followers')
            .onSnapshot((snap) => {
                if (followersEl) followersEl.textContent = String(snap.size);
                isFollowingViewing = Boolean(myUid && snap.docs.some((d) => d.id === myUid));
                syncFollowButton();
            }, () => {});

        unsubFollowing = fb.db.collection('users').doc(targetUid).collection('following')
            .onSnapshot((snap) => {
                if (followingEl) followingEl.textContent = String(snap.size);
            }, () => {});
    }

    async function handleFollowToggle() {
        const session = getActiveUser();
        if (!session || !fb.auth.currentUser) {
            ui.toast('Entre na sua conta para seguir pessoas.');
            ui.openModal('auth-modal');
            return;
        }
        const displayed = getDisplayedUser();
        if (!displayed || !displayed.id || isOwnProfile(displayed) || followBusy) return;

        followBusy = true;
        syncFollowButton();

        const myUid = fb.auth.currentUser.uid;
        const targetUid = displayed.id;
        const followerRef = fb.db.collection('users').doc(targetUid).collection('followers').doc(myUid);
        const followingRef = fb.db.collection('users').doc(myUid).collection('following').doc(targetUid);

        try {
            const batch = fb.db.batch();
            if (isFollowingViewing) {
                batch.delete(followerRef);
                batch.delete(followingRef);
            } else {
                batch.set(followerRef, { uid: myUid, createdAt: fb.serverTimestamp() });
                batch.set(followingRef, { uid: targetUid, createdAt: fb.serverTimestamp() });
            }
            await batch.commit();
        } catch (err) {
            ui.toast('Não foi possível atualizar agora. Tente novamente.');
        } finally {
            followBusy = false;
            syncFollowButton();
        }
    }

    // Abre o perfil de qualquer usuário (ex.: clicando no nome no feed)
    async function openUserProfile(uid) {
        if (!uid) return;
        const session = getActiveUser();
        if (session && session.id === uid) {
            viewingUserId = null;
            viewingUserObj = null;
            renderProfile(session);
            ui.showView('profile-view');
            document.dispatchEvent(new CustomEvent('veyra:profile-target-changed', {
                detail: { userId: uid }
            }));
            return;
        }

        try {
            const doc = await fb.db.collection('users').doc(uid).get();
            if (!doc.exists) {
                ui.toast('Perfil não encontrado.');
                return;
            }
            viewingUserId = uid;
            viewingUserObj = Object.assign({ id: doc.id }, doc.data());
            renderProfile(viewingUserObj);
            ui.showView('profile-view');
            document.dispatchEvent(new CustomEvent('veyra:profile-target-changed', {
                detail: { userId: uid }
            }));
        } catch (err) {
            ui.toast('Erro ao carregar o perfil.');
        }
    }

    // --- Modal rápido de favoritos por categoria ---
    function ensureFavCatModal() {
        let overlay = document.getElementById('fav-cat-modal-overlay');
        if (overlay) return overlay;

        overlay = document.createElement('div');
        overlay.id = 'fav-cat-modal-overlay';
        overlay.className = 'fav-cat-modal-overlay is-hidden';
        overlay.innerHTML =
            '<div class="fav-cat-modal" role="dialog" aria-modal="true">' +
            '  <div class="fav-cat-modal-head">' +
            '    <h3 id="fav-cat-modal-title">Editar favoritos</h3>' +
            '    <button type="button" class="fav-add-btn" id="fav-cat-close-btn" aria-label="Fechar">&times;</button>' +
            '  </div>' +
            '  <div id="fav-cat-modal-rows"></div>' +
            '  <div class="fav-cat-modal-actions">' +
            '    <button type="button" class="btn-secondary" id="fav-cat-cancel-btn">Cancelar</button>' +
            '    <button type="button" class="btn-primary" id="fav-cat-save-btn">Salvar</button>' +
            '  </div>' +
            '</div>';

        document.body.appendChild(overlay);
        const close = () => overlay.classList.add('is-hidden');
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
        overlay.querySelector('#fav-cat-close-btn').addEventListener('click', close);
        overlay.querySelector('#fav-cat-cancel-btn').addEventListener('click', close);
        overlay.querySelector('#fav-cat-save-btn').addEventListener('click', saveFavCatModal);
        return overlay;
    }

    function openFavCatModal(catKey) {
        const session = getActiveUser();
        if (!session) {
            ui.toast('Entre na sua conta para editar seus favoritos.');
            ui.openModal('auth-modal');
            return;
        }
        const meta = FAV_CATS.find((c) => c.key === catKey);
        if (!meta) return;

        activeFavModalCat = meta;
        activeFavDraft = normalizeFavs(session)[catKey].map((it) => ({ title: it.title, cover: it.cover }));

        const overlay = ensureFavCatModal();
        overlay.querySelector('#fav-cat-modal-title').textContent = meta.label;
        const rowsWrap = overlay.querySelector('#fav-cat-modal-rows');
        rowsWrap.innerHTML = '';

        activeFavDraft.forEach((item, idx) => {
            const row = document.createElement('div');
            row.className = 'fav-edit-row';

            const thumb = document.createElement('div');
            thumb.className = 'fav-edit-thumb';
            const updateThumb = () => {
                thumb.innerHTML = '';
                if (item.cover && isSafeImgSrc(item.cover)) {
                    const img = document.createElement('img');
                    img.src = item.cover;
                    img.alt = '';
                    thumb.appendChild(img);
                } else {
                    thumb.textContent = String(idx + 1);
                }
            };
            updateThumb();

            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'fav-edit-input';
            input.placeholder = 'Nome #' + (idx + 1);
            input.value = item.title;
            input.addEventListener('input', () => { activeFavDraft[idx].title = input.value; });

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fav-search-btn';
            btn.textContent = 'Capa';
            btn.addEventListener('click', async () => {
                const q = input.value.trim();
                if (!q || !window.VeyraCatalog || typeof window.VeyraCatalog.search !== 'function') {
                    ui.toast('Digite o nome antes de buscar a capa.');
                    return;
                }
                const orig = btn.textContent;
                btn.disabled = true;
                btn.textContent = '...';
                try {
                    const results = await window.VeyraCatalog.search(meta.catalogCat, q, {});
                    if (results && results[0] && results[0].cover) {
                        activeFavDraft[idx].title = results[0].title || q;
                        activeFavDraft[idx].cover = results[0].cover;
                        input.value = activeFavDraft[idx].title;
                        updateThumb();
                        ui.toast('Capa encontrada!');
                    } else {
                        ui.toast('Nenhuma capa encontrada para "' + q + '".');
                    }
                } catch (err) {
                    ui.toast('Erro ao buscar capa.');
                } finally {
                    btn.disabled = false;
                    btn.textContent = orig;
                }
            });

            row.appendChild(thumb);
            row.appendChild(input);
            row.appendChild(btn);
            rowsWrap.appendChild(row);
        });

        overlay.classList.remove('is-hidden');
    }

    async function saveFavCatModal() {
        const session = getActiveUser();
        if (!session || !fb.isConfigured || !activeFavModalCat) return;

        const overlay = ensureFavCatModal();
        const saveBtn = overlay.querySelector('#fav-cat-save-btn');
        const orig = saveBtn.textContent;
        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvando...';

        try {
            const catKey = activeFavModalCat.key;
            const currentFavs = normalizeFavs(session);
            currentFavs[catKey] = activeFavDraft.slice(0, 3).map((it) => ({
                title: String((it && it.title) || '').trim(),
                cover: (it && isSafeImgSrc(it.cover)) ? String(it.cover) : ''
            }));

            const compatTop1 = {};
            FAV_CATS.forEach(({ key }) => {
                compatTop1[key] = currentFavs[key][0] ? currentFavs[key][0].title : '';
            });

            await fb.db.collection('users').doc(fb.auth.currentUser.uid).set({
                favorites: currentFavs,
                top1: compatTop1
            }, { merge: true });

            const updatedSession = Object.assign({}, session, {
                favorites: currentFavs,
                top1: compatTop1
            });

            storage.setSession(updatedSession);
            if (!viewingUserId) renderProfile(updatedSession);
            document.dispatchEvent(new CustomEvent('veyra:auth-changed', {
                detail: { user: updatedSession }
            }));
            overlay.classList.add('is-hidden');
            ui.toast('Favoritos atualizados!');
        } catch (err) {
            ui.toast('Não foi possível salvar os favoritos.');
        } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = orig;
        }
    }

    function renderFavGrids(user) {
        const favs = normalizeFavs(user);
        const canEdit = isOwnProfile(user);

        FAV_CATS.forEach(({ key, label, square }) => {
            const section = document.querySelector('.fav-section[data-fav-cat="' + key + '"]');
            if (section) {
                let header = section.querySelector('.fav-section-header');
                const titleEl = section.querySelector('.fav-section-title');
                if (!header && titleEl) {
                    header = document.createElement('div');
                    header.className = 'fav-section-header';
                    titleEl.parentNode.insertBefore(header, titleEl);
                    header.appendChild(titleEl);
                }
                if (header) {
                    let addBtn = header.querySelector('.fav-add-btn');
                    if (canEdit) {
                        if (!addBtn) {
                            addBtn = document.createElement('button');
                            addBtn.type = 'button';
                            addBtn.className = 'fav-add-btn';
                            addBtn.textContent = '+';
                            addBtn.title = 'Editar ' + label.toLowerCase();
                            addBtn.setAttribute('aria-label', 'Editar ' + label);
                            addBtn.addEventListener('click', () => openFavCatModal(key));
                            header.appendChild(addBtn);
                        }
                    } else if (addBtn) {
                        addBtn.remove();
                    }
                }
            }

            const grid = document.getElementById('fav-grid-' + key);
            if (!grid) return;
            grid.innerHTML = '';

            favs[key].forEach((item) => {
                const card = document.createElement('div');
                card.className = 'fav-card';

                const box = document.createElement('div');
                box.className = 'fav-cover-box' + (square ? ' is-square' : '');
                if (item.cover && isSafeImgSrc(item.cover)) {
                    const img = document.createElement('img');
                    img.src = item.cover;
                    img.alt = item.title || 'Capa favorita';
                    img.loading = 'lazy';
                    img.addEventListener('error', () => { box.innerHTML = '<span>Sem capa</span>'; });
                    box.appendChild(img);
                } else {
                    const span = document.createElement('span');
                    span.textContent = item.title ? 'Sem capa' : '—';
                    box.appendChild(span);
                }

                const title = document.createElement('span');
                title.className = 'fav-card-title' + (item.title ? '' : ' is-empty');
                title.textContent = item.title || 'A definir';

                card.appendChild(box);
                card.appendChild(title);
                grid.appendChild(card);
            });
        });
    }

    function renderProfile(user) {
        const nameEl = document.getElementById('profile-name');
        const handleEl = document.querySelector('#profile-view .handle');
        const bioEl = document.querySelector('#profile-view .profile-bio');
        const avatarWrap = document.querySelector('#profile-view .profile-avatar-wrap');

        if (nameEl) nameEl.textContent = user ? user.name : 'Seu Nome';
        if (handleEl) handleEl.textContent = user ? user.handle : '@seuusuario';
        if (bioEl) {
            bioEl.textContent = user
                ? (user.bio || 'Sem biografia ainda.')
                : 'Faça login para personalizar sua biografia, sua foto e seus favoritos.';
        }

        if (avatarWrap) {
            avatarWrap.innerHTML = '';
            if (user && isSafeImgSrc(user.avatar)) {
                const img = document.createElement('img');
                img.src = user.avatar;
                img.alt = 'Foto de ' + user.name;
                img.className = 'profile-avatar-img';
                img.addEventListener('error', () => {
                    avatarWrap.innerHTML = '';
                    avatarWrap.appendChild(createPlaceholderAvatar(user.name));
                });
                avatarWrap.appendChild(img);
            } else {
                avatarWrap.appendChild(createPlaceholderAvatar(user ? user.name : 'V'));
            }
        }

        renderFavGrids(user);
        syncFollowButton();
        startFollowListeners(user ? user.id : null);
    }

    function hideOldTop1FieldsInEditModal() {
        ['edit-top-movie', 'edit-top-show', 'edit-top-book', 'edit-top-music'].forEach((id) => {
            const el = document.getElementById(id);
            if (el && el.closest('.field')) el.closest('.field').style.display = 'none';
        });
    }

    function populateEditModal(user) {
        hideOldTop1FieldsInEditModal();
        const nameInput = document.getElementById('edit-name');
        const handleInput = document.getElementById('edit-handle');
        const bioInput = document.getElementById('edit-bio');
        const previewImg = document.getElementById('edit-avatar-preview');
        const fileInput = document.getElementById('avatar-file-input');

        if (nameInput) nameInput.value = user.name || '';
        if (handleInput) handleInput.value = user.handle || '';
        if (bioInput) bioInput.value = user.bio || '';

        pendingAvatar = isSafeImgSrc(user.avatar) ? user.avatar : '';
        if (previewImg) previewImg.src = pendingAvatar || buildMonogramDataUrl(user.name);
        if (fileInput) fileInput.value = '';
    }

    function init() {
        hideOldTop1FieldsInEditModal();
        ensureProfileVisitControls();
        renderProfile(getActiveUser());

        document.addEventListener('veyra:auth-changed', (e) => {
            if (!viewingUserId) {
                renderProfile(e.detail ? e.detail.user : null);
            }
        });

        const editBtn = document.getElementById('edit-profile-btn');
        if (editBtn) {
            editBtn.addEventListener('click', () => {
                const session = getActiveUser();
                if (!session) {
                    ui.closeModal('edit-profile-modal');
                    ui.toast('Entre na sua conta para editar seu perfil.');
                    ui.openModal('auth-modal');
                    return;
                }
                populateEditModal(session);
            });
        }

        const fileInput = document.getElementById('avatar-file-input');
        const previewImg = document.getElementById('edit-avatar-preview');
        const removeBtn = document.getElementById('remove-avatar-btn');
        const nameInput = document.getElementById('edit-name');

        if (fileInput) {
            fileInput.addEventListener('change', (e) => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                compressAvatar(
                    file, 256, 0.82,
                    (dataUrl) => { pendingAvatar = dataUrl; if (previewImg) previewImg.src = dataUrl; },
                    (errMsg) => { fileInput.value = ''; ui.toast(errMsg); }
                );
            });
        }

        if (removeBtn) {
            removeBtn.addEventListener('click', () => {
                pendingAvatar = '';
                if (fileInput) fileInput.value = '';
                const currentName = (nameInput && nameInput.value) || (getActiveUser() || {}).name || 'V';
                if (previewImg) previewImg.src = buildMonogramDataUrl(currentName);
            });
        }

        const editForm = document.getElementById('edit-profile-form');
        if (editForm) {
            editForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const session = getActiveUser();
                if (!session || !fb.isConfigured) {
                    ui.closeModal('edit-profile-modal');
                    ui.toast('Entre na sua conta para salvar alterações.');
                    ui.openModal('auth-modal');
                    return;
                }

                const newName = document.getElementById('edit-name').value.trim();
                const handleInput = document.getElementById('edit-handle');
                const newHandle = normalizeHandle(handleInput ? handleInput.value : session.handle);
                const newBio = document.getElementById('edit-bio').value.trim();

                if (!newName) {
                    ui.toast('O nome de exibição não pode ficar vazio.');
                    return;
                }
                if (!newHandle) {
                    ui.toast('Use de 3 a 24 caracteres no @ (letras sem acento, números, ponto ou underline).');
                    return;
                }

                const submitBtn = editForm.querySelector('button[type="submit"]');
                const origText = submitBtn ? submitBtn.textContent : '';
                if (submitBtn) {
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'Salvando...';
                }

                try {
                    const uid = fb.auth.currentUser.uid;
                    const oldKey = handleToDocKey(session.handle);
                    const newKey = handleToDocKey(newHandle);
                    const changedHandle = newKey !== oldKey;

                    if (changedHandle) {
                        const existingSnap = await fb.db.collection('handles').doc(newKey).get();
                        if (existingSnap.exists && existingSnap.data().uid !== uid) {
                            ui.toast('Esse @usuario já está em uso. Escolha outro.');
                            return;
                        }
                    }

                    const batch = fb.db.batch();
                    if (changedHandle) {
                        batch.set(fb.db.collection('handles').doc(newKey), { uid });
                        if (oldKey) batch.delete(fb.db.collection('handles').doc(oldKey));
                    }
                    batch.set(fb.db.collection('users').doc(uid), {
                        id: uid,
                        name: newName,
                        handle: newHandle,
                        bio: newBio,
                        avatar: pendingAvatar
                    }, { merge: true });
                    await batch.commit();

                    const updatedSession = Object.assign({}, session, {
                        name: newName,
                        handle: newHandle,
                        bio: newBio,
                        avatar: pendingAvatar
                    });

                    storage.setSession(updatedSession);
                    if (!viewingUserId) renderProfile(updatedSession);
                    document.dispatchEvent(new CustomEvent('veyra:auth-changed', {
                        detail: { user: updatedSession }
                    }));
                    ui.closeModal('edit-profile-modal');
                    ui.toast('Perfil atualizado!');
                } catch (err) {
                    ui.toast('Não foi possível salvar seu perfil no servidor. Tente novamente.');
                } finally {
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.textContent = origText;
                    }
                }
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        renderProfile,
        populateEditModal,
        openUserProfile,
        openFavCatModal
    };
})();