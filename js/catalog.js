/*  CATALOG.JS — Busca automática de capas e obras
   Filmes/Séries: TMDB | Livros: Google Books (+ Open Library)
   Músicas: iTunes Search API (BR) + Banco da Comunidade (Firestore)  */

window.VeyraCatalog = (function () {
    const CONFIG = {
        tmdbApiKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJmOGM5NDhhZGMxYmZlOTQzZDE5YTQxNmVjYzMxNzA4OSIsIm5iZiI6MTc5ODczODUyMi43ODgsInN1YiI6IjZiMzY5MjVhOWU0OTRkN2UyZjE0OTM4ZCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.CaD4uvIIk_KoIf2m4eRKnQPPI9b0D3SlnYsI7w6l2MI',
        tmdbBaseUrl: 'https://api.themoviedb.org/3',
        tmdbImageBase: 'https://image.tmdb.org/t/p/w342',
        language: 'pt-BR',
        limit: 8
    };

    const cache = new Map();
    let customCache = [];
    let customCacheLoaded = false;
    let customListenerStarted = false;

    function normalizeText(raw) {
        return String(raw || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
    }

    function normalizeCategory(raw) {
        return normalizeText(raw);
    }

    function getCategoryLabel(category) {
        const key = normalizeCategory(category);
        if (key === 'filme') return 'Filme';
        if (key === 'serie') return 'Série';
        if (key === 'livro') return 'Livro';
        if (key === 'musica') return 'Música';
        return 'Obra';
    }

    function getCleanTmdbKey() {
        return String(CONFIG.tmdbApiKey || '')
            .replace(/[\r\n\t]+/g, '')
            .trim()
            .replace(/^['"]|['"]$/g, '')
            .replace(/^Bearer\s+/i, '')
            .replace(/^api_key=/i, '')
            .trim();
    }

    function hasTmdbKey() {
        const key = getCleanTmdbKey();
        return Boolean(key);
    }

    function forceHttps(url) {
        if (!url || typeof url !== 'string') return '';
        const cleaned = url.trim().replace(/^http:\/\//i, 'https://');
        return cleaned.startsWith('https://') ? cleaned : '';
    }

    function isSafeCover(src) {
        if (!src || typeof src !== 'string') return false;
        const trimmed = src.trim();
        if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed)) return true;
        return Boolean(forceHttps(trimmed));
    }

    function sortWithCoverFirst(items) {
        return items.slice().sort((a, b) => Number(Boolean(b.cover)) - Number(Boolean(a.cover)));
    }

    async function fetchJson(url, options) {
        const response = await fetch(url, options);
        if (!response.ok) {
            const err = new Error('Erro HTTP ' + response.status);
            err.status = response.status;
            throw err;
        }
        return response.json();
    }

    // --- BANCO DA COMUNIDADE (Firestore: custom_catalog) ---
    function startCustomCatalogListener() {
        if (customListenerStarted) return;
        const fb = window.VeyraFirebase;
        if (!fb || !fb.isConfigured || !fb.db) return;

        customListenerStarted = true;
        fb.db.collection('custom_catalog')
            .orderBy('createdAt', 'desc')
            .onSnapshot(
                (snapshot) => {
                    customCache = snapshot.docs.map((doc) => {
                        const d = doc.data() || {};
                        return {
                            id: 'custom_' + doc.id,
                            docId: doc.id,
                            title: d.title || 'Sem título',
                            subtitle: d.subtitle || getCategoryLabel(d.category),
                            year: d.year || '',
                            cover: d.cover || '',
                            category: normalizeCategory(d.category),
                            source: 'community',
                            createdBy: d.createdBy || '',
                            createdByName: d.createdByName || 'Comunidade',
                            createdByHandle: d.createdByHandle || ''
                        };
                    });
                    customCacheLoaded = true;
                    cache.clear(); // Atualiza resultados em tempo real
                    document.dispatchEvent(new CustomEvent('veyra:custom-catalog-updated'));
                },
                () => {
                    customCacheLoaded = true;
                }
            );
    }

    function searchCustomCatalog(cat, query) {
        startCustomCatalogListener();
        const q = normalizeText(query);
        if (!q || customCache.length === 0) return [];

        return customCache.filter((item) => {
            if (cat && item.category !== cat) return false;
            const hay = normalizeText([item.title, item.subtitle, item.year].join(' '));
            return hay.indexOf(q) !== -1;
        });
    }

    async function addCustomWork({ category, title, subtitle, year, cover }) {
        const fb = window.VeyraFirebase;
        if (!fb || !fb.isConfigured || !fb.auth || !fb.auth.currentUser) {
            throw new Error('Entre na sua conta para cadastrar uma obra.');
        }

        const cleanTitle = String(title || '').trim();
        const cleanCat = normalizeCategory(category);
        if (!cleanTitle || !cleanCat) {
            throw new Error('Preencha a categoria e o título da obra.');
        }

        const safeCover = cover && isSafeCover(cover) ? cover.trim() : '';
        const session = (window.VeyraStorage && window.VeyraStorage.getSession()) || {};

        const docRef = await fb.db.collection('custom_catalog').add({
            category: cleanCat,
            title: cleanTitle,
            subtitle: String(subtitle || '').trim() || getCategoryLabel(cleanCat),
            year: String(year || '').trim().slice(0, 4),
            cover: safeCover,
            createdBy: fb.auth.currentUser.uid,
            createdByName: session.name || 'Usuário Veyra',
            createdByHandle: session.handle || '@usuario',
            createdAt: fb.serverTimestamp()
        });

        cache.clear();
        return {
            id: 'custom_' + docRef.id,
            docId: docRef.id,
            title: cleanTitle,
            subtitle: String(subtitle || '').trim() || getCategoryLabel(cleanCat),
            year: String(year || '').trim().slice(0, 4),
            cover: safeCover,
            category: cleanCat,
            source: 'community'
        };
    }

    async function deleteCustomWork(docId) {
        const fb = window.VeyraFirebase;
        if (!fb || !fb.isConfigured || !fb.db || !docId) return;
        await fb.db.collection('custom_catalog').doc(docId).delete();
        cache.clear();
    }

    function getCustomWorks() {
        startCustomCatalogListener();
        return customCache.slice();
    }

    // --- FILMES E SÉRIES (TMDB) ---
    function buildTmdbRequest(path, params) {
        if (!hasTmdbKey()) {
            const err = new Error('Cole sua chave do TMDB em js/catalog.js para buscar filmes e séries.');
            err.code = 'MISSING_TMDB_KEY';
            throw err;
        }

        const key = getCleanTmdbKey();
        const url = new URL(CONFIG.tmdbBaseUrl + path);
        Object.keys(params || {}).forEach((paramKey) => {
            const val = params[paramKey];
            if (val !== undefined && val !== null && val !== '') {
                url.searchParams.set(paramKey, String(val));
            }
        });

        const headers = { Accept: 'application/json' };
        if (key.length > 60 || key.startsWith('eyJ')) {
            headers.Authorization = 'Bearer ' + key;
        } else {
            url.searchParams.set('api_key', key);
        }

        return { url: url.toString(), headers };
    }

    async function searchTmdb(type, query, signal) {
        const isTv = type === 'serie';
        const path = isTv ? '/search/tv' : '/search/movie';
        const req = buildTmdbRequest(path, {
            query,
            language: CONFIG.language,
            include_adult: 'false',
            page: 1
        });

        let data;
        try {
            data = await fetchJson(req.url, { headers: req.headers, signal });
        } catch (err) {
            if (err && err.name === 'AbortError') throw err;
            if (err && err.status === 401) {
                throw new Error('Chave do TMDB inválida (erro 401).');
            }
            if (err && err.status === 429) {
                throw new Error('Muitas buscas seguidas no TMDB. Aguarde alguns segundos.');
            }
            throw new Error('Não foi possível consultar o TMDB agora.');
        }

        const rawItems = Array.isArray(data && data.results) ? data.results : [];
        const mapped = rawItems.map((item) => {
            const title = (isTv ? item.name : item.title) || (isTv ? item.original_name : item.original_title) || 'Sem título';
            const originalTitle = isTv ? item.original_name : item.original_title;
            const dateStr = (isTv ? item.first_air_date : item.release_date) || '';
            const year = dateStr.slice(0, 4);
            const cover = item.poster_path ? CONFIG.tmdbImageBase + item.poster_path : '';
            const subtitle = originalTitle && normalizeText(originalTitle) !== normalizeText(title)
                ? originalTitle
                : (isTv ? 'Série' : 'Filme');

            return {
                id: 'tmdb_' + type + '_' + item.id,
                title,
                subtitle,
                year,
                cover: forceHttps(cover),
                category: type,
                source: 'tmdb'
            };
        });

        return sortWithCoverFirst(mapped).slice(0, CONFIG.limit);
    }

    // --- LIVROS (Google Books + fallback Open Library) ---
    function mapGoogleBookItem(item, langRestrict) {
        const info = item.volumeInfo || {};
        const rawThumb =
            (info.imageLinks && (info.imageLinks.thumbnail || info.imageLinks.smallThumbnail)) || '';
        const cover = forceHttps(rawThumb.replace(/&edge=curl/gi, ''));
        const authors = Array.isArray(info.authors) ? info.authors.slice(0, 2).join(', ') : '';
        const year = String(info.publishedDate || '').slice(0, 4);
        const lang = String(info.language || (langRestrict === 'pt' ? 'pt' : '')).toLowerCase();

        return {
            id: 'gb_' + item.id,
            title: info.title || 'Sem título',
            subtitle: authors || 'Livro',
            year,
            cover,
            lang,
            category: 'livro',
            source: 'google_books'
        };
    }

    async function fetchGoogleBooks(query, langRestrict, signal) {
        const params = new URLSearchParams({
            q: query,
            maxResults: '12',
            printType: 'books'
        });
        if (langRestrict) params.set('langRestrict', langRestrict);

        const data = await fetchJson('https://www.googleapis.com/books/v1/volumes?' + params.toString(), { signal });
        const items = Array.isArray(data && data.items) ? data.items : [];
        return items.map((item) => mapGoogleBookItem(item, langRestrict));
    }

    function mergeUniqueBooks(lists) {
        const byKey = new Map();
        lists.forEach((list) => {
            list.forEach((book) => {
                const key = normalizeText(book.title) + '|' + normalizeText(book.subtitle);
                const existing = byKey.get(key);
                if (!existing) {
                    byKey.set(key, book);
                    return;
                }
                const existingScore = (String(existing.lang || '').startsWith('pt') ? 2 : 0) + (existing.cover ? 1 : 0);
                const nextScore = (String(book.lang || '').startsWith('pt') ? 2 : 0) + (book.cover ? 1 : 0);
                if (nextScore > existingScore) byKey.set(key, book);
            });
        });
        return Array.from(byKey.values());
    }

    function sortBooksPtFirst(items) {
        return items.slice().sort((a, b) => {
            const aPt = String(a.lang || '').startsWith('pt') ? 1 : 0;
            const bPt = String(b.lang || '').startsWith('pt') ? 1 : 0;
            return ((b.cover ? 2 : 0) + bPt) - ((a.cover ? 2 : 0) + aPt);
        });
    }

    async function searchOpenLibrary(query, signal) {
        const params = new URLSearchParams({
            q: query,
            limit: '12',
            fields: 'key,title,author_name,first_publish_year,cover_i'
        });

        const data = await fetchJson('https://openlibrary.org/search.json?' + params.toString(), { signal });
        const docs = Array.isArray(data && data.docs) ? data.docs : [];

        const mapped = docs.map((doc) => ({
            id: 'ol_' + (doc.key || Math.random().toString(36).slice(2)),
            title: doc.title || 'Sem título',
            subtitle: Array.isArray(doc.author_name) ? doc.author_name.slice(0, 2).join(', ') : 'Livro',
            year: doc.first_publish_year ? String(doc.first_publish_year) : '',
            cover: forceHttps(doc.cover_i ? 'https://covers.openlibrary.org/b/id/' + doc.cover_i + '-M.jpg' : ''),
            category: 'livro',
            source: 'openlibrary'
        }));

        return sortWithCoverFirst(mapped).slice(0, CONFIG.limit);
    }

    async function searchBooks(query, signal) {
        let ptItems = [];
        let globalItems = [];

        try {
            ptItems = await fetchGoogleBooks(query, 'pt', signal);
        } catch (err) {
            if (err && err.name === 'AbortError') throw err;
        }

        if (ptItems.filter((b) => Boolean(b.cover)).length < 4) {
            try {
                globalItems = await fetchGoogleBooks(query, '', signal);
            } catch (err) {
                if (err && err.name === 'AbortError') throw err;
            }
        }

        const combined = mergeUniqueBooks([ptItems, globalItems]);
        if (combined.length > 0) {
            return sortBooksPtFirst(combined).slice(0, CONFIG.limit);
        }

        try {
            return await searchOpenLibrary(query, signal);
        } catch (err) {
            if (err && err.name === 'AbortError') throw err;
            throw new Error('Não foi possível buscar capas de livros agora.');
        }
    }

    // --- MÚSICAS (iTunes Search API BR) ---
    async function searchMusic(query, signal) {
        const params = new URLSearchParams({
            term: query,
            country: 'BR',
            media: 'music',
            limit: '18'
        });

        let data;
        try {
            data = await fetchJson('https://itunes.apple.com/search?' + params.toString(), { signal });
        } catch (err) {
            if (err && err.name === 'AbortError') throw err;
            throw new Error('Não foi possível buscar capas de músicas agora.');
        }

        const results = Array.isArray(data && data.results) ? data.results : [];
        const seen = new Set();
        const mapped = [];

        results.forEach((item) => {
            if (!item) return;
            const isSong = item.kind === 'song';
            const isAlbum = item.wrapperType === 'collection';
            if (!isSong && !isAlbum) return;

            const title = (isSong ? item.trackName : item.collectionName) || item.collectionName || 'Sem título';
            const artist = item.artistName || '';
            const dedupeKey = normalizeText(title) + '|' + normalizeText(artist);
            if (seen.has(dedupeKey)) return;
            seen.add(dedupeKey);

            const rawArt = item.artworkUrl100 || item.artworkUrl60 || '';
            const highResArt = rawArt.replace(/\/\d+x\d+bb(?=\.\w+$)/i, '/600x600bb');
            const albumExtra = isSong && item.collectionName && normalizeText(item.collectionName) !== normalizeText(title)
                ? ' · ' + item.collectionName
                : '';

            mapped.push({
                id: 'itunes_' + (item.trackId || item.collectionId || dedupeKey),
                title,
                subtitle: (artist || (isAlbum ? 'Álbum' : 'Música')) + albumExtra,
                year: String(item.releaseDate || '').slice(0, 4),
                cover: forceHttps(highResArt),
                category: 'musica',
                source: 'itunes'
            });
        });

        return sortWithCoverFirst(mapped).slice(0, CONFIG.limit);
    }

    // --- FUNÇÃO PRINCIPAL (APIs oficiais + Banco da Comunidade) ---
    async function search(category, rawQuery, options) {
        const query = String(rawQuery || '').trim();
        const cat = normalizeCategory(category);
        const signal = options && options.signal ? options.signal : undefined;

        if (query.length < 2) return [];

        const communityHits = searchCustomCatalog(cat, query);
        const cacheKey = cat + ':' + normalizeText(query);

        let apiResults = [];
        if (cache.has(cacheKey)) {
            apiResults = cache.get(cacheKey);
        } else {
            try {
                if (cat === 'filme' || cat === 'serie') {
                    apiResults = await searchTmdb(cat, query, signal);
                } else if (cat === 'livro') {
                    apiResults = await searchBooks(query, signal);
                } else if (cat === 'musica') {
                    apiResults = await searchMusic(query, signal);
                }
                cache.set(cacheKey, apiResults);
            } catch (err) {
                if (err && err.name === 'AbortError') throw err;
                // Se a API falhar mas existir na comunidade, retorna o da comunidade
                if (communityHits.length === 0) throw err;
            }
        }

        // Junta comunidade primeiro + API oficial sem duplicar
        const seen = new Set();
        const merged = [];
        communityHits.concat(apiResults).forEach((item) => {
            const key = normalizeText(item.title) + '|' + normalizeText(item.category);
            if (!seen.has(key)) {
                seen.add(key);
                merged.push(item);
            }
        });

        return merged.slice(0, CONFIG.limit + 4);
    }

    // Inicia listener assim que o Firebase carregar
    setTimeout(startCustomCatalogListener, 400);

    return {
        search,
        addCustomWork,
        deleteCustomWork,
        getCustomWorks,
        hasTmdbKey,
        normalizeCategory,
        getCategoryLabel
    };
})();