# Ponto Certo

Registo de ponto pessoal. Cada funcionário cria a sua conta, preenche os seus dados e os da empresa ou contratante, regista a entrada e a saída, e descarrega o **registo mensal em PDF**, com esses dados, as marcações, os totais e as linhas para assinatura.

- Não há administrador nem envio de emails.
- Cada conta só vê os próprios dados. As regras de acesso estão na base de dados (RLS).
- O botão "Registar" usa a hora do servidor (Lisboa). As marcações adicionadas ou corrigidas à mão ficam marcadas com `*`.
- Todas as alterações às marcações ficam num histórico que a aplicação não deixa editar nem apagar.
- Há duas modalidades: **Jornada** (saldo e banco de horas) e **Por hora** (valor em €).
- A pessoa pode apagar a conta e todos os dados (RGPD).

Tecnologia: HTML + JavaScript (Vite), [Supabase](https://supabase.com) para as contas e a base de dados, jsPDF para o PDF.

## Pôr o site no ar (cerca de 20 minutos, tudo em planos gratuitos)

### 1. Base de dados (Supabase)
1. Crie uma conta em https://supabase.com e um **New project**.
   - **Region:** escolha **Central EU (Frankfurt)** ou **West EU (Ireland)**, para os dados ficarem na UE.
   - Guarde a palavra-passe da base de dados num local seguro.
2. Abra **SQL Editor → New query**, cole todo o conteúdo de `supabase/migrations/001_ponto_certo.sql` e carregue em **Run**. Depois faça o mesmo com `supabase/migrations/002_hora_fechada_minimo.sql` e `supabase/migrations/003_sem_copia_dos_dados.sql` (pela ordem dos números).
3. Abra **Authentication → Sign In / Providers → Email** e **desligue "Confirm email"**. Assim a conta fica ativa logo e o site não envia emails.
4. Em **Project Settings → API**, copie o **Project URL** e a **anon public key**.

### 2. Site (Vercel)
1. Ponha esta pasta num repositório GitHub.
2. Em https://vercel.com → **Add New → Project**, importe o repositório. A Vercel deteta o Vite sozinha.
3. Em **Environment Variables**, adicione:
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = publishable key (`sb_publishable_…`; a antiga «anon public» também serve)
4. Carregue em **Deploy**. O site fica em `https://<nome>.vercel.app`. Pode ligar um domínio próprio em **Settings → Domains**.
5. No Supabase, em **Authentication → URL Configuration**, ponha o endereço do site em **Site URL**.

A *anon key* é pública por natureza: a segurança vem das regras RLS do ficheiro SQL. **Nunca** ponha a *service_role key* no site.

### 3. Antes de usar com dados reais
- A `privacidade.html` já tem o responsável e o contacto preenchidos; convém pedir a revisão a um jurista.
- Como o site não envia emails, quem esquecer a palavra-passe não a recupera sozinho. Quem gere o Supabase pode definir uma nova em **Authentication → Users → (utilizador) → Reset password / Update user**.

## Desenvolvimento

```bash
npm install
cp .env.example .env   # e preencha com os dados do Supabase
npm run dev            # http://localhost:5173
npm test               # testes dos cálculos, do relatório e das regras da base de dados
npm run build          # gera a pasta dist/
```

Os testes da base de dados (`tests/db.test.mjs`) correm o SQL num PostgreSQL em memória (PGlite), com um `auth` que imita o do Supabase. Confirmam que:
- cada conta só vê o que é seu;
- o histórico não pode ser alterado;
- o "Registar" não fica marcado como editado;
- apagar a conta apaga os dados dessa pessoa.

## Estrutura

| Ficheiro | O que é |
|---|---|
| `index.html` | Entrar / Criar conta, ecrã do ponto e janelas "Os meus dados" |
| `privacidade.html` | Política de privacidade |
| `src/main.js` | Lógica do site (sessão, marcações, ecrãs) |
| `src/calc.js` | Cálculo de horas, saldo, banco de horas e valor |
| `src/report.js` | PDF e CSV do mês |
| `src/style.css` | Estilos |
| `supabase/migrations/001_ponto_certo.sql` | Tabelas, regras de acesso, histórico e funções |
| `supabase/migrations/002_hora_fechada_minimo.sql` | Hora fechada (com tolerância) e mínimo de horas por dia, na modalidade por hora |
| `supabase/migrations/003_sem_copia_dos_dados.sql` | Apaga a cópia dos dados do perfil que ficava na conta de acesso |
| `tests/` | Testes automáticos |
