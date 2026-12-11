// 2026-11-19: o Firebase NÃO segura mais a abertura do cardápio. Ele é carregado em
// segundo plano; o cardápio aparece com os dados pedidos pelo endereço web do banco
// (rápido e funciona no navegador do Instagram). O Firebase só é esperado por quem
// precisa dele (enviar pedido, cupom, tema, comunicados).
const SDK_FIREBASE = "https://www.gstatic.com/firebasejs/10.7.1/";

const firebaseConfig = {
  apiKey: "AIzaSyD5JlV7R2w629uiescD4AiixNAr-Qt0qI0",
  authDomain: "favu-app.firebaseapp.com",
  projectId: "favu-app",
  storageBucket: "favu-app.firebasestorage.app",
  messagingSenderId: "793414871188",
  appId: "1:793414871188:web:07ab447df44d742e022c81"
};

// Conexão simples ("long polling"): o modo padrão do Firebase trava no navegador
// interno do Instagram/Facebook (de onde vem o link da bio).
const sdkPronto = Promise.all([import(SDK_FIREBASE + "firebase-app.js"), import(SDK_FIREBASE + "firebase-firestore.js")]).then(([modApp, f]) => {
    const app = modApp.initializeApp(firebaseConfig);
    let banco;
    try { banco = f.initializeFirestore(app, { experimentalForceLongPolling: true }); } catch (e) { banco = f.getFirestore(app); }
    return { f, db: banco };
});
sdkPronto.catch(e => console.warn('Firebase:', e));
// Mesmas funções de antes; cada uma espera o Firebase só quando é chamada.
const db = {};
function collection(_db, ...partes) { return sdkPronto.then(s => s.f.collection(s.db, ...partes)); }
function doc(_db, ...partes) { return sdkPronto.then(s => s.f.doc(s.db, ...partes)); }
function where(...args) { return { __where: args }; }
function query(base, ...filtros) { return sdkPronto.then(async s => s.f.query(await base, ...filtros.map(c => (c && c.__where) ? s.f.where(...c.__where) : c))); }
async function getDocs(q) { const s = await sdkPronto; return s.f.getDocs(await q); }
async function getDoc(r) { const s = await sdkPronto; return s.f.getDoc(await r); }
async function setDoc(r, ...resto) { const s = await sdkPronto; return s.f.setDoc(await r, ...resto); }
async function updateDoc(r, ...resto) { const s = await sdkPronto; return s.f.updateDoc(await r, ...resto); }

let configCategorias = {};
let bancoDeProdutos = {}; 
Object.defineProperty(window, '__bancoDeProdutosRef', { get: () => bancoDeProdutos });
window.totalPedidoAtivo = 0; 
window.regrasAgenda = {}; // Agenda Global

// 2026-10-15: uma data específica (aba Horários) pode valer só para algumas categorias.
// Sem categorias = vale para todos os pedidos. Com categorias = só quando o carrinho
// tem itens de alguma delas; senão, o dia segue a agenda normal.
window.regraExcecaoAplicavel = function(dataISO) {
    // 2026-10-15: cada data específica pertence a um cardápio ("AAAA-MM-DD" = padrão).
    const idCard = (window.__cardapioAtual && window.__cardapioAtual.id) || 'padrao';
    const chave = idCard === 'padrao' ? dataISO : `${dataISO}__${idCard}`;
    const regra = window.regrasAgenda ? window.regrasAgenda[chave] : null;
    if (!regra) return null;
    const cats = Array.isArray(regra.categorias) ? regra.categorias.filter(Boolean) : [];
    if (!cats.length) return regra;
    const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const alvo = new Set(cats.map(norm));
    const noCarrinho = new Set();
    document.querySelectorAll('.quantidade-input').forEach(input => {
        if ((parseInt(input.value) || 0) <= 0) return;
        const prod = (window.__bancoDeProdutosRef || {})[input.getAttribute('data-item-id')] || {};
        [prod.categoria, input.getAttribute('data-grupo')].forEach(c => { if (c) noCarrinho.add(norm(c)); });
    });
    for (const c of noCarrinho) if (alvo.has(c)) return regra;
    return null;
};

// ==========================================
// FORMATADOR DE TEXTO RICO SEGURO
// Interpreta o HTML salvo pelo admin (negrito, itálico, sublinhado
// e alinhamentos) sem exibir as tags como texto na tela do cliente.
// ==========================================
window.formatText = function(text) {
    if (!text) return '';

    // O admin salva texto rico em HTML. Em alguns casos antigos, esse HTML
    // pode ter sido salvo escapado como &lt;div&gt;. Quando isso acontecer,
    // decodificamos uma vez para que o cliente renderize a formatação.
    let rawText = String(text);
    if (/&lt;\/?(b|strong|i|em|u|br|div|p|span)(\s|&gt;|>)/i.test(rawText)) {
        const decoder = document.createElement('textarea');
        decoder.innerHTML = rawText;
        rawText = decoder.value;
    }

    const container = document.createElement('div');
    container.innerHTML = rawText.replace(/\n/g, '<br>');

    const allowedTags = ['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'DIV', 'P', 'SPAN'];
    const dangerousTags = ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'LINK', 'META'];
    const allowedAlignments = ['left', 'right', 'center', 'justify'];
    const inlineTags = ['B', 'STRONG', 'I', 'EM', 'U', 'SPAN'];
    const walk = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT, null);
    const nodes = [];

    while (walk.nextNode()) nodes.push(walk.currentNode);

    nodes.forEach(node => {
        if (dangerousTags.includes(node.tagName)) {
            node.remove();
            return;
        }

        if (!allowedTags.includes(node.tagName)) {
            node.replaceWith(...Array.from(node.childNodes));
            return;
        }

        let textAlign = '';
        const styleAttr = node.getAttribute('style') || '';
        const styleMatch = styleAttr.match(/text-align\s*:\s*(left|right|center|justify)/i);
        const alignAttr = (node.getAttribute('align') || '').toLowerCase();

        if (styleMatch) textAlign = styleMatch[1].toLowerCase();
        if (!textAlign && allowedAlignments.includes(alignAttr)) textAlign = alignAttr;

        Array.from(node.attributes).forEach(attr => node.removeAttribute(attr.name));

        if (allowedAlignments.includes(textAlign)) {
            node.style.textAlign = textAlign;

            // Se o navegador/admin gravar alinhamento em span/strong/em/u,
            // transformamos em bloco para que o alinhamento realmente apareça.
            if (inlineTags.includes(node.tagName)) {
                node.style.display = 'block';
            }
        }
    });

    const textWalk = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
    const textNodes = [];
    while (textWalk.nextNode()) textNodes.push(textWalk.currentNode);

    textNodes.forEach(textNode => {
        const value = textNode.nodeValue || '';
        if (!/[\*_]/.test(value)) return;

        const parts = value.split(/(\*(?!\s)[^*]+?\*|_(?!\s)[^_]+?_)/g);
        const fragment = document.createDocumentFragment();
        let changed = false;

        parts.forEach(part => {
            if (/^\*(?!\s)([^*]+?)\*$/.test(part)) {
                const strong = document.createElement('strong');
                strong.textContent = part.slice(1, -1);
                fragment.appendChild(strong);
                changed = true;
            } else if (/^_(?!\s)([^_]+?)_$/.test(part)) {
                const em = document.createElement('em');
                em.textContent = part.slice(1, -1);
                fragment.appendChild(em);
                changed = true;
            } else if (part) {
                fragment.appendChild(document.createTextNode(part));
            }
        });

        if (changed) textNode.replaceWith(fragment);
    });

    return container.innerHTML
        .replace(/<div><br><\/div>/gi, '<br>')
        .replace(/<p><br><\/p>/gi, '<br>')
        .trim();
};

// ==============================================================
// MOTOR DE INTERVALOS (Gera horários de 30 em 30 min)
// ==============================================================
window.gerarHorarios = function(texto) {
    if (!texto || texto.trim() === '') return [];
    
    // Quebra por vírgula (ex: "8h às 12h, 15h às 18h")
    const blocos = texto.split(',').map(b => b.trim());
    let resultado = [];

    function parseHoraMinutos(str) {
        str = str.toLowerCase().replace(/[^0-9:]/g, ''); // "08:30" ou "8"
        if (str === '') return null;
        let h = 0, m = 0;
        if (str.includes(':')) {
            const p = str.split(':');
            h = parseInt(p[0]); m = parseInt(p[1] || 0);
        } else {
            h = parseInt(str);
        }
        return (h * 60) + m;
    }

    function formataHoraMinutos(minutosTotais) {
        const h = Math.floor(minutosTotais / 60);
        const m = minutosTotais % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }

    blocos.forEach(bloco => {
        // Separa onde tem "às", "as" ou "-" para achar intervalos
        const partes = bloco.split(/\s+(?:às|as|-)\s+/i);
        
        if (partes.length === 2) {
            // É UM INTERVALO (ex: "8h às 12h")
            let minInicio = parseHoraMinutos(partes[0]);
            let minFim = parseHoraMinutos(partes[1]);
            
            if (minInicio !== null && minFim !== null) {
                // Loop de 30 em 30 minutos!
                for (let minAtual = minInicio; minAtual <= minFim; minAtual += 30) {
                    resultado.push(formataHoraMinutos(minAtual));
                }
            }
        } else {
            // É SÓ UMA HORA PONTUAL (ex: "18h")
            let pontual = parseHoraMinutos(bloco);
            if (pontual !== null) {
                resultado.push(formataHoraMinutos(pontual));
            }
        }
    });

    // Remove duplicatas e coloca em ordem do menor pro maior horário
    return [...new Set(resultado)].sort();
};


window.filtrarHorariosDisponiveisPorAgora = function(dataISO, horarios) {
    if (!dataISO || !Array.isArray(horarios)) return horarios || [];

    const hoje = new Date();
    const hojeISO = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    if (dataISO !== hojeISO) return horarios;

    const minutosAgora = (hoje.getHours() * 60) + hoje.getMinutes();

    const paraMinutos = (valor) => {
        const texto = String(valor || '').trim();
        const match = texto.match(/^(\d{1,2}):(\d{2})$/);
        if (!match) return null;
        const h = Number(match[1]);
        const m = Number(match[2]);
        if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
        return (h * 60) + m;
    };

    return horarios.filter(hora => {
        const minutosHorario = paraMinutos(hora);
        if (minutosHorario === null) return true;
        return minutosHorario >= minutosAgora;
    });
};



