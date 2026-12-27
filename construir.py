#!/usr/bin/env python3
"""Une plantilla.html, app.js, nucleo/ y modelos/ en un solo archivo: Sticker-Secreto.html.
Funciona en Windows, macOS y Linux con Python 3.8 o superior, sin dependencias.
Produce exactamente el mismo archivo que construir.ps1 (mismo SHA-256)."""
import base64, hashlib, os, re

here = os.path.dirname(os.path.abspath(__file__))

def text(p):
    with open(os.path.join(here, *p.split('/')), encoding='utf-8-sig', newline='') as f:
        return f.read()

def b64(p):
    with open(os.path.join(here, *p.split('/')), 'rb') as f:
        return base64.b64encode(f.read()).decode('ascii')

page = {'codec-source', 'rs-kn', 'zip'}
parts = []
for i in ['opencv-source', 'codec-source', 'rs-kn', 'zip', 'erasure-source', 'reader-source',
          'object-source', 'fm-source', 'worker-source', 'ai-source']:
    t = '' if i in page else ' type="application/x-worker-source"'
    parts.append('<script id="%s"%s>\n%s\n</script>\n' % (i, t, text('nucleo/%s.js' % i)))
parts.append('<script id="model-u2netp" type="application/octet-stream">' + b64('modelos/u2netp.onnx') + '</script>\n')
parts.append('<script id="model-magic-touch" type="application/octet-stream">' + b64('modelos/magic_touch.tflite') + '</script>\n')
parts.append('<script>\n' + text('app.js') + '\n</script>')

tpl = re.sub(r'<!--SOLO-PLANTILLA-->.*?<!--/SOLO-PLANTILLA-->', '', text('plantilla.html'), flags=re.IGNORECASE)
out = tpl.replace('{{SCRIPTS}}', ''.join(parts))
dest = os.path.join(here, 'Sticker-Secreto.html')
with open(dest, 'w', encoding='utf-8', newline='') as f:
    f.write(out)
data = open(dest, 'rb').read()
print('OK %.1f MB' % (len(data) / 1048576))
print('SHA-256:', hashlib.sha256(data).hexdigest())
