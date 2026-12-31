const { execFile } = require('node:child_process');
const util = require('node:util');
const path = require('node:path');
const { systemName } = require('./app-icons');

const defaultExecFileAsync = util.promisify(execFile);
const DOTNET_EPOCH_TICKS = 621355968000000000n;
const TICKS_PER_MS = 10000n;

function normalizeExe(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  const base = path.win32.basename(trimmed);
  if (!/^[a-z0-9][a-z0-9 ._-]*$/.test(base)) return null;
  return base.endsWith('.exe') ? base : `${base}.exe`;
}

function extractExeFromCommand(command) {
  if (typeof command !== 'string' || !command.trim()) return null;
  const text = command.trim();

  // Squirrel / Electron launchers (e.g. Update.exe --processStart Discord.exe)
  const squirrelMatch = text.match(/--processStart(?:\s+|=)(?:"([^"]+)"|'([^']+)'|([^\s"]+))/i);
  if (squirrelMatch) {
    const rawTarget = squirrelMatch[1] || squirrelMatch[2] || squirrelMatch[3];
    const normalized = normalizeExe(rawTarget);
    if (normalized) return normalized;
  }

  // Quoted executable path at start of command line
  const quotedMatch = text.match(/^"([^"]+\.exe)"/i);
  if (quotedMatch) {
    return normalizeExe(quotedMatch[1]);
  }

  // Unquoted executable path (supports spaces before .exe)
  const unquotedMatch = text.match(/^([a-z]:\\.*?\.exe|[^"\s]*\.exe)(?=\s|$)/i);
  if (unquotedMatch) {
    return normalizeExe(unquotedMatch[1]);
  }

  // Fallback bare executable name
  const bareMatch = text.match(/^([a-z0-9][a-z0-9._-]*\.exe)(?=\s|$)/i);
  if (bareMatch) {
    return normalizeExe(bareMatch[1]);
  }

  return null;
}

function ticksToUptimeMinutes(startedAtTicks, nowMs = Date.now()) {
  if (startedAtTicks === null || startedAtTicks === undefined) return null;
  const text = String(startedAtTicks).trim();
  if (!/^\d+$/.test(text)) return null;
  try {
    const ticks = BigInt(text);
    if (ticks < DOTNET_EPOCH_TICKS) return null;
    const startedMs = Number((ticks - DOTNET_EPOCH_TICKS) / TICKS_PER_MS);
    if (!Number.isFinite(startedMs) || startedMs <= 0) return null;
    return Math.max(0, Math.floor((nowMs - startedMs) / 60000));
  } catch {
    return null;
  }
}

function maskUserPath(filePath) {
  if (typeof filePath !== 'string' || !filePath) return filePath;
  return filePath
    .replace(/([a-z]:\\Users\\)([^\\/]+)/gi, '$1<kullanıcı>')
    .replace(/([a-z]:\/Users\/)([^\\/]+)/gi, '$1<kullanıcı>');
}

function roundMb(value) {
  return Number((Number(value) || 0).toFixed(1));
}

function maskStartupEntry(entry) {
  return {
    name: entry.name || '',
    source: entry.source || 'registry',
    scope: entry.scope || 'user',
    command: maskUserPath(entry.command || ''),
    location: maskUserPath(entry.location || ''),
    exe: entry.exe || null,
    enabled: entry.enabled !== false
  };
}

async function getStartupEntries({ execFileAsync = defaultExecFileAsync } = {}) {
  if (process.platform !== 'win32') return [];
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;
$ErrorActionPreference = 'SilentlyContinue';
$entries = @();

function Get-ApprovalMap([string]$approvedPath) {
  $map = @{};
  $item = Get-ItemProperty -Path $approvedPath -ErrorAction SilentlyContinue;
  if ($item) {
    foreach ($prop in $item.PSObject.Properties) {
      if ($prop.Name -like 'PS*') { continue }
      $bytes = $prop.Value;
      if ($bytes -is [byte[]] -and $bytes.Length -ge 1) {
        $map[$prop.Name.ToLowerInvariant()] = (($bytes[0] % 2) -eq 0);
      }
    }
  }
  return $map;
}

$runLocations = @(
  @{ Path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Approved = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'; Scope = 'user' },
  @{ Path = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Approved = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'; Scope = 'machine' },
  @{ Path = 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'; Approved = 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'; Scope = 'machine-x86' }
);

foreach ($loc in $runLocations) {
  $approved = Get-ApprovalMap $loc.Approved;
  $runItem = Get-ItemProperty -Path $loc.Path -ErrorAction SilentlyContinue;
  if ($runItem) {
    foreach ($prop in $runItem.PSObject.Properties) {
      if ($prop.Name -like 'PS*') { continue }
      $key = $prop.Name.ToLowerInvariant();
      $enabled = if ($approved.ContainsKey($key)) { [bool]$approved[$key] } else { $true };
      $entries += [PSCustomObject]@{
        name = $prop.Name
        source = 'registry'
        scope = $loc.Scope
        command = [string]$prop.Value
        location = $loc.Path
        enabled = $enabled
      };
    }
  }
}

$startupFolders = @(
  @{ Path = (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs\\Startup'); Approved = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder'; Scope = 'user' },
  @{ Path = (Join-Path $env:ProgramData 'Microsoft\\Windows\\Start Menu\\Programs\\Startup'); Approved = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder'; Scope = 'machine' }
);

$wscript = New-Object -ComObject WScript.Shell;
foreach ($folder in $startupFolders) {
  if (-not (Test-Path -LiteralPath $folder.Path)) { continue }
  $approved = Get-ApprovalMap $folder.Approved;
  Get-ChildItem -LiteralPath $folder.Path -File -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Name -ieq 'desktop.ini') { return }
    $cmd = $_.FullName;
    if ($_.Extension -ieq '.lnk') {
      try {
        $sc = $wscript.CreateShortcut($_.FullName);
        if ($sc.TargetPath) {
          $cmd = $sc.TargetPath;
          if ($sc.Arguments) { $cmd = '"' + $sc.TargetPath + '" ' + $sc.Arguments }
        }
      } catch {}
    }
    $key = $_.Name.ToLowerInvariant();
    $enabled = if ($approved.ContainsKey($key)) { [bool]$approved[$key] } else { $true };
    $entries += [PSCustomObject]@{
      name = $_.BaseName
      source = 'startup-folder'
      scope = $folder.Scope
      command = [string]$cmd
      location = $folder.Path
      enabled = $enabled
    };
  };
}

ConvertTo-Json -InputObject @($entries) -Compress
`;
  try {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: 12000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }
    );
    const parsed = JSON.parse(stdout.trim() || '[]');
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list
      .filter(item => item && typeof item === 'object')
      .map(item => ({
        name: String(item.name || '').trim(),
        source: item.source === 'startup-folder' ? 'startup-folder' : 'registry',
        scope: String(item.scope || 'user'),
        command: String(item.command || ''),
        location: String(item.location || ''),
        enabled: item.enabled !== false,
        exe: extractExeFromCommand(item.command || '')
      }));
  } catch (err) {
    console.warn('[Voldena] Başlangıç kayıtları okunamadı:', err.message);
    return [];
  }
}

const DANGER_RANK = { safe: 0, warning: 1, critical: 2 };
const CLASS_ORDER = {
  'background-closeable': 0,
  'background-unsupported': 1,
  'windowed-closeable': 2,
  'windowed-unsupported': 3,
  'protected': 4,
  'launcher': 5,
  'game': 6,
  'system': 7
};

function analyzeBackgroundApps({
  runningRows = [],
  startupEntries = [],
  protectedApps = [],
  defaultCloseTargets = [],
  quickIdleCloseTargets = [],
  getClosePolicy,
  isGame,
  nowMs = Date.now()
} = {}) {
  const protectedSet = new Set((Array.isArray(protectedApps) ? protectedApps : []).map(normalizeExe).filter(Boolean));
  const gameCloseSet = new Set((Array.isArray(defaultCloseTargets) ? defaultCloseTargets : []).map(normalizeExe).filter(Boolean));
  const idleCloseSet = new Set((Array.isArray(quickIdleCloseTargets) ? quickIdleCloseTargets : []).map(normalizeExe).filter(Boolean));

  const normalizedStartup = (Array.isArray(startupEntries) ? startupEntries : []).map(entry => {
    const exe = entry.exe ? normalizeExe(entry.exe) : extractExeFromCommand(entry.command || '');
    return maskStartupEntry({ ...entry, exe });
  });

  const enabledStartupByExe = new Map();
  let startupEnabledCount = 0;
  let startupDisabledCount = 0;
  for (const entry of normalizedStartup) {
    if (entry.enabled) {
      startupEnabledCount++;
      if (entry.exe) {
        if (!enabledStartupByExe.has(entry.exe)) enabledStartupByExe.set(entry.exe, []);
        enabledStartupByExe.get(entry.exe).push(entry);
      }
    } else {
      startupDisabledCount++;
    }
  }

  const grouped = new Map();
  for (const row of Array.isArray(runningRows) ? runningRows : []) {
    const name = normalizeExe(row?.name);
    if (!name) continue;
    let agg = grouped.get(name);
    if (!agg) {
      agg = {
        name,
        instanceCount: 0,
        windowCount: 0,
        totalMemoryMb: 0,
        paths: new Set(),
        titles: new Set(),
        uptimeMinutes: null,
        dangerLevel: 'safe'
      };
      grouped.set(name, agg);
    }
    agg.instanceCount++;
    const hasTitle = typeof row.title === 'string' && row.title.trim().length > 0;
    if (row.hasWindow === true || hasTitle) {
      agg.windowCount++;
    }
    agg.totalMemoryMb += Number(row.memoryMb) || 0;
    if (row.path && typeof row.path === 'string') {
      agg.paths.add(row.path);
    }
    if (hasTitle && agg.titles.size < 3) {
      agg.titles.add(row.title.trim());
    }
    const uptime = ticksToUptimeMinutes(row.startedAt, nowMs);
    if (uptime !== null && (agg.uptimeMinutes === null || uptime > agg.uptimeMinutes)) {
      agg.uptimeMinutes = uptime;
    }
    const rowDanger = DANGER_RANK[row.dangerLevel] !== undefined ? row.dangerLevel : 'safe';
    if (DANGER_RANK[rowDanger] > DANGER_RANK[agg.dangerLevel]) {
      agg.dangerLevel = rowDanger;
    }
  }

  const apps = [];
  for (const agg of grouped.values()) {
    const rawPaths = [...agg.paths];
    const primaryPath = rawPaths[0] || '';
    const closePolicy = typeof getClosePolicy === 'function'
      ? getClosePolicy(agg.name)
      : { input: agg.name, normalized: agg.name, supported: false, category: 'unsupported', trayFallback: false, reason: 'unsupported' };
    const isSystem = rawPaths.some(p => /\\windows\\/i.test(p)) ||
      agg.dangerLevel === 'critical' ||
      agg.dangerLevel === 'warning' ||
      systemName.test(agg.name);
    const isAppGame = Boolean(isGame?.(agg.name, primaryPath));
    const isLauncher = closePolicy.reason === 'launcher';
    const isProtected = protectedSet.has(agg.name);
    const backgroundOnly = agg.windowCount === 0;
    const startupItems = enabledStartupByExe.get(agg.name) || [];
    const startsWithWindows = startupItems.length > 0;

    let classification = 'windowed-unsupported';
    if (isSystem) classification = 'system';
    else if (isAppGame) classification = 'game';
    else if (isLauncher) classification = 'launcher';
    else if (isProtected) classification = 'protected';
    else if (backgroundOnly && closePolicy.supported) classification = 'background-closeable';
    else if (backgroundOnly && !closePolicy.supported) classification = 'background-unsupported';
    else if (!backgroundOnly && closePolicy.supported) classification = 'windowed-closeable';

    apps.push({
      name: agg.name,
      instanceCount: agg.instanceCount,
      windowCount: agg.windowCount,
      backgroundOnly,
      totalMemoryMb: roundMb(agg.totalMemoryMb),
      paths: rawPaths.map(maskUserPath),
      titles: [...agg.titles],
      uptimeMinutes: agg.uptimeMinutes,
      dangerLevel: agg.dangerLevel,
      isSystem,
      isGame: isAppGame,
      isLauncher,
      isProtected,
      closePolicy,
      startsWithWindows,
      startupItems,
      inGameCloseList: gameCloseSet.has(agg.name),
      inIdleCloseList: idleCloseSet.has(agg.name),
      classification
    });
  }

  apps.sort((a, b) => {
    const orderDiff = (CLASS_ORDER[a.classification] ?? 99) - (CLASS_ORDER[b.classification] ?? 99);
    if (orderDiff !== 0) return orderDiff;
    if (a.startsWithWindows !== b.startsWithWindows) return a.startsWithWindows ? -1 : 1;
    if (b.totalMemoryMb !== a.totalMemoryMb) return b.totalMemoryMb - a.totalMemoryMb;
    return a.name.localeCompare(b.name);
  });

  const userApps = apps.filter(app => app.classification !== 'system');
  const backgroundApps = userApps.filter(app => app.backgroundOnly);
  const summary = {
    totalUserApps: userApps.length,
    backgroundOnlyCount: backgroundApps.length,
    backgroundCloseableCount: apps.filter(app => app.classification === 'background-closeable').length,
    backgroundUnsupportedCount: apps.filter(app => app.classification === 'background-unsupported').length,
    backgroundMemoryMb: roundMb(backgroundApps.reduce((sum, app) => sum + app.totalMemoryMb, 0)),
    startupEnabledCount,
    startupDisabledCount,
    runningFromStartupCount: userApps.filter(app => app.startsWithWindows).length
  };

  return {
    generatedAt: new Date(nowMs).toISOString(),
    summary,
    apps,
    startupEntries: normalizedStartup
  };
}

function formatAuditReport(audit) {
  const safeAudit = audit || { generatedAt: new Date().toISOString(), summary: {}, apps: [], startupEntries: [] };
  const s = safeAudit.summary || {};
  const lines = [
    '# Voldena Arka Plan ve Başlangıç Raporu',
    `Tarih (UTC): ${safeAudit.generatedAt}`,
    '',
    '## Özet',
    `- Kullanıcı uygulaması sayısı: ${s.totalUserApps ?? 0}`,
    `- Yalnızca arka planda açık: ${s.backgroundOnlyCount ?? 0} (${roundMb(s.backgroundMemoryMb)} MB)`,
    `- Güvenli kapatılabilir arka plan uygulaması: ${s.backgroundCloseableCount ?? 0}`,
    `- Desteklenmeyen / incelenmesi gereken arka plan uygulaması: ${s.backgroundUnsupportedCount ?? 0}`,
    `- Etkin Windows başlangıç kaydı: ${s.startupEnabledCount ?? 0} (devre dışı: ${s.startupDisabledCount ?? 0})`,
    `- Başlangıçtan açılıp hâlen çalışan: ${s.runningFromStartupCount ?? 0}`,
    ''
  ];

  const closeableBg = (safeAudit.apps || []).filter(app => app.classification === 'background-closeable');
  lines.push('## Arka Planda Açık — Kapatılabilir Uygulamalar');
  if (!closeableBg.length) {
    lines.push('- Yok');
  } else {
    for (const app of closeableBg) {
      const startupTag = app.startsWithWindows ? ' · Başlangıçta açılır' : '';
      const uptimeTag = app.uptimeMinutes !== null ? ` · ${app.uptimeMinutes} dk` : '';
      lines.push(`- ${app.name} (${app.totalMemoryMb} MB · ${app.instanceCount} süreç${uptimeTag}${startupTag})`);
    }
  }
  lines.push('');

  const unsupportedBg = (safeAudit.apps || []).filter(app => app.classification === 'background-unsupported');
  lines.push('## Arka Planda Açık — Bilinmeyen / Desteklenmeyen Uygulamalar');
  if (!unsupportedBg.length) {
    lines.push('- Yok');
  } else {
    for (const app of unsupportedBg) {
      const startupTag = app.startsWithWindows ? ' · Başlangıçta açılır' : '';
      const uptimeTag = app.uptimeMinutes !== null ? ` · ${app.uptimeMinutes} dk` : '';
      const samplePath = app.paths?.[0] ? ` · ${maskUserPath(app.paths[0])}` : '';
      lines.push(`- ${app.name} (${app.totalMemoryMb} MB · ${app.instanceCount} süreç${uptimeTag}${startupTag})${samplePath}`);
    }
  }
  lines.push('');

  const enabledStartup = (safeAudit.startupEntries || []).filter(entry => entry.enabled);
  lines.push('## Etkin Windows Başlangıç Kayıtları');
  if (!enabledStartup.length) {
    lines.push('- Yok');
  } else {
    for (const entry of enabledStartup) {
      const exeLabel = entry.exe ? ` [${entry.exe}]` : '';
      lines.push(`- ${entry.name}${exeLabel} (${entry.source} · ${entry.scope}): ${maskUserPath(entry.command || '')}`);
    }
  }

  return lines.join('\n');
}

async function inspect({ appScanner, ruleStore, gameDetector, ramOptimizer, startupEntries } = {}) {
  const runningRows = await appScanner.getRunningProcesses({ throwOnError: true, currentSessionOnly: true });
  const resolvedStartup = Array.isArray(startupEntries) ? startupEntries : await getStartupEntries();
  const settings = ruleStore.getSettings() || {};
  const protectedApps = [
    ...(ruleStore.getProtectedApps() || []),
    ...(ruleStore.getRules() || []).map(rule => rule.triggerProcess).filter(Boolean)
  ];
  return analyzeBackgroundApps({
    runningRows,
    startupEntries: resolvedStartup,
    protectedApps,
    defaultCloseTargets: settings.defaultCloseTargets || [],
    quickIdleCloseTargets: settings.quickIdleCloseTargets || ['anydesk.exe'],
    getClosePolicy: name => ramOptimizer.getClosePolicy(name),
    isGame: (name, filePath) => Boolean(gameDetector?.isProcessAGame?.(name, filePath)?.isGame)
  });
}

module.exports = {
  normalizeExe,
  extractExeFromCommand,
  ticksToUptimeMinutes,
  maskUserPath,
  getStartupEntries,
  analyzeBackgroundApps,
  formatAuditReport,
  inspect
};
