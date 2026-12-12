# Investigación de Stremio e integración con Vela

Estado revisado el 1 de noviembre de 2026. Vela es un cliente independiente para Windows con Tauri 2, Rust, React y TypeScript. Usa el protocolo de addons y consulta servicios externos compatibles. La implementación actual del protocolo es propia: no incorpora Stremio Core, Stremio Web, Stremio Video ni las shells oficiales.

La versión 0.2.0 rediseñó la interfaz como aplicación de escritorio, integró el servidor de streaming de Stremio (torrents, proxy de cabeceras y conversión HLS) y añadió la cuenta de Stremio con sincronización de biblioteca. La 0.3.0 completa el reproductor (pistas de audio, subtítulos incrustados y ASS, estados, siguiente episodio), sigue a MPV por IPC, añade historial y vistos por episodio compatibles con Stremio, migra el almacenamiento y conserva el estado de cada vista al navegar. La 1.0.0 guarda los datos en una base SQLite propia con copias diarias, añade un motor de torrents propio (no hace falta Stremio para los torrents), mpv dentro de la ventana para los formatos que WebView2 no decodifica, la interfaz en español e inglés, un registro de errores con informe de diagnóstico y límites de error por vista; el reproductor se reorganizó en hooks con pruebas en jsdom. La 1.1.0 añade colecciones en la biblioteca, el calendario de estrenos, el icono en la bandeja, los enlaces vela:// (y stremio:// si se activa), el mando y el tamaño de interfaz para la tele. La 1.2.0 acelera los torrents del motor de Vela (piezas entregadas en orden, pares entrantes, trackers públicos, arranque al abrir Vela), empieza a reproducir sin esperar al sondeo del archivo ni a los subtítulos de los addons, propone el perfil «Rápido» de Stremio cuando el archivo necesita más velocidad, reproduce HEVC sin convertirlo si el equipo lo decodifica y conserva el audio multicanal en las conversiones. Las secciones siguientes distinguen lo verificado contra servicios reales de lo que solo cubren pruebas unitarias o simuladas.

## Componentes oficiales

