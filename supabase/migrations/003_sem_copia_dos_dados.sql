-- Ponto Certo — apaga a segunda cópia dos dados do perfil que o registo gravava na conta de acesso
-- (auth.users.raw_user_meta_data). Os dados ficam só em public.perfis, onde a pessoa os corrige.
-- Só mexe em contas que já têm perfil. Correr uma vez no SQL Editor do Supabase,
-- depois de publicar a versão do site que deixou de enviar esses dados. Pode correr-se outra vez sem erro.
update auth.users u
set raw_user_meta_data = u.raw_user_meta_data - array[
  'nome','funcao','numero','nif','empresa_nome','empresa_nif','empresa_morada',
  'modalidade','dias_uteis','jornada_min','intervalo_min','valor_hora',
  'minimo_min','hora_fechada','tolerancia_min']
where exists (select 1 from public.perfis p where p.id = u.id)
  and u.raw_user_meta_data is not null;
