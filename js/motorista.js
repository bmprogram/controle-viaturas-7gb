// App do motorista — Controle de Viaturas 7º GB
import {
  CONFIG, configurado, criarCliente, chamar, esc, fmtKm, fmtNum, fmtMoeda, fmtDiaHora,
  lerNumero, lerKm, uuid, toast, confirmar, obterLocalizacao, paraDatetimeLocal,
  deDatetimeLocal, ehErroDeRede, mensagemErro
} from './comum.js';
import { reduzirFoto } from './fotos.js';
import * as fila from './fila.js';

const app = document.getElementById('app');
const sb = configurado() ? criarCliente('motorista') : null;

const CHAVE = {
  token: 'vtr7gb_token',
  motorista: 'vtr7gb_motorista',
  viaturas: 'vtr7gb_viaturas',
  status: id => 'vtr7gb_vtr_' + id,
  qr: 'vtr7gb_qr'
};
const COMBUSTIVEIS = ['Diesel S10', 'Diesel S500', 'Gasolina', 'Etanol'];

function lerJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function gravarJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* cheio */ } }

const estado = {
  token: localStorage.getItem(CHAVE.token),
  motorista: lerJSON(CHAVE.motorista),
  viaturas: lerJSON(CHAVE.viaturas) || [],
  viatura: null,
  status: null,
  enviando: false,
  pendentes: 0
};

// Viatura vinda do QR Code (?v=...)
const vQR = new URLSearchParams(location.search).get('v');
if (vQR) sessionStorage.setItem(CHAVE.qr, vQR);

const esperar = ms => new Promise(r => setTimeout(r, ms));
const nomeMotorista = () => estado.motorista ? `${estado.motorista.posto_graduacao} ${estado.motorista.nome_guerra}` : '';

