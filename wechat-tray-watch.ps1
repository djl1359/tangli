param([int]$IntervalMs = 700, [switch]$SelfTest)

$ErrorActionPreference = 'Stop'
# Emit UTF-8 so the icon name survives the stdout pipe to the Electron app.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

# WeChat tray-icon "has message" watcher for the pond wallpaper.
# stdout protocol (one line per event):
#   tray|<name>|<hash>   current tray icon state (name + 16x16 glyph hash)
#   ready|tray           tray channel available
#   unavailable          WeChat tray icon not found
#
# Detection: locate the WeChat notification-area icon via UI Automation, read its
# Name (changes when an unread badge appears) and hash its 16x16 glyph. Screen
# captures are noisy (taskbar animations/antialiasing), so a 7-sample majority
# vote stabilizes the glyph hash before a state change is reported. Only stable
# state changes are emitted; the main process (wechat-tray.js) fires the marquee
# on the transition. Privacy: only the icon name and a coarse glyph hash are
# emitted; no message text.

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Drawing

# PowerShell 5.1 reads BOM-less UTF-8 as ANSI; build CJK literals from code points.
$WX = [string][char]0x5FAE + [char]0x4FE1   # weixin / WeChat

# stdout is a pipe when launched by the app; Console output is buffered there,
# so flush explicitly or the main process would never see a state change.
function Emit($line) {
  [Console]::WriteLine($line)
  [Console]::Out.Flush()
}

# Majority vote over a short sliding window. Screen captures of the tray glyph
# fluctuate between frames; only a hash that dominates the window is trustworthy.
# Returns $true when the stable state changed (and updates the [ref] values).
function Get-StableChange($window, [ref]$stableName, [ref]$stableHash) {
  if ($window.Count -eq 0) { return $false }
  $groups = @{}
  foreach ($s in $window) {
    $key = $s.name + '|' + $s.hash
    if (-not $groups.ContainsKey($key)) { $groups[$key] = 0 }
    $groups[$key]++
  }
  $best = ''; $bestCount = 0
  foreach ($k in $groups.Keys) {
    if ($groups[$k] -gt $bestCount) { $best = $k; $bestCount = $groups[$k] }
  }
  if (-not $best) { return $false }
  $sep = $best.IndexOf('|')
  $bName = $best.Substring(0, $sep)
  $bHash = $best.Substring($sep + 1)
  # UIA name changes are authoritative; glyph changes need a stable majority.
  $nameChanged = ($bName -ne $stableName.Value)
  $hashChanged = ($bHash -ne $stableHash.Value) -and ($bestCount -ge 4) -and ($window.Count -ge 5)
  if ($stableName.Value -eq '' -or $nameChanged -or $hashChanged) {
    $stableName.Value = $bName; $stableHash.Value = $bHash
    return $true
  }
  return $false
}

if ($SelfTest) {
  # Deterministic check of the noise filter using the production function.
  # Mirrors a real capture: a dominant silent glyph plus isolated frame noise,
  # then a sustained "unread badge" glyph that must be reported exactly once.
  # PowerShell registers all functions at parse time, so this runs before the
  # UIA lookup below and never depends on the tray icon being visible.
  $w = New-Object System.Collections.ArrayList
  $sn = ''; $sh = ''
  $emits = 0
  $silent = '0ecdaab43811ff32c'
  $noise = @('41e445ad6106417f','7a60ca52d9820146','0faacd884c53bbf46','13c498e60e6de4f2')
  for ($i = 0; $i -lt 14; $i++) {
    $h = if ($i % 3 -eq 1) { $noise[$i % 4] } else { $silent }
    [void]$w.Add(@{ name = $WX; hash = $h })
    if ($w.Count -gt 7) { $w.RemoveAt(0) }
    if (Get-StableChange $w ([ref]$sn) ([ref]$sh)) { $emits++ }
  }
  $badge = 'ba5ba11e0000d001'
  for ($i = 0; $i -lt 7; $i++) {
    [void]$w.Add(@{ name = $WX; hash = $badge })
    if ($w.Count -gt 7) { $w.RemoveAt(0) }
    if (Get-StableChange $w ([ref]$sn) ([ref]$sh)) { $emits++ }
  }
  Emit ('selftest|emits=' + $emits + '|final=' + $sh)
  exit 0
}

