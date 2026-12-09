// Cadastros: viaturas, motoristas, cotas e configurações
import {
  ok, chamar, buscarTodos, esc, fmtKm, fmtNum, fmtMoeda, fmtData, fmtDiaHora, fmtBytes,
  mesAtual, limitesMes, nomeMes, hojeISO, toast, confirmar, lerNumero, CONFIG
} from '../comum.js';
import {
  sb, estado, ehGerenciador, param, carregarBasicos, nomeSecao, abrirModal, formHtml, lerCampos,
  opcoesSecoes, linhaVazia
} from './base.js';
import * as calc from './calculos.js';

const SITUACOES = [{ v: 'ativa', t: 'Ativa' }, { v: 'baixada', t: 'Baixada (fora de serviço)' }, { v: 'inativa', t: 'Fora da frota' }];
const CATEGORIAS = ['A', 'B', 'C', 'D', 'E'].map(c => ({ v: c, t: c }));
const CATEGORIAS_CNH = ['A', 'B', 'C', 'D', 'E', 'AB', 'AC', 'AD', 'AE'].map(c => ({ v: c, t: c }));
const COMBUSTIVEIS_VTR = ['Diesel S10', 'Diesel S500', 'Gasolina', 'Etanol', 'Flex'].map(c => ({ v: c, t: c }));
const POSTOS = ['Sd', 'Cb', '3º Sgt', '2º Sgt', '1º Sgt', 'ST', 'Asp Of', '2º Ten', '1º Ten', 'Cap', 'Maj', 'TC', 'Cel'];

// =====================================================================
// VIATURAS
// =====================================================================
export async function viaturas(el) {
  const mostrarInativas = el.dataset.inativas === '1';
  const lista = estado.viaturas.filter(v => mostrarInativas || v.situacao !== 'inativa');
  el.innerHTML = `
    <div class="linha entre"><h1>Viaturas</h1>
      <div class="linha">
        <a class="botao" href="qrcodes.html" target="_blank" rel="noopener">Imprimir QR Codes</a>
        ${ehGerenciador() ? '<button type="button" class="primario" id="b-nova">Nova viatura</button>' : ''}
      </div>
    </div>
    <label class="checkbox"><input type="checkbox" id="c-inativas" ${mostrarInativas ? 'checked' : ''}> Mostrar viaturas fora da frota</label>
    <div class="tabela-caixa">
      <table>
        <thead><tr><th>Prefixo</th><th>Tipo / modelo</th><th>Placa</th><th>Seção</th><th>CNH mín.</th>
          <th>Combustível</th><th class="num">Tanque</th><th>Cartão</th><th>Situação</th><th></th></tr></thead>
        <tbody>${lista.length ? lista.map(v => `
          <tr>
            <td><strong>${esc(v.prefixo)}</strong></td>
            <td>${esc(v.tipo)}${v.modelo ? `<div class="mini suave">${esc(v.modelo)}</div>` : ''}</td>
            <td>${esc(v.placa || '—')}</td>
            <td class="pequeno">${esc(nomeSecao(v.secao_id))}</td>
            <td>${esc(v.categoria_cnh_minima)}${v.veiculo_emergencia ? '<div class="mini suave">emergência</div>' : ''}</td>
            <td class="pequeno">${esc(v.combustivel)}</td>
            <td class="num">${v.capacidade_tanque_l ? fmtNum(v.capacidade_tanque_l, 0) + ' L' : '—'}</td>
            <td>${v.cartao_final ? '•••• ' + esc(v.cartao_final) : '—'}</td>
            <td>${v.situacao === 'ativa' ? '<span class="etiqueta ok">ativa</span>'
              : v.situacao === 'baixada' ? `<span class="etiqueta atencao" title="${esc(v.motivo_situacao || '')}">baixada</span>`
              : '<span class="etiqueta">fora da frota</span>'}</td>
            <td class="acoes">${ehGerenciador() ? `<button type="button" class="pequeno" data-editar="${esc(v.id)}">Editar</button>` : ''}</td>
          </tr>`).join('') : linhaVazia(10, 'Nenhuma viatura cadastrada.')}
        </tbody>
      </table>
    </div>`;
  el.querySelector('#c-inativas').onchange = ev => { el.dataset.inativas = ev.target.checked ? '1' : ''; viaturas(el); };
  const nova = el.querySelector('#b-nova');
  if (nova) nova.onclick = () => editarViatura(null, () => viaturas(el));
  el.querySelectorAll('[data-editar]').forEach(b => {
    b.onclick = () => editarViatura(estado.viaturas.find(v => v.id === b.dataset.editar), () => viaturas(el));
  });
}