// =====================================================================
// TEMA DO SITE (2026-10-15): cores + imagens do tema aplicado no painel.
// Campos em branco mantêm o visual padrão do site. Fundos aceitam degradê.
// =====================================================================
function aplicarTemaSite(t) {
    if (!t) return;
    const root = document.documentElement;
    const ehCardapio = !!document.getElementById('menu-principal');
    const ehDegrade = v => /gradient\(/i.test(String(v || ''));
    const primeiraCor = v => (String(v || '').match(/#[0-9a-f]{3,8}|rgba?\([^)]*\)/i) || [''])[0];
    const r = [];
    const fundo = ehCardapio ? (t.bgCardapio || t.bg) : t.bg;
    if (fundo) {
        if (ehDegrade(fundo)) {
            const c = primeiraCor(fundo); if (c) root.style.setProperty('--bg-color', c);
            r.push(`body { background: ${fundo} !important; background-attachment: fixed !important; }`);
        } else root.style.setProperty('--bg-color', fundo);
    }
    // 2026-12-08: fundo com imagem (cobre a tela, sem repetir) e véu translúcido por cima,
    // na página inicial (bgImg) e no cardápio (bgImgCardapio).
    {
        const pre = ehCardapio ? 'C' : '';
        const img = ehCardapio ? t.bgImgCardapio : t.bgImg;
        if (t['bgModo' + pre] === 'imagem' && img && img !== '__sem__') {
            const veu = Math.max(0, Math.min(90, Number(t['bgVeu' + pre] ?? 40))) / 100;
            const corV = String(t['bgVeuCor' + pre] || '#F4E6CB');
            const hex = corV.replace('#', '');
            const h = hex.length === 3 ? hex.split('').map(x => x + x).join('') : hex.padEnd(6, '0');
            const rgba = `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}, ${veu})`;
            r.push(`body { background: transparent !important; } html { background: ${corV}; }`);
            // Encaixe: cobrir a tela | repetir como padrão (azulejo) | ajustar à largura.
            const enc = String(t['bgEncaixe' + pre] || 'cobrir');
            const pos = enc === 'repetir' ? '0 0 / min(420px, 55vw) auto repeat' : enc === 'largura' ? 'top center / 100% auto no-repeat' : 'center / cover no-repeat';
            r.push(`body::before { content: ''; position: fixed; inset: 0; z-index: -1; pointer-events: none; background: linear-gradient(${rgba}, ${rgba}), url('${String(img).replace(/'/g, "%27")}') ${pos}; background-color: ${corV}; }`);
        }
    }
    // Cores gerais com degradê: a variável usa a primeira cor do degradê.
    const corSolida = v => ehDegrade(v) ? primeiraCor(v) : v;
    if (t.card) root.style.setProperty('--card-bg', corSolida(t.card)); else root.style.removeProperty('--card-bg');
    if (t.txt) root.style.setProperty('--text-dark', corSolida(t.txt)); else root.style.removeProperty('--text-dark');
    if (t.acc) { root.style.setProperty('--accent-orange', corSolida(t.acc)); root.style.setProperty('--accent-rust', corSolida(t.acc)); }
    // "__sem__" = o tema pediu para não ter imagem nesse lugar.
    const SEM = '__sem__';
    // Guarda a imagem original para voltar a ela quando o campo fica vazio (prévia ao vivo).
    const trocarImg = (sel, v) => { document.querySelectorAll(sel).forEach(img => {
        if (img.dataset.orig === undefined) img.dataset.orig = img.getAttribute('src') || '';
        if (!v) { if (img.dataset.temaCedo && document.getElementById('tema-cedo-css')) return; img.style.display = ''; img.src = img.dataset.orig; }
        else if (v === SEM) img.style.display = 'none';
        else { img.style.display = ''; img.src = v; } }); };
    const trocarFundo = (sel, v) => { const el = document.querySelector(sel); if (!el) return; el.style.backgroundImage = !v ? '' : (v === SEM ? 'none' : `url('${v}')`); };
    // 2026-10-15: o cardápio tem topo, rodapé e logo do menu próprios (e cada cardápio pode ter os seus).
    // 2026-11-25: em branco no cardápio = imagem padrão do site (não copia mais a da página inicial).
    const idCardImg = ehCardapio && window.__cardapioAtual ? window.__cardapioAtual.id : 'padrao';
    const doCard = (t.porCardapio && t.porCardapio[idCardImg] && t.porCardapio[idCardImg].imgs) || {};
    const imgTopoUsar = ehCardapio ? (doCard.imgTopoCardapio || t.imgTopoCardapio) : t.imgTopo;
    const imgRodapeUsar = ehCardapio ? (doCard.imgRodapeCardapio || t.imgRodapeCardapio) : t.imgRodape;
    trocarImg('.hero-logo-big', t.logoPrincipal);
    trocarImg('.menu-logo-img', ehCardapio ? (doCard.logoMenuCardapio || t.logoMenuCardapio) : (t.logoMenu || t.logoPrincipal));
    trocarImg('.footer-logo', t.logoRodape);
    trocarFundo('header', imgTopoUsar);
    // Sem imagem no topo: tira também a sombra que marcava o espaço.
    const cab = document.querySelector('header');
    if (cab) cab.style.boxShadow = imgTopoUsar === SEM ? 'none' : '';
    trocarFundo('footer', imgRodapeUsar);
    // Regras próprias do cardápio aberto (body.cardapio-<id>).
    if (ehCardapio && t.porCardapio && t.porCardapio[idCardImg] && Array.isArray(t.porCardapio[idCardImg].regrasCss)) t.porCardapio[idCardImg].regrasCss.forEach(x => r.push(x));
    trocarImg('#aboutModal .modal-img', t.imgQuemSomos);
    // Regras de cada elemento, já prontas no tema (painel > Temas).
    (Array.isArray(t.regrasCss) ? t.regrasCss : []).forEach(x => r.push(x));

    const add = (cor, regra) => { if (cor) r.push(regra.replace(/\$C/g, cor)); };
    add(t.corMenuLateral, '.side-menu { background: $C !important; }');
    add(t.corIconesBotoes, '.card-icon, .card-icon i { color: $C !important; }');
    add(t.corBotoes, '.clean-card, .btn-primary { background: $C !important; }');
    add(t.corTextoBotoes, '.card-info h3, .btn-primary { color: $C !important; }');
    add(t.corLegendaBotoes, '.card-info p { color: $C !important; }');
    add(t.corTituloCategorias, '.categoria-title { color: $C !important; }');
    add(t.corBotoesCategorias, '#categorias-horizontal a:not(.active-link) { background: $C !important; }');
    add(t.corTextoCategorias, '#categorias-horizontal a:not(.active-link) { color: $C !important; }');
    add(t.corFundoItens, '.table-card { background: $C !important; --fundo-itens: $C; }');
    add(t.corTituloItens, 'td.col-item, td.col-item .item-nome-texto { color: $C !important; }');
    add(t.corDescricoes, '.descricao, .peso-mobile { color: $C !important; }');
    add(t.corResumoPedido, '#fixed-summary { background: $C !important; }');
    add(t.corFundoResumo, '#popup-resumo .popup-conteudo, #popup-resumo #cupom-container strong { background: $C !important; }');
    add(t.corBotoesResumo, '#popup-resumo .btn-fazer-pedido, #popup-resumo .btn-primary-large, #popup-resumo #apply-cupom-btn { background: $C !important; }');
    add(t.corFundoInfoPedido, '#popup-pedido .popup-conteudo { background: $C !important; }');
    add(t.corBotoesInfoPedido, '#popup-pedido .btn-primary-large { background: $C !important; }');
    let tag = document.getElementById('tema-dinamico');
    if (!tag) { tag = document.createElement('style'); tag.id = 'tema-dinamico'; document.head.appendChild(tag); }
    tag.textContent = r.join('\n');
}

// Prévia ao vivo (editor de temas do painel): recebe o tema que está sendo editado
// e faz piscar o elemento que a pessoa clicou.
function prepararPreviaAoVivo() {
    if (window.__aoVivoPronto) return;
    window.__aoVivoPronto = true;
    const st = document.createElement('style');
    st.textContent = '.favu-destaque{outline:3px dashed #E60000 !important;outline-offset:3px !important;animation:favuPisca 1s ease 3;} @keyframes favuPisca{50%{outline-color:transparent;}}';
    document.head.appendChild(st);
    window.addEventListener('message', async (ev) => {
        if (ev.origin !== location.origin || !ev.data) return;
        if (ev.data.tipo === 'favu-tema-ao-vivo') {
            const d = ev.data.dados || {};
            try { aplicarTemaSite(await resolverImagensTema(d)); } catch (e) {}
            try {
                if (typeof aplicarConteudoInicio === 'function' && d.conteudoInicio) aplicarConteudoInicio(d.conteudoInicio);
                if (typeof aplicarConteudoCardapio === 'function' && d.conteudoCardapio) aplicarConteudoCardapio(d.conteudoCardapio, null);
            } catch (e) {}
        }
        if (ev.data.tipo === 'favu-destacar') {
            document.querySelectorAll('.favu-destaque').forEach(e => e.classList.remove('favu-destaque'));
            const abrir = ev.data.abrir || '';
            // Na prévia, o comunicado não fica na frente do que está sendo editado.
            const aviso = document.getElementById('popup-aviso');
            if (aviso) {
                if (abrir === 'aviso') {
                    const tt = document.getElementById('aviso-titulo'), tx = document.getElementById('aviso-texto');
                    if (tt && !tt.textContent.trim()) tt.textContent = 'Título do comunicado';
                    if (tx && !tx.textContent.trim()) tx.textContent = 'Texto do comunicado, como aparece para o cliente ao abrir o cardápio.';
                    aviso.style.display = 'flex'; aviso.classList.add('show');
                } else { aviso.classList.remove('show'); aviso.style.display = 'none'; }
            }
            const menu = document.getElementById('side-menu');
            if (menu) menu.classList.toggle('active', abrir === 'menu');
            const about = document.getElementById('aboutModal');
            if (about) { if (abrir === 'quemsomos') { about.classList.add('show'); about.style.display = 'flex'; } else { about.classList.remove('show'); about.style.display = ''; } }
            // Janelas do pedido na prévia: coloca um item de exemplo para mostrar itens, total e botões.
            if ((abrir === 'resumo' || abrir === 'info') && ![...document.querySelectorAll('.quantidade-input')].some(i => (parseInt(i.value) || 0) > 0)) {
                const exemplo = document.querySelector('.quantidade-input');
                if (exemplo) { exemplo.value = 1; exemplo.dispatchEvent(new Event('input', { bubbles: true })); exemplo.dispatchEvent(new Event('change', { bubbles: true })); }
            }
            const fotoItem = document.getElementById('popup-item-imagem');
            if (fotoItem) {
                if (abrir === 'itemfoto') {
                    const nome = document.getElementById('item-nome-display'), desc = document.getElementById('item-descricao-display');
                    if (nome && !nome.textContent) nome.textContent = 'Nome do item';
                    if (desc && !desc.textContent) desc.textContent = 'Descrição do item, como aparece para o cliente.';
                    fotoItem.style.display = 'flex'; fotoItem.classList.add('show');
                } else { fotoItem.style.display = ''; fotoItem.classList.remove('show'); }
            }
            ['resumo', 'info'].forEach(n => {
                const pop = document.getElementById(n === 'resumo' ? 'popup-resumo' : 'popup-pedido');
                if (!pop) return;
                if (abrir === n) { pop.style.display = 'flex'; pop.classList.add('show'); } else { pop.style.display = 'none'; pop.classList.remove('show'); }
            });
            if (!ev.data.seletor) return;
            setTimeout(() => {
                const els = document.querySelectorAll(ev.data.seletor);
                els.forEach(e => e.classList.add('favu-destaque'));
                if (els[0]) els[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 250);
        }
    });
}

// Prévia (painel > Temas > Prévia): ?tema_previa=<id> carrega o tema da lista,
// já com o que ele herda do tema Padrão, sem precisar aplicar no site.
async function obterTemaParaAplicar() {
    const idPrevia = new URLSearchParams(location.search).get('tema_previa');
    if (idPrevia) {
        try {
            if (new URLSearchParams(location.search).has('ao_vivo')) prepararPreviaAoVivo();
            const snap = await getDoc(doc(db, 'config', 'temas_lista'));
            const lista = snap.exists() ? (snap.data().temas || []) : [];
            const t = lista.find(x => x.id === idPrevia);
            const padrao = lista.find(x => x.id === 'padrao') || {};
            if (t) {
                const efetivo = {};
                new Set([...Object.keys(padrao), ...Object.keys(t)]).forEach(k => { efetivo[k] = t[k] || (t.id !== 'padrao' ? padrao[k] : '') || ''; });
                document.querySelectorAll('a[href]').forEach(a => {
                    const href = a.getAttribute('href') || '';
                    if (/(^|\/)(index|cardapio)\.html/.test(href) || href === './') a.setAttribute('href', href + (href.includes('?') ? '&' : '?') + 'tema_previa=' + encodeURIComponent(idPrevia));
                });
                return efetivo;
            }
        } catch (e) {}
    }
    // Tema agendado e tema no ar buscados ao mesmo tempo (antes, um depois do outro).
    const [ag, temaDoc] = await Promise.all([
        buscarDocRapido('config', 'tema_agendados').catch(() => null),
        buscarDocRapido('config', 'tema')
    ]);
    try {
        const agora = Date.now();
        const vigentes = (ag && ag.exists() ? (ag.data().lista || []) : []).filter(x => x && x.dados && (x.inicio == null || agora >= x.inicio) && (x.fim == null || agora < x.fim));
        if (vigentes.length) return vigentes.sort((a, b) => (b.inicio || 0) - (a.inicio || 0))[0].dados;
    } catch (e) {}
    return temaDoc.exists() ? temaDoc.data() : null;
}

// As imagens do tema ficam em documentos separados (config/tema_img_...), porque
// juntas passavam do limite de 1 MB do Firestore. O tema guarda "cfgimg:<id>".
async function resolverImagemTema(valor) {
    const v = String(valor || '');
    if (!v.startsWith('cfgimg:')) return v;
    const id = v.slice(7);
    try { const c = localStorage.getItem('favu_img_' + id); if (c) return c; } catch (e) {}
    try {
        const s = await buscarDocRapido('config', id);
        const data = s.exists() ? (s.data().data || '') : '';
        try { if (data) localStorage.setItem('favu_img_' + id, data); } catch (e) {}
        return data;
    } catch (e) { return ''; }
}
async function resolverImagensTema(t) {
    const campos = ['logoPrincipal', 'logoMenu', 'imgTopo', 'imgRodape', 'logoRodape', 'imgQuemSomos', 'imgTopoCardapio', 'imgRodapeCardapio', 'logoMenuCardapio', 'bgImg', 'bgImgCardapio'];
    const valores = await Promise.all(campos.map(k => resolverImagemTema(t[k])));
    const out = { ...t };
    campos.forEach((k, i) => { out[k] = valores[i]; });
    // Imagens de cada cardápio (Natal…).
    if (t.porCardapio) {
        out.porCardapio = {};
        for (const [id, st] of Object.entries(t.porCardapio)) {
            const imgs = {};
            for (const [k, v] of Object.entries((st && st.imgs) || {})) imgs[k] = await resolverImagemTema(v);
            out.porCardapio[id] = { ...st, imgs };
        }
    }
    return out;
}


// =====================================================================
// EDITOR DO SITE (painel > Layout > Página inicial / Cardápio) — 2026-10-15
// Se config/site_inicio ou config/site_cardapio existirem, os botões, links,
// redes sociais e textos vêm de lá. Senão, o site fica como sempre foi.
// Ações: link | quem_somos | cardapio | inicio | whatsapp | instagram
// =====================================================================
function escSite(v) { return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function hrefAcaoSite(item) {
    const acao = item.acao || 'link';
    // 2026-11-25: "index.html" vira "./" (o endereço principal do site), para abrir sempre a página inicial atual.
    const link = String(item.link || '').trim().replace(/^(\.\/)?index\.html(?=$|[?#])/i, './');
    if (acao === 'quem_somos') return { href: '#', abreQuemSomos: true };
    if (acao === 'cardapio') return { href: link.replace(/^(\.\/)?cardapio\.html/i, 'pedido.html') || (item.cardapio && item.cardapio !== 'padrao' ? `pedido.html?menu=${encodeURIComponent(item.cardapio)}` : 'pedido.html') };
    if (acao === 'inicio') return { href: link || './' };
    if (acao === 'whatsapp') { const n = link.replace(/\D/g, ''); return { href: n ? `https://wa.me/${n}` : link, externo: true }; }
    return { href: link || '#', externo: /^https?:/i.test(link) };
}
function linkSiteHtml(item, classe, conteudo) {
    const a = hrefAcaoSite(item);
    const alvo = a.externo ? ' target="_blank" rel="noopener"' : '';
    const clique = a.abreQuemSomos ? ' onclick="event.preventDefault(); window.openAboutModal && window.openAboutModal();"' : '';
    return `<a href="${escSite(a.href)}" class="${classe}"${alvo}${clique}>${conteudo}</a>`;
}
const visiveisSite = lista => (Array.isArray(lista) ? lista : []).filter(i => i && i.visivel !== false).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
// Cor própria de um botão (degradê nas letras quando for texto).
function estiloCorSite(v, tipo) {
    if (!v) return '';
    if (tipo === 'fundo') return `background:${v} !important;`;
    return /gradient\(/i.test(v) ? `background:${v};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent !important;` : `color:${v} !important;`;
}
function aplicarIconeMenuSite(icone) {
    if (!icone) return;
    document.querySelectorAll('#mobile-menu-btn i, .menu-btn i').forEach(i => { i.className = icone; });
}
function aplicarMenuLateralSite(dados) {
    if (Array.isArray(dados.menuLateral)) {
        const ul = document.querySelector('#side-menu .nav-links');
        if (ul) ul.innerHTML = visiveisSite(dados.menuLateral).map(i => `<li>${linkSiteHtml(i, 'menu-link', escSite(i.titulo))}</li>`).join('');
        if (ul) visiveisSite(dados.menuLateral).forEach((i, n) => { const a = ul.querySelectorAll('a')[n]; if (a && i.corTexto) a.setAttribute('style', estiloCorSite(i.corTexto, 'texto')); });
    }
    if (Array.isArray(dados.redes)) {
        const box = document.querySelector('#side-menu .menu-socials');
        if (box) box.innerHTML = visiveisSite(dados.redes).map(i => linkSiteHtml(i, 'menu-social-link', `<i class="${escSite(i.icone || 'fas fa-link')}" style="${estiloCorSite(i.corIcone, 'texto')}"></i> <span style="${estiloCorSite(i.corTexto, 'texto')}">${escSite(i.titulo)}</span>`)).join('');
    }
    aplicarIconeMenuSite(dados.menuIcone);
}
function aplicarQuemSomosSite(qs) {
    if (!qs) return;
    const corpo = document.querySelector('#aboutModal .modal-text');
    const fmt = v => (window.formatText ? window.formatText(v) : v);
    if (corpo && (qs.texto || qs.destaque)) corpo.innerHTML = (qs.texto ? fmt(qs.texto) : '') + (qs.destaque ? `<p class="highlight">${fmt(qs.destaque)}</p>` : '');
    const btn = document.querySelector('#aboutModal .btn-primary');
    if (btn) {
        if (qs.botaoVisivel === false) btn.style.display = 'none';
        else {
            if (qs.botaoTexto) btn.textContent = qs.botaoTexto;
            if (qs.botaoLink) { const a = hrefAcaoSite({ acao: qs.botaoAcao || 'link', link: qs.botaoLink }); btn.setAttribute('href', a.href); }
        }
    }
}
function aplicarRodapeSite(r) {
    if (!r) return;
    if (r.copyright) document.querySelectorAll('footer .copy').forEach(p => { p.textContent = r.copyright; });
    if (r.assinatura) document.querySelectorAll('footer .desktop-signature span').forEach(s => { s.textContent = r.assinatura; });
}
async function carregarDadosSite(id) {
    try { const d = await buscarDocRapido('config', id); return d.exists() ? d.data() : null; } catch (e) { return null; }
}

// Textos do cardápio editáveis no painel (Layout > Cardápio).
window.__textosCardapio = { tituloResumo: 'RESUMO DO PEDIDO', botaoFazerPedido: 'FAZER PEDIDO', tituloInfo: 'INFORMAÇÕES DO PEDIDO', botaoConfirmar: 'CONFIRMAR PEDIDO', saudacaoWhatsapp: 'Olá, Favu!\nGostaria de encomendar os itens abaixo:',
    tituloCupom: '', phCupom: '', botaoAplicar: '', rotuloNome: '', phNome: '', rotuloTelefone: '', phTelefone: '', rotuloData: '', rotuloHorario: '', rotuloPagamento: '', rotuloObs: '', phObs: '', botaoEditar: '', botaoAdicionar: '',
    // 2026-12-02: barra do carrinho e títulos das colunas (computador / celular).
    chavePix: 'favucozinha@gmail.com', rotuloBarraCarrinho: 'Ver pedido', cabItem: 'ITEM', cabTamanho: 'Tamanho', cabTamanhoCel: 'TAM.', cabMinimo: 'Mínimo', cabMinimoCel: 'MÍN.', cabUnidade: 'Unidade', cabUnidadeCel: 'UNID.', cabQuantidade: 'Quantidade', cabQuantidadeCel: 'QTD' };
// Escreve os títulos das colunas com os textos do painel (tabelas já montadas e as próximas).
function atualizarCabecalhosTabela() {
    const T = window.__textosCardapio;
    const txt = (el, v) => { if (el && v != null) el.textContent = v; };
    document.querySelectorAll('.table-card th.col-item').forEach(el => txt(el, T.cabItem));
    document.querySelectorAll('.table-card th.col-sec').forEach(el => { const m = el.dataset.tipo === 'Mínimo'; txt(el.querySelector('.th-mobile'), m ? T.cabMinimoCel : T.cabTamanhoCel); txt(el.querySelector('.th-desktop'), m ? T.cabMinimo : T.cabTamanho); });
    document.querySelectorAll('.table-card th.col-unid').forEach(el => { txt(el.querySelector('.th-mobile'), T.cabUnidadeCel); txt(el.querySelector('.th-desktop'), T.cabUnidade); });
    document.querySelectorAll('.table-card th.col-qtd').forEach(el => { txt(el.querySelector('.th-mobile'), T.cabQuantidadeCel); txt(el.querySelector('.th-desktop'), T.cabQuantidade); });
    document.querySelectorAll('.cab-item-mobile').forEach(el => { const sp = el.children; const tipo = el.dataset.tipo || ''; txt(sp[0], tipo === 'Mínimo' ? T.cabMinimoCel : (tipo && tipo !== 'Nenhuma' ? T.cabTamanhoCel : '')); txt(sp[1], T.cabUnidadeCel); txt(sp[2], T.cabQuantidadeCel); });
}
async function aplicarSiteCardapio() {
    const tema = window.__temaAtual || {};
    const idCard = (window.__cardapioAtual && window.__cardapioAtual.id) || 'padrao';
    const doCardapio = tema.porCardapio && tema.porCardapio[idCard] && tema.porCardapio[idCard].conteudoCardapio;
    const cardapio = doCardapio || tema.conteudoCardapio || await carregarDadosSite('site_cardapio');
    const inicio = tema.conteudoInicio || await carregarDadosSite('site_inicio');
    aplicarConteudoCardapio(cardapio, inicio);
}
function aplicarConteudoCardapio(cardapio, inicio) {
    if (inicio) { aplicarQuemSomosSite(inicio.quemSomos); aplicarRodapeSite(inicio.rodape); }
    if (!cardapio) return;
    aplicarMenuLateralSite(cardapio);
    const t = cardapio.textos || {};
    Object.keys(window.__textosCardapio).forEach(k => { if (t[k] && String(t[k]).trim()) window.__textosCardapio[k] = String(t[k]); });
    const T = window.__textosCardapio;
    const texto = (sel, v) => { const el = document.querySelector(sel); if (el && v) el.textContent = v; };
    const dentro = (sel, v) => { const el = document.querySelector(sel); if (el && v) el.setAttribute('placeholder', v); };
    texto('#popup-resumo h2', T.tituloResumo); texto('#popup-pedido h2', T.tituloInfo); texto('#popup-pedido .btn-primary-large', T.botaoConfirmar);
    texto('#cupom-container strong', T.tituloCupom); dentro('#cupom-input', T.phCupom); texto('#apply-cupom-btn', T.botaoAplicar);
    texto('#popup-pedido label[for="nome"]', T.rotuloNome); dentro('#nome', T.phNome);
    texto('#popup-pedido label[for="telefone"]', T.rotuloTelefone); dentro('#telefone', T.phTelefone);
    texto('#popup-pedido label[for="data"]', T.rotuloData); texto('#popup-pedido label[for="pagamento"]', T.rotuloPagamento);
    texto('#popup-pedido label[for="horario"]', T.rotuloHorario); texto('#summary-label', T.rotuloBarraCarrinho);
    atualizarCabecalhosTabela();
    texto('#popup-pedido label[for="observacoes"]', T.rotuloObs); dentro('#observacoes', T.phObs);
    texto('#popup-pedido .btn-secondary[onclick*="editarPedido"]', T.botaoEditar); texto('#popup-pedido .btn-secondary[onclick*="fecharPopup"]', T.botaoAdicionar);
    if (cardapio.rodape) aplicarRodapeSite(cardapio.rodape);
}
// =====================================================================
// VÁRIOS CARDÁPIOS (2026-10-15): cardapio.html?menu=<endereço> abre um cardápio
// específico (ex.: Natal). Sem "menu" = cardápio padrão. A lista fica em config/cardapios.
// Cada categoria diz em quais cardápios aparece (sem a lista = só no padrão).
// =====================================================================
window.__cardapioAtual = { id: 'padrao', nome: 'Cardápio padrão' };
// Feita uma vez só (menu e comunicados esperam a mesma resposta).
function carregarCardapioAtual() {
    if (!window.__promessaCardapio) window.__promessaCardapio = descobrirCardapioAtual();
    return window.__promessaCardapio;
}
async function descobrirCardapioAtual() {
    const pedido = (new URLSearchParams(location.search).get('menu') || '').trim().toLowerCase();
    try {
        // Lista de cardápios guardada no aparelho: usada na hora e conferida em segundo plano.
        let guardada = null;
        try { guardada = JSON.parse(localStorage.getItem('favu_cardapios_cache') || 'null'); } catch (e) {}
        const doBanco = buscarDocRapido('config', 'cardapios').then(snap => {
            const l = snap.exists() && Array.isArray(snap.data().lista) ? snap.data().lista : [];
            try { localStorage.setItem('favu_cardapios_cache', JSON.stringify(l)); } catch (e) {}
            return l;
        });
        doBanco.catch(() => {});
        // 2026-12-09: espera a lista do banco por até 2,5 s (pausar um cardápio vale na hora);
        // se demorar, usa a guardada e, se a do banco vier diferente, recarrega a página uma vez.
        const espera = new Promise(r => setTimeout(() => r(null), Array.isArray(guardada) ? 2500 : 15000));
        let lista = await Promise.race([doBanco.catch(() => null), espera]);
        if (!Array.isArray(lista)) {
            lista = Array.isArray(guardada) ? guardada : [];
            doBanco.then(l => {
                if (JSON.stringify(l) !== JSON.stringify(guardada) && !sessionStorage.getItem('favu_recarregou_cardapios')) {
                    try { sessionStorage.setItem('favu_recarregou_cardapios', '1'); } catch (e) {}
                    location.reload();
                }
            }).catch(() => {});
        }
        window.__cardapiosExistentes = new Set(['padrao', ...lista.map(c => c && c.id).filter(Boolean)]);
        const achado = pedido && pedido !== 'padrao' ? lista.find(c => c && c.id === pedido && c.ativo !== false) : null;
        if (achado) window.__cardapioAtual = { id: achado.id, nome: achado.nome || achado.id };
        // 2026-12-08: o cardápio padrão também pode ser pausado no painel.
        window.__padraoPausado = !!lista.find(c => c && c.id === 'padrao' && c.ativo === false);
        // Cardápio pausado, oculto ou inexistente: avisa que está fora do ar e mostra os disponíveis.
        const foraDoAr = (pedido && pedido !== 'padrao') ? !achado : window.__padraoPausado;
        if (foraDoAr) {
            const disp = [
                ...(window.__padraoPausado ? [] : [{ id: 'padrao', nome: (lista.find(c => c && c.id === 'padrao') || {}).nome || 'Cardápio' }]),
                ...lista.filter(c => c && c.id && c.id !== 'padrao' && c.ativo !== false)
            ];
            window.__cardapioForaDoAr = true;
            mostrarCardapioForaDoAr(disp);
        }
    } catch (e) {}
    if (!pedido || pedido === 'padrao') return;
    // Os links internos continuam neste cardápio.
    if (window.__cardapioAtual.id !== 'padrao') {
        document.querySelectorAll('a[href]').forEach(a => {
            const h = a.getAttribute('href') || '';
            if (/^cardapio\.html(\?|$)/.test(h) && !/menu=/.test(h)) a.setAttribute('href', h + (h.includes('?') ? '&' : '?') + 'menu=' + encodeURIComponent(window.__cardapioAtual.id));
        });
    }
}
// 2026-10-15: cada categoria pertence a UM cardápio (sem o campo = padrão).
// Proteção: cardápio que não existe (ou vazio) = padrão, para a categoria nunca sumir.
// 2026-12-08: o cardápio inclui as categorias. Uma categoria pode estar em vários cardápios
// (campo "cardapios" com a lista). Sem o campo = cardápio padrão (como antes). Lista vazia = em nenhum.
function cardapiosDaCategoria(c) {
    if (!Array.isArray(c.cardapios)) return ['padrao'];
    if (!c.cardapios.length) return [];
    const existentes = window.__cardapiosExistentes;
    const validos = existentes ? c.cardapios.filter(id => existentes.has(id)) : c.cardapios;
    return validos.length ? validos : ['padrao'];
}
function cardapioDaCategoria(c) { return cardapiosDaCategoria(c)[0] || ''; }
function categoriaNoCardapioAtual(c) { if (window.__cardapioAtual.id === 'padrao' && window.__padraoPausado) return false; return cardapiosDaCategoria(c).includes(window.__cardapioAtual.id); }


// =====================================================================
// CARREGAMENTO RÁPIDO DO TEMA (2026-11-19)
// - O tema da visita anterior fica guardado no aparelho e é aplicado na hora;
//   o tema atualizado é buscado em segundo plano e reaplicado se mudou.
// - As cores entram primeiro; as imagens (documentos grandes) entram depois,
//   sem segurar o resto da página.
// =====================================================================
const CHAVE_CACHE_TEMA = 'favu_tema_cache';
function semImagensTema(t) {
    const o = { ...t };
    Object.keys(o).forEach(k => { if (typeof o[k] === 'string' && o[k].startsWith('cfgimg:')) o[k] = ''; });
    if (o.porCardapio) {
        const pc = {};
        Object.entries(o.porCardapio).forEach(([id, st]) => {
            const imgs = {};
            Object.entries((st && st.imgs) || {}).forEach(([k, v]) => { if (!String(v || '').startsWith('cfgimg:')) imgs[k] = v; });
            pc[id] = { ...st, imgs };
        });
        o.porCardapio = pc;
    }
    return o;
}
async function aplicarTemaComImagens(t, antesDasImagens) {
    if (!t) return;
    try { aplicarTemaSite(semImagensTema(t)); } catch (e) {}
    try {
        if (antesDasImagens) await antesDasImagens();
        aplicarTemaSite(await resolverImagensTema(t));
    } catch (e) {}
    // O tema completo já está na tela: sai o tema "adiantado" do início da página.
    document.getElementById('tema-cedo-css')?.remove();
    document.documentElement.classList.remove('tema-esperando');
}
async function obterTemaComCache(aoMudar) {
    const previa = new URLSearchParams(location.search).has('tema_previa');
    let cache = null;
    if (!previa) { try { cache = JSON.parse(localStorage.getItem(CHAVE_CACHE_TEMA) || 'null'); } catch (e) {} }
    const buscar = obterTemaParaAplicar().then(t => {
        if (!previa && t) { try { localStorage.setItem(CHAVE_CACHE_TEMA, JSON.stringify(t)); } catch (e) {} }
        return t;
    });
    if (!cache) return buscar;
    buscar.then(t => { if (t && aoMudar && JSON.stringify(t) !== JSON.stringify(cache)) aoMudar(t); }).catch(() => {});
    return cache;
}

// =====================================================================
// SEGUNDA VIA DE BUSCA (2026-11-19): o mesmo banco, pelo endereço web direto.
// Categorias, produtos e lista de cardápios são pedidos pelos dois caminhos ao
// mesmo tempo; vale o que chegar primeiro. Se um travar, o outro resolve.
// =====================================================================
const URL_REST_FS = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;
function valorRestFs(v) {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return v.booleanValue;
    if ('nullValue' in v) return null;
    if ('timestampValue' in v) return v.timestampValue;
    if ('mapValue' in v) return camposRestFs(v.mapValue.fields || {});
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(valorRestFs);
    return null;
}
function camposRestFs(f) { const o = {}; Object.entries(f || {}).forEach(([k, v]) => { o[k] = valorRestFs(v); }); return o; }
function snapRestFs(docs) {
    const lista = docs.map(d => { const dados = camposRestFs(d.fields); const id = String(d.name || '').split('/').pop(); return { id, exists: () => true, data: () => dados }; });
    return { docs: lista, empty: !lista.length, size: lista.length, forEach: fn => lista.forEach(fn) };
}
// 2026-11-20: os itens vêm sem as fotos (as fotos guardadas no banco somavam 16 MB).
const MASCARA_PRODUTOS = '&mask.fieldPaths=nome&mask.fieldPaths=categoria&mask.fieldPaths=categorias&mask.fieldPaths=categoriaAnterior&mask.fieldPaths=min&mask.fieldPaths=minimo&mask.fieldPaths=minimoExigido&mask.fieldPaths=descricaoItem&mask.fieldPaths=descricaoPopup&mask.fieldPaths=descricaoResumo&mask.fieldPaths=ativo&mask.fieldPaths=tamanho&mask.fieldPaths=preco&mask.fieldPaths=ordem&mask.fieldPaths=cardapio&mask.fieldPaths=cardapios&mask.fieldPaths=peso&mask.fieldPaths=unidade&mask.fieldPaths=visivel&mask.fieldPaths=oculto&mask.fieldPaths=destaque&mask.fieldPaths=temFoto';
async function colecaoRestFs(nome) {
    const docs = []; let token = '';
    const mascara = nome === 'produtos' ? MASCARA_PRODUTOS : '';
    const pre = preCarregado(nome);
    for (let n = 0; n < 20; n++) {
        let j;
        if (n === 0 && pre) j = await pre;
        else {
            const r = await fetch(`${URL_REST_FS}/${nome}?pageSize=300&key=${firebaseConfig.apiKey}${mascara}${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
            if (!r.ok) throw new Error('rest ' + r.status);
            j = await r.json();
        }
        docs.push(...(j.documents || []));
        if (!j.nextPageToken) break;
        token = j.nextPageToken;
    }
    return snapRestFs(docs);
}
async function docRestFs(colecao, id) {
    const pre = preCarregado(`${colecao}/${id}`);
    if (pre) {
        try {
            const j = await pre;
            if (!j || !j.fields) return { id, exists: () => false, data: () => undefined };
            const dados = camposRestFs(j.fields); return { id, exists: () => true, data: () => dados };
        } catch (e) { /* segue para o pedido normal abaixo */ }
    }
    const r = await fetch(`${URL_REST_FS}/${colecao}/${encodeURIComponent(id)}?key=${firebaseConfig.apiKey}`);
    if (r.status === 404) return { id, exists: () => false, data: () => undefined };
    if (!r.ok) throw new Error('rest ' + r.status);
    const j = await r.json(); const dados = camposRestFs(j.fields);
    return { id, exists: () => true, data: () => dados };
}
// ---------- Cardápio guardado no aparelho (2026-11-19) ----------

// =====================================================================
// 2026-12-02 (TESTE): FOTO DO ITEM NA LISTA DO CARDÁPIO
// Liga com ?fotos=1 no endereço (fica ligado neste aparelho) e desliga com ?fotos=0.
// Cada foto é buscada só quando o item aparece na tela, reduzida para miniatura
// e guardada no aparelho; nas próximas visitas aparece na hora.
// =====================================================================
const FOTOS_NA_LISTA = (() => {
    // Ligado para todos. Só desliga se alguém abrir com ?fotos=0 (para teste).
    try {
        const q = new URLSearchParams(location.search).get('fotos');
        if (q === '0') localStorage.setItem('favu_fotos_lista', '0');
        if (q === '1') localStorage.removeItem('favu_fotos_lista');
        return localStorage.getItem('favu_fotos_lista') !== '0' && window.__fotosNaLista !== false;
    } catch (e) { return new URLSearchParams(location.search).get('fotos') !== '0'; }
})();
if (FOTOS_NA_LISTA) document.documentElement.classList.add('fotos-na-lista');
try { Object.keys(localStorage).forEach(k => { if (k.startsWith('favu_mini_') || k.startsWith('favu_mini2_')) localStorage.removeItem(k); }); } catch (e) {}
function imagensDoProduto(p) { return [...new Set([...(Array.isArray(p && p.imagensUrls) ? p.imagensUrls : []), p && p.imagemUrl].filter(Boolean))]; }
function chaveMiniFoto(id) { const p = bancoDeProdutos[id] || {}; return 'favu_mini3_' + id + '_' + (Number(p.temFoto) || 0); }
function reduzirFoto(src, lado = 480) {
    // Reduz sem cortar: o lado maior fica com "lado" pixels e a proporção é mantida.
    return new Promise(resolve => {
        const img = new Image();
        img.onload = () => {
            try {
                const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, lado / Math.max(w, h));
                const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/jpeg', 0.72));
            } catch (e) { resolve(src); }
        };
        img.onerror = () => resolve('');
        img.src = src;
    });
}
function mostrarMiniFoto(el, src) {
    el.style.backgroundImage = `url("${src}")`; el.classList.add('pronta');
    const im = new Image(); im.onload = () => { if (im.naturalWidth && im.naturalHeight) el.style.setProperty('--ar', im.naturalWidth + ' / ' + im.naturalHeight); }; im.src = src;
}
async function obterMiniFoto(id) {
    const chave = chaveMiniFoto(id);
    try { const c = localStorage.getItem(chave); if (c) return c; } catch (e) {}
    const p = bancoDeProdutos[id] || {};
    let imgs = imagensDoProduto(p);
    if (!imgs.length) {
        let snap = null;
        const idDoc = p.idFirebase || id;
        try { snap = await docRestFs('produtos', idDoc); } catch (e) { try { snap = await getDoc(doc(db, 'produtos', idDoc)); } catch (e2) {} }
        const d = snap && snap.exists() ? snap.data() : {};
        p.imagensUrls = Array.isArray(d.imagensUrls) ? d.imagensUrls : []; p.imagemUrl = d.imagemUrl || '';
        imgs = imagensDoProduto(p);
    }
    if (!imgs.length) return '';
    const mini = await reduzirFoto(imgs[0]);
    if (mini && mini.startsWith('data:')) { try { localStorage.setItem(chave, mini); } catch (e) {} }
    return mini;
}
let filaMini = [], ativasMini = 0, observadorMini = null;
function proximaMini() {
    while (ativasMini < 3 && filaMini.length) {
        const el = filaMini.shift(); ativasMini++;
        obterMiniFoto(el.dataset.miniId).then(src => {
            if (src) mostrarMiniFoto(el, src); else el.classList.add('sem-foto');
        }).catch(() => el.classList.add('sem-foto')).finally(() => { ativasMini--; proximaMini(); });
    }
}
window.observarMiniFotos = function() {
    if (!FOTOS_NA_LISTA) return;
    const caixas = document.querySelectorAll('.mini-foto[data-mini-id]:not([data-vista])');
    if (!caixas.length) return;
    // Mostra na hora as que já estão guardadas no aparelho.
    caixas.forEach(el => { try { const c = localStorage.getItem(chaveMiniFoto(el.dataset.miniId)); if (c) { mostrarMiniFoto(el, c); el.dataset.vista = '1'; } } catch (e) {} });
    const resto = [...caixas].filter(el => !el.dataset.vista);
    if (!('IntersectionObserver' in window)) { resto.forEach(el => { el.dataset.vista = '1'; filaMini.push(el); }); proximaMini(); return; }
    if (!observadorMini) observadorMini = new IntersectionObserver(ents => ents.forEach(en => {
        if (en.isIntersecting) { observadorMini.unobserve(en.target); en.target.dataset.vista = '1'; filaMini.push(en.target); proximaMini(); }
    }), { rootMargin: '250px' });
    resto.forEach(el => observadorMini.observe(el));
};
const CHAVE_CACHE_MENU = 'favu_menu_cache_v2';
function serializarMenu([cat, prod]) {
    const lista = snap => (snap.docs || []).map(d => ({ id: d.id, d: d.data() }));
    return { cat: lista(cat), prod: lista(prod) };
}
function desserializarMenu(o) {
    const snap = arr => { const docs = (arr || []).map(x => ({ id: x.id, exists: () => true, data: () => JSON.parse(JSON.stringify(x.d)) })); return { docs, empty: !docs.length, size: docs.length, forEach: fn => docs.forEach(fn) }; };
    return [snap(o.cat), snap(o.prod)];
}
function lerCacheMenu() { try { const o = JSON.parse(localStorage.getItem(CHAVE_CACHE_MENU) || 'null'); return o && Array.isArray(o.cat) && o.cat.length ? o : null; } catch (e) { return null; } }
function salvarCacheMenu(o) { try { localStorage.setItem(CHAVE_CACHE_MENU, JSON.stringify(o)); } catch (e) {} }
// Pedidos já disparados pelo cardápio.html antes deste arquivo baixar (window.__preFS).
function preCarregado(nome) {
    const p = window.__preFS && window.__preFS[nome];
    if (p) delete window.__preFS[nome];
    return p || null;
}

// ---------- Gravação do pedido com segunda via (2026-11-19) ----------
// O pedido também é gravado pelo endereço web do banco (funciona mesmo se o
// Firebase travar no navegador do Instagram).
function valorParaRestFs(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(valorParaRestFs) } };
    if (typeof v === 'object') { const fields = {}; Object.entries(v).forEach(([k, x]) => { if (x !== undefined) fields[k] = valorParaRestFs(x); }); return { mapValue: { fields } }; }
    return { stringValue: String(v) };
}
async function gravarPedidoRestFs(id, dados) {
    const r = await fetch(`${URL_REST_FS}/pedidos?documentId=${encodeURIComponent(id)}&key=${firebaseConfig.apiKey}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: valorParaRestFs(dados).mapValue.fields })
    });
    if (r.status === 409) return; // já gravado pelo Firebase com o mesmo número
    if (!r.ok) throw new Error('rest ' + r.status);
}
// Grava pelos dois caminhos ao mesmo tempo; vale o primeiro que confirmar.
// Mesmo número de pedido nos dois, então não duplica.
async function gravarPedidoSeguro(id, dados) {
    const viaFirebase = setDoc(doc(db, "pedidos", id), dados);
    const viaWeb = gravarPedidoRestFs(id, dados);
    viaFirebase.catch(() => {}); viaWeb.catch(() => {});
    const limite = new Promise((_, falha) => setTimeout(() => falha(new Error('tempo')), 20000));
    await Promise.race([primeiroQueChegar([viaFirebase, viaWeb]), limite]);
}

// O primeiro que responder com sucesso vence.
function primeiroQueChegar(promessas) {
    return new Promise((ok, falha) => {
        let erros = 0;
        promessas.forEach(p => Promise.resolve(p).then(ok, e => { if (++erros === promessas.length) falha(e); }));
    });
}
function buscarColecaoRapido(nome, consultaSdk, filtro, opcoes) {
    const viaRest = colecaoRestFs(nome).then(snap => {
        if (!filtro) return snap;
        const lista = snap.docs.filter(d => filtro(d.data()));
        return { docs: lista, empty: !lista.length, size: lista.length, forEach: fn => lista.forEach(fn) };
    });
    if (!opcoes || !opcoes.sdkSoSeDemorar) return primeiroQueChegar([getDocs(consultaSdk), viaRest]);
    const viaSdk = new Promise((ok, falha) => {
        let iniciou = false;
        const iniciar = () => { if (iniciou) return; iniciou = true; getDocs(consultaSdk).then(ok, falha); };
        const espera = setTimeout(iniciar, opcoes.sdkSoSeDemorar);
        viaRest.then(() => clearTimeout(espera), () => { clearTimeout(espera); iniciar(); });
    });
    return primeiroQueChegar([viaSdk, viaRest]);
}
function buscarDocRapido(colecao, id) {
    return primeiroQueChegar([getDoc(doc(db, colecao, id)), docRestFs(colecao, id)]);
}

// Aviso de carregamento no lugar da tela em branco (2026-11-19).
function mostrarCarregandoCardapio(lento) {
    const m = document.getElementById('menu-principal');
    if (!m || m.querySelector('.categoria-group')) return;
    m.innerHTML = `<div class="cardapio-carregando"><div class="cardapio-spinner"></div><p>Carregando cardápio…</p>${lento ? '<small>Está demorando mais que o normal. Confira sua internet.</small><button type="button" onclick="location.reload()">Tentar de novo</button>' : ''}</div>`;
}
function mostrarErroCardapio() {
    const m = document.getElementById('menu-principal');
    if (!m || m.querySelector('.categoria-group')) return;
    m.innerHTML = '<div class="cardapio-carregando"><p>Não conseguimos carregar o cardápio agora.</p><small>Confira sua internet e tente de novo.</small><button type="button" onclick="location.reload()">Tentar de novo</button></div>';
}

document.addEventListener("DOMContentLoaded", async function () {
    
    // Tema Cores + Imagens — 2026-11-19: roda em paralelo, SEM segurar o cardápio.
    // Antes o cardápio só começava depois do tema e das imagens (até ~10 s em 4G).
    const idMenuUrl = (new URLSearchParams(location.search).get('menu') || 'padrao').trim().toLowerCase() || 'padrao';
    document.body.classList.add('pg-cardapio', `cardapio-${idMenuUrl}`);
    carregarCardapioAtual().then(() => {
        if (window.__cardapioAtual.id !== idMenuUrl) {
            document.body.classList.remove(`cardapio-${idMenuUrl}`);
            document.body.classList.add(`cardapio-${window.__cardapioAtual.id}`);
        }
    }).catch(() => {});
    (async () => {
        try {
            const usar = async t => {
                window.__temaAtual = t;
                carregarCardapioAtual().then(() => aplicarSiteCardapio()).catch(() => {});
                // As imagens do tema (documentos grandes) só começam depois que o cardápio aparece.
                await aplicarTemaComImagens(t, async () => { await carregarCardapioAtual(); await window.__menuPronto; });
            };
            const t = await obterTemaComCache(usar);
            if (t) await usar(t);
            else carregarCardapioAtual().then(() => aplicarSiteCardapio()).catch(() => {});
        } catch (e) {}
    })();

    // Agenda de Horários Globais e Exceções
    window.configGeralAgenda = {}; 
    window.regrasAgenda = {};
    
    async function carregarAgenda() {
        try {
            // 1. Puxa a Regra Geral (Dias da semana padrão: Dom a Sáb)
            const docGeral = await buscarDocRapido("config", "agenda_geral");
            if (docGeral.exists()) {
                window.configGeralAgenda = docGeral.data();
            }

            // 2. Puxa as Exceções (Dias específicos fechados ou com horário diferente)
            const docExcecoes = await buscarDocRapido("config", "agenda_excecoes");
            if (docExcecoes.exists()) {
                window.regrasAgenda = docExcecoes.data(); 
            }
        } catch(e) { console.error("Erro ao carregar agenda", e); }
    }
    window.__agendaPronta = carregarAgenda(); // em paralelo, não segura o cardápio
    let avisarMenuPronto; window.__menuPronto = new Promise(r => { avisarMenuPronto = r; setTimeout(r, 15000); });

    
    // === CLIENTE 2026-06-21: ampliar imagens de produtos e comunicados ===
    window.abrirZoomImagem = function(src) {
        if (!src) return;

        let modal = document.getElementById('popup-zoom-imagem');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'popup-zoom-imagem';
            modal.className = 'modal popup-zoom-imagem';
            modal.innerHTML = `
                <div class="zoom-imagem-backdrop" onclick="window.fecharZoomImagem()"></div>
                <div class="zoom-imagem-content">
                    <button type="button" class="zoom-imagem-close" onclick="window.fecharZoomImagem()">×</button>
                    <img id="zoom-imagem-display" src="" alt="Imagem ampliada">
                </div>
            `;
            document.body.appendChild(modal);
        }

        const img = document.getElementById('zoom-imagem-display');
        if (img) img.src = src;

        modal.style.display = 'flex';
        setTimeout(() => modal.classList.add('show'), 20);
        document.body.style.overflow = 'hidden';
    };

    window.fecharZoomImagem = function() {
        const modal = document.getElementById('popup-zoom-imagem');
        if (!modal) return;
        modal.classList.remove('show');
        setTimeout(() => {
            modal.style.display = 'none';
            const img = document.getElementById('zoom-imagem-display');
            if (img) img.src = '';
            document.body.style.overflow = 'auto';
        }, 200);
    };


    
    function getAvisoImagensCliente(aviso) {
        const imgs = [];
        if (Array.isArray(aviso?.imagensUrls)) aviso.imagensUrls.forEach(url => { if (url && !imgs.includes(url)) imgs.push(url); });
        if (aviso?.imagemUrl && !imgs.includes(aviso.imagemUrl)) imgs.push(aviso.imagemUrl);
        return imgs;
    }

    // NOVO (2026-10): carrossel do comunicado. Uma imagem por vez, centralizada,
    // passando sozinha em loop (como o da página inicial). Desliza com o dedo e
    // tem bolinhas embaixo da imagem. Sem setas por cima da imagem.
    function iniciarCarrosselAviso(root) {
        const carrossel = root.querySelector('.aviso-carousel');
        if (!carrossel) return;
        const track = carrossel.querySelector('.aviso-carousel-track');
        const total = Number(carrossel.dataset.total) || 1;
        if (!track || total < 2) return;
        const dots = Array.from(carrossel.querySelectorAll('.aviso-carousel-dots span'));
        // Clone da primeira no fim para o loop não "voltar correndo".
        const clone = track.firstElementChild.cloneNode(true);
        clone.setAttribute('aria-hidden', 'true');
        track.appendChild(clone);

        let atual = 0, pausadoAte = 0, arrastando = false, inicioX = 0, deltaX = 0;
        const aplicar = (animar) => {
            track.style.transition = animar ? 'transform .55s ease' : 'none';
            track.style.transform = `translateX(${-atual * 100}%)`;
            dots.forEach((d, idx) => d.classList.toggle('ativo', idx === (atual % total)));
        };
        const irPara = (i) => {
            if (i < 0) { atual = total; aplicar(false); void track.offsetWidth; i = total - 1; }
            atual = i;
            aplicar(true);
        };
        track.addEventListener('transitionend', () => {
            if (atual >= total) { atual = 0; aplicar(false); }
        });
        const pausar = () => { pausadoAte = Date.now() + 6000; };

        const xDe = (e) => (e.touches ? e.touches[0].clientX : e.clientX);
        const comecar = (e) => { arrastando = true; inicioX = xDe(e); deltaX = 0; pausar(); track.style.transition = 'none'; };
        const mover = (e) => {
            if (!arrastando) return;
            deltaX = xDe(e) - inicioX;
            const largura = carrossel.clientWidth || 1;
            track.style.transform = `translateX(calc(${-atual * 100}% + ${deltaX}px))`;
            if (Math.abs(deltaX) > 8 && e.cancelable) e.preventDefault();
            if (Math.abs(deltaX) > largura) deltaX = Math.sign(deltaX) * largura;
        };
        const terminar = () => {
            if (!arrastando) return;
            arrastando = false;
            const limite = Math.min(60, (carrossel.clientWidth || 300) * 0.15);
            if (deltaX <= -limite) irPara(atual + 1);
            else if (deltaX >= limite) irPara(atual - 1);
            else aplicar(true);
            if (Math.abs(deltaX) > 8) carrossel.dataset.arrastou = '1';
            setTimeout(() => { delete carrossel.dataset.arrastou; }, 50);
        };
        track.addEventListener('touchstart', comecar, { passive: true });
        track.addEventListener('touchmove', mover, { passive: false });
        track.addEventListener('touchend', terminar);
        track.addEventListener('mousedown', (e) => { e.preventDefault(); comecar(e); });
        window.addEventListener('mousemove', mover);
        window.addEventListener('mouseup', terminar);
        // Não abre o zoom quando o toque foi para deslizar.
        track.addEventListener('click', (e) => { if (carrossel.dataset.arrastou) { e.stopPropagation(); e.preventDefault(); } }, true);
        dots.forEach((d, idx) => d.addEventListener('click', () => { pausar(); irPara(idx); }));

        aplicar(false);
        clearInterval(window.__avisoCarrosselTimer);
        window.__avisoCarrosselTimer = setInterval(() => {
            if (!document.body.contains(track)) return clearInterval(window.__avisoCarrosselTimer);
            if (arrastando || Date.now() < pausadoAte) return;
            irPara(atual + 1);
        }, 3500);
    }

    function renderAvisoPopupContent(aviso) {
        const texto = window.formatText(aviso?.texto || '');
        const posicaoImagem = (aviso?.posicaoImagem || 'top').toLowerCase() === 'bottom' ? 'bottom' : 'top';
        const avisoImgs = getAvisoImagensCliente(aviso);
        // NOVO (2026-10): várias imagens viram um carrossel (uma por vez, passa sozinho
        // e o cliente pode deslizar para os lados), igual ao da página inicial.
        const variasImgs = avisoImgs.length > 1;
        const imagemHtml = avisoImgs.length
            ? `<div class="aviso-popup-image aviso-popup-image-${posicaoImagem} aviso-carousel" data-total="${avisoImgs.length}">
                <div class="aviso-carousel-viewport"><div class="aviso-carousel-track">${avisoImgs.map((url, idx) => `<div class="aviso-carousel-slide"><img src="${url}" alt="Imagem do comunicado ${idx + 1}" class="imagem-ampliavel" draggable="false" onclick="window.abrirZoomImagem(this.src)"></div>`).join('')}</div></div>
                ${variasImgs ? `<div class="aviso-carousel-dots">${avisoImgs.map((_, idx) => `<span class="${idx === 0 ? 'ativo' : ''}"></span>`).join('')}</div>` : ''}
            </div>`
            : '';

        return `
            <div class="aviso-popup-body aviso-popup-img-${posicaoImagem}">
                ${posicaoImagem === 'top' ? imagemHtml : ''}
                <div class="aviso-popup-text">${texto}</div>
                ${posicaoImagem === 'bottom' ? imagemHtml : ''}
            </div>
        `;
    }

    async function carregarAvisos() {
        try {
            await carregarCardapioAtual();
            // 2026-11-20: os comunicados têm fotos pesadas; esperam o cardápio aparecer.
            if (window.__menuPronto) await window.__menuPronto;
            const avisosSnap = await buscarColecaoRapido('avisos', collection(db, "avisos"), null, { sdkSoSeDemorar: 7000 });
            const agora = Date.now();
            const avisosAtivos = [];

            avisosSnap.forEach(docItem => {
                const a = docItem.data();
                const inicio = Number(a?.inicio) || 0;
                const fim = Number(a?.fim) || 0;
                const ativo = a?.ativo !== false;
                const dentroDoPeriodo = (!inicio || agora >= inicio) && (!fim || agora <= fim);

                // Comunicado só no cardápio dele (sem o campo = padrão).
                const doCardapio = (a?.cardapio || 'padrao') === window.__cardapioAtual.id;
                if (ativo && dentroDoPeriodo && doCardapio) {
                    avisosAtivos.push(a);
                }
            });

            if (!avisosAtivos.length) return;

            avisosAtivos.sort((a, b) => {
                const ordemA = Number.isFinite(Number(a?.ordem)) ? Number(a.ordem) : Number(a?.inicio) || 0;
                const ordemB = Number.isFinite(Number(b?.ordem)) ? Number(b.ordem) : Number(b?.inicio) || 0;
                return ordemA - ordemB;
            });

            const aviso = avisosAtivos[0];
            const popup = document.getElementById('popup-aviso');
            const tituloEl = document.getElementById('aviso-titulo');
            const textoEl = document.getElementById('aviso-texto');

            if (popup && tituloEl && textoEl) {
                const titulo = (aviso?.titulo || '').trim();
                tituloEl.textContent = titulo;
                tituloEl.style.display = titulo ? 'block' : 'none';
                textoEl.innerHTML = renderAvisoPopupContent(aviso);
                popup.style.display = 'flex';
                setTimeout(() => popup.classList.add('show'), 50);
                setTimeout(() => iniciarCarrosselAviso(textoEl), 120);
            }
        } catch (e) {
            console.error('Erro ao carregar avisos:', e);
        }
    }
    carregarAvisos();

    window.onclick = function(e) {
        if (e.target.classList.contains('modal') || e.target.classList.contains('popup')) {
            if (e.target.id === 'popup-pedido' || e.target.id === 'popup-resumo') return;
            e.target.classList.remove('show');
            setTimeout(() => {
                e.target.style.display = 'none';
                document.body.style.overflow = 'auto';
            }, 300);
        }
    }

    // Busca categorias e produtos no banco (dois caminhos ao mesmo tempo).
    async function buscarDadosMenu() {
        const [, cat, prod] = await Promise.all([
            carregarCardapioAtual(),
            buscarColecaoRapido('categorias', collection(db, "categorias")),
            buscarColecaoRapido('produtos', query(collection(db, "produtos"), where("ativo", "==", true)), d => d.ativo === true, { sdkSoSeDemorar: 7000 })
        ]);
        return [cat, prod];
    }
    // 2026-11-19: com o cardápio guardado no aparelho, ele aparece na hora e é
    // conferido com o banco em segundo plano; se mudou, atualiza mantendo as quantidades.
    async function iniciarCardapio() {
        const guardado = lerCacheMenu();
        if (!guardado) { await carregarMenu(); return; }
        await carregarMenu(desserializarMenu(guardado));
        try {
            const novo = serializarMenu(await buscarDadosMenu());
            if (JSON.stringify(novo) === JSON.stringify(guardado)) return;
            salvarCacheMenu(novo);
            const qtds = {};
            document.querySelectorAll('.quantidade-input').forEach(i => { const v = parseInt(i.value) || 0; if (v > 0) qtds[i.getAttribute('data-item-id')] = v; });
            await carregarMenu(desserializarMenu(novo));
            Object.entries(qtds).forEach(([id, v]) => {
                const i = document.querySelector(`.quantidade-input[data-item-id="${CSS.escape(id)}"]`);
                if (i) { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }
            });
        } catch (e) { console.warn('Atualização do cardápio:', e); }
    }

    async function carregarMenu(snapsProntos) {
        if (!snapsProntos) {
            mostrarCarregandoCardapio();
            clearTimeout(window.__timerLentidao);
            window.__timerLentidao = setTimeout(() => mostrarCarregandoCardapio(true), 9000);
        }
        try {
            let catSnapshot, prodSnapshotPronto;
            if (snapsProntos) { await carregarCardapioAtual(); [catSnapshot, prodSnapshotPronto] = snapsProntos; }
            else { [catSnapshot, prodSnapshotPronto] = await buscarDadosMenu(); salvarCacheMenu(serializarMenu([catSnapshot, prodSnapshotPronto])); }
            const categoriasAtivas = []; 
            
            catSnapshot.forEach(doc => {
                const c = doc.data();
                let estaVisivel = c.ativo !== false;
                
                if (estaVisivel && c.agendarVisibilidade) {
                    const agora = Date.now();
                    const inicio = c.inicio || null;
                    const fim = c.fim || null;

                    if (inicio && agora < inicio) estaVisivel = false;
                    if (fim && agora > fim) estaVisivel = false;
                }

                // 2026-10-15: só as categorias do cardápio aberto (ex.: cardapio.html?menu=natal).
                if (estaVisivel && !categoriaNoCardapioAtual(c)) estaVisivel = false;

                if (estaVisivel) { 
                    categoriasAtivas.push(c.nome);
                    configCategorias[c.nome] = { 
                        idGrupo: `grupo-${c.nome.toLowerCase().replace(/\s/g, '-')}`, 
                        idTabela: `tabela-${c.nome.toLowerCase().replace(/\s/g, '-')}`, 
                        minTotal: c.minTotal || 0, minIndividual: c.minIndividual || false,
                        tipoColuna: c.tipoColuna || 'Tamanho', mensagemObs: c.mensagemObs || '',
                        // Datas permitidas para retirada (AAAA-MM-DD). Em branco = agenda normal.
                        entregaInicioData: c.entregaInicioData || '',
                        entregaFimData: c.entregaFimData || '',
                        entregaMensagem: c.entregaMensagem || ''
                    };
                }
            });

            const querySnapshot = prodSnapshotPronto;
            const itensAgrupados = {};

            querySnapshot.forEach((doc) => {
              const dados = doc.data();
              // 2026-12-08: a categoria inclui os produtos. Um produto pode estar em várias
              // categorias (campo "categorias"); sem o campo, vale a "categoria" de antes.
              const listaCats = Array.isArray(dados.categorias) ? dados.categorias : [dados.categoria || 'Geral'];
              listaCats.filter(c => categoriasAtivas.includes(c)).forEach((nomeCategoria, posicao) => {
                const item = { idFirebase: doc.id, ...dados, categoria: nomeCategoria };

                // ID único do produto no cardápio (o mesmo produto em outra categoria ganha um ID próprio
                // na tela; o pedido guarda sempre o ID do produto).
                item.id = posicao === 0 ? doc.id : `${doc.id}--${posicao}`;
                bancoDeProdutos[item.id] = item; 

                if (!configCategorias[nomeCategoria]) {
                    configCategorias[nomeCategoria] = { 
                        idGrupo: `grupo-${nomeCategoria.toLowerCase().replace(/\s/g, '-')}`, 
                        idTabela: `tabela-${nomeCategoria.toLowerCase().replace(/\s/g, '-')}`, 
                        minTotal: 0, minIndividual: false, tipoColuna: 'Tamanho', mensagemObs: '' 
                    };
                }

                if (!itensAgrupados[nomeCategoria]) itensAgrupados[nomeCategoria] = [];
                itensAgrupados[nomeCategoria].push(item);
              });
            });

            clearTimeout(window.__timerLentidao);
            renderizarCardapio(itensAgrupados);
            if (typeof avisarMenuPronto === 'function') avisarMenuPronto();
            if (!Object.keys(itensAgrupados).length) {
                const main = document.getElementById('menu-principal');
                if (main) main.innerHTML = '<div class="cardapio-carregando"><p>No momento não há itens disponíveis neste cardápio.</p></div>';
            }
        } catch (error) {
            console.error(error);
            clearTimeout(window.__timerLentidao);
            mostrarErroCardapio();
        }
    }

    // ALTERADO (2026-10): o resumo do pedido é sempre "Nome | Tamanho", montado na hora
    // (sem a descrição), e não depende mais do campo descricaoResumo gravado no produto.
    function textoPuroCliente(valor) {
        const d = document.createElement('div');
        d.innerHTML = String(valor || '');
        return (d.textContent || '').replace(/\s+/g, ' ').trim();
    }
    function resumoProdutoCliente(item) {
        const nome = textoPuroCliente(item?.nome) || 'Item';
        const tam = String(item?.tamanho || '').trim();
        return tam ? `${nome} | ${tam}` : nome;
    }
    function escaparAtributoCliente(v) {
        return String(v || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    }

    function normalizarChaveProduto(value) {
        return String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }

    
    window.produtoPopupImagens = [];
    window.produtoPopupImagemAtual = 0;

    function getProdutoImagensCliente(item) {
        const imgs = [];
        if (Array.isArray(item?.imagensUrls)) item.imagensUrls.forEach(url => { if (url && !imgs.includes(url)) imgs.push(url); });
        if (item?.imagemUrl && !imgs.includes(item.imagemUrl)) imgs.push(item.imagemUrl);
        return imgs;
    }

    window.renderProdutoImagemPopup = function() {
        const imgs = window.produtoPopupImagens || [];
        const idx = window.produtoPopupImagemAtual || 0;
        const carousel = document.getElementById('item-imagem-carousel');
        const img = document.getElementById('item-imagem-display');
        const counter = document.getElementById('item-imagem-counter');
        const prev = document.querySelector('.item-carousel-prev');
        const next = document.querySelector('.item-carousel-next');

        if (!carousel || !img) return;

        if (!imgs.length) {
            carousel.style.display = 'none';
            img.src = '';
            return;
        }

        carousel.style.display = 'block';
        img.src = imgs[idx] || imgs[0];
        img.classList.add('imagem-ampliavel');
        img.onclick = () => window.abrirZoomImagem(img.src);
        img.classList.add('imagem-ampliavel');
        img.onclick = () => window.abrirZoomImagem(img.src);
        if (counter) { counter.textContent = imgs.length > 1 ? `${idx + 1}/${imgs.length}` : ''; counter.style.display = imgs.length > 1 ? 'block' : 'none'; }
        if (prev) prev.style.display = imgs.length > 1 ? 'flex' : 'none';
        if (next) next.style.display = imgs.length > 1 ? 'flex' : 'none';
    };

    window.mudarImagemProdutoPopup = function(delta) {
        const imgs = window.produtoPopupImagens || [];
        if (!imgs.length) return;
        window.produtoPopupImagemAtual = (window.produtoPopupImagemAtual + delta + imgs.length) % imgs.length;
        window.renderProdutoImagemPopup();
    };


    function getProdutoCompartilhadoKey(item) {
        const nome = normalizarChaveProduto(item?.nome || item?.descricaoResumo || '');
        const tamanho = normalizarChaveProduto(item?.tamanho || '');
        const preco = Number(item?.preco || 0).toFixed(2);
        return encodeURIComponent(`${nome}||${tamanho}||${preco}`);
    }

    function renderizarCardapio(itensAgrupados) {
        const navHorizontal = document.getElementById('categorias-horizontal');
        const mainContent = document.getElementById('menu-principal');
        if(!navHorizontal || !mainContent) return;
        navHorizontal.innerHTML = ''; mainContent.innerHTML = ''; 
        let primeiraCategoria = true;

        const sortedEntries = Object.entries(itensAgrupados).sort((a, b) => a[0].localeCompare(b[0]));

        function gerarEstruturaTabela(idTabela, nomeCat, tipoColuna) {
            let thSecundaria = '';
            if (tipoColuna && tipoColuna !== 'Nenhuma') {
                const T = window.__textosCardapio;
                const lblMobile = tipoColuna === 'Mínimo' ? T.cabMinimoCel : T.cabTamanhoCel;
                const lblDesktop = tipoColuna === 'Mínimo' ? T.cabMinimo : T.cabTamanho;
                thSecundaria = `<th class="col-sec" data-tipo="${tipoColuna}"><span class="th-mobile">${lblMobile}</span><span class="th-desktop">${lblDesktop}</span></th>`;
            }
            return `<div class="table-card" style="margin-bottom: 20px;">
                <table id="${idTabela}">
                    <caption>${nomeCat}</caption>
                    <thead><tr>
                        <th class="col-item">${window.__textosCardapio.cabItem}</th>
                        <th class="col-icon"></th>
                        ${thSecundaria}
                        <th class="col-unid"><span class="th-mobile">${window.__textosCardapio.cabUnidadeCel}</span><span class="th-desktop">${window.__textosCardapio.cabUnidade}</span></th>
                        <th class="col-qtd"><span class="th-mobile">${window.__textosCardapio.cabQuantidadeCel}</span><span class="th-desktop">${window.__textosCardapio.cabQuantidade}</span></th>
                    </tr></thead>
                    <tbody></tbody>
                </table>
            </div>`;
        }

        for (const [nomeCategoria, itens] of sortedEntries) {
            const config = configCategorias[nomeCategoria];
            navHorizontal.innerHTML += `<a href="#${config.idGrupo}" class="categoria-btn ${primeiraCategoria ? 'active-link' : ''}" data-target="${config.idGrupo}">${nomeCategoria}</a>`;

            // 2026-10-15: a mensagem de retirada não aparece mais na categoria; só no resumo e na data.
            const avisoRetiradaHTML = '';
            const infoBoxHTML = avisoRetiradaHTML + ((config.mensagemObs && config.mensagemObs.trim() !== '') ? `<div class="info-box"><div class="info-box-content">${window.formatText(config.mensagemObs)}</div></div>` : '');
            
            let htmlGrupo = `
                <div class="categoria-group ${primeiraCategoria ? 'active-group' : ''}" id="${config.idGrupo}">
                    <h2 class="categoria-title">${nomeCategoria}</h2>`;

            if (config.tipoColuna === 'Tamanho/Minimo') {
                const itensTam = itens.filter(i => i.tamanho && i.tamanho.trim() !== '');
                const itensMin = itens.filter(i => !i.tamanho || i.tamanho.trim() === '');
                
                if (itensTam.length > 0) {
                    htmlGrupo += gerarEstruturaTabela(config.idTabela + '-tam', nomeCategoria, 'Tamanho');
                }
                if (itensMin.length > 0) {
                    htmlGrupo += gerarEstruturaTabela(config.idTabela + '-min', nomeCategoria, 'Mínimo');
                }
            } else {
                htmlGrupo += gerarEstruturaTabela(config.idTabela, nomeCategoria, config.tipoColuna);
            }

            htmlGrupo += `${infoBoxHTML}<div id="erro-${nomeCategoria.toLowerCase().replace(/\s/g, '-')}" class="erro-categoria"></div></div>`;
            mainContent.innerHTML += htmlGrupo;
            primeiraCategoria = false;
        }

        for (const [nomeCategoria, itens] of sortedEntries) {
            const config = configCategorias[nomeCategoria];
            
            if (config.tipoColuna === 'Tamanho/Minimo') {
                const itensTam = itens.filter(i => i.tamanho && i.tamanho.trim() !== '');
                const itensMin = itens.filter(i => !i.tamanho || i.tamanho.trim() === '');
                
                if (itensTam.length > 0) criarTabelaGrupo(itensTam, config.idTabela + '-tam', nomeCategoria, { ...config, tipoColuna: 'Tamanho' });
                if (itensMin.length > 0) criarTabelaGrupo(itensMin, config.idTabela + '-min', nomeCategoria, { ...config, tipoColuna: 'Mínimo' });
            } else {
                criarTabelaGrupo(itens, config.idTabela, nomeCategoria, config);
            }
        }
        
        configurarEventosMenu(); configurarEventosDrag(); atualizarTotal(); 
    }

    function criarTabelaGrupo(grupo, idTabela, nomeGrupo, configCategoria) {
        const tabelaBase = document.getElementById(idTabela);
        if (!tabelaBase) return;
        const tbodyBase = tabelaBase.querySelector('tbody');

        const groupoOrdenado = [...grupo].sort((a, b) => {
            const nomeA = (a.nome || '').trim().toLocaleLowerCase('pt-BR');
            const nomeB = (b.nome || '').trim().toLocaleLowerCase('pt-BR');
            if (nomeA !== nomeB) return nomeA.localeCompare(nomeB, 'pt-BR');
            
            const descA = (a.descricaoItem || '').trim().toLocaleLowerCase('pt-BR');
            const descB = (b.descricaoItem || '').trim().toLocaleLowerCase('pt-BR');
            if (descA !== descB) return descA.localeCompare(descB, 'pt-BR');

            const tamanhoA = (a.tamanho || '').toLowerCase(); const tamanhoB = (b.tamanho || '').toLowerCase();
            const ordem = { 'p': 1, 'm': 2, 'g': 3 };
            return (ordem[tamanhoA.match(/^[pmg]/)?.[0] || ''] || 99) - (ordem[tamanhoB.match(/^[pmg]/)?.[0] || ''] || 99);
        });

        const agruparPorNome = (configCategoria.tipoColuna === 'Tamanho');
        const contagemNomes = {};
        
        if (agruparPorNome) { 
            groupoOrdenado.forEach(item => { 
                const chave = ((item.nome || 'Sem Nome').trim().toLowerCase() + '|||' + (item.descricaoItem || '').trim().toLowerCase());
                contagemNomes[chave] = (contagemNomes[chave] || 0) + 1; 
            }); 
        }

        let chaveAtual = null;
        for (let i = 0; i < groupoOrdenado.length; i++) {
            const item = groupoOrdenado[i]; const tr = document.createElement("tr"); tr.id = item.id; const itemId = item.id; const itemKey = getProdutoCompartilhadoKey(item); 
            const itemNameClean = (item.nome || 'Sem Nome').trim();
            const chaveAgrupamento = (itemNameClean.toLowerCase() + '|||' + (item.descricaoItem || '').trim().toLowerCase());

            const precoFormatado = Number(item.preco).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const isIndividualMinCheck = (configCategoria.minIndividual && item.min > 1);
            let erroHtml = isIndividualMinCheck ? `<div class="erro-item-unico">Mín ${item.min} Unid.</div>` : '';

            const inputHtml = `
                <div class="quantidade-input-group">
                    <button type="button" class="qtd-btn-table" onclick="window.alterarQuantidadeTabela('${itemKey}', -1, ${item.min || 1})">-</button>
                    <input type="number" value="0" min="0" data-min="${item.min || 1}" data-preco="${item.preco}" data-resumo="${escaparAtributoCliente(resumoProdutoCliente(item))}" data-grupo="${nomeGrupo}" data-item-id="${itemId}" data-produto-key="${itemKey}" class="quantidade-input">
                    <button type="button" class="qtd-btn-table" onclick="window.alterarQuantidadeTabela('${itemKey}', 1, ${item.min || 1})">+</button>
                </div>`;

            const imagensProdutoItem = getProdutoImagensCliente(item);
            const temFoto = imagensProdutoItem.length > 0 || Number(item.temFoto) > 0;
            // 2026-10-15: a descrição do produto é a descrição da imagem. Não aparece
            // embaixo do nome: abre na janela da foto, ou pelo ícone (i) quando não há foto.
            const textoDescricaoItem = String(item.descricaoItem || item.descricaoPopup || '').trim();
            const temDescPopup = textoDescricaoItem !== '';
            const isClickable = temFoto || temDescPopup;

            let iconeHint = '';
            if (temFoto) {
                iconeHint = `<i class="fas fa-camera foto-hint" title="Ver foto"></i>`;
            } else if (temDescPopup) {
                iconeHint = `<i class="fas fa-info-circle foto-hint" title="Mais informações"></i>`;
            }

            const cssClickable = isClickable ? 'item-nome-clickable tem-foto' : '';
            const inlineClickable = isClickable ? `data-item-id="${itemId}" style="cursor: pointer;"` : ``;

            const comMini = FOTOS_NA_LISTA && temFoto;
            if (comMini) iconeHint = '';
            const T_ = window.__textosCardapio;
            const rotuloSecMobile = configCategoria.tipoColuna === 'Mínimo' ? T_.cabMinimoCel : (configCategoria.tipoColuna && configCategoria.tipoColuna !== 'Nenhuma' ? T_.cabTamanhoCel : '');
            const cabecalhoMobile = `<div class="cab-item-mobile" data-tipo="${configCategoria.tipoColuna || ''}"><span>${rotuloSecMobile}</span><span>${T_.cabUnidadeCel}</span><span>${T_.cabQuantidadeCel}</span></div>`;
            // 2026-12-02: a descrição aparece no próprio item (depois da foto), no lugar do ícone (i).
            const descricaoListaHTML = temDescPopup ? `<div class="item-descricao-lista">${window.formatText(textoDescricaoItem)}</div>` : '';
            if (temDescPopup) iconeHint = '';
            const celulaNomeHTML = (comMini ? `
                <div class="item-com-mini"><div class="mini-foto" data-mini-id="${itemId}"></div><div class="item-textos"><div class="item-nome-texto" style="line-height: 1.2;">${window.formatText(itemNameClean)}</div>${descricaoListaHTML}</div></div>
            ` : `
                <div class="item-nome-texto" style="line-height: 1.2;">${window.formatText(itemNameClean)}</div>${descricaoListaHTML}
            `) + cabecalhoMobile;
            
            let tdSecundaria = '';
            if (configCategoria.tipoColuna && configCategoria.tipoColuna !== 'Nenhuma') {
                let exibicaoColuna2 = configCategoria.tipoColuna === 'Mínimo' ? (item.min || 1) : (item.tamanho || '-');
                if (typeof exibicaoColuna2 === 'string' && exibicaoColuna2.includes(' (')) {
                    exibicaoColuna2 = exibicaoColuna2.replace(' (', ' <span class="peso-mobile">(') + '</span>';
                }
                tdSecundaria = `<td class="col-sec"${configCategoria.tipoColuna === 'Mínimo' ? ' data-rotulo="Mín."' : ''}>${exibicaoColuna2}</td>`;
            }

            const celulasRestantesHTML = `${tdSecundaria}<td class="col-unid"><span class="moeda">R$</span> <span class="valor">${precoFormatado}</span></td><td class="col-qtd"><div class="quantidade-container">${inputHtml}${erroHtml}</div></td>`;

            if (agruparPorNome) {
                if (chaveAgrupamento !== chaveAtual) {
                    chaveAtual = chaveAgrupamento; const rows = contagemNomes[chaveAgrupamento];
                    tr.classList.add('grupo-inicio'); if (comMini) tr.classList.add('com-foto');
                    tr.innerHTML = `
                        <td rowspan="${rows}" class="item-group-cell col-item ${cssClickable}" ${inlineClickable}>
                            ${celulaNomeHTML}
                        </td>
                        <td rowspan="${rows}" class="item-group-cell col-icon ${cssClickable}" ${inlineClickable}>
                            ${iconeHint}
                        </td>
                        ${celulasRestantesHTML}
                    `;
                } else { 
                    tr.innerHTML = `<td style="display:none;"></td><td style="display:none;"></td>${celulasRestantesHTML}`; 
                }
                
                const nextChave = i < groupoOrdenado.length - 1 ? ((groupoOrdenado[i+1].nome || 'Sem Nome').trim().toLowerCase() + '|||' + (groupoOrdenado[i+1].descricaoItem || '').trim().toLowerCase()) : null;
                if (i === groupoOrdenado.length - 1 || nextChave !== chaveAtual) { tr.classList.add('group-separator'); }
            } else {
                tr.innerHTML = `
                    <td class="col-item ${cssClickable}" ${inlineClickable}>
                        ${celulaNomeHTML}
                    </td>
                    <td class="col-icon ${cssClickable}" ${inlineClickable}>
                        ${iconeHint}
                    </td>
                    ${celulasRestantesHTML}
                `; 
                tr.classList.add('group-separator', 'grupo-inicio'); if (comMini) tr.classList.add('com-foto');
            }
            tbodyBase.appendChild(tr);
        }
        setTimeout(() => window.observarMiniFotos && window.observarMiniFotos(), 0);

        tbodyBase.querySelectorAll('.quantidade-input').forEach(input => {
            input.addEventListener("input", function() {
                let q = parseInt(this.value);
                if (isNaN(q) || q < 0) q = 0;

                const produtoKey = this.getAttribute('data-produto-key') || this.getAttribute('data-item-id');
                sincronizarQuantidadeVisual(produtoKey, q, this);

                atualizarTotal();
                if (cupomAplicado.codigo) window.aplicarCupom();
            });
            input.addEventListener("blur", function() {
                const q = parseInt(this.value) || 0;
                const quantidadeFinal = (this.value === "" || q <= 0) ? 0 : q;
                const produtoKey = this.getAttribute('data-produto-key') || this.getAttribute('data-item-id');
                sincronizarQuantidadeVisual(produtoKey, quantidadeFinal, this);
                atualizarTotal();
            });
        });
    }

    window.abrirImagemPopupDb = function(itemId) {
        const itemInfo = bancoDeProdutos[itemId]; 
        if(!itemInfo) return;

        const imagensProdutoPopup = getProdutoImagensCliente(itemInfo);
        const fotoPendente = !imagensProdutoPopup.length && Number(itemInfo.temFoto) > 0;
        const temFoto = imagensProdutoPopup.length > 0 || fotoPendente;
        const textoDescricao = String(itemInfo.descricaoItem || itemInfo.descricaoPopup || '').trim();
        const temDescPopup = textoDescricao !== '';
        
        if(!temFoto && !temDescPopup) return;

        const modal = document.getElementById('popup-item-imagem');
        document.getElementById('item-nome-display').textContent = itemInfo.nome;
        document.getElementById('item-descricao-display').innerHTML = window.formatText(textoDescricao);
        
        window.produtoPopupImagens = imagensProdutoPopup;
        window.produtoPopupImagemAtual = 0;
        window.renderProdutoImagemPopup();
        if (fotoPendente) {
            // A foto vem do banco só agora, quando o cliente pede para ver.
            const carrossel = document.getElementById('item-imagem-carousel');
            if (carrossel) { carrossel.style.display = 'block'; carrossel.classList.add('foto-carregando'); }
            const idFoto = itemInfo.idFirebase || itemInfo.id || itemId;
            window.__fotoPedida = idFoto;
            docRestFs('produtos', idFoto).catch(() => getDoc(doc(db, 'produtos', idFoto))).then(snap => {
                const d = snap && snap.exists() ? snap.data() : {};
                itemInfo.imagensUrls = Array.isArray(d.imagensUrls) ? d.imagensUrls : [];
                itemInfo.imagemUrl = d.imagemUrl || '';
                if (window.__fotoPedida !== idFoto) return;
                if (carrossel) carrossel.classList.remove('foto-carregando');
                window.produtoPopupImagens = getProdutoImagensCliente(itemInfo);
                window.produtoPopupImagemAtual = 0;
                window.renderProdutoImagemPopup();
            }).catch(() => { if (carrossel) { carrossel.classList.remove('foto-carregando'); carrossel.style.display = 'none'; } });
        }
        
        modal.style.display = 'flex'; 
        modal.classList.add('show'); 
        document.body.style.overflow = 'hidden'; 
    }
    
    window.fecharImagemPopup = function() {
        const modal = document.getElementById('popup-item-imagem'); modal.classList.remove('show');
        setTimeout(() => { modal.style.display = 'none'; }, 300); 
        document.body.style.overflow = 'auto'; 
    }
    document.addEventListener('click', function(e) { const itemNome = e.target.closest('.item-nome-clickable'); if (itemNome) window.abrirImagemPopupDb(itemNome.getAttribute('data-item-id')); });

    const sideMenu = document.getElementById('side-menu'); const mobileMenuBtn = document.getElementById('mobile-menu-btn'); const closeMenuBtn = document.getElementById('close-menu-btn'); const aboutModal = document.getElementById('aboutModal');
    function toggleMenu(show) { if(sideMenu) show ? sideMenu.classList.add('active') : sideMenu.classList.remove('active'); }
    if (mobileMenuBtn) mobileMenuBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(true); });
    if (closeMenuBtn) closeMenuBtn.addEventListener('click', () => toggleMenu(false));
    
    window.openAboutModal = function() { if (aboutModal) { aboutModal.classList.add('show'); toggleMenu(false); } }
    window.closeAboutModal = function() { if (aboutModal) aboutModal.classList.remove('show'); }
    if (document.getElementById('menu-quem-somos')) document.getElementById('menu-quem-somos').addEventListener('click', (e) => { e.preventDefault(); window.openAboutModal(); });

    function configurarEventosDrag() {
        const categoriesNav = document.getElementById('categorias-horizontal'); if(!categoriesNav) return;
        // 2026-10-15: quando todas cabem, ficam centralizadas e sem corte; senão, rolam.
        const ajustarAbasCabem = () => {
            categoriesNav.classList.remove('abas-cabem');
            categoriesNav.classList.toggle('abas-cabem', categoriesNav.scrollWidth <= categoriesNav.clientWidth + 1);
        };
        ajustarAbasCabem();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(ajustarAbasCabem);
        if (!window.__abasResizeOk) { window.__abasResizeOk = true; window.addEventListener('resize', ajustarAbasCabem); }
        let isDown = false; let startX, scrollLeft;
        
        categoriesNav.addEventListener('mousedown', (e) => { isDown = true; startX = e.pageX - categoriesNav.offsetLeft; scrollLeft = categoriesNav.scrollLeft; });
        categoriesNav.addEventListener('mouseleave', () => isDown = false); categoriesNav.addEventListener('mouseup', () => isDown = false);
        categoriesNav.addEventListener('mousemove', (e) => { if (!isDown) return; e.preventDefault(); const x = e.pageX - categoriesNav.offsetLeft; const walk = (x - startX) * 2; categoriesNav.scrollLeft = scrollLeft - walk; });
    }
    function configurarEventosMenu() {
        const links = document.querySelectorAll('#categorias-horizontal a');
        links.forEach(link => {
            link.addEventListener('click', function(e) {
                e.preventDefault(); links.forEach(l => l.classList.remove('active-link'));
                document.querySelectorAll('.categoria-group').forEach(group => group.classList.remove('active-group'));
                this.classList.add('active-link'); const targetId = this.getAttribute('data-target');
                document.getElementById(targetId).classList.add('active-group');
                setTimeout(() => window.observarMiniFotos && window.observarMiniFotos(), 50);
                setTimeout(() => { const container = document.getElementById('categorias-horizontal'); const scrollAmount = this.offsetLeft - container.offsetLeft - 50; container.scrollTo({ left: Math.max(0, scrollAmount), behavior: 'smooth' }); }, 100);
            });
        });
    }

    window.fecharResumoPopup = function() { const p = document.getElementById("popup-resumo"); if(p) { p.classList.remove('show'); setTimeout(() => { p.style.display = "none"; document.body.style.overflow = 'auto'; }, 300); } }
    window.fecharPopup = function() { const p = document.getElementById("popup-pedido"); if(p) { p.classList.remove('show'); setTimeout(() => { p.style.display = "none"; document.body.style.overflow = 'auto'; }, 300); } }
    
    window.abrirResumoPopup = function() {
        if (window.totalPedidoAtivo > 0) { 
            const p = document.getElementById("popup-resumo");
            p.style.display = "flex"; 
            setTimeout(() => p.classList.add('show'), 10);
            document.body.style.overflow = 'hidden'; 
        } else { alert("Seu pedido está vazio!"); }
    }
    
    const btnCarrinho = document.getElementById("fixed-summary");
    if(btnCarrinho) { btnCarrinho.addEventListener('click', function(e) { e.preventDefault(); e.stopPropagation(); window.abrirResumoPopup(); }); }
    
    // =====================================================================
    // DATAS PERMITIDAS PARA RETIRADA POR CATEGORIA (2026-10)
    // Se o pedido tem itens de uma categoria com período de retirada (ex.: Natal,
    // 22/12 a 26/12), o calendário só aceita datas dentro desse período.
    // Com várias categorias restritas, vale o período em comum entre elas.
    // =====================================================================
    function formatarDataCurtaRetirada(iso) {
        const [a, m, d] = String(iso || '').split('-');
        return a && m && d ? `${d}/${m}` : '';
    }
    function formatarDataLongaRetirada(iso) {
        const [a, m, d] = String(iso || '').split('-');
        return a && m && d ? `${d}/${m}/${a}` : '';
    }

    function descreverPeriodoRetirada(ini, fim) {
        const i = formatarDataLongaRetirada(ini), f = formatarDataLongaRetirada(fim);
        if (i && f) return i === f ? `no dia ${i}` : `no período de ${i} - ${f}`;
        if (i) return `a partir de ${i}`;
        if (f) return `até ${f}`;
        return '';
    }

    // Mensagem exibida ao cliente. Se a categoria tiver uma mensagem própria (campo
    // "Mensagem exibida no site" no painel), usa ela. Senão, monta a mensagem padrão.
    function mensagemRetiradaCategoria(nomeCat, cfg) {
        if (!cfg || !(cfg.entregaInicioData || cfg.entregaFimData)) return '';
        if (cfg.entregaMensagem && String(cfg.entregaMensagem).trim()) return String(cfg.entregaMensagem).trim();
        return `Pedidos contendo os itens da categoria ${nomeCat} só são permitidos para retirada ${descreverPeriodoRetirada(cfg.entregaInicioData, cfg.entregaFimData)}.`;
    }

    function mensagemJanelaRetirada(janela) {
        if (!janela || !janela.restrita) return '';
        if (janela.categorias.length === 1) {
            const c = janela.categorias[0];
            return mensagemRetiradaCategoria(c.nome, c.cfg);
        }
        return `Pedidos contendo os itens das categorias ${janela.nomes} só são permitidos para retirada ${descreverPeriodoRetirada(janela.inicio, janela.fim)}.`;
    }

    function getHojeISOLocal() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function normalizarNomeCategoria(v) {
        return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    }
    function getConfigCategoria(nome) {
        if (configCategorias[nome]) return configCategorias[nome];
        const chave = normalizarNomeCategoria(nome);
        const achada = Object.keys(configCategorias).find(k => normalizarNomeCategoria(k) === chave);
        return achada ? configCategorias[achada] : null;
    }

    function calcularJanelaRetiradaCarrinho() {
        const categorias = new Map();
        const processados = new Set();
        document.querySelectorAll(".quantidade-input").forEach(input => {
            const chave = input.getAttribute("data-produto-key") || input.getAttribute("data-item-id");
            if (processados.has(chave)) return;
            processados.add(chave);
            if ((parseInt(input.value) || 0) <= 0) return;
            const produto = bancoDeProdutos[input.getAttribute("data-item-id")] || {};
            const nomes = [produto.categoria, input.getAttribute("data-grupo")].filter(Boolean);
            for (const nomeCat of nomes) {
                const cfg = getConfigCategoria(nomeCat);
                if (cfg && (cfg.entregaInicioData || cfg.entregaFimData)) {
                    categorias.set(nomeCat, { nome: nomeCat, ini: cfg.entregaInicioData || '', fim: cfg.entregaFimData || '', cfg });
                    break;
                }
            }
        });

        const lista = [...categorias.values()];
        let inicio = '', fim = '';
        lista.forEach(c => {
            if (c.ini && (!inicio || c.ini > inicio)) inicio = c.ini;
            if (c.fim && (!fim || c.fim < fim)) fim = c.fim;
        });
        const nomes = lista.map(c => c.nome).join(', ');
        return { restrita: lista.length > 0, inicio, fim, categorias: lista, nomes, conflito: !!(inicio && fim && inicio > fim) };
    }
    window.calcularJanelaRetiradaCarrinho = calcularJanelaRetiradaCarrinho;

    function validarDataNaJanelaRetirada(dataISO, janela) {
        if (!janela || !janela.restrita || !dataISO) return null;
        if ((janela.inicio && dataISO < janela.inicio) || (janela.fim && dataISO > janela.fim)) {
            return `⛔ ${mensagemJanelaRetirada(janela)}`;
        }
        return null;
    }

    function verificarJanelaAntesDoPedido(janela) {
        if (!janela.restrita) return true;
        if (janela.conflito) {
            const detalhes = janela.categorias.map(c => `• ${c.nome}: ${descreverPeriodoRetirada(c.ini, c.fim)}`).join('\n');
            alert(`Os itens do seu pedido têm períodos de retirada diferentes e não dá para retirar tudo na mesma data:\n\n${detalhes}\n\nPor favor, faça pedidos separados.`);
            return false;
        }
        if (janela.fim && janela.fim < getHojeISOLocal()) {
            alert(`O período de retirada dos itens de ${janela.nomes} já terminou. Remova esses itens para continuar.`);
            return false;
        }
        return true;
    }

    // Aviso dentro do resumo do pedido, assim que entra um item com período de retirada.
    function atualizarAvisoJanelaResumo() {
        const lista = document.getElementById("popup-resumo-itens");
        if (!lista) return;
        let aviso = document.getElementById("aviso-janela-resumo");
        if (!aviso) {
            aviso = document.createElement("div");
            aviso.id = "aviso-janela-resumo";
            aviso.className = "aviso-janela-retirada";
            lista.insertAdjacentElement('beforebegin', aviso);
        }
        // 2026-10-15: a mensagem aparece só abaixo do campo de data, não no resumo.
        aviso.innerHTML = '';
        aviso.style.display = 'none';
    }
    window.atualizarAvisoJanelaResumo = atualizarAvisoJanelaResumo;

    window.abrirPopup = function() { 
        const janelaRetirada = calcularJanelaRetiradaCarrinho();
        if (!verificarJanelaAntesDoPedido(janelaRetirada)) return;
        window.fecharResumoPopup(); 
        const p = document.getElementById("popup-pedido"); 
        if(p) { 
            p.style.display = "flex"; 
            setTimeout(() => p.classList.add('show'), 10); 
            document.body.style.overflow = 'hidden'; 

            const inputData = document.getElementById("data");
            const inputHorario = document.getElementById("horario");
            const containerHorario = document.getElementById("horario-entrega-container") || inputHorario.parentNode;

            // Bloqueia dias do passado nativamente no calendário e, se houver itens
            // com período de retirada, limita o calendário a esse período.
            const hoje = getHojeISOLocal();
            const minData = janelaRetirada.inicio && janelaRetirada.inicio > hoje ? janelaRetirada.inicio : hoje;
            inputData.setAttribute('min', minData);
            if (janelaRetirada.fim) inputData.setAttribute('max', janelaRetirada.fim);
            else inputData.removeAttribute('max');

            let avisoJanela = document.getElementById("aviso-janela-retirada");
            if (!avisoJanela) {
                avisoJanela = document.createElement("div");
                avisoJanela.id = "aviso-janela-retirada";
                avisoJanela.className = "aviso-janela-retirada";
                inputData.insertAdjacentElement('afterend', avisoJanela);
            }
            if (janelaRetirada.restrita) {
                // 2026-10-15: só o texto, logo abaixo do campo de data (sem ícone).
                avisoJanela.innerHTML = window.formatText(mensagemJanelaRetirada(janelaRetirada));
                avisoJanela.style.display = 'block';
            } else {
                avisoJanela.style.display = 'none';
            }

            // Limpa os campos sempre que abrir o popup novo
            inputData.value = '';
            inputHorario.value = '';
            inputHorario.style.display = 'block';
            inputHorario.disabled = true;
            containerHorario.style.display = 'none';

            const avisoFechadoInicial = document.getElementById("aviso-data-fechada");
            if (avisoFechadoInicial) avisoFechadoInicial.style.display = 'none';
            
            let selectHorario = document.getElementById("horario-select");
            if (selectHorario) {
                selectHorario.value = '';
                selectHorario.style.display = 'none';
                selectHorario.disabled = true;
            }

            inputData.onchange = function() {
                const dataEscolhida = this.value; 

                let selectHorario = document.getElementById("horario-select");
                if (!selectHorario) {
                    selectHorario = document.createElement("select");
                    selectHorario.id = "horario-select";
                    selectHorario.className = inputHorario.className; 
                    selectHorario.style.padding = "12px";
                    selectHorario.style.borderRadius = "8px";
                    selectHorario.style.border = "1px solid rgba(224, 159, 65, 0.3)";
                    selectHorario.style.width = "100%";
                    selectHorario.style.fontFamily = "var(--font-numbers)";
                    selectHorario.style.display = "none";
                    containerHorario.appendChild(selectHorario);
                }

                inputHorario.value = '';
                inputHorario.disabled = true;
                selectHorario.value = '';
                selectHorario.disabled = true;
                selectHorario.style.display = 'none';

                const avisoFechado = document.getElementById("aviso-data-fechada");

                if (!dataEscolhida) {
                    containerHorario.style.display = 'none';
                    if (avisoFechado) avisoFechado.style.display = 'none';
                    return;
                }

                const partesData = dataEscolhida.split('-');
                const diaDaSemana = new Date(partesData[0], partesData[1] - 1, partesData[2]).getDay();

                const regraExcecao = window.regraExcecaoAplicavel(dataEscolhida);
                const regraGeralDoDia = window.configGeralAgenda ? window.configGeralAgenda[diaDaSemana] : null;

                const resetarDataInvalida = (mensagem) => {
                    this.value = '';
                    inputHorario.value = '';
                    inputHorario.disabled = true;
                    inputHorario.style.display = 'block';
                    selectHorario.value = '';
                    selectHorario.disabled = true;
                    selectHorario.style.display = 'none';
    
                    // Oculta a caixa inteira do Horário (incluindo o título "Horário de Entrega")
                    containerHorario.style.display = 'none'; 
    
                    // Mostra o alerta visual na tela
                    if(avisoFechado) {
                        avisoFechado.innerHTML = `<i class="fa-solid fa-ban"></i> ${mensagem}`;
                        avisoFechado.style.display = 'block';
                    }
                };

                // Esconde a caixa de aviso e REEXIBE a caixa de horário somente após a data ser escolhida e validada
                if(avisoFechado) avisoFechado.style.display = 'none';
                containerHorario.style.display = 'block';

                // 0. DATA FORA DO PERÍODO DE RETIRADA DOS ITENS (ex.: cardápio de Natal)
                const msgJanelaRetirada = validarDataNaJanelaRetirada(dataEscolhida, calcularJanelaRetiradaCarrinho());
                if (msgJanelaRetirada) {
                    // 2026-10-15: a mensagem do período já está logo abaixo da data. Não repete:
                    // só limpa a data e destaca a mensagem por um instante.
                    resetarDataInvalida('');
                    if (avisoFechado) avisoFechado.style.display = 'none';
                    const avisoPeriodo = document.getElementById('aviso-janela-retirada');
                    if (avisoPeriodo) {
                        avisoPeriodo.classList.remove('alerta');
                        void avisoPeriodo.offsetWidth;
                        avisoPeriodo.classList.add('alerta');
                    }
                    return;
                }

                // 1. DATA FECHADA MANUALMENTE (Puxa a mensagem customizada que você digitou)
                if (regraExcecao && regraExcecao.indisponivel) {
                    const msg = regraExcecao.mensagem && regraExcecao.mensagem.trim() !== '' 
                                ? regraExcecao.mensagem 
                                : "⛔ FECHADO (Data Indisponível)";
                    return resetarDataInvalida(msg);
                }

                // 2. DIA DA SEMANA FECHADO NA REGRA GERAL
                if (!regraGeralDoDia || regraGeralDoDia.ativo === false) {
                    if (!regraExcecao || !regraExcecao.horarios || regraExcecao.horarios.trim() === '') {
                        return resetarDataInvalida("⛔ Não operamos neste dia da semana.");
                    }
                }

                // 3. GERA OS HORÁRIOS USANDO O NOVO MOTOR (Aceita intervalos "8h às 20h" ou separações normais)
                let arrayHorariosFinal = [];
                if (regraExcecao && regraExcecao.horarios && regraExcecao.horarios.trim() !== '') {
                    arrayHorariosFinal = window.gerarHorarios(regraExcecao.horarios);
                } else if (regraGeralDoDia && regraGeralDoDia.horarios && regraGeralDoDia.horarios.trim() !== '') {
                    arrayHorariosFinal = window.gerarHorarios(regraGeralDoDia.horarios);
                }

                const tinhaHorariosConfigurados = arrayHorariosFinal.length > 0;
                arrayHorariosFinal = window.filtrarHorariosDisponiveisPorAgora(dataEscolhida, arrayHorariosFinal);

                if (tinhaHorariosConfigurados && arrayHorariosFinal.length === 0) {
                    return resetarDataInvalida("⛔ Não há mais horários disponíveis para esta data.");
                }

                if (arrayHorariosFinal.length > 0) {
                    inputHorario.style.display = 'none'; inputHorario.disabled = true; 
                    selectHorario.style.display = 'block'; selectHorario.disabled = false; 
                    selectHorario.innerHTML = '<option value="" disabled selected>Escolha o horário...</option>';
                    arrayHorariosFinal.forEach(hora => {
                        let textoExibicao = hora.includes(':') ? hora.replace(':', 'h') : hora;
                        selectHorario.innerHTML += `<option value="${hora}">${textoExibicao}</option>`;
                    });
                } else {
                    selectHorario.style.display = 'none'; selectHorario.disabled = true; 
                    inputHorario.style.display = 'block'; inputHorario.disabled = false; 
                }
            };
        } 
    };
    
    window.editarPedido = function() { window.fecharPopup(); setTimeout(() => window.abrirResumoPopup(), 300); }

    window.toggleCreditoCliente = function() {
        // Mantido apenas por compatibilidade com versões antigas. Não há mais campo separado de tipo de crédito.
    };

    function getTaxaPagamentoCliente(forma, modalidade) {
        if (forma === 'Débito') return { percentual: 1.99, label: 'Taxa Débito' };
        if (forma === 'Crédito' || forma === 'Crédito Link') return { percentual: 4.98, label: 'Taxa Crédito' };
        if (forma === 'Crédito Retirada') return { percentual: 3.09, label: 'Taxa Crédito' };
        return { percentual: 0, label: '' };
    }

    function formatarPagamentoCliente(forma, modalidade) {
        return forma || '';
    }



    function getCupomMaxUsosCliente(dadosCupom) {
        return Number(dadosCupom?.quantidadeDisponivel ?? dadosCupom?.maxUsos ?? 0) || 0;
    }

    function getCupomUsosAtuaisCliente(dadosCupom) {
        return Number(dadosCupom?.usosAtuais ?? dadosCupom?.usos ?? 0) || 0;
    }

    function getStatusOperacionalCupomCliente(dadosCupom) {
        const status = String(dadosCupom?.statusCupom || '').trim().toLowerCase();
        if (status === 'inativo' || status === 'pausado' || dadosCupom?.ativo === false) return 'inativo';
        return 'ativo';
    }

    function isCupomEsgotadoCliente(dadosCupom) {
        const max = getCupomMaxUsosCliente(dadosCupom);
        const usos = getCupomUsosAtuaisCliente(dadosCupom);
        return max > 0 && usos >= max;
    }

    async function registrarUsoCupomCliente(codigo) {
        const cupomCodigo = String(codigo || '').trim().toUpperCase();
        if (!cupomCodigo) return;

        try {
            const refCupom = doc(db, "cupons", cupomCodigo);
            const snapCupom = await getDoc(refCupom);
            if (!snapCupom.exists()) return;

            const dados = snapCupom.data();
            await updateDoc(refCupom, {
                usosAtuais: getCupomUsosAtuaisCliente(dados) + 1,
                updatedAt: Date.now()
            });
        } catch (err) {
            console.warn("Não foi possível registrar uso do cupom:", err);
        }
    }

    let cupomAplicado = { codigo: null, desconto: 0, mensagem: '' };
    
    window.aplicarCupom = async function() {
        const cupomInput = document.getElementById("cupom-input").value.trim().toUpperCase();
        const cupomMessage = document.getElementById("cupom-message");
        if (!cupomInput) { cupomAplicado = { codigo: null, desconto: 0, mensagem: '' }; cupomMessage.innerHTML = ''; atualizarTotal(); return; }

        try {
            const docRef = doc(db, "cupons", cupomInput);
            const docSnap = await getDoc(docRef);

            if (docSnap.exists()) {
                const dadosCupom = docSnap.data();
                
                const statusCupomCliente = getStatusOperacionalCupomCliente(dadosCupom);
                if (statusCupomCliente === 'inativo') {
                    cupomMessage.innerHTML = '<span class="cupom-error">Cupom inativo.</span>';
                    cupomAplicado = { codigo: null, desconto: 0, mensagem: '' };
                } else if (dadosCupom.dataValidade && new Date() > fimValidadeCupomCliente(dadosCupom.dataValidade)) {
                    cupomMessage.innerHTML = '<span class="cupom-error">Cupom expirado.</span>';
                    cupomAplicado = { codigo: null, desconto: 0, mensagem: '' };
                } else if (isCupomEsgotadoCliente(dadosCupom)) {
                    cupomMessage.innerHTML = '<span class="cupom-error">Cupom esgotado.</span>';
                    cupomAplicado = { codigo: null, desconto: 0, mensagem: '' };
                } else if (window.totalPedidoAtivo < (dadosCupom.valorMinimo || 0)) {
                    cupomMessage.innerHTML = `<span class="cupom-error">Mínimo de R$ ${dadosCupom.valorMinimo.toFixed(2)} para usar este cupom.</span>`;
                    cupomAplicado = { codigo: null, desconto: 0, mensagem: '' };
                } else {
                    let valorDesconto = 0;
                    if (dadosCupom.tipo === 'percentual') {
                        valorDesconto = window.totalPedidoAtivo * (dadosCupom.valor / 100);
                    } else if (dadosCupom.tipo === 'fixo') {
                        valorDesconto = dadosCupom.valor;
                    }

                    if (valorDesconto > window.totalPedidoAtivo) valorDesconto = window.totalPedidoAtivo;

                    cupomAplicado = {
                        codigo: cupomInput,
                        desconto: valorDesconto,
                        mensagem: `Desconto de R$ ${valorDesconto.toFixed(2).replace('.', ',')} aplicado!`
                    };
                    cupomMessage.innerHTML = `<span class="cupom-success">${cupomAplicado.mensagem}</span>`;
                }
            } else {
                cupomMessage.innerHTML = '<span class="cupom-error">Cupom inválido.</span>';
                cupomAplicado = { codigo: null, desconto: 0, mensagem: '' };
            }
        } catch (error) {
            cupomMessage.innerHTML = '<span class="cupom-error">Erro ao validar cupom.</span>';
            cupomAplicado = { codigo: null, desconto: 0, mensagem: '' };
        }
        
        atualizarTotal();
    }

    function gerarIdPedido() { return `PED-${new Date().toISOString().slice(0,10).replace(/-/g, "")}${new Date().toTimeString().slice(0,8).replace(/:/g, "")}`; }
    function validarEFormatarTelefone(telefone) {
        let n = String(telefone || '').replace(/\D/g, '');
        if (n.startsWith('00')) n = n.slice(2);
        if (/^55\d{10,11}$/.test(n)) return n;          // já veio com +55
        if (n.length >= 10) return '55' + n.replace(/^0/, '');
        return '5581' + n;
    }
    // Nome do cliente sempre com a primeira letra de cada nome maiúscula (ex.: "Guilherme Gomes").
    function nomeProprioCliente(s) {
        const minus = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du', 'del']);
        const t = String(s || '').trim().replace(/\s+/g, ' ');
        if (!t) return '';
        return t.toLocaleLowerCase('pt-BR').split(' ').map((w, i) => (i > 0 && minus.has(w)) ? w
            : w.replace(/(^|[-'’])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('pt-BR'))).join(' ');
    }

    function escaparSeletorCss(value) {
        const texto = String(value || '');
        if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(texto);
        return texto.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    }

    function getInputsQuantidadeProduto(produtoKey) {
        const key = escaparSeletorCss(produtoKey);
        return Array.from(document.querySelectorAll(`.quantidade-input[data-produto-key="${key}"], .quantidade-input[data-item-id="${key}"]`));
    }

    function getInputQuantidadePrincipal(produtoKey) {
        return getInputsQuantidadeProduto(produtoKey)[0] || null;
    }

    function atualizarErroQuantidadeInput(input, quantidade) {
        if (!input) return;

        const grupo = input.getAttribute('data-grupo') || "";
        const min = parseInt(input.getAttribute('data-min')) || 1;
        const erroElemento = input.closest('.quantidade-container')?.querySelector('.erro-item-unico');
        const configGrupo = configCategorias[grupo] || { minIndividual: false };

        if (configGrupo.minIndividual && quantidade > 0 && quantidade < min) {
            if (erroElemento) {
                erroElemento.textContent = `Mín ${min} Unid.`;
                erroElemento.style.display = 'block';
            }
        } else if (erroElemento) {
            erroElemento.style.display = 'none';
        }
    }

    function sincronizarQuantidadeVisual(produtoKey, quantidade, inputOrigem = null) {
        const q = Math.max(0, parseInt(quantidade) || 0);
        const inputs = getInputsQuantidadeProduto(produtoKey);

        inputs.forEach(input => {
            input.value = q.toString();
            atualizarErroQuantidadeInput(input, q);
        });

        if (inputOrigem) {
            const grupoOrigem = inputOrigem.getAttribute('data-grupo') || '';
            inputs.forEach(input => {
                if (grupoOrigem) input.dataset.grupoOrigemResumo = grupoOrigem;
            });
        }
    }

    window.excluirItem = function(itemId) {
        const input = getInputQuantidadePrincipal(itemId);
        if (input) {
            sincronizarQuantidadeVisual(itemId, 0, input);
            atualizarTotal();
        }
        if (cupomAplicado.codigo) window.aplicarCupom();
    }

    window.alterarQuantidadeResumo = function(itemId, delta) {
        const key = escaparSeletorCss(itemId);
        const input = document.querySelector(`#popup-resumo-itens input[data-produto-key="${key}"], #popup-resumo-itens input[data-item-id="${key}"]`);
        if (!input) return;
        input.value = Math.max(0, (parseInt(input.value) || 0) + delta);
        window.atualizarQuantidadeDireta(input);
    }

    window.atualizarQuantidadeDireta = function(inputElement) {
        const itemId = inputElement.getAttribute('data-produto-key') || inputElement.getAttribute('data-item-id');
        const inputNoMain = getInputQuantidadePrincipal(itemId);
        if (inputNoMain) { 
            let q = parseInt(String(inputElement.value).replace(/[^0-9]/g, ''));
            if (isNaN(q) || q < 0) q = 0;
            sincronizarQuantidadeVisual(itemId, q, inputNoMain);
            atualizarTotal(); 
            if (cupomAplicado.codigo) window.aplicarCupom(); 
        }
    }

    window.alterarQuantidadeTabela = function(itemId, delta, minimo) {
        const input = getInputQuantidadePrincipal(itemId); if (!input) return;
        let novaQtd = parseInt(input.value) || 0; 

        const min = minimo || parseInt(input.getAttribute('data-min')) || 1;
        if (delta > 0 && novaQtd === 0) novaQtd = min; else novaQtd += delta;
        if (novaQtd < 0) novaQtd = 0;

        sincronizarQuantidadeVisual(itemId, novaQtd, input);
        atualizarTotal();
    };

    function atualizarTotal() {
        let totalBruto = 0; let totalItens = 0;
        const resumoItensPopup = document.getElementById("popup-resumo-itens"); const resumoTotalPopup = document.getElementById("popup-resumo-total");
        const fixedSummary = document.getElementById("fixed-summary"); const btnContainer = document.getElementById("fazer-pedido-button-container");
        if (!resumoItensPopup) return; resumoItensPopup.innerHTML = ''; 
        document.querySelectorAll('.quantidade-input').forEach(i => { const tr = i.closest('tr'); if (tr) tr.classList.toggle('tem-qtd', (parseInt(i.value) || 0) > 0); });
        const gruposResumo = {}; const totaisPorGrupo = {};
        
        let temErroMinimo = false;

        const produtosResumoProcessados = new Set();

        document.querySelectorAll(".quantidade-input").forEach(input => {
            const produtoKey = input.getAttribute("data-produto-key") || input.getAttribute("data-item-id");
            if (produtosResumoProcessados.has(produtoKey)) return;
            produtosResumoProcessados.add(produtoKey);

            const q = parseInt(input.value) || 0;
            let g = input.dataset.grupoOrigemResumo || input.getAttribute("data-grupo") || ""; 

            if (!totaisPorGrupo[g]) totaisPorGrupo[g] = 0; 
            totaisPorGrupo[g] += q;

            if(q > 0) {
                const p = parseFloat(input.getAttribute("data-preco")) || 0;
                const minIndividualItem = parseInt(input.getAttribute("data-min")) || 1;
                const configGrupo = configCategorias[g] || { minIndividual: false };

                totalBruto += (q * p); totalItens += q;
                if (!gruposResumo[g]) gruposResumo[g] = [];
                
                let erroItemResumo = false;
                if (configGrupo.minIndividual && q < minIndividualItem) {
                    temErroMinimo = true;
                    erroItemResumo = true;
                }

                gruposResumo[g].push({ 
                    input, 
                    quantidade: q, 
                    preco: p, 
                    descricaoResumo: input.getAttribute("data-resumo"), 
                    itemId: produtoKey,
                    minimoExigido: minIndividualItem,
                    comErro: erroItemResumo
                });
            }
        });

        let totalLiquido = totalBruto - cupomAplicado.desconto; if(totalLiquido < 0) totalLiquido = 0;
        window.totalPedidoAtivo = totalBruto; 

        for (const grupo in gruposResumo) {
            const config = configCategorias[grupo]; const erroCategoria = document.getElementById('erro-' + grupo.toLowerCase().replace(/\s/g, '-'));
            let categoriaComErroTotal = false;

            if(config && config.minTotal > 0 && totaisPorGrupo[grupo] > 0 && totaisPorGrupo[grupo] < config.minTotal) { 
                temErroMinimo = true; 
                categoriaComErroTotal = true;
                if(erroCategoria) { 
                    erroCategoria.textContent = `Mínimo de ${config.minTotal} unidades nesta categoria.`; 
                    if (config.mensagemObs && config.mensagemObs.trim() !== '') {
                        erroCategoria.style.display = 'none';
                    } else {
                        erroCategoria.style.display = 'block'; 
                    }
                } 
            } else { 
                if(erroCategoria) erroCategoria.style.display = 'none'; 
            }
            
            resumoItensPopup.innerHTML += `<div class="resumo-grupo-titulo">${grupo}:</div>`;
            gruposResumo[grupo].forEach(item => {
                let avisoMinimoHTML = item.comErro ? `<div class="erro-item-unico" style="display:block; text-align:center; margin-top:4px; text-transform: uppercase;">Mín ${item.minimoExigido} Unid.</div>` : '';

                resumoItensPopup.innerHTML += `
                    <div class="resumo-item-line" style="display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px dashed rgba(29, 40, 20, 0.2);">
                        <div class="resumo-item-name" style="flex: 1; text-align: left; padding-right: 10px;">
                            ${window.formatText(item.descricaoResumo)} <small style="display: block; color: var(--text-light); margin-top: 2px;">R$ ${(item.quantidade * item.preco).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</small>
                        </div>
                        <div style="display: flex; flex-direction: column; align-items: center; gap: 4px;">
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <div class="resumo-item-input-group" style="display: flex; align-items: center; gap: 5px;">
                                    <button type="button" class="resumo-qtd-btn" onclick="window.alterarQuantidadeResumo('${item.itemId}', -1)">-</button>
                                    <input type="number" value="${item.quantidade}" min="0" data-item-id="${item.itemId}" data-produto-key="${item.itemId}" oninput="window.atualizarQuantidadeDireta(this)" style="width: 38px; height: 30px; text-align: center; border: 1px solid rgba(29, 40, 20, 0.2); border-radius: 6px;">
                                    <button type="button" class="resumo-qtd-btn" onclick="window.alterarQuantidadeResumo('${item.itemId}', 1)">+</button>
                                </div>
                                <button class="btn-excluir" onclick="window.excluirItem('${item.itemId}')" style="background: none; border: none; color: #E60000; cursor: pointer;"><i class="fas fa-trash"></i></button>
                            </div>
                            ${avisoMinimoHTML}
                        </div>
                    </div>`;
            });

            if (categoriaComErroTotal) {
                resumoItensPopup.innerHTML += `
                    <div style="display: flex; justify-content: flex-end; margin-top: 5px; margin-bottom: 10px;">
                        <div class="erro-item-unico" style="width: 140px; text-align: center; display: block; text-transform: uppercase;">
                            Mín ${config.minTotal} Unid.
                        </div>
                    </div>`;
            }
        }

        const produtosMinimoProcessados = new Set();

        document.querySelectorAll(".quantidade-input").forEach(input => {
            const produtoKey = input.getAttribute("data-produto-key") || input.getAttribute("data-item-id");
            if (produtosMinimoProcessados.has(produtoKey)) return;
            produtosMinimoProcessados.add(produtoKey);

            const q = parseInt(input.value) || 0;
            let grp = input.dataset.grupoOrigemResumo || input.getAttribute("data-grupo") || "";

            const config = configCategorias[grp];
            if (q > 0 && config && config.minTotal > 0 && totaisPorGrupo[grp] < config.minTotal) {
                temErroMinimo = true;
                const erroCategoria = document.getElementById('erro-' + grp.toLowerCase().replace(/\s/g, '-'));
                if(erroCategoria) { 
                    erroCategoria.textContent = `Mínimo de ${config.minTotal} unidades nesta categoria.`; 
                    if (config.mensagemObs && config.mensagemObs.trim() !== '') {
                        erroCategoria.style.display = 'none';
                    } else {
                        erroCategoria.style.display = 'block'; 
                    }
                }
            }
        });

        try { atualizarAvisoJanelaResumo(); } catch (e) {}

        if (totalBruto === 0) {
            resumoTotalPopup.style.display = 'none'; btnContainer.innerHTML = ''; fixedSummary.style.display = 'none'; window.fecharResumoPopup();
        } else {
            resumoTotalPopup.style.display = ''; fixedSummary.style.display = 'flex';
            document.getElementById("summary-total").textContent = `R$ ${totalLiquido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
            document.getElementById("summary-item-count").textContent = `${totalItens} ${totalItens === 1 ? 'item' : 'itens'}`;
            const selo = document.getElementById("summary-badge");
            if (selo && selo.textContent !== String(totalItens)) { selo.textContent = totalItens; fixedSummary.classList.remove('pulsar'); void fixedSummary.offsetWidth; fixedSummary.classList.add('pulsar'); }
            
            resumoTotalPopup.innerHTML = `TOTAL: R$ ${totalLiquido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
            
            if(temErroMinimo) { btnContainer.innerHTML = '<p style="color:red; text-align:center; font-size:1.1rem; font-family: \'Basic Choice\', cursive;">Ajuste as quantidades mínimas.</p>'; } else { btnContainer.innerHTML = `<button type="button" onclick="window.abrirPopup()" class="btn-fazer-pedido">${escSite(window.__textosCardapio.botaoFazerPedido)}</button>`; }
        }
    }

    window.confirmarPedido = async function() {
        // Prévia do tema (painel): nada é gravado nem enviado.
        if (new URLSearchParams(location.search).has('tema_previa')) { alert('Esta é uma prévia do tema: pedidos estão desativados aqui.'); return; }
        const btn = document.querySelector('.btn-primary-large');
        const txtOriginal = btn.textContent;
        btn.textContent = "Processando...";
        btn.disabled = true;

        const form = document.getElementById("form-pedido");
        if (form && !form.checkValidity()) {
            form.reportValidity(); 
            btn.textContent = txtOriginal; 
            btn.disabled = false;
            return;
        }

        const idPedido = gerarIdPedido(); 
        const linhaCardapio = window.__cardapioAtual && window.__cardapioAtual.id !== 'padrao' ? `*Cardápio: ${window.__cardapioAtual.nome}*\n` : '';
        // 2026-12-02: o WhatsApp lia o número do pedido (14 dígitos seguidos, como um CNPJ) e o
        // telefone (55 + DDD + número) como "chave Pix" e mostrava o botão "Copiar chave Pix"
        // com o número errado. Na mensagem eles vão separados; o ID gravado não muda.
        const idPedidoMsg = String(idPedido).replace(/^(PED-)?(\d{8})(\d{6})$/, (m, pre, a, b) => `${pre || ''}${a}-${b}`);
        let txt = `${String(window.__textosCardapio.saudacaoWhatsapp).replace(/\\n/g, '\n')}\n\n*Pedido: ${idPedidoMsg}*\n${linhaCardapio}\n- *Resumo:*\n\n`;
        const moedaWA = (v) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        let total = 0; 
        const gResumo = {}; 
        let temItens = false; 
        let itensParaPlanilha = ""; 
        // CORREÇÃO HISTÓRICO (2026-10): lista com os itens "congelados" no momento do pedido
        // (id do produto, nome, categoria, quantidade e preço). Assim, se o produto for
        // renomeado ou mudar de preço depois, o pedido continua exatamente como foi feito.
        const itensCongelados = [];
        let blocoSeguroTravado = false;

        const produtosPedidoProcessados = new Set();

        document.querySelectorAll(".quantidade-input").forEach(i => {
            const produtoKey = i.getAttribute("data-produto-key") || i.getAttribute("data-item-id");
            if (produtosPedidoProcessados.has(produtoKey)) return;
            produtosPedidoProcessados.add(produtoKey);

            const q = parseInt(i.value) || 0;
            if (q > 0) { 
                let grp = i.dataset.grupoOrigemResumo || i.getAttribute("data-grupo") || ""; 

                const minIndividualItem = parseInt(i.getAttribute("data-min")) || 1;
                const configGrupo = configCategorias[grp] || { minIndividual: false };

                if (configGrupo.minIndividual && q < minIndividualItem) {
                    blocoSeguroTravado = true;
                    return; 
                }

                temItens = true; 
                const p = parseFloat(i.getAttribute("data-preco"))||0; 
                const desc = i.getAttribute("data-resumo");
                
                total += (q * p); 
                if(!gResumo[grp]) gResumo[grp] = []; 
                gResumo[grp].push({ q, p, desc }); 

                const produtoIdItem = i.getAttribute("data-item-id") || '';
                const produtoBanco = bancoDeProdutos[produtoIdItem] || {};
                const precoUnit = Math.round(p * 100) / 100;
                itensCongelados.push({
                    produtoId: produtoBanco.idFirebase || produtoIdItem,
                    nome: String(desc || produtoBanco.nome || '').trim(),
                    categoria: produtoBanco.categoria || grp || 'Geral',
                    tamanho: produtoBanco.tamanho || '',
                    qtd: q,
                    precoUnitario: precoUnit,
                    total: Math.round(q * precoUnit * 100) / 100
                });
            }
        });
        
        if (!temItens || blocoSeguroTravado) { 
            alert("Pedido inválido ou com quantidades abaixo do mínimo permitido."); 
            btn.textContent = txtOriginal; btn.disabled = false; 
            return; 
        }

        // ALTERADO (2026-10): igual ao orçamento do painel, cada item mostra o valor
        // unitário e o total ("Item | P - 1 un. (R$ 100,00 cada) = R$ 100,00").
        for (const grp in gResumo) {
            txt += `*${grp}:*\n`;
            gResumo[grp].forEach(item => {
                txt += `${item.desc} - ${item.q} un. (R$ ${moedaWA(item.p)} cada) = R$ ${moedaWA(item.q * item.p)}\n`;
            });
            txt += `\n`;
        }
        
        const nm = nomeProprioCliente(document.getElementById("nome").value);
        const tel = document.getElementById("telefone").value;
        const dt = document.getElementById("data").value;
        const hrInput = document.getElementById("horario");
        const selectHorario = document.getElementById("horario-select");
        const hr = (selectHorario && !selectHorario.disabled && selectHorario.style.display !== 'none') ? selectHorario.value : hrInput.value;
        const pag = document.getElementById("pagamento").value;
        const modalidadeCredito = '';
        const formaPagamentoFirestore = pag === 'Crédito' ? 'Crédito Link' : pag;
        const obs = document.getElementById("observacoes").value;

        if (!nm || !tel || !dt || !hr || !pag) { 
            alert("Preencha todos os campos obrigatórios!"); 
            btn.textContent = txtOriginal; btn.disabled = false; 
            return; 
        }

        const janelaFinal = calcularJanelaRetiradaCarrinho();
        const msgJanelaFinal = janelaFinal.conflito ? 'Os itens do pedido têm períodos de retirada diferentes. Faça pedidos separados.' : validarDataNaJanelaRetirada(dt, janelaFinal);
        if (msgJanelaFinal) {
            alert(textoPuroCliente(String(msgJanelaFinal).replace('⛔ ', '').replace(/<br\s*\/?>|<\/(div|p)>/gi, '\n')));
            btn.textContent = txtOriginal; btn.disabled = false;
            return;
        }

        if (window.regraExcecaoAplicavel(dt)?.indisponivel) {
            alert("A data selecionada está indisponível para entregas. Por favor, escolha outro dia.");
            btn.textContent = txtOriginal; 
            btn.disabled = false; 
            return;
        }
        
        // CORREÇÃO HISTÓRICO: o resumo gravado agora leva categoria e preço de cada item,
        // no mesmo formato do painel ("- Categoria:" / "2 un. - Item (R$ 10,00) = R$ 20,00").
        // Antes ia só "2 un. - Item", e o painel adivinhava preço/categoria pelo cadastro ATUAL.
        const formatarMoedaResumo = (v) => (Number(v) || 0).toFixed(2).replace('.', ',');
        const gruposPlanilha = {};
        itensCongelados.forEach(it => {
            if (!gruposPlanilha[it.categoria]) gruposPlanilha[it.categoria] = [];
            gruposPlanilha[it.categoria].push(`${it.qtd} un. - ${it.nome} (R$ ${formatarMoedaResumo(it.precoUnitario)}) = R$ ${formatarMoedaResumo(it.total)}`);
        });
        Object.keys(gruposPlanilha).forEach(cat => {
            itensParaPlanilha += `- ${cat}:\n${gruposPlanilha[cat].join('\n')}\n\n`;
        });

        let totalLiquido = total - cupomAplicado.desconto;
        if(totalLiquido < 0) totalLiquido = 0;

        const dataFormatada = dt.split("-").reverse().join("/");
        const taxaPagamento = getTaxaPagamentoCliente(formaPagamentoFirestore, modalidadeCredito);
        const valorTaxaPagamento = totalLiquido * ((taxaPagamento.percentual || 0) / 100);
        const valorRecebidoPagamento = Math.max(0, totalLiquido - valorTaxaPagamento);

        txt += `Valor dos Itens: R$ ${moedaWA(total)}\n`;
        if(cupomAplicado.codigo) { txt += `Cupom: ${cupomAplicado.codigo}\n`; txt += `Desconto: -R$ ${moedaWA(cupomAplicado.desconto)}\n`; }
        txt += `*Total Final: R$ ${moedaWA(totalLiquido)}*\n\n`;
        const telMsg = (() => { let n = String(tel).replace(/\D/g, ''); if (n.length > 11 && n.startsWith('55')) n = n.slice(2); if (n.length === 11) return `(${n.slice(0,2)}) ${n.slice(2,7)}-${n.slice(7)}`; if (n.length === 10) return `(${n.slice(0,2)}) ${n.slice(2,6)}-${n.slice(6)}`; if (n.length === 9) return `${n.slice(0,5)}-${n.slice(5)}`; return tel; })();
        txt += `- *Informações:*\nNome: ${nm}\nNúmero: ${telMsg}\nData: ${dataFormatada}\nHorário: ${hr.substring(0,5)}\nPagamento: ${formatarPagamentoCliente(pag, modalidadeCredito)}\n`;
        if(obs) txt += `Observações: ${obs}\n`;

        const dadosPedido = {
            ID_do_Pedido: idPedido,
            origem: 'site', 
            Status_do_Pedido: 'Pedido Recebido',
            Nome_Cliente: nm,
            Numero: validarEFormatarTelefone(tel),
            Data_Entrega: dataFormatada,
            Horario_Entrega: hr.substring(0,5),
            Total_Final: totalLiquido.toLocaleString('pt-BR',{minimumFractionDigits:2}),
            Forma_de_Pagamento: formaPagamentoFirestore,
            Modalidade_Credito: modalidadeCredito,
            Taxa_Pagamento: taxaPagamento.label || '',
            Percentual_Taxa_Pagamento: taxaPagamento.percentual || 0,
            Valor_Taxa_Pagamento: valorTaxaPagamento > 0 ? valorTaxaPagamento.toLocaleString('pt-BR',{minimumFractionDigits:2}) : '',
            Valor_Recebido: valorTaxaPagamento > 0 ? valorRecebidoPagamento.toLocaleString('pt-BR',{minimumFractionDigits:2}) : '',
            Status_Pagamento: 'Pagamento pendente', 
            Cupom: cupomAplicado.codigo ? `Cupom: ${cupomAplicado.codigo}\nDesconto: -R$${cupomAplicado.desconto.toFixed(2).replace('.', ',')}` : "",
            Observacoes: obs || "",
            Resumo_dos_Itens: itensParaPlanilha.trim(),
            Cardapio: window.__cardapioAtual?.nome || 'Cardápio padrão',
            CardapioId: window.__cardapioAtual?.id || 'padrao',
            Itens: itensCongelados,
            Subtotal_Itens: total.toLocaleString('pt-BR',{minimumFractionDigits:2}),
            createdAt: Date.now()
        };
        
        try {
            await gravarPedidoSeguro(idPedido, dadosPedido);
            // O registro do cupom nunca segura o envio do pedido.
            if (cupomAplicado.codigo) await Promise.race([registrarUsoCupomCliente(cupomAplicado.codigo).catch(() => {}), new Promise(r => setTimeout(r, 5000))]);
        } catch (error) {
            console.error("Erro ao salvar pedido no Firestore:", error);
            alert("Erro de conexão ao salvar pedido.");
            btn.textContent = txtOriginal; 
            btn.disabled = false;
            return;
        }

        window.location.href = `https://wa.me/558195256641?text=${encodeURIComponent(txt)}`;
        
        document.querySelectorAll(".quantidade-input").forEach(i => i.value = "0"); 
        atualizarTotal(); 
        window.fecharPopup(); 
        window.fecharResumoPopup(); 
        window.scrollTo(0,0);

        btn.textContent = txtOriginal; 
        btn.disabled = false;
    }
    
    // Inicia o cardápio!
    iniciarCardapio();
});

// 2026-12-09: tela "Cardápio fora do ar" (no visual do site), com os cardápios disponíveis agora.
function mostrarCardapioForaDoAr(disp) {
    const esc = v => String(v ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const pagina = location.pathname.split('/').pop() || 'pedido.html';
    const montar = () => {
        if (document.getElementById('favu-fora-do-ar')) return;
        const el = document.createElement('div');
        el.id = 'favu-fora-do-ar';
        el.innerHTML = `<div class="fda-card">
            <img src="images/favu.png" alt="FAVU" class="fda-logo" onerror="this.style.display='none'">
            <h1>Cardápio fora do ar</h1>
            <p>Este cardápio não está disponível no momento.${disp.length ? ' Veja o que está disponível agora:' : ''}</p>
            <div class="fda-lista">${disp.map(c => `<a class="fda-bt" href="${esc(c.id === 'padrao' ? pagina : `${pagina}?menu=${encodeURIComponent(c.id)}`)}">${esc(c.nome || 'Cardápio')}</a>`).join('')}</div>
            <a class="fda-inicio" href="./">Voltar ao início</a>
        </div>`;
        const st = document.createElement('style');
        st.textContent = `#favu-fora-do-ar{position:fixed;inset:0;z-index:99999;background:var(--bg-color,#F4E6CB);display:flex;align-items:center;justify-content:center;padding:24px;overflow:auto;font-family:inherit}
        #favu-fora-do-ar .fda-card{background:var(--card-bg,#FFF5EB);border-radius:var(--border-radius,16px);box-shadow:var(--shadow,0 4px 15px rgba(29,40,20,.08));padding:32px 26px;max-width:460px;width:100%;text-align:center;color:var(--text-dark,#1D2814)}
        #favu-fora-do-ar .fda-logo{width:120px;margin:0 auto 14px;display:block}
        #favu-fora-do-ar h1{font-family:'Cocogoose','Basic Choice',sans-serif;color:var(--accent-orange,#E09F41);font-size:26px;margin:0 0 10px;text-transform:uppercase;letter-spacing:.02em}
        #favu-fora-do-ar p{margin:0 0 20px;font-size:16px;line-height:1.45;color:var(--text-light,#46493A)}
        #favu-fora-do-ar .fda-lista{display:flex;flex-direction:column;gap:10px}
        #favu-fora-do-ar .fda-bt{display:block;padding:14px 18px;border-radius:999px;background:var(--accent-orange,#E09F41);color:#fff;font-weight:700;text-decoration:none;font-size:16px}
        #favu-fora-do-ar .fda-inicio{display:inline-block;margin-top:18px;color:var(--text-dark,#1D2814);font-weight:600;font-size:14.5px}
        body.fda-aberto{overflow:hidden}`;
        document.head.appendChild(st);
        document.body.appendChild(el);
        document.body.classList.add('fda-aberto');
    };
    if (document.body) montar(); else document.addEventListener('DOMContentLoaded', montar);
}


// Lista do campo de seleção (forma de pagamento) no visual do site — igual ao painel.
// =====================================================================
// CAMPOS DE SELEÇÃO NO PADRÃO DO PAINEL (2026-12-09)
// A lista que abre ao tocar num <select> passa a ser desenhada pelo painel
// (no computador, logo abaixo do campo; no celular, uma janela que sobe de baixo),
// em vez da lista do sistema do aparelho. O <select> continua sendo o mesmo:
// valor, eventos "change" e tudo o que já funcionava seguem iguais.
// =====================================================================
(function() {
    const st = document.createElement('style');
    st.textContent = `.rd-dd{position:fixed;z-index:100000;background:var(--card-bg,#FFF5EB);border:1px solid rgba(29,40,20,.12);border-radius:16px;box-shadow:0 14px 34px rgba(29,40,20,.18);padding:6px;font-family:var(--font-numbers, Arial, Helvetica, sans-serif);color:var(--text-dark,#1D2814);display:flex;flex-direction:column}
    .rd-dd-lista{overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:2px;max-height:320px}
    .rd-dd-op{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-radius:12px;font-size:15px;cursor:pointer;user-select:none}
    .rd-dd-op:hover,.rd-dd-op.foco{background:rgba(224,159,65,.12)}
    .rd-dd-op.sel{background:rgba(224,159,65,.2);font-weight:700}
    .rd-dd-ok{color:var(--accent-orange,#E09F41);font-weight:800}
    .rd-dd-op.off{opacity:.4;cursor:default}
    .rd-dd.folha{left:0!important;right:0;bottom:0;top:auto!important;width:auto!important;border-radius:22px 22px 0 0;max-height:78vh;padding:6px 12px calc(16px + env(safe-area-inset-bottom))}
    .rd-dd.folha .rd-dd-lista{max-height:none}
    .rd-dd-cab{display:flex;align-items:center;justify-content:space-between;padding:12px 6px;border-bottom:1px solid rgba(29,40,20,.1);margin-bottom:6px}
    .rd-dd-cab b{font-size:17px}
    .rd-dd-x{width:38px;height:38px;border-radius:12px;border:1px solid rgba(29,40,20,.15);background:#fff;font-size:20px;color:inherit;cursor:pointer}
    .rd-dd-fundo{position:fixed;inset:0;z-index:99999;background:rgba(29,40,20,.35)}
    .rd-dd-busca{padding:4px 4px 8px}.rd-dd-busca input{width:100%;height:42px;border:1px solid rgba(29,40,20,.15);border-radius:12px;padding:0 12px;font:inherit}`;
    document.head.appendChild(st);
    const pular = s => !s || s.multiple || s.size > 1 || s.disabled || s.dataset.nativo !== undefined ;
    const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    let dd = null, fundo = null, atual = null, foco = -1;
    function rotulo(s) {
        const id = s.id && document.querySelector(`label[for="${CSS.escape(s.id)}"]`);
        if (id) return id.textContent.trim();
        const box = s.closest('.rd-fi, .form-group, .rd-nt-c, .site-campo, div');
        const l = box && box.querySelector('label');
        return (l && l.textContent.trim().replace(/\s+/g, ' ')) || s.getAttribute('aria-label') || 'Escolha uma opção';
    }
    function fechar(devolverFoco) {
        if (!dd) return;
        dd.remove(); fundo?.remove(); dd = fundo = null;
        document.body.classList.remove('rd-dd-aberto');
        const s = atual; atual = null; foco = -1;
        if (devolverFoco && s) try { s.focus({ preventScroll: true }); } catch (e) {}
        window.removeEventListener('resize', aoMudar); document.removeEventListener('scroll', aoRolar, true);
    }
    const aoMudar = () => fechar(false);
    const aoRolar = e => { if (dd && !dd.contains(e.target)) fechar(false); };
    function escolher(i) {
        const s = atual; if (!s) return;
        const o = s.options[i]; if (!o || o.disabled) return;
        const mudou = s.selectedIndex !== i;
        s.selectedIndex = i;
        fechar(true);
        if (mudou) { s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    function itensVisiveis() { return dd ? [...dd.querySelectorAll('.rd-dd-op:not(.off):not([hidden])')] : []; }
    function marcar(n) {
        const its = itensVisiveis(); if (!its.length) return;
        foco = Math.max(0, Math.min(its.length - 1, n));
        its.forEach((el, k) => el.classList.toggle('foco', k === foco));
        its[foco].scrollIntoView({ block: 'nearest' });
    }
    function abrir(s) {
        if (atual === s) return fechar(true);
        fechar(false);
        atual = s;
        const celular = window.innerWidth <= 640;
        const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        let html = '', grupo = null;
        [...s.options].forEach((o, i) => {
            const g = o.parentElement.tagName === 'OPTGROUP' ? o.parentElement : null;
            if (g !== grupo) { grupo = g; if (g) html += `<div class="rd-dd-grp">${esc(g.label)}</div>`; }
            if (o.hidden) return;
            const sel = i === s.selectedIndex;
            html += `<div class="rd-dd-op ${sel ? 'sel' : ''} ${o.disabled ? 'off' : ''}" role="option" aria-selected="${sel}" data-i="${i}"><span>${esc(o.textContent.trim() || '—')}</span>${sel ? '<span class="rd-dd-ok">✓</span>' : ''}</div>`;
        });
        const muitos = false;
        dd = document.createElement('div');
        dd.className = `rd-dd ${celular ? 'folha' : ''}`;
        dd.setAttribute('role', 'listbox');
        dd.innerHTML = `${celular ? `<div class="rd-dd-cab"><b>${esc(rotulo(s))}</b><button type="button" class="rd-dd-x" aria-label="Fechar">&times;</button></div>` : ''}
            ${muitos ? '<div class="rd-dd-busca"><input type="search" placeholder="Buscar..." autocomplete="off"></div>' : ''}
            <div class="rd-dd-lista">${html}</div>`;
        if (celular) { fundo = document.createElement('div'); fundo.className = 'rd-dd-fundo'; fundo.onclick = () => fechar(true); document.body.appendChild(fundo); }
        document.body.appendChild(dd);
        document.body.classList.add('rd-dd-aberto');
        if (!celular) {
            const r = s.getBoundingClientRect();
            const larg = Math.min(Math.max(r.width, 200), Math.max(260, r.width), window.innerWidth - 16);
            const baixo = window.innerHeight - r.bottom - 12, cima = r.top - 12;
            const maxH = Math.min(340, Math.max(baixo, cima));
            dd.style.width = `${larg}px`;
            dd.style.left = `${Math.min(Math.max(8, r.left), window.innerWidth - larg - 8)}px`;
            dd.querySelector('.rd-dd-lista').style.maxHeight = `${maxH - (muitos ? 52 : 0)}px`;
            if (baixo >= Math.min(220, dd.offsetHeight) || baixo >= cima) dd.style.top = `${r.bottom + 6}px`;
            else dd.style.top = `${Math.max(8, r.top - 6 - dd.offsetHeight)}px`;
        }
        dd.addEventListener('mousedown', e => { if (!e.target.closest('input')) e.preventDefault(); });
        dd.addEventListener('click', e => {
            if (e.target.closest('.rd-dd-x')) return fechar(true);
            const op = e.target.closest('.rd-dd-op'); if (op && !op.classList.contains('off')) escolher(Number(op.dataset.i));
        });
        const busca = dd.querySelector('.rd-dd-busca input');
        if (busca) {
            busca.addEventListener('input', () => { const q = norm(busca.value); dd.querySelectorAll('.rd-dd-op').forEach(el => { el.hidden = !!q && !norm(el.textContent).includes(q); }); marcar(0); });
            if (!celular) setTimeout(() => busca.focus({ preventScroll: true }), 0);
        }
        const selEl = dd.querySelector('.rd-dd-op.sel');
        if (selEl) { const lista = dd.querySelector('.rd-dd-lista'); lista.scrollTop = Math.max(0, selEl.offsetTop - lista.clientHeight / 2 + selEl.offsetHeight / 2); foco = itensVisiveis().indexOf(selEl); }
        window.addEventListener('resize', aoMudar); document.addEventListener('scroll', aoRolar, true);
    }
    // mouse (computador)
    document.addEventListener('mousedown', e => {
        const s = e.target.closest && e.target.closest('select');
        if (s && !pular(s) && e.button === 0) { e.preventDefault(); try { s.focus({ preventScroll: true }); } catch (er) {} abrir(s); return; }
        if (dd && !dd.contains(e.target)) fechar(false);
    }, true);
    // toque (celular/tablet): abre no "toque", não quando a pessoa está rolando a tela
    let toque = null;
    document.addEventListener('touchstart', e => {
        const s = e.target.closest && e.target.closest('select');
        toque = s && !pular(s) ? { s, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        if (dd && !dd.contains(e.target) && !s) fechar(false);
    }, { capture: true, passive: true });
    document.addEventListener('touchend', e => {
        if (!toque) return;
        const s = toque.s; toque = null;
        e.preventDefault();
        abrir(s);
    }, { capture: true, passive: false });
    document.addEventListener('touchmove', e => { if (toque) { const t = e.touches[0]; if (Math.hypot(t.clientX - toque.x, t.clientY - toque.y) > 10) toque = null; } }, { capture: true, passive: true });
    // teclado
    document.addEventListener('keydown', e => {
        if (dd) {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return fechar(true); }
            if (e.key === 'ArrowDown') { e.preventDefault(); return marcar(foco + 1); }
            if (e.key === 'ArrowUp') { e.preventDefault(); return marcar(foco - 1); }
            if (e.key === 'Enter') { e.preventDefault(); const el = itensVisiveis()[foco]; if (el) escolher(Number(el.dataset.i)); return; }
            if (e.key === 'Tab') return fechar(false);
            if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLInputElement)) {
                // digitar as primeiras letras pula para a opção
                const agora = Date.now(); window.__rdDdTxt = (agora - (window.__rdDdT || 0) < 800 ? (window.__rdDdTxt || '') : '') + norm(e.key); window.__rdDdT = agora;
                const its = itensVisiveis(); const k = its.findIndex(el => norm(el.textContent).trim().startsWith(window.__rdDdTxt));
                if (k >= 0) { e.preventDefault(); marcar(k); }
            }
            return;
        }
        const s = e.target; if (!(s instanceof HTMLSelectElement) || pular(s)) return;
        if (e.key === ' ' || e.key === 'Enter' || (e.altKey && e.key === 'ArrowDown') || e.key === 'F4') { e.preventDefault(); abrir(s); }
    }, true);
    window.fecharListaSelectSite = () => fechar(false);
})();

// Cupom vale até o fim do dia da validade, no horário local (antes, "2026-12-09"
// era lido como meia-noite UTC e o cupom vencia às 21h do dia anterior).
function fimValidadeCupomCliente(raw) {
    const m = typeof raw === 'string' && raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : (raw && raw.toDate ? raw.toDate() : new Date(raw));
    if (isNaN(d.getTime())) return new Date(8640000000000000);
    d.setHours(23, 59, 59, 999);
    return d;
}
