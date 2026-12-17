<template>
  <div class="tools-manage">
    <div class="tools-header"><h2 class="page-title">工具箱</h2></div>

    <section class="tool-card">
      <h3>导入 / 导出</h3>
      <div class="row">
        <button class="btn" @click="doExport('json')">导出 JSON</button>
        <button class="btn" @click="doExport('html')">导出浏览器书签 HTML</button>
      </div>
      <div class="row">
        <select v-model="importMode" class="input">
          <option value="merge">导入：同名分类合并</option>
          <option value="new">导入：总是新建分类</option>
        </select>
        <input type="file" ref="importInput" accept=".json,.html,.htm" @change="doImport" />
      </div>
      <p class="hint">支持本系统导出的 JSON 和浏览器书签 HTML；重复网址自动跳过。</p>
      <p v-if="importResult" class="result">{{ importResult }}</p>
    </section>

    <section class="tool-card">
      <h3>死链检测</h3>
      <div class="row">
        <button class="btn" :disabled="checking" @click="doCheck">{{ checking ? '检测中…' : '一键扫描全部网址' }}</button>
        <button v-if="deadResults.length" class="btn btn-danger" :disabled="!deadSelected.length" @click="deleteDead">
          删除选中 {{ deadSelected.length }} 张
        </button>
      </div>
      <p v-if="checkSummary" class="result">{{ checkSummary }}</p>
      <div v-if="deadResults.length" class="row">
        <button v-for="f in checkFilters" :key="f.value" class="btn btn-sm" :class="{ 'btn-filter-off': checkFilter !== f.value }" @click="checkFilter = f.value">
          {{ f.label }} {{ filterCount(f.value) }}
        </button>
      </div>
      <p v-if="deadResults.length" class="hint">默认只勾选真死链（DNS 失败/连接拒绝/404/410）；「被拦截/需登录」是站点活着但拒绝检测请求，不要删。</p>
      <table v-if="filteredResults.length" class="tool-table">
        <thead><tr><th></th><th>标题</th><th>网址</th><th>分类</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="r in filteredResults" :key="r.id">
            <td><input type="checkbox" :value="r.id" v-model="deadSelected" :disabled="!['dead', 'blocked', 'server_error', 'weird'].includes(r.status)" /></td>
            <td>{{ r.title }}</td>
            <td class="url-cell"><a :href="safeUrl(r.url)" target="_blank">{{ r.url }}</a></td>
            <td>{{ r.menu }}</td>
            <td><span :class="['badge', r.status]">{{ statusText(r) }}</span></td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="tool-card">
      <h3>重复网址检测</h3>
      <div class="row"><button class="btn" @click="loadDuplicates">扫描重复网址</button></div>
      <p v-if="dupLoaded && !dupGroups.length" class="result">没有重复网址。</p>
      <div v-for="(group, gi) in dupGroups" :key="gi" class="dup-group">
        <div class="dup-url">{{ group[0].url }}（{{ group.length }} 张）</div>
        <table class="tool-table">
          <tbody>
            <tr v-for="c in group" :key="c.id">
              <td>{{ c.title }}</td><td>{{ c.menu }}</td><td>点击 {{ c.clicks }}</td>
              <td><button class="btn btn-sm" @click="keepOne(group, c)">保留这张，删其余</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="tool-card">
      <h3>自动抓图标</h3>
      <div class="row">
        <button class="btn" :disabled="faviconBusy" @click="doBatchFavicon">{{ faviconBusy ? '抓取中…' : '给没图标的卡片批量补图标' }}</button>
      </div>
      <p v-if="faviconResult" class="result">{{ faviconResult }}</p>
    </section>

    <section class="tool-card">
      <h3>数据库备份 / 恢复</h3>
      <div class="row">
        <button class="btn" @click="doBackup">下载数据库备份</button>
        <input type="file" ref="restoreInput" accept=".db" @change="doRestore" />
      </div>
      <p class="hint">恢复会覆盖现有全部数据（菜单/卡片/用户），恢复前系统自动备份当前库到服务器 database 目录。</p>
      <p v-if="restoreResult" class="result">{{ restoreResult }}</p>
    </section>
  </div>
</template>

