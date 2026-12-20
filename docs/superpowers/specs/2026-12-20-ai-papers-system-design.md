# AI Papers Daily — 每日 AI 论文精选、发布与飞书阅读追踪系统设计规格

- **日期**：2026-12-20
- **状态**：待审阅
- **参考项目**：`shibing624/ai-paper-analysis`（静态阅读站形态与中文深度解读风格）
- **部署形态**：零服务器免费云（GitHub Actions + Cloudflare Pages + Cloudflare Worker + D1 + 飞书自建应用与多维表格）

---

## 1. 背景与目标

构建一套面向个人与团队的每日 AI 论文自动化系统，打通「**研究方向管理 → 每日自动发现与 Top 10 精选 → 原文级中文深度解读 → 公开静态站发布 → 飞书群卡片推送 → 个人级无感阅读追踪 → 周榜与多维表格看板**」全链路。

### 核心目标与成功标准
1. **研究方向可配置且可扩展**：支持从预设方向人为选择、自定义增删权重，也支持通过标准 REST API、飞书机器人或飞书多维表格双向同步添加，以及每周基于群内高阅读论文自动发现候选新方向。
2. **论文“自动精选 + 人为干预”双通道**：默认每日全自动抓取多源新论文并精选 **Top 10** 深度解读发布；同时保留 Top 25 候选池与单篇提交接口，允许人为挑选候选、手动补充任意 arXiv 论文或由外部系统调用接口自动添加。
3. **高质量公开阅读站**：对标 `shibing624/ai-paper-analysis`，基于 MkDocs Material 生成中文深度解读静态站，提供按月份 + 按研究方向双导航、LaTeX 公式渲染、原生配图展示与国内可直连的 Cloudflare Pages 访问。
4. **飞书群个人级阅读追踪与激励闭环**：群友在飞书内点击卡片阅读链接即自动记录个人阅读（首次免登授权后 30 天免打扰，跳转延迟 < 100ms），并支持卡片内「✅ 精读打卡 / 👍 推荐」、每周阅读排行榜推送，以及每日异步同步至飞书多维表格看板。
5. **低成本与零运维**：离线抓取/写作/建站跑在 GitHub Actions，在线追踪/回调/API 跑在 Cloudflare Worker + D1，静态站托管在 Cloudflare Pages，唯一运行成本为 LLM API 费用。

---

## 2. 总体架构与模块边界

### 2.1 系统架构图

```text
                    ┌──────────────────────────────────────────┐
                    │       人为操作 / 外部自动化调用入口        │
                    │  • REST API (Bearer Token)               │
                    │  • 飞书群 @机器人指令 (/add, /topic, /rank)│
                    │  • 飞书多维表格《关注方向配置》双向同步     │
                    └─────────────────────┬────────────────────┘
                                          ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                 Cloudflare Worker (TypeScript / Hono) + D1                   │
│  • 运行时真源：interests / candidates / papers / users / read_events / sync   │
│  • REST API：方向管理、候选池挑选、单篇提交(触发 workflow_dispatch)、统计查询  │
│  • 追踪短链：GET /r/:paper_id (飞书 OAuth 免登 Cookie → 异步记 D1 → 302 跳转)  │
│  • 飞书回调：POST /feishu/card (打卡/推荐/审批方向) & POST /feishu/event       │
│  • 定时 Cron：每日同步飞书多维表格 3 张看板表；每周推送阅读周榜卡片            │
└──────────────▲───────────────────────────────────────────────┬───────────────┘
               │ 读取 active 方向 / 写候选池 & 已发布元数据      │ 触发 workflow_dispatch
               │                                               ▼
┌──────────────┴───────────────────────────────────────────────────────────────┐
│                   GitHub Actions: 论文流水线 (Python)                         │
│  1. daily-papers.yml (每日定时)：多源抓取 → 去重 → 粗排 Top 25 → 精排 Top 10   │
│     → 拉取 arXiv HTML/PDF 与原生配图 → LLM 中文深度解读 → 写入 papers/YYYYMM/ │
│     → 推送飞书 Top 10 交互卡片 & 生成微信转发纯文本摘要                        │
│  2. submit-paper.yml (按需触发)：处理人工/API 提交的单篇 arXiv 论文并推群      │
│  3. deploy-site.yml (Push 触发)：MkDocs Material 构建 + 裁剪索引 → gh-pages   │
└──────────────────────────────────────────────┬───────────────────────────────┘
                                               ▼
                        Cloudflare Pages (公开静态阅读站，监听 gh-pages)
```

