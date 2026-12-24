// Relatório mensal: dados comuns, PDF (jsPDF) e CSV.
import { jsPDF } from 'jspdf';
import { applyPlugin } from 'jspdf-autotable';
applyPlugin(jsPDF);
import { monthRows, totalBank, fmt, eur, ymName, parseKey, temRegras, regrasTxt } from './calc.js';

const dec = v => (v || 0).toFixed(2).replace('.', ',');
const marksText = (marks, sep = ' – ') =>
  marks.slice().sort((a, b) => a.hora.localeCompare(b.hora)).map(x => x.hora.slice(0, 5) + (x.editado ? '*' : '')).join(sep);

export function slug(s) {
  return (s || 'ponto').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-')
    .replace(/^-+|-+$/g, '').toLowerCase() || 'ponto';
}

export function buildReport(perfil, ym, byDay, today, nowMin, emitido = new Date()) {
  const M = monthRows(ym, byDay, perfil, today, nowMin);
  const hora = perfil.modalidade === 'hora';
  return {
    ym, mes: ymName(ym), hora, perfil, emitido, regras: temRegras(perfil),
    rows: M.rows.slice(),
    tot: { h: M.h, hp: M.hp, d: M.d, s: M.s, v: M.v, banco: hora ? 0 : totalBank(byDay, perfil, today, nowMin) },
    temEditadas: M.rows.some(r => r.marks.some(x => x.editado)),
    ficheiro: 'registo-ponto-' + slug(perfil.nome) + '-' + ym
  };
}

const modalidadeTxt = p => p.modalidade === 'hora'
  ? 'Por hora — ' + eur(Number(p.valor_hora || 0)) + ' por hora' + (temRegras(p) ? ' · ' + regrasTxt(p) : '')
  : 'Jornada de ' + fmt(p.jornada_min ?? 480) + ' por dia';

const linhas = (pairs) => pairs.filter(([, v]) => v != null && String(v).trim() !== '').map(([l, v]) => l + ': ' + v);

export function empresaLinhas(p) {
  return [p.empresa_nome, ...linhas([['NIF', p.empresa_nif], ['Morada', p.empresa_morada]])];
}
export function trabalhadorLinhas(p) {
  return [p.nome, ...linhas([['Função', p.funcao], ['NIF', p.nif], ['N.º de funcionário', p.numero]])];
}

