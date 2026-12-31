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
   - **Tamaño de la base:** revisar en Project Settings → Infrastructure que no quede en Nano (0,5 GB). Mínimo Micro; con la IA activa y varios celulares, Small (2 GB).
3. **Vercel:** proyecto nuevo en el equipo Pro. Fijar Next.js en `vercel.json`, porque si no Vercel lo toma como "Other".
   - Variables (copiar los nombres de `.env.example`): Supabase, Zernio con su perfil propio y un secreto de webhook nuevo, OpenRouter y claves VAPID nuevas.
   - En `vercel.json`, `regions` va en la misma zona que Supabase (Yesandy: base en us-east-2 → `cle1`; TicoMall: us-west-2 → `pdx1`).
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
   - Roles: `admin` (todo), `supervisor` (supervisora de ventas) y `seller` (vendedora). Para cambiar el rol de alguien sin tocar su PIN:
     `scripts/cambiar-rol.mts "Ventas 4" supervisor`. Ve el cambio al volver a entrar (o en menos de 1 hora).
9. **Asesora IA:** escribir sus instrucciones, catálogo, información del negocio (pagos, horario, envíos) y respuestas rápidas.
   - Cambiar el **«Pin de ubicación»** (Entrenar IA → información del negocio) por los enlaces de Maps y Waze del cliente: la migración `20261210010000` trae los de Yesandy.
   - Encenderla primero en "Solo pruebas".
   - Ojo: "retomar clientes que esperan" usa el horario del negocio; revisarlo en cada copia.
10. **Dominio** (por ejemplo `crm.cliente.com`) y mover el webhook con el script de dominio.
   - **Horario:** se cambia en `src/lib/horario.ts` (días, horas y fechas cerradas) y en los textos de la base: `business_knowledge` («horario») y `quick_replies` («Ubicación y horario»). Revisar que no quede una regla vieja en `ai_lessons`.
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
| **Lo que no se puede responder no estorba:** comentarios borrados o sin acceso, chats de Messenger e Instagram con más de 7 días y fallas definitivas al enviar no salen «Lista para tomar», no cuentan en «Sin leer» ni mandan aviso, y muestran una nota en español con el motivo. Filtro «No se pueden responder». Los comentarios se revisan al llegar y cada 6 h. WhatsApp no entra: después de 24 h se responde con plantilla. Migración `20261207010000`, script `revisar-respondibles.mts`. `resumen-pendientes.mts` da el resumen por vendedora listo para copiar | (ver git log, 7-dic) |