### 2.2 仓库目录结构与职责边界

每个子目录职责单一、接口清晰、可独立测试：

```text
.
├── config/
│   └── interests.yaml            # 初始预设研究方向模板（冷启动种子）
├── papers/
│   ├── YYYYMM/                   # 每日产出的中文深度解读 Markdown
│   └── digests/                  # 每日纯文本/Markdown 摘要（便于转发微信群）
├── pipeline/                     # Python 离线流水线包
│   ├── config.py                 # 环境变量与模型/站点配置加载
│   ├── client_worker.py          # 与 Cloudflare Worker REST API 通信客户端
│   ├── fetchers/
│   │   ├── arxiv.py              # arXiv API 按分类与关键词抓取
│   │   └── hf_daily.py           # HuggingFace Daily Papers 抓取与热度合并
│   ├── ranking.py                # 粗排规则 + FAST_MODEL 批量打分 + 多样性精排 Top 10
│   ├── extractor.py              # arXiv HTML 解析（主路径）与 PyMuPDF PDF 回退
│   ├── writer.py                 # WRITER_MODEL 中文深度解读生成与 Frontmatter 校验
│   ├── feishu_card.py            # 飞书 Card JSON 2.0 构造与群消息发送
│   ├── discover_interests.py     # 每周基于高阅读论文聚类自动发现候选方向
│   ├── run_daily.py              # 每日定时入口（支持 --dry-run / --date）
│   └── run_submit.py             # 单篇人工/API 提交处理入口
├── site_builder/                 # 静态站构建模块（对标 shibing624/ai-paper-analysis）
│   ├── build_mkdocs.py           # 扫描 papers/YYYYMM/*.md 生成 docs/ 与 mkdocs.yml
│   ├── trim_search_index.py      # 裁剪搜索索引至 Cloudflare Pages 25 MiB 限制内
│   └── assets/                   # extra.css, mathjax-on-demand.js, right-toc.js
├── worker/                       # Cloudflare Worker (TypeScript + Hono + D1)
│   ├── wrangler.toml             # D1 绑定与 Cron Triggers 配置
│   ├── migrations/0001_init.sql  # D1 建表与索引脚本
│   ├── src/
│   │   ├── index.ts              # Hono 路由装配与 scheduled Cron 入口
│   │   ├── auth.ts               # Bearer Token 鉴权、HMAC Cookie、飞书验签
│   │   ├── routes/
│   │   │   ├── redirect.ts       # GET /r/:paper_id 与 /oauth/callback 无感追踪
│   │   │   ├── interests.ts      # /api/interests CRUD
│   │   │   ├── candidates.ts     # /api/candidates 查询、入库、人工挑选
│   │   │   ├── papers.ts         # /api/papers 查询、入库、单篇提交触发 Actions
│   │   │   ├── stats.ts          # /api/stats/leaderboard 与 /api/stats/user/:id
│   │   │   ├── feishu_card.ts    # POST /feishu/card 交互回调处理
│   │   │   └── feishu_event.ts   # POST /feishu/event 群 @机器人指令处理
│   │   ├── services/
│   │   │   ├── feishu_api.ts     # 飞书 Token、OAuth、用户信息、发卡片封装
│   │   │   ├── bitable_sync.ts   # D1 ↔ 飞书多维表格 3 表同步（含方向双向同步）
│   │   │   ├── github_dispatch.ts# 触发 GitHub Actions workflow_dispatch
│   │   │   └── leaderboard.ts    # 周榜/月榜聚合与周榜卡片生成
│   └── test/                     # Vitest + 本地 D1 测试套件
├── tests/                        # Python pytest 单元测试套件
├── .github/workflows/
│   ├── daily-papers.yml          # 每日定时抓取、解读、提交与推群
│   ├── submit-paper.yml          # 按需单篇解读与推群（workflow_dispatch）
│   ├── discover-interests.yml    # 每周自动发现潜力新方向（workflow_dispatch / cron）
│   └── deploy-site.yml           # MkDocs 构建与部署 gh-pages
└── pyproject.toml
```

