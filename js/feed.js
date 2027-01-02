/* FEED.JS — Feed(Firestore) + capas + clique no perfil + comentários  */

window.VeyraFeed = (function () {
    const storage = window.VeyraStorage;
    const ui = window.VeyraUI;
    const fb = window.VeyraFirebase;

    const DEFAULT_COVER_HINT = 'Digite o título acima para buscar a capa automaticamente.';

    let activeCategory = 'todos';
    let searchQuery = '';
    let activeProfileTab = 'favoritos';
    let pendingDeleteId = null;
    let pendingDeleteTimer = null;

    let reviewsCache = [];
    let usersMap = new Map();
    let reviewsLoaded = false;
    let reviewsError = '';
    const likeBusyIds = new Set();

    // Estado dos comentários ao vivo
    const openCommentsIds = new Set();
    const commentsCache = new Map();
    const commentUnsubs = new Map();
    const commentBusyIds = new Set();

    let pendingCover = '';
    let coverSource = 'none';
    let pendingWorkMeta = { subtitle: '', year: '', source: '' };

    let catalogTimer = null;
    let catalogAbort = null;
    let lastPickedKey = '';

    function getActiveUser() {
        if (!fb.isConfigured || !fb.auth || !fb.auth.currentUser) return null;
        return storage.getSession();
    }

    function normalizeText(str) {
        return String(str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
    }

    function normalizeRating(raw) {
        const num = parseFloat(raw);
        if (Number.isNaN(num)) return 5;
        return Math.min(5, Math.max(0.5, Math.round(num * 2) / 2));
    }

    function formatRating(val) {
        return val.toFixed(1).replace('.', ',');
    }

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

    function createCommentIcon() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', '17');
        svg.setAttribute('height', '17');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');

        const path = document.createElementNS(ns, 'path');
        path.setAttribute(
            'd',
            'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z'
        );
        svg.appendChild(path);
        return svg;
    }

    function timestampToDate(value, fallbackIso) {
        if (value && typeof value.toDate === 'function') {
            return value.toDate();
        }
        if (value instanceof Date) return value;
        if (typeof value === 'string' && value) {
            const parsed = new Date(value);
            if (!Number.isNaN(parsed.getTime())) return parsed;
        }
        if (fallbackIso) {
            const parsedFallback = new Date(fallbackIso);
            if (!Number.isNaN(parsedFallback.getTime())) return parsedFallback;
        }
        return null;
    }

    function formatRelativeTime(createdAt, fallbackIso) {
        const date = timestampToDate(createdAt, fallbackIso);
        if (!date) return 'Agora mesmo';

        const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
        if (diffSec < 60) return 'Agora mesmo';

        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return 'há ' + diffMin + ' min';

        const diffHours = Math.floor(diffMin / 60);
        if (diffHours < 24) return 'há ' + diffHours + ' h';

        const diffDays = Math.floor(diffHours / 24);
        if (diffDays < 7) return 'há ' + diffDays + ' d';

        return date.toLocaleDateString('pt-BR');
    }

    function getInitial(name) {
        const clean = String(name || '').trim();
        return clean ? clean.charAt(0).toUpperCase() : 'V';
    }

    function isSafeAvatarSrc(src) {
        if (!src || typeof src !== 'string') return false;
        return (
            src.startsWith('data:image/') ||
            src.startsWith('img/') ||
            src.startsWith('https://')
        );
    }

    function isSafeCoverSrc(src) {
        if (!src || typeof src !== 'string') return false;
        const trimmed = src.trim();
        if (!trimmed) return false;
        if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed)) return true;
        if (trimmed.startsWith('img/')) return true;
        try {
            const parsed = new URL(trimmed);
            return parsed.protocol === 'https:';
        } catch (err) {
            return false;
        }
    }

    function getSearchKey(category, query) {
        return normalizeText(category) + ':' + normalizeText(query);
    }

    function openAuthorProfile(userId) {
        if (!userId) return;
        const session = getActiveUser();
        if (session && session.id === userId) {
            ui.showView('profile-view');
            if (window.VeyraProfile && typeof window.VeyraProfile.renderProfile === 'function') {
                window.VeyraProfile.renderProfile();
            }
            return;
        }
        if (window.VeyraProfile && typeof window.VeyraProfile.openUserProfile === 'function') {
            window.VeyraProfile.openUserProfile(userId);
        }
    }

    function compressCover(file, maxDim, quality, onDone, onError) {
        if (!file || !file.type || !file.type.startsWith('image/')) {
            onError('Escolha um arquivo de imagem válido.');
            return;
        }
        if (file.size > 12 * 1024 * 1024) {
            onError('A imagem é muito grande. Tente uma menor que 12 MB.');
            return;
        }

        const reader = new FileReader();
        reader.onerror = () => onError('Não foi possível ler a imagem.');
        reader.onload = (event) => {
            const img = new Image();
            img.onerror = () => onError('Formato de imagem não suportado pelo navegador.');
            img.onload = () => {
                const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                const targetW = Math.max(1, Math.round(img.width * scale));
                const targetH = Math.max(1, Math.round(img.height * scale));

                const canvas = document.createElement('canvas');
                canvas.width = targetW;
                canvas.height = targetH;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    onError('Não foi possível processar a imagem neste navegador.');
                    return;
                }

                ctx.fillStyle = '#111313';
                ctx.fillRect(0, 0, targetW, targetH);
                ctx.drawImage(img, 0, 0, targetW, targetH);
                onDone(canvas.toDataURL('image/jpeg', quality));
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    }

    function setCoverStatus(message, isSelected) {
        const el = document.getElementById('cover-status-text');
        if (!el) return;
        el.textContent = message || DEFAULT_COVER_HINT;
        el.classList.toggle('is-selected', Boolean(isSelected));
    }

    function syncCoverShape() {
        const previewBox = document.getElementById('review-cover-preview-box');
        const categoryEl = document.getElementById('review-category');
        if (!previewBox || !categoryEl) return;
        previewBox.classList.toggle('is-square', normalizeText(categoryEl.value) === 'musica');
    }

    function setCoverPlaceholderState(hasValue) {
        const previewBox = document.getElementById('review-cover-preview-box');
        const previewImg = document.getElementById('review-cover-preview');
        const placeholder = document.getElementById('review-cover-placeholder');
        const removeBtn = document.getElementById('remove-cover-btn');

        if (previewImg) previewImg.classList.add('is-hidden');
        if (placeholder) placeholder.classList.remove('is-hidden');
        if (previewBox) previewBox.classList.add('is-empty');
        if (removeBtn) removeBtn.classList.toggle('is-hidden', !hasValue);
    }

    function showCoverPreview(src) {
        const previewImg = document.getElementById('review-cover-preview');
        if (!previewImg) return;

        if (!src) {
            previewImg.removeAttribute('src');
            setCoverPlaceholderState(false);
            return;
        }

        previewImg.src = src;
    }

    function resetCoverPicker(closeDetails) {
        pendingCover = '';
        coverSource = 'none';
        pendingWorkMeta = { subtitle: '', year: '', source: '' };

        const fileInput = document.getElementById('review-cover-file');
        const urlInput = document.getElementById('review-cover-url');
        const details = document.getElementById('manual-cover-details');

        if (fileInput) fileInput.value = '';
        if (urlInput) urlInput.value = '';
        if (closeDetails && details) details.open = false;

        showCoverPreview('');
        setCoverStatus(DEFAULT_COVER_HINT, false);
        syncCoverShape();
    }

    function isCatalogDropdownOpen() {
        const dropdown = document.getElementById('catalog-results');
        return Boolean(dropdown && !dropdown.classList.contains('is-hidden'));
    }

    function closeCatalogDropdown() {
        const dropdown = document.getElementById('catalog-results');
        if (!dropdown) return;
        dropdown.classList.add('is-hidden');
        dropdown.innerHTML = '';
    }

    function cancelPendingCatalogSearch() {
        clearTimeout(catalogTimer);
        if (catalogAbort) {
            catalogAbort.abort();
            catalogAbort = null;
        }
    }

    function showCatalogStatus(text, isError) {
        const dropdown = document.getElementById('catalog-results');
        if (!dropdown) return;
        dropdown.innerHTML = '';

        const status = document.createElement('div');
        status.className = 'catalog-status' + (isError ? ' is-error' : '');
        status.textContent = text;
        dropdown.appendChild(status);
        dropdown.classList.remove('is-hidden');
    }

    function selectCatalogItem(item) {
        const titleEl = document.getElementById('review-title');
        const categoryEl = document.getElementById('review-category');
        const coverFileInput = document.getElementById('review-cover-file');
        const coverUrlInput = document.getElementById('review-cover-url');

        cancelPendingCatalogSearch();

        if (titleEl) titleEl.value = item.title;
        lastPickedKey = getSearchKey(categoryEl ? categoryEl.value : '', item.title);
        pendingWorkMeta = {
            subtitle: item.subtitle || '',
            year: item.year || '',
            source: item.source || ''
        };

        if (coverFileInput) coverFileInput.value = '';
        if (coverUrlInput) coverUrlInput.value = '';

        if (item.cover && isSafeCoverSrc(item.cover)) {
            pendingCover = item.cover;
            coverSource = 'catalog';
            showCoverPreview(item.cover);
            setCoverStatus(
                'Capa selecionada: ' + item.title + (item.year ? ' (' + item.year + ')' : ''),
                true
            );
        } else {
            pendingCover = '';
            coverSource = 'none';
            showCoverPreview('');
            setCoverStatus('Essa obra não tem capa no catálogo. Você pode enviar uma abaixo.', false);
        }

        closeCatalogDropdown();
    }

    function renderCatalogResults(items, category) {
        const dropdown = document.getElementById('catalog-results');
        if (!dropdown) return;
        dropdown.innerHTML = '';

        if (!items || items.length === 0) {
            showCatalogStatus('Nenhuma obra encontrada. Você pode escrever o título e enviar uma capa manualmente.', false);
            return;
        }

        const isMusic = normalizeText(category) === 'musica';

        items.forEach((item) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'catalog-option';
            btn.setAttribute('role', 'option');

            const thumb = document.createElement('div');
            thumb.className = 'catalog-thumb' + (isMusic ? ' is-square' : '');

            if (item.cover && isSafeCoverSrc(item.cover)) {
                const img = document.createElement('img');
                img.src = item.cover;
                img.alt = '';
                img.loading = 'lazy';
                img.addEventListener('error', () => {
                    img.remove();
                    const empty = document.createElement('span');
                    empty.className = 'catalog-thumb-empty';
                    empty.textContent = 'Sem capa';
                    thumb.appendChild(empty);
                });
                thumb.appendChild(img);
            } else {
                const empty = document.createElement('span');
                empty.className = 'catalog-thumb-empty';
                empty.textContent = 'Sem capa';
                thumb.appendChild(empty);
            }

            const info = document.createElement('div');
            info.className = 'catalog-option-info';

            const title = document.createElement('span');
            title.className = 'catalog-option-title';
            title.textContent = item.title;

            const metaParts = [];
            if (item.year) metaParts.push(item.year);
            if (item.subtitle) metaParts.push(item.subtitle);

            const meta = document.createElement('span');
            meta.className = 'catalog-option-meta';
            meta.textContent = metaParts.join(' · ') || 'Catálogo Veyra';

            info.appendChild(title);
            info.appendChild(meta);

            btn.appendChild(thumb);
            btn.appendChild(info);
            btn.addEventListener('click', () => selectCatalogItem(item));
            dropdown.appendChild(btn);
        });

        dropdown.classList.remove('is-hidden');
    }

    async function runCatalogSearch() {
        const titleEl = document.getElementById('review-title');
        const categoryEl = document.getElementById('review-category');
        if (!titleEl || !categoryEl) return;

        const query = titleEl.value.trim();
        const category = categoryEl.value;

        if (query.length < 2) {
            closeCatalogDropdown();
            return;
        }

        if (!window.VeyraCatalog || typeof window.VeyraCatalog.search !== 'function') {
            showCatalogStatus('Arquivo js/catalog.js não encontrado. Confira a tag script no index.html.', true);
            return;
        }

        if (catalogAbort) catalogAbort.abort();
        catalogAbort = new AbortController();
        const signal = catalogAbort.signal;

        showCatalogStatus('Buscando capas...', false);

        try {
            const results = await window.VeyraCatalog.search(category, query, { signal });
            if (signal.aborted) return;
            renderCatalogResults(results, category);
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            showCatalogStatus((err && err.message) || 'Erro ao buscar no catálogo.', true);
        }
    }

    function scheduleCatalogSearch() {
        cancelPendingCatalogSearch();
        const titleEl = document.getElementById('review-title');
        const categoryEl = document.getElementById('review-category');
        if (!titleEl || !categoryEl) return;

        const query = titleEl.value.trim();
        if (query.length < 2) {
            closeCatalogDropdown();
            return;
        }

        if (getSearchKey(categoryEl.value, query) === lastPickedKey) {
            return;
        }

        catalogTimer = setTimeout(runCatalogSearch, 420);
    }

    function resolveAuthor(review) {
        const session = getActiveUser();
        if (session && review.authorId && session.id === review.authorId) {
            return {
                name: session.name || review.authorName || 'Usuário Veyra',
                handle: session.handle || review.authorHandle || '@usuario',
                avatar: session.avatar || ''
            };
        }

        if (review.authorId && usersMap.has(review.authorId)) {
            const live = usersMap.get(review.authorId);
            return {
                name: live.name || review.authorName || 'Usuário Veyra',
                handle: live.handle || review.authorHandle || '@usuario',
                avatar: live.avatar || ''
            };
        }

        return {
            name: review.authorName || 'Usuário Veyra',
            handle: review.authorHandle || '@usuario',
            avatar: review.authorAvatar || ''
        };
    }

    function getFilteredReviews() {
        const query = normalizeText(searchQuery);

        return reviewsCache.filter((review) => {
            if (!review) return false;

            const catMatch =
                activeCategory === 'todos' ||
                normalizeText(review.category) === activeCategory;

            if (!catMatch) return false;
            if (!query) return true;

            const author = resolveAuthor(review);
            const haystack = normalizeText(
                [
                    review.title,
                    review.text,
                    review.category,
                    review.workSubtitle || '',
                    review.workYear || '',
                    author.name,
                    author.handle
                ].join(' ')
            );

            return haystack.indexOf(query) !== -1;
        });
    }

    function createAvatarFallback(name) {
        const div = document.createElement('div');
        div.className = 'review-avatar-placeholder';
        div.setAttribute('aria-hidden', 'true');
        div.textContent = getInitial(name);
        return div;
    }

    function createAvatarElement(author) {
        if (isSafeAvatarSrc(author.avatar)) {
            const img = document.createElement('img');
            img.src = author.avatar;
            img.alt = 'Foto de ' + author.name;
            img.className = 'review-avatar';
            img.addEventListener('error', () => {
                if (img.parentElement) {
                    img.replaceWith(createAvatarFallback(author.name));
                }
            });
            return img;
        }
        return createAvatarFallback(author.name);
    }

    function createHeartIcon(filled) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', '17');
        svg.setAttribute('height', '17');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', filled ? 'currentColor' : 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');

        const path = document.createElementNS(ns, 'path');
        path.setAttribute(
            'd',
            'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z'
        );
        svg.appendChild(path);
        return svg;
    }

    function createTrashIcon() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', '16');
        svg.setAttribute('height', '16');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.9');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');

        const shapes = [
            ['polyline', { points: '3 6 5 6 21 6' }],
            ['path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }],
            ['path', { d: 'M10 11v6' }],
            ['path', { d: 'M14 11v6' }],
            ['path', { d: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }]
        ];

        shapes.forEach(([tag, attrs]) => {
            const el = document.createElementNS(ns, tag);
            Object.keys(attrs).forEach((k) => el.setAttribute(k, attrs[k]));
            svg.appendChild(el);
        });
        return svg;
    }

    function createEmptyBox(title, description, buttonLabel, onButtonClick) {
        const box = document.createElement('div');
        box.className = 'empty-state';

        const heading = document.createElement('h2');
        heading.className = 'empty-title';
        heading.textContent = title;

        const text = document.createElement('p');
        text.className = 'empty-text';
        text.textContent = description;

        box.appendChild(heading);
        box.appendChild(text);

        if (buttonLabel && typeof onButtonClick === 'function') {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-secondary empty-cta';
            btn.textContent = buttonLabel;
            btn.addEventListener('click', onButtonClick);
            box.appendChild(btn);
        }

        return box;
    }

    function clearFilters() {
        activeCategory = 'todos';
        searchQuery = '';

        const searchInput = document.getElementById('search-input');
        if (searchInput) searchInput.value = '';

        document.querySelectorAll('#filter-chips .chip').forEach((chip) => {
            chip.classList.toggle('active', chip.dataset.category === 'todos');
        });

        renderFeed();
    }

    async function handleToggleLike(reviewId) {
        const session = getActiveUser();
        if (!session || !fb.auth.currentUser) {
            ui.toast('Entre na sua conta para curtir resenhas.');
            ui.openModal('auth-modal');
            return;
        }
        if (likeBusyIds.has(reviewId)) return;

        const target = reviewsCache.find((r) => r && r.id === reviewId);
        if (!target) return;

        const uid = fb.auth.currentUser.uid;
        const likes = Array.isArray(target.likes) ? target.likes : [];
        const isLiked = likes.indexOf(uid) !== -1;

        likeBusyIds.add(reviewId);
        try {
            await fb.db.collection('reviews').doc(reviewId).update({
                likes: isLiked ? fb.arrayRemove(uid) : fb.arrayUnion(uid)
            });
        } catch (err) {
            ui.toast('Não foi possível atualizar a curtida agora.');
        } finally {
            likeBusyIds.delete(reviewId);
        }
    }

    function ensureCommentsListener(reviewId) {
        if (!fb.isConfigured || !reviewId || commentUnsubs.has(reviewId)) return;

        const unsub = fb.db
            .collection('reviews')
            .doc(reviewId)
            .collection('comments')
            .orderBy('createdAt', 'asc')
            .onSnapshot(
                (snapshot) => {
                    const list = snapshot.docs.map((doc) =>
                        Object.assign({ id: doc.id }, doc.data())
                    );
                    commentsCache.set(reviewId, list);
                    renderAll();
                },
                () => {
                    commentsCache.set(reviewId, []);
                }
            );

        commentUnsubs.set(reviewId, unsub);
    }

    function toggleCommentsPanel(reviewId) {
        if (openCommentsIds.has(reviewId)) {
            openCommentsIds.delete(reviewId);
        } else {
            openCommentsIds.add(reviewId);
            ensureCommentsListener(reviewId);
        }
        renderAll();
    }

    async function handleAddComment(reviewId, inputEl, submitBtn) {
        const session = getActiveUser();
        if (!session || !fb.auth.currentUser) {
            ui.toast('Entre na sua conta para comentar.');
            ui.openModal('auth-modal');
            return;
        }
        const text = (inputEl && inputEl.value.trim()) || '';
        if (!text || commentBusyIds.has(reviewId)) return;

        commentBusyIds.add(reviewId);
        if (submitBtn) submitBtn.disabled = true;

        try {
            const reviewRef = fb.db.collection('reviews').doc(reviewId);
            await reviewRef.collection('comments').add({
                authorId: fb.auth.currentUser.uid,
                authorName: session.name || 'Usuário Veyra',
                authorHandle: session.handle || '@usuario',
                authorAvatar: session.avatar || '',
                text,
                createdAt: fb.serverTimestamp(),
                createdAtClient: new Date().toISOString()
            });

            if (typeof firebase !== 'undefined' && firebase.firestore && firebase.firestore.FieldValue) {
                await reviewRef.update({
                    commentsCount: firebase.firestore.FieldValue.increment(1)
                });
            }

            if (inputEl) inputEl.value = '';
        } catch (err) {
            ui.toast('Não foi possível enviar o comentário agora.');
        } finally {
            commentBusyIds.delete(reviewId);
            if (submitBtn) submitBtn.disabled = false;
        }
    }

    async function handleDeleteComment(reviewId, commentId) {
        const session = getActiveUser();
        if (!session || !fb.auth.currentUser) return;

        try {
            const reviewRef = fb.db.collection('reviews').doc(reviewId);
            await reviewRef.collection('comments').doc(commentId).delete();
            if (typeof firebase !== 'undefined' && firebase.firestore && firebase.firestore.FieldValue) {
                await reviewRef.update({
                    commentsCount: firebase.firestore.FieldValue.increment(-1)
                });
            }
        } catch (err) {
            ui.toast('Não foi possível excluir o comentário.');
        }
    }

    async function handleDeleteClick(reviewId) {
        const session = getActiveUser();
        if (!session || !fb.auth.currentUser) return;

        if (pendingDeleteId !== reviewId) {
            pendingDeleteId = reviewId;
            clearTimeout(pendingDeleteTimer);
            pendingDeleteTimer = setTimeout(() => {
                pendingDeleteId = null;
                renderAll();
            }, 3500);
            renderAll();
            return;
        }

        clearTimeout(pendingDeleteTimer);
        pendingDeleteId = null;

        try {
            await fb.db.collection('reviews').doc(reviewId).delete();
            ui.toast('Resenha excluída.');
        } catch (err) {
            ui.toast('Não foi possível excluir a resenha agora.');
            renderAll();
        }
    }

    function createCommentsSection(review, currentUser) {
        const section = document.createElement('div');
        section.className = 'review-comments-section';

        const listEl = document.createElement('div');
        listEl.className = 'comments-list';

        const comments = commentsCache.get(review.id);
        if (!comments) {
            const loading = document.createElement('p');
            loading.className = 'comments-empty';
            loading.textContent = 'Carregando comentários...';
            listEl.appendChild(loading);
        } else if (comments.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'comments-empty';
            empty.textContent = 'Nenhum comentário ainda. Seja o primeiro!';
            listEl.appendChild(empty);
        } else {
            comments.forEach((c) => {
                const cAuthor = resolveAuthor(c);
                const item = document.createElement('div');
                item.className = 'comment-item';

                const avatarBtn = document.createElement('button');
                avatarBtn.type = 'button';
                avatarBtn.className = 'comment-author-trigger';
                avatarBtn.addEventListener('click', () => openAuthorProfile(c.authorId));
                avatarBtn.appendChild(createAvatarElement(cAuthor));

                const content = document.createElement('div');
                content.className = 'comment-content';

                const meta = document.createElement('div');
                meta.className = 'comment-meta';

                const nameBtn = document.createElement('button');
                nameBtn.type = 'button';
                nameBtn.className = 'comment-author-name';
                nameBtn.textContent = cAuthor.name;
                nameBtn.addEventListener('click', () => openAuthorProfile(c.authorId));

                const time = document.createElement('span');
                time.className = 'comment-time';
                time.textContent = formatRelativeTime(c.createdAt, c.createdAtClient);

                meta.appendChild(nameBtn);
                meta.appendChild(time);

                if (currentUser && c.authorId === currentUser.id) {
                    const delBtn = document.createElement('button');
                    delBtn.type = 'button';
                    delBtn.className = 'comment-delete-btn';
                    delBtn.textContent = 'Excluir';
                    delBtn.addEventListener('click', () => handleDeleteComment(review.id, c.id));
                    meta.appendChild(delBtn);
                }

                const text = document.createElement('p');
                text.className = 'comment-text';
                text.textContent = c.text || '';

                content.appendChild(meta);
                content.appendChild(text);

                item.appendChild(avatarBtn);
                item.appendChild(content);
                listEl.appendChild(item);
            });
        }

        const form = document.createElement('form');
        form.className = 'comment-form';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'comment-input';
        input.placeholder = currentUser
            ? 'Escreva um comentário...'
            : 'Entre na sua conta para comentar...';
        input.maxLength = 280;

        const submitBtn = document.createElement('button');
        submitBtn.type = 'submit';
        submitBtn.className = 'btn-primary comment-submit-btn';
        submitBtn.textContent = 'Enviar';

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            handleAddComment(review.id, input, submitBtn);
        });

        form.appendChild(input);
        form.appendChild(submitBtn);

        section.appendChild(listEl);
        section.appendChild(form);
        return section;
    }

    function createReviewCard(review, currentUser) {
        const author = resolveAuthor(review);
        const likes = Array.isArray(review.likes) ? review.likes : [];
        const isLiked = Boolean(currentUser && likes.indexOf(currentUser.id) !== -1);
        const isOwner = Boolean(currentUser && review.authorId && review.authorId === currentUser.id);
        const isConfirmingDelete = pendingDeleteId === review.id;
        const hasCover = isSafeCoverSrc(review.cover);
        const isCommentsOpen = openCommentsIds.has(review.id);
        const liveComments = commentsCache.get(review.id);
        const commentsCount = Array.isArray(liveComments)
            ? liveComments.length
            : Math.max(0, Number(review.commentsCount) || 0);

        const card = document.createElement('article');
        card.className = 'review-card';
        card.dataset.reviewId = review.id || '';

        const header = document.createElement('div');
        header.className = 'review-card-header';

        const authorWrap = document.createElement('button');
        authorWrap.type = 'button';
        authorWrap.className = 'review-author review-author-link';
        authorWrap.setAttribute('aria-label', 'Ver perfil de ' + author.name);
        authorWrap.addEventListener('click', () => openAuthorProfile(review.authorId));
        authorWrap.appendChild(createAvatarElement(author));

        const authorMeta = document.createElement('div');
        authorMeta.className = 'review-author-meta';

        const authorName = document.createElement('strong');
        authorName.className = 'review-author-name';
        authorName.textContent = author.name;

        const authorSub = document.createElement('span');
        authorSub.className = 'review-author-sub';
        authorSub.textContent = author.handle + ' · ' + formatRelativeTime(review.createdAt, review.createdAtClient);

        authorMeta.appendChild(authorName);
        authorMeta.appendChild(authorSub);
        authorWrap.appendChild(authorMeta);

        const categoryBadge = document.createElement('span');
        categoryBadge.className = 'category-tag';
        categoryBadge.textContent = review.category || 'Geral';

        header.appendChild(authorWrap);
        header.appendChild(categoryBadge);

        const body = document.createElement('div');
        body.className = 'review-card-body' + (hasCover ? ' has-cover' : '');

        if (hasCover) {
            const coverWrap = document.createElement('div');
            const isMusic = normalizeText(review.category) === 'musica';
            coverWrap.className = 'review-cover-wrap' + (isMusic ? ' is-square' : '');

            const coverImg = document.createElement('img');
            coverImg.src = review.cover;
            coverImg.alt = 'Capa de ' + (review.title || 'obra');
            coverImg.className = 'review-cover-img';
            coverImg.loading = 'lazy';
            coverImg.addEventListener('error', () => {
                coverWrap.remove();
                body.classList.remove('has-cover');
            });

            coverWrap.appendChild(coverImg);
            body.appendChild(coverWrap);
        }

        const metaHead = document.createElement('div');
        metaHead.className = 'review-meta-head';

        const title = document.createElement('h2');
        title.className = 'review-title';
        title.textContent = review.title || 'Sem título';

        const ratingValue = normalizeRating(review.rating);
        const starsWrap = document.createElement('div');
        starsWrap.className = 'review-stars';
        starsWrap.setAttribute('role', 'img');
        starsWrap.setAttribute('aria-label', formatRating(ratingValue) + ' de 5 estrelas');

        for (let i = 1; i <= 5; i += 1) {
            const slot = document.createElement('span');
            let state = 'is-empty';
            if (ratingValue >= i) state = 'is-full';
            else if (ratingValue >= i - 0.5) state = 'is-half';
            slot.className = 'review-star ' + state;

            const bg = document.createElement('span');
            bg.className = 'star-layer star-bg';
            bg.appendChild(createStarSvg());

            const fg = document.createElement('span');
            fg.className = 'star-layer star-fg';
            fg.appendChild(createStarSvg());

            slot.appendChild(bg);
            slot.appendChild(fg);
            starsWrap.appendChild(slot);
        }

        const scoreLabel = document.createElement('span');
        scoreLabel.className = 'review-score-label';
        scoreLabel.textContent = formatRating(ratingValue);
        starsWrap.appendChild(scoreLabel);

        metaHead.appendChild(title);
        metaHead.appendChild(starsWrap);

       const text = document.createElement('p');
        text.className = 'review-text';
        text.textContent = review.text || '';

        body.appendChild(metaHead);

        if (review.hasSpoiler === true) {
            const spoilerWrap = document.createElement('div');
            spoilerWrap.className = 'spoiler-box';

            const spoilerOverlay = document.createElement('div');
            spoilerOverlay.className = 'spoiler-overlay';

            const spoilerTag = document.createElement('span');
            spoilerTag.className = 'spoiler-badge';
            spoilerTag.textContent = 'Contém spoiler';

            const revealBtn = document.createElement('button');
            revealBtn.type = 'button';
            revealBtn.className = 'spoiler-reveal-btn';
            revealBtn.textContent = 'Ver spoiler';
            revealBtn.addEventListener('click', () => {
                spoilerWrap.classList.add('is-revealed');
            });

            spoilerOverlay.appendChild(spoilerTag);
            spoilerOverlay.appendChild(revealBtn);

            text.classList.add('is-spoiler-hidden');
            spoilerWrap.appendChild(text);
            spoilerWrap.appendChild(spoilerOverlay);
            body.appendChild(spoilerWrap);
        } else {
            body.appendChild(text);
        }

        const footer = document.createElement('div');
        footer.className = 'review-card-footer';

        const likeBtn = document.createElement('button');
        likeBtn.type = 'button';
        likeBtn.className = 'review-action-btn like-btn' + (isLiked ? ' is-liked' : '');
        likeBtn.setAttribute('aria-pressed', String(isLiked));
        likeBtn.setAttribute('aria-label', isLiked ? 'Remover curtida' : 'Curtir resenha');
        likeBtn.appendChild(createHeartIcon(isLiked));

        const likeCount = document.createElement('span');
        likeCount.textContent = String(likes.length);
        likeBtn.appendChild(likeCount);

        likeBtn.addEventListener('click', () => handleToggleLike(review.id));
        footer.appendChild(likeBtn);

        const commentBtn = document.createElement('button');
        commentBtn.type = 'button';
        commentBtn.className = 'review-action-btn comment-btn' + (isCommentsOpen ? ' is-active' : '');
        commentBtn.setAttribute('aria-expanded', String(isCommentsOpen));
        commentBtn.setAttribute('aria-label', 'Abrir comentários');
        commentBtn.appendChild(createCommentIcon());

        const commentCount = document.createElement('span');
        commentCount.textContent = String(commentsCount);
        commentBtn.appendChild(commentCount);

        commentBtn.addEventListener('click', () => toggleCommentsPanel(review.id));
        footer.appendChild(commentBtn);

        if (isOwner) {
            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className =
                'review-action-btn delete-btn' + (isConfirmingDelete ? ' is-confirming' : '');
            deleteBtn.appendChild(createTrashIcon());

            const delLabel = document.createElement('span');
            delLabel.textContent = isConfirmingDelete ? 'Confirmar?' : 'Excluir';
            deleteBtn.appendChild(delLabel);

            deleteBtn.addEventListener('click', () => handleDeleteClick(review.id));
            footer.appendChild(deleteBtn);
        }

        card.appendChild(header);
        card.appendChild(body);
        card.appendChild(footer);

        if (isCommentsOpen) {
            card.appendChild(createCommentsSection(review, currentUser));
        }

        return card;
    }

    function getFilteredUsers() {
        const query = normalizeText(searchQuery);
        if (!query) return [];

        const results = [];
        usersMap.forEach((u, id) => {
            const haystack = normalizeText([u.name, u.handle].join(' '));
            if (haystack.indexOf(query) !== -1) {
                results.push({ id, name: u.name, handle: u.handle, avatar: u.avatar });
            }
        });
        return results.slice(0, 6);
    }

    function createUserSearchSection(users) {
        const section = document.createElement('section');
        section.className = 'user-search-results';

        const heading = document.createElement('h3');
        heading.className = 'user-search-title';
        heading.textContent = users.length === 1 ? 'Perfil encontrado' : 'Perfis encontrados';
        section.appendChild(heading);

        const grid = document.createElement('div');
        grid.className = 'user-search-grid';

        users.forEach((u) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'user-search-card';
            btn.addEventListener('click', () => openAuthorProfile(u.id));

            btn.appendChild(createAvatarElement(u));

            const info = document.createElement('div');
            info.className = 'user-search-info';

            const name = document.createElement('strong');
            name.className = 'user-search-name';
            name.textContent = u.name;

            const handle = document.createElement('span');
            handle.className = 'user-search-handle';
            handle.textContent = u.handle;

            info.appendChild(name);
            info.appendChild(handle);
            btn.appendChild(info);
            grid.appendChild(btn);
        });

        section.appendChild(grid);
        return section;
    }

    function renderFeed() {
        const feedList = document.getElementById('feed-list');
        if (!feedList) return;

        feedList.innerHTML = '';

        if (!fb.isConfigured) {
            feedList.appendChild(
                createEmptyBox(
                    'Falta conectar o Firebase',
                    'Cole o firebaseConfig do seu projeto em js/firebase-config.js para ativar o feed compartilhado.'
                )
            );
            return;
        }

        if (!reviewsLoaded) {
            feedList.appendChild(
                createEmptyBox('Carregando resenhas...', 'Buscando as novidades da comunidade Veyra.')
            );
            return;
        }

        if (reviewsError) {
            feedList.appendChild(createEmptyBox('Erro ao carregar o feed', reviewsError));
            return;
        }

        const filteredUsers = getFilteredUsers();
        const filtered = getFilteredReviews();
        const currentUser = getActiveUser();

        if (filteredUsers.length > 0) {
            feedList.appendChild(createUserSearchSection(filteredUsers));
        }

        if (reviewsCache.length === 0 && filteredUsers.length === 0) {
            feedList.appendChild(
                createEmptyBox(
                    'Nenhuma resenha ainda',
                    'Seja a primeira pessoa a compartilhar um filme, série, livro ou música por aqui.',
                    'Escrever primeira resenha',
                    () => {
                        const openBtn = document.getElementById('open-review-btn');
                        if (openBtn) openBtn.click();
                    }
                )
            );
            return;
        }

        if (filtered.length === 0 && filteredUsers.length === 0) {
            feedList.appendChild(
                createEmptyBox(
                    'Nada encontrado por aqui',
                    'Nenhum perfil ou resenha combinou com essa busca.',
                    'Limpar filtros',
                    clearFilters
                )
            );
            return;
        }

        filtered.forEach((review) => {
            feedList.appendChild(createReviewCard(review, currentUser));
        });
    }

    function ensureProfileReviewsPanel() {
        let panel = document.getElementById('profile-reviews-panel');
        if (panel) return panel;

        const favPanel = document.getElementById('profile-favorites-panel');
        if (!favPanel || !favPanel.parentElement) return null;

        panel = document.createElement('div');
        panel.id = 'profile-reviews-panel';
        panel.className = 'feed-list is-hidden';
        favPanel.insertAdjacentElement('afterend', panel);
        return panel;
    }

    function syncProfileTabPanels() {
        const favPanel = document.getElementById('profile-favorites-panel');
        const reviewsPanel = ensureProfileReviewsPanel();

        const showReviews = activeProfileTab === 'minhas-resenhas';
        if (favPanel) favPanel.classList.toggle('is-hidden', showReviews);
        if (reviewsPanel) reviewsPanel.classList.toggle('is-hidden', !showReviews);
    }

    function renderProfileReviews() {
        const panel = ensureProfileReviewsPanel();
        if (!panel) return;

        panel.innerHTML = '';
        const session = getActiveUser();

        if (!session) {
            panel.appendChild(
                createEmptyBox(
                    'Entre para ver suas resenhas',
                    'Faça login na sua conta para acompanhar e gerenciar tudo o que você publicar.',
                    'Entrar / Criar Conta',
                    () => ui.openModal('auth-modal')
                )
            );
            return;
        }

        if (!reviewsLoaded) {
            panel.appendChild(createEmptyBox('Carregando...', 'Buscando suas resenhas.'));
            return;
        }

        const mine = reviewsCache.filter((r) => r && r.authorId === session.id);

        if (mine.length === 0) {
            panel.appendChild(
                createEmptyBox(
                    'Você ainda não publicou nenhuma resenha',
                    'Compartilhe o último filme, série, livro ou música que marcou você.',
                    'Nova resenha',
                    () => {
                        const openBtn = document.getElementById('open-review-btn');
                        if (openBtn) openBtn.click();
                    }
                )
            );
            return;
        }

        mine.forEach((review) => {
            panel.appendChild(createReviewCard(review, session));
        });
    }

    function renderAll() {
        renderFeed();
        renderProfileReviews();
        syncProfileTabPanels();
    }

    function resetStarPicker() {
        if (ui && typeof ui.setStarRating === 'function') {
            ui.setStarRating(5);
            return;
        }
        const starPicker = document.getElementById('star-picker');
        if (starPicker) starPicker.dataset.rating = '5';
    }

    function startRealtimeListeners() {
        if (!fb.isConfigured) {
            renderAll();
            return;
        }

        fb.db.collection('users').onSnapshot(
            (snapshot) => {
                const nextMap = new Map();
                snapshot.forEach((doc) => {
                    const data = doc.data() || {};
                    nextMap.set(doc.id, {
                        name: data.name || 'Usuário Veyra',
                        handle: data.handle || '@usuario',
                        avatar: data.avatar || ''
                    });
                });
                usersMap = nextMap;
                if (reviewsLoaded) renderAll();
            },
            () => {}
        );

        fb.db.collection('reviews')
            .orderBy('createdAt', 'desc')
            .limit(100)
            .onSnapshot(
                (snapshot) => {
                    reviewsCache = snapshot.docs.map((doc) =>
                        Object.assign({ id: doc.id }, doc.data())
                    );
                    reviewsLoaded = true;
                    reviewsError = '';
                    renderAll();
                },
                () => {
                    reviewsLoaded = true;
                    reviewsError = 'Não foi possível carregar as resenhas. Confira as regras do Firestore e sua conexão.';
                    renderAll();
                }
            );
    }

    function init() {
        ensureProfileReviewsPanel();
        syncCoverShape();

        const openReviewBtn = document.getElementById('open-review-btn');
        if (openReviewBtn) {
            openReviewBtn.addEventListener('click', () => {
                if (!getActiveUser()) {
                    ui.closeModal('review-modal');
                    ui.toast('Entre na sua conta para publicar uma resenha.');
                    ui.openModal('auth-modal');
                    return;
                }
                closeCatalogDropdown();
                syncCoverShape();
            });
        }

        const categoryEl = document.getElementById('review-category');
        const titleEl = document.getElementById('review-title');
        const catalogSearchBtn = document.getElementById('catalog-search-btn');
        const catalogField = document.getElementById('catalog-search-field');
        const coverFileInput = document.getElementById('review-cover-file');
        const coverUrlInput = document.getElementById('review-cover-url');
        const coverPreviewImg = document.getElementById('review-cover-preview');
        const coverPreviewBox = document.getElementById('review-cover-preview-box');
        const coverPlaceholder = document.getElementById('review-cover-placeholder');
        const removeCoverBtn = document.getElementById('remove-cover-btn');
        const reviewModal = document.getElementById('review-modal');

        if (categoryEl) {
            categoryEl.addEventListener('change', () => {
                syncCoverShape();
                lastPickedKey = '';
                if (coverSource === 'catalog') {
                    resetCoverPicker(false);
                }
                if (titleEl && titleEl.value.trim().length >= 2) {
                    scheduleCatalogSearch();
                } else {
                    closeCatalogDropdown();
                }
            });
        }

        if (titleEl) {
            titleEl.addEventListener('input', () => {
                if (coverSource === 'catalog' && getSearchKey(categoryEl ? categoryEl.value : '', titleEl.value) !== lastPickedKey) {
                    pendingWorkMeta = { subtitle: '', year: '', source: '' };
                }
                scheduleCatalogSearch();
            });

            titleEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    cancelPendingCatalogSearch();
                    if (titleEl.value.trim().length >= 2) {
                        runCatalogSearch();
                    }
                }
            });
        }

        if (catalogSearchBtn) {
            catalogSearchBtn.addEventListener('click', () => {
                cancelPendingCatalogSearch();
                if (!titleEl || titleEl.value.trim().length < 2) {
                    showCatalogStatus('Digite pelo menos 2 letras para buscar.', false);
                    if (titleEl) titleEl.focus();
                    return;
                }
                runCatalogSearch();
            });
        }

        document.addEventListener('click', (e) => {
            if (!isCatalogDropdownOpen()) return;
            if (catalogField && !catalogField.contains(e.target)) {
                closeCatalogDropdown();
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && isCatalogDropdownOpen()) {
                e.stopPropagation();
                closeCatalogDropdown();
            }
        }, true);

        if (reviewModal) {
            const closeX = reviewModal.querySelector('.modal-close');
            const cancelBtn = reviewModal.querySelector('.modal-cancel');
            if (closeX) closeX.addEventListener('click', closeCatalogDropdown);
            if (cancelBtn) cancelBtn.addEventListener('click', closeCatalogDropdown);
            reviewModal.addEventListener('click', (e) => {
                if (e.target === reviewModal) closeCatalogDropdown();
            });
        }

        if (coverPreviewImg) {
            coverPreviewImg.addEventListener('load', () => {
                coverPreviewImg.classList.remove('is-hidden');
                if (coverPlaceholder) coverPlaceholder.classList.add('is-hidden');
                if (coverPreviewBox) coverPreviewBox.classList.remove('is-empty');
                if (removeCoverBtn) removeCoverBtn.classList.remove('is-hidden');
            });
            coverPreviewImg.addEventListener('error', () => {
                const hasUrl = Boolean(coverUrlInput && coverUrlInput.value.trim());
                setCoverPlaceholderState(Boolean(pendingCover) || hasUrl);
                if (pendingCover || hasUrl) {
                    setCoverStatus('Não foi possível carregar essa imagem.', false);
                }
            });
        }

        if (coverFileInput) {
            coverFileInput.addEventListener('change', (e) => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;

                compressCover(
                    file,
                    480,
                    0.74,
                    (dataUrl) => {
                        pendingCover = dataUrl;
                        coverSource = 'upload';
                        if (coverUrlInput) coverUrlInput.value = '';
                        showCoverPreview(dataUrl);
                        setCoverStatus('Imagem enviada do aparelho.', true);
                    },
                    (errMsg) => {
                        coverFileInput.value = '';
                        ui.toast(errMsg);
                    }
                );
            });
        }

        if (coverUrlInput) {
            coverUrlInput.addEventListener('input', () => {
                pendingCover = '';
                if (coverFileInput) coverFileInput.value = '';

                const url = coverUrlInput.value.trim();
                if (!url) {
                    coverSource = 'none';
                    showCoverPreview('');
                    setCoverStatus(DEFAULT_COVER_HINT, false);
                    return;
                }

                coverSource = 'url';
                if (isSafeCoverSrc(url)) {
                    showCoverPreview(url);
                    setCoverStatus('Usando link manual de imagem.', true);
                } else {
                    setCoverPlaceholderState(true);
                    setCoverStatus('O link precisa começar com https://', false);
                }
            });
        }

        if (removeCoverBtn) {
            removeCoverBtn.addEventListener('click', () => {
                lastPickedKey = '';
                resetCoverPicker(false);
            });
        }

        const reviewForm = document.getElementById('review-form');
        if (reviewForm) {
            reviewForm.addEventListener('submit', async (e) => {
                e.preventDefault();

                const session = getActiveUser();
                if (!session || !fb.isConfigured || !fb.auth.currentUser) {
                    ui.closeModal('review-modal');
                    ui.toast('Entre na sua conta para publicar uma resenha.');
                    ui.openModal('auth-modal');
                    return;
                }

                const textEl = document.getElementById('review-text');
                const spoilerEl = document.getElementById('review-spoiler');
                const hasSpoiler = Boolean(spoilerEl && spoilerEl.checked);
                const starPicker = document.getElementById('star-picker');

                const category = categoryEl ? categoryEl.value : 'Filme';
                const title = titleEl ? titleEl.value.trim() : '';
                const text = textEl ? textEl.value.trim() : '';
                const rating = normalizeRating(starPicker && starPicker.dataset.rating);

                if (!title || !text) {
                    ui.toast('Preencha o título da obra e a sua resenha.');
                    return;
                }

                let cover = '';
                if (pendingCover) {
                    cover = pendingCover;
                } else if (coverUrlInput && coverUrlInput.value.trim()) {
                    const rawUrl = coverUrlInput.value.trim();
                    if (!isSafeCoverSrc(rawUrl)) {
                        ui.toast('Use um link de imagem que comece com https:// ou escolha do catálogo.');
                        return;
                    }
                    cover = rawUrl;
                }

                const submitBtn = reviewForm.querySelector('button[type="submit"]');
                const origText = submitBtn ? submitBtn.textContent : '';
                if (submitBtn) {
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'Publicando...';
                }

                try {
                    await fb.db.collection('reviews').add({
                        authorId: fb.auth.currentUser.uid,
                        authorName: session.name,
                        authorHandle: session.handle,
                        authorAvatar: session.avatar || '',
                        category,
                        title,
                        cover,
                        workYear: pendingWorkMeta.year || '',
                        workSubtitle: pendingWorkMeta.subtitle || '',
                        rating,
                        text,
                        hasSpoiler,
                        likes: [],
                        commentsCount: 0,
                        createdAt: fb.serverTimestamp(),
                        createdAtClient: new Date().toISOString()
                    });

                    reviewForm.reset();
                    resetStarPicker();
                    lastPickedKey = '';
                    closeCatalogDropdown();
                    resetCoverPicker(true);

                    activeCategory = 'todos';
                    searchQuery = '';
                    const searchInput = document.getElementById('search-input');
                    if (searchInput) searchInput.value = '';
                    document.querySelectorAll('#filter-chips .chip').forEach((chip) => {
                        chip.classList.toggle('active', chip.dataset.category === 'todos');
                    });

                    ui.closeModal('review-modal');
                    ui.showView('feed-view');
                    ui.toast('Resenha publicada!');
                } catch (err) {
                    ui.toast('Não foi possível publicar a resenha agora. Tente novamente.');
                } finally {
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.textContent = origText;
                    }
                }
            });
        }

        document.querySelectorAll('#filter-chips .chip').forEach((chip) => {
            chip.addEventListener('click', () => {
                activeCategory = normalizeText(chip.dataset.category || 'todos');
                renderFeed();
            });
        });

        const searchInput = document.getElementById('search-input');
        const searchBtn = document.querySelector('.search-btn');

        if (searchInput) {
            const handleSearch = () => {
                searchQuery = searchInput.value;
                const feedView = document.getElementById('feed-view');
                if (feedView && !feedView.classList.contains('active') && searchQuery.trim()) {
                    ui.showView('feed-view');
                }
                renderFeed();
            };

            searchInput.addEventListener('input', handleSearch);
            searchInput.addEventListener('search', handleSearch);
            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSearch();
                    searchInput.blur();
                }
            });
        }

        if (searchBtn && searchInput) {
            searchBtn.addEventListener('click', () => {
                searchInput.focus();
                if (searchInput.value.trim()) {
                    ui.showView('feed-view');
                    renderFeed();
                }
            });
        }

        document.querySelectorAll('.p-tab-btn').forEach((tab) => {
            tab.addEventListener('click', () => {
                activeProfileTab = tab.dataset.profileTab || 'favoritos';
                renderProfileReviews();
                syncProfileTabPanels();
            });
        });

        document.addEventListener('veyra:auth-changed', () => {
            renderAll();
        });

        startRealtimeListeners();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        renderAll,
        renderFeed,
        renderProfileReviews
    };
})();