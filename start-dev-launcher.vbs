' Legacy compatibility wrapper — starts the RunRack local daemon silently in the background (no console window).
' Prefer start-runrack.vbs for new shortcuts (Win+R -> shell:startup).
Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")
RepoDir = FSO.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = RepoDir
WshShell.Run "cmd /c node server\dist\server\src\index.js", 0, False
