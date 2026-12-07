-- Chats y comentarios que no se pueden responder desde el CRM: no se ofrecen para tomar, no cuentan
-- como pendientes y muestran en español por qué (pedido de Allan, 7-dic).
set lock_timeout = '5s';

-- Motivo que detecta el servidor (publicación borrada, la red rechazó la respuesta…). El equipo no lo edita.
alter table public.conversations add column if not exists no_respondible_motivo text;
comment on column public.conversations.no_respondible_motivo is
  'Por qué no se puede responder, en español. Lo pone el servidor y se borra solo con un mensaje nuevo.';

-- Campo calculado (se lee y se filtra como una columna): motivo guardado o plazo de Meta vencido.
-- Mismas reglas que src/lib/inbox/ventana.ts. WhatsApp no entra: después de 24 h se responde con plantilla.
create or replace function public.no_respondible(c public.conversations) returns text
language sql stable set search_path = '' as $$
  select coalesce(
    c.no_respondible_motivo,
    case when c.kind = 'dm' then (
      select case
        when ch.platform in ('facebook', 'instagram') and coalesce(c.last_inbound_at, '-infinity') <= now() - interval '7 days'
          then 'Pasaron más de 7 días desde el último mensaje del cliente. Meta no deja escribirle hasta que el cliente vuelva a escribir.'
        when ch.platform = 'tiktok' and coalesce(c.last_inbound_at, '-infinity') <= now() - interval '24 hours'
          then 'Se venció el plazo para responder este mensaje de TikTok. Se podrá responder cuando el cliente vuelva a escribir.'
      end
      from public.channel_accounts ch where ch.id = c.channel_account_id
    ) end
  );
$$;
revoke execute on function public.no_respondible(public.conversations) from public, anon;
grant execute on function public.no_respondible(public.conversations) to authenticated, service_role;

-- Igual que antes (20261128010000) y, además, un mensaje nuevo borra el motivo guardado.
create or replace function private.on_message_inserted() returns trigger
language plpgsql security definer set search_path = '' as $$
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
                                end
   where c.id = new.conversation_id;

  update public.contacts ct
     set last_message_at = new.created_at
    from public.conversations c
   where c.id = new.conversation_id and ct.id = c.contact_id;
  return new;
end $$;

-- Control de la revisión periódica de comentarios.
insert into public.app_settings (key, value) values ('comentarios_ultima_revision', '"2000-01-01T00:00:00Z"'::jsonb)
on conflict (key) do nothing;
