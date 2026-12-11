<p align="center">
  <img src="public/vela.svg" width="88" height="88" alt="Logotipo de Vela">
</p>

<h1 align="center">Vela</h1>

<p align="center">
  Cliente de escritorio para Windows, macOS y Linux compatible con los addons de Stremio.<br>
  Hecho con Tauri 2, Rust, React y TypeScript. No es una aplicación oficial de Stremio.
</p>

<p align="center">
  <a href="https://github.com/roberthgnz/Vela/releases/latest"><img src="https://img.shields.io/github/v/release/roberthgnz/Vela?label=versi%C3%B3n&color=d6ef91&labelColor=17181c" alt="Última versión"></a>
  <a href="https://github.com/roberthgnz/Vela/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/roberthgnz/Vela/ci.yml?branch=main&label=CI&labelColor=17181c" alt="Estado de la CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/roberthgnz/Vela?label=licencia&color=d6ef91&labelColor=17181c" alt="Licencia MIT"></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-d6ef91?labelColor=17181c" alt="Windows, macOS y Linux">
</p>

<p align="center">
  <a href="https://github.com/roberthgnz/Vela/releases/latest"><b>Descargar</b></a>
  ·
  <a href="#funciones">Funciones</a>
  ·
  <a href="#desarrollo">Desarrollo</a>
  ·
  <a href="CONTRIBUTING.md">Contribuir</a>
</p>

<p align="center">
  <img src="docs/screenshots/home.jpg" alt="Inicio de Vela con una recomendación destacada, «Seguir viendo» y un catálogo" width="860">
</p>

## Interfaz

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/detail.jpg" alt="Detalle de un título con su panel de fuentes"></td>
    <td width="50%"><img src="docs/screenshots/player.jpg" alt="Reproductor integrado con sus controles"></td>
  </tr>
  <tr>
    <td align="center">Detalle con episodios y fuentes</td>
    <td align="center">Reproductor integrado</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/search.jpg" alt="Paleta de búsqueda con filtros por tipo, año, orden y contenido"></td>
    <td width="50%"><img src="docs/screenshots/settings.png" alt="Ajustes de subtítulos con color, fondo y vista previa"></td>
  </tr>
  <tr>
    <td align="center">Búsqueda con filtros e historial (<kbd>Ctrl</kbd> <kbd>K</kbd>)</td>
    <td align="center">Ajustes agrupados por tareas</td>
  </tr>
</table>

Ventana sin marco con barra de título propia, barra lateral plegable e historial atrás/adelante: al volver atrás se recuperan filtros, temporada, scroll y foco. Todo se maneja con el teclado, también el reproductor con los atajos de YouTube; <kbd>F1</kbd> muestra la lista.

Las capturas usan los tráileres de Blender Foundation incluidos en Vela (CC BY 3.0).

## Funciones

