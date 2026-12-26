# Compatibilidad de DragonCord para Windows con Android

La aplicación para Windows combina un espacio Genesis local y Discord Web oficial en un proceso aislado. **Compartir marca y catálogo no significa compartir runtime.** Los plugins de Android dependen de React Native, Metro, Flux, MMKV y componentes que no están disponibles en Discord Web; los instaladores y los plugins de terceros no se intercambian entre plataformas.

## Qué significa cada estado

- **Adaptado en Windows**: existe una implementación local en el registro de escritorio. Los puertos de herramientas identificados como **manuales** trabajan con lo que se escribe o pega en la herramienta; no son comandos de Discord, no leen la pantalla de Discord y no envían nada.
- **Pendiente**: es candidata una adaptación local, de interfaz visible o de servicio autorizada. No hay un interruptor activo si no existe implementación en el registro.
- **No compatible**: el comportamiento original depende de integración interna de Discord/Android, o entraría en conflicto con permisos, privacidad o seguridad del cliente. El nombre en el catálogo no implica que funcione, que vaya a portarse o que haya sido instalado.

El [catálogo de Windows](src/mobile-catalog.json) inventaría todos los plugins integrados del [manifiesto Android](../bundle/src/plugins/manifest.ts). Los nombres, identificadores, etiquetas y descripciones proceden del proyecto DragonCord para Android, copyright © 2026 rootpoi y colaboradores; véanse [los créditos](../UPSTREAM.md), los avisos del [bundle](../bundle/LICENSE) y los encabezados de sus definiciones. No se copia ni carga código ejecutable de los plugins Android. No se incluyen add-ons de terceros instalados por cada usuario. Para actualizar el inventario desde la raíz, ejecuta:

    node desktop/scripts/generate-mobile-catalog.cjs
    node desktop/scripts/generate-mobile-catalog.cjs --check

## Paridad de producto

| Área | Android | Situación en el escritorio |
| --- | --- | --- |
| Interfaz Genesis | DragonHome, Dock, Chat, Profiles, Voice, Boot, Studio; algunas integraciones se apoyan en datos visibles y vistas nativas | Centro privado, Dock, Studio y Discord Web oficial; no se sustituye el motor de voz ni la mensajería |
| Apariencia | Temas por tokens, paquetes de fuentes y reglas específicas de React Native | Paleta, tipografía y controles propios; CSS de ámbito limitado cuando es compatible |
| DragonStore | Plugins integrados y gestores de add-ons móviles | Solo adaptaciones empaquetadas y revisadas; no se ejecuta código de terceros que el usuario pegue o importe |
| DragonGuard y recuperación | Diagnóstico, ajustes de seguridad, modo seguro, guardia de arranque y snapshots Android | Aislamiento de sesión, permisos explícitos, modo seguro, reinicio de activaciones/opciones y copia de ajustes local; no restaura snapshots ni paquetes móviles |
| DragonBoost | Métricas de inicio de bundle y plugins móviles | Mide carga local del escritorio y la última navegación terminada de Discord Web; no infiere RAM, tiempo de respuesta de red ni FPS |
| Actualizaciones | Bundle móvil firmado, instalado sin reemplazar el APK | Instalador y portátil de Windows son procesos independientes y requieren su propio canal de publicación y confianza |
| Integración de cuenta | Capacidades del cliente móvil y su runtime nativo | La cuenta y la sesión siguen en la página oficial; DragonCord no recoge tokens ni automatiza mensajes, estado o permisos |

Una integración de escritorio basada en un runtime de plugins web como [Vencord](https://github.com/Vendicated/Vencord) o una arquitectura tipo [Vesktop](https://github.com/Vencord/Vesktop) se consideraría por separado. Tal cambio no permite ejecutar los módulos React Native de Android. Exige una decisión explícita de producto, mantener separadas las licencias y avisos de cada componente y verificar cada plugin con un alcance de permisos y una versión web concretos. No se incorpora ni se activa ninguno de esos runtimes en esta edición.
