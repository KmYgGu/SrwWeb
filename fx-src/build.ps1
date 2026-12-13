# After Effects 스크립트로 이펙트를 렌더하고 스프라이트 시트(public/fx/<이름>.webp)로 묶는다.
# 시트 모양(칸 수·크기)은 src/fx/sheets.json 에 적어서 게임이 그대로 읽게 한다.
#
# 사용: powershell -ExecutionPolicy Bypass -File fx-src\build.ps1 hit_energy
#       powershell -ExecutionPolicy Bypass -File fx-src\build.ps1 -All
# 필요: After Effects 2021, ffmpeg·ffprobe(PATH). After Effects 는 꺼져 있어야 한다.
# 이 파일과 .jsx 는 한글 때문에 UTF-8 BOM 으로 저장한다(없으면 PowerShell 5.1 과 After Effects 가 잘못 읽는다).
param(
  [string]$Name,
  [switch]$All
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$afterfx = 'C:\Program Files\Adobe\Adobe After Effects 2021\Support Files\AfterFX.exe'
$manifest = Join-Path $root 'src\fx\sheets.json'
$utf8Bom = New-Object Text.UTF8Encoding $true

function Save-Bom($path) {
  $text = [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)
  [IO.File]::WriteAllText($path, $text, $utf8Bom)
}

function Build-One($name) {
  $src = Join-Path $PSScriptRoot $name
  $jsx = Join-Path $src 'make.jsx'
  $work = Join-Path $src 'frames'
  if (-not (Test-Path $jsx)) { throw "없는 이펙트: $name" }
  # 경로를 따옴표로 감싸면 After Effects 가 스크립트를 실행하지 않는다(그래서 경로에 공백이 없어야 한다)
  if ($jsx -match ' ') { throw "스크립트 경로에 공백이 있으면 안 된다: $jsx" }
  if (Get-Process AfterFX -ErrorAction SilentlyContinue) { throw 'After Effects 를 먼저 닫아 주세요' }
  Save-Bom $jsx
  if (Test-Path $work) { Remove-Item -Recurse -Force $work }
  Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $src "$name.aep")

  Start-Process -FilePath $afterfx -ArgumentList '-r', $jsx | Out-Null
  # AfterFX.exe 는 실제 프로그램을 띄우고 먼저 끝날 수 있으므로, 프로그램이 완전히 닫힐 때까지 기다린다
  $deadline = (Get-Date).AddMinutes(5)
  [Threading.Thread]::Sleep(3000)
  while (Get-Process AfterFX -ErrorAction SilentlyContinue) {
    if ((Get-Date) -gt $deadline) { throw 'After Effects 가 5분 안에 끝나지 않았다' }
    [Threading.Thread]::Sleep(1000)
  }
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $src 'Adobe After Effects 자동 저장')

  $err = Join-Path $work 'error.txt'
  if (Test-Path $err) { throw "$name : $(Get-Content $err -Raw -Encoding UTF8)" }
  $avi = Join-Path $work "$name.avi"
  if (-not (Test-Path $avi)) { throw "$name : 렌더 결과가 없다" }
  $meta = Get-Content (Join-Path $work 'meta.json') -Raw -Encoding UTF8 | ConvertFrom-Json

  $frames = [int](& ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 $avi)
  $size = (& ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 $avi).Split(',')
  $cw = [int]$size[0]; $ch = [int]$size[1]
  $filters = @()
  # After Effects 의 알파 출력은 검정에 미리 곱해져(premultiplied) 있다. 그대로 쓰면 반투명 가장자리가 회색으로 탁해진다
  if ($meta.alpha) { $filters += 'unpremultiply=inplace=1' }
  if ($meta.crop) {
    $filters += "crop=$($meta.crop.w):$($meta.crop.h):$($meta.crop.x):$($meta.crop.y)"
    $cw = [int]$meta.crop.w; $ch = [int]$meta.crop.h
  }
  $cols = [int]$meta.cols
  $rows = [math]::Ceiling($frames / $cols)
  $filters += "tile=${cols}x${rows}"
  $out = Join-Path $root "public\fx\$name.webp"
  New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
  $pix = if ($meta.alpha) { 'yuva420p' } else { 'yuv420p' }
  & ffmpeg -v error -y -i $avi -vf ($filters -join ',') -frames:v 1 -c:v libwebp -quality 92 -pix_fmt $pix $out
  if ($LASTEXITCODE -ne 0) { throw "$name : ffmpeg 실패" }
  $kb = [math]::Round((Get-Item $out).Length / 1KB)
  "$name : $frames 장, 칸 ${cw}x${ch}, ${cols}x${rows}, ${kb}KB"
  return [ordered]@{ file = "fx/$name.webp"; frames = $frames; cols = $cols; cw = $cw; ch = $ch; alpha = [bool]$meta.alpha }
}

$names = if ($All) {
  Get-ChildItem $PSScriptRoot -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'make.jsx') } | ForEach-Object { $_.Name }
} elseif ($Name) { @($Name) } else { throw '이펙트 이름이나 -All 을 주세요' }

Save-Bom (Join-Path $PSScriptRoot 'lib.jsx')
$sheets = [ordered]@{}
if (Test-Path $manifest) {
  $old = Get-Content $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
  foreach ($p in $old.PSObject.Properties) { $sheets[$p.Name] = $p.Value }
}
foreach ($n in $names) {
  $r = Build-One $n
  $sheets[$n] = $r[-1]
  $r[0..($r.Count - 2)]
}
# 이름 순으로 적는다(다시 만들어도 변경 내역이 흔들리지 않게)
$sorted = [ordered]@{}
foreach ($k in ($sheets.Keys | Sort-Object)) { $sorted[$k] = $sheets[$k] }
$json = $sorted | ConvertTo-Json -Depth 4
[IO.File]::WriteAllText($manifest, $json + "`n", (New-Object Text.UTF8Encoding $false))
"시트 목록: $manifest"
