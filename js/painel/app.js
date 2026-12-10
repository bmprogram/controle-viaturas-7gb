// Painel do gerenciador / consulta — entrada, login e navegação
import { CONFIG, configurado, ok, esc, toast, mensagemErro } from '../comum.js';
import { sb, estado, carregarBasicos, ehGerenciador } from './base.js';
import * as visao from './visao.js';
import * as registros from './registros.js';
import * as cadastros from './cadastros.js';

const ROTAS = {
  painel:         { titulo: 'Painel', render: visao.render },
  deslocamentos:  { titulo: 'Saídas e retornos', render: registros.deslocamentos },
  abastecimentos: { titulo: 'Abastecimentos', render: registros.abastecimentos },
  viaturas:       { titulo: 'Viaturas', render: cadastros.viaturas },
  motoristas:     { titulo: 'Motoristas', render: cadastros.motoristas },
  cotas:          { titulo: 'Cotas', render: cadastros.cotas },
  multas:         { titulo: 'Multas', render: registros.multas },
  configuracoes:  { titulo: 'Configurações', render: cadastros.configuracoes, soGerenciador: true }
};

const conteudo = document.getElementById('conteudo');
const nav = document.getElementById('nav');
const quem = document.getElementById('quem');

async function iniciar() {
  if (!configurado()) {
    conteudo.innerHTML = `<div class="aviso erro"><strong>Sistema não configurado.</strong><br>
      Preencha o arquivo <code>config.js</code> com o endereço e a chave pública do Supabase.</div>`;
    return;
  }
  const { data } = await sb.auth.getSession();
  if (!data.session) return telaLogin();
  await entrar(data.session.user);
}

// E-mail da conta do gerenciador (config.js): ele digita só a senha
const EMAIL_GERENCIADOR = String(CONFIG.EMAIL_GERENCIADOR || '').trim();
const TEM_GERENCIADOR = EMAIL_GERENCIADOR.includes('@') && !/EMAIL_DO_GERENCIADOR/i.test(EMAIL_GERENCIADOR);

function telaLogin(msg, modo = TEM_GERENCIADOR ? 'gerenciador' : 'outro') {
  nav.innerHTML = '';
  quem.innerHTML = '';
  const gerenciador = modo === 'gerenciador';
  conteudo.innerHTML = `
    <div class="app" style="width:100%">
      <div class="cartao">
        <h1>${gerenciador ? 'Gerenciador de viaturas' : 'Painel de viaturas'}</h1>
        <p class="suave pequeno">${gerenciador ? 'Digite a senha do gerenciador.'
          : 'Acesso de consulta (Comando e chefes de SB) e de outros usuários do painel.'}</p>
        ${msg ? `<div class="aviso erro" role="alert">${esc(msg)}</div>` : ''}
        <form id="f-login" class="coluna">
          ${gerenciador ? '' : '<label class="campo">E-mail<input name="email" type="email" autocomplete="username" required></label>'}
          <label class="campo">Senha<input name="senha" type="password" autocomplete="current-password" required></label>
          <div id="msg"></div>
          <button class="primario grande" type="submit">Entrar</button>
        </form>
        ${TEM_GERENCIADOR ? `<button type="button" class="link" id="b-modo">${gerenciador
          ? 'Entrar com outro usuário (consulta)' : 'Sou o gerenciador'}</button>` : ''}
        <p class="mini suave">Esqueceu a senha? Ela é redefinida no Supabase (Authentication › Users).<br>
          Motorista? Use o <a href="motorista.html">app do motorista</a>.</p>
      </div>
    </div>`;
  const bm = document.getElementById('b-modo');
  if (bm) bm.onclick = () => telaLogin(null, gerenciador ? 'outro' : 'gerenciador');
  const f = document.getElementById('f-login');
  f.senha.focus();
  if (!gerenciador) f.email.focus();
  f.onsubmit = async ev => {
    ev.preventDefault();
    const b = f.querySelector('button[type=submit]');
    b.disabled = true; b.textContent = 'Entrando…';
    const email = gerenciador ? EMAIL_GERENCIADOR : f.email.value.trim();
    const { data, error } = await sb.auth.signInWithPassword({ email, password: f.senha.value });
    if (error) {
      const m = error.status === 429 || /rate limit/i.test(error.message)
        ? 'Muitas tentativas. Aguarde alguns minutos e tente de novo.'
        : /invalid login credentials/i.test(error.message)
          ? (gerenciador ? 'Senha incorreta.' : 'E-mail ou senha incorretos.')
          : mensagemErro(error);
      document.getElementById('msg').innerHTML = `<div class="aviso erro" role="alert">${esc(m)}</div>`;
      b.disabled = false; b.textContent = 'Entrar';
      return;
    }
    await entrar(data.user);
  };
}

