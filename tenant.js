/**
 * tenant.js — Identificação da campanha (tenant)
 *
 * Todas as campanhas (estadual e municipais) rodam no MESMO site.
 * Quem decide o tenant é o LOGIN: o backend grava o tenantId no token e
 * todas as rotas filtram por ele. Não é preciso editar nada aqui por deploy.
 *
 * window.TENANT_ID     → sempre 'default' = "use o tenant do token".
 *                        (qualquer outro valor faria as páginas pedirem
 *                         /api/config?tenant=X e ignorar o token)
 * window.TENANT_NUM_ID → id da campanha do usuário logado (lido do token;
 *                        null antes do login). Só leitura, informativo.
 * window.TENANT_FIXO   → null. Só preencha (número) num deploy dedicado a uma
 *                        única campanha, para o login aceitar só aquele tenant.
 */
window.TENANT_ID   = 'default';
window.TENANT_FIXO = null;

// Lê o tenantId do payload do JWT salvo (sem validar — a validação é do backend)
window.getTenantDoToken = function () {
  try {
    const t = localStorage.getItem('token');
    if (!t) return null;
    const b64 = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(b64 + '==='.slice((b64.length + 3) % 4)));
    return payload.tenantId ?? null;
  } catch { return null; }
};
Object.defineProperty(window, 'TENANT_NUM_ID', {
  configurable: true,
  get: () => window.getTenantDoToken(),
});

// ─────────────────────────────────────────────────────────────────────────────
// INTERCEPTOR GLOBAL DE FETCH — renovação automática de token em qualquer página
//
// Captura o fetch nativo ANTES de qualquer outro script para que todas as
// requisições da aplicação passem por aqui, incluindo páginas que não importam
// auth.js. Se uma resposta vier com 401, tenta renovar o accessToken usando o
// refreshToken e refaz a requisição original de forma transparente.
// ─────────────────────────────────────────────────────────────────────────────
;(function() {
  // Guarda referência ao fetch nativo (sem interceptação) para uso interno
  const _nativeFetch = window.fetch.bind(window);
  window._nativeFetch = _nativeFetch; // exposto para auth.js reutilizar

  // Serializa chamadas simultâneas de refresh (evita corrida)
  let _refreshInFlight = null;

  async function _doRefresh() {
    if (_refreshInFlight) return _refreshInFlight;

    const rt = localStorage.getItem('refreshToken');
    if (!rt) return false;

    const apiUrl = window.API_URL || 'https://map-backend-j88s.onrender.com/api';

    _refreshInFlight = (async () => {
      try {
        const res = await _nativeFetch(`${apiUrl}/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: rt })
        });
        // 401/403 = refresh token inválido ou expirado — deve deslogar
        if (res.status === 401 || res.status === 403) return false;
        // Outro erro (5xx, rede) — não sabemos; conservador: não desloga
        if (!res.ok) return 'network_error';

        const data = await res.json();
        if (!data.accessToken) return false;

        localStorage.setItem('token', data.accessToken);
        return true;
      } catch {
        return 'network_error';
      } finally {
        _refreshInFlight = null;
      }
    })();

    return _refreshInFlight;
  }

  // Só instala o override uma vez (evita dupla interceptação se tenant.js
  // for carregado em múltiplos contextos ou auth.js já tiver instalado)
  if (window._fetchInterceptorInstalled) return;
  window._fetchInterceptorInstalled = true;

  // Expõe _doRefresh globalmente para que auth.js possa reutilizá-lo
  window._doRefresh = _doRefresh;

  window.fetch = async function(url, options = {}) {
    // Não intercepta endpoints de autenticação (evita loops)
    const urlStr = (typeof url === 'string') ? url : (url?.url || '');
    if (/\/(login|refresh|logout|validar-token)(\?|$)/.test(urlStr)) {
      return _nativeFetch(url, options);
    }

    const res = await _nativeFetch(url, options);
    if (res.status !== 401) return res;

    // Recebeu 401 — tenta renovar o token
    const resultado = await _doRefresh();

    if (resultado === true) {
      // Renovou — reexecuta a requisição com o novo token
      const newOpts = {
        ...options,
        headers: {
          ...(options.headers || {}),
          Authorization: 'Bearer ' + (localStorage.getItem('token') || '')
        }
      };
      return _nativeFetch(url, newOpts);
    }

    if (resultado === false) {
      // Refresh expirado — redireciona para login
      // (auth.js faz o logout completo se estiver carregado; senão, recarrega)
      if (typeof logout === 'function') {
        logout();
      } else {
        localStorage.clear();
        location.reload();
      }
    }

    // 'network_error' — retorna o 401 original sem deslogar
    return res;
  };
})();
