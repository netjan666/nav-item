const express = require('express');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const multer = require('multer');
const db = require('../db');
const auth = require('./authMiddleware');
const router = express.Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

function all(sql, params = []) {
  return new Promise((resolve, reject) => db.all(sql, params, (e, r) => e ? reject(e) : resolve(r)));
}
function get(sql, params = []) {
  return new Promise((resolve, reject) => db.get(sql, params, (e, r) => e ? reject(e) : resolve(r)));
}
function run(sql, params = []) {
  return new Promise((resolve, reject) => db.run(sql, params, function (e) { e ? reject(e) : resolve(this); }));
}

async function loadAll() {
  const menus = await all('SELECT * FROM menus ORDER BY "order", id');
  const subs = await all('SELECT * FROM sub_menus ORDER BY "order", id');
  const cards = await all('SELECT * FROM cards ORDER BY "order", id');
  return { menus, subs, cards };
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------- 1. 导出 ----------
router.get('/export.json', auth, async (req, res) => {
  try {
    const { menus, subs, cards } = await loadAll();
    const data = {
      app: 'nav-item', version: 1, exported_at: new Date().toISOString(),
      menus: menus.map(m => ({
        name: m.name, order: m.order,
        cards: cards.filter(c => c.menu_id === m.id && !c.sub_menu_id)
          .map(c => ({ title: c.title, url: c.url, logo_url: c.logo_url || '', desc: c.desc || '', order: c.order, clicks: c.clicks || 0 })),
        sub_menus: subs.filter(s => s.parent_id === m.id).map(s => ({
          name: s.name, order: s.order,
          cards: cards.filter(c => c.sub_menu_id === s.id)
            .map(c => ({ title: c.title, url: c.url, logo_url: c.logo_url || '', desc: c.desc || '', order: c.order, clicks: c.clicks || 0 }))
        }))
      }))
    };
    res.setHeader('Content-Disposition', 'attachment; filename="nav-item-export.json"');
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/export.html', auth, async (req, res) => {
  try {
    const { menus, subs, cards } = await loadAll();
    const cardLine = c => `        <DT><A HREF="${esc(c.url)}" ADD_DATE="${Math.floor(Date.now() / 1000)}">${esc(c.title)}</A>\n`;
    let html = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n';
    for (const m of menus) {
      html += `    <DT><H3>${esc(m.name)}</H3>\n    <DL><p>\n`;
      for (const c of cards.filter(c => c.menu_id === m.id && !c.sub_menu_id)) html += cardLine(c);
      for (const s of subs.filter(s => s.parent_id === m.id)) {
        html += `        <DT><H3>${esc(s.name)}</H3>\n        <DL><p>\n`;
        for (const c of cards.filter(c => c.sub_menu_id === s.id)) html += '    ' + cardLine(c);
        html += '        </DL><p>\n';
      }
      html += '    </DL><p>\n';
    }
    html += '</DL><p>\n';
    res.setHeader('Content-Disposition', 'attachment; filename="nav-item-bookmarks.html"');
    res.type('text/html').send(html);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- 1. 导入 ----------
function parseBookmarks(html) {
  // 解析 Netscape 书签格式：H3 为文件夹，A 为链接，按 DL 嵌套建树
  const root = { name: null, cards: [], children: [] };
  const stack = [root];
  let pendingFolder = null;
  const tokenRe = /<DT>\s*<H3[^>]*>(.*?)<\/H3>|<DT>\s*<A\s+[^>]*HREF="([^"]*)"[^>]*>(.*?)<\/A>|<DL>|<\/DL>/gi;
  let m;
  const strip = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();
  while ((m = tokenRe.exec(html)) !== null) {
    const tok = m[0].toLowerCase();
    if (m[1] !== undefined) {
      pendingFolder = { name: strip(m[1]), cards: [], children: [] };
    } else if (m[2] !== undefined) {
      stack[stack.length - 1].cards.push({ title: strip(m[3]) || m[2], url: m[2].replace(/&amp;/g, '&') });
    } else if (tok.startsWith('<dl')) {
      if (pendingFolder) {
        stack[stack.length - 1].children.push(pendingFolder);
        stack.push(pendingFolder);
        pendingFolder = null;
      } else {
        stack.push(stack[stack.length - 1]);
      }
    } else if (tok.startsWith('</dl')) {
      if (stack.length > 1) stack.pop();
    }
  }
  return root;
}

async function importTree(tree, mode) {
  // mode: merge（同名分类合并）/ new（总是新建，名称加后缀避免混淆时仍同名新建）
  const existingUrls = new Set((await all('SELECT url FROM cards')).map(r => r.url.trim().toLowerCase()));
  let added = 0, skipped = 0, menusCreated = 0;
  async function ensureMenu(name) {
    if (mode === 'merge') {
      const row = await get('SELECT id FROM menus WHERE name = ?', [name]);
      if (row) return row.id;
    }
    const max = await get('SELECT COALESCE(MAX("order"),0) AS m FROM menus');
    const r = await run('INSERT INTO menus (name, "order") VALUES (?, ?)', [name, max.m + 1]);
    menusCreated++;
    return r.lastID;
  }
  async function ensureSub(parentId, name) {
    if (mode === 'merge') {
      const row = await get('SELECT id FROM sub_menus WHERE parent_id = ? AND name = ?', [parentId, name]);
      if (row) return row.id;
    }
    const max = await get('SELECT COALESCE(MAX("order"),0) AS m FROM sub_menus WHERE parent_id = ?', [parentId]);
    const r = await run('INSERT INTO sub_menus (parent_id, name, "order") VALUES (?, ?, ?)', [parentId, name, max.m + 1]);
    menusCreated++;
    return r.lastID;
  }
  async function addCards(cards, menuId, subId) {
    for (const c of cards || []) {
      if (!c.url || !c.title) { skipped++; continue; }
      try { const p = new URL(String(c.url).trim()); if (p.protocol !== 'http:' && p.protocol !== 'https:') { skipped++; continue; } }
      catch { skipped++; continue; }
      const key = String(c.url).trim().toLowerCase();
      if (existingUrls.has(key)) { skipped++; continue; }
      existingUrls.add(key);
      const cond = subId ? 'sub_menu_id = ?' : 'menu_id = ? AND sub_menu_id IS NULL';
      const max = await get(`SELECT COALESCE(MAX("order"),0) AS m FROM cards WHERE ${cond}`, [subId || menuId]);
      await run('INSERT INTO cards (menu_id, sub_menu_id, title, url, logo_url, desc, "order", clicks) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [menuId, subId || null, c.title, c.url, c.logo_url || '', c.desc || '', c.order ?? (max.m + 1), c.clicks || 0]);
      added++;
    }
  }
  // 顶层无分类的卡片进「导入」菜单
  if (tree.cards && tree.cards.length) {
    const mid = await ensureMenu('导入');
    await addCards(tree.cards, mid, null);
  }
  for (const menuNode of tree.children || tree.menus || []) {
    const mid = await ensureMenu(menuNode.name || '未命名');
    await addCards(menuNode.cards, mid, null);
    for (const subNode of menuNode.children || menuNode.sub_menus || []) {
      const sid = await ensureSub(mid, subNode.name || '未命名');
      await addCards(subNode.cards, mid, sid);
      // 更深层级拍平到该子菜单
      const flatten = async (node) => {
        for (const child of node.children || []) {
          await addCards(child.cards, mid, sid);
          await flatten(child);
        }
      };
      await flatten(subNode);
    }
  }
  return { added, skipped, menusCreated };
}

router.post('/import', auth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '未上传文件' });
    const mode = req.body.mode === 'new' ? 'new' : 'merge';
    const text = req.file.buffer.toString('utf8');
    let tree;
    if (text.trim().startsWith('{')) {
      const data = JSON.parse(text);
      tree = { cards: [], children: data.menus || [] };
    } else {
      tree = parseBookmarks(text);
    }
    const result = await importTree(tree, mode);
    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- 2. 死链检测 ----------
function isPrivateHost(hostname) {
  if (!hostname) return true;
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.internal')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  return false;
}

// 状态分类：ok 正常 / blocked 可达但被拦截或需登录（不算死链）/ dead 真死链 /
// server_error 服务器 5xx / weird 可达但响应异常（不算死链）/ private 内网 / invalid / skipped
const BLOCKED_CODES = [401, 403, 405, 406, 417, 429];
function classifyCode(code) {
  if (code >= 200 && code < 400) return 'ok';
  if (code === 404 || code === 410) return 'dead';
  if (code >= 500) return 'server_error';
  if (BLOCKED_CODES.includes(code) || (code >= 400 && code < 500)) return 'blocked';
  return 'weird';
}
function classifyError(e) {
  const code = e.code || '';
  if (code.startsWith('HPE_')) return { status: 'weird', detail: `响应解析异常 ${code}` };
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return { status: 'dead', detail: 'DNS 解析失败' };
  if (code === 'ECONNREFUSED') return { status: 'dead', detail: '连接被拒绝' };
  if (['ETIMEDOUT', 'ESOCKETTIMEDOUT'].includes(code)) return { status: 'dead', detail: '连接超时' };
  if (code === 'ECONNRESET') return { status: 'dead', detail: '连接被重置' };
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|DEPTH_ZERO|ERR_TLS/.test(code)) return { status: 'dead', detail: `证书错误 ${code}` };
  return { status: 'weird', detail: code || e.message };
}

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
};

function requestOnce(u, method, timeoutMs) {
  return new Promise(resolve => {
    const lib = u.protocol === 'https:' ? https : http;
    let settled = false;
    const done = v => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const req = lib.request(u, { method, timeout: timeoutMs, headers: BROWSER_HEADERS }, resp => {
      const code = resp.statusCode;
      const location = resp.headers.location;
      // 只读响应头，立即断开，不下载正文
      resp.destroy();
      req.destroy();
      done({ code, location });
    });
    const timer = setTimeout(() => { req.destroy(); done({ error: { code: 'ETIMEDOUT' } }); }, timeoutMs + 2000);
    req.on('timeout', () => { req.destroy(); done({ error: { code: 'ETIMEDOUT' } }); });
    req.on('error', e => done({ error: e }));
    req.end();
  });
}

async function checkUrl(urlStr, timeoutMs = 8000, redirects = 0) {
  let u;
  try { u = new URL(urlStr); } catch { return { status: 'invalid', detail: '网址格式无效' }; }
  if (!['http:', 'https:'].includes(u.protocol)) return { status: 'skipped', detail: '非 http(s) 链接' };
  if (isPrivateHost(u.hostname)) return { status: 'private', detail: '内网地址无法检测' };
  // 先 HEAD，被拒（403/405 等）再降级 GET 复核，避免误判
  let r = await requestOnce(u, 'HEAD', timeoutMs);
  if (r.error || BLOCKED_CODES.includes(r.code) || r.code === 404) {
    const g = await requestOnce(u, 'GET', timeoutMs);
    // GET 拿到明确状态码就以 GET 为准；GET 也报错则保留信息更明确的那个
    if (!g.error || r.error) r = g;
  }
  if (r.error) return classifyError(r.error);
  if ([301, 302, 303, 307, 308].includes(r.code) && r.location && redirects < 5) {
    let next;
    try { next = new URL(r.location, u).toString(); } catch { return { status: 'weird', detail: `重定向地址异常 HTTP ${r.code}` }; }
    return checkUrl(next, timeoutMs, redirects + 1);
  }
  return { status: classifyCode(r.code), detail: `HTTP ${r.code}` };
}

// 死链检测走后台任务 + 前端轮询进度，避免单个请求跑超过
// Cloudflare 约 100 秒被判 524（与批量抓图标同一模式）。任务只存内存。
const checkJobs = new Map();
router.post('/check-links', auth, async (req, res) => {
  try {
    for (const j of checkJobs.values()) {
      if (!j.finished) return res.json({ job_id: j.id, total: j.total, running: true });
    }
    const cards = await all(`SELECT c.id, c.title, c.url, m.name AS menu_name, s.name AS sub_name
      FROM cards c LEFT JOIN sub_menus s ON s.id = c.sub_menu_id LEFT JOIN menus m ON m.id = COALESCE(c.menu_id, s.parent_id)
      ORDER BY c.id`);
    const job = {
      id: Date.now().toString(36), total: cards.length, done: 0, finished: false,
      counts: { ok: 0, dead: 0, blocked: 0, server_error: 0, weird: 0, private: 0, invalid: 0, skipped: 0 },
      results: new Array(cards.length)
    };
    checkJobs.set(job.id, job);
    (async () => {
      let idx = 0;
      const workers = Array.from({ length: 10 }, async () => {
        while (idx < cards.length) {
          const i = idx++;
          const c = cards[i];
          let r;
          try { r = await checkUrl(c.url); }
          catch (e) { r = classifyError(e); }
          job.results[i] = { id: c.id, title: c.title, url: c.url, menu: c.sub_name ? `${c.menu_name || '未分类'} / ${c.sub_name}` : (c.menu_name || '未分类'), ...r };
          job.counts[r.status] = (job.counts[r.status] || 0) + 1;
          job.done++;
        }
      });
      await Promise.all(workers);
      job.finished = true;
      setTimeout(() => checkJobs.delete(job.id), 10 * 60 * 1000);
    })().catch(() => { job.finished = true; });
    res.json({ job_id: job.id, total: job.total });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/check-links/:id', auth, (req, res) => {
  const job = checkJobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: '任务不存在（可能已完成并过期，或服务重启过）' });
  // 未跑完只回进度，跑完才带全量结果，避免轮询时反复传大列表
  const { id, total, done, finished, counts } = job;
  res.json(finished ? { id, total, done, finished, counts, results: job.results } : { id, total, done, finished, counts });
});