### Bandeja y equipo
| Qué hace | Commit |
|---|---|
| Ventas responde solo lo que toma; audios transcritos; nombre para clientes; respuestas rápidas | b4416cb |
| La IA atiende primero y ventas toma el chat cuando la IA lo pasa | 64011d0 |
| Fotos del catálogo, respuesta a los 30 s y buscador de chats | f87c60a |
| La IA responde a los 60 s (antes 30) para que no se vea automática: `RESPONDER_A_LOS_MS` en `asesora.ts` y `maxDuration` 300 en el webhook | (ver git log, 7-dic) |
| Resumen del día y reclasificación | db4561d |
| "Sin leer" combinable con "Mías"; no marcar como leído el chat de otra persona | a7f0562 |
| Responder un chat lo deja leído y se limpian los viejos (migración `20261128010000`) | 19a0ddc |
| Seleccionar varios chats para marcar leídos, asignar o eliminar | 19a0ddc |
| **Rol supervisora de ventas** (`supervisor`): ve y maneja todos los chats como administración (responder, tomar, asignar o quitar a quien atiende, editar fichas, liberar para ventas, filtrar por vendedora en Bandeja y Seguimiento) y recibe el aviso cuando la IA falla. No entra a Entrenar IA ni a Configuración, no corrige respuestas de la IA, no marca contactos de prueba, no elimina chats ni ve el costo de la IA. Pantalla nueva **Resumen** (administración y supervisión): pendientes ahora y cómo va el día (lo mismo que `resumen-pendientes.mts` y `resumen-dia.mts`, ahora en `src/lib/resumen/`), con «Copiar para WhatsApp» y accesos a los chats y el seguimiento de cada persona. Migración `20261209010000`, script `cambiar-rol.mts` | (ver git log, 9-dic) |
| **La IA apoya a ventas con horario y ubicación:** aunque el chat lo atienda una vendedora (tomado, pasado a ventas o con alguien del equipo escribiendo en las últimas 24 h), si el cliente pregunta el horario o la ubicación la IA contesta a los 60 s con los datos, manda el **pin** (Maps y Waze) e invita a venir con una pregunta de cierre. No toma el chat ni cambia la etapa; si la vendedora escribe antes, no contesta. Deja una **nota al pie del mensaje** (solo la ve el equipo, columna `messages.nota_interna`) y avisa al celular de quien atiende, administración y supervisión. Un filtro de palabras evita gastar IA en los demás mensajes. El pin se edita en Entrenar IA → «Pin de ubicación». Migración `20261210010000`, `src/lib/ia/apoyo.ts`, script `probar-apoyo.mts` | (ver git log, 10-dic) |
| **Vista para computadora:** todo cabe en la pantalla aunque salga la franja de avisos (antes se cortaban el final de la lista y «Cerrar sesión») y cada panel tiene su propia barra para bajar. Los filtros bajan de línea en vez de salirse. Opciones que cada computadora recuerda (cookie `yesandy_vista`, `src/lib/vista.ts`): achicar el menú a solo iconos, esconder la lista o la ficha con un chat abierto, y arrastrar el borde para cambiar el ancho de la lista (doble clic lo deja normal). Archivos: `vista.tsx`, `_bandeja/rejilla.tsx`, `marco.tsx`, `layout.tsx` | (ver git log, 12-dic) |
| **Tres listas en la bandeja:** General, Sin contestar (el cliente escribió de último, sin importar la fecha) y Seguimiento importante (la IA marca promesas sin cumplir y ventas casi cerradas; sale al responder o con «Ya lo atendí»). Migración `20261208010000`, `src/lib/ia/seguimiento.ts`, script `revisar-seguimientos.mts` | (ver git log, 8-dic) |

