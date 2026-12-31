const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  extractExeFromCommand,
  ticksToUptimeMinutes,
  maskUserPath,
  analyzeBackgroundApps,
  formatAuditReport
} = require('../lib/background-inspector');
const RamOptimizer = require('../lib/ram-optimizer');

test('extractExeFromCommand handles quoted paths, spaces, Squirrel launches and invalid input', () => {
  assert.equal(
    extractExeFromCommand('"C:\\Program Files\\Slack\\slack.exe" --startup'),
    'slack.exe'
  );
  assert.equal(
    extractExeFromCommand('C:\\Program Files\\My App\\Helper Tool.exe -background'),
    'helper tool.exe'
  );
  assert.equal(
    extractExeFromCommand('"C:\\Users\\yavuz\\AppData\\Local\\Discord\\Update.exe" --processStart Discord.exe'),
    'discord.exe'
  );
  assert.equal(
    extractExeFromCommand('C:\\Users\\yavuz\\AppData\\Local\\Discord\\Update.exe --processStart "DiscordPTB.exe"'),
    'discordptb.exe'
  );
  assert.equal(extractExeFromCommand(''), null);
  assert.equal(extractExeFromCommand(null), null);
  assert.equal(extractExeFromCommand('rundll32.exe shell32.dll'), 'rundll32.exe');
  assert.equal(extractExeFromCommand('not-an-executable --flag'), null);
});

test('ticksToUptimeMinutes converts valid .NET UTC ticks and rejects invalid input', () => {
  const nowMs = Date.UTC(2026, 11, 31, 12, 0, 0);
  const ninetyMinutesAgoMs = nowMs - 90 * 60 * 1000;
  const ticks = (621355968000000000n + BigInt(ninetyMinutesAgoMs) * 10000n).toString();
  assert.equal(ticksToUptimeMinutes(ticks, nowMs), 90);
  assert.equal(ticksToUptimeMinutes('', nowMs), null);
  assert.equal(ticksToUptimeMinutes('abc', nowMs), null);
  assert.equal(ticksToUptimeMinutes('100', nowMs), null);
  assert.equal(ticksToUptimeMinutes(null, nowMs), null);
});

test('maskUserPath masks Windows usernames while leaving system/program paths unchanged', () => {
  assert.equal(
    maskUserPath('C:\\Users\\yavuz\\AppData\\Local\\Discord\\Discord.exe'),
    'C:\\Users\\<kullanıcı>\\AppData\\Local\\Discord\\Discord.exe'
  );
  assert.equal(
    maskUserPath('c:/Users/ExampleUser/Desktop/tool.exe'),
    'c:/Users/<kullanıcı>/Desktop/tool.exe'
  );
  assert.equal(
    maskUserPath('C:\\Program Files\\Example\\App.exe'),
    'C:\\Program Files\\Example\\App.exe'
  );
});

