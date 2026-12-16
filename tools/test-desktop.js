'use strict';

const assert = require('node:assert/strict');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, clipboard, dialog, Menu, shell } = require('electron');
const { setTimeout: delay } = require('node:timers/promises');

async function waitFor(check, description) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(75);
  }
  throw new Error('Timed out: ' + description);
}

async function run() {
  const folder = fsSync.mkdtempSync(path.join(os.tmpdir(), 'macno-desktop-'));
  const userData = path.join(folder, 'user-data');
  const documents = path.join(folder, '文档 Folder');
  const assets = path.join(documents, 'assets');
  fsSync.mkdirSync(assets, { recursive: true });
  const htmlPath = path.join(documents, '页面 Test.HTM');
  const markdownPath = path.join(documents, 'Notes.md');
  const textPath = path.join(documents, 'Plain.TXT');
  const html = '\uFEFF<!doctype html>\r\n<link rel="stylesheet" href="assets/style.css">\r\n' +
    '<h1 id="heading">Hello &amp; 中文</h1><img src="assets/tiny.svg">\r\n' +
    '<script>document.title = "active script"</script><a href="#heading">Jump</a>\r\n';
  fsSync.writeFileSync(htmlPath, html);
  fsSync.writeFileSync(markdownPath, '# Markdown\n\nBody\n');
  fsSync.writeFileSync(textPath, '# plain *literal*\r\n');
  fsSync.writeFileSync(path.join(assets, 'style.css'), 'h1 { background: rgb(12, 34, 56); }');
  fsSync.writeFileSync(path.join(assets, 'tiny.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#f10da3"/></svg>');
  const queuedChoices = [];
  const prompts = [];
  const errors = [];
  let selectedInExplorer;
  let saveDestination;
  dialog.showErrorBox = (title, message) => errors.push({ title, message });
  dialog.showMessageBox = async (_window, options) => {
    prompts.push(options.title);
    return { response: queuedChoices.length ? queuedChoices.shift() : options.cancelId };
  };
  const opened = [];
  dialog.showOpenDialog = async (_, options) => {
    const kind = options.properties[0];
    opened.push(kind);
    return { canceled: false, filePaths: [kind === 'openDirectory' ? documents : textPath] };
  };
  dialog.showSaveDialog = async () => ({ canceled: !saveDestination, filePath: saveDestination });
  shell.showItemInFolder = file => { selectedInExplorer = file; };
  app.commandLine.appendSwitch('user-data-dir', userData);
  process.argv.push(htmlPath);
  require('../main');
  await app.whenReady();
  const win = await waitFor(() => BrowserWindow.getAllWindows()[0], 'app window');
  const wc = win.webContents;
  const runJS = source => wc.executeJavaScript(source, true);
  const js = (fn, ...args) => runJS('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const readActive = () => js(() => state.currentFile?.path);
  const clickMenuItem = label => js(name => {
    const button = [...document.querySelectorAll('#file-context-menu button')].find(button =>
      button.querySelector(':scope > span:nth-child(2)')?.textContent === name);
    if (!button || button.disabled) throw new Error('Menu item unavailable: ' + name);
    button.click();
  }, label);
  const rightClickTree = file => js(target => {
    const row = [...document.querySelectorAll('.tree-item')].find(el => el.dataset.path === target);
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: innerWidth - 4, clientY: innerHeight - 4 }));
  }, file);

  await waitFor(async () => (await readActive()) === htmlPath, 'HTML opened from startup arguments');
  assert.deepEqual(await fs.readFile(htmlPath), Buffer.from(html));
  await waitFor(() => wc.mainFrame.frames.find(frame =>
    frame.url.startsWith('macno-preview:')), 'isolated preview frame');
  await waitFor(async () => {
    const image = await wc.capturePage().catch(() => null);
    if (!image) return false;
    const bitmap = image.toBitmap();
    return bitmap.includes(Buffer.from([56, 34, 12, 255, 56, 34, 12, 255])) &&
      bitmap.includes(Buffer.from([163, 13, 241, 255, 163, 13, 241, 255]));
  }, 'relative CSS and SVG rendered in the preview');
  assert.equal(await js(() => state.currentFile.preview.contentDocument === null), true);

  await js(() => document.querySelector('[data-html-mode="source"]').click());
  const source = await js(() => state.currentFile.source.value);
  await js(() => {
    const doc = state.currentFile;
    doc.source.setSelectionRange(0, 0);
    if (!doc.source.ownerDocument.execCommand('insertText', false, '<!-- Edited -->\n')) throw new Error('Cannot edit source');
    doc.source.setSelectionRange(17, 22);
  });
  await js(() => document.querySelector('#btn-open-folder').click());
  await waitFor(() => js(() => document.querySelectorAll('.tree-item').length > 0), 'folder opened from sidebar');
  await rightClickTree(markdownPath);
  assert.ok(await js(() => {
    const menu = document.querySelector('#file-context-menu').getBoundingClientRect();
    return menu.right <= innerWidth && menu.bottom <= innerHeight;
  }));
  await clickMenuItem('Open in New Tab');
  await waitFor(async () => (await readActive()) === markdownPath, 'Markdown opened in second tab');
  assert.match(await js(() => documentContent()), /# Markdown/);
  assert.equal(await js(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F8' }));
    return state.focusMode && getEditorEl().classList.contains('focus-mode');
  }), true);
  await js(() => handleMenuAction('focus-mode'));
  assert.equal(await js(() => state.focusMode), false);
  await js(() => toggleSourceMode());
  assert.equal(await js(() => state.vditor.vditor.currentMode), 'sv');
  await js(() => toggleSourceMode());
  assert.equal(await js(() => state.vditor.vditor.currentMode), 'ir');
  await js(() => document.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'o', cancelable: true })));
  await waitFor(async () => (await readActive()) === textPath, 'open from keyboard');
  const fileMenu = Menu.getApplicationMenu().items[0].submenu;
  await fileMenu.items.find(item => item.label === 'Open File…').click();
  await js(async () => { await opening; });
  assert.deepEqual(opened, ['openDirectory', 'openFile', 'openFile']);
  assert.equal(await js(() => documentContent()), '# plain *literal*\n');
  assert.deepEqual(await js(() => [...document.querySelectorAll('#document-tabs .file-type-icon')]
    .map(e => e.dataset.type)), ['html', 'markdown', 'text']);
  const visibleChange = path.join(documents, 'visible.txt');
  await fs.writeFile(visibleChange, 'external addition');
  await js(async () => {
    const doc = state.currentFile;
    doc.source.focus();
    doc.source.setSelectionRange(0, 0);
    doc.source.ownerDocument.execCommand('insertText', false, 'Edited ');
    doc.source.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'S', cancelable: true, bubbles: true }));
    await doc.saving;
  });
  assert.equal(await fs.readFile(textPath, 'utf8'), 'Edited # plain *literal*\r\n');
  assert.ok(await js(p => [...document.querySelectorAll('.tree-item')].some(el => el.dataset.path === p), visibleChange),
    'visible tree still picks up external edits on save');
  assert.equal(await js(() => {
    showFindBar(true);
    dom.findInput.value = 'literal';
    dom.replaceInput.value = 'updated';
    doReplaceOne();
    hideFindBar();
    return documentContent();
  }), 'Edited # plain *updated*\n');
  wc.undo();
  await waitFor(async () => (await js(() => documentContent())) === 'Edited # plain *literal*\n', 'undo replace in TXT');
  assert.equal(await js(() => saveFile()), true);
  for (const theme of ['dark', 'github', 'solarized', 'light']) {
    assert.equal(await js(value => {
      applyTheme(value);
      const { source, sourceFrame } = state.currentFile;
      const icons = [...document.querySelectorAll('#document-tabs .file-type-icon svg path')];
      return document.documentElement.dataset.theme === value &&
        source.ownerDocument.documentElement.dataset.theme === value &&
        source.clientHeight > 100 && source.clientHeight === sourceFrame.clientHeight &&
        getComputedStyle(source).color === getComputedStyle(document.body).color && icons.length === 3 &&
        new Set(icons.map(icon => icon.getAttribute('d'))).size === 3;
    }, theme), true);
  }

  await rightClickTree(htmlPath);
  await clickMenuItem('Copy Path');
  await clickMenuItem('Full Path');
  assert.equal(clipboard.readText(), htmlPath);
  await rightClickTree(htmlPath);
  await clickMenuItem('Copy Path');
  await clickMenuItem('Relative Path');
  assert.equal(clipboard.readText(), path.basename(htmlPath));
  await rightClickTree(htmlPath);
  await clickMenuItem('Show in File Explorer');
  assert.equal(selectedInExplorer, htmlPath);
  assert.equal(await readActive(), textPath);
  await rightClickTree(htmlPath);
  queuedChoices.push(1);
  await clickMenuItem('Create Copy');
  const copy = path.join(documents, '页面 Test copy.HTM');
  await waitFor(async () => fs.stat(copy).catch(() => false), 'HTML copy on disk');
  assert.deepEqual(await fs.readFile(copy), Buffer.from(html));

  await js(async target => { await openPath(target.toUpperCase()); }, htmlPath);
  assert.equal(await js(() => state.documents.length), 3);
  assert.equal(await js(() => state.currentFile.htmlMode), 'source');
  assert.deepEqual(await js(() => [state.currentFile.source.selectionStart, state.currentFile.source.selectionEnd]), [17, 22]);
  wc.undo();
  await waitFor(async () => (await js(() => documentContent())) === source, 'undo in HTML after editing TXT');
  wc.redo();
  await waitFor(async () => (await js(() => documentContent())) === '<!-- Edited -->\n' + source, 'redo in HTML');
  assert.equal(await js(() => state.documents.find(doc => doc.type === 'text').modified), false);
  const external = path.join(documents, 'external.txt');
  await fs.writeFile(external, 'added by another program');
  await js(() => switchPanel('outline'));
  assert.equal(await js(() => saveFile()), true);
  const edited = html.replace('\uFEFF', '\uFEFF<!-- Edited -->\r\n');
  assert.deepEqual(await fs.readFile(htmlPath), Buffer.from(edited));
  const hasExternal = () => js(p => [...document.querySelectorAll('.tree-item')].some(el => el.dataset.path === p), external);
  assert.equal(await hasExternal(), false, 'same-path save leaves hidden tree untouched');
  await js(() => switchPanel('files'));
  assert.equal(await hasExternal(), true, 'showing Files picks up external additions');

  await rightClickTree(htmlPath);
  await clickMenuItem('Rename');
  await js(() => {
    document.querySelector('#rename-name').value = 'Renamed';
    document.querySelector('#rename-dialog button[value="rename"]').click();
  });
  const renamed = path.join(documents, 'Renamed.HTM');
  await waitFor(async () => (await readActive()) === renamed, 'rename updates active path');
  assert.deepEqual(await fs.readFile(renamed), Buffer.from(edited));
  assert.equal(await js(async oldPath => (await window.api.getRecent()).includes(oldPath), htmlPath), false);
  await js(async () => { switchPanel('recent'); await loadRecent(); });
  await js(() => {
    const row = [...document.querySelectorAll('.recent-item')].find(element =>
      element.querySelector('.recent-name').textContent === 'Renamed.HTM');
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 100 }));
  });
  await clickMenuItem('Copy Path');
  await clickMenuItem('Full Path');
  assert.equal(clipboard.readText(), renamed);

  saveDestination = path.join(assets, 'Saved As.html');
  assert.equal(await js(() => saveFileAs()), true);
  assert.deepEqual(await fs.readFile(saveDestination), Buffer.from(edited));
  assert.ok(await js(p => [...document.querySelectorAll('.tree-item')].some(el => el.dataset.path === p), saveDestination),
    'Save As updates the tree even while hidden');
  const editAfterRename = await js(() => {
    state.currentFile.source.focus();
    state.currentFile.source.setSelectionRange(0, 0);
    return {
      edited: state.currentFile.source.ownerDocument.execCommand('insertText', false, ' unsaved'),
      active: document.activeElement?.outerHTML.slice(0, 160),
      htmlMode: state.currentFile.htmlMode,
      modal: document.querySelector('#rename-dialog').open,
    };
  });
  assert.equal(editAfterRename.edited, true, JSON.stringify(editAfterRename));
  assert.equal(await js(() => state.currentFile.modified), true);
  queuedChoices.push(2);
  await js(() => closeDocument(state.currentFile));
  assert.equal(await readActive(), saveDestination);
  assert.equal(await js(() => state.currentFile.modified), true);
  queuedChoices.push(2);
  win.close();
  await waitFor(() => prompts.filter(title => title === 'Save changes?').length === 2, 'window close checks dirty tabs');
  assert.equal(win.isDestroyed(), false);
  assert.deepEqual(errors, []);
  // Fixture cleanup happens after releasing Chromium's profile handles.
  win.destroy();
  console.log('Desktop checks passed: HTML preview, save, tabs, undo, shortcuts, file tree, menus, clipboard, rename, and cancel close.');
}

const timeout = setTimeout(() => {
  console.error('Desktop checks exceeded 65 seconds.');
  app.exit(1);
}, 65000);
run().then(() => {
  clearTimeout(timeout);
  app.exit(0);
}, err => {
  clearTimeout(timeout);
  console.error(err.stack || err);
  app.exit(1);
});