async function entrar(usuario) {
  conteudo.innerHTML = '<div class="carregando">Carregando…</div>';
  estado.usuario = usuario;
  let perfil;
  try {
    perfil = ok(await sb.from('perfis').select('*').eq('user_id', usuario.id).maybeSingle());
  } catch (e) {
    if (/jwt|token|expired/i.test(e.message)) { await sb.auth.signOut(); return telaLogin('Sua sessão expirou. Entre novamente.'); }
    conteudo.innerHTML = `<div class="aviso erro">${esc(mensagemErro(e))}</div>`;
    return;
  }
  estado.perfil = perfil;
  quem.innerHTML = `${esc(perfil?.nome || usuario.email)} · ${esc({ gerenciador: 'Gerenciador', consulta: 'Consulta' }[perfil?.papel] || 'Sem acesso')}
    <button type="button" class="link" id="b-sair">Sair</button>`;
  document.getElementById('b-sair').onclick = async () => { await sb.auth.signOut(); location.hash = ''; telaLogin(); };
  if (!perfil || perfil.papel === 'sem_acesso') {
    nav.innerHTML = '';
    conteudo.innerHTML = `<div class="aviso atencao"><strong>Seu usuário ainda não tem acesso ao painel.</strong><br>
      Peça ao gerenciador de viaturas para liberar (Configurações › Usuários do painel).</div>`;
    return;
  }
  await carregarBasicos();
  nav.innerHTML = Object.entries(ROTAS)
    .filter(([, r]) => !r.soGerenciador || ehGerenciador())
    .map(([chave, r]) => `<a href="#${chave}" data-rota="${chave}">${esc(r.titulo)}</a>`).join('');
  window.onhashchange = rotear;
  await rotear();
  if (ehGerenciador()) limpezaAutomatica();
}

async function rotear() {
  const chave = (location.hash || '#painel').slice(1);
  const rota = ROTAS[chave] && (!ROTAS[chave].soGerenciador || ehGerenciador()) ? ROTAS[chave] : ROTAS.painel;
  nav.querySelectorAll('a').forEach(a => a.classList.toggle('ativo', a.dataset.rota === chave || (!ROTAS[chave] && a.dataset.rota === 'painel')));
  document.title = `${rota.titulo} — Controle de Viaturas ${CONFIG.UNIDADE || ''}`;
  conteudo.innerHTML = '<div class="carregando">Carregando…</div>';
  try {
    await rota.render(conteudo);
  } catch (e) {
    console.error(e);
    if (/jwt expired|invalid jwt|refresh token/i.test(e.message || '')) {
      await sb.auth.signOut();
      return telaLogin('Sua sessão expirou. Entre novamente.');
    }
    conteudo.innerHTML = `<div class="aviso erro"><strong>Não foi possível carregar.</strong><br>${esc(mensagemErro(e))}
      <div><button type="button" class="link" id="b-tentar">Tentar de novo</button></div></div>`;
    document.getElementById('b-tentar').onclick = rotear;
  }
}

async function limpezaAutomatica() {
  const ultima = localStorage.getItem('vtr7gb_ultima_limpeza');
  if (ultima && Date.now() - new Date(ultima).getTime() < 24 * 3600000) return;
  try {
    const n = await cadastros.limparFotos({ silencioso: true });
    if (n) toast(`${n} foto(s) com mais de ${estado.parametros.meses_retencao_fotos || 12} meses foram apagadas (os dados continuam).`);
  } catch (e) {
    console.warn('Limpeza de fotos não concluída:', e);
  }
}

iniciar().catch(e => {
  conteudo.innerHTML = `<div class="aviso erro">${esc(mensagemErro(e))}</div>`;
});
