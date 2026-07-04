import { spawn } from 'node:child_process';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';

const PORT = 8891;

/**
 * Auto-open the app in a chromeless "app mode" window (no URL bar,
 * no bookmarks — a kiosk-style visualizer window). Tries Chrome-family
 * browsers per platform, falling back to the default browser.
 */
function openAppWindow(): Plugin {
  const tryLaunch = (cmds: [string, string[]][]) => {
    const [head, ...rest] = cmds;
    if (!head) return;
    const child = spawn(head[0], head[1], { stdio: 'ignore', detached: true });
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      tryLaunch(rest);
    };
    child.on('error', fail);
    child.on('exit', (code) => code !== 0 && fail());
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
        const app = `--app=${url}`;
        const cmds: [string, string[]][] =
          process.platform === 'darwin'
            ? [
                ['open', ['-na', 'Google Chrome', '--args', app]],
                ['open', ['-na', 'Chromium', '--args', app]],
                ['open', ['-na', 'Microsoft Edge', '--args', app]],
                ['open', [url]],
              ]
            : process.platform === 'win32'
              ? [
                  ['cmd', ['/c', 'start', '', 'chrome', app]],
                  ['cmd', ['/c', 'start', '', 'msedge', app]],
                  ['cmd', ['/c', 'start', '', url]],
                ]
              : [
                  ['google-chrome', [app]],
                  ['google-chrome-stable', [app]],
                  ['chromium', [app]],
                  ['chromium-browser', [app]],
                  ['xdg-open', [url]],
                ];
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
