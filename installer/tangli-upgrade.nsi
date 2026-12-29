Unicode True
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

; 两类「安装版升级包」共用的 NSIS 模板。
;   编译定义：
;     TANGLI_SETUP        输出 exe 路径
;     TANGLI_VERSION      目标定制版版本号
;     TANGLI_BASE_VERSION 官方基线版本（原版升级包说明用）
;     TANGLI_PAYLOAD      补丁 stage 目录（含 payload/app.asar 与 unpacked/dock）
;     TANGLI_ICON         图标
;     TANGLI_MODE_CUSTOM  定义后为「定制版增量升级」，否则为「原版升级到定制版」
;
; 与 zip 补丁的区别：本模板是真正的 NSIS 安装版，双击即可完成升级，
; 自带卸载程序用于从备份回退，并支持 /S 静默安装。
; 只替换 resources\app.asar 与 resources\app.asar.unpacked\dock\ 下两个文件，
; 不改动用户数据、设置与快捷方式。

OutFile "${TANGLI_SETUP}"
!ifdef TANGLI_MODE_CUSTOM
Name "塘里 · 定制版升级 v${TANGLI_VERSION}"
!define BACKUP_NAME "backup-custom-upgrade"
!define INFO_MODE "custom"
!define MUI_FINISHPAGE_TEXT "定制版已升级到 v${TANGLI_VERSION}。可从开始菜单启动塘里；如需回退，请运行安装目录下的「卸载升级包.exe」。"
!else
Name "塘里 · 原版升级到定制版 v${TANGLI_VERSION}"
!define BACKUP_NAME "backup-original-upgrade"
!define INFO_MODE "original"
!define MUI_FINISHPAGE_TEXT "官方原版已升级为定制版 v${TANGLI_VERSION}。可从开始菜单启动塘里；如需恢复原版，请运行安装目录下的「卸载升级包.exe」。"
!endif
!define MUI_ICON "${TANGLI_ICON}"
!define MUI_UNICON "${TANGLI_ICON}"
!define MUI_ABORTWARNING
RequestExecutionLevel user
SetCompress off
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUninstDetails show

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Var InstallDir
Var BackupDir
Var InfoPath
Var MarkerPath
Var ProgramsPath
Var RegistryKey
Var TestParent

!macro ConfigurePaths
  SetShellVarContext current
  StrCpy $ProgramsPath "$SMPROGRAMS\塘里"
  StrCpy $RegistryKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\TangliUpgrade"
  StrCpy $TestParent ""
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/TANGLI_TEST_ROOT=" $R1
  ${IfNot} ${Errors}
    StrCpy $ProgramsPath "$R1\Programs\塘里"
    ClearErrors
    ${GetOptions} $R0 "/TANGLI_TEST_ID=" $R2
    ${If} ${Errors}
      Abort
    ${EndIf}
    StrCpy $TestParent "Software\TangliDesktopPondSmoke\$R2"
    StrCpy $RegistryKey "$TestParent\UpgradeUninstall"
  ${EndIf}
  StrCpy $InstallDir ""
  ClearErrors
  ${GetOptions} $R0 "/TANGLI_INSTALL_DIR=" $R3
  ${IfNot} ${Errors}
    StrCpy $InstallDir "$R3"
  ${EndIf}
  ; 卸载程序由 WriteUninstaller 写入 $INSTDIR，命令行自定义参数可能不被保留，
  ; 因此优先使用 NSIS 自带的 $INSTDIR，再回退到注册表与默认路径。
  ${If} $InstallDir == ""
    StrCpy $InstallDir "$INSTDIR"
  ${EndIf}
  ${If} $InstallDir == ""
    ReadRegStr $InstallDir HKCU "Software\TangliDesktopPond" "InstallDir"
  ${EndIf}
  ${If} $InstallDir == ""
    StrCpy $InstallDir "$LOCALAPPDATA\Programs\Tangli"
  ${EndIf}
  StrCpy $BackupDir "$InstallDir\resources\${BACKUP_NAME}"
  StrCpy $InfoPath "$InstallDir\resources\tangli-upgrade-info.json"
  StrCpy $MarkerPath "$InstallDir\resources\tangli-upgrade-v${TANGLI_VERSION}.marker"
!macroend

Function .onInit
  !insertmacro ConfigurePaths
FunctionEnd

Function un.onInit
  !insertmacro ConfigurePaths
FunctionEnd

