/* SUPPORT-MODAL.JS — Modal "Apoie o Veyra" + Ouvidoria */

window.VeyraSupport = (function () {
    const LIVEPIX_URL = 'https://livepix.gg/clarata';
    const CONTACT_EMAIL = 'veyracontatos@gmail.com';
    let ready = false;

    function toast(msg) {
        if (window.VeyraUI && typeof window.VeyraUI.toast === 'function') {
            window.VeyraUI.toast(msg);
        } else {
            alert(msg);
        }
    }

    function copyEmail() {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(CONTACT_EMAIL)
                .then(() => toast('E-mail copiado: ' + CONTACT_EMAIL))
                .catch(() => toast('Copie o e-mail: ' + CONTACT_EMAIL));
        } else {
            toast('Copie o e-mail: ' + CONTACT_EMAIL);
        }
    }

    function injectMenuButton() {
        if (document.getElementById('vs-menu-support-btn')) return;

        const candidates = Array.from(document.querySelectorAll('a, button'));
        const anchorBtn =
            candidates.find((el) => el.id === 'cc-menu-add-btn') ||
            candidates.find((el) => (el.textContent || '').trim().toLowerCase().includes('configura'));

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'vs-menu-support-btn';
        btn.className = (anchorBtn
            ? anchorBtn.className.replace(/\bactive\b|\bcc-menu-mod\b|\bis-hidden\b/g, '').trim() + ' '
            : '') + 'vs-menu-item';
        btn.innerHTML = `
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
            </svg>
            <span>Apoie o Veyra</span>
        `;
        btn.addEventListener('click', () => {
            const closeBtn = document.querySelector('.sidebar-close, #close-menu-btn, .menu-close');
            if (closeBtn) closeBtn.click();
            openModal();
        });

        if (anchorBtn && anchorBtn.parentElement) {
            anchorBtn.insertAdjacentElement('afterend', btn);
        } else {
            const nav = document.querySelector('aside nav, nav, aside');
            if (nav) nav.appendChild(btn);
        }
    }

    function ensureModal() {
        if (ready) return;
        ready = true;

        injectMenuButton();

        const backdrop = document.createElement('div');
        backdrop.id = 'vs-support-modal';
        backdrop.className = 'cc-modal-backdrop is-hidden';
        backdrop.innerHTML = `
            <div class="cc-modal-card vs-modal-card" role="dialog" aria-modal="true" aria-labelledby="vs-modal-title">
                <div class="cc-modal-head">
                    <h2 id="vs-modal-title">Apoie o Veyra</h2>
                    <button type="button" class="cc-close-btn" id="vs-close-btn" aria-label="Fechar">&times;</button>
                </div>

                <div class="vs-body">
                    <p class="vs-intro">
                        O Veyra é um projeto independente que nasceu da vontade de aprender a programar. Já existem sites parecidos para resenhas de filmes, livros e séries, mas cada um em um lugar diferente — e imagina o quão incrível seria ter todos em um lugar só? Assim surgiu a ideia e, depois de muito tempo programando, o site finalmente foi publicado.
                    </p>

                    <div class="vs-section">
                        <h3>Como apoiar sem gastar nada</h3>
                        <ul class="vs-list">
                            <li><strong>Divulgue o Veyra:</strong> mande o link para aquele amigo que ama dar nota em tudo o que assiste ou lê, poste sua resenha nos stories ou faça um vídeo para as redes falando sobre o site — e não se esqueça de marcar <strong>@clubveyra</strong>. Siga e engaje nos conteúdos das nossas redes!</li>
                            <li><strong>Movimente a comunidade:</strong> escreva resenhas, comente nos posts e cadastre obras que ainda não estão no catálogo.</li>
                            <li><strong>Dê seu feedback:</strong> encontrou um bug ou pensou em alguma função legal? Me conta! As melhores ideias vêm de quem usa o site todos os dias e entende seus problemas. Isso pode até trazer uma estrela para o seu perfil — mas não se esqueça de colocar seu <strong>@</strong> na mensagem ou enviar com o seu e-mail cadastrado no site.</li>
                        </ul>
                    </div>

                    <div class="vs-section">
                        <h3>Apoio financeiro (opcional)</h3>
                        <p>
                            O Veyra é gratuito para todo mundo e se manterá assim, mas, se você quiser e puder contribuir com qualquer valor, todo apoio vai para melhorias do próprio site — como comprar um domínio próprio, investir em hospedagens e servidores melhores e manter tudo rodando lisinho conforme a comunidade cresce, além de contribuir para que isso se torne um app para Android e iOS no futuro.
                        </p>
                        <div class="vs-actions">
                            <a href="${LIVEPIX_URL}" target="_blank" rel="noopener noreferrer" class="btn-primary vs-btn-link">
                                Apoiar via LivePix
                            </a>
                        </div>
                    </div>

                    <div class="vs-section vs-section-last">
                        <h3>Ouvidoria &amp; Sugestões</h3>
                        <p>
                            Tem alguma crítica, ideia de melhoria, problema técnico ou quer reportar algum conteúdo ou denunciar um usuário? Esse espaço é aberto para você falar diretamente comigo.
                        </p>
                        <div class="vs-email-pill">${CONTACT_EMAIL}</div>
                        <div class="vs-actions">
                            <a href="mailto:${CONTACT_EMAIL}?subject=Contato%20%2F%20Ouvidoria%20-%20Veyra" class="btn-secondary vs-btn-link">
                                Enviar e-mail
                            </a>
                            <button type="button" class="btn-secondary" id="vs-copy-email-btn">
                                Copiar e-mail
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(backdrop);

        document.getElementById('vs-close-btn').addEventListener('click', closeModal);
        document.getElementById('vs-copy-email-btn').addEventListener('click', copyEmail);
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) closeModal();
        });
    }

    function openModal() {
        ensureModal();
        document.getElementById('vs-support-modal').classList.remove('is-hidden');
    }

    function closeModal() {
        const modal = document.getElementById('vs-support-modal');
        if (modal) modal.classList.add('is-hidden');
    }

    function init() {
        ensureModal();
        setTimeout(injectMenuButton, 700);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return { openModal, closeModal };
})();