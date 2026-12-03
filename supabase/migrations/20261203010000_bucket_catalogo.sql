-- Fotos del catálogo copiadas desde shop.yesandycr.com. WhatsApp no alcanzaba a bajarlas de la
-- tienda (error 131053, "Media upload error"); desde aquí las baja rápido. Son las mismas fotos
-- públicas de la tienda, por eso el bucket es público. Solo el servidor escribe (service role).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalogo', 'catalogo', true, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
