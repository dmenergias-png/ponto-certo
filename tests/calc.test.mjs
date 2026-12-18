import { test } from 'node:test';
import assert from 'node:assert/strict';
import { worked, monthRows, totalBank, fmt, label } from '../src/calc.js';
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
