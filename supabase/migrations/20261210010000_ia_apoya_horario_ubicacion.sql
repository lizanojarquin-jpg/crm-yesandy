-- La IA contesta horario y ubicación aunque el chat lo atienda una persona (pedido de Allan, 10-dic).
-- No le quita el chat a nadie: contesta, manda el pin y deja una nota al pie para el equipo.

-- Nota interna al pie de un mensaje: la ve el equipo en el CRM, no le llega al cliente.
alter table public.messages add column if not exists nota_interna text;

-- Pin de la tienda (los mismos enlaces que ya mandan las vendedoras). Se edita en Entrenar IA.
insert into public.business_knowledge (key, title, content, sort_order)
values (
  'pin_ubicacion',
  'Pin de ubicación',
  E'📍 Google Maps: https://maps.app.goo.gl/wS5Jv5YGkmf15Bru6\n🚗 Waze: https://waze.com/ul/hd1u1n2hh0',
  (select coalesce(max(sort_order), 0) + 1 from public.business_knowledge)
)
on conflict (key) do nothing;
