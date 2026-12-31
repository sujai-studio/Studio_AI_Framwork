; Studio AI Custom NSIS Installer Hooks

; Align custom header badge on the right and scale crisply on HiDPI displays
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_HEADERIMAGE_UNBITMAP_STRETCH AspectFitHeight
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight

; Welcome Page copy
!define MUI_WELCOMEPAGE_TITLE "Welcome to Studio AI"
!define MUI_WELCOMEPAGE_TITLE_3LINES
!define MUI_WELCOMEPAGE_TEXT "Studio AI is your local-first AI desktop workspace featuring an interactive 3D orb, multi-provider & Ollama model support, and built-in memory & tools.$\r$\n$\r$\nYour conversations, workspaces, and settings stay private on your machine.$\r$\n$\r$\nClick Next to choose an install location."

; Choose Install Location Page copy (more helpful details)
!define MUI_DIRECTORYPAGE_TEXT_TOP "Studio AI will be installed in the folder below. Local workspaces, chat history, and model configurations are stored privately on your device.$\r$\n$\r$\nClick Browse to select a different folder, or Next to begin installation."
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "Studio AI Install Folder"

; Finish Page copy (runs inside NSIS_HOOK_PREFINISHPAGE after Tauri's default finish defines)
!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_FINISHPAGE_TITLE "Studio AI is Ready"
  !define MUI_FINISHPAGE_TITLE_3LINES
  !define MUI_FINISHPAGE_TEXT "Studio AI v${VERSION} has been installed on your computer.$\r$\n$\r$\nClick Finish to close setup and launch your workspace."
  !define MUI_FINISHPAGE_RUN_TEXT "Launch Studio AI now"
!macroend
