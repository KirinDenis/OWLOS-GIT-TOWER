# A local server for working on the page: it serves this folder, and it saves what the recorder posts under
# fixtures/ (tools/record.html records a repository's real API answers once, the tests replay them).
#   powershell -ExecutionPolicy Bypass -File tools/serve.ps1 [-Port 8790]
# Only this machine can reach it. POST /quit stops it.
param([int]$Port = 8790)

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$fixtures = Join-Path $root 'fixtures'
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.txt' = 'text/plain; charset=utf-8'
  '.md' = 'text/plain; charset=utf-8'; '.png' = 'image/png'; '.svg' = 'image/svg+xml'; '.mp4' = 'video/mp4'; '.ico' = 'image/x-icon'
}
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "serving $root on http://localhost:$Port/"
try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    $res.Headers.Add('Cache-Control', 'no-store')
    try {
      $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath)
      if ($req.HttpMethod -eq 'POST' -and $path -eq '/quit') {
        $res.StatusCode = 204
        $res.Close()
        break
      }
      if ($req.HttpMethod -eq 'POST' -and $path.StartsWith('/fixtures/')) {
        $rel = $path.Substring('/fixtures/'.Length)
        if ($rel -match '\.\.' -or $rel -notmatch '^[A-Za-z0-9._\-/]+$') {
          $res.StatusCode = 400
        } else {
          $file = Join-Path $fixtures $rel
          New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
          $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
          [System.IO.File]::WriteAllText($file, $reader.ReadToEnd(), (New-Object System.Text.UTF8Encoding($false)))
          $res.StatusCode = 204
        }
        $res.Close()
        continue
      }
      if ($path.EndsWith('/')) {
        $path = $path + 'index.html'
      }
      $file = Join-Path $root ($path.TrimStart('/'))
      $full = [System.IO.Path]::GetFullPath($file)
      if (-not $full.StartsWith($root) -or -not (Test-Path $full -PathType Leaf)) {
        $res.StatusCode = 404
        $res.Close()
        continue
      }
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      $type = $types[$ext]
      if (-not $type) {
        $type = 'application/octet-stream'
      }
      $bytes = [System.IO.File]::ReadAllBytes($full)
      $res.ContentType = $type
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
      $res.Close()
    } catch {
      try {
        $res.StatusCode = 500
        $res.Close()
      } catch {
      }
    }
  }
} finally {
  $listener.Stop()
}
