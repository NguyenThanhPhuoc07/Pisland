'use strict';
// Compiles src/uninstall/uninstall.cs into "release/Pisland Uninstall <version>.exe" with the C#
// compiler that ships with .NET Framework 4.x. Usage: node scripts/build-uninstaller.js [out dir] [--test]
// --test makes one that only removes an app called "PislandTest".
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { version } = require('../package.json');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const test = args.includes('--test');
const outDir = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(root, 'release'));
const name = test ? 'PislandTest' : 'Pisland';
const out = path.join(outDir, `${name} Uninstall ${version}.exe`);
const src = path.join(root, 'src', 'uninstall');
const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

/** An .ico file around one PNG (256 px at most, which is what Windows shows). */
function ico(png) {
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  if (w > 256 || h > 256) throw new Error(`icon is ${w}x${h}`);
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); // an icon
  head.writeUInt16LE(1, 4); // with one picture
  head[6] = w % 256;
  head[7] = h % 256;
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pisland-uninstall-'));
try {
  const info = path.join(tmp, 'info.cs');
  const v = `${version.split('-')[0]}.0`;
  fs.writeFileSync(info, `using System.Reflection;
[assembly: AssemblyTitle("Gỡ ${name}")]
[assembly: AssemblyProduct("${name} Uninstall")]
[assembly: AssemblyVersion("${v}")]
[assembly: AssemblyFileVersion("${v}")]
[assembly: AssemblyCopyright("MIT License")]
`);
  const icon = path.join(tmp, 'icon.ico');
  fs.writeFileSync(icon, ico(fs.readFileSync(path.join(root, 'build', 'icon.png'))));
  fs.mkdirSync(outDir, { recursive: true });
  execFileSync(csc, [
    '/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', '/codepage:65001', '/warnaserror+',
    ...(test ? ['/define:TEST'] : []),
    `/out:${out}`, `/win32icon:${icon}`, `/win32manifest:${path.join(src, 'app.manifest')}`,
    '/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll',
    path.join(src, 'uninstall.cs'), info,
  ], { stdio: 'inherit' });
  console.log('[build-uninstaller] built', out);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
