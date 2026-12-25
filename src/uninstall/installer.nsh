; Added to the uninstaller that comes with the setup (electron-builder's own leaves these behind).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Xoá cả dữ liệu của ${PRODUCT_NAME} (điện thoại đã ghép nối, lịch sử, cài đặt, API key và gói dịch)?$\r$\n$\r$\nCác file bạn đã nhận vẫn được giữ nguyên." /SD IDNO IDNO keepData
      SetShellVarContext current
      RMDir /r "$APPDATA\${PRODUCT_NAME}"
    keepData:
  ${endIf}
!macroend
