const { app, BrowserWindow, dialog, ipcMain, net: electronNet, shell, utilityProcess } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const net = require('net');
const path = require('path');
const firebaseAppletConfig = require('../firebase-applet-config.json');
const {
  activateSerialOnThisPc,
  buildLockPageHtml,
  verifyLicenseOnline,
  verifyLocalLicense,
} = require('./license-guard.cjs');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const APP_VERSION = app.getVersion() || '1.0.2';
process.env.APP_VERSION = APP_VERSION;

// Block debugging flags, NODE_OPTIONS injection, or unpacked execution in packaged builds
function enforceRuntimeIntegrity() {
  if (!app.isPackaged) return true;
  const blockedArgPattern = /^--(inspect|inspect-brk|remote-debugging-port|remote-debugging-pipe|js-flags)/i;
  if (process.argv.some((arg) => blockedArgPattern.test(String(arg || '')))) {
    return false;
  }
  if (process.env.NODE_OPTIONS || process.env.ELECTRON_RUN_AS_NODE) {
    return false;
  }
  if (path.basename(__dirname).toLowerCase() !== 'app.asar') {
    return false;
  }
  return true;
}

if (!enforceRuntimeIntegrity()) {
  app.exit(1);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.exit(0);
}

let mainWindow = null;
let serverProcess = null;
let activePort = null;
let onlineMonitorTimer = null;
let isLockedState = false;
let isErrorPageState = false;
let currentLicenseState = null;

function getStartupLogPath() {
  try {
    return path.join(app.getPath('userData'), 'desktop-startup.log');
  } catch {
    return '';
  }
}

function appendStartupLog(level, message) {
  try {
    const logPath = getStartupLogPath();
    if (!logPath) return;
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    try {
      const stat = fs.statSync(logPath);
      if (stat.size > 512 * 1024) {
        fs.writeFileSync(logPath, '', 'utf8');
      }
    } catch {
      // Log file does not exist yet
    }
    const line = `[${new Date().toISOString()}] [${String(level || 'info').toUpperCase()}] ${String(message || '')}\n`;
    fs.appendFileSync(logPath, line, 'utf8');
  } catch {
    // Best-effort diagnostics only
  }
}

process.on('uncaughtException', (err) => {
  const detail = err instanceof Error ? err.stack || err.message : String(err || 'Unknown uncaught error');
  appendStartupLog('error', `main uncaughtException: ${detail}`);
});

process.on('unhandledRejection', (reason) => {
  const detail = reason instanceof Error ? reason.stack || reason.message : String(reason || 'Unknown rejection');
  appendStartupLog('error', `main unhandledRejection: ${detail}`);
});

app.on('child-process-gone', (_event, details) => {
  appendStartupLog(
    'error',
    `child-process-gone type=${details?.type} name=${details?.name || ''} reason=${details?.reason} exitCode=${details?.exitCode}`
  );
});

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildErrorPageHtml(title, detail, retryUrl = '') {
  const logPath = getStartupLogPath();
  const retryButton = retryUrl
    ? `<a class="btn" href="${escapeHtml(retryUrl)}">Retry Local App</a>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} — Human Resource Management Software</title>
  <style>
    body { margin: 0; font-family: "Segoe UI", system-ui, sans-serif; background: #ebf0eb; color: #1a2c25; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 24px; box-sizing: border-box; }
    .card { background: #ffffff; border: 1px solid #d4dfd7; border-radius: 14px; max-width: 600px; width: 100%; padding: 28px; box-shadow: 0 10px 30px rgba(26,44,37,0.08); }
    h1 { margin: 0 0 10px; font-size: 20px; }
    p { margin: 0 0 14px; line-height: 1.5; font-size: 14px; color: #334a41; }
    pre { margin: 0 0 18px; padding: 12px; background: #f4f7f5; border: 1px solid #dce5de; border-radius: 8px; white-space: pre-wrap; word-break: break-word; font-size: 12px; color: #1a2c25; }
    .meta { font-size: 12px; color: #5b7167; margin-bottom: 18px; word-break: break-all; }
    .btn { display: inline-block; padding: 10px 18px; border-radius: 8px; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; }
    .btn:hover { background: #0d5e58; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>The desktop window could not load the HR portal screen. Details below can help diagnose the issue:</p>
    <pre>${escapeHtml(detail)}</pre>
    ${logPath ? `<div class="meta">Log file: ${escapeHtml(logPath)}</div>` : ''}
    ${retryButton}
  </div>
</body>
</html>`;
}

