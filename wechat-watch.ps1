param([switch]$EnableSummary)

$ErrorActionPreference = 'Stop'

# WeChat reminder watcher for the pond wallpaper.
# stdout protocol (one line per event):
#   flash|<hwnd>|<pid>                         taskbar attention request from WeChat (layer A)
#   summary|<name>|<unread>|<mention>|<muted>  conversation row via UI Automation (layer B)
#   ready|a|b|ab                               listening channels available
#   gate|on|off|failed|restored                Qt accessibility gate state
#   unavailable                                no usable channel
#
# Privacy: only session names and unread counts are read; message bodies are never emitted.
# Layer A: RegisterShellHookWindow / HSHELL_FLASH (community-verified on WeChat 4.1.9.35).
# Layer B: optional; flips ONE byte in Weixin.dll to expose Qt accessibility, restores on exit.

if (-not ('WeChatWatch.Native' -as [type])) {
Add-Type @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace WeChatWatch.Native {
  public delegate IntPtr WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct WNDCLASSEX {
    public uint cbSize; public uint style; public IntPtr lpfnWndProc; public int cbClsExtra;
    public int cbWndExtra; public IntPtr hInstance; public IntPtr hIcon; public IntPtr hCursor;
    public IntPtr hbrBackground; public string lpszMenuName; public string lpszClassName; public IntPtr hIconSm;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam;
    public uint time; public int pt_x; public int pt_y; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct MODULEENTRY32 {
    public uint dwSize; public uint th32ModuleID; public uint th32ProcessID; public uint GlblcntUsage;
    public uint ProccntUsage; public IntPtr modBaseAddr; public uint modBaseSize; public IntPtr hModule;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string szModule;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string szExePath;
  }

  public static class U {
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern ushort RegisterClassEx(ref WNDCLASSEX wc);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern IntPtr CreateWindowEx(uint ex, string cls, string name, uint style,
      int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr param);
    [DllImport("user32.dll")] public static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern int GetMessage(out MSG msg, IntPtr h, uint min, uint max);
    [DllImport("user32.dll")] public static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll")] public static extern IntPtr DispatchMessage(ref MSG msg);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern uint RegisterWindowMessage(string name);
    [DllImport("user32.dll", SetLastError=true)] public static extern bool RegisterShellHookWindow(IntPtr h);
    [DllImport("user32.dll", SetLastError=true)] public static extern bool DeregisterShellHookWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr param);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder text, int max);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool QueryFullProcessImageName(IntPtr proc, uint flags, StringBuilder name, ref uint size);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool ReadProcessMemory(IntPtr proc, IntPtr addr, byte[] buf, int size, out int read);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool WriteProcessMemory(IntPtr proc, IntPtr addr, byte[] buf, int size, out int written);
    [DllImport("kernel32.dll")] public static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern bool Module32First(IntPtr snap, ref MODULEENTRY32 me);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern bool Module32Next(IntPtr snap, ref MODULEENTRY32 me);

    static WndProc _wndProcRef; static string _clsName = "WeChatWatchShellHook";
    public static IntPtr CreateHookWindow(WndProc proc) {
      _wndProcRef = proc;  // keep delegate alive for the process lifetime
      WNDCLASSEX wc = new WNDCLASSEX();
      wc.cbSize = (uint)Marshal.SizeOf(typeof(WNDCLASSEX));
      wc.lpfnWndProc = Marshal.GetFunctionPointerForDelegate(proc);
      wc.hInstance = GetModuleHandle(null);
      wc.lpszClassName = _clsName;
      ushort atom = RegisterClassEx(ref wc);
      int err = Marshal.GetLastWin32Error();
      if (atom == 0 && err != 1410) { Console.Error.WriteLine("REGCLASS_FAIL atom=" + atom + " err=" + err); return IntPtr.Zero; }
      IntPtr h = CreateWindowEx(0, _clsName, "WeChatWatch", 0, 0, 0, 0, 0,
        IntPtr.Zero, IntPtr.Zero, wc.hInstance, IntPtr.Zero);
      if (h == IntPtr.Zero) Console.Error.WriteLine("CREATEWIN_FAIL err=" + Marshal.GetLastWin32Error() + " atom=" + atom + " inst=" + wc.hInstance.ToInt64());
      return h;
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);

    public const int HSHELL_FLASH = 0x0080;
    public const uint PROCESS_QUERY_LIMITED = 0x1000;
    public const uint PROCESS_VM_READ = 0x0010;
    public const uint PROCESS_VM_WRITE = 0x0020;
    public const uint PROCESS_VM_OPERATION = 0x0008;
    public const uint TH32CS_SNAPMODULE = 0x0008;
    public const uint TH32CS_SNAPMODULE32 = 0x0010;

    public static string ImageName(uint pid) {
      IntPtr h = OpenProcess(PROCESS_QUERY_LIMITED, false, pid);
      if (h == IntPtr.Zero) return "";
      try {
        StringBuilder sb = new StringBuilder(512); uint len = 512;
        if (QueryFullProcessImageName(h, 0, sb, ref len)) return System.IO.Path.GetFileName(sb.ToString());
      } finally { CloseHandle(h); }
      return "";
    }
    public static bool IsWeChat(uint pid) {
      string n = ImageName(pid);
      if (string.IsNullOrEmpty(n)) return false;
      n = n.ToLowerInvariant();
      return n == "weixin.exe" || n == "wechat.exe";
    }
    static IntPtr _foundHwnd; static uint _foundPid; static string _foundTitle; static long _bestArea;
    static bool EnumMainCb(IntPtr h, IntPtr p) {
      if (!IsWindowVisible(h)) return true;
      uint p2 = 0; GetWindowThreadProcessId(h, out p2);
      if (p2 == 0 || !IsWeChat(p2)) return true;
      StringBuilder sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      string t = sb.ToString();
      if (string.IsNullOrEmpty(t)) return true;
      RECT r; if (GetWindowRect(h, out r)) {
        long area = (long)Math.Max(0, r.Right-r.Left) * Math.Max(0, r.Bottom-r.Top);
        if (area > _bestArea) { _bestArea = area; _foundHwnd = h; _foundPid = p2; _foundTitle = t; }
      }
      return true;
    }
    public static IntPtr FindMainWindow(out uint pid, out string title) {
      _foundHwnd = IntPtr.Zero; _foundPid = 0; _foundTitle = ""; _bestArea = 0;
      EnumWindows(EnumMainCb, IntPtr.Zero);
      pid = _foundPid; title = _foundTitle;
      return _foundHwnd;
    }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);

    public static string WeixinDllPath(uint pid, out IntPtr baseAddr) {
      baseAddr = IntPtr.Zero;
      IntPtr snap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid);
      if (snap == new IntPtr(-1) || snap == IntPtr.Zero) return "";
      try {
        MODULEENTRY32 me = new MODULEENTRY32();
        me.dwSize = (uint)Marshal.SizeOf(typeof(MODULEENTRY32));
        if (Module32First(snap, ref me)) {
          do {
            if (!string.IsNullOrEmpty(me.szModule) && me.szModule.ToLowerInvariant() == "weixin.dll") {
              baseAddr = me.modBaseAddr; return me.szExePath;
            }
          } while (Module32Next(snap, ref me));
        }
      } finally { CloseHandle(snap); }
      return "";
    }
    public static int ReadByte(IntPtr proc, IntPtr addr) {
      byte[] buf = new byte[1]; int read = 0;
      if (ReadProcessMemory(proc, addr, buf, 1, out read) && read == 1) return buf[0];
      return -1;
    }
    public static bool WriteByte(IntPtr proc, IntPtr addr, byte value) {
      byte[] buf = new byte[1]; buf[0] = value; int written = 0;
      return WriteProcessMemory(proc, addr, buf, 1, out written) && written == 1;
    }
  }
}
'@
}

