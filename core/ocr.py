"""Screenshot reader: reads the words of a picture with the text recognition built into Windows 10/11
(Windows.Media.Ocr), through Windows PowerShell 5.1. Nothing to install, nothing sent anywhere.

Each picture is read twice: as it is, and prepared for the game's light text on a dark background
(scaled up, turned to grey, inverted and cut to black and white). The page that uses it (Damage Calculator)
picks the stats and equipment names out of the words."""
import json
import os
import subprocess
import sys
import tempfile

_PS = r'''
param([string]$Path, [string]$Out, [switch]$Clipboard)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$tmp = [System.IO.Path]::GetTempPath()

if ($Clipboard) {
  Add-Type -AssemblyName System.Windows.Forms
  $img = [System.Windows.Forms.Clipboard]::GetImage()
  if ($img -eq $null) { [System.IO.File]::WriteAllText($Out, '{"error":"no-image"}'); exit 0 }
  $Path = Join-Path $tmp 'wkc2_ocr_clip.png'
  $img.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $img.Dispose()
}

$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($task, $type) {
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $n = $m.Invoke($null, @($task)); $n.Wait(-1) | Out-Null; $n.Result
}

$engine = $null
$en = New-Object Windows.Globalization.Language 'en-US'
if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($en)) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($en) }
if ($engine -eq $null) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if ($engine -eq $null) { [System.IO.File]::WriteAllText($Out, '{"error":"no-engine"}'); exit 0 }
$maxDim = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension

function Read-Words($file, $scale) {
  $f = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file)) ([Windows.Storage.StorageFile])
  $s = Await ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $d = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $b = Await ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $r = Await ($engine.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])
  $words = @()
  foreach ($line in $r.Lines) {
    foreach ($w in $line.Words) {
      $q = $w.BoundingRect
      $words += @{ t = $w.Text; x = $q.X / $scale; y = $q.Y / $scale; w = $q.Width / $scale; h = $q.Height / $scale }
    }
  }
  $s.Dispose()
  return ,$words
}

$src = [System.Drawing.Image]::FromFile($Path)
$W = $src.Width; $H = $src.Height
# pass 1: the picture as it is (made smaller when the engine cannot take it)
$f1 = [Math]::Min(1.0, $maxDim / [Math]::Max($W, $H))
$p1 = Join-Path $tmp 'wkc2_ocr_1.png'
$b1 = New-Object System.Drawing.Bitmap ([int]($W * $f1)), ([int]($H * $f1))
$g1 = [System.Drawing.Graphics]::FromImage($b1)
$g1.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g1.DrawImage($src, 0, 0, $b1.Width, $b1.Height)
$g1.Dispose(); $b1.Save($p1, [System.Drawing.Imaging.ImageFormat]::Png); $b1.Dispose()
# pass 2: bigger, grey, inverted, black and white (light text becomes black)
$f2 = [Math]::Min(2.0, $maxDim / [Math]::Max($W, $H))
$p2 = Join-Path $tmp 'wkc2_ocr_2.png'
$b2 = New-Object System.Drawing.Bitmap ([int]($W * $f2)), ([int]($H * $f2))
$g2 = [System.Drawing.Graphics]::FromImage($b2)
$g2.Clear([System.Drawing.Color]::White)
$g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$rows = [single[][]]@(
  [single[]]@(-0.299, -0.299, -0.299, 0, 0),
  [single[]]@(-0.587, -0.587, -0.587, 0, 0),
  [single[]]@(-0.114, -0.114, -0.114, 0, 0),
  [single[]]@(0, 0, 0, 1, 0),
  [single[]]@(1, 1, 1, 0, 1))
$cm = New-Object System.Drawing.Imaging.ColorMatrix -ArgumentList (,$rows)
$ia = New-Object System.Drawing.Imaging.ImageAttributes
$ia.SetColorMatrix($cm)
$ia.SetThreshold(0.33)
$g2.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $b2.Width, $b2.Height), 0, 0, $W, $H, [System.Drawing.GraphicsUnit]::Pixel, $ia)
$g2.Dispose(); $b2.Save($p2, [System.Drawing.Imaging.ImageFormat]::Png); $b2.Dispose()
$src.Dispose()

$res = @{ w = $W; h = $H; passes = @((Read-Words $p2 $f2), (Read-Words $p1 $f1)) }
[System.IO.File]::WriteAllText($Out, ($res | ConvertTo-Json -Depth 6 -Compress), (New-Object System.Text.UTF8Encoding $false))
'''


def read_words(path=None, clipboard=False, timeout=90):
    """-> {w, h, passes: [[{t, x, y, w, h}, ...], ...]} in the picture's own pixels, or {error: ...}"""
    if sys.platform != 'win32':
        return dict(error='windows-only')
    d = tempfile.mkdtemp(prefix='wkc2ocr')
    ps1, out = os.path.join(d, 'ocr.ps1'), os.path.join(d, 'out.json')
    with open(ps1, 'w', encoding='utf-8-sig') as fh:
        fh.write(_PS)
    args = ['powershell.exe', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Out', out]
    args += ['-Clipboard'] if clipboard else ['-Path', path]
    try:
        p = subprocess.run(args, capture_output=True, timeout=timeout,
                           creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        if not os.path.exists(out):
            msg = (p.stderr or p.stdout or b'').decode('utf-8', 'replace').strip()
            return dict(error='failed', detail=msg[-800:])
        with open(out, encoding='utf-8-sig') as fh:
            r = json.load(fh)
        # ConvertTo-Json turns a one-item list into the item itself
        if isinstance(r, dict) and 'passes' in r:
            r['passes'] = [x if isinstance(x, list) else [x] for x in (r['passes'] or []) if x]
        return r
    except subprocess.TimeoutExpired:
        return dict(error='timeout')
    except (OSError, ValueError) as e:
        return dict(error='failed', detail=str(e))
    finally:
        for f in (ps1, out):
            try:
                os.remove(f)
            except OSError:
                pass
        try:
            os.rmdir(d)
        except OSError:
            pass
