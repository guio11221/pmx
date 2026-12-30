; Roda por último, com os arquivos já no lugar.
!macro customInstall
  ; O electron-builder guarda uma cópia do instalador, para um tipo de atualização que a IDE não usa.
  RMDir /r "$LOCALAPPDATA\pmx-ide-updater"
  ; O programa também sabe rodar um script, como o Node.
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
  nsExec::Exec '"$INSTDIR\PMX IDE.exe" "$INSTDIR\resources\app\extensions\pmx-ide\setup.ts"'
  Pop $0
  ; Sem tirar, a IDE que abre no fim seria só o Node.
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", i 0)'
  WriteRegStr HKCU "Software\Classes\pmx" "" "URL:PMX IDE"
  WriteRegStr HKCU "Software\Classes\pmx" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\pmx\shell\open\command" "" '"$INSTDIR\PMX IDE.exe" --open-url -- "%1"'
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Os links podem ser de outra cópia da IDE.
    ReadRegStr $0 HKCU "Software\Classes\pmx\shell\open\command" ""
    StrLen $1 '"$INSTDIR\'
    StrCpy $2 $0 $1
    ${if} $2 == '"$INSTDIR\'
      DeleteRegKey HKCU "Software\Classes\pmx"
    ${endIf}
  ${endIf}
!macroend