function showErrorPage(title, detail, retryUrl = '') {
  isErrorPageState = true;
  appendStartupLog('error', `${title}: ${detail}`);
  const win = ensureMainWindow();
  const html = buildErrorPageHtml(title, detail, retryUrl);
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function probeHttpUrl(urlStr, timeoutMs = 6000, redirectsLeft = 4) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      resolve({ ok: false, reason: 'Invalid URL.' });
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      resolve({ ok: false, reason: `Unsupported protocol: ${parsed.protocol}` });
      return;
    }
    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const req = client.get(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname || '/'}${parsed.search || ''}`,
        timeout: timeoutMs,
        headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location && redirectsLeft > 0) {
          res.resume();
          try {
            const nextUrl = new URL(location, parsed.toString()).toString();
            void probeHttpUrl(nextUrl, timeoutMs, redirectsLeft - 1).then(finish);
          } catch {
            finish({ ok: false, status, reason: `Invalid redirect target from HTTP ${status}.` });
          }
          return;
        }
        const contentLength = String(res.headers['content-length'] || '').trim();
        res.destroy();
        if (status < 200 || status >= 300) {
          finish({ ok: false, status, reason: `Server returned HTTP ${status}.` });
          return;
        }
        if (contentLength === '0') {
          finish({ ok: false, status, reason: `Server returned an empty HTTP ${status} response.` });
          return;
        }
        finish({ ok: true, status });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      finish({ ok: false, reason: 'Connection timed out.' });
    });
    req.on('error', (err) => {
      finish({ ok: false, reason: err instanceof Error ? err.message : String(err || 'Network error.') });
    });
  });
}

const DEFAULT_CLOUD_PORTAL_URL =
  'https://human-resource-management-software.onrender.com';
let currentPortalConfig = null;

function getPortalConfigPath() {
  return path.join(app.getPath('userData'), 'desktop-portal.json');
}

function validateCloudPortalOrigin(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, origin: '', error: 'Enter the hosted web portal URL (starting with https://).' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, origin: '', error: 'Portal URL must use HTTPS (https://).' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, origin: '', error: 'Remove embedded credentials from the portal URL.' };
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      /^(localhost|.*\.localhost|.*\.local|metadata\.google\.internal|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|::1$|::|fc|fd|fe[89ab])/i.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return { ok: false, origin: '', error: 'Use a public HTTPS portal URL.' };
    }
    return { ok: true, origin: parsed.origin };
  } catch {
    return { ok: false, origin: '', error: 'Enter a valid HTTPS portal URL.' };
  }
}

function loadPortalConfig() {
  if (currentPortalConfig) return currentPortalConfig;
  const fallback = { mode: 'local', cloudUrl: DEFAULT_CLOUD_PORTAL_URL };
  try {
    const file = getPortalConfigPath();
    if (!fs.existsSync(file)) {
      currentPortalConfig = fallback;
      return fallback;
    }
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const mode = raw?.mode === 'cloud' ? 'cloud' : 'local';
    const check = validateCloudPortalOrigin(raw?.cloudUrl || DEFAULT_CLOUD_PORTAL_URL);
    currentPortalConfig = {
      mode: mode === 'cloud' && check.ok ? 'cloud' : 'local',
      cloudUrl: check.ok ? check.origin : DEFAULT_CLOUD_PORTAL_URL,
    };
    return currentPortalConfig;
  } catch {
    currentPortalConfig = fallback;
    return fallback;
  }
}

function savePortalConfig(nextMode, nextCloudUrl) {
  const mode = nextMode === 'cloud' ? 'cloud' : 'local';
  const check = validateCloudPortalOrigin(nextCloudUrl || DEFAULT_CLOUD_PORTAL_URL);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  const saved = { mode, cloudUrl: check.origin };
  try {
    const configPath = getPortalConfigPath();
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(saved, null, 2), 'utf8');
    fs.renameSync(tmpPath, configPath);
    currentPortalConfig = saved;
    return { ok: true, config: saved };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save desktop portal setting.',
    };
  }
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

const PREFERRED_LOCAL_PORT = 47831;

function listenOnLocalPort(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => {
      const addr = srv.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port || 3000;
      srv.close(() => resolve(boundPort));
    });
  });
}

async function findAvailablePort() {
  try {
    return await listenOnLocalPort(PREFERRED_LOCAL_PORT);
  } catch {
    return listenOnLocalPort(0);
  }
}

function waitForServer(port, timeoutMs = 15000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
          return;
        }
        retry();
      });
      req.on('error', retry);
      req.setTimeout(1500, () => {
        req.destroy();
        retry();
      });
    };

    const retry = () => {
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error('Timed out waiting for local Human Resource Management server.'));
        return;
      }
      setTimeout(check, 200);
    };

    check();
  });
}

function stopLocalBackend() {
  if (onlineMonitorTimer) {
    clearInterval(onlineMonitorTimer);
    onlineMonitorTimer = null;
  }
  if (serverProcess) {
    try {
      serverProcess.kill();
    } catch {}
    serverProcess = null;
  }
  activePort = null;
}

async function startLocalBackend() {
  if (serverProcess && activePort) {
    return activePort;
  }
  const port = await findAvailablePort();
  const isPackaged = app.isPackaged;
  const serverEntry = isPackaged
    ? path.join(__dirname, 'server.cjs')
    : path.resolve(__dirname, '..', 'server.js');
  const distPath = isPackaged
    ? path.join(__dirname, 'app-dist')
    : path.resolve(__dirname, '..', 'dist');
  const dataDir = path.join(app.getPath('userData'), 'data');

  appendStartupLog('info', `Starting local backend (packaged=${isPackaged}, port=${port}, entry=${serverEntry}, dist=${distPath})`);

  const desktopSessionToken = crypto.randomBytes(32).toString('hex');

  serverProcess = utilityProcess.fork(serverEntry, [], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      BIND_HOST: '127.0.0.1',
      DIST_DIR: distPath,
      APP_DATA_DIR: dataDir,
      PRG_REQUIRE_DESKTOP_GATE: isPackaged ? '1' : '0',
      PRG_DESKTOP_SESSION_TOKEN: desktopSessionToken,
    },
    stdio: 'pipe',
    serviceName: 'HumanResourceManagementLocalServer',
  });

  if (serverProcess.stdout) {
    serverProcess.stdout.on('data', (chunk) => {
      const text = String(chunk || '').trim();
      if (text) appendStartupLog('server:out', text);
    });
  }
  if (serverProcess.stderr) {
    serverProcess.stderr.on('data', (chunk) => {
      const text = String(chunk || '').trim();
      if (text) appendStartupLog('server:err', text);
    });
  }

  serverProcess.on('exit', (code) => {
    appendStartupLog(code === 0 ? 'info' : 'error', `Local backend exited with code ${code}`);
    serverProcess = null;
  });

  await waitForServer(port);
  appendStartupLog('info', `Local backend ready on http://127.0.0.1:${port}`);
  activePort = port;
  return port;
}

function ensureMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#ebf0eb',
    title: 'Human Resource Management Software',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });

  mainWindow.webContents.on('did-finish-load', () => {
    try {
      const loadedUrl = mainWindow.webContents.getURL();
      const loadedTitle = mainWindow.webContents.getTitle();
      if (!loadedUrl.startsWith('data:text/html;')) {
        isErrorPageState = false;
      }
      appendStartupLog('info', `did-finish-load url=${loadedUrl} title="${loadedTitle}"`);
    } catch {
      // Ignore if window destroyed
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    appendStartupLog('error', `did-fail-load code=${errorCode} desc="${errorDescription}" url=${validatedURL}`);
    if (isErrorPageState || isLockedState) return;
    const localUrl = activePort ? `http://127.0.0.1:${activePort}` : '';
    const isAlreadyLocal = localUrl && String(validatedURL || '').startsWith(localUrl);
    if (localUrl && !isAlreadyLocal) {
      const fallbackUrl = `${localUrl}/?cloudFallback=1`;
      appendStartupLog('info', `Falling back from failed cloud URL to ${fallbackUrl}`);
      void mainWindow.loadURL(fallbackUrl);
      return;
    }
    showErrorPage(
      'Unable to Load HR Portal',
      `Load failed (${errorCode}: ${errorDescription})\nURL: ${validatedURL || '(empty)'}`,
      localUrl
    );
  });

  mainWindow.webContents.on('unresponsive', () => {
    appendStartupLog('warn', 'Renderer window became unresponsive (heavy PDF/OCR task or low RAM).');
  });

  mainWindow.webContents.on('responsive', () => {
    appendStartupLog('info', 'Renderer window recovered responsiveness.');
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    appendStartupLog('error', `render-process-gone reason=${details?.reason} exitCode=${details?.exitCode}`);
    if (isErrorPageState) return;
    const localUrl = activePort ? `http://127.0.0.1:${activePort}` : '';
    showErrorPage(
      'Window Renderer Stopped',
      `The display process stopped unexpectedly.\nReason: ${details?.reason || 'unknown'}\nExit code: ${details?.exitCode ?? 'unknown'}`,
      localUrl
    );
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    const key = String(input.key || '').toUpperCase();
    const ctrlOrMeta = Boolean(input.control || input.meta);
    if (
      input.type === 'keyDown' &&
      ctrlOrMeta &&
      input.shift &&
      !input.alt &&
      (key === 'K' || input.code === 'KeyK') &&
      !isLockedState
    ) {
      event.preventDefault();
      mainWindow.webContents.send('app:toggle-mother-console');
      return;
    }
    if (app.isPackaged) {
      if (
        key === 'F12' ||
        (ctrlOrMeta && input.shift && (key === 'I' || key === 'J' || key === 'C')) ||
        (ctrlOrMeta && key === 'U')
      ) {
        event.preventDefault();
      }
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const isAuthPopup = (() => {
      if (!url || url === 'about:blank') return true;
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:') return false;
        const host = parsed.hostname.toLowerCase();
        if (host === 'accounts.google.com' || host === 'apis.google.com' || host === 'oauth2.googleapis.com') {
          return true;
        }
        if (
          (host.endsWith('.firebaseapp.com') || host.endsWith('.web.app')) &&
          parsed.pathname.startsWith('/__/auth/')
        ) {
          return true;
        }
        return false;
      } catch {
        return false;
      }
    })();

    if (isAuthPopup) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          parent: mainWindow,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            devTools: !app.isPackaged,
          },
        },
      };
    }

    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(url);
      }
    } catch {
      // Ignore malformed URLs
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!targetUrl) {
      event.preventDefault();
      return;
    }
    if ((isLockedState || isErrorPageState) && targetUrl.startsWith('data:text/html;')) {
      return;
    }
    try {
      const parsed = new URL(targetUrl);
      const isLocalBackend =
        activePort &&
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        String(parsed.port) === String(activePort);
      const portalCfg = loadPortalConfig();
      const cloudCheck = validateCloudPortalOrigin(portalCfg.cloudUrl);
      const isConfiguredCloud =
        cloudCheck.ok && parsed.origin === cloudCheck.origin;
      if (isLocalBackend || isConfiguredCloud) return;
      event.preventDefault();
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(targetUrl);
      }
    } catch {
      event.preventDefault();
    }
  });

  return mainWindow;
}

