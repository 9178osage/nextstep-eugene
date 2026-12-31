# NextStep Eugene

[Open the app](https://nextstep-eugene.vercel.app) · [Run locally](#run-locally) · [中文指南](#中文指南) · [MIT license](LICENSE)

Find food, shelter, showers, health care and other services in Eugene and Springfield, Oregon. NextStep Eugene shows hours in Pacific time and helps people plan their next steps. It runs in a mobile browser without an account. After the first online visit, the three public pages can work offline.

| Get Help | My Plan | Info & Offline |
| --- | --- | --- |
| ![Filters and a library listing with its hours](docs/screenshots/get-help.png) | ![A personal checklist with links to nearby services](docs/screenshots/my-plan.png) | ![Offline readiness, saved places and pending reports](docs/screenshots/info.png) |

## Run locally

The app needs Node.js 20.9 or later. For the full test suite, use Node.js `^22.22.2`, `^24.15.0` or `>=26` with npm.

```sh
git clone https://github.com/9178osage/nextstep-eugene.git
cd nextstep-eugene
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/). With no configuration, the app reads [15 local listings](src/data/resources.json). Edits and reports stay in your browser. To try moderation, submit a report and open [the local admin page](http://localhost:3000/admin) in the same browser. The development demo passcode is `eugene-demo`.

### Test your changes

- Run `npm run check` for strict TypeScript checks, ESLint, unit tests and property tests.
- For browser tests, stop the dev server, run `npx playwright install chromium`, then `npm run build && npm run test:e2e` in local mode.
- To check offline support, run `npm start` after building. Visit **Info** and wait for **Ready to use offline**. Go offline in browser developer tools, reload, and try all three pages.

### Connect your own Supabase project

1. Run [the database schema](supabase/schema.sql) in your project's SQL Editor. Copy [.env.example](.env.example) to `.env.local` and fill in the project URL, public key and server secret using the comments in the template.
2. Generate a unique `ADMIN_PASSCODE` with at least 12 characters after trimming. Control characters disable production admin. Use a password manager and keep the server settings private.
3. For a new database, run `npm run seed:supabase`. The importer replaces matching IDs. Back up any changes before repeating an import.
4. Restart the dev server or rebuild the app. Use a Node.js host with HTTPS and set the same environment variables there. Plans and display preferences stay on each device. Reports sent to your project appear under **Admin → Reports**.

**Upgrading an existing project** requires applying [schema.sql](supabase/schema.sql) before the new app starts. Skip the seed step. The schema checks existing website and source links for HTTP or HTTPS and adds the server-only admin counter. If that counter is unavailable, cloud admin requests fail closed. Use an HTTPS Supabase origin. HTTP is accepted only for loopback development.

Five consecutive failed attempts within the cooldown period block the shared admin account for 30 seconds. Local mode counts attempts per server process. Supabase shares the counter across instances. Anonymous submissions share 60 slots per project, with one slot restored per minute. No IP addresses or device IDs are used. A full queue of 50 can sync in one burst. A throttled report keeps its ID and retries after a minute while the app is visible.

### Contribute

For a listing correction, check the provider's public source and use **Report a problem** in the app. For a code change, open a pull request and include how you tested it. Keep names, contact details, credentials and private feedback out of issues and pull requests. The [hours engine](src/lib/hoursEngine.ts) and [test suite](tests) cover overnight hours, seasonal services and calendar exceptions.

## 中文指南

[打开正式网站](https://nextstep-eugene.vercel.app) · [我的计划](https://nextstep-eugene.vercel.app/plan) · [离线与安装说明](https://nextstep-eugene.vercel.app/info)

面向俄勒冈州 Eugene、Springfield 及 Lane County 居民的移动优先 PWA。公共页面使用美式英语，无需账户。应用随包提供 15 条地点记录，覆盖 8 个类别。

| 路径 | 用途 |
| --- | --- |
| [Get Help](http://localhost:3000/) | 按需要和开放状态找地点，查看服务限制、拨号、查路线、反馈问题 |
| [My Plan](http://localhost:3000/plan) | 分三个阶段完成 12 个步骤，按步骤查找服务 |
| [Info & Offline](http://localhost:3000/info) | 检查离线就绪状态和待发数量，建议新地点、安装或清除数据 |
| [Admin](http://localhost:3000/admin) | 用口令维护地点、核实信息、发布或下架、审核反馈 |

## 零配置运行

从项目根目录执行以下命令。应用需要 Node.js 20.9 或以上。完整测试需要 Node.js `^22.22.2`、`^24.15.0` 或 `>=26`，本项目使用 Node.js 26.13.0 和 npm 11。

```sh
npm install
npm run dev
```

打开 [localhost:3000](http://localhost:3000/)。无需创建环境文件。开发环境未设置管理口令时，`/admin` 显示演示口令 `eugene-demo`。可在同一浏览器提交反馈、进入后台审核，再回到首页查看修改。开发服务器只用于本地调试，开发模式会注销 Service Worker。

在本地模式中，资源来自 [resources.json](src/data/resources.json) 和当前浏览器的修改。反馈即使离线也会直接写入本地收件箱。其他设备看不到这些记录。切换到云端模式不会上传已有的本地收件箱或地点修改。

计划进度和显示偏好只保存在浏览器里。反馈只填写地点信息，请勿填写个人资料。浏览器可能清理存储，写入失败时内存里的更改可能随页面关闭而丢失。共用设备用完后请退出后台，并按需在 Info 页清除数据。这会删除本机的待发反馈和离线文件，已提交到云端的内容不受影响。

## 测试离线使用与安装

先停止开发服务器，使用生产构建。目标浏览器为 Android Chrome 111+ 和 iOS Safari 16.4+。

```sh
npm run build && npm start
```

1. 在同一个浏览器里在线打开首页，再进 Info，等到 **Ready to use offline**。Service Worker 需要 HTTPS 或 localhost。第一次打开时必须联网。
2. 在开发者工具 Network 面板选择 **Offline**，保留站点存储并普通刷新。用底部导航依次访问三个公共页，检查离线标识、保存日期、地点详情和筛选。勾选一个计划步骤，刷新后确认仍勾选。
3. 离线提交一条测试反馈。在本地模式中，应能在恢复联网后进入同一浏览器的后台找到它。使用测试用 Supabase 时，Info 的待发数应增加。切回在线，确认待发数降为零，后台只收到一次。必要时点 **Send now**。勿向正式收件箱投递测试内容。
4. 在专用测试浏览器里试用 **Clear my data on this phone**，检查进度、偏好和待发数据已清除。联网重新访问后确认离线文件恢复。后台、API、外部地图和机构网站需要网络。

**真机验收**用手机可访问的 HTTPS 测试站点。Android Chrome 菜单选择 **Install app** 或 **Add to Home screen**。在 iPhone Safari 的分享菜单选择 **Add to Home Screen**。分别从主屏幕在线启动，确认图标、独立窗口、底部安全区域和离线就绪提示。开启飞行模式，完全退出后重新打开，重复上面的离线流程。测试大字和高对比度，检查紧急电话链接的号码，避免拨出测试电话。

## 可选的 Supabase 配置

1. 在目标 Supabase 项目的 SQL Editor 中执行 [supabase/schema.sql](supabase/schema.sql)。脚本创建资源与反馈表、约束、触发器、角色授权和行级安全策略。匿名访问只能读取已发布地点、提交新反馈。审核反馈和管理地点需要服务端权限。
2. 若没有 `.env.local`，执行 `cp .env.example .env.local`，按下表填写。保留已有文件，不要提交真实凭据。

| 变量 | 填写内容 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | 项目 HTTPS 地址，只填协议、主机和可选端口。本地开发时回环地址可用 HTTP |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 公开的 publishable key（`sb_publishable_…`），也支持旧版 anon JWT |
| `SUPABASE_SECRET_KEY` | 仅服务端和导入脚本使用的 secret key（`sb_secret_…`），也支持旧版 service_role JWT |
| `ADMIN_PASSCODE` | 单独生成的随机口令。生产环境下去掉首尾空白后须满 12 个字符，不能含控制字符。登录时按原文精确匹配，支持中文和 emoji |

3. 确认项目地址和现有数据后运行 `npm run seed:supabase`。脚本先校验随包地点，再按 ID 批量写入。**相同 ID 的字段会被随包数据覆盖**，包括发布状态。已有人工编辑时先备份和比对。脚本不删除其他 ID，也不导入反馈。
4. 重启开发服务器或重新构建生产包。只有两个 `NEXT_PUBLIC_SUPABASE_*` 变量都非空时才启用云端模式。在独立测试项目中检查公开列表、后台下架、反馈提交和审核。两个私密变量切勿加 `NEXT_PUBLIC_` 前缀。新密钥只放入 `apikey` 请求头，旧版以 `eyJ` 开头的 JWT 还会带上 Bearer 认证头。

**已有数据库升级**时先执行 [schema.sql](supabase/schema.sql)，跳过数据导入。脚本会检查已有官网和来源链接是否使用 HTTP 或 HTTPS，发现不合规记录时整笔回滚。新后台依赖仅服务端可调用的 `nse_admin_attempt` 函数，计数服务不可用时会拒绝管理请求。

云端模式先读取有效快照或随包数据，再经 `GET /api/resources` 刷新。刷新失败保留现有列表。匿名反馈通过公开密钥写到 PostgREST，按 UUID 去重，待发队列上限为 50 条。数据库按项目共用 60 个提交名额，每分钟恢复 1 个。遇到 429 时保留原队列，页面可见时一分钟后自动重试。请保持应用打开直到待发数清零。地点在排队时下架或被删除，反馈仍保留，地点关联置空。后台按状态显示总数，每页最多 100 条。

## 自动化检查

```sh
npm run check
npx playwright install chromium
npm run build
npm run test:e2e
```

`check` 依次运行 TypeScript、ESLint 和 Vitest（含 32 条属性测试）。首次运行端到端测试需安装 Chromium。Playwright 使用本地模式的生产构建，在 `127.0.0.1:3197` 自动启动独立服务器并生成临时管理口令。已有云端配置时，使用下方的本地构建。修改 [图标源文件](public/icons) 后运行 `npm run icons` 重新生成 PNG。

以下命令在子 shell 中产生一次性测试值，构建后扫描 `.next/static` 和 `.next/server`。扫描脚本从进程环境读取测试值，须与构建时一致。

```sh
(
  export NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_ANON_KEY=''
  export ADMIN_PASSCODE="$(node -p 'crypto.randomUUID()')"
  export SUPABASE_SECRET_KEY="$(node -p 'crypto.randomUUID()')"
  npm run build && npm run check:secrets
)
```

数据库检查只在可丢弃的本地 Supabase 数据库运行。用具有建表和切换角色权限的连接设置 `LOCAL_DB_URL`，连续应用两次结构脚本，再检查匿名读写权限、约束和更新时间触发器。

```sh
psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/schema.sql -f supabase/schema.sql -f tests/integration/schema.sql
```

**性能与文案验收**使用干净的 Chrome 配置打开生产构建的首页。在 Lighthouse 选择 Navigation、Mobile、Performance 和默认节流，运行分析并记录分数，目标至少 90 分。人工通读公共页面、表单、错误提示和数据文案，核对美式拼写、平和语气及简短易懂的表达。自动可读性检查仅估算阅读年级。

## 核实地点信息

1. 从每条记录的 `sourceUrl` 打开机构官方页面，逐一确认服务地点、入场条件、电话、服务时段、例外日期和交通说明。区分办公室营业时间与实际服务时间。过期或互相矛盾的信息要向机构核实，不能确定的电话、地址留空，时间用 `varies` 并说明如何确认。
2. 记录稳定 ID、来源和实际核实日 `lastVerified`（太平洋时间，`YYYY-MM-DD`）。美国电话用 `+1` 加十位数字。核实后才点 **Mark verified today**。超过 90 天会提示可能过时。
3. 按[营业时间规则](src/lib/hoursEngine.ts)区分固定周表、全天开放、时间不定和预约服务。特定日期时段 `specialHours` 替换当天的周表，休息日和季节限制优先。天气触发的庇护服务保留季节和启用条件，避免标成每天开放。季节从 2 月 29 日开始时，平年取窗口内首个实际日期。只开放 2 月 29 日的窗口等待闰年。
4. 更新随包数据时同步维护顶层 `updatedAt`，运行 `npm run check`，再查看详情、筛选和临近开关门的提示。云端后台编辑与仓库 JSON 独立维护，发布前核对两边差异。设备时间错误或临时变更都可能影响显示，出发前宜向机构确认。

## 部署

正式站点使用 Vercel 项目 `nextstep-eugene`。生产环境单独关联同名 Supabase 数据库，公开页面从云端同步地点。通过 [线上后台](https://nextstep-eugene.vercel.app/admin) 输入口令，进入 **Places** 管理地点，进入 **Reports → New** 审核反馈和地点建议。**Mark done** 将记录移到 **Done**，**Dismiss** 移到 **Dismissed**。用完点击 **Lock**。管理口令通过生产环境的 Secret 注入，切勿把它写入代码、聊天或日志。

每个 Supabase 项目和本地模式各自使用独立的反馈队列，旧本地反馈不会上传。生产数据库已有地点数据，日常修改请使用管理后台，重新运行导入脚本会覆盖相同 ID 的修改。未配置 Supabase 的本地开发和预览环境仍使用随包数据。

项目源码托管在 [GitHub](https://github.com/9178osage/nextstep-eugene)，采用 [MIT 许可证](LICENSE)。正式站点通过 Vercel CLI 发布，推送代码不会自动更新正式站点。

再次发布前，运行 `npm run check` 和生产构建测试。确认当前目录关联的 Vercel 项目正确，再用 `npx vercel deploy --dry --prod` 核对文件。`.vercelignore` 只放行 `src/`、`public/` 和必要的构建文件。新增构建依赖文件时同步更新清单。获得发布授权后执行 `npx vercel deploy --prod`，并用未登录的浏览器复验三个公共页面和离线流程。

使用支持 Next.js 16 App Router 和 Node.js 路由的主机，例如 Vercel，或在自管服务器上执行 `npm ci`、`npm run build`、`npm start`。生产站点从独立 HTTPS 域名根路径提供，保留 `/api`、`/admin` 和 `/sw.js`，静态导出无法提供这些服务端接口。

在托管平台配置环境变量。构建期和运行期使用相同的公开配置，变更公开配置后重新构建。私密变量由服务端环境注入。保持 `/sw.js` 可重新验证，避免代理缓存管理响应或记录认证头和反馈正文。正式发布前在预览环境复查密钥扫描、生产构建、上述离线和真机流程。

管理接口每次失败后保留计数 30 秒，连续失败 5 次后锁定共享口令 30 秒。云端实例共用数据库计数，本地模式按服务进程计数。管理和反馈限流均不保存 IP 或设备标识。共享额度耗尽时也会影响其他人，可按实际流量调整数据库额度，并在入口增加流量保护。生产环境启用 HSTS，管理页用每次请求新生成的 nonce 和偏好脚本哈希约束脚本。静态公共页面保留 Next.js 初始化需要的内联脚本，禁用内联事件处理器，网络请求限于本站和配置的 Supabase 项目。
