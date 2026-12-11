// Oikon — telas e navegação.
import { GoogleBackend, AuthError } from './google.js?v=97';
import { CONFIG } from './config.js?v=97';
import { MockBackend } from './mock.js?v=97';
import { Store } from './store.js?v=97';
import { objToRow } from './schema.js?v=97';
import * as M from './model.js?v=97';
import { interpretar, previstoParecido } from './parser.js?v=97';
import { ic, icCategoria } from './icones.js?v=97';
import {
  formatarReais, todayISO, monthOf, monthName, monthAbbr, lastDayOfMonth, dateOf, parseISO, addDays, monthShort, fmtDate, money, esc, parseMoney, addMonthKey, daysBetween, round2, uid, slug, normalize,
} from './util.js?v=97';

const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
const B = DEMO ? new MockBackend() : new GoogleBackend();
const S = new Store(B);
const ui = { modal: null, toast: null, busy: false, found: null, msg: null, sheetError: null, bootError: null, search: '', lastRoute: null, pendingRender: false };
const hoje = () => todayISO();

// ---------- Navegação ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const parts = path.split('/');
  return { name: parts[0] || '', arg: parts[1] || '', arg2: parts[2] || '', q: new URLSearchParams(qs || '') };
}
const go = h => { if (location.hash === h) render(); else location.hash = h; };

// Histórico de telas desta sessão, para o botão Voltar saber se pode voltar de verdade.
const NAV_KEY = 'af_nav';
let navStack = [];
try { navStack = JSON.parse(sessionStorage.getItem(NAV_KEY) || '[]'); } catch { navStack = []; }
let navReplace = false;
function trackNav() {
  const h = location.hash || '#/inicio';
  if (navReplace) { navStack[navStack.length - 1] = h; navReplace = false; }
  else if (navStack[navStack.length - 2] === h) navStack.pop();
  else if (navStack[navStack.length - 1] !== h) navStack.push(h);
  if (navStack.length > 50) navStack = navStack.slice(-50);
  try { sessionStorage.setItem(NAV_KEY, JSON.stringify(navStack)); } catch { /* ignora */ }
}
trackNav();
// Troca de mês dentro da mesma tela: não empilha.
const swap = h => { navReplace = true; location.replace(h); };
const backBtn = fallback => `<button class="back" data-act="back" data-href="${fallback}">${ic('chevron-left')}Voltar</button>`;
const DESK = () => matchMedia('(min-width: 960px)').matches;


// ---------- Renderização ----------
const $ = sel => document.querySelector(sel);

function render() {
  const a = document.activeElement;
  if (a && $('#main')?.contains(a) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(a.tagName) && !ui.forceRender) {
    ui.pendingRender = true; // não apaga o que a pessoa está digitando
    return;
  }
  ui.forceRender = false;
  ui.pendingRender = false;
  const r = guard(route());
  const desk = DESK();
  const hasComposer = ['inicio', 'lancamentos'].includes(r.name);
  const trocouTela = ui.telaAtual !== r.name;
  ui.telaAtual = r.name;
  $('#main').className = 'shell' + (hasComposer && !desk ? ' with-composer' : '') + (trocouTela ? ' entrou' : '');
  $('#main').innerHTML = screen(r);
  if (ui.desliza) { $('#main').classList.add('desliza-' + ui.desliza); ui.desliza = null; }
  const showNav = !['login', 'setup', 'aguardando'].includes(r.name);
  $('#nav').innerHTML = showNav ? nav(r) : '';
  $('#nav').classList.toggle('trocou', trocouTela);
  const routeKey = r.name + (desk ? ':desk' : '');
  if (ui.lastRoute !== routeKey) {
    $('#composer').innerHTML = hasComposer && !desk ? composer() : '';
    ui.lastRoute = routeKey;
  }
  if (r.name === 'inicio' && S.user && S.spreadsheet && !ui.modal && !tutorialVisto() && !ui.tutorialAberto) {
    ui.tutorialAberto = true;
    setTimeout(() => { if (!ui.modal) openModal({ type: 'tutorial', passo: 0 }); }, 300);
  }
  $('#toast').innerHTML = ui.toast ? `<div class="toast ${ui.toast.tipo}" role="status" data-act="fechar-toast"><span class="t-ic">${ic(ui.toast.tipo === 'ok' ? 'check' : ui.toast.tipo === 'atencao' ? 'circle-alert' : 'circle-dot')}</span><span class="t-msg">${esc(ui.toast.msg)}</span></div>` : '';
}
document.addEventListener('focusout', () => setTimeout(() => { if (ui.pendingRender) render(); }, 50));

function guard(r) {
  if (B.aguardando) return { name: 'aguardando', arg: '', q: r.q };
  if (!S.user && r.name !== 'login') return { name: 'login', arg: '', q: r.q };
  if (S.user && !S.spreadsheet && r.name !== 'setup') return { name: 'setup', arg: 'planilha', q: r.q };
  if (S.user && r.name === 'login') return { name: S.spreadsheet ? 'inicio' : 'setup', arg: 'planilha', q: r.q };
  if (!r.name) return { name: 'inicio', arg: '', q: r.q };
  return r;
}

function screen(r) {
  switch (r.name) {
    case 'login': return scrLogin();
    case 'aguardando': return scrAguardando();
    case 'admin': return r.arg === 'uso' ? scrAdminUso() : scrAdmin();
    case 'setup': return scrSetup(r.arg || 'planilha');
    case 'inicio': return scrInicio();
    case 'lancamentos': return scrLancamentos(r.q);
    case 'mes': return r.arg2 ? scrMesCategoria(r.arg, r.arg2) : scrMes(r.arg || monthOf(hoje()));
    case 'pendentes': return scrPendentes();
    case 'futuro': return scrFuturo();
    case 'compartilhar': return scrCompartilhar();
    case 'mais': return scrMais();
    case 'cartoes': return scrCartoes();
    case 'cartao': return scrCartao(r.arg);
    case 'categorias': return scrCategorias();
    case 'saldo': return scrSaldo();
    case 'orcamentos': return scrOrcamentos(r.arg || monthOf(hoje()));
    default: return scrInicio();
  }
}

function nav(r) {
  const naMais = ['mais', 'cartoes', 'cartao', 'categorias', 'saldo', 'setup', 'compartilhar', 'orcamentos', 'admin'].includes(r.name);
  // No celular, Futuro é aberto pela Início; a aba Início fica marcada.
  const ativo = {
    inicio: r.name === 'inicio' || r.name === 'pendentes' || (r.name === 'futuro' && !DESK()),
    lancamentos: r.name === 'lancamentos',
    mes: r.name === 'mes',
    futuro: r.name === 'futuro',
    mais: naMais,
    cartoes: ['cartoes', 'cartao'].includes(r.name),
    categorias: r.name === 'categorias',
    config: ['mais', 'saldo', 'setup', 'compartilhar', 'admin'].includes(r.name),
  };
  const temPedido = B.acesso?.admin && B.acesso.pendentes > 0;
  const item = (chave, rotulo, href, icone, cls = '') => `<a href="${href}" class="ir ${cls} ${ativo[chave] ? 'on' : ''}" ${ativo[chave] ? 'aria-current="page"' : ''}><span class="pil">${ic(icone)}${temPedido && (chave === 'mais' || chave === 'config') ? '<i class="ponto" aria-label="Pedido de acesso esperando"></i>' : ''}</span><span>${rotulo}</span></a>`;
  const q = S.queue.length;
  const estado = !S.status.online ? 'Sem internet' : S.syncing ? 'Salvando…' : q ? `${q} ${q === 1 ? 'alteração aguardando' : 'alterações aguardando'} envio` : 'Tudo salvo na planilha';
  return `<nav class="tabs" aria-label="Navegação principal">
    <a class="marca so-desk" href="#/inicio" aria-label="Oikon, início"><img src="icons/oikon.svg" alt=""><span>Oikon</span></a>
    ${item('inicio', 'Início', '#/inicio', 'house')}
    ${item('lancamentos', 'Lançamentos', '#/lancamentos', 'list')}
    ${item('mes', 'Mês', '#/mes', 'calendar-range')}
    ${item('futuro', 'Futuro', '#/futuro', 'chart-no-axes-column', 'so-desk')}
    ${item('cartoes', 'Cartões', '#/cartoes', 'credit-card', 'so-desk')}
    ${item('categorias', 'Categorias', '#/categorias', 'tag', 'so-desk')}
    ${item('config', 'Configurações', '#/mais', 'settings', 'so-desk')}
    ${item('mais', 'Mais', '#/mais', 'ellipsis', 'so-cel')}
    <div class="rodape so-desk"><span>${esc(S.spreadsheet?.name || '')}</span><span>${estado}</span></div>
  </nav>`;
}

// Campo único (8.2). No celular fica fixo no rodapé; no computador, no topo do conteúdo (noTopo).
function composer(noTopo = false) {
  return `<div class="composer ${noTopo ? 'no-topo' : ''}"><form data-form="composer" autocomplete="off">
    <label for="cmp" class="sr-only">Lançar um gasto ou entrada</label>
    <input id="cmp" name="t" placeholder="mercado 150 pix" enterkeyhint="send" autocomplete="off">
    <button type="submit" class="btn primary icone" aria-label="Lançar" disabled>${ic('arrow-right')}</button></form></div>`;
}

// Mensagem curta no topo. Tipo pelo texto: pedido de correção = atenção; o resto = confirmação.
function toast(msg, tipo) {
  tipo = tipo || (/^(Informe|Valor inválido|Dê um nome|Escolha|Não |Erro|Falha|Toque)/.test(msg) ? 'atencao' : /^Nada mudou/.test(msg) ? 'info' : 'ok');
  ui.toast = { msg, tipo }; render();
  clearTimeout(ui._tt); ui._tt = setTimeout(() => { ui.toast = null; $('#toast').innerHTML = ''; }, 3200);
}

// Ajuda: botão "?" (ou "? Como funciona") que mostra uma explicação curta logo abaixo. Texto de apoio fica aqui,
// não espalhado na tela.
const ajudaAberta = id => !!ui.ajudas?.has(id);
const ajudaBtn = (id, rotulo = '') => `<button type="button" class="ajuda-btn ${rotulo ? 'com-rotulo' : ''}" data-act="ajuda" data-id="${id}" aria-expanded="${ajudaAberta(id)}" aria-controls="aj-${id}" ${rotulo ? '' : 'aria-label="Ajuda"'}>${ic('circle-help')}${rotulo ? `<span>${rotulo}</span>` : ''}</button>`;
const ajudaTxt = (id, texto) => `<div class="ajuda-txt" id="aj-${id}" ${ajudaAberta(id) ? '' : 'hidden'}>${texto}</div>`;

// ---------- Avisos no topo (8.10, 8.17) ----------
const aviso = (tipo, icone, texto, acao = '') => `<div class="banner ${tipo}" role="${tipo === 'err' ? 'alert' : 'status'}">${icone ? ic(icone) : ''}<span>${texto}</span>${acao}</div>`;

function banners() {
  const out = [];
  const st = S.status, q = S.queue.length;
  if (DEMO) out.push(aviso('', 'circle-dot', 'Modo demonstração: os dados ficam só neste navegador.'));
  if (ui.sheetError === 'notfound') out.push(aviso('err', '', 'Planilha não encontrada: foi apagada ou deixou de ser compartilhada.', '<a class="btn" href="#/mais">Ver opções</a>'));
  if (ui.sheetError === 'noperm') out.push(aviso('err', '', 'Sem permissão para editar a planilha. Peça acesso de edição.'));
  if (!st.online) out.push(aviso('warn', 'cloud-off', 'Sem internet. O que você lançar fica guardado e vai para a planilha depois.'));
  else if (st.authNeeded && auth.falhou) out.push(aviso('warn', 'cloud-off', `A conexão com o Google venceu${q ? `. ${q} ${q === 1 ? 'alteração espera' : 'alterações esperam'} o envio` : ''}.`, '<button class="btn" data-act="reconnect">Reconectar</button>'));
  else if (st.error && /pausa/.test(st.error)) out.push(aviso('warn', 'refresh-cw', cap(st.error) + '.'));
  else if (st.error) out.push(aviso('err', '', 'Não consegui salvar na planilha. Seus dados estão guardados aqui.', '<button class="btn" data-act="sync">Tentar de novo</button>'));
  else if (q && S.syncing) out.push(aviso('', 'refresh-cw', `Enviando ${q} ${q === 1 ? 'alteração' : 'alterações'} para a planilha…`));
  S.notices.forEach(n => out.push(aviso('', '', esc(n.text), `<button class="btn" data-act="notice-ok" data-id="${n.id}">Entendi</button>`)));
  if (S.s.invalid) out.push(aviso('warn', '', `${S.s.invalid} ${S.s.invalid === 1 ? 'linha da planilha foi ignorada por estar incompleta' : 'linhas da planilha foram ignoradas por estarem incompletas'}.`));
  return out.join('');
}

// ---------- Entrar ----------
const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

function scrLogin() {
  return `<div class="login">
    <h1 class="assinatura"><img src="icons/oikon.svg" alt=""><span>Oikon</span></h1>
    <p class="frase">O dinheiro da casa, claro e simples.</p>
    ${ui.bootError ? aviso('err', '', esc(ui.bootError)) : ''}
    <button class="btn primary block btn-google" data-act="login" ${ui.busy ? 'disabled' : ''}><span class="g">${GOOGLE_G}</span>${ui.busy ? 'Entrando…' : 'Entrar com Google'}</button>
    ${ui.msg ? aviso('err', '', esc(ui.msg)) : ''}
    <p class="small muted">Seus dados ficam numa planilha no seu Google Drive.</p>
    ${DEMO ? '<p class="small muted">Modo demonstração: nada é enviado ao Google.</p>' : ''}
  </div>`;
}

// ---------- Aguardando liberação ----------
function scrAguardando() {
  const email = B.aguardando?.email || '';
  return `<div class="login">
    <h1 class="assinatura"><img src="icons/oikon.svg" alt=""><span>Oikon</span></h1>
    <div class="espera stack">
      <h2>Seu acesso foi solicitado!</h2>
      <p class="apoio">Logo você poderá usar o Oikon.</p>
      ${email ? `<p class="small muted">Conta: ${esc(email)}</p>` : ''}
    </div>
    <button class="btn primary block" data-act="verificar-acesso" ${ui.busy ? 'disabled' : ''}>${ic('refresh-cw')}${ui.busy ? 'Verificando…' : 'Verificar agora'}</button>
    <button class="btn link" data-act="sair-espera">Entrar com outra conta</button>
  </div>`;
}

// Confere se o acesso já foi liberado. Liberado: segue para a planilha (ou para o início).
async function verificarAcesso({ silencioso = false } = {}) {
  if (!B.aguardando || ui.verificando) return;
  ui.verificando = true;
  if (!silencioso) { ui.busy = true; ui.forceRender = true; render(); }
  try {
    await B.renovar();
    if (!S.user) { S.setUser(await B.getUser()); ui.found = null; go('#/setup/planilha'); }
    else { S.status.authNeeded = false; auth.falhou = false; go(S.spreadsheet ? '#/inicio' : '#/setup/planilha'); sync(); }
    toast('Acesso liberado.', 'ok');
  } catch (e) {
    if (!silencioso && !(e instanceof AuthError && e.message === 'aguardando')) toast(erroAmigavel(e), 'atencao');
  } finally {
    ui.verificando = false; ui.busy = false; ui.forceRender = true; render();
  }
}
setInterval(() => { if (B.aguardando && document.visibilityState === 'visible') verificarAcesso({ silencioso: true }); }, 60000);

// ---------- Admin: quem pode usar o Oikon ----------
const adm = { lista: null, carregando: false, erro: null, editando: null, pagina: 0 };
const ADM_POR_PAGINA = 10;
async function carregarAdmin(forcar = false) {
  if (adm.carregando || (adm.lista && !forcar)) return;
  adm.carregando = true; adm.erro = null;
  try { adm.lista = await B.adminLista(); adm.painel = B.painel || null; } catch (e) { adm.erro = 'Não consegui carregar a lista. Confira a internet e tente de novo.'; }
  finally { adm.carregando = false; ui.forceRender = true; render(); }
}
function scrAdmin() {
  if (!B.acesso?.admin) return `<div class="top">${backBtn('#/mais')}</div><p class="apoio">Esta área é só para quem administra o Oikon.</p>`;
  if (!adm.lista && !adm.carregando && !adm.erro) setTimeout(() => carregarAdmin(), 0);
  const lista = (adm.lista || []).slice().sort((a, b) => (b.novo - a.novo) || a.email.localeCompare(b.email));
  const pedidos = lista.filter(p => p.novo), demais = lista.filter(p => !p.novo);
  const paginas = Math.max(1, Math.ceil(demais.length / ADM_POR_PAGINA));
  adm.pagina = Math.min(adm.pagina, paginas - 1);
  const ini = adm.pagina * ADM_POR_PAGINA, pagina = demais.slice(ini, ini + ADM_POR_PAGINA);
  const quando = d => d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
  const linha = p => {
    if (adm.editando === p.email) {
      return `<form class="pessoa editando" data-form="admin-editar" data-antigo="${esc(p.email)}">
        <label class="field"><span>E-mail</span><input name="email" type="email" required value="${esc(p.email)}" autocomplete="off" autocapitalize="off"></label>
        <label class="linha-chave"><span><span class="t">Acesso liberado</span><span class="s">Só muda depois de salvar</span></span><input type="checkbox" name="liberado" class="chave" role="switch" ${p.liberado ? 'checked' : ''}></label>
        <div class="btns"><button type="button" class="btn" data-act="admin-cancelar">Cancelar</button><button class="btn primary">Salvar</button></div>
      </form>`;
    }
    return `<div class="pessoa">
      <div class="meio"><span class="t" title="${esc(p.email)}">${esc(p.email)}</span>${p.novo ? `<span class="s">Pediu acesso em ${quando(p.desde)}</span>` : linhaUso(p.uso)}</div>
      <span class="status-acesso ${p.novo ? 'espera' : p.admin ? 'ativo' : p.liberado ? 'ativo' : 'inativo'}">${p.novo ? 'Aguardando' : p.admin ? 'Admin' : p.liberado ? 'Ativo' : 'Inativo'}</span>
      ${p.admin ? '' : `<button class="icone" data-act="admin-editar" data-email="${esc(p.email)}" aria-label="Editar ${esc(p.email)}">${ic('pencil')}</button>
      <button class="icone" data-act="admin-excluir" data-email="${esc(p.email)}" aria-label="Excluir ${esc(p.email)}">${ic('trash-2')}</button>`}
    </div>`;
  };
  return `${banners()}<div class="top">${backBtn('#/mais')}</div>
    <div class="top"><h1>Admin</h1></div>
    <p class="apoio">Quem pode usar o Oikon. Quem entra com o Google e não está liberado fica esperando.</p>
    <div class="stack">
      <a class="card item ir-painel" href="#/admin/uso">${ic('chart-no-axes-column')}<span class="meio"><span class="t">Engajamento</span><span class="s">${adm.painel ? `${ativosHoje()} ${ativosHoje() === 1 ? 'pessoa ativa' : 'pessoas ativas'} hoje` : 'Quem usa, quanto e quando'}</span></span>${ic('chevron-right')}</a>
      <form class="card add-pessoa" data-form="admin-adicionar">
        <label class="field"><span>Liberar um e-mail</span><input name="email" type="email" required placeholder="e-mail da pessoa" autocomplete="off" autocapitalize="off"></label>
        <button class="btn primary">${ic('plus')}Adicionar</button>
      </form>
      ${adm.erro ? aviso('err', '', adm.erro, '<button class="btn" data-act="admin-recarregar">Tentar de novo</button>') : ''}
      ${adm.carregando && !adm.lista ? '<p class="small muted">Carregando…</p>' : ''}
      ${pedidos.length ? `<section class="stack"><h2>Pedidos novos</h2><div class="card pessoas">${pedidos.map(linha).join('')}</div></section>` : ''}
      ${adm.lista ? `<section class="stack"><h2>Pessoas <span class="muted small">${demais.length}</span></h2>${demais.length ? `<div class="card pessoas">${pagina.map(linha).join('')}</div>${paginas > 1 ? `<nav class="paginacao" aria-label="Páginas da lista">
        <button class="btn" data-act="admin-pagina" data-dir="-1" ${adm.pagina === 0 ? 'disabled' : ''}>${ic('chevron-left')}Anterior</button>
        <span class="small muted">${ini + 1}–${ini + pagina.length} de ${demais.length}</span>
        <button class="btn" data-act="admin-pagina" data-dir="1" ${adm.pagina >= paginas - 1 ? 'disabled' : ''}>Próxima${ic('chevron-right')}</button>
      </nav>` : ''}` : '<p class="small muted">Ninguém na lista ainda.</p>'}</section>` : ''}
      <p class="small muted">Você, como admin, sempre tem acesso.</p>
    </div>`;
}
// ---------- Uso por pessoa e painel de engajamento ----------
function quandoFoi(iso) {
  if (!iso) return '';
  const d = new Date(iso), hoje = new Date(), ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === hoje.toDateString()) return `hoje, ${hora}`;
  if (d.toDateString() === ontem.toDateString()) return `ontem, ${hora}`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
function linhaUso(u) {
  if (!u || !u.ultimo) return '<span class="s">Ainda sem uso registrado</span>';
  return `<span class="s">Último acesso: ${quandoFoi(u.ultimo)}</span>
    <span class="s">30 dias: ${u.dias30} ${u.dias30 === 1 ? 'dia ativo' : 'dias ativos'} · ${u.aberturas30} abert. · ${u.lancamentos30} lanç.</span>`;
}
const ativosHoje = () => adm.painel?.serie?.at(-1)?.ativos || 0;

function scrAdminUso() {
  if (!B.acesso?.admin) return `<div class="top">${backBtn('#/mais')}</div><p class="apoio">Esta área é só para quem administra o Oikon.</p>`;
  if (!adm.lista && !adm.carregando && !adm.erro) setTimeout(() => carregarAdmin(), 0);
  const top = `${banners()}<div class="top">${backBtn('#/admin')}</div><div class="top"><h1>Engajamento</h1></div>`;
  if (!adm.lista || !adm.painel) return `${top}${adm.erro ? aviso('err', '', adm.erro, '<button class="btn" data-act="admin-recarregar">Tentar de novo</button>') : '<p class="small muted">Carregando…</p>'}`;
  const pessoas = adm.lista.filter(p => p.liberado || p.admin);
  const comUso = pessoas.filter(p => p.uso?.ultimo);
  const serie = adm.painel.serie;
  const ativos7 = pessoas.filter(p => p.uso?.dias7 > 0).length, ativos30 = pessoas.filter(p => p.uso?.dias30 > 0).length;
  const abert = serie.reduce((t, d) => t + d.aberturas, 0), lanc = serie.reduce((t, d) => t + d.lancamentos, 0);
  const max = Math.max(1, ...serie.map(d => d.ativos));
  const diaCurto = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const tile = (n, rot, sub) => `<div class="kpi"><span class="n">${n}</span><span class="r">${rot}</span>${sub ? `<span class="s">${sub}</span>` : ''}</div>`;
  const ranking = comUso.slice().sort((a, b) => (b.uso.dias30 - a.uso.dias30) || (b.uso.lancamentos30 - a.uso.lancamentos30));
  const semUso = pessoas.filter(p => !p.uso?.ultimo);
  return `${top}
    <p class="apoio">Uso dos últimos 30 dias. Conta só aberturas do app e quantos lançamentos cada pessoa fez, nunca valores.</p>
    <div class="stack">
      <div class="kpis">
        ${tile(ativosHoje(), 'ativas hoje', `de ${pessoas.length} liberadas`)}
        ${tile(ativos7, 'ativas em 7 dias')}
        ${tile(ativos30, 'ativas em 30 dias')}
        ${tile(abert, 'aberturas', '30 dias')}
        ${tile(lanc, 'lançamentos', '30 dias')}
      </div>
      <section class="card stack">
        <h2>Pessoas ativas por dia</h2>
        <div class="barras" role="img" aria-label="Pessoas ativas por dia nos últimos 30 dias; máximo de ${max}">
          ${serie.map(d => `<div class="barra" tabindex="0" title="${diaCurto(d.dia)}: ${d.ativos} ${d.ativos === 1 ? 'pessoa' : 'pessoas'} · ${d.aberturas} aberturas · ${d.lancamentos} lançamentos"><i style="height:${d.ativos ? Math.max(4, d.ativos / max * 100) : 0}%"></i></div>`).join('')}
        </div>
        <div class="barras-eixo small muted"><span>${diaCurto(serie[0].dia)}</span><span>hoje</span></div>
      </section>
      <section class="stack">
        <h2>Por pessoa</h2>
        ${ranking.length ? `<div class="card tabela-uso"><table>
          <thead><tr><th>Pessoa</th><th>Dias</th><th>Abert.</th><th>Lanç.</th><th class="ult">Último acesso</th></tr></thead>
          <tbody>${ranking.map(p => `<tr><td class="em" title="${esc(p.email)}">${esc(p.email.split('@')[0])}</td><td>${p.uso.dias30}</td><td>${p.uso.aberturas30}</td><td>${p.uso.lancamentos30}</td><td class="ult">${quandoFoi(p.uso.ultimo)}</td></tr>`).join('')}</tbody>
        </table></div>` : '<p class="small muted">Ainda sem uso registrado. Os números começam a aparecer conforme as pessoas abrem o app.</p>'}
        ${semUso.length ? `<p class="small muted">Sem uso registrado: ${semUso.map(p => esc(p.email.split('@')[0])).join(', ')}.</p>` : ''}
      </section>
    </div>`;
}

async function adminExec(fn, ok) {
  try { adm.lista = await fn(); adm.painel = B.painel || adm.painel; adm.editando = null; if (ok) toast(ok, 'ok'); }
  catch (e) { toast('Não consegui salvar. Tente de novo.', 'atencao'); }
  ui.forceRender = true; render();
}

function steps(cur) {
  const i = STEPS.indexOf(cur);
  const configurado = S.spreadsheet && S.get('Lancamentos').length;
  return `${configurado && navStack.length > 1 ? `<div class="top">${backBtn('#/mais')}</div>` : ''}<div class="steps" role="img" aria-label="Etapa ${i + 1} de ${STEPS.length}">${STEPS.map((_, k) => `<i class="${k < i ? 'feito' : k === i ? 'atual' : ''}"></i>`).join('')}</div>`;
}




// ---------- Primeiro acesso ----------
const STEPS = ['planilha', 'saldo', 'cartoes', 'orcamento', 'compartilhar'];

