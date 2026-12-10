// Painel do mês: consumo, cota, projeção, alertas, previsão e armazenamento
import {
  ok, chamar, buscarTodos, esc, fmtKm, fmtNum, fmtMoeda, fmtPct, fmtBytes, fmtDiaHora, fmtData,
  mesAtual, limitesMes, nomeMes, hojeISO, toast, confirmar
} from '../comum.js';
import {
  sb, estado, param, ehGerenciador, viaturaPorId, nomeSecao, nomeMotorista, abrirModal, carregarBasicos
} from './base.js';
import * as calc from './calculos.js';
import { abrirDeslocamento, abrirAbastecimento } from './registros.js';

const filtro = { mes: null, secao: '' };
const LIMITE_FOTOS = 1024 * 1048576, LIMITE_BANCO = 500 * 1048576;

export async function render(el) {
  if (!filtro.mes) filtro.mes = mesAtual();
  const opcoesSecao = estado.secoes.map(s => `<option value="${esc(s.id)}" ${filtro.secao === s.id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('');
  const consultaRestrita = estado.perfil?.papel === 'consulta' && estado.perfil?.secao_id;
  el.innerHTML = `
    <div class="linha entre">
      <h1>${esc(nomeMes(filtro.mes))}</h1>
      <div class="filtros">
        <label class="campo">Mês<input type="month" id="f-mes" value="${filtro.mes}" max="${mesAtual()}"></label>
        ${consultaRestrita ? '' : `<label class="campo">Seção<select id="f-secao"><option value="">Todas</option>${opcoesSecao}</select></label>`}
      </div>
    </div>
    <div id="corpo-visao"><div class="carregando">Calculando…</div></div>`;
  el.querySelector('#f-mes').onchange = ev => { if (ev.target.value) { filtro.mes = ev.target.value; render(el); } };
  const fs = el.querySelector('#f-secao');
  if (fs) fs.onchange = ev => { filtro.secao = ev.target.value; render(el); };
  await montar(el.querySelector('#corpo-visao'), () => render(el));
}

async function montar(corpo, recarregar) {
  const ym = filtro.mes, atual = mesAtual();
  const { inicio, fim } = limitesMes(ym);
  const agora = new Date();
  const ehMesAtual = ym === atual;
  const ultimoCompleto = calc.somarMeses(atual, -1);
  const alvo = calc.somarMeses(atual, 1);
  const inicioHist = limitesMes(calc.somarMeses(ym < atual ? ym : atual, -13)).inicio;
  const fimHist = new Date(Math.max(fim.getTime(), limitesMes(atual).fim.getTime()));

  const [abast, desloc, abertas, cotas, kms, ultimos, uso] = await Promise.all([
    buscarTodos(() => sb.from('abastecimentos')
      .select('id,viatura_id,motorista_id,abastecido_em,km,litros,valor,tanque_cheio,combustivel,alertas,conferido_em')
      .gte('abastecido_em', inicioHist.toISOString()).lt('abastecido_em', fimHist.toISOString()).order('abastecido_em')),
    buscarTodos(() => sb.from('deslocamentos')
      .select('id,viatura_id,saida_em,retorno_em,km_saida,km_retorno,motorista_saida_id,alertas,conferido_em')
      .gte('saida_em', inicio.toISOString()).lt('saida_em', fim.toISOString()).order('saida_em')),
    sb.from('deslocamentos').select('id,viatura_id,saida_em,km_saida,motorista_saida_id').is('retorno_em', null).then(ok),
    sb.from('cotas').select('*').in('competencia', [`${ym}-01`, `${alvo}-01`]).then(ok),
    chamar(sb, 'km_periodo', { p_inicio: inicio.toISOString(), p_fim: fim.toISOString() }),
    sb.from('vw_ultimo_km').select('*').then(ok),
    chamar(sb, 'uso_armazenamento', {}).catch(() => null)
  ]);

  const visiveis = estado.viaturas.filter(v => v.situacao !== 'inativa' && (!filtro.secao || v.secao_id === filtro.secao));
  const idsVisiveis = new Set(visiveis.map(v => v.id));
  const kmPor = Object.fromEntries(kms.map(k => [k.viatura_id, k]));
  const ultimoPor = Object.fromEntries(ultimos.map(u => [u.viatura_id, u]));
  const cotaMes = id => cotas.find(c => c.viatura_id === id && c.competencia === `${ym}-01`);
  const cotaAlvo = id => cotas.find(c => c.viatura_id === id && c.competencia === `${alvo}-01`);
  const abPor = {};
  for (const a of abast) (abPor[a.viatura_id] ||= []).push(a);

  // ---------- linhas por viatura ----------
  const linhas = visiveis.map(v => {
    const todos = abPor[v.id] || [];
    const doMes = todos.filter(a => { const t = new Date(a.abastecido_em); return t >= inicio && t < fim; });
    const litros = doMes.reduce((s, a) => s + Number(a.litros), 0);
    const gasto = doMes.reduce((s, a) => s + Number(a.valor), 0);
    const k = kmPor[v.id];
    const kmMes = k && k.km_inicio !== null && k.km_fim !== null && Number(k.km_fim) >= Number(k.km_inicio)
      ? Number(k.km_fim) - Number(k.km_inicio) : null;
    const horas = v.possui_horimetro && k && k.horimetro_inicio !== null && k.horimetro_fim !== null
      ? Math.max(0, Number(k.horimetro_fim) - Number(k.horimetro_inicio)) : null;
    const cons = calc.consumoNoPeriodo(todos, inicio, fim);
    let kmPorLitro = cons?.kmPorLitro ?? null, aprox = false;
    if (kmPorLitro === null && kmMes > 0 && litros > 0) { kmPorLitro = kmMes / litros; aprox = true; }
    const cota = cotaMes(v.id);
    const proj = ehMesAtual && cota ? calc.projecaoEsgotamento({ cota: Number(cota.valor), gasto, agora, inicio, fim }) : null;
    return { v, id: v.id, grupo: v.modelo || v.tipo, kmMes, horas, litros, gasto, kmPorLitro, aprox, cota, proj, abastecimentos: doMes.length };
  });
  const comparacao = calc.compararGrupos(linhas.filter(l => !l.aprox));

  // ---------- totais ----------
  const soma = f => linhas.reduce((s, l) => s + (l[f] || 0), 0);
  const totalCota = linhas.reduce((s, l) => s + (l.cota ? Number(l.cota.valor) : 0), 0);
  const totalGasto = soma('gasto');

  // ---------- alertas ----------
  const alertas = [];
  const pend = [
    ...desloc.filter(d => idsVisiveis.has(d.viatura_id) && d.alertas?.length && !d.conferido_em)
      .map(d => ({ tipo: 'desl', id: d.id, viatura: d.viatura_id, momento: d.saida_em, alertas: d.alertas })),
    ...abast.filter(a => idsVisiveis.has(a.viatura_id) && a.alertas?.length && !a.conferido_em &&
      new Date(a.abastecido_em) >= inicio && new Date(a.abastecido_em) < fim)
      .map(a => ({ tipo: 'abast', id: a.id, viatura: a.viatura_id, momento: a.abastecido_em, alertas: a.alertas }))
  ].sort((a, b) => new Date(b.momento) - new Date(a.momento));
  for (const p of pend) {
    alertas.push({
      nivel: 'erro',
      texto: `<strong>${esc(viaturaPorId(p.viatura)?.prefixo)}</strong> · ${p.tipo === 'desl' ? 'saída' : 'abastecimento'} de ${fmtDiaHora(p.momento)} — ${esc(p.alertas[0].mensagem)}${p.alertas.length > 1 ? ` (+${p.alertas.length - 1})` : ''}`,
      abrir: p
    });
  }
  const horasAberta = param('horas_saida_aberta', 24);
  for (const d of abertas) {
    if (!idsVisiveis.has(d.viatura_id)) continue;
    const horas = (agora - new Date(d.saida_em)) / 3600000;
    if (horas > horasAberta) {
      alertas.push({
        nivel: 'atencao',
        texto: `<strong>${esc(viaturaPorId(d.viatura_id)?.prefixo)}</strong>: saída sem retorno desde ${fmtDiaHora(d.saida_em)} (${esc(nomeMotorista(d.motorista_saida_id))}).`,
        abrir: { tipo: 'desl', id: d.id }
      });
    }
  }
  const diasAviso = param('dias_aviso_vencimento', 60);
  for (const m of estado.motoristas.filter(m => m.ativo)) {
    const s = calc.situacaoMotorista(m, hojeISO(), diasAviso);
    if (s.motivos.length) alertas.push({ nivel: 'erro', texto: `<strong>${esc(m.posto_graduacao)} ${esc(m.nome_guerra)}</strong>: ${esc(s.motivos.join('; '))}.`, rota: '#motoristas' });
    else if (s.avisos.length) alertas.push({ nivel: 'atencao', texto: `<strong>${esc(m.posto_graduacao)} ${esc(m.nome_guerra)}</strong>: ${esc(s.avisos.join('; '))}.`, rota: '#motoristas' });
  }
  if (ehMesAtual) {
    const semCota = linhas.filter(l => !l.cota && l.v.situacao === 'ativa').map(l => l.v.prefixo);
    if (semCota.length) alertas.push({ nivel: 'atencao', texto: `Cota de ${esc(nomeMes(ym).toLowerCase())} não cadastrada: ${esc(semCota.join(', '))}.`, rota: '#cotas' });
    for (const l of linhas) {
      if (l.proj?.esgotada) alertas.push({ nivel: 'erro', texto: `<strong>${esc(l.v.prefixo)}</strong>: cota do mês esgotada (${fmtMoeda(l.gasto)} de ${fmtMoeda(l.cota.valor)}).` });
      else if (l.proj?.antesDoFim) alertas.push({ nivel: 'erro', texto: `<strong>${esc(l.v.prefixo)}</strong>: no ritmo atual, a cota acaba por volta de ${fmtData(l.proj.data)}.` });
    }
  }
  const avisoRevisao = param('km_aviso_revisao', 500);
  for (const v of visiveis) {
    if (!v.revisao_intervalo_km || v.revisao_ultima_km === null || v.revisao_ultima_km === undefined) continue;
    const atualKm = ultimoPor[v.id] ? Number(ultimoPor[v.id].km) : (v.km_inicial !== null ? Number(v.km_inicial) : null);
    if (atualKm === null) continue;
    const proxima = Number(v.revisao_ultima_km) + Number(v.revisao_intervalo_km);
    const falta = proxima - atualKm;
    if (falta <= 0) alertas.push({ nivel: 'erro', texto: `<strong>${esc(v.prefixo)}</strong>: revisão vencida (prevista aos ${fmtKm(proxima)} km; está com ${fmtKm(atualKm)} km).`, rota: '#viaturas' });
    else if (falta <= avisoRevisao) alertas.push({ nivel: 'atencao', texto: `<strong>${esc(v.prefixo)}</strong>: revisão em ${fmtKm(falta)} km (aos ${fmtKm(proxima)} km).`, rota: '#viaturas' });
  }
  if (uso && (uso.fotos_bytes > 0.7 * LIMITE_FOTOS || uso.banco_bytes > 0.7 * LIMITE_BANCO)) {
    alertas.push({ nivel: 'atencao', texto: 'Armazenamento acima de 70% do limite gratuito. Veja Configurações › Armazenamento.' });
  }

  // ---------- previsão do próximo mês ----------
  const desde60 = new Date(agora.getTime() - 60 * 86400000);
  const limAtual = limitesMes(atual);
  const fracaoMesAtual = (agora - limAtual.inicio) / (limAtual.fim - limAtual.inicio);
  const prevLinhas = visiveis.filter(v => v.situacao !== 'inativa').map(v => {
    const todos = abPor[v.id] || [];
    const porMes = new Map();
    for (const a of todos) {
      const m = calc.mesDe(a.abastecido_em);
      const atualM = porMes.get(m) || { litros: 0, valor: 0 };
      atualM.litros += Number(a.litros); atualM.valor += Number(a.valor);
      porMes.set(m, atualM);
    }
    let preco = calc.precoMedio(todos, desde60);
    if (!preco && todos.length) { const u = todos[todos.length - 1]; preco = Number(u.valor) / Number(u.litros); }
    if (!preco) {
      const mesmos = abast.filter(a => viaturaPorId(a.viatura_id)?.combustivel === v.combustivel);
      preco = calc.precoMedio(mesmos, desde60);
    }
    const p = calc.previsaoViatura({
      porMes, alvo, ultimoCompleto, nMeses: param('meses_media_previsao', 6), margemPct: param('margem_cota_pct', 10), preco,
      litrosMesAtual: porMes.get(atual)?.litros || 0, fracaoMesAtual
    });
    return { v, ...p, cotaCadastrada: cotaAlvo(v.id) };
  });
  const totalPrev = prevLinhas.reduce((s, p) => s + p.valor, 0);

  // ---------- tela ----------
  const baixadas = visiveis.filter(v => v.situacao === 'baixada');
  corpo.innerHTML = `
    <div class="grade">
      <div class="cartao kpi"><div class="rotulo">Km rodados no mês</div><div class="valor">${fmtKm(soma('kmMes'))}</div>
        <div class="mini suave">${linhas.length} viatura(s)</div></div>
      <div class="cartao kpi"><div class="rotulo">Litros abastecidos</div><div class="valor">${fmtNum(soma('litros'), 0)} L</div>
        <div class="mini suave">${linhas.reduce((s, l) => s + l.abastecimentos, 0)} abastecimento(s)</div></div>
      <div class="cartao kpi"><div class="rotulo">Gasto no mês</div><div class="valor">${fmtMoeda(totalGasto)}</div>
        <div class="mini suave">${totalCota ? `${fmtPct(totalGasto / totalCota)} da cota total (${fmtMoeda(totalCota)})` : 'Cotas não cadastradas'}</div></div>
      <div class="cartao kpi"><div class="rotulo">Alertas</div>
        <div class="valor" style="color:${alertas.some(a => a.nivel === 'erro') ? 'var(--vermelho)' : 'inherit'}">${alertas.length}</div>
        <div class="mini suave">${pend.length} registro(s) a conferir</div></div>
    </div>

    <div class="lado-a-lado">
      <div class="principal coluna">
        <div class="tabela-caixa">
          <div class="linha entre" style="padding:12px 14px 4px"><h2>Consumo e cota por viatura</h2>
            <span class="mini suave">Consumo pelo método do tanque cheio · "~" = estimado</span></div>
          <table>
            <thead><tr><th>Viatura</th><th>Seção</th><th class="num">Km</th><th class="num">Litros</th>
              <th class="num">Consumo</th><th class="num">Gasto</th><th class="num">Cota</th><th class="num">Usado</th>
              <th>${ehMesAtual ? 'Projeção' : ''}</th></tr></thead>
            <tbody>
              ${linhas.length ? linhas.map(l => {
                const cmp = comparacao[l.id];
                const ruim = cmp && cmp.desvio <= -0.15;
                const usado = l.cota && Number(l.cota.valor) > 0 ? l.gasto / Number(l.cota.valor) : null;
                return `<tr>
                  <td><strong>${esc(l.v.prefixo)}</strong>${l.v.situacao === 'baixada' ? ' <span class="etiqueta atencao">baixada</span>' : ''}
                    <div class="mini suave">${esc(l.v.modelo || l.v.tipo)}</div></td>
                  <td class="pequeno">${esc(nomeSecao(l.v.secao_id))}</td>
                  <td class="num">${fmtKm(l.kmMes)}</td>
                  <td class="num">${l.litros ? fmtNum(l.litros, 1) : '—'}</td>
                  <td class="num" ${ruim ? `title="${Math.round(-cmp.desvio * 100)}% abaixo das outras ${esc(l.grupo)} (${fmtNum(cmp.mediaOutras, 1)} km/L)"` : ''}
                    style="${ruim ? 'color:var(--vermelho);font-weight:700' : ''}">
                    ${l.kmPorLitro ? `${l.aprox ? '~' : ''}${fmtNum(l.kmPorLitro, 1)} km/L${ruim ? ' ▼' : ''}` : '—'}
                    ${l.horas ? `<div class="mini suave">${fmtNum(l.horas, 1)} h de horímetro</div>` : ''}</td>
                  <td class="num">${l.gasto ? fmtMoeda(l.gasto) : '—'}</td>
                  <td class="num">${l.cota ? fmtMoeda(l.cota.valor) : '—'}</td>
                  <td class="num" style="${usado !== null && usado >= 0.9 ? 'color:var(--vermelho);font-weight:700' : ''}">${usado !== null ? fmtPct(usado) : '—'}</td>
                  <td class="pequeno">${l.proj?.esgotada ? '<span class="etiqueta erro">esgotada</span>'
                    : l.proj?.antesDoFim ? `<span class="etiqueta erro">acaba ~${fmtData(l.proj.data).slice(0, 5)}</span>`
                    : l.proj ? '<span class="etiqueta ok">dá no mês</span>' : ''}</td>
                </tr>`;
              }).join('') : `<tr><td colspan="9" class="vazio">Nenhuma viatura cadastrada${filtro.secao ? ' nesta seção' : ''}.</td></tr>`}
            </tbody>
          </table>
        </div>

        <div class="cartao">
          <div class="linha entre">
            <h2>Previsão de cota · ${esc(nomeMes(alvo))}</h2>
            <div class="linha">
              <button type="button" class="pequeno" id="b-memoria">Memória de cálculo (SEI)</button>
              ${ehGerenciador() ? '<button type="button" class="pequeno primario" id="b-aplicar">Lançar como cota</button>' : ''}
            </div>
          </div>
          <p class="mini suave">Por viatura: maior valor entre a média mensal de litros dos últimos
            ${param('meses_media_previsao', 6)} meses completos com consumo e o consumo de ${esc(nomeMes(calc.somarMeses(alvo, -12)).toLowerCase())};
            vezes o preço médio por litro dos últimos 60 dias; mais ${param('margem_cota_pct', 10)}% de margem.
            Sem histórico ainda, usa o ritmo de consumo do mês atual.</p>
          <div style="overflow-x:auto">
            <table>
              <thead><tr><th>Viatura</th><th class="num">Média (L)</th><th class="num">Ano anterior (L)</th>
                <th class="num">Base (L)</th><th class="num">R$/L</th><th class="num">Previsão</th><th class="num">Cota lançada</th></tr></thead>
              <tbody>
                ${prevLinhas.map(p => `<tr>
                  <td><strong>${esc(p.v.prefixo)}</strong></td>
                  <td class="num">${p.media ? fmtNum(p.media, 1) : '—'}${p.mesesComConsumo ? `<div class="mini suave">${p.mesesComConsumo} mês(es)</div>` : ''}</td>
                  <td class="num">${p.litrosAA ? fmtNum(p.litrosAA, 1) : '—'}</td>
                  <td class="num">${p.base ? fmtNum(p.base, 1) : '—'}${p.projecaoMesAtual ? '<div class="mini suave">pelo ritmo do mês</div>' : ''}</td>
                  <td class="num">${p.base && p.preco ? fmtNum(p.preco, 3) : '—'}</td>
                  <td class="num"><strong>${p.valor ? fmtMoeda(p.valor) : '—'}</strong></td>
                  <td class="num">${p.cotaCadastrada ? fmtMoeda(p.cotaCadastrada.valor) : '—'}</td>
                </tr>`).join('')}
                <tr><td><strong>Total</strong></td><td colspan="4"></td><td class="num"><strong>${fmtMoeda(totalPrev)}</strong></td><td></td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="lateral coluna">
        <div class="cartao">
          <h2>Alertas</h2>
          <div class="lista-alertas">
            ${alertas.length ? alertas.map((a, i) => `
              <div class="aviso ${a.nivel === 'erro' ? 'erro' : 'atencao'} pequeno">
                <span>${a.texto}</span>
                ${a.abrir ? `<button type="button" class="pequeno" data-alerta="${i}">Ver</button>` : a.rota ? `<a class="botao pequeno" href="${a.rota}">Ver</a>` : ''}
              </div>`).join('') : '<div class="aviso ok pequeno">Nenhum alerta.</div>'}
          </div>
        </div>
        <div class="cartao">
          <h2>Disponibilidade</h2>
          <div class="pequeno">${visiveis.length - baixadas.length} ativa(s) · ${baixadas.length} baixada(s)</div>
          ${baixadas.map(v => `<div class="aviso atencao pequeno"><strong>${esc(v.prefixo)}</strong>${v.motivo_situacao ? ': ' + esc(v.motivo_situacao) : ''}</div>`).join('')}
        </div>
        ${uso ? `
        <div class="cartao">
          <h2>Armazenamento (plano gratuito)</h2>
          <div class="pequeno">Fotos: ${fmtBytes(uso.fotos_bytes)} de 1 GB · ${uso.fotos_qtd} foto(s)</div>
          <div class="barra ${uso.fotos_bytes > 0.7 * LIMITE_FOTOS ? 'alerta' : ''}"><div style="width:${Math.min(100, uso.fotos_bytes / LIMITE_FOTOS * 100)}%"></div></div>
          <div class="pequeno">Banco: ${fmtBytes(uso.banco_bytes)} de 500 MB</div>
          <div class="barra ${uso.banco_bytes > 0.7 * LIMITE_BANCO ? 'alerta' : ''}"><div style="width:${Math.min(100, uso.banco_bytes / LIMITE_BANCO * 100)}%"></div></div>
          <div class="mini suave">Fotos com mais de ${param('meses_retencao_fotos', 12)} meses são apagadas automaticamente; os dados ficam.</div>
        </div>` : ''}
      </div>
    </div>`;

  corpo.querySelectorAll('[data-alerta]').forEach(b => {
    b.onclick = () => {
      const a = alertas[Number(b.dataset.alerta)].abrir;
      (a.tipo === 'desl' ? abrirDeslocamento : abrirAbastecimento)(a.id, recarregar);
    };
  });
  corpo.querySelector('#b-memoria').onclick = () => mostrarMemoria(prevLinhas, alvo, totalPrev);
  const ba = corpo.querySelector('#b-aplicar');
  if (ba) ba.onclick = async () => {
    const comValor = prevLinhas.filter(p => p.valor > 0);
    if (!comValor.length) return toast('Ainda não há histórico para prever.', 'erro');
    const jaTem = comValor.filter(p => p.cotaCadastrada).length;
    const segue = await confirmar(
      `Lançar a previsão como cota de ${nomeMes(alvo).toLowerCase()} para ${comValor.length} viatura(s), total de ${fmtMoeda(totalPrev)}?` +
      (jaTem ? `\n${jaTem} viatura(s) já têm cota lançada e terão o valor substituído.` : ''),
      { titulo: 'Lançar cotas', sim: 'Lançar' });
    if (!segue) return;
    ok(await sb.from('cotas').upsert(comValor.map(p => ({
      viatura_id: p.v.id, competencia: `${alvo}-01`, valor: Math.round(p.valor * 100) / 100,
      observacao: `Previsão automática (${p.criterio})`, atualizado_em: new Date().toISOString()
    })), { onConflict: 'viatura_id,competencia' }));
    toast('Cotas lançadas.');
    recarregar();
  };
}

function mostrarMemoria(prevLinhas, alvo, total) {
  const n = param('meses_media_previsao', 6), margem = param('margem_cota_pct', 10);
  const mesAA = nomeMes(calc.somarMeses(alvo, -12));
  const linhas = prevLinhas.filter(p => p.valor > 0);
  const texto = [
    `MEMÓRIA DE CÁLCULO — PREVISÃO DE COTA DE COMBUSTÍVEL — ${nomeMes(alvo).toUpperCase()}`,
    `Unidade: ${window.CONFIG_VIATURAS?.UNIDADE || ''}`,
    '',
    `Critério: para cada viatura, adotou-se o maior valor entre (a) a média mensal de litros dos últimos ${n} meses completos com consumo e (b) o consumo de ${mesAA.toLowerCase()}; multiplicou-se pelo preço médio por litro dos últimos 60 dias e acrescentou-se margem de ${margem}%. Viaturas ainda sem histórico tiveram o consumo do mês atual projetado para o mês inteiro.`,
    '',
    'Viatura | Média mensal (L) | ' + mesAA + ' (L) | Base (L) | Critério | Preço médio (R$/L) | Valor previsto (R$)',
    ...linhas.map(p => [
      p.v.prefixo, fmtNum(p.media, 1), fmtNum(p.litrosAA, 1), fmtNum(p.base, 1), p.criterio, fmtNum(p.preco, 3),
      fmtNum(p.valor, 2)
    ].join(' | ')),
    '',
    `TOTAL PREVISTO: ${fmtMoeda(total)}`,
    '',
    `Fonte: registros de abastecimento do Sistema de Controle de Viaturas (${window.CONFIG_VIATURAS?.UNIDADE || ''}), gerado em ${fmtDiaHora(new Date())}.`
  ].join('\n');
  const { dialogo } = abrirModal({
    titulo: 'Memória de cálculo',
    largura: 860,
    corpo: `<p class="pequeno suave">Texto de apoio para colar no documento do SEI. Confira os valores antes de usar.</p>
      <textarea id="txt-memoria" readonly style="min-height:320px;font-family:ui-monospace,monospace;font-size:13px">${esc(texto)}</textarea>`,
    botoes: [{
      texto: 'Copiar texto', classe: 'primario',
      acao: async () => {
        try { await navigator.clipboard.writeText(texto); toast('Texto copiado.'); }
        catch { dialogo.querySelector('#txt-memoria').select(); document.execCommand('copy'); toast('Texto copiado.'); }
      }
    }]
  });
}

export { carregarBasicos };