function showLockWindow(reason, fingerprint) {
  isLockedState = true;
  isErrorPageState = false;
  stopLocalBackend();
  const win = ensureMainWindow();
  const html = buildLockPageHtml(reason, fingerprint);
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

async function loadLocalWorkspace(win, port) {
  const localUrl = `http://127.0.0.1:${port}`;
  const probe = await probeHttpUrl(`${localUrl}/`, 6000);
  if (!probe.ok) {
    showErrorPage(
      'Local App Page Unavailable',
      `The built-in server started on ${localUrl}, but the entry page failed to load: ${probe.reason}`,
      localUrl
    );
    return;
  }
  await win.loadURL(localUrl);
}

async function bootLicensedWorkspace(licenseCheck) {
  isLockedState = false;
  isErrorPageState = false;
  currentLicenseState = licenseCheck;
  const port = await startLocalBackend();
  const win = ensureMainWindow();
  const localUrl = `http://127.0.0.1:${port}`;
  const portalCfg = loadPortalConfig();
  const cloudCheck = validateCloudPortalOrigin(portalCfg.cloudUrl);
  if (portalCfg.mode === 'cloud' && cloudCheck.ok) {
    const cloudProbe = await probeHttpUrl(cloudCheck.origin, 6000);
    if (cloudProbe.ok) {
      try {
        appendStartupLog('info', `Loading cloud portal ${cloudCheck.origin}`);
        await win.loadURL(cloudCheck.origin);
      } catch (err) {
        appendStartupLog('error', `Cloud portal load threw error: ${err instanceof Error ? err.message : String(err)}`);
        await win.loadURL(`${localUrl}/?cloudFallback=1`);
      }
    } else {
      appendStartupLog('warn', `Cloud portal ${cloudCheck.origin} unavailable (${cloudProbe.reason}); falling back to ${localUrl}/?cloudFallback=1`);
      await win.loadURL(`${localUrl}/?cloudFallback=1`);
    }
  } else {
    appendStartupLog('info', `Loading local workspace ${localUrl}`);
    await loadLocalWorkspace(win, port);
  }

  const runOnlineCheck = async () => {
    if (isLockedState || !currentLicenseState?.receipt) return;
    const onlineResult = await verifyLicenseOnline(
      app,
      currentLicenseState.receipt,
      currentLicenseState.fingerprint
    );
    if (
      onlineResult.status === 'revoked' ||
      onlineResult.status === 'offline_expired' ||
      onlineResult.status === 'clock_tampered'
    ) {
      currentLicenseState = null;
      showLockWindow(onlineResult.reason, licenseCheck.fingerprint);
      return;
    }
    if (onlineResult.status === 'valid' && onlineResult.receipt) {
      currentLicenseState = { ...currentLicenseState, receipt: onlineResult.receipt };
    }
  };

  void runOnlineCheck();
  if (onlineMonitorTimer) clearInterval(onlineMonitorTimer);
  onlineMonitorTimer = setInterval(() => {
    void runOnlineCheck();
  }, 5 * 60 * 1000);

  scheduleSilentBuildUpdateCheck();
}

let updateAvailableVersion = null;
let updateDownloadedVersion = null;
let updateDownloading = false;
let updateBootTimer = null;
let updatePeriodicTimer = null;

function hasAutoUpdaterConfig() {
  const updateConfigPath = path.join(process.resourcesPath || '', 'app-update.yml');
  return Boolean(autoUpdater && app.isPackaged && fs.existsSync(updateConfigPath));
}

function scheduleSilentBuildUpdateCheck() {
  if (!hasAutoUpdaterConfig()) return;
  const triggerQuietCheck = () => {
    if (isLockedState || updateDownloadedVersion || !hasAutoUpdaterConfig()) return;
    if (!electronNet.isOnline()) return;
    autoUpdater.checkForUpdates().catch(() => {});
  };
  if (updateBootTimer) clearTimeout(updateBootTimer);
  updateBootTimer = setTimeout(triggerQuietCheck, 4000);
  if (updatePeriodicTimer) clearInterval(updatePeriodicTimer);
  updatePeriodicTimer = setInterval(triggerQuietCheck, 4 * 60 * 60 * 1000);
}

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:update-status', payload);
  }
}

