$root = Split-Path -Parent $PSScriptRoot
$l = [System.Net.HttpListener]::new(); $l.Prefixes.Add('http://localhost:8765/'); $l.Start()
$types = @{'.html'='text/html; charset=utf-8';'.js'='text/javascript; charset=utf-8';'.css'='text/css; charset=utf-8';'.json'='application/json'}
while ($l.IsListening) {
  $c = $l.GetContext(); $p = $c.Request.Url.AbsolutePath.TrimStart('/'); if (-not $p) { $p = 'index.html' }
  $f = [System.IO.Path]::GetFullPath((Join-Path $root $p))
  if ($f.StartsWith($root + '\') -and (Test-Path $f -PathType Leaf)) {
    $b = [System.IO.File]::ReadAllBytes($f); $t = $types[[System.IO.Path]::GetExtension($f)]; if ($t) { $c.Response.ContentType = $t }
    $c.Response.OutputStream.Write($b, 0, $b.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}
