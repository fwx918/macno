// Headless inspector: loads the real index.html, stubs IPC, waits for vditor,
// then dumps computed box styling of the editor element chain so we can find
// what draws the bordered "card" and the surrounding whitespace.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');

const sample = '# Welcome to macno\n\n' + Array.from({ length: 40 }, (_, i) =>
  '## Section ' + i + '\n\nLorem ipsum dolor sit amet, consectetur adipiscing elit. Long paragraph to force scrolling.\n\n'
).join('');
ipcMain.handle('get-settings', () => ({}));
ipcMain.handle('get-welcome', () => sample);
for (const ch of ['get-recent', 'editor-ready']) ipcMain.handle(ch, () => []);
for (const ch of ['set-active-document', 'save-settings']) ipcMain.handle(ch, () => null);

function log(...a){ process.stdout.write(a.join(' ') + '\n'); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1600, height: 900,
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  await win.loadFile(path.join(ROOT, 'src', 'index.html'));

  const deadline = Date.now() + 15000;
  while (!await win.webContents.executeJavaScript("document.querySelectorAll('.vditor-ir h2').length === 40")) {
    if (Date.now() >= deadline) throw new Error('Inspection document did not render');
    await sleep(100);
  }

  const report = await win.webContents.executeJavaScript(`(() => {
    const sels = ['#editor-wrapper','#document-editors','.vditor','.vditor-content','.vditor-ir','.vditor-reset'];
    const out = { winInner: innerWidth + 'x' + innerHeight, chain: {}, suspects: [] };
    sels.forEach(s => {
      const el = document.querySelector(s);
      if (!el) { out.chain[s] = null; return; }
      const cs = getComputedStyle(el);
      const scrolls = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1;
      out.chain[s] = {
        overflowY: cs.overflowY,
        scroll: el.scrollHeight + '/' + el.clientHeight,
        SCROLLBAR: scrolls ? 'YES' : 'no',
        bg: cs.backgroundColor, radius: cs.borderTopLeftRadius,
      };
    });
    // dump ALL sized descendants of .vditor with their box styling
    const vd = document.querySelector('.vditor');
    if (vd) vd.querySelectorAll('*').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) return;
      const cs = getComputedStyle(el);
      out.suspects.push({
        tag: el.tagName, cls: (el.className||'').toString().slice(0,50),
        rect: Math.round(r.left)+','+Math.round(r.top)+' '+Math.round(r.width)+'x'+Math.round(r.height),
        bg: cs.backgroundColor, border: cs.borderTopWidth+' '+cs.borderTopColor, radius: cs.borderTopLeftRadius,
        pad: cs.paddingTop+'/'+cs.paddingLeft, margin: cs.marginTop+'/'+cs.marginLeft,
      });
    });
    return out;
  })()`);

  log(JSON.stringify(report, null, 2));

  const shot = path.join(os.tmpdir(), 'macno_editor_shot.png');
  const img = await win.webContents.capturePage();
  fs.writeFileSync(shot, img.toPNG());
  log('SHOT ' + shot);

  win.destroy();
  app.quit();
}).catch(e => { log('ERR', e && e.stack || e); app.exit(1); });
