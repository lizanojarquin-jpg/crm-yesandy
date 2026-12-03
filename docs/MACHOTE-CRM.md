# Machote del CRM multicanal (base: CRM Yesandy)

Este CRM es la **plantilla madre**. Cada CRM nuevo que se venda empieza como copia de este repositorio
(como se hizo con TicoMall) y sigue esta guía. Cada corrección o mejora nueva se anota aquí, con su commit,
para llevarla a los demás CRM.

- Yesandy: `C:\Users\Usuario\Documents\CRM YESANDY` · https://crm.yesandycr.com · GitHub `lizanojarquin-jpg/crm-yesandy`
- TicoMall: `C:\Users\Usuario\Documents\CRM TICOMALL` · https://crm-ticomall.vercel.app · GitHub `lizanojarquin-jpg/crm-ticomall`

---

## 1. Lista para montar un CRM nuevo (una vez por cliente)

Lo que se hace fuera del código. Lo de Meta y WhatsApp lo hace el dueño de la página con su cuenta.

1. **Copia del código:** copiar este repo a una carpeta nueva, cambiar nombre, colores, íconos y quitar los datos de Yesandy
   (dirección, SINPE, horario, catálogo). Repo privado nuevo en GitHub, sin claves.
2. **Supabase:** proyecto nuevo en la organización Pro. Cargar las migraciones con
   `npx.cmd supabase db push --remote --yes`.
   - Los proyectos nuevos de Supabase ya no dan permisos de tabla a `authenticated` ni `service_role`.
     Hay que agregar las dos migraciones de permisos que tiene TicoMall
     (`20261127020000_permisos_proyecto_nuevo.sql` y `20261127020100_permisos_por_columna.sql`).
   - Apagar el registro público. El bucket `attachments` debe ser privado.
3. **Vercel:** proyecto nuevo en el equipo Pro. Fijar Next.js en `vercel.json`, porque si no Vercel lo toma como "Other".
   - Variables (copiar los nombres de `.env.example`): Supabase, Zernio con su perfil propio y un secreto de webhook nuevo, OpenRouter y claves VAPID nuevas.
4. **Zernio:**
   - Un **perfil propio** por negocio. El perfil "Default" es solo de Yesandy. Ponerlo en `ZERNIO_PROFILE_ID`.
   - Un **webhook propio filtrado por ese perfil** (`profileIds`), para que cada CRM reciba solo sus eventos.
5. **Conectar cuentas** desde Configuración del CRM: Facebook, Instagram y TikTok.
   - WhatsApp va en **coexistencia**: el número tiene que estar en la app WhatsApp Business y sigue funcionando en el celular.
6. **Meta, enrutamiento de conversaciones (obligatorio):** sin esto, los chats de Messenger o Instagram dan el error
   «controlled by another receiver» (subcódigo 2018300, código 27) y no se pueden responder desde el CRM.
   - Entrar a Facebook **como la página** (desde el perfil personal la opción no aparece).
   - Abrir `facebook.com/settings?tab=msgr_conversation_routing` y poner **Zernio como app predeterminada** de Messenger.
   - Hacer lo mismo en `facebook.com/settings?tab=ig_conversation_routing` para Instagram.
   - Activar que la app pueda tomar el control de las conversaciones, si aparece la opción.
7. **Meta:** apagar las respuestas automáticas de la página antes de encender la IA, para que no contesten dos.
8. **Usuarios:** `npm run crear-usuarios`. Los PIN los pone el dueño, nunca se guardan en el código.
9. **Asesora IA:** escribir sus instrucciones, catálogo, información del negocio (pagos, horario, envíos) y respuestas rápidas.
   - Encenderla primero en "Solo pruebas".
   - Ojo: "retomar clientes que esperan" usa el horario del negocio; revisarlo en cada copia.
10. **Dominio** (por ejemplo `crm.cliente.com`) y mover el webhook con el script de dominio.
11. **Datos viejos:** con las cuentas conectadas, correr `scripts/completar-publicaciones.mts` para la vista previa de los comentarios.

---

## 2. Correcciones y mejoras (con su commit en Yesandy)

Para llevar una a otro CRM: ver el commit (`git show <commit>`), copiar el cambio y aplicar su migración si tiene.

### Mensajes y canales
| Qué hace | Commit |
|---|---|
| Guarda los mensajes enviados desde el celular que solo llegan como aviso de entrega | f11eb8a |
| Varias fotos a la vez y audios desde el chat | a3bfca8 |
| Notas de voz que WhatsApp acepta (OGG/Opus), "visto" y "escribiendo", cámara, retomar a las 18 h | 412d18f |
| iPhone: fotos, audio MP3 de respaldo y revisión del celular | c1fa168 |
| Hasta 30 fotos, máxima compatibilidad en iPhone, vista por vendedora | 37a545b |
| Mensajes citados y ubicaciones en el chat | d9627b2, 5d1153d |
| Anuncio de origen (Click to WhatsApp, Messenger, Instagram) | 229e0b6 |
| Los cortes de internet no tumban el chat; aviso claro de las 24 h de WhatsApp | a7fb824 |
| Videos desde la galería o grabados, achicados a 16 MB (WhatsApp) y 25 MB (Messenger e Instagram) | 19a0ddc |
| "Abrir con…" para elegir la app de mapas de una ubicación | 19a0ddc |
| Aviso en español cuando Meta no deja responder un chat (ver paso 6 de la lista) | 40a407b |

### Comentarios
| Qué hace | Commit |
|---|---|
| Comentarios de Facebook que no se podían responder: Facebook manda vacío el id de la publicación. Script `reparar-comentarios.mts` | 19a0ddc |
| Enlace directo al comentario en la red social | 19a0ddc |
| **Vista previa de la publicación** arriba del chat (portada, texto y fecha). Migración `20261201010000`, script `completar-publicaciones.mts` | b12de9d |
| Aviso claro cuando un comentario no se puede responder (publicación borrada o sin acceso, error 100/33; comentarios cerrados; conexión vieja) y cada falla queda en los registros de Vercel ("enviar falló") | (ver git log, 3-dic) |

### Bandeja y equipo
| Qué hace | Commit |
|---|---|
| Ventas responde solo lo que toma; audios transcritos; nombre para clientes; respuestas rápidas | b4416cb |
| La IA atiende primero y ventas toma el chat cuando la IA lo pasa | 64011d0 |
| Fotos del catálogo, respuesta a los 30 s y buscador de chats | f87c60a |
| Resumen del día y reclasificación | db4561d |
| "Sin leer" combinable con "Mías"; no marcar como leído el chat de otra persona | a7f0562 |
| Responder un chat lo deja leído y se limpian los viejos (migración `20261128010000`) | 19a0ddc |
| Seleccionar varios chats para marcar leídos, asignar o eliminar | 19a0ddc |

### Plataforma
| Qué hace | Commit |
|---|---|
| App instalable, avisos al celular con vibración, revisión de seguridad | d6972b9, 45e56f7 |
| Entrenar la IA: práctica, reglas, correcciones e información del negocio | 60424e2 |
| Separación por perfil de Zernio: cuentas y webhook de cada CRM | b43b0d8, 7e9df52 |
| Fotos de productos de la IA servidas desde el bucket público `catalogo` (migración `20261203010000`, script `copiar-fotos-catalogo.mts`); si WhatsApp rechaza una foto, se manda nombre y enlace como texto; el motivo del fallo queda en el mensaje | (ver git log, 3-dic) |
| Modelos de IA nuevos tras el retiro de `gemini-2.5-flash` en OpenRouter | (ver git log, 3-dic) |
| **CRM lento:** el tiempo real ya no recarga con cada cambio. Mensaje nuevo del chat abierto: al instante; lo demás, un refresco cada 10 s; los ✓✓ no recargan (`tiempo-real.tsx`) | (ver git log, 3-dic) |

---

## 3. Trampas ya conocidas (para no volver a caer)

- **Facebook manda `""` como id de la publicación** en los comentarios. Usar `||` y no `??`, o todos los comentarios de una persona quedan en un hilo sin publicación.
- **WhatsApp rechaza el audio M4A del navegador** (error 131053): convertirlo a OGG/Opus.
- **WhatsApp en coexistencia no manda "visto"** por la API: el estado de leído lo maneja la app del celular. "Escribiendo" sí marca leído.
- **Las fotos de Facebook e Instagram caducan en unos días:** copiarlas al almacenamiento propio.
- **Videos:** 16 MB en WhatsApp y 25 MB en Messenger e Instagram. TikTok no recibe videos por mensaje.
- **OpenRouter retira modelos** (p. ej. `google/gemini-2.5-flash`, dic-2026, da 404) y sin saldo responde 402 aunque la clave tenga límite semanal libre. Si "falla la IA": revisar saldo en openrouter.ai/settings/credits y que los modelos del código sigan en openrouter.ai/models.
- **Un anuncio puede traer varias fotos con el mismo id** (creatividad dinámica). Si la miniatura se guarda por id de anuncio, todos los chats muestran la primera foto que llegó. Guardarla por foto (TicoMall 58530b6, `guardarMiniatura` en `extras.ts`) y corregir lo viejo con `scripts/corregir-fotos-anuncios.mts`.
- **WhatsApp no logra bajar fotos de tiendas en hosting compartido** (Hostinger): error 131053 «Media upload error… did not respond back in time». El fallo llega después por webhook (message.failed), así que el envío parece bueno. Enviar las fotos desde Supabase Storage y tener respaldo en texto.
- **Tiempo real que recarga con cada cambio:** con la IA activa son cientos de mensajes y estados de entrega por hora. Yesandy llegó a 4.600 recargas en 30 min desde 5 o 6 celulares y todo se puso lento. Escuchar solo mensajes nuevos y juntar los refrescos (ver `tiempo-real.tsx`). Para medirlo: `npx.cmd vercel@latest logs requests --since 1h --json` y contar los `.rsc`.
- **Comentario de Facebook con error 100, subcódigo 33:** la publicación se borró o es de otra página o anuncio; no se puede leer ni responder desde la API. Se responde desde Meta Business Suite.
- **Instagram en vivo** no da imagen ni texto de la transmisión. A veces TikTok bloquea la descarga de la portada (403).
- **Respuestas desde la app de Meta Business Suite** pueden quitarle el control del chat a Zernio. Con el paso 6 hecho, Zernio lo recupera solo.
- **PowerShell en esta PC:** usar `npx.cmd`. No editar código con `Get-Content`/`Set-Content`, porque rompe las tildes.
- **Login con PIN de 6 dígitos:** Supabase limita los intentos. Si un cliente pide más seguridad, pasar a contraseñas largas.

---

## 4. Qué tiene cada CRM

| Mejora | Yesandy | TicoMall |
|---|---|---|
| Todo hasta 19a0ddc (28-nov) | ✅ | ✅ (vino en la copia) |
| Webhook filtrado por perfil (7e9df52) | ✅ | ✅ (se montó así) |
| Aviso de Meta en español (40a407b) | ✅ | ✅ 1-dic |
| Vista previa de la publicación (b12de9d) | ✅ | ✅ 1-dic (código, migración y script) |
| Enrutamiento de Meta: Zernio predeterminado (paso 6) | ✅ 1-dic | ⏳ pendiente (lo hace Allan como la página de TicoMall) |
| IA toma el control de los chats que el equipo puso al día (TicoMall 18a4134) | ⏳ evaluar | ✅ |
| Etiquetas para separar y dar seguimiento (TicoMall a971d34) | ⏳ evaluar | ✅ |
| Foto real del anuncio cuando un anuncio trae varias fotos (TicoMall 58530b6) | ⏳ pendiente (traer el cambio y correr el script) | ✅ |
| Fotos de la IA desde el bucket `catalogo` y respaldo en texto (3-dic) | ✅ | ⏳ pendiente (revisar si sus fotos de /catalogo-foto también fallan) |
| CRM más rápido: tiempo real sin recargas de más (3-dic) | ✅ | ⏳ pendiente (mismo cambio en `tiempo-real.tsx` y `shell.tsx`) |
| Avisos claros al fallar la respuesta a un comentario (3-dic) | ✅ | ⏳ pendiente |
| La IA encuentra un jean por su código (26-13315A) además del nombre (TicoMall ad6eb1b) | ⏳ pendiente | ✅ |
| Instrucciones de la IA con el estilo del dueño: ejemplos reales de sus respuestas, contesta el dato primero (TicoMall ad6eb1b). Para cada cliente nuevo: revisar sus chats contestados a mano y sacar de ahí los ejemplos | ⏳ hacer con los chats de Yesandy | ✅ |

Las dos últimas nacieron en TicoMall. Si sirven para todos, conviene traerlas a esta base.
