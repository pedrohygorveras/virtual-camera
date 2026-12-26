; Registro da câmera virtual e opção de manter os dados na desinstalação.
!include "WinVer.nsh"
!include "LogicLib.nsh"

!define CAMERA_CLSID "Software\Classes\CLSID\{6F1C2B7E-9D44-4C0A-8E53-2A7B61D0C9F4}"
!define CAMERA_DIR "$COMMONFILES64\CameraVirtual"

!macro customInit
  ${IfNot} ${AtLeastBuild} 22000
    MessageBox MB_OK|MB_ICONSTOP "A Câmera Virtual precisa do Windows 11." /SD IDOK
    Quit
  ${EndIf}
!macroend

; O serviço de câmera do Windows pode estar com a DLL carregada. Nesse caso ela é renomeada
; (o que o Windows permite) e apagada na próxima reinicialização.
!macro removeCameraDll
  Delete "${CAMERA_DIR}\*.old"
  Delete "${CAMERA_DIR}\CameraVirtualSource-dev-*.dll"
  Delete "${CAMERA_DIR}\CameraVirtualSource.dll"
  ${If} ${FileExists} "${CAMERA_DIR}\CameraVirtualSource.dll"
    System::Call 'kernel32::GetTickCount() i .r0'
    Rename "${CAMERA_DIR}\CameraVirtualSource.dll" "${CAMERA_DIR}\CameraVirtualSource-$0.old"
    Delete /REBOOTOK "${CAMERA_DIR}\CameraVirtualSource-$0.old"
  ${EndIf}
!macroend

!macro customInstall
  SetRegView 64
  CreateDirectory "${CAMERA_DIR}"
  !insertmacro removeCameraDll
  ; Fora da pasta do aplicativo, para a atualização não esbarrar na DLL em uso.
  ClearErrors
  CopyFiles /SILENT "$INSTDIR\resources\native\CameraVirtualSource.dll" "${CAMERA_DIR}\CameraVirtualSource.dll"
  WriteRegStr HKLM "${CAMERA_CLSID}" "" "Câmera Virtual"
  WriteRegStr HKLM "${CAMERA_CLSID}\InprocServer32" "" "${CAMERA_DIR}\CameraVirtualSource.dll"
  WriteRegStr HKLM "${CAMERA_CLSID}\InprocServer32" "ThreadingModel" "Both"
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONEXCLAMATION "Não foi possível registrar a câmera no Windows. Feche os programas que usam a câmera e execute o instalador novamente." /SD IDOK
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    SetRegView 64
    DeleteRegKey HKLM "${CAMERA_CLSID}"
    !insertmacro removeCameraDll
    ; Com a DLL ainda carregada, a pasta também só sai na próxima reinicialização.
    RMDir /REBOOTOK "${CAMERA_DIR}"
    ; O Windows não apaga a pasta em que o próprio desinstalador está trabalhando.
    SetOutPath "$TEMP"
    ; Na desinstalação silenciosa os dados são sempre mantidos.
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Excluir também a biblioteca de imagens e as configurações deste usuário?$\r$\n$\r$\nEscolha Não para mantê-las e reencontrá-las se instalar de novo. Os arquivos originais nunca são alterados." /SD IDNO IDNO keepData
      SetShellVarContext current
      RMDir /r "$LOCALAPPDATA\CameraVirtual"
      SetShellVarContext all
    keepData:
  ${EndIf}
!macroend
