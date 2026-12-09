// Estado e utilidades compartilhadas do painel
import {
  configurado, criarCliente, ok, esc, toast, mensagemErro, lerNumero, lerKm,
  paraDatetimeLocal, deDatetimeLocal, fmtDiaHora
} from '../comum.js';

export const sb = configurado() ? criarCliente('painel') : null;

export const estado = {
  usuario: null,
  perfil: null,
  viaturas: [],
  motoristas: [],
  secoes: [],
  parametros: {}
};

export const ehGerenciador = () => estado.perfil?.papel === 'gerenciador';
export const param = (chave, padrao) => (estado.parametros[chave] ?? padrao);

export async function carregarBasicos() {
  const [viaturas, motoristas, secoes, parametros] = await Promise.all([
    sb.from('viaturas').select('*').order('prefixo'),
    sb.from('motoristas').select('*').order('nome_guerra'),
    sb.from('secoes').select('*').order('nome'),
    sb.from('parametros').select('*')
  ]);
  estado.viaturas = ok(viaturas);
  estado.motoristas = ok(motoristas);
  estado.secoes = ok(secoes);
  estado.parametros = Object.fromEntries(ok(parametros).map(p => [p.chave, Number(p.valor)]));
}

export const viaturaPorId = id => estado.viaturas.find(v => v.id === id);
export const motoristaPorId = id => estado.motoristas.find(m => m.id === id);
export const secaoPorId = id => estado.secoes.find(s => s.id === id);
export const nomeViatura = id => viaturaPorId(id)?.prefixo || '—';
export const nomeSecao = id => secaoPorId(id)?.nome || '—';
export function nomeMotorista(id) {
  const m = motoristaPorId(id);
  return m ? `${m.posto_graduacao} ${m.nome_guerra}` : '—';
}

export const opcoesSecoes = (soAtivas = true) =>
  estado.secoes.filter(s => !soAtivas || s.ativa).map(s => ({ v: s.id, t: s.nome }));
export const opcoesViaturas = (incluirInativas = false) =>
  estado.viaturas.filter(v => incluirInativas || v.situacao !== 'inativa').map(v => ({ v: v.id, t: v.prefixo }));
export const opcoesMotoristas = (incluirInativos = false) =>
  estado.motoristas.filter(m => incluirInativos || m.ativo)
    .map(m => ({ v: m.id, t: `${m.posto_graduacao} ${m.nome_guerra} (${m.matricula})` }));

