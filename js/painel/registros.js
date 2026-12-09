// Saídas/retornos, abastecimentos e consulta de multas
import {
  ok, chamar, buscarTodos, esc, fmtKm, fmtNum, fmtMoeda, fmtDiaHora, fmtDataHora,
  mesAtual, limitesMes, toast, confirmar, paraDatetimeLocal, deDatetimeLocal
} from '../comum.js';
import {
  sb, estado, ehGerenciador, viaturaPorId, nomeViatura, nomeMotorista, nomeSecao, abrirModal,
  formHtml, lerCampos, alertasHtml, listaAlertasHtml, rotuloLocalizacao, mostrarFotos, fotoHtml,
  opcoesViaturas, opcoesMotoristas, linhaVazia, baixarCSV
} from './base.js';

const COMBUSTIVEIS = ['Diesel S10', 'Diesel S500', 'Gasolina', 'Etanol'].map(c => ({ v: c, t: c }));
const fDesl = { mes: null, viatura: '', soAlertas: false, soAbertas: false };
const fAbast = { mes: null, viatura: '', soAlertas: false };

function filtrosHtml(f, extras = '') {
  return `
    <div class="filtros">
      <label class="campo">Mês<input type="month" name="mes" value="${f.mes}" max="${mesAtual()}" ${f.soAbertas ? 'disabled' : ''}></label>
      <label class="campo">Viatura<select name="viatura"><option value="">Todas</option>
        ${opcoesViaturas(true).map(o => `<option value="${esc(o.v)}" ${o.v === f.viatura ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}
      </select></label>
      <label class="checkbox"><input type="checkbox" name="soAlertas" ${f.soAlertas ? 'checked' : ''}> Só alertas a conferir</label>
      ${extras}
    </div>`;
}

function ligarFiltros(el, f, recarregar) {
  el.querySelectorAll('.filtros [name]').forEach(inp => {
    inp.onchange = () => {
      f[inp.name] = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (inp.name === 'mes' && !inp.value) f.mes = mesAtual();
      recarregar();
    };
  });
}

// =====================================================================
// SAÍDAS E RETORNOS
// =====================================================================
export async function deslocamentos(el) {
  if (!fDesl.mes) fDesl.mes = mesAtual();
  el.innerHTML = `
    <div class="linha entre"><h1>Saídas e retornos</h1></div>
    ${filtrosHtml(fDesl, `<label class="checkbox"><input type="checkbox" name="soAbertas" ${fDesl.soAbertas ? 'checked' : ''}> Só sem retorno</label>`)}
    <div class="tabela-caixa" id="tab"><div class="carregando">Carregando…</div></div>`;
  ligarFiltros(el, fDesl, () => deslocamentos(el));
  let lista;
  if (fDesl.soAbertas) {
    lista = await buscarTodos(() => {
      let q = sb.from('deslocamentos').select('*').is('retorno_em', null).order('saida_em', { ascending: false });
      if (fDesl.viatura) q = q.eq('viatura_id', fDesl.viatura);
      return q;
    });
  } else {
    const { inicio, fim } = limitesMes(fDesl.mes);
    lista = await buscarTodos(() => {
      let q = sb.from('deslocamentos').select('*').gte('saida_em', inicio.toISOString()).lt('saida_em', fim.toISOString())
        .order('saida_em', { ascending: false });
      if (fDesl.viatura) q = q.eq('viatura_id', fDesl.viatura);
      return q;
    });
  }
  if (fDesl.soAlertas) lista = lista.filter(d => d.alertas?.length && !d.conferido_em);
  el.querySelector('#tab').innerHTML = `
    <table>
      <thead><tr><th>Viatura</th><th>Saída</th><th class="num">Km saída</th><th>Retorno</th><th class="num">Km retorno</th>
        <th class="num">Rodados</th><th>Motorista</th><th>Situação</th><th></th></tr></thead>
      <tbody>${lista.length ? lista.map(d => `
        <tr>
          <td><strong>${esc(nomeViatura(d.viatura_id))}</strong></td>
          <td>${fmtDiaHora(d.saida_em)}${d.saida_informada_no_retorno ? '<div class="mini suave">informada no retorno</div>' : ''}</td>
          <td class="num">${fmtKm(d.km_saida)}</td>
          <td>${d.retorno_em ? fmtDiaHora(d.retorno_em) : '<span class="etiqueta atencao">sem retorno</span>'}</td>
          <td class="num">${fmtKm(d.km_retorno)}</td>
          <td class="num">${d.km_retorno !== null ? fmtKm(Number(d.km_retorno) - Number(d.km_saida)) : '—'}</td>
          <td class="pequeno">${esc(nomeMotorista(d.motorista_saida_id))}${d.motorista_retorno_id && d.motorista_retorno_id !== d.motorista_saida_id
            ? `<div class="mini suave">retorno: ${esc(nomeMotorista(d.motorista_retorno_id))}</div>` : ''}</td>
          <td>${alertasHtml(d.alertas, d.conferido_em)}</td>
          <td class="acoes"><button type="button" class="pequeno" data-ver="${esc(d.id)}">Ver</button></td>
        </tr>`).join('') : linhaVazia(9)}
      </tbody>
    </table>`;
  el.querySelectorAll('[data-ver]').forEach(b => { b.onclick = () => abrirDeslocamento(b.dataset.ver, () => deslocamentos(el)); });
}

function blocoConferencia(r) {
  if (!r.alertas?.length) return '';
  if (r.conferido_em) {
    return `<div class="aviso ok pequeno"><strong>Conferido</strong> em ${fmtDataHora(r.conferido_em)}${r.conferencia_obs ? ': ' + esc(r.conferencia_obs) : ''}</div>`;
  }
  if (!ehGerenciador()) return '<div class="aviso atencao pequeno">Aguardando conferência do gerenciador.</div>';
  return `<label class="campo">Observação da conferência <span class="dica">Opcional</span>
    <textarea name="conferencia_obs" maxlength="500" placeholder="Ex.: confirmado com o motorista; erro de digitação corrigido."></textarea></label>`;
}

export async function abrirDeslocamento(id, aoMudar) {
  const d = ok(await sb.from('deslocamentos').select('*').eq('id', id).single());
  const v = viaturaPorId(d.viatura_id);
  const corpo = `
    <div class="linha entre"><h2>${esc(v?.prefixo || '')}</h2>${alertasHtml(d.alertas, d.conferido_em)}</div>
    <div class="dois">
      <div class="cartao">
        <div class="titulo-cartao">Saída</div>
        <dl class="dl">
          <dt>Data/hora</dt><dd>${fmtDataHora(d.saida_em)}${d.saida_informada_no_retorno ? ' <span class="etiqueta">informada no retorno</span>' : ''}</dd>
          <dt>Km</dt><dd>${fmtKm(d.km_saida)}</dd>
          ${d.horimetro_saida !== null ? `<dt>Horímetro</dt><dd>${fmtNum(d.horimetro_saida, 1)}</dd>` : ''}
          <dt>Motorista</dt><dd>${esc(nomeMotorista(d.motorista_saida_id))}</dd>
          <dt>Local</dt><dd>${rotuloLocalizacao(d.saida_localizacao, d.saida_lat, d.saida_lng, d.saida_precisao_m)}</dd>
          <dt>Avaria</dt><dd>${d.saida_avaria ? esc(d.saida_avaria_descricao || 'sim') : 'não'}</dd>
        </dl>
        ${fotoHtml(d.saida_foto, 'Foto da avaria (saída)')}
      </div>
      <div class="cartao">
        <div class="titulo-cartao">Retorno</div>
        ${d.retorno_em ? `<dl class="dl">
          <dt>Data/hora</dt><dd>${fmtDataHora(d.retorno_em)}</dd>
          <dt>Km</dt><dd>${fmtKm(d.km_retorno)} <span class="suave">(${fmtKm(Number(d.km_retorno) - Number(d.km_saida))} km rodados)</span></dd>
          ${d.horimetro_retorno !== null ? `<dt>Horímetro</dt><dd>${fmtNum(d.horimetro_retorno, 1)}</dd>` : ''}
          <dt>Motorista</dt><dd>${esc(nomeMotorista(d.motorista_retorno_id))}</dd>
          <dt>Local</dt><dd>${rotuloLocalizacao(d.retorno_localizacao, d.retorno_lat, d.retorno_lng, d.retorno_precisao_m)}</dd>
          <dt>Avaria</dt><dd>${d.retorno_avaria ? esc(d.retorno_avaria_descricao || 'sim') : 'não'}</dd>
        </dl>
        ${fotoHtml(d.retorno_foto, 'Foto da avaria (retorno)')}` : '<div class="aviso atencao pequeno">Retorno ainda não registrado.</div>'}
      </div>
    </div>
    <div class="titulo-cartao">Alertas</div>
    ${listaAlertasHtml(d.alertas)}
    ${blocoConferencia(d)}
    <div class="msg-modal"></div>`;
  const botoes = [];
  if (ehGerenciador()) {
    botoes.push({ texto: 'Excluir', classe: 'perigo', acao: async ({ fechar }) => {
      if (!(await confirmar('Excluir este registro de saída/retorno? A exclusão fica registrada na auditoria.', { titulo: 'Excluir registro', sim: 'Excluir', perigo: true }))) return;
      ok(await sb.from('deslocamentos').delete().eq('id', id));
      toast('Registro excluído.'); fechar(); aoMudar?.();
    } });
    botoes.push({ texto: 'Corrigir dados', acao: ({ fechar }) => { fechar(); editarDeslocamento(d, aoMudar); } });
    if (d.alertas?.length && !d.conferido_em) {
      botoes.push({ texto: 'Marcar como conferido', classe: 'primario', acao: async ({ dialogo, fechar }) => {
        const obs = dialogo.querySelector('[name=conferencia_obs]')?.value.trim() || null;
        ok(await sb.from('deslocamentos').update({ conferido_em: new Date().toISOString(), conferido_por: estado.usuario.id, conferencia_obs: obs }).eq('id', id));
        toast('Conferido.'); fechar(); aoMudar?.();
      } });
    }
  }
  const { dialogo } = abrirModal({ titulo: 'Saída e retorno', corpo, botoes, largura: 900 });
  mostrarFotos(dialogo);
}

function editarDeslocamento(d, aoMudar) {
  const campos = [
    { nome: 'saida_em', rotulo: 'Saída — data/hora', tipo: 'datetime', obrigatorio: true },
    { nome: 'km_saida', rotulo: 'Saída — km', tipo: 'km', obrigatorio: true },
    { nome: 'motorista_saida_id', rotulo: 'Saída — motorista', tipo: 'select', opcoes: opcoesMotoristas(true) },
    { nome: 'horimetro_saida', rotulo: 'Saída — horímetro', tipo: 'numero' },
    { nome: 'retorno_em', rotulo: 'Retorno — data/hora', tipo: 'datetime', dica: 'Deixe vazio se ainda não voltou.' },
    { nome: 'km_retorno', rotulo: 'Retorno — km', tipo: 'km' },
    { nome: 'motorista_retorno_id', rotulo: 'Retorno — motorista', tipo: 'select', opcoes: opcoesMotoristas(true) },
    { nome: 'horimetro_retorno', rotulo: 'Retorno — horímetro', tipo: 'numero' }
  ];
  abrirModal({
    titulo: `Corrigir saída/retorno · ${nomeViatura(d.viatura_id)}`,
    corpo: `<div class="aviso info pequeno">A correção fica registrada na auditoria e os alertas são recalculados.</div>${formHtml(campos, d)}`,
    botoes: [{ texto: 'Salvar', classe: 'primario', acao: async ({ dialogo, fechar }) => {
      const dados = lerCampos(dialogo.querySelector('form'), campos);
      if ((dados.retorno_em === null) !== (dados.km_retorno === null)) throw new Error('Para registrar o retorno, preencha a data/hora e o km.');
      if (dados.retorno_em && new Date(dados.retorno_em) < new Date(dados.saida_em)) throw new Error('O retorno não pode ser antes da saída.');
      ok(await sb.from('deslocamentos').update(dados).eq('id', d.id));
      toast('Correção salva.'); fechar(); aoMudar?.();
    } }]
  });
}

// =====================================================================
// ABASTECIMENTOS
// =====================================================================
export async function abastecimentos(el) {
  if (!fAbast.mes) fAbast.mes = mesAtual();
  el.innerHTML = `
    <div class="linha entre"><h1>Abastecimentos</h1>
      <div class="linha">
        <button type="button" id="b-csv">Baixar planilha (CSV)</button>
        ${ehGerenciador() ? '<button type="button" class="primario" id="b-novo">Lançar abastecimento</button>' : ''}
      </div>
    </div>
    ${filtrosHtml(fAbast)}
    <div class="tabela-caixa" id="tab"><div class="carregando">Carregando…</div></div>`;
  ligarFiltros(el, fAbast, () => abastecimentos(el));
  const novo = el.querySelector('#b-novo');
  if (novo) novo.onclick = () => editarAbastecimento(null, () => abastecimentos(el));
  const { inicio, fim } = limitesMes(fAbast.mes);
  let lista = await buscarTodos(() => {
    let q = sb.from('abastecimentos').select('*').gte('abastecido_em', inicio.toISOString()).lt('abastecido_em', fim.toISOString())
      .order('abastecido_em', { ascending: false });
    if (fAbast.viatura) q = q.eq('viatura_id', fAbast.viatura);
    return q;
  });
  if (fAbast.soAlertas) lista = lista.filter(a => a.alertas?.length && !a.conferido_em);
  const tot = lista.reduce((s, a) => ({ l: s.l + Number(a.litros), v: s.v + Number(a.valor) }), { l: 0, v: 0 });
  el.querySelector('#tab').innerHTML = `
    <table>
      <thead><tr><th>Data</th><th>Viatura</th><th>Motorista</th><th class="num">Km</th><th class="num">Litros</th>
        <th class="num">Valor</th><th class="num">R$/L</th><th>Tanque</th><th>Posto</th><th>Situação</th><th></th></tr></thead>
      <tbody>${lista.length ? lista.map(a => `
        <tr>
          <td>${fmtDiaHora(a.abastecido_em)}</td>
          <td><strong>${esc(nomeViatura(a.viatura_id))}</strong></td>
          <td class="pequeno">${esc(nomeMotorista(a.motorista_id))}${a.lancado_por ? '<div class="mini suave">lançado no painel</div>' : ''}</td>
          <td class="num">${fmtKm(a.km)}</td>
          <td class="num">${fmtNum(a.litros, 2)}</td>
          <td class="num">${fmtMoeda(a.valor)}</td>
          <td class="num">${fmtNum(a.preco_litro, 3)}</td>
          <td class="pequeno">${a.tanque_cheio ? 'cheio' : 'parcial'}</td>
          <td class="pequeno">${esc(a.posto || '')}</td>
          <td>${alertasHtml(a.alertas, a.conferido_em)}</td>
          <td class="acoes"><button type="button" class="pequeno" data-ver="${esc(a.id)}">Ver</button></td>
        </tr>`).join('') + `
        <tr><td colspan="4"><strong>Total (${lista.length})</strong></td><td class="num"><strong>${fmtNum(tot.l, 2)}</strong></td>
          <td class="num"><strong>${fmtMoeda(tot.v)}</strong></td><td class="num">${tot.l ? fmtNum(tot.v / tot.l, 3) : ''}</td><td colspan="4"></td></tr>`
      : linhaVazia(11)}
      </tbody>
    </table>`;
  el.querySelectorAll('[data-ver]').forEach(b => { b.onclick = () => abrirAbastecimento(b.dataset.ver, () => abastecimentos(el)); });
  el.querySelector('#b-csv').onclick = () => baixarCSV(`abastecimentos-${fAbast.mes}.csv`,
    ['Data/hora', 'Viatura', 'Seção', 'Motorista', 'Km', 'Horímetro', 'Litros', 'Valor (R$)', 'R$/L', 'Tanque cheio', 'Combustível', 'Posto', 'Alertas', 'Conferido'],
    lista.map(a => [fmtDataHora(a.abastecido_em), nomeViatura(a.viatura_id), nomeSecao(viaturaPorId(a.viatura_id)?.secao_id),
      nomeMotorista(a.motorista_id), a.km, a.horimetro ?? '', String(a.litros).replace('.', ','), String(a.valor).replace('.', ','),
      String(a.preco_litro).replace('.', ','), a.tanque_cheio ? 'sim' : 'não', a.combustivel, a.posto || '',
      (a.alertas || []).map(x => x.mensagem).join(' | '), a.conferido_em ? 'sim' : '']));
}

export async function abrirAbastecimento(id, aoMudar) {
  const a = ok(await sb.from('abastecimentos').select('*').eq('id', id).single());
  const v = viaturaPorId(a.viatura_id);
  const corpo = `
    <div class="linha entre"><h2>${esc(v?.prefixo || '')}</h2>${alertasHtml(a.alertas, a.conferido_em)}</div>
    <dl class="dl">
      <dt>Data/hora</dt><dd>${fmtDataHora(a.abastecido_em)}</dd>
      <dt>Motorista</dt><dd>${esc(nomeMotorista(a.motorista_id))}${a.lancado_por ? ' <span class="etiqueta">lançado no painel</span>' : ''}</dd>
      <dt>Km</dt><dd>${fmtKm(a.km)}</dd>
      ${a.horimetro !== null ? `<dt>Horímetro</dt><dd>${fmtNum(a.horimetro, 1)}</dd>` : ''}
      <dt>Litros</dt><dd>${fmtNum(a.litros, 2)} L · ${esc(a.combustivel)} · ${a.tanque_cheio ? 'tanque cheio' : 'parcial'}</dd>
      <dt>Valor</dt><dd>${fmtMoeda(a.valor)} <span class="suave">(${fmtMoeda(a.preco_litro)}/L)</span></dd>
      <dt>Posto</dt><dd>${esc(a.posto || '—')}</dd>
      <dt>Local</dt><dd>${rotuloLocalizacao(a.localizacao, a.lat, a.lng, a.precisao_m)}</dd>
      ${a.sem_foto_motivo ? `<dt>Sem foto</dt><dd>${esc(a.sem_foto_motivo)}</dd>` : ''}
      ${a.observacao ? `<dt>Observação</dt><dd>${esc(a.observacao)}</dd>` : ''}
    </dl>
    <div class="dois">${fotoHtml(a.foto_cupom, 'Cupom')}${fotoHtml(a.foto_painel, 'Painel')}</div>
    ${!a.foto_cupom && !a.foto_painel && !a.sem_foto_motivo && !a.lancado_por ? '<div class="mini suave">Fotos já apagadas pela retenção.</div>' : ''}
    <div class="titulo-cartao">Alertas</div>
    ${listaAlertasHtml(a.alertas)}
    ${blocoConferencia(a)}
    <div class="msg-modal"></div>`;
  const botoes = [];
  if (ehGerenciador()) {
    botoes.push({ texto: 'Excluir', classe: 'perigo', acao: async ({ fechar }) => {
      if (!(await confirmar('Excluir este abastecimento? A exclusão fica registrada na auditoria.', { titulo: 'Excluir abastecimento', sim: 'Excluir', perigo: true }))) return;
      ok(await sb.from('abastecimentos').delete().eq('id', id));
      toast('Abastecimento excluído.'); fechar(); aoMudar?.();
    } });
    botoes.push({ texto: 'Corrigir dados', acao: ({ fechar }) => { fechar(); editarAbastecimento(a, aoMudar); } });
    if (a.alertas?.length && !a.conferido_em) {
      botoes.push({ texto: 'Marcar como conferido', classe: 'primario', acao: async ({ dialogo, fechar }) => {
        const obs = dialogo.querySelector('[name=conferencia_obs]')?.value.trim() || null;
        ok(await sb.from('abastecimentos').update({ conferido_em: new Date().toISOString(), conferido_por: estado.usuario.id, conferencia_obs: obs }).eq('id', id));
        toast('Conferido.'); fechar(); aoMudar?.();
      } });
    }
  }
  const { dialogo } = abrirModal({ titulo: 'Abastecimento', corpo, botoes, largura: 820 });
  mostrarFotos(dialogo);
}

function editarAbastecimento(a, aoMudar) {
  const novo = !a;
  const campos = [
    ...(novo ? [{ nome: 'viatura_id', rotulo: 'Viatura', tipo: 'select', opcoes: opcoesViaturas(), obrigatorio: true }] : []),
    { nome: 'abastecido_em', rotulo: 'Data/hora', tipo: 'datetime', obrigatorio: true },
    { nome: 'motorista_id', rotulo: 'Motorista', tipo: 'select', opcoes: opcoesMotoristas(true) },
    { nome: 'km', rotulo: 'Km do odômetro', tipo: 'km', obrigatorio: true },
    { nome: 'horimetro', rotulo: 'Horímetro', tipo: 'numero' },
    { nome: 'litros', rotulo: 'Litros', tipo: 'numero', obrigatorio: true },
    { nome: 'valor', rotulo: 'Valor (R$)', tipo: 'numero', obrigatorio: true },
    { nome: 'combustivel', rotulo: 'Combustível', tipo: 'select', opcoes: COMBUSTIVEIS, obrigatorio: true, vazio: false },
    { nome: 'tanque_cheio', rotulo: 'Completou o tanque', tipo: 'checkbox' },
    { nome: 'posto', rotulo: 'Posto', tipo: 'texto', max: 120 },
    { nome: 'observacao', rotulo: 'Observação', tipo: 'textarea' }
  ];
  const valores = a ? { ...a } : { abastecido_em: new Date().toISOString(), tanque_cheio: true };
  abrirModal({
    titulo: novo ? 'Lançar abastecimento' : `Corrigir abastecimento · ${nomeViatura(a.viatura_id)}`,
    corpo: `<div class="aviso info pequeno">${novo ? 'Use para abastecimentos que o motorista não conseguiu registrar. Fica marcado como lançado no painel.' : 'A correção fica registrada na auditoria e os alertas são recalculados.'}</div>${formHtml(campos, valores)}`,
    botoes: [{ texto: 'Salvar', classe: 'primario', acao: async ({ dialogo, fechar }) => {
      const dados = lerCampos(dialogo.querySelector('form'), campos);
      if (!(dados.litros > 0) || !(dados.valor > 0)) throw new Error('Litros e valor precisam ser maiores que zero.');
      if (novo) ok(await sb.from('abastecimentos').insert(dados));
      else ok(await sb.from('abastecimentos').update(dados).eq('id', a.id));
      toast(novo ? 'Abastecimento lançado.' : 'Correção salva.'); fechar(); aoMudar?.();
    } }]
  });
}

// =====================================================================
// MULTAS: quem estava com a viatura
// =====================================================================
export async function multas(el) {
  el.innerHTML = `
    <div class="linha entre"><h1>Multas: quem conduzia</h1></div>
    <div class="cartao">
      <p class="pequeno suave">Informe a viatura e a data/hora da autuação. O sistema mostra o deslocamento daquele momento e os registros mais próximos.</p>
      <form id="f-multa" class="filtros" onsubmit="return false">
        <label class="campo">Viatura<select name="viatura" required><option value="">—</option>
          ${opcoesViaturas(true).map(o => `<option value="${esc(o.v)}">${esc(o.t)}</option>`).join('')}</select></label>
        <label class="campo">Data e hora da autuação<input type="datetime-local" name="momento" required max="${paraDatetimeLocal()}"></label>
        <button type="submit" class="primario">Consultar</button>
      </form>
      <div id="res-multa"></div>
    </div>`;
  const f = el.querySelector('#f-multa');
  f.querySelector('button').onclick = async () => {
    const res = el.querySelector('#res-multa');
    if (!f.viatura.value || !f.momento.value) { res.innerHTML = '<div class="aviso erro pequeno">Escolha a viatura e informe a data/hora.</div>'; return; }
    res.innerHTML = '<div class="carregando">Consultando…</div>';
    const r = await chamar(sb, 'quem_conduzia', { p_viatura: f.viatura.value, p_momento: deDatetimeLocal(f.momento.value) });
    const leitura = (x, rotulo) => x ? `<div class="aviso info pequeno"><strong>${rotulo}:</strong> ${fmtDataHora(x.momento)} · km ${fmtKm(x.km)} · ${esc(x.origem)} · ${esc(x.motorista || '—')}</div>` : '';
    const d = r.deslocamento;
    res.innerHTML = `
      ${d ? `<div class="aviso ok"><strong>Em deslocamento naquele momento.</strong><br>
          Saída: ${fmtDataHora(d.saida_em)} · km ${fmtKm(d.km_saida)} · ${esc(d.motorista_saida || '—')}${d.saida_informada_no_retorno ? ' (saída informada no retorno)' : ''}<br>
          Retorno: ${d.retorno_em ? `${fmtDataHora(d.retorno_em)} · km ${fmtKm(d.km_retorno)} · ${esc(d.motorista_retorno || '—')}` : 'não registrado'}
          <div><button type="button" class="link" id="b-ver-desl">Ver o registro completo</button></div></div>`
        : '<div class="aviso atencao">Nenhum deslocamento registrado cobrindo esse horário. Veja os registros mais próximos:</div>'}
      ${leitura(r.anterior, 'Registro anterior')}
      ${leitura(r.posterior, 'Registro posterior')}
      <p class="mini suave">Para a indicação do condutor, use os dados da CNH do militar.</p>`;
    const bv = res.querySelector('#b-ver-desl');
    if (bv) bv.onclick = () => abrirDeslocamento(d.id);
  };
}
