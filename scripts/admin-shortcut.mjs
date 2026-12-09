// ============================================================
// 生成「写作后台」快捷方式：npm run admin:shortcut
//   放在桌面和开始菜单（按 Win 键搜「写作后台」也能找到）；右键快捷方式 →「固定到任务栏」也可以
//   快捷方式运行 scripts/admin-launch.vbs：不弹命令行窗口，启动后台并用应用窗口打开
//   仓库换了位置，重新运行一次这个命令就行
// ============================================================

import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") {
  console.log("快捷方式只支持 Windows；其他系统请用 npm run admin 启动。");
  process.exit(0);
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const quote = s => `'${s.replace(/'/g, "''")}'`;   // PowerShell 单引号字符串

// 整段脚本用 -EncodedCommand 传给 PowerShell（UTF-16 编码），路径和中文名都不会出乱码
const script = `
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$shell = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $file = Join-Path $dir '写作后台.lnk'
  $lnk = $shell.CreateShortcut($file)
  $lnk.TargetPath = Join-Path $env:WINDIR 'System32\\wscript.exe'
  $lnk.Arguments = '"' + ${quote(path.join(ROOT, "scripts", "admin-launch.vbs"))} + '"'
  $lnk.WorkingDirectory = ${quote(ROOT)}
  $lnk.IconLocation = ${quote(path.join(ROOT, "src", "static", "favicon.ico"))} + ',0'
  $lnk.Description = '打开博客的写作后台'
  $lnk.Save()
  Write-Output $file
}
`;
const out = execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
  { stdio: ["ignore", "pipe", "pipe"] });   // PowerShell 的进度信息走 stderr，不显示
console.log("已生成快捷方式：");
for (const line of out.toString("utf8").trim().split(/\r?\n/)) console.log("  " + line);
