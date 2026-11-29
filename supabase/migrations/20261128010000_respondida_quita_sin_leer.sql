-- Un chat contestado deja de estar "sin leer": si respondemos (desde el CRM, la IA o la app del
-- celular), lo que había escrito el cliente ya se vio. Solo cuenta una respuesta posterior al último
-- mensaje del cliente (los mensajes viejos que llegan tarde no borran lo nuevo).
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
         status               = case when new.direction = 'inbound' then 'open'::public.conversation_status else c.status end
   where c.id = new.conversation_id;

  update public.contacts ct
     set last_message_at = new.created_at
    from public.conversations c
   where c.id = new.conversation_id and ct.id = c.contact_id;
  return new;
end $$;

-- Los que ya estaban contestados (el último mensaje es nuestro) quedan leídos.
update public.conversations c
   set unread_count = 0
 where c.unread_count > 0
   and exists (
     select 1 from public.messages m
      where m.conversation_id = c.id
        and m.direction = 'outbound'
        and (c.last_inbound_at is null or m.created_at >= c.last_inbound_at)
   );