// =====================================================================
// INÍCIO
// =====================================================================
async function iniciar() {
  if (!configurado()) {
    app.innerHTML = `<div class="aviso erro"><strong>Sistema não configurado.</strong><br>
      Preencha o arquivo <code>config.js</code> com o endereço e a chave pública do Supabase.</div>`;
    return;
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.addEventListener('online', () => { atualizarRede(); processarFila(); });
  window.addEventListener('offline', atualizarRede);
  atualizarRede();
  setInterval(processarFila, 30000);

  if (!estado.token) return telaLogin();
  await carregarInicio();
}

function atualizarRede() {
  document.getElementById('faixa-rede').hidden = navigator.onLine;
}

async function atualizarTopo() {
  const el = document.getElementById('quem');
  if (!estado.token || !estado.motorista) { el.innerHTML = ''; return; }
  try {
    const itens = await fila.listar();
    estado.pendentes = itens.filter(i => i.motorista_id === estado.motorista.id).length;
  } catch { estado.pendentes = 0; }
  el.innerHTML = `${esc(nomeMotorista())}${estado.pendentes
    ? ` · <button type="button" class="link" id="b-topo-fila" style="color:var(--ouro)">${estado.pendentes} pendente(s)</button>` : ''}`;
  const b = document.getElementById('b-topo-fila');
  if (b) b.onclick = telaFila;
}

async function carregarInicio() {
  app.innerHTML = '<div class="carregando">Carregando…</div>';
  try {
    const r = await chamar(sb, 'motorista_inicio', { p_token: estado.token });
    estado.motorista = r.motorista;
    estado.viaturas = r.viaturas || [];
    gravarJSON(CHAVE.motorista, estado.motorista);
    gravarJSON(CHAVE.viaturas, estado.viaturas);
    atualizarTopo();
    processarFila();
    if (r.trocar_senha) return telaTrocarSenha(true);
  } catch (e) {
    if (e.sessao) return sairLocal('Sua sessão expirou. Entre novamente.');
    if (!ehErroDeRede(e)) toast(mensagemErro(e), 'erro');
    if (!estado.motorista) return telaLogin('Sem conexão. Para o primeiro acesso é preciso internet.');
  }
  atualizarTopo();
  const qr = sessionStorage.getItem(CHAVE.qr);
  if (qr) {
    sessionStorage.removeItem(CHAVE.qr);
    history.replaceState(null, '', location.pathname);
    return abrirViatura(qr);
  }
  telaInicio();
}

// =====================================================================
// LOGIN, SENHA E SAÍDA
// =====================================================================
function telaLogin(msg) {
  atualizarTopo();
  app.innerHTML = `
    <div class="cartao">
      <h1>Entrar</h1>
      <p class="suave pequeno">Use sua matrícula e a senha que o gerenciador de viaturas passou.</p>
      ${msg ? `<div class="aviso erro" role="alert">${esc(msg)}</div>` : ''}
      <form id="f-login" class="coluna">
        <label class="campo">Matrícula
          <input name="matricula" inputmode="numeric" autocomplete="username" autocapitalize="off" required></label>
        <label class="campo">Senha
          <input name="senha" type="password" autocomplete="current-password" required></label>
        <div id="msg"></div>
        <button class="primario grande" type="submit">Entrar</button>
      </form>
      <p class="suave mini">Esqueceu a senha? Procure o gerenciador de viaturas.</p>
    </div>`;
  const f = document.getElementById('f-login');
  f.onsubmit = async ev => {
    ev.preventDefault();
    const b = f.querySelector('button[type=submit]');
    const msgEl = document.getElementById('msg');
    msgEl.innerHTML = '';
    b.disabled = true; b.textContent = 'Entrando…';
    try {
      const r = await chamar(sb, 'motorista_login', {
        p_matricula: f.matricula.value, p_senha: f.senha.value,
        p_agente: (navigator.userAgent || '').slice(0, 200)
      });
      if (!r.ok) {
        msgEl.innerHTML = `<div class="aviso erro" role="alert">${esc(r.erro)}</div>`;
        return;
      }
      estado.token = r.token;
      estado.motorista = r.motorista;
      localStorage.setItem(CHAVE.token, r.token);
      gravarJSON(CHAVE.motorista, r.motorista);
      if (r.trocar_senha) { atualizarTopo(); return telaTrocarSenha(true, f.senha.value); }
      await carregarInicio();
    } catch (e) {
      msgEl.innerHTML = `<div class="aviso erro" role="alert">${esc(mensagemErro(e))}</div>`;
    } finally {
      if (b.isConnected) { b.disabled = false; b.textContent = 'Entrar'; }
    }
  };
}

function telaTrocarSenha(obrigatoria, senhaAtual = '') {
  app.innerHTML = `
    <div class="cartao">
      <h1>${obrigatoria ? 'Crie a sua senha' : 'Trocar senha'}</h1>
      ${obrigatoria ? '<div class="aviso info">Primeiro acesso: troque a senha provisória por uma só sua.</div>' : ''}
      <form id="f-senha" class="coluna">
        <label class="campo" ${senhaAtual ? 'hidden' : ''}>Senha atual
          <input name="atual" type="password" autocomplete="current-password" value="${esc(senhaAtual)}" required></label>
        <label class="campo">Nova senha <span class="dica">Pelo menos 6 caracteres.</span>
          <input name="nova" type="password" autocomplete="new-password" minlength="6" required></label>
        <label class="campo">Repita a nova senha
          <input name="nova2" type="password" autocomplete="new-password" minlength="6" required></label>
        <div id="msg"></div>
        <button class="primario grande" type="submit">Salvar senha</button>
        ${obrigatoria ? '' : '<button type="button" class="link" id="b-voltar">Voltar</button>'}
      </form>
    </div>`;
  const f = document.getElementById('f-senha');
  const voltar = document.getElementById('b-voltar');
  if (voltar) voltar.onclick = telaInicio;
  f.onsubmit = async ev => {
    ev.preventDefault();
    const msgEl = document.getElementById('msg');
    if (f.nova.value.length < 6) { msgEl.innerHTML = '<div class="aviso erro">A nova senha precisa ter pelo menos 6 caracteres.</div>'; return; }
    if (f.nova.value !== f.nova2.value) { msgEl.innerHTML = '<div class="aviso erro">As duas senhas novas não conferem.</div>'; return; }
    const b = f.querySelector('button[type=submit]');
    b.disabled = true;
    try {
      await chamar(sb, 'motorista_trocar_senha', { p_token: estado.token, p_senha_atual: f.atual.value, p_nova_senha: f.nova.value });
      toast('Senha alterada.');
      await carregarInicio();
    } catch (e) {
      if (e.sessao) return sairLocal('Sua sessão expirou. Entre novamente.');
      msgEl.innerHTML = `<div class="aviso erro" role="alert">${esc(mensagemErro(e))}</div>`;
      b.disabled = false;
    }
  };
}

function limparDadosLocais() {
  localStorage.removeItem(CHAVE.token);
  localStorage.removeItem(CHAVE.motorista);
  localStorage.removeItem(CHAVE.viaturas);
  Object.keys(localStorage).filter(k => k.startsWith('vtr7gb_vtr_')).forEach(k => localStorage.removeItem(k));
}

function sairLocal(msg) {
  estado.token = null;
  localStorage.removeItem(CHAVE.token);
  telaLogin(msg);
}

async function sair() {
  await atualizarTopo();
  if (estado.pendentes) {
    const segue = await confirmar(
      `Há ${estado.pendentes} registro(s) aguardando envio. Eles ficam guardados neste celular e serão enviados quando você entrar de novo.`,
      { titulo: 'Sair', sim: 'Sair mesmo assim' });
    if (!segue) return;
  }
  try { await chamar(sb, 'motorista_logout', { p_token: estado.token }); } catch { /* sem rede: só sai */ }
  estado.token = null; estado.motorista = null; estado.viaturas = [];
  limparDadosLocais();
  telaLogin();
}

// =====================================================================
// TELA INICIAL
// =====================================================================
function telaInicio() {
  estado.viatura = null;
  const porSecao = {};
  for (const v of estado.viaturas || []) (porSecao[v.secao || 'Sem seção'] ||= []).push(v);
  const grupos = Object.entries(porSecao).map(([secao, vts]) => `
    <div class="coluna">
      <div class="titulo-cartao">${esc(secao)}</div>
      ${vts.map(v => `
        <button type="button" class="cheio" data-vtr="${esc(v.id)}" style="justify-content:space-between">
          <span>${esc(v.prefixo)} <span class="suave pequeno">${esc(v.placa || '')}</span></span>
          ${v.situacao === 'baixada' ? '<span class="etiqueta atencao">Baixada</span>' : ''}
        </button>`).join('')}
    </div>`).join('');

  app.innerHTML = `
    <div class="cartao">
      <h1>Olá, ${esc(nomeMotorista())}</h1>
      <p class="suave pequeno">Aponte a câmera do celular para o QR Code colado na viatura, ou escolha abaixo.</p>
    </div>
    <div id="pendencias"></div>
    ${grupos || '<div class="vazio">Nenhuma viatura cadastrada.</div>'}
    <div class="linha" style="margin-top:8px">
      <button type="button" id="b-senha">Trocar senha</button>
      <button type="button" id="b-sair">Sair</button>
    </div>
    <p class="mini suave centro">Versão ${esc(CONFIG.VERSAO || '')}</p>`;
  app.querySelectorAll('[data-vtr]').forEach(b => { b.onclick = () => abrirViatura(b.dataset.vtr); });
  document.getElementById('b-senha').onclick = () => telaTrocarSenha(false);
  document.getElementById('b-sair').onclick = sair;
  renderPendencias();
}

async function renderPendencias() {
  const el = document.getElementById('pendencias');
  if (!el) return;
  let itens = [];
  try { itens = (await fila.listar()).filter(i => i.motorista_id === estado.motorista?.id); } catch { /* sem IndexedDB */ }
  if (!itens.length) { el.innerHTML = ''; return; }
  const erros = itens.filter(i => i.status === 'erro').length;
  el.innerHTML = `
    <div class="aviso ${erros ? 'erro' : 'atencao'}">
      <strong>${itens.length} registro(s) guardado(s) no celular</strong>${erros ? ` — ${erros} com problema` : ' — aguardando envio'}.
      <button type="button" class="link" id="b-ver-fila">Ver</button>
    </div>`;
  document.getElementById('b-ver-fila').onclick = telaFila;
}

// =====================================================================
// VIATURA
// =====================================================================
async function abrirViatura(id) {
  app.innerHTML = '<div class="carregando">Carregando viatura…</div>';
  let status = null;
  try {
    status = await chamar(sb, 'motorista_viatura', { p_token: estado.token, p_viatura: id });
    gravarJSON(CHAVE.status(id), status);
  } catch (e) {
    if (e.sessao) return sairLocal('Sua sessão expirou. Entre novamente.');
    if (!ehErroDeRede(e)) { toast(mensagemErro(e), 'erro'); return telaInicio(); }
    status = lerJSON(CHAVE.status(id));
    if (!status) {
      const v = (estado.viaturas || []).find(x => x.id === id);
      if (!v) { toast('Sem conexão e sem dados desta viatura neste celular.', 'erro'); return telaInicio(); }
      status = { viatura: { ...v }, aberta: null, ultimo_km: null, cota: null, aptidao: null };
    }
    status._offline = true;
  }
  estado.viatura = id;
  estado.status = status;
  telaViatura();
}

function ultimoKm() {
  const s = estado.status || {};
  if (s.ultimo_km && s.ultimo_km.km !== null && s.ultimo_km.km !== undefined) return Number(s.ultimo_km.km);
  if (s.km_inicial !== null && s.km_inicial !== undefined) return Number(s.km_inicial);
  return null;
}

function aptidaoHtml(ap) {
  if (!ap) return '';
  const avisos = (ap.avisos || []).length ? `<div class="mini" style="margin-top:4px">${ap.avisos.map(esc).join(' · ')}</div>` : '';
  if (ap.apto) return `<div class="aviso ok pequeno"><strong>✓ Apto para esta viatura.</strong>${avisos}</div>`;
  return `<div class="aviso atencao pequeno"><strong>Atenção:</strong> ${ap.motivos.map(esc).join('; ')}.
    <div class="mini" style="margin-top:4px">Você pode registrar normalmente; o gerenciador de viaturas será avisado.</div>${avisos}</div>`;
}

function telaViatura() {
  const s = estado.status, v = s.viatura, aberta = s.aberta;
  const info = [v.placa && 'Placa ' + v.placa, v.secao, v.combustivel].filter(Boolean).map(esc).join(' · ');
  app.innerHTML = `
    ${s._offline ? '<div class="aviso atencao pequeno">Sem conexão: mostrando os últimos dados guardados neste celular.</div>' : ''}
    <div class="cartao">
      <div class="linha entre">
        <div class="prefixo">${esc(v.prefixo)}</div>
        ${v.situacao === 'baixada' ? '<span class="etiqueta atencao">Baixada</span>' : ''}
      </div>
      <div class="suave pequeno">${info}</div>
      <div class="pequeno">Último km registrado: <strong>${fmtKm(ultimoKm())}</strong>${s.ultimo_km ? ' · ' + fmtDiaHora(s.ultimo_km.momento) : ''}</div>
      ${aptidaoHtml(s.aptidao)}
    </div>
    ${aberta ? `<div class="aviso info"><strong>Em deslocamento</strong> desde ${fmtDiaHora(aberta.saida_em)} · km ${fmtKm(aberta.km_saida)}
      ${aberta.motorista ? `<div class="mini">${esc(aberta.motorista)}</div>` : ''}</div>` : ''}
    <div class="coluna">
      ${aberta
        ? '<button type="button" class="primario grande" id="b-retorno">Registrar retorno</button>'
        : '<button type="button" class="primario grande" id="b-saida">Registrar saída</button>'}
      <button type="button" class="grande" id="b-abast">Registrar abastecimento</button>
      ${aberta
        ? '<button type="button" class="link" id="b-saida">Registrar uma nova saída</button>'
        : '<button type="button" class="link" id="b-ocorrencia">Voltei de ocorrência sem registrar a saída</button>'}
      <button type="button" class="link" id="b-trocar">Escolher outra viatura</button>
    </div>`;
  const on = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
  on('b-retorno', () => telaUso('retorno'));
  on('b-saida', async () => {
    if (aberta) {
      const segue = await confirmar(
        `Há uma saída em aberto desde ${fmtDiaHora(aberta.saida_em)} (km ${fmtKm(aberta.km_saida)}).\nSe ela já voltou, registre o retorno. Registrar uma nova saída mesmo assim? A anterior ficará sem retorno e o gerenciador será avisado.`,
        { titulo: 'Saída em aberto', sim: 'Nova saída' });
      if (!segue) return;
    }
    telaUso('saida');
  });
  on('b-ocorrencia', () => telaUso('ocorrencia'));
  on('b-abast', telaAbastecimento);
  on('b-trocar', telaInicio);
}

// =====================================================================
// COMPONENTES DE FORMULÁRIO
// =====================================================================
function caixaFoto(campo, rotulo) {
  return `
    <label class="foto-caixa" data-foto="${campo}">
      <span class="foto-rotulo">${esc(rotulo)}</span>
      <span class="mini suave foto-dica">Toque para tirar a foto</span>
      <input type="file" accept="image/*" capture="environment" data-campo="${campo}" aria-label="${esc(rotulo)}">
    </label>`;
}

function ligarFotos(raiz, fotos) {
  raiz.querySelectorAll('input[type=file][data-campo]').forEach(inp => {
    inp.onchange = async () => {
      const arquivo = inp.files && inp.files[0];
      if (!arquivo) return;
      const caixa = inp.closest('.foto-caixa');
      const dica = caixa.querySelector('.foto-dica');
      dica.textContent = 'Reduzindo a foto…';
      try {
        const blob = await reduzirFoto(arquivo);
        fotos[inp.dataset.campo] = blob;
        let img = caixa.querySelector('img');
        if (!img) { img = document.createElement('img'); img.alt = ''; caixa.insertBefore(img, caixa.firstChild); }
        img.src = URL.createObjectURL(blob);
        dica.textContent = `${Math.round(blob.size / 1024)} KB · toque para refazer`;
      } catch (e) {
        delete fotos[inp.dataset.campo];
        dica.textContent = mensagemErro(e);
      }
      inp.value = '';
    };
  });
}

function iniciarLocalizacao(el) {
  return obterLocalizacao(20000).then(r => {
    if (!el.isConnected) return r;
    if (r.status === 'ok') {
      el.className = 'aviso ok pequeno';
      el.textContent = `Localização capturada (precisão de ${r.precisao} m).`;
    } else if (r.status === 'negada') {
      el.className = 'aviso atencao pequeno';
      el.textContent = 'Localização não autorizada. O registro será feito sem ela. Para liberar, permita a localização para este site nas configurações do navegador.';
    } else {
      el.className = 'aviso atencao pequeno';
      el.textContent = 'Localização indisponível agora. O registro será feito sem ela.';
    }
    return r;
  });
}

async function localizacaoFinal(promessa) {
  return Promise.race([promessa, esperar(6000).then(() => ({ status: 'indisponivel' }))]);
}

function mostrarErro(msg) {
  const el = document.getElementById('msg');
  if (el) { el.innerHTML = `<div class="aviso erro" role="alert">${esc(msg)}</div>`; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}

async function conferirKm(km, referencia, rotuloRef) {
  if (referencia === null || referencia === undefined) return true;
  if (km < referencia) {
    return confirmar(`O km informado (${fmtKm(km)}) é menor que ${rotuloRef} (${fmtKm(referencia)}). Está correto?`,
      { titulo: 'Confira o km', sim: 'Está correto', nao: 'Corrigir' });
  }
  if (km - referencia > 1000) {
    return confirmar(`O km informado (${fmtKm(km)}) está ${fmtKm(km - referencia)} km acima de ${rotuloRef}. Está correto?`,
      { titulo: 'Confira o km', sim: 'Está correto', nao: 'Corrigir' });
  }
  return true;
}

// =====================================================================
// SAÍDA / RETORNO
// =====================================================================
function telaUso(modo) {
  const s = estado.status, v = s.viatura, aberta = s.aberta;
  const titulo = { saida: 'Saída', retorno: 'Retorno', ocorrencia: 'Retorno de ocorrência' }[modo];
  const fotos = {};
  let avaria = false;
  app.innerHTML = `
    <div class="cartao">
      <div class="linha entre"><h1>${titulo} · ${esc(v.prefixo)}</h1><button type="button" class="link" id="b-voltar">Voltar</button></div>
      ${modo === 'retorno' && aberta ? `
        <div class="aviso info pequeno">Saída em ${fmtDiaHora(aberta.saida_em)} · km ${fmtKm(aberta.km_saida)}${aberta.motorista ? ' · ' + esc(aberta.motorista) : ''}
          <div><button type="button" class="link" id="b-outra">Este retorno não é dessa saída</button></div></div>` : ''}
      ${modo === 'ocorrencia' ? `
        <div class="aviso info pequeno">Saiu sem registrar? Informe aqui os dados da saída e do retorno. A viatura nunca espera o sistema.</div>` : ''}
      <form id="f-uso" class="coluna" novalidate>
        ${modo === 'ocorrencia' ? `
          <div class="dois">
            <label class="campo">Data e hora da saída
              <input name="saida_em" type="datetime-local" max="${paraDatetimeLocal()}" required></label>
            <label class="campo">Km na saída
              <input name="saida_km" inputmode="numeric" autocomplete="off" required></label>
          </div>` : ''}
        <label class="campo">Km do odômetro ${modo === 'saida' ? 'agora' : 'na chegada'}
          <span class="dica">Último registro: ${fmtKm(modo === 'retorno' && aberta ? aberta.km_saida : ultimoKm())}</span>
          <input class="grande" name="km" inputmode="numeric" autocomplete="off" required></label>
        ${v.possui_horimetro ? `<label class="campo">Horímetro (opcional)
          <input name="horimetro" inputmode="decimal" autocomplete="off"></label>` : ''}
        <div id="loc" class="aviso info pequeno">Obtendo localização…</div>
        <div class="campo">Alguma avaria na viatura?
          <div class="escolha" role="group" aria-label="Avaria">
            <button type="button" data-avaria="nao" aria-pressed="true">Não</button>
            <button type="button" data-avaria="sim" aria-pressed="false">Sim</button>
          </div>
        </div>
        <div id="bloco-avaria" class="coluna" hidden>
          <label class="campo">Descreva a avaria
            <textarea name="avaria_descricao" maxlength="500"></textarea></label>
          ${caixaFoto('foto', 'Foto da avaria')}
        </div>
        <div id="msg"></div>
        <button class="primario grande" type="submit">Registrar ${modo === 'saida' ? 'saída' : 'retorno'}</button>
      </form>
    </div>`;

  const f = document.getElementById('f-uso');
  const loc = iniciarLocalizacao(document.getElementById('loc'));
  ligarFotos(f, fotos);
  document.getElementById('b-voltar').onclick = telaViatura;
  const outra = document.getElementById('b-outra');
  if (outra) outra.onclick = () => telaUso('ocorrencia');
  f.querySelectorAll('[data-avaria]').forEach(b => {
    b.onclick = () => {
      avaria = b.dataset.avaria === 'sim';
      f.querySelectorAll('[data-avaria]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      document.getElementById('bloco-avaria').hidden = !avaria;
    };
  });

  f.onsubmit = async ev => {
    ev.preventDefault();
    document.getElementById('msg').innerHTML = '';
    const km = lerKm(f.km.value);
    if (km === null) return mostrarErro('Informe o km do odômetro.');
    const dados = { id: uuid(), viatura_id: v.id, km, momento: new Date().toISOString() };
    if (v.possui_horimetro && f.horimetro.value.trim()) {
      const h = lerNumero(f.horimetro.value);
      if (Number.isNaN(h) || h < 0) return mostrarErro('Horímetro inválido.');
      dados.horimetro = h;
    }
    let referencia = ultimoKm(), rotuloRef = 'o último registro';
    if (modo === 'ocorrencia') {
      if (!f.saida_em.value) return mostrarErro('Informe a data e a hora da saída.');
      const saidaKm = lerKm(f.saida_km.value);
      if (saidaKm === null) return mostrarErro('Informe o km na saída.');
      dados.saida_em = deDatetimeLocal(f.saida_em.value);
      dados.saida_km = saidaKm;
      if (new Date(dados.saida_em) > new Date()) return mostrarErro('A saída não pode estar no futuro.');
      if (!(await conferirKm(saidaKm, ultimoKm(), 'o último registro'))) return;
      referencia = saidaKm; rotuloRef = 'o km da saída';
    }
    if (modo === 'retorno' && aberta) {
      dados.deslocamento_id = aberta.id;
      referencia = Number(aberta.km_saida); rotuloRef = 'o km da saída';
    }
    if (avaria) {
      dados.avaria = true;
      dados.avaria_descricao = f.avaria_descricao.value.trim();
      if (!dados.avaria_descricao && !fotos.foto) return mostrarErro('Descreva a avaria ou tire uma foto dela.');
    }
    if (!(await conferirKm(km, referencia, rotuloRef))) return;

    const b = f.querySelector('button[type=submit]');
    b.disabled = true; b.textContent = 'Obtendo localização…';
    const local = await localizacaoFinal(loc);
    Object.assign(dados, { localizacao: local.status, lat: local.lat ?? null, lng: local.lng ?? null, precisao_m: local.precisao ?? null });

    const item = {
      id: dados.id,
      tipo: modo === 'saida' ? 'saida' : 'retorno',
      rotulo: `${titulo} · ${v.prefixo}`,
      viatura_id: v.id,
      dados,
      fotos: avaria && fotos.foto ? { foto: fotos.foto } : {},
      motorista_id: estado.motorista.id,
      criado_em: dados.momento,
      status: 'pendente'
    };
    await enviarRegistro(item, b, `Registrar ${modo === 'saida' ? 'saída' : 'retorno'}`);
  };
}

// =====================================================================
// ABASTECIMENTO
// =====================================================================
function cotaHtml(cota) {
  if (!cota) return '';
  if (cota.valor === null || cota.valor === undefined) {
    return '<div class="aviso info pequeno">Cota do mês ainda não cadastrada para esta viatura.</div>';
  }
  const gasto = Number(cota.gasto || 0), valor = Number(cota.valor);
  const pct = valor > 0 ? Math.min(100, Math.round(gasto / valor * 100)) : 100;
  return `
    <div class="cartao">
      <div class="linha entre pequeno"><strong>Cota do mês</strong><span>${fmtMoeda(gasto)} de ${fmtMoeda(valor)}</span></div>
      <div class="barra ${pct >= 90 ? 'alerta' : ''}"><div style="width:${pct}%"></div></div>
      <div class="mini suave">Saldo estimado: ${fmtMoeda(valor - gasto)}</div>
    </div>`;
}

function opcoesCombustivel(daViatura) {
  const padrao = daViatura === 'Flex' ? 'Gasolina' : daViatura;
  return COMBUSTIVEIS.map(c => `<option ${c === padrao ? 'selected' : ''}>${c}</option>`).join('');
}

function telaAbastecimento() {
  const s = estado.status, v = s.viatura, ua = s.ultimo_abastecimento;
  const fotos = {};
  let cheio = null;
  const info = [v.cartao_final && 'Cartão final ' + v.cartao_final, v.combustivel,
    v.capacidade_tanque_l && 'tanque de ' + fmtNum(v.capacidade_tanque_l, 0) + ' L'].filter(Boolean).map(esc).join(' · ');
  app.innerHTML = `
    <div class="cartao">
      <div class="linha entre"><h1>Abastecimento · ${esc(v.prefixo)}</h1><button type="button" class="link" id="b-voltar">Voltar</button></div>
      <div class="suave pequeno">${info}</div>
    </div>
    <div class="cartao">
      <div class="titulo-cartao">Último abastecimento</div>
      ${ua ? `
        <div class="dois pequeno">
          <div>Data<br><strong>${fmtDiaHora(ua.abastecido_em)}</strong></div>
          <div>Km<br><strong>${fmtKm(ua.km)}</strong></div>
          <div>Litros<br><strong>${fmtNum(ua.litros, 2)} L</strong></div>
          <div>Valor<br><strong>${fmtMoeda(ua.valor)}</strong></div>
        </div>
        <div class="mini suave">${ua.tanque_cheio ? 'Tanque cheio' : 'Tanque não completado'}${ua.posto ? ' · ' + esc(ua.posto) : ''}${ua.motorista ? ' · ' + esc(ua.motorista) : ''}</div>`
        : '<div class="suave pequeno">Nenhum abastecimento registrado.</div>'}
    </div>
    ${cotaHtml(s.cota)}
    <form id="f-abast" class="cartao coluna" novalidate>
      <label class="campo">Km do odômetro <span class="dica">Último registro: ${fmtKm(ultimoKm())}</span>
        <input class="grande" name="km" inputmode="numeric" autocomplete="off" required></label>
      ${v.possui_horimetro ? `<label class="campo">Horímetro (opcional)
        <input name="horimetro" inputmode="decimal" autocomplete="off"></label>` : ''}
      <div class="dois">
        <label class="campo">Litros<input class="grande" name="litros" inputmode="decimal" autocomplete="off" placeholder="0,00" required></label>
        <label class="campo">Valor (R$)<input class="grande" name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" required></label>
      </div>
      <div id="calc" class="mini suave"></div>
      <label class="campo">Combustível<select name="combustivel">${opcoesCombustivel(v.combustivel)}</select></label>
      <div class="campo">Completou o tanque?
        <div class="escolha" role="group" aria-label="Completou o tanque">
          <button type="button" data-cheio="sim" aria-pressed="false">Sim</button>
          <button type="button" data-cheio="nao" aria-pressed="false">Não</button>
        </div>
      </div>
      <label class="campo">Posto (opcional)<input name="posto" maxlength="120" autocomplete="off"></label>
      <div class="campo">Fotos <span class="dica">Reduzidas automaticamente antes do envio.</span>
        <div class="fotos">${caixaFoto('foto_cupom', 'Foto do cupom')}${caixaFoto('foto_painel', 'Foto do painel')}</div>
      </div>
      <label class="checkbox"><input type="checkbox" name="sem_foto"> Não consigo tirar as fotos</label>
      <label class="campo" id="bloco-motivo" hidden>Por quê?<textarea name="sem_foto_motivo" maxlength="300"></textarea></label>
      <div id="loc" class="aviso info pequeno">Obtendo localização…</div>
      <div id="msg"></div>
      <button class="primario grande" type="submit">Registrar abastecimento</button>
    </form>`;

  const f = document.getElementById('f-abast');
  const loc = iniciarLocalizacao(document.getElementById('loc'));
  ligarFotos(f, fotos);
  document.getElementById('b-voltar').onclick = telaViatura;
  f.querySelectorAll('[data-cheio]').forEach(b => {
    b.onclick = () => {
      cheio = b.dataset.cheio === 'sim';
      f.querySelectorAll('[data-cheio]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    };
  });
  f.sem_foto.onchange = () => { document.getElementById('bloco-motivo').hidden = !f.sem_foto.checked; };
  const calcular = () => {
    const litros = lerNumero(f.litros.value), valor = lerNumero(f.valor.value), km = lerKm(f.km.value);
    const partes = [];
    if (litros > 0 && valor > 0) partes.push(`Preço: ${fmtMoeda(valor / litros)}/L`);
    if (ua && km !== null && km >= Number(ua.km)) partes.push(`${fmtKm(km - Number(ua.km))} km desde o último abastecimento`);
    document.getElementById('calc').textContent = partes.join(' · ');
  };
  ['km', 'litros', 'valor'].forEach(n => { f[n].oninput = calcular; });

  f.onsubmit = async ev => {
    ev.preventDefault();
    document.getElementById('msg').innerHTML = '';
    const km = lerKm(f.km.value);
    const litros = lerNumero(f.litros.value);
    const valor = lerNumero(f.valor.value);
    if (km === null) return mostrarErro('Informe o km do odômetro.');
    if (!(litros > 0)) return mostrarErro('Informe os litros abastecidos.');
    if (!(valor > 0)) return mostrarErro('Informe o valor pago.');
    if (cheio === null) return mostrarErro('Informe se completou o tanque.');
    const semFoto = f.sem_foto.checked;
    const motivo = f.sem_foto_motivo.value.trim();
    if (!semFoto && (!fotos.foto_cupom || !fotos.foto_painel)) {
      return mostrarErro('Tire as duas fotos (cupom e painel) ou marque "Não consigo tirar as fotos".');
    }
    if (semFoto && !motivo && (!fotos.foto_cupom || !fotos.foto_painel)) return mostrarErro('Explique por que não foi possível tirar as fotos.');
    const dados = {
      id: uuid(), viatura_id: v.id, km, litros, valor,
      combustivel: f.combustivel.value, tanque_cheio: cheio,
      posto: f.posto.value.trim() || null,
      momento: new Date().toISOString()
    };
    if (v.possui_horimetro && f.horimetro.value.trim()) {
      const h = lerNumero(f.horimetro.value);
      if (Number.isNaN(h) || h < 0) return mostrarErro('Horímetro inválido.');
      dados.horimetro = h;
    }
    if (semFoto && motivo) dados.sem_foto_motivo = motivo;
    if (!(await conferirKm(km, ultimoKm(), 'o último registro'))) return;
    if (v.capacidade_tanque_l && litros > Number(v.capacidade_tanque_l)) {
      const segue = await confirmar(`O tanque comporta ${fmtNum(v.capacidade_tanque_l, 0)} L e foram informados ${fmtNum(litros, 2)} L. Está correto?`,
        { titulo: 'Confira os litros', sim: 'Está correto', nao: 'Corrigir' });
      if (!segue) return;
    }
    const b = f.querySelector('button[type=submit]');
    b.disabled = true; b.textContent = 'Obtendo localização…';
    const local = await localizacaoFinal(loc);
    Object.assign(dados, { localizacao: local.status, lat: local.lat ?? null, lng: local.lng ?? null, precisao_m: local.precisao ?? null });
    const itemFotos = {};
    if (fotos.foto_cupom) itemFotos.foto_cupom = fotos.foto_cupom;
    if (fotos.foto_painel) itemFotos.foto_painel = fotos.foto_painel;
    const item = {
      id: dados.id, tipo: 'abastecimento', rotulo: `Abastecimento · ${v.prefixo}`, viatura_id: v.id,
      dados, fotos: itemFotos, motorista_id: estado.motorista.id, criado_em: dados.momento, status: 'pendente'
    };
    await enviarRegistro(item, b, 'Registrar abastecimento');
  };
}

// =====================================================================
// ENVIO E FILA SEM SINAL
// =====================================================================
async function enviarItem(item) {
  const dados = { ...item.dados };
  for (const [campo, blob] of Object.entries(item.fotos || {})) {
    if (!blob) continue;
    const { caminho } = await chamar(sb, 'motorista_autorizar_foto', { p_token: estado.token });
    let res;
    try {
      res = await sb.storage.from('fotos').upload(caminho, blob, { contentType: 'image/jpeg', upsert: false });
    } catch (e) {
      const err = new Error(String(e?.message || e)); err.rede = true; throw err;
    }
    if (res.error) {
      const err = new Error(res.error.message || 'Falha ao enviar a foto.');
      err.rede = ehErroDeRede(res.error) || res.error.name === 'StorageUnknownError';
      throw err;
    }
    dados[campo] = caminho;
    dados[campo + '_tamanho'] = blob.size;
  }
  const funcao = {
    saida: 'motorista_registrar_saida',
    retorno: 'motorista_registrar_retorno',
    abastecimento: 'motorista_registrar_abastecimento'
  }[item.tipo];
  return chamar(sb, funcao, { p_token: estado.token, p_dados: dados });
}

// Atualiza os dados guardados da viatura como se o registro já tivesse chegado
function aplicarNoCache(item) {
  const chave = CHAVE.status(item.viatura_id);
  const st = lerJSON(chave) || (estado.viatura === item.viatura_id ? estado.status : null);
  if (!st) return;
  const d = item.dados;
  st.ultimo_km = { km: d.km, momento: d.momento, origem: item.tipo };
  if (item.tipo === 'saida') {
    st.aberta = { id: d.id, saida_em: d.momento, km_saida: d.km, motorista: nomeMotorista() };
  } else if (item.tipo === 'retorno') {
    st.aberta = null;
  } else if (item.tipo === 'abastecimento') {
    st.ultimo_abastecimento = { abastecido_em: d.momento, km: d.km, litros: d.litros, valor: d.valor,
      tanque_cheio: d.tanque_cheio, posto: d.posto, motorista: nomeMotorista() };
    if (st.cota) st.cota.gasto = Number(st.cota.gasto || 0) + Number(d.valor);
  }
  gravarJSON(chave, st);
  if (estado.viatura === item.viatura_id) estado.status = { ...st, _offline: estado.status?._offline };
}

async function enviarRegistro(item, botao, textoBotao) {
  botao.disabled = true;
  botao.textContent = 'Enviando…';
  try {
    const r = await enviarItem(item);
    aplicarNoCache(item);
    telaResultado({ enviado: true, item, alertas: r.alertas || [] });
  } catch (e) {
    if (e.sessao) {
      await fila.guardar(item);
      aplicarNoCache(item);
      return sairLocal('Sua sessão expirou. Entre de novo: o registro ficou guardado e será enviado.');
    }
    if (ehErroDeRede(e)) {
      try {
        await fila.guardar(item);
      } catch {
        botao.disabled = false; botao.textContent = textoBotao;
        return mostrarErro('Sem conexão e não foi possível guardar no celular. Tente de novo.');
      }
      aplicarNoCache(item);
      atualizarTopo();
      return telaResultado({ guardado: true, item });
    }
    botao.disabled = false;
    botao.textContent = textoBotao;
    mostrarErro(mensagemErro(e));
  }
}

function telaResultado({ enviado, guardado, item, alertas = [] }) {
  app.innerHTML = `
    ${enviado ? `<div class="aviso ok"><strong>Registrado!</strong> ${esc(item.rotulo)}.</div>` : ''}
    ${guardado ? `<div class="aviso atencao"><strong>Sem conexão.</strong> ${esc(item.rotulo)} ficou guardado neste celular
      e será enviado sozinho quando a internet voltar. Não limpe os dados do navegador até lá.</div>` : ''}
    ${alertas.length ? `<div class="aviso atencao"><strong>O sistema anotou:</strong>
      <ul>${alertas.map(a => `<li>${esc(a.mensagem)}</li>`).join('')}</ul>
      <div class="mini">Se foi erro de digitação, avise o gerenciador de viaturas para corrigir.</div></div>` : ''}
    <button type="button" class="primario grande" id="b-vtr">Voltar à viatura</button>
    <button type="button" class="grande" id="b-ini">Início</button>`;
  document.getElementById('b-vtr').onclick = () => abrirViatura(item.viatura_id);
  document.getElementById('b-ini').onclick = telaInicio;
}

async function processarFila() {
  if (estado.enviando || !estado.token || !estado.motorista || !navigator.onLine) { atualizarTopo(); return; }
  estado.enviando = true;
  let enviados = 0;
  try {
    const itens = await fila.listar();
    for (const item of itens) {
      if (item.status === 'erro' || item.motorista_id !== estado.motorista.id) continue;
      try {
        await enviarItem(item);
        await fila.remover(item.id);
        enviados++;
      } catch (e) {
        if (e.sessao || ehErroDeRede(e)) break;
        await fila.guardar({ ...item, status: 'erro', erro: mensagemErro(e) });
      }
    }
  } catch { /* IndexedDB indisponível */ } finally {
    estado.enviando = false;
    if (enviados) toast(`${enviados} registro(s) guardado(s) foram enviados.`);
    atualizarTopo();
    renderPendencias();
  }
}

async function telaFila() {
  let itens = [];
  try { itens = await fila.listar(); } catch { /* sem IndexedDB */ }
  const meus = itens.filter(i => i.motorista_id === estado.motorista?.id);
  const outros = itens.length - meus.length;
  app.innerHTML = `
    <div class="cartao">
      <div class="linha entre"><h1>Guardados no celular</h1><button type="button" class="link" id="b-voltar">Voltar</button></div>
      <p class="suave pequeno">Registros feitos sem conexão. São enviados sozinhos quando a internet volta.</p>
      ${outros ? `<div class="aviso info pequeno">${outros} registro(s) de outro motorista: serão enviados quando ele entrar neste celular.</div>` : ''}
    </div>
    ${meus.length ? meus.map(i => `
      <div class="cartao">
        <div class="linha entre"><strong>${esc(i.rotulo)}</strong><span class="mini suave">${fmtDiaHora(i.criado_em)}</span></div>
        ${i.status === 'erro'
          ? `<div class="aviso erro pequeno">Não foi aceito: ${esc(i.erro || '')}</div>`
          : '<div class="mini suave">Aguardando envio.</div>'}
        <div class="linha">
          ${i.status === 'erro' ? `<button type="button" class="pequeno" data-tentar="${esc(i.id)}">Tentar de novo</button>` : ''}
          <button type="button" class="pequeno perigo" data-descartar="${esc(i.id)}">Descartar</button>
        </div>
      </div>`).join('') : '<div class="vazio">Nada guardado. Tudo foi enviado.</div>'}
    ${meus.length ? '<button type="button" class="primario grande" id="b-enviar">Enviar agora</button>' : ''}`;
  document.getElementById('b-voltar').onclick = () => (estado.viatura ? telaViatura() : telaInicio());
  const be = document.getElementById('b-enviar');
  if (be) be.onclick = async () => {
    if (!navigator.onLine) return toast('Ainda sem conexão.', 'erro');
    be.disabled = true; be.textContent = 'Enviando…';
    await processarFila();
    telaFila();
  };
  app.querySelectorAll('[data-tentar]').forEach(b => {
    b.onclick = async () => {
      const it = meus.find(x => x.id === b.dataset.tentar);
      await fila.guardar({ ...it, status: 'pendente', erro: null });
      await processarFila();
      telaFila();
    };
  });
  app.querySelectorAll('[data-descartar]').forEach(b => {
    b.onclick = async () => {
      const it = meus.find(x => x.id === b.dataset.descartar);
      const segue = await confirmar(`Descartar "${it.rotulo}" de ${fmtDiaHora(it.criado_em)}? Ele não será enviado.`,
        { titulo: 'Descartar registro', sim: 'Descartar', perigo: true });
      if (!segue) return;
      await fila.remover(it.id);
      atualizarTopo();
      telaFila();
    };
  });
}

iniciar();