---

## 3. 数据模型（Cloudflare D1）

D1 使用 SQLite 语法，作为全部在线状态与配置真源，包含 7 张表：

```sql
-- 1. 研究方向配置表（运行时真源，支持预设勾选、人工增删、自动发现与多维表格双向同步）
CREATE TABLE interests (
  id TEXT PRIMARY KEY,                    -- slug，如 "llm-agent"
  name TEXT NOT NULL,                     -- 中文展示名，如 "Agent 与工具调用"
  categories_json TEXT NOT NULL,          -- JSON 数组，如 '["cs.AI","cs.CL"]'
  keywords_json TEXT NOT NULL,            -- JSON 数组，如 '["agent","tool use","MCP"]'
  weight REAL NOT NULL DEFAULT 1.0,       -- 评选权重（0.5 ~ 2.0）
  status TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'suggested' | 'disabled'
  source TEXT NOT NULL DEFAULT 'preset',  -- 'preset' | 'manual' | 'auto'
  updated_at TEXT NOT NULL                -- ISO-8601 UTC 时间戳，用于双向同步冲突裁决
);

-- 2. 每日 Top 25 候选池表（支持人工查看与挑选）
CREATE TABLE candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_date TEXT NOT NULL,               -- YYYY-MM-DD
  arxiv_id TEXT NOT NULL,                 -- 规范化 ID（去版本号，如 2612.27226）
  title TEXT NOT NULL,
  authors_json TEXT NOT NULL,
  abstract TEXT NOT NULL,
  primary_topic TEXT NOT NULL,
  hf_upvotes INTEGER NOT NULL DEFAULT 0,
  score REAL NOT NULL,
  reason_zh TEXT NOT NULL,                -- AI 一句话推荐理由
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'selected' | 'rejected' | 'published' | 'failed'
  selected_by TEXT,                       -- 'auto' 或操作人 open_id / 'api'
  created_at TEXT NOT NULL,
  UNIQUE(batch_date, arxiv_id)
);

-- 3. 已发布论文主表
CREATE TABLE papers (
  paper_id TEXT PRIMARY KEY,              -- 如 "20261220_2612.27226"
  arxiv_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  title_zh TEXT NOT NULL,
  topic TEXT NOT NULL,
  published_date TEXT NOT NULL,           -- YYYY-MM-DD
  site_url TEXT NOT NULL,                 -- Cloudflare Pages 完整文章 URL
  arxiv_url TEXT NOT NULL,
  summary_short TEXT NOT NULL,            -- 卡片展示用一句话亮点
  source_type TEXT NOT NULL DEFAULT 'auto', -- 'auto' | 'manual'
  submitted_by TEXT,                      -- 人工提交者 open_id 或 'api'
  feishu_message_id TEXT,                 -- 关联推送卡片 message_id（便于回写）
  created_at TEXT NOT NULL
);

-- 4. 飞书成员信息缓存表
CREATE TABLE users (
  open_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  avatar_url TEXT,
  updated_at TEXT NOT NULL
);

-- 5. 阅读与互动事件表（个人级统计核心）
CREATE TABLE read_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id TEXT NOT NULL,
  open_id TEXT NOT NULL,                  -- 飞书成员 open_id，或外部匿名访问 'anonymous'
  event_type TEXT NOT NULL,               -- 'open' | 'finish' | 'upvote'
  source TEXT NOT NULL DEFAULT 'feishu',  -- 'feishu' | 'web' | 'wechat'
  hit_count INTEGER NOT NULL DEFAULT 1,   -- 同一人重复点开仅累加 hit_count，不重复计人头
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  UNIQUE(paper_id, open_id, event_type)
);
CREATE INDEX idx_read_events_paper ON read_events(paper_id, event_type);
CREATE INDEX idx_read_events_user_time ON read_events(open_id, first_at);

-- 6. 飞书多维表格同步游标表（保证 upsert 幂等，避免重复行）
CREATE TABLE sync_state (
  entity_type TEXT NOT NULL,              -- 'paper' | 'user_stat' | 'interest'
  entity_id TEXT NOT NULL,
  bitable_record_id TEXT NOT NULL,
  last_synced_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);

-- 7. 飞书事件回调幂等去重表（防止飞书超时重试重复执行指令）
CREATE TABLE processed_events (
  event_id TEXT PRIMARY KEY,
  processed_at TEXT NOT NULL
);
```

