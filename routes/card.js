const express = require('express');
const db = require('../db');
const auth = require('./authMiddleware');
const router = express.Router();

// 获取指定菜单的卡片
router.get('/:menuId', (req, res) => {
  const { subMenuId } = req.query;
  let query, params;
  
  if (subMenuId) {
    // 获取指定子菜单的卡片
    query = 'SELECT * FROM cards WHERE sub_menu_id = ? ORDER BY "order"';
    params = [subMenuId];
  } else {
    // 获取主菜单的卡片（不包含子菜单的卡片）
    query = 'SELECT * FROM cards WHERE menu_id = ? AND sub_menu_id IS NULL ORDER BY "order"';
    params = [req.params.menuId];
  }
  
  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({error: err.message});
    rows.forEach(card => {
      if (!card.custom_logo_path) {
        card.display_logo = card.logo_url || (card.url.replace(/\/+$/, '') + '/favicon.ico');
      } else {
        card.display_logo = '/uploads/' + card.custom_logo_path;
      }
    });
    res.json(rows);
  });
});

// 新增、修改、删除卡片需认证
router.post('/', auth, (req, res) => {
  const { menu_id, sub_menu_id, title, url, logo_url, custom_logo_path, desc, order } = req.body;
  db.run('INSERT INTO cards (menu_id, sub_menu_id, title, url, logo_url, custom_logo_path, desc, "order") VALUES (?, ?, ?, ?, ?, ?, ?, ?)', 
    [menu_id, sub_menu_id || null, title, url, logo_url, custom_logo_path, desc, order || 0], function(err) {
    if (err) return res.status(500).json({error: err.message});
    res.json({ id: this.lastID });
  });
});

router.put('/:id', auth, (req, res) => {
  const { menu_id, sub_menu_id, title, url, logo_url, custom_logo_path, desc, order } = req.body;
  db.run('UPDATE cards SET menu_id=?, sub_menu_id=?, title=?, url=?, logo_url=?, custom_logo_path=?, desc=?, "order"=? WHERE id=?', 
    [menu_id, sub_menu_id || null, title, url, logo_url, custom_logo_path, desc, order || 0, req.params.id], function(err) {
    if (err) return res.status(500).json({error: err.message});
    res.json({ changed: this.changes });
  });
});

router.delete('/:id', auth, (req, res) => {
  db.run('DELETE FROM cards WHERE id=?', [req.params.id], function(err) {
    if (err) return res.status(500).json({error: err.message});
    res.json({ deleted: this.changes });
  });
});

// 批量移动卡片到目标分类
router.post('/batch-move', auth, (req, res) => {
  const { ids, menu_id, sub_menu_id } = req.body || {};
  const idList = Array.isArray(ids) ? [...new Set(ids.map(Number).filter(Number.isInteger))] : [];
  if (!idList.length) return res.status(400).json({ error: 'ids 不能为空' });
  if (!menu_id) return res.status(400).json({ error: 'menu_id 不能为空' });
  db.get('SELECT id FROM menus WHERE id = ?', [menu_id], (err, menu) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!menu) return res.status(400).json({ error: '目标主菜单不存在' });
    const doMove = () => {
      const ph = idList.map(() => '?').join(',');
      const targetCond = sub_menu_id ? 'sub_menu_id = ?' : 'menu_id = ? AND sub_menu_id IS NULL';
      const targetParams = sub_menu_id ? [sub_menu_id] : [menu_id];
      db.get(`SELECT COALESCE(MAX("order"), 0) AS maxOrder FROM cards WHERE ${targetCond}`, targetParams, (err2, row) => {
        if (err2) return res.status(500).json({ error: err2.message });
        db.all(`SELECT id FROM cards WHERE id IN (${ph}) ORDER BY "order", id`, idList, (err3, rows) => {
          if (err3) return res.status(500).json({ error: err3.message });
          let done = 0, failed = null;
          db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            rows.forEach((r, i) => {
              db.run('UPDATE cards SET menu_id = ?, sub_menu_id = ?, "order" = ? WHERE id = ?',
                [menu_id, sub_menu_id || null, row.maxOrder + i + 1, r.id], function (e) {
                  if (e && !failed) failed = e;
                  done += this.changes || 0;
                });
            });
            db.run('COMMIT', (e) => {
              if (failed || e) return res.status(500).json({ error: (failed || e).message });
              res.json({ moved: done });
            });
          });
        });
      });
    };
    if (sub_menu_id) {
      db.get('SELECT id, parent_id FROM sub_menus WHERE id = ?', [sub_menu_id], (err4, sub) => {
        if (err4) return res.status(500).json({ error: err4.message });
        if (!sub) return res.status(400).json({ error: '目标子菜单不存在' });
        if (Number(sub.parent_id) !== Number(menu_id)) return res.status(400).json({ error: '子菜单不属于所选主菜单' });
        doMove();
      });
    } else {
      doMove();
    }
  });
});

// 批量删除卡片
router.post('/batch-delete', auth, (req, res) => {
  const { ids } = req.body || {};
  const idList = Array.isArray(ids) ? [...new Set(ids.map(Number).filter(Number.isInteger))] : [];
  if (!idList.length) return res.status(400).json({ error: 'ids 不能为空' });
  const ph = idList.map(() => '?').join(',');
  db.run(`DELETE FROM cards WHERE id IN (${ph})`, idList, function (err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ deleted: this.changes });
  });
});

module.exports = router; 