$N = [WeChatWatch.Native.U]
$WM_SHELLHOOK = $N::RegisterWindowMessage('SHELLHOOK')

# Qt accessibility gate RVA by Weixin.dll version (community-verified scan).
$GateRvaByVersion = @{
  '4.1.11.22' = 0x0A1E7DB8; '4.1.13.65' = 0x0AE2B0C8
  '4.1.15.13' = 0x0B135C38; '4.1.15.53' = 0x0B3959D8
}
$script:RestoreRecords = New-Object 'System.Collections.Generic.List[string]'
$script:LastFlashAt = 0

function Clean-Line([string]$s) {
  if ($null -eq $s) { return '' }
  return $s.Replace("`r", ' ').Replace("`n", ' ').Replace('|', ' ').Replace([char]0, ' ')
}

function Restore-Gates {
  foreach ($rec in $script:RestoreRecords) {
    $p = $rec.Split(':')
    if ($p.Count -ne 2) { continue }
    try {
      $h = $N::OpenProcess(($N::PROCESS_VM_WRITE -bor $N::PROCESS_VM_OPERATION), $false, [uint32]$p[0])
      if ($h -eq [IntPtr]::Zero) { continue }
      try { [void]$N::WriteByte($h, [IntPtr]([int64]$p[1]), 0) } finally { [void]$N::CloseHandle($h) }
    } catch { }
  }
  if ($script:RestoreRecords.Count -gt 0) { [Console]::WriteLine('gate|restored') }
  $script:RestoreRecords.Clear()
}

