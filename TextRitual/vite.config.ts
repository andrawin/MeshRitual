import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';

const PORT = 8891;

/**
 * Auto-open the app in a chromeless "app mode" window (no URL bar, no
 * bookmarks, no tabs — a kiosk-style visualizer window).
 *
 * Uses a dedicated --user-data-dir so Chrome starts a separate instance
 * even when the regular browser is already running — without it the flags
 * are handed to the existing instance's profile and can degrade to a
 * plain tab (notably via macOS `open`, which drops --args entirely when
 * the app is already open).
 */
function openAppWindow(): Plugin {
  const tryLaunch = (cmds: [string, string[]][]) => {
    const [head, ...rest] = cmds;
    if (!head) return;
    const started = Date.now();
    const child = spawn(head[0], head[1], { stdio: 'ignore', detached: true });
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      tryLaunch(rest);
    };
    child.on('error', fail);
    // Only fall through on an immediate non-zero exit (launcher not found /
    // refused) — a later exit is just the user closing the window.
    child.on('exit', (code) => {
      if (code !== null && code !== 0 && Date.now() - started < 10000) fail();
    });
    child.unref();
  };

  return {
    name: 'open-app-window',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.httpServer?.once('listening', () => {
        const addr = server.httpServer!.address();
        const port = typeof addr === 'object' && addr ? addr.port : PORT;
        const url = `http://localhost:${port}/`;
        const profile = path.join(os.tmpdir(), 'text-ritual-app-window');
        const flags = [
          `--app=${url}`,
          `--user-data-dir=${profile}`,
          '--no-first-run',
          '--no-default-browser-check',
        ];

        let cmds: [string, string[]][];
        if (process.platform === 'darwin') {
          cmds = [
            ['open', ['-na', 'Google Chrome', '--args', ...flags]],
            ['open', ['-na', 'Chromium', '--args', ...flags]],
            ['open', ['-na', 'Microsoft Edge', '--args', ...flags]],
            ['open', [url]],
          ];
        } else if (process.platform === 'win32') {
          const bins = [
            path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
            path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
            path.join(process.env['LOCALAPPDATA'] || '', 'Google\\Chrome\\Application\\chrome.exe'),
            path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
            path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
          ].filter((p) => p && existsSync(p));
          cmds = [
            ...bins.map((b): [string, string[]] => [b, flags]),
            ['cmd', ['/c', 'start', '', 'chrome', ...flags]],
            ['cmd', ['/c', 'start', '', 'msedge', ...flags]],
            ['cmd', ['/c', 'start', '', url]],
          ];
        } else {
          cmds = [
            ['google-chrome', flags],
            ['google-chrome-stable', flags],
            ['chromium', flags],
            ['chromium-browser', flags],
            ['xdg-open', [url]],
          ];
        }
        tryLaunch(cmds);
      });
    },
  };
}

export default defineConfig({
  plugins: [openAppWindow()],
  server: {
    port: PORT,
  },
  build: {
    target: 'esnext',
  },
});
