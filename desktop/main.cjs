const { app, BrowserWindow, ipcMain, net: electronNet, shell, utilityProcess } = require('electron');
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

// Temporarily disable single-PC license / credential prompt until re-enabled
const TEMP_DISABLE_LICENSE_CHECK = true;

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
  app.quit();
}

let mainWindow = null;
let serverProcess = null;
let activePort = null;
let onlineMonitorTimer = null;
let isLockedState = false;
let currentLicenseState = null;

const DEFAULT_CLOUD_PORTAL_URL =
  'https://ais-pre-kx3geksup6ef7uys4tca52-477035146229.asia-northeast1.run.app';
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
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getPortalConfigPath(), JSON.stringify(saved, null, 2), 'utf8');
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

function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3000;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(port, timeoutMs = 15000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(`http://localhost:${port}/api/health`, (res) => {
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

  serverProcess = utilityProcess.fork(serverEntry, [], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      BIND_HOST: '127.0.0.1',
      DIST_DIR: distPath,
      APP_DATA_DIR: dataDir,
      PRG_REQUIRE_DESKTOP_GATE: isPackaged ? '1' : '0',
    },
    stdio: 'ignore',
    serviceName: 'HumanResourceManagementLocalServer',
  });

  serverProcess.on('exit', () => {
    serverProcess = null;
  });

  await waitForServer(port);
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
    if (isLockedState && targetUrl.startsWith('data:text/html;')) {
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
  stopLocalBackend();
  const win = ensureMainWindow();
  const html = buildLockPageHtml(reason, fingerprint);
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

async function bootLicensedWorkspace(licenseCheck) {
  isLockedState = false;
  currentLicenseState = licenseCheck;
  const port = await startLocalBackend();
  const win = ensureMainWindow();
  const portalCfg = loadPortalConfig();
  const cloudCheck = validateCloudPortalOrigin(portalCfg.cloudUrl);
  if (portalCfg.mode === 'cloud' && cloudCheck.ok) {
    try {
      await win.loadURL(cloudCheck.origin);
    } catch {
      await win.loadURL(`http://localhost:${port}`);
    }
  } else {
    await win.loadURL(`http://localhost:${port}`);
  }

  const runOnlineCheck = async () => {
    if (isLockedState || !currentLicenseState?.receipt) return;
    const onlineResult = await verifyLicenseOnline(
      app,
      currentLicenseState.receipt,
      currentLicenseState.fingerprint
    );
    if (onlineResult.status === 'revoked') {
      currentLicenseState = null;
      showLockWindow(onlineResult.reason, licenseCheck.fingerprint);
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

ipcMain.handle('license:status', () => {
  if (TEMP_DISABLE_LICENSE_CHECK || (!app.isPackaged && process.platform !== 'win32')) {
    return { licensed: true, devBypass: true };
  }
  const check = verifyLocalLicense(app);
  return {
    licensed: check.valid && !isLockedState,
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
  if (isLockedState) {
    return { ok: false, error: 'Activate this PC first before changing portal settings.' };
  }
  const mode = payload?.mode === 'cloud' ? 'cloud' : 'local';
  const cloudUrl = typeof payload?.cloudUrl === 'string' ? payload.cloudUrl : DEFAULT_CLOUD_PORTAL_URL;
  const saved = savePortalConfig(mode, cloudUrl);
  if (!saved.ok) return saved;
  return { ok: true, config: saved.config };
});

ipcMain.handle('portal:open-mode', async (_event, payload) => {
  if (isLockedState) {
    return { ok: false, error: 'Activate this PC first before switching modes.' };
  }
  const mode = payload?.mode === 'cloud' ? 'cloud' : 'local';
  const currentCfg = loadPortalConfig();
  const targetCloudUrl =
    typeof payload?.cloudUrl === 'string' && payload.cloudUrl.trim()
      ? payload.cloudUrl
      : currentCfg.cloudUrl;
  const saved = savePortalConfig(mode, targetCloudUrl);
  if (!saved.ok) return saved;

  try {
    const win = ensureMainWindow();
    if (mode === 'cloud') {
      await win.loadURL(saved.config.cloudUrl);
    } else {
      const port = await startLocalBackend();
      await win.loadURL(`http://localhost:${port}`);
    }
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
  if (isLockedState) {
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
  if (isLockedState) {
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
  if (autoUpdater && !isLockedState) {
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
  if (isLockedState) {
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
    if (!app.isPackaged && process.platform !== 'win32') {
      const port = await startLocalBackend();
      const win = ensureMainWindow();
      await win.loadURL(`http://localhost:${port}`);
      return;
    }

    if (TEMP_DISABLE_LICENSE_CHECK) {
      await bootLicensedWorkspace({ valid: true, receipt: null, fingerprint: '' });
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
    if (onlineCheck.status === 'revoked') {
      showLockWindow(onlineCheck.reason, localCheck.fingerprint);
      return;
    }

    await bootLicensedWorkspace(localCheck);
  } catch (err) {
    console.error('Desktop startup error:', err);
    app.quit();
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