function scrSetup(step) {
  if (step !== 'planilha' && !S.spreadsheet) step = 'planilha';
  const skip = next => `<a class="btn link" href="#/setup/${next}">Pular por agora</a>`;
  if (step === 'planilha') {
    if (ui.found === null && !ui.busy) loadFound();
    const found = ui.found || [];
    return `${steps('planilha')}
      <div class="top"><h1>Vamos montar a casa</h1></div>
      <p class="apoio" style="margin-bottom:var(--esp-5)">Leva uns cinco minutos. Primeiro: onde ficam os dados?</p>
      <div class="stack">
        ${found.length ? `<div class="section-title">Planilhas suas que o app já usa</div>
          <div class="list">${found.map(f => `<button class="item" data-act="open-sheet" data-id="${esc(f.id)}" data-name="${esc(f.name)}"><span><span class="t">${esc(f.name)}</span><br><span class="s">Continuar com esta planilha</span></span><span aria-hidden="true">›</span></button>`).join('')}</div>` : ''}
        <div class="card stack">
          <div><h2>Criar planilha nova</h2><p class="muted small">Já vem estruturada, com categorias sugeridas. Fica no seu Drive.</p></div>
          <button class="btn primary" data-act="create-sheet" ${ui.busy ? 'disabled' : ''}>Criar planilha nova</button>
        </div>
        <div class="card stack">
          <div><h2>Abrir planilha compartilhada comigo</h2><p class="muted small">Para quem vai usar a planilha que outra pessoa criou e compartilhou pelo Google Drive.</p></div>
          <button class="btn" data-act="pick-sheet" ${ui.busy ? 'disabled' : ''}>Escolher no Google Drive</button>
        </div>
        ${ui.busy ? '<p class="muted">Aguarde…</p>' : ''}
        ${ui.msg ? `<div class="banner err">${esc(ui.msg)}</div>` : ''}
        <p class="small muted">Cada planilha é independente. Ninguém vê dados de outra planilha.</p>
      </div>`;
  }
  if (step === 'saldo') {
    const v = M.cfg(S, 'saldo_inicial');
    return `${steps('saldo')}
      <div class="top"><h1>Quanto tem hoje na conta?</h1></div>
      <p class="apoio" style="margin-bottom:var(--esp-4)">A conta de onde sai o dinheiro do dia a dia: só sua ou de quem divide as contas com você.</p>
      <form class="stack" data-form="setup-saldo">
        ${campoValor('saldo', `Saldo em ${fmtDate(hoje(), true)}`, v === undefined ? '' : v, true)}
        <p class="small muted">Ponto de partida. Depois, só muda com lançamentos. ${ajudaBtn('saldo-ini')}</p>
        ${ajudaTxt('saldo-ini', 'É o saldo antes dos lançamentos de hoje. Daqui em diante, o saldo só muda com lançamentos confirmados. O orçamento é um plano e não mexe no saldo.')}
        <div class="btns">${skip('cartoes')}<button class="btn primary">Continuar</button></div>
      </form>`;
  }
  if (step === 'cartoes') {
    return `${steps('cartoes')}
      <div class="top"><h1>Cartões de crédito</h1></div>
      <div class="stack">
        ${M.cartoes(S).length ? `<div class="list">${M.cartoes(S).map(c => `<div class="item"><span><span class="t">${esc(c.nome)}</span><br><span class="s">${esc(c.titular)} · fecha dia ${c.dia_fechamento} · vence dia ${c.dia_vencimento}</span></span></div>`).join('')}</div>` : '<p class="muted">Nenhum cartão ainda.</p>'}
        ${cardForm(null, 'setup-cartao')}
        <div class="btns">${skip('orcamento')}<a class="btn primary" href="#/setup/orcamento">Continuar</a></div>
      </div>`;
  }
  if (step === 'orcamento') {
    const mes = monthOf(hoje());
    return `${steps('orcamento')}
      <div class="top"><h1>Orçamento de ${monthName(mes)}</h1></div>
      <form class="stack" data-form="setup-orcamento">
        <p class="small muted">Vazio = sem orçado no mês. ${ajudaBtn('orc-ini')}</p>
        ${ajudaTxt('orc-ini', 'O orçado é quanto pode ir para cada categoria no mês. É um plano: não mexe no saldo. Deixe vazio o que não se aplica; dá para ajustar depois em Mais › Orçamentos.')}
        ${orcamentoInputs(mes)}
        <div class="btns" style="flex-direction:column">
          <button class="btn primary" name="modo" value="repetir">Salvar e repetir nos próximos 12 meses</button>
          <button class="btn" name="modo" value="so">Salvar só para ${monthName(mes)}</button>
          ${skip('compartilhar')}
        </div>
      </form>`;
  }
  // compartilhar
  return `${steps('compartilhar')}${conteudoCompartilhar()}
    <a class="btn primary block secao" href="#/inicio">Concluir</a>`
}


