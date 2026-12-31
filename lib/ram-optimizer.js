const { exec, execFile } = require('child_process');
const util = require('util');
const path = require('path');
const os = require('os');
const fs = require('fs');
const execPromise = util.promisify(exec);
const execAsync = (command, options = {}) => execPromise(command, { windowsHide: true, timeout: 10000, ...options });
const execFileAsync = util.promisify(execFile);
const AppScanner = require('./app-scanner');

// Built-in core Windows system processes that must NEVER be killed
const currentExecutableName = path.basename(process.execPath).toLowerCase();
const CORE_WINDOWS_SYSTEM_PROCESSES = new Set([
  'system', 'idle', 'csrss.exe', 'smss.exe', 'wininit.exe', 'services.exe',
  'lsass.exe', 'winlogon.exe', 'svchost.exe', 'fontdrvhost.exe', 'wuauclt.exe', 'spoolsv.exe',
  'dwm.exe', 'conhost.exe', 'sihost.exe', 'taskhostw.exe', 'explorer.exe',
  'ctfmon.exe', 'shellexperiencehost.exe', 'startmenuexperiencehost.exe',
  'searchapp.exe', 'searchindexer.exe', 'audiodg.exe', 'securityhealthservice.exe',
  'smartscreen.exe', 'voldena.exe', 'electron.exe', 'node.exe',
  'voldena oyun hizlandiricisi.exe', 'voldena oyun hizlandiricisi',
  currentExecutableName
]);

// Game launchers and store clients that must NEVER be killed automatically
const LAUNCHER_PROCESSES = new Set([
  'steam.exe', 'steamservice.exe', 'steamwebhelper.exe',
  'riotclientservices.exe', 'riotclientux.exe', 'riotclientuxrender.exe', 'vgc.exe', 'vgtray.exe',
  'epicgameslauncher.exe', 'epicwebhelper.exe',
  'eadesktop.exe', 'origin.exe', 'eaconnect_chime.exe', 'eabackgroundservice.exe', 'link2ea.exe',
  'battle.net.exe', 'agent.exe', 'battle.net launcher.exe',
  'upc.exe', 'ubisoftconnect.exe', 'uplay.exe',
  'rockstargameslauncher.exe', 'launcher.exe', 'launcherupdater.exe', 'rockstarservice.exe', 'socialclubhelper.exe',
  'gog galaxy.exe', 'galaxyclient.exe', 'galaxyservice.exe',
  'bethesdanetlauncher.exe', 'hoyoplay.exe'
]);

// A browser may retain background workers after all its windows have closed.
const BROWSER_APPS = new Set([
  'chrome.exe', 'msedge.exe', 'opera.exe', 'firefox.exe', 'brave.exe',
  'vivaldi.exe', 'arc.exe', 'zen.exe', 'floorp.exe', 'waterfox.exe',
  'librewolf.exe', 'comet.exe', 'yandex.exe'
]);

// Only explicitly selected tray/background desktop apps may use PID termination after normal exit.
const TRAY_EXIT_APPS = new Set([
  'onedrive.exe', 'anydesk.exe', 'overwolf.exe', 'overwolfbrowser.exe',
  'overwolfhelper.exe', 'overwolflauncher.exe',
  'typeless.exe', 'everything.exe',
  'powertoys.exe', 'powertoys.awake.exe', 'powertoys.peek.ui.exe',
  'powertoys.fancyzones.exe', 'powertoys.alwaysontop.exe', 'powertoys.colorpickerui.exe',
  'powertoys.shortcutguide.exe', 'powertoys.quickaccess.exe',
  'powertoys.powerlauncher.exe', 'powertoys.workspaces.exe', 'powertoys.cropandlock.exe',
  'powertoys.advancedpaste.exe', 'powertoys.settings.exe', 'microsoft.cmdpal.ext.powertoys.exe',
  'discord.exe', 'discordptb.exe', 'discordcanary.exe', 'spotify.exe',
  'telegram.exe', 'whatsapp.exe', 'whatsapp.root.exe', 'skype.exe',
  'hyperion-qt.exe', 'geminiapplauncher.exe',
  'slack.exe', 'teams.exe', 'ms-teams.exe', 'zoom.exe', 'viber.exe', 'signal.exe',
  'thunderbird.exe', 'olk.exe',
  'applemusic.exe', 'itunes.exe', 'tidal.exe', 'deezer.exe',
  'medal.exe', 'medalencoder.exe',
  'sharex.exe', 'lightshot.exe', 'greenshot.exe', 'flameshot.exe', 'snippingtool.exe',
  'dropbox.exe', 'googledrivefs.exe', 'megasync.exe',
  'qbittorrent.exe', 'utorrent.exe', 'bittorrent.exe', 'idman.exe',
  'teamviewer.exe', 'rustdesk.exe', 'parsec.exe',
  'notion.exe', 'obsidian.exe', 'chatgpt.exe', 'claude.exe',
  'curseforge.exe', 'blitz.exe', 'porofessor.exe', 'mobalytics.exe',
  'phoneexperiencehost.exe', 'copilot.exe', 'widgets.exe'
]);