const diaTxt = k => {
  const d = parseKey(k);
  const wd = d.toLocaleDateString('pt-PT', { weekday: 'short' }).replace('.', '');
  return [wd.charAt(0).toUpperCase() + wd.slice(1, 3), d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' })];
};

export function pdf(R) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 14;
  const ink = [11, 13, 15], mute = [82, 92, 102], red = [232, 37, 26];

  doc.setFont('helvetica', 'bold').setFontSize(17).setTextColor(...ink);
  doc.text('Registo de tempos de trabalho', M, 20);
  doc.setFont('helvetica', 'normal').setFontSize(12).setTextColor(...mute);
  doc.text(R.mes.charAt(0).toUpperCase() + R.mes.slice(1), M, 27);
  doc.setDrawColor(...red).setLineWidth(0.8).line(M, 31, W - M, 31);

  // blocos empresa / trabalhador
  const colW = (W - 2 * M - 8) / 2;
  const bloco = (x, titulo, ls) => {
    doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...mute).text(titulo, x, 39);
    let y = 45;
    ls.forEach((l, i) => {
      doc.setFont('helvetica', i ? 'normal' : 'bold').setFontSize(i ? 9.5 : 11).setTextColor(...ink);
      const wrapped = doc.splitTextToSize(l, colW);
      doc.text(wrapped, x, y);
      y += wrapped.length * (i ? 4.6 : 5.4);
    });
    return y;
  };
  const y1 = bloco(M, 'ENTIDADE EMPREGADORA / CONTRATANTE', empresaLinhas(R.perfil));
  const y2 = bloco(M + colW + 8, 'TRABALHADOR', trabalhadorLinhas(R.perfil));
  let y = Math.max(y1, y2) + 2;
  doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...mute).text('Modalidade: ' + modalidadeTxt(R.perfil), M, y);
  y += 5;

  const body = R.rows.map(r => {
    const [wd, dt] = diaTxt(r.k);
    const last = R.hora ? (r.has ? eur(r.valor) : '') : (r.saldo == null || (!r.has && !r.t) ? '' : fmt(r.saldo, true));
    const row = [wd, dt, r.has ? marksText(r.marks) : '—', r.has ? fmt(r.w) : '—'];
    if (R.regras) row.push(r.has ? fmt(r.p) : '');
    return [...row, last];
  });
  const head = ['Dia', 'Data', 'Marcações', 'Horas', ...(R.regras ? ['A pagar'] : []), R.hora ? 'Valor' : 'Saldo'];
  const nc = head.length;
  doc.autoTable({
    startY: y,
    head: [head],
    body: body.length ? body : [['', '', 'Sem dias neste mês', ...Array(nc - 3).fill('')]],
    margin: { left: M, right: M },
    styles: { font: 'helvetica', fontSize: 8.8, cellPadding: 1.6, textColor: ink, lineColor: [210, 215, 220], lineWidth: 0.1 },
    headStyles: { fillColor: ink, textColor: 255, fontStyle: 'bold' },
    columnStyles: R.regras
      ? { 0: { cellWidth: 13 }, 1: { cellWidth: 24 }, 3: { cellWidth: 17, halign: 'right' }, 4: { cellWidth: 18, halign: 'right' }, 5: { cellWidth: 24, halign: 'right' } }
      : { 0: { cellWidth: 13 }, 1: { cellWidth: 24 }, 3: { cellWidth: 18, halign: 'right' }, 4: { cellWidth: 24, halign: 'right' } },
    didParseCell: d => {
      if (d.section !== 'body') return;
      const r = R.rows[d.row.index];
      if (r && !r.workday) { d.cell.styles.textColor = [140, 148, 156]; d.cell.styles.fillColor = [244, 246, 248]; }
      if (r && d.column.index === 4 && !R.hora && r.saldo < 0 && (r.has || r.t)) d.cell.styles.textColor = red;
    }
  });
  y = doc.lastAutoTable.finalY + 6;

  // totais
  const tot = R.hora
    ? [['Horas no mês', fmt(R.tot.h)], ...(R.regras ? [['Horas a pagar', fmt(R.tot.hp)]] : []), ['Dias trabalhados', String(R.tot.d)], ['Valor a receber', eur(R.tot.v)]]
    : [['Horas no mês', fmt(R.tot.h)], ['Dias trabalhados', String(R.tot.d)], ['Saldo do mês', fmt(R.tot.s, true)], ['Banco de horas acumulado', fmt(R.tot.banco, true)]];
  const H = doc.internal.pageSize.getHeight();
  if (y + tot.length * 6 + 52 > H) { doc.addPage(); y = 20; }
  tot.forEach(([l, v], i) => {
    doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...mute).text(l, M, y + i * 6);
    doc.setFont('helvetica', 'bold').setTextColor(...ink).text(v, M + 70, y + i * 6, { align: 'right' });
  });
  y += tot.length * 6 + 2;
  if (R.temEditadas) {
    doc.setFont('helvetica', 'italic').setFontSize(8.5).setTextColor(...mute)
      .text('* marcação inserida ou corrigida manualmente', M, y);
    y += 5;
  }

  // assinaturas
  y = Math.max(y + 18, H - 40);
  const sw = (W - 2 * M - 16) / 2;
  doc.setDrawColor(...ink).setLineWidth(0.3);
  doc.line(M, y, M + sw, y);
  doc.line(M + sw + 16, y, W - M, y);
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...mute);
  doc.text('Assinatura do trabalhador', M, y + 5);
  doc.text('Assinatura da entidade empregadora', M + sw + 16, y + 5);

  // rodapé em todas as páginas
  const em = R.emitido.toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...mute);
    doc.text('Emitido em ' + em + ' · Ponto Certo', M, H - 10);
    doc.text('Página ' + i + ' de ' + n, W - M, H - 10, { align: 'right' });
  }
  return doc;
}

export function csv(R) {
  const p = R.perfil, q = v => /[;"\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? '');
  const L = [];
  L.push(['Registo de tempos de trabalho', R.mes].map(q).join(';'));
  L.push(['Empresa', p.empresa_nome, 'NIF', p.empresa_nif || '', 'Morada', p.empresa_morada || ''].map(q).join(';'));
  L.push(['Trabalhador', p.nome, 'Função', p.funcao || '', 'NIF', p.nif || '', 'N.º', p.numero || ''].map(q).join(';'));
  L.push(['Modalidade', modalidadeTxt(p)].map(q).join(';'));
  L.push('');
  L.push(R.hora ? 'data;marcacoes;horas;horas_a_pagar;valor' : 'data;marcacoes;horas;saldo');
  R.rows.filter(r => r.has).forEach(r =>
    L.push((R.hora ? [r.k, marksText(r.marks, ' '), fmt(r.w), fmt(r.p), dec(r.valor)] : [r.k, marksText(r.marks, ' '), fmt(r.w), fmt(r.saldo, true)]).map(q).join(';')));
  L.push(R.hora ? ['total', '', fmt(R.tot.h), fmt(R.tot.hp), dec(R.tot.v)].join(';') : ['total', '', fmt(R.tot.h), fmt(R.tot.s, true)].join(';'));
  if (!R.hora) L.push(['banco de horas acumulado', '', '', fmt(R.tot.banco, true)].join(';'));
  if (R.temEditadas) L.push('* marcação inserida ou corrigida manualmente');
  return '\ufeff' + L.join('\r\n');
}
