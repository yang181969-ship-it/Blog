' 写作后台的启动器：桌面和开始菜单里的「写作后台」快捷方式指向这里（npm run admin:shortcut 生成快捷方式）
'   不弹命令行窗口，在后台运行 node scripts\admin.mjs --open --idle-exit
'   已经在运行就只打开窗口；后台窗口全部关掉 5 分钟后，服务器自动退出
'   运行记录：%TEMP%\blog-admin.log
Option Explicit
Dim fso, shell, root
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
shell.CurrentDirectory = root

If Not fso.FolderExists(root & "\node_modules") Then
  MsgBox "还没有安装依赖：请在 " & root & " 里运行一次 npm install，再双击「写作后台」。", vbExclamation, "写作后台"
  WScript.Quit 1
End If

On Error Resume Next
shell.Run "node scripts\admin.mjs --open --idle-exit", 0, False
If Err.Number <> 0 Then
  MsgBox "找不到 Node.js，写作后台没能启动。" & vbCrLf & "请先安装 Node.js（https://nodejs.org），再双击一次。", vbExclamation, "写作后台"
End If
