param([int]$MaxRows = 20)

$ErrorActionPreference = 'Stop'

# One-shot UI Automation reader for WeChat conversation list (layer B).
# Invoked by the main process only AFTER a taskbar flash is detected (layer A),
# so UIA work never blocks the shell-hook message loop.
# stdout protocol:
#   summary|<name>|<unread>|<mention>|<muted>   one per conversation row (max 20)
#   done|<count>                                read complete
#   unavailable                                 tree not accessible / no WeChat window
#
# Privacy: emits only session display names and unread/mention flags. No message bodies.
# The Qt accessibility gate is flipped on, read, then restored in finally.

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

if (-not ('WeChatUia.Native' -as [type])) {
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
namespace WeChatUia.Native {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct MODULEENTRY32 {
    public uint dwSize; public uint th32ModuleID; public uint th32ProcessID; public uint GlblcntUsage;
    public uint ProccntUsage; public IntPtr modBaseAddr; public uint modBaseSize; public IntPtr hModule;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string szModule;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string szExePath;
  }
  public static class Api {
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr p);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder t, int max);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint a, bool i, uint pid);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool QueryFullProcessImageName(IntPtr p, uint f, StringBuilder n, ref uint len);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool ReadProcessMemory(IntPtr p, IntPtr a, byte[] b, int s, out int r);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool WriteProcessMemory(IntPtr p, IntPtr a, byte[] b, int s, out int w);
    [DllImport("kernel32.dll")] public static extern IntPtr CreateToolhelp32Snapshot(uint f, uint pid);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern bool Module32First(IntPtr s, ref MODULEENTRY32 m);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern bool Module32Next(IntPtr s, ref MODULEENTRY32 m);
    public const uint VM_READ = 0x0010, VM_WRITE = 0x0020, VM_OPERATION = 0x0008, QUERY_LIMITED = 0x1000;
    public const uint SNAPMODULE = 0x0008, SNAPMODULE32 = 0x0010;
    public static bool IsWeChat(uint pid) {
      IntPtr h = OpenProcess(QUERY_LIMITED, false, pid); if (h == IntPtr.Zero) return false;
      try { StringBuilder sb = new StringBuilder(512); uint len = 512;
        if (QueryFullProcessImageName(h, 0, sb, ref len)) { string n = System.IO.Path.GetFileName(sb.ToString()).ToLowerInvariant();
          return n == "weixin.exe" || n == "wechat.exe"; } } finally { CloseHandle(h); } return false;
    }
    static IntPtr _foundHwnd; static uint _foundPid; static long _best;
    static bool EnumMainCb(IntPtr h, IntPtr pp) {
      if (!IsWindowVisible(h)) return true; uint q = 0; GetWindowThreadProcessId(h, out q);
      if (q == 0 || !IsWeChat(q)) return true; StringBuilder sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      if (string.IsNullOrEmpty(sb.ToString())) return true; RECT r; if (GetWindowRect(h, out r)) {
        long a = (long)Math.Max(0, r.Right-r.Left) * Math.Max(0, r.Bottom-r.Top);
        if (a > _best) { _best = a; _foundHwnd = h; _foundPid = q; } } return true;
    }
    public static IntPtr FindMainWindow(out uint pid) {
      _foundHwnd = IntPtr.Zero; _foundPid = 0; _best = 0;
      EnumWindows(EnumMainCb, IntPtr.Zero); pid = _foundPid; return _foundHwnd;
    }
    public static string WeixinDll(uint pid, out IntPtr baseAddr) {
      baseAddr = IntPtr.Zero; IntPtr snap = CreateToolhelp32Snapshot(SNAPMODULE | SNAPMODULE32, pid);
      if (snap == new IntPtr(-1) || snap == IntPtr.Zero) return "";
      try { MODULEENTRY32 m = new MODULEENTRY32(); m.dwSize = (uint)Marshal.SizeOf(typeof(MODULEENTRY32));
        if (Module32First(snap, ref m)) { do { if (!string.IsNullOrEmpty(m.szModule) && m.szModule.ToLowerInvariant() == "weixin.dll") {
          baseAddr = m.modBaseAddr; return m.szExePath; } } while (Module32Next(snap, ref m)); } }
      finally { CloseHandle(snap); } return "";
    }
    public static int ReadByte(IntPtr p, IntPtr a) { byte[] b = new byte[1]; int r = 0; return ReadProcessMemory(p, a, b, 1, out r) && r == 1 ? b[0] : -1; }
    public static bool WriteByte(IntPtr p, IntPtr a, byte v) { byte[] b = new byte[1]; b[0] = v; int w = 0; return WriteProcessMemory(p, a, b, 1, out w) && w == 1; }
  }
}
'@
}

