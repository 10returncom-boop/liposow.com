# 將超過 25MB 的影片壓到 Pages 單檔上限以下（兩段式編碼，保留原檔至 _備份）
$ErrorActionPreference = 'Stop'
$p = 'D:\_____325WWW______21站\liposow20261221_CF'
$backup = Join-Path $p '_備份\video_original_20261221'
if (-not (Test-Path -LiteralPath $backup)) { New-Item -ItemType Directory -Path $backup -Force | Out-Null }

$jobs = @(
    @{ src = 'img\video\lecture-6.mp4';      vb = '101k'; ab = '48k'; w = 640;  h = 360 },
    @{ src = 'img\video\lecture-2.mp4';      vb = '147k'; ab = '48k'; w = 640;  h = 360 },
    @{ src = 'img\video\lecture-4.mp4';      vb = '153k'; ab = '48k'; w = 640;  h = 360 },
    @{ src = 'img\flight-demo-720.mp4';      vb = '462k'; ab = '64k'; w = 1280; h = 720 }
)

foreach ($j in $jobs) {
    $full = Join-Path $p $j.src
    $name = [System.IO.Path]::GetFileName($full)
    if (-not (Test-Path -LiteralPath $full)) { Write-Output "SKIP $name"; continue }
    $bak = Join-Path $backup $name
    if (-not (Test-Path -LiteralPath $bak)) { Copy-Item -LiteralPath $full -Destination $bak -Force }

    $tmp = "$full.tmp.mp4"
    $log = Join-Path $env:TEMP 'ff2pass.log'
    $scale = "scale=$($j.w):$($j.h):force_original_aspect_ratio=decrease,pad=$($j.w):$($j.h):(ow-iw)/2:(oh-ih)/2"

    Write-Output "== $name 第1段 =="
    & ffmpeg -y -v error -i $full -vf $scale -c:v libx264 -preset veryfast -profile:v main -b:v $j.vb -pass 1 -passlogfile $log -an -f mp4 NUL
    Write-Output "== $name 第2段 =="
    & ffmpeg -y -v error -i $full -vf $scale -c:v libx264 -preset veryfast -profile:v main -b:v $j.vb -pass 2 -passlogfile $log -c:a aac -b:a $j.ab -ac 1 -movflags +faststart $tmp

    if ((Test-Path -LiteralPath $tmp) -and ((Get-Item -LiteralPath $tmp).Length -lt 25MB)) {
        Move-Item -LiteralPath $tmp -Destination $full -Force
        $mb = [math]::Round((Get-Item -LiteralPath $full).Length / 1MB, 2)
        Write-Output "OK $name -> $mb MB"
    } else {
        $mb2 = if (Test-Path -LiteralPath $tmp) { [math]::Round((Get-Item -LiteralPath $tmp).Length / 1MB, 2) } else { 'fail' }
        Write-Output "FAIL $name 仍為 $mb2 MB，未覆蓋"
    }
    Remove-Item -LiteralPath "$log-0.log" -Force -ErrorAction SilentlyContinue
}

Write-Output '=== 最終大小 ==='
foreach ($j in $jobs) {
    $full = Join-Path $p $j.src
    if (Test-Path -LiteralPath $full) { "{0,7:N2} MB  {1}" -f ((Get-Item -LiteralPath $full).Length / 1MB), $j.src }
}