function Enable-QAccessibility([uint32]$pid) {
  $base = [IntPtr]::Zero
  $dllPath = $N::WeixinDllPath($pid, [ref]$base)
  if (-not $dllPath -or -not (Test-Path -LiteralPath $dllPath)) { return $false }
  $version = (Get-Item -LiteralPath $dllPath).VersionInfo.FileVersion
  $rva = 0
  foreach ($k in $GateRvaByVersion.Keys) { if ($version -like "$k*") { $rva = $GateRvaByVersion[$k]; break } }
  if ($rva -eq 0) { return $false }
  $h = $N::OpenProcess(($N::PROCESS_VM_READ -bor $N::PROCESS_VM_WRITE -bor $N::PROCESS_VM_OPERATION), $false, $pid)
  if ($h -eq [IntPtr]::Zero) { return $false }
  try {
    $addr = [IntPtr]([int64]$base + [int64]$rva)
    $cur = $N::ReadByte($h, $addr)
    if ($cur -eq -1) { return $false }
    if ($cur -eq 1) { return $true }
    if (-not $N::WriteByte($h, $addr, 1)) { return $false }
    $script:RestoreRecords.Add("$pid|$([int64]$addr)")
    return $true
  } finally { [void]$N::CloseHandle($h) }
}

# ---- Layer A: shell hook message loop ----
$wndProc = [WeChatWatch.Native.WndProc]{
  param($hWnd, $msg, $wParam, $lParam)
  if ($msg -eq $WM_SHELLHOOK -and [int]$wParam -eq $N::HSHELL_FLASH) {
    $fp = [uint32]0
    [void]$N::GetWindowThreadProcessId($lParam, [ref]$fp)
    if ($fp -gt 0 -and $N::IsWeChat($fp)) {
      $now = [Environment]::TickCount
      if (($now - $script:LastFlashAt) -ge 1500) {
        $script:LastFlashAt = $now
        [Console]::WriteLine('flash|' + $lParam.ToInt64() + '|' + $fp)
      }
    }
  }
  return $N::DefWindowProc($hWnd, $msg, $wParam, $lParam)
}

$hookWnd = $N::CreateHookWindow($wndProc)
if ($hookWnd -eq [IntPtr]::Zero -or -not $N::RegisterShellHookWindow($hookWnd)) {
  [Console]::WriteLine('unavailable'); exit 1
}

# Layer B setup (optional, best-effort).
$summaryEnabled = $false
if ($EnableSummary) {
  $mainPid = [uint32]0; $mainTitle = ''
  [void]$N::FindMainWindow([ref]$mainPid, [ref]$mainTitle)
  if ($mainPid -gt 0 -and (Enable-QAccessibility $mainPid)) {
    $summaryEnabled = $true
    [Console]::WriteLine('gate|on')
  } else {
    [Console]::WriteLine('gate|failed')
  }
}
[Console]::WriteLine('ready|a' + $(if ($summaryEnabled) { 'b' } else { '' }))

# ---- Message loop: pump shell hooks, and periodically emit UIA summary if enabled ----
try {
  $msg = New-Object WeChatWatch.Native.MSG
  $lastSummary = 0
  while ($true) {
    $ret = $N::GetMessage([ref]$msg, [IntPtr]::Zero, 0, 0)
    if ($ret -le 0) { break }
    [void]$N::TranslateMessage([ref]$msg)
    [void]$N::DispatchMessage([ref]$msg)

    # UIA summary reading is done in the main process (main.js) via a separate helper,
    # because UIAutomation assemblies are easier to drive there. Signal cadence via stdout.
    # This script focuses on layer A; layer B reads are initiated on each flash by main.js.
  }
} finally {
  [void]$N::DeregisterShellHookWindow($hookWnd)
  [void]$N::DestroyWindow($hookWnd)
  Restore-Gates
}
