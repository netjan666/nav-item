require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// JWT 密钥：优先环境变量；未设则随机生成并持久化到数据目录（600），重启不失效
function loadJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const dir = path.join(__dirname, 'database');
  const file = path.join(dir, '.jwt-secret');
  try {
    if (fs.existsSync(file)) {
      const s = fs.readFileSync(file, 'utf8').trim();
      if (s) return s;
    }
    fs.mkdirSync(dir, { recursive: true });
    const secret = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, secret, { mode: 0o600 });
    console.log('未设 JWT_SECRET，已随机生成并保存到 database/.jwt-secret');
    return secret;
  } catch (e) {
    console.warn('无法持久化 JWT 密钥，本次启动使用临时随机密钥:', e.message);
    return crypto.randomBytes(48).toString('hex');
  }
}

module.exports = {
  admin: {
    username: process.env.ADMIN_USERNAME || 'admin',
    // 未设 ADMIN_PASSWORD 时为 null，db.js 首次建号时随机生成并打印日志一次
    password: process.env.ADMIN_PASSWORD || null
  },
  server: {
    port: process.env.PORT || 3000,
    jwtSecret: loadJwtSecret()
  }
};
