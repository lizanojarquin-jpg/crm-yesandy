-- Vista previa de la publicación de un hilo de comentarios (texto, portada, tipo, enlace y fecha),
-- para que la vendedora sepa a qué publicación responde el cliente. La llena el servidor.
alter table public.conversations add column if not exists post_preview jsonb;

comment on column public.conversations.post_preview is
  'Publicación del comentario: {texto, imagen (ruta en attachments), tipo, enlace, fecha}. Solo hilos de comentarios.';
