# Nav-item - 个人专属导航站

> 基于 [eooce/Nav-Item](https://github.com/eooce/Nav-Item) 修改的**个人专用版本**，非通用发行版。

## 📌 与原版区别

本项目从 eooce/Nav-Item fork 而来，按个人使用习惯做了以下修改：

| 改动 | 说明 |
|------|------|
| 🗑️ **删除友情链接** | 前台首页按钮+弹窗、后台管理页面、后端路由(`/routes/friend.js`)、数据库表、API 全部移除 |
| 🗑️ **删除版权信息** | 前台底部「Copyright © 2025 Nav-Item / Powered by eooce」、后台底部版权一并移除 |
| 🖼️ **更换背景图** | 默认背景图替换为个人喜好的图片链接 |
| 🗄️ **内置数据库种子** | 仓库附带 `database/nav.db.default`，首次启动自动复制初始化，开箱即用无需重新配置 |
| 🧹 **清理不必要代码** | 移除了 `Home.vue` 中不再使用的 `handleLogoError` 等函数、清理了对应 CSS 样式 |

> ⚠️ 此版本不适用于通用分发，如需原始功能请使用上游项目 [eooce/Nav-Item](https://github.com/eooce/Nav-Item)。

---

## 🛠️ 技术栈

- Vue 3 + Node.js + SQLite 前后端分离架构

## ✨ 主要功能

### 前端功能
- 🏠 **首页导航**：美观的卡片式导航界面
- 🔍 **聚合搜索**：支持 Google、百度、Bing、GitHub、站内搜索
- 📱 **响应式设计**：完美适配桌面端和移动端
- 🎨 **现代化UI**：采用渐变背景和毛玻璃效果
- 📢 **广告位**：支持左右两侧广告位展示

### 后台管理功能
- 👤 **用户管理**：管理员登录、用户信息管理
- 📋 **栏目管理**：主菜单和子菜单的增删改查
- 🃏 **卡片管理**：导航卡片的增删改查
- 📢 **广告管理**：广告位的增删改查
- 📊 **数据统计**：登录时间、IP等统计信息

### 技术特性
- 🔐 **JWT认证**：安全的用户认证机制
- 🗄️ **SQLite数据库**：轻量级数据库，无需额外配置，内置种子文件自动初始化
- 📤 **文件上传**：支持图片上传功能
- 🔍 **搜索功能**：支持站内搜索和外部搜索
- 📱 **移动端适配**：完美的移动端体验

## 🏗️ 项目结构

```
nav-item/
├── app.js                 # 后端主入口文件
├── config.js             # 配置文件
├── db.js                 # 数据库初始化（含种子文件自动复制逻辑）
├── package.json          # 后端依赖配置
├── database/             # 数据库文件目录
│   ├── nav.db.default   # 数据库种子文件（首次启动自动复制为 nav.db）
│   └── nav.db           # 运行时数据库（自动生成）
├── routes/               # 后端路由
│   ├── auth.js          # 认证相关路由
│   ├── menu.js          # 菜单管理路由
│   ├── card.js          # 卡片管理路由
│   ├── ad.js            # 广告管理路由
│   └── upload.js        # 文件上传路由
├── uploads/              # 上传文件目录
│   └── default-favicon.png
├── web/                  # 前端项目目录
│    ├── package.json      # 前端依赖配置
│    ├── vite.config.mjs   # Vite配置文件
│    ├── index.html        # HTML入口文件
│    ├── public/           # 静态资源
│    │   ├── background.webp
│    │   ├── default-favicon.png
│    │   └── robots.txt
│    └── src/              # 前端源码
│        ├── main.js       # Vue应用入口
│        ├── router.js     # 路由配置
│        ├── api.js        # API接口封装
│        ├── App.vue       # 根组件
│        ├── components/   # 公共组件
│        │   ├── MenuBar.vue
│        │   └── CardGrid.vue
│        └── views/        # 页面组件
│            ├── Home.vue  # 首页
│            ├── Admin.vue # 后台管理
│            └── admin/    # 后台管理子页面
│                ├── MenuManage.vue
│                ├── CardManage.vue
│                ├── AdManage.vue
│                └── UserManage.vue
├── Dockerfile # Docker构建文件
```

## ⚙️ 环境变量及配置说明

### 环境变量
- `PORT`: 服务器端口号（默认: 3000）
- `ADMIN_USERNAME`: 管理员用户名（默认: admin）
- `ADMIN_PASSWORD`: 管理员密码（默认: 123456）

### 数据库初始化
系统使用 SQLite 数据库。首次启动时，如 `database/nav.db` 不存在，会自动从 `database/nav.db.default` 复制初始化，无需手动创建数据。

Docker 部署时请挂载 `/app/database` 目录实现数据持久化。

## 🚀 部署指南

### 源代码部署

#### 1. 克隆项目
```bash
git clone https://github.com/netjan666/nav-item.git
cd nav-item
```

#### 2. 安装后端依赖
```bash
npm install
```

#### 3. 构建前端
```bash
cd web && npm install && npm run build && cd ..
```

#### 4. 启动后端服务
```bash
npm start
```

#### 5. 访问应用
- 前端地址：http://localhost:3000
- 后台管理：http://localhost:3000/admin
- 默认管理员账号：admin / 123456

### Docker 部署

#### 构建镜像
```bash
docker build -t netjan666/nav-item .
```

#### 运行容器
```bash
docker run -d \
  --name nav-item \
  -p 3000:3000 \
  -v $(pwd)/database:/app/database \
  -v $(pwd)/uploads:/app/uploads \
  -e NODE_ENV=production \
  -e ADMIN_USERNAME=admin \
  -e ADMIN_PASSWORD=123456 \
  netjan666/nav-item
```

> 首次启动时 `database` 目录为空，系统会自动从内置种子文件初始化数据库。

## 📄 许可证

本项目基于 MIT 许可证 - 查看 [LICENSE](LICENSE) 文件了解详情

## 👨‍💻 上游作者

**eooce** - [GitHub](https://github.com/eooce) - [原始项目](https://github.com/eooce/Nav-Item)

---

⭐ 个人用版本，不对外提供技术支持。