- Guía opcional de primer inicio: idioma, nombre del perfil, acceso a addons o cuenta y prueba de un tráiler. Se abre automáticamente solo en instalaciones nuevas; se puede omitir y retomar desde Ajustes › Acerca de. La comprobación de imagen y sonido requiere iniciar la reproducción y confirmarlos por separado.
- Catálogos y búsqueda de Cinemeta y de los addons instalados; detalles, temporadas y episodios.
- Información en el idioma elegido (español por defecto): Cinemeta solo ofrece inglés, así que con una clave gratuita de TMDB Vela traduce títulos, sinopsis, géneros y episodios del detalle y del reproductor.
- Instalación, activación, desactivación y eliminación de addons por URL de manifiesto.
- Fuentes y subtítulos de los addons instalados; los manifiestos instalados se actualizan al abrir Vela.
- Subtítulos externos y de torrents; los incrustados se abren con mpv integrado sin servidor, o mediante Stremio Service en el reproductor HTML: SRT, WebVTT y ASS/SSA, con detección de codificación (UTF‑8, UTF‑16, Windows‑1252) y de formato, duplicados eliminados y errores claros con archivos dañados. ASS/SSA con estilos mediante JASSUB (libass en WebAssembly). Idioma principal y secundario, selección automática, desfase, tamaño, opacidad y fondo.
- Pistas de audio múltiples en MP4, MKV y HLS, con idioma preferido y alternativo.
- Perfiles locales («¿Quién está viendo?» al abrir Vela): cada uno con su biblioteca, progreso, vistos, historial de fuentes y preferencias; addons y servicios compartidos. La cuenta de Stremio se sincroniza con el perfil desde el que se inició sesión.
- Biblioteca e historial locales por episodio, marcas de vistos, reanudación por episodio, siguiente episodio con la fuente del mismo `bingeGroup` y cuenta atrás configurable. Exportación a JSON y vaciado con confirmación. Todo se guarda en una base de datos SQLite propia (`%APPDATA%\com.vela.desktop\vela.db`) con una copia diaria en `backups/` (se conservan siete) y «Crear copia ahora» en Ajustes; la primera vez se copian los datos que las versiones anteriores guardaban en WebView2, sin borrarlos.
- Reproductor integrado para MP4/WebM/MKV y HLS. Si Stremio Service está disponible, los archivos incompatibles (por ejemplo HEVC en un equipo que no lo decodifica) se sondean y se convierten a HLS, conservando el audio multicanal; cualquier error de decodificación o una carga demasiado lenta ofrece la conversión o un reproductor externo.
- Torrents con el motor propio de Vela (librqbit) o con el servidor de streaming de Stremio. En modo Automático se usa el motor de Vela, que no necesita instalar nada: descarga primero las piezas que pide el reproductor, sirve el archivo en 127.0.0.1 con saltos (Range), elige el episodio en los packs de temporada, usa los trackers de `sources` y borra los datos al terminar. El lector propio inspecciona las pistas MKV/MP4 sin servidor; Stremio Service aporta conversión opcional. En ambos casos se valida que el archivo elegido es un vídeo y hay mensajes para torrent sin pares.
- Fuentes con cabeceras HTTP obligatorias: proxy Rust propio para archivos HTTP/HTTPS, o mpv con las cabeceras originales. HLS con cabeceras y extensión `.m3u8` se abre con mpv.
- mpv integrado en la ventana de Vela para lo que WebView2 no decodifica (HEVC, AC-3, DTS, TrueHD, AVI…), sin conversión: usa la libmpv que ya está en el equipo (una junto a mpv.exe o la `libmpv-2.dll` que instala Stremio) o, si no hay ninguna, la que Vela descarga cuando se lo pides (una build LGPL de 29 MB, comprobada con un SHA-256 fijo, en la carpeta de datos de Vela: no se instala nada en Windows y se quita desde Ajustes), con los controles de mpv y atajos tipo YouTube. Se ofrece en el aviso de error del reproductor y se puede elegir siempre en Ajustes › Reproducción; el progreso, los vistos y el siguiente episodio funcionan igual.
- MPV seguido por IPC: reanuda en la posición guardada, informa del progreso, detecta el cierre y el final, marca vistos y avanza al siguiente episodio.
- Cuenta de Stremio: vinculación desde el navegador (sin introducir la contraseña en Vela) o correo y contraseña. La clave de sesión se guarda en el Administrador de credenciales de Windows. Sincronización en ambos sentidos de biblioteca, elementos temporales de «Seguir viendo», progreso, siguiente episodio y vistos por episodio (el campo `watched` de Stremio), conservando los campos remotos que Vela no edita; lectura e instalación de los addons de la cuenta. Vela no envía actividad de reproducción a los addons.
- Dos tráileres de demostración para probar la reproducción sin un proveedor de películas.
- Calendario (Ctrl 5) con los episodios de las series guardadas: la última semana y las próximas, por día.
- Icono en la bandeja del sistema (opcional): al cerrar, Vela y la reproducción siguen en la bandeja.
- Enlaces `vela://…/manifest.json` (siempre) y, si se activa en Ajustes, `stremio://`: abren el diálogo de instalación del addon con la URL rellena y piden confirmación. Al desactivarlo, Stremio recupera sus enlaces.
- Uso desde el sofá: mando (cruceta o stick, A, B, Start, LB/RB, Y) y tamaño de la interfaz al 125, 150 o 175 %.
- Una sola instancia: abrir Vela de nuevo trae la ventana abierta al frente.
- Registro de errores en `%APPDATA%\com.vela.desktop\logs\vela.log` (rotado a 2 MB, nada se envía) y «Copiar diagnóstico» en Ajustes › Acerca de, que reúne versiones, estado del almacenamiento y el final del registro para pegarlo en un issue. Si una vista falla, solo esa parte muestra el error y se puede reintentar.