function Find-WechatTrayIcon {
  try {
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $cond = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd')
    $tray = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
    if ($null -eq $tray) { return $null }
    $all = $tray.FindAll([System.Windows.Automation.TreeScope]::Descendants,
      [System.Windows.Automation.Condition]::TrueCondition)
    foreach ($el in $all) {
      try {
        $cls = $el.Current.ClassName
        $nm = $el.Current.Name
        if ($cls -eq 'SystemTray.NormalButton' -and $nm.Contains($WX)) { return ,$el }
      } catch {}
    }
  } catch {}
  return $null
}

# Returns a 16-hex-digit FNV-1a hash of the icon glyph, or '' on failure.
function Get-IconHash($icon) {
  try {
    $br = $icon.Current.BoundingRectangle
    $img = $icon.FindFirst([System.Windows.Automation.TreeScope]::Descendants,
      (New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Image)))
    if ($null -ne $img) {
      $ir = $img.Current.BoundingRectangle
      $x = [int]$ir.X; $y = [int]$ir.Y; $w = [int]$ir.Width; $h = [int]$ir.Height
    } else {
      $x = [int]$br.X + 8; $y = [int]$br.Y + 16; $w = 16; $h = 16
    }
    if ($w -le 0 -or $h -le 0 -or $w -gt 64 -or $h -gt 64) { return '' }

    $bmp = New-Object System.Drawing.Bitmap($w, $h)
    try {
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      try {
        $g.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size($w, $h)))
      } finally { $g.Dispose() }

      # FNV-1a over 4-bit-quantized RGB and 2-bit alpha, bigint then mod 2^64.
      # Use modulo (not -band) so the value never grows past 16 hex digits.
      [bigint]$hash = 14695981039346656037
      [bigint]$prime = 1099511628211
      [bigint]$mod = [bigint]::Pow(2, 64)
      for ($yy = 0; $yy -lt $h; $yy++) {
        for ($xx = 0; $xx -lt $w; $xx++) {
          $c = $bmp.GetPixel($xx, $yy)
          foreach ($b in @([byte]($c.R -shr 4), [byte]($c.G -shr 4), [byte]($c.B -shr 4), [byte]($c.A -shr 6))) {
            $hash = (($hash -bxor [bigint]$b) * $prime) % $mod
          }
        }
      }
      $hex = $hash.ToString('x')
      if ($hex.Length -gt 16) { $hex = $hex.Substring($hex.Length - 16) }
      return $hex.PadLeft(16, '0')
    } finally { $bmp.Dispose() }
  } catch { return '' }
}

# The UIA tree can be briefly unavailable during shell redraws; retry a few times.
$icon = $null
for ($attempt = 0; $attempt -lt 12 -and $null -eq $icon; $attempt++) {
  $icon = Find-WechatTrayIcon
  if ($null -eq $icon) { Start-Sleep -Milliseconds 500 }
}
if ($null -eq $icon) {
  Emit 'unavailable'
  exit 0
}
if ($icon -is [array]) { $icon = $icon[0] }
Emit 'ready|tray'

function Get-IconName($icon) {
  try {
    $nm = $icon.Current.Name.Trim().Replace('|', ' ')
    if ($nm) { return $nm }
  } catch {}
  return $WX
}

$window = New-Object System.Collections.ArrayList
$stableName = ''
$stableHash = ''
$polls = 0

while ($true) {
  $nm = Get-IconName $icon
  $hash = Get-IconHash $icon
  if ($hash) {
    [void]$window.Add(@{ name = $nm; hash = $hash })
    if ($window.Count -gt 7) { $window.RemoveAt(0) }
    if (Get-StableChange $window ([ref]$stableName) ([ref]$stableHash)) {
      Emit ('tray|' + $stableName + '|' + $stableHash)
    }
  }

  # The UIA element can go stale after an Explorer restart; re-acquire periodically.
  $polls++
  if ($polls % 20 -eq 0) {
    $fresh = Find-WechatTrayIcon
    if ($null -ne $fresh) { if ($fresh -is [array]) { $fresh = $fresh[0] }; $icon = $fresh }
  }
  Start-Sleep -Milliseconds $IntervalMs
}
