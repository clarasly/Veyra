/* =========================================================
   CATALOG.JS — Busca automática de capas e obras
   Filmes/Séries: TMDB | Livros: Google Books (+ Open Library)
   Músicas: iTunes Search API (BR)
   Reaproveitável nas resenhas e nos Favoritos do perfil.
   ========================================================= */

window.VeyraCatalog = (function () {
    const CONFIG = {
        // Cole aqui sua chave do TMDB (v3 API Key ou v4 Read Access Token)
        tmdbApiKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJmOGM5NDhhZGMxYmZlOTQzZDE5YTQxNmVjYzMxNzA4OSIsIm5iZiI6MTc5ODczODUyMi43ODgsInN1YiI6IjZiMzY5MjVhOWU0OTRkN2UyZjE0OTM4ZCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.CaD4uvIIk_KoIf2m4eRKnQPPI9b0D3SlnYsI7w6l2MI',
        tmdbBaseUrl: 'https://api.themoviedb.org/3',
        tmdbImageBase: 'https://image.tmdb.org/t/p/w342',
        language: 'pt-BR',
        limit: 8
    };

    const cache = new Map();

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

    // Limpa espaços, quebras de linha, aspas extras ou "Bearer " duplicado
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
        return Boolean(key && key !== 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJmOGM5NDhhZGMxYmZlOTQzZDE5YTQxNmVjYzMxNzA4OSIsIm5iZiI6MTc5ODczODUyMi43ODgsInN1YiI6IjZiMzY5MjVhOWU0OTRkN2UyZjE0OTM4ZCIsInNjb3BlcyI6WyJhcGxfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.CaD4uvIIk_KoIf2m4eRKnQPPI9b0D3SlnYsI7w6l2MI');
    }

    function forceHttps(url) {
        if (!url || typeof url !== 'string') return '';
        const cleaned = url.trim().replace(/^http:\/\//i, 'https://');
        return cleaned.startsWith('https://') ? cleaned : '';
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

    // --- FILMES E SÉRIES (TMDB) ---
    function buildTmdbRequest(path, params) {
        if (!hasTmdbKey()) {
            const err = new Error('Cole sua chave do TMDB em js/catalog.js para buscar filmes e séries. (Livros e músicas já funcionam!)');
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
        // Detecta automaticamente token longo (v4) ou chave curta (v3)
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
                throw new Error('Chave do TMDB inválida (erro 401). Confira se colou a Chave da API (v3, curta) ou o Token de Leitura (v4, longo) certinho em js/catalog.js.');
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

    // --- LIVROS (Google Books com prioridade em PT + fallback Open Library) ---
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
        if (langRestrict) {
            params.set('langRestrict', langRestrict);
        }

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
                if (nextScore > existingScore) {
                    byKey.set(key, book);
                }
            });
        });
        return Array.from(byKey.values());
    }

    function sortBooksPtFirst(items) {
        return items.slice().sort((a, b) => {
            const aPt = String(a.lang || '').startsWith('pt') ? 1 : 0;
            const bPt = String(b.lang || '').startsWith('pt') ? 1 : 0;
            // Ordem: PT com capa -> outro idioma com capa -> PT sem capa -> sem capa
            const aScore = (a.cover ? 2 : 0) + aPt;
            const bScore = (b.cover ? 2 : 0) + bPt;
            return bScore - aScore;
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

        const mapped = docs.map((doc) => {
            const cover = doc.cover_i
                ? 'https://covers.openlibrary.org/b/id/' + doc.cover_i + '-M.jpg'
                : '';
            const authors = Array.isArray(doc.author_name) ? doc.author_name.slice(0, 2).join(', ') : '';

            return {
                id: 'ol_' + (doc.key || Math.random().toString(36).slice(2)),
                title: doc.title || 'Sem título',
                subtitle: authors || 'Livro',
                year: doc.first_publish_year ? String(doc.first_publish_year) : '',
                cover: forceHttps(cover),
                category: 'livro',
                source: 'openlibrary'
            };
        });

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

        const ptWithCover = ptItems.filter((b) => Boolean(b.cover));
        if (ptWithCover.length < 4) {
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

    // --- FUNÇÃO PRINCIPAL ---
    async function search(category, rawQuery, options) {
        const query = String(rawQuery || '').trim();
        const cat = normalizeCategory(category);
        const signal = options && options.signal ? options.signal : undefined;

        if (query.length < 2) return [];

        const cacheKey = cat + ':' + normalizeText(query);
        if (cache.has(cacheKey)) {
            return cache.get(cacheKey);
        }

        let results = [];
        if (cat === 'filme' || cat === 'serie') {
            results = await searchTmdb(cat, query, signal);
        } else if (cat === 'livro') {
            results = await searchBooks(query, signal);
        } else if (cat === 'musica') {
            results = await searchMusic(query, signal);
        }

        cache.set(cacheKey, results);
        return results;
    }

    return {
        search,
        hasTmdbKey,
        normalizeCategory,
        getCategoryLabel
    };
})();