test('analyzeBackgroundApps aggregates instances, matches enabled startup entries, classifies and sorts', () => {
  const nowMs = Date.UTC(2026, 11, 31, 12, 0, 0);
  const makeTicks = minsAgo => (621355968000000000n + BigInt(nowMs - minsAgo * 60000) * 10000n).toString();

  const runningRows = [
    { name: 'msedge.exe', pid: 1, memoryMb: 120.4, hasWindow: false, title: '', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', startedAt: makeTicks(60), dangerLevel: 'safe' },
    { name: 'msedge.exe', pid: 2, memoryMb: 80.2, hasWindow: false, title: '', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', startedAt: makeTicks(120), dangerLevel: 'safe' },
    { name: 'msedge.exe', pid: 3, memoryMb: 55.1, hasWindow: false, title: '', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', startedAt: makeTicks(30), dangerLevel: 'safe' },
    { name: 'msedge.exe', pid: 4, memoryMb: 44.3, hasWindow: false, title: '', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', startedAt: makeTicks(15), dangerLevel: 'safe' },
    { name: 'weirdagent.exe', pid: 5, memoryMb: 90, hasWindow: false, title: '', path: 'C:\\Users\\yavuz\\AppData\\Local\\Weird\\weirdagent.exe', startedAt: makeTicks(200), dangerLevel: 'safe' },
    { name: 'discord.exe', pid: 6, memoryMb: 150, hasWindow: true, title: 'Discord', path: 'C:\\Users\\yavuz\\AppData\\Local\\Discord\\Discord.exe', startedAt: makeTicks(40), dangerLevel: 'safe' },
    { name: 'spotify.exe', pid: 7, memoryMb: 110, hasWindow: false, title: '', path: 'C:\\Users\\yavuz\\AppData\\Roaming\\Spotify\\Spotify.exe', startedAt: makeTicks(50), dangerLevel: 'safe' },
    { name: 'cs2.exe', pid: 8, memoryMb: 2400, hasWindow: true, title: 'Counter-Strike 2', path: 'D:\\Games\\CS2\\cs2.exe', startedAt: makeTicks(10), dangerLevel: 'safe' },
    { name: 'steam.exe', pid: 9, memoryMb: 210, hasWindow: false, title: '', path: 'C:\\Program Files (x86)\\Steam\\steam.exe', startedAt: makeTicks(180), dangerLevel: 'safe' },
    { name: 'explorer.exe', pid: 10, memoryMb: 150, hasWindow: true, title: '', path: 'C:\\Windows\\explorer.exe', startedAt: makeTicks(300), dangerLevel: 'warning' }
  ];

  const startupEntries = [
    { name: 'EdgeAutoLaunch', source: 'registry', scope: 'user', command: '"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --no-startup-window', location: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', enabled: true },
    { name: 'SpotifyDisabled', source: 'registry', scope: 'user', command: 'C:\\Users\\yavuz\\AppData\\Roaming\\Spotify\\Spotify.exe --minimized', location: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', enabled: false },
    { name: 'WeirdAgent', source: 'startup-folder', scope: 'user', command: 'C:\\Users\\yavuz\\AppData\\Local\\Weird\\weirdagent.exe', location: 'C:\\Users\\yavuz\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup', enabled: true }
  ];

  const audit = analyzeBackgroundApps({
    runningRows,
    startupEntries,
    protectedApps: ['spotify.exe'],
    defaultCloseTargets: ['msedge.exe', 'discord.exe'],
    quickIdleCloseTargets: ['anydesk.exe'],
    getClosePolicy: name => RamOptimizer.getClosePolicy(name),
    isGame: name => name === 'cs2.exe',
    nowMs
  });

  const byName = Object.fromEntries(audit.apps.map(app => [app.name, app]));
  assert.equal(byName['msedge.exe'].instanceCount, 4);
  assert.equal(byName['msedge.exe'].totalMemoryMb, 300);
  assert.equal(byName['msedge.exe'].backgroundOnly, true);
  assert.equal(byName['msedge.exe'].uptimeMinutes, 120);
  assert.equal(byName['msedge.exe'].startsWithWindows, true);
  assert.equal(byName['msedge.exe'].inGameCloseList, true);
  assert.equal(byName['msedge.exe'].classification, 'background-closeable');

  assert.equal(byName['weirdagent.exe'].classification, 'background-unsupported');
  assert.equal(byName['weirdagent.exe'].startsWithWindows, true);
  assert.equal(byName['discord.exe'].classification, 'windowed-closeable');
  assert.equal(byName['spotify.exe'].classification, 'protected');
  assert.equal(byName['spotify.exe'].startsWithWindows, false);
  assert.equal(byName['cs2.exe'].classification, 'game');
  assert.equal(byName['steam.exe'].classification, 'launcher');
  assert.equal(byName['explorer.exe'].classification, 'system');

  assert.equal(audit.apps[0].name, 'msedge.exe');
  assert.equal(audit.apps[1].name, 'weirdagent.exe');
  assert.equal(audit.summary.startupEnabledCount, 2);
  assert.equal(audit.summary.startupDisabledCount, 1);
  assert.equal(audit.summary.backgroundCloseableCount, 1);
  assert.equal(audit.summary.backgroundUnsupportedCount, 1);
  assert.equal(audit.summary.runningFromStartupCount, 2);

  const report = formatAuditReport(audit);
  assert.doesNotMatch(report, /yavuz/i);
  assert.match(report, /<kullanıcı>/);
  assert.match(report, /msedge\.exe/);
  assert.match(report, /weirdagent\.exe/);
  assert.match(report, /EdgeAutoLaunch/);
  assert.doesNotMatch(report, /SpotifyDisabled/);
});
