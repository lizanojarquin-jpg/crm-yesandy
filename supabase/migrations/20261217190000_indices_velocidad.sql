-- Índices para la bandeja y el chat (CRM lento, 17-dic). Solo agrega índices: no cambia datos.
set lock_timeout = '5s';

-- La lista ordena con "nulls last": el índice anterior no servía para ese orden y se leía la tabla completa.
create index if not exists conversations_bandeja_idx
  on public.conversations (status, last_message_at desc nulls last, id);

-- Cada chat abierto busca su traspaso sin tomar y las etapas que la IA sacó de sus mensajes.
create index if not exists ai_handoffs_conversacion_idx
  on public.ai_handoffs (conversation_id, created_at desc) where taken_by is null;
create index if not exists stage_events_evidencia_idx
  on public.stage_events (evidence_message_id) where evidence_message_id is not null;