function editarViatura(v, aoMudar) {
  const campos = [
    { nome: 'prefixo', rotulo: 'Prefixo', obrigatorio: true, dica: 'Ex.: ABTS 01', max: 30 },
    { nome: 'tipo', rotulo: 'Tipo', obrigatorio: true, dica: 'Ex.: ABTS, AR, ADM', max: 20 },
    { nome: 'modelo', rotulo: 'Marca/modelo', dica: 'Agrupa a comparação de consumo', max: 60 },
    { nome: 'placa', rotulo: 'Placa', max: 10 },
    { nome: 'secao_id', rotulo: 'Seção', tipo: 'select', opcoes: opcoesSecoes() },
    { nome: 'categoria_cnh_minima', rotulo: 'Categoria mínima de CNH', tipo: 'select', opcoes: CATEGORIAS, obrigatorio: true },
    { nome: 'combustivel', rotulo: 'Combustível', tipo: 'select', opcoes: COMBUSTIVEIS_VTR, obrigatorio: true },
    { nome: 'capacidade_tanque_l', rotulo: 'Capacidade do tanque (L)', tipo: 'numero' },
    { nome: 'cartao_final', rotulo: 'Cartão de abastecimento', dica: 'Só os 4 últimos dígitos', max: 4 },
    { nome: 'km_inicial', rotulo: 'Km no cadastro', tipo: 'km', dica: 'Odômetro de hoje (base das conferências)' },
    { nome: 'revisao_intervalo_km', rotulo: 'Revisão a cada (km)', tipo: 'km' },
    { nome: 'revisao_ultima_km', rotulo: 'Última revisão (km)', tipo: 'km' },
    { nome: 'situacao', rotulo: 'Situação', tipo: 'select', opcoes: SITUACOES, obrigatorio: true, vazio: false },
    { nome: 'motivo_situacao', rotulo: 'Motivo (se baixada)', max: 200 },
    { nome: 'operacional', rotulo: 'Viatura operacional (atende ocorrência)', tipo: 'checkbox', cheio: true },
    { nome: 'veiculo_emergencia', rotulo: 'Veículo de emergência (exige curso de condutor de veículo de emergência)', tipo: 'checkbox', cheio: true },
    { nome: 'possui_horimetro', rotulo: 'Tem horímetro (pede horímetro nos registros)', tipo: 'checkbox', cheio: true },
    { nome: 'observacoes', rotulo: 'Observações', tipo: 'textarea' }
  ];
  const valores = v || { situacao: 'ativa', operacional: true, veiculo_emergencia: true, possui_horimetro: false };
  const botoes = [];
  if (v) botoes.push({ texto: 'Excluir', classe: 'perigo', acao: async ({ fechar }) => {
    if (!(await confirmar(`Excluir a viatura ${v.prefixo}? Só é possível se ela não tiver nenhum registro. Para viaturas que saíram da unidade, use a situação "Fora da frota".`, { titulo: 'Excluir viatura', sim: 'Excluir', perigo: true }))) return;
    ok(await sb.from('viaturas').delete().eq('id', v.id));
    await carregarBasicos(); toast('Viatura excluída.'); fechar(); aoMudar();
  } });
  botoes.push({ texto: 'Salvar', classe: 'primario', acao: async ({ dialogo, fechar }) => {
    const dados = lerCampos(dialogo.querySelector('form'), campos);
    if (dados.cartao_final && !/^\d{4}$/.test(dados.cartao_final)) throw new Error('Cartão: informe só os 4 últimos dígitos.');
    if (v) ok(await sb.from('viaturas').update(dados).eq('id', v.id));
    else ok(await sb.from('viaturas').insert(dados));
    await carregarBasicos(); toast('Viatura salva.'); fechar(); aoMudar();
  } });
  abrirModal({ titulo: v ? `Viatura ${v.prefixo}` : 'Nova viatura', corpo: formHtml(campos, valores), botoes, largura: 820 });
}

