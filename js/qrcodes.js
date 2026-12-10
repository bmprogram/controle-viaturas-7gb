// Página de impressão dos QR Codes (usa o login do painel)
import { CONFIG, configurado, criarCliente, ok, esc, mensagemErro } from './comum.js';

const el = document.getElementById('conteudo');

function svgQR(texto) {
  const qr = window.qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt: 'QR Code', title: texto });
}

async function iniciar() {
  if (!configurado()) { el.innerHTML = '<div class="aviso erro">Preencha o config.js.</div>'; return; }
  const sb = criarCliente('painel');
  const { data } = await sb.auth.getSession();
  if (!data.session) {
    el.innerHTML = '<div class="aviso atencao">Entre no <a href="painel.html">painel</a> primeiro e abra esta página de novo.</div>';
    return;
  }
  const [viaturas, secoes] = await Promise.all([
    sb.from('viaturas').select('id,prefixo,placa,tipo,secao_id,situacao').neq('situacao', 'inativa').order('prefixo').then(ok),
    sb.from('secoes').select('id,nome').then(ok)
  ]);
  const nomeSecao = id => secoes.find(s => s.id === id)?.nome || '';
  const base = new URL('motorista.html', location.href).href;
  const selecionadas = new Set(viaturas.map(v => v.id));

  const desenhar = () => {
    const lista = viaturas.filter(v => selecionadas.has(v.id));
    el.innerHTML = `
      <div class="cartao sem-impressao">
        <h1>QR Codes das viaturas</h1>
        <p class="pequeno suave">Imprima, recorte e cole no painel de cada viatura (de preferência plastificado).
          O motorista aponta a câmera do celular e o app já abre na viatura certa.</p>
        <div class="linha">${viaturas.map(v => `
          <label class="checkbox"><input type="checkbox" data-v="${esc(v.id)}" ${selecionadas.has(v.id) ? 'checked' : ''}> ${esc(v.prefixo)}</label>`).join('')}
        </div>
        <div class="linha"><button type="button" class="primario" id="b-imprimir">Imprimir</button>
          <span class="mini suave">Endereço usado: ${esc(base)}</span></div>
      </div>
      <div class="folha">${lista.map(v => `
        <div class="etiqueta-qr">
          <div class="cab">${esc(CONFIG.UNIDADE || '')} · Controle de viatura</div>
          <div class="pref">${esc(v.prefixo)}</div>
          <div class="info">${esc([v.placa, nomeSecao(v.secao_id)].filter(Boolean).join(' · '))}</div>
          ${svgQR(`${base}?v=${v.id}`)}
          <div class="instr">Aponte a câmera para registrar<br><strong>saída, retorno e abastecimento</strong></div>
        </div>`).join('')}
      </div>`;
    el.querySelectorAll('[data-v]').forEach(c => {
      c.onchange = () => { c.checked ? selecionadas.add(c.dataset.v) : selecionadas.delete(c.dataset.v); desenhar(); };
    });
    el.querySelector('#b-imprimir').onclick = () => window.print();
  };
  if (!viaturas.length) { el.innerHTML = '<div class="vazio">Nenhuma viatura cadastrada.</div>'; return; }
  desenhar();
}

iniciar().catch(e => { el.innerHTML = `<div class="aviso erro">${esc(mensagemErro(e))}</div>`; });