---

## 4. 对外 REST API 契约（人为选择与自动添加接口）

所有 `/api/*` 接口统一使用 `Authorization: Bearer <API_TOKEN>` 鉴权；公开跳转 `/r/:paper_id` 与 `/oauth/callback` 无需 Token；飞书回调 `/feishu/*` 使用飞书签名校验。

### 4.1 研究方向管理接口

| 方法与路径 | 用途 | 关键请求/返回字段 |
|---|---|---|
| `GET /api/interests` | 获取方向列表（支持 `?status=active\|suggested\|disabled`） | 返回方向数组，供人工勾选或流水线拉取 |
| `POST /api/interests` | 人工或外部系统自动添加方向 | `{ id?, name, categories[], keywords[], weight?, status?, source }` |
| `PATCH /api/interests/:id` | 启停方向、调整权重、将 `suggested` 转为 `active` | `{ name?, categories?, keywords?, weight?, status? }` |
| `DELETE /api/interests/:id` | 删除自定义方向 | 返回 `{ deleted: true, id }` |

### 4.2 候选池与论文管理接口

| 方法与路径 | 用途 | 关键请求/返回字段 |
|---|---|---|
| `GET /api/candidates?date=YYYY-MM-DD` | 查看当日 Top 25 候选论文与 AI 打分理由 | 返回按 `score` 降序排列的候选数组 |
| `POST /api/candidates/ingest` | 流水线批量写入当日候选池（幂等 upsert） | `{ batch_date, candidates: [...] }` |
| `POST /api/candidates/select` | **人为挑选/替换/置顶**当日要解读的论文 | `{ batch_date, select_arxiv_ids[], reject_arxiv_ids[], operator?, trigger_now?: boolean }` |
| `GET /api/papers` | 查询已发布论文（支持 `?date=&topic=&limit=&offset=`） | 返回论文列表及实时 `open_users` / `finish_users` / `upvotes` |
| `POST /api/papers/ingest` | 流水线登记新发布论文（写入 D1） | `{ papers: [...] }` |
| `POST /api/papers/submit` | **人为或外部自动提交单篇论文**并立即触发解读发布 | `{ arxiv_url_or_id, topic?, submitted_by?, push_feishu?: true }` → 校验并规范化 `arxiv_id`，检查去重后触发 GitHub `submit-paper.yml`，返回 `{ accepted: true, arxiv_id, status: "queued" }` |

### 4.3 统计与同步接口

| 方法与路径 | 用途 | 关键请求/返回字段 |
|---|---|---|
| `GET /api/stats/leaderboard?period=week\|month\|all` | 获取团队阅读排行榜与最热论文 Top 5 | 返回 `{ period, users: [{ open_id, name, open_papers, finish_papers, upvotes }], hot_papers: [...] }` |
| `GET /api/stats/user/:open_id` | 查询单个成员阅读明细与偏好方向 | 返回统计汇总及最近阅读论文列表 |
| `POST /api/sync/bitable` | 手动触发一次 D1 ↔ 飞书多维表格同步 | 返回 3 张表各自的 `created / updated / pulled` 计数 |

