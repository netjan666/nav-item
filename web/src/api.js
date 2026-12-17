import axios from 'axios';
const BASE = '/api';

export const login = (username, password) => axios.post(`${BASE}/login`, { username, password });

function authHeaders() {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// 菜单相关API
export const getMenus = () => axios.get(`${BASE}/menus`);
export const addMenu = (data) => axios.post(`${BASE}/menus`, data, { headers: authHeaders() });
export const updateMenu = (id, data) => axios.put(`${BASE}/menus/${id}`, data, { headers: authHeaders() });
export const deleteMenu = (id) => axios.delete(`${BASE}/menus/${id}`, { headers: authHeaders() });

// 子菜单相关API
export const getSubMenus = (menuId) => axios.get(`${BASE}/menus/${menuId}/submenus`);
export const addSubMenu = (menuId, data) => axios.post(`${BASE}/menus/${menuId}/submenus`, data, { headers: authHeaders() });
export const updateSubMenu = (id, data) => axios.put(`${BASE}/menus/submenus/${id}`, data, { headers: authHeaders() });
export const deleteSubMenu = (id) => axios.delete(`${BASE}/menus/submenus/${id}`, { headers: authHeaders() });

// 卡片相关API
export const getCards = (menuId, subMenuId = null) => {
  const params = subMenuId ? { subMenuId } : {};
  return axios.get(`${BASE}/cards/${menuId}`, { params });
};
export const addCard = (data) => axios.post(`${BASE}/cards`, data, { headers: authHeaders() });
export const updateCard = (id, data) => axios.put(`${BASE}/cards/${id}`, data, { headers: authHeaders() });
export const deleteCard = (id) => axios.delete(`${BASE}/cards/${id}`, { headers: authHeaders() });
export const batchMoveCards = (data) => axios.post(`${BASE}/cards/batch-move`, data, { headers: authHeaders() });
export const batchDeleteCards = (ids) => axios.post(`${BASE}/cards/batch-delete`, { ids }, { headers: authHeaders() });

export const uploadLogo = (file) => {
  const formData = new FormData();
  formData.append('logo', file);
  return axios.post(`${BASE}/upload`, formData, { headers: { ...authHeaders(), 'Content-Type': 'multipart/form-data' } });
};

// 广告API
export const getAds = () => axios.get(`${BASE}/ads`);
export const addAd = (data) => axios.post(`${BASE}/ads`, data, { headers: authHeaders() });
export const updateAd = (id, data) => axios.put(`${BASE}/ads/${id}`, data, { headers: authHeaders() });
export const deleteAd = (id) => axios.delete(`${BASE}/ads/${id}`, { headers: authHeaders() });



// 用户API
export const getUserProfile = () => axios.get(`${BASE}/users/profile`, { headers: authHeaders() });
export const changePassword = (oldPassword, newPassword) => axios.put(`${BASE}/users/password`, { oldPassword, newPassword }, { headers: authHeaders() });
export const getUsers = () => axios.get(`${BASE}/users`, { headers: authHeaders() }); 
// 工具（导入导出/死链/重复/图标/备份）
export const exportJson = () => axios.get(`${BASE}/tools/export.json`, { headers: authHeaders(), responseType: 'blob' });
export const exportHtml = () => axios.get(`${BASE}/tools/export.html`, { headers: authHeaders(), responseType: 'blob' });
export const importFile = (file, mode) => {
  const fd = new FormData(); fd.append('file', file); fd.append('mode', mode);
  return axios.post(`${BASE}/tools/import`, fd, { headers: { ...authHeaders(), 'Content-Type': 'multipart/form-data' } });
};
export const checkLinks = () => axios.post(`${BASE}/tools/check-links`, {}, { headers: authHeaders(), timeout: 20000 });
export const checkLinksStatus = (id) => axios.get(`${BASE}/tools/check-links/${id}`, { headers: authHeaders(), timeout: 30000 });
export const getDuplicates = () => axios.get(`${BASE}/tools/duplicates`, { headers: authHeaders() });
export const fetchFavicon = (url) => axios.post(`${BASE}/tools/favicon`, { url }, { headers: authHeaders(), timeout: 20000 });
export const batchFavicon = () => axios.post(`${BASE}/tools/favicon/batch`, {}, { headers: authHeaders(), timeout: 20000 });
export const batchFaviconStatus = (id) => axios.get(`${BASE}/tools/favicon/batch/${id}`, { headers: authHeaders(), timeout: 30000 });
export const backupDb = () => axios.get(`${BASE}/tools/backup`, { headers: authHeaders(), responseType: 'blob' });
export const restoreDb = (file) => {
  const fd = new FormData(); fd.append('file', file);
  return axios.post(`${BASE}/tools/restore`, fd, { headers: { ...authHeaders(), 'Content-Type': 'multipart/form-data' } });
};
export const batchOrderCards = (items) => axios.post(`${BASE}/cards/batch-order`, { items }, { headers: authHeaders() });
export const batchOrderMenus = (type, items) => axios.post(`${BASE}/menus/batch-order`, { type, items }, { headers: authHeaders() });
export const searchCards = (q) => axios.get(`${BASE}/cards/search/all`, { params: { q } });
export const clickCard = (id) => {
  try { navigator.sendBeacon(`${BASE}/cards/${id}/click`); } catch { axios.post(`${BASE}/cards/${id}/click`).catch(() => {}); }
};