En Ajustes › Biblioteca puedes importar una exportación JSON de Vela. Antes de
confirmar se muestran el perfil de destino y los títulos nuevos o actualizados;
la combinación conserva los datos más recientes y los títulos que no estén en
el archivo. En escritorio se crea una copia previa. También puedes exportar un
perfil que solo tenga historial o elementos de «Seguir viendo».

Cada addon instalado muestra su última comprobación de manifiesto durante la
sesión y permite comprobarlo de nuevo. Esa comprobación valida su respuesta e
identidad; la disponibilidad de fuentes y la reproducción se verifican aparte.

## Límites actuales

Cinemeta proporciona metadatos, no películas reproducibles. Las fuentes dependen de los addons que instale el usuario. Stremio Service y MPV no se incluyen. Los torrents funcionan sin ellos con el motor de Vela. Para formatos que WebView2 no decodifica hay dos caminos: la conversión del servidor de Stremio o mpv integrado, que necesita una libmpv: la de Stremio o mpv si están, o la que Vela descarga a petición. Vela no distribuye libmpv: la descarga el equipo del usuario desde GitHub.

La sincronización de la cuenta sigue los contratos de stremio-core y se ha comprobado contra la API real en los casos que no necesitan credenciales (vinculación, errores y sesión caducada), pero no con una cuenta real: el primer uso debería hacerse exportando antes la biblioteca. Vela no modifica la colección de addons de la cuenta. El ejecutable de MPV no estaba instalado en el equipo de desarrollo; el seguimiento por IPC se comprobó con la libmpv que incluye Stremio y con pruebas sobre una tubería con nombre.

El servidor de Stremio solo envía cabeceras CORS a orígenes de Stremio, así que Vela reproduce sus listas HLS con el reproductor nativo de WebView2 y lee sus subtítulos a través de Rust. Las pistas de audio dependen de la función `AudioVideoTracks` de WebView2, que Vela activa en la ventana. Los subtítulos ASS usan la fuente por defecto de JASSUB; no se cargan las fuentes adjuntas al MKV.

Vela no extrae RAR (incluidos archivos por volúmenes), ZIP ni 7z. Un torrent debe contener archivos de vídeo reproducibles; una fuente que anuncia un archivo comprimido muestra un aviso para elegir otra. No se incorpora un descompresor ni se descargan archivos protegidos por contraseña.

Los subtítulos incrustados sin servidor se ofrecen mediante mpv. JASSUB todavía no recibe las fuentes adjuntas de MKV; el acceso histórico `/hlsv2/{id}/source/attachment/{n}` necesita el servicio y no equivale a un lector propio de adjuntos. No se garantiza la tipografía original de esos ASS en el reproductor HTML.

El proxy propio no reescribe listas HLS ni aplica `proxyHeaders.response`; HLS con cabeceras sin extensión reconocible puede requerir elegir mpv manualmente. El sondeo propio cubre MKV/WebM y MP4/MOV; otros contenedores y códecs pueden necesitar mpv. Los enlaces dependen de su disponibilidad y los torrents, de sus pares.

La temporada sintética de tres episodios se valida por TCP con el motor de Vela: selección, descarga íntegra y reutilización del torrent. El benchmark con piezas de 4 MiB usa un peer local, no demuestra rendimiento en Internet. Dune y una temporada de un enjambre público siguen sin verificar. Los procedimientos y el alcance están en [docs/stremio.md](docs/stremio.md).