---

## 5. 论文发现、精选与深度解读流水线（`pipeline/`）

### 5.1 每日执行流程（`run_daily.py`）
1. **拉取配置**：调用 `GET /api/interests?status=active` 获取当前启用的研究方向（若 Worker 首次冷启动表为空，自动用 `config/interests.yaml` 种子初始化 `POST /api/interests`，默认内置 7 个预设方向：LLM 架构与训练、Agent 与工具调用、强化学习与推理、多模态与 VLM、RAG 与记忆系统、代码智能体与工程实践、AI 评测与安全）。
2. **多源抓取与去重**：
   - **arXiv**：按各活跃方向的 `categories` 与 `keywords` 抓取过去 48 小时（周一/节假日自动放宽到 72 小时）新提交论文。
   - **HuggingFace Daily Papers**：拉取近 2 天社区精选，提取 `upvotes`、GitHub 代码链接作为热度与工程信号，并按规范化 `arxiv_id` 合并。
   - **去重**：过滤掉已在 D1 `papers` 表或本地 `papers/YYYYMM/` 存在的 `arxiv_id`。
3. **两阶段筛选**：
   - **阶段一（粗排 → Top 25）**：
     - 规则基础分：`direction_match_score * interest.weight + min(hf_upvotes / 20, 2.0) + (0.5 if has_github_code else 0)`，取前 60 篇进入 LLM 批量粗排。
     - `FAST_MODEL` 每次批量评估 10 篇（标题+摘要），输出 JSON：`{ innovation, practicality, relevance, primary_topic, reason_zh }`（均 1-10 分）。
     - 综合得分排序取前 **25 篇**写入 D1 `candidates`（`POST /api/candidates/ingest`）。
   - **阶段二（精排 → Top 10）**：
     - 优先纳入当日已被人工通过 `/api/candidates/select` 置顶的 `status='selected'` 论文；
     - 剩余名额按综合得分从高到低选取，同时施加**方向多样性约束**：当活跃方向 ≥ 4 个时，单一方向默认最多占 3 篇，避免 10 篇被同一细分主题垄断；
     - 若配置 `SELECTION_MODE=review`，流水线在写入 Top 25 后发送「候选池挑选卡片」给管理员并退出，待管理员选完或 2 小时后的补跑任务自动补齐 10 篇进入深度写作；默认 `SELECTION_MODE=auto` 直接进入深度写作。
4. **原文提取与深度解读（并发度 3）**：
   - **主路径**：请求 `https://arxiv.org/html/{arxiv_id}`，解析章节正文、公式、表格，并提取最多 4 张核心配图（架构图、主实验图）的原生 URL 与原文图注（无需自建图床）。
   - **回退路径**：当 arXiv HTML 返回 404 时，下载 PDF 用 `PyMuPDF` 提取全文（截断至模型安全上下文上限，保留摘要、方法、实验与结论章节）。
   - **深度写作（`WRITER_MODEL`）**：使用 OpenAI 兼容客户端，按统一结构生成中文深度解读 Markdown（Frontmatter + 中文标题 + `> **核心摘要**` + 论文信息列表 + 问题动机/方法拆解/主实验对比表/配图与解读/局限与工程判断）。
   - **单篇失败顺位替补**：若某篇解析或生成失败（重试 2 次后仍失败），将其在候选池标为 `failed`，自动从第 11 名候选论文顺位替补，确保每日稳定产出 10 篇。
5. **落盘、登记与推送**：
   - 写入 `papers/YYYYMM/YYYYMMDD_<short_slug>_<arxiv_id>.md` 及 `papers/digests/YYYY-MM-DD.txt`；
   - 站点 URL 规则统一约定为 `${SITE_BASE_URL}/${YYYYMM}/${stem}/`（与 MkDocs `use_directory_urls: true` 一致，`site_builder/` 与 `pipeline/` 共用同一路径拼接函数）；
   - `git commit & push`（自动触发 `deploy-site.yml` 构建并发布到 Cloudflare Pages）；
   - 调用 `POST /api/papers/ingest` 登记当日 10 篇论文；
   - 发送飞书群「今日 AI 论文精选 Top 10」交互卡片。

