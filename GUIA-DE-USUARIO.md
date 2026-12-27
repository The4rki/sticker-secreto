# Guía de usuario de Sticker Secreto

Sticker Secreto esconde un mensaje cifrado dentro de cinco fotos. Aunque WhatsApp las convierta en stickers (recortando el fondo y comprimiéndolas), el mensaje se puede leer después con la contraseña.

No hay que instalar nada ni tener internet. Todo pasa en tu propio dispositivo: tus fotos y tu mensaje no se envían a ningún sitio.

## 1. Abrir la aplicación

1. Descarga el archivo `Sticker-Secreto.html`.
2. Haz doble clic. Se abre en tu navegador.

Está probada en Windows con Chrome y Edge. Al ser una página que funciona sin conexión, debería funcionar igual en macOS y Linux con un navegador actualizado; esas pruebas están en curso.

### Comprobar que el archivo es el original (opcional)

Compara su huella SHA-256 con la publicada en `SHA256SUMS.txt`:

- Windows (PowerShell): `Get-FileHash .\Sticker-Secreto.html`
- macOS: `shasum -a 256 Sticker-Secreto.html`
- Linux: `sha256sum Sticker-Secreto.html`

Si no coincide, no la uses.

## 2. Esconder un mensaje

1. En **1. Elige las fotos**, carga **5 fotos** con un objeto principal claro: una persona, un animal, un personaje.
2. Espera unos segundos: la app marca el objeto que WhatsApp conservará al hacer el sticker.
3. Si la selección no es buena, usa **Elegir objeto** (un toque), **Añadir parte**, **Pincel** o **Borrador**, y **Deshacer** si te equivocas.
4. En **2. Esconde el mensaje**, escribe el **mensaje** (hasta 140 bytes) y una **contraseña** de al menos 12 caracteres.
5. Pulsa **Crear imágenes**. Obtienes 5 imágenes con el mensaje dentro.

## 3. Enviar

Pasa las 5 imágenes a tu teléfono y conviértelas en stickers de WhatsApp como siempre (mantener pulsado el objeto de la foto o usar el creador de stickers). Después envía los stickers.

La contraseña **no** se envía por el mismo chat: compártela en persona o por otro medio.

## 4. Leer un mensaje

1. Guarda los stickers en tu ordenador **como archivos**, con su fondo transparente (no hagas captura de pantalla).
2. Abre `Sticker-Secreto.html` y ve a **3. Lee los stickers**.
3. Carga los stickers, escribe la contraseña y pulsa **Leer mensaje**.

No hacen falta las fotos originales ni todos los stickers.

## ¿Cuántos stickers hacen falta?

Depende del tamaño del mensaje. El contador bajo el mensaje te lo dice mientras escribes.

| Tamaño del mensaje | Stickers para leerlo | Se pueden perder |
|---|---|---|
| Hasta 32 bytes | 2 de 5 | 3 |
| 33 a 71 bytes | 3 de 5 | 2 |
| 72 a 110 bytes | 4 de 5 | 1 |
| 111 a 140 bytes | 5 de 5 | Ninguno |

Ojo: son bytes, no letras. Una tilde, la ñ, ¿ y ¡ ocupan 2 bytes; un emoji, 4.

## Consejos

- Usa una contraseña larga que no uses en otro sitio. Si la olvidas, el mensaje no se puede recuperar.
- Elige fotos donde el objeto sea grande. Los objetos muy finos (por ejemplo, unas zapatillas) a veces no tienen sitio suficiente.
- Si un sticker no se lee, prueba con los demás: el mensaje está repartido entre los cinco.

## Límites

- El mensaje está cifrado (AES-256-GCM), pero un análisis experto puede notar que la imagen lleva algo. La seguridad está en la contraseña, no en que nadie lo note.
- WhatsApp puede cambiar su forma de recortar en futuras versiones.
- Úsala de forma legal y responsable.
