import { createClient } from '@supabase/supabase-js';
import { pad, key, parseKey, toMin, hhmm, fmt, eur, ymName, label, worked, monthRows, totalBank, isWorkday, target, value, temRegras, regrasTxt } from './calc.js';
import { buildReport, pdf, csv } from './report.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const toast = t => { const m = $('msg'); m.textContent = t; m.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => m.classList.remove('show'), 2800); };
const errMsg = e => {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Email ou palavra-passe incorretos.';
  if (/already registered|already exists/i.test(m)) return 'Já existe uma conta com este email.';
  if (/Password should be at least/i.test(m)) return 'A palavra-passe tem de ter pelo menos 8 caracteres.';
  if (/Email not confirmed/i.test(m)) return 'Confirme o email antes de entrar.';
  if (/rate limit/i.test(m)) return 'Demasiadas tentativas. Espere um pouco e tente de novo.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem ligação. Verifique a internet e tente de novo.';
  return m;
};

const URL_ = import.meta.env.VITE_SUPABASE_URL, KEY_ = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
const sb = URL_ && KEY_ ? createClient(URL_, KEY_) : null;

// ---------- campos do perfil (registo, completar dados, editar) ----------
const DIAS = [['12345', 'Seg a sex'], ['123456', 'Seg a sáb'], ['0123456', 'Todos os dias']];
const FIELDS = [
  { sec: 'Trabalhador' },
  { k: 'nome', l: 'Nome completo', req: 1, full: 1, ac: 'name' },
  { k: 'funcao', l: 'Função / cargo' },
  { k: 'numero', l: 'N.º de funcionário' },
  { k: 'nif', l: 'NIF do trabalhador', im: 'numeric' },
  { sec: 'Empresa ou contratante' },
  { k: 'empresa_nome', l: 'Nome da empresa / contratante', req: 1, full: 1, ac: 'organization' },
  { k: 'empresa_nif', l: 'NIF da empresa', im: 'numeric' },
  { k: 'empresa_morada', l: 'Morada', full: 1, ac: 'street-address' },
  { sec: 'Horário e pagamento' },
  { k: 'modalidade', l: 'Modalidade', sel: [['jornada', 'Jornada (saldo de horas)'], ['hora', 'Por hora (valor em €)']] },
  { k: 'dias_uteis', l: 'Dias de trabalho', sel: DIAS },
  { k: 'jornada', l: 'Jornada diária', time: 1, def: '08:00', jo: 1 },
  { k: 'intervalo', l: 'Intervalo de almoço', time: 1, def: '01:00', jo: 1 },
  { k: 'valor_hora', l: 'Valor por hora (€)', im: 'decimal', ho: 1, ph: '0,00' },
  { k: 'minimo', l: 'Mínimo por dia (horas)', im: 'decimal', ho: 1, ph: '0 = sem mínimo' },
  { k: 'hora_fechada', l: 'Hora fechada', sel: [['0', 'Não'], ['1', 'Sim (arredonda)']], ho: 1 },
  { k: 'tolerancia', l: 'Tolerância (minutos)', im: 'numeric', def: '15', ho: 1, ph: '15' },
];
const LIM = { nome: 120, funcao: 120, numero: 40, nif: 20, empresa_nome: 160, empresa_nif: 20, empresa_morada: 300 };

