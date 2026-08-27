# Gmail Bulk Sender

一个基于 Next.js 的 Gmail 批量邮件发送工具，支持：

- 通过已打开的 Chrome 连接 Gmail
- HTML 模板管理
- 模板附件
- Excel / CSV 收件人导入
- 批量发送
- 发送结果回写 Excel
- Vercel 部署

## 本地开发

```bash
npm install
npm run dev
```

打开 `http://localhost:3000`。

## 构建

```bash
npm run build
```

## Vercel 部署

这个项目已经整理为标准 Vercel 结构：

- 使用 `next build --webpack`
- 提供 `vercel.json`
- API 函数已按路由单独配置 `maxDuration`

### 部署方式

```bash
npx vercel login
npx vercel
```

或者直接关联 Git 仓库后自动部署。

### 认领临时部署

如果你拿到的是 temporary deployment，可以通过 Vercel 提供的 claim 链接把它转到你的账号下。

步骤：

1. 打开 Vercel 的 claim 链接
2. 登录你的 Vercel 账号
3. 点击确认认领
4. 认领后建议再把项目连接到 Git 仓库，方便后续自动部署

### 生产环境准备清单

- 检查 `vercel.json`
- 确认构建命令使用 `npm run build`
- 确认 API 路由的 `maxDuration` 没超过 Vercel 限制
- 复制 `.env.example` 为 `.env.local` 做本地扩展配置
- 认领临时部署或绑定 Git 仓库后再发正式版本

## 主要路由

- `/send` 发送中心
- `/templates` 模板管理
- `/recipients` 收件人
- `/records` 发送记录
- `/settings` 设置

## 说明

- 模板正文使用 HTML
- 系统模板默认内置，不能删除
- 附件可绑定到模板并在发送时自动带入
- Chrome 需要开启远程调试端口后才能连接
