-- Bandeja más rápida y listas «Sin contestar» y «Seguimiento importante» (pedido de Allan, 8-dic).
set lock_timeout = '5s';

-- La red del chat, copiada del canal: así no_respondible() no tiene que consultar otra tabla por cada fila.
alter table public.conversations
  add column if not exists platform             public.channel_platform,
  add column if not exists seguimiento_tipo     text check (seguimiento_tipo in ('promesa', 'casi_venta')),
  add column if not exists seguimiento_motivo   text,
  add column if not exists seguimiento_revisado timestamptz;
comment on column public.conversations.seguimiento_tipo is
  'Seguimiento importante que detectó la IA: promesa (se le debe algo al cliente) o casi_venta. Se borra cuando el equipo escribe.';
comment on column public.conversations.seguimiento_revisado is
  'last_message_at del chat cuando la IA lo revisó (o cuando alguien tocó «Ya lo atendí»).';

create or replace function private.conversacion_plataforma() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select ch.platform into new.platform from public.channel_accounts ch where ch.id = new.channel_account_id;
  return new;
end $$;
drop trigger if exists conversations_plataforma on public.conversations;
create trigger conversations_plataforma before insert or update of channel_account_id on public.conversations
  for each row execute function private.conversacion_plataforma();

update public.conversations c set platform = ch.platform
  from public.channel_accounts ch where ch.id = c.channel_account_id and c.platform is distinct from ch.platform;

-- Mismas reglas que antes. Sin "set search_path" ni consultas adentro, a propósito: así Postgres la integra en
-- la consulta en vez de llamarla fila por fila (el conteo pasó de 9 a 78 ms con la versión anterior).
create or replace function public.no_respondible(c public.conversations) returns text
language sql stable as $$
  select coalesce(
    c.no_respondible_motivo,
    case
      when c.kind <> 'dm' then null
      when c.platform in ('facebook', 'instagram') and coalesce(c.last_inbound_at, '-infinity') <= now() - interval '7 days'
        then 'Pasaron más de 7 días desde el último mensaje del cliente. Meta no deja escribirle hasta que el cliente vuelva a escribir.'
      when c.platform = 'tiktok' and coalesce(c.last_inbound_at, '-infinity') <= now() - interval '24 hours'
        then 'Se venció el plazo para responder este mensaje de TikTok. Se podrá responder cuando el cliente vuelva a escribir.'
    end
  );
$$;

-- Lo último lo escribió el cliente, se le puede responder y no lo está atendiendo la IA. Sin límite de antigüedad.
create or replace function public.sin_contestar(c public.conversations) returns boolean
language sql stable as $$
  select c.status = 'open' and not c.ai_attending
     and c.last_message_at <= c.last_inbound_at + interval '1 second'
     and public.no_respondible(c) is null;
$$;
revoke execute on function public.sin_contestar(public.conversations) from public, anon;
grant execute on function public.sin_contestar(public.conversations) to authenticated, service_role;

-- Chats quietos hace 3 h o más, con mensajes que la IA no ha revisado para «Seguimiento importante».
create or replace function public.revisar_seguimiento(c public.conversations) returns boolean
language sql stable as $$
  select c.status = 'open' and c.kind = 'dm' and not c.ai_attending
     and c.last_message_at < now() - interval '3 hours'
     and c.seguimiento_revisado is distinct from c.last_message_at
     and public.no_respondible(c) is null;
$$;
revoke execute on function public.revisar_seguimiento(public.conversations) from public, anon, authenticated;
grant execute on function public.revisar_seguimiento(public.conversations) to service_role;

-- Igual que antes (20261207010000) y, además, cuando el equipo escribe sale de «Seguimiento importante»
-- (la IA lo vuelve a revisar cuando el chat se queda quieto).
create or replace function private.on_message_inserted() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  atendido boolean := new.direction = 'outbound' and new.sender_type = 'agent';
begin
  update public.conversations c
     set last_message_at      = new.created_at,
         last_message_preview = left(coalesce(new.body, '📎 Adjunto'), 140),
         last_inbound_at      = case when new.direction = 'inbound' then new.created_at else c.last_inbound_at end,
         unread_count         = case
                                  when new.direction = 'inbound' then c.unread_count + 1
                                  when c.last_inbound_at is null or new.created_at >= c.last_inbound_at then 0
                                  else c.unread_count
                                end,
         status               = case when new.direction = 'inbound' then 'open'::public.conversation_status else c.status end,
         no_respondible_motivo = case
                                  when c.last_message_at is null or new.created_at >= c.last_message_at then null
                                  else c.no_respondible_motivo
                                end,
         seguimiento_tipo     = case when atendido and new.created_at >= c.last_message_at then null else c.seguimiento_tipo end,
         seguimiento_motivo   = case when atendido and new.created_at >= c.last_message_at then null else c.seguimiento_motivo end
   where c.id = new.conversation_id;

  update public.contacts ct
     set last_message_at = new.created_at
    from public.conversations c
   where c.id = new.conversation_id and ct.id = c.contact_id;
  return new;
end $$;

insert into public.app_settings (key, value) values ('seguimiento_ultima_revision', '"2000-01-01T00:00:00Z"'::jsonb)
on conflict (key) do nothing;