function renderFields(box, p) {
  let html = '', open = false;
  for (const f of FIELDS) {
    if (f.sec) { html += (open ? '</fieldset>' : '') + `<fieldset><legend>${f.sec}</legend>`; open = true; continue; }
    const id = p + '_' + f.k, cls = (f.full ? 'full ' : '') + (f.jo ? 'jo ' : '') + (f.ho ? 'ho' : '');
    const lab = esc(f.l) + (f.req ? ' <b>*</b>' : '');
    const ctl = f.sel
      ? `<select id="${id}">${f.sel.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`
      : `<input id="${id}" type="${f.time ? 'time' : 'text'}" ${f.def ? `value="${f.def}"` : ''} ${f.im ? `inputmode="${f.im}"` : ''} ${f.ac ? `autocomplete="${f.ac}"` : 'autocomplete="off"'} ${f.ph ? `placeholder="${f.ph}"` : ''} ${LIM[f.k] ? `maxlength="${LIM[f.k]}"` : ''} ${f.req ? 'required' : ''}>`;
    html += `<label class="${cls}"><span>${lab}</span>${ctl}</label>`;
  }
  box.innerHTML = html + '</fieldset>';
  const mod = $(p + '_modalidade'), hf = $(p + '_hora_fechada'), sync = () => {
    box.querySelectorAll('.jo,.ho').forEach(l => l.hidden = l.classList.contains('jo') === (mod.value === 'hora'));
    if (mod.value === 'hora') $(p + '_tolerancia').closest('label').hidden = hf.value !== '1';
  };
  mod.addEventListener('change', sync); hf.addEventListener('change', sync); sync();
}
function fillFields(p, d) {
  for (const f of FIELDS) {
    if (!f.k) continue;
    const el = $(p + '_' + f.k);
    if (f.k === 'jornada') el.value = hhmm(d.jornada_min ?? 480);
    else if (f.k === 'intervalo') el.value = hhmm(d.intervalo_min ?? 60);
    else if (f.k === 'valor_hora') el.value = Number(d.valor_hora) ? Number(d.valor_hora).toFixed(2).replace('.', ',') : '';
    else if (f.k === 'minimo') el.value = Number(d.minimo_min) ? String(Math.round(d.minimo_min / 60 * 100) / 100).replace('.', ',') : '';
    else if (f.k === 'hora_fechada') el.value = d.hora_fechada === true || d.hora_fechada === 'true' ? '1' : '0';
    else if (f.k === 'tolerancia') el.value = String(d.tolerancia_min ?? 15);
    else el.value = d[f.k] ?? el.value;
  }
  $(p + '_modalidade').dispatchEvent(new Event('change'));
}
function readFields(p) {
  const v = k => $(p + '_' + k).value.trim(), o = {};
  for (const k of Object.keys(LIM)) o[k] = v(k) ? v(k).slice(0, LIM[k]) : (k === 'nome' || k === 'empresa_nome' ? '' : null);
  if (!o.nome) throw new Error('Escreva o seu nome completo.');
  if (!o.empresa_nome) throw new Error('Escreva o nome da empresa ou contratante.');
  o.modalidade = v('modalidade');
  o.dias_uteis = v('dias_uteis');
  o.jornada_min = v('jornada') ? toMin(v('jornada')) : 480;
  o.intervalo_min = v('intervalo') ? toMin(v('intervalo')) : 60;
  const vh = v('valor_hora').replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  o.valor_hora = vh ? Math.round(parseFloat(vh) * 100) / 100 : 0;
  if (isNaN(o.valor_hora) || o.valor_hora < 0) throw new Error('Valor por hora inválido.');
  if (o.modalidade === 'hora' && !o.valor_hora) throw new Error('Indique o valor por hora.');
  const mn = v('minimo').replace(/\s|h/gi, '').replace(',', '.');
  const mh = mn ? parseFloat(mn) : 0;
  if (isNaN(mh) || mh < 0 || mh > 24) throw new Error('Mínimo por dia inválido (entre 0 e 24 horas).');
  o.minimo_min = Math.round(mh * 60);
  o.hora_fechada = v('hora_fechada') === '1';
  const tl = v('tolerancia') === '' ? 15 : Number(v('tolerancia'));
  if (!Number.isInteger(tl) || tl < 0 || tl > 59) throw new Error('Tolerância inválida (entre 0 e 59 minutos).');
  o.tolerancia_min = tl;
  return o;
}
renderFields($('upFields'), 'up');
renderFields($('setupFields'), 'su');
renderFields($('editFields'), 'ed');

// ---------- estado ----------
let pendente = null, user = null, perfil = null, byDay = {}, sel = key(new Date()), month = new Date(), last = null, loaded = false;
month.setDate(1);
const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
const today = () => key(new Date());
const H = () => perfil?.modalidade === 'hora';

function show(v) { for (const id of ['vAuth', 'vSetup', 'vApp']) $(id).hidden = id !== v; }

// ---------- entrar / criar conta ----------
function tab(up) {
  $('tabIn').setAttribute('aria-selected', !up); $('tabUp').setAttribute('aria-selected', up);
  $('fIn').hidden = up; $('fUp').hidden = !up;
}
$('tabIn').addEventListener('click', () => tab(false));
$('tabUp').addEventListener('click', () => tab(true));