El instalador sigue sin firma y puede mostrar el aviso habitual de Windows. En macOS y Linux faltan mpv integrado, la descarga de libmpv, los enlaces `vela://`/`stremio://` y el arranque automático del servidor de Stremio, y el motor web (WebKit) decodifica otros formatos que WebView2: ver [docs/platforms.md](docs/platforms.md). La app de macOS no está notarizada.

## Desarrollo

La [matriz de validación](docs/validation.md) recoge los recorridos críticos,
los comandos para repetirlos y las comprobaciones que requieren cuenta real,
red externa o la ventana Windows. Para recuperar datos, Ajustes › Biblioteca
permite revisar y restaurar una copia local: conserva una copia del estado actual
antes de reemplazarlo y recarga Vela. Después hay que volver a vincular la cuenta
de Stremio. Las copias recuperan datos de la aplicación, no los archivos de vídeo.

Requiere Node 22.12 o posterior, pnpm 11, Rust estable, las herramientas de compilación C++ de Microsoft y WebView2. Para macOS y Linux, los requisitos y `pnpm package:macos`/`pnpm package:linux` están en [docs/platforms.md](docs/platforms.md).

```powershell
pnpm install --frozen-lockfile
pnpm desktop
```

`pnpm desktop` abre la ventana Tauri con recarga automática. `pnpm dev` sirve solo la interfaz en `http://127.0.0.1:1430` para desarrollo; no es necesario para utilizar la aplicación empaquetada.

```powershell
pnpm build
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
pnpm package
```

El instalador se genera en `src-tauri/target/release/bundle/nsis/`. `pnpm package` firma además el instalador para la actualización automática, así que necesita la clave privada de actualizaciones: `$env:TAURI_SIGNING_PRIVATE_KEY = "<ruta o contenido de la clave>"` y `$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""`. Sin ella, compila con `pnpm tauri build --bundles nsis --config '{"bundle":{"createUpdaterArtifacts":false}}'` (PowerShell 7.3 o posterior).

### Versiones en GitHub

