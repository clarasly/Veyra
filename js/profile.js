/* =========================================================
   PROFILE.JS — Perfil, favoritos e upload de foto no Firestore
   ========================================================= */

window.VeyraProfile = (function () {
    const storage = window.VeyraStorage;
    const ui = window.VeyraUI;
    const fb = window.VeyraFirebase;

    let pendingAvatar = '';

    function getInitial(name) {
        const clean = (name || '').trim();
        return clean ? clean.charAt(0).toUpperCase() : 'V';
    }

    function escapeXml(ch) {
        return ch.replace(/[&<>"']/g, (c) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c]));
    }

    function isSafeAvatarSrc(src) {
        if (!src || typeof src !== 'string') return false;
        return (
            src.startsWith('data:image/') ||
            src.startsWith('img/') ||
            src.startsWith('https://')
        );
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
                const sx = (img.width - side) / 2;
                const sy = (img.height - side) / 2;

                ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
                onDone(canvas.toDataURL('image/jpeg', quality));
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    }

    function createPlaceholderAvatar(name) {
        const div = document.createElement('div');
        div.className = 'profile-avatar-placeholder';
        div.setAttribute('aria-hidden', 'true');
        div.textContent = getInitial(name);
        return div;
    }

    function renderProfile(user) {
        const nameEl = document.getElementById('profile-name');
        const handleEl = document.querySelector('#profile-view .handle');
        const bioEl = document.querySelector('#profile-view .profile-bio');
        const avatarWrap = document.querySelector('#profile-view .profile-avatar-wrap');
        const favValues = document.querySelectorAll('#profile-favorites-panel .top1-box .top1-value');

        if (nameEl) nameEl.textContent = user ? user.name : 'Seu Nome';
        if (handleEl) handleEl.textContent = user ? user.handle : '@seuusuario';
        if (bioEl) {
            bioEl.textContent = user
                ? (user.bio || 'Sem biografia ainda.')
                : 'Faça login para personalizar sua biografia, sua foto e seus favoritos de todos os tempos.';
        }

        if (avatarWrap) {
            avatarWrap.innerHTML = '';
            if (user && isSafeAvatarSrc(user.avatar)) {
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

        const top1 = (user && user.top1) || {};
        const items = [top1.filme, top1.serie, top1.livro, top1.musica];
        favValues.forEach((el, index) => {
            const val = (items[index] || '').trim();
            el.textContent = val || 'A definir';
            el.classList.toggle('is-empty', !val);
        });
    }

    function populateEditModal(user) {
        const nameInput = document.getElementById('edit-name');
        const bioInput = document.getElementById('edit-bio');
        const movieInput = document.getElementById('edit-top-movie');
        const showInput = document.getElementById('edit-top-show');
        const bookInput = document.getElementById('edit-top-book');
        const musicInput = document.getElementById('edit-top-music');
        const previewImg = document.getElementById('edit-avatar-preview');
        const fileInput = document.getElementById('avatar-file-input');

        const top1 = (user && user.top1) || {};
        if (nameInput) nameInput.value = user.name || '';
        if (bioInput) bioInput.value = user.bio || '';
        if (movieInput) movieInput.value = top1.filme || '';
        if (showInput) showInput.value = top1.serie || '';
        if (bookInput) bookInput.value = top1.livro || '';
        if (musicInput) musicInput.value = top1.musica || '';

        pendingAvatar = isSafeAvatarSrc(user.avatar) ? user.avatar : '';
        if (previewImg) {
            previewImg.src = pendingAvatar || buildMonogramDataUrl(user.name);
        }
        if (fileInput) fileInput.value = '';
    }

    function getActiveUser() {
        if (!fb.isConfigured || !fb.auth || !fb.auth.currentUser) return null;
        return storage.getSession();
    }

    function init() {
        renderProfile(getActiveUser());

        document.addEventListener('veyra:auth-changed', (e) => {
            renderProfile(e.detail ? e.detail.user : null);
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
                    file,
                    256,
                    0.82,
                    (dataUrl) => {
                        pendingAvatar = dataUrl;
                        if (previewImg) previewImg.src = dataUrl;
                    },
                    (errMsg) => {
                        fileInput.value = '';
                        ui.toast(errMsg);
                    }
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
                const newBio = document.getElementById('edit-bio').value.trim();
                const newTop1 = {
                    filme: document.getElementById('edit-top-movie').value.trim(),
                    serie: document.getElementById('edit-top-show').value.trim(),
                    livro: document.getElementById('edit-top-book').value.trim(),
                    musica: document.getElementById('edit-top-music').value.trim()
                };

                if (!newName) {
                    ui.toast('O nome de exibição não pode ficar vazio.');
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
                    await fb.db.collection('users').doc(uid).set({
                        id: uid,
                        name: newName,
                        handle: session.handle,
                        bio: newBio,
                        avatar: pendingAvatar,
                        top1: newTop1
                    }, { merge: true });

                    const updatedSession = Object.assign({}, session, {
                        name: newName,
                        bio: newBio,
                        avatar: pendingAvatar,
                        top1: newTop1
                    });

                    storage.setSession(updatedSession);
                    renderProfile(updatedSession);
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
        populateEditModal
    };
})();