### Plataforma
| Qué hace | Commit |
|---|---|
| App instalable, avisos al celular con vibración, revisión de seguridad | d6972b9, 45e56f7 |
| Entrenar la IA: práctica, reglas, correcciones e información del negocio | 60424e2 |
| Separación por perfil de Zernio: cuentas y webhook de cada CRM | b43b0d8, 7e9df52 |
| Fotos de productos de la IA servidas desde el bucket público `catalogo` (migración `20261203010000`, script `copiar-fotos-catalogo.mts`); si WhatsApp rechaza una foto, se manda nombre y enlace como texto; el motivo del fallo queda en el mensaje | (ver git log, 3-dic) |
| Modelos de IA nuevos tras el retiro de `gemini-2.5-flash` en OpenRouter | (ver git log, 3-dic) |
| **CRM lento:** el tiempo real ya no recarga con cada cambio. Mensaje nuevo del chat abierto: al instante; lo demás, un refresco cada 10 s; los ✓✓ no recargan (`tiempo-real.tsx`) | (ver git log, 3-dic) |
| **Enviar sin esperar:** el texto sale por `/api/enviar` y la caja queda libre al instante (`salientes.ts`); si falla, queda con Reintentar aunque se cambie de chat. Sin precarga de enlaces, el celular no carga la lista con un chat abierto y `no_respondible()` ya no consulta otra tabla por fila | (ver git log, 8-dic) |
| **Menos peso en la bandeja:** 60 chats por página (antes 150, 670 KB por carga), sin precarga de Avisos ni del botón de volver, servidor en la misma región que la base (`vercel.json`) e índices nuevos. Migración `20261217190000` | (ver git log, 17-dic) |
| **Reintento de fotos y audios:** si la foto ya salió y el celular no se enteró, al reintentar se da por enviada y siguen las que faltan (antes fallaba sin fin con «Idempotency-Key was already used»). Si WhatsApp no confirma la entrega, avisa y deja mandarla de nuevo. Prueba sin enviar nada: `scripts/prueba-reintento.mts` | (ver git log, 17-dic) |
| **IA más barata:** las instrucciones fijas van en caché (`cache_control`); un modelo gratis (`OPENROUTER_MODEL_GRATIS`, "ninguno" lo apaga) contesta primero si no hay fotos y, si se satura o se enreda, sigue el pagado; el clasificador ya no revisa los mensajes de la IA; cada registro dice qué modelo contestó. Pruebas: de $0,033 a $0,009 en los 12 casos | 70d62c3 |
| **IA de DeepSeek:** la asesora usa `deepseek/deepseek-v4.1-flash-1017` con Gemini 3 Flash y GPT-4.1 Mini de respaldo; si contesta vacío, repite el siguiente modelo. Toda llamada pide el proveedor más barato que no guarde datos (`provider: {sort: "price", data_collection: "deny"}`). El modelo gratis queda apagado salvo que se configure. Pruebas: de $0,033 (Gemini sin caché) a $0,003 en los 13 casos, con la misma calidad | 0a994a4 |
| **«La IA no llegó a una respuesta»:** si un modelo contesta texto suelto o no para de buscar, sigue el de respaldo en vez de insistir con el mismo; el registro dice en qué se enredó. Prueba sin gasto: `scripts/prueba-enredo.mts` | (ver git log, 8-dic) |
| Al retomar a un cliente que espera, la IA ya no dice "te envío opciones" (en ese mensaje no van fotos) y el registro dice qué modelo contestó | (ver git log, 4-dic) |
| `scripts/reactivar-chats.mts`: tras una caída de la IA, escribe a los clientes que llevan 4 h o más esperando (dentro de las 24 h de Meta, los más viejos primero) y reparte todo a la vendedora con menos carga. `scripts/repartir-chats.mts` solo reparte | (ver git log, 4-dic) |
| **Resumen diario en el CRM:** desde las 8:00 el primer mensaje que llega guarda el resumen de pendientes en `app_settings` (30 días) y se lee en la pantalla Resumen. No depende de una PC encendida ni necesita migración (`src/lib/resumen/diario.ts`) | (ver git log, 17-dic) |
| **Horario en un solo archivo** (`src/lib/horario.ts`): lo usan la IA, retomar clientes y el resumen; acepta días cerrados y dice bien cuándo se abre | (ver git log, 31-dic) |

---

## 3. Trampas ya conocidas (para no volver a caer)