async function busy(form, fn) {
  const b = form.querySelector('[type=submit]'); b.disabled = true;
  try { await fn(); } finally { b.disabled = false; }
}
$('fIn').addEventListener('submit', e => {
  e.preventDefault();
  busy(e.target, async () => {
    $('inErr').textContent = '';
    if (!sb) { $('inErr').textContent = 'O site ainda não está ligado à base de dados (ver README).'; return; }
    const { error } = await sb.auth.signInWithPassword({ email: $('inEmail').value.trim(), password: $('inPw').value });
    if (error) $('inErr').textContent = errMsg(error);
  });
});
$('fUp').addEventListener('submit', e => {
  e.preventDefault();
  busy(e.target, async () => {
    $('upErr').textContent = '';
    if (!sb) { $('upErr').textContent = 'O site ainda não está ligado à base de dados (ver README).'; return; }
    let d;
    try {
      d = readFields('up');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($('upEmail').value.trim())) throw new Error('Email inválido.');
      if ($('upPw').value.length < 8) throw new Error('A palavra-passe tem de ter pelo menos 8 caracteres.');
    } catch (err) { $('upErr').textContent = err.message; return; }
    const meta = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v == null ? '' : String(v)]));
    pendente = d; // o que a pessoa preencheu vale já, mesmo que a sessão abra antes do upsert terminar
    const { data, error } = await sb.auth.signUp({ email: $('upEmail').value.trim(), password: $('upPw').value, options: { data: meta } });
    if (error) { pendente = null; $('upErr').textContent = errMsg(error); return; }
    if (!data.session) { pendente = null; $('upErr').textContent = ''; toast('Conta criada. Confirme o email que recebeu e depois entre.'); tab(false); return; }
    // o perfil é criado na base de dados; aqui garante-se que fica com todos os campos
    const { error: e2 } = await sb.from('perfis').upsert({ id: data.user.id, ...d });
    if (e2) toast('Conta criada, mas alguns dados não foram guardados: ' + errMsg(e2) + ' Confirme em "Os meus dados".');
  });
});
document.querySelectorAll('.out').forEach(b => b.addEventListener('click', () => sb.auth.signOut()));

$('fSetup').addEventListener('submit', e => {
  e.preventDefault();
  busy(e.target, async () => {
    $('setupErr').textContent = '';
    let d; try { d = readFields('su'); } catch (err) { $('setupErr').textContent = err.message; return; }
    const { data, error } = await sb.from('perfis').upsert({ id: user.id, ...d }).select().single();
    if (error) { $('setupErr').textContent = errMsg(error); return; }
    perfil = data; startApp();
  });
});

// ---------- dados da conta ----------
const dlg = id => { const d = $(id); d.querySelectorAll('.close').forEach(b => b.onclick = () => d.close()); return d; };
$('bDados').addEventListener('click', () => { fillFields('ed', perfil); $('editErr').textContent = ''; dlg('dDados').showModal(); });
$('fEdit').addEventListener('submit', e => {
  e.preventDefault();
  busy(e.target, async () => {
    let d; try { d = readFields('ed'); } catch (err) { $('editErr').textContent = err.message; return; }
    const { data, error } = await sb.from('perfis').update(d).eq('id', user.id).select().single();
    if (error) { $('editErr').textContent = errMsg(error); return; }
    perfil = data; $('dDados').close(); renderAll(); toast('Dados guardados.');
  });
});
$('bPw').addEventListener('click', () => { $('pw1').value = $('pw2').value = ''; $('pwErr').textContent = ''; dlg('dPw').showModal(); });
$('fPw').addEventListener('submit', e => {
  e.preventDefault();
  busy(e.target, async () => {
    if ($('pw1').value.length < 8) { $('pwErr').textContent = 'Mínimo 8 caracteres.'; return; }
    if ($('pw1').value !== $('pw2').value) { $('pwErr').textContent = 'As palavras-passe não coincidem.'; return; }
    const { error } = await sb.auth.updateUser({ password: $('pw1').value });
    if (error) { $('pwErr').textContent = errMsg(error); return; }
    $('dPw').close(); toast('Palavra-passe alterada.');
  });
});
$('bDel').addEventListener('click', () => { $('delTxt').value = ''; $('delErr').textContent = ''; dlg('dDel').showModal(); });
$('fDel').addEventListener('submit', e => {
  e.preventDefault();
  busy(e.target, async () => {
    if ($('delTxt').value.trim().toUpperCase() !== 'APAGAR') { $('delErr').textContent = 'Escreva APAGAR para confirmar.'; return; }
    const { error } = await sb.rpc('apagar_conta');
    if (error) { $('delErr').textContent = errMsg(error); return; }
    $('dDel').close(); $('dDados').close(); await sb.auth.signOut(); toast('Conta apagada.');
  });
});

