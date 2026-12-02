'use strict';
// Compiles src/helper/sfmedia.cs into bin/sfmedia.exe with the C# compiler that ships with
// .NET Framework 4.x on every Windows 10/11 machine. Skips the build when the exe is current.
// If it cannot be built, the app falls back to the slower PowerShell helper.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src', 'helper', 'sfmedia.cs');
const out = path.join(root, 'bin', 'sfmedia.exe');

if (process.platform !== 'win32') process.exit(0);
if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) process.exit(0);

const win = process.env.WINDIR || 'C:\\Windows';
const fw = path.join(win, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const winmd = path.join(win, 'System32', 'WinMetadata');
const csc = path.join(fw, 'csc.exe');
if (!fs.existsSync(csc)) {
  console.warn('[build-helper] csc.exe not found; the PowerShell helper will be used');
  process.exit(0);
}

const refs = [
  path.join(winmd, 'Windows.Foundation.winmd'),
  path.join(winmd, 'Windows.Media.winmd'),
  path.join(winmd, 'Windows.Storage.winmd'),
  path.join(fw, 'System.Runtime.dll'),
  path.join(fw, 'System.Threading.Tasks.dll'),
  path.join(fw, 'System.Runtime.InteropServices.WindowsRuntime.dll'),
].filter((p) => fs.existsSync(p));

fs.mkdirSync(path.dirname(out), { recursive: true });
try {
  execFileSync(csc, [
    '/nologo', '/target:exe', '/optimize+', '/platform:anycpu',
    `/out:${out}`,
    ...refs.map((r) => `/reference:${r}`),
    src,
  ], { stdio: 'inherit' });
  console.log('[build-helper] built', path.relative(root, out));
} catch (err) {
  console.warn('[build-helper] build failed; the PowerShell helper will be used');
  process.exit(0);
}