- **CI** ([ci.yml](.github/workflows/ci.yml)): en cada push a `main` y en cada pull request comprueba tipos, compila la interfaz y ejecuta las pruebas unitarias (Ubuntu), y `cargo fmt`, `clippy` y las pruebas Rust (Windows, macOS y Linux).
- **Release** ([release.yml](.github/workflows/release.yml)): genera el instalador NSIS de Windows, el `.dmg` universal de macOS y la AppImage y el `.deb` de Linux tras pasar las pruebas en cada sistema, y los publica juntos en [Releases](https://github.com/roberthgnz/Vela/releases) con sus sumas SHA-256 y notas generadas a partir de los commits. Se lanza de dos formas:
  - subiendo una etiqueta igual a la versión: actualiza la versión en `package.json`, `src-tauri/Cargo.toml` y `src-tauri/tauri.conf.json`, haz commit y ejecuta `git tag v0.3.0` y `git push origin v0.3.0`;
  - o desde Actions › Release › Run workflow, que etiqueta el commit elegido como `v<versión>` (opcionalmente como borrador).

El flujo falla si las tres versiones no coinciden o si la etiqueta no corresponde a la versión. Al subir de nuevo la etiqueta de una versión ya publicada sustituye los archivos adjuntos; lanzado a mano, solo sube archivos a una release que no existe o sigue en borrador.

### Actualización automática

Desde la 0.3.2, Vela consulta al arrancar `https://github.com/roberthgnz/Vela/releases/latest/download/latest.json` (se puede desactivar en Ajustes › Acerca de, donde también está «Buscar ahora»). Si hay una versión nueva lo avisa; al aceptar, descarga el instalador, comprueba su firma con la clave pública de `tauri.conf.json`, lo instala en modo pasivo y vuelve a abrir Vela. Nada se instala sin confirmación.

El workflow de release firma el paquete de actualización de cada sistema con el secreto `TAURI_SIGNING_PRIVATE_KEY` y publica los `.sig` y un `latest.json` con todas las plataformas ([dev/updater-manifest.mjs](dev/updater-manifest.mjs)). La clave privada no está en el repositorio: si se pierde, las copias instaladas no aceptarán más actualizaciones y habrá que reinstalar a mano con una clave nueva. `VELA_UPDATE_ENDPOINT` cambia la dirección consultada para probar con un `latest.json` local; la firma se comprueba igual.

La firma de actualizaciones no es la firma de código de Windows: el instalador no está firmado con un certificado y Windows puede mostrar su aviso al ejecutarlo a mano. La aplicación empaquetada incluye su interfaz y no requiere Node ni el servidor Vite en el equipo del usuario. WebView2 es un requisito de ejecución.

`node dev/validation-addon.mjs` sirve en `http://127.0.0.1:7010/manifest.json` un addon local con fuentes de validación: torrents CC de Blender (con y sin `fileIdx`, con trackers, índice erróneo, hash sin pares), un MP4 que exige cabeceras, un MKV/HEVC, un MKV con dos pistas de audio y subtítulos SRT y ASS incrustados, subtítulos externos (Windows‑1252, ASS, duplicados y un archivo dañado) y una serie de tres episodios con `bingeGroup`. `node dev/make-validation-media.mjs` genera esos archivos sintéticos con FFmpeg en `.tmp/media/`.

## Contribuir

Las aportaciones son bienvenidas. Lee [CONTRIBUTING.md](CONTRIBUTING.md) antes de abrir un pull request y el [código de conducta](CODE_OF_CONDUCT.md). Los errores y propuestas van en [issues](https://github.com/roberthgnz/Vela/issues); los problemas de seguridad, por el informe privado descrito en [SECURITY.md](SECURITY.md).

## Aviso legal

Vela no proporciona, aloja ni indexa contenido. Reproduce lo que ofrecen los addons que instala cada usuario, que son responsabilidad de sus autores; usa solo fuentes a las que tengas derecho a acceder. Stremio es una marca de sus titulares; Vela no está afiliado ni respaldado por Stremio.

## Licencia

Vela se distribuye bajo la [licencia MIT](LICENSE). Las dependencias y los recursos de terceros conservan sus propias licencias (ver «Créditos»).

## Créditos

Big Buck Bunny y Sintel son obras de Blender Foundation. Vela incluye ilustraciones propias y enlaces a sus tráileres, alojados por W3C; no incluye las películas completas. Los tráileres se distribuyen bajo [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/). Véanse [Big Buck Bunny](https://peach.blender.org/) y [Sintel](https://durian.blender.org/). El addon de validación usa los torrents de muestra de WebTorrent de esas mismas obras.

Las traducciones de títulos, sinopsis, géneros y episodios usan la [API de TMDB](https://www.themoviedb.org/) con la clave de cada usuario. Vela no está respaldada ni certificada por TMDB.

La libmpv que Vela descarga a petición es una build LGPL-2.1 o posterior de [mpv](https://github.com/mpv-player/mpv) con [FFmpeg](https://ffmpeg.org), compilada por [zhongfly/mpv-winbuild](https://github.com/zhongfly/mpv-winbuild), que también publica los scripts y las fuentes. Vela la carga como biblioteca externa, sin enlazarla ni modificarla, y deja un `NOTICE.txt` junto a ella. `src-tauri/libmpv.json` fija la versión, el tamaño y el SHA-256; `dev/update-libmpv.mjs` lo actualiza.

Los subtítulos ASS/SSA se dibujan con [JASSUB](https://github.com/ThaUnknown/jassub) 2.5.18 (código MIT; incluye libass y bibliotecas con licencias ISC, FTL/GPL-2.0, LGPL-2.1 y otras, declaradas en su paquete). Su worker y sus archivos WebAssembly se distribuyen como archivos separados.

Las banderas de idioma usan la fuente «Twemoji Country Flags» de [country-flag-emoji-polyfill](https://github.com/talkjs/country-flag-emoji-polyfill) (código MIT), incluida en `public/fonts/` porque Windows no dibuja emojis de banderas. Sus gráficos son de [Twemoji](https://github.com/twitter/twemoji), © Twitter, Inc. y otros colaboradores, bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

El cliente implementa el [protocolo de addons](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md). No incorpora código de las interfaces oficiales de Stremio. Las dependencias conservan sus propias licencias.