// ---------- marcações ----------
const norm = r => ({ id: r.id, hora: String(r.hora).slice(0, 5), editado: r.editado });
function put(r) {
  const k = r.data, list = (byDay[k] || []).filter(x => x.id !== r.id);
  list.push(norm(r)); list.sort((a, b) => a.hora.localeCompare(b.hora));
  byDay[k] = list;
}
function drop(id) { for (const k in byDay) byDay[k] = byDay[k].filter(x => x.id !== id); }
const findMark = id => { for (const k in byDay) { const m = byDay[k].find(x => x.id === id); if (m) return { k, m }; } };

async function loadMarks() {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('marcacoes').select('id,data,hora,editado').order('data').order('hora').range(from, from + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) break;
  }
  byDay = {}; all.forEach(put);
}

$('punch').addEventListener('click', async () => {
  const b = $('punch'); b.disabled = true;
  const i = (byDay[today()] || []).length;
  const { data, error } = await sb.rpc('registar_ponto');
  b.disabled = false;
  if (error) { toast(errMsg(error)); return; }
  put(data); sel = data.data; month = new Date(parseKey(data.data).getFullYear(), parseKey(data.data).getMonth(), 1);
  last = { t: 'add', id: data.id }; $('undo').hidden = false;
  renderAll(); toast(label(i, perfil.modalidade) + ' registada às ' + data.hora.slice(0, 5));
});
$('manAdd').addEventListener('click', async () => {
  const t = $('manT').value;
  if (!t) { $('manT').focus(); toast('Escolha a hora.'); return; }
  if ((byDay[sel] || []).some(x => x.hora === t)) { toast('Já existe uma marcação às ' + t + '.'); return; }
  const { data, error } = await sb.from('marcacoes').insert({ data: sel, hora: t }).select().single();
  if (error) { toast(errMsg(error)); return; }
  put(data); last = { t: 'add', id: data.id }; $('undo').hidden = false; $('manT').value = ''; renderAll();
});
$('today').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  const f = findMark(b.dataset.del); if (!f) return;
  const { error } = await sb.from('marcacoes').delete().eq('id', f.m.id);
  if (error) { toast(errMsg(error)); return; }
  drop(f.m.id); last = { t: 'del', data: f.k, hora: f.m.hora }; $('undo').hidden = false; renderAll(); toast('Marcação removida.');
});
$('today').addEventListener('change', async e => {
  const inp = e.target; if (inp.type !== 'time' || !inp.value) return;
  const f = findMark(inp.closest('li').dataset.id); if (!f || f.m.hora === inp.value) return;
  if ((byDay[f.k] || []).some(x => x.hora === inp.value)) { toast('Já existe uma marcação às ' + inp.value + '.'); inp.value = f.m.hora; return; }
  const { data, error } = await sb.from('marcacoes').update({ hora: inp.value }).eq('id', f.m.id).select().single();
  if (error) { toast(errMsg(error)); inp.value = f.m.hora; return; }
  last = { t: 'edit', id: f.m.id, hora: f.m.hora }; $('undo').hidden = false;
  put(data); inp.blur(); renderAll();
});
$('undo').addEventListener('click', async () => {
  if (!last) return;
  const L = last; last = null; $('undo').hidden = true;
  let r;
  if (L.t === 'add') { r = await sb.from('marcacoes').delete().eq('id', L.id); if (!r.error) drop(L.id); }
  else if (L.t === 'del') { r = await sb.from('marcacoes').insert({ data: L.data, hora: L.hora }).select().single(); if (!r.error) put(r.data); }
  else { r = await sb.from('marcacoes').update({ hora: L.hora }).eq('id', L.id).select().single(); if (!r.error) put(r.data); }
  if (r.error) toast(errMsg(r.error)); else { renderAll(); toast('Alteração desfeita.'); }
});
$('dayPick').addEventListener('change', e => {
  if (!e.target.value) return;
  sel = e.target.value; const d = parseKey(sel); month = new Date(d.getFullYear(), d.getMonth(), 1); renderDay(); renderMonth();
});
$('bars').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; sel = b.dataset.k; renderDay(); renderMonth(); $('hDay').scrollIntoView({ block: 'nearest' }); });
$('mPrev').addEventListener('click', () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); renderMonth(); });
$('mNext').addEventListener('click', () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); renderMonth(); });