// ---------- modal ----------
export function abrirModal({ titulo, corpo, botoes = [], largura }) {
  const d = document.createElement('dialog');
  if (largura) d.style.width = `min(${largura}px, calc(100vw - 24px))`;
  d.innerHTML = `
    <div class="modal-topo"><h2>${esc(titulo)}</h2><button type="button" class="link" data-fechar>Fechar</button></div>
    <div class="modal-corpo">${corpo}</div>
    ${botoes.length ? `<div class="modal-rodape">${botoes.map((b, i) =>
      `<button type="button" data-botao="${i}" class="${b.classe || ''}">${esc(b.texto)}</button>`).join('')}</div>` : ''}`;
  document.body.appendChild(d);
  const fechar = () => { if (d.open) d.close(); d.remove(); };
  d.addEventListener('click', async ev => {
    if (ev.target.closest('[data-fechar]')) return fechar();
    const btn = ev.target.closest('[data-botao]');
    if (!btn) return;
    const b = botoes[Number(btn.dataset.botao)];
    btn.disabled = true;
    try {
      await b.acao({ dialogo: d, fechar });
    } catch (e) {
      const msg = d.querySelector('.msg-modal');
      if (msg) msg.innerHTML = `<div class="aviso erro" role="alert">${esc(mensagemErro(e))}</div>`;
      else toast(mensagemErro(e), 'erro');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });
  d.addEventListener('cancel', () => d.remove());
  d.showModal();
  return { dialogo: d, fechar };
}

// ---------- formulários ----------
// campo: { nome, rotulo, tipo: texto|numero|km|data|datetime|select|checkbox|textarea, opcoes, obrigatorio, dica, cheio, vazio }
function campoHtml(c, valor) {
  const v = valor ?? c.padrao ?? '';
  const req = c.obrigatorio ? 'required' : '';
  const estilo = c.cheio ? 'style="grid-column:1/-1"' : '';
  const dica = c.dica ? ` <span class="dica">${esc(c.dica)}</span>` : '';
  const rot = esc(c.rotulo) + (c.obrigatorio ? ' *' : '');
  switch (c.tipo) {
    case 'select':
      return `<label class="campo" ${estilo}>${rot}${dica}<select name="${c.nome}" ${req}>
        ${c.vazio === false ? '' : `<option value="">${esc(c.vazio || '—')}</option>`}
        ${(c.opcoes || []).map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(v) ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}
      </select></label>`;
    case 'checkbox':
      return `<label class="checkbox" ${estilo}><input type="checkbox" name="${c.nome}" ${v === true ? 'checked' : ''}> ${esc(c.rotulo)}${dica}</label>`;
    case 'textarea':
      return `<label class="campo" style="grid-column:1/-1">${rot}${dica}<textarea name="${c.nome}" ${req}>${esc(v)}</textarea></label>`;
    case 'datetime':
      return `<label class="campo" ${estilo}>${rot}${dica}<input type="datetime-local" name="${c.nome}" value="${v ? paraDatetimeLocal(v) : ''}" ${req}></label>`;
    case 'data':
      return `<label class="campo" ${estilo}>${rot}${dica}<input type="date" name="${c.nome}" value="${esc(v)}" ${req}></label>`;
    case 'numero':
    case 'km':
      return `<label class="campo" ${estilo}>${rot}${dica}<input type="text" inputmode="${c.tipo === 'km' ? 'numeric' : 'decimal'}" name="${c.nome}" value="${esc(v)}" ${req} autocomplete="off"></label>`;
    default:
      return `<label class="campo" ${estilo}>${rot}${dica}<input type="text" name="${c.nome}" value="${esc(v)}" ${req} ${c.max ? `maxlength="${c.max}"` : ''} autocomplete="off"></label>`;
  }
}

export function formHtml(campos, valores = {}) {
  return `<form class="dois" onsubmit="return false">${campos.map(c => campoHtml(c, valores[c.nome])).join('')}</form>
          <div class="msg-modal"></div>`;
}

export function lerCampos(form, campos) {
  const r = {};
  for (const c of campos) {
    const el = form.elements[c.nome];
    if (!el) continue;
    let v;
    if (c.tipo === 'checkbox') v = el.checked;
    else if (c.tipo === 'numero') {
      v = el.value.trim() === '' ? null : lerNumero(el.value);
      if (Number.isNaN(v)) throw new Error(`Valor inválido em "${c.rotulo}".`);
    } else if (c.tipo === 'km') v = lerKm(el.value);
    else if (c.tipo === 'datetime') v = el.value ? deDatetimeLocal(el.value) : null;
    else v = el.value.trim() === '' ? null : el.value.trim();
    if (c.obrigatorio && (v === null || v === '')) throw new Error(`Preencha "${c.rotulo}".`);
    r[c.nome] = v;
  }
  return r;
}

// ---------- exibição ----------
export function alertasHtml(alertas, conferido) {
  if (!alertas || !alertas.length) return '<span class="etiqueta ok">OK</span>';
  return `<span class="etiqueta ${conferido ? '' : 'erro'}" title="${esc(alertas.map(a => a.mensagem).join('\n'))}">
    ${alertas.length} alerta(s)${conferido ? ' · conferido' : ''}</span>`;
}

export function listaAlertasHtml(alertas) {
  if (!alertas || !alertas.length) return '<div class="aviso ok pequeno">Sem alertas.</div>';
  return `<div class="aviso atencao pequeno"><ul style="margin:0">${alertas.map(a => `<li>${esc(a.mensagem)}</li>`).join('')}</ul></div>`;
}

export function rotuloLocalizacao(status, lat, lng, precisao) {
  if (status === 'ok' && lat !== null && lat !== undefined) {
    return `<a href="https://www.google.com/maps?q=${encodeURIComponent(lat + ',' + lng)}" target="_blank" rel="noopener">Ver no mapa</a>
      <span class="suave mini">(±${Math.round(precisao || 0)} m)</span>`;
  }
  return { negada: 'não autorizada', indisponivel: 'indisponível', nao_informada: 'não informada' }[status] || '—';
}

// Mostra fotos privadas com link temporário
export async function mostrarFotos(container) {
  const alvos = container.querySelectorAll('[data-foto-caminho]');
  for (const el of alvos) {
    const caminho = el.dataset.fotoCaminho;
    try {
      const res = await sb.storage.from('fotos').createSignedUrl(caminho, 600);
      if (res.error) throw res.error;
      el.innerHTML = `<a href="${esc(res.data.signedUrl)}" target="_blank" rel="noopener"><img src="${esc(res.data.signedUrl)}" alt="${esc(el.dataset.rotulo || 'Foto')}" style="max-width:100%;max-height:260px;border-radius:10px;border:1px solid var(--borda)"></a>
        <div class="mini suave">${esc(el.dataset.rotulo || '')}</div>`;
    } catch {
      el.innerHTML = `<div class="mini suave">${esc(el.dataset.rotulo || 'Foto')}: não foi possível carregar.</div>`;
    }
  }
}

export function fotoHtml(caminho, rotulo, momentoRegistro) {
  if (caminho) return `<div class="foto-painel" data-foto-caminho="${esc(caminho)}" data-rotulo="${esc(rotulo)}"><span class="mini suave">Carregando ${esc(rotulo.toLowerCase())}…</span></div>`;
  return '';
}

export function linhaVazia(colunas, texto = 'Nada encontrado.') {
  return `<tr><td colspan="${colunas}" class="vazio">${esc(texto)}</td></tr>`;
}

export function baixarCSV(nome, cabecalho, linhas) {
  const escCsv = v => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const texto = '﻿' + [cabecalho, ...linhas].map(l => l.map(escCsv).join(';')).join('\n');
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export { fmtDiaHora };
