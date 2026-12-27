# Une plantilla.html, app.js, nucleo/ y modelos/ en un solo archivo: Sticker-Secreto.html
# Funciona con Windows PowerShell 5.1 y con PowerShell 7 (Windows, macOS y Linux).
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Get-SourcePath([string]$p) { $full = $here; foreach ($part in $p.Split('/')) { $full = Join-Path $full $part }; $full }
function Read-Text([string]$p) { [IO.File]::ReadAllText((Get-SourcePath $p), $utf8) }
function Read-Base64([string]$p) { [Convert]::ToBase64String([IO.File]::ReadAllBytes((Get-SourcePath $p))) }
$sb = New-Object System.Text.StringBuilder
# El navegador ejecuta codec, rs-kn y zip; el resto es texto que cargan los workers.
$page = @{ 'codec-source' = 1; 'rs-kn' = 1; 'zip' = 1 }
foreach ($id in 'opencv-source', 'codec-source', 'rs-kn', 'zip', 'erasure-source', 'reader-source', 'object-source', 'fm-source', 'worker-source', 'ai-source') {
  $type = if ($page[$id]) { '' } else { ' type="application/x-worker-source"' }
  [void]$sb.Append("<script id=`"$id`"$type>`n" + (Read-Text "nucleo/$id.js") + "`n</script>`n")
}
[void]$sb.Append('<script id="model-u2netp" type="application/octet-stream">' + (Read-Base64 'modelos/u2netp.onnx') + "</script>`n")
[void]$sb.Append('<script id="model-magic-touch" type="application/octet-stream">' + (Read-Base64 'modelos/magic_touch.tflite') + "</script>`n")
[void]$sb.Append("<script>`n" + (Read-Text 'app.js') + "`n</script>")
$out = Get-SourcePath 'Sticker-Secreto.html'
[IO.File]::WriteAllText($out, ((Read-Text 'plantilla.html') -replace '<!--SOLO-PLANTILLA-->.*?<!--/SOLO-PLANTILLA-->', '').Replace('{{SCRIPTS}}', $sb.ToString()), $utf8)
$hash = (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLower()
'OK ' + [Math]::Round((Get-Item -LiteralPath $out).Length / 1MB, 1) + ' MB'
'SHA-256: ' + $hash
