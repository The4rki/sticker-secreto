# Sticker Secreto

Esconde un mensaje cifrado en cinco fotos y lo recupera aunque WhatsApp las convierta en stickers (recorte del fondo, cambio de tamaño y recompresión).

- **Un solo archivo HTML**: sin instalar nada, sin servidores y sin internet. Las fotos, el mensaje y la contraseña no salen del dispositivo.
- **IA local**: dos redes (U²-Net pequeño y Magic Touch) predicen qué parte de la foto conservará el recorte del sticker; el mensaje se esconde solo ahí.
- **Cifrado autenticado**: AES-256-GCM con clave derivada de la contraseña (PBKDF2, 600 000 iteraciones).
- **Repartido en cinco**: código de borrado Reed-Solomon; según el tamaño del mensaje, basta con 2, 3, 4 o 5 de los stickers.
- **Resistente a la compresión**: inserción QIM en frecuencias medias de la DCT, código convolucional, CRC-32 y pilotos con Fourier-Mellin para realinear.

Para usarla, lee la [guía de usuario](GUIA-DE-USUARIO.md).

## Descargar y verificar

1. Descarga `Sticker-Secreto.html` desde la sección **Releases** de este repositorio.
2. Comprueba que su SHA-256 coincide con el de `SHA256SUMS.txt`:

| Sistema | Comando |
|---|---|
| Windows (PowerShell) | `Get-FileHash .\Sticker-Secreto.html` |
| macOS | `shasum -a 256 Sticker-Secreto.html` |
| Linux | `sha256sum Sticker-Secreto.html` |

## Construir la aplicación desde el código

Los dos scripts unen `plantilla.html`, `app.js`, `nucleo/` y `modelos/` en un único `Sticker-Secreto.html` y muestran su SHA-256, que debe coincidir con `SHA256SUMS.txt`. No necesitan dependencias ni internet.

**Windows (PowerShell 5.1, incluido en Windows):**

```
powershell -ExecutionPolicy Bypass -File .\construir.ps1
```

**macOS y Linux, opción 1 (Python 3.8 o superior):**

```
python3 construir.py
```

**macOS y Linux, opción 2 ([PowerShell 7](https://learn.microsoft.com/powershell/scripting/install/installing-powershell)):**

```
pwsh ./construir.ps1
```

## Estado por plataforma

| Plataforma | Estado |
|---|---|
| Windows 11 + Chrome / Edge | Probado de extremo a extremo con stickers reales de WhatsApp |
| Windows: construcción con `construir.ps1` | Probada: reproduce exactamente el SHA-256 publicado |
| macOS / Linux + Chrome, Firefox o Safari | Pendiente de prueba (fase 2) |
| macOS / Linux: `construir.py` y `pwsh ./construir.ps1` | Pendiente de prueba (fase 2) |
| Android / iOS | Pendiente (fase 2) |

## Estructura

| Ruta | Contenido |
|---|---|
| `plantilla.html` | Página y estilos |
| `app.js` | Interfaz: fotos, selección, crear y leer |
| `nucleo/` | Cifrado, Reed-Solomon, inserción, lector, IA y OpenCV.js |
| `modelos/` | `u2netp.onnx` y `magic_touch.tflite` |
| `construir.ps1`, `construir.py` | Unen todo en un solo archivo |

## Capacidad

Hasta 140 bytes de texto (UTF-8). Cada sticker lleva 39 bytes útiles y el cifrado añade 46 bytes fijos.

| Mensaje | Stickers necesarios |
|---|---|
| Hasta 32 bytes | 2 de 5 |
| 33 a 71 bytes | 3 de 5 |
| 72 a 110 bytes | 4 de 5 |
| 111 a 140 bytes | 5 de 5 |

## Límites

- Protege el **contenido** con cifrado fuerte, pero no garantiza que la imagen pase inadvertida ante un análisis forense experto.
- No anonimiza: WhatsApp sigue viendo quién envía qué a quién.
- WhatsApp puede cambiar su forma de recortar o comprimir en futuras versiones.

## Licencia

Código propio bajo licencia MIT (ver `LICENSE`). Los componentes de terceros (OpenCV.js, U²-Net pequeño y Magic Touch, todos Apache 2.0) se describen en `AVISOS-DE-TERCEROS.md`; el texto de esa licencia está en `LICENCIA-APACHE-2.0.txt`.

Uso legal y responsable. La herramienta no aprovecha ninguna vulnerabilidad: usa la función normal de stickers de WhatsApp.
