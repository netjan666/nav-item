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
      <table v-if="deadResults.length" class="tool-table">
        <thead><tr><th></th><th>标题</th><th>网址</th><th>分类</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="r in deadResults" :key="r.id">
            <td><input type="checkbox" :value="r.id" v-model="deadSelected" :disabled="r.status !== 'dead'" /></td>
            <td>{{ r.title }}</td>
            <td class="url-cell"><a :href="r.url" target="_blank">{{ r.url }}</a></td>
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
import { ref } from 'vue';
import { exportJson, exportHtml, importFile, checkLinks, getDuplicates, batchDeleteCards, batchFavicon, backupDb, restoreDb } from '../../api';

const importMode = ref('merge');
const importResult = ref('');
const checking = ref(false);
const checkSummary = ref('');
const deadResults = ref([]);
const deadSelected = ref([]);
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
  return { dead: '打不开 ' + r.detail, private: '内网地址无法检测', invalid: '网址无效', skipped: r.detail }[r.status] || r.detail;
}

async function doCheck() {
  checking.value = true;
  checkSummary.value = '';
  try {
    const res = await checkLinks();
    const all = res.data.results;
    deadResults.value = all.filter(r => r.status !== 'ok');
    deadSelected.value = deadResults.value.filter(r => r.status === 'dead').map(r => r.id);
    const ok = all.filter(r => r.status === 'ok').length;
    const dead = all.filter(r => r.status === 'dead').length;
    const priv = all.filter(r => r.status === 'private').length;
    checkSummary.value = `共 ${res.data.total} 张：正常 ${ok}，打不开 ${dead}，内网无法检测 ${priv}。`;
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
  try {
    const res = await batchFavicon();
    faviconResult.value = `共 ${res.data.total} 张没图标，补上 ${res.data.updated} 张，失败 ${res.data.failed} 张。`;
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
.badge.private { background: #fef3c7; color: #92400e; }
.badge.invalid, .badge.skipped { background: #e5e7eb; color: #374151; }
.dup-group { border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px; margin-bottom: 12px; }
.dup-url { font-weight: 600; color: #374151; word-break: break-all; }
</style>