- **Base en Nano (0,5 GB):** se queda sin memoria, usa el disco como memoria y todo se pone lento aunque las consultas estén bien (17-dic: la bandeja tardó 37 s). Se ve en `/customer/v1/privileged/metrics`: `MemTotal` de unos 450 MB y casi todo el swap usado. Se arregla subiendo el tamaño, no con código (Yesandy pasó a Small el 17-dic: la espera de disco bajó a 0,1 %).
- **Scripts masivos** (disculpas, reactivar, repartir): correrlos fuera de las horas fuertes; compiten con el equipo por la misma base.
- **Llaves contra envíos dobles (Zernio):** solo se guardan 24 h las de envíos que salieron bien (o un 502 de WhatsApp). Los enlaces firmados cambian en cada intento, por eso un reintento da 422 `idempotency_key_reused`: con una llave por archivo significa «ya salió», no es una falla.
- **Precarga de `<Link>`:** cada `refresh()` vuelve a pedir todos los enlaces visibles (unas 30 cargas por refresco). En listas que se refrescan solas, `prefetch={false}`.
- **Las acciones de Next van de una en una por celular:** lo que no debe esperar (enviar texto) va por una ruta, y lo lento dentro de una acción va en `after()`.
- **Campos calculados en SQL:** con `set search_path` o una subconsulta adentro, Postgres los ejecuta fila por fila. Dejarlos sin eso para que los integre en la consulta.
- **Facebook manda `""` como id de la publicación** en los comentarios. Usar `||` y no `??`, o todos los comentarios de una persona quedan en un hilo sin publicación.
- **WhatsApp rechaza el audio M4A del navegador** (error 131053): convertirlo a OGG/Opus.
- **WhatsApp en coexistencia no manda "visto"** por la API: el estado de leído lo maneja la app del celular. "Escribiendo" sí marca leído.
- **Las fotos de Facebook e Instagram caducan en unos días:** copiarlas al almacenamiento propio.
- **Videos:** 16 MB en WhatsApp y 25 MB en Messenger e Instagram. TikTok no recibe videos por mensaje.
- **OpenRouter retira modelos** (p. ej. `google/gemini-2.5-flash`, dic-2026, da 404) y sin saldo responde 402 aunque la clave tenga límite semanal libre. Si "falla la IA": revisar saldo en openrouter.ai/settings/credits y que los modelos del código sigan en openrouter.ai/models.
- **OpenRouter también tiene un tope semanal por espacio de trabajo** (aparte del saldo y del límite de la clave). En Yesandy era de $5 por semana y la IA dejó de contestar 17 horas (3 y 4 de diciembre) aunque quedaba saldo. Para revisarlo sin gastar: `GET https://openrouter.ai/api/v1/key` y mirar `effective_budget.remaining_usd`. Con la IA a full y sin caché, Yesandy gastaba más de $1 por día; el 4-dic se subió a $10 por semana junto con el ahorro de la caché y el modelo gratis. Ojo: ese espacio de trabajo (LAOFI) lo comparten todas sus claves.
- **DeepSeek a veces no usa las herramientas** aunque sean obligatorias. Del 4 al 8 de diciembre dejó 70 mensajes de clientes sin respuesta, porque el código insistía con el mismo modelo. Siempre pasar al de respaldo.
- **Si el modelo principal falla, OpenRouter pasa al de respaldo sin avisar.** Del 1 al 3 de diciembre la asesora usó `gpt-4.1-mini` (4 veces más caro) porque el principal ya no existía. Revisar en openrouter.ai/activity qué modelo gasta, y en los registros de la IA (`modelo: …`).
- **Gemini en OpenRouter no guarda caché solo:** hay que marcar el texto fijo del sistema con `cache_control: {type: "ephemeral"}` y dejar lo que cambia (hora, canal, cliente) en otra parte, después. Con eso la entrada cuesta una décima parte.
- **Modelos gratis de OpenRouter:** Gemma 4 gratis casi siempre está saturado (429). Nemotron 3.5 Super VL contesta bien pero tarda unos 8 s y a veces no usa la herramienta. Los proveedores gratis pueden guardar lo que se les manda: por eso las fotos de clientes (comprobantes) no van al gratis. Límite: 1.000 pedidos gratis por día con $10 o más de créditos comprados. Con DeepSeek tan barato, el gratis ya no compensa.
- **El mismo modelo cuesta distinto según el proveedor:** DeepSeek V4.1 Flash costó de $0,0003 a $0,0008 por respuesta según quién lo sirviera, y $0,00004 con `sort: "price"` y caché. Pedir siempre el más barato y que no guarde datos.
- **Probar modelos nuevos con `scripts/probar-asesora.mts`** (13 casos, no envía nada): con `OPENROUTER_MODEL_ASESORA=<modelo>` en la terminal. Qwen 3.7 Flash y GLM 5.3 Flash fallaron con las herramientas; DeepSeek V4.1 Flash pasó todo.
- **Un anuncio puede traer varias fotos con el mismo id** (creatividad dinámica). Si la miniatura se guarda por id de anuncio, todos los chats muestran la primera foto que llegó. Guardarla por foto (TicoMall 58530b6, `guardarMiniatura` en `extras.ts`) y corregir lo viejo con `scripts/corregir-fotos-anuncios.mts`.
- **WhatsApp no logra bajar fotos de tiendas en hosting compartido** (Hostinger): error 131053 «Media upload error… did not respond back in time». El fallo llega después por webhook (message.failed), así que el envío parece bueno. Enviar las fotos desde Supabase Storage y tener respaldo en texto.
- **Tiempo real que recarga con cada cambio:** con la IA activa son cientos de mensajes y estados de entrega por hora. Yesandy llegó a 4.600 recargas en 30 min desde 5 o 6 celulares y todo se puso lento. Escuchar solo mensajes nuevos y juntar los refrescos (ver `tiempo-real.tsx`). Para medirlo: `npx.cmd vercel@latest logs requests --since 1h --json` y contar los `.rsc`.
- **Comentario de Facebook con error 100, subcódigo 33:** la publicación se borró o es de otra página o anuncio; no se puede leer ni responder desde la API. Se responde desde Meta Business Suite.
- **Saber si un comentario todavía se puede responder, sin escribirle:** `GET /inbox/comments/{post}?commentId={comentario}&limit=1`. Error 100 con subcódigo 33 o «nonexisting field (comments)» = ya no se puede. El campo `canReply` de Zernio sale `true` aunque no sea seguro.
- **Instagram en vivo** no da imagen ni texto de la transmisión. A veces TikTok bloquea la descarga de la portada (403).
- **Respuestas desde la app de Meta Business Suite** pueden quitarle el control del chat a Zernio. Con el paso 6 hecho, Zernio lo recupera solo.
- **`h-dvh` dentro de algo con una franja arriba:** la pantalla queda más alta que la ventana y se corta lo de abajo. Fijar el alto en el contenedor de afuera (`md:h-dvh`) y adentro usar una rejilla `auto / minmax(0,1fr)` con `min-h-0`, para que cada panel baje por su cuenta.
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
| Rol supervisora de ventas y pantalla Resumen (9-dic) | ✅ (Ventas 4) | ⏳ evaluar (código, migración `20261209010000` y `cambiar-rol.mts`) |
| Lo que no se puede responder no cuenta ni se ofrece para tomar, con nota del motivo (7-dic) | ✅ | ⏳ pendiente |
| IA más barata: caché, DeepSeek con proveedor más barato y clasificador sin mensajes de la IA (4-dic) | ✅ | ⏳ pendiente (comparte el tope de OpenRouter si usa la misma cuenta) |
| Tres listas en la bandeja y envío sin esperar (8-dic, migración `20261208010000`) | ✅ | ⏳ pendiente |
| La IA contesta horario y ubicación (con pin) en chats de vendedoras, con nota al pie y aviso (10-dic, migración `20261210010000`) | ✅ | ⏳ pendiente (cambiar el pin por el de TicoMall) |
| La IA pasa al modelo de respaldo si el principal se enreda (8-dic) | ✅ | ⏳ pendiente (necesario si usa DeepSeek) |
| Vista para computadora: nada cortado, esconder menú, lista y ficha, ancho de la lista (12-dic) | ✅ | ⏳ pendiente (solo código, sin migración) |
| Bandeja más liviana, región junto a la base e índices (17-dic, migración `20261217190000`) | ✅ | ⏳ pendiente (su región es `pdx1`; revisar el tamaño de su base) |
| Reintento de fotos y audios sin falla ni repetidos (17-dic) | ✅ | ⏳ pendiente (solo código, sin migración) |
| Resumen diario guardado en la pantalla Resumen (17-dic) | ✅ | ⏳ pendiente (necesita la pantalla Resumen) |
| La IA encuentra un jean por su código (26-13315A) además del nombre (TicoMall ad6eb1b) | ⏳ pendiente | ✅ |
| Horario en un solo archivo, con días cerrados (31-dic) | ✅ | ⏳ pendiente (poner el horario de TicoMall) |
| Instrucciones de la IA con el estilo del dueño: ejemplos reales de sus respuestas, contesta el dato primero (TicoMall ad6eb1b). Para cada cliente nuevo: revisar sus chats contestados a mano y sacar de ahí los ejemplos | ⏳ hacer con los chats de Yesandy | ✅ |

Las dos últimas nacieron en TicoMall. Si sirven para todos, conviene traerlas a esta base.
