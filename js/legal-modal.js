/* LEGAL-MODAL.JS — Termos de Uso & Política de Privacidade */

window.VeyraLegal = (function () {
    const CONTACT_EMAIL = 'veyracontatos@gmail.com';
    let ready = false;

    function injectMenuButton() {
        if (document.getElementById('vl-menu-legal-btn')) return;

        const candidates = Array.from(document.querySelectorAll('a, button'));
        const anchorBtn =
            candidates.find((el) => el.id === 'vs-menu-support-btn') ||
            candidates.find((el) => el.id === 'cc-menu-add-btn') ||
            candidates.find((el) => (el.textContent || '').trim().toLowerCase().includes('configura'));

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'vl-menu-legal-btn';
        btn.className = (anchorBtn
            ? anchorBtn.className.replace(/\bactive\b|\bcc-menu-mod\b|\bis-hidden\b/g, '').trim() + ' '
            : '') + 'vl-menu-item';
        btn.innerHTML = `
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                <polyline points="14 2 14 8 20 8"></polyline>
                <line x1="16" y1="13" x2="8" y2="13"></line>
                <line x1="16" y1="17" x2="8" y2="17"></line>
            </svg>
            <span>Termos &amp; Privacidade</span>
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
        backdrop.id = 'vl-legal-modal';
        backdrop.className = 'cc-modal-backdrop is-hidden';
        backdrop.innerHTML = `
            <div class="cc-modal-card vs-modal-card" role="dialog" aria-modal="true" aria-labelledby="vl-modal-title">
                <div class="cc-modal-head">
                    <h2 id="vl-modal-title">Termos &amp; Privacidade</h2>
                    <button type="button" class="cc-close-btn" id="vl-close-btn" aria-label="Fechar">&times;</button>
                </div>

                <div class="vs-body">
                    <p class="vs-intro">
                        Última atualização: janeiro de 2027. O Veyra é um projeto independente e gratuito, criado para reunir resenhas de filmes, séries, livros e músicas em um só lugar.
                    </p>

                    <div class="vs-section">
                        <h3>Política de Privacidade (LGPD)</h3>
                        <ul class="vs-list">
                            <li><strong>Dados coletados:</strong> ao criar sua conta, coletamos apenas nome, arroba (@), e-mail e foto de perfil (opcional).</li>
                            <li><strong>Para que usamos:</strong> exclusivamente para permitir seu login, exibir seu perfil público (nome, @ e foto) e manter suas resenhas e comentários funcionando. Seu e-mail fica protegido em área privada e não aparece publicamente no site.</li>
                            <li><strong>Onde ficam guardados:</strong> os dados são armazenados nos servidores do Google Firebase. Nós não vendemos nem compartilhamos seus dados com terceiros.</li>
                            <li><strong>Exclusão de conta e dados:</strong> você pode solicitar a exclusão da sua conta e dos seus dados a qualquer momento enviando um e-mail para <strong>${CONTACT_EMAIL}</strong>.</li>
                        </ul>
                    </div>

                    <div class="vs-section">
                        <h3>Termos de Uso</h3>
                        <ul class="vs-list">
                            <li><strong>Responsabilidade pelo conteúdo:</strong> cada usuário é responsável pelas resenhas, comentários e obras que publica ou cadastra na plataforma.</li>
                            <li><strong>Regras de convivência:</strong> não são permitidos discurso de ódio, assédio, spam, divulgação enganosa ou qualquer conteúdo ilegal. Use a opção <em>"Esta resenha contém spoiler"</em> sempre que revelar trechos importantes de uma obra.</li>
                            <li><strong>Moderação:</strong> a administração do Veyra pode remover conteúdos ou suspender contas que desrespeitem estas regras ou prejudiquem a comunidade.</li>
                            <li><strong>Direitos autorais:</strong> as capas exibidas nos cards servem apenas para ilustrar as obras resenhadas. Caso algum titular de direitos deseje a remoção de uma imagem específica, basta nos contatar.</li>
                        </ul>
                    </div>

                    <div class="vs-section vs-section-last">
                        <h3>Apoios financeiros &amp; Contato</h3>
                        <p>
                            Contribuições via LivePix são 100% opcionais e voluntárias, destinadas à manutenção e evolução do Veyra (domínio, hospedagem e melhorias futuras). Para dúvidas, denúncias, pedidos de remoção ou exclusão de conta, escreva para:
                        </p>
                        <div class="vs-email-pill">${CONTACT_EMAIL}</div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(backdrop);

        document.getElementById('vl-close-btn').addEventListener('click', closeModal);
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) closeModal();
        });
    }

    function openModal() {
        ensureModal();
        document.getElementById('vl-legal-modal').classList.remove('is-hidden');
    }

    function closeModal() {
        const modal = document.getElementById('vl-legal-modal');
        if (modal) modal.classList.add('is-hidden');
    }

    function init() {
        ensureModal();
        setTimeout(injectMenuButton, 800);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return { openModal, closeModal };
})();