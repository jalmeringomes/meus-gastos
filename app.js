'use strict';
const CHAVE_LOCAL = 'meus-gastos-v1';
const TIPOS = { abastecimento: 'Abastecimento', manutencao: 'Manutenção', familia: 'Família' };
const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];

/* Placas e nomes NÃO ficam no código (ele é público): vêm da planilha ou dos Ajustes. */
const padrao = () => ({
  registros: [], pendentes: {}, ultimas: {}, conexao: { url: '', chave: '' }, listasPendentes: false, ultimaSync: '',
  listas: { placas: [], pessoas: [], areas: ['Saúde','Educação','Alimentação','Lazer','Outro'],
    ocorrencias: ['Troca de óleo','Pneus','Outros'], combustiveis: ['Álcool','Gasolina'] }
});
let db = carregar();
let tela = 'inicio', rascunho = null, aviso = '', confirmando = false;
let filtro = 'todos', mesVisto = hoje().slice(0, 7), periodo = 'tudo';
let sincronizando = false, repetir = false, erroSync = '';
let novos = {}, remover = '';

function carregar() {
  const bruto = localStorage.getItem(CHAVE_LOCAL);
  if (!bruto) return padrao();
  try {
    const salvo = JSON.parse(bruto);
    return { ...padrao(), ...salvo, listas: { ...padrao().listas, ...salvo.listas } };
  } catch (e) {
    localStorage.setItem(CHAVE_LOCAL + '-corrompido', bruto);
    return padrao();
  }
}
function gravar() {
  try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(db)); return true; }
  catch (e) { toast('Não consegui salvar no celular: armazenamento cheio.'); return false; }
}

/* ---------- utilidades ---------- */
function hoje() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const soma = l => Math.round(l.reduce((a, r) => a + r.valor, 0) * 100) / 100;
const dataCurta = d => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
const nomeMes = m => `${MESES[+m.slice(5, 7) - 1]} de ${m.slice(0, 4)}`;
function outroMes(m, passo) { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + passo, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function numero(txt, dinheiro) {
  let s = String(txt ?? '').replace(/[^\d.,-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (dinheiro && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
const paraCampo = n => (n || n === 0) && n !== '' ? String(n).replace('.', ',') : '';
function novoId() { return crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2); }
let tToast;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(tToast); tToast = setTimeout(() => t.classList.remove('on'), 2800);
}
const ordenados = () => [...db.registros].sort((a, b) => b.data.localeCompare(a.data) || String(b.atualizado).localeCompare(String(a.atualizado)));
function titulo(r) {
  if (r.tipo === 'abastecimento') return [r.combustivel, r.placa].filter(Boolean).join(' · ') || 'Abastecimento';
  if (r.tipo === 'manutencao') return [r.ocorrencia, r.placa].filter(Boolean).join(' · ') || 'Manutenção';
  return r.descricao || r.area || 'Gasto';
}
function detalhe(r) {
  const p = [dataCurta(r.data)];
  if (r.tipo === 'abastecimento') { if (r.litros) p.push(paraCampo(r.litros) + ' L'); if (r.km) p.push(r.km + ' km'); }
  else if (r.tipo === 'manutencao') { if (r.descricao) p.push(r.descricao); }
  else p.push(...[r.pessoa, r.area].filter(Boolean));
  return p.join(' · ');
}
const linha = r => `<button class="linha" data-acao="editar" data-id="${esc(r.id)}">
  <span class="ponto ${esc(r.tipo)}"></span>
  <span class="meio"><b>${esc(titulo(r))}</b><span>${esc(detalhe(r))}${db.pendentes[r.id] && db.conexao.url ? ' · <span class="marca-pend">pendente</span>' : ''}</span></span>
  <span class="valor">${brl(r.valor)}</span></button>`;
const lista = (l, vazio) => `<div class="bloco">${l.length ? l.map(linha).join('') : `<p class="vazio">${vazio}</p>`}</div>`;

/* ---------- telas ---------- */
function estadoSync() {
  const n = Object.keys(db.pendentes).length + (db.listasPendentes ? 1 : 0);
  if (!db.conexao.url) return ['pend', 'Só neste celular'];
  if (sincronizando) return ['pend', 'Sincronizando…'];
  if (!navigator.onLine) return ['pend', n ? `Sem internet · ${n}` : 'Sem internet'];
  if (erroSync) return ['erro', n ? `Falhou · ${n}` : 'Falhou'];
  if (n) return ['pend', `${n} pendente${n > 1 ? 's' : ''}`];
  return ['', 'Sincronizado'];
}
function desenharTopo() {
  const nomes = { inicio: 'Meus gastos', form: rascunho && rascunho.id ? 'Editar' : 'Novo', resumo: 'Resumo', historico: 'Histórico', ajustes: 'Ajustes' };
  const [cls, txt] = estadoSync();
  document.getElementById('topo').innerHTML = `<h1>${nomes[tela]}</h1><div class="acoes-topo">
    <button class="sync ${cls}" data-acao="sync">${txt}</button>
    <button class="icone" data-acao="ir" data-v="ajustes" aria-label="Ajustes"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg></button></div>`;
}
/* mês em andamento é comparado com o anterior só até o mesmo dia */
function anterior(m) {
  const antesM = outroMes(m, -1), emCurso = m === hoje().slice(0, 7), dia = hoje().slice(8);
  return { mes: antesM, regs: doMes(antesM).filter(r => !emCurso || r.data.slice(8) <= dia),
    nome: MESES[+antesM.slice(5, 7) - 1] + (emCurso ? ` (até dia ${+dia})` : '') };
}
function comparar(atual, antes, nome) {
  if (!antes) return atual ? `sem gastos em ${nome}` : '';
  const dif = atual - antes;
  if (Math.abs(dif) < 0.005) return `igual a ${nome}`;
  return `${dif > 0 ? '▲' : '▼'} ${brl(Math.abs(dif))} (${Math.round(Math.abs(dif) / antes * 100)}%) ${dif > 0 ? 'acima' : 'abaixo'} de ${nome}`;
}
const doMes = m => db.registros.filter(r => r.data.startsWith(m));

function tInicio() {
  const m = hoje().slice(0, 7), atual = doMes(m), ant = anterior(m);
  const mini = t => `<div class="mini">${TIPOS[t]}<b>${brl(soma(atual.filter(r => r.tipo === t)))}</b></div>`;
  const icones = {
    abastecimento: ['Abastecer', '#1D4ED8', 'M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8l-3-3'],
    manutencao: ['Manutenção', '#A14A06', 'M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8 6.2 21l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-3-3z'],
    familia: ['Família', '#6D28D9', 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z']
  };
  return `${!db.conexao.url ? '<button class="botao claro" data-acao="ir" data-v="ajustes">Conectar à planilha</button>' : ''}
  <div class="cartao"><div><small>Total de ${nomeMes(m)}</small><div class="grande">${brl(soma(atual))}</div>
    <small>${comparar(soma(atual), soma(ant.regs), ant.nome)}</small></div>
    <div class="grade3">${Object.keys(TIPOS).map(mini).join('')}</div></div>
  <h2>Anotar agora</h2>
  <div class="grade3">${Object.entries(icones).map(([t, [n, cor, d]]) => `<button class="atalho" data-acao="novo" data-v="${t}"><svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="${cor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>${n}</button>`).join('')}</div>
  <h2>Últimos lançamentos</h2>${lista(ordenados().slice(0, 5), 'Nada anotado ainda.')}`;
}

function chips(campo, opcoes) {
  const todas = [...new Set([...opcoes, rascunho[campo]].filter(Boolean))];
  if (!todas.length) return `<button class="chip" data-acao="ir" data-v="ajustes">Cadastrar em Ajustes</button>`;
  return `<div class="chips">${todas.map(o => `<button class="chip" data-acao="chip" data-campo="${campo}" data-v="${esc(o)}" aria-pressed="${rascunho[campo] === o}">${esc(o)}</button>`).join('')}</div>`;
}
const grupo = (rotulo, campo, opcoes) => `<div class="campo" role="group" aria-label="${rotulo}"><span>${rotulo}</span>${chips(campo, opcoes)}</div>`;
const entrada = (rotulo, campo, extra = '') => `<label class="campo">${rotulo}<input data-campo="${campo}" value="${esc(rascunho[campo])}" ${extra}></label>`;
function porLitro() {
  const v = numero(rascunho.valor, true), l = numero(rascunho.litros);
  return v && l ? brl(v / l) : '—';
}
function tForm() {
  const r = rascunho, L = db.listas, num = 'class="num" inputmode="decimal" placeholder="0,00" autocomplete="off"';
  let campos = '';
  if (r.tipo === 'abastecimento') campos = `${grupo('Placa', 'placa', L.placas)}${grupo('Combustível', 'combustivel', L.combustiveis)}
    <div class="grade2">${entrada('Valor total (R$)', 'valor', num)}${entrada('Litros', 'litros', num)}</div>
    <div class="info"><span>Preço por litro</span><strong id="porLitro">${porLitro()}</strong></div>
    ${entrada('Km do painel (opcional)', 'km', 'inputmode="numeric" autocomplete="off"')}`;
  if (r.tipo === 'manutencao') campos = `${grupo('Placa', 'placa', L.placas)}${grupo('Ocorrência', 'ocorrencia', L.ocorrencias)}
    ${entrada('Descrição (opcional)', 'descricao', 'autocomplete="off"')}${entrada('Preço (R$)', 'valor', num)}`;
  if (r.tipo === 'familia') campos = `${grupo('Para quem', 'pessoa', L.pessoas)}${grupo('Área de interesse', 'area', L.areas)}
    ${entrada('Descrição', 'descricao', 'autocomplete="off" placeholder="O que foi comprado?"')}${entrada('Preço (R$)', 'valor', num)}`;
  return `${r.id ? '' : `<div class="segmentos">${Object.entries(TIPOS).map(([t, n]) => `<button data-acao="tipo" data-v="${t}" aria-pressed="${r.tipo === t}">${n}</button>`).join('')}</div>`}
  ${entrada('Data', 'data', 'type="date"')}${campos}
  ${aviso ? `<p class="aviso" role="alert">${esc(aviso)}</p>` : ''}
  <button class="botao" data-acao="salvar">${r.id ? 'Salvar alteração' : 'Salvar'}</button>
  ${r.id ? `<button class="botao perigo" data-acao="excluir">${confirmando ? 'Toque de novo para excluir' : 'Excluir lançamento'}</button>
    <button class="botao claro" data-acao="ir" data-v="historico">Cancelar</button>` : ''}`;
}

function tResumo() {
  const ant = anterior(mesVisto), atual = doMes(mesVisto), antes = ant.regs;
  const bloco = (nome, base, chave, rotulo = k => k) => {
    const chaves = [...new Set([...atual, ...antes].filter(base).map(chave))];
    if (!chaves.length) return '';
    const itens = chaves.map(k => {
      const a = soma(atual.filter(r => base(r) && chave(r) === k)), b = soma(antes.filter(r => base(r) && chave(r) === k));
      return { k, a, b };
    }).sort((x, y) => y.a - x.a);
    return `<h2>${nome}</h2><div class="bloco">${itens.map(i => `<div class="linha"><span class="meio"><b>${esc(rotulo(i.k) || 'Sem informação')}</b><span>${comparar(i.a, i.b, ant.nome)}</span></span><span class="valor">${brl(i.a)}</span></div>`).join('')}</div>`;
  };
  const parcial = mesVisto === hoje().slice(0, 7) ? `<small>${MESES[+ant.mes.slice(5, 7) - 1]} inteiro: ${brl(soma(doMes(ant.mes)))}</small>` : '';
  return `<div class="mes"><button class="icone" data-acao="mes" data-v="-1" aria-label="Mês anterior">‹</button><b>${nomeMes(mesVisto)}</b><button class="icone" data-acao="mes" data-v="1" aria-label="Próximo mês">›</button></div>
  <div class="cartao"><div><small>Total</small><div class="grande">${brl(soma(atual))}</div><small>${comparar(soma(atual), soma(antes), ant.nome)}</small></div>${parcial}</div>
  ${bloco('Por tipo', () => true, r => r.tipo, k => TIPOS[k])}
  ${bloco('Por carro', r => r.tipo !== 'familia', r => r.placa || '')}
  ${bloco('Por pessoa', r => r.tipo === 'familia', r => r.pessoa || '')}
  ${bloco('Por área', r => r.tipo === 'familia', r => r.area || '')}
  ${!atual.length && !antes.length ? '<p class="vazio">Sem lançamentos neste mês nem no anterior.</p>' : ''}`;
}

function tHistorico() {
  const filtros = { todos: 'Tudo', ...TIPOS };
  const l = ordenados().filter(r => filtro === 'todos' || r.tipo === filtro);
  const meses = [...new Set(l.map(r => r.data.slice(0, 7)))];
  const anos = [...new Set(db.registros.map(r => r.data.slice(0, 4)))].sort().reverse();
  const todosMeses = [...new Set(db.registros.map(r => r.data.slice(0, 7)))].sort().reverse();
  const op = (v, n) => `<option value="${v}" ${periodo === v ? 'selected' : ''}>${n}</option>`;
  return `<div class="grade2">${Object.entries(filtros).map(([k, n]) => `<button class="chip" data-acao="filtro" data-v="${k}" aria-pressed="${filtro === k}">${n}</button>`).join('')}</div>
  <label class="campo">Período do Excel<select id="periodo">${op('tudo', 'Tudo')}${anos.map(a => op(a, 'Ano ' + a)).join('')}${todosMeses.map(m => op(m, nomeMes(m))).join('')}</select></label>
  <button class="botao claro" data-acao="excel">Exportar Excel</button>
  ${meses.length ? meses.map(m => { const dm = l.filter(r => r.data.startsWith(m)); return `<div class="mes"><h2>${nomeMes(m)}</h2><b>${brl(soma(dm))}</b></div>${lista(dm, '')}`; }).join('') : lista([], 'Nenhum lançamento.')}`;
}

const LISTAS_EDITAVEIS = {
  placas: ['Carros (placas)', 'Nova placa'], pessoas: ['Pessoas', 'Novo nome'],
  areas: ['Áreas de interesse', 'Nova área'], ocorrencias: ['Ocorrências de manutenção', 'Nova ocorrência']
};
function editorLista(k) {
  const [nome, dica] = LISTAS_EDITAVEIS[k];
  const itens = db.listas[k].map(v => `<div class="linha"><span class="meio"><b>${esc(v)}</b></span>
    <button class="remover" data-acao="remover" data-lista="${k}" data-v="${esc(v)}" aria-label="Remover ${esc(v)}">${remover === k + '|' + v ? 'Confirmar' : 'Remover'}</button></div>`).join('');
  return `<h2>${nome}</h2><div class="bloco">${itens || '<p class="vazio">Nada cadastrado.</p>'}</div>
  <div class="adicionar"><input data-novo="${k}" value="${esc(novos[k] || '')}" placeholder="${dica}" aria-label="${dica}" autocomplete="off" maxlength="40">
    <button class="botao" data-acao="adicionar" data-lista="${k}">Adicionar</button></div>`;
}
function tAjustes() {
  const planilha = `<h2>Planilha Google</h2>
  <label class="campo">Endereço do script (termina em /exec)<input id="url" type="url" value="${esc(db.conexao.url)}" autocomplete="off"></label>
  <label class="campo">Chave de acesso<input id="chave" type="password" value="${esc(db.conexao.chave)}" autocomplete="off"></label>
  ${erroSync ? `<p class="aviso" role="alert">${esc(erroSync)}</p>` : ''}
  <button class="botao" data-acao="conectar">Conectar e sincronizar</button>
  ${db.ultimaSync ? `<p class="sub">Última sincronização: ${esc(db.ultimaSync)}</p>` : ''}`;
  const listas = Object.keys(LISTAS_EDITAVEIS).map(editorLista).join('');
  /* depois de conectado, o que se usa no dia a dia (carros) vem primeiro */
  return db.conexao.url ? listas + planilha : planilha + listas;
}
function listasMudaram(msg) {
  db.listasPendentes = true; gravar(); desenhar(); toast(msg); sincronizar();
}

function desenhar() {
  desenharTopo();
  const main = document.getElementById('tela'), pos = main.scrollTop, anterior = main.dataset.tela;
  main.innerHTML = { inicio: tInicio, form: tForm, resumo: tResumo, historico: tHistorico, ajustes: tAjustes }[tela]();
  main.dataset.tela = tela;
  main.scrollTop = anterior === tela ? pos : 0;
  const abas = [['inicio', 'Início'], ['form', '+ Novo'], ['resumo', 'Resumo'], ['historico', 'Histórico']];
  document.getElementById('nav').innerHTML = abas.map(([k, n]) => `<button data-acao="${k === 'form' ? 'novo' : 'ir'}" data-v="${k === 'form' ? '' : k}" ${tela === k ? 'aria-current="page"' : ''}>${n}</button>`).join('');
}

/* ---------- ações ---------- */
function novoRascunho(tipo) {
  const u = db.ultimas, L = db.listas;
  const pick = (campo, op) => u[campo] && op.includes(u[campo]) ? u[campo] : (op[0] || '');
  return { id: '', tipo: tipo || u.tipo || 'abastecimento', data: hoje(), valor: '', litros: '', km: '', descricao: '',
    placa: pick('placa', L.placas), combustivel: pick('combustivel', L.combustiveis), ocorrencia: pick('ocorrencia', L.ocorrencias),
    pessoa: pick('pessoa', L.pessoas), area: pick('area', L.areas) };
}
function salvar() {
  const r = rascunho, valor = numero(r.valor, true), litros = numero(r.litros);
  let erro = '';
  if (!r.data) erro = 'Escolha a data.';
  else if (r.tipo !== 'familia' && !r.placa) erro = 'Escolha a placa.';
  else if (r.tipo === 'familia' && !r.pessoa) erro = 'Escolha para quem é o gasto.';
  else if (!valor) erro = 'Preencha o valor.';
  else if (r.tipo === 'abastecimento' && !litros) erro = 'Preencha os litros.';
  else if (r.tipo === 'familia' && !r.descricao.trim()) erro = 'Preencha a descrição.';
  if (erro) { aviso = erro; return desenhar(); }

  const base = { id: r.id || novoId(), tipo: r.tipo, data: r.data, valor: Math.round(valor * 100) / 100, atualizado: new Date().toISOString(),
    placa: '', combustivel: '', litros: '', km: '', ocorrencia: '', descricao: '', pessoa: '', area: '' };
  const campos = { abastecimento: ['placa', 'combustivel', 'km'], manutencao: ['placa', 'ocorrencia', 'descricao'], familia: ['pessoa', 'area', 'descricao'] }[r.tipo];
  campos.forEach(c => base[c] = String(r[c] || '').trim());
  if (r.tipo === 'abastecimento') { base.litros = litros; base.km = base.km.replace(/\D/g, '') ? Number(base.km.replace(/\D/g, '')) : ''; }

  const antes = JSON.stringify(db);
  const i = db.registros.findIndex(x => x.id === base.id);
  if (i >= 0) db.registros[i] = base; else db.registros.push(base);
  db.pendentes[base.id] = { op: 'salvar', rev: base.atualizado + Math.random() };
  if (!r.id) {
    db.ultimas.tipo = r.tipo;
    ['placa', 'combustivel', 'ocorrencia', 'pessoa', 'area'].forEach(c => { if (base[c]) db.ultimas[c] = base[c]; });
  }
  if (!gravar()) { db = JSON.parse(antes); return; }
  const edicao = !!r.id;
  tela = edicao ? 'historico' : 'inicio'; rascunho = null; aviso = '';
  desenhar(); toast(edicao ? 'Alteração salva' : 'Lançamento salvo');
  sincronizar();
}
function excluir() {
  if (!confirmando) { confirmando = true; return desenhar(); }
  const id = rascunho.id;
  db.registros = db.registros.filter(r => r.id !== id);
  db.pendentes[id] = { op: 'excluir', rev: new Date().toISOString() + Math.random() };
  gravar(); tela = 'historico'; rascunho = null; confirmando = false;
  desenhar(); toast('Lançamento excluído');
  sincronizar();
}
function exportarExcel() {
  const regs = ordenados().reverse().filter(r => periodo === 'tudo' || r.data.startsWith(periodo));
  if (!regs.length) return toast('Não há lançamentos nesse período.');
  const c = (t, tipo = 'texto', largura = 16) => ({ titulo: t, tipo, largura });
  const aba = (nome, tipo, colunas, f) => ({ nome, colunas, linhas: regs.filter(r => r.tipo === tipo).map(f) });
  const meses = [...new Set(regs.map(r => r.data.slice(0, 7)))].sort();
  const abas = [
    { nome: 'Resumo mensal', colunas: [c('Mês'), ...Object.values(TIPOS).map(n => c(n, 'moeda', 18)), c('Total', 'moeda', 18)],
      linhas: meses.map(m => { const d = regs.filter(r => r.data.startsWith(m)); return [`${m.slice(5)}/${m.slice(0, 4)}`, ...Object.keys(TIPOS).map(t => soma(d.filter(r => r.tipo === t))), soma(d)]; }) },
    aba('Abastecimento', 'abastecimento', [c('Data', 'data', 12), c('Placa'), c('Combustível'), c('Litros', 'numero', 10), c('Valor total', 'moeda'), c('Preço por litro', 'moeda'), c('Km', 'numero', 12)],
      r => [r.data, r.placa, r.combustivel, r.litros || '', r.valor, r.litros ? Math.round(r.valor / r.litros * 1000) / 1000 : '', r.km || '']),
    aba('Manutenção', 'manutencao', [c('Data', 'data', 12), c('Placa'), c('Ocorrência', 'texto', 20), c('Descrição', 'texto', 40), c('Preço', 'moeda')],
      r => [r.data, r.placa, r.ocorrencia, r.descricao, r.valor]),
    aba('Família', 'familia', [c('Data', 'data', 12), c('Para quem'), c('Área', 'texto', 18), c('Descrição', 'texto', 40), c('Preço', 'moeda')],
      r => [r.data, r.pessoa, r.area, r.descricao, r.valor])
  ];
  const blob = new Blob([gerarXlsx(abas)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `meus-gastos-${periodo === 'tudo' ? hoje() : periodo}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast('Excel gerado. Veja em Downloads.');
}

/* ---------- sincronização ---------- */
function atualizarVista() {
  /* não redesenha formulário/ajustes para não apagar o que está sendo digitado */
  if (tela === 'form' || tela === 'ajustes') desenharTopo(); else desenhar();
}
async function sincronizar() {
  if (!db.conexao.url || !navigator.onLine) return atualizarVista();
  if (sincronizando) { repetir = true; return; }
  sincronizando = true; erroSync = ''; desenharTopo();
  const conexao = { ...db.conexao };
  const enviados = { ...db.pendentes };
  const listasEnviadas = db.listasPendentes ? JSON.stringify(db.listas) : '';
  try {
    const corte = new AbortController();
    const t = setTimeout(() => corte.abort(), 60000);
    const resposta = await fetch(conexao.url, { method: 'POST', signal: corte.signal, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ chave: conexao.chave,
        salvar: db.registros.filter(r => enviados[r.id] && enviados[r.id].op === 'salvar'),
        excluir: Object.keys(enviados).filter(id => enviados[id].op === 'excluir'),
        listas: listasEnviadas ? db.listas : null, unirListas: !!db.unirListas }) });
    clearTimeout(t);
    const dados = await resposta.json();
    if (!dados.ok) throw new Error(dados.erro || 'O script recusou o pedido.');
    if (conexao.url !== db.conexao.url) return;
    for (const id in enviados) if (db.pendentes[id] && db.pendentes[id].rev === enviados[id].rev) delete db.pendentes[id];
    const mapa = new Map(dados.registros.map(r => [r.id, r]));
    for (const id in db.pendentes) {
      if (db.pendentes[id].op === 'excluir') mapa.delete(id);
      else { const local = db.registros.find(r => r.id === id); if (local) mapa.set(id, local); }
    }
    db.registros = [...mapa.values()];
    if (listasEnviadas && listasEnviadas === JSON.stringify(db.listas)) db.listasPendentes = false;
    if (!db.listasPendentes && dados.listas) db.listas = { ...db.listas, ...dados.listas };
    db.unirListas = false;
    db.ultimaSync = new Date().toLocaleString('pt-BR');
    gravar();
  } catch (e) {
    erroSync = e.name === 'TypeError' || e.name === 'SyntaxError' || e.name === 'AbortError'
      ? 'Não consegui falar com o script. Confira o endereço, a internet e se o acesso está como "Qualquer pessoa".'
      : e.message;
  } finally {
    sincronizando = false;
    atualizarVista();
    if (tela === 'ajustes' && !(document.activeElement && document.activeElement.tagName === 'INPUT')) desenhar();
    if (repetir) { repetir = false; sincronizar(); }
  }
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-acao]');
  if (!el) return;
  const { acao, v, campo, id } = el.dataset;
  if (acao !== 'excluir') confirmando = false;
  if (acao !== 'remover') remover = '';
  if (acao === 'ir') { tela = v; rascunho = null; aviso = ''; if (v === 'resumo') mesVisto = hoje().slice(0, 7); desenhar(); }
  if (acao === 'novo') { rascunho = novoRascunho(v); tela = 'form'; aviso = ''; desenhar(); }
  if (acao === 'tipo') { rascunho.tipo = v; aviso = ''; desenhar(); }
  if (acao === 'chip') { rascunho[campo] = v; aviso = ''; desenhar(); }
  if (acao === 'editar') {
    const r = db.registros.find(x => x.id === id);
    if (!r) return;
    rascunho = { ...r, valor: paraCampo(r.valor), litros: paraCampo(r.litros), km: String(r.km || '') };
    tela = 'form'; aviso = ''; desenhar();
  }
  if (acao === 'salvar') salvar();
  if (acao === 'excluir') excluir();
  if (acao === 'filtro') { filtro = v; desenhar(); }
  if (acao === 'mes') { mesVisto = outroMes(mesVisto, +v); desenhar(); }
  if (acao === 'excel') exportarExcel();
  if (acao === 'sync') { if (!db.conexao.url) { tela = 'ajustes'; desenhar(); } else { if (erroSync) toast(erroSync); sincronizar(); } }
  if (acao === 'conectar') {
    const url = document.getElementById('url').value.trim(), chave = document.getElementById('chave').value.trim();
    const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
    if (!local && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) return toast('O endereço deve começar com https://script.google.com e terminar em /exec');
    if (!chave) return toast('Cole a chave de acesso.');
    if (url !== db.conexao.url) db.unirListas = true;
    if (url !== db.conexao.url) db.registros.forEach(r => db.pendentes[r.id] = { op: 'salvar', rev: 'conexao' + Math.random() });
    db.conexao = { url, chave }; erroSync = ''; gravar(); desenhar(); sincronizar();
  }
  if (acao === 'adicionar') {
    const k = el.dataset.lista;
    let nome = (novos[k] || '').trim();
    if (k === 'placas') nome = nome.toUpperCase();
    if (!nome) return toast('Digite antes de adicionar.');
    if (db.listas[k].some(x => x.toLowerCase() === nome.toLowerCase())) return toast(nome + ' já está na lista.');
    db.listas[k] = [...db.listas[k], nome]; novos[k] = '';
    listasMudaram(nome + ' adicionado');
  }
  if (acao === 'remover') {
    const k = el.dataset.lista;
    if (remover !== k + '|' + v) { remover = k + '|' + v; return desenhar(); }
    db.listas[k] = db.listas[k].filter(x => x !== v); remover = '';
    listasMudaram(v + ' removido');
  }
});
document.addEventListener('input', e => {
  const campo = e.target.dataset.campo;
  if (e.target.dataset.novo) novos[e.target.dataset.novo] = e.target.value;
  if (campo && rascunho) {
    rascunho[campo] = e.target.value;
    const p = document.getElementById('porLitro');
    if (p) p.textContent = porLitro();
  }
});
document.addEventListener('keydown', e => {
  const k = e.target.dataset && e.target.dataset.novo;
  if (k && e.key === 'Enter') document.querySelector(`[data-acao="adicionar"][data-lista="${k}"]`).click();
});
document.addEventListener('change', e => { if (e.target.id === 'periodo') periodo = e.target.value; });
window.addEventListener('online', sincronizar);
window.addEventListener('offline', desenharTopo);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });

desenhar();
sincronizar();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
