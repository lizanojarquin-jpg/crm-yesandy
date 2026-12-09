-- Rol supervisora de ventas (pedido de Allan, 9-dic): ve y maneja todas las conversaciones como
-- administración (responder, tomar, asignar o quitar a quien atiende, editar fichas, liberar para ventas),
-- pero no entrena la IA ni cambia la configuración (conocimiento, ajustes, respuestas rápidas y
-- lecciones siguen siendo solo de administración con private.is_admin()).

alter type public.user_role add value if not exists 'supervisor';

-- Administración o supervisora. Se compara como texto: el valor nuevo del enum no se puede usar
-- dentro de la misma transacción en que se agrega.
create function private.gestiona_ventas() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.active and p.role::text in ('admin', 'supervisor')
  );
$$;
revoke execute on function private.gestiona_ventas() from public, anon;
grant execute on function private.gestiona_ventas() to authenticated;

-- Fichas, etapas y confirmaciones: quien atiende, administración o supervisora.
create or replace function private.atiende_contacto(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.gestiona_ventas())
      or exists (
        select 1 from public.conversations c
        where c.contact_id = cid and c.assigned_to = (select auth.uid())
      );
$$;

-- Conversaciones: la supervisora también asigna, quita y toma aunque las atienda otra persona o la IA.
drop policy "equipo edita sus conversaciones" on public.conversations;
create policy "equipo edita sus conversaciones" on public.conversations
  for update to authenticated
  using (
    (select private.is_active_member())
    and (
      (select private.gestiona_ventas())
      or (not ai_attending and (assigned_to is null or assigned_to = (select auth.uid())))
    )
  )
  with check (
    (select private.is_active_member())
    and (
      (select private.gestiona_ventas())
      or (not ai_attending and (assigned_to is null or assigned_to = (select auth.uid())))
    )
  );

-- El rol se copia de app_metadata (crear-usuarios / script de roles).
create or replace function private.sync_profile_from_auth() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role;
begin
  v_role := case new.raw_app_meta_data ->> 'role'
              when 'admin' then 'admin'::public.user_role
              when 'supervisor' then 'supervisor'::public.user_role
              else 'seller'::public.user_role
            end;
  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    coalesce(new.raw_app_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    v_role
  )
  on conflict (id) do update
    set display_name = excluded.display_name,
        role         = excluded.role;
  return new;
end $$;
