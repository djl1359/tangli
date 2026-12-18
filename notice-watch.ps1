$ErrorActionPreference = 'Stop'

# Notification watcher for the pond wallpaper.
# stdout protocol (one line per event):
#   winrt|<appId>|<title>|<body>   a concrete Windows notification
#   db|<stamp>                     notification database changed (fallback mode)
#   unavailable                    no usable source
#
# Privacy: message bodies are never rendered. They are only used to classify the
# source (WeChat / QQ / system); the marquee shows a short reminder instead.

$dbPath = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Notifications\wpndatabase.db'

function Get-DbStamp {
    $dir = Split-Path $dbPath -Parent
    $parts = Get-ChildItem -LiteralPath $dir -Filter 'wpndatabase.db*' -File -ErrorAction SilentlyContinue |
        Sort-Object Name | ForEach-Object { $_.LastWriteTimeUtc.Ticks.ToString() }
    if (-not $parts) { return '' }
    return ($parts -join '.')
}

function Try-WinRtListener {
    try {
        Add-Type -AssemblyName System.Runtime.WindowsRuntime
        $listenerType = [Windows.UI.Notifications.Management.UserNotificationListener, Windows.UI.Notifications.Management, ContentType=WindowsRuntime]
        $listener = $listenerType::Default
        if ($null -eq $listener) { return $null }
        $allowed = [Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus]::Allowed
        if ([string]$listener.GetAccessStatus() -ne [string]$allowed) { return $null }
        $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
            $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
            $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
        } | Select-Object -First 1
        if (-not $asTask) { return $null }
        return @{ Listener = $listener; AsTask = $asTask }
    } catch {
        return $null
    }
}

function Get-WinRtNotifications($ctx) {
    try {
        $kinds = [Windows.UI.Notifications.NotificationKinds]::Toast
        $op = $ctx.Listener.GetNotificationsAsync($kinds)
        $listType = [Windows.Foundation.Collections.IReadOnlyList``1].MakeGenericType(
            [Windows.UI.Notifications.Management.UserNotification, Windows.UI.Notifications.Management, ContentType=WindowsRuntime])
        $task = $ctx.AsTask.MakeGenericMethod($listType).Invoke($null, @($op))
        return $task.GetAwaiter().GetResult()
    } catch {
        return @()
    }
}

$ctx = Try-WinRtListener

if ($null -ne $ctx) {
    # Best path: real notifications with app identity.
    [Console]::WriteLine('ready|winrt')
    $seen = New-Object 'System.Collections.Generic.HashSet[string]'
    $first = $true
    while ($true) {
        $list = Get-WinRtNotifications $ctx
        $fresh = New-Object 'System.Collections.Generic.HashSet[string]'
        foreach ($n in $list) {
            $id = [string]$n.Id
            if ($id) { [void]$fresh.Add($id) }
            if ($first -or -not $id -or $seen.Contains($id)) { continue }
            $app = ''
            try { $app = [string]$n.AppInfo.PackageFamilyName } catch { }
            $title = ''
            $body = ''
            try {
                $visual = $n.Notification.Visual
                foreach ($binding in $visual.Bindings) {
                    foreach ($node in $binding.GetElementsByTagName('text')) {
                        $t = [string]$node.InnerText
                        if (-not $title) { $title = $t } elseif (-not $body) { $body = $t }
                    }
                }
            } catch { }
            $clean = { param($s) ([string]$s).Replace("`r", ' ').Replace("`n", ' ').Replace('|', ' ') }
            [Console]::WriteLine('winrt|' + (& $clean $app) + '|' + (& $clean $title) + '|' + (& $clean $body))
        }
        $seen = $fresh
        $first = $false
        Start-Sleep -Milliseconds 1200
    }
} elseif (Test-Path -LiteralPath $dbPath) {
    # Fallback: watch the Windows notification database for changes.
    # Cannot identify the app, so the marquee shows a generic reminder.
    [Console]::WriteLine('ready|db')
    $last = Get-DbStamp
    while ($true) {
        $stamp = Get-DbStamp
        if ($stamp -and $stamp -ne $last) {
            $last = $stamp
            [Console]::WriteLine('db|' + $stamp)
        }
        Start-Sleep -Milliseconds 900
    }
} else {
    [Console]::WriteLine('unavailable')
    exit 1
}
