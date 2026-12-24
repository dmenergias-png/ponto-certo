import { test } from 'node:test';
import assert from 'node:assert/strict';
import { worked, monthRows, totalBank, fmt, label, billable, value, regrasTxt } from '../src/calc.js';
import { buildReport, csv, slug, empresaLinhas, trabalhadorLinhas } from '../src/report.js';

const cfg = { modalidade: 'jornada', jornada_min: 480, dias_uteis: '12345', valor_hora: 0 };
const m = (...h) => h.map(hora => ({ hora }));

test('horas: pares entrada/saída e marcação em aberto só hoje', () => {
  assert.equal(worked(m('08:00', '12:00', '13:00', '17:30'), false, 0).w, 510);
  assert.equal(worked(m('08:00'), false, 600).w, 0);
  assert.equal(worked(m('08:00'), true, 600).w, 120);
  assert.equal(worked(m('13:00', '08:00', '17:00', '12:00'), false, 0).w, 480); // fora de ordem
});

test('formato de horas', () => {
  assert.equal(fmt(510), '8h30');
  assert.equal(fmt(-45, true), '-0h45');
  assert.equal(fmt(30, true), '+0h30');
});

test('etiquetas por modalidade', () => {
  assert.equal(label(1, 'jornada'), 'Saída almoço');
  assert.equal(label(1, 'hora'), 'Saída');
  assert.equal(label(4, 'jornada'), 'Entrada');
});

// Dezembro 2026: dia 1 é terça; dias 5 e 6 são fim de semana.
const byDay = {
  '2026-12-01': m('09:00', '13:00', '14:00', '18:00'),          // 8h00 → 0
  '2026-12-02': m('09:00', '13:00', '14:00', '19:00'),          // 9h00 → +1h
  // 03 (qui) sem marcação → -8h
  '2026-12-05': m('10:00', '12:00'),                             // sábado 2h → +2h
};

test('mês: saldo, dias e banco a partir do primeiro registo', () => {
  const M = monthRows('2026-12', byDay, cfg, '2026-12-07', 0);
  assert.equal(M.d, 3);
  assert.equal(M.h, 8 * 60 + 9 * 60 + 120);
  // 01:0 02:+60 03:-480 04:-480 05:+120 06:0 07(hoje, sem marcação):não conta
  assert.equal(M.s, 60 - 480 - 480 + 120);
  assert.equal(totalBank(byDay, cfg, '2026-12-07', 0), M.s);
  assert.equal(M.rows.length, 7);
});

test('por hora: valor em euros', () => {
  const c = { ...cfg, modalidade: 'hora', valor_hora: 9.5 };
  const M = monthRows('2026-12', byDay, c, '2026-12-07', 0);
  assert.equal(M.v, Math.round((8 + 9 + 2) * 9.5 * 100) / 100);
  assert.equal(M.s, 60 * 19); // sem jornada, todo o tempo conta
});

test('relatório: campos vazios não aparecem, nome do ficheiro, CSV', () => {
  const perfil = { ...cfg, nome: 'João Conceição', empresa_nome: 'Café Central', empresa_nif: '', empresa_morada: null, funcao: 'Barista', nif: null, numero: '' };
  assert.deepEqual(empresaLinhas(perfil), ['Café Central']);
  assert.deepEqual(trabalhadorLinhas(perfil), ['João Conceição', 'Função: Barista']);
  const d = { '2026-12-01': [{ hora: '09:00', editado: true }, { hora: '17:00' }] };
  const R = buildReport(perfil, '2026-12', d, '2026-12-02', 0);
  assert.equal(R.ficheiro, 'registo-ponto-joao-conceicao-2026-12');
  assert.equal(slug('Ana  Sá/Ló'), 'ana-sa-lo');
  const c = csv(R);
  assert.ok(c.startsWith('\ufeff'));
  assert.match(c, /2026-12-01;09:00\* 17:00;8h00;0h00/);
  assert.match(c, /\* marcação inserida/);
  assert.match(c, /Empresa;Café Central/);
});

test('por hora: hora fechada com tolerância e mínimo por dia', () => {
  const h = { modalidade: 'hora', valor_hora: 10, hora_fechada: true, tolerancia_min: 15, minimo_min: 0 };
  assert.equal(billable(195, h), 180);            // 3h15 -> 3h (dentro da tolerância)
  assert.equal(billable(196, h), 240);            // 3h16 -> 4h
  assert.equal(billable(180, h), 180);            // hora certa não muda
  assert.equal(billable(10, h), 0);               // 10 min sem mínimo -> 0
  const mn = { modalidade: 'hora', valor_hora: 10, minimo_min: 180 };
  assert.equal(billable(90, mn), 180);            // 1h30 -> mínimo de 3h
  assert.equal(billable(200, mn), 200);           // acima do mínimo conta o real
  assert.equal(billable(0, mn), 0);               // dia sem trabalho não paga mínimo
  const ambos = { ...h, minimo_min: 180 };
  assert.equal(billable(130, ambos), 180);        // 2h10 -> 2h -> mínimo 3h
  assert.equal(billable(200, ambos), 240);        // 3h20 -> 4h
  assert.equal(value(200, ambos), 40);
  assert.equal(billable(200, { ...ambos, modalidade: 'jornada' }), 200); // só na modalidade por hora
  assert.equal(regrasTxt(ambos), 'hora fechada (tolerância de 15 min) · mínimo de 3h00 por dia');
  const d = { '2026-12-01': [{ hora: '09:00' }, { hora: '12:20' }], '2026-12-02': [{ hora: '09:00' }, { hora: '10:00' }] };
  const M = monthRows('2026-12', d, ambos, '2026-12-03', 0);
  assert.equal(M.h, 260);                         // trabalhado 3h20 + 1h00
  assert.equal(M.hp, 240 + 180);                  // a pagar 4h + 3h
  assert.equal(M.v, 70);
  const c = csv(buildReport({ ...ambos, nome: 'Rui', empresa_nome: 'X' }, '2026-12', d, '2026-12-03', 0));
  assert.match(c, /2026-12-01;09:00 12:20;3h20;4h00;40,00/);
  assert.match(c, /total;;4h20;7h00;70,00/);
  assert.match(c, /mínimo de 3h00 por dia/);
});
