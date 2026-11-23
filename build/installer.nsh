; meetUp NSIS additions (electron-builder `nsis.include`).
;
; Start at login on Windows is a value under HKCU\...\Run written by the app
; (src/main/loginItem.ts), plus Windows' own enabled/disabled flag for it under
; Explorer\StartupApproved\Run. The uninstaller does not know about either, so
; remove them here. Two names: "meetUp" (current) and the appId that older
; builds used as Electron's default name.
;
; An upgrade runs the old uninstaller too; skip it then, or every update would
; switch start at login off until the next launch.

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "meetUp"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.meetup.agentwidget"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "meetUp"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "com.meetup.agentwidget"
  ${endIf}
!macroend