### 5.2 单篇人工/API 提交（`run_submit.py`）
- 由 Worker 收到 `POST /api/papers/submit` 或飞书群 `@机器人 /add <arxiv>` 后调用 GitHub `workflow_dispatch` 触发 `submit-paper.yml`。
- 拉取单篇 arXiv 元信息与原文 → 生成深度解读 Markdown → commit 触发站点更新 → 调用 `POST /api/papers/ingest`（`source_type='manual'`）→ 推送单篇精炼飞书卡片到群里（注明推荐人）。

### 5.3 LLM 抽象与成本控制
- 所有 LLM 调用统一走 OpenAI 兼容协议（`OPENAI_BASE_URL`、`OPENAI_API_KEY`），区分两个模型变量：
  - `FAST_MODEL`：用于粗排批量打分与每周潜力方向聚类（可选高性价比模型如 DeepSeek-Chat / Gemini Flash / gpt-4o-mini）。
  - `WRITER_MODEL`：用于 Top 10 深度解读写作（可选 DeepSeek-Reasoner / Gemini Pro / Claude / GPT 等高质模型）。

---

## 6. 静态阅读站构建与发布（`site_builder/`）

完全借鉴 `shibing624/ai-paper-analysis` 的成熟静站方案：
- `site_builder/build_mkdocs.py` 扫描 `papers/YYYYMM/*.md`，读取 YAML Frontmatter，自动生成：
  - `docs/index.md`（最近 7 天精选流 + 各研究方向入口卡片 + 总览统计）；
  - 左侧双维度导航：**按研究方向** + **按月份归档（最新月份在上）**；
  - `mkdocs.yml`（MkDocs Material 主题、暗色模式切换、MathJax 按需加载、右侧目录增强、搜索插件）。
- `site_builder/trim_search_index.py` 裁剪 `site/search/search_index.json` 的超长正文片段，确保体积严格小于 Cloudflare Pages 单文件 25 MiB 上限。
- `.github/workflows/deploy-site.yml` 监听 `papers/**` 与 `site_builder/**` 变更，自动构建并 `ghp-import` 推送至 `gh-pages` 分支；Cloudflare Pages 绑定 `gh-pages`（Build command 留空，输出目录 `/`），推送后约 30~60 秒上线，国内直连无需代理。

---

## 7. 飞书互联、无感阅读追踪与多维表格同步（`worker/`）

### 7.1 无感个人阅读追踪（`GET /r/:paper_id`）

```text
用户点击 https://<worker>/r/20261220_2612.27226?src=feishu
   │
   ├─► 检查签名 Cookie `fs_uid` (HMAC-SHA256, 30天有效)
   │     ├─ 有效 ──► ctx.waitUntil(记录 open 事件到 D1) ──► 302 跳转 paper.site_url (<50ms)
   │     └─ 无效 ──► 检查 User-Agent 是否为飞书客户端 (/Lark|Feishu/i)
   │                   ├─ 是飞书 ──► 302 跳转飞书 OAuth 授权 (携带 HMAC 签名 state)
   │                   │               └──► /oauth/callback 换取 open_id & name
   │                   │                    → 写 users & read_events → 签发 fs_uid Cookie → 302 跳转 paper.site_url
   │                   └─ 非飞书（外部浏览器/微信）──► 记录 open_id='anonymous' + source → 302 跳转 paper.site_url
```

- **降级保护**：若飞书 OAuth 接口异常或用户取消授权，`/oauth/callback` 捕获错误后记录匿名访问并直接 302 跳转目标文章页，绝不让用户打不开论文；若 `paper_id` 尚未入库但可解析出 `arxiv_id`（`YYYYMMDD_<arxiv_id>`），回退 302 跳转至 `https://arxiv.org/abs/<arxiv_id>`，否则返回 404。