// Window-close-only apps: NEVER terminated by PID fallback so unsaved files,
// recordings, or NVIDIA interfaces remain protected.
const WINDOW_ONLY_APPS = new Set([
  'nvidia app.exe', 'nvapp.exe', 'nvcplui.exe',
  'vlc.exe', 'obs64.exe', 'streamlabs obs.exe', 'mpv.exe', 'potplayermini64.exe',
  'foobar2000.exe', 'aimp.exe', 'winword.exe', 'excel.exe', 'powerpnt.exe'
]);

// Wallpaper Engine is stopped through its official -control stop command.
const WALLPAPER_APPS = new Set(['wallpaper64.exe', 'wallpaper32.exe', 'wallpaper.exe']);

// Deliberately allowlisted: hardware tools, drivers, antivirus, games, IDEs and
// unknown processes must remain running even when an old configuration targets them.
const CLOSEABLE_USER_APPS = new Set([
  ...BROWSER_APPS,
  ...TRAY_EXIT_APPS,
  ...WINDOW_ONLY_APPS,
  ...WALLPAPER_APPS
]);

// Known child/helper components belonging to explicitly selected parent apps only.
const COMPONENT_EXPANSIONS = {
  'overwolf.exe': ['overwolfbrowser.exe', 'overwolfhelper.exe', 'overwolflauncher.exe'],
  'powertoys.exe': [
    'powertoys.awake.exe', 'powertoys.peek.ui.exe', 'powertoys.fancyzones.exe',
    'powertoys.alwaysontop.exe', 'powertoys.colorpickerui.exe', 'powertoys.shortcutguide.exe',
    'powertoys.quickaccess.exe', 'powertoys.powerlauncher.exe', 'powertoys.workspaces.exe',
    'powertoys.cropandlock.exe', 'powertoys.advancedpaste.exe', 'powertoys.settings.exe',
    'microsoft.cmdpal.ext.powertoys.exe'
  ],
  'whatsapp.exe': ['whatsapp.root.exe'],
  'medal.exe': ['medalencoder.exe']
};

function isPowerToysModule(name) {
  return typeof name === 'string' &&
    (name.startsWith('powertoys.') || name === 'microsoft.cmdpal.ext.powertoys.exe');
}

class RamOptimizer {
  static supportedCloseTargets(){return [...CLOSEABLE_USER_APPS];}
  /**
   * Helper to verify if a process name is a game launcher.
   */
  static isLauncherProcess(processName) {
    if (typeof processName !== 'string') return false;
    const clean = processName.toLowerCase().trim();
    const withExe = clean.endsWith('.exe') ? clean : `${clean}.exe`;
    return LAUNCHER_PROCESSES.has(clean) || LAUNCHER_PROCESSES.has(withExe);
  }

  /**
   * Fetches detailed running processes list for UI checklist.
   */
  static async getDetailedProcesses() {
    return await AppScanner.getRunningProcesses();
  }

  /**
   * Legacy API kept as a no-op so older settings cannot enable sweeping.
   */
  static async smartSweepProcesses() {
    // A denylist cannot safely identify every driver, service or security process.
    return { killed: [], failed: [], closedApps: [] };
  }

  static async setProcessHighPriority() {
    return false;
  }

