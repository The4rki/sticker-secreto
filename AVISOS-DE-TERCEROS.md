# Avisos de terceros

Sticker Secreto (código propio, licencia MIT, ver `LICENSE`) incluye los siguientes componentes de terceros, sin modificar. Cada uno conserva su licencia. El texto completo de la licencia Apache 2.0 está en `LICENCIA-APACHE-2.0.txt`.

## OpenCV.js 4.13.0

- Archivo: `nucleo/opencv-source.js`
- Autoría: OpenCV team y colaboradores — https://opencv.org
- Licencia: Apache License 2.0
- Uso en la app: procesamiento de imagen y ejecución de las dos redes neuronales con el módulo DNN.
- El archivo es el resultado de compilar OpenCV a JavaScript y WebAssembly con Emscripten, cuyo código de soporte se distribuye con licencia MIT / University of Illinois.

## U²-Net pequeño (u2netp)

- Archivo: `modelos/u2netp.onnx`
- SHA-256: `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`
- Autoría: Xuebin Qin, Zichen Zhang, Chenyang Huang, Masood Dehghan, Osmar R. Zaiane y Martin Jagersand — https://github.com/xuebinqin/U-2-Net
- Licencia: Apache License 2.0
- Cita: Qin, X. et al. (2020). *U²-Net: Going Deeper with Nested U-Structure for Salient Object Detection*. Pattern Recognition, 106, 107404.
- Uso en la app: encontrar el objeto principal de cada foto.

## Magic Touch (MediaPipe Interactive Segmenter)

- Archivo: `modelos/magic_touch.tflite`
- SHA-256: `e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25`
- Autoría: Google (MediaPipe) — https://developers.google.com/edge/mediapipe/solutions/vision/interactive_segmenter
- Licencia: Apache License 2.0, según la documentación y la ficha del modelo publicadas por Google.
- Uso en la app: recortar con precisión el objeto a partir de un punto, como un toque largo en el teléfono.
- La ficha del modelo declara fuera de su alcance la vigilancia, el reconocimiento de identidad y segmentar a personas sin su consentimiento. Sticker Secreto solo lo usa para separar el objeto principal de las fotos que elige quien usa la app, en su propio equipo.
