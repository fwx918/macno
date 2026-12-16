## macno 1.1.1

- Undo and redo in TXT and HTML source now stay in the active tab, even after editing and saving a different tab.
- Large Markdown documents now refresh the outline and word count from a single read. Switching tabs cancels the previous tab's pending refresh.
- When Files is hidden, saving edits to an existing file skips a full folder scan. Reopening Files picks up changes made outside macno. Save As and file management actions still refresh the tree.
- Menus, keyboard shortcuts and the sidebar use the same file and folder pickers. Recent files and file operations now agree on Windows drive and network share roots.
- The editor uses Electron's default web security settings. Local HTML preview retains its script and remote resource restrictions.

Download the Windows x64 installer (`macno-1.1.1-win-x64.exe`) or portable app (`macno-1.1.1-portable.exe`). Check the file against `SHA256SUMS.txt` before running it.
