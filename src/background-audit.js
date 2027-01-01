(() => {
  'use strict';
  const api = window.voldenaAPI;
  const byId = id => document.getElementById(id);
  const node = (tag, text, className = '') => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  };

  const labels = {
    browser: 'Tarayıcı arka plan', tray: 'Tepsi + güvenli çıkış',
    'window-only': 'Yalnızca pencere', wallpaper: 'Resmî durdurma', unsupported: 'Destek dışı'
  };
  const cache = new Map();
  const pending = new Map();
  function label(badge) {
    const category = badge.dataset.policy;
    const normalOnly = !byId('setting-tray').checked && ['browser', 'tray'].includes(category);
    badge.textContent = normalOnly ? labels['window-only'] : labels[category] || 'Politika alınamadı';
  }

  // Group synchronous picker renders into batches within the IPC limit.
  async function resolvePolicies() {
    const batch = [...pending];
    pending.clear();
    for (let i = 0; i < batch.length; i += 500) {
      const group = batch.slice(i, i + 500);
      let policies = {};
      try {
        ({policies} = await api.getClosePolicies(group.map(([name]) => name)));
      } catch { /* Keep the list usable if policy lookup fails. */ }
      for (const [name, badges] of group) {
        const category = policies[name]?.category;
        if (category) cache.set(name, category);
        for (const badge of badges) {
          badge.dataset.policy = category || '';
          label(badge);
        }
      }
    }
  }

  window.closeBadges = {
    add(host, name, policy) {
      const badge = node('span', '…', 'close-policy');
      (host.querySelector('.picker-item-text') || host).append(badge);
      const category = policy?.category || cache.get(name);
      if (category) {
        badge.dataset.policy = category;
        label(badge);
      } else {
        if (!pending.size) queueMicrotask(resolvePolicies);
        if (!pending.has(name)) pending.set(name, []);
        pending.get(name).push(badge);
      }
    },
    refresh() { document.querySelectorAll('.close-policy[data-policy]').forEach(label); }
  };

  const nav = document.querySelector('[data-tab="background-audit"]');
  const search = byId('audit-search');
  const sort = byId('audit-sort');
  const byName = new Intl.Collator('tr', {numeric: true, sensitivity: 'base'});
  const status = byId('audit-status');
  const folder = byId('audit-folder');
  const filters = byId('audit-filters');
  const list = byId('audit-list');
  const locked = app => app.isProtected || app.isLauncher || app.isGame;
  const views = [
    ['Tümü', () => true],
    ['Kapatılabilir arka plan', app => app.classification === 'background-closeable'],
    ['İncelenmesi gereken (destek dışı)', app => app.classification === 'background-unsupported'],
    ['Başlangıçta açılanlar', app => app.startsWithWindows],
    ['Korumalı / Başlatıcı / Oyun', locked]
  ];
  let audit, busy = false, view = 0;
  const number = value => value.toLocaleString('tr-TR', {maximumFractionDigits: 1});

  function action(button, run) {
    button.onclick = async () => {
      if (busy) return;
      busy = true;
      const panel = byId('tab-background-audit');
      panel.setAttribute('aria-busy', 'true');
      search.readOnly = true;
      sort.disabled = true;
      panel.querySelectorAll('button').forEach(item => item.disabled = true);
      status.textContent = 'İşlem sürüyor…';
      try {
        status.textContent = await run();
      } catch (error) {
        status.textContent = 'İşlem tamamlanamadı. ' + error.message;
      } finally {
        busy = false;
        panel.removeAttribute('aria-busy');
        search.readOnly = false;
        sort.disabled = false;
        panel.querySelectorAll('button').forEach(item => item.disabled = false);
      }
    };
    return button;
  }

  async function addToList(app, protect) {
    const current = protect ? await api.getProtectedApps() : (await api.getSettings()).defaultCloseTargets || [];
    if (!current.some(item => item.toLowerCase() === app.name.toLowerCase())) {
      const updated = [...current, app.name];
      if (protect) await api.updateProtectedApps(updated);
      else await api.updateSettings({defaultCloseTargets: updated});
    }
    if (protect) {
      if (app.classification === 'background-closeable') audit.summary.backgroundCloseableCount--;
      if (app.classification === 'background-unsupported') audit.summary.backgroundUnsupportedCount--;
      app.isProtected = true;
      app.classification = 'protected';
      window.dispatchEvent(new Event('protected-apps-changed'));
    } else app.inGameCloseList = true;
    render();
    return app.name + (protect ? ' korumaya alındı.' : ' toplu listeye eklendi.');
  }

  function appRow(app) {
    const row = node('div', '', 'audit-row');
    if (app.exe || !app.startupOnly) row.dataset.appExe = app.exe || app.name;
    const info = node('div', '', 'audit-info');
    const uptime = app.uptimeMinutes == null ? 'Süre bilinmiyor' : number(app.uptimeMinutes) + ' dk';
    const details = app.closed ? 'Kapatıldı' : app.startupOnly ? app.exe || 'Başlangıç kaydı' :
      [app.backgroundOnly ? 'Arka planda' : 'Pencereli', app.instanceCount + ' süreç',
        number(app.totalMemoryMb) + ' MB', uptime].join(' · ');
    info.append(node('strong', app.name), node('small', details));
    const tags = node('div', '', 'audit-tags');
    if (app.startsWithWindows) tags.append(node('span', 'Başlangıçta açılır'));
    if (app.isProtected) tags.append(node('span', 'Korumalı'));
    if (app.isLauncher) tags.append(node('span', 'Başlatıcı'));
    if (app.isGame) tags.append(node('span', 'Oyun'));
    if (app.inGameCloseList) tags.append(node('span', 'Toplu listede'));
    if (!app.startupOnly || app.exe) window.closeBadges.add(tags, app.exe || app.name, app.closePolicy);
    info.append(tags);
    const entries = app.startupOnly ? [app] : app.startupItems || [];
    if (entries.length) {
      const details = node('details', '', 'audit-startup');
      details.append(node('summary', 'Başlangıç kaynağı'));
      for (const entry of entries) {
        const source = entry.source === 'startup-folder' ? 'Başlangıç klasörü' : 'Kayıt Defteri';
        const scope = entry.scope === 'user' ? 'Bu kullanıcı' : 'Tüm kullanıcılar';
        details.append(node('small', [entry.name, source, scope].join(' · ')));
      }
      info.append(details);
    }
    row.append(info);
    if (!locked(app) && !app.startupOnly && !app.closed) {
      const button = (text, run) => row.append(action(node('button', text, 'btn btn-secondary'), run));
      if (app.closePolicy?.supported) {
        button('Kapat', async () => {
          const result = await api.closeSingleApp(app.name);
          if (result.success) {
            app.closed = true;
            if (app.backgroundOnly) {
              audit.summary.backgroundOnlyCount--;
              audit.summary.backgroundCloseableCount--;
              audit.summary.backgroundMemoryMb = Math.max(0, audit.summary.backgroundMemoryMb - app.totalMemoryMb);
            }
            app.classification = 'closed';
            render();
          }
          return result.message;
        });
        if (!app.inGameCloseList) button('Toplu Listeye Ekle', () => addToList(app, false));
      }
      button('Korumaya Al', () => addToList(app, true));
    }
    return row;
  }

  function render() {
    if (!audit) return;
    const s = audit.summary;
    const cards = [['Arka planda', s.backgroundOnlyCount], ['RAM (MB)', s.backgroundMemoryMb],
      ['Kapatılabilir', s.backgroundCloseableCount], ['İncelenecek', s.backgroundUnsupportedCount],
      ['Etkin başlangıç', s.startupEnabledCount]];
    byId('audit-summary').replaceChildren(...cards.map(([title, value]) => {
      const card = node('div', title);
      card.append(node('strong', number(value)));
      return card;
    }));
    const apps = audit.apps.filter(app => !app.isSystem);
    const running = new Set(audit.apps.map(app => app.name.toLowerCase()));
    for (const entry of audit.startupEntries) {
      if (entry.enabled && !running.has(entry.exe?.toLowerCase())) {
        apps.push({...entry, startupOnly: true, startsWithWindows: true});
      }
    }
    const query = search.value.trim().toLowerCase();
    const matches = apps.filter(views[view][1]).filter(app =>
      [app.name, app.exe, ...(app.startupItems || []).map(item => item.name)]
        .some(value => value?.toLowerCase().includes(query)));
    const key = sort.value;
    if (key === 'name') {
      matches.sort((a, b) => byName.compare(a.name, b.name));
    } else if (key) {
      const metric = app => app.closed ? -1 : (app[key] ?? -1);
      matches.sort((a, b) => metric(b) - metric(a));
    }
    const memory = matches.reduce((sum, app) => sum + (app.closed ? 0 : app.totalMemoryMb || 0), 0);
    byId('audit-count').textContent = matches.length + ' sonuç · ' + number(memory) + ' MB RAM';
    list.replaceChildren(...matches.map(appRow));
    if (!matches.length) list.textContent = 'Bu görünümde eşleşen uygulama yok.';
  }

  views.forEach(([title], index) => {
    const button = node('button', title);
    button.setAttribute('aria-pressed', String(index === view));
    button.onclick = () => {
      filters.children[view].setAttribute('aria-pressed', 'false');
      view = index;
      button.setAttribute('aria-pressed', 'true');
      render();
    };
    filters.append(button);
  });
  sort.onchange = render;
  byId('audit-reset').onclick = () => {
    search.value = '';
    sort.value = '';
    filters.firstElementChild.click();
    search.focus();
  };
  search.oninput = () => { if (!busy) render(); };
  const refresh = action(byId('audit-refresh'), async () => {
    audit = await api.getBackgroundAudit();
    render();
    return 'Son tarama · ' + new Date(audit.generatedAt).toLocaleTimeString('tr-TR');
  });
  nav.addEventListener('click', () => refresh.click(), {once: true});
  nav.onkeydown = event => {
    if (['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      nav.click();
    }
  };
  action(byId('audit-copy'), async () => {
    const result = await api.copyBackgroundAudit();
    return result.success ? 'Rapor panoya kopyalandı.' : result.message || 'Rapor kopyalanamadı.';
  });
  action(byId('audit-save'), async () => {
    const result = await api.exportBackgroundAudit();
    if (!result.success) return result.message || 'Rapor kaydedilemedi.';
    folder.hidden = false;
    action(folder, async () => await api.showItemInFolder(result.path) ? 'Klasör açıldı.' : 'Dosya bulunamadı.');
    return 'background-audit.txt kaydedildi.';
  });
  action(byId('audit-settings'), async () => {
    const result = await api.openWindowsStartupSettings();
    return result.success ? 'Başlangıç ayarları açıldı.' : result.message || 'Ayarlar açılamadı.';
  });
})();
