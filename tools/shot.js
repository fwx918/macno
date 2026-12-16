// Renders the editor with the real welcome.md content and saves a screenshot
// to assets/screenshot.png for the README. Run: electron tools/shot.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const welcome = fs.readFileSync(path.join(ROOT, 'assets', 'welcome.md'), 'utf8');

ipcMain.handle('get-settings', () => ({ theme: 'light' }));
ipcMain.handle('get-welcome', () => welcome);
for (const ch of ['get-recent', 'editor-ready']) ipcMain.handle(ch, () => []);
for (const ch of ['set-active-document', 'save-settings']) ipcMain.handle(ch, () => null);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1360, height: 880,
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  await win.loadFile(path.join(ROOT, 'src', 'index.html'));

  // Wait for the real welcome document, its outline and counts.
  const deadline = Date.now() + 15000;
  while (!await win.webContents.executeJavaScript(`
    !!document.querySelector('.vditor-ir h1') &&
    !!document.querySelector('.outline-item') &&
    parseInt(document.querySelector('#status-chars').textContent, 10) > 0
  `)) {
    if (Date.now() >= deadline) throw new Error('Welcome document did not render');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');

  const img = await win.webContents.capturePage();
  const out = path.join(ROOT, 'assets', 'screenshot.png');
  fs.writeFileSync(out, img.toPNG());
  process.stdout.write('wrote ' + out + '\n');

  win.destroy();
  app.quit();
}).catch(e => { process.stdout.write('ERR ' + (e && e.stack || e) + '\n'); app.exit(1); });