// =====================================================================
// MOTORISTAS
// =====================================================================
export async function motoristas(el) {
  const mostrarExcluidos = el.dataset.excluidos === '1';
  const busca = (el.dataset.busca || '').toLowerCase();
  let acessos = {};
  if (ehGerenciador()) {
    try { acessos = Object.fromEntries((await chamar(sb, 'ger_acessos', {})).map(a => [a.motorista_id, a])); } catch { /* segue */ }
  }
  const diasAviso = param('dias_aviso_vencimento', 60);
  const lista = estado.motoristas
    .filter(m => mostrarExcluidos || m.ativo)
    .filter(m => !busca || `${m.posto_graduacao} ${m.nome_guerra} ${m.nome_completo || ''} ${m.matricula}`.toLowerCase().includes(busca));
  el.innerHTML = `
    <div class="linha entre"><h1>Quadro de motoristas</h1>
      ${ehGerenciador() ? '<button type="button" class="primario" id="b-novo">Novo motorista</button>' : ''}</div>
    <div class="filtros">
      <label class="campo">Buscar<input type="search" id="i-busca" value="${esc(el.dataset.busca || '')}" placeholder="Nome ou matrícula"></label>
      <label class="checkbox"><input type="checkbox" id="c-excl" ${mostrarExcluidos ? 'checked' : ''}> Mostrar excluídos do quadro</label>
    </div>
    <div class="tabela-caixa">
      <table>
        <thead><tr><th>Militar</th><th>Matrícula</th><th>CNH</th><th>Validade CNH</th><th>Curso emergência</th>
          <th>Processo SEI</th><th>Situação</th>${ehGerenciador() ? '<th>Acesso ao app</th>' : ''}<th></th></tr></thead>
        <tbody>${lista.length ? lista.map(m => {
          const s = calc.situacaoMotorista(m, hojeISO(), diasAviso);
          const ac = acessos[m.id];
          return `<tr>
            <td><strong>${esc(m.posto_graduacao)} ${esc(m.nome_guerra)}</strong>${m.nome_completo ? `<div class="mini suave">${esc(m.nome_completo)}</div>` : ''}</td>
            <td>${esc(m.matricula)}</td>
            <td>${esc(m.cnh_categoria)}</td>
            <td>${fmtData(m.cnh_validade)}</td>
            <td>${m.curso_emergencia_validade ? fmtData(m.curso_emergencia_validade) : '—'}</td>
            <td class="pequeno">${esc(m.processo_sei_inclusao || '—')}${m.publicacao_inclusao ? `<div class="mini suave">${esc(m.publicacao_inclusao)}</div>` : ''}</td>
            <td>${!m.ativo ? `<span class="etiqueta">excluído ${m.data_exclusao ? fmtData(m.data_exclusao) : ''}</span>`
              : s.motivos.length ? `<span class="etiqueta erro" title="${esc(s.motivos.join('; '))}">${esc(s.motivos[0])}${s.motivos.length > 1 ? ' +' : ''}</span>`
              : s.avisos.length ? `<span class="etiqueta atencao">${esc(s.avisos[0])}</span>`
              : '<span class="etiqueta ok">apto</span>'}</td>
            ${ehGerenciador() ? `<td class="pequeno">${!ac || !ac.tem_senha ? '<span class="etiqueta atencao">sem senha</span>'
              : ac.bloqueado_ate && new Date(ac.bloqueado_ate) > new Date() ? '<span class="etiqueta erro">bloqueado</span>'
              : ac.trocar_senha ? '<span class="etiqueta">senha provisória</span>'
              : '<span class="etiqueta ok">ok</span>'}${ac?.ultimo_acesso ? `<div class="mini suave">último uso ${fmtDiaHora(ac.ultimo_acesso)}</div>` : ''}</td>` : ''}
            <td class="acoes">${ehGerenciador() ? `
              <button type="button" class="pequeno" data-senha="${esc(m.id)}">Senha</button>
              <button type="button" class="pequeno" data-editar="${esc(m.id)}">Editar</button>` : ''}</td>
          </tr>`;
        }).join('') : linhaVazia(9, 'Nenhum motorista encontrado.')}
        </tbody>
      </table>
    </div>
    <p class="mini suave">Apto = processo de inclusão no quadro, CNH e curso de condutor de veículo de emergência em dia.
      A categoria é conferida contra cada viatura no momento do registro. Nada disso bloqueia a viatura; só gera alerta.</p>`;
  const recarregar = () => motoristas(el);
  el.querySelector('#c-excl').onchange = ev => { el.dataset.excluidos = ev.target.checked ? '1' : ''; recarregar(); };
  const ib = el.querySelector('#i-busca');
  ib.oninput = () => {
    clearTimeout(ib._t);
    ib._t = setTimeout(() => { el.dataset.busca = ib.value; recarregar().then(() => { const n = el.querySelector('#i-busca'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }, 300);
  };
  const novo = el.querySelector('#b-novo');
  if (novo) novo.onclick = () => editarMotorista(null, recarregar);
  el.querySelectorAll('[data-editar]').forEach(b => {
    b.onclick = () => editarMotorista(estado.motoristas.find(m => m.id === b.dataset.editar), recarregar);
  });
  el.querySelectorAll('[data-senha]').forEach(b => {
    b.onclick = () => definirSenha(estado.motoristas.find(m => m.id === b.dataset.senha), recarregar);
  });
}

function editarMotorista(m, aoMudar) {
  const campos = [
    { nome: 'posto_graduacao', rotulo: 'Posto/graduação', tipo: 'select', obrigatorio: true,
      opcoes: [...new Set([...POSTOS, m?.posto_graduacao].filter(Boolean))].map(p => ({ v: p, t: p })) },
    { nome: 'nome_guerra', rotulo: 'Nome de guerra', obrigatorio: true, max: 40 },
    { nome: 'nome_completo', rotulo: 'Nome completo', max: 120 },
    { nome: 'matricula', rotulo: 'Matrícula', obrigatorio: true, max: 20 },
    { nome: 'secao_id', rotulo: 'Lotação (seção)', tipo: 'select', opcoes: opcoesSecoes() },
    { nome: 'cnh_categoria', rotulo: 'Categoria da CNH', tipo: 'select', opcoes: CATEGORIAS_CNH, obrigatorio: true },
    { nome: 'cnh_validade', rotulo: 'Validade da CNH', tipo: 'data', obrigatorio: true },
    { nome: 'curso_emergencia_validade', rotulo: 'Curso de condutor de veículo de emergência — validade', tipo: 'data', dica: 'Deixe vazio se não tem o curso' },
    { nome: 'processo_sei_inclusao', rotulo: 'Processo SEI de inclusão no quadro', max: 40 },
    { nome: 'publicacao_inclusao', rotulo: 'Publicação (BI/BG)', max: 80 },
    { nome: 'data_inclusao', rotulo: 'Data da inclusão', tipo: 'data' },
    { nome: 'observacoes', rotulo: 'Observações', tipo: 'textarea' }
  ];
  const botoes = [];
  if (m && m.ativo) botoes.push({ texto: 'Excluir do quadro', classe: 'perigo', acao: ({ fechar }) => { fechar(); excluirDoQuadro(m, aoMudar); } });
  if (m && !m.ativo) botoes.push({ texto: 'Reincluir no quadro', acao: async ({ fechar }) => {
    if (!(await confirmar(`Reincluir ${m.posto_graduacao} ${m.nome_guerra} no quadro? Atualize o processo de inclusão em seguida.`, { titulo: 'Reincluir', sim: 'Reincluir' }))) return;
    ok(await sb.from('motoristas').update({ ativo: true, data_exclusao: null, processo_sei_exclusao: null }).eq('id', m.id));
    await carregarBasicos(); toast('Motorista reincluído.'); fechar(); aoMudar();
  } });
  botoes.push({ texto: 'Salvar', classe: 'primario', acao: async ({ dialogo, fechar }) => {
    const dados = lerCampos(dialogo.querySelector('form'), campos);
    if (m) ok(await sb.from('motoristas').update(dados).eq('id', m.id));
    else ok(await sb.from('motoristas').insert(dados));
    await carregarBasicos();
    toast(m ? 'Motorista salvo.' : 'Motorista cadastrado. Agora defina a senha provisória dele.');
    fechar(); aoMudar();
  } });
  abrirModal({
    titulo: m ? `${m.posto_graduacao} ${m.nome_guerra}` : 'Novo motorista',
    corpo: `${m && !m.ativo ? `<div class="aviso atencao pequeno">Excluído do quadro em ${fmtData(m.data_exclusao)}${m.processo_sei_exclusao ? ' · processo ' + esc(m.processo_sei_exclusao) : ''}.</div>` : ''}${formHtml(campos, m || {})}`,
    botoes, largura: 820
  });
}

function excluirDoQuadro(m, aoMudar) {
  const campos = [
    { nome: 'data_exclusao', rotulo: 'Data da exclusão', tipo: 'data', obrigatorio: true },
    { nome: 'processo_sei_exclusao', rotulo: 'Processo SEI da exclusão', max: 40 }
  ];
  abrirModal({
    titulo: `Excluir do quadro · ${m.posto_graduacao} ${m.nome_guerra}`,
    corpo: `<div class="aviso atencao pequeno">O militar perde o acesso ao app na hora. O histórico dele continua guardado.</div>${formHtml(campos, { data_exclusao: hojeISO() })}`,
    botoes: [{ texto: 'Excluir do quadro', classe: 'perigo', acao: async ({ dialogo, fechar }) => {
      const dados = lerCampos(dialogo.querySelector('form'), campos);
      ok(await sb.from('motoristas').update({ ...dados, ativo: false }).eq('id', m.id));
      await carregarBasicos(); toast('Motorista excluído do quadro.'); fechar(); aoMudar();
    } }]
  });
}

function senhaAleatoria() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
  return String(n);
}

function definirSenha(m, aoMudar) {
  const sugestao = senhaAleatoria();
  const { dialogo } = abrirModal({
    titulo: `Senha provisória · ${m.posto_graduacao} ${m.nome_guerra}`,
    corpo: `
      <p class="pequeno">O militar entra no app com a matrícula <strong>${esc(m.matricula)}</strong> e esta senha. No primeiro acesso, ele cria uma senha própria.
        Definir uma nova senha encerra as sessões abertas dele e desbloqueia o acesso.</p>
      <label class="campo">Senha provisória <span class="dica">Pelo menos 6 caracteres</span>
        <input name="senha" value="${sugestao}" autocomplete="off" style="font-size:22px;font-weight:700;letter-spacing:.1em"></label>
      <div class="msg-modal"></div>`,
    botoes: [{ texto: 'Definir senha', classe: 'primario', acao: async ({ dialogo: d, fechar }) => {
      const senha = d.querySelector('[name=senha]').value.trim();
      if (senha.length < 6) throw new Error('A senha precisa ter pelo menos 6 caracteres.');
      await chamar(sb, 'ger_definir_senha', { p_motorista: m.id, p_senha: senha });
      fechar();
      abrirModal({
        titulo: 'Senha definida',
        corpo: `<div class="aviso ok">Passe ao militar, de forma reservada:<br>Matrícula: <strong>${esc(m.matricula)}</strong><br>
          Senha provisória: <strong style="font-size:20px;letter-spacing:.1em">${esc(senha)}</strong></div>
          <p class="mini suave">Esta senha não fica visível depois que você fechar esta janela.</p>`
      });
      aoMudar();
    } }]
  });
  dialogo.querySelector('[name=senha]').select();
}

// =====================================================================
// COTAS
// =====================================================================
export async function cotas(el) {
  const ym = el.dataset.mes || mesAtual();
  const anterior = calc.somarMeses(ym, -1);
  const { inicio, fim } = limitesMes(ym);
  const lista = estado.viaturas.filter(v => v.situacao !== 'inativa');
  const [cotasMes, cotasAnt, abast] = await Promise.all([
    sb.from('cotas').select('*').eq('competencia', `${ym}-01`).then(ok),
    sb.from('cotas').select('*').eq('competencia', `${anterior}-01`).then(ok),
    buscarTodos(() => sb.from('abastecimentos').select('viatura_id,valor').gte('abastecido_em', inicio.toISOString()).lt('abastecido_em', fim.toISOString()))
  ]);
  const gasto = {};
  for (const a of abast) gasto[a.viatura_id] = (gasto[a.viatura_id] || 0) + Number(a.valor);
  const cotaDe = (arr, id) => arr.find(c => c.viatura_id === id);
  const editavel = ehGerenciador();
  el.innerHTML = `
    <div class="linha entre"><h1>Cotas do cartão · ${esc(nomeMes(ym))}</h1>
      <div class="filtros"><label class="campo">Mês<input type="month" id="i-mes" value="${ym}"></label></div></div>
    <div class="tabela-caixa">
      <table>
        <thead><tr><th>Viatura</th><th>Seção</th><th class="num">Cota do mês (R$)</th><th class="num">Gasto</th><th class="num">Saldo</th><th>Observação</th></tr></thead>
        <tbody>${lista.length ? lista.map(v => {
          const c = cotaDe(cotasMes, v.id);
          const g = gasto[v.id] || 0;
          return `<tr>
            <td><strong>${esc(v.prefixo)}</strong></td>
            <td class="pequeno">${esc(nomeSecao(v.secao_id))}</td>
            <td class="num">${editavel ? `<input data-cota="${esc(v.id)}" inputmode="decimal" value="${c ? String(c.valor).replace('.', ',') : ''}" style="max-width:150px;text-align:right" aria-label="Cota ${esc(v.prefixo)}">` : (c ? fmtMoeda(c.valor) : '—')}</td>
            <td class="num">${g ? fmtMoeda(g) : '—'}</td>
            <td class="num" style="${c && g > Number(c.valor) ? 'color:var(--vermelho);font-weight:700' : ''}">${c ? fmtMoeda(Number(c.valor) - g) : '—'}</td>
            <td>${editavel ? `<input data-obs="${esc(v.id)}" value="${esc(c?.observacao || '')}" maxlength="200" aria-label="Observação ${esc(v.prefixo)}">` : esc(c?.observacao || '')}</td>
          </tr>`;
        }).join('') : linhaVazia(6, 'Cadastre as viaturas primeiro.')}
        </tbody>
      </table>
    </div>
    ${editavel && lista.length ? `<div class="linha">
      <button type="button" id="b-copiar">Copiar valores de ${esc(nomeMes(anterior).toLowerCase())}</button>
      <button type="button" class="primario" id="b-salvar">Salvar cotas</button></div>
      <p class="mini suave">No painel, "Lançar como cota" preenche o mês seguinte com a previsão calculada.</p>` : ''}`;
  el.querySelector('#i-mes').onchange = ev => { if (ev.target.value) { el.dataset.mes = ev.target.value; cotas(el); } };
  if (!editavel || !lista.length) return;
  el.querySelector('#b-copiar').onclick = () => {
    let n = 0;
    for (const v of lista) {
      const ant = cotaDe(cotasAnt, v.id);
      const inp = el.querySelector(`[data-cota="${v.id}"]`);
      if (ant && !inp.value.trim()) { inp.value = String(ant.valor).replace('.', ','); n++; }
    }
    toast(n ? `${n} valor(es) copiado(s). Confira e salve.` : 'Nada para copiar (campos já preenchidos ou mês anterior sem cota).');
  };
  el.querySelector('#b-salvar').onclick = async ev => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const upserts = [], apagar = [];
      for (const v of lista) {
        const bruto = el.querySelector(`[data-cota="${v.id}"]`).value;
        const obs = el.querySelector(`[data-obs="${v.id}"]`).value.trim() || null;
        const valor = lerNumero(bruto);
        if (Number.isNaN(valor) || (valor !== null && valor < 0)) throw new Error(`Valor inválido na cota da ${v.prefixo}.`);
        if (valor === null) { if (cotaDe(cotasMes, v.id)) apagar.push(v.id); continue; }
        upserts.push({ viatura_id: v.id, competencia: `${ym}-01`, valor, observacao: obs, atualizado_em: new Date().toISOString() });
      }
      if (upserts.length) ok(await sb.from('cotas').upsert(upserts, { onConflict: 'viatura_id,competencia' }));
      if (apagar.length) ok(await sb.from('cotas').delete().eq('competencia', `${ym}-01`).in('viatura_id', apagar));
      toast('Cotas salvas.');
      cotas(el);
    } catch (e) {
      toast(e.message, 'erro');
      b.disabled = false;
    }
  };
}

