' Starts the Dev Launcher local daemon silently in the background (no console window).
' You can also drop a shortcut to this file into Win+R -> shell:startup so Dev Launcher starts on Windows login.
Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")
RepoDir = FSO.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = RepoDir
WshShell.Run "cmd /c node server\dist\server\src\index.js", 0, False
