param(
  [Parameter(Mandatory = $true)][int]$ParentId,
  [Parameter(Mandatory = $true)][string]$Source,
  [Parameter(Mandatory = $true)][string]$Sha256,
  [Parameter(Mandatory = $true)][string]$ReadyToken,
  [string]$InstallDir = "",
  [switch]$IncrementalUpgrade,
  [string]$HandoffFile = "",
  [string]$CancelFile = "",
  [string]$CommitFile = "",
  [string]$StatusFile = ""
)

$ErrorActionPreference = 'Stop'
$progressWindow = $null
$progressLabel = $null
$cancelPath = $null
$commitPath = $null
$ready = $null
function Stop-IfCancelled {
  if ($cancelPath -and [System.IO.File]::Exists($cancelPath)) { throw '更新已取消。' }
}
function Save-Status([string]$state, [string]$detail = "") {
  if (-not $StatusFile) { return }
  try {
    $payload = @{ state = $state; detail = $detail; time = [DateTime]::UtcNow.ToString("o") } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText($StatusFile, $payload, [System.Text.UTF8Encoding]::new($false))
  } catch { }
}
function Set-Progress([string]$text) {
  if ($progressLabel) {
    $progressLabel.Text = $text
    $progressWindow.Refresh()
    [System.Windows.Forms.Application]::DoEvents()
  }
}
function Wait-Tick([int]$milliseconds) {
  if ($progressWindow) { [System.Windows.Forms.Application]::DoEvents() }
  Start-Sleep -Milliseconds $milliseconds
}
try {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $progressWindow = New-Object System.Windows.Forms.Form
    $progressWindow.Text = '塘里 · 更新'
    $progressWindow.Size = New-Object System.Drawing.Size(420, 130)
    $progressWindow.StartPosition = 'CenterScreen'
    $progressWindow.FormBorderStyle = 'FixedDialog'
    $progressWindow.ControlBox = $false
    $progressWindow.MaximizeBox = $false
    $progressWindow.MinimizeBox = $false
    $progressWindow.TopMost = $true
    $progressLabel = New-Object System.Windows.Forms.Label
    $progressLabel.Dock = 'Fill'
    $progressLabel.TextAlign = 'MiddleCenter'
    $progressLabel.Text = '正在准备更新，请稍候…'
    $progressWindow.Controls.Add($progressLabel)
    $progressWindow.Show()
    [System.Windows.Forms.Application]::DoEvents()
  } catch { $progressWindow = $null; $progressLabel = $null }

  Save-Status 'preparing'
  if ($Sha256 -notmatch '^[a-fA-F0-9]{64}$' -or $ReadyToken -notmatch '^[a-f0-9]{32}$') { throw 'Invalid verification information.' }
  $sourcePath = [System.IO.Path]::GetFullPath($Source)
  if (-not [System.IO.File]::Exists($sourcePath)) { throw '安装包不存在。' }

  # 确认文件完整后才允许继续安装。
  Set-Progress '正在校验安装包…'
  Save-Status 'verifying'
  $hasher = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($sourcePath)
  try { $actual = [System.BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-', '') }
  finally { $stream.Dispose(); $hasher.Dispose() }
  if ($actual -ine $Sha256) { throw '安装包校验失败，已停止安装。' }

  $ready = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), 'tangli-silent-ready-' + $ReadyToken + '.ok')
  if ($CancelFile) { $cancelPath = [System.IO.Path]::GetFullPath($CancelFile) }
  if ($CommitFile) { $commitPath = [System.IO.Path]::GetFullPath($CommitFile) }
  Stop-IfCancelled
  if ($HandoffFile) {
    [System.IO.File]::WriteAllText([System.IO.Path]::GetFullPath($HandoffFile), $ReadyToken, [System.Text.Encoding]::ASCII)
  }

  # 等待主程序完全退出，避免占用安装目录中的文件。
  Set-Progress '正在关闭旧版本，请稍候…'
  Save-Status 'closing'
  $deadline = [DateTime]::UtcNow.AddSeconds(120)
  while (Get-Process -Id $ParentId -ErrorAction SilentlyContinue) {
    Stop-IfCancelled
    if ([DateTime]::UtcNow -ge $deadline) { throw '旧版本未能正常退出，已停止安装。' }
    Wait-Tick 250
  }
  Stop-IfCancelled
  if ($commitPath -and (-not [System.IO.File]::Exists($commitPath) -or [System.IO.File]::ReadAllText($commitPath) -cne $ReadyToken)) {
    throw '更新未确认，已停止安装。'
  }

  # 结束仍占用安装目录的塘里相关进程（含 Dock/桌面输入辅助进程）。
  Set-Progress '正在结束占用的程序…'
  Save-Status 'closing-processes'
  $installPath = $InstallDir
  if (-not $installPath) {
    try {
      $reg = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\TangliDesktopPond' -ErrorAction SilentlyContinue
      if ($reg -and $reg.InstallLocation) { $installPath = $reg.InstallLocation }
    } catch { }
  }
  if (-not $installPath) { $installPath = [System.IO.Path]::Combine($env:LOCALAPPDATA, 'Programs', 'Tangli') }
  $targetExe = [System.IO.Path]::Combine($installPath, '塘里.exe')
  try {
    $candidates = Get-CimInstance Win32_Process | Where-Object {
      $_.ExecutablePath -and (
        $_.ExecutablePath -ieq $targetExe -or
        $_.ExecutablePath -like ([System.IO.Path]::Combine($installPath, '*')) -or
        $_.Name -ieq '塘里.exe' -or
        $_.Name -like 'desk-input-*.exe'
      )
    }
    foreach ($proc in $candidates) {
      try { Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop } catch { }
    }
  } catch { }
  Start-Sleep -Milliseconds 800

  # NSIS 静默安装：/S 不显示任何窗口与完成页。
  # 增量升级包不携带安装目录，必须显式传入 /TANGLI_INSTALL_DIR，与助手探测的目录一致。
  Set-Progress '正在安装新版本…'
  Save-Status 'installing'
  $nsisArgs = @('/S')
  if ($IncrementalUpgrade) { $nsisArgs += '/TANGLI_INSTALL_DIR="' + $installPath + '"' }
  $installer = Start-Process -FilePath $sourcePath -ArgumentList $nsisArgs -WorkingDirectory ([System.IO.Path]::GetDirectoryName($sourcePath)) -PassThru -Wait
  if ($installer.ExitCode -ne 0) { throw ('安装程序未成功完成（代码 ' + $installer.ExitCode + '）。') }
  if (-not [System.IO.File]::Exists($targetExe)) { throw '安装后未找到主程序。' }

  # 校验定制功能完整性：确认新版 app.asar 内含关键定制模块指纹，
  # 避免「升级后本地定制功能消失」。失败则中止启动并提示，不写出 ready 令牌。
  Set-Progress '正在校验定制功能完整性…'
  Save-Status 'verifying-custom'
  $asarPath = [System.IO.Path]::Combine($installPath, 'resources', 'app.asar')
  if (-not [System.IO.File]::Exists($asarPath)) { throw '升级后未找到 app.asar，定制功能校验失败。' }
  $markerMap = [ordered]@{
    'wechat-notify' = 'createFlashGovernor'
    'notice-marquee' = 'wallpaper:notice-marquee'
    'notice-settings' = 'notice-settings.json'
    'fish-tabs' = 'data-fish-pane'
    'update-center' = 'originalInstallDisabled'
    'desktop-icons' = '双击鼠标隐藏了桌面图标'
  }
  $missingKeys = @()
  try {
    $reader = New-Object System.IO.StreamReader($asarPath, [System.Text.Encoding]::UTF8, $true)
    try { $asarText = $reader.ReadToEnd() } finally { $reader.Dispose() }
    foreach ($key in $markerMap.Keys) {
      if (-not $asarText.Contains([string]$markerMap[$key])) { $missingKeys += $key }
    }
  } catch {
    throw ('定制功能校验读取失败：' + $_.Exception.Message)
  }
  if ($missingKeys.Count -gt 0) {
    $missingText = [string]::Join(',', $missingKeys)
    [Console]::WriteLine('verify|missing|' + $missingText)
    throw ('升级后的版本缺少本地定制功能（' + $missingText + '），已停止启动。请保留备份并联系维护者。')
  }
  [Console]::WriteLine('verify|ok')

  # 安装完成后启动最新版。
  Set-Progress '安装完成，正在启动最新版本…'
  Save-Status 'launching'
  [System.IO.File]::WriteAllText($ready, 'ready', [System.Text.UTF8Encoding]::new($false))
  Start-Process -FilePath $targetExe -WorkingDirectory $installPath -WindowStyle Normal | Out-Null
  Save-Status 'complete'
} catch {
  $message = $_.Exception.Message
  Save-Status 'failed' $message
  if ($progressWindow) { $progressWindow.TopMost = $false }
  try { Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show("塘里更新未完成。`n" + $message, '塘里 · 更新') | Out-Null } catch { }
  exit 1
} finally {
  if ($progressWindow) { try { $progressWindow.Close(); $progressWindow.Dispose() } catch { } }
}
