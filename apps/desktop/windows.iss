[Setup]
AppId=org.cete.desktop
AppName=Cete
AppPublisher=Cete
AppVersion={#CeteVersion}
AppPublisherURL=https://github.com/ZzimaR/cete
AppSupportURL=https://github.com/ZzimaR/cete/issues
DefaultDirName={localappdata}\Programs\Cete
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=no
SetupIconFile=dist\icon.ico
UninstallDisplayIcon={app}\Cete.exe
OutputBaseFilename=Cete-Setup-{#CeteVersion}-win-x64
SourceDir={#SourcePath}
VersionInfoVersion={#WindowsVersion}
VersionInfoProductTextVersion={#CeteVersion}

[Languages]
Name: "zh"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "{#BundleDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Cete"; Filename: "{app}\Cete.exe"; AppUserModelID: "org.cete.desktop"

[Run]
Filename: "{app}\Cete.exe"; Description: "{cm:LaunchProgram,Cete}"; Flags: nowait postinstall skipifsilent
