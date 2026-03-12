# Canvas Log

一个基于原生 Node.js 和文件系统存储的个人博客原型项目，按 `design/` 目录中的设计文档实现。

## 当前能力

- 前台首页分页、文章详情上下篇导航、标签页、搜索页、归档页
- 文件驱动的 Markdown 内容存储
- 后台登录、文章创建/编辑/删除
- 后台系统日志导出与访问统计可视化
- 后台管理员账户管理、改密
- 后台站点配置、SEO 设置与主题切换
- 后台表单 CSRF 防护与登录失败限流
- 后台图片上传接口与编辑器内 Markdown 插入
- 核心 JSON 存储的串行写入与原子落盘

## 目录结构

```text
src/           服务端、路由、控制器、视图
public/        静态资源
data/          文章、用户、日志、配置
design/        设计文档
```

## 运行要求

- Node.js 18+

## 本地启动

```bash
npm run dev
```

默认监听：

```text
http://localhost:3000
```

## 默认后台账户

```text
username: admin
password: admin123
```

登录入口：

```text
/admin/login
```

## 数据说明

- 文章索引：`data/posts/index.json`
- 文章正文：`data/posts/YYYY/MM/*.md`
- 管理员账户：`data/users/users.json`
- 会话数据：`data/users/sessions.json`
- 访问日志：`data/logs/access/*.log`
- 系统日志：`data/logs/system/*.log`

## 上传接口

接口：

```text
POST /api/upload
```

要求：

- 需要已登录后台
- 需要携带后台页面中的 CSRF token
- 默认支持 `jpeg/png/gif/webp`
- 默认大小限制 `5MB`

成功后返回：

```json
{
  "filename": "1741766400000-a1b2c3d4.png",
  "mimeType": "image/png",
  "size": 12345,
  "url": "/uploads/images/1741766400000-a1b2c3d4.png"
}
```

## 前台 API

- `GET /api/posts?page=1&limit=10`：分页返回已发布文章
- `GET /api/post/:id`：返回文章详情
- `GET /api/posts/tag/:tagName`：返回指定标签下的文章
- `GET /api/search?q=Node`：搜索文章（标题、正文、摘要、标签）
- `GET /api/archive`：返回按年月聚合的归档数据

## 管理 API

以下接口都需要后台登录态：

- `GET /api/admin/posts?q=keyword&status=draft`：返回后台文章列表
- `GET /api/admin/post/:id`：返回文章详情（含草稿）
- `POST /api/admin/post`：创建文章
- `PUT /api/admin/post/:id`：更新文章
- `DELETE /api/admin/post/:id`：删除文章
- `GET /api/admin/users`：返回管理员列表
- `GET /api/admin/user/:id`：返回管理员详情
- `POST /api/admin/user`：创建管理员
- `PUT /api/admin/user/:id`：更新管理员邮箱、角色或重置密码
- `DELETE /api/admin/user/:id`：删除管理员
- `GET /api/admin/analytics/summary`：返回统计摘要、热门内容、近 14 天趋势、状态码分布
- `GET /api/admin/analytics/visitors?limit=50&path=/post/&status=200`：返回访客访问记录
- `GET /api/admin/logs?date=2026-03-12&type=article_create`：返回系统日志列表
- `GET /api/admin/logs/export?date=2026-03-12&type=article_create`：导出系统日志 CSV
- `GET /api/admin/settings`：返回站点配置
- `PUT /api/admin/settings`：更新站点配置、SEO 和主题

文章管理 API 支持：

- `Content-Type: application/json`
- `Content-Type: application/x-www-form-urlencoded`
- `X-CSRF-Token` 请求头，或请求体内 `_csrf`

## 当前限制

- Markdown 解析器为项目内置实现，优先保证安全和基础语法覆盖
- 沙箱环境下可能无法直接绑定端口，需要在本机正常终端运行