// =====================================================================
// CONFIGURAÇÕES
// =====================================================================
export async function configuracoes(el) {
  if (!ehGerenciador()) { el.innerHTML = '<div class="aviso erro">Apenas o gerenciador de viaturas.</div>'; return; }
  const [params, perfis, uso] = await Promise.all([
    sb.from('parametros').select('*').order('chave').then(ok),
    sb.from('perfis').select('*').order('email').then(ok),
    chamar(sb, 'uso_armazenamento', {}).catch(() => null)
  ]);
  const ultima = localStorage.getItem('vtr7gb_ultima_limpeza');
  el.innerHTML = `
    <h1>Configurações</h1>
    <div class="lado-a-lado">
      <div class="principal coluna">
        <div class="cartao">
          <h2>Usuários do painel</h2>
          <div class="aviso info pequeno">Para criar um usuário: no Supabase, abra <strong>Authentication › Users › Add user › Create new user</strong>,
            informe o e-mail e uma senha e marque <strong>Auto Confirm User</strong>. Ele aparece aqui como "sem acesso"; escolha o papel e salve.
            "Consulta" com seção definida só vê as viaturas daquela seção.</div>
          <div style="overflow-x:auto"><table>
            <thead><tr><th>E-mail</th><th>Nome</th><th>Papel</th><th>Seção (consulta)</th><th></th></tr></thead>
            <tbody>${perfis.map(p => `
              <tr data-perfil="${esc(p.user_id)}">
                <td class="pequeno">${esc(p.email || '')}${p.user_id === estado.usuario.id ? ' <span class="etiqueta">você</span>' : ''}</td>
                <td><input name="nome" value="${esc(p.nome || '')}" maxlength="80" aria-label="Nome"></td>
                <td><select name="papel" aria-label="Papel">
                  ${[['gerenciador', 'Gerenciador'], ['consulta', 'Consulta'], ['sem_acesso', 'Sem acesso']].map(([v, t]) => `<option value="${v}" ${p.papel === v ? 'selected' : ''}>${t}</option>`).join('')}
                </select></td>
                <td><select name="secao_id" aria-label="Seção"><option value="">Todas</option>
                  ${opcoesSecoes(false).map(o => `<option value="${esc(o.v)}" ${p.secao_id === o.v ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}
                </select></td>
                <td class="acoes"><button type="button" class="pequeno" data-salvar-perfil>Salvar</button></td>
              </tr>`).join('')}
            </tbody>
          </table></div>
        </div>

        <div class="cartao">
          <div class="linha entre"><h2>Seções</h2><button type="button" class="pequeno primario" id="b-nova-secao">Nova seção</button></div>
          <div style="overflow-x:auto"><table>
            <thead><tr><th>Nome</th><th>Situação</th><th></th></tr></thead>
            <tbody>${estado.secoes.length ? estado.secoes.map(s => `
              <tr data-secao="${esc(s.id)}">
                <td><input name="nome" value="${esc(s.nome)}" maxlength="60" aria-label="Nome da seção"></td>
                <td><label class="checkbox"><input type="checkbox" name="ativa" ${s.ativa ? 'checked' : ''}> ativa</label></td>
                <td class="acoes"><button type="button" class="pequeno" data-salvar-secao>Salvar</button></td>
              </tr>`).join('') : linhaVazia(3, 'Cadastre as SBs e a sede.')}
            </tbody>
          </table></div>
        </div>
      </div>

      <div class="lateral coluna">
        <div class="cartao">
          <h2>Parâmetros</h2>
          ${params.map(p => `
            <label class="campo">${esc(p.descricao)}
              <input data-param="${esc(p.chave)}" inputmode="decimal" value="${String(p.valor).replace('.', ',')}"></label>`).join('')}
          <button type="button" class="primario" id="b-params">Salvar parâmetros</button>
        </div>
        <div class="cartao">
          <h2>Armazenamento</h2>
          ${uso ? `<div class="pequeno">Fotos: ${fmtBytes(uso.fotos_bytes)} de 1 GB (${uso.fotos_qtd})<br>Banco: ${fmtBytes(uso.banco_bytes)} de 500 MB</div>` : ''}
          <div class="mini suave">A limpeza de fotos com mais de ${param('meses_retencao_fotos', 12)} meses roda sozinha uma vez por dia quando um gerenciador abre o painel.
            ${ultima ? `Última neste computador: ${fmtDiaHora(ultima)}.` : ''}</div>
          <button type="button" id="b-limpar">Limpar fotos antigas agora</button>
        </div>
        <div class="cartao">
          <h2>Sobre</h2>
          <div class="pequeno">Controle de Viaturas — ${esc(CONFIG.UNIDADE || '')} · versão ${esc(CONFIG.VERSAO || '')}</div>
        </div>
      </div>
    </div>`;

  const recarregar = () => configuracoes(el);
  el.querySelectorAll('[data-salvar-perfil]').forEach(b => {
    b.onclick = async () => {
      const tr = b.closest('tr');
      const dados = {
        nome: tr.querySelector('[name=nome]').value.trim() || null,
        papel: tr.querySelector('[name=papel]').value,
        secao_id: tr.querySelector('[name=secao_id]').value || null
      };
      try {
        ok(await sb.from('perfis').update(dados).eq('user_id', tr.dataset.perfil));
        toast('Usuário salvo.');
      } catch (e) { toast(e.message.includes('gerenciador') ? e.message : 'Não foi possível salvar: ' + e.message, 'erro'); recarregar(); }
    };
  });
  el.querySelectorAll('[data-salvar-secao]').forEach(b => {
    b.onclick = async () => {
      const tr = b.closest('tr');
      try {
        ok(await sb.from('secoes').update({ nome: tr.querySelector('[name=nome]').value.trim(), ativa: tr.querySelector('[name=ativa]').checked }).eq('id', tr.dataset.secao));
        await carregarBasicos(); toast('Seção salva.');
      } catch (e) { toast(e.message, 'erro'); }
    };
  });
  el.querySelector('#b-nova-secao').onclick = () => {
    const campos = [{ nome: 'nome', rotulo: 'Nome da seção', obrigatorio: true, dica: 'Ex.: 1ª SB, Sede', max: 60 }];
    abrirModal({
      titulo: 'Nova seção', corpo: formHtml(campos),
      botoes: [{ texto: 'Salvar', classe: 'primario', acao: async ({ dialogo, fechar }) => {
        ok(await sb.from('secoes').insert(lerCampos(dialogo.querySelector('form'), campos)));
        await carregarBasicos(); toast('Seção criada.'); fechar(); recarregar();
      } }]
    });
  };
  el.querySelector('#b-params').onclick = async () => {
    try {
      for (const inp of el.querySelectorAll('[data-param]')) {
        const valor = lerNumero(inp.value);
        if (valor === null || Number.isNaN(valor) || valor < 0) throw new Error('Valor inválido em: ' + inp.closest('label').firstChild.textContent.trim());
        ok(await sb.from('parametros').update({ valor }).eq('chave', inp.dataset.param));
      }
      await carregarBasicos(); toast('Parâmetros salvos.');
    } catch (e) { toast(e.message, 'erro'); }
  };
  el.querySelector('#b-limpar').onclick = async ev => {
    ev.currentTarget.disabled = true;
    try { await limparFotos({ silencioso: false }); } catch (e) { toast(e.message, 'erro'); }
    recarregar();
  };
}

// Apaga do Storage as fotos fora do prazo de retenção e marca no banco
export async function limparFotos({ silencioso = true } = {}) {
  let total = 0;
  for (let rodada = 0; rodada < 20; rodada++) {
    const caminhos = await chamar(sb, 'fotos_para_limpar', { p_limite: 100 });
    if (!caminhos || !caminhos.length) break;
    const res = await sb.storage.from('fotos').remove(caminhos);
    if (res.error) throw new Error(res.error.message);
    await chamar(sb, 'fotos_marcar_removidas', { p_caminhos: caminhos });
    total += caminhos.length;
    if (caminhos.length < 100) break;
  }
  localStorage.setItem('vtr7gb_ultima_limpeza', new Date().toISOString());
  if (!silencioso) toast(total ? `${total} foto(s) antiga(s) apagada(s).` : 'Nenhuma foto antiga para apagar.');
  return total;
}