### 7.2 每日卡片与互动回调（`POST /feishu/card`）
- **每日 Top 10 卡片布局**（Feishu Card JSON 2.0）：
  - 头部：`📚 今日 AI 论文精选 Top 10 · YYYY-MM-DD` + 当日涵盖方向标签；
  - 主体：10 条紧凑条目（`#1 [方向] 中文标题` + 一句话亮点 + 按钮组：`📖 阅读解读`（跳转 `/r/{paper_id}?src=feishu`）、`✅ 精读 (N)`、`👍 推荐 (M)`）；
  - 底部：`📊 本周阅读榜`、`🌐 打开论文站`。
- **卡片回调处理**：校验飞书签名后，按 `action.value.type` 分发（按钮 `value` 携带 `card_mode: "daily" | "single"` 与 `batch_date` / `paper_id`，便于 Worker 按 D1 最新聚合数据重建对应卡片 JSON）：
  - `toggle_finish` / `toggle_upvote`：按 `(paper_id, operator.open_id, event_type)` 存在则删除、不存在则插入，重建当前卡片 JSON 同步返回，实时刷新按钮计数；
  - `approve_interest`：将周报中自动推荐的新方向状态由 `suggested` 改为 `active`；
  - `show_leaderboard`：返回本周个人阅读榜 Toast / 临时卡片。

### 7.3 飞书群 `@机器人` 指令（`POST /feishu/event`）
先对 `header.event_id` 查 `processed_events` 表做幂等去重，支持以下指令：
- `/add <arxiv链接或ID>`：解析 `arxiv_id`，走内部提交逻辑触发单篇解读，并立即在群内回复「已加入解读队列，约 2~3 分钟后推送」。
- `/topics`：列出当前 `active` 与 `suggested` 方向。
- `/topic add <名称> | <关键词1,关键词2> [| cs.AI,cs.CL]`：新增自定义方向到 D1。
- `/rank`：立即在群内回复本周阅读榜卡片。
- `/me`：私聊或群内回复调用者本周与累计阅读数、最近阅读的 5 篇论文。

### 7.4 周榜推送与自动方向发现（Scheduled Cron）
- **每周阅读榜（每周五 18:00 CST / `0 10 * * 5` UTC）**：
  - Worker 从 D1 聚合近 7 天数据：个人阅读 Top 10（按「精读篇数 × 2 + 浏览篇数」综合排序，同时展示两项明细分）、本周最热论文 Top 5、以及 `status='suggested'` 的候选新方向（附「一键启用」按钮），推送到飞书群。
- **每周潜力方向自动发现（每周五 16:00 CST）**：
  - GitHub Actions 跑 `discover_interests.py`，拉取近 14 天阅读人数/推荐数排名前 20 的论文摘要，调用 `FAST_MODEL` 提炼 1~3 个当前 `interests` 尚未覆盖的新兴子方向，写入 `POST /api/interests`（`source='auto'`，默认 `status='suggested'`，若开启 `AUTO_ACTIVATE_INTERESTS=true` 则直接 `active`）。

### 7.5 飞书多维表格异步同步（每日 22:00 CST / `0 14 * * *` UTC）
同步 3 张表（通过 `sync_state` 记录 `bitable_record_id` 做幂等 upsert，失败指数退避重试，不影响线上跳转链路）：
1. **《每日论文库》**（D1 → 多维表格单向）：论文 ID、发布日期、方向、中文标题、来源（自动/人工）、阅读站链接、浏览人数、精读人数、推荐数。
2. **《成员阅读榜》**（D1 → 多维表格单向）：成员姓名、`open_id`、本周浏览、本周精读、本月累计、历史累计、最近阅读时间、最常看方向。
3. **《关注方向配置》**（**D1 ↔ 多维表格双向增量同步**）：
   - 比较每行 `updated_at` 与 `sync_state.last_synced_at`；
   - 同事在多维表格中直接新增一行（无 `id` 时自动生成 slug）或勾选切换 `active/disabled`、修改关键词/权重，会在下次同步（或调 `POST /api/sync/bitable`）时回写 D1；
   - 同事通过 API 或机器人修改的方向也会同步到多维表格，保持两侧一致。