| Repositorio                                                                                | Función y tecnología                                                                                                         | Licencia observada                                                                                          |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [stremio-core](https://github.com/Stremio/stremio-core/blob/development/README.md)         | Motor compartido en Rust: modelos, addons, biblioteca, perfil y reproducción. Incluye integración WASM para la interfaz web. | [MIT](https://github.com/Stremio/stremio-core/blob/development/LICENSE.md).                                 |
| [stremio-web](https://github.com/Stremio/stremio-web/blob/development/package.json)        | Interfaz React con Webpack. Usa el core mediante WASM y delega reproducción en Stremio Video.                                | [GPL-2.0](https://github.com/Stremio/stremio-web/blob/development/LICENSE.md).                              |
| [stremio-video](https://github.com/Stremio/stremio-video/tree/master/src)                  | Abstracción JavaScript de reproductores y adaptadores para el servidor de streaming.                                         | [MIT declarada en package.json](https://github.com/Stremio/stremio-video/blob/master/package.json).         |
| [stremio-shell](https://github.com/Stremio/stremio-shell/blob/master/CMakeLists.txt)       | Shell de escritorio C++/QML con Qt, WebEngine/WebChannel y libmpv.                                                           | [Texto GPL-3.0](https://github.com/Stremio/stremio-shell/blob/master/LICENSE.md).                           |
| [stremio-shell-ng](https://github.com/Stremio/stremio-shell-ng/blob/main/Cargo.toml)       | Shell Windows en Rust con WebView2 y MPV.                                                                                    | No verificada: no se encontró declaración en el manifiesto ni archivo de licencia en la raíz inspeccionada. |
| [stremio-linux-shell](https://github.com/Stremio/stremio-linux-shell/blob/main/Cargo.toml) | Cliente Linux en Rust con GTK4, libadwaita, WebKitGTK y libmpv.                                                              | GPL-3.0-only en Cargo; [LICENSE](https://github.com/Stremio/stremio-linux-shell/blob/main/LICENSE).         |
| [stremio-service](https://github.com/Stremio/stremio-service/blob/master/src/server.rs)    | Aplicación/supervisor Rust que inicia el servidor con un runtime separado y configura FFmpeg/FFprobe.                        | [GPL-2.0 del repositorio](https://github.com/Stremio/stremio-service/blob/master/LICENSE.md).               |
| [stremio-addon-sdk](https://github.com/Stremio/stremio-addon-sdk/blob/master/README.md)    | SDK Node.js/JavaScript para crear y servir addons. Un cliente puede implementar el protocolo sin depender de este SDK.       | [MIT](https://github.com/Stremio/stremio-addon-sdk/blob/master/LICENSE.md).                                 |

Las licencias anteriores describen esos repositorios. No establecen automáticamente la licencia de binarios descargados, logotipos o recursos adicionales. Antes de incorporar código upstream hay que comprobar su licencia concreta; no se debe asumir compatibilidad automática entre GPL-2.0 y GPL-3.0. Vela mantiene por ahora su implementación independiente.

## Protocolo de addons

Un addon describe sus capacidades en un manifiesto y devuelve JSON para recursos concretos. El cliente agrega resultados de los addons compatibles. El transporte HTTP necesita CORS cuando lo consume directamente un navegador. Vela usa Rust para JSON/texto en escritorio y un proxy local durante desarrollo. [Protocolo oficial](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md).

| Ruta relativa al addon                      | Uso en Vela                                               |
| ------------------------------------------- | --------------------------------------------------------- |
| `/manifest.json`                            | Instalar y conocer capacidades.                           |
| `/catalog/{type}/{catalogId}.json`          | Explorar un catálogo.                                     |
| `/catalog/{type}/{catalogId}/{extras}.json` | Buscar, filtrar o paginar.                                |
| `/meta/{type}/{id}.json`                    | Obtener detalles y episodios.                             |
| `/stream/{type}/{videoId}.json`             | Obtener fuentes de una película o episodio.               |
| `/subtitles/{type}/{videoId}/{extras}.json` | Consulta que implementa actualmente Vela para subtítulos. |

El manifiesto declara `resources`, `types`, `idPrefixes`, `catalogs` y extras como `search`, `genre` y `skip`. Los recursos con notación de objeto pueden definir sus propios tipos/prefijos; omitir `idPrefixes` en un objeto no equivale a heredar el filtro global. Deben respetarse los extras obligatorios y codificarse sus valores sin romper búsquedas que contengan `&` o `+`. [Contrato de manifiesto](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/manifest.md).

Los catálogos muestran como filtros todos los extras con opciones (no solo `genre`); los extras obligatorios con opciones toman la primera hasta que se elige otra. La paginación con `skip` se detiene cuando una página no trae ningún título nuevo. Al abrir Vela se actualizan en segundo plano los manifiestos de los addons instalados por el usuario si la dirección sigue sirviendo el mismo `id` (conservando si están activados); los incluidos con Vela no se tocan.

La documentación actual también contempla `addon_catalog`, eventos `player`/`library` y capacidades adicionales. Stremio envía actividad de reproducción a los addons que la piden (`send_watched` en `models/player.rs`); Vela no lo hace. Vela todavía no implementa esos recursos, transportes IPFS/legacy, configuración de addons mediante formularios ni registro de enlaces `stremio://` en Windows. Aceptar un enlace pegado en el instalador de addons es una capacidad distinta de registrar el protocolo del sistema.

Una fuente puede ser un enlace directo, un identificador YouTube, una URL externa o un torrent con `infoHash`/`fileIdx`. Vela usa además `sources` (trackers), `behaviorHints.proxyHeaders`, `notWebReady`, `filename`/`videoHash`/`videoSize` (para pedir subtítulos) y `bingeGroup` (para elegir la fuente del siguiente episodio). Otras clases de fuentes siguen sin soporte; el contrato local no debe confundirse con cobertura completa del protocolo. [Contrato de streams](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/stream.md).

Los subtítulos tienen identificador, idioma y URL. Vela descarga los bytes, detecta codificación y formato, y analiza SRT, WebVTT y ASS/SSA por su cuenta (ver «Reproductor integrado»); la conversión del servicio (`/subtitles.vtt?from=...`) queda como respaldo. Los idiomas se normalizan a ISO 639-2/T (`es`, `spa`, `es-ES`, `Spanish` y el `spl` de OpenSubtitles son el mismo idioma; `pob` es portugués de Brasil). [Contrato de subtítulos](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/subtitles.md).

## Servicios y datos de cuenta

Cinemeta proporciona metadatos y catálogos, no garantiza fuentes de reproducción. El core oficial identifica `https://v3-cinemeta.strem.io/manifest.json`, la API de cuenta `https://api.strem.io`, el servicio de vinculación `https://link.stremio.com` y el servidor local `http://127.0.0.1:11470`. [Constantes del core, rama development](https://github.com/Stremio/stremio-core/blob/development/src/constants.rs).

La API de cuenta es independiente del protocolo de addons. Hay contratos públicos del cliente aunque eso no signifique que se disponga del código del servidor. En `development`, las peticiones del core identifican estas operaciones:

| Grupo            | Rutas relevantes                                                     |
| ---------------- | -------------------------------------------------------------------- |
| Sesión           | `POST /api/login`, `/api/loginWithToken`, `/api/logout`.             |
| Usuario          | `POST /api/getUser`, `/api/saveUser`.                                |
| Addons de cuenta | `POST /api/addonCollectionGet`, `/api/addonCollectionSet`.           |
| Biblioteca       | `POST /api/datastoreMeta`, `/api/datastoreGet`, `/api/datastorePut`. |
| Vinculación      | `GET /api/v2/create` y `/api/v2/read` en el host de vinculación.     |

Estas rutas se han identificado leyendo código, no mediante una sesión autenticada de Vela. Para implementarlas hay que seguir la serialización real, no deducir los cuerpos únicamente de los nombres de las operaciones. [Peticiones](https://github.com/Stremio/stremio-core/blob/development/src/types/api/request.rs), [construcción de URLs y envío](https://github.com/Stremio/stremio-core/blob/development/src/types/api/fetch_api.rs).

Las respuestas distinguen `result` y `error`; la autenticación devuelve `authKey` y usuario. La biblioteca usa su propio modelo con `_id`, `_mtime`, eliminaciones y estado de reproducción. No se puede subir directamente el JSON de `LibraryEntry` de Vela. [Respuestas](https://github.com/Stremio/stremio-core/blob/development/src/types/api/response.rs), [LibraryItem](https://github.com/Stremio/stremio-core/blob/development/src/types/library/library_item.rs).

### Implementación en Vela

Comprobado en los tests de stremio-core (`unit_tests/ctx/authenticate.rs`, `sync_library_with_api.rs`), que fijan URL y cuerpos exactos:

| Operación | Petición | Respuesta |
| --- | --- | --- |
| Inicio de sesión | `POST /api/login` `{"type":"Auth","type":"Login","email","password","facebook":false}` | `{result:{authKey,user}}` |
| Usuario | `POST /api/getUser` `{"type":"GetUser","authKey"}` | `{result:User}` |
| Cierre | `POST /api/logout` `{"type":"Logout","authKey"}` | |
| Biblioteca | `POST /api/datastoreGet` `{"authKey","collection":"libraryItem","ids":[],"all":true}` | `{result:LibraryItem[]}` |
| Cambios | `POST /api/datastorePut` `{"authKey","collection":"libraryItem","changes":[…]}` | `{result:{success:true}}` |
| Addons | `POST /api/addonCollectionGet` `{"type":"AddonCollectionGet","authKey","update":true}` | `{result:{addons,lastModified}}` |
| Vinculación | `GET link.stremio.com/api/v2/create?type=Create`, `…/read?type=Read&code=` | `{result:{code,link,qrcode}}`, `{result:{authKey}}` |

El serializador de stremio-core emite `type` dos veces en el inicio de sesión; un objeto JSON solo puede contener uno, y Vela envía el último (`Login`), que es el que conserva un analizador JSON estándar. `LibraryItem.state` usa milisegundos (`timeOffset`, `duration`), `video_id` con guion bajo y `_mtime`/`_ctime` como fechas ISO.

Verificado contra los servicios reales sin credenciales: `create` devuelve código, enlace y URL de imagen QR; `read` pendiente responde `{error:{code:101,"Invalid or expired token"}}`; una clave inválida produce `{error:{code:1,"Session does not exist"}}`. En la aplicación de escritorio, una sesión inválida guardada se detecta al iniciar, se borra del almacén de credenciales y se informa.

- **Sesión**: vinculación por navegador (recomendada; la contraseña no pasa por Vela) o correo y contraseña. La clave se guarda con `keyring` en el Administrador de credenciales de Windows (servicio `com.vela.desktop`, nombre `stremio-auth-key`; los comandos solo aceptan ese nombre). Fuera del escritorio vive en memoria.
- **Biblioteca**: [`planSync`](../src/lib/stremioApi.ts) compara para cada título el `_mtime` remoto con el último cambio local (guardado, visto, progreso o puntero) y el registro de la última sincronización. Gana el más reciente. Al subir se parte del objeto remoto y se conservan sus campos desconocidos (`behaviorHints`, `timesWatched`, `noNotif`…). Los identificadores propios de Vela (`vela:`, `velatest:`) no se sincronizan.
- **Biblioteca y «Seguir viendo»**: como en Stremio, un título reproducido sin guardarlo es un elemento temporal (`removed: true, temp: true`); guardado es `removed: false, temp: false`. Antes de 0.3.0 todo lo reproducido se subía como guardado.
- **Puntero al siguiente episodio**: al terminar un episodio Vela guarda `time_offset: 1` y `video_id` del siguiente, como `advance_to_video` de stremio-core; al recibirlo, «Seguir viendo» muestra «Siguiente · T1 · E2».
- **Vistos**: `state.watched` es el bitfield de [stremio-watched-bitfield](https://github.com/Stremio/stremio-core/tree/development/stremio-watched-bitfield): `<id ancla>:<longitud>:<base64(zlib(bits))>`, con los vídeos ordenados por temporada, episodio y fecha (`LibraryItemState::watched_bitfield`). [watched.ts](../src/lib/watched.ts) lo decodifica y codifica con `CompressionStream("deflate")` y reproduce exactamente los vectores de prueba del crate. Al subir, si hubo marcas locales posteriores y se conoce la lista de episodios, Vela combina el campo remoto con ellas; si no puede decodificarlo o no conoce los episodios, lo deja intacto. Las películas usan `timesWatched`/`flaggedWatched`.
- **Eliminaciones**: quitar un título de la biblioteca conserva su historial local y se envía como `removed: true`. Si Stremio lo elimina, Vela lo saca de la biblioteca sin borrar sus marcas de vistos; solo borra la entrada si no tiene historial.
- **Momento**: al iniciar sesión, al abrir Vela, al cerrar el reproductor y bajo demanda.
- **Addons**: se leen y pueden instalarse en Vela; `addonCollectionSet` no se usa, para no reescribir la colección de la cuenta.

No probado con una cuenta real: el flujo completo de inicio de sesión, `datastoreGet/Put` con datos reales (incluido el bitfield `watched` generado por Vela) y `addonCollectionGet`. Las pruebas usan los cuerpos y vectores de stremio-core. Antes del primer uso conviene exportar la biblioteca local.

## Servidor de streaming y Stremio Service

Stremio Service es el supervisor. Su código busca `server.js`, un runtime, FFmpeg y FFprobe, e inicia el script como proceso separado. Esto aclara la distinción entre la aplicación Rust y el motor de streaming. [Implementación del supervisor](https://github.com/Stremio/stremio-service/blob/master/src/server.rs).

El repositorio Docker descarga un `server.js` preparado y lo ejecuta con Node; expone 11470 HTTP y 12470 HTTPS. Su licencia no demuestra por sí sola la licencia del script descargado. No se ha establecido aquí una licencia de redistribución para ese artefacto ni localizado su proyecto fuente completo. No debe presentarse como certeza que todo el servidor puede reconstruirse desde esos repositorios. [README de server-docker](https://github.com/Stremio/server-docker/blob/master/README.md), [Dockerfile](https://github.com/Stremio/server-docker/blob/master/Dockerfile).

Las rutas siguientes se reconocen en el cliente oficial; todavía necesitan pruebas de integración con la versión del servicio que se vaya a soportar:

- Con índice conocido y sin opciones adicionales, el cliente puede formar `/{infoHash}/{fileIdx}`.
- Para crear/preparar un torrent y adivinar el archivo, existe `POST /{infoHash}/create`, con `torrent.infoHash` y `guessFileIdx`; las series pueden aportar temporada/episodio. Los trackers requieren conservar las opciones de descubrimiento correspondientes. [createTorrent.js](https://github.com/Stremio/stremio-video/blob/master/src/withStreamingServer/createTorrent.js).
- El adaptador convierte fuentes y aplica proxy cuando se necesitan cabeceras. [convertStream.js](https://github.com/Stremio/stremio-video/blob/master/src/withStreamingServer/convertStream.js), [buildProxyUrl.js](https://github.com/Stremio/stremio-video/blob/master/src/withStreamingServer/buildProxyUrl.js).
- La inspección multimedia usa `/hlsv2/probe?mediaURL=...`; la transcodificación puede producir `/hlsv2/{id}/master.m3u8` con parámetros de formatos y canales. Vela todavía no usa este flujo. [withStreamingServer.js](https://github.com/Stremio/stremio-video/blob/master/src/withStreamingServer/withStreamingServer.js).

### Validación con el servicio real

Probado el 29 de octubre de 2026 con el servidor que instala Stremio (`stremio-runtime.exe server.js`, versión 4.22.3) en `http://127.0.0.1:11470`, desde la ventana Tauri y con [`dev/validation-addon.mjs`](../dev/validation-addon.mjs):

| Caso | Resultado |
| --- | --- |
| Sintel, `fileIdx: 5` | Reproduce. `create` con `guessFileIdx: false` devuelve los 11 archivos y Vela comprueba que el 5 es un vídeo. |
| Sintel sin `fileIdx` | `guessFileIdx: {}` devuelve `guessedFileIdx: 5` (`Sintel.mp4`, no los `.srt` ni `poster.jpg`). Reproduce. |
| Big Buck Bunny con `sources` | `peerSearch` con DHT y trackers; URL con `?tr=`. Reproduce tras ~24 s de búsqueda de pares. |
| `fileIdx: 0` (`Sintel.de.srt`) | Rechazado antes de reproducir: «El archivo seleccionado (Sintel.de.srt) no es un vídeo». |
| Hash sin pares | `create` no responde; a los 20 s Vela informa de que no hubo pares ni metadatos. |
| Servicio caído | «Las fuentes torrent necesitan Stremio Service y no responde…». |
| Índice inexistente | El servidor responde HTTP 500; Vela lo evita validando la lista de archivos. |
| MKV/HEVC con `notWebReady` | `/hlsv2/probe` detecta HEVC; Vela reproduce `/hlsv2/{id}/master.m3u8` mediante hls.js. |
| Cabeceras obligatorias | El proxy reenvía `h=` correctamente a destinos HTTPS (comprobado con un eco HTTPS), pero responde 500 con `Protocol "http:" not supported` para destinos HTTP. Vela lo explica y propone MPV. |

La cifra 👤 que muestran addons como Torrentio son las semillas que el addon registró al indexar el torrent; no se puede comparar con lo que ve el servicio al conectar. En `/{infoHash}/stats.json`, `peers` son las conexiones con handshake completo (como mucho `btMaxConnections`, 55 por defecto), `unique` las direcciones encontradas por trackers y DHT que siguen siendo candidatas, `unchoked` los pares que envían datos y `swarmSize` el límite de conexiones, no un recuento de pares. Ejemplo real: Torrentio anunciaba 👤 19 para Big Buck Bunny 1080p; tras 84 intentos de conexión solo respondió 1 par. Otro torrent tenía 145 direcciones encontradas, los 55 huecos ocupados esperando respuesta y 3 pares conectados. Sin `sources` en la fuente, `create` usa los trackers por defecto del servidor (`peerSearch` con `min: 40`, `max: 150`), igual que el cliente oficial.

En series, Vela envía `season` y `episode` en `guessFileIdx`. Esto sigue el adaptador oficial, pero no se ha probado con un torrent de temporada completa con licencia libre. El servidor conserva en su caché (`%LOCALAPPDATA%\Stremio\stremio-cache`) los torrents reproducidos según su propia configuración de caché.

Cuando el sondeo da la duración, el reproductor calcula lo que el archivo necesita (tamaño entre duración) y, si supera el límite de descarga del perfil de torrents del servidor («Normal», 3,5 MB/s; «Suave», 1,6 MB/s), propone «Rápido». El servidor lee el perfil solo al crear un torrent (comprobado con 4.22.3: el mismo torrent creado otra vez conservó 55 conexiones; tras `/{infoHash}/remove` y `create`, 200), así que al aceptar Vela guarda el perfil, quita el torrent, lo crea de nuevo y el vídeo sigue donde estaba. Con la conversión en marcha, el perfil se aplica a los torrents siguientes. Los perfiles personalizados no se tocan.

Para repetir la validación: abre Stremio (o `stremio-runtime.exe server.js` en su carpeta), genera los medios sintéticos con `node dev/make-validation-media.mjs` (necesita FFmpeg), ejecuta `node dev/validation-addon.mjs` e instala `http://127.0.0.1:7010/manifest.json`. Para controlar la ventana por CDP: `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9333"` (en el ejecutable de release, con solo ese argumento, `audioTracks` seguía disponible: la función de Blink de `tauri.conf.json` se aplica igualmente) y, para no tocar los datos del usuario con el ejecutable de release, `WEBVIEW2_USER_DATA_FOLDER` apuntando a una carpeta de `.tmp/`.

Stremio Service, su runtime, FFmpeg y MPV no se incluyen en el instalador de Vela. Los tráileres MP4 de demostración funcionan sin ese servicio.

### Reproductor integrado (0.3.0)

Comprobado el 29 de octubre de 2026 en la ventana Tauri (WebView2 156) con el servidor que instala Stremio (4.22.3) y medios sintéticos generados por [`dev/make-validation-media.mjs`](../dev/make-validation-media.mjs) (patrones `testsrc2` y tonos de FFmpeg, sin contenido de terceros).

**Capacidades reales encontradas**

| Hecho | Consecuencia en Vela |
| --- | --- |
| WebView2 expone `video.audioTracks` solo con la función de Blink `AudioVideoTracks`. Con ella, activar una pista cambia de verdad el audio: medido con un `AnalyserNode`, la pista 0 del MKV/MP4 de prueba da 439 Hz (inglés) y la 1, 879 Hz (español). | `tauri.conf.json` añade `--enable-blink-features=AudioVideoTracks` a los argumentos de WebView2 (conservando los que Tauri pone por defecto). El panel «Audio y subtítulos» lista y cambia pistas de MP4, MKV y HLS. |
| WebView2 156 reproduce HLS de forma nativa (`canPlayType` devuelve `maybe`) y expone las renditions de audio, pero no las de subtítulos. | Para HLS se usa el reproductor nativo; hls.js queda para entornos sin HLS nativo. |
| El servidor solo envía cabeceras CORS a orígenes de Stremio (`*.strem.io`, `*.stremio.com`, `127.0.0.1:11470`…; ver el middleware de `server.js`). Desde `http://tauri.localhost` o `127.0.0.1:1430`, `fetch`/XHR a `/hlsv2` falla. | hls.js no puede leer las listas del servidor (por eso la ruta nativa). Todo lo que Vela lee del servidor (sondeo, subtítulos) pasa por el transporte Rust. |
| `/hlsv2/{id}/master.m3u8` declara una rendition de audio por pista (`LANGUAGE`, `NAME`) y una de subtítulos WebVTT por pista de texto. `/hlsv2/{id}/source/subtitle/{n}.ass` devuelve el script ASS original, pero solo para pistas ASS/SSA (para SRT responde vacío: FFmpeg copia a formato ASS). | Las pistas incrustadas se leen sin cambiar el vídeo: Vela pide `master.m3u8` (crea el conversor; solo inspecciona el archivo) y descarga el ASS original o los segmentos WebVTT. |
| Pedir varios segmentos de subtítulos a la vez provoca `Failed to read media segment: Segment is canceled`. | Los segmentos se piden de uno en uno, desde la posición actual hacia el final y luego hacia atrás, con un reintento. |
| WebView2 reproduce directamente MKV con H.264/AAC. | No se convierte un MKV compatible. |

**Funciones**

- **Estados**: cargando, almacenando en búfer (`waiting`), reproduciendo (solo tras `playing`, no al recibir `canplay`), en pausa, terminado y error. Una autorreproducción bloqueada queda en pausa. Si la carga o el búfer duran más de 15 s se ofrecen la conversión de Stremio Service y el reproductor externo.
- **Audio**: pistas del navegador (archivo directo o HLS); si no las hay y el servicio informa de varias pistas, elegir una cambia a la conversión. Idioma preferido y alternativo en Ajustes › Audio; la selección automática nunca fuerza una conversión.
- **Subtítulos**: externos del addon y del stream, archivos del torrent e incrustados del archivo. Bytes con detección de BOM, UTF‑16, UTF‑8 estricto y Windows‑1252; si fallan, conversión del servicio (`/subtitles.vtt?from=`). Formato detectado por contenido (SRT, WebVTT, ASS/SSA). SRT tolerante (sin índices, milisegundos con dos puntos, bloques rotos que se descartan). Las líneas iguales que se solapan se muestran una vez; las alineadas arriba (`\an8`, estilo con alineación 7–9, `line:0`) se dibujan arriba. Duplicados por URL eliminados.
- **ASS/SSA**: [JASSUB](https://github.com/ThaUnknown/jassub) 2.5.18 (libass en WebAssembly, worker y `.wasm` locales; la CSP incluye `'wasm-unsafe-eval'`). Renderiza estilos, posiciones y colores; si no puede iniciarse, se muestran como texto. Fuente por defecto de JASSUB; no se consultan fuentes del sistema (`queryFonts: false`) ni se cargan las fuentes adjuntas al MKV.
- **Menú**: el panel agrupa por idioma; elegir un idioma activa su primer subtítulo y aparece «Versión» si hay varios. Desfase de ±0,1 s (G/H, ±1 s con Mayús), también aplicado a JASSUB.
- **Estilo**: tamaño, opacidad del texto y fondo, persistentes y con vista previa en Ajustes.
- **Saltos** configurables (corto para flechas; largo para J/L y botones), usados en atajos, botones y textos de ayuda.
- **Siguiente episodio**: tarjeta en los últimos 30 s y al terminar, con cuenta atrás configurable (o sin ella). La fuente del siguiente episodio es la del mismo `behaviorHints.bingeGroup`; si no hay, la del mismo addon, nombre y tipo; si tampoco, se abre la lista de fuentes del episodio. Sigue la regla de `next_video` de stremio-core: no salta a especiales ni a episodios sin estrenar.
- **Vistos**: un vídeo se marca visto cuando el tiempo realmente reproducido supera el 70 % (`WATCHED_THRESHOLD_COEF`); al pasar del 90 % (`CREDITS_THRESHOLD_COEF`) o terminar, el título apunta al siguiente episodio o sale de «Seguir viendo».

### MPV mediante IPC

Con MPV y la aplicación de escritorio, Vela añade `--input-ipc-server=\\.\pipe\vela-mpv-<sesión>` y `--start=<posición>` (si hay progreso de 15 s o más). Un hilo de Rust ([mpv.rs](../src-tauri/src/mpv.rs)) se conecta a la tubería, observa `time-pos`, `duration`, `pause` y `eof-reached`, emite `player-progress` cada 2 s y `player-closed` al salir el proceso (con el último estado y si terminó por fin de archivo). La interfaz guarda el progreso, marca vistos (aquí con la posición, porque MPV no informa del tiempo visto) y avanza al siguiente episodio. Con otros reproductores solo se detecta el cierre. [Protocolo JSON IPC de MPV](https://mpv.io/manual/stable/#json-ipc).

`mpv.exe` no está instalado en el equipo de desarrollo. La prueba real se hizo con la **libmpv** que incluye Stremio (`libmpv-2.dll`, mpv v0.41.0-524) envuelta en un ejecutable `mpv.exe` mínimo que pasa las opciones de la línea de órdenes a libmpv (`.tmp/fake-mpv/`, fuera del repositorio), configurado como reproductor en Ajustes: Vela lanzó la sesión con IPC y `--start=20.2`, recibió el progreso, guardó 0:20 al cerrar con `quit` y, al llegar al final, retiró el título de «Seguir viendo» (no hay siguiente episodio estrenado). Queda sin verificar con el ejecutable oficial de MPV y con fuentes que exigen cabeceras.

### Límites del reproductor

- **Integrado (WebView2)**: MP4/WebM/MKV con H.264, VP8/VP9 o AV1 y audio AAC, MP3, Opus, Vorbis o FLAC (AC-3/E-AC-3 solo si `canPlayType` lo indica). HEVC depende del hardware y de las extensiones HEVC de Windows: cuenta como compatible solo si `canPlayType('video/mp4; codecs="hvc1.1.6.L153.B0"')` responde `probably` (stremio-video lo trata siempre como no compatible); entonces se reproduce el archivo tal cual y, si hay que convertir por el audio, la conversión copia el vídeo.
- **Conversión**: con el servicio disponible, el reproductor arranca con el archivo y el servicio lo sondea en segundo plano (el sondeo de un torrent espera a las primeras piezas, que el reproductor ya está pidiendo). En torrents, fuentes `notWebReady` y las etiquetadas HEVC/MKV, si hay códecs o contenedor incompatibles cambia a la conversión HLS (`maxAudioChannels=8`: el audio multicanal sigue siéndolo y WebView2 lo mezcla si la salida es estéreo); si el archivo ya se está decodificando solo cambia cuando no se puede oír ninguna pista de audio, porque la conversión solo restaría calidad al vídeo que ya se ve. El sondeo también descubre las pistas incrustadas. Con el motor de Vela y con enlaces directos, la pregunta al servicio se hace en paralelo. Ante cualquier error de decodificación ofrece convertir (si hay servicio), mpv integrado (o descargarlo) o un reproductor externo; sin servicio, los contenedores que WebView2 no abre van directamente a mpv integrado (ver «mpv integrado»).
- **Pistas en la conversión**: el cambio de audio entre renditions HLS nativas se ha comprobado solo a nivel de API (`audioTracks` enumera y cambia `enabled`); no se pudo medir el audio porque el servidor no envía CORS a Vela y el analizador recibe silencio.
- **Cabeceras**: en escritorio, proxy Rust propio para archivos HTTP/HTTPS con `behaviorHints.proxyHeaders.request`; MPV recibe las cabeceras directamente. VLC usa también `proxy.rs`. El proxy del servicio queda para el modo navegador de desarrollo.

### Proxy de cabeceras sin servicio

`media_proxy_start/stop` administra proxies de un solo origen, en puertos aleatorios de `127.0.0.1` y rutas secretas. El reproductor recibe la URL local, el original y sus cabeceras siguen disponibles para mpv. GET/HEAD reenvían Range, Content-Range y el tipo y longitud del contenido sin descomprimirlo. La URL de destino y las cabeceras se validan en Rust. Cerrar el reproductor, cancelar una preparación o salir de Vela libera el proxy; detener uno antiguo no afecta a otro. El cierre cancela las transferencias en curso.

Verificado sin servicio con el ejecutable de depuración empaquetado: el MP4 sintético que exige `X-Vela-Token` se reproduce en `<video>` y avanza hasta 5,5 s durante la observación. Lectura real de 32 bytes por Range de un tráiler HTTPS de Blender a través del proxy, seguida de cierre y comprobación de que la URL deja de responder. Las pruebas Rust cubren el rechazo de rutas/métodos, GET/HEAD y Range.

Límites: el proxy no reescribe listas HLS, segmentos ni claves; una URL `.m3u8` con cabeceras pasa a mpv integrado (o a su descarga). No modifica las cabeceras de respuesta con `proxyHeaders.response`; conserva las de origen. Las listas HLS sin extensión que necesiten cabeceras aún pueden requerir elegir mpv manualmente.
Los reproductores externos sin IPC solo informan del cierre, no del progreso.

## Arquitectura y estado de Vela

| Área                  | Código local                                                                                                                | Estado                                                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contratos y protocolo | [contracts.ts](../src/lib/contracts.ts), [protocol.ts](../src/lib/protocol.ts)                                              | Implementados los recursos descritos arriba y agregación de proveedores.                                                                          |
| Transporte            | [transport.ts](../src/lib/transport.ts), [Rust HTTP](../src-tauri/src/transport.rs), [proxy de desarrollo](../dev/proxy.ts) | GET JSON/texto y POST JSON (sin seguir redirecciones) mediante Rust en escritorio. Vídeo directo o mediante el proxy Rust de cabeceras; HLS con cabeceras se deriva a mpv.                |
| Servidor de streaming | [streamingServer.ts](../src/lib/streamingServer.ts), [playback.ts](../src/lib/playback.ts)                                  | Servicio opcional: torrents por elección explícita, conversión HLS y extracción de subtítulos. Sondeo MKV/MP4 y proxy propios en escritorio.                                                                                |
| Cuenta                | [stremioApi.ts](../src/lib/stremioApi.ts), [account.ts](../src/lib/account.ts), [secrets.rs](../src-tauri/src/secrets.rs)    | Sesión, sincronización de biblioteca y progreso, addons de la cuenta.                                                                             |
| Persistencia          | [store.ts](../src/lib/store.ts)                                                                                             | `localStorage`, clave `vela.preferences.v2` (ver «Almacenamiento»). `vela.account.v1` guarda el usuario y el registro de sincronización (no la clave). Preferencias de interfaz en `vela.ui.*`. |
| Navegación y fuentes  | [App.tsx](../src/App.tsx), [navigation.ts](../src/lib/navigation.ts), [DetailView.tsx](../src/components/DetailView.tsx)    | Historial con estado por entrada (catálogo y filtros, pestaña y texto de la biblioteca, temporada, episodio y panel), scroll y foco restaurados, episodios con vistos y progreso, panel de fuentes. |
| Episodios y vistos    | [episodes.ts](../src/lib/episodes.ts), [watched.ts](../src/lib/watched.ts), [externalPlayback.ts](../src/lib/externalPlayback.ts) | Orden, siguiente episodio, elección de fuente por `bingeGroup`, bitfield de Stremio y seguimiento de reproductores externos. |
| Subtítulos            | [subtitles.ts](../src/lib/subtitles.ts), [languages.ts](../src/lib/languages.ts)                                             | Codificaciones, formatos, cues, duplicados e idiomas.                                                                                              |
| Addons y ajustes      | [AddonsView.tsx](../src/components/AddonsView.tsx), [SettingsView.tsx](../src/components/SettingsView.tsx)                  | Gestión local, prueba del servicio y ruta de reproductor externo.                                                                                 |
| Reproductor           | [Player.tsx](../src/components/Player.tsx)                                                                                  | HTML5 a ventana completa, HLS nativo (hls.js de respaldo), pistas de audio, subtítulos externos e incrustados, ASS con JASSUB, desfase y estilo, estados, siguiente episodio, atajos, conversión bajo demanda, progreso y reanudación. |
| Escritorio            | [main.rs](../src-tauri/src/main.rs), [mpv.rs](../src-tauri/src/mpv.rs), [tauri.conf.json](../src-tauri/tauri.conf.json)     | Ventana sin marco, controles nativos, pantalla completa, estado de ventana, apertura externa, MPV con cabeceras e IPC, bytes sin decodificar para subtítulos e instalador NSIS. |

Los enlaces de configuración de addons pueden contener tokens en su ruta y actualmente se persisten con la configuración. Evitar volcarlos en logs o capturas de diagnóstico al trabajar en cuenta/sincronización.


## Almacenamiento y migración

Desde la 1.0.0 los datos viven en una base de datos SQLite propia, `vela.db` en la carpeta de datos de la aplicación (`%APPDATA%\com.vela.desktop`), con una tabla clave-valor (`kv`) que guarda las mismas claves `vela.*` que antes estaban en el localStorage de WebView2 (`storage.rs`, `src/lib/storage.ts`). Motivos: el localStorage de WebView2 tiene una cuota de unos 10 MB, se pierde al borrar el perfil del navegador y escribe de forma síncrona en el hilo de la interfaz. La interfaz sigue leyendo y escribiendo de forma síncrona sobre una copia en memoria cargada antes de montar React (`main.tsx`); los cambios se agrupan (50 ms) y se envían a Rust, que los escribe en una transacción (WAL, `synchronous=NORMAL`). Al cerrar la ventana, Rust intercepta el cierre, la interfaz vacía lo pendiente y destruye la ventana (con un plazo de tres segundos si la página no responde). Si una escritura falla, los cambios se conservan y se reintentan cada cinco segundos; la interfaz lo muestra en un aviso.

Al abrir Vela con la base de datos vacía, se copian las claves `vela.*` del localStorage y se anota `vela.storage.migrated`; el localStorage no se modifica, así que sirve de copia y una versión anterior sigue leyéndolo. Si la base de datos no se puede abrir, la interfaz vuelve al localStorage y lo indica en Ajustes › Biblioteca. Copias de seguridad: `VACUUM INTO backups/vela-AAAAMMDD-HHMMSS.db` una vez al día al arrancar y bajo demanda («Crear copia ahora»); se conservan las siete más recientes. Para restaurar una copia basta cerrar Vela y sustituir `vela.db` por ella (borrando `vela.db-wal` y `vela.db-shm` si existen). En el navegador de desarrollo (`pnpm dev`) los datos siguen en localStorage.

La versión 2 se guarda en `vela.preferences.v2`. Al arrancar, si no existe, se lee `vela.preferences.v1` y se migra: todas sus entradas quedan como guardadas (`saved: true`), que es como se mostraban, y se añaden las preferencias de reproducción por defecto. La clave v1 no se modifica ni se borra, así que sirve de copia y una versión anterior de Vela sigue pudiendo leerla (sin los cambios posteriores). Cada entrada guarda ahora `saved`, el puntero de «Seguir viendo», el historial por vídeo (`videos`: posición, duración, fecha y marca de visto o no visto), `watchedAt` para películas y el bitfield remoto con su fecha. Los textos largos de los episodios no se guardan. Probado con los datos reales de la ventana de desarrollo (tres títulos, uno en «Seguir viendo»): se migraron sin pérdidas.

Preferencias de reproducción (`player`): idiomas principal y secundario de subtítulos, activación automática, tamaño, opacidad y fondo; idioma preferido y alternativo de audio; saltos corto y largo; siguiente episodio y su cuenta atrás. Los valores se validan y acotan al leerlos.

## libmpv descargable

Para no depender de Stremio, `src-tauri/src/libmpv.rs` puede descargar una libmpv cuando el usuario lo pide (Ajustes › Reproducción, o el botón «Descargar mpv y reproducir» del aviso de error del reproductor). El archivo es una build **LGPL-2.1 o posterior** de [zhongfly/mpv-winbuild](https://github.com/zhongfly/mpv-winbuild) (`mpv-dev-lgpl-x86_64-…7z`, 29 MB; 101 MB descomprimida). Vela es MIT y no redistribuye una libmpv GPL: la descarga el equipo del usuario, no se enlaza ni se modifica y el binario es LGPL.

`src-tauri/libmpv.json` fija la versión, el tamaño, el SHA-256 y las direcciones donde está publicada, en orden: una copia sin modificar en una release de este repositorio (`libmpv-<versión>`) y la release de zhongfly, que **solo conserva 30 días** de builds. Una descarga se acepta únicamente si coincide en tamaño y SHA-256 con lo fijado, de modo que ninguno de los dos servidores necesita ser de confianza; solo se siguen direcciones HTTPS (HTTP solo hacia esta máquina, en las pruebas) y hasta cinco redirecciones. El archivo se guarda como `.partial`, se extrae solo `libmpv-2.dll` (de cualquier carpeta del 7z, con un límite de 512 MB), se comprueba que carga y tiene las funciones que Vela usa (`check_library`) y solo entonces pasa a `%LOCALAPPDATA%\com.vela.desktop\libmpv\<versión>\` junto a un `NOTICE.txt` con la licencia, el origen y el hash; las versiones anteriores se borran. Cualquier fallo lo deja todo como estaba. Ajustes puede quitarla (falla mientras un vídeo la usa, porque Windows mantiene la DLL abierta); nunca toca la de Stremio ni la de mpv.

Mantenimiento: `node dev/update-libmpv.mjs` muestra el manifiesto de la última build, `--write` lo escribe y `--mirror` sube el archivo, sin modificarlo, a una pre-release de este repositorio (publica: solo cuando se quiera; debe ser pre-release porque el actualizador lee `releases/latest/download/latest.json`). La copia de la versión fijada está publicada como pre-release `libmpv-20261101-914a11c30c` (se comprobó que su SHA-256 es el fijado) y la descarga la usa primero. Al fijar otra versión hay que publicar su copia con `--mirror` antes de que caduque la de zhongfly (30 días); si no, solo falla esa versión y se puede renovar el manifiesto en la siguiente versión de Vela.

Verificado el 1 de noviembre de 2026: la build `20261101-914a11c30c` se descarga de la dirección real, coincide con el SHA-256 de GitHub, se extrae y carga (`cargo test --release the_real_build -- --ignored`); El botón «Descargar mpv y reproducir» del aviso del reproductor se comprobó en la ventana el mismo día, descargando la build fijada y reproduciendo con ella (ver «mpv integrado»). Las pruebas con servidores locales cubren hash incorrecto, tamaño excesivo, redirección a HTTP, dirección caída con la siguiente buena, cancelación y una DLL que no pasa la comprobación.

## Motor de torrents propio

`src-tauri/src/torrent.rs` usa librqbit 9.1 (MIT, `rust-tls`). La sesión se crea al abrir Vela cuando su motor es el que abrirá los torrents (elegido en Ajustes o mediante «Automático», que usa Vela aunque Stremio esté disponible; `torrent_warm`), y si no, con el primer torrent: la carpeta `torrents` de la caché de la aplicación (`%LOCALAPPDATA%\com.vela.desktop`) se vacía al iniciar, la DHT guarda sus nodos en `dht.json` de esa caché (no en la carpeta propia de librqbit) y el cliente se anuncia como `Vela <versión>`. Escucha pares entrantes por TCP y uTP (con UPnP) y añade a cada torrent una lista de trackers públicos además de los de `sources` (los `dht:` no hacen falta). `torrent_prepare` lee primero los metadatos con un listado (60 s como máximo), elige el archivo (el `fileIdx` del addon si es un vídeo; para series, el que coincide con `SxxEyy`/`NxMM`; si no, el vídeo más grande, de modo que las muestras pierden) y añade el torrent ya limitado a ese archivo y a los subtítulos, con los pares que encontró el listado. Cada par pide a la vez el equivalente a dos piezas (entre 16 y 128 peticiones de 16 KiB) y cada torrent tiene hasta 40 pares: con más peticiones y más pares, los lentos retenían piezas del principio del archivo (las medidas están en el doc de `streaming_benchmark`). Al abrirse, el torrent empieza a bajar la cabecera del archivo y, si hace falta, su índice del final (el `moov` de un MP4 que lo lleva detrás, el final de un MKV). Un servidor HTTP en 127.0.0.1 con un token aleatorio en la ruta (`/{token}/{hash}/{índice}`) sirve los archivos con `Range`; las lecturas de `FileStream` priorizan los 32 MiB que siguen a la posición pedida, así que el reproductor salta sin esperar al resto, y cuando hay más pares que piezas en esa ventana la respuesta mantiene ventanas extra por delante para que, tras un salto, los pares trabajen cerca del reproductor. Una petición que el reproductor abandona (al saltar o cerrar) termina en el acto y deja de reservar piezas. `torrent_stats` devuelve la forma de `stats.json` de Stremio (pares vivos, vistos, semillas, velocidad, bytes). Al cerrar el reproductor, `torrent_release` borra el torrent y sus datos tras 90 s (el episodio siguiente de un pack lo reutiliza); al abrir otro torrent se borran los que no se están sirviendo.

Selección (`src/lib/torrentEngine.ts`, Ajustes › Streaming › Motor de torrents): «Automático» usa el motor de Vela; «Vela» no inicia el servidor de Stremio pero, si ya está en marcha, ofrece igualmente su conversión HLS sobre la URL local; «Stremio Service» conserva el comportamiento anterior. Verificado el 31 de octubre de 2026 con el torrent CC de Sintel de WebTorrent (`08ada5a7…`): metadatos en 0,8 s, elección automática de `Sintel.mp4` entre 11 archivos, reproducción en WebView2, salto al 60 % sin esperas, 42 pares a unos 4 MB/s.

## mpv integrado

`src-tauri/src/embedded_mpv.rs` carga libmpv en tiempo de ejecución con `libloading` (no se enlaza ni se distribuye: libmpv suele ser GPL). Busca, por orden, `VELA_LIBMPV`, `libmpv-2.dll`/`mpv-2.dll` junto al reproductor externo configurado, la que Vela descargó (`%LOCALAPPDATA%\com.vela.desktop\libmpv\<versión>\`, ver más abajo), `%LOCALAPPDATA%\Programs\Stremio\libmpv-2.dll` (Stremio 5), `%LOCALAPPDATA%\Programs\mpv\` y las mismas rutas en `Program Files`. Solo usa funciones de la API cliente presentes desde libmpv 1.x (`mpv_create`, `mpv_set_option_string`, `mpv_initialize`, `mpv_command`, `mpv_observe_property`, `mpv_wait_event`, `mpv_wakeup`, `mpv_terminate_destroy`, `mpv_error_string`).

Una ventana Win32 hija de la ventana principal (clase `VelaMpv`, creada en el hilo de la interfaz) se coloca encima de `WRY_WEBVIEW` en la zona de vídeo, en píxeles físicos que calcula la página (`getBoundingClientRect` × `devicePixelRatio`, con `ResizeObserver`); mpv dibuja en ella con `wid`. La barra superior sigue siendo HTML. Opciones: `config=no` (sin mpv.conf ni scripts del usuario), `osc=yes`, `idle=yes`, `keep-open=no`, `hwdec=auto-safe`, `ytdl=no`, cabeceras con `http-header-fields-append`, `start`, `force-media-title`, `alang`/`slang` desde las preferencias (códigos de 3 y 2 letras) y `sid=no` salvo con subtítulos automáticos. mpv se abre sin esperar a los addons de subtítulos: los de la fuente se añaden con `sub-add … auto` al cargar el archivo, y los que encuentran los addons, cuando responden (con los demás si el archivo aún no se ha cargado). Con MPV externo pasa lo mismo por su IPC (el preferido se muestra con `select` si llega después y los subtítulos automáticos están activados); VLC, que solo los acepta al arrancar, sigue esperando hasta 6 s a los addons. Atajos añadidos con `keybind`: Esc, F, doble clic y N envían `script-message vela-*` que la página recibe; K, J/L, C, A, G/H, `<`/`>`, Inicio y 0–9 hacen lo mismo que en el reproductor de Vela. Si el foco está en la página, el reproductor reenvía las teclas a mpv con `keypress` (nombres validados en Rust). Eventos `mpv-embedded`: progreso cada 0,5 s, fin, error y cierre; la página aplica las mismas reglas de progreso, visto y fin que el reproductor integrado (`useWatchProgress`) y, al terminar, pasa al siguiente episodio si está activado.

**Sin Stremio Service.** Cuando no hay conversión (el servidor no responde), lo que el reproductor integrado no puede abrir pasa a mpv integrado en lugar de ofrecer una conversión que no existe. `resolvePlayback` marca como `unsupported` los contenedores que WebView2 no abre, por la extensión del nombre que da el addon (`behaviorHints.filename`), del archivo del torrent o de la URL (AVI, DivX, WMV/ASF, FLV, MPEG, VOB, TS/M2TS, RealMedia, OGM, WTV; MP4, MOV, WebM y MKV quedan para la inspección de pistas). Con conversión, el reproductor empieza directamente por ella; sin conversión no carga el archivo: si hay libmpv cambia a mpv integrado en el acto, desde la posición guardada, y si no, el aviso explica el motivo y su acción principal es «Descargar mpv y reproducir». Ante un error del elemento de vídeo (red o «no compatible»), el reproductor pide el primer byte de la fuente por el transporte de Rust: si responde con un error HTTP o no responde, lo dice («La fuente respondió con HTTP 404…») y solo ofrece elegir otra fuente, porque ningún otro reproductor lo haría mejor. Además, un enlace directo ya no espera a saber si el servidor está: Windows tarda unos dos segundos en rechazar una conexión a 127.0.0.1 sin nadie escuchando (medido: 2,1 s), y la pregunta se hace en paralelo con un margen de 0,5 s, como con el motor de Vela.

Verificado el 1 de noviembre de 2026 en la ventana de desarrollo (WebView2 156) con el servidor apuntando a una dirección sin nada escuchando y el addon de validación: la fuente «Directo AVI» cambió sola a mpv integrado y se reprodujo hasta el final (progreso de 0 a 20 s de 20); sin libmpv, el aviso mostró «Descargar mpv y reproducir (29 MB)» como acción principal, la descarga real tardó unos 23 s (17 de descarga) y mpv reprodujo el archivo hasta el final; «Directo 404» muestra el error HTTP 404 y solo «Elegir otra fuente». El equipo de pruebas decodifica HEVC por hardware, así que el caso «HEVC sin hardware» solo está cubierto por las pruebas de componente.

Se ofrece en el aviso de error del reproductor («Reproducir con mpv integrado») y en Ajustes › Reproducción › Reproductor de vídeo (por defecto, el integrado). Con mpv elegido, `resolvePlayback` se llama en modo externo: mpv recibe la URL original con sus cabeceras, sin proxy ni conversión; las descargas se abren por su ruta (solo dentro de Descargas\Vela). Verificado el 31 de octubre de 2026 con la `libmpv-2.dll` de Stremio: HEVC/MKV de validación hasta el final, el torrent de Sintel con el motor de Vela dibujado dentro de la ventana bajo la barra HTML, ventanas hijas en el orden correcto, Escape cierra y destruye la ventana.

## Integración con Windows y uso desde el sofá

Lo que cambia en macOS y Linux (enlaces, mpv integrado, servidor de Stremio, códecs) está en [platforms.md](platforms.md).

`src-tauri/src/desktop.rs`. **Bandeja**: con la opción activada (`tray_set`, etiquetas en el idioma de la interfaz), cerrar la ventana la oculta (`CloseRequested` → `hide`) y la reproducción sigue; el icono la muestra y «Salir» desactiva el modo bandeja y cierra por el camino normal (la página guarda lo pendiente y destruye la ventana). **Enlaces**: al arrancar se registra `vela://` en `HKCU\Software\Classes\vela` apuntando al ejecutable actual (sin permisos de administrador; se actualiza tras cada actualización). `stremio://` pertenece a Stremio: Vela solo lo toma si el usuario lo activa, guarda el comando anterior en `HKCU\Software\Vela\stremio-link` y lo restaura al desactivarlo (sin tocar el nombre de la clave si ya existía). Probado el 31 de octubre de 2026 con Stremio 4: activar y desactivar deja el comando original exacto. Solo se aceptan enlaces que nombran un `manifest.json` (`stremio://detail/…` y otros se ignoran); el enlace abre el diálogo de instalación con la URL rellena y el usuario confirma. Un enlace que arranca Vela espera a que la página lo pida (`link_pending`); con Vela abierta llega por el plugin de instancia única (`tauri-plugin-single-instance`), que además trae la ventana al frente.

**Mando** (`src/lib/gamepad.ts`): Gamepad API con la asignación estándar, leída con `requestAnimationFrame` solo mientras hay un mando conectado. Cruceta o stick izquierdo = flechas con repetición; si la página no las usa (filas de tarjetas, menús, el reproductor), el foco salta al control más cercano en esa dirección (distancia en el eje + el doble de la desviación lateral, dentro del diálogo abierto si lo hay). A activa el control enfocado (en el reproductor, reproduce o pausa), B es Escape, Start reproduce o pausa, LB/RB retroceden y avanzan, Y abre la búsqueda. **Tamaño de la interfaz** (Ajustes › Teclado): zoom del propio WebView (`setZoom`, permiso `core:webview:allow-set-webview-zoom`), así `devicePixelRatio` lo refleja y la ventana de mpv integrado sigue alineada.

**Calendario** (`src/lib/calendar.ts`, `CalendarView.tsx`): episodios de las series guardadas desde hace 7 días hasta dentro de 45, sin especiales, agrupados por día local. La lista de episodios de cada serie se refresca desde su addon como mucho cada 6 horas; mientras, se usa la copia guardada.

**Catálogos largos**: las tarjetas de las cuadrículas usan `content-visibility: auto` con `contain-intrinsic-size: auto …` (el navegador no maqueta ni pinta las que no se ven y recuerda su tamaño) y `overflow-clip-margin` para no recortar el contorno de foco. Se eligió en lugar de virtualizar con JavaScript porque conserva la navegación con flechas entre tarjetas, la restauración del scroll al volver y los menús; probado con 240 tarjetas cargadas por scroll.

## Reproductor integrado: estructura

`Player.tsx` orquesta el elemento de vídeo y dibuja los controles; las piezas viven en `src/components/player/`: `useMediaSource` (fuente directa, HLS con hls.js o nativo, cambio a la conversión, sondeo de pistas), `useAudioTracks` (pistas nativas, de hls.js o del archivo; elección automática por idioma), `useSubtitles` (pistas de addons, HLS e incrustadas; cues, desfase, JASSUB; elección automática), `useWatchProgress` (posición cada 5 s, visto al 70 % realmente visto, fin pasado el 90 %), `useWaiting` (espera larga y enjambre del torrent), `useNextCountdown`, `useOverlay` (avisos breves, icono de play/pausa, ocultar controles), `shortcuts` (`handleShortcut` puro con la tabla de teclas y el oyente en fase de captura) y `panels` (popovers de pistas y velocidad). Los hooks reciben las referencias del vídeo y de hls.js; los callbacks que cambian en cada render se guardan en una ref para que el `ref` del vídeo no se vuelva a montar. Pruebas en jsdom: atajos, cuenta atrás, progreso, esperas, paneles y un humo del `Player` con el vídeo y `<dialog>` simulados.

Un fallo de la fuente se comunica a `App` una sola vez por mensaje (`onFailed` se lee de una ref). Hasta la 1.2.0 el efecto dependía del callback, que `App` crea en cada render: anotar el fallo en el historial de fuentes escribe en el almacenamiento, el estado del almacenamiento cambiaba en cada escritura y volvía a renderizar `App`, que pasaba otro callback, y así sin fin. En el ejecutable de release React lo cortaba con el error #185 («Maximum update depth exceeded») y el límite de errores sustituía el aviso del reproductor por «Esta parte de Vela dejó de funcionar»; con la build de desarrollo de React la ventana se quedaba al 100 % de CPU. Solo pasaba en escritorio (en el navegador y en jsdom el almacenamiento no notifica), por eso las pruebas no lo veían; ahora una prueba lo reproduce. Además `App` solo observa el motor y el último error del almacenamiento (`useStorageProblem`), no el número de cambios pendientes, así que ya no se vuelve a renderizar con cada escritura. Comprobado el 1 de noviembre de 2026 con el ejecutable de release y la fuente «Directo 404» del addon de validación.

## Registro y diagnóstico

`logging.rs` escribe `logs/vela.log` en la carpeta de datos (una línea por entrada: fecha UTC, nivel, origen `rust` o `ui`, mensaje; rotación a 2 MB con dos archivos antiguos). Rust registra el arranque, la copia diaria, los fallos de la base de datos y de las descargas y los `panic` (gancho instalado al inicio). La interfaz (`src/lib/log.ts`) registra los errores no capturados (`error`, `unhandledrejection`, salvo `AbortError`), los fallos de escritura del almacenamiento, los errores del elemento de vídeo (solo el código) y los fallos de una vista capturados por `ErrorBoundary` (`Primitives.tsx`), que muestra el error en el sitio de la vista con «Reintentar» en lugar de dejar la ventana en negro; el límite es de 120 líneas por minuto. No se registran URL de addons ni de fuentes (pueden llevar tokens). «Copiar diagnóstico» (Ajustes › Acerca de) compone versión, navegador, pantalla, estado del almacenamiento, si Stremio Service está instalado y los últimos 64 KB del registro; WebView2 deja colgada `navigator.clipboard.writeText` cuando Tauri no responde a la petición de permiso, así que tras 1,5 s el informe se guarda como `logs/vela-diagnostico-<fecha>.txt` y se muestra en el Explorador.

## Información traducida

Cinemeta 3.0.14 solo devuelve inglés: ni `Accept-Language` ni un extra `language` cambian la respuesta (comprobado el 29 de octubre de 2026). El addon comunitario de TMDB declara solo identificadores `tmdb:` y su instancia pública respondía 504. Vela usa la API v3 de TMDB con la clave de cada usuario ([tmdb.ts](../src/lib/tmdb.ts)): `/find/{imdb}?external_source=imdb_id`, después `/movie/{id}` o `/tv/{id}` y `/tv/{id}/season/{n}` en el idioma de Ajustes › Información. Se traducen título, sinopsis, géneros y títulos y sinopsis de episodios del detalle y del reproductor; lo que TMDB no tiene (o los «Episodio N» sin traducir) se queda con el texto de Cinemeta. La clave se guarda en el Administrador de credenciales de Windows. Comprobado contra TMDB solo el rechazo de una clave inválida; la traducción real necesita una clave y está cubierta por pruebas con respuestas simuladas. Las tarjetas de los catálogos siguen mostrando el nombre del addon, y el nombre que se sincroniza con Stremio es el de Stremio.

## Idiomas de la interfaz

La interfaz está en español (el original) e inglés, sin dependencias nuevas ([i18n.ts](../src/lib/i18n.ts)). Los textos viven en [es.ts](../src/locales/es.ts) y [en.ts](../src/locales/en.ts), con claves planas agrupadas por zona (`player.*`, `settings.*`, `detail.*`…); `en.ts` está tipado con las claves de `es.ts`, así que `tsc` falla si falta una traducción, y `i18n.test.ts` comprueba que ambos diccionarios tienen las mismas claves y los mismos `{parámetros}`. `t(clave, { nombre })` interpola y deja visibles los parámetros que faltan; `plural(n, "x.one", "x.other")` elige la forma (las dos lenguas usan una y otra). Fechas, números y orden alfabético usan el idioma activo (`formatDate`, `formatNumber`, `compareText`, `locale()`), y `languageLabel` nombra los idiomas con `Intl.DisplayNames` en ese idioma.

El idioma se elige en Ajustes › Información › «Idioma de la interfaz» (Sistema, Español, English) y se guarda en `vela.ui.language`; «Sistema» es español si el idioma del sistema empieza por `es` e inglés en otro caso. Se resuelve una sola vez al cargar el módulo (la base de datos ya está cargada antes de importar `App`) y cambiarlo recarga la ventana. Es independiente del idioma de la información de TMDB (`metadataLanguage`). Las pruebas se ejecutan en español (`src/test-setup.ts`).

No se traducen los datos con los que el código compara (vocabularios de géneros de `recommend.ts`, `tmdbCatalogs.ts` y `genres.ts`, palabras clave de fuentes), el contenido del addon de demostración Open Cinema, los mensajes del registro (en inglés) ni los nombres de los filtros de género de TMDB, que también se envían al addon. Límite conocido: los mensajes de error que devuelve Rust (`src-tauri/src/*.rs`, unos 50) siguen en español y se muestran tal cual también con la interfaz en inglés.

## Actualizaciones

Desde 0.3.2 se usa [tauri-plugin-updater](https://v2.tauri.app/plugin/updater/) 2.13.1 con comandos propios ([updater.rs](../src-tauri/src/updater.rs), [updates.ts](../src/lib/updates.ts)): `update_check` consulta `latest.json` de la última release de GitHub y `update_install` descarga, verifica la firma minisign con la clave pública de `tauri.conf.json`, ejecuta el instalador NSIS en modo pasivo (en macOS sustituye la `.app`, en Linux la AppImage) y reinicia. La comprobación al arrancar solo ocurre en compilaciones de release y se puede desactivar. Ver «Actualización automática» en el README para la clave y el workflow.

## Auditoría de Stremio Tech Update #86

[Tech Update #86](https://blog.stremio.com/stremio-tech-update-86-stremio-update-for-macos-and-ios/) (22 de octubre de 2026) describe Stremio 2.1 para iOS, iPadOS, tvOS y macOS. No se ha copiado ningún parche: cada punto se comprobó en el código de Vela, se reprodujo cuando era posible y se cubrió con pruebas.

| Punto del artículo | Estado en Vela | Comprobación |
| --- | --- | --- |
| Subtítulos que se solapan | Existía: el overlay mostraba todas las cues activas, también repetidas. Corregido. | `activeCues` (unitaria). |
| Selección automática de pistas, incluidas las incrustadas | No existía. Implementada con idioma principal y secundario; incluye pistas incrustadas y no subtitula si el audio ya está en el idioma principal. | Ventana Tauri con MKV real; e2e. |
| Cambios de estilo que no se aplican | No existía configuración. Implementada con variables CSS aplicadas en vivo. | e2e de estilo y persistencia. |
| Detección de formato y archivos dañados | Existía: se decidía por extensión y un HTML se convertía en VTT vacío. Corregido: detección por contenido y error explícito. | Unitarias; e2e con `broken.srt`; ventana Tauri. |
| Subtítulos duplicados | Existía para el mismo archivo ofrecido por el stream y por un addon con otro código de idioma (`spa`/`es`). Corregido por URL. | Unitaria; e2e; ventana Tauri. |
| Elegir un idioma selecciona su primer subtítulo | No aplicaba (menú plano). Implementado en el panel. | e2e. |
| Emparejado de subtítulos con el archivo | Ya resuelto: se envían `videoHash`, `videoSize` y `filename`. | Unitaria existente. |
| El audio alternativo respeta el idioma secundario | No existía selección de audio. Implementada con preferido y alternativo. | Ventana Tauri (pista española activada). |
| Paginación con títulos repetidos | Ya resuelto en pantalla (se deduplicaba), pero se reprodujo un bucle: un addon que ignora `skip` hacía pedir páginas indefinidamente. Corregido. | `.tmp/repro-pagination.mjs` (50 peticiones sin títulos nuevos) y unitaria de `nextCatalogSkip`. |
| Filtros, estado de navegación y scroll al abrir otro catálogo | Existía: al volver se perdían catálogo y género, el scroll no volvía arriba al cambiar de catálogo y solo se mostraba el filtro de género. Corregido. | e2e de navegación. |
| Error cuando falla una página | Ya resuelto (error con reintento al final de la rejilla). | — |
| Reproductor que se declara listo antes de tiempo y transiciones de carga | Existía: `canplay` ponía «reproduciendo». Corregido con estados explícitos. | e2e y ventana Tauri. |
| Marcas de la línea de tiempo | La burbuja de tiempo podía salirse por los bordes. Corregido. | Visual. |
| Pantallas que quedan tras cerrar el reproductor | No reproducido: el diálogo y sus menús se desmontan al cerrar. | e2e existente. |
| Ventana de siguiente episodio en pantallas estrechas | Nueva función; diseño adaptado a ventanas estrechas. | Visual. |
| Reproductores externos con callbacks antiguos | Nueva función; cada sesión se elimina al recibir su cierre y los escuchas se registran una vez. | libmpv real. |
| Mensajes engañosos sin conexión y errores de sincronización | Existía: sin red se culpaba al addon, y los errores de protocolo y Rust estaban en inglés. Corregido (mensaje de conexión y textos en español). Los errores de sincronización ya se mostraban en la cuenta. | Unitarias actualizadas. |
| Inicio de sesión: cancelar la vinculación, foco, mostrar contraseña | Cancelar ya detenía el sondeo; el foco se perdía y no había botón para mostrar la contraseña. Corregido. | Revisión de código. |
| Abrir un episodio conserva la navegación de la serie; barras de progreso correctas | Existía: solo había progreso para el último episodio y al volver se perdían temporada y panel. Corregido con historial por episodio y estado en la ruta. | e2e. |
| Indicador de visto que tapa insignias | Nueva marca de visto, situada sin solapar el botón de guardar ni el progreso. | Visual. |
| Botones y elementos de menú desactivados que se activan | No reproducido: son botones `disabled`. | — |
| Tarjetas de addons que no se actualizan | Existía: el manifiesto quedaba congelado al instalar (el addon de validación no mostraba su nuevo recurso de subtítulos). Corregido con actualización por `id`. | Ventana Tauri; unitaria. |
| Varias copias configuradas del mismo addon en las fuentes | Existía: el filtro las mezclaba por nombre. Corregido (filtro por URL y numeración). | Revisión de código. |
| La biblioteca conserva su estado al cambiar de pestaña | Existía la pérdida de pestaña y filtro al volver. Corregido. | e2e de navegación. |
| Ajustes por tareas, opacidad en porcentaje, solo opciones disponibles | Ajustes reorganizados (Subtítulos, Audio, Reproducción, Reproductor externo solo en escritorio). | Ventana Tauri. |
| El salto configurado se usa en todas partes | Nueva preferencia usada en teclas, botones, títulos y tabla de atajos. | e2e. |
| Animaciones con «Reducir movimiento» | El CSS ya lo respetaba, pero los desplazamientos suaves por JavaScript no. Corregido. | Revisión de código. |
| Volver a pulsar la sección actual | Ahora vuelve al principio de la sección. | Revisión de código. |
| Aviso antes de instalar addons que reciben actividad | No aplica: Vela no envía actividad a addons. | — |
| Calendario y previsualizaciones en Descubrir | Fuera de esta fase. | — |
| Descargas, perfiles, plegables, VoiceOver, tvOS, spoilers | No aplica (Vela no tiene esas funciones o plataformas). | — |

## Verificación

Primera versión (0.1.0): 50 pruebas unitarias, 7 flujos Playwright, 4 pruebas Rust del transporte y 14 comprobaciones del proxy, más una comprobación manual del ejecutable con Cinemeta y un tráiler MP4.

Versión 0.2.0, 29 de octubre de 2026:

- 68 pruebas unitarias (protocolo, almacenamiento, servidor de streaming, API de cuenta y planificador de sincronización), 8 flujos Playwright (incluido el historial, el menú contextual por teclado y los atajos del reproductor) y 7 pruebas Rust (transporte GET/POST, argumentos de MPV y nombres de secretos). `cargo clippy -- -D warnings` y `cargo fmt --check` sin avisos.
- Ventana de desarrollo y ejecutable de release controlados por CDP de WebView2 (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=…`). El ejecutable de release carga su interfaz desde `http://tauri.localhost` sin Vite; se comprobó Cinemeta por IPC Rust, búsqueda, tráiler MP4, torrent mediante el servidor de Stremio, conversión HLS de HEVC y el almacén de credenciales de Windows.
- Los casos del servidor de streaming y de la cuenta están en las secciones anteriores. Las pruebas Playwright usan proveedores controlados; las capturas y scripts de CDP quedan en `.tmp/`, ignorado por git.

Versión 0.3.0, 29 de octubre de 2026:

- 99 pruebas unitarias (nuevas: subtítulos e idiomas, bitfield con los vectores de stremio-core, episodios, migración v1→v2, historial, sincronización de temporales, puntero y vistos, paginación, actualización de manifiestos), 13 flujos Playwright (nuevos: panel de subtítulos con Windows‑1252, duplicados, archivo dañado y desfase; estilo y selección automática; siguiente episodio por `bingeGroup` y «Seguir viendo»; restauración de catálogo, foco y temporada; marcar vistos desde el menú contextual) y 11 pruebas Rust (nuevas: estado de MPV, argumentos IPC y seguimiento de una tubería con nombre real). `cargo clippy -- -D warnings` y `cargo fmt` sin avisos.
- En la ventana Tauri, por CDP, con Stremio 4.22.3 y el addon de validación: MKV con dos audios y tres subtítulos (cambio de audio medido por frecuencia, SRT incrustado español, ASS incrustado con estilos por JASSUB, SRT externo Windows‑1252, ASS externo, archivo dañado), desfase, preferencias automáticas, HEVC convertido a HLS nativo, serie de tres episodios con cuenta atrás, cambio por `bingeGroup`, vistos y «Seguir viendo», y libmpv real por IPC.
- Prueba simulada no es validación real: los flujos Playwright usaban addons, subtítulos y vídeo controlados en Chromium; la cuenta de Stremio sigue sin probarse con datos reales.
- Después de la 0.3.0 se retiraron las pruebas de interfaz con Playwright por su duración. Quedan las pruebas unitarias (Vitest) y Rust; la interfaz se comprueba a mano en la ventana Tauri (por CDP, con los scripts de `.tmp/`). El vídeo de prueba pasó de `tests/fixtures/` a `dev/media/playback.mp4`, que usa el addon de validación.

## Subtítulos incrustados sin servidor

El sondeo propio identifica las pistas, pero no extrae sus eventos. Se evaluó la extracción completa de ASS con `node dev/measure-embedded-subtitles.mjs`: en el MKV sintético de 40 s, FFmpeg leyó 13.640.481 bytes (todo el archivo, sin seeks) para generar 768 bytes de ASS; tres ejecuciones locales tardaron 46, 40 y 41 ms. FFmpeg se usa solo como herramienta de desarrollo, no se distribuye ni se ejecuta desde Vela.

Esta medición demuestra el coste de lectura de esa estrategia de extracción completa, no de todos los demuxores posibles. Aplicarla al torrent obligaría a obtener datos del vídeo antes de disponer de todos los subtítulos. No se ha implementado un demuxor incremental con seek, lacing, compresión y fuentes adjuntas en JavaScript. Se elige mpv integrado para los subtítulos incrustados sin servidor: el panel Audio y subtítulos detecta las pistas y ofrece abrirlos con mpv o descargar libmpv. Conserva la posición y activa la selección automática de subtítulos solo para esa sesión. Los subtítulos externos siguen disponibles en el reproductor HTML.

Verificado en Tauri con el MKV sintético multipista sin servicio: el panel muestra la acción y cambia a mpv, que empieza a reproducir. La activación de subtítulos de la sesión se cubre también con prueba de componente; no se ha comprobado cada códec de subtítulo ni una muestra con fuentes adjuntas.

## Automático y prueba con piezas de 4 MiB

«Automático» usa el motor de Vela en escritorio y lo precalienta al abrir la aplicación, aunque Stremio esté instalado o responda. La opción explícita Stremio Service conserva su comportamiento. Un servicio que ya esté disponible puede seguir ofreciendo conversión opcional; Automático no lo inicia para abrir torrents.

El magnet de Dune ya no estaba disponible. En su lugar, `cargo test --locked large_piece_loopback_benchmark -- --ignored --nocapture` crea un archivo sintético de 64 MiB con piezas de 4 MiB, un seed y tres sesiones de descarga con cachés vacías. Sin DHT, trackers ni descubrimiento local: un peer TCP conocido en loopback. Se solicitan a la vez el principio y el último MiB del archivo a través del servidor HTTP del motor de Vela. Los bytes entregados en orden y los descargados coinciden con 67.108.864 en cada ejecución; se comprueba además el contenido de una petición Range.

Resultado en compilación de depuración: primer byte a 93/72/90 ms, archivo completo a 627/633/728 ms y último MiB a 58/42/53 ms. Ventana de peticiones de producción para esas piezas: 128 bloques. Es una prueba controlada del flujo de red, verificación de piezas y entrega HTTP; no mide DHT, NAT, latencia de Internet, peers lentos ni reproducción de Dune. No se extrapola esa velocidad a enjambres públicos y no se ajustan parámetros de red a partir de este resultado. La prueba es optativa para no meter 192 MiB de tráfico de loopback en cada suite.

## Temporada completa con el motor de Vela

`streams_a_complete_season_from_one_torrent` crea un torrent multipista con tres episodios y un SRT, y usa un seed TCP y una sesión de descarga sin DHT ni trackers. Cada petición pasa por `Running::prepare` con temporada/episodio y por el servidor HTTP propio; compara todos los bytes recibidos y verifica que sigue siendo el mismo torrent. La suite usa datos sintéticos pequeños; para repetir con los tres MP4 reproducibles generados por FFmpeg:

```powershell
# Desde src-tauri, con los medios ya generados mediante dev/make-validation-media.mjs.
$env:VELA_SEASON_MEDIA = (Resolve-Path ../.tmp/media).Path
cargo test --locked streams_a_complete_season_from_one_torrent -- --nocapture
Remove-Item Env:VELA_SEASON_MEDIA
```

Resultado real: episodios 1/2/3 recibidos completos, 2.431.953 / 2.435.031 / 2.436.244 bytes, con selección `S01E01`/`S01E02`/`S01E03` y reutilización de sesión. Esto valida transporte y selección con MP4 reales, no el visionado continuo de la temporada en la interfaz.

La regresión con archivos pequeños reveló un atasco al cambiar desde una selección ya descargada: librqbit podía entregar solo la pieza compartida del episodio siguiente. `select` pausa esa selección terminada antes de actualizar los archivos y vuelve a abrirla cuando el episodio nuevo está incompleto. La prueba comprueba los tres episodios, incluido ese caso.

RAR/ZIP/7z y volúmenes RAR no se extraen. Una fuente directa o un nombre del addon con esa extensión muestra un error antes de preparar el servicio. Los torrents sin vídeos siguen mostrando que no contienen un archivo reproducible. No se añaden rutas de extracción ni se atribuye a mpv soporte para esos archivos remotos.

## Estado de «Vela sin Stremio» (1 de noviembre de 2026)

Los PR #2–#9 se fusionaron en orden en `next`. La versión 1.3.0 reúne estos cambios y el explorador de addons que ya estaba en `main`. Su paso a `main` y publicación se valida mediante un PR de integración y el workflow Release; las limitaciones descritas abajo siguen vigentes.

- Punto 1: implementado en `fix/player-error-freeze`, PR #3 contra `libmpv-download`.
- Punto 2: implementado en `feat/play-without-service`, PR #4 contra `fix/player-error-freeze`.
- Punto 3: implementado en `feat/native-track-probe` (parte del punto 2). El lector propio inspecciona Tracks/Info de Matroska y los índices MP4 mediante HTTP Range, sin bloquear el inicio del vídeo. El sondeo del servicio queda como respaldo cuando el lector falla y existe conversión. Detecta audio no decodificable para pasar a mpv o proponer su descarga.
  - Verificación automática: `pnpm test` (337 pruebas en 47 archivos), `pnpm build`, `cargo fmt --check`, `cargo clippy --locked -- -D warnings` y `cargo test --locked` (59 correctas, 2 ignoradas). Incluye comparación con FFprobe sobre los medios locales disponibles, límites ante índices dañados y regresión del ciclo de vida de mpv con StrictMode.
  - Ventana Tauri de desarrollo por CDP, sin servicio (`127.0.0.1:11999`): lectura real de H.264 MP4, DTS MKV, MP4 con dos audios y MKV con dos audios y tres subtítulos. Una petición por archivo, hasta 256 KiB, 9–28 ms en el servidor local de validación (no mide una red externa ni un torrent). DTS cambia a mpv integrado y comunica progreso de 0 a 4,1 s de 20 s durante la observación. StrictMode queda activado: el montaje descartado ya no abre una sesión nativa que luego cierre la válida.
- Punto 4: implementado en `feat/native-header-proxy`, desde el punto 3. Proxy Rust para `<video>`, con pruebas reales HTTP y HTTPS; 340 pruebas frontend y 59 Rust correctas (2 ignoradas), build, formato y Clippy correctos.
- Punto 5: implementado en `feat/embedded-subtitles-without-service`, desde el punto 4. Medición reproducible y alternativa mpv explícita en el panel; 341 pruebas frontend, 59 Rust correctas (2 ignoradas), build, formato y Clippy correctos.
- Punto 6: implementado en `feat/automatic-vela-engine`, desde el punto 5. Automático usa Vela aunque Stremio responda. Benchmark reproducible con datos sintéticos, peer TCP y piezas de 4 MiB completado; no mide un enjambre público. Dune sigue sin verificar porque el usuario ya no tiene su magnet. 341 pruebas frontend y 59 Rust correctas (3 ignoradas, una de ellas el benchmark ejecutado aparte), build, formato y Clippy correctos.
- Punto 7: implementado en `docs/standalone-limits-and-season-validation`, desde el punto 6. README y orden pendiente actualizados; RAR y adjuntos JASSUB documentados como límites, error de archivos comprimidos y validación TCP de tres episodios. Corregido el atasco al seleccionar otro episodio tras completar la descarga. 342 pruebas frontend y 60 Rust correctas (3 ignoradas), build, formato y Clippy correctos.
- Worktree: `C:\Users\reliu\Documents\Vela-standalone`; target de Cargo propio en `src-tauri/target`. Pruebas de ventana con identificador `com.vela.dev`, perfil `.tmp/wv2` y `LOCALAPPDATA` aislado. No tocar los datos de `com.vela.desktop` ni los procesos de otras sesiones. Al finalizar se cerró el ejecutable de validación y se retiró el registro de `vela://` que apuntaba al ejecutable temporal. No se crearon tags ni releases ni se fusionaron los PR.

## Orden de trabajo pendiente

La [matriz del primer sprint](validation.md) convierte estos puntos en casos con
criterios de aceptación y registra la evidencia nueva. Ajustes › Biblioteca ya
permite revisar y restaurar copias locales con respaldo previo y reemplazo
transaccional. Las escrituras del estado anterior se retienen hasta recargar,
y el caché de cuenta no se restaura: hay que volver a vincular Stremio para
reanudar la sincronización. En un perfil infantil protegido se debe entrar
primero en el perfil principal con su PIN. La restauración desde la ventana
sigue pendiente de comprobación nativa; las pruebas Rust y de componentes no la
sustituyen. La restauración manual descrita en almacenamiento sigue siendo una
alternativa con la aplicación cerrada.

El segundo bloque completa la importación de exportaciones JSON de biblioteca:
combina por timestamps dentro del perfil elegido, conserva títulos locales y
crea una copia previa en escritorio. La exportación también está disponible si
solo hay historial. Las copias manuales se rechazan si quedan cambios sin guardar.
El refresco inicial de manifiestos y las comprobaciones manuales comparten el
diagnóstico visible en Addons: estado/fecha de sesión, reintento y protección
frente a respuestas de instalaciones antiguas. Esto no valida las fuentes del
addon ni la reproducción. Las pruebas y los recorridos nativos pendientes están
registrados en la matriz.

El tercer bloque añade una guía de primer arranque, opcional y retomable desde
Ajustes › Acerca de. Detecta instalaciones nuevas antes de cargar los stores,
reutiliza las pantallas de cuenta/addons y el reproductor, y separa el inicio de
la demo de la confirmación manual de imagen y sonido. Se corrigieron las
preparaciones que cruzaban un cambio de perfil y el respaldo de preferencias
todavía implícitas en una instalación nueva. La pantalla inicial se observó en
Tauri; un aviso de firewall impidió completar el recorrido. La matriz registra
esa comprobación parcial, los límites y el fallo intermitente de temporada TCP
que no se reprodujo en las repeticiones posteriores.

1. Rendimiento en enjambres públicos con piezas grandes, peers lentos, NAT y saltos: el benchmark de 4 MiB es local. Dune no se ha probado porque el usuario ya no tiene su magnet.
   - El primer sprint añadió una prueba pública con Sintel (piezas de 128 KiB): primer byte en 2 s y archivo completo. El salto posterior leyó datos ya descargados. Los detalles están en la matriz; siguen pendientes las piezas grandes en Internet y los saltos a piezas ausentes.
2. Temporada completa de un enjambre público: el motor de Vela se ha validado con tres MP4 sintéticos por TCP y comprobación íntegra de bytes. Falta repetir reproducción y siguiente episodio en la interfaz con ese enjambre y con Stremio Service.
3. Fuentes adjuntas de MKV para JASSUB: implementar un lector propio de Attachments/SeekHead y probar fuentes/ASS reales. La ruta `/hlsv2/{id}/source/attachment/{n}` sigue siendo del servicio; no hay extracción propia ni una prueba que garantice tipografía exacta. Por ahora, usar mpv para esos archivos.
4. RAR y archivos por volúmenes: no soportados; no se ha integrado `rar-stream` ni un descompresor. Cualquier soporte futuro necesita límites de disco, cancelación, tratamiento de contraseñas y validación de rutas de extracción.
5. Sondeo propio de otros contenedores, HLS con cabeceras sin extensión y `proxyHeaders.response`; demuxor incremental de subtítulos solo si se mide su coste de red y seek.
6. Cuenta con credenciales reales, ejecución oficial de MPV y cambio de audio de la conversión HLS: siguen pendientes las validaciones específicas descritas arriba.
7. Firmar el instalador.

## Referencias complementarias y límites de la investigación inicial

La investigación inicial también señaló [enginefs](https://github.com/Stremio/enginefs), [rar-stream](https://github.com/Stremio/rar-stream), [rar-http](https://github.com/Stremio/rar-http), [mkv-ebml](https://github.com/Stremio/mkv-ebml) y [get-tracks-data](https://github.com/Stremio/get-tracks-data) como piezas relacionadas. No se han adoptado ni se ha demostrado que permitan reconstruir por completo el servidor actual.

La alternativa de terceros [stremio-server-go](https://pkg.go.dev/github.com/M0Rf30/stremio-server-go) es una pista para evaluar, no una dependencia elegida ni una sustitución validada. Los bindings [core-kotlin](https://github.com/Stremio/stremio-core-kotlin) y [core-swift](https://github.com/Stremio/stremio-core-swift), así como clientes móviles/TV, quedan fuera de la implementación Windows; no se infiere el estado de los clientes completos a partir de esos puentes.

Los porcentajes de lenguaje, recuentos de issues/commits, fechas de actividad y estados de archivo del resumen inicial no se utilizan como evidencia de arquitectura o mantenimiento. Las hipótesis sobre consumo de recursos necesitan mediciones de Vela y Stremio bajo las mismas condiciones; elegir Tauri o un servidor nativo no demuestra por sí solo una mejora cuantificada. Los enlaces upstream apuntan a ramas que pueden cambiar y deben revisarse al implementar cada integración.