// ---------- 4. 重复网址 ----------
router.get('/duplicates', auth, async (req, res) => {
  try {
    const cards = await all(`SELECT c.*, m.name AS menu_name, s.name AS sub_name
      FROM cards c LEFT JOIN sub_menus s ON s.id = c.sub_menu_id LEFT JOIN menus m ON m.id = COALESCE(c.menu_id, s.parent_id)
      ORDER BY c.id`);
    const groups = {};
    for (const c of cards) {
      const key = c.url.trim().toLowerCase().replace(/\/+$/, '');
      (groups[key] = groups[key] || []).push({
        id: c.id, title: c.title, url: c.url, clicks: c.clicks || 0,
        menu: c.sub_name ? `${c.menu_name || '未分类'} / ${c.sub_name}` : (c.menu_name || '未分类')
      });
    }
    res.json({ groups: Object.values(groups).filter(g => g.length > 1) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- 5. 自动抓图标 ----------
// 单张短超时快速失败；批量走后台任务 + 进度查询，避免一个请求跑超过
// Cloudflare 约 100 秒被判 524。
function fetchText(urlStr, timeoutMs = 6000, redirects = 0) {
  return new Promise(resolve => {
    let u;
    try { u = new URL(urlStr); } catch { return resolve({ error: 'badurl' }); }
    if (!/^https?:$/.test(u.protocol)) return resolve({ error: 'badurl' });
    if (isPrivateHost(u.hostname)) return resolve({ error: 'private' });
    const lib = u.protocol === 'https:' ? https : http;
    let done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const req = lib.request(u, { method: 'GET', timeout: timeoutMs, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept': 'text/html,*/*' } }, resp => {
      if ([301, 302, 303, 307, 308].includes(resp.statusCode) && resp.headers.location && redirects < 3) {
        resp.resume();
        return finish(fetchText(new URL(resp.headers.location, u).toString(), timeoutMs, redirects + 1));
      }
      if (resp.statusCode !== 200) {
        resp.resume();
        const blocked = [401, 403, 405, 406, 417, 429].includes(resp.statusCode);
        return finish({ error: blocked ? 'blocked' : 'http', status: resp.statusCode });
      }
      let data = '';
      resp.setEncoding('utf8');
      resp.on('data', chunk => { data += chunk; if (data.length > 200000) { req.destroy(); finish({ html: data, finalUrl: u.toString() }); } });
      resp.on('end', () => finish({ html: data, finalUrl: u.toString() }));
      resp.on('error', () => finish({ error: 'unreachable' }));
    });
    const timer = setTimeout(() => { req.destroy(); finish({ error: 'timeout' }); }, timeoutMs);
    req.on('timeout', () => { req.destroy(); finish({ error: 'timeout' }); });
    req.on('error', e => finish({ error: e.code === 'ENOTFOUND' ? 'dns' : 'unreachable', detail: e.code }));
    req.end();
  });
}

function headOk(urlStr, timeoutMs = 4000) {
  return new Promise(resolve => {
    let u;
    try { u = new URL(urlStr); } catch { return resolve(false); }
    if (isPrivateHost(u.hostname)) return resolve(false);
    const lib = u.protocol === 'https:' ? https : http;
    let done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const req = lib.request(u, { method: 'HEAD', timeout: timeoutMs, headers: { 'User-Agent': 'Mozilla/5.0 (nav-item favicon)' } }, resp => {
      resp.resume();
      finish(resp.statusCode >= 200 && resp.statusCode < 400);
    });
    const timer = setTimeout(() => { req.destroy(); finish(false); }, timeoutMs);
    req.on('timeout', () => { req.destroy(); finish(false); });
    req.on('error', () => finish(false));
    req.end();
  });
}

const FAVICON_REASONS = {
  badurl: '网址无效', private: '内网地址，服务器抓不到',
  timeout: '站点响应超时', blocked: '站点拦截了服务器请求',
  dns: '域名解析失败', unreachable: '站点连不上',
  http: '站点返回错误', 'no-icon': '站点没有图标'
};

async function findFavicon(urlStr) {
  let u;
  try { u = new URL(urlStr); } catch { return { error: 'badurl' }; }
  if (isPrivateHost(u.hostname)) return { error: 'private' };
  const page = await fetchText(urlStr);
  if (page.html) {
    const linkRe = /<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/gi;
    let m;
    while ((m = linkRe.exec(page.html)) !== null) {
      const href = m[0].match(/href=["']([^"']+)["']/i);
      if (href) {
        try { return { icon: new URL(href[1], page.finalUrl).toString() }; } catch { /* ignore */ }
      }
    }
  }
  // 页面抓不到或没声明图标时，试默认 /favicon.ico 并验证存在
  const fallback = u.origin + '/favicon.ico';
  if (await headOk(fallback)) return { icon: fallback };
  return { error: page.error && page.error !== 'http' ? page.error : 'no-icon', status: page.status };
}

router.post('/favicon', auth, async (req, res) => {
  try {
    const { url } = req.body || {};
    if (!url) return res.status(400).json({ error: 'url 不能为空' });
    const r = await findFavicon(url);
    if (!r.icon) return res.status(404).json({ error: '抓不到图标：' + (FAVICON_REASONS[r.error] || r.error) + (r.status ? `（HTTP ${r.status}）` : '') });
    res.json({ logo_url: r.icon });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 批量：后台任务，前端轮询进度。任务只存内存，重启即清。
const faviconJobs = new Map();
router.post('/favicon/batch', auth, async (req, res) => {
  try {
    for (const j of faviconJobs.values()) {
      if (!j.finished) return res.json({ job_id: j.id, total: j.total, running: true });
    }
    const cards = await all("SELECT id, url FROM cards WHERE (logo_url IS NULL OR logo_url = '') AND (custom_logo_path IS NULL OR custom_logo_path = '')");
    const job = { id: Date.now().toString(36), total: cards.length, done: 0, updated: 0, failed: 0, reasons: {}, finished: false };
    faviconJobs.set(job.id, job);
    (async () => {
      let idx = 0;
      const workers = Array.from({ length: 8 }, async () => {
        while (idx < cards.length) {
          const c = cards[idx++];
          try {
            const r = await findFavicon(c.url);
            if (r.icon) { await run('UPDATE cards SET logo_url = ? WHERE id = ?', [r.icon, c.id]); job.updated++; }
            else { job.failed++; const k = FAVICON_REASONS[r.error] || r.error; job.reasons[k] = (job.reasons[k] || 0) + 1; }
          } catch { job.failed++; }
          job.done++;
        }
      });
      await Promise.all(workers);
      job.finished = true;
      setTimeout(() => faviconJobs.delete(job.id), 10 * 60 * 1000);
    })();
    res.json({ job_id: job.id, total: job.total });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/favicon/batch/:id', auth, (req, res) => {
  const job = faviconJobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: '任务不存在（可能已完成并过期，或服务重启过）' });
  res.json(job);
});

// ---------- 8. 数据库备份/恢复 ----------
router.get('/backup', auth, (req, res) => {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  res.download(db.dbPath, `nav-backup-${stamp}.db`);
});

router.post('/restore', auth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '未上传文件' });
    const buf = req.file.buffer;
    if (buf.length < 100 || buf.toString('utf8', 0, 16) !== 'SQLite format 3\0') {
      return res.status(400).json({ error: '不是合法的 SQLite 数据库文件' });
    }
    const tmpPath = db.dbPath + '.restore-tmp';
    fs.writeFileSync(tmpPath, buf);
    // 校验必要表
    const sqlite3 = require('sqlite3').verbose();
    const ok = await new Promise(resolve => {
      const tmp = new sqlite3.Database(tmpPath, sqlite3.OPEN_READONLY, err => {
        if (err) return resolve(false);
        tmp.all("SELECT name FROM sqlite_master WHERE type='table'", (e, rows) => {
          tmp.close();
          if (e) return resolve(false);
          const names = rows.map(r => r.name);
          resolve(['menus', 'sub_menus', 'cards', 'users'].every(t => names.includes(t)));
        });
      });
    });
    if (!ok) {
      fs.unlinkSync(tmpPath);
      return res.status(400).json({ error: '数据库缺少必要表（menus/sub_menus/cards/users），已拒绝恢复' });
    }
    // 恢复前自动备份当前库
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const backupPath = path.join(path.dirname(db.dbPath), `nav-before-restore-${stamp}.db`);
    fs.copyFileSync(db.dbPath, backupPath);
    // 用 ATTACH 方式把数据拷进当前库，避免换文件导致连接失效
    await run(`ATTACH DATABASE '${tmpPath.replace(/'/g, "''")}' AS restore_db`);
    try {
      await run('BEGIN TRANSACTION');
      for (const t of ['cards', 'sub_menus', 'menus', 'users', 'ads']) {
        const exists = await get(`SELECT name FROM restore_db.sqlite_master WHERE type='table' AND name=?`, [t]);
        if (!exists) continue;
        const cols = (await all(`PRAGMA restore_db.table_info(${t})`)).map(r => r.name);
        const curCols = (await all(`PRAGMA main.table_info(${t})`)).map(r => r.name);
        const common = cols.filter(c => curCols.includes(c));
        await run(`DELETE FROM main.${t}`);
        await run(`INSERT INTO main.${t} (${common.map(c => `"${c}"`).join(',')}) SELECT ${common.map(c => `"${c}"`).join(',')} FROM restore_db.${t}`);
      }
      await run('COMMIT');
    } catch (e) {
      await run('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      await run('DETACH DATABASE restore_db').catch(() => {});
      fs.unlinkSync(tmpPath);
    }
    res.json({ ok: true, backup: path.basename(backupPath) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
