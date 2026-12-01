; Inno Setup 6 script for InuYasha Pure C++ Native Client (Windows x64)
; Builds a real standalone installer wizard (InuYasha-Cpp-Windows-Setup.exe)
; Pass /DStageDir="..." /DOutDir="..." on ISCC.exe command line.

#ifndef StageDir
  #define StageDir "stage"
#endif
#ifndef OutDir
  #define OutDir "dist"
#endif
#ifndef AppVersion
  #define AppVersion "1.3.0"
#endif

[Setup]
AppId={{8F9B3B21-6F8A-4D25-9D5E-1A0C9A42E901}
AppName=InuYasha Native
AppVersion={#AppVersion}
AppPublisher=InuYasha Restore
DefaultDirName={localappdata}\InuYashaNative
DefaultGroupName=InuYasha Native
AllowNoIcons=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#OutDir}
OutputBaseFilename=InuYasha-Cpp-Windows-Setup
SetupIconFile=inuyasha.ico
UninstallDisplayIcon={app}\InuYashaNative.exe
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &Desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\InuYasha Native"; Filename: "{app}\InuYashaNative.exe"; WorkingDir: "{app}"
Name: "{group}\Uninstall InuYasha Native"; Filename: "{uninstallexe}"
Name: "{autodesktop}\InuYasha Native"; Filename: "{app}\InuYashaNative.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\InuYashaNative.exe"; WorkingDir: "{app}"; Description: "Launch InuYasha Native now"; Flags: nowait postinstall skipifsilent