// Orçamentos: editar o orçado de qualquer mês, categoria por categoria. Só o que foi alterado é gravado;
// "copiar" leva as alterações também para os 12 meses seguintes.
function scrOrcamentos(mes) {
  const ant = addMonthKey(mes, -1);
  const grupo = (tipo, titulo) => {
    const cs = M.categorias(S, { tipo }).filter(c => !c.sistema);
    if (!cs.length) return '';
    let tot = 0;
    const campos = cs.map(c => {
      const v = M.orcado(S, c.id, mes), va = M.orcado(S, c.id, ant);
      if (v) tot += v;
      const dica = va !== null && va !== v ? `<span class="hint">Em ${monthName(ant, false)}: ${money(va)}</span>` : va === null && v === null ? '' : '';
      const val = v !== null ? esc(v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : '';
      return `<label class="field valor orc-campo"><span>${esc(c.nome)}</span><span class="caixa"><input name="o_${esc(c.id)}" inputmode="decimal" placeholder="sem orçado" value="${val}" data-orig="${val}"></span>${dica}</label>`;
    }).join('');
    return `<h2 class="section-title">${titulo}<span class="r num">${money(round2(tot))}</span></h2><div class="card stack">${campos}</div>`;
  };
  const res = M.resumoMes(S, mes);
  const sobra = res.sobraOrcada;
  return `${banners()}
    <div class="top">${backBtn('#/mais')}</div>
    <h1>Orçamentos</h1>
    ${seletorMes(mes, m => `#/orcamentos/${m}`)}
    <form class="stack" data-form="orcamentos">
      <input type="hidden" name="mes" value="${mes}">
      <p class="apoio">Vazio = sem orçado no mês. ${ajudaBtn('orcs')}</p>
      ${ajudaTxt('orcs', `Quanto pode ir para cada categoria em ${monthName(mes, false)}. É um plano: não mexe no saldo. Deixe vazio para não orçar a categoria neste mês.`)}
      <div class="card metrica"><span class="label">Sobra planejada em ${monthName(mes, false)}</span><span class="big num ${sobra < 0 ? 'neg' : ''}">${formatarReais(sobra)}</span><span class="apoio">Entradas orçadas menos saídas e investimentos orçados.</span></div>
      ${grupo('saida', 'Saídas')}${grupo('investimento', 'Investimentos')}${grupo('entrada', 'Entradas')}
      <div class="btns barra-salvar" style="flex-direction:column">
        <button class="btn primary" name="modo" value="so">Salvar ${monthName(mes, false)}</button>
        <button class="btn" name="modo" value="repetir">Salvar e copiar as alterações para os próximos 12 meses</button>
      </div>
      <p class="small muted">Grava só o que você mudou. ${ajudaBtn('orcs-copia')}</p>
      ${ajudaTxt('orcs-copia', `Só as categorias alteradas são gravadas; as outras ficam como estão em todos os meses. Na cópia, cada uma recebe o mesmo valor de ${monthName(addMonthKey(mes, 1), false)} a ${monthName(addMonthKey(mes, 12))}.`)}
    </form>`;
}

function orcamentoInputs(mes) {
  const grupo = (tipo, titulo) => {
    const cs = M.categorias(S, { tipo }).filter(c => !c.sistema);
    if (!cs.length) return '';
    return `<div class="section-title">${titulo}</div><div class="card stack">${cs.map(c => {
      const v = M.orcado(S, c.id, mes);
      return `<label class="field"><span>${esc(c.nome)}</span><input name="o_${esc(c.id)}" inputmode="decimal" placeholder="—" value="${v !== null ? esc(String(v).replace('.', ',')) : ''}"></label>`;
    }).join('')}</div>`;
  };
  return grupo('saida', 'Saídas') + grupo('investimento', 'Investimentos') + grupo('entrada', 'Entradas');
}

async function loadFound() {
  ui.found = [];
  if (!B.hasToken() && !(await B.garantirToken())) { ui.foundSemConexao = true; ui.forceRender = true; render(); return; }
  ui.foundSemConexao = false;
  try { ui.found = await B.findSpreadsheets(); } catch (e) { handleError(e); }
  ui.forceRender = true; render();
}

// ---------- Início ----------
function scrInicio() {
  const mes = monthOf(hoje());
  const pend = M.pendentes(S);
  const saldo = M.saldoAtual(S);
  const fd = M.fechamentoDetalhe(S);
  const res = M.resumoMes(S, mes);
  const fat = faturasAbertas();
  const desk = DESK();
  const atencao = res.linhas.filter(x => x.categoria.tipo !== 'entrada' && !x.categoria.sistema && x.orcado && x.uso >= 0.8)
    .sort((a, b) => b.uso - a.uso);
  const ultimos = S.get('Lancamentos').filter(l => l.situacao === 'confirmado').slice().sort((a, b) => (b.criado_em || '').localeCompare(a.criado_em || '')).slice(0, 5);
  const semSaldo = M.cfg(S, 'saldo_inicial') === '' || M.cfg(S, 'saldo_inicial') === undefined;
  const semOrc = !S.get('Orcamento').some(o => o.mes === mes);
  const fora = res.linhas.find(x => x.categoria.id === M.FORA);
  const totalFora = fora ? round2(fora.realizado + fora.previsto) : 0;
  const porCategoria = res.linhas.filter(x => x.categoria.tipo === 'saida' && !x.categoria.sistema && x.orcado)
    .sort((a, b) => (b.disponivel < 0) - (a.disponivel < 0) || b.uso - a.uso).slice(0, 5);
  return `${desk ? composer(true) : ''}${banners()}
    <div class="cabecalho"><span class="marca-casa"><img src="icons/oikon.svg" alt=""><span>Oikon</span></span><a class="chip" href="#/futuro">${ic('chart-no-axes-column')}Futuro</a></div>
    ${semSaldo || semOrc ? `<div class="card info stack" style="margin-bottom:var(--esp-4)"><b>Falta pouco para a casa ficar pronta</b>
      ${semSaldo ? '<a href="#/setup/saldo">Informar quanto tem na conta</a>' : ''}
      ${semOrc ? `<a href="#/orcamentos/${mes}">Orçar ${monthName(mes, false)}</a>` : ''}
      ${!M.cartoes(S).length ? '<a href="#/setup/cartoes">Cadastrar os cartões</a>' : ''}</div>` : ''}
    <div class="inicio-grade">
      ${destaque(fd, res, mes)}
      <div class="grid2 metricas">
        <a class="card metrica" href="#/saldo"><span class="label">Saldo na conta</span><span class="big num ${saldo < 0 ? 'neg' : ''}">${money(saldo)}</span><span class="apoio">Já confirmado</span></a>
        <a class="card metrica" href="#/cartoes"><span class="label">Fatura do cartão</span><span class="big num">${money(fat.total)}</span><span class="apoio">${fat.n === 1 ? `Vence ${fmtDate(fat.venc)}` : fat.n ? `${fat.n} cartões` : 'Nenhuma aberta'}${fat.pago ? ` · ${money(fat.pago)} já pago` : ''}</span></a>
      </div>
      <section class="col6">
        <h2 class="section-title"><a class="titulo-link" href="#/pendentes">Para confirmar ${pend.length ? `<span class="contador">${pend.length}</span>` : ''}${ic('chevron-right')}</a></h2>
        ${pend.length ? `<div class="list">${pend.slice(0, 3).map(pendItem).join('')}</div>${pend.length > 3 ? `<a class="btn link" href="#/pendentes">Ver os ${pend.length}</a>` : ''}`
          : `<p class="apoio">Nada para confirmar agora. ${M.proximosPrevistos(S, hoje(), 30).length ? '<a href="#/pendentes">Ver os próximos previstos</a>' : ''}</p>`}
        ${atencao.length || totalFora ? `<h2 class="section-title">Atenção no mês</h2>
          <div class="alertas">
            ${atencao.slice(0, 4).map(x => alertaCompacto(x.disponivel < 0 ? 'est' : 'perto', x.categoria, x.disponivel < 0 ? 'passou do orçado' : 'perto do limite', x.disponivel < 0 ? `${money(-x.disponivel)} acima` : `restam ${money(x.disponivel)}`, `#/mes/${mes}/${esc(x.categoria.id)}`)).join('')}
            ${totalFora ? alertaCompacto('fora', { nome: 'Fora do orçamento' }, 'gastos sem categoria', money(totalFora), `#/mes/${mes}/${M.FORA}`) : ''}
          </div>` : ''}
      </section>
      <section class="col6 so-desk-b">
        <h2 class="section-title">Mês por categoria <a class="btn link r" href="#/mes">Ver o mês</a></h2>
        <div class="list">${porCategoria.map(x => linhaCategoria(x, mes)).join('') || '<p class="apoio">Nenhuma categoria com orçado neste mês.</p>'}</div>
      </section>
      <section class="col12">
        <h2 class="section-title">Atalhos</h2>
        <div class="atalhos" role="list">
          <a class="atalho" role="listitem" href="#/cartoes">${ic('credit-card')}<span>Faturas dos cartões</span></a>
          <a class="atalho" role="listitem" href="#/mes">${ic('calendar-range')}<span>Orçamento do mês</span></a>
          <a class="atalho" role="listitem" href="#/futuro">${ic('chart-no-axes-column')}<span>Saldo no futuro</span></a>
          <a class="atalho" role="listitem" href="#/saldo">${ic('sliders-horizontal')}<span>Ajustar saldo</span></a>
          <a class="atalho" role="listitem" href="#/categorias">${ic('tag')}<span>Categorias</span></a>
        </div>
        <h2 class="section-title"><a class="titulo-link" href="#/lancamentos">Últimos lançamentos${ic('chevron-right')}</a></h2>
        ${ultimos.length ? `<div class="list">${ultimos.map(l => lancItem(l, { data: true })).join('')}</div><a class="btn link" href="#/lancamentos">Ver todos os lançamentos</a>`
          : '<div class="vazio">' + ic('list') + '<p>Nada lançado ainda. Escreva no campo abaixo, por exemplo: <b>mercado 150 pix</b>.</p></div>'}
      </section>
    </div>`;
}

// Alerta compacto (8.10b): uma linha por categoria. Nome, situação e valor; toque abre a categoria.
function alertaCompacto(tipo, cat, situacao, valor, href) {
  const icone = tipo === 'est' ? 'circle-alert' : tipo === 'perto' ? 'clock' : 'circle-dot';
  return `<a class="alerta ${tipo}" href="${href}">${ic(icone)}<span class="txt"><b>${esc(cat.nome)}</b>: ${situacao}</span><span class="num">${valor}</span>${ic('chevron-right', 'seta')}</a>`;
}

// Bloco de destaque (8.4): quanto deve sobrar no fim do mês. Toque abre a conta (sanfona); embaixo, o orçamento das saídas.
function destaque(fd, res, mes) {
  const neg = fd.total < 0;
  const fa = faturasAbertas();
  const linha = (rot, v, sinal, extra = '') => v ? `<div class="kv"><span>${rot}${extra}</span><span class="num ${sinal === '+' ? 'pos' : sinal === '−' ? 'neg' : 'muted'}">${sinal} ${money(v)}</span></div>` : '';
  const pesos = [['A fatura do cartão', fd.faturas], ['As contas previstas', fd.pagar], ['O orçado que ainda pode ser gasto', fd.reservado]].sort((a, b) => b[1] - a[1]);
  const nota = neg && pesos[0][1] ? `<p class="nota">${pesos[0][0]} é o que mais pesa no mês.</p>` : '';
  const sa = res.saidas;
  const usado = round2(sa.realizado + sa.previsto);
  return `<div class="destaque">
    <details class="conta-mes" ${ui.contaAberta ? 'open' : ''}>
      <summary>
        <span class="rot">No fim de ${monthName(mes, false)}, deve ${neg ? 'faltar' : 'sobrar'}</span>
        <span class="valor ${neg ? 'neg' : ''}">${formatarReais(Math.abs(fd.total), { inteiro: true })}</span>
        <span class="abrir"><span class="fechado">Detalhar</span><span class="aberto">Ocultar</span>${ic('chevron-down', 'seta')}</span>
      </summary>
      <div class="calc">
        <div class="kv"><span>Saldo na conta hoje</span><span class="num ${fd.saldo < 0 ? 'neg' : ''}">${money(fd.saldo)}</span></div>
        ${linha('A receber', fd.receber, '+')}
        ${linha('Contas previstas', fd.pagar, '−')}
        ${linha(fa.n === 1 ? 'Fatura do cartão' : 'Faturas dos cartões', fd.faturas, '−')}
        ${linha('Orçado ainda livre', fd.reservado, '− ')}
        <div class="kv total"><span class="com-ajuda">Deve ${neg ? 'faltar' : 'sobrar'} ${ajudaBtn('conta-mes')}</span><span class="num ${neg ? 'neg' : ''}">${neg ? '−' : '='} ${money(Math.abs(fd.total))}</span></div>
        ${nota}
        ${ajudaTxt('conta-mes', `<ul class="conta-ajuda">
          <li><b>Saldo na conta hoje:</b> o que já foi confirmado na conta até hoje.</li>
          <li><b>A receber:</b> entradas previstas até o fim do mês, mais o que ainda falta entrar do orçado de entradas.</li>
          <li><b>Contas previstas:</b> saídas fora do cartão (pix, boleto, débito) com data até o fim do mês que ainda não saíram do saldo.</li>
          <li><b>${fa.n === 1 ? 'Fatura do cartão' : 'Faturas dos cartões'}:</b> o que falta pagar das faturas que vencem neste mês, já descontados valores parciais pagos antecipadamente.</li>
          <li><b>Orçado ainda livre:</b> o que ainda cabe no orçamento das categorias e não foi lançado. Não é gasto, mas fica guardado para o resto do mês.</li>
          <li><b>Deve ${neg ? 'faltar' : 'sobrar'}:</b> o saldo de hoje, mais o que entra, menos o que sai e o que está guardado.</li>
        </ul>`)}
      </div>
    </details>
    ${sa.orcado ? `<a class="saidas" href="#/mes">
      <span class="orc-linha"><span class="t">Saídas de ${monthName(mes, false)}</span><span class="num">${money(usado)} de ${money(sa.orcado)}</span></span>
      ${barra(sa.realizado, sa.previsto, sa.orcado)}
      <span class="saidas-kv"><span><i class="ponto-leg"></i>Disponível para gastar · ${sa.comLivre || 0}</span><span class="num">${money(sa.livre)}</span></span>
      ${sa.estouradas ? `<span class="saidas-kv"><span><i class="ponto-leg neg"></i>Acima do orçado · ${sa.estouradas}</span><span class="num neg">${money(sa.acima)}</span></span>` : ''}
    </a>` : ''}
  </div>`;
}

// Soma da próxima fatura em aberto de cada cartão (lançado + estimativa pelo orçado).
function faturasAbertas() {
  let total = 0, n = 0, venc = '', pago = 0;
  M.cartoes(S).forEach(c => {
    const f = M.faturasDoCartao(S, c.id).find(x => x.situacao !== 'paga' && x.previsao > 0);
    if (f) { total += f.falta; pago += f.pago; n++; venc = f.data_vencimento; }
  });
  return { total: round2(total), n, venc, pago: round2(pago) };
}

// Barra de orçamento (8.9): realizado cheio, previsto mais claro; estourado em vermelho.
function barra(real, prev, orc) {
  const total = (real || 0) + (prev || 0);
  const over = orc !== null && orc !== undefined && orc > 0 && total > orc + 0.005;
  const base = over ? total : (orc || total || 1);
  const pr = Math.max(0, Math.min(100, ((real || 0) / base) * 100));
  const pp = Math.max(0, Math.min(100 - pr, ((prev || 0) / base) * 100));
  return `<span class="bar ${over ? 'over' : ''}" aria-hidden="true"><i style="width:${pr}%"></i><i class="prev" style="width:${pp}%"></i></span>`;
}

// Linha de categoria do mês (8.9 dentro de um item 8.6).
function linhaCategoria(x, mes) {
  const c = x.categoria;
  const entrada = c.tipo === 'entrada';
  const usado = round2(x.realizado + x.previsto);
  const est = !entrada && x.orcado !== null && x.disponivel < 0;
  const rodape = c.id === M.FORA ? 'Gastos que não se encaixam em nenhuma categoria' : entrada
    ? (x.orcado !== null ? `Falta receber: ${money(Math.max(0, x.orcado - x.realizado))}` : 'Sem orçado neste mês')
    : x.orcado === null ? 'Sem orçado neste mês'
    : est ? `<span class="neg">${money(-x.disponivel)} acima</span>` : `Disponível: ${money(x.disponivel)}`;
  return `<a class="item" href="#/mes/${mes}/${esc(c.id)}">${icCategoria(c)}
    <span class="meio"><span class="orc-linha"><span class="t">${esc(c.nome)}</span><span class="num">${money(usado)}${x.orcado !== null ? ` de ${money(x.orcado)}` : ''}</span></span>
    ${x.orcado !== null || usado ? barra(x.realizado, x.previsto, x.orcado) : ''}
    <span class="s">${rodape}</span></span></a>`;
}

// Item pendente (8.6, variação pendente): tocar abre a edição; o botão confirma como está.
function pendItem(p) {
  if (p.kind === 'fatura') {
    const c = M.cartao(S, p.item.cartao_id);
    return `<div class="item">
      <button class="abrir" data-act="fatura" data-id="${esc(p.item.id)}">${ic('credit-card')}<span class="meio"><span class="t">Fatura ${esc(c ? c.nome : '')}</span><span class="s">${monthName(p.item.mes, false)} · venceu ${fmtDate(p.item.data_vencimento)}</span></span></button>
      <span class="r"><span class="num">${money(p.item.falta ?? p.item.total)}</span><button class="btn pequeno" data-act="pagar-fatura" data-id="${esc(p.item.id)}">${ic('check')}Confirmar</button></span></div>`;
  }
  const l = p.item;
  const c = M.categoria(S, l.categoria_id);
  const dias = Math.max(0, daysBetween(l.data, hoje()));
  // No cartão: confirmar só marca na fatura (não mexe no saldo); sem confirmação, confirma sozinho no fechamento.
  const f = l.forma === 'cartao' && l.fatura_id ? M.faturaInfoFromId(S, l.fatura_id) : null;
  const card = f ? M.cartao(S, f.cartao_id) : null;
  const sub = f ? `${fmtDate(l.data)} · ${esc(card?.nome || 'Cartão')} · fatura de ${monthShort(f.mes)}` : `${fmtDate(l.data)} · ${dias ? `há ${dias} ${dias === 1 ? 'dia' : 'dias'}` : 'hoje'} · ${esc(M.formaNome(l.forma))}`;
  return `<div class="item">
    <button class="abrir" data-act="editar" data-id="${esc(l.id)}">${icCategoria(c)}<span class="meio"><span class="t">${esc(l.descricao)}</span><span class="s">${sub}</span></span></button>
    <span class="r"><span class="num ${l.tipo === 'entrada' ? 'pos' : ''}">${formatarReais(l.tipo === 'entrada' ? l.valor : l.valor, { sinal: l.tipo === 'entrada' })}</span><button class="btn pequeno" data-act="confirmar" data-id="${esc(l.id)}">${ic('check')}Confirmar</button></span></div>`;
}

function lancItem(l, { data = false } = {}) {
  if (M.ehPagamentoFatura(l)) {
    const f = M.faturaInfoFromId(S, l.fatura_id);
    const sub = [data ? fmtDate(l.data) : '', M.formaNome(l.forma), f ? `abate a fatura de ${monthShort(f.mes)}` : ''].filter(Boolean).join(' · ');
    return `<button class="item" data-act="fatura" data-id="${esc(l.fatura_id)}">${ic('credit-card')}
      <span class="meio"><span class="t">${esc(l.descricao)}</span><span class="s">${esc(sub)}</span></span>
      <span class="r"><span class="num">${formatarReais(l.valor)}</span><span class="badge envio">pagamento</span></span></button>`;
  }
  const c = M.categoria(S, l.categoria_id);
  const card = l.cartao_id ? M.cartao(S, l.cartao_id) : null;
  const naFila = S.queue.some(q => q.sheet === 'Lancamentos' && q.key === l.id);
  const prev = l.situacao === 'previsto';
  const pend = prev && l.data <= hoje();
  // Linha 2 à esquerda: categoria · forma (a data só quando a lista não é agrupada por dia).
  const sub = [];
  if (data) sub.push(fmtDate(l.data));
  if (c) sub.push(c.nome);
  sub.push(card ? card.nome : M.formaNome(l.forma));
  // Linha 2 à direita: parcela/repetição e situação, em texto pequeno.
  const info = [seloSerie(l), pend ? '<span class="pend">confirmar</span>' : prev ? '<span>previsto</span>' : ''].filter(Boolean);
  const quem = variasPessoas() && l.criado_por ? `<span class="q" title="Lançado por ${esc(l.criado_por)}">${esc(l.criado_por.charAt(0).toUpperCase())}</span>` : '';
  return `<button class="item lanc ${prev ? 'prev' : ''}" data-act="editar" data-id="${esc(l.id)}"><span class="ico">${icCategoria(c)}${quem}</span>
    <span class="meio"><span class="t">${esc(l.descricao)}</span><span class="s">${esc(sub.join(' · '))}</span></span>
    <span class="r"><span class="num ${l.tipo === 'entrada' ? 'pos' : ''}">${naFila ? '<span class="sr-only">aguardando envio</span>' : ''}${formatarReais(l.valor, { sinal: l.tipo === 'entrada' })}</span>${info.length ? `<span class="info">${info.join('<span class="sep" aria-hidden="true">·</span>')}</span>` : ''}</span></button>`;
}

// Parcela ou repetição na linha 2 do card: ícone + "3/10", ou ícone + "mensal"/"anual".
function seloSerie(l) {
  if (!l.recorrencia_id || !l.ocorrencia) return '';
  const rec = S.find('Recorrencias', l.recorrencia_id);
  if (!rec) return '';
  if (rec.total_ocorrencias) return `<span class="ser" title="Parcela ${l.ocorrencia} de ${rec.total_ocorrencias}">${ic('layers')}<span class="sr-only">Parcela </span>${l.ocorrencia}/${rec.total_ocorrencias}</span>`;
  return `<span class="ser">${ic('repeat')}${rec.repeticao === 'anual' ? 'anual' : 'mensal'}</span>`;
}

// Quadro da série no painel de edição: parcelas (segmentos, pagas, faltam, última) ou repetição (desde, próximas).
function quadroSerie(l) {
  if (!l.recorrencia_id) return '';
  const rec = S.find('Recorrencias', l.recorrencia_id);
  if (!rec) return '';
  const serie = S.get('Lancamentos').filter(x => x.recorrencia_id === rec.id).sort((a, b) => (a.ocorrencia || 0) - (b.ocorrencia || 0));
  const feitas = serie.filter(x => x.situacao === 'confirmado');
  const cartao = l.forma === 'cartao';
  if (rec.total_ocorrencias) {
    const n = rec.total_ocorrencias;
    const faltam = serie.filter(x => x.situacao !== 'confirmado');
    const vFeitas = round2(feitas.reduce((t, x) => t + x.valor, 0)), vFaltam = round2(faltam.reduce((t, x) => t + x.valor, 0));
    const total = round2(vFeitas + vFaltam) || round2(rec.valor_total || l.valor * n);
    const ultima = serie.at(-1);
    const seg = n <= 36 ? `<span class="segs" aria-hidden="true">${Array.from({ length: n }, (_, i) => {
      const x = serie.find(y => y.ocorrencia === i + 1);
      const cls = i + 1 === l.ocorrencia ? 'atual' : x && x.situacao === 'confirmado' ? 'feita' : '';
      return `<i class="${cls}"></i>`;
    }).join('')}</span>` : `<span class="mini-barra larga" aria-hidden="true"><i style="width:${Math.round((feitas.length / n) * 100)}%"></i></span>`;
    return `<div class="card quadro-serie">
      <span class="qs-top">${ic('layers')}<span class="t">Parcela ${l.ocorrencia} de ${n}</span><span class="num">${money(l.valor)}</span></span>
      ${seg}
      <span class="qs-linhas">
        <span><span class="ponto feita"></span>${feitas.length} ${cartao ? (feitas.length === 1 ? 'cobrada' : 'cobradas') : (feitas.length === 1 ? 'paga' : 'pagas')} · <b class="num">${money(vFeitas)}</b></span>
        <span><span class="ponto"></span>${faltam.length} ${faltam.length === 1 ? 'falta' : 'faltam'} · <b class="num">${money(vFaltam)}</b></span>
      </span>
      <span class="small muted">Total ${money(total)}${ultima ? ` · última em ${monthShort(ultima.mes_orcamento || monthOf(ultima.data))}` : ''}${cartao ? ' (fatura)' : ''}</span>
    </div>`;
  }
  const prox = serie.find(x => x.situacao === 'previsto' && x.data > l.data);
  const anual = rec.repeticao === 'anual';
  return `<div class="card quadro-serie">
    <span class="qs-top">${ic('repeat')}<span class="t">${anual ? 'Repete todo ano' : 'Repete todo mês'}</span><span class="num">${money(l.valor)}</span></span>
    <span class="qs-linhas">
      <span>Desde ${fmtDate(rec.data_inicio, true)}</span>
      ${prox ? `<span>Próxima: <b>${fmtDate(prox.data)}</b>${prox.valor !== l.valor ? ` · <b class="num">${money(prox.valor)}</b>` : ''}</span>` : ''}
      <span>${rec.encerrada_em ? `Termina em ${fmtDate(rec.encerrada_em, true)}` : 'Sem data para terminar'}</span>
    </span>
  </div>`;
}

// O app mostra quem lançou só quando mais de uma pessoa usa a planilha.
function variasPessoas() {
  const quem = new Set(S.get('Lancamentos').map(l => l.criado_por).filter(Boolean));
  return quem.size > 1;
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// Card único: quanto deve sobrar no fim do mês, de onde vem esse número e como estão as saídas.
const lastDay = mes => lastDayOfMonth(mes);



// ---------- Lançamentos ----------
function scrLancamentos(q) {
  const mes = q.get('mes') || monthOf(hoje());
  const cat = q.get('cat');
  const f = q.get('f') || 'todos';
  const link = (m, ff = f) => `#/lancamentos?mes=${m}${cat ? '&cat=' + cat : ''}${ff !== 'todos' ? '&f=' + ff : ''}`;
  const FILTROS = [['todos', 'Todos'], ['saidas', 'Saídas'], ['entradas', 'Entradas'], ['cartao', 'Cartão'], ['previstos', 'Previstos']];
  return `${DESK() ? composer(true) : ''}${banners()}
    <div class="top">${cat ? backBtn(`#/mes/${mes}`) : ''}<h1>Lançamentos</h1></div>
    ${seletorMes(mes, m => link(m))}
    ${cat ? aviso('', '', `Só a categoria <b>${esc(M.categoria(S, cat)?.nome || '')}</b>, pelo mês do orçamento.`, `<a class="btn" href="#/lancamentos?mes=${mes}">Ver todas</a>`) : ''}
    <label class="field busca" style="margin-bottom:var(--esp-3)"><span class="sr-only">Buscar</span><span class="caixa">${ic('search')}<input data-search placeholder="Buscar" value="${esc(ui.search)}"></span></label>
    <div class="filtros" role="group" aria-label="Filtrar">${FILTROS.map(([k, n]) => `<a class="filtro ${f === k ? 'on' : ''}" href="${link(mes, k)}" data-swap ${f === k ? 'aria-current="true"' : ''}>${n}</a>`).join('')}</div>
    <div id="lanc-list">${lancList(mes, cat, f)}</div>`;
}

function lancList(mes, cat, f = 'todos') {
  const s = normalize(ui.search);
  let ls = S.get('Lancamentos').filter(l => (cat ? l.categoria_id === cat && l.mes_orcamento === mes : monthOf(l.data) === mes));
  if (f === 'saidas') ls = ls.filter(l => l.tipo !== 'entrada');
  if (f === 'entradas') ls = ls.filter(l => l.tipo === 'entrada');
  if (f === 'cartao') ls = ls.filter(l => l.forma === 'cartao');
  if (f === 'previstos') ls = ls.filter(l => l.situacao === 'previsto');
  if (s) ls = ls.filter(l => normalize(`${l.descricao} ${M.categoria(S, l.categoria_id)?.nome || ''}`).includes(s));
  ls.sort((a, b) => b.data.localeCompare(a.data) || (b.criado_em || '').localeCompare(a.criado_em || ''));
  if (!ls.length) {
    return s || f !== 'todos' ? '<div class="vazio">' + ic('search') + '<p>Nada encontrado com esse filtro.</p></div>'
      : `<div class="vazio">${ic('list')}<p>Nada lançado em ${monthName(mes, false)} ainda.</p><button class="btn" data-act="focar-campo">Lançar o primeiro gasto</button></div>`;
  }
  const h = hoje();
  const pend = ls.filter(l => l.situacao === 'previsto' && l.data <= h && !(l.forma === 'cartao' && l.recorrencia_id));
  const resto = ls.filter(l => !pend.includes(l));
  // Até hoje: do mais recente para o mais antigo. De amanhã em diante: do mais próximo para o mais distante.
  const passados = resto.filter(l => l.data <= h);
  const futuros = resto.filter(l => l.data > h).sort((a, b) => a.data.localeCompare(b.data) || (a.criado_em || '').localeCompare(b.criado_em || ''));
  const porDia = arr => {
    const dias = [];
    arr.forEach(l => { const g = dias.at(-1); if (g && g.data === l.data) g.itens.push(l); else dias.push({ data: l.data, itens: [l] }); });
    return dias.map(g => `<h3 class="dia">${rotuloDia(g.data)}</h3><div class="list">${g.itens.map(l => lancItem(l)).join('')}</div>`).join('');
  };
  let html = pend.length ? `<h2 class="dia sec">Para confirmar</h2><div class="list">${pend.map(l => lancItem(l, { data: true })).join('')}</div>` : '';
  if (passados.length) html += `${pend.length || futuros.length ? '<h2 class="dia sec">Até hoje</h2>' : ''}${porDia(passados)}`;
  if (futuros.length) {
    if (!passados.length && !pend.length) html += porDia(futuros); // mês futuro: tudo é previsto, lista direto
    else {
      const total = futuros.reduce((t, l) => t + M.sign(l) * l.valor, 0);
      html += `<details class="mes-fut lanc-fut" ${ui.lancFutAberto ? 'open' : ''}>
        <summary><span class="meio"><span class="t">Ainda em ${monthName(mes, false)}</span><span class="s">${futuros.length} ${futuros.length === 1 ? 'previsto' : 'previstos'} de ${fmtDate(futuros[0].data)} a ${fmtDate(futuros.at(-1).data)}</span></span>
          <span class="r"><span class="num ${total > 0 ? 'pos' : ''}">${formatarReais(total, { sinal: true })}</span></span>${ic('chevron-down', 'seta')}</summary>
        <div class="corpo">${porDia(futuros)}</div></details>`;
    }
  }
  return html;
}

// "Hoje", "Ontem", "seg., 26 out."
function rotuloDia(iso) {
  const h = hoje();
  if (iso === h) return 'Hoje';
  if (iso === addDays(h, -1)) return 'Ontem';
  if (iso === addDays(h, 1)) return 'Amanhã';
  const { y, m, d } = parseISO(iso);
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }).replace(' de ', ' ');
}

// Seletor de mês em chip, com setas (8.8). A troca de mês não empilha no Voltar.
// Régua de meses: anterior · atual · seguinte. No celular, arrastar o conteúdo para o lado também troca o mês.
function seletorMes(mes, href, sub = '') {
  const ant = addMonthKey(mes, -1), prox = addMonthKey(mes, 1);
  return `<nav class="regua-mes" aria-label="Trocar de mês">
    <a class="lado" href="${href(ant)}" data-swap data-dir="ant" aria-label="Mês anterior: ${monthName(ant)}">${ic('chevron-left')}<span>${monthAbbr(ant)}</span></a>
    <span class="atual" aria-current="date">${sub ? `<small class="sub">${sub}</small>` : ''}<b>${cap(monthName(mes, false))}</b><small>${mes.slice(0, 4)}</small></span>
    <a class="lado" href="${href(prox)}" data-swap data-dir="prox" aria-label="Mês seguinte: ${monthName(prox)}"><span>${monthAbbr(prox)}</span>${ic('chevron-right')}</a>
  </nav>`;
}

function scrPendentes() {
  const pend = M.pendentes(S);
  return `${banners()}
    <div class="top">${backBtn('#/inicio')}</div>
    <h1 class="section-title" style="margin-top:0">Para confirmar ${pend.length ? `<span class="contador">${pend.length}</span>` : ''}</h1>
    ${pend.length ? `<p class="apoio" style="margin-bottom:var(--esp-4)">Data passada, ainda não confirmados. ${ajudaBtn('pend')}</p>
      ${ajudaTxt('pend', 'Continuam contando na previsão até você decidir. Confirme se aconteceu como previsto. Para adiar, abra e mude a data; para cancelar, exclua. Assinaturas e parcelas no cartão: confirmar só marca na fatura (não mexe no saldo); se não confirmar, elas se confirmam sozinhas quando a fatura fecha.')}
      <div class="list">${pend.map(pendItem).join('')}</div>`
      : `<div class="alertas"><div class="alerta">${ic('check')}<span class="txt">Tudo em dia: nada com data passada esperando confirmação.</span></div></div>`}
    ${blocoProximos()}`;
}

// Próximos previstos: para confirmar antes da data ou conferir o que vem pela frente.
function blocoProximos() {
  const dias = ui.proximosDias || 30;
  const prox = M.proximosPrevistos(S, hoje(), dias);
  const total = prox.reduce((t, l) => t + (M.sign(l) * l.valor), 0);
  const mais = dias < 180 ? `<button class="btn link" data-act="proximos-mais">Ver os próximos ${dias >= 90 ? 6 : dias / 30 + 1} meses</button>` : '';
  return `<h2 class="section-title" id="proximos">Próximos ${dias === 30 ? '30 dias' : `${dias / 30} meses`} ${prox.length ? `<span class="contador" style="background:var(--cor-lavanda)">${prox.length}</span>` : ''}</h2>
    <p class="apoio" style="margin-bottom:var(--esp-3)">${prox.length ? `Total: <b class="num">${formatarReais(total, { sinal: true })}</b>. ` : ''}Se algum já aconteceu, confirme antes.</p>
    ${prox.length ? `<div class="list">${prox.map(l => lancItem(l, { data: true })).join('')}</div>` : `<div class="vazio">${ic('calendar-range')}<p>Nenhum lançamento previsto neste período.</p></div>`}
    ${mais}`;
}

function scrMes(mes) {
  const res = M.resumoMes(S, mes);
  const grupo = (tipo, titulo) => {
    const todas = res.linhas.filter(x => x.categoria.tipo === tipo && (!x.categoria.sistema || x.realizado || x.previsto));
    const vazias = todas.filter(x => x.orcado === null && !x.realizado && !x.previsto);
    const ls = todas.filter(x => !vazias.includes(x))
      .sort((a, b) => (b.disponivel < 0) - (a.disponivel < 0) || (b.uso === Infinity ? 9 : b.uso) - (a.uso === Infinity ? 9 : a.uso));
    if (!todas.length) return '';
    const semOrc = vazias.length ? `<p class="small muted" style="margin-top:var(--esp-3)">Sem orçado neste mês: ${vazias.map(x => `<a href="#/mes/${mes}/${esc(x.categoria.id)}">${esc(x.categoria.nome)}</a>`).join(' · ')}</p>` : '';
    return `<h2 class="section-title"${tipo === 'saida' ? ' id="sec-saidas" tabindex="-1"' : ''}>${titulo}</h2>${ls.length ? `<div class="list">${ls.map(x => linhaCategoria(x, mes)).join('')}</div>` : ''}${semOrc}`;
  };
  return `${banners()}
    <div class="top"><h1>Mês</h1><a class="btn pequeno" href="#/orcamentos/${mes}">${ic('calendar-range')}Editar orçamento</a></div>
    ${seletorMes(mes, m => `#/mes/${m}`)}
    ${resumoCard(res, mes)}
    <p style="margin-top:var(--esp-3)">${ajudaBtn('mes', 'Como funciona')}</p>
    ${ajudaTxt('mes', 'Compras no cartão contam no mês da fatura. O que sobra do orçado de uma categoria não passa para o mês seguinte: vira sobra no saldo. Toque numa categoria para ver os lançamentos dela.')}
    ${grupo('saida', 'Saídas')}${grupo('investimento', 'Investimentos')}${grupo('entrada', 'Entradas')}`;
}

// Resumo do mês como ponte de dinheiro: começou com + entradas − saídas − guardar = fim do mês.
// O fim é o mesmo número da tela inicial (mês atual) e do Futuro (meses seguintes).
function resumoCard(res, mes) {
  const f = M.fechamentoDoMes(S, mes);
  const sa = res.saidas, en = res.entradas;
  const nomeMes = monthName(mes, false);
  let alerta = '';
  if (sa.estouradas) {
    const ests = res.linhas.filter(x => x.categoria.tipo === 'saida' && x.orcado !== null && x.disponivel < 0);
    const txt = ests.length === 1 ? `<b>${esc(ests[0].categoria.nome)}</b> passou do orçado` : `<b>${ests.length} categorias</b> passaram do orçado`;
    const attrs = ests.length === 1 ? `href="#/mes/${mes}/${esc(ests[0].categoria.id)}"` : `href="#sec-saidas" data-act="rolar" data-alvo="sec-saidas"`;
    alerta = `<div class="alertas"><a class="alerta est" ${attrs}>${ic('circle-alert')}<span class="txt">${txt}</span><span class="num">${money(sa.acima)}</span>${ic('chevron-right', 'seta')}</a></div>`;
  }
  if (!f) return `<div class="card stack resumo-mes"><h2>Resumo de ${nomeMes}</h2>${alerta}</div>`;
  const neg = f.fim < 0;
  const rot = f.quando === 'passado' ? `${cap(nomeMes)} terminou com` : `No fim de ${nomeMes}, deve ${neg ? 'faltar' : 'sobrar'}`;
  const valor = f.quando === 'passado' ? formatarReais(f.fim, { inteiro: true }) : formatarReais(Math.abs(f.fim), { inteiro: true });
  const resultado = round2(f.entradas - f.saidas - f.guardar);
  const verbo = f.quando === 'passado' ? ['saiu', 'entrou'] : ['sai', 'entra'];
  // Resultado do mês (entradas − saídas − guardar): verde quando entra mais do que sai, vermelho quando sai mais.
  let nota = '';
  if (resultado < -0.005) nota = `<span class="rs-result neg">${ic('trending-down')}<span>Em ${nomeMes} ${verbo[0]} <b class="num">${money(-resultado)}</b> a mais do que ${verbo[1]}.</span></span>${f.inicio > 0 ? `<span class="rs-nota">${f.fim >= 0 ? 'O saldo do começo do mês cobre a diferença.' : 'O saldo do começo do mês cobre só uma parte.'}</span>` : ''}`;
  else if (resultado > 0.005) nota = `<span class="rs-result pos">${ic('trending-up')}<span>Em ${nomeMes} ${verbo[1]} <b class="num">${money(resultado)}</b> a mais do que ${verbo[0]}.</span></span>`;
  else nota = `<span class="rs-result">${ic('circle-dot')}<span>Em ${nomeMes} entra o mesmo que sai.</span></span>`;
  const futuro = f.quando !== 'passado';
  const sub = (...ps) => `<span class="s">${ps.filter(Boolean).join(' · ')}</span>`;
  const orcLivre = (proj, g) => round2(proj - g.realizado - g.previsto);
  const enLivre = futuro ? orcLivre(f.entradas, en) : 0;
  const gLivre = futuro ? orcLivre(f.guardar, { realizado: res.guardado, previsto: res.guardadoPrevisto }) : 0;
  const linha = (sinal, nome, v, s2, cls = '') => `<div class="rs-k ${cls}"><span class="t">${nome}${s2 || ''}</span><span class="num">${sinal === '+' || sinal === '−' ? `${sinal} ` : ''}${sinal === '=' ? formatarReais(v) : money(v)}</span></div>`;
  const calc = `<div class="rs-calc">
    ${linha('', `Saldo no começo de ${nomeMes}`, f.inicio)}
    ${linha('+', 'Entradas', f.entradas, sub(en.realizado ? `${money(en.realizado)} ${futuro ? 'já recebido' : 'recebido'}` : '', en.previsto ? `${money(en.previsto)} a receber` : '', enLivre > 0.005 ? `${money(enLivre)} orçado sem lançamento` : ''))}
    ${linha('−', 'Saídas', f.saidas, sub(sa.realizado ? `${money(sa.realizado)} gasto` : '', sa.previsto ? `${money(sa.previsto)} previsto` : '', futuro && sa.livre > 0.005 ? `${money(sa.livre)} que ainda cabe no orçado` : ''))}
    ${f.guardar ? linha('−', 'Guardar', f.guardar, sub(res.guardado ? `${money(res.guardado)} guardado` : '', res.guardadoPrevisto ? `${money(res.guardadoPrevisto)} previsto` : '', gLivre > 0.005 ? `${money(gLivre)} orçado sem lançamento` : '')) : ''}
    ${Math.abs(f.outros) >= 0.01 ? linha(f.outros > 0 ? '+' : '−', 'Outros movimentos', Math.abs(f.outros), sub('mexem no saldo, mas contam no orçado de outro mês')) : ''}
    ${linha('=', f.quando === 'passado' ? 'Fim do mês' : 'Fim do mês, previsto', f.fim, '', `total ${neg ? 'negativo' : ''}`)}
  </div>`;
  return `<div class="card stack resumo-mes"><h2>Resumo de ${nomeMes}</h2>
    <div class="rs-grid"><div class="stack">
      <div class="rs-hero"><span class="label">${rot}</span><span class="big num ${neg ? 'neg' : ''}">${valor}</span></div>${nota}
      ${alerta}</div>
    <div class="stack">${calc}${futuro ? `<p class="small muted">Considera o orçado livre como gasto.</p>` : ''}</div></div></div>`;
}

function scrMesCategoria(mes, catId) {
  const c = M.categoria(S, catId);
  if (!c) return `<div class="top">${backBtn(`#/mes/${mes}`)}</div><p>Categoria não encontrada.</p>`;
  const x = M.catMes(S, catId, mes);
  const entrada = c.tipo === 'entrada';
  const est = !entrada && x.orcado !== null && x.disponivel < 0;
  const ls = S.get('Lancamentos').filter(l => l.categoria_id === catId && l.mes_orcamento === mes)
    .sort((a, b) => a.data.localeCompare(b.data));
  const pend = ls.filter(l => l.situacao === 'previsto' && l.data <= hoje() && !(l.forma === 'cartao' && l.recorrencia_id));
  const prev = ls.filter(l => l.situacao === 'previsto' && !pend.includes(l));
  const conf = ls.filter(l => l.situacao === 'confirmado').reverse();
  const bloco = (t, arr) => arr.length ? `<h2 class="section-title">${t} <span class="contador" style="background:var(--cor-lavanda)">${arr.length}</span></h2><div class="list">${arr.map(l => lancItem(l, { data: true })).join('')}</div>` : '';
  const rotulo = entrada ? 'Falta receber' : x.orcado === null ? 'Sem orçado' : est ? 'Acima do orçado' : 'Disponível';
  const valor = entrada ? money(Math.max(0, (x.orcado || 0) - x.realizado)) : x.orcado === null ? money(x.realizado + x.previsto) : money(Math.abs(x.disponivel));
  return `${banners()}
    <div class="top">${backBtn(`#/mes/${mes}`)}<button class="btn pequeno" data-act="orcado" data-cat="${esc(catId)}" data-mes="${mes}">${ic('pencil')}${x.orcado === null ? 'Definir orçado' : 'Alterar orçado'}</button></div>
    <div class="row" style="justify-content:flex-start;margin-bottom:var(--esp-3)">${icCategoria(c)}<h1>${esc(c.nome)}</h1></div>
    ${seletorMes(mes, m => `#/mes/${m}/${esc(catId)}`)}
    <div class="card stack">
      <div class="row"><div><div class="label">${rotulo}</div><div class="num ${est ? 'neg' : ''}" style="font-size:var(--txt-numero-g);line-height:1.1">${valor}</div></div>
        ${est ? '<span class="badge est">estourou</span>' : ''}</div>
      ${x.orcado !== null ? barra(x.realizado, x.previsto, x.orcado) : ''}
      <div class="grid3">
        <div><div class="small muted">Orçado</div><div class="num">${x.orcado !== null ? money(x.orcado) : '—'}</div></div>
        <div><div class="small muted">${entrada ? 'Recebido' : 'Realizado'}</div><div class="num">${money(x.realizado)}</div></div>
        <div><div class="small muted">Previsto</div><div class="num">${money(x.previsto)}</div></div>
      </div>
      ${x.orcado === null && !entrada ? `<p class="small muted">${esc(c.nome)} não tem valor orçado em ${monthName(mes, false)}. Quer definir agora?</p>` : ''}
    </div>
    ${bloco('Para confirmar', pend)}${bloco('Previstos', prev)}${bloco(entrada ? 'Recebidos' : 'Realizados', conf)}
    ${!ls.length ? `<div class="vazio">${icCategoria(c)}<p>Nada lançado em ${esc(c.nome)} em ${monthName(mes, false)}.</p></div>` : ''}`;
}


// ---------- Pendentes ----------

// ---------- Mês ----------

// Resumo do mês: o que foi planejado, o que já aconteceu e o que ainda está previsto.

// ---------- Categoria no mês ----------

// ---------- Futuro: saldo estimado dia a dia, 12 meses ----------
function scrFuturo() {
  const p = M.projecaoDiaria(S);
  const meses = Object.keys(p.porMes);
  const fechamento = meses.map(mes => ({ mes, saldo: p.porMes[mes].saldoFim ?? 0 }));
  // Dias: só o que tem data. O aperto real é quando o orçado do dia a dia não cabe na folga do dia mais apertado.
  const menor = p.dias.reduce((a, d) => (d.saldo < a.saldo ? d : a), p.dias[0]);
  const negativos = p.dias.filter(d => d.saldo < 0);
  const apertos = meses.map(mes => {
    const pm = p.porMes[mes], ds = p.dias.filter(d => d.data.startsWith(mes));
    const m = ds.reduce((a, d) => (d.saldo < a.saldo ? d : a), ds[0]);
    return m && pm.livre && m.saldo >= 0 && m.saldo - pm.livre < 0 ? { mes, dia: m, livre: pm.livre } : null;
  }).filter(Boolean);
  let alerta;
  if (negativos.length) {
    const ini = negativos[0].data;
    let fim = ini;
    for (const d of p.dias.slice(p.dias.indexOf(negativos[0]))) { if (d.saldo < 0) fim = d.data; else break; }
    alerta = aviso('err', '', `Saldo negativo ${ini === fim ? `em ${fmtDate(ini)}` : `de ${fmtDate(ini)} a ${fmtDate(fim)}`}: chega a ${money(menor.saldo)}.`);
  } else if (apertos.length) {
    const a = apertos[0];
    alerta = aviso('warn', '', `Aperta em ${fmtDate(a.dia.data)}: ${money(a.dia.saldo)} na conta e ${money(a.livre)} de dia a dia ainda orçado em ${monthName(a.mes, false)}.`);
  } else {
    alerta = '';
  }
  const pior = fechamento.reduce((a, f) => (f.saldo < a.saldo ? f : a), fechamento[0]);
  const soOrcado = mes => !p.dias.some(d => d.data.startsWith(mes) && d.saldo < 0) && p.porMes[mes].livre > 0;
  const frase = pior.saldo < 0
    ? `Em ${monthName(pior.mes, false)}, deve faltar ${money(-pior.saldo)}${soOrcado(pior.mes) ? ' se gastar todo o orçado' : ''}.`
    : `O mês que fecha mais apertado é ${monthName(pior.mes, false)}, com ${money(pior.saldo)}.`;
  return `${banners()}
    <div class="top">${backBtn('#/inicio')}</div>
    <h1>Futuro</h1>
    <p class="apoio" style="margin:var(--esp-1) 0 var(--esp-2)">Saldo previsto, dia a dia e no fim de cada mês.</p>
    <p style="margin:0 0 var(--esp-3)">${ajudaBtn('futuro', 'Como é calculado')}</p>
    ${ajudaTxt('futuro', `<ul class="ajuda-lista">
      <li><b>Cada dia</b> mostra o saldo só com o que tem data marcada: salários, contas, parcelas e faturas.</li>
      <li><b>O que você orçou e ainda não gastou</b> (mercado, lazer…) não tem data. Por isso entra só no fim de cada mês, no "deve sobrar".</li>
      <li><b>Amarelo:</b> nesse dia, o saldo não cobre o que ainda falta gastar no mês. <b>Vermelho:</b> saldo negativo.</li></ul>`)}
    ${alerta}
    <div class="card stack">
      <h2>Fim de cada mês</h2>
      ${graficoFechamento(fechamento)}
      <p class="small muted">${frase} Toque num mês para ver os dias.</p>
    </div>
    <div class="meses-fut secao">${meses.map(mes => blocoMesFuturo(p, mes, apertos.find(a => a.mes === mes))).join('')}</div>
`;
}

// Gráfico do fim de cada mês (8.16, revisto em 29/10): sempre com o valor de cada mês à vista.
// Celular: barras horizontais, um mês por linha. Computador: barras verticais com o valor em cima.
function graficoFechamento(fs) {
  const maxPos = Math.max(0, ...fs.map(f => f.saldo));
  const maxNeg = Math.max(0, ...fs.map(f => -f.saldo));
  const total = maxPos + maxNeg || 1;
  const zero = (maxNeg / total) * 100; // posição do zero, da esquerda (horizontal) ou de baixo (vertical)
  const atual = monthOf(hoje());
  const curto = v => {
    const a = Math.abs(v), sinal = v < 0 ? '−' : '';
    return a >= 1000 ? `${sinal}${(a / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : `${sinal}${Math.round(a)}`;
  };
  const rotulo = f => `${cap(monthName(f.mes))}: ${f.saldo < 0 ? 'deve faltar' : 'deve sobrar'} ${money(Math.abs(f.saldo))}`;
  const mesCurto = f => monthShort(f.mes).split('/')[0];
  const horizontal = `<div class="grafico-h" role="list" aria-label="Saldo no fim de cada mês">${fs.map(f => {
    const w = (Math.abs(f.saldo) / total) * 100;
    const neg = f.saldo < 0;
    return `<button class="lin ${f.mes === atual ? 'atual' : ''}" role="listitem" data-act="ir-mes" data-mes="${f.mes}" aria-label="${rotulo(f)}">
      <span class="mes">${mesCurto(f)}${f.mes.slice(5) === '01' || f.mes === atual ? `<small>${f.mes.slice(2, 4)}</small>` : ''}</span>
      <span class="trilho"><span class="zero" style="left:${zero}%"></span><i class="${neg ? 'neg' : ''}" style="${neg ? `right:${100 - zero}%` : `left:${zero}%`};width:${w}%"></i></span>
      <span class="num ${neg ? 'neg' : ''}">${formatarReais(f.saldo, { inteiro: true })}</span></button>`;
  }).join('')}</div>`;
  const altPos = (maxPos / total) * 100, altNeg = zero;
  const vertical = `<div class="grafico" role="list" aria-label="Saldo no fim de cada mês">${fs.map(f => {
    const h = (Math.abs(f.saldo) / total) * 100;
    const neg = f.saldo < 0;
    return `<button class="col ${f.mes === atual ? 'atual' : ''}" role="listitem" data-act="ir-mes" data-mes="${f.mes}" aria-label="${rotulo(f)}">
      <span class="area cima" style="height:${altPos}%">${neg ? '' : `<i style="height:${(h / (altPos || 1)) * 100}%"><span class="val num">${curto(f.saldo)}</span></i>`}</span>
      <span class="area baixo" style="height:${altNeg}%">${neg ? `<i style="height:${(h / (altNeg || 1)) * 100}%"><span class="val num neg">${curto(f.saldo)}</span></i>` : ''}</span>
      <span class="mes">${mesCurto(f)}</span></button>`;
  }).join('')}</div>`;
  return horizontal + vertical;
}

function blocoMesFuturo(p, mes, aperto) {
  const pm = p.porMes[mes];
  const dias = p.dias.filter(d => d.data.startsWith(mes));
  if (!dias.length) return '';
  const fim = dias.at(-1);
  const hojeISO = hoje();
  const mostrar = dias.filter(d => d.movimentos.length || d.data === hojeISO || d === fim);
  // Cores: vermelho = saldo negativo; amarelo = o dia a dia ainda orçado do mês não cabe no saldo do dia.
  const cor = d => d.saldo < 0 ? 'negativo' : pm.livre && d.saldo - pm.livre < 0 ? 'apertado' : '';
  const linha = d => {
    const movs = d.movimentos.map(m => `<span class="mv"><span>${esc(m.descricao)}${m.atrasado ? ' <span class="badge pend">atrasado</span>' : ''}${m.tipo === 'fatura' && m.estimativa ? `<span class="s"> · ${money(m.lancado)} + ${money(m.estimativa)} estimado</span>` : ''}${m.tipo === 'fatura' && m.pago ? `<span class="s"> · ${money(m.pago)} já pago</span>` : ''}</span><span class="num ${m.valor > 0 ? 'pos' : ''}">${formatarReais(m.valor, { sinal: true })}</span></span>`).join('');
    return `<div class="item dia-fut ${cor(d)}">
      <span class="meio"><span class="t">${d.data === hojeISO ? 'Hoje' : rotuloDia(d.data)}</span>${movs ? `<span class="mvs">${movs}</span>` : ''}</span>
      <span class="r"><span class="num ${d.saldo < 0 ? 'neg' : ''}">${money(d.saldo)}</span></span></div>`;
  };
  const cats = pm.categorias || [];
  const catsTxt = cats.length ? cats.slice(0, 2).map(x => esc(x.categoria.nome)).join(', ') + (cats.length > 2 ? ` e mais ${cats.length - 2}` : '') : '';
  const fecho = `<div class="fecho-mes">
    <div class="fecho-top"><span>Como fecha ${monthName(mes, false)}</span>${ajudaBtn(`fecho-${mes}`)}</div>
    ${ajudaTxt(`fecho-${mes}`, `Começa pelo saldo em ${fmtDate(pm.fim)}, contando só o que tem data. Daí sai o que você orçou para ${monthName(mes, false)} e ainda não gastou${catsTxt ? ` (${catsTxt})` : ''}. O que sobra é o "deve sobrar", o mesmo número da tela inicial. Se gastar menos, sobra mais.`)}
    <div class="kv"><span>Saldo em ${fmtDate(pm.fim)}<span class="s">só o que tem data</span></span><span class="num">${money(pm.saldoDatado)}</span></div>
    ${pm.livre ? `<div class="kv"><span>Ainda a gastar<span class="s">orçado do mês · ${catsTxt}</span></span><span class="num">${formatarReais(-pm.livre)}</span></div>` : ''}
    <div class="kv total ${pm.saldoFim < 0 ? 'negativo' : ''}"><span>${pm.saldoFim < 0 ? 'Deve faltar' : 'Deve sobrar'}</span><span class="num">${money(Math.abs(pm.saldoFim))}</span></div>
  </div>`;
  const estado = dias.some(d => d.saldo < 0) || pm.saldoFim < 0 ? 'negativo' : aperto ? 'apertado' : '';
  if (!ui.futuroAbertos) ui.futuroAbertos = new Set([monthOf(hojeISO)]);
  const aberto = ui.futuroAbertos.has(mes);
  return `<details class="mes-fut ${estado}" id="mes-${mes}" data-mes="${mes}" ${aberto ? 'open' : ''}>
    <summary>
      <span class="meio"><span class="t">${cap(monthName(mes))}</span>${pm.livre ? `<span class="s">${pm.saldoFim < 0 && !dias.some(d => d.saldo < 0) ? `Falta só se gastar todo o orçado (${money(pm.livre)})` : `Já desconta ${money(pm.livre)} do orçado a gastar`}</span>` : ''}</span>
      <span class="r"><span class="small muted">${pm.saldoFim < 0 ? 'deve faltar' : 'deve sobrar'}</span><span class="num ${pm.saldoFim < 0 ? 'neg' : ''}">${money(Math.abs(pm.saldoFim))}</span></span>
      ${ic('chevron-down', 'seta')}
    </summary>
    <div class="corpo">
      <div class="list">${mostrar.map(linha).join('')}</div>
      ${fecho}
    </div>
  </details>`;
}

// ---------- Mais ----------
function scrMais() {
  const q = S.queue.length;
  const ir = (href, icone, t) => `<a class="item" href="${href}">${ic(icone)}<span class="meio"><span class="t">${t}</span></span>${ic('chevron-right')}</a>`;
  return `${banners()}
    <div class="top"><h1>Mais</h1></div>
    <div class="stack">
      <div class="card stack"><div class="label">Planilha conectada</div>
        <div><b>${esc(S.spreadsheet?.name || '')}</b><br><span class="small muted">Quem acessa é definido no compartilhamento do Google Drive.</span></div>
        <div class="small muted">${S.s.lastSync ? `Última sincronização: ${new Date(S.s.lastSync).toLocaleString('pt-BR')}` : 'Ainda não sincronizou'}${q ? ` · ${q} ${q === 1 ? 'alteração espera' : 'alterações esperam'} o envio` : ''}</div>
        <div class="btns">${sheetLink('Abrir no Google Drive')}<button class="btn" data-act="sync">${ic('refresh-cw')}Sincronizar agora</button></div>
      </div>
      <div class="list">
        ${ir('#/futuro', 'chart-no-axes-column', 'Futuro: saldo dia a dia')}
        ${ir('#/cartoes', 'credit-card', 'Cartões e faturas')}
        ${ir('#/categorias', 'tag', 'Categorias')}
        ${ir('#/saldo', 'sliders-horizontal', 'Ajustar saldo real')}
        ${ir('#/orcamentos', 'calendar-range', 'Orçamentos')}
        ${ir('#/compartilhar', 'user-round', 'Usar junto com alguém')}
        <button class="item" data-act="tutorial" data-passo="1">${ic('circle-help')}<span class="meio"><span class="t">Como o Oikon organiza o dinheiro</span><span class="s">Orçado, previsto, realizado e a previsão do mês</span></span>${ic('chevron-right')}</button>
        <button class="item" data-act="tutorial" data-passo="6">${ic('smartphone')}<span class="meio"><span class="t">Como usar no dia a dia</span><span class="s">Inclui como colocar na tela inicial do celular</span></span>${ic('chevron-right')}</button>
        ${B.acesso?.admin ? `<a class="item" href="#/admin">${ic('shield')}<span class="meio"><span class="t">Admin</span><span class="s">Quem pode usar o Oikon</span></span>${B.acesso.pendentes ? `<span class="badge pend">${B.acesso.pendentes} ${B.acesso.pendentes === 1 ? 'pedido' : 'pedidos'}</span>` : ''}${ic('chevron-right')}</a>` : ''}
      </div>
      <div class="card stack"><div class="label">Conta neste aparelho</div><div>${esc(S.user?.email || '')}</div>
        <button class="btn danger" data-act="logout">${ic('log-out')}Sair</button></div>
    </div>`;
}

// Explicação de como usar a mesma planilha com outra pessoa (primeiro acesso e Mais).
function conteudoCompartilhar() {
  const passo = (n, html) => `<li><span class="n">${n}</span><span>${html}</span></li>`;
  return `<div class="top"><h1>Usar junto com alguém</h1></div>
    <div class="stack">
      <p class="apoio">Duas ou mais pessoas podem cuidar do mesmo dinheiro da casa: o casal, quem divide o apartamento, a família.</p>
      <div class="card stack">
        <h2>Como funciona</h2>
        <ul class="passos simples">
          <li>Vocês usam <b>a mesma planilha</b>. O que um lança, o outro vê: mesmo saldo, mesmo orçamento, mesma previsão.</li>
          <li>Cada pessoa entra com <b>a própria conta Google</b>, e o Oikon mostra quem lançou cada item.</li>
          <li>Quem pode ver é decidido no <b>compartilhamento do Google Drive</b>. Para tirar o acesso de alguém, é só remover a pessoa de lá.</li>
          <li>Quem quiser organizar só o próprio dinheiro, separado, usa o Oikon com uma planilha própria: é só escolher <b>Criar planilha nova</b> no primeiro acesso.</li>
        </ul>
      </div>
      <div class="card stack">
        <h2>Como fazer</h2>
        <ol class="passos">
          ${passo(1, 'Abra a planilha no Google Drive.')}
          ${passo(2, 'Toque em <b>Compartilhar</b> e informe o e-mail Google da pessoa, com permissão de <b>Editor</b>.')}
          ${passo(3, 'A pessoa abre o Oikon, entra com a conta Google dela e escolhe <b>Abrir planilha compartilhada comigo</b>.')}
        </ol>
        ${sheetLink('Abrir a planilha no Google Drive')}
      </div>
      <p class="small muted">O e-mail da pessoa também precisa ser liberado por quem administra o Oikon.</p>
    </div>`;
}

function scrCompartilhar() {
  return `${banners()}<div class="top">${backBtn('#/mais')}</div>${conteudoCompartilhar()}`;
}

function sheetLink(label) {
  if (!S.spreadsheet) return '';
  if (DEMO) return '<p class="small muted">(No modo demonstração não há planilha real.)</p>';
  return `<a class="btn" target="_blank" rel="noopener" href="https://docs.google.com/spreadsheets/d/${esc(S.spreadsheet.id)}/edit">${label}</a>`;
}

// ---------- Leitura de fatura: já na fatura + ainda pode entrar = deve fechar em ----------
// Partes de uma fatura: já na fatura (confirmadas) + previsto (assinaturas/parcelas ainda não cobradas)
// + orçado ainda não gasto (só com a fatura aberta) = deve fechar em. Pagamentos antecipados abatem o que falta pagar.
function partesFatura(id) {
  const f = M.faturaInfoFromId(S, id);
  if (!f) return null;
  const c = M.cartao(S, f.cartao_id);
  const h = hoje();
  const itens = M.faturaItens(S, id);
  const conf = itens.filter(l => l.situacao !== 'previsto'), prev = itens.filter(l => l.situacao === 'previsto');
  const soma = arr => round2(arr.reduce((t, l) => t - M.sign(l) * l.valor, 0));
  const est = M.estimativaFatura(S, id);
  const p = { f, c, conf, prev, est, vConf: soma(conf), vPrev: soma(prev), vEst: round2(est.reduce((t, x) => t + x.valor, 0)), pago: M.pagoFatura(S, id) };
  p.total = round2(p.vConf + p.vPrev);
  p.deve = round2(p.total + p.vEst);
  p.falta = round2(Math.max(0, p.deve - p.pago));
  const inicio = inicioFatura(f, c);
  if (f.situacao === 'paga') p.st = { tipo: 'ok', curto: 'paga', rot: 'Pago', valor: p.total, texto: `Paga em ${fmtDate(f.data_pagamento)}` };
  else if (f.data_vencimento <= h && p.total > 0) p.st = { tipo: 'pend', curto: 'para confirmar', rot: 'A pagar', valor: p.falta, texto: `Venceu em ${fmtDate(f.data_vencimento)}. Confirme o pagamento.` };
  else if (f.data_fechamento <= h) p.st = { tipo: 'envio', curto: 'fechada', rot: 'A pagar', valor: p.falta, texto: `Fechou em ${fmtDate(f.data_fechamento)} · vence ${fmtDate(f.data_vencimento)}` };
  else if (inicio > h) p.st = { tipo: 'envio', curto: 'futura', rot: 'Deve fechar em', valor: p.deve, texto: `Compras a partir de ${fmtDate(inicio)} · fecha ${fmtDate(f.data_fechamento)}` };
  else p.st = { tipo: 'prev', curto: 'aberta', rot: 'Deve fechar em', valor: p.deve, texto: `Fecha em ${fmtDate(f.data_fechamento)} · vence ${fmtDate(f.data_vencimento)}` };
  p.aberta = p.st.curto === 'aberta' || p.st.curto === 'futura';
  // Com pagamento antecipado, o número principal é o que falta pagar (é o que o banco mostra).
  if (p.aberta && p.pago) { p.st.rot = 'Falta pagar'; p.st.valor = p.falta; }
  return p;
}

// Barra em três tons: já na fatura (cheio), previsto (médio), orçado não gasto (hachurado).
function barraFatura(p) {
  if (!p.aberta || p.deve <= 0) return '';
  const w = v => `${Math.max(0, (v / p.deve) * 100)}%`;
  return `<span class="fat-barra" aria-hidden="true"><i class="a" style="width:${w(p.vConf)}"></i><i class="b" style="width:${w(p.vPrev)}"></i><i class="c" style="width:${w(p.vEst)}"></i></span>`;
}

function valorFatura(p) {
  return `<span class="fat-valor"><span class="small muted">${p.st.rot}</span><span class="big num">${money(p.st.valor)}</span></span>`;
}

// A conta da fatura, linha a linha (só no painel da fatura).
function contaFatura(p) {
  const n = (k, rot, sub, v, cls = '') => `<div class="fat-k ${cls}">${k ? `<span class="sw ${k}" aria-hidden="true"></span>` : '<span></span>'}<span class="t">${rot}${sub ? `<span>${sub}</span>` : ''}</span><span class="num">${v}</span></div>`;
  const qt = (x, um, varios) => `${x} ${x === 1 ? um : varios}`;
  const nomes = p.est.map(x => esc(x.categoria.nome));
  const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0] || '';
  let h = n('a', 'Já na fatura', p.conf.length ? qt(p.conf.length, 'compra confirmada', 'compras confirmadas') : 'nenhuma compra ainda', money(p.vConf));
  if (p.prev.length) h += n('b', 'Previsto', `${qt(p.prev.length, 'lançamento que ainda vai cair', 'lançamentos que ainda vão cair')}`, money(p.vPrev));
  if (p.aberta && p.vEst) h += n('c', 'Orçado ainda não gasto', `${lista}, ${p.est.length === 1 ? 'pago' : 'pagos'} neste cartão`, money(p.vEst));
  h += n('', p.aberta ? 'Deve fechar em' : p.st.curto === 'paga' ? 'Valor da fatura' : 'Valor da fatura', '', money(p.aberta ? p.deve : p.total), 'total');
  if (p.pago && p.st.curto !== 'paga') {
    h += n('', 'Já pago antes', 'pagamento antecipado', formatarReais(-p.pago), 'pago');
    h += n('', 'Falta pagar', '', money(p.falta), 'total');
  }
  return `<div class="fat-conta">${h}</div>`;
}

function scrCartoes() {
  const cs = M.cartoes(S, true);
  return `${banners()}
    <div class="top">${backBtn('#/mais')}</div>
    <h1 style="margin-bottom:var(--esp-4)">Cartões e faturas</h1>
    <div class="stack">
      ${cs.length ? cs.map(c => {
        const f = M.faturasDoCartao(S, c.id).find(x => x.situacao !== 'paga' && (x.previsao > 0 || x.total > 0));
        const p = f && partesFatura(f.id);
        return `<a class="card fat-card" href="#/cartao/${esc(c.id)}">
          <span class="fat-top"><span><h2>${esc(c.nome)}${c.ativo ? '' : ' <span class="badge envio">fora de uso</span>'}</h2>
            <span class="small muted">${p ? `Fatura de ${monthName(p.f.mes, false)} · vence ${fmtDate(p.f.data_vencimento)}` : `${esc(c.titular)} · fecha dia ${c.dia_fechamento} · vence dia ${c.dia_vencimento}`}</span></span>
            ${p ? `<span class="badge ${p.st.tipo}">${p.st.curto}</span>` : ic('chevron-right')}</span>
          ${p ? `${valorFatura(p)}${barraFatura(p)}<span class="small muted">${p.aberta ? (p.pago ? `Deve fechar em ${money(p.deve)} · ${money(p.pago)} já pago` : `${money(p.vConf)} já na fatura · fecha em ${fmtDate(p.f.data_fechamento)}`) : p.st.texto}</span>` : '<span class="small muted">Nenhuma fatura aberta.</span>'}
        </a>`;
      }).join('') : `<div class="vazio">${ic('credit-card')}<p>Nenhum cartão cadastrado. Gastos no cartão precisam dele para saber em qual fatura e mês contam.</p></div>`}
      ${cs.length && !ui.novoCartao ? `<div class="add-centro"><button class="btn" data-act="novo-cartao">${ic('plus')}Adicionar cartão</button></div>` : ''}
      ${ui.novoCartao || !cs.length ? cardForm(null, 'cartao').replace('<h2>Novo cartão</h2>', `<div class="row"><h2>Novo cartão</h2>${cs.length ? `<button type="button" class="btn link" data-act="novo-cartao">Cancelar</button>` : ''}</div>`) : ''}
    </div>`;
}

function scrCartao(id) {
  const c = M.cartao(S, id);
  if (!c) return `<div class="top">${backBtn('#/cartoes')}</div><p>Cartão não encontrado.</p>`;
  const todas = M.faturasDoCartao(S, id);
  // Ordem cronológica. Das pagas, mostra só as duas mais recentes; as anteriores ficam atrás de um link.
  const pagas = todas.filter(f => f.situacao === 'paga');
  const ocultas = ui.faturasAntigas === id ? [] : pagas.slice(0, Math.max(0, pagas.length - 2));
  // Das futuras (depois da aberta), mostra só as duas próximas; as demais ficam atrás de um link.
  const h0 = hoje();
  const futuras = todas.filter(f => f.situacao !== 'paga' && f.data_fechamento > h0);
  const futOcultas = ui.faturasFuturas === id ? [] : futuras.slice(3);
  const fats = todas.filter(f => !ocultas.includes(f) && !futOcultas.includes(f));
  const cats = M.categoriasDoCartao(S, id);
  return `${banners()}
    <div class="top">${backBtn('#/cartoes')}</div>
    <h1>${esc(c.nome)}${c.ativo ? '' : ' <span class="badge envio">fora de uso</span>'}</h1>
    <p class="small muted" style="margin-top:var(--esp-1)">Fecha dia ${c.dia_fechamento} · vence dia ${c.dia_vencimento}</p>
    <h2 class="section-title">Faturas</h2>
    ${ocultas.length ? `<button class="btn link" data-act="faturas-antigas" data-id="${esc(id)}">Ver faturas anteriores (${ocultas.length})</button>` : ''}
    ${fats.length ? `<div class="list">${fats.map(f => { const p = partesFatura(f.id); return `<button class="item fat-item" data-act="fatura" data-id="${esc(f.id)}">
        <span class="meio"><span class="t">${cap(monthName(f.mes, false))} <span class="badge ${p.st.tipo}">${p.st.curto}</span></span><span class="s">${p.st.curto === 'paga' ? p.st.texto : `fecha ${fmtDate(f.data_fechamento)} · vence ${fmtDate(f.data_vencimento)}`}</span></span>
        <span class="r"><span class="small muted">${p.st.rot}</span><span class="num">${money(p.st.valor)}</span></span>${ic('chevron-right')}</button>`; }).join('')}</div>` : `<div class="vazio">${ic('credit-card')}<p>Nenhuma compra neste cartão ainda.</p></div>`}
    ${futOcultas.length ? `<button class="btn link" data-act="faturas-futuras" data-id="${esc(id)}">Ver mais ${futOcultas.length} faturas futuras</button>` : ''}
    ${cats.length ? `<p class="small muted" style="margin-top:var(--esp-3)">Categorias pagas neste cartão: ${cats.map(x => esc(x.nome)).join(', ')}.</p>` : ''}
    <div class="secao">${ui.editCartao === id ? cardForm(c, 'cartao') : dadosCartao(c)}</div>`;
}

function scrCategorias() {
  const TIPO = { saida: 'Saída', entrada: 'Entrada', investimento: 'Investimento' };
  const grupo = (tipo, titulo) => {
    const cs = M.categorias(S, { tipo, todas: true }).filter(c => !c.sistema);
    return `<h2 class="section-title">${titulo}</h2><div class="list">${cs.map(c => `<button class="item" data-act="categoria" data-id="${esc(c.id)}">${icCategoria(c)}
      <span class="meio"><span class="t">${esc(c.nome)} <span class="badge prev">${TIPO[c.tipo]}</span>${c.arquivada ? ' <span class="badge envio">arquivada</span>' : ''}</span>
      <span class="s">${formaPrevistaNome(c) ? `pago em ${esc(formaPrevistaNome(c))} · ` : ''}${esc(S.get('Palavras').filter(p => p.categoria_id === c.id).map(p => p.palavra).slice(0, 6).join(', ') || 'sem palavras')}</span></span>${ic('chevron-right')}</button>`).join('') || '<p class="apoio">Nenhuma.</p>'}</div>`;
  };
  return `${banners()}
    <div class="top">${backBtn('#/mais')}<button class="btn primary" data-act="categoria" data-id="">${ic('plus')}Nova categoria</button></div>
    <h1>Categorias</h1>
    <p class="apoio" style="margin-top:var(--esp-2)">Palavras sugerem a categoria ao lançar. ${ajudaBtn('palavras')}</p>
    ${ajudaTxt('palavras', 'Quando você escreve "mercado 150", o app procura "mercado" nas palavras das categorias. Elas também são aprendidas: cada correção ensina o app para a próxima vez.')}
    ${grupo('saida', 'Saídas')}${grupo('investimento', 'Investimentos')}${grupo('entrada', 'Entradas')}`;
}

function scrSaldo() {
  const saldo = M.saldoAtual(S);
  const pend = M.pendentes(S, hoje(), { cartao: false }).filter(p => p.kind === 'lanc');
  return `${banners()}
    <div class="top">${backBtn('#/inicio')}</div>
    <h1>Ajustar saldo</h1>
    <form class="stack" data-form="ajuste" style="margin-top:var(--esp-4)">
      <div class="card metrica"><span class="label">Saldo atual no Oikon</span><span class="big num">${money(saldo)}</span></div>
      ${campoValor('real', 'Quanto tem na conta hoje', '', true)}
      <p class="small muted">A diferença vira um Ajuste de saldo. ${ajudaBtn('ajuste')}</p>
      ${ajudaTxt('ajuste', 'O app cria um lançamento "Ajuste de saldo", na categoria Ajustes, com a data de hoje, para o saldo do app bater com o da conta. Ele não conta em nenhum orçado.')}
      ${pend.length ? aviso('warn', '', `${pend.length} para confirmar antes de ajustar. <a href="#/pendentes">Ver</a>`) : ''}
      <button class="btn primary">Ajustar saldo</button>
    </form>`;
}

// Campo de valor (8.13): Outfit, alinhado à direita, prefixo R$, teclado numérico.
function campoValor(nome, rotulo, valor = '', obrigatorio = false, extra = '') {
  return `<label class="field valor ${extra}"><span>${rotulo}</span><span class="caixa"><input name="${nome}" inputmode="decimal" placeholder="0,00" value="${valor !== null && valor !== undefined && valor !== '' ? esc(typeof valor === 'number' ? valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(valor).replace('.', ',')) : ''}" ${obrigatorio ? 'required' : ''}></span></label>`;
}

// ---------- Cartões ----------
// Dados do cartão só para leitura; o formulário abre ao tocar em Editar.
function dadosCartao(c) {
  const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
  return `<div class="card stack dados-cartao">
    <div class="row"><h2>Dados do cartão</h2><button class="btn pequeno" data-act="editar-cartao" data-id="${esc(c.id)}">${ic('pencil')}Editar</button></div>
    <div class="calc">${kv('Titular', esc(c.titular || '—'))}${kv('Fecha', `dia ${c.dia_fechamento}`)}${kv('Vence', `dia ${c.dia_vencimento}`)}${kv('Situação', c.ativo ? 'Em uso' : 'Fora de uso')}</div>
  </div>`;
}

function cardForm(c, formName) {
  return `<form class="card stack" data-form="${formName}">
    ${c ? `<div class="row"><h2>Editar cartão</h2><button type="button" class="btn link" data-act="editar-cartao" data-id="">Cancelar</button></div>` : '<h2>Novo cartão</h2>'}
    ${c ? `<input type="hidden" name="id" value="${esc(c.id)}">` : ''}
    <label class="field"><span>Nome</span><input name="nome" required placeholder="Ex.: Nubank Dener" value="${esc(c?.nome || '')}"><span class="hint">Do jeito que você escreve ao lançar.</span></label>
    <label class="field"><span>Titular</span><input name="titular" required value="${esc(c?.titular || '')}"></label>
    <div class="grid2">
      <label class="field"><span>Dia de fechamento</span><input name="fech" type="number" min="1" max="31" required value="${c?.dia_fechamento ?? ''}"></label>
      <label class="field"><span>Dia de vencimento</span><input name="venc" type="number" min="1" max="31" required value="${c?.dia_vencimento ?? ''}"></label>
    </div>
    <p class="small muted">Compras a partir do fechamento vão para a fatura seguinte.</p>
    ${c ? `<label class="check"><input type="checkbox" name="ativo" ${c.ativo ? 'checked' : ''}> Cartão em uso</label><span class="small muted">Desligado, o cartão some das opções ao lançar.</span>` : ''}
    <button class="btn primary">${c ? 'Salvar' : 'Adicionar cartão'}</button>
  </form>`;
}



// ---------- Categorias ----------

function formaPrevistaNome(c) {
  const fp = M.formaPrevista(S, c.id);
  if (!fp) return '';
  return fp.forma === 'cartao' ? (M.cartao(S, fp.cartao_id)?.nome || '') : M.formaNome(fp.forma);
}

// ---------- Ajustar saldo ----------

// ---------- Painéis (lançamento, edição, orçado, fatura, categoria) ----------
function openModal(m) { ui.modal = m; renderModal(); }
function closeModal() { ui.modal = null; renderModal(); }
// Fechar sem salvar: se o painel foi aberto a partir de um novo lançamento, volta para ele.
function fecharPainel() { const v = ui.modal?.voltar; if (v) openModal(v); else closeModal(); }

function renderModal() {
  const m = ui.modal;
  const el = $('#modal');
  if (!m) {
    // Fecha com uma saída curta (desce e some), como os painéis do sistema.
    const bg = el.firstElementChild;
    document.body.style.overflow = '';
    if (bg && !bg.classList.contains('saindo') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bg.classList.add('saindo');
      setTimeout(() => { if (!ui.modal && bg.isConnected) el.innerHTML = ''; }, 180);
    } else if (!bg?.classList.contains('saindo')) el.innerHTML = '';
    return;
  }
  let html = '';
  if (m.type === 'novo') html = interpretacao(m);
  else if (m.type === 'editar') html = draftForm(m);
  else if (m.type === 'excluir') html = excluirPanel(m);
  else if (m.type === 'orcado') html = orcadoPanel(m);
  else if (m.type === 'fatura') html = faturaPanel(m);
  else if (m.type === 'categoria') html = categoriaPanel(m);
  else if (m.type === 'confirmar') html = confirmPanel(m);
  else if (m.type === 'composicao') html = composicaoPanel();
  else if (m.type === 'tutorial') html = tutorialPanel(m);
  const novo = !el.firstChild || el.firstElementChild.classList.contains('saindo');
  el.innerHTML = `<div class="modal-bg" data-act="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="mh-t" ${novo ? '' : 'style="animation:none"'}>${html}</div></div>`;
  if (!novo) el.querySelector('.modal-bg').style.animation = 'none';
  document.body.style.overflow = 'hidden';
  // Foco só ao abrir o painel ou um campo, nunca a cada redesenho (não rouba o clique da pessoa).
  if (novo || m._focar) {
    // Sem campo para focar, o foco vai para o título (leitor de tela anuncia o painel; sem anel no botão de fechar).
    const t = el.querySelector('#mh-t'); if (t) t.setAttribute('tabindex', '-1');
    const f = el.querySelector('[data-foco], [autofocus]') || t || el.querySelector('.x');
    if (f) f.focus({ preventScroll: true });
    const caixa = el.querySelector('.modal'); if (caixa) caixa.scrollTop = 0;
    m._focar = false;
  }
}

const head = title => `<div class="mh"><h2 id="mh-t">${title}</h2><button class="x" data-act="close" aria-label="Fechar">${ic('x')}</button></div>`;

// Interpretação do lançamento (8.3): o que o app entendeu, em chips editáveis, antes de salvar.
function interpretacao(m) {
  const d = m.d;
  const e = m.errors || {};
  const cat = d.categoria_id === M.FORA ? { id: M.FORA, nome: 'Fora do orçamento' } : M.categoria(S, d.categoria_id);
  const card = d.forma === 'cartao' ? M.cartao(S, d.cartao_id) : null;
  const precisaCartao = d.forma === 'cartao' && !d.cartao_id;
  const fprev = faturaPreview(d);
  const mes = mesDoDraft(d);
  const needOrc = M.precisaOrcado(S, d.categoria_id, mes);
  const aberto = m.aberto !== undefined ? m.aberto
    : !(d.valor > 0) ? 'valor' : !d.categoria_id ? 'categoria' : precisaCartao ? 'forma' : null;
  const fatId = d.fatura_id || (fprev && fprev.id) || '';
  const fatMes = fatId ? (M.faturaInfoFromId(S, fatId)?.mes || mes) : mes;
  const REP = { unica: 'Só desta vez', parcelada: `${d.vezes || 2} parcelas`, mensal: d.vezes ? `${d.vezes} meses` : 'Todo mês', anual: d.vezes ? `${d.vezes} anos` : 'Todo ano' };
  const TIPOS = { saida: 'Saída', entrada: 'Entrada', investimento: 'Investimento' };
  const chip = (campo, rotulo, falta = false) => `<button type="button" class="chip ed ${falta ? 'falta' : ''} ${aberto === campo ? 'aberto' : ''}" data-act="abrir" data-campo="${campo}" aria-expanded="${aberto === campo}">${rotulo}${falta ? '' : ic('pencil')}</button>`;
  const oculto = (n, v) => `<input type="hidden" name="${n}" value="${esc(v ?? '')}">`;
  // Campos fechados vão escondidos, para o formulário sempre ter tudo.
  const campos = {
    valor: () => `${campoValor('valor', d.repeticao === 'parcelada' ? 'Valor total' : 'Valor', d.valor, false, e.valor ? 'err' : '').replace('<input ', '<input data-foco ')}${e.valor ? `<span class="error" role="alert">${e.valor}</span>` : ''}
      <label class="field"><span>Descrição</span><input name="descricao" value="${esc(d.descricao || '')}"></label>`,
    tipo: () => `<div class="seg" role="radiogroup" aria-label="Tipo">${Object.entries(TIPOS).map(([v, l]) => `<label><input type="radio" name="tipo" value="${v}" ${d.tipo === v ? 'checked' : ''} data-change>${l}</label>`).join('')}</div>`,
    categoria: () => {
      const cats = M.categorias(S, { tipo: d.tipo }).filter(c => !c.sistema || (c.id === d.categoria_id && c.id !== M.FORA));
      return `<label class="field ${e.categoria ? 'err' : ''}"><span>Categoria</span>
        <select name="categoria_id" data-change data-foco><option value="">Escolha a categoria</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === d.categoria_id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}<option value="__nova" ${d.criandoCat ? 'selected' : ''}>+ Criar nova categoria…</option>${d.tipo === 'saida' ? `<optgroup label="Sem categoria"><option value="${M.FORA}" ${d.categoria_id === M.FORA ? 'selected' : ''}>Fora do orçamento (sem orçado)</option></optgroup>` : ''}</select>
        ${d.criandoCat ? '' : e.categoria ? `<span class="error" role="alert">${e.categoria}</span>` : !d.categoria_id ? `<span class="hint">${d.descricao ? `Não reconheci "${esc(d.descricao.toLowerCase())}". Qual é a categoria? (Vou lembrar da próxima vez.)` : 'Qual é a categoria?'}</span>` : ''}</label>
        ${novaCategoriaCampo(d)}
        ${d.tipo === 'saida' && d.categoria_id !== M.FORA && !d.criandoCat ? `<button type="button" class="btn link" data-act="fora" style="align-self:flex-start">Não se encaixa em nenhuma? Lançar fora do orçamento</button>` : ''}`;
    },
    forma: () => {
      const formas = [...M.FORMAS.filter(f => f.id !== 'cartao').map(f => [f.id, f.nome]), ...(d.tipo === 'entrada' ? [] : M.cartoes(S).map(c => [`cartao:${c.id}`, `Cartão · ${c.nome}`]))];
      if (d.forma === 'ajuste') formas.push(['ajuste', 'Ajuste']);
      const val = d.forma === 'cartao' ? `cartao:${d.cartao_id || ''}` : d.forma;
      return `<label class="field ${e.forma ? 'err' : ''}"><span>Pagamento</span>
        <select name="forma" data-change data-foco>${precisaCartao ? '<option value="cartao:" selected>Escolha o cartão</option>' : ''}${formas.map(([v, l]) => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        ${e.forma ? `<span class="error" role="alert">${e.forma}</span>` : d.cartoesAmbiguos && precisaCartao ? '<span class="hint">Há mais de um cartão com esse nome. Escolha qual.</span>' : ''}</label>`;
    },
    data: () => `<label class="field"><span>${d.forma === 'cartao' ? 'Data da compra' : 'Data'}</span><input type="date" name="data" value="${esc(d.data)}" data-change data-foco></label>`,
    fatura: () => {
      const base = fprev ? fprev.mes : fatMes;
      return `<label class="field"><span>Fatura</span><select name="fatura_id" data-change data-foco>${[-1, 0, 1, 2].map(k => {
        const mm = addMonthKey(base, k); const fid = `${d.cartao_id}_${mm}`;
        return `<option value="${fid}" ${fatId === fid ? 'selected' : ''}>${cap(monthName(mm))}${k === 0 ? ' (calculada)' : ''}</option>`;
      }).join('')}</select><span class="hint">A compra conta no orçamento do mês da fatura.</span></label>`;
    },
    repeticao: () => `<div class="grid2">
      <label class="field"><span>Repetição</span><select name="repeticao" data-change data-foco>${[['unica', 'Só desta vez'], ['parcelada', 'Parcelada'], ['mensal', 'Todo mês'], ['anual', 'Todo ano']].map(([v, l]) => `<option value="${v}" ${d.repeticao === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${d.repeticao !== 'unica' ? `<label class="field ${e.vezes ? 'err' : ''}"><span>${d.repeticao === 'parcelada' ? 'Parcelas' : 'Quantas vezes'}</span><input name="vezes" type="number" min="${d.repeticao === 'parcelada' ? 2 : 1}" max="120" value="${d.vezes ?? ''}" placeholder="${d.repeticao === 'parcelada' ? '2' : 'sem fim'}" data-change>${e.vezes ? `<span class="error" role="alert">${e.vezes}</span>` : ''}</label>` : '<span></span>'}
    </div>`,
  };
  const escondidos = {
    valor: () => oculto('valor', d.valor !== null && d.valor !== undefined ? String(d.valor).replace('.', ',') : '') + oculto('descricao', d.descricao),
    tipo: () => oculto('tipo', d.tipo),
    categoria: () => oculto('categoria_id', d.categoria_id),
    forma: () => oculto('forma', d.forma === 'cartao' ? `cartao:${d.cartao_id || ''}` : d.forma),
    data: () => oculto('data', d.data),
    fatura: () => (card ? oculto('fatura_id', fatId) : ''),
    repeticao: () => oculto('repeticao', d.repeticao) + (d.repeticao !== 'unica' ? oculto('vezes', d.vezes ?? '') : ''),
  };
  const dataRot = d.data === hoje() ? 'Hoje' : d.data === addDays(hoje(), -1) ? 'Ontem' : fmtDate(d.data);
  const chips = [
    chip('tipo', TIPOS[d.tipo]),
    d.categoria_id === M.FORA ? chip('categoria', 'Fora do orçamento') : cat ? chip('categoria', esc(cat.nome)) : chip('categoria', 'Escolher categoria', true),
    precisaCartao ? chip('forma', 'Escolher o cartão', true) : chip('forma', esc(card ? card.nome : M.formaNome(d.forma))),
    chip('data', dataRot),
    card ? chip('fatura', `Fatura de ${monthName(fatMes, false)}`) : '',
    chip('repeticao', REP[d.repeticao] || 'Só desta vez'),
  ].join('');
  return `${head('Confira o lançamento')}
    <form class="stack interp" data-form="draft" novalidate>
      <div>
        <button type="button" class="valor-t num" data-act="abrir" data-campo="valor" aria-label="Alterar valor e descrição">${d.valor > 0 ? money(d.valor) : 'R$ —'}</button>
        <div class="desc-t">${esc(d.descricao || cat?.nome || 'Lançamento')}${d.repeticao === 'parcelada' && d.vezes && d.valor ? ` · ${d.vezes}× de ${money(round2(d.valor / d.vezes))}` : ''}</div>
      </div>
      <div class="chips">${chips}</div>
      ${aberto && campos[aberto] ? `<div class="stack">${campos[aberto]()}</div>` : ''}
      ${Object.keys(escondidos).filter(k => k !== aberto).map(k => escondidos[k]()).join('')}
      ${avisoCategoria(d, mes)}
      ${needOrc ? `<div class="card alert stack"><b>${esc(cat?.nome || '')} não tem valor orçado em ${monthName(mes, false)}. Quer definir agora?</b>
        <span class="small">Todo gasto precisa de orçado na categoria. O orçado não muda o saldo, só a previsão.</span>
        ${campoValor('orcado_valor', `Orçado de ${monthName(mes, false)}`, d.orcado_valor, false, e.orcado ? 'err' : '')}${e.orcado ? `<span class="error" role="alert">${e.orcado}</span>` : ''}</div>` : ''}
      ${avisoPrevisto(m)}
      <div class="btns col">
        <button class="btn primary block" name="acao" value="salvar">Confirmar</button>
        <button type="button" class="btn link" data-act="close">Cancelar</button>
      </div>
    </form>`;
}

// Edição de lançamento repetido: só este ou este e os próximos previstos da série.
function alcanceSerie(m, rec) {
  if (!rec) return '';
  const prox = M.proximasDaSerie(S, m.orig);
  if (!prox.length) return '';
  const parc = rec.repeticao === 'parcelada';
  const ultimo = prox.at(-1);
  const d = m.d;
  return `<div class="card info stack alcance" role="radiogroup" aria-labelledby="alcance-t"><span class="rotulo" id="alcance-t">Aplicar a alteração em</span>
    <label class="check"><input type="radio" name="alcance" value="esta" ${d.alcance !== 'proximas' ? 'checked' : ''}> Só ${parc ? 'nesta parcela' : 'neste'} (${fmtDate(m.orig.data)})</label>
    <label class="check"><input type="radio" name="alcance" value="proximas" ${d.alcance === 'proximas' ? 'checked' : ''}> ${parc ? 'Nesta e nas próximas parcelas' : 'Neste e nos próximos'} (mais ${prox.length}, até ${monthShort(ultimo.mes_orcamento || monthOf(ultimo.data))})</label>
    <span class="small muted">Confirmados não mudam. ${ajudaBtn('alcance')}</span>${ajudaTxt('alcance', 'Nos próximos mudam valor, descrição, categoria, pagamento e o dia do mês. O orçado acompanha quando era igual ao valor antigo.')}</div>`;
}

// Criar categoria sem sair do lançamento: nome + botão Criar. O orçado do mês é pedido logo abaixo, como sempre.
function novaCategoriaCampo(d) {
  if (!d.criandoCat) return '';
  const tipo = { saida: 'saída', entrada: 'entrada', investimento: 'investimento' }[d.tipo] || 'saída';
  const sug = d.novaCatNome ?? (d.descricao ? d.descricao.charAt(0).toUpperCase() + d.descricao.slice(1) : '');
  return `<div class="card info stack nova-cat">
    <label class="field"><span>Nome da nova categoria de ${tipo}</span><input name="nova_cat" value="${esc(sug)}" placeholder="Ex.: Barbeiro" data-foco maxlength="40"></label>
    <div class="btns"><button type="button" class="btn" data-act="cancelar-nova-cat">Cancelar</button><button type="button" class="btn primary" data-act="criar-cat">Criar categoria</button></div>
    <span class="small muted">Depois dá para trocar o ícone, as palavras e o cartão previsto em Mais › Categorias.</span>
  </div>`;
}

// Previsto parecido com o novo lançamento: só avisa e oferece abrir o previsto (não confirma nada sozinho).
function avisoPrevisto(m) {
  if (m.type !== 'novo' || !m.dup) return '';
  const p = m.dup;
  return `<div class="alertas"><button type="button" class="alerta" data-act="abrir-previsto">${ic('clock')}<span class="txt">Já existe <b>${esc(p.descricao)}</b> previsto para ${fmtDate(p.data)}. É o mesmo? Abra para confirmar.</span><span class="num">${money(p.valor)}</span>${ic('chevron-right', 'seta')}</button></div>`;
}

// Retorno da categoria antes de salvar (R9, R10): como ela fica com este lançamento.
function avisoCategoria(d, mes) {
  if (d.categoria_id === M.FORA) return aviso('', '', 'Fora do orçamento: sai do saldo, sem categoria nem orçado.');
  const c = M.categoria(S, d.categoria_id);
  if (!c || c.sistema || !(d.valor > 0)) return '';
  const x = M.catMes(S, c.id, mes);
  const orc = x.orcado ?? parseMoney(d.orcado_valor);
  if (orc === null || orc === undefined) return '';
  // Parcelado: no mês conta só a parcela (as outras entram no orçado dos meses seguintes).
  const parcelado = d.repeticao === 'parcelada' && d.vezes > 1;
  const valorMes = parcelado ? round2(d.valor / d.vezes) : d.valor;
  // Editando: o próprio lançamento já está somado no mês; não conta duas vezes.
  const orig = d.id ? S.find('Lancamentos', d.id) : null;
  const jaConta = orig && orig.categoria_id === c.id && orig.mes_orcamento === mes ? orig.valor : 0;
  const usado = round2(x.realizado + x.previsto - jaConta + valorMes);
  const mesTxt = monthName(mes, false);
  const nota = parcelado ? ` Conta só a 1ª parcela, de ${money(valorMes)}; as outras entram nos meses seguintes.` : '';
  if (c.tipo === 'entrada') return aviso('ok', '', `${esc(c.nome)}: ${money(usado)} de ${money(orc)} previstos em ${mesTxt}.`);
  const resto = round2(orc - usado);
  if (resto < 0) return aviso('err', '', `${esc(c.nome)} vai passar ${money(-resto)} do orçado em ${mesTxt}.${nota}`);
  if (orc > 0 && usado / orc >= 0.8) return aviso('warn', '', `${esc(c.nome)} fica perto do limite: sobram ${money(resto)} em ${mesTxt}.${nota}`);
  return aviso('', '', `${esc(c.nome)}: ${money(usado)} de ${money(orc)} usados em ${mesTxt}.${nota}`);
}

function salvarDraft(m, acao) {
  const d = m.d;
  if (d.categoria_id === M.FORA) M.garantirFora(S);
  if (!d.descricao) d.descricao = M.categoria(S, d.categoria_id)?.nome || 'Lançamento';
  const mes = mesDoDraft(d);
  if (M.precisaOrcado(S, d.categoria_id, mes)) M.setOrcado(S, d.categoria_id, mes, parseMoney(d.orcado_valor), false);
  let salvo;
  if (m.type === 'editar') {
    const situacao = acao === 'confirmar' ? 'confirmado' : acao === 'manter' ? 'previsto' : m.orig.situacao;
    if (d.alcance === 'proximas' && m.orig.recorrencia_id) {
      const r = M.salvarEdicaoSerie(S, m.orig, { ...d, situacao });
      salvo = r.salvo; m.alteradas = r.alteradas;
    } else salvo = M.salvarEdicao(S, m.orig, { ...d, situacao });
  } else {
    salvo = M.salvarNovo(S, d)[0];
  }
  closeModal();
  if (m.type === 'novo' || m.voltar) { const i = $('#cmp'); if (i) { i.value = ''; i.form.querySelector('button').disabled = true; } }
  toast(m.type === 'editar' ? (m.alteradas ? `Alterado neste e em mais ${m.alteradas} ${m.alteradas === 1 ? 'lançamento' : 'lançamentos'}.` : 'Alterações salvas.') : textoAnotado(salvo, d));
}

// Textos da seção 11.2 do design system.
function textoAnotado(l, d) {
  if (!l) return 'Anotado.';
  const desc = String(l.descricao || '').toLowerCase();
  const card = l.cartao_id ? M.cartao(S, l.cartao_id) : null;
  if (card) return `Anotado na fatura de ${monthName(l.mes_orcamento, false)} do ${card.nome}.`;
  const prev = l.situacao === 'previsto' ? `, previsto para ${fmtDate(l.data)}` : '';
  if (l.tipo === 'entrada') return `${prev ? 'Anotado' : 'Entrou'}: ${desc}, ${money(l.valor)}${prev}.`;
  const onde = { pix: 'no Pix', debito: 'no débito', dinheiro: 'em dinheiro', boleto: 'no boleto' }[l.forma] || '';
  const vezes = d && d.repeticao === 'parcelada' ? ` em ${d.vezes} vezes` : '';
  return `Anotado: ${desc}, ${money(l.valor)}${onde ? ' ' + onde : ''}${vezes}${prev}.`;
}

function excluirPanel(m) {
  const l = S.find('Lancamentos', m.id);
  if (!l) return head('Excluir') + '<p>Lançamento não encontrado.</p>';
  const rec = l.recorrencia_id ? S.find('Recorrencias', l.recorrencia_id) : null;
  return `${head('Excluir este lançamento?')}
    <form class="stack" data-form="excluir">
      <input type="hidden" name="id" value="${esc(l.id)}">
      <p><b>${esc(l.descricao)}</b> · <span class="num">${money(l.valor)}</span> · ${fmtDate(l.data)}</p>
      ${rec ? `<div class="stack">
        <label class="check"><input type="radio" name="alcance" value="esta" checked> Só esta ${rec.repeticao === 'parcelada' ? 'parcela' : 'vez'} (${fmtDate(l.data)})</label>
        <label class="check"><input type="radio" name="alcance" value="proximas"> Esta e as próximas${rec.total_ocorrencias ? '' : ' (encerra a repetição)'}</label></div>` : ''}
      <p class="apoio">Não dá para desfazer depois.</p>
      <div class="btns"><button type="button" class="btn" data-act="close">Manter</button><button class="btn danger cheio">${ic('trash-2')}Excluir</button></div>
    </form>`;
}

function orcadoPanel(m) {
  const c = M.categoria(S, m.cat);
  const x = M.catMes(S, m.cat, m.mes);
  return `${head(`${esc(c.nome)} · ${monthName(m.mes, false)}`)}
    <form class="stack" data-form="orcado">
      <input type="hidden" name="cat" value="${esc(m.cat)}"><input type="hidden" name="mes" value="${m.mes}">
      ${campoValor('valor', `Orçado de ${monthName(m.mes, false)}`, x.orcado).replace('<input ', '<input data-foco ')}
      <p class="small muted">${c.tipo === 'entrada' ? 'Recebido' : 'Realizado'} ${money(x.realizado)} · previsto ${money(x.previsto)}. O orçado não muda o saldo, só a previsão.</p>
      <button class="btn primary" name="modo" value="so">Salvar só em ${monthName(m.mes, false)}</button>
      <button class="btn" name="modo" value="repetir">Salvar e copiar para os próximos 12 meses</button>
      ${x.orcado !== null ? blocoNaoOrcar(c, m.mes) : ''}
      <p class="small muted">${(() => {
        const dif = Array.from({ length: 12 }, (_, i) => M.orcado(S, m.cat, addMonthKey(m.mes, i + 1))).filter(v => v !== null && v !== x.orcado).length;
        return dif ? `Copiar substitui o orçado dos próximos 12 meses. Hoje, ${dif} ${dif === 1 ? 'deles tem' : 'deles têm'} um valor diferente de ${monthName(m.mes, false)}.` : 'Copiar grava o mesmo valor nos próximos 12 meses.';
      })()}</p>
    </form>`;
}

// Não orçar a categoria no mês: tira o limite e pergunta, um a um, quais previstos do mês saem junto.
function blocoNaoOrcar(c, mes) {
  const prev = S.get('Lancamentos').filter(l => l.categoria_id === c.id && l.mes_orcamento === mes && l.situacao === 'previsto')
    .sort((a, b) => a.data.localeCompare(b.data));
  const nm = monthName(mes, false);
  const desc = l => {
    const rec = l.recorrencia_id ? S.find('Recorrencias', l.recorrencia_id) : null;
    const extra = rec ? (rec.total_ocorrencias ? ` · parcela ${l.ocorrencia} de ${rec.total_ocorrencias}` : rec.repeticao === 'anual' ? ' · todo ano (só esta vez)' : ' · todo mês (só esta vez)') : '';
    return `${esc(l.descricao)} · ${fmtDate(l.data)}${l.forma === 'cartao' ? ' · cartão' : ''}${extra}`;
  };
  return `<div class="card stack nao-orcar">
    <span class="rotulo">Não orçar ${esc(c.nome)} em ${nm}</span>
    <span class="small muted">Sem limite neste mês. Confirmados continuam. ${ajudaBtn('nao-orcar')}</span>
    ${ajudaTxt('nao-orcar', 'A categoria passa para "Sem orçado neste mês" e deixa de guardar dinheiro na previsão. É diferente de orçado zero, em que qualquer gasto aparece como acima do orçado.')}
    ${prev.length ? `<span class="small"><b>Excluir também ${prev.length === 1 ? 'este previsto' : 'estes previstos'}?</b> Desmarque o que ainda vai acontecer.</span>
      <div class="stack" style="gap:var(--esp-1)">${prev.map(l => `<label class="check"><input type="checkbox" name="excluir_prev" value="${esc(l.id)}" checked> <span class="meio">${desc(l)}</span> <span class="num">${money(l.valor)}</span></label>`).join('')}</div>` : ''}
    <button class="btn danger" name="modo" value="remover">${ic('trash-2')}Não orçar em ${nm}</button>
  </div>`;
}

function faturaPanel(m) {
  const p = partesFatura(m.id);
  if (!p) return head('Fatura') + '<p>Fatura não encontrada.</p>';
  const { f, c } = p;
  const pagos = M.pagamentosFatura(S, m.id);
  const paga = f.situacao === 'paga';
  const dataPadrao = f.data_vencimento <= hoje() ? f.data_vencimento : hoje();
  const sec = (t, v, nota) => `<h3 class="section-title">${t}<span class="r num">${v}</span></h3>${nota ? `<p class="small muted" style="margin:-4px 0 var(--esp-3)">${nota}</p>` : ''}`;
  const aPagar = round2(p.total - p.pago);
  return `${head(`Fatura de ${monthName(f.mes, false)}`)}
    <div class="card fat-card" style="margin-bottom:var(--esp-4)">
      <span class="fat-top"><span class="small muted">${esc(c?.nome || '')} · fecha ${fmtDate(f.data_fechamento)} · vence ${fmtDate(f.data_vencimento)}</span><span class="badge ${p.st.tipo}">${p.st.curto}</span></span>
      ${valorFatura(p)}${barraFatura(p)}${contaFatura(p)}
    </div>
    ${paga || p.st.curto === 'futura' ? '' : m.antecipar ? `<form class="stack card" data-form="antecipar" style="margin-bottom:var(--esp-4)">
      <input type="hidden" name="id" value="${esc(m.id)}">
      <h3 class="section-title" style="margin:0">Antecipar pagamento</h3>
      ${campoValor('valor', 'Valor pago', '', true)}
      <label class="field"><span>Data do pagamento</span><input type="date" name="data" value="${hoje()}"><span class="hint">O saldo cai nesta data.</span></label>
      <label class="field"><span>Saiu da conta por</span><select name="forma">${M.FORMAS.filter(x => x.id !== 'cartao').map(x => `<option value="${x.id}">${x.nome}</option>`).join('')}</select></label>
      <div class="btns"><button type="button" class="btn" data-act="antecipar" data-id="">Cancelar</button><button class="btn primary">Registrar pagamento</button></div>
    </form>` : `<div class="btns" style="margin-bottom:var(--esp-2)"><button class="btn block" data-act="antecipar" data-id="${esc(m.id)}">${ic('clock')}Antecipar pagamento</button></div>`}
    ${sec('Já na fatura', money(p.vConf), `Compras de ${fmtDate(inicioFatura(f, c))} a ${fmtDate(addDays(f.data_fechamento, -1))}. Contam no orçamento de ${monthName(f.mes, false)}.`)}
    <div class="list">${p.conf.map(l => lancItem(l, { data: true })).join('') || '<p class="apoio">Nenhuma compra confirmada ainda.</p>'}</div>
    ${p.prev.length ? `${sec('Previsto', money(p.vPrev), 'Ainda não apareceram na fatura do banco. Assinaturas e parcelas se confirmam sozinhas quando a fatura fecha; se já apareceram, confirme antes.')}
      <div class="list">${p.prev.map(l => `<div class="item">${icCategoria(M.categoria(S, l.categoria_id))}<button class="meio linkish" data-act="editar" data-id="${esc(l.id)}"><span class="t">${esc(l.descricao)}</span><span class="s">${fmtDate(l.data)} · ${esc(M.categoria(S, l.categoria_id)?.nome || '')}</span></button>
        <span class="r"><span class="num">${money(l.valor)}</span><button class="btn pequeno" data-act="confirmar-fat" data-id="${esc(l.id)}">Confirmar</button></span></div>`).join('')}</div>` : ''}
    ${p.aberta && p.est.length ? `${sec('Orçado ainda não gasto', money(p.vEst), `Estimativa: o que ainda cabe no orçado de ${monthName(f.mes, false)} das categorias pagas neste cartão. Diminui conforme os gastos são lançados e some quando a fatura fecha.`)}
      <div class="list">${p.est.map(x => { const cm = M.catMes(S, x.categoria.id, f.mes); return `<div class="item">${icCategoria(x.categoria)}<span class="meio"><span class="t">${esc(x.categoria.nome)}</span><span class="s">orçado ${money(cm.orcado || 0)} · usado ${money(round2(cm.realizado + cm.previsto))}</span></span><span class="r"><span class="num">${money(x.valor)}</span></span></div>`; }).join('')}</div>` : ''}
    ${pagos.length ? `${sec('Pago antes do vencimento', formatarReais(-p.pago), 'Já saiu da conta e abate o valor desta fatura. Não conta no orçado: as compras já contam.')}
      <div class="list">${pagos.map(l => `<div class="item">${ic('credit-card')}<span class="meio"><span class="t">${money(l.valor)}</span><span class="s">${fmtDate(l.data)} · ${esc(M.formaNome(l.forma))}</span></span>
        ${paga ? '' : `<button class="btn pequeno" data-act="excluir-pagamento" data-id="${esc(l.id)}" aria-label="Excluir pagamento de ${money(l.valor)} em ${fmtDate(l.data)}">${ic('trash-2')}Excluir</button>`}</div>`).join('')}</div>` : ''}
    ${paga || p.aberta ? '' : `<form class="stack secao" data-form="pagar">
      <input type="hidden" name="id" value="${esc(m.id)}">
      <h3 class="section-title" style="margin:0">Confirmar pagamento${p.pago ? ' do restante' : ''}</h3>
      ${campoValor('valor', p.pago ? 'Valor pago agora' : 'Valor cobrado pelo banco', aPagar).replace('</label>', `<span class="hint">${p.pago ? `Fatura de ${money(p.total)} menos ${money(p.pago)} já pagos. ` : ''}Se for diferente do calculado, a diferença vira o item "Ajuste da fatura".</span></label>`)}
      <label class="field"><span>Data do pagamento</span><input type="date" name="data" value="${dataPadrao}"><span class="hint">O saldo cai nesta data. Pode ser antes do vencimento.</span></label>
      <button class="btn primary">Confirmar pagamento</button>
      <p class="small muted">Compra estornada: abra o item e exclua.</p></form>`}`;
}

function confirmPanel(m) {
  return `${head(esc(m.title))}<p style="margin-bottom:var(--esp-5)">${m.text}</p><div class="btns"><button class="btn" data-act="close">Cancelar</button><button class="btn ${m.danger ? 'danger cheio' : 'primary'}" data-act="confirm-yes">${esc(m.yes)}</button></div>`;
}

// Composição do fechamento (toque no bloco de destaque).
function composicaoPanel() {
  const fd = M.fechamentoDetalhe(S);
  const linha = (rot, v, sinal) => v ? `<div class="kv"><span>${sinal} ${rot}</span><span class="num">${money(v)}</span></div>` : '';
  return `${head(`Como chega em ${fmtDate(fd.fim)}`)}
    <div class="calc">
      <div class="kv"><span>Saldo na conta hoje</span><span class="num">${money(fd.saldo)}</span></div>
      ${linha('A receber', fd.receber, '+')}
      ${linha('Contas previstas', fd.pagar, '−')}
      ${linha('Faturas a pagar', fd.faturas, '−')}
      ${linha('Orçado que ainda pode ser gasto', fd.reservado, '−')}
      <div class="kv total"><span>= No fim do mês, deve ${fd.total < 0 ? 'faltar' : 'sobrar'}</span><span class="num ${fd.total < 0 ? 'neg' : ''}">${money(Math.abs(fd.total))}</span></div>
    </div>
    <div class="btns" style="margin-top:var(--esp-5)"><a class="btn" href="#/futuro">${ic('chart-no-axes-column')}Ver o futuro</a><a class="btn" href="#/mes">${ic('calendar-range')}Ver o mês</a><a class="btn" href="#/pendentes">${ic('check')}Para confirmar</a></div>`;
}


function faturaPreview(d) {
  if (d.forma !== 'cartao' || !d.cartao_id) return null;
  const card = M.cartao(S, d.cartao_id);
  if (!card || !d.data) return null;
  return M.faturaInfo(card, d.data);
}

function mesDoDraft(d) {
  if (d.forma === 'cartao' && d.cartao_id) {
    if (d.fatura_id) { const f = M.faturaInfoFromId(S, d.fatura_id); if (f) return f.mes; }
    const f = faturaPreview(d);
    if (f) return f.mes;
  }
  return d.data ? monthOf(d.data) : monthOf(hoje());
}

function draftForm(m) {
  const d = m.d;
  const isEdit = m.type === 'editar';
  const tipos = [['saida', 'Saída'], ['entrada', 'Entrada'], ['investimento', 'Investimento']];
  const cats = M.categorias(S, { tipo: d.tipo }).filter(c => !c.sistema || (c.id === d.categoria_id && c.id !== M.FORA));
  const cards = M.cartoes(S);
  const formaVal = d.forma === 'cartao' ? `cartao:${d.cartao_id || ''}` : d.forma;
  const formas = [...M.FORMAS.filter(f => f.id !== 'cartao').map(f => [f.id, f.nome]), ...(d.tipo === 'entrada' ? [] : cards.map(c => [`cartao:${c.id}`, `Cartão · ${c.nome}`]))];
  if (d.forma === 'ajuste') formas.push(['ajuste', 'Ajuste']);
  const precisaCartao = d.forma === 'cartao' && !d.cartao_id;
  const fprev = faturaPreview(d);
  const mes = mesDoDraft(d);
  const needOrc = M.precisaOrcado(S, d.categoria_id, mes);
  const cat = M.categoria(S, d.categoria_id);
  const e = m.errors || {};
  let fatOpts = '';
  if (fprev) {
    const base = fprev.mes;
    fatOpts = [-1, 0, 1, 2].map(k => {
      const mm = addMonthKey(base, k); const fid = `${d.cartao_id}_${mm}`;
      return `<option value="${fid}" ${(d.fatura_id || fprev.id) === fid ? 'selected' : ''}>${cap(monthName(mm))}${k === 0 ? ' (calculada)' : ''}</option>`;
    }).join('');
  }
  const rec = isEdit && m.orig.recorrencia_id ? S.find('Recorrencias', m.orig.recorrencia_id) : null;
  const situacaoPrev = isEdit && m.orig.situacao === 'previsto';
  return `${head(isEdit ? 'Editar lançamento' : 'Confira o lançamento')}
    ${!isEdit && d.texto ? `<p class="muted small">"${esc(d.texto)}" · toque em qualquer item para corrigir.</p>` : ''}
    ${isEdit ? quadroSerie(m.orig) : ''}
    <form class="stack" data-form="draft" novalidate>
      <div class="seg" role="radiogroup" aria-label="Tipo">${tipos.map(([v, l]) => `<label><input type="radio" name="tipo" value="${v}" ${d.tipo === v ? 'checked' : ''} data-change>${l}</label>`).join('')}</div>
      ${campoValor('valor', d.repeticao === 'parcelada' ? 'Valor total' : 'Valor', d.valor, false, e.valor ? 'err' : '')}${e.valor ? `<span class="error" role="alert">${e.valor}</span>` : ''}
      <label class="field"><span>Descrição</span><input name="descricao" value="${esc(d.descricao || '')}"></label>
      <label class="field ${e.categoria ? 'err' : ''}"><span>Categoria${d.categoriaSugerida && !isEdit ? ' · sugerida' : ''}</span>
        <select name="categoria_id" data-change><option value="">Escolha a categoria</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === d.categoria_id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}<option value="__nova" ${d.criandoCat ? 'selected' : ''}>+ Criar nova categoria…</option>${d.tipo === 'saida' ? `<optgroup label="Sem categoria"><option value="${M.FORA}" ${d.categoria_id === M.FORA ? 'selected' : ''}>Fora do orçamento (sem orçado)</option></optgroup>` : ''}</select>
        ${e.categoria ? `<span class="error">${e.categoria}</span>` : ''}
        ${!d.categoria_id && !isEdit && !d.criandoCat ? `<span class="hint">Categoria não reconhecida. A escolha ensina o app para as próximas vezes.</span>` : ''}</label>
      ${novaCategoriaCampo(d)}
      <label class="field ${e.forma ? 'err' : ''}"><span>Pagamento</span>
        <select name="forma" data-change>${precisaCartao ? `<option value="cartao:" selected>Escolha o cartão</option>` : ''}${formas.map(([v, l]) => `<option value="${esc(v)}" ${v === formaVal ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        ${e.forma ? `<span class="error">${e.forma}</span>` : ''}
        ${d.cartoesAmbiguos && precisaCartao ? '<span class="hint">Há mais de um cartão com esse nome. Escolha qual.</span>' : ''}</label>
      <label class="field"><span>${d.forma === 'cartao' ? 'Data da compra' : 'Data'}</span><input type="date" name="data" value="${esc(d.data)}" data-change required></label>
      ${!isEdit ? `<div class="grid2">
        <label class="field"><span>Repetição</span><select name="repeticao" data-change>
          ${[['unica', 'Única'], ['parcelada', 'Parcelada'], ['mensal', 'Mensal'], ['anual', 'Anual']].map(([v, l]) => `<option value="${v}" ${d.repeticao === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${d.repeticao !== 'unica' ? `<label class="field ${e.vezes ? 'err' : ''}"><span>${d.repeticao === 'parcelada' ? 'Parcelas' : 'Quantas vezes'}</span><input name="vezes" type="number" min="${d.repeticao === 'parcelada' ? 2 : 1}" max="120" value="${d.vezes ?? ''}" placeholder="${d.repeticao === 'parcelada' ? '2' : 'sem fim'}">${e.vezes ? `<span class="error">${e.vezes}</span>` : `<span class="hint">${d.repeticao === 'parcelada' ? 'Valor total dividido igualmente' : 'Vazio = sem fim (12 meses à frente)'}</span>`}</label>` : '<span></span>'}
      </div>` : ''}
      <div class="card info small nota-orc">${ic('calendar-range')}<span>
        <b>Conta no orçamento de ${monthName(mes, false)}</b><br>
        ${fprev ? `Fatura ${esc(M.cartao(S, d.cartao_id)?.nome || '')} que fecha ${fmtDate((d.fatura_id && M.faturaInfoFromId(S, d.fatura_id)?.data_fechamento) || fprev.data_fechamento)} e vence ${fmtDate((d.fatura_id && M.faturaInfoFromId(S, d.fatura_id)?.data_vencimento) || fprev.data_vencimento)}. O saldo só cai quando a fatura for paga.
          <label class="field" style="margin-top:8px"><span>Fatura</span><select name="fatura_id" data-change>${fatOpts}</select></label>`
        : `${d.tipo === 'entrada' ? 'Entra no saldo' : 'Sai do saldo'} ${d.data > hoje() ? `em ${fmtDate(d.data)} (fica como previsto até lá)` : 'agora'}.`}
      </span></div>
      ${needOrc ? `<div class="card alert stack"><b>${esc(cat?.nome || '')} não tem orçado em ${monthName(mes)}</b>
        <span class="small">Todo gasto precisa de orçado na categoria. Quanto pode ir para ela neste mês? O orçado não muda o saldo atual, só a previsão.</span>
        <label class="field ${e.orcado ? 'err' : ''}"><span>Orçado de ${monthName(mes)}</span><input name="orcado_valor" inputmode="decimal" placeholder="0,00" value="${esc(d.orcado_valor || '')}">${e.orcado ? `<span class="error">${e.orcado}</span>` : ''}</label></div>` : ''}
      ${avisoPrevisto(m)}
      ${alcanceSerie(m, rec)}
      <div class="btns" style="flex-direction:column">
        ${isEdit ? (situacaoPrev
          ? `<button class="btn primary" name="acao" value="confirmar">Salvar e confirmar</button><button class="btn" name="acao" value="manter">Salvar e manter como previsto</button>`
          : `<button class="btn primary" name="acao" value="salvar">Salvar alterações</button>`)
        : `<button class="btn primary" name="acao" value="salvar">Confirmar</button>`}
        ${isEdit ? `<button type="button" class="btn danger" data-act="excluir" data-id="${esc(m.orig.id)}">${ic('trash-2')}Excluir lançamento</button>` : `<button type="button" class="btn" data-act="close">Cancelar</button>`}
        ${isEdit ? `<p class="meta-lanc">Lançado por ${esc((m.orig.criado_por || '').split('@')[0] || '—')}${m.orig.criado_em ? ' em ' + new Date(m.orig.criado_em).toLocaleDateString('pt-BR') : ''}</p>` : ''}
      </div>
    </form>`;
}

function readDraft(form, m) {
  const d = m.d;
  const fd = new FormData(form);
  const tipo = fd.get('tipo') || d.tipo;
  if (tipo !== d.tipo) {
    d.tipo = tipo;
    const c = M.categoria(S, d.categoria_id);
    if (c && c.tipo !== tipo) d.categoria_id = '';
    if (tipo === 'entrada' && d.forma === 'cartao') { d.forma = 'pix'; d.cartao_id = ''; }
  } else {
    let nova = fd.get('categoria_id') || '';
    if (nova === '__nova') { d.criandoCat = true; nova = ''; } else if (fd.has('categoria_id')) d.criandoCat = false;
    if (fd.has('nova_cat')) d.novaCatNome = String(fd.get('nova_cat'));
    if (nova !== d.categoria_id && d.formaAuto && !d.id) {
      const fp = M.formaPrevista(S, nova);
      if (fp && d.tipo !== 'entrada') { d.forma = fp.forma; d.cartao_id = fp.cartao_id; d.fatura_id = ''; d.formaTrocada = true; }
    }
    d.categoria_id = nova;
  }
  if (fd.has('valor')) d.valor = parseMoney(fd.get('valor'));
  if (fd.has('descricao')) d.descricao = String(fd.get('descricao')).trim();
  if (fd.has('forma') && !d.formaTrocada) {
    const fv = String(fd.get('forma'));
    if (fv !== (d.forma === 'cartao' ? `cartao:${d.cartao_id || ''}` : d.forma)) d.formaAuto = false;
    if (fv.startsWith('cartao:')) {
      const cid = fv.slice(7);
      if (cid !== d.cartao_id) d.fatura_id = '';
      d.forma = 'cartao'; d.cartao_id = cid;
    } else { d.forma = fv; d.cartao_id = ''; d.fatura_id = ''; }
  }
  if (fd.has('data')) { const nd = String(fd.get('data')); if (nd !== d.data) { d.data = nd; if (!d.fatura_manual) d.fatura_id = ''; } }
  if (fd.has('repeticao')) d.repeticao = String(fd.get('repeticao'));
  if (fd.has('vezes')) d.vezes = fd.get('vezes') ? Number(fd.get('vezes')) : null;
  // A fatura escolhida só vale se for do cartão atual (ao trocar de cartão, a do anterior fica para trás).
  if (fd.has('fatura_id') && !d.formaTrocada && d.forma === 'cartao' && String(fd.get('fatura_id')).startsWith(`${d.cartao_id}_`)) {
    const fid = String(fd.get('fatura_id'));
    const calc = faturaPreview(d);
    d.fatura_id = fid;
    d.fatura_manual = !!(calc && fid !== calc.id);
  }
  if (fd.has('orcado_valor')) d.orcado_valor = String(fd.get('orcado_valor'));
  if (fd.has('alcance')) d.alcance = String(fd.get('alcance'));
  d.formaTrocada = false;
  return d;
}

function validar(m) {
  const d = m.d, e = {};
  if (!(d.valor > 0)) e.valor = 'Informe o valor.';
  if (!d.categoria_id) e.categoria = 'Escolha a categoria.';
  if (d.forma === 'cartao' && !d.cartao_id) e.forma = 'Escolha o cartão.';
  if (m.type === 'novo' && d.repeticao === 'parcelada' && !(d.vezes >= 2)) e.vezes = 'Informe 2 ou mais parcelas.';
  const mes = mesDoDraft(d);
  if (d.categoria_id && M.precisaOrcado(S, d.categoria_id, mes)) {
    const v = parseMoney(d.orcado_valor);
    if (v === null || v < 0) e.orcado = 'Informe o orçado do mês.';
  }
  return e;
}





function inicioFatura(f, c) { const p = parseISO(f.data_fechamento); return dateOf(p.y, p.m - 1, c ? c.dia_fechamento : p.d); }

function categoriaPanel(m) {
  const c = m.id ? M.categoria(S, m.id) : null;
  const pals = c ? S.get('Palavras').filter(p => p.categoria_id === c.id) : [];
  const futuros = c ? S.get('Lancamentos').filter(l => l.categoria_id === c.id && l.situacao === 'previsto' && l.data > hoje()) : [];
  const outras = c ? M.categorias(S, { tipo: c.tipo }).filter(x => x.id !== c.id && !x.sistema) : [];
  return `${head(c ? 'Editar categoria' : 'Nova categoria')}
    <form class="stack" data-form="categoria">
      <input type="hidden" name="id" value="${esc(c?.id || '')}">
      <label class="field"><span>Nome</span><input name="nome" required value="${esc(c?.nome || '')}" ${c ? '' : 'autofocus'}></label>
      <div class="seg" role="radiogroup" aria-label="Tipo">${[['saida', 'Saída'], ['entrada', 'Entrada'], ['investimento', 'Investimento']].map(([v, l]) => `<label><input type="radio" name="tipo" value="${v}" ${(c?.tipo || 'saida') === v ? 'checked' : ''}>${l}</label>`).join('')}</div>
      ${(c?.tipo || 'saida') !== 'entrada' ? `<label class="field"><span>Pago normalmente em</span><select name="forma_prevista">
        <option value="">Sem previsão</option>
        ${M.cartoes(S).map(k => `<option value="cartao:${esc(k.id)}" ${c?.forma_prevista === `cartao:${k.id}` ? 'selected' : ''}>Cartão · ${esc(k.nome)}</option>`).join('')}
        ${M.FORMAS.filter(f => f.id !== 'cartao').map(f => `<option value="${f.id}" ${c?.forma_prevista === f.id ? 'selected' : ''}>${f.nome}</option>`).join('')}
      </select><span class="hint">O lançamento já vem com ela. No cartão, entra na estimativa da fatura.</span></label>` : ''}
      <label class="field"><span>Palavras associadas (separadas por vírgula)</span><input name="palavras" value="${esc(pals.map(p => p.palavra).join(', '))}"><span class="hint">O campo de lançamento usa estas palavras para sugerir a categoria.</span></label>
      ${c ? `<label class="check"><input type="checkbox" name="arquivada" ${c.arquivada ? 'checked' : ''} data-change-cat> Arquivada (some do lançamento e do orçamento, mas fica no histórico)</label>
        ${futuros.length && !c.arquivada ? `<label class="field"><span>Se arquivar: mover os ${futuros.length} previstos futuros para</span><select name="mover"><option value="">Escolha</option>${outras.map(o => `<option value="${esc(o.id)}">${esc(o.nome)}</option>`).join('')}</select></label>` : ''}` : ''}
      ${m.error ? `<div class="banner err">${esc(m.error)}</div>` : ''}
      <button class="btn primary">Salvar</button>
    </form>`;
}


// ---------- Tutorial do primeiro acesso ----------
// Aparece uma vez por aparelho, depois de entrar e conectar a planilha. Pode ser revisto em Mais › Como usar o Oikon.
const TUTORIAL_KEY = 'af_tutorial_v2'; // v2: ganhou a parte "Como o Oikon pensa"; quem viu a v1 vê de novo uma vez
const tutorialVisto = () => { try { return localStorage.getItem(TUTORIAL_KEY) === '1'; } catch { return true; } };
const marcarTutorial = () => { try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch { /* ignora */ } };
const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function plataforma() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'computador';
}
// Android/Chrome avisa quando o app pode ser instalado; guardamos o aviso para o botão "Instalar".
window.addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); ui.instalar = ev; if (ui.modal?.type === 'tutorial') renderModal(); });
window.addEventListener('appinstalled', () => { ui.instalar = null; if (ui.modal?.type === 'tutorial') renderModal(); });

function passoInstalar() {
  const p = plataforma();
  const passo = (n, html) => `<li><span class="n">${n}</span><span>${html}</span></li>`;
  if (instalado()) return { icone: 'smartphone', titulo: 'O Oikon já está na sua tela inicial', texto: '<p>Você está usando o Oikon pelo ícone, como um app. É só abrir por ele daqui em diante.</p>' };
  if (p === 'ios') {
    return {
      icone: 'smartphone', titulo: 'Coloque o Oikon na tela inicial',
      texto: `<p>Assim ele abre como um app, sem barra do navegador. No Safari:</p>
        <ol class="passos">
          ${passo(1, `Toque nos três pontos ${ic('ellipsis', 'mini')}ao lado do endereço e depois em ${ic('share', 'mini')}<b>Compartilhar</b>. Em versões anteriores ao iOS 26, o ${ic('share', 'mini')}<b>Compartilhar</b> fica direto na barra de baixo.`)}
          ${passo(2, `Role a lista e toque em ${ic('square-plus', 'mini')}<b>Adicionar à Tela de Início</b>.`)}
          ${passo(3, 'Se aparecer a opção de abrir como app da web, deixe ligada. Toque em <b>Adicionar</b>.')}
        </ol>
        <p class="small muted">Na primeira vez que abrir pelo ícone, entre com o Google de novo: o iPhone guarda o app separado do Safari.</p>`,
    };
  }
  if (p === 'android') {
    return {
      icone: 'smartphone', titulo: 'Coloque o Oikon na tela inicial',
      texto: `<p>Assim ele abre como um app, sem barra do navegador.</p>
        ${ui.instalar ? `<button class="btn primary block" data-act="instalar">${ic('download')}Instalar o Oikon</button><p class="small muted" style="margin-top:var(--esp-2)">Se preferir, o caminho manual é este:</p>` : ''}
        <ol class="passos">
          ${passo(1, `No Chrome, toque nos três pontos ${ic('ellipsis-vertical', 'mini')}no canto de cima.`)}
          ${passo(2, `Toque em ${ic('download', 'mini')}<b>Instalar app</b>. Se não aparecer, use <b>Adicionar à tela inicial</b>.`)}
          ${passo(3, 'Confirme em <b>Instalar</b>. O ícone do Oikon aparece com os seus apps.')}
        </ol>`,
    };
  }
  return {
    icone: 'monitor', titulo: 'No celular, use pela tela inicial',
    texto: `<p>No computador, é só usar pelo navegador. Para lançar rápido no dia a dia, abra o Oikon no celular e coloque na tela inicial:</p>
      <ul class="passos simples">
        <li><b>iPhone (Safari):</b> ⋯ › Compartilhar › Adicionar à Tela de Início.</li>
        <li><b>Android (Chrome):</b> ⋮ › Instalar app.</li>
      </ul>
      ${ui.instalar ? `<button class="btn block" data-act="instalar">${ic('download')}Instalar também neste computador</button>` : ''}`,
  };
}

function passosTutorial() {
  const kv = (rot, v, cls = '') => `<div class="kv ${cls}"><span>${rot}</span><span class="num">${v}</span></div>`;
  const METODO = 'Como o Oikon pensa', USO = 'No dia a dia';
  const conta = S.user?.email ? `<b>${esc(S.user.email)}</b>` : 'conectada';
  const planilha = S.spreadsheet?.name ? ` A planilha se chama <b>${esc(S.spreadsheet.name)}</b>.` : '';
  return [
    {
      grupo: 'Boas-vindas', icone: 'house', titulo: 'O dinheiro da casa, num lugar só',
      texto: `<ul class="passos">
          <li><span class="n">${ic('smartphone')}</span><span><b>No celular</b>, para lançar na hora em que o gasto acontece.</span></li>
          <li><span class="n">${ic('monitor')}</span><span><b>No computador</b>, para planejar o mês com mais espaço. É o mesmo endereço e os mesmos dados.</span></li>
        </ul>
        <div class="exemplo"><span class="row" style="justify-content:flex-start;gap:var(--esp-2)">${ic('sheet', 'mini')}<b>Onde ficam os seus dados</b></span>
          <span>Numa planilha no Google Drive, que você acessa com a conta ${conta}.${planilha} Fora uma cópia neste aparelho, para funcionar sem internet, o Oikon não guarda seus dados em nenhum outro lugar.</span>
          <span class="small muted">Quem pode ver é decidido no compartilhamento do Drive. Você abre a planilha quando quiser, em Mais.</span></div>`,
    },
    {
      grupo: METODO, icone: 'calendar-range', titulo: 'Primeiro o plano, depois o dia a dia',
      texto: `<p>O Oikon funciona como envelopes. No começo do mês, você divide o que vai entrar entre as categorias da casa. O valor de cada categoria é o <b>orçado</b>.</p>
        <div class="exemplo calc"><span class="small muted">Exemplo</span>
          ${kv('Entradas do mês', 'R$ 10.000,00')}
          ${kv('− Moradia', 'R$ 2.500,00')}${kv('− Contas fixas', 'R$ 3.000,00')}${kv('− Mercado', 'R$ 1.200,00')}
          ${kv('− Transporte e lazer', 'R$ 1.400,00')}${kv('− Guardar', 'R$ 1.500,00')}
          ${kv('= Sobra planejada', 'R$ 400,00', 'total')}</div>
        <p>O orçado é um plano: ele não tira dinheiro da conta. O dinheiro só sai quando o gasto acontece.</p>`,
    },
    {
      grupo: METODO, icone: 'list', titulo: 'Orçado, previsto e realizado',
      texto: `<p>Cada categoria acompanha três números:</p>
        <ul class="passos simples">
          <li><b>Orçado:</b> quanto você decidiu que ela pode usar no mês.</li>
          <li><b>Previsto:</b> o que já se sabe que vai sair, com data. Conta de luz, parcela, assinatura.</li>
          <li><b>Realizado:</b> o que já aconteceu.</li>
        </ul>
        <div class="exemplo"><span class="small muted">Exemplo</span>
          <span class="orc-linha"><span class="t">Mercado</span><span class="num">R$ 800,00 de R$ 1.200,00</span></span>
          ${barra(700, 100, 1200)}
          <span class="small muted">R$ 700,00 realizados · R$ 100,00 previstos · <b>disponível: R$ 400,00</b></span></div>
        <p>Disponível é o orçado menos o realizado e o previsto. É quanto ainda cabe naquela categoria.</p>`,
    },
    {
      grupo: METODO, icone: 'arrow-down-to-line', titulo: 'Quanto deve sobrar no fim do mês',
      texto: `<p>É o número grande da tela inicial. A conta é esta:</p>
        <div class="exemplo calc">
          ${kv('Saldo na conta hoje', '')}${kv('+ O que ainda vai entrar', '')}${kv('− Contas previstas e faturas', '')}${kv('− Orçado que ainda pode ser gasto', '')}
          ${kv('= No fim do mês, deve sobrar', '', 'total')}</div>
        <p>O Oikon conta que você vai gastar todo o orçado. Se gastar menos, sobra mais. Assim a previsão não promete dinheiro que pode não existir.</p>
        <p>O <b>Saldo na conta</b>, logo abaixo, mostra só o que já aconteceu. Em <b>Futuro</b>, você vê o saldo de cada dia dos próximos 12 meses. O que sobra num mês continua na conta e é o ponto de partida do mês seguinte.</p>`,
    },
    {
      grupo: METODO, icone: 'piggy-bank', titulo: 'Guarde primeiro, e cada mês recomeça',
      texto: `<p>Reserva e investimentos também são categorias orçadas. Com o guardar dentro do plano, ele não depende do que sobrar no fim do mês.</p>
        <p>O que uma categoria não gastar não passa para o mês seguinte: fica como sobra na conta. Cada mês começa com um plano novo.</p>
        <p>Se uma categoria passar do orçado, o Oikon mostra quanto passou. Dá para aumentar o orçado dela ou tirar de outra.</p>`,
    },
    {
      grupo: METODO, icone: 'credit-card', titulo: 'O cartão conta no mês da fatura',
      texto: `<p>A compra no cartão entra no orçado do mês em que a fatura vence, que é quando o dinheiro sai da conta.</p>
        <div class="exemplo"><span class="small muted">Exemplo</span><span>Compra de 28/10 num cartão que fecha dia 13 e vence dia 23: entra na fatura de 23/11 e no orçado de <b>novembro</b>.</span></div>
        <p>Cada categoria pode ter um cartão previsto, como Mercado no cartão do dia a dia. A fatura futura mostra o que já foi lançado mais uma estimativa pelo orçado que ainda não foi gasto.</p>`,
    },
    {
      grupo: USO, icone: 'arrow-right', titulo: 'Lance em uma frase',
      texto: `<p>Escreva no campo de baixo do jeito que falaria:</p>
        <div class="exemplo"><span class="frase-ex">mercado 150 pix</span><span class="chips"><span class="chip ed">R$ 150,00</span><span class="chip ed">Mercado</span><span class="chip ed">Pix</span><span class="chip ed">Hoje</span></span></div>
        <p>O Oikon entende valor, categoria, pagamento e data. Você confere antes de salvar e ele aprende com cada correção. Outros exemplos: <b>gasolina 200 nubank</b>, <b>salário 5000</b>, <b>tênis 600 nubank 3x</b>.</p>`,
    },
    {
      grupo: USO, icone: 'check', titulo: 'Confirme o que já aconteceu',
      texto: `<p>Contas previstas, como luz ou aluguel, aparecem em <b>Para confirmar</b> quando a data chega. Toque em <b>Confirmar</b> se foi como esperado, ou abra para mudar valor e data.</p>
        <p>Assinaturas e parcelas no cartão se confirmam sozinhas quando a fatura fecha.</p>`,
    },
    { grupo: USO, ...passoInstalar() },
  ];
}

function tutorialPanel(m) {
  const passos = passosTutorial();
  const i = Math.min(m.passo || 0, passos.length - 1);
  const p = passos[i];
  const ultimo = i === passos.length - 1;
  const doGrupo = passos.filter(x => x.grupo === p.grupo);
  const posGrupo = doGrupo.indexOf(p) + 1;
  return `<div class="mh"><div class="steps" role="img" aria-label="Passo ${i + 1} de ${passos.length}">${passos.map((_, k) => `<i class="${k < i ? 'feito' : k === i ? 'atual' : ''}"></i>`).join('')}</div>
      ${ultimo ? `<button class="x" data-act="tutorial-fim" aria-label="Fechar">${ic('x')}</button>` : '<button class="btn link" data-act="tutorial-fim">Pular</button>'}</div>
    <div class="tutorial">
      <span class="tut-ic">${ic(p.icone)}</span>
      <span class="grupo">${p.grupo}${doGrupo.length > 1 ? ` · ${posGrupo} de ${doGrupo.length}` : ''}</span>
      <h2 id="mh-t">${p.titulo}</h2>
      <div class="stack">${p.texto}</div>
    </div>
    <div class="btns" style="margin-top:var(--esp-6)">
      ${i > 0 ? `<button class="btn" data-act="tutorial-passo" data-passo="${i - 1}">${ic('chevron-left')}Voltar</button>` : ''}
      ${ultimo ? `<button class="btn primary" data-act="tutorial-fim" data-foco>Começar a usar</button>` : `<button class="btn primary" data-act="tutorial-passo" data-passo="${i + 1}" data-foco>Próximo${ic('arrow-right')}</button>`}
    </div>`;
}


// ---------- Ações ----------
function novoDraft(texto) {
  const r = interpretar(S, texto);
  const d = { ...r, fatura_id: '', fatura_manual: false, orcado_valor: '' };
  const dup = previstoParecido(S, d);
  openModal({ type: 'novo', d, dup });
}

function editarLanc(id) {
  const l = S.find('Lancamentos', id);
  if (!l) return;
  const d = { ...l, repeticao: 'unica', vezes: null, orcado_valor: '' };
  openModal({ type: 'editar', d, orig: l });
}

function handleError(e) {
  console.warn(e);
  if (e instanceof AuthError) { S.status.authNeeded = true; }
  else if (e.status === 404) ui.sheetError = 'notfound';
  else if (e.status === 403) ui.sheetError = 'noperm';
  else if (e instanceof TypeError) S.status.online = false;
  else S.status.error = e.message;
  ui.forceRender = true; render();
}

// Se a planilha foi renomeada no Drive, o app passa a mostrar o nome novo (confere uma vez por abertura).
async function atualizarNomePlanilha() {
  if (ui.nomeConferido || !S.spreadsheet) return;
  ui.nomeConferido = true;
  try {
    const info = await B.fileInfo(S.spreadsheet.id);
    if (info?.name && info.name !== S.spreadsheet.name) { S.setSpreadsheet({ ...S.spreadsheet, name: info.name }); ui.forceRender = true; render(); }
  } catch { ui.nomeConferido = false; }
}

async function sync() {
  if (S.spreadsheet && !B.hasToken()) await B.garantirToken();
  if (!S.spreadsheet || !B.hasToken()) { if (S.spreadsheet && !B.hasToken()) { S.status.authNeeded = true; ui.forceRender = true; render(); } return; }
  try {
    const ESTRUTURA = '2';
    if (localStorage.getItem('af_estrutura') !== ESTRUTURA) {
      await B.ensureSheets(S.spreadsheet.id);
      localStorage.setItem('af_estrutura', ESTRUTURA);
    }
    await S.flush();
    if (!S.queue.length && !S.status.authNeeded) {
      await S.pull();
      ui.sheetError = null;
      M.estenderRecorrencias(S);
      atualizarNomePlanilha();
    }
  } catch (e) { handleError(e); }
}

// Antes de falar com o Google a partir de um toque: se a conexão venceu, renova na hora
// (o toque permite abrir a janela do Google). Usado no primeiro acesso, onde a pessoa pode ter parado no meio.
async function garantirConexao() {
  if (await B.garantirToken()) return;
  return B.signIn(S.user?.email).then(() => { S.status.authNeeded = false; auth.falhou = false; });
}

// Mensagem em português para erros vindos do Google.
function erroAmigavel(e) {
  if (e instanceof AuthError) return e.message === 'popup_failed_to_open' || e.message === 'popup'
    ? 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e toque de novo.'
    : 'A conexão com o Google não foi concluída. Toque de novo para tentar.';
  if (e instanceof TypeError) return 'Sem internet no momento. Confira a conexão e toque de novo.';
  return e.message || 'erro desconhecido';
}

async function abrirPlanilha(sp) {
  ui.busy = true; ui.msg = null; ui.forceRender = true; render();
  try {
    await garantirConexao();
    const info = await B.fileInfo(sp.id);
    if (info.trashed) throw Object.assign(new Error('notfound'), { status: 404 });
    if (info.capabilities && info.capabilities.canEdit === false) {
      ui.msg = 'Sua conta pode ver esta planilha, mas não editar. Peça para compartilharem com permissão de Editor.';
      return;
    }
    S.setSpreadsheet({ id: sp.id, name: info.name || sp.name });
    await B.ensureSheets(sp.id);
    await S.pull();
    M.estenderRecorrencias(S);
    const temDados = S.get('Lancamentos').length || (M.cfg(S, 'saldo_inicial') !== '' && M.cfg(S, 'saldo_inicial') !== undefined);
    go(temDados ? '#/inicio' : '#/setup/saldo');
  } catch (e) {
    S.setSpreadsheet(null);
    ui.msg = e.status === 404 ? 'Planilha não encontrada.' : e.status === 403 ? 'Sem permissão para esta planilha.' : `Não foi possível abrir a planilha. ${erroAmigavel(e)}`;
  } finally { ui.busy = false; ui.forceRender = true; render(); }
}

const actions = {
  async login() {
    ui.busy = true; ui.msg = null; render();
    try {
      if (!B.hasToken()) await B.signIn();
      const u = await B.getUser();
      S.setUser(u);
      ui.found = null;
      go('#/setup/planilha');
    } catch (e) {
      ui.msg = e instanceof AuthError ? 'O login não foi concluído. Se a janela do Google não abriu, permita pop-ups para este site.' : `Erro: ${e.message}`;
    } finally { ui.busy = false; ui.forceRender = true; render(); }
  },
  back(el) {
    if (navStack.length > 1) history.back();
    else { navStack = []; go(el.dataset.href || '#/inicio'); }
  },
  async reconnect() {
    try { await B.signIn(S.user?.email); auth.falhou = false; S.status.authNeeded = false; S.status.error = null; await sync(); }
    catch (e) { toast('A conexão não foi concluída. Tente de novo.'); }
    ui.forceRender = true; render();
  },
  async sync() { S.status.error = null; if (!B.hasToken()) return actions.reconnect(); await sync(); if (!S.status.error && !S.queue.length) toast('Tudo salvo na planilha.'); },
  async 'create-sheet'() {
    ui.busy = true; ui.msg = null; render();
    try {
      await garantirConexao();
      const seeds = M.seedRows(objToRow, S.user);
      const sp = await B.createSpreadsheet(seeds);
      S.setSpreadsheet(sp);
      await S.pull();
      go('#/setup/saldo');
    } catch (e) { ui.msg = `Não foi possível criar a planilha. ${erroAmigavel(e)}`; }
    finally { ui.busy = false; ui.forceRender = true; render(); }
  },
  async 'pick-sheet'() {
    try { await garantirConexao(); const sp = await B.pickSpreadsheet(); if (sp) await abrirPlanilha(sp); }
    catch (e) { ui.msg = `Não foi possível abrir o Google Drive. ${erroAmigavel(e)}`; ui.forceRender = true; render(); }
  },
  'open-sheet'(el) { abrirPlanilha({ id: el.dataset.id, name: el.dataset.name }); },
  'notice-ok'(el) { S.notices = S.notices.filter(n => String(n.id) !== el.dataset.id); render(); },
  'faturas-futuras'(el) { ui.faturasFuturas = el.dataset.id; ui.forceRender = true; render(); },
  'confirmar-fat'(el) { const l = S.find('Lancamentos', el.dataset.id); if (l) { M.confirmar(S, l); toast(`Confirmado na fatura: ${l.descricao}, ${money(l.valor)}.`); renderModal(); } },
  confirmar(el) {
    const l = S.find('Lancamentos', el.dataset.id); if (!l) return;
    M.confirmar(S, l);
    const f = l.forma === 'cartao' && l.fatura_id ? M.faturaInfoFromId(S, l.fatura_id) : null;
    toast(f ? `Confirmado na fatura de ${monthName(f.mes, false)}: ${l.descricao.toLowerCase()}, ${money(l.valor)}.` : `Confirmado: ${l.descricao.toLowerCase()}, ${money(l.valor)}.`);
  },
  abrir(el) {
    const m = ui.modal; if (!m) return;
    const form = el.closest('form'); if (form) readDraft(form, m);
    const atual = m.aberto !== undefined ? m.aberto : null;
    m.aberto = atual === el.dataset.campo ? null : el.dataset.campo;
    m._focar = true; m.errors = null;
    renderModal();
  },
  composicao() { openModal({ type: 'composicao' }); },
  ajuda(el) {
    const id = el.dataset.id, p = document.getElementById(`aj-${id}`); if (!p) return;
    if (!ui.ajudas) ui.ajudas = new Set();
    p.hidden = !p.hidden; if (p.hidden) ui.ajudas.delete(id); else { ui.ajudas.add(id); animarUmaVez(p); }
    el.setAttribute('aria-expanded', String(!p.hidden));
  },
  'editar-cartao'(el) { ui.editCartao = el.dataset.id || null; ui.forceRender = true; render(); if (ui.editCartao) setTimeout(() => $('form[data-form=cartao] input[name=nome]')?.focus(), 50); },
  'novo-cartao'() { ui.novoCartao = !ui.novoCartao; ui.forceRender = true; render(); if (ui.novoCartao) setTimeout(() => $('form[data-form=cartao] input[name=nome]')?.focus(), 50); },
  'fechar-toast'() { clearTimeout(ui._tt); ui.toast = null; $('#toast').innerHTML = ''; },
  'criar-cat'(el) {
    const m = ui.modal; if (!m) return; const f = el.closest('form'); if (f) readDraft(f, m);
    const nome = String(m.d.novaCatNome || '').trim().replace(/\s+/g, ' ');
    if (!nome) { toast('Dê um nome para a categoria'); return; }
    const tipo = m.d.tipo || 'saida';
    const igual = M.categorias(S, { tipo, todas: true }).find(c => normalize(c.nome) === normalize(nome));
    let id = igual?.id;
    if (!id) {
      id = `cat_${slug(nome)}_${uid('x').slice(-4)}`;
      S.upsert('Categorias', { id, nome, tipo, repasse: false, dia_transferencia: null, sistema: false, arquivada: false, ordem: M.categorias(S, { todas: true }).length + 1, forma_prevista: '' });
      const palavra = normalize(nome);
      if (palavra && !S.find('Palavras', palavra)) S.upsert('Palavras', { palavra, categoria_id: id, origem: 'inicial', usos: 0 });
    } else if (igual.arquivada) S.upsert('Categorias', { ...igual, arquivada: false });
    m.d.categoria_id = id; m.d.criandoCat = false; m.d.novaCatNome = undefined; m.errors = null; m._focar = true;
    renderModal(); toast(igual ? `Usando a categoria ${igual.nome}, que já existia.` : `Categoria ${nome} criada.`);
  },
  'cancelar-nova-cat'(el) { const m = ui.modal; if (!m) return; const f = el.closest('form'); if (f) readDraft(f, m); m.d.criandoCat = false; m.d.novaCatNome = undefined; renderModal(); },
  fora(el) { const m = ui.modal; if (!m) return; const f = el.closest('form'); if (f) readDraft(f, m); m.d.categoria_id = M.FORA; m.d.tipo = 'saida'; m.aberto = null; m.errors = null; renderModal(); },
  'proximos-mais'() { const d = ui.proximosDias || 30; ui.proximosDias = d >= 90 ? 180 : d + 30; render(); },
  rolar(el) { const a = document.getElementById(el.dataset.alvo); if (a) { a.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); a.focus({ preventScroll: true }); } },
  'ir-mes'(el) { const alvo = document.getElementById('mes-' + el.dataset.mes); if (alvo) { alvo.open = true; ui.futuroAbertos?.add(el.dataset.mes); } if (alvo) alvo.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); },
  tutorial(el) { openModal({ type: 'tutorial', passo: Number(el?.dataset?.passo || 0) }); },
  'tutorial-passo'(el) { ui.modal.passo = Number(el.dataset.passo); ui.modal._focar = true; renderModal(); },
  'tutorial-fim'() { marcarTutorial(); closeModal(); },
  async instalar() { const ev = ui.instalar; if (!ev) return; ev.prompt(); try { await ev.userChoice; } catch { /* ignora */ } ui.instalar = null; renderModal(); },
  'focar-campo'() { const i = $('#cmp'); if (i) i.focus(); },
  editar(el) { editarLanc(el.dataset.id); },
  excluir(el) { openModal({ type: 'excluir', id: el.dataset.id }); },
  fatura(el) { openModal({ type: 'fatura', id: el.dataset.id }); },
  antecipar(el) { if (ui.modal?.type !== 'fatura') return; ui.modal.antecipar = !!el.dataset.id; renderModal(); if (ui.modal.antecipar) setTimeout(() => $('.modal input[name=valor]')?.focus(), 50); },
  'excluir-pagamento'(el) { const volta = ui.modal; openModal({ type: 'excluir', id: el.dataset.id, voltar: volta ? { ...volta, antecipar: false } : null }); },
  'faturas-antigas'(el) { ui.faturasAntigas = el.dataset.id; ui.forceRender = true; render(); },
  'pagar-fatura'(el) {
    const f = M.faturaInfoFromId(S, el.dataset.id);
    const total = round2(M.faturaTotal(S, el.dataset.id) - M.pagoFatura(S, el.dataset.id));
    M.pagarFatura(S, el.dataset.id, total, f.data_vencimento <= hoje() ? f.data_vencimento : hoje());
    toast('Fatura confirmada');
  },
  orcado(el) { openModal({ type: 'orcado', cat: el.dataset.cat, mes: el.dataset.mes }); },
  categoria(el) { openModal({ type: 'categoria', id: el.dataset.id }); },
  close() { fecharPainel(); },
  'abrir-previsto'() { const novo = ui.modal; if (!novo?.dup) return; editarLanc(novo.dup.id); if (ui.modal?.type === 'editar') { ui.modal.voltar = novo; renderModal(); } },
  'close-nav'() { closeModal(); },
  'modal-bg'(el, ev) { if (ev.target === el) { if (ui.modal?.type === 'tutorial') marcarTutorial(); fecharPainel(); } },
  logout() {
    const q = S.queue.length;
    openModal({
      type: 'confirmar', title: 'Sair do Oikon?', yes: 'Sair', danger: true,
      text: `Os dados guardados neste aparelho serão apagados. A planilha no Drive não muda.${q ? ` <b>Atenção: ${q} alteração(ões) ainda não foram enviadas e serão perdidas.</b>` : ''}`,
      onYes: () => { B.signOut(); S.reset(); ui.found = null; closeModal(); go('#/login'); },
    });
  },
  'verificar-acesso'() { verificarAcesso(); },
  'sair-espera'() { B.signOut(); S.reset(); ui.found = null; ui.forceRender = true; go('#/login'); render(); },
  'admin-recarregar'() { carregarAdmin(true); },
  'admin-pagina'(el) { adm.pagina = Math.max(0, adm.pagina + Number(el.dataset.dir)); adm.editando = null; ui.forceRender = true; render(); $('.paginacao')?.scrollIntoView({ block: 'nearest' }); },
  'admin-editar'(el) { adm.editando = el.dataset.email; ui.forceRender = true; render(); $('form[data-form="admin-editar"] input')?.focus(); },
  'admin-cancelar'() { adm.editando = null; ui.forceRender = true; render(); },
  'admin-excluir'(el) {
    const email = el.dataset.email;
    openModal({ type: 'confirmar', title: 'Excluir da lista?', yes: 'Excluir', danger: true,
      text: `<b>${esc(email)}</b> perde o acesso. Se entrar de novo, aparece como pedido novo.`,
      onYes: () => { closeModal(); adminExec(() => B.adminExcluir(email), 'E-mail excluído.'); } });
  },
  'confirm-yes'() { const f = ui.modal?.onYes; if (f) f(); },
};

document.addEventListener('toggle', ev => {
  if (ev.target.classList?.contains('conta-mes')) ui.contaAberta = ev.target.open;
  if (ev.target.tagName === 'DETAILS' && ev.target.open) animarUmaVez(ev.target);
}, true);
// Animação de abertura só no gesto da pessoa (nunca a cada redesenho da tela).
function animarUmaVez(el) { el.classList.add('abrindo'); setTimeout(() => el.classList.remove('abrindo'), 240); }

document.addEventListener('click', ev => {
  const sw = ev.target.closest('a[data-swap]');
  if (sw) { ev.preventDefault(); ui.desliza = sw.dataset.dir || null; swap(sw.getAttribute('href')); return; }
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  if (el.dataset.act === 'modal-bg' && ev.target !== el) return;
  if (el.tagName === 'A' && el.dataset.act !== 'close-nav') ev.preventDefault();
  if (el.closest('.modal') && el.tagName === 'A' && !el.dataset.act) closeModal();
  fn(el, ev);
});

document.addEventListener('input', ev => {
  if (ev.target.matches('[data-search]')) {
    ui.search = ev.target.value;
    const r = route();
    const list = $('#lanc-list');
    if (list) list.innerHTML = lancList(r.q.get('mes') || monthOf(hoje()), r.q.get('cat'), r.q.get('f') || 'todos');
  }
  if (ev.target.id === 'cmp') { const b = ev.target.form?.querySelector('button'); if (b) b.disabled = !ev.target.value.trim(); }
});

// Acordeões do Futuro: lembra quais meses estão abertos entre um redesenho e outro.
document.addEventListener('toggle', ev => {
  const d = ev.target;
  if (d instanceof HTMLDetailsElement && d.classList.contains('lanc-fut')) { ui.lancFutAberto = d.open; return; }
  if (!(d instanceof HTMLDetailsElement) || !d.classList.contains('mes-fut')) return;
  if (!ui.futuroAbertos) ui.futuroAbertos = new Set();
  if (d.open) ui.futuroAbertos.add(d.dataset.mes); else ui.futuroAbertos.delete(d.dataset.mes);
}, true);

// Teclado: Esc fecha o painel; "/" ou "n" leva ao campo de lançamento (8.2, 8.12).
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && ui.modal) { ev.preventDefault(); if (ui.modal.type === 'tutorial') marcarTutorial(); fecharPainel(); return; }
  const t = ev.target;
  const digitando = t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);
  if (!digitando && !ui.modal && !ev.ctrlKey && !ev.metaKey && !ev.altKey && (ev.key === '/' || ev.key === 'n' || ev.key === 'N')) {
    const i = $('#cmp');
    if (i) { ev.preventDefault(); i.focus(); }
  }
});
// Troca entre celular e computador (960px): redesenha com a navegação certa.
matchMedia('(min-width: 960px)').addEventListener('change', () => { ui.forceRender = true; render(); });

document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.matches('[data-change]') && ui.modal && (ui.modal.type === 'novo' || ui.modal.type === 'editar')) {
    readDraft(t.form, ui.modal);
    ui.modal.errors = null;
    renderModal();
  }
});

const forms = {
  'admin-adicionar'(fd, form) {
    const email = String(fd.get('email') || '').trim().toLowerCase();
    if (adm.lista?.some(p => p.email === email)) { toast('Esse e-mail já está na lista.', 'atencao'); return; }
    form.reset();
    adminExec(() => B.adminSalvar(email, true), 'E-mail liberado.');
  },
  'admin-editar'(fd, form) {
    const email = String(fd.get('email') || '').trim().toLowerCase(), antigo = form.dataset.antigo;
    if (email !== antigo && adm.lista?.some(p => p.email === email)) { toast('Esse e-mail já está na lista.', 'atencao'); return; }
    const p = adm.lista?.find(x => x.email === antigo);
    const liberado = fd.get('liberado') === 'on';
    const mudou = !p || p.liberado !== liberado || p.novo;
    adminExec(() => B.adminSalvar(email, liberado, antigo), mudou ? (liberado ? 'Acesso liberado.' : 'Acesso desativado.') : 'E-mail atualizado.');
  },
  composer(fd, form) {
    const t = String(fd.get('t') || '').trim();
    if (!t) return;
    novoDraft(t); // o campo só é limpo depois de confirmar (8.2)
  },
  draft(fd, form, submitter) {
    const m = ui.modal;
    readDraft(form, m);
    // Confirmou com a nova categoria ainda aberta: cria a categoria e mostra o resto (ex.: orçado) antes de salvar.
    if (m.d.criandoCat) { actions['criar-cat'](form); return; }
    const e = validar(m);
    if (Object.keys(e).length) {
      m.errors = e;
      if (m.type === 'novo') { m.aberto = e.valor ? 'valor' : e.categoria ? 'categoria' : e.forma ? 'forma' : e.vezes ? 'repeticao' : m.aberto; m._focar = true; }
      renderModal(); return;
    }
    if (m.type === 'novo') contarUso('l');
    salvarDraft(m, submitter?.value || 'salvar');
  },
  excluir(fd) {
    const l = S.find('Lancamentos', fd.get('id'));
    if (l) { M.excluir(S, l, fd.get('alcance') || 'esta'); toast(M.ehPagamentoFatura(l) ? 'Pagamento excluído.' : 'Lançamento excluído.'); }
    const v = ui.modal?.voltar;
    if (v && v.type === 'fatura') openModal(v); else closeModal();
  },
  orcado(fd, form, submitter) {
    const v = parseMoney(fd.get('valor'));
    const mes = String(fd.get('mes')), cat = String(fd.get('cat'));
    if (submitter?.value === 'remover' || (v === null && String(fd.get('valor') || '').trim() === '')) {
      const repetir = submitter?.value === 'repetir';
      M.removerOrcado(S, cat, mes, repetir);
      let n = 0;
      if (submitter?.value === 'remover') fd.getAll('excluir_prev').forEach(id => { const l = S.find('Lancamentos', String(id)); if (l && l.situacao === 'previsto') { M.excluir(S, l, 'esta'); n++; } });
      closeModal(); toast(`${repetir ? `Sem orçado em ${monthName(mes, false)} e nos próximos 12 meses` : `Sem orçado em ${monthName(mes, false)}`}${n ? ` · ${n} ${n === 1 ? 'previsto excluído' : 'previstos excluídos'}` : ''}`); return;
    }
    if (v === null || v < 0) { toast('Informe um valor'); return; }
    M.setOrcado(S, cat, mes, v, submitter?.value === 'repetir');
    closeModal(); toast('Orçado salvo');
  },
  antecipar(fd) {
    const v = parseMoney(fd.get('valor'));
    if (!v || v <= 0) { toast('Informe o valor pago'); return; }
    const id = String(fd.get('id'));
    M.pagarAntecipado(S, id, v, String(fd.get('data') || hoje()), String(fd.get('forma') || 'pix'));
    const fi = M.faturaInfoFromId(S, id);
    const fx = fi && M.faturasDoCartao(S, fi.cartao_id).find(x => x.id === id);
    ui.modal = { type: 'fatura', id }; renderModal();
    toast(`Pagamento de ${money(v)} registrado.${fx ? (fx.falta > 0 ? ` Falta pagar ${money(fx.falta)}.` : ' A fatura prevista está paga.') : ''}`);
  },
  pagar(fd) {
    const v = parseMoney(fd.get('valor'));
    if (v === null) { toast('Informe o valor cobrado'); return; }
    M.pagarFatura(S, fd.get('id'), v, String(fd.get('data') || hoje()));
    closeModal(); toast('Pagamento confirmado');
  },
  categoria(fd) {
    const id = String(fd.get('id') || '');
    const nome = String(fd.get('nome') || '').trim();
    if (!nome) return;
    const prev = id ? M.categoria(S, id) : null;
    const arquivar = fd.get('arquivada') === 'on';
    if (prev && arquivar && !prev.arquivada) {
      const futuros = S.get('Lancamentos').filter(l => l.categoria_id === id && l.situacao === 'previsto' && l.data > hoje());
      if (futuros.length) {
        const mover = String(fd.get('mover') || '');
        if (!mover) { ui.modal.error = 'Escolha para qual categoria mover os previstos futuros.'; renderModal(); return; }
        futuros.forEach(l => S.upsert('Lancamentos', { ...l, categoria_id: mover }));
      }
      S.get('Orcamento').filter(o => o.categoria_id === id && o.mes > monthOf(hoje())).forEach(o => S.remove('Orcamento', `${o.categoria_id}|${o.mes}`));
    }
    const novoId = id || `cat_${slug(nome)}_${uid('x').slice(-4)}`;
    const cats = M.categorias(S, { todas: true });
    S.upsert('Categorias', {
      ...(prev || {}), id: novoId, nome, tipo: String(fd.get('tipo') || 'saida'),
      repasse: false, dia_transferencia: null, // repasse foi retirado em 29/10: mesada é uma categoria comum
      sistema: false, arquivada: arquivar, ordem: prev?.ordem ?? cats.length + 1,
      forma_prevista: String(fd.get('forma_prevista') ?? prev?.forma_prevista ?? ''),
    });
    const novas = new Set(String(fd.get('palavras') || '').split(',').map(normalize).map(s => s.trim()).filter(Boolean));
    S.get('Palavras').filter(p => p.categoria_id === novoId && !novas.has(p.palavra)).forEach(p => S.remove('Palavras', p.palavra));
    novas.forEach(p => { const ex = S.find('Palavras', p); if (!ex || ex.categoria_id !== novoId) S.upsert('Palavras', { palavra: p, categoria_id: novoId, origem: 'inicial', usos: ex?.usos || 0 }); });
    closeModal(); toast('Categoria salva');
  },
  cartao(fd) { salvarCartao(fd); ui.novoCartao = false; ui.editCartao = null; ui.forceRender = true; toast('Cartão salvo'); },
  'setup-cartao'(fd, form) { salvarCartao(fd); form.reset(); ui.forceRender = true; render(); },
  'setup-saldo'(fd) {
    const v = parseMoney(fd.get('saldo'));
    if (v === null) { toast('Informe o saldo'); return; }
    S.setConfig('saldo_inicial', v);
    S.setConfig('data_saldo_inicial', hoje());
    go('#/setup/cartoes');
  },
  'setup-orcamento'(fd, form, submitter) {
    const mes = monthOf(hoje());
    const repetir = submitter?.value === 'repetir';
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith('o_')) continue;
      const n = parseMoney(v);
      if (n === null) continue;
      M.setOrcado(S, k.slice(2), mes, n, repetir);
    }
    toast('Orçamento salvo');
    go('#/setup/compartilhar');
  },
  orcamentos(fd, form, submitter) {
    const mes = String(fd.get('mes'));
    const repetir = submitter?.value === 'repetir';
    let n = 0, erro = '';
    form.querySelectorAll('input[name^="o_"]').forEach(inp => {
      const txt = inp.value.trim();
      if (txt === (inp.dataset.orig || '')) return;
      const cat = inp.name.slice(2);
      if (txt === '') { M.removerOrcado(S, cat, mes, repetir); n++; return; }
      const v = parseMoney(txt);
      if (v === null || v < 0) { erro = M.categoria(S, cat)?.nome || cat; return; }
      M.setOrcado(S, cat, mes, v, repetir); n++;
    });
    if (erro) { toast(`Valor inválido em ${erro}.`); return; }
    if (!n) { toast('Nada mudou.'); return; }
    toast(`${n} ${n === 1 ? 'categoria salva' : 'categorias salvas'} em ${monthName(mes, false)}${repetir ? ' e nos próximos 12 meses' : ''}.`);
    ui.forceRender = true; render();
  },
  ajuste(fd) {
    const v = parseMoney(fd.get('real'));
    if (v === null) { toast('Informe quanto tem na conta hoje.'); return; }
    const dif = M.ajustarSaldo(S, v);
    toast(dif ? `Saldo atualizado para ${money(v)}.` : 'O saldo já estava certo.');
    go('#/inicio');
  },
};

function salvarCartao(fd) {
  const id = String(fd.get('id') || '') || `car_${slug(String(fd.get('nome')))}_${uid('x').slice(-4)}`;
  const prev = M.cartao(S, id);
  S.upsert('Cartoes', {
    ...(prev || {}), id, nome: String(fd.get('nome')).trim(), titular: String(fd.get('titular')).trim(),
    dia_fechamento: Math.min(31, Math.max(1, Number(fd.get('fech')))), dia_vencimento: Math.min(31, Math.max(1, Number(fd.get('venc')))),
    ativo: prev ? fd.get('ativo') === 'on' : true,
  });
}

document.addEventListener('submit', ev => {
  const form = ev.target.closest('form[data-form]');
  if (!form) return;
  ev.preventDefault();
  const fn = forms[form.dataset.form];
  if (!fn) return;
  if (!form.checkValidity()) { form.reportValidity(); return; }
  ui.forceRender = true;
  fn(new FormData(form), form, ev.submitter);
});

// ---------- Conexão com o Google ----------
// O Google só entrega uma conexão nova a partir de um toque na tela. Então, quando ela venceu
// (ou está para vencer), o app renova sozinho no primeiro toque, sem pedir nada. Até lá, mostra
// os dados guardados no aparelho. O aviso com "Reconectar" só aparece se a renovação falhar.
const auth = { emCurso: false, falhou: false };
async function renovarConexao() {
  if (DEMO || !S.user || !S.spreadsheet || auth.emCurso || auth.falhou) return;
  if (!B.temSessao() && !B.tokenClient) return;
  if (B.hasToken() && B.minutesLeft() > 10) return;
  // Conexão antiga (sem sessão no servidor): quando vence, mostra o "Reconectar" de sempre.
  // Reconectar já cria a sessão, e daí em diante o app renova sozinho.
  if (CONFIG.AUTH_URL && !B.temSessao()) {
    if (!B.hasToken()) { auth.falhou = true; S.status.authNeeded = true; setTimeout(() => { ui.forceRender = true; render(); }, 0); }
    return;
  }
  auth.emCurso = true;
  try {
    // Com sessão no servidor, renova sem janela; sem ela, tenta o modo silencioso do Google.
    if (B.temSessao()) await B.renovar();
    else await B.signIn(S.user.email, { silent: true });
    S.status.authNeeded = false; S.status.error = null;
    await sync();
  } catch (e) {
    auth.falhou = !B.hasToken();
    if (auth.falhou) S.status.authNeeded = true;
  } finally {
    auth.emCurso = false;
    // Redesenha depois que o toque terminou, para não engolir o clique que disparou a renovação.
    setTimeout(() => { ui.forceRender = true; render(); }, 0);
  }
}
document.addEventListener('click', () => { renovarConexao(); }, true);
// Com sessão no servidor, mantém a conexão em dia mesmo sem toque (a cada 5 min confere).
setInterval(() => { if (B.temSessao() && document.visibilityState === 'visible') renovarConexao(); }, 5 * 60000);
document.addEventListener('keydown', ev => { if (ev.key === 'Enter') renovarConexao(); }, true);

// ---------- Início do app ----------
S.subscribe(() => render());
window.addEventListener('hashchange', () => { trackNav(); ui.forceRender = true; closeModal(); if (route().name === 'admin' && adm.lista) carregarAdmin(true); render(); window.scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.spreadsheet) {
    const last = S.s.lastSync ? Date.parse(S.s.lastSync) : 0;
    if (Date.now() - last > 60000) sync();
  }
});

// ---------- Contadores de uso ----------
// Guarda no aparelho quantas vezes o app foi aberto e quantos lançamentos foram feitos, por dia,
// e envia ao servidor de login. Nunca envia valores, descrições ou categorias.
const USO_KEY = 'af_uso';
const hojeLocal = () => new Date().toLocaleDateString('sv-SE');
function contarUso(campo) {
  if (DEMO) return;
  let p = {};
  try { p = JSON.parse(localStorage.getItem(USO_KEY) || '{}'); } catch { p = {}; }
  const d = p[hojeLocal()] || { a: 0, l: 0 };
  d[campo] += 1; p[hojeLocal()] = d;
  try { localStorage.setItem(USO_KEY, JSON.stringify(p)); } catch { /* ignora */ }
}
let enviandoUso = false;
async function enviarUso() {
  if (DEMO || enviandoUso || !B.temSessao?.()) return;
  let p = {};
  try { p = JSON.parse(localStorage.getItem(USO_KEY) || '{}'); } catch { p = {}; }
  if (!Object.keys(p).length) return;
  enviandoUso = true;
  try { if (await B.registrarUso(p)) localStorage.removeItem(USO_KEY); } catch { /* tenta de novo depois */ }
  finally { enviandoUso = false; }
}
let escondidoEm = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { escondidoEm = Date.now(); enviarUso(); return; }
  // Voltar depois de 30 minutos fora conta como nova abertura.
  if (escondidoEm && Date.now() - escondidoEm > 30 * 60000 && S.spreadsheet) { contarUso('a'); enviarUso(); }
});

// ---------- Puxar para atualizar (celular) ----------
// Com a tela no topo, arrastar para baixo busca a planilha na hora.
const ptr = { y0: null, dy: 0, ativo: false };
function ptrEl() {
  let el = $('#ptr');
  if (!el) { el = document.createElement('div'); el.id = 'ptr'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = ic('refresh-cw'); document.body.appendChild(el); }
  return el;
}
function ptrMostrar(dy, pronto) {
  const el = ptrEl(), d = Math.min(dy, 90);
  el.style.transform = `translate(-50%, ${d - 48}px) rotate(${d * 3}deg)`;
  el.style.opacity = String(Math.min(1, d / 50));
  el.classList.toggle('pronto', pronto);
}
document.addEventListener('touchstart', ev => {
  if (DESK() || ptr.ativo || ui.modal || !S.spreadsheet || window.scrollY > 0 || ev.touches.length !== 1) { ptr.y0 = null; return; }
  ptr.y0 = ev.touches[0].clientY; ptr.dy = 0;
}, { passive: true });
document.addEventListener('touchmove', ev => {
  if (ptr.y0 === null) return;
  ptr.dy = (ev.touches[0].clientY - ptr.y0) * 0.5;
  if (ptr.dy <= 0 || window.scrollY > 0) { ptr.y0 = null; ptrEl().style.opacity = '0'; return; }
  ptrMostrar(ptr.dy, ptr.dy >= 60);
}, { passive: true });
document.addEventListener('touchend', async () => {
  if (ptr.y0 === null) return;
  ptr.y0 = null;
  const el = ptrEl();
  if (ptr.dy < 60) { el.style.transition = 'transform 200ms, opacity 200ms'; el.style.opacity = '0'; el.style.transform = 'translate(-50%, -48px)'; setTimeout(() => { el.style.transition = ''; }, 220); return; }
  ptr.ativo = true;
  el.style.transition = 'transform 200ms'; el.style.transform = 'translate(-50%, 24px)'; el.classList.add('girando');
  const t0 = Date.now();
  try { await sync(); } finally {
    await new Promise(r => setTimeout(r, Math.max(0, 600 - (Date.now() - t0))));
    el.classList.remove('girando', 'pronto'); el.style.opacity = '0'; el.style.transform = 'translate(-50%, -48px)';
    setTimeout(() => { el.style.transition = ''; ptr.ativo = false; }, 220);
    ui.forceRender = true; render();
  }
});

// Arrastar para o lado troca o mês nas telas com a régua de meses.
const arrasto = { x0: null, y0: 0 };
document.addEventListener('touchstart', ev => {
  arrasto.x0 = null;
  if (DESK() || ui.modal || ev.touches.length !== 1 || !$('.regua-mes')) return;
  if (ev.target.closest('input, textarea, select, .filtros, .atalhos, [data-sem-arrasto]')) return;
  arrasto.x0 = ev.touches[0].clientX; arrasto.y0 = ev.touches[0].clientY;
}, { passive: true });
document.addEventListener('touchend', ev => {
  if (arrasto.x0 === null) return;
  const t = ev.changedTouches[0], dx = t.clientX - arrasto.x0, dy = t.clientY - arrasto.y0;
  arrasto.x0 = null;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2) return;
  const a = $(`.regua-mes a[data-dir="${dx < 0 ? 'prox' : 'ant'}"]`);
  if (a) { ui.desliza = a.dataset.dir; swap(a.getAttribute('href')); }
}, { passive: true });

// Demonstração com dados de exemplo (?demo=exemplo): monta uma casa fictícia do zero, já configurada.
// Usa as mesmas regras do app (recorrências, parcelas, faturas). Depois troca o endereço para ?demo=1,
// para recarregar a página sem apagar o que a pessoa testou.
async function montarExemplo() {
  ['af_mock_db', 'af_mock_signed'].forEach(k => localStorage.removeItem(k));
  try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch { /* opcional */ }
  B.db = { files: {} };
  const lag = B._lag; B._lag = async () => {};
  S.reset();
  await B.signIn();
  S.setUser({ email: 'ana@exemplo.com', name: 'Ana' });
  const sp = await B.createSpreadsheet(M.seedRows(objToRow, S.user));
  S.setSpreadsheet({ ...sp, name: 'Casa da Ana e do Lucas (exemplo)' });
  await S.pull();
  const h = hoje(), mes = monthOf(h), ant = addMonthKey(mes, -1);
  const dia = (m, d) => `${m}-${String(d).padStart(2, '0')}`;
  const ate = d => d <= h;
  S.upsert('Config', { chave: 'saldo_inicial', valor: 1900 });
  S.upsert('Config', { chave: 'data_saldo_inicial', valor: dia(mes, 1) });
  S.upsert('Cartoes', { id: 'car_roxo', nome: 'Cartão roxo', titular: 'Ana', dia_fechamento: 3, dia_vencimento: 10, ativo: true });
  S.upsert('Cartoes', { id: 'car_azul', nome: 'Cartão azul', titular: 'Lucas', dia_fechamento: 20, dia_vencimento: 27, ativo: true });
  const orc = { cat_salario: 8400, cat_moradia: 2650, cat_mercado: 1500, cat_transporte: 600, cat_restaurantes: 500, cat_saude: 300, cat_assinaturas: 120, cat_lazer: 400, cat_compras: 450, cat_reserva: 1000 };
  Array.from({ length: 14 }, (_, i) => addMonthKey(ant, i)).forEach(m => Object.entries(orc).forEach(([c, v]) => S.upsert('Orcamento', { categoria_id: c, mes: m, valor: v, origem: 'manual' })));
  const novo = (descricao, valor, categoria_id, forma, data, extra = {}) => M.salvarNovo(S, {
    tipo: (M.categoria ? M.categoria(S, categoria_id)?.tipo : null) || S.find('Categorias', categoria_id)?.tipo || 'saida',
    descricao, valor, categoria_id, forma, cartao_id: extra.cartao || '', data, ...extra,
  }, h);
  // Recorrências mensais (começam no mês passado; as futuras ficam previstas).
  novo('Salário Ana', 4800, 'cat_salario', 'pix', dia(ant, 5), { repeticao: 'mensal' });
  novo('Salário Lucas', 3600, 'cat_salario', 'pix', dia(ant, 6), { repeticao: 'mensal' });
  novo('Aluguel', 2100, 'cat_moradia', 'boleto', dia(ant, 10), { repeticao: 'mensal' });
  novo('Luz', 180, 'cat_moradia', 'pix', dia(ant, 15), { repeticao: 'mensal' });
  novo('Internet', 110, 'cat_moradia', 'debito', dia(ant, 18), { repeticao: 'mensal' });
  novo('Streaming', 45, 'cat_assinaturas', 'cartao', dia(ant, 12), { repeticao: 'mensal', cartao: 'car_roxo' });
  novo('Música', 22, 'cat_assinaturas', 'cartao', dia(ant, 14), { repeticao: 'mensal', cartao: 'car_azul' });
  novo('Reserva de emergência', 1000, 'cat_reserva', 'pix', dia(ant, 28), { repeticao: 'mensal' });
  novo('Sofá', 1800, 'cat_compras', 'cartao', dia(ant, 8), { repeticao: 'parcelada', vezes: 6, cartao: 'car_azul' });
  novo('IPVA', 1900, 'cat_transporte', 'boleto', dia(addMonthKey(mes, 3), 15));
  novo('Seguro do carro', 2400, 'cat_transporte', 'cartao', dia(addMonthKey(mes, 1), 22), { repeticao: 'parcelada', vezes: 4, cartao: 'car_roxo' });
  // Gastos avulsos do mês passado e deste mês (só até hoje).
  const avulsos = [
    ['Mercado', 420, 'cat_mercado', 'cartao', 3, 'car_roxo'], ['Feira', 85, 'cat_mercado', 'pix', 7], ['Mercado', 310, 'cat_mercado', 'cartao', 14, 'car_azul'],
    ['Padaria', 38, 'cat_mercado', 'pix', 19], ['Mercado', 265, 'cat_mercado', 'cartao', 24, 'car_roxo'],
    ['Gasolina', 230, 'cat_transporte', 'cartao', 9, 'car_azul'], ['Uber', 42, 'cat_transporte', 'cartao', 16, 'car_roxo'], ['Gasolina', 210, 'cat_transporte', 'cartao', 25, 'car_azul'],
    ['Jantar', 168, 'cat_restaurantes', 'cartao', 11, 'car_roxo'], ['Almoço', 64, 'cat_restaurantes', 'pix', 21], ['Ifood', 72, 'cat_restaurantes', 'cartao', 26, 'car_roxo'],
    ['Farmácia', 58, 'cat_saude', 'pix', 13], ['Cinema', 76, 'cat_lazer', 'cartao', 17, 'car_azul'], ['Presente', 120, 'cat_compras', 'pix', 22],
  ];
  [ant, mes].forEach(m => avulsos.forEach(([d, v, c, f, n, cartao]) => {
    const data = dia(m, Math.min(n, Number(lastDayOfMonth(m).slice(8))));
    if (ate(data)) novo(d, m === mes ? round2(v * 0.9) : v, c, f, data, { cartao: cartao || '', situacao: 'confirmado' });
  }));
  // Faturas do mês passado já pagas.
  S.get('Faturas').filter(f => f.data_vencimento < h).forEach(f => S.upsert('Faturas', { ...f, situacao: 'paga', data_pagamento: f.data_vencimento }));
  await sync();
  B._lag = lag;
  history.replaceState(null, '', location.pathname + '?demo=1#/inicio');
}

async function boot() {
  if (DEMO && params.get('demo') === 'exemplo') { try { await montarExemplo(); } catch (e) { console.error('Exemplo', e); } }
  // Voltando da tela do Google: termina o login antes de tudo.
  const volta = DEMO ? null : await B.voltaDoGoogle();
  if (volta?.aguardando) { ui.forceRender = true; render(); }
  if (volta?.erro) toast(volta.erro === 'access_denied' ? 'O login foi cancelado.' : 'O login não foi concluído. Tente de novo.', 'atencao');
  if (volta?.ok) {
    auth.falhou = false; S.status.authNeeded = false;
    if (!S.user) {
      try { S.setUser(await B.getUser()); ui.found = null; go('#/setup/planilha'); } catch (e) { handleError(e); }
    } else if (volta.hash) go(volta.hash);
  }
  if (B.aguardando && !volta) verificarAcesso({ silencioso: true });
  // Primeira abertura depois do controle de acesso: busca no servidor se esta conta é admin.
  else if (!DEMO && B.temSessao() && !('admin' in (B.acesso || {}))) B.renovar().then(() => { ui.forceRender = true; render(); }).catch(() => {});
  try { await B.init(); } catch (e) { ui.bootError = 'Não foi possível carregar o login do Google. Verifique a internet e recarregue.'; }
  ui.forceRender = true; render();
  if (S.user && S.spreadsheet) {
    contarUso('a'); setTimeout(enviarUso, 3000);
    if (B.hasToken() || await B.garantirToken()) { sync(); if (B.acesso?.admin && !DEMO) B.adminLista().then(() => { ui.forceRender = true; render(); }).catch(() => {}); }
    else { S.status.authNeeded = true; if (CONFIG.AUTH_URL && !B.temSessao()) auth.falhou = true; ui.forceRender = true; render(); }
  }
  if ('serviceWorker' in navigator && !DEMO) {
    // Versão nova instalada: recarrega uma vez para usar os arquivos novos (sem precisar limpar nada).
    const tinha = !!navigator.serviceWorker.controller;
    let recarregou = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!tinha || recarregou || (S.queue.length && !navigator.onLine)) return;
      recarregou = true; location.reload();
    });
    navigator.serviceWorker.register('./sw.js?v=97', { updateViaCache: 'none' }).catch(() => {});
  }
}
boot();
