// Funções compartilhadas pelo app do motorista e pelo painel
export const CONFIG = window.CONFIG_VIATURAS || {};
export const FUSO = 'America/Recife';

export function configurado() {
  return CONFIG.SUPABASE_URL && !CONFIG.SUPABASE_URL.includes('SEU-PROJETO') &&
         CONFIG.SUPABASE_CHAVE_PUBLICA && !CONFIG.SUPABASE_CHAVE_PUBLICA.includes('COLE_AQUI');
}

export function criarCliente(tipo) {
  const opcoes = tipo === 'painel'
    ? { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'vtr7gb-painel', detectSessionInUrl: false } }
    : { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  return window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_CHAVE_PUBLICA, opcoes);
}

// ---------- erros ----------
export function ehErroDeRede(e) {
  const msg = String(e?.message || e || '');
  return e?.rede === true || /failed to fetch|networkerror|load failed|network request failed|fetch failed|err_internet|offline/i.test(msg);
}

export function mensagemErro(e) {
  const msg = String(e?.message || e || 'Erro desconhecido');
  if (ehErroDeRede(e)) return 'Sem conexão com o servidor.';
  if (/SESSAO_INVALIDA/.test(msg)) return 'Sua sessão expirou. Entre novamente.';
  if (/JWT expired/i.test(msg)) return 'Sua sessão expirou. Entre novamente.';
  if (/row-level security|permission denied|violates row-level/i.test(msg)) return 'Sem permissão para esta ação.';
  if (/duplicate key.*prefixo/i.test(msg)) return 'Já existe uma viatura com esse prefixo.';
  if (/duplicate key.*matricula/i.test(msg)) return 'Já existe um motorista com essa matrícula.';
  if (/duplicate key/i.test(msg)) return 'Registro repetido.';
  if (/violates check constraint/i.test(msg)) return 'Algum valor está fora do permitido. Confira os campos.';
  if (/violates foreign key/i.test(msg)) return 'Este registro está ligado a outros e não pode ser apagado. Desative em vez de apagar.';
  return msg;
}

// Chama uma função do banco e lança erro com mensagem amigável
export async function chamar(cliente, funcao, args) {
  let res;
  try {
    res = await cliente.rpc(funcao, args);
  } catch (e) {
    const err = new Error(String(e?.message || e));
    err.rede = true;
    throw err;
  }
  if (res.error) {
    const err = new Error(res.error.message || 'Erro');
    err.rede = res.status === 0 || ehErroDeRede(res.error);
    err.sessao = /SESSAO_INVALIDA/.test(res.error.message || '');
    throw err;
  }
  return res.data;
}

// Confere o resultado de uma consulta do supabase-js
export function ok(res) {
  if (res.error) {
    const err = new Error(res.error.message || 'Erro');
    err.rede = res.status === 0 || ehErroDeRede(res.error);
    throw err;
  }
  return res.data;
}

// Busca todas as linhas (o Supabase devolve no máximo 1000 por vez)
export async function buscarTodos(montarConsulta, lote = 1000) {
  const todas = [];
  for (let de = 0; ; de += lote) {
    const linhas = ok(await montarConsulta().range(de, de + lote - 1));
    todas.push(...linhas);
    if (linhas.length < lote) break;
  }
  return todas;
}

// ---------- texto e números ----------
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function fmtKm(n) {
  if (n === null || n === undefined || n === '' || isNaN(Number(n))) return '—';
  return Math.round(Number(n)).toLocaleString('pt-BR');
}

export function fmtNum(n, casas = 1) {
  if (n === null || n === undefined || n === '' || isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

export function fmtMoeda(n) {
  if (n === null || n === undefined || n === '' || isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function fmtPct(n) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  return Math.round(n * 100) + '%';
}

export function fmtBytes(n) {
  if (!n) return '0 MB';
  return (n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
}

// Aceita "76,9" "1.234,50" "76.9" → número; vazio → null
export function lerNumero(v) {
  if (v === null || v === undefined) return null;
  let s = String(v).trim().replace(/\s/g, '').replace(/^R\$/i, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return isFinite(n) ? n : NaN;
}

// Odômetro: só dígitos ("45.412" → 45412)
export function lerKm(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\D/g, '');
  return s ? Number(s) : null;
}

// ---------- datas (fuso de Recife) ----------
export function fmtData(d) {
  if (!d) return '—';
  const dt = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00-03:00') : new Date(d);
  return dt.toLocaleDateString('pt-BR', { timeZone: FUSO });
}

export function fmtDataHora(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtDiaHora(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// "AAAA-MM" do mês atual em Recife
export function mesAtual() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${p.find(x => x.type === 'year').value}-${p.find(x => x.type === 'month').value}`;
}

export function hojeISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
}

export function somarMeses(ym, n) {
  const [a, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// Limites do mês em Recife (UTC-3, sem horário de verão)
export function limitesMes(ym) {
  return { inicio: new Date(`${ym}-01T00:00:00-03:00`), fim: new Date(`${somarMeses(ym, 1)}-01T00:00:00-03:00`) };
}

export function nomeMes(ym) {
  const [a, m] = ym.split('-').map(Number);
  const s = new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function diasEntre(isoData, hoje = hojeISO()) {
  const a = new Date(isoData + 'T12:00:00Z'), b = new Date(hoje + 'T12:00:00Z');
  return Math.round((a - b) / 86400000);
}

// valor para <input type="datetime-local"> no horário de Recife
export function paraDatetimeLocal(d) {
  const dt = d ? new Date(d) : new Date();
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(dt);
  const g = t => p.find(x => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
}

export function deDatetimeLocal(v) {
  if (!v) return null;
  return new Date(v + ':00-03:00').toISOString();
}

export function uuid() {
  if (window.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---------- interface ----------
let toastTimer;
export function toast(msg, tipo = '') {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  el.className = tipo;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, tipo === 'erro' ? 6000 : 3500);
}

// Janela de confirmação (não usa o confirm() do navegador)
export function confirmar(mensagem, { titulo = 'Confirme', sim = 'Confirmar', nao = 'Cancelar', perigo = false } = {}) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.innerHTML = `
      <div class="modal-topo"><h2>${esc(titulo)}</h2></div>
      <div class="modal-corpo"><p style="white-space:pre-line">${esc(mensagem)}</p></div>
      <div class="modal-rodape">
        <button type="button" data-r="nao">${esc(nao)}</button>
        <button type="button" data-r="sim" class="${perigo ? 'perigo' : 'primario'}">${esc(sim)}</button>
      </div>`;
    document.body.appendChild(d);
    d.addEventListener('click', ev => {
      const r = ev.target.closest('[data-r]')?.dataset.r;
      if (r) { d.close(); d.remove(); resolve(r === 'sim'); }
    });
    d.addEventListener('cancel', () => { d.remove(); resolve(false); });
    d.showModal();
  });
}

// ---------- localização ----------
export function obterLocalizacao(tempoLimite = 15000) {
  return new Promise(resolve => {
    if (!('geolocation' in navigator)) return resolve({ status: 'indisponivel' });
    navigator.geolocation.getCurrentPosition(
      p => resolve({ status: 'ok', lat: p.coords.latitude, lng: p.coords.longitude, precisao: Math.round(p.coords.accuracy) }),
      e => resolve({ status: e && e.code === 1 ? 'negada' : 'indisponivel' }),
      { enableHighAccuracy: true, timeout: tempoLimite, maximumAge: 60000 }
    );
  });
}

export function linkMapa(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return '';
  return `https://www.google.com/maps?q=${encodeURIComponent(lat + ',' + lng)}`;
}
