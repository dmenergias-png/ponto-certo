// Cálculos de horas, saldo e valor. Funções puras (testadas em tests/calc.test.mjs).

export const pad = n => String(n).padStart(2, '0');
export const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const hhmm = m => pad(Math.floor(m / 60) % 24) + ':' + pad(Math.round(m) % 60);
export const fmt = (m, sign) => {
  const s = m < 0 ? '-' : (sign && m > 0 ? '+' : '');
  m = Math.abs(Math.round(m));
  return s + Math.floor(m / 60) + 'h' + pad(m % 60);
};
export const eur = v => (v || 0).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' });
export const ymName = ym => parseKey(ym + '-01').toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' });

const LABELS = ['Entrada', 'Saída almoço', 'Volta almoço', 'Saída'];
export const label = (i, modalidade) => (modalidade !== 'hora' && i < 4) ? LABELS[i] : (i % 2 ? 'Saída' : 'Entrada');

// marks: lista de {hora:'HH:MM'}; aberto conta até "agora" só no dia de hoje
export function worked(marks, isToday, nowMin) {
  const p = (marks || []).map(x => toMin(x.hora)).sort((a, b) => a - b);
  let w = 0;
  for (let i = 0; i < p.length; i += 2) {
    if (i + 1 < p.length) w += p[i + 1] - p[i];
    else if (isToday && nowMin > p[i]) w += nowMin - p[i];
  }
  return { w, open: p.length % 2 === 1, p };
}

export const isWorkday = (k, cfg) => String(cfg.dias_uteis ?? '12345').includes(String(parseKey(k).getDay()));
export const target = (k, cfg) => cfg.modalidade !== 'hora' && isWorkday(k, cfg) ? (cfg.jornada_min ?? 480) : 0;
// Minutos a pagar num dia (só na modalidade por hora):
// hora fechada — minutos acima da tolerância contam como mais 1 hora, até à tolerância não contam;
// mínimo — num dia com trabalho, abaixo do mínimo paga-se o mínimo.
export function billable(w, cfg) {
  w = Math.max(Number(w) || 0, 0);
  if (cfg.modalidade !== 'hora' || w <= 0) return w;
  let b = w;
  if (cfg.hora_fechada) { const r = b % 60; b = b - r + (r > (cfg.tolerancia_min ?? 15) ? 60 : 0); }
  const min = Number(cfg.minimo_min || 0);
  return min > b ? min : b;
}
export const value = (w, cfg) => Math.round(billable(w, cfg) / 60 * Number(cfg.valor_hora || 0) * 100) / 100;
export const temRegras = cfg => cfg.modalidade === 'hora' && (!!cfg.hora_fechada || Number(cfg.minimo_min || 0) > 0);
export function regrasTxt(cfg) {
  if (cfg.modalidade !== 'hora') return '';
  const r = [];
  if (cfg.hora_fechada) r.push('hora fechada (tolerância de ' + (cfg.tolerancia_min ?? 15) + ' min)');
  if (Number(cfg.minimo_min || 0) > 0) r.push('mínimo de ' + fmt(cfg.minimo_min) + ' por dia');
  return r.join(' · ');
}
export const firstDay = byDay => Object.keys(byDay).filter(k => byDay[k].length).sort()[0];

// Linhas de um mês (até hoje) e totais. byDay: { 'AAAA-MM-DD': [{hora, editado}] }
export function monthRows(ym, byDay, cfg, today, nowMin) {
  const [y, m] = ym.split('-').map(Number);
  const first = firstDay(byDay) || today;
  const nd = new Date(y, m, 0).getDate(), rows = [];
  let h = 0, d = 0, s = 0, v = 0, hp = 0;
  for (let i = 1; i <= nd; i++) {
    const k = ym + '-' + pad(i);
    if (k > today) break;
    const marks = byDay[k] || [];
    const { w } = worked(marks, k === today, nowMin);
    const t = target(k, cfg), has = marks.length > 0;
    const counts = has || (k < today && k >= first); // dias úteis sem marcação contam a partir do primeiro registo
    const p = has ? billable(w, cfg) : 0;
    if (has) { h += w; hp += p; d++; v += value(w, cfg); }
    if (counts) s += w - t;
    rows.push({ k, d: i, w, p, t, has, counts, saldo: counts ? w - t : null, valor: has ? value(w, cfg) : 0, workday: isWorkday(k, cfg), marks });
  }
  return { rows, h, hp, d, s, v: Math.round(v * 100) / 100 };
}

// Banco de horas desde o primeiro registo até hoje.
export function totalBank(byDay, cfg, today, nowMin) {
  const f = firstDay(byDay);
  if (!f) return 0;
  let s = 0;
  for (let dt = parseKey(f); key(dt) <= today; dt.setDate(dt.getDate() + 1)) {
    const k = key(dt), has = (byDay[k] || []).length > 0;
    if (has || k < today) s += worked(byDay[k], k === today, nowMin).w - target(k, cfg);
  }
  return s;
}
