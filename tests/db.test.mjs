// Testa o esquema e as regras de acesso (RLS) num PostgreSQL em memória (PGlite),
// com um "auth" mínimo que imita o do Supabase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = readFileSync(new URL('../supabase/migrations/001_ponto_certo.sql', import.meta.url), 'utf8');
const sql2 = readFileSync(new URL('../supabase/migrations/002_hora_fechada_minimo.sql', import.meta.url), 'utf8');
const sql3 = readFileSync(new URL('../supabase/migrations/003_sem_copia_dos_dados.sql', import.meta.url), 'utf8');
const db = new PGlite();
const A = '22222222-2222-2222-2222-222222222222';
const B = '33333333-3333-3333-3333-333333333333';
const C = '44444444-4444-4444-4444-444444444444';

async function as(uid, q, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return await db.query(q, params); } finally { await db.exec('reset role;'); }
}

test('esquema e regras de acesso', async (t) => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    grant usage on schema public to authenticated, anon;
  `);
  await db.exec(sql);
  await db.exec(sql2);
  await db.exec(sql2); // pode correr-se outra vez sem erro

  await t.test('criar conta cria o perfil com os dados do formulário', async () => {
    await db.query(`insert into auth.users values ($1,'ana@x.pt',$2)`, [A, {
      nome: 'Ana Silva', funcao: 'Rececionista', nif: '123456789', empresa_nome: 'Hotel Mar Lda',
      empresa_nif: '500000000', empresa_morada: 'Rua do Mar 1, Faro', modalidade: 'hora', valor_hora: '9.50', jornada_min: '420' }]);
    await db.query(`insert into auth.users values ($1,'rui@x.pt',$2)`, [B, { nome: 'Rui Costa', empresa_nome: 'Obras SA' }]);
    const p = (await as(A, `select * from perfis`)).rows;
    assert.equal(p.length, 1);
    assert.equal(p[0].empresa_nome, 'Hotel Mar Lda');
    assert.equal(p[0].modalidade, 'hora');
    assert.equal(Number(p[0].valor_hora), 9.5);
    assert.equal(p[0].jornada_min, 420);
    assert.equal(p[0].numero, null);
  });

  await t.test('dados inválidos no registo não impedem a conta; o perfil é preenchido depois', async () => {
    await db.query(`insert into auth.users values ($1,'c@x.pt',$2)`, [C, { nome: '' }]);
    assert.equal((await as(C, `select * from perfis`)).rows.length, 0);
    await assert.rejects(as(C, `select * from registar_ponto()`), /Preencha primeiro/);
    await as(C, `insert into perfis (id, nome, empresa_nome) values ('${C}', 'Carla', 'Café Central')`);
    await assert.rejects(as(C, `insert into perfis (id, nome, empresa_nome) values ('${A}', 'X', 'Y')`), /row-level security|duplicate/);
  });

  await t.test('a cópia dos dados do perfil sai da conta de acesso e o perfil fica', async () => {
    const D = '55555555-5555-5555-5555-555555555555';
    await db.query(`insert into auth.users values ($1,'d@x.pt',$2)`, [D, { nome: 'Dina', nif: '111111111' }]); // sem perfil
    await db.query(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"email_verified": true}' where id=$1`, [A]);
    const antes = (await as(A, `select * from perfis`)).rows;
    await db.exec(sql3);
    await db.exec(sql3); // pode correr-se outra vez sem erro
    const meta = async id => (await db.query(`select raw_user_meta_data m from auth.users where id=$1`, [id])).rows[0].m;
    assert.deepEqual(await meta(A), { email_verified: true });
    assert.deepEqual(await meta(D), { nome: 'Dina', nif: '111111111' });
    assert.deepEqual((await as(A, `select * from perfis`)).rows, antes);
  });

  await t.test('registar ponto usa a hora do servidor e não fica "editado"', async () => {
    const r = await as(A, `select * from registar_ponto()`);
    assert.equal(r.rows[0].editado, false);
    assert.equal(r.rows[0].user_id, A);
    await assert.rejects(as(A, `select * from registar_ponto()`), /neste minuto/);
  });

  await t.test('marcação manual fica "editado" e tudo vai para o histórico', async () => {
    await as(A, `insert into marcacoes (data, hora) values ('2026-12-01', '09:00')`);
    assert.equal((await as(A, `select editado from marcacoes where data='2026-12-01'`)).rows[0].editado, true);
    await as(A, `update marcacoes set hora='09:05' where data='2026-12-01'`);
    await as(A, `delete from marcacoes where data='2026-12-01'`);
    const h = await as(A, `select acao from historico_marcacoes where coalesce(data_nova,data_antiga)='2026-12-01' order by id`);
    assert.deepEqual(h.rows.map(x => x.acao), ['criacao', 'edicao', 'remocao']);
    await assert.rejects(as(A, `delete from historico_marcacoes`), /permission denied/);
    await assert.rejects(as(A, `update historico_marcacoes set acao='edicao'`), /permission denied/);
    await assert.rejects(as(A, `update marcacoes set editado=false`), /permission denied/);
  });

  await t.test('cada pessoa só vê e altera o que é seu', async () => {
    await as(B, `insert into marcacoes (data, hora) values ('2026-12-02', '08:00')`);
    assert.equal((await as(A, `select * from marcacoes where user_id='${B}'`)).rows.length, 0);
    assert.equal((await as(A, `select * from historico_marcacoes where user_id='${B}'`)).rows.length, 0);
    assert.equal((await as(A, `update marcacoes set hora='07:00' where user_id='${B}' returning id`)).rows.length, 0);
    assert.equal((await as(A, `delete from marcacoes where user_id='${B}' returning id`)).rows.length, 0);
    assert.equal((await as(A, `update perfis set nome='X' where id='${B}' returning id`)).rows.length, 0);
    await assert.rejects(as(A, `insert into marcacoes (user_id, data, hora) values ('${B}', '2026-12-03', '08:00')`), /permission denied|row-level security/);
  });

  await t.test('a pessoa altera os seus dados e os da empresa', async () => {
    const r = await as(A, `update perfis set empresa_nome='Hotel Sol Lda', valor_hora=10 where id='${A}' returning empresa_nome`);
    assert.equal(r.rows[0].empresa_nome, 'Hotel Sol Lda');
  });

  await t.test('hora fechada e mínimo: valores por omissão e limites', async () => {
    const d = (await as(A, `select hora_fechada, tolerancia_min, minimo_min from perfis where id='${A}'`)).rows[0];
    assert.deepEqual(d, { hora_fechada: false, tolerancia_min: 15, minimo_min: 0 });
    const r = await as(A, `update perfis set hora_fechada=true, tolerancia_min=10, minimo_min=180 where id='${A}' returning minimo_min`);
    assert.equal(r.rows[0].minimo_min, 180);
    await assert.rejects(as(A, `update perfis set tolerancia_min=60 where id='${A}'`), /check constraint/);
    await assert.rejects(as(A, `update perfis set minimo_min=-1 where id='${A}'`), /check constraint/);
  });

  await t.test('sem sessão não se lê nada', async () => {
    await db.exec(`set role anon;`);
    await assert.rejects(db.query(`select * from marcacoes`), /permission denied/);
    await assert.rejects(db.query(`select * from perfis`), /permission denied/);
    await db.exec(`reset role;`);
  });

  await t.test('apagar a conta apaga os dados dessa pessoa (e só dessa)', async () => {
    await as(B, `select apagar_conta()`);
    assert.equal((await db.query(`select count(*)::int n from auth.users where id=$1`, [B])).rows[0].n, 0);
    assert.equal((await db.query(`select count(*)::int n from marcacoes where user_id=$1`, [A])).rows[0].n > 0, true);
    await db.exec(`set role anon;`);
    await assert.rejects(db.query(`select apagar_conta()`), /permission denied/);
    await db.exec(`reset role;`);
    assert.equal((await db.query(`select count(*)::int n from marcacoes where user_id=$1`, [B])).rows[0].n, 0);
    assert.equal((await db.query(`select count(*)::int n from historico_marcacoes where user_id=$1`, [B])).rows[0].n, 0);
  });
});