  static async pauseNonEssentialServices() {
    return false;
  }

  static async restoreNonEssentialServices() {
    return false;
  }

  static async trimWorkingSets() {
    // System-wide trimming can cause paging stalls, including in the active game.
    return {
      success: false, disabled: true, freedMb: 0, freedGb: '0.00',
      message: 'Sistem genelinde RAM boşaltma güvenlik nedeniyle devre dışı. Windows belleği otomatik yönetir.'
    };
  }

  static normalizeProcessName(value) {
    if (typeof value !== 'string') return null;
    const name = value.trim().toLowerCase();
    // Accept executable names only: no paths, wildcards or shell syntax.
    if (!/^[a-z0-9][a-z0-9 ._-]*$/.test(name)) return null;
    return name.endsWith('.exe') ? name : `${name}.exe`;
  }

  static isCloseableProcess(value) {
    const name = this.normalizeProcessName(value);
    return CLOSEABLE_USER_APPS.has(name) &&
      !CORE_WINDOWS_SYSTEM_PROCESSES.has(name) && !this.isLauncherProcess(name);
  }

  static getClosePolicy(value) {
    const name = this.normalizeProcessName(value);
    if (!name) {
      return { input: value, normalized: null, supported: false, category: 'unsupported', trayFallback: false, reason: 'invalid' };
    }
    if (CORE_WINDOWS_SYSTEM_PROCESSES.has(name)) {
      return { input: value, normalized: name, supported: false, category: 'unsupported', trayFallback: false, reason: 'system' };
    }
    if (this.isLauncherProcess(name)) {
      return { input: value, normalized: name, supported: false, category: 'unsupported', trayFallback: false, reason: 'launcher' };
    }
    if (!CLOSEABLE_USER_APPS.has(name)) {
      return { input: value, normalized: name, supported: false, category: 'unsupported', trayFallback: false, reason: 'unsupported' };
    }
    if (WALLPAPER_APPS.has(name)) {
      return { input: value, normalized: name, supported: true, category: 'wallpaper', trayFallback: false, reason: 'official-stop' };
    }
    if (BROWSER_APPS.has(name)) {
      return { input: value, normalized: name, supported: true, category: 'browser', trayFallback: true, reason: 'browser-background' };
    }
    if (TRAY_EXIT_APPS.has(name)) {
      return { input: value, normalized: name, supported: true, category: 'tray', trayFallback: true, reason: 'tray-exit' };
    }
    return { input: value, normalized: name, supported: true, category: 'window-only', trayFallback: false, reason: 'window-close-only' };
  }

