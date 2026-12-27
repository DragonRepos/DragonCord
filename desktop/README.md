# DragonCord para Windows

DragonCord es un proyecto no oficial. En Windows tienes dos opciones: el gestor con Discord Web en una sesión separada y un [centro nativo opcional](NATIVE-PATCH.md) en los Ajustes de usuario de Discord normal o Canary compatible. El complemento solo se aplica con confirmación; no cambia tu sesión ni la distribución de Android.

## Instalar y entrar

1. Desde [Releases](https://github.com/DragonRepos/DragonCord/releases), descarga el instalador Windows x64 o la edición portátil de la versión elegida cuando estén disponibles.
2. Para usar Discord instalado, pulsa **Configurar Discord nativo** y sigue los pasos del gestor. Para la vía web separada, pulsa **Discord Web** en Inicio. La barra superior mostrará **https://discord.com**.
3. Inicia sesión en la pantalla oficial, igual que en un navegador. Puedes usar el QR de Discord o el flujo que muestre Discord Web. Si un método externo no está disponible en la sesión integrada, usa la aplicación oficial o el botón **Abrir Discord en navegador**.
4. Abre **Studio**, elige una paleta y pulsa **Guardar apariencia**. Los cambios de Discord solo se aplican si **Aplicar paleta en Discord Web** está activado.

Los accesos de DragonDock son **Inicio**, **Chat**, **Voz**, **Perfiles**, **Studio**, **Plugins**, **Centro** y **Organizador**. Chats, envío de mensajes, llamadas, cámara, participantes y perfiles siguen funcionando a través de Discord Web. Para ver tus contactos, abre **Perfiles → Amigos**. Para llamar, usa los controles que muestra Discord y acepta el permiso de micrófono o cámara cuando el sistema lo pida. La reproducción de audio y los dispositivos también dependen de la configuración de Windows.

## Plugins, apariencia y mantenimiento

- **Plugins → DragonStore**: busca los 362 plugins integrados de Android por nombre, categoría o compatibilidad. «Para PC» contiene solo las adaptaciones implementadas en esta edición; «Pendientes» y «No compatibles» son inventario y no se pueden activar. El registro no instala ni ejecuta plugins Android, externos, paquetes Vendetta, JavaScript o CSS pegados.
- Los **plugins de Discord Web** usan cambios visuales reversibles sobre la interfaz disponible. No se aplican al login ni a otras rutas desconocidas. Si Discord modifica sus selectores, algunos efectos pueden dejar de verse sin alterar la sesión. Las herramientas de texto funcionan únicamente con lo que introduces explícitamente y no envían nada.
- **Centro → DragonThemes** incluye las paletas locales; activa ThemeLibrary para desbloquear las once adaptadas de Android, y QuickThemeSwitcher para elegir desde la barra. **Fuentes** permite usar seis familias locales con alternativas del sistema. **Studio** sigue sirviendo para editar tus colores y bordes.
- **DragonBoost** mide el tiempo desde el inicio del módulo principal hasta cargar la interfaz, y el de la última navegación de Discord Web que terminó. No mide la velocidad de inicio de sesión, RAM ni FPS. **DragonGuard** muestra el aislamiento y los permisos de esta sesión.
- **DragonRecovery** pausa complementos y estilos web, sin modificar la sesión. Puedes restablecer las activaciones y opciones conservando las notas y enlaces guardados. La copia de ajustes exporta/importa solo apariencia y activaciones/opciones compatibles en JSON: no incluye rutas, notas, credenciales ni datos de Discord.
- **Organizador** incorpora borradores manuales por canal, recordatorios persistentes, etiquetas privadas de enlaces, plantillas de comandos, estados de texto para copiar y relojes mundiales. Los datos se guardan en un archivo local separado de 48 KiB. Los avisos vencidos aparecen al volver a abrir DragonCord; no hay envíos automáticos ni notificaciones con la aplicación cerrada. Lee [la guía del organizador](ORGANIZER-MILESTONE.md).
- Mira [el mapa de compatibilidad](MOBILE-PARITY.md) para saber qué no se puede portar directamente y qué queda pendiente.

No incluye sincronización entre PC y móvil, reemplazo de controles de Discord, notificaciones de escritorio ni compartir pantalla en esta edición. Los enlaces a ventanas externas se bloquean en el espacio integrado. Cambiar a **Amigos** o recargar Discord en el menú superior vuelve a cargar la página; hazlo fuera de una llamada si quieres evitar interrupciones.

## Privacidad y vuelta al aspecto oficial

- El acceso a Discord se produce solo en su sitio oficial. La interfaz de DragonCord no recoge ni exporta contraseña, token, mensajes o perfil. El inicio de sesión permanece en una partición de Chromium distinta a la aplicación oficial.
- Favoritos se guardan en la instalación local de DragonCord, no en la cuenta de Discord. Usa etiquetas no sensibles si compartes cuenta de Windows. **Recientes** es opcional, solo guarda rutas durante la ejecución y no se escribe en disco.
- El micrófono y la cámara requieren una decisión explícita de Windows/DragonCord desde un espacio de Discord abierto. Restablecer permisos en **Voz** afecta futuras solicitudes; detén una llamada desde sus controles para parar el uso actual del dispositivo.
- Desactiva **Aplicar paleta en Discord Web** en Studio o activa **Modo seguro para Discord**. El modo seguro también se puede solicitar con el argumento --safe-mode. El cambio no toca tu sesión ni la aplicación oficial. Si falla la web embebida, ábrela en tu navegador.

## Desarrollo

Se usa Node.js 24 y el lockfile de npm. Desde esta carpeta:

    npm ci
    npm test
    npm start

Para producir NSIS y portable x64 en Windows, ejecuta npm run pack:win. El flujo de CI y las pruebas de artefacto están en [ci/README.md](ci/README.md).

El ejecutable admite --self-test para una prueba sin tráfico de red, en un perfil temporal, y --verify-host para comprobar que la pantalla pública de inicio de sesión de Discord llega por HTTPS sin usar credenciales. Comprueban el punto de entrada, no una cuenta real ni una llamada en vivo. En ambos modos se puede especificar una ruta nueva de resultado .json dentro de TEMP mediante DRAGONCORD_SELF_TEST_RESULT.

Mira [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) para créditos y licencias. Discord es marca de Discord Inc. Este proyecto no está afiliado ni avalado por Discord.

## Actualizaciones verificadas de Windows

Si usas Alpha 3 o anterior, instala o abre una vez la versión actual desde
[GitHub Releases](https://github.com/DragonRepos/DragonCord/releases), ya que esas
versiones no traen actualizador. Cierra antes las ventanas de la versión anterior.
Se conserva el perfil de DragonCord. Desde Alpha 4 puedes buscar la actualización
en el Centro.

- En **Centro → Actualizaciones**, DragonCord busca una versión Alpha nueva unos
  segundos después de abrirlo y luego cada seis horas. Si está activada la opción,
  descarga el ejecutable verificado en segundo plano. Puedes desactivarla, buscar
  o descargar manualmente y cancelar una transferencia.
- Si usas **Setup**, el botón **Abrir instalador** solicita confirmación, abre el
  asistente de Windows y cierra la copia anterior. Finaliza la instalación para
  iniciar la nueva. Si usas **Portable**, guarda una nueva copia sin reemplazar
  la anterior, cierra DragonCord y abre el archivo nuevo. Usa esa copia en adelante.
- No se ejecutan instaladores automáticamente. Se conserva la marca de Internet
  de Windows; la firma de distribución de DragonCord no es una firma Authenticode
  de Windows. Si el sistema bloquea un archivo, no desactives esa protección.
- Solo se consulta el repositorio público, sin tokens, cookies ni datos de Discord.
  El cliente solo acepta un manifiesto de escritorio con la clave fijada, una versión
  creciente y un ejecutable del tamaño y SHA-256 firmados. Si algo falla, se
  conserva la versión actual. La actualización de Android es independiente.

### Publicar una actualización verificable

Usa los dos ejecutables comprobados, ambos de la misma versión y commit.
Solo en el trabajo de promoción de releases, con el secreto ya configurado:

```text
node desktop/scripts/sign-update.cjs <directorio-de-archivos-verificados> <versión> <commit>
```

El comando exige la clave fijada y crea `desktop-update.json` y `desktop-update.sig`.
Adjunta ambos al mismo prerelease `v<versión>`, junto a los dos ejecutables exactos.
La firma DER ECDSA P-256/SHA-256 cubre el prefijo ASCII
`DragonCord Desktop Update Manifest v1` seguido de un NUL y del manifiesto sin
modificar. La clave privada se usa solo en la promoción; los clientes incluyen
únicamente la clave pública. Una release sin ambos archivos firmados no se
ofrece como actualización automática.

## Discord nativo para Windows

Desde **Centro → Discord nativo** puedes detectar Discord normal y Canary y aplicar o retirar, con confirmación, un complemento visual en el cliente oficial de escritorio. El gestor verifica la versión, la firma y las protecciones del ejecutable. No instala nada automáticamente en Discord ni cambia el lanzador. Consulta [instalación, límites y recuperación](NATIVE-PATCH.md) y las [ideas para las próximas versiones](ROADMAP-DESKTOP.md).