Section "升级"
  SetOutPath "$PLUGINSDIR"
  SetOverwrite on
  File "/oname=app.asar" "${TANGLI_PAYLOAD}\payload\app.asar"
  File "/oname=index-worker.js" "${TANGLI_PAYLOAD}\payload\app.asar.unpacked\dock\index-worker.js"
  File "/oname=native.js" "${TANGLI_PAYLOAD}\payload\app.asar.unpacked\dock\native.js"

  IfFileExists "$InstallDir\resources\app.asar" 0 noTarget
  goto targetOk
  noTarget:
    IfSilent +2 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "未找到 $InstallDir\resources\app.asar。本升级包仅适用于安装版；单文件便携版请直接下载定制版便携 exe。"
    SetErrorLevel 1
    Abort
  targetOk:

  ; 定制版增量升级：同一版本已安装时直接跳过，避免重复升级。
  !ifdef TANGLI_MODE_CUSTOM
    IfFileExists "$MarkerPath" 0 markerOk
      IfSilent +2 0
      MessageBox MB_OK|MB_ICONINFORMATION "当前已是定制版 v${TANGLI_VERSION}，无需重复升级。"
      SetErrorLevel 0
      Quit
    markerOk:
  !endif

  IfFileExists "$BackupDir\app.asar" 0 backupOk
    !ifdef TANGLI_MODE_CUSTOM
      ; 连续增量升级：将上一份备份轮转为 *-prev（只保留最近两份），
      ; 保证升级到下一个定制版时不会被旧备份阻断，同时仍可回退。
      IfFileExists "$BackupDir-prev" 0 rotateBackup
        RMDir /r "$BackupDir-prev"
      rotateBackup:
      ClearErrors
      Rename "$BackupDir" "$BackupDir-prev"
      ${If} ${Errors}
        IfSilent +2 0
        MessageBox MB_OK|MB_ICONEXCLAMATION "无法轮转旧备份，请先完全退出塘里后重试。"
        SetErrorLevel 1
        Abort
      ${EndIf}
    !else
      IfSilent +2 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "检测到已有升级备份，请先通过卸载升级包回退，或删除备份目录后重试。"
      SetErrorLevel 1
      Abort
    !endif
  backupOk:
  CreateDirectory "$BackupDir"
  ClearErrors
  Rename "$InstallDir\resources\app.asar" "$BackupDir\app.asar"
  ${If} ${Errors}
    IfSilent +2 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "无法备份原文件，请先在托盘完全退出塘里后重试。"
    SetErrorLevel 1
    Abort
  ${EndIf}
  IfFileExists "$InstallDir\resources\app.asar.unpacked" 0 unpackedBackupDone
    ClearErrors
    Rename "$InstallDir\resources\app.asar.unpacked" "$BackupDir\app.asar.unpacked"
    ${If} ${Errors}
      Rename "$BackupDir\app.asar" "$InstallDir\resources\app.asar"
      IfSilent +2 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "无法备份 unpacked 目录，升级已中止。"
      SetErrorLevel 1
      Abort
    ${EndIf}
  unpackedBackupDone:

  ClearErrors
  CopyFiles "$PLUGINSDIR\app.asar" "$InstallDir\resources\app.asar"
  CreateDirectory "$InstallDir\resources\app.asar.unpacked\dock"
  CopyFiles "$PLUGINSDIR\index-worker.js" "$InstallDir\resources\app.asar.unpacked\dock\index-worker.js"
  CopyFiles "$PLUGINSDIR\native.js" "$InstallDir\resources\app.asar.unpacked\dock\native.js"
  ${If} ${Errors}
    IfSilent +2 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "无法写入定制版文件，升级可能不完整，请运行卸载升级包回退。"
    SetErrorLevel 1
    Abort
  ${EndIf}

  FileOpen $0 "$InfoPath" w
  FileWrite $0 '{$\r$\n'
  FileWrite $0 '  "mode": "${INFO_MODE}",$\r$\n'
  FileWrite $0 '  "version": "${TANGLI_VERSION}",$\r$\n'
  FileWrite $0 '  "backup": "${BACKUP_NAME}"$\r$\n'
  FileWrite $0 '}$\r$\n'
  FileClose $0
  FileOpen $0 "$MarkerPath" w
  FileWrite $0 "Tangli upgrade v${TANGLI_VERSION}"
  FileClose $0

  WriteUninstaller "$InstallDir\卸载升级包.exe"
  WriteRegStr HKCU "$RegistryKey" "DisplayName" "塘里升级包 v${TANGLI_VERSION} (${INFO_MODE})"
  WriteRegStr HKCU "$RegistryKey" "DisplayVersion" "${TANGLI_VERSION}"
  WriteRegStr HKCU "$RegistryKey" "DisplayIcon" "$InstallDir\塘里.exe"
  WriteRegStr HKCU "$RegistryKey" "InstallLocation" "$InstallDir"
  WriteRegStr HKCU "$RegistryKey" "UninstallString" '"$InstallDir\卸载升级包.exe"'
  WriteRegDWORD HKCU "$RegistryKey" "NoModify" 1
  WriteRegDWORD HKCU "$RegistryKey" "NoRepair" 1
  DetailPrint "升级完成：定制版 v${TANGLI_VERSION} 已就位，备份位于 $BackupDir"
SectionEnd

Section "Uninstall"
  IfFileExists "$BackupDir\app.asar" 0 backupMissing
    ClearErrors
    Delete "$InstallDir\resources\app.asar"
    Rename "$BackupDir\app.asar" "$InstallDir\resources\app.asar"
    ${If} ${Errors}
      IfSilent +2 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "无法从备份恢复 app.asar，请手动检查 $BackupDir。"
      SetErrorLevel 1
      Abort
    ${EndIf}
    RMDir /r "$InstallDir\resources\app.asar.unpacked"
    IfFileExists "$BackupDir\app.asar.unpacked" 0 unpackedRestored
      Rename "$BackupDir\app.asar.unpacked" "$InstallDir\resources\app.asar.unpacked"
    unpackedRestored:
    RMDir "$BackupDir"
  backupMissing:
  Delete "$InfoPath"
  Delete "$MarkerPath"
  Delete "$InstallDir\卸载升级包.exe"
  DeleteRegKey HKCU "$RegistryKey"
  ${If} $TestParent != ""
    DeleteRegKey /ifempty HKCU "$TestParent"
    DeleteRegKey /ifempty HKCU "Software\TangliDesktopPondSmoke"
  ${EndIf}
SectionEnd
