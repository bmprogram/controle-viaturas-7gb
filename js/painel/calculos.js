// Cálculos do painel — funções puras (sem tela, sem banco)

export function somarMeses(ym, n) {
  const [a, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// "AAAA-MM" de uma data, no fuso de Recife (UTC-3)
export function mesDe(data) {
  const d = new Date(new Date(data).getTime() - 3 * 3600000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// Consumo pelo método do tanque cheio: entre dois abastecimentos com tanque cheio,
// km rodados ÷ litros colocados depois do primeiro (incluindo o segundo).
export function intervalosTanqueCheio(abastecimentos) {
  const lista = [...abastecimentos].sort((a, b) => new Date(a.abastecido_em) - new Date(b.abastecido_em));
  const intervalos = [];
  let base = null, litros = 0;
  for (const a of lista) {
    if (base) litros += Number(a.litros);
    if (a.tanque_cheio) {
      if (base) {
        const km = Number(a.km) - Number(base.km);
        if (km > 0 && litros > 0) intervalos.push({ de: base, ate: a, km, litros, kmPorLitro: km / litros });
      }
      base = a;
      litros = 0;
    }
  }
  return intervalos;
}

// Consumo dos intervalos que terminam dentro do período
export function consumoNoPeriodo(abastecimentos, inicio, fim) {
  const ints = intervalosTanqueCheio(abastecimentos).filter(i => {
    const t = new Date(i.ate.abastecido_em);
    return t >= inicio && t < fim;
  });
  if (!ints.length) return null;
  const km = ints.reduce((s, i) => s + i.km, 0);
  const litros = ints.reduce((s, i) => s + i.litros, 0);
  return { kmPorLitro: km / litros, km, litros, intervalos: ints.length };
}

// Compara o consumo de cada viatura com as outras do mesmo grupo (modelo ou tipo)
// Retorna { id: { mediaOutras, desvio } }; desvio negativo = consome mais que as outras
export function compararGrupos(linhas) {
  const grupos = {};
  for (const l of linhas) if (l.kmPorLitro > 0 && l.grupo) (grupos[l.grupo] ||= []).push(l);
  const r = {};
  for (const lista of Object.values(grupos)) {
    if (lista.length < 2) continue;
    for (const l of lista) {
      const outras = lista.filter(x => x !== l);
      const media = outras.reduce((s, x) => s + x.kmPorLitro, 0) / outras.length;
      r[l.id] = { mediaOutras: media, desvio: (l.kmPorLitro - media) / media };
    }
  }
  return r;
}

// No ritmo atual de gasto, quando a cota acaba?
export function projecaoEsgotamento({ cota, gasto, agora, inicio, fim }) {
  if (!(cota > 0)) return null;
  if (gasto >= cota) return { esgotada: true };
  const decorridos = (agora - inicio) / 86400000;
  if (decorridos < 1 || !(gasto > 0)) return null;
  const porDia = gasto / decorridos;
  const data = new Date(agora.getTime() + (cota - gasto) / porDia * 86400000);
  return { esgotada: false, data, antesDoFim: data < fim };
}

// Previsão de cota de uma viatura para o mês "alvo".
// porMes: Map "AAAA-MM" -> { litros, valor }
// Base = maior valor entre a média dos meses completos com consumo e o mesmo mês do ano anterior.
// Sem histórico (início do uso), projeta o mês atual pelo ritmo até agora.
export function previsaoViatura({ porMes, alvo, ultimoCompleto, nMeses, margemPct, preco, litrosMesAtual = 0, fracaoMesAtual = 0 }) {
  const meses = [];
  for (let i = 0; i < nMeses; i++) meses.push(somarMeses(ultimoCompleto, -i));
  const comConsumo = meses.map(m => ({ m, litros: porMes.get(m)?.litros || 0 })).filter(x => x.litros > 0);
  const media = comConsumo.length ? comConsumo.reduce((s, x) => s + x.litros, 0) / comConsumo.length : 0;
  const mesAA = somarMeses(alvo, -12);
  const litrosAA = porMes.get(mesAA)?.litros || 0;
  let base = Math.max(media, litrosAA);
  let criterio = litrosAA > media ? 'mesmo mês do ano anterior' : 'média dos últimos meses';
  let projecaoMesAtual = 0;
  if (base === 0 && litrosMesAtual > 0 && fracaoMesAtual >= 0.1) {
    projecaoMesAtual = litrosMesAtual / Math.min(1, fracaoMesAtual);
    base = projecaoMesAtual;
    criterio = 'ritmo do mês atual (ainda sem histórico)';
  }
  const valor = base * (preco || 0) * (1 + (margemPct || 0) / 100);
  return {
    media, mesesComConsumo: comConsumo.length, nMeses, mesAA, litrosAA, base, preco: preco || 0, valor,
    projecaoMesAtual, criterio
  };
}

// Preço médio por litro dos abastecimentos recentes (ponderado pelos litros)
export function precoMedio(abastecimentos, desde) {
  const lista = abastecimentos.filter(a => new Date(a.abastecido_em) >= desde);
  const litros = lista.reduce((s, a) => s + Number(a.litros), 0);
  const valor = lista.reduce((s, a) => s + Number(a.valor), 0);
  return litros > 0 ? valor / litros : null;
}

// A CNH cobre a categoria exigida? (D e E também valem para C e B; A é à parte)
export function cnhCobre(cnh, exigida) {
  if (!cnh || !exigida) return false;
  if (exigida === 'A') return cnh.includes('A');
  const maior = cnh.replace(/[^B-E]/g, '');
  return !!maior && maior >= exigida;
}

// Situação do motorista (para a lista do quadro)
export function situacaoMotorista(m, hojeISO, diasAviso) {
  const dias = iso => Math.round((new Date(iso + 'T12:00:00Z') - new Date(hojeISO + 'T12:00:00Z')) / 86400000);
  const motivos = [], avisos = [];
  if (!m.ativo) motivos.push('excluído do quadro');
  if (!(m.processo_sei_inclusao || '').trim()) motivos.push('sem processo de inclusão');
  const dc = dias(m.cnh_validade);
  if (dc < 0) motivos.push('CNH vencida');
  else if (dc <= diasAviso) avisos.push(`CNH vence em ${dc} dia(s)`);
  if (!m.curso_emergencia_validade) motivos.push('sem curso de emergência');
  else {
    const dcu = dias(m.curso_emergencia_validade);
    if (dcu < 0) motivos.push('curso de emergência vencido');
    else if (dcu <= diasAviso) avisos.push(`curso de emergência vence em ${dcu} dia(s)`);
  }
  return { motivos, avisos };
}