// ---------- relatório ----------
function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const ym = () => key(month).slice(0, 7);
$('pdfBtn').addEventListener('click', () => {
  const R = buildReport(perfil, ym(), byDay, today(), nowMin());
  pdf(R).save(R.ficheiro + '.pdf');
});
$('csvBtn').addEventListener('click', () => {
  const R = buildReport(perfil, ym(), byDay, today(), nowMin());
  save(new Blob([csv(R)], { type: 'text/csv;charset=utf-8' }), R.ficheiro + '.csv');
});

// ---------- desenho ----------
function renderClock() {
  const n = new Date(), tk = today();
  $('now').innerHTML = pad(n.getHours()) + ':' + pad(n.getMinutes()) + '<span>:' + pad(n.getSeconds()) + '</span>';
  $('heroClock').innerHTML = pad(n.getHours()) + '<span>:</span>' + pad(n.getMinutes());
  if (!perfil) return;
  if (tk !== renderClock.k) { renderClock.k = tk; $('date').textContent = n.toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
  const { w, open, p } = worked(byDay[tk], true, nowMin());
  $('kWork').textContent = fmt(w);
  $('dot').className = open ? 'on' : '';
  $('stxt').textContent = !loaded ? 'A carregar…' : open ? 'A trabalhar desde ' + hhmm(p[p.length - 1]) : (p.length ? 'Fora do expediente · última saída ' + hhmm(p[p.length - 1]) : 'Nenhuma marcação hoje');
  $('punch').textContent = 'Registar ' + label(p.length, perfil.modalidade).toLowerCase();
  $('punch').disabled = !loaded;
  if (H()) {
    $('lLeft').textContent = 'Valor hoje'; $('kLeft').textContent = eur(value(w, perfil)); $('kLeft').className = 'pos';
    return;
  }
  const left = target(tk, perfil) - w;
  $('lLeft').textContent = left > 0 ? 'Falta para jornada' : 'Horas extra';
  $('kLeft').textContent = left > 0 ? fmt(left) : fmt(-left, true);
  $('kLeft').className = left > 0 ? '' : 'pos';
  $('kOut').textContent = open && left > 0 ? hhmm(nowMin() + left + (p.length === 1 ? perfil.intervalo_min : 0)) : '--:--';
}

function renderDay() {
  const p = byDay[sel] || [], d = parseKey(sel);
  $('dayPick').value = sel; $('dayPick').max = today();
  $('hDay').textContent = sel === today() ? 'Marcações de hoje' : 'Marcações de ' + d.toLocaleDateString('pt-PT', { weekday: 'short', day: 'numeric', month: 'short' });
  $('noPunch').hidden = p.length > 0;
  const ol = $('today');
  if (ol.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  ol.innerHTML = p.map((x, i) => `<li data-id="${esc(x.id)}">
    <span class="tag ${i % 2 ? '' : 'in'}">${label(i, perfil.modalidade)}</span>
    <span class="row"><input type="time" value="${esc(x.hora)}" aria-label="${label(i, perfil.modalidade)}" style="width:130px">${x.editado ? '<span class="ed">editado *</span>' : ''}</span>
    <button class="x" type="button" aria-label="Remover ${label(i, perfil.modalidade)}" data-del="${esc(x.id)}">×</button></li>`).join('');
}

function renderMonth() {
  const k = ym(), tk = today();
  document.body.classList.toggle('hora', H());
  $('mName').textContent = ymName(k);
  const M = monthRows(k, byDay, perfil, tk, nowMin());
  let max = perfil.jornada_min || 480; M.rows.forEach(r => { if (r.w > max) max = r.w; }); max = Math.max(max * 1.1, 60);
  $('sTot').textContent = fmt(M.h);
  $('sDays').textContent = M.d;
  $('lBal').textContent = H() ? 'Valor no mês' : 'Saldo do mês';
  $('sBal').textContent = H() ? eur(M.v) : fmt(M.s, true);
  $('sBal').className = H() ? 'pos' : (M.s < 0 ? 'neg' : M.s > 0 ? 'pos' : '');
  $('bank').textContent = H() ? (temRegras(perfil) ? 'Horas a pagar: ' + fmt(M.hp) + ' · ' + regrasTxt(perfil) : '')
    : 'Banco de horas acumulado: ' + fmt(totalBank(byDay, perfil, tk, nowMin()), true);
  const J = perfil.jornada_min || 480;
  $('bars').innerHTML = M.rows.slice().reverse().map(r => {
    const wd = parseKey(r.k).toLocaleDateString('pt-PT', { weekday: 'short' }).replace('.', '').slice(0, 3);
    const right = H() ? `<em>${r.has ? (r.p !== r.w ? esc(fmt(r.p)) + ' · ' : '') + esc(eur(r.valor)) : ''}</em>`
      : `<em class="${r.saldo < 0 ? 'neg' : r.saldo > 0 ? 'pos' : ''}">${r.saldo != null && (r.has || r.t) ? fmt(r.saldo, true) : ''}</em>`;
    return `<button type="button" role="listitem" class="bar${r.workday ? '' : ' we'}${r.k === sel ? ' sel' : ''}" data-k="${r.k}">
      <span>${pad(r.d)} ${esc(wd)}</span>
      <span class="t"><i class="${!H() && r.w > J ? 'over' : ''}" style="width:${(r.w / max * 100).toFixed(1)}%"></i>${r.t ? `<u style="left:${(r.t / max * 100).toFixed(1)}%"></u>` : ''}</span>
      <b>${r.has ? fmt(r.w) : '—'}</b>${right}</button>`;
  }).join('') || '<p class="empty">Sem dias neste mês.</p>';
  $('mNext').disabled = k >= tk.slice(0, 7);
}

function renderIdent() {
  $('who').textContent = perfil.nome + ' · ' + perfil.empresa_nome;
  $('ident').innerHTML = `<b>${esc(perfil.nome)}</b>${perfil.funcao ? ' · ' + esc(perfil.funcao) : ''}<br>${esc(perfil.empresa_nome)}` +
    (H() ? `<br>${esc(eur(Number(perfil.valor_hora || 0)))} por hora${temRegras(perfil) ? ' · ' + esc(regrasTxt(perfil)) : ''}` : `<br>Jornada de ${esc(fmt(perfil.jornada_min))}`);
}
function renderAll() { renderIdent(); renderClock(); renderDay(); renderMonth(); }

// ---------- arranque ----------
async function startApp() {
  show('vApp'); loaded = false; renderAll();
  try { await loadMarks(); loaded = true; renderAll(); }
  catch (e) { toast('Não foi possível carregar as marcações: ' + errMsg(e)); }
}
async function onSession(session) {
  user = session?.user || null;
  if (!user) { perfil = null; byDay = {}; show('vAuth'); return; }
  const { data, error } = await sb.from('perfis').select('*').eq('id', user.id).maybeSingle();
  if (error) { toast(errMsg(error)); show('vAuth'); return; }
  if (!data) {
    const m = user.user_metadata || {};
    fillFields('su', { ...m, jornada_min: Number(m.jornada_min) || 480, intervalo_min: Number(m.intervalo_min) || 60 });
    show('vSetup'); return;
  }
  perfil = pendente ? { ...data, ...pendente } : data;
  pendente = null;
  startApp();
}

setInterval(() => { renderClock(); if (perfil && new Date().getSeconds() === 0) renderMonth(); }, 1000);
renderClock();
if (!sb) {
  show('vAuth');
  $('inErr').textContent = 'O site ainda não está ligado à base de dados: falta configurar VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (ver README).';
} else {
  let current;
  sb.auth.onAuthStateChange((ev, session) => {
    const id = session?.user?.id || null;
    if (ev === 'TOKEN_REFRESHED' || (ev !== 'SIGNED_OUT' && id === current && perfil)) return;
    current = id;
    setTimeout(() => onSession(session), 0); // fora do callback, como recomenda o supabase-js
  });
}
