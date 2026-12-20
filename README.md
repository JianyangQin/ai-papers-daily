# AI Papers Daily

面向个人与团队的每日 AI 论文精选、中文深度解读发布、飞书群互动推送与**个人级阅读量统计**系统（零服务器免费云架构）。

参考 [`shibing624/ai-paper-analysis`](https://github.com/shibing624/ai-paper-analysis) 的静态阅读站形态，补齐了可配置研究方向、每日多源抓取与 Top 10 两阶段评选、人为挑选/单篇提交 API、飞书 OAuth 无感阅读追踪、周榜推送以及飞书多维表格三表同步。

---

## 系统架构

- **离线流水线（`pipeline/` + GitHub Actions）**：每日抓取 arXiv + HuggingFace Daily Papers → 去重 → 粗排 Top 25 写入候选池 → 多样性精排 Top 10 → 拉取 arXiv HTML（含原生配图）或 PDF 全文 → LLM 生成中文深度解读 → 推送飞书 Top 10 交互卡片并生成微信转发纯文本摘要。
- **静态阅读站（`site_builder/` + Cloudflare Pages）**：MkDocs Material 构建按研究方向 + 按月份归档双导航站点，自动裁剪搜索索引以适配 Cloudflare Pages 单文件 25 MiB 限制。
- **在线追踪与 API（`worker/` + Cloudflare Worker & D1）**：
  - `GET /r/:paper_id`：飞书内首次点击免登 OAuth 签发 30 天 Cookie，后续 `<50ms` 无感记录个人阅读并 302 跳转静态站；外部/微信访问按来源记匿名 PV。
  - `POST /feishu/card`：实时处理卡片「✅ 精读打卡 / 👍 推荐 / ➕ 启用新方向 / 📌 候选挑选」并刷新卡片计数。
  - `POST /feishu/event`：响应群内 `@机器人` 指令（`/add`、`/topics`、`/topic add`、`/rank`、`/me`）。
  - 定时 Cron：每日 22:00 CST 同步飞书多维表格（`每日论文库`、`成员阅读榜`、`关注方向配置`双向同步）；每周五 18:00 CST 推送本周阅读榜卡片。

完整设计与架构规格见 [docs/superpowers/specs/2026-12-20-ai-papers-system-design.md](docs/superpowers/specs/2026-12-20-ai-papers-system-design.md)。

---

## 本地开发与测试

### 1. Python 流水线与站点构建
```bash
uv sync
uv run pytest -v

# 本地无副作用演练（需设置 OPENAI_API_KEY）
uv run python -m pipeline.run_daily --dry-run

# 本地预览静态站
uv run python -m site_builder.build_mkdocs
uv run mkdocs serve
```

### 2. Cloudflare Worker
```bash
cd worker
npm install
npm test
npm run typecheck
```

---

## 部署步骤

### 第一步：创建飞书自建应用与多维表格
1. 在 [飞书开放平台](https://open.feishu.cn/) 创建企业自建应用，开启 **机器人** 与 **网页应用** 能力。
2. 开启权限：`im:message`、`im:message:send_as_bot`、`im:message.group_at_msg:readonly`、`contact:user.base:readonly`、`bitable:app`。
3. 网页应用重定向 URL 添加：`https://<your-worker-domain>/oauth/callback`。
4. 事件订阅请求地址设为 `https://<your-worker-domain>/feishu/event`（订阅 `im.message.receive_v1`）；卡片回调地址设为 `https://<your-worker-domain>/feishu/card`。
5. 在飞书创建 1 个多维表格，建 3 张数据表并记录 `app_token` 与各表 `table_id`：
   - **每日论文库**：`paper_id`, `发布日期`, `研究方向`, `中文标题`, `来源`, `阅读链接`, `浏览人数`, `精读人数`, `推荐数`
   - **成员阅读榜**：`open_id`, `成员姓名`, `本周浏览`, `本周精读`, `本月累计`, `历史累计`, `最近阅读时间`, `最常看方向`
   - **关注方向配置**（支持直接在表内增删改，每日双向同步回 D1）：`id`, `名称`, `arXiv分类`, `关键词`, `权重`, `状态`, `来源`, `更新时间`

### 第二步：部署 Cloudflare Worker 与 D1
```bash
cd worker
npx wrangler d1 create ai-papers-db
# 把返回的 database_id 填入 worker/wrangler.toml，并更新 SITE_BASE_URL / WORKER_BASE_URL / GITHUB_REPO

npx wrangler d1 migrations apply ai-papers-db --remote

# 写入密钥（按提示逐项输入）
npx wrangler secret put API_TOKEN
npx wrangler secret put COOKIE_SECRET
npx wrangler secret put FEISHU_APP_ID
npx wrangler secret put FEISHU_APP_SECRET
npx wrangler secret put FEISHU_CHAT_ID
npx wrangler secret put FEISHU_VERIFICATION_TOKEN
npx wrangler secret put FEISHU_ENCRYPT_KEY
npx wrangler secret put FEISHU_BITABLE_APP_TOKEN
npx wrangler secret put BITABLE_PAPERS_TABLE_ID
npx wrangler secret put BITABLE_USERS_TABLE_ID
npx wrangler secret put BITABLE_INTERESTS_TABLE_ID
npx wrangler secret put GITHUB_TOKEN

npx wrangler deploy
```

### 第三步：配置 Cloudflare Pages 与 GitHub Secrets
1. 在 Cloudflare Pages 绑定本仓库，Production branch 选 `gh-pages`，Build command 留空，输出目录 `/`，拿到 `<project>.pages.dev` 域名。
2. 在 GitHub 仓库 Settings → Secrets and variables → Actions 添加 Secrets：
   - `OPENAI_API_KEY`、`OPENAI_BASE_URL`、`FAST_MODEL`、`WRITER_MODEL`
   - `WORKER_BASE_URL`、`WORKER_API_TOKEN`、`SITE_BASE_URL`
   - `FEISHU_APP_ID`、`FEISHU_APP_SECRET`、`FEISHU_CHAT_ID`
3. 可选 Variables：`DAILY_TOP_N`（默认 `10`）、`SELECTION_MODE`（`auto` 或 `review`）、`AUTO_ACTIVATE_INTERESTS`（默认 `false`）。

---

## REST API 速查（均需 `Authorization: Bearer <API_TOKEN>`）

| 接口 | 用途 |
|---|---|
| `GET /api/interests?status=active` | 查询预设/人工/自动发现的研究方向 |
| `POST /api/interests` | 人为或程序自动添加研究方向 |
| `PATCH /api/interests/:id` | 启停方向、调整权重、启用自动发现方向 |
| `DELETE /api/interests/:id` | 删除研究方向 |
| `GET /api/candidates?date=YYYY-MM-DD` | 查看当日 Top 25 候选论文池 |
| `POST /api/candidates/select` | 人为挑选/剔除候选论文（可 `trigger_now: true` 立即生成） |
| `GET /api/papers?date=&topic=` | 查询已发布论文及实时阅读/精读/推荐数 |
| `POST /api/papers/submit` | 人为或外部提交任意 arXiv URL/ID，立即触发单篇解读发布与推群 |
| `GET /api/stats/leaderboard?period=week` | 获取本周/本月/总阅读榜与最热论文 Top 5 |
| `GET /api/stats/user/:open_id` | 查询单个成员阅读明细与偏好方向 |
| `POST /api/sync/bitable` | 手动触发一次飞书多维表格三表同步 |

## 飞书群 `@机器人` 快捷指令

- `/add https://arxiv.org/abs/2612.27226` — 立即提交该论文解读并推群
- `/topics` — 查看当前活跃与待确认的研究方向
- `/topic add 具身智能 | embodied,manipulation | cs.RO,cs.AI` — 新增研究方向
- `/rank` — 查看本周群阅读榜卡片
- `/me` — 查看个人阅读统计与最近阅读列表