<script setup>
function safeUrl(u) { return /^https?:\/\//i.test(String(u || '').trim()) ? u : '#'; }
import { ref, computed } from 'vue';
import { exportJson, exportHtml, importFile, checkLinks, checkLinksStatus, getDuplicates, batchDeleteCards, batchFavicon, batchFaviconStatus, backupDb, restoreDb } from '../../api';

const importMode = ref('merge');
const importResult = ref('');
const checking = ref(false);
const checkSummary = ref('');
const deadResults = ref([]);
const deadSelected = ref([]);
const checkFilter = ref('all');
const checkFilters = [
  { value: 'all', label: '全部异常' },
  { value: 'dead', label: '真死链' },
  { value: 'blocked', label: '被拦截/需登录' },
  { value: 'server_error', label: '服务器错误' },
  { value: 'weird', label: '响应异常' },
  { value: 'other', label: '内网/其他' }
];
function filterCount(v) {
  if (v === 'all') return deadResults.value.length;
  if (v === 'other') return deadResults.value.filter(r => ['private', 'invalid', 'skipped'].includes(r.status)).length;
  return deadResults.value.filter(r => r.status === v).length;
}
const filteredResults = computed(() => {
  const order = { dead: 0, server_error: 1, blocked: 2, weird: 3, private: 4, invalid: 5, skipped: 6 };
  const list = checkFilter.value === 'all' ? deadResults.value
    : checkFilter.value === 'other' ? deadResults.value.filter(r => ['private', 'invalid', 'skipped'].includes(r.status))
    : deadResults.value.filter(r => r.status === checkFilter.value);
  return [...list].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
});
const dupGroups = ref([]);
const dupLoaded = ref(false);
const faviconBusy = ref(false);
const faviconResult = ref('');
const restoreResult = ref('');

function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function doExport(type) {
  const res = type === 'json' ? await exportJson() : await exportHtml();
  saveBlob(res.data, type === 'json' ? 'nav-item-export.json' : 'nav-item-bookmarks.html');
}

async function doImport(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const res = await importFile(file, importMode.value);
    importResult.value = `导入完成：新增 ${res.data.added} 张，跳过重复 ${res.data.skipped} 张，新建分类 ${res.data.menusCreated} 个。`;
  } catch (err) {
    importResult.value = '导入失败：' + (err.response?.data?.error || err.message);
  }
  e.target.value = '';
}

function statusText(r) {
  return {
    dead: '真死链 ' + r.detail,
    blocked: '可达·被拦截/需登录 ' + r.detail,
    server_error: '服务器错误 ' + r.detail,
    weird: '可达·响应异常 ' + r.detail,
    private: '内网地址无法检测', invalid: '网址无效', skipped: r.detail
  }[r.status] || r.detail;
}

async function doCheck() {
  checking.value = true;
  checkSummary.value = '检测中…';
  try {
    const res = await checkLinks();
    const jobId = res.data.job_id;
    // 后台任务 + 轮询进度，避免单个请求超时被 Cloudflare 判 524
    for (;;) {
      await new Promise(r => setTimeout(r, 2000));
      const st = await checkLinksStatus(jobId);
      const j = st.data;
      const c = j.counts || {};
      checkSummary.value = `检测中… ${j.done}/${j.total}，正常 ${c.ok || 0}，真死链 ${c.dead || 0}，被拦截/需登录 ${c.blocked || 0}，服务器错误 ${c.server_error || 0}，响应异常 ${c.weird || 0}，内网无法检测 ${c.private || 0}。`;
      if (j.finished) {
        const all = j.results || [];
        deadResults.value = all.filter(r => r.status !== 'ok');
        deadSelected.value = deadResults.value.filter(r => r.status === 'dead').map(r => r.id);
        checkSummary.value = `共 ${j.total} 张：正常 ${c.ok || 0}，真死链 ${c.dead || 0}，被拦截/需登录 ${c.blocked || 0}，服务器错误 ${c.server_error || 0}，响应异常 ${c.weird || 0}，内网无法检测 ${c.private || 0}。`;
        break;
      }
    }
  } catch (err) {
    checkSummary.value = '检测失败：' + (err.response?.data?.error || err.message);
  }
  checking.value = false;
}

