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
  #define AppVersion "1.3.6"
#endif
#ifndef OutputBaseName
  #define OutputBaseName "InuYasha-Windows-Setup"
#endif

[Setup]
AppId={{8F9B3B21-6F8A-4D25-9D5E-1A0C9A42E901}
AppName=InuYasha
AppVersion={#AppVersion}
AppPublisher=InuYasha
DefaultDirName={localappdata}\InuYasha
DefaultGroupName=InuYasha
AllowNoIcons=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#OutDir}
OutputBaseFilename={#OutputBaseName}
SetupIconFile=inuyasha.ico
UninstallDisplayIcon={app}\InuYasha.exe
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
CloseApplications=yes
CloseApplicationsFilter=*.exe,*.dll
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &Desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\InuYasha"; Filename: "{app}\InuYasha.exe"; WorkingDir: "{app}"
Name: "{group}\Uninstall InuYasha"; Filename: "{uninstallexe}"
Name: "{autodesktop}\InuYasha"; Filename: "{app}\InuYasha.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\InuYasha.exe"; WorkingDir: "{app}"; Description: "Launch InuYasha now"; Flags: nowait postinstall skipifsilent
Filename: "{app}\InuYasha.exe"; WorkingDir: "{app}"; Flags: nowait skipifnotsilent; Check: ShouldRelaunch

[Code]
function ShouldRelaunch: Boolean;
var
  I: Integer;
begin
  Result := True;
  for I := 1 to ParamCount do
  begin
    if CompareText(ParamStr(I), '/NOLAUNCH') = 0 then
    begin
      Result := False;
      Exit;
    end;
  end;
end;