---

## 8. 密钥、权限与部署配置清单

### 8.1 飞书自建应用所需权限与配置
- **开启能力**：机器人、网页应用（配置 OAuth 重定向 URL：`https://<worker-domain>/oauth/callback`）。
- **事件与回调**：
  - 事件订阅请求地址：`https://<worker-domain>/feishu/event`，订阅 `im.message.receive_v1`；
  - 卡片回调请求地址：`https://<worker-domain>/feishu/card`。
- **应用权限**：`im:message`、`im:message:send_as_bot`、`im:message.group_at_msg:readonly`、`contact:user.base:readonly`、`bitable:app`。

### 8.2 密钥分布
| 位置 | 密钥 / 变量 | 用途 |
|---|---|---|
| GitHub Secrets | `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `FAST_MODEL`, `WRITER_MODEL` | 论文粗排、深度写作与方向发现 |
| GitHub Secrets | `WORKER_BASE_URL`, `WORKER_API_TOKEN` | 流水线与 Worker 通信 |
| GitHub Secrets | `FEISHU_APP_ID`, `FEISHU_APP_SECRET`, `FEISHU_CHAT_ID` | 发送每日 Top 10 / 单篇卡片 |
| Cloudflare Worker Secrets | `API_TOKEN`, `COOKIE_SECRET` | REST API 鉴权与 Cookie HMAC 签名 |
| Cloudflare Worker Secrets | `FEISHU_APP_ID`, `FEISHU_APP_SECRET`, `FEISHU_CHAT_ID`, `FEISHU_VERIFICATION_TOKEN`, `FEISHU_ENCRYPT_KEY` | OAuth、事件/卡片验签与发周榜 |
| Cloudflare Worker Secrets | `FEISHU_BITABLE_APP_TOKEN`, `BITABLE_PAPERS_TABLE_ID`, `BITABLE_USERS_TABLE_ID`, `BITABLE_INTERESTS_TABLE_ID` | 飞书多维表格 3 张表同步 |
| Cloudflare Worker Secrets | `GITHUB_TOKEN`, `GITHUB_REPO` | `POST /api/papers/submit` 触发 `workflow_dispatch` |

---

## 9. 容错与测试策略

### 9.1 关键容错保障
- **流水线幂等**：按 `arxiv_id` 检查已存在文章；同一天重复跑不会重复覆盖或重复发相同论文。
- **单篇失败隔离**：单篇 HTML/PDF 提取或 LLM 生成异常时自动重试 2 次，仍失败则由 Top 25 第 11+ 名顺位补足 10 篇。
- **防刷分与并发**：`read_events` 用 `(paper_id, open_id, event_type)` 唯一键 + `ON CONFLICT DO UPDATE SET hit_count = hit_count + 1`；飞书事件用 `processed_events` 去重。
- **多维表格限流保护**：同步任务采用每批 20 条 + 429 指数退避重试，同步异常只记错误日志，绝不影响 `/r/:paper_id` 跳转。

### 9.2 测试分层
1. **Python 流水线单元测试（`pytest`）**：
   - Mock arXiv / HF / OpenAI / Worker / Feishu HTTP 响应，覆盖去重、粗排与多样性精排（含人工置顶）、HTML/PDF 回退提取、单篇失败顺位替补、Markdown Frontmatter 校验、MkDocs 导航与搜索索引裁剪。
   - 提供 `python -m pipeline.run_daily --dry-run` 本地全流程无副作用演练模式。
2. **Cloudflare Worker 测试（`Vitest` + 本地 D1）**：
   - 覆盖全部 REST API CRUD 与 Bearer 鉴权、`GET /r/:paper_id`（有 Cookie / 无 Cookie 飞书 UA / 外部匿名 UA / OAuth 异常降级）、`/feishu/card` 验签与精读/推荐计数切换、`/feishu/event` 指令解析与幂等去重、周榜聚合 SQL 与多维表格双向同步冲突裁决。
