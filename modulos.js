/**
 * modulos.js — Módulos por campanha (tenant) + proteção de página
 *
 * Uso numa página:
 *   <script src="modulos.js" data-modulo="agenda"></script>
 *   <script src="../modulos.js" data-mapa="angra"></script>   (páginas de mapa)
 *
 * Regras:
 *  - tenant_config.modulos = null  → todos os módulos ligados
 *  - tenant_config.modulos = [...] → só os listados ficam ligados
 *  - módulos "fixos" (usuários, configurações) nunca são desligados
 *  - o mapa estadual não existe em campanha municipal: quem abrir o mapa
 *    estadual é levado para o mapa da cidade
 *  - páginas de mapa só abrem se o mapa pertence à campanha
 *
 * Módulo desligado some da Home e, se aberto pela URL, volta para a Home.
 */
(function () {
  const CATALOGO = [
    { id: 'mapa_estadual',  nome: 'Mapa do Estado',          cards: ['card-mapa-rj'],        tipos: ['estadual'] },
    { id: 'cadastro',       nome: 'Cadastro de Lideranças',  cards: ['card-painel-admin'] },
    { id: 'liderancas',     nome: 'Lista de Lideranças',     cards: ['card-liderancas'] },
    { id: 'agenda',         nome: 'Agenda Inteligente',      cards: ['card-agenda'] },
    { id: 'eventos',        nome: 'Histórico de Eventos',    cards: ['card-eventos'] },
    { id: 'reunioes',       nome: 'Videoconferência',        cards: ['card-reunioes'] },
    { id: 'command_center', nome: 'Visão Geral',             cards: ['card-command-center'] },
    { id: 'organograma',    nome: 'Organograma Político',    cards: ['card-organograma'] },
    { id: 'alice',          nome: 'Alice — IA de Campanha',  cards: ['card-alice'] },
    { id: 'analise',        nome: 'Análise Eleitoral',       cards: ['card-analise'] },
    { id: 'usuarios',       nome: 'Gestão de Acessos',       cards: ['card-admin'],          fixo: true },
    { id: 'personalizacao', nome: 'Configurações',           cards: ['card-personalizacao'], fixo: true },
  ];

  function moduloAtivo(id, cfg) {
    const m = CATALOGO.find(x => x.id === id);
    if (!m) return true;
    if (m.fixo) return true;
    const tipo = (cfg && cfg.tipo) || 'estadual';
    if (m.tipos && !m.tipos.includes(tipo)) return false;
    const lista = cfg && cfg.modulos;
    if (!Array.isArray(lista)) return true;          // null = todos ligados
    return lista.includes(id);
  }

  // Um mapa (angra, rjcapital, pirai) está liberado para esta campanha?
  function mapaAtivo(mapaId, cfg) {
    const mapas = (cfg && cfg.mapas) || [];
    const m = mapas.find(x => x.id === mapaId);
    if ((cfg && cfg.tipo) === 'municipal') return !!m;  // municipal: só os mapas dela
    return !m || m.visivel !== false;                    // estadual: como antes
  }

  function moduloDoCard(cardId) {
    return CATALOGO.find(m => (m.cards || []).includes(cardId)) || null;
  }

  // Card da Home deve aparecer? (mapas: pela lista de mapas; demais: pelos módulos)
  function cardAtivo(card, cfg) {
    if (card.mapaId && card.mapaId !== 'rj') return mapaAtivo(card.mapaId, cfg);
    const m = moduloDoCard(card.id);
    return m ? moduloAtivo(m.id, cfg) : true;
  }

  // Mapa principal de uma campanha municipal (ex.: 'angra')
  function mapaPrincipal(cfg) {
    const mapas = (cfg && cfg.mapas) || [];
    return mapas.length ? mapas[0].id : null;
  }

  window.Modulos = { CATALOGO, moduloAtivo, mapaAtivo, cardAtivo, mapaPrincipal };

  // ── Permissões do usuário logado ─────────────────────────────────────────
  // Padrões idênticos aos do backend (usados só até /api/me/permissoes responder).
  // Quem decide de verdade é o backend: isto serve para esconder botões.
  const PADRAO = {
    'liderancas.criar': 'editores', 'liderancas.editar': 'editores', 'liderancas.excluir': 'editores',
    'liderancas.ranking': ['dono', 'admin'], 'expectativa.editar': 'editores', 'gastos.lancar': 'editores',
    'cadastro_link.gerar': ['dono', 'admin'], 'dobradas.criar': 'editores', 'dobradas.editar': ['dono', 'admin'],
    'mapa.anotar': 'editores', 'agenda.editar': 'editores', 'agenda.excluir': ['dono', 'admin', 'lider_regiao'],
    'agenda.insights': ['dono', 'admin', 'lider_regiao'], 'reunioes.criar': 'todos',
    'organograma.editar': ['dono', 'admin'], 'dashboard.ver': ['dono', 'admin'], 'avisos.enviar': ['dono', 'admin'],
    'usuarios.gerenciar': ['dono', 'admin'], 'config.gerenciar': ['dono'], 'analise.ver': 'todos', 'ia.usar': 'todos',
  };
  // Cards da Home que dependem de uma permissão
  const CARD_PERMISSAO = {
    'card-admin': 'usuarios.gerenciar', 'card-personalizacao': 'config.gerenciar',
    'card-command-center': 'dashboard.ver', 'card-analise': 'analise.ver', 'card-alice': 'ia.usar',
  };
  function nivelAtual() {
    try { return (JSON.parse(localStorage.getItem('user') || '{}').nivel) || ''; } catch { return ''; }
  }
  function padraoPara(acao, nivel) {
    const p = PADRAO[acao];
    if (p === 'todos') return true;
    if (p === 'editores') return nivel !== 'visualizador' && !!nivel;
    return Array.isArray(p) && p.includes(nivel);
  }
  let _mapaPerm = null, _promessa = null, _tokenDoMapa = null;
  const apiRaiz = () => (window.API_URL || 'https://map-backend-j88s.onrender.com/api').replace(/\/api\/?$/, '');

  const Permissoes = {
    // Síncrono: usa o que já foi carregado, senão o padrão do nível
    pode(acao) {
      const token = localStorage.getItem('token');
      if (_mapaPerm && _tokenDoMapa === token && typeof _mapaPerm[acao] === 'boolean') return _mapaPerm[acao];
      return padraoPara(acao, nivelAtual());
    },
    // Carrega do backend (uma vez por token). Sempre resolve.
    carregar() {
      const token = localStorage.getItem('token');
      if (!token) return Promise.resolve(null);
      if (_promessa && _tokenDoMapa === token) return _promessa;
      _tokenDoMapa = token;
      _promessa = fetch(apiRaiz() + '/api/me/permissoes', { headers: { Authorization: 'Bearer ' + token } })
        .then(r => r.ok ? r.json() : null)
        .then(m => { _mapaPerm = m; Permissoes.aplicar(); return m; })
        .catch(() => null);
      return _promessa;
    },
    // Esconde elementos marcados com data-permissao="acao"
    aplicar(raiz) {
      (raiz || document).querySelectorAll('[data-permissao]').forEach(el => {
        if (!Permissoes.pode(el.dataset.permissao)) el.style.display = 'none';
      });
    },
    permissaoDoCard(cardId) { return CARD_PERMISSAO[cardId] || null; },
  };
  window.Permissoes = Permissoes;
  document.addEventListener('DOMContentLoaded', () => Permissoes.carregar());

  // ── Proteção da página atual ────────────────────────────────────────────
  const script = document.currentScript;
  if (!script) return;
  const modulo = script.dataset.modulo || null;
  const mapa   = script.dataset.mapa   || null;
  if (!modulo && !mapa) return;

  // Raiz do site = pasta onde está este arquivo
  const raiz = script.src.replace(/modulos\.js(\?.*)?$/, '');
  const apiBase = (window.API_URL || 'https://map-backend-j88s.onrender.com/api').replace(/\/api\/?$/, '');

  async function verificar() {
    const token = localStorage.getItem('token');
    if (!token) return false;                       // ainda não logou
    try {
      const r = await fetch(apiBase + '/api/config', { headers: { Authorization: 'Bearer ' + token } });
      if (!r.ok) return true;                       // na dúvida, não bloqueia
      const cfg = await r.json();
      window.Modulos.config = cfg;

      if (modulo === 'mapa_estadual' && cfg.tipo === 'municipal') {
        const principal = mapaPrincipal(cfg);
        location.replace(raiz + (principal ? principal + '/' : 'home.html'));
        return true;
      }
      const liberado = modulo ? moduloAtivo(modulo, cfg) : mapaAtivo(mapa, cfg);
      if (!liberado) {
        location.replace(raiz + 'home.html?bloqueado=' + encodeURIComponent(modulo || mapa));
      }
    } catch (_) { /* rede instável: não bloqueia */ }
    return true;
  }

  // Verifica já; se o usuário ainda não logou, verifica assim que o token aparecer
  verificar().then(feito => {
    if (feito) return;
    const timer = setInterval(async () => {
      if (await verificar()) clearInterval(timer);
    }, 1500);
  });
})();
