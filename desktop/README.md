# DragonCord para Windows

DragonCord es un proyecto no oficial. Esta edición Genesis para PC reúne la interfaz de DragonCord con Discord Web oficial en una sesión separada de Chromium. No modifica ni reemplaza la instalación oficial de Discord. La edición móvil y sus archivos no tienen que reinstalarse.

## Instalar y entrar

1. Desde [Releases](https://github.com/DragonRepos/DragonCord/releases), descarga el instalador Windows x64 o la edición portátil de la versión elegida cuando estén disponibles.
2. Abre **DragonCord**. En **Inicio** pulsa **Abrir Discord**. La barra superior muestra **https://discord.com** cuando está en el espacio de Discord Web.
3. Inicia sesión en la pantalla oficial, igual que en un navegador. Puedes usar el QR de Discord o el flujo que muestre Discord Web. Si un método externo no está disponible en la sesión integrada, usa la aplicación oficial o el botón **Abrir Discord en navegador**.
4. Abre **Studio**, elige una paleta y pulsa **Guardar apariencia**. Los cambios de Discord solo se aplican si **Aplicar paleta en Discord Web** está activado.

Los accesos de DragonDock son **Inicio**, **Chat**, **Voz**, **Perfiles** y **Studio**. Chats, envío de mensajes, llamadas, cámara, participantes y perfiles siguen funcionando a través de Discord Web. Para ver tus contactos, abre **Perfiles → Amigos**. Para llamar, usa los controles que muestra Discord y acepta el permiso de micrófono o cámara cuando el sistema lo pida. La reproducción de audio y los dispositivos también dependen de la configuración de Windows.

No incluye los plugins Android, sincronización entre PC y móvil, reemplazo de controles de Discord, notificaciones de escritorio, compartir pantalla ni actualizaciones automáticas de PC en esta primera edición. Los enlaces a ventanas externas se bloquean en el espacio integrado. Cambiar a **Amigos** o recargar Discord en el menú superior vuelve a cargar la página; hazlo fuera de una llamada si quieres evitar interrupciones.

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
