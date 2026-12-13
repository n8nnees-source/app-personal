# Servidor web mínimo para probar la app en este PC (sin instalar nada).
# Uso:  powershell -ExecutionPolicy Bypass -File servidor.ps1   →  abre http://localhost:8000
# Para pararlo: Ctrl + C en su ventana.
param([int]$Puerto = 8000)

$raiz = $PSScriptRoot
$tipos = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'; '.json' = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json'; '.png' = 'image/png'; '.svg' = 'image/svg+xml'
  '.ico' = 'image/x-icon'; '.md' = 'text/plain; charset=utf-8'
}

$oyente = New-Object System.Net.HttpListener
$oyente.Prefixes.Add("http://localhost:$Puerto/")
$oyente.Start()
Write-Host "Sirviendo $raiz en http://localhost:$Puerto  (Ctrl + C para parar)"

try {
  while ($oyente.IsListening) {
    $ctx = $oyente.GetContext()
    $ruta = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($ruta -eq '' -or $ruta.EndsWith('/')) { $ruta += 'index.html' }
    $archivo = [IO.Path]::GetFullPath((Join-Path $raiz $ruta))
    $resp = $ctx.Response
    # Solo archivos dentro de la carpeta del proyecto, y nunca la carpeta .git
    if ($archivo.StartsWith($raiz) -and $archivo -notmatch '\\\.git(\\|$)' -and (Test-Path $archivo -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($archivo)
      $ext = [IO.Path]::GetExtension($archivo).ToLower()
      $resp.ContentType = if ($tipos.ContainsKey($ext)) { $tipos[$ext] } else { 'application/octet-stream' }
      $resp.Headers.Add('Cache-Control', 'no-store')
      $resp.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $resp.StatusCode = 404
    }
    $resp.Close()
    Write-Host "$($resp.StatusCode)  /$ruta"
  }
} finally {
  $oyente.Stop()
}
