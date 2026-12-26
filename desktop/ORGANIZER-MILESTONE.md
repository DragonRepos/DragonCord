# Organizador local para DragonCord Desktop

El Organizador del escritorio reúne siete adaptaciones locales. Activa cada plugin en DragonStore para abrir sus controles. Son una adaptación del comportamiento útil en Windows, no los módulos Android ni una integración automática con la cuenta de Discord.

- DraftList: borradores escritos manualmente en DragonCord y asociados a una ruta de canal autorizada. No lee ni sustituye los borradores nativos de Discord.
- MessageTags: etiquetas privadas para enlaces completos de mensajes que el usuario pega expresamente. No altera el chat ni muestra etiquetas en mensajes del cliente web.
- MessageReminders y RemindMe: avisos locales asociados a una fecha y, cuando corresponda, un enlace completo de mensaje. El panel calcula los vencimientos mientras DragonCord esté abierto o al volver a abrirlo. No garantiza avisos con la aplicación cerrada y nunca programa envíos ni cambios de cuenta.
- CustomCommands: plantillas de texto local con sustituciones literales de parámetros {1} a {9} y {args}. El usuario puede previsualizar y copiar manualmente. No registra comandos de Discord ni ejecuta código.
- StatusPresets: textos de estado guardados localmente para copiar. No modifica automáticamente el estado de Discord.
- Timezones: reloj local de personas o ubicaciones con nombres y zonas IANA introducidos por el usuario. No consulta la cuenta o ubicación de nadie.

## Arquitectura

1. El proceso principal importa src/plugin-organizer.cjs y persiste únicamente el formato devuelto por normalizeOrganizer. Usar un archivo independiente dentro del perfil propio de la aplicación, por ejemplo organizer.json, sólo con permisos locales según las reglas del entorno. No incluir este archivo en copias de apariencia/plugins ni exponer sus datos a Discord Web. La lectura no debe aceptar más de MAX_BYTES (48 KiB); la escritura debe ser serial y atómica. No sobrescribir datos si la lectura falla sin poder interpretar el formato.
2. Exponer tres métodos de IPC concretos al renderer local existente, nunca al WebContentsView de Discord. Validar sender y frame de igual modo que los demás métodos; para cada llamada, construir desde el proceso principal el contexto {enabled: prefs.plugins.enabled, safeMode: themeDisabled, now: Date.now()}. No aceptar estos tres campos ni idFactory del renderer. El modelo verifica las capacidades de cada acción.
3. Obtener una vista mediante organizerView(rawState, context). Devuelve sólo las secciones activas de los siete plugins, avisos vencidos, cantidad sin ver, próximo vencimiento y relojes formateados. Actualizar al abrir el panel, al recuperar foco y con un intervalo moderado (por ejemplo 30 segundos) mientras la aplicación esté abierta. Las fechas persistidas se comparan con la hora actual, de modo que un aviso vencido durante el cierre reaparece al iniciar.
4. Cambios del panel: changeOrganizer(rawState, action, context) devuelve la nueva estructura validada o lanza un mensaje genérico. Mantener el estado anterior si la persistencia falla. Debe ser el usuario quien pulse guardar, quitar, marcar como visto/hecho, etc. Los elementos se quitan después de confirmar, con el plugin activado. El modo seguro y el restablecimiento de interruptores no borran esos elementos.
5. Previsualizar con organizerText(rawState, request, context). Mostrar el resultado en un textarea sólo lectura; que sea el usuario quien seleccione y copie. No copiar automáticamente, abrir enlaces, enviar ni guardar los parámetros de las plantillas. Para abrir un enlace de una nota o aviso, usar el adaptador existente de rutas de Discord y sólo después de un clic explícito.
6. No mostrar el panel o avisos del complemento en modo seguro. Mantener catálogo y documentación honestos: aprobar el modelo no basta para activar un plugin.

### Objetos de acción (validados por el modelo)

- {type:"draft-save",route,title,text} / {type:"draft-remove",route}.
- {type:"tag-save",route,title,tags:[...]} / {type:"tag-remove",route}.
- {type:"reminder-add",kind:"text"|"message",route?,text,dueAt} (fecha en milisegundos desde Unix); {type:"reminder-seen"|"reminder-done"|"reminder-remove",id}.
- {type:"command-save",name,template} / {type:"command-remove",name}.
- {type:"status-add",title,text}, {type:"status-edit",id,title,text} / {type:"status-remove",id}.
- {type:"timezone-add",name,zone}, {type:"timezone-edit",id,name,zone} / {type:"timezone-remove",id}.
- Solicitudes de texto: {type:"draft",route}, {type:"status",id}, {type:"command",name,args:[...]}.

El modelo puro no ejecuta I/O, temporizadores, notificaciones, credenciales, scraping, llamadas de red, acceso a clipboard o acciones sobre Discord; el proceso local se encarga exclusivamente de archivo y vencimientos. Las pruebas unitarias cubren todos los modelos, serialización, recuperación de vencimientos, DST, validación de rutas, límites de bytes y modo seguro; la prueba de interfaz ejecuta las acciones en un perfil temporal de Electron sin cuenta iniciada.