async function deleteDead() {
  if (!confirm(`确定删除选中的 ${deadSelected.value.length} 张死链卡片？`)) return;
  await batchDeleteCards(deadSelected.value);
  deadResults.value = deadResults.value.filter(r => !deadSelected.value.includes(r.id));
  deadSelected.value = [];
}

async function loadDuplicates() {
  const res = await getDuplicates();
  dupGroups.value = res.data.groups;
  dupLoaded.value = true;
}

async function keepOne(group, keep) {
  const ids = group.filter(c => c.id !== keep.id).map(c => c.id);
  if (!confirm(`保留「${keep.title}」，删除其余 ${ids.length} 张？`)) return;
  await batchDeleteCards(ids);
  loadDuplicates();
}

async function doBatchFavicon() {
  faviconBusy.value = true;
  faviconResult.value = '抓取中…';
  try {
    const res = await batchFavicon();
    const jobId = res.data.job_id;
    // 后台任务 + 轮询进度，避免单个请求超时被 Cloudflare 判 524
    for (;;) {
      await new Promise(r => setTimeout(r, 2000));
      const st = await batchFaviconStatus(jobId);
      const j = st.data;
      faviconResult.value = `抓取中… ${j.done}/${j.total}，已补上 ${j.updated} 张，失败 ${j.failed} 张。`;
      if (j.finished) {
        const reasons = Object.entries(j.reasons || {}).map(([k, v]) => `${k} ${v}`).join('，');
        faviconResult.value = `完成：共 ${j.total} 张没图标，补上 ${j.updated} 张，失败 ${j.failed} 张${reasons ? '（' + reasons + '）' : ''}。`;
        break;
      }
    }
  } catch (err) {
    faviconResult.value = '失败：' + (err.response?.data?.error || err.message);
  }
  faviconBusy.value = false;
}

async function doBackup() {
  const res = await backupDb();
  saveBlob(res.data, 'nav-backup.db');
}

async function doRestore(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (!confirm('恢复会覆盖现有全部数据，确定继续？')) { e.target.value = ''; return; }
  try {
    const res = await restoreDb(file);
    restoreResult.value = `恢复成功。恢复前的库已自动备份为 ${res.data.backup}（服务器 database 目录）。请刷新页面。`;
  } catch (err) {
    restoreResult.value = '恢复失败：' + (err.response?.data?.error || err.message);
  }
  e.target.value = '';
}
</script>

<style scoped>
.tools-manage { max-width: 1200px; width: 95%; margin: 0 auto; }
.tools-header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); border-radius: 16px; padding: 24px; margin-bottom: 20px; color: #fff; text-align: center; }
.page-title { font-size: 1.5rem; margin: 0; }
.tool-card { background: #fff; border-radius: 16px; box-shadow: 0 4px 20px rgba(0,0,0,.08); padding: 20px 24px; margin-bottom: 20px; }
.tool-card h3 { margin: 0 0 14px; color: #374151; }
.row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.btn { padding: 9px 16px; border: none; border-radius: 8px; background: #399dff; color: #fff; cursor: pointer; font-weight: 500; }
.btn:disabled { opacity: .5; cursor: not-allowed; }
.btn-danger { background: #ef4444; }
.btn-sm { padding: 5px 10px; font-size: .85rem; }
.input { padding: 9px 12px; border-radius: 8px; border: 1px solid #d0d7e2; }
.hint { color: #6b7280; font-size: .85rem; }
.result { color: #047857; font-weight: 500; }
.tool-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
.tool-table th, .tool-table td { padding: 8px 10px; border-bottom: 1px solid #e5e7eb; text-align: left; font-size: .9rem; }
.url-cell { max-width: 380px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.badge { padding: 2px 8px; border-radius: 10px; font-size: .8rem; }
.badge.dead { background: #fee2e2; color: #b91c1c; }
.badge.blocked { background: #dbeafe; color: #1d4ed8; }
.badge.server_error { background: #ffedd5; color: #c2410c; }
.badge.weird { background: #ede9fe; color: #6d28d9; }
.btn-filter-off { background: #e5e7eb; color: #374151; }
.badge.private { background: #fef3c7; color: #92400e; }
.badge.invalid, .badge.skipped { background: #e5e7eb; color: #374151; }
.dup-group { border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px; margin-bottom: 12px; }
.dup-url { font-weight: 600; color: #374151; word-break: break-all; }
</style>