if (autoUpdater) {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({
      status: 'checking',
      message: `Checking for new patches (current: v${APP_VERSION})...`,
    });
  });

  autoUpdater.on('update-available', (info) => {
    const nextVersion = info?.version || 'latest';
    updateAvailableVersion = nextVersion;
    updateDownloading = true;
    sendUpdateStatus({
      status: 'downloading',
      version: nextVersion,
      percent: 0,
      message: `Update v${nextVersion} found — downloading patch silently in the background...`,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    updateDownloading = true;
    const pct = Math.max(0, Math.min(100, Math.round(progress?.percent || 0)));
    sendUpdateStatus({
      status: 'downloading',
      version: updateAvailableVersion || undefined,
      percent: pct,
      message: `Downloading patch${updateAvailableVersion ? ` v${updateAvailableVersion}` : ''} in background (${pct}%)...`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const nextVersion = info?.version || 'latest';
    updateAvailableVersion = null;
    updateDownloading = false;
    updateDownloadedVersion = nextVersion;
    sendUpdateStatus({
      status: 'downloaded',
      version: nextVersion,
      downloaded: true,
      message: `Patch v${nextVersion} is ready. Restart now to apply it, or it will install automatically when you close the app.`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    updateAvailableVersion = null;
    updateDownloading = false;
    sendUpdateStatus({
      status: 'not-available',
      version: APP_VERSION,
      message: `You are on the latest desktop version (v${APP_VERSION}).`,
    });
  });

  autoUpdater.on('error', (err) => {
    updateAvailableVersion = null;
    updateDownloading = false;
    const raw = err instanceof Error ? err.message : String(err || 'Update check failed.');
    const friendly = /404|releases feed|Cannot find latest\.yml/i.test(raw)
      ? 'No public update release found on GitHub yet. Make sure the GitHub repository is Public and a newer release has finished building.'
      : raw;
    sendUpdateStatus({
      status: 'error',
      message: friendly,
    });
  });
}

function isRuntimeLicensed() {
  return !isLockedState && Boolean(currentLicenseState?.valid);
}

ipcMain.handle('license:status', () => {
  if (!app.isPackaged && process.platform !== 'win32') {
    return { licensed: true, devBypass: true };
  }
  const check = verifyLocalLicense(app);
  return {
    licensed: check.valid && isRuntimeLicensed(),
    serial: check.receipt?.serial || '',
    schoolName: check.receipt?.schoolName || '',
    schoolId: check.receipt?.schoolId || '',
    fingerprintPrefix: String(check.fingerprint || '').slice(0, 12).toUpperCase(),
  };
});

ipcMain.handle('license:activate', async (_event, payload) => {
  const result = await activateSerialOnThisPc(app, payload);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  const check = verifyLocalLicense(app);
  if (!check.valid) {
    return { ok: false, error: check.reason || 'License verification failed after activation.' };
  }
  await bootLicensedWorkspace(check);
  return { ok: true };
});

ipcMain.handle('portal:get-config', () => {
  const cfg = loadPortalConfig();
  let currentOrigin = '';
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      currentOrigin = new URL(mainWindow.webContents.getURL()).origin;
    }
  } catch {
    currentOrigin = '';
  }
  const cloudCheck = validateCloudPortalOrigin(cfg.cloudUrl);
  return {
    mode: cfg.mode,
    cloudUrl: cfg.cloudUrl,
    currentOrigin,
    isViewingCloud: Boolean(cloudCheck.ok && currentOrigin === cloudCheck.origin),
  };
});

ipcMain.handle('portal:save-config', async (_event, payload) => {
  if (!isRuntimeLicensed()) {
    return { ok: false, error: 'Activate this PC first before changing portal settings.' };
  }
  const mode = payload?.mode === 'cloud' ? 'cloud' : 'local';
  const cloudUrl = typeof payload?.cloudUrl === 'string' ? payload.cloudUrl : DEFAULT_CLOUD_PORTAL_URL;
  const saved = savePortalConfig(mode, cloudUrl);
  if (!saved.ok) return saved;
  return { ok: true, config: saved.config };
});

ipcMain.handle('portal:open-mode', async (_event, payload) => {
  if (!isRuntimeLicensed()) {
    return { ok: false, error: 'Activate this PC first before switching modes.' };
  }
  const mode = payload?.mode === 'cloud' ? 'cloud' : 'local';
  const currentCfg = loadPortalConfig();
  const targetCloudUrl =
    typeof payload?.cloudUrl === 'string' && payload.cloudUrl.trim()
      ? payload.cloudUrl
      : currentCfg.cloudUrl;
  const check = validateCloudPortalOrigin(targetCloudUrl);
  if (mode === 'cloud' && !check.ok) {
    return { ok: false, error: check.error };
  }

  try {
    const win = ensureMainWindow();
    if (mode === 'cloud') {
      const probe = await probeHttpUrl(check.origin, 6000);
      if (!probe.ok) {
        return {
          ok: false,
          error: `Cloud portal URL is not reachable (${probe.reason}). Staying in Local Offline mode.`,
        };
      }
      const saved = savePortalConfig(mode, check.origin);
      if (!saved.ok) return saved;
      await win.loadURL(saved.config.cloudUrl);
      return { ok: true, config: saved.config };
    }
    const saved = savePortalConfig(mode, targetCloudUrl);
    if (!saved.ok) return saved;
    const port = await startLocalBackend();
    await loadLocalWorkspace(win, port);
    return { ok: true, config: saved.config };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to open the selected portal mode. Check your internet connection and try again.',
    };
  }
});

ipcMain.handle('app:check-for-updates', async () => {
  if (!isRuntimeLicensed()) {
    return {
      available: false,
      error: true,
      version: APP_VERSION,
      message: 'Activate this PC first before checking for updates.',
    };
  }
  if (updateDownloadedVersion) {
    return {
      available: true,
      downloaded: true,
      version: updateDownloadedVersion,
      message: `Update v${updateDownloadedVersion} is already downloaded and ready to install.`,
    };
  }
  const updateConfigPath = path.join(process.resourcesPath || '', 'app-update.yml');
  if (!autoUpdater || !app.isPackaged || !fs.existsSync(updateConfigPath)) {
    return {
      available: false,
      error: true,
      version: APP_VERSION,
      message: `Running standalone desktop v${APP_VERSION}. Automatic in-app patching is enabled in installed builds (Human Resource Management Software Setup v1.0.2+).`,
    };
  }
  if (updateDownloading) {
    return {
      available: true,
      downloaded: false,
      version: updateAvailableVersion || 'latest',
      message: `Patch${updateAvailableVersion ? ` v${updateAvailableVersion}` : ''} is already downloading silently in the background...`,
    };
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    const nextVersion = result?.updateInfo?.version;
    if (nextVersion && nextVersion !== APP_VERSION) {
      updateAvailableVersion = nextVersion;
      return {
        available: true,
        downloaded: Boolean(updateDownloadedVersion),
        version: nextVersion,
        message: updateDownloadedVersion
          ? `Patch v${nextVersion} is ready. Restart now to apply it, or it will install automatically when you close the app.`
          : `Update v${nextVersion} found — downloading patch silently in the background...`,
      };
    }
    updateAvailableVersion = null;
    return {
      available: false,
      version: APP_VERSION,
      message: `You are on the latest desktop version (v${APP_VERSION}).`,
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Unable to check for updates right now.';
    const friendly = /404|releases feed|Cannot find latest\.yml/i.test(raw)
      ? 'No public update release found on GitHub yet. Make sure the GitHub repository is Public and a newer release has finished building.'
      : raw;
    return {
      available: false,
      error: true,
      version: APP_VERSION,
      message: friendly,
    };
  }
});

ipcMain.handle('app:download-update', async () => {
  if (!isRuntimeLicensed()) {
    return { ok: false, error: 'Activate this PC first before downloading updates.' };
  }
  if (!hasAutoUpdaterConfig()) {
    return { ok: false, error: 'Automatic updates are not configured in this build.' };
  }
  if (updateDownloadedVersion) {
    return { ok: true, alreadyDownloaded: true, version: updateDownloadedVersion };
  }
  try {
    sendUpdateStatus({
      status: 'downloading',
      version: updateAvailableVersion || undefined,
      percent: 0,
      message: `Starting download for update${updateAvailableVersion ? ` v${updateAvailableVersion}` : ''}...`,
    });
    await autoUpdater.downloadUpdate();
    return { ok: true, version: updateAvailableVersion || undefined };
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Unable to download the update right now.';
    sendUpdateStatus({
      status: 'error',
      message: raw,
    });
    return { ok: false, error: raw };
  }
});

ipcMain.handle('app:quit-and-install', () => {
  if (autoUpdater && isRuntimeLicensed()) {
    appendStartupLog('info', `Applying downloaded update v${updateDownloadedVersion || 'latest'} via quitAndInstall.`);
    // Silent in-place build update (true) + auto-relaunch after patching (true) — no reinstall wizard or SN prompt
    autoUpdater.quitAndInstall(true, true);
  }
});

function httpsJsonRequest(method, urlStr, bodyObj = null, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const bodyBuf = bodyObj ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : null;
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: 443,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        timeout: timeoutMs,
        headers: bodyBuf
          ? {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Length': bodyBuf.length,
            }
          : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('NETWORK_TIMEOUT')));
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

async function runDesktopGoogleOAuth(options = {}) {
  const apiKey = String(firebaseAppletConfig?.apiKey || '').trim();
  const authDomain = String(firebaseAppletConfig?.authDomain || '').trim();
  if (!apiKey || !authDomain) {
    return { ok: false, error: 'Firebase authentication configuration is missing.' };
  }

  const scopes = Array.isArray(options.scopes)
    ? options.scopes.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const loginHint = typeof options.loginHint === 'string' ? options.loginHint.trim() : '';

  const continueUri = `https://${authDomain}/__/auth/handler`;
  let createRes;
  try {
    createRes = await httpsJsonRequest(
      'POST',
      `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(apiKey)}`,
      {
        continueUri,
        providerId: 'google.com',
        authFlowType: 'CODE_FLOW',
        ...(scopes.length > 0 ? { oauthScope: scopes.join(' ') } : {}),
        customParameter: {
          prompt: 'select_account',
          ...(loginHint ? { login_hint: loginHint } : {}),
        },
      }
    );
  } catch {
    return { ok: false, error: 'Unable to reach Google Sign-In servers. Check your internet connection and try again.' };
  }

  const authUri = createRes?.json?.authUri;
  const sessionId = createRes?.json?.sessionId;
  if (createRes?.status !== 200 || !authUri || !sessionId) {
    const serverMsg = createRes?.json?.error?.message || 'Unable to start Google Sign-In.';
    return { ok: false, error: serverMsg };
  }
  try {
    const parsedAuth = new URL(authUri);
    const host = parsedAuth.hostname.toLowerCase();
    const allowedHost =
      host === 'accounts.google.com' ||
      host === 'oauth2.googleapis.com' ||
      host === authDomain.toLowerCase();
    if (parsedAuth.protocol !== 'https:' || !allowedHost) {
      return { ok: false, error: 'Received an unexpected sign-in redirect address.' };
    }
  } catch {
    return { ok: false, error: 'Received an invalid sign-in redirect address.' };
  }

  const callbackUrl = await new Promise((resolve) => {
    const parentWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const authWin = new BrowserWindow({
      width: 520,
      height: 680,
      parent: parentWin,
      modal: Boolean(parentWin),
      title: 'Sign in with Google — Human Resource Management Software',
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: !app.isPackaged,
      },
    });

    const baseUa = authWin.webContents.getUserAgent() || '';
    const cleanUa = baseUa
      .replace(/\s*Electron\/\S+/gi, '')
      .replace(/\s*Human Resource Management Software\/\S+/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (cleanUa) {
      authWin.webContents.setUserAgent(cleanUa);
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (!authWin.isDestroyed()) {
        authWin.close();
      }
      resolve(result);
    };

    const isHandlerUrl = (rawUrl) => {
      try {
        const parsed = new URL(rawUrl);
        return parsed.origin === `https://${authDomain}` && parsed.pathname === '/__/auth/handler';
      } catch {
        return false;
      }
    };

    const inspectNavigation = (event, targetUrl) => {
      if (!isHandlerUrl(targetUrl)) return;
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      finish({ url: targetUrl });
    };

    authWin.webContents.on('will-redirect', inspectNavigation);
    authWin.webContents.on('will-navigate', inspectNavigation);
    authWin.webContents.on('did-navigate', (_event, targetUrl) => {
      inspectNavigation(null, targetUrl);
    });

    authWin.webContents.setWindowOpenHandler(({ url }) => {
      if (url && url.startsWith('https://')) {
        try {
          const host = new URL(url).hostname.toLowerCase();
          if (host === 'accounts.google.com') {
            return { action: 'allow' };
          }
        } catch {}
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    authWin.on('closed', () => {
      finish({ cancelled: true });
    });

    void authWin.loadURL(authUri);
  });

  if (callbackUrl.cancelled || !callbackUrl.url) {
    return {
      ok: false,
      cancelled: true,
      error: 'Google sign-in was cancelled before finishing.',
    };
  }

  try {
    const parsedCallback = new URL(callbackUrl.url);
    const oauthErr = parsedCallback.searchParams.get('error');
    if (oauthErr) {
      return {
        ok: false,
        cancelled: oauthErr === 'access_denied',
        error:
          oauthErr === 'access_denied'
            ? 'Google sign-in was cancelled before finishing.'
            : `Google sign-in failed (${oauthErr}).`,
      };
    }
  } catch {}

  let idpRes;
  try {
    idpRes = await httpsJsonRequest(
      'POST',
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(apiKey)}`,
      {
        requestUri: callbackUrl.url,
        sessionId,
        returnSecureToken: true,
        returnIdpCredential: true,
      }
    );
  } catch {
    return { ok: false, error: 'Unable to complete Google sign-in verification. Please try again.' };
  }

  if (idpRes?.status !== 200 || !idpRes?.json) {
    const msg = idpRes?.json?.error?.message || 'Google sign-in verification failed.';
    return { ok: false, error: msg };
  }

  const idToken = String(idpRes.json.oauthIdToken || '');
  const accessToken = String(idpRes.json.oauthAccessToken || '');
  const email = String(idpRes.json.email || '');
  if (!idToken && !accessToken) {
    return { ok: false, error: 'Google did not return valid sign-in credentials. Please try again.' };
  }

  return { ok: true, idToken, accessToken, email };
}

ipcMain.handle('auth:google-sign-in', async (_event, options) => {
  if (!isRuntimeLicensed()) {
    return { ok: false, error: 'Activate this PC first before signing in.' };
  }
  try {
    return await runDesktopGoogleOAuth(options || {});
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Google sign-in failed.',
    };
  }
});

app.whenReady().then(async () => {
  try {
    appendStartupLog('info', `App ready (version=${APP_VERSION}, packaged=${app.isPackaged}, platform=${process.platform})`);
    if (!app.isPackaged && process.platform !== 'win32') {
      const port = await startLocalBackend();
      const win = ensureMainWindow();
      await loadLocalWorkspace(win, port);
      return;
    }

    const localCheck = verifyLocalLicense(app);
    if (!localCheck.valid) {
      showLockWindow(localCheck.reason, localCheck.fingerprint);
      return;
    }

    const onlineCheck = await verifyLicenseOnline(
      app,
      localCheck.receipt,
      localCheck.fingerprint
    );
    if (
      onlineCheck.status === 'revoked' ||
      onlineCheck.status === 'offline_expired' ||
      onlineCheck.status === 'clock_tampered'
    ) {
      showLockWindow(onlineCheck.reason, localCheck.fingerprint);
      return;
    }

    const activeCheck =
      onlineCheck.status === 'valid' && onlineCheck.receipt
        ? { ...localCheck, receipt: onlineCheck.receipt }
        : localCheck;
    await bootLicensedWorkspace(activeCheck);
  } catch (err) {
    const message = err instanceof Error ? err.stack || err.message : String(err || 'Unknown startup error.');
    console.error('Desktop startup error:', err);
    appendStartupLog('error', `Desktop startup error: ${message}`);
    try {
      showErrorPage('Startup Error', message);
    } catch {
      try {
        dialog.showErrorBox('Human Resource Management Software — Startup Error', message);
      } catch {
        // Ignore dialog errors during fatal shutdown
      }
      app.quit();
    }
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      app.relaunch();
    }
  });
});

app.on('before-quit', () => {
  if (updateBootTimer) clearTimeout(updateBootTimer);
  if (updatePeriodicTimer) clearInterval(updatePeriodicTimer);
  stopLocalBackend();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