  /** Close selected desktop apps in this session; never terminate a process tree.
   * Tray/browser background apps have a bounded identity-checked exit policy.
   * NVIDIA, media players and Office apps remain strictly window-close only.
   */
  static async killProcesses(processNames, protectedApps = [], { forceTrayApps = true, allowedPaths = null, onEvent = null } = {}) {
    const killed = [], failed = [], closedApps = [], skipped = [], details = []; const addDetail=detail=>{details.push(detail);onEvent?.('application-outcome',detail);};
    const protectedSet = new Set(
      (Array.isArray(protectedApps) ? protectedApps : []).map(p => this.normalizeProcessName(p))
    );
    const requested = new Set(
      (Array.isArray(processNames) ? processNames : []).map(p => this.normalizeProcessName(p))
    );
    const targets = [...requested];
    const targetSet = new Set(targets);
    for (const [parent, helpers] of Object.entries(COMPONENT_EXPANSIONS)) {
      if (requested.has(parent) && !protectedSet.has(parent)) {
        // Known components of this selected app only; never use process-tree killing.
        for (const helper of helpers) {
          if (!protectedSet.has(helper) && !targetSet.has(helper)) {
            targets.push(helper);
            targetSet.add(helper);
          }
        }
      }
    }
    if (targetSet.has('powertoys.exe')) {
      const ptIdx = targets.indexOf('powertoys.exe');
      const firstModIdx = targets.findIndex(item => item !== 'powertoys.exe' && isPowerToysModule(item));
      if (firstModIdx !== -1 && ptIdx > firstModIdx) {
        targets.splice(ptIdx, 1);
        targets.splice(firstModIdx, 0, 'powertoys.exe');
      }
    }
    for (const name of targets) {
      onEvent?.('application-close-request',{name,protected:protectedSet.has(name),supported:this.isCloseableProcess(name)});
      if (!name || !this.isCloseableProcess(name) || protectedSet.has(name)) {
        skipped.push(name);
        addDetail({ name, outcome: 'skipped', reason: protectedSet.has(name) ? 'protected' : 'unsupported' });
        continue;
      }
      if (process.platform !== 'win32') {
        skipped.push(name);
        continue;
      }
      if(WALLPAPER_APPS.has(name)){
        try{
          const rows=await AppScanner.getRunningProcesses({throwOnError:true,currentSessionOnly:true,minimal:true});
          const apps=rows.filter(row=>row.name.toLowerCase()===name&&row.path&&!row.path.toLowerCase().startsWith((process.env.WINDIR||'C:\\Windows').toLowerCase()+'\\')&&(!allowedPaths||allowedPaths.some(file=>file.toLowerCase()===row.path.toLowerCase())));
          if(!apps.length){skipped.push(name);addDetail({name,outcome:'not-running-or-inaccessible'});continue;}
          for(const app of apps)await execFileAsync(app.path,['-control','stop'],{windowsHide:true,timeout:5000});
          addDetail({name,outcome:'paused',reason:'Wallpaper Engine resmî stop komutu; uygulama zorla sonlandırılmadı.'});
        }catch(error){failed.push(name);addDetail({name,outcome:'failed',reason:error.message});}
        continue;
      }
      const procName = name.slice(0, -4);
      const browserBackground = forceTrayApps && BROWSER_APPS.has(name);
      const forceAllowed = forceTrayApps && (TRAY_EXIT_APPS.has(name) || browserBackground);
      const graceWaitMs = BROWSER_APPS.has(name) ? 3500 : 2000;
      const allowedFilter = Array.isArray(allowedPaths)
        ? `if (@(${allowedPaths.map(p => "'" + p.replace(/'/g, "''") + "'").join(',')}) -inotcontains $exePath) { continue }`
        : '';
      const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;
$ErrorActionPreference = 'Stop';
$sessionId = (Get-Process -Id $PID).SessionId;
$results = @();
$candidates = @();
$shutdownPaths = @{};
foreach ($p in @(Get-Process -Name '${procName}' -ErrorAction SilentlyContinue)) {
  $exePath = '';
  try {
    if ($p.SessionId -ne $sessionId -or $p.SessionId -eq 0) { continue }
    $exePath = $p.Path;
    if (-not $exePath -or $exePath.StartsWith($env:windir + '\\', [System.StringComparison]::OrdinalIgnoreCase)) { continue }
    ${allowedFilter}
    if ([System.IO.Path]::GetFileName($exePath) -ine '${name}') { continue }
    $startedAt = $null;
    if (-not $p.HasExited) { $startedAt = $p.StartTime.ToUniversalTime().Ticks }
    $candidates += [PSCustomObject]@{
      Proc = $p
      Path = $exePath
      StartedAt = $startedAt
      Closed = $p.HasExited
      Method = 'window'
    };
  } catch {
    $isDenied = ($_.Exception -is [System.UnauthorizedAccessException]) -or
      ($_.Exception -is [System.ComponentModel.Win32Exception] -and $_.Exception.NativeErrorCode -eq 5) -or
      ($_.Exception.InnerException -is [System.ComponentModel.Win32Exception] -and $_.Exception.InnerException.NativeErrorCode -eq 5) -or
      ($_.Exception.Message -match 'Access is denied|Erişim engellendi');
    if ($isDenied) {
      $results += [PSCustomObject]@{ name = '${name}'; path = ''; closed = $false; method = 'access-denied' };
    } else {
      $results += [PSCustomObject]@{ name = '${name}'; path = $exePath; closed = $false; method = 'error' };
    }
  }
}
${browserBackground ? `# Request all browser windows first, before evaluating their background workers.
` : ''}${name === 'onedrive.exe' ? `foreach ($item in $candidates) {
  if ($item.Closed) { continue }
  try {
    if (-not $shutdownPaths.ContainsKey($item.Path)) {
      $shutdownPaths[$item.Path] = $true;
      $shutdown = Start-Process -FilePath $item.Path -ArgumentList '/shutdown' -WindowStyle Hidden -PassThru;
      $shutdown.WaitForExit(3000) | Out-Null;
    }
    $item.Method = 'shutdown';
  } catch {
    $item.Method = 'error';
  }
}` : `foreach ($item in $candidates) {
  if ($item.Closed) { continue }
  try {
    if ($item.Proc.MainWindowHandle -ne [IntPtr]::Zero) {
      $null = $item.Proc.CloseMainWindow();
    }
  } catch {
    $item.Method = 'error';
  }
}`}
$openAfterRequest = @($candidates | Where-Object { -not $_.Closed -and -not $_.Proc.HasExited });
if ($candidates.Count -eq 1 -and $openAfterRequest.Count -eq 1) {
  try { $null = $candidates[0].Proc.WaitForExit(1500) } catch {}
} elseif ($openAfterRequest.Count -gt 0) {
  $deadline = [DateTime]::UtcNow.AddMilliseconds(${graceWaitMs});
  while ([DateTime]::UtcNow -lt $deadline) {
    $stillRunning = $false;
    foreach ($item in $openAfterRequest) {
      try { if (-not $item.Proc.HasExited) { $stillRunning = $true; break } } catch {}
    }
    if (-not $stillRunning) { break }
    Start-Sleep -Milliseconds 150;
  }
}
foreach ($item in $candidates) {
  try { $item.Closed = $item.Proc.HasExited } catch { $item.Closed = $false }
}
${forceAllowed ? `$terminated = @();
foreach ($item in $candidates) {
  if ($item.Closed) { continue }
  $exePath = $item.Path;
  $startedAt = $item.StartedAt;
  try {
    ${browserBackground ? `# Preserve any remaining visible window (including a save/confirmation prompt).
    $visible = @(Get-Process -Name '${procName}' -ErrorAction SilentlyContinue | Where-Object { $vp = $null; try { $vp = $_.Path } catch {}; $_.SessionId -eq $sessionId -and $vp -ieq $exePath -and $_.MainWindowHandle -ne [IntPtr]::Zero });
    if ($visible.Count -gt 0) { $item.Method = 'window-still-open'; continue }
    ` : ''}# Recheck PID identity immediately before terminating this selected user app.
    $current = Get-Process -Id $item.Proc.Id -ErrorAction SilentlyContinue;
    if ($current -and $current.SessionId -eq $sessionId -and $current.SessionId -ne 0 -and
        $current.Path -ieq $exePath -and $null -ne $startedAt -and $current.StartTime.ToUniversalTime().Ticks -eq $startedAt) {
      $current.Kill();
      $item.Method = 'selected-tray-process';
      $terminated += $item;
    }
  } catch {
    $isDenied = ($_.Exception -is [System.UnauthorizedAccessException]) -or
      ($_.Exception -is [System.ComponentModel.Win32Exception] -and $_.Exception.NativeErrorCode -eq 5) -or
      ($_.Exception.InnerException -is [System.ComponentModel.Win32Exception] -and $_.Exception.InnerException.NativeErrorCode -eq 5) -or
      ($_.Exception.Message -match 'Access is denied|Erişim engellendi');
    $item.Method = if ($isDenied) { 'access-denied' } else { 'error' };
  }
}
if ($terminated.Count -gt 0) {
  $killDeadline = [DateTime]::UtcNow.AddMilliseconds(1500);
  while ([DateTime]::UtcNow -lt $killDeadline) {
    $stillRunning = $false;
    foreach ($item in $terminated) {
      try { if (-not $item.Proc.HasExited) { $stillRunning = $true; break } } catch {}
    }
    if (-not $stillRunning) { break }
    Start-Sleep -Milliseconds 100;
  }
  foreach ($item in $terminated) {
    try { $item.Closed = $item.Proc.HasExited } catch { $item.Closed = $false }
  }
}
` : ''}foreach ($item in $candidates) {
  $method = $item.Method;
  if (-not $item.Closed -and $method -eq 'window') {
    try {
      $method = if ($item.Proc.MainWindowHandle -ne [IntPtr]::Zero) { 'window-still-open' } else { 'tray-or-background-only' };
    } catch {
      $method = 'tray-or-background-only';
    }
  }
  $results += [PSCustomObject]@{ name = '${name}'; path = $item.Path; closed = $item.Closed; method = $method };
}
ConvertTo-Json -InputObject @($results) -Compress
`;
      try {
        const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
        const { stdout } = await execFileAsync('powershell.exe',
          ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
          { timeout: 15000, windowsHide: true, maxBuffer: 1024 * 1024 });
        const result = JSON.parse(stdout.trim() || '[]');
        const rawEntries = Array.isArray(result) ? result : [result];
        const entries = rawEntries.filter(item =>
          item && item.name === name && typeof item.path === 'string' && item.path
        );
        const accessDeniedEntries = rawEntries.filter(item =>
          item && item.name === name && item.method === 'access-denied'
        );
        const closed = entries.filter(item => item.closed === true);
        const remaining = entries.filter(item => item.closed !== true);
        const verifiedAccessDeniedCount = remaining.filter(item => item.method === 'access-denied').length;
        const unverifiedAccessDeniedCount = accessDeniedEntries.filter(item => !item.path).length;
        const accessDeniedInstances = verifiedAccessDeniedCount + unverifiedAccessDeniedCount;
        if (closed.length) {
          killed.push(name);
          if (requested.has(name)) closedApps.push({ name, path: closed[0].path });
        }
        const hasFailure = remaining.length > 0 || unverifiedAccessDeniedCount > 0;
        if (hasFailure) failed.push(name);
        if (!entries.length && !unverifiedAccessDeniedCount) skipped.push(name);
        const methods = [...new Set([...entries, ...accessDeniedEntries].map(item => item.method).filter(Boolean))];
        let outcome = 'not-running-or-inaccessible';
        if (entries.length || unverifiedAccessDeniedCount) {
          if (closed.length > 0 && !hasFailure) outcome = 'closed';
          else if (closed.length > 0 && hasFailure) outcome = 'partial';
          else outcome = 'failed';
        }
        const detail = {
          name,
          outcome,
          closedInstances: closed.length,
          remainingInstances: remaining.length,
          accessDeniedInstances,
          methods
        };
        if (outcome === 'failed' || outcome === 'partial') {
          if (accessDeniedInstances > 0 && (remaining.length === 0 || remaining.some(item => item.method === 'access-denied'))) {
            detail.reason = 'access-denied';
          } else if (remaining.some(item => item.method === 'window-still-open')) {
            detail.reason = 'window-still-open';
          } else if (!forceTrayApps && (TRAY_EXIT_APPS.has(name) || BROWSER_APPS.has(name))) {
            detail.reason = 'tray-exit-disabled';
          } else if (remaining.some(item => item.method === 'tray-or-background-only')) {
            detail.reason = 'tray-or-background-only';
          } else if (remaining.some(item => item.method === 'error')) {
            detail.reason = 'error';
          }
        }
        addDetail(detail);
      } catch (err) {
        failed.push(name);
        addDetail({ name, outcome: 'failed', reason: err.message });
        console.warn(`[Voldena] Uygulama kapatılamadı (${name}):`, err.message);
      }
    }
    return { killed, failed, closedApps, skipped, details };
  }

  /**
   * Launches a target companion app or URL.
   */
  static isTargetRunning(target, runningProcesses) {
    if (typeof target !== 'string' || !Array.isArray(runningProcesses)) return false;
    const normalizedPath = target.trim().replace(/\\/g, '/').toLowerCase();
    const name = this.normalizeProcessName(path.win32.basename(target.trim()));
    return runningProcesses.some(p => {
      if (!p) return false;
      const runningPath = typeof p.path === 'string' ? p.path.replace(/\\/g, '/').toLowerCase() : '';
      return (runningPath && runningPath === normalizedPath) ||
        (name && this.normalizeProcessName(p.name) === name);
    });
  }

  static async launchTarget(target) {
    if (typeof target !== 'string' || !target.trim()) return false;
    const clean = target.trim();
    const isUrl = /^https?:\/\//i.test(clean);
    let executable = clean;
    try {
      if (!isUrl) {
        // If inspection fails, do not assume that the companion is closed.
        const running = await AppScanner.getRunningProcesses({ throwOnError: true });
        if (!Array.isArray(running)) throw new Error('Süreç listesi doğrulanamadı');
        if (this.isTargetRunning(clean, running)) {
          console.log(`[Voldena] Zaten açık, yeniden başlatılmadı: ${clean}`);
          return false;
        }
        executable = fs.existsSync(clean) ? clean : await AppScanner.resolveExecutablePath(clean);
        if (/\.lnk$/i.test(executable || '')) {
          const literal = executable.replace(/'/g, "''");
          const script = "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('" + literal + "'); $s | Select-Object TargetPath,Arguments,WorkingDirectory | ConvertTo-Json -Compress";
          const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')], {timeout:5000,windowsHide:true});
          const shortcut = JSON.parse(stdout);
          // Arguments may identify a launcher, URL or second program; decline ambiguous shortcuts.
          if (shortcut.Arguments || !/\.exe$/i.test(shortcut.TargetPath || '')) return false;
          executable = shortcut.TargetPath;
        }
        if (executable && this.isTargetRunning(executable, running)) {
          console.log(`[Voldena] Zaten açık, yeniden başlatılmadı: ${executable}`);
          return false;
        }
        if (!executable) executable = this.normalizeProcessName(clean);
        if (!executable || !/\.exe$/i.test(executable)) return false;
      }
      // Encoded command with a literal string: paths never become shell commands.
      const literal = executable.replace(/'/g, "''");
      const script = `$ErrorActionPreference = 'Stop'; Start-Process -FilePath '${literal}'`;
      const encoded = Buffer.from(script, 'utf16le').toString('base64');
      await execFileAsync('powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { timeout: 10000, windowsHide: true });
      return true;
    } catch (err) {
      console.warn(`Uygulama başlatılmadı (${clean}):`, err.message);
      return false;
    }
  }

  /** Reopen only apps confirmed closed; also avoid duplicating apps the user reopened. */
  static async relaunchProcesses(closedApps) {
    if (!Array.isArray(closedApps)) return;
    for (const item of closedApps) {
      const target = typeof item === 'string' ? item : item && (item.path || item.name);
      if (target) await this.launchTarget(target);
    }
  }

  /**
   * Legacy API: Explorer termination is disabled.
   */
  static async stopExplorer() {
    return false;
  }

  /**
   * Restores explorer.exe if it was stopped.
   */
  static async startExplorer() {
    try {
      const script="$session=(Get-Process -Id $PID).SessionId; $shell=@(Get-Process -Name explorer -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session -and $_.Path -ieq (Join-Path $env:WINDIR 'explorer.exe')}); if(!$shell.Count){Start-Process -FilePath (Join-Path $env:WINDIR 'explorer.exe') -ErrorAction Stop}";
      await execFileAsync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout:7000});
      return true;
    } catch (err) {
      return false;
    }
  }

  static _lastCpuInfo = null;

  /**
   * Calculates real-time CPU usage percentage and specs across ticks.
   */
  static getCpuUsageStats() {
    try {
      const cpus = os.cpus();
      let totalIdle = 0;
      let totalTick = 0;

      for (const cpu of cpus) {
        for (const type in cpu.times) {
          totalTick += cpu.times[type];
        }
        totalIdle += cpu.times.idle;
      }

      if (!RamOptimizer._lastCpuInfo) {
        RamOptimizer._lastCpuInfo = { totalIdle, totalTick };
        return {
          percent: null,
          model: cpus[0]?.model ? cpus[0].model.replace(/\s+/g, ' ').trim() : 'Çok Çekirdekli İşlemci',
          cores: cpus.length,
          speedMhz: cpus[0]?.speed || 0
        };
      }

      const idleDelta = totalIdle - RamOptimizer._lastCpuInfo.totalIdle;
      const totalDelta = totalTick - RamOptimizer._lastCpuInfo.totalTick;

      RamOptimizer._lastCpuInfo = { totalIdle, totalTick };

      const usage = totalDelta > 0 ? 100 - Math.round((idleDelta / totalDelta) * 100) : 0;
      const clamped = Math.min(100, Math.max(0, usage));

      return {
        percent: clamped,
        model: cpus[0]?.model ? cpus[0].model.replace(/\s+/g, ' ').trim() : 'Çok Çekirdekli İşlemci',
        cores: cpus.length,
        speedMhz: cpus[0]?.speed || 0
      };
    } catch (e) {
      return { percent: null, model: 'Ölçüm alınamadı', cores: null, speedMhz: null };
    }
  }

  static _lastGpuInfo = {
    percent: 0,
    model: 'Ekran Kartı',
    vramTotalGb: 0,
    vramUsedGb: 0,
    lastChecked: 0
  };

  /**
   * Queries real-time GPU statistics using nvidia-smi or PowerShell WMI.
   */
  static async getGpuUsageStats() {
    const now = Date.now();
    if (now - RamOptimizer._lastGpuInfo.lastChecked < 10000) {
      return RamOptimizer._lastGpuInfo;
    }

    try {
      // 1. Try fast nvidia-smi query
      const { stdout } = await execAsync('nvidia-smi --query-gpu=utilization.gpu,memory.total,memory.used,name --format=csv,noheader,nounits', { timeout: 1200 });
      const line = stdout.trim().split('\n')[0];
      if (line) {
        const parts = line.split(',').map(s => s.trim());
        const util = Math.min(100, Math.max(0, parseInt(parts[0], 10) || 0));
        const totalMb = parseInt(parts[1], 10) || 0;
        const usedMb = parseInt(parts[2], 10) || 0;
        const name = parts[3] || 'NVIDIA GPU';

        RamOptimizer._lastGpuInfo = {
          percent: util,
          model: name,
          vramTotalGb: Number((totalMb / 1024).toFixed(1)),
          vramUsedGb: Number((usedMb / 1024).toFixed(1)),
          lastChecked: now
        };
        return RamOptimizer._lastGpuInfo;
      }
    } catch (e) {
      // Fallback: Query GPU name once if not already known
      if (RamOptimizer._lastGpuInfo.model === 'Ekran Kartı') {
        try {
          const { stdout } = await execAsync('powershell -NoProfile -Command "(Get-CimInstance Win32_VideoController | Select-Object -First 1).Name"', { timeout: 3000 });
          const gpuName = stdout.trim();
          if (gpuName) {
            RamOptimizer._lastGpuInfo.model = gpuName;
          }
        } catch (e2) {}
      }
    }

    RamOptimizer._lastGpuInfo.lastChecked = now;
    return RamOptimizer._lastGpuInfo;
  }

  /**
   * Combined Hardware Stats (RAM + CPU + GPU)
   */
  static async getSystemHardwareStats() {
    const mem = this.getSystemMemoryStats();
    const cpu = this.getCpuUsageStats();
    let gpu = { percent: 0, model: 'Ekran Kartı', vramTotalGb: 0, vramUsedGb: 0 };
    try {
      gpu = await this.getGpuUsageStats();
    } catch (e) {}

    return {
      ...mem,
      cpuPercent: cpu.percent,
      cpuModel: cpu.model,
      cpuCores: cpu.cores,
      gpuPercent: gpu.percent,
      gpuModel: gpu.model,
      gpuVramTotalGb: gpu.vramTotalGb,
      gpuVramUsedGb: gpu.vramUsedGb
    };
  }

  static async boostComputerNow() { return this.trimWorkingSets(); }

  /**
   * Gets exact system memory stats using Node.js native os module.
   */
  static getSystemMemoryStats() {
    try {
      const totalBytes = os.totalmem();
      const freeBytes = os.freemem();
      const usedBytes = totalBytes - freeBytes;

      const totalMb = totalBytes / (1024 * 1024);
      const freeMb = freeBytes / (1024 * 1024);
      const usedMb = usedBytes / (1024 * 1024);

      const percent = Number(((usedBytes / totalBytes) * 100).toFixed(1));

      return {
        total: Number(totalMb.toFixed(1)),
        free: Number(freeMb.toFixed(1)),
        used: Number(usedMb.toFixed(1)),
        percent: percent
      };
    } catch (err) {
      return { total: null, free: null, used: null, percent: null, error: err.message };
    }
  }
}

module.exports = RamOptimizer;