$N = [WeChatUia.Native.Api]
$GateRvaByVersion = @{
  '4.1.11.22' = 0x0A1E7DB8; '4.1.13.65' = 0x0AE2B0C8
  '4.1.15.13' = 0x0B135C38; '4.1.15.53' = 0x0B3959D8
}
$script:GateAddr = $null
$script:GatePid = 0
$script:GateOriginal = -1

function Enable-Gate([uint32]$pid) {
  $base = [IntPtr]::Zero
  $dll = $N::WeixinDll($pid, [ref]$base)
  if (-not $dll -or -not (Test-Path -LiteralPath $dll)) { return $false }
  $ver = (Get-Item -LiteralPath $dll).VersionInfo.FileVersion
  $rva = 0
  foreach ($k in $GateRvaByVersion.Keys) { if ($ver -like "$k*") { $rva = $GateRvaByVersion[$k]; break } }
  if ($rva -eq 0) { return $false }
  $h = $N::OpenProcess(($N::VM_READ -bor $N::VM_WRITE -bor $N::VM_OPERATION), $false, $pid)
  if ($h -eq [IntPtr]::Zero) { return $false }
  try {
    $addr = [IntPtr]([int64]$base + [int64]$rva)
    $cur = $N::ReadByte($h, $addr)
    if ($cur -eq -1) { return $false }
    if ($cur -eq 1) { return $true }
    if (-not $N::WriteByte($h, $addr, 1)) { return $false }
    $script:GateAddr = $addr; $script:GatePid = $pid; $script:GateOriginal = $cur
    return $true
  } finally { [void]$N::CloseHandle($h) }
}

function Restore-Gate {
  if ($null -eq $script:GateAddr) { return }
  try {
    $h = $N::OpenProcess(($N::VM_WRITE -bor $N::VM_OPERATION), $false, [uint32]$script:GatePid)
    if ($h -ne [IntPtr]::Zero) { try { [void]$N::WriteByte($h, $script:GateAddr, [byte]$script:GateOriginal) } finally { [void]$N::CloseHandle($h) } }
  } catch { }
}

function Clean([string]$s) {
  if ($null -eq $s) { return '' }
  return $s.Replace("`r", ' ').Replace("`n", ' ').Replace('|', ' ').Replace([char]0, ' ').Trim()
}

try {
  $pidOut = [uint32]0
  $mainHwnd = $N::FindMainWindow([ref]$pidOut)
  if ($mainHwnd -eq [IntPtr]::Zero -or $pidOut -eq 0) { [Console]::WriteLine('unavailable'); exit 0 }
  [void](Enable-Gate $pidOut)

  $root = [System.Windows.Automation.AutomationElement]::FromHandle($mainHwnd)
  if ($null -eq $root) { [Console]::WriteLine('unavailable'); exit 0 }

  $cond = [System.Windows.Automation.Condition]::TrueCondition
  $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
  $emitted = 0
  foreach ($el in $all) {
    if ($emitted -ge $MaxRows) { break }
    $name = ''
    try { $name = $el.Current.Name } catch { continue }
    if (-not $name) { continue }
    $ctype = ''
    try { $ctype = $el.Current.ControlType.ProgrammaticName } catch { }
    # Conversation rows are ListItem controls; names carry unread count ("[N条] ...").
    if ($ctype -notmatch 'ListItem') { continue }
    $unread = 0
    if ($name -match '\[(\d+)条\]') { $unread = [int]$Matches[1] }
    $mention = if ($name -match '@我|有人@|@所有人') { 1 } else { 0 }
    $muted = if ($name -match '消息免打扰') { 1 } else { 0 }
    $display = $name -replace '^\[\d+条\]\s*', ''
    [Console]::WriteLine('summary|' + (Clean $display) + '|' + $unread + '|' + $mention + '|' + $muted)
    $emitted++
  }
  [Console]::WriteLine('done|' + $emitted)
} catch {
  [Console]::WriteLine('unavailable')
} finally {
  Restore-Gate
}
