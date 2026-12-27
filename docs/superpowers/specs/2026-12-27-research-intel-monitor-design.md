# 科研情报网（Research Intelligence Network）— 多模块并列架构、采集、存储与展示设计规格

- **日期**：2026-12-27
- **状态**：待审阅（v2：确立多模块平级并列架构、现有 `AI Papers Daily` 零侵入保护、统一双模型 LLM 分析范式）
- **定位说明**：整个系统顶层为**「科研情报网（Research Intelligence Network）」**；现有的 **`AI Papers Daily`（每日论文精选与深度解读）是其中的核心平级模块之一**，而不是把其他模块塞进 `AI Papers Daily` 内部。所有新模块与 `AI Papers Daily` 平级并列、独立运行、共享底层配置（`interests` / `watchlist` / `Settings` LLM 配置），且**对现有 `AI Papers Daily` 功能零破坏、零回归**。
- **参考架构**：`koala73/worldmonitor`（态势快照与模块化多面板）、`sansan0/TrendRadar`（轻量多源聚合与飞书推送）、`ccfddl/ccf-deadlines`（顶会结构化日程）
- **部署形态**：混合双引擎采集（GitHub Actions 云端公开源 + Mac 本机 `OpenCLI` & Docker `wewe-rss` 社交/公众号源）+ Cloudflare Worker & D1 + Cloudflare Pages (MkDocs Material 多 Tab 站点) + 飞书多维表格双向管理

---

## 1. 背景、顶层模块划分与硬性工程红线

### 1.1 顶层并列模块架构（`AI Papers Daily` 作为平级子模块之一）
仅跟进 arXiv 论文只能看到滞后 3~6 个月的学术产出。整个「科研情报网」由 **1 个态势总台 + 5 个平级业务模块** 组成，共用同一套「关注研究方向（`interests`）」与「关注学者/机构（`tracked_entities`）」底座，但各自采集、存储、构建完全解耦：

| 平级模块 | 模块职责 | 数据目录 / 表归属 | 对现有代码的影响 |
|---|---|---|---|
| **模块 1：📄 AI Papers Daily**（已上线） | 每日 arXiv + HF 论文抓取、Top 10 精选、中文深度解读、飞书阅读追踪与周榜 | `papers/` + `pipeline/run_daily.py` + D1 原有 8 张表 | **冻结保护（零修改核心逻辑、零改动现有 URL `/r/:paper_id` 与文章路径）** |
| **模块 2：💰 项目申报雷达**（新增） | 国自然（NSFC）、科技部重点研发/揭榜挂帅、省科技厅专项、CCF-大厂联合基金公开指南与截止倒计时 | `intel/grants/` + D1 `intel_items (category='grant')` | 独立采集与独立导航栏目 |
| **模块 3：🏛️ 国家与产业真需求**（新增） | 部委公开技术榜单、华为黄大年茶思屋公开难题悬赏、安全法规标准与真实 AI 安全事件 | `intel/demands/` + D1 `intel_items (category='demand'\|'policy')` | 独立采集与独立导航栏目 |
| **模块 4：📡 全球科研风向**（新增） | 大厂/高校官方博客、媒体与播客访谈、微信公众号、Twitter 大牛动态、小红书课题组招人/顶会笔记 | `intel/trends/` + D1 `intel_items (category='trend')` | 独立采集与独立导航栏目 |
| **模块 5：⏰ 学术作战日历**（新增） | CCF-A / AI 与安全顶会截稿倒计时（CFP）及新兴 Workshop 议题 | D1 `intel_items (category='deadline')` | 独立采集与独立面板 |
| **总台：🌐 情报态势总览**（新增） | 类似 `worldmonitor` 的跨模块态势总览页，汇聚上述 5 大模块最新高优信号并做跨模块关联（如：某基金指南 ↔ 站内相关已解读论文） | `/monitor/`（或顶部独立一级 Tab） | 只读聚合展示，不影响原 `AI Papers Daily` 首页与双导航 |

### 1.2 五条硬性架构与合规红线（最高优先级）

1. **现有 `AI Papers Daily` 零干扰与故障隔离红线（Zero-Disruption Isolation）**
   - **独立工作流与独立入口**：新模块使用独立的 CLI（`python -m pipeline.intel.run_intel`）与独立的 GitHub Actions 工作流（`intel-cloud.yml`），绝不混入 `daily-papers.yml`；即使某个外部情报源超时或构建失败，`AI Papers Daily` 的每日推群、单篇 `/add` 提交、阅读跳转统计照常运行。
   - **路由与表隔离**：D1 新增表统一带 `intel_` 前缀（`0004_intel.sql`），绝不修改现有 `papers / candidates / read_events` 表结构；Worker 新增路由挂载在独立的 `/api/intel/*` 与 `/public/intel/*` 下；静态站启用 MkDocs Material `navigation.tabs` 顶部一级模块切换栏，保留原有 `AI Papers Daily` 全部 URL 结构与历史链接 100% 兼容。

2. **完全沿用现有 `AI Papers Daily` 大模型分析范式（Unified Two-Tier LLM Pattern）**
   - **零新增配置心智负担**：100% 复用 `pipeline/config.py` 中 `Settings.from_env()` 的 `OPENAI_API_KEY`、`OPENAI_BASE_URL`、`FAST_MODEL`、`WRITER_MODEL` 以及 `openai.OpenAI` 客户端依赖注入模式（`llm_client: Any = None`，无 Key 或单测时可优雅回退）。
   - **同款「启发式初筛 → `FAST_MODEL` 批量打分归类 → `WRITER_MODEL` 高价值深度拆解」两级流水线**：
     - **第一级（同 `pipeline/ranking.py`）**：先用确定性关键词 + `match_watchlist`（复用现有学者/机构匹配器）做零 Token 粗筛；再按 **10 条一批**调用 `FAST_MODEL`（`temperature=0.2`）输出 JSON 数组（含相关性打分、方向归类、核心摘要、以及项目经费/截止日期结构化字段；LLM 异常时自动回退到启发式规则结果，绝不中断管线）。
     - **第二级（同 `pipeline/writer.py`）**：对精选出的高价值公开申报指南（`category='grant', score >= 8.0`）、重磅产业悬赏或大牛长篇访谈，调用 `WRITER_MODEL`（带 `max_retries=2` 与 Frontmatter 校验）生成带 YAML Frontmatter 的结构化中文深度解读 Markdown（例如拆解一份基金指南的：重点资助课题、评审关注点、与课题组现有积累的结合切入点）。

3. **合法合规与纯公开数据源红线（Legal & Public-Only Guardrail）**
   - **严禁触碰任何非公开、涉密、内部或需申报账号登录的系统**：政务与科研基金类采集**仅限面向社会公众免登录公开发布的通知通告栏**（如基金委官网公开通知栏、科技部公开门户通知栏、省科技厅公开通知栏、CCF 官网公开基金栏、茶思屋公开悬赏页）。**严禁**访问或尝试抓取 ISIS 科学基金网络信息系统登录区、国家科技管理信息系统申报登录区、任何高校/部委内网、或任何标注涉密/内部公开的材料。
   - **严格遵守网站协议与低频礼貌采集**：公开网页采集器强制检查目标域名 `robots.txt`（若 `Disallow` 则立即跳过并标记需人工查看）；使用真实透明的 `User-Agent`；同域名强制串行请求且间隔 `>= 3.0s`，每日定时增量检查不超过 2 次；**严禁**绕过访问控制、严禁破解或绕过任何验证码（CAPTCHA / Turnstile / 滑块 / WAF 质询），一旦遇到 401/403/429 或验证拦截，立即停止该源本轮采集并记录状态。
   - **社交平台个人会话边界**：Twitter/X 与小红书仅在用户本机通过用户已自行登录授权的 `OpenCLI`（或用户手工导出的只读凭据）低频只读浏览公开可见帖子，间隔 `3.0~5.5s`，单轮严格配额封顶，不做任何自动登录、批量爬全站或写操作。

4. **监控目标全量表格化分类与完整 CRUD 管理（Tabular & API-First Registry）**
   - 系统中**所有“要盯的东西”**（每一个政务公开栏目、每一个联合基金主页、每一个公众号 RSS、每一位 Twitter 大牛账号、每一组小红书监控词、每一个官方博客）统一抽象为**监控目标表（`intel_sources`）**，按 `category_group`（业务大类）与 `channel`（采集渠道）分门别类组织。
   - 提供**三端一致的增删改查（CRUD）能力**：
     1. 标准 REST API（`GET / POST / PATCH / DELETE /api/intel/sources`）；
     2. 飞书多维表格《情报监控源配置》**双向同步**（直接在飞书表格中分门别类查看、新增一行、修改关键词/阈值、启停或归档删除，自动同步回 D1）；
     3. 冷启动种子文件 `config/intel_sources.yaml`（仅在 D1 空表首次启动时导入，后续以 D1 + 飞书表格为运行时真源）。

5. **严格分层解耦与单文件体量控制（Layered Decoupling & File Size Cap）**
   - **业务解耦**：新增代码全部收敛在独立的 `pipeline/intel/`（Python）与 `worker/src/intel/`（TypeScript），**不把逻辑塞进现有的论文 `run_daily.py` 或现有的 694 行 `bitable_sync.ts`**（现有 `bitable_sync.ts` 仅保留一行委托调用 `syncIntelBitableTables()`）。
   - **单向四层架构（严禁反向导入与循环引用）**：
     - `Layer 0: types / models`（纯数据结构与常量，零业务依赖）
     - `Layer 1: storage / client / utils`（HTTP 客户端、URL 规范化、robots 检查、D1 SQL 仓储层）
     - `Layer 2: adapters / processors`（每个渠道一个独立薄适配器文件；去重、聚类、LLM 提炼、论文关联各自独立文件，互不调用）
     - `Layer 3: orchestrator / routes`（薄编排层，串联 `fetch → dedupe → enrich → ingest`）
   - **文件行数预算**：每个新源码文件目标 **80~280 行**，硬上限 **400 行**；超过上限必须按职责拆分模块。

---

## 2. 总体架构与分层目录设计

### 2.1 数据流与运行拓扑

```text
           ┌───────────────────────────────────────────────────────────┐
           │        监控目标管理入口（表格化分门别类 CRUD）             │
           │  • 飞书多维表格《情报监控源配置》(双向同步：增/删/改/启停) │
           │  • REST API: GET/POST/PATCH/DELETE /api/intel/sources     │
           │  • 飞书群指令: /intel sources | /grants                   │
           └─────────────────────────────┬─────────────────────────────┘
                                         ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│               Cloudflare Worker (`worker/src/intel/`) + D1                   │
│  • 表 1: `intel_sources`    — 分类监控目标注册表、参数配置、游标与健康状态    │
│  • 表 2: `intel_items`      — 结构化情报主表（风向/需求/申报项目/顶会日程）  │
│  • 表 3: `intel_seen_urls`  — 已处理 URL 指纹索引（零 Token 快速去重与聚类） │
│  • 公开快照接口: `GET /public/intel/snapshot` (CDN 缓存 5 分钟，供网站秒开)   │
│  • 多维表格同步: 《情报监控源配置》(双向) + 《可申报项目与需求池》(双向状态) │
└──────────────▲───────────────────────────────────────────────▲───────────────┘
               │ 1. 拉取 enabled 监控源 (`runtime=cloud`)       │ 1. 拉取 enabled 监控源 (`runtime=local`)
               │ 2. 查重 hash & 批量写入 `intel_items`          │ 2. 查重 hash & 批量写入 `intel_items`
┌──────────────┴───────────────────────────┐   ┌───────────────┴──────────────────────────────┐
│ 云端采集引擎 (GitHub Actions 每日 2 次)  │   │ 本地采集引擎 (Mac launchd + 本地 Docker)      │
│ • `rss_adapter.py`: 海外 AI Lab/播客 RSS │   │ • `wechat_rss_adapter.py`: 本地 wewe-rss/RSSHub│
│ • `html_list_adapter.py`: 公开政务/CCF栏 │   │ • `twitter_adapter.py`: 本机 OpenCLI Twitter  │
│ • `chaspark_adapter.py`: 华为茶思屋公开榜│   │ • `xhs_adapter.py`: 本机 OpenCLI 小红书       │
│ • `ccf_ddl_adapter.py`: 顶会开源 YAML    │   └───────────────┬──────────────────────────────┘
│ • `search_adapter.py`: 公开网页搜索补盲  │                   │
└──────────────┬───────────────────────────┘                   │
               └──────────────────────┬────────────────────────┘
                                      ▼
               ┌──────────────────────────────────────────────┐
               │ 统一清洗与关联层 (`pipeline/intel/processors`)│
               │ URL 规范化 → 规则粗筛 → 7日同事件多源聚类 →   │
               │ FAST_MODEL 结构化提炼 → 关联站内已解读论文   │
               └──────────────────────┬───────────────────────┘
                                      ▼
         高价值指南/长文落盘 `intel/{grants,demands,trends}/YYYYMM/*.md` → `site_builder` 编译多模块并列静态站
```

### 2.2 模块目录结构与职责/行数边界

```text
.
├── config/
│   └── intel_sources.yaml               # 冷启动分类监控源种子清单（表格化结构）
├── docker/
│   └── intel-local/
│       ├── docker-compose.yml           # 本地一键启动 wewe-rss + rsshub
│       └── launchd.plist.example        # macOS 定时唤醒执行本地采集模板
├── papers/                              # 【现有平级模块 1】AI Papers Daily 文章与摘要（完全不动）
├── intel/                               # 【新增平级模块群】按模块分目录归档深度拆解 Markdown
│   ├── grants/YYYYMM/                   # 项目申报雷达深度拆解（公开基金/专项指南）
│   ├── demands/YYYYMM/                  # 国家与产业真需求深度拆解（揭榜/悬赏/法规）
│   └── trends/YYYYMM/                   # 全球科研风向深度拆解（重磅大牛访谈/技术报告）
├── pipeline/
│   └── intel/                           # 【独立子包】严格四层单向依赖
│       ├── __init__.py
│       ├── models.py                    # [L0] IntelSource, RawPost, EnrichedIntelItem 数据类 (<200行)
│       ├── client.py                    # [L1] Worker Intel API 客户端封装 (<220行)
│       ├── compliance.py                # [L1] robots.txt 校验、域名限速器、公开URL白名单守卫 (<180行)
│       ├── url_norm.py                  # [L1] URL 规范化与 SHA1 指纹计算 (<100行)
│       ├── adapters/                    # [L2] 采集适配器（统一实现 BaseAdapter.fetch(source)）
│       │   ├── base.py                  # 抽象接口与错误封装 (<90行)
│       │   ├── registry.py              # adapter 名称到实现类的字典映射 (<80行)
│       │   ├── rss_adapter.py           # 标准 RSS/Atom 与本地 wewe-rss/RSSHub 拉取 (<180行)
│       │   ├── html_list_adapter.py     # 公开通知栏列表解析 + trafilatura 正文提取 (<240行)
│       │   ├── chaspark_adapter.py      # 华为茶思屋公开悬赏课题采集 (<180行)
│       │   ├── ccf_ddl_adapter.py       # ccf-deadlines / ai-deadlines 开源 YAML 解析 (<180行)
│       │   ├── search_adapter.py        # 搜索 API (Exa/Serper) 公开结果补盲 (<160行)
│       │   ├── twitter_adapter.py       # 本机 OpenCLI / twitter-cli 只读采集 (<220行)
│       │   └── xhs_adapter.py           # 本机 OpenCLI 小红书 search→xsec_token→note 采集 (<240行)
│       ├── processors/                  # [L2] 清洗与智能处理（互不依赖，纯函数式输入输出）
│       │   ├── prefilter.py             # 关键词规则、字数、社交点赞阈值粗筛 (<150行)
│       │   ├── cluster.py               # 3-gram Jaccard 同事件多源合并算法 (<180行)
│       │   ├── enricher.py              # FAST_MODEL 结构化 JSON 抽取与打分 (<260行)
│       │   ├── paper_linker.py          # 匹配站内已解读论文 related_paper_ids (<150行)
│       │   └── archiver.py              # 生成 intel/YYYYMM/*.md 归档文件 (<160行)
│       └── run_intel.py                 # [L3] CLI 编排入口 (--runtime cloud|local|all --dry-run) (<220行)
├── site_builder/
│   ├── build_intel.py                   # 【独立构建模块】生成 docs/intel/ 与构建期快照 (<240行)
│   └── assets/
│       ├── intel-monitor.css            # 情报面板样式 (<250行)
│       └── intel-monitor.js             # 方向筛选、倒计时、关联论文展开抽屉 (<320行)
└── worker/
    ├── migrations/
    │   └── 0004_intel.sql               # 新增 3 张情报数据表与索引
    └── src/
        └── intel/                       # 【独立子模块】与现有论文路由解耦
            ├── types.ts                 # [L0] TypeScript 接口与序列化函数 (<200行)
            ├── repo_sources.ts          # [L1] intel_sources 表 CRUD SQL 封装 (<240行)
            ├── repo_items.ts            # [L1] intel_items & intel_seen_urls 查询/幂等写入 (<280行)
            ├── routes_sources.ts        # [L3] /api/intel/sources CRUD 路由 (<200行)
            ├── routes_items.ts          # [L3] /api/intel/check-hashes, /ingest, 查询与状态更新 (<240行)
            ├── routes_public.ts         # [L3] /public/intel/snapshot 公开聚合快照路由 (<180行)
            ├── bitable_intel.ts         # [L2] 飞书多维表格《监控源配置》《可申报项目池》双向同步 (<320行)
            └── feishu_intel_card.ts     # [L2] 新项目告警卡片与 /grants 指令卡片构造 (<220行)
```

---

## 3. 监控目标分类体系与表格化管理设计

### 3.1 监控目标九大分类（`category_group`）
所有要盯的目标在种子文件、数据库与飞书多维表格中统一按以下 9 类分门别类组织：

| `category_group`（表格分组） | `channel` | `adapter` | `runtime` | 典型公开监控目标示例（全部仅限免登录公开页） |
|---|---|---|---|---|
| `1_政务公开申报指南` | `gov` | `html_list` | `cloud` | 国自然官网公开《通知通告》《项目指南》、科技部官网公开《通知通告》、工信部科技司公开《公告公示》、北京/广东/浙江科技厅公开《通知公告》 |
| `2_产学研联合基金` | `enterprise` | `html_list` | `cloud` | CCF 官网公开《产学研基金》专栏（犀牛鸟/胡杨林/松果/蚂蚁/字节/安全基金公开申报公告） |
| `3_企业真实难题悬赏` | `enterprise` | `chaspark` / `html_list` | `cloud` | 华为黄大年茶思屋公开《难题揭榜》、阿里云天池/安全公开赛题公告 |
| `4_全球大厂与实验室博客` | `blog` | `rss` | `cloud` | OpenAI News, Anthropic Research, Google DeepMind Blog, Meta FAIR, HuggingFace Blog, Microsoft Security / AI Blog |
| `5_深度科技媒体与播客` | `blog` | `rss` | `cloud` | MIT Tech Review AI, Latent Space Podcast, Import AI, Simon Willison |
| `6_微信公众号情报源` | `wechat` | `rss` | `local` | 经本地 `wewe-rss`/`RSSHub` 订阅：机器之心、量子位、新智元、晚点 LatePost、国家自然科学基金委员会官微、清华/北大/上交 AI 院公开号 |
| `7_Twitter大牛与机构` | `twitter` | `twitter` | `local` | 经本机 `OpenCLI` 只读浏览公开主页：`@karpathy`, `@AnthropicAI`, `@OpenAI`, `@DawnSongTweet`, `@percyliang`, `@DrJimFan`, `@QwenLM`, `@DeepSeek_AI` 等 |
| `8_小红书科研风向与招人` | `xiaohongshu` | `xhs` | `local` | 经本机 `OpenCLI` 搜索公开笔记：`AI博士后招聘 / 课题组招生`、`国自然青年基金 / 联合基金经验`、`NeurIPS / ICML / USENIX Security 现场`、`Agent安全 / 智能体攻防` |
| `9_顶会截稿与公开补盲` | `github` / `web` | `ccf_ddl` / `web_search` | `cloud` | `ccfddl/ccf-deadlines` 开源 YAML；公开搜索引擎增量检索 `"申报指南" OR "揭榜挂帅" "人工智能"` |

### 3.2 飞书多维表格《情报监控源配置》列定义（双向同步）
用户在飞书多维表格中按 `分类组` 分组视图即可像管 Excel 一样管理所有监控项：

| 列名 | 类型 | 说明 |
|---|---|---|
| `源ID` | 文本 | 唯一标识，如 `gov-nsfc-guides`、`tw-karpathy`、`xhs-ai-postdoc`（新增行留空时自动按名称生成） |
| `分类组` | 单选 | 上述 9 个分类组之一 |
| `监控源名称` | 文本 | 如 `国家自然科学基金委-公开项目指南`、`Andrej Karpathy (@karpathy)` |
| `适配器` | 单选 | `rss` / `html_list` / `chaspark` / `ccf_ddl` / `web_search` / `twitter` / `xhs` |
| `运行通道` | 单选 | `cloud`（云端定时） / `local`（本机定时） |
| `默认情报类别` | 单选 | `grant`（项目申报） / `demand`（产业需求） / `trend`（科研风向） / `policy`（法规安全） / `deadline`（顶会日程） |
| `目标地址或账号或关键词` | 文本 | RSS URL / 公开列表页 URL / `@handle` / 小红书搜索关键词 |
| `过滤与解析规则JSON` | 文本 | 可选 JSON，如 `{"item_selector": "ul.list li a", "must_keywords": ["人工智能","安全","基金"], "min_likes": 30}` |
| `绑定研究方向` | 多选/文本 | 可绑定 `interests` 中的方向名，留空则由 LLM 自动归类 |
| `权重` | 数字 | `0.5 ~ 3.0`（影响情报总分与推送优先级） |
| `状态` | 单选 | `active`（启用） / `paused`（暂停） / `deleted`（标记删除，同步时从 D1 软删/移除） |
| `最近成功时间` | 文本(只读回写) | Worker 自动回写该源最近一次成功采集时间 |
| `健康状态` | 单选(只读回写) | `正常` / `连续失败告警` / `robots跳过` / `待登录刷新` |

---

## 4. 数据库 Schema 设计（Cloudflare D1 `0004_intel.sql`）

```sql
-- Migration: 0004_intel.sql
-- Research Intelligence Monitor tables (decoupled from core papers tables)

-- 1. Tabular registry of everything being monitored (full CRUD + Bitable 2-way sync)
CREATE TABLE IF NOT EXISTS intel_sources (
  id TEXT PRIMARY KEY,
  category_group TEXT NOT NULL,           -- e.g. '1_政务公开申报指南', '7_Twitter大牛与机构'
  name TEXT NOT NULL,
  adapter TEXT NOT NULL,                  -- 'rss' | 'html_list' | 'chaspark' | 'ccf_ddl' | 'web_search' | 'twitter' | 'xhs'
  runtime TEXT NOT NULL DEFAULT 'cloud',  -- 'cloud' | 'local'
  channel TEXT NOT NULL,                  -- 'gov' | 'enterprise' | 'blog' | 'wechat' | 'twitter' | 'xiaohongshu' | 'github' | 'web'
  default_category TEXT NOT NULL,         -- 'grant' | 'demand' | 'trend' | 'policy' | 'deadline'
  target TEXT NOT NULL,                   -- Feed URL / Public Page URL / @handle / Search Query
  rules_json TEXT NOT NULL DEFAULT '{}',  -- Selector, keyword whitelist, min_likes, max_items_per_run
  topics_json TEXT NOT NULL DEFAULT '[]', -- Optional preset topic bindings
  weight REAL NOT NULL DEFAULT 1.0,
  status TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'paused' | 'deleted'
  source_origin TEXT NOT NULL DEFAULT 'preset', -- 'preset' | 'api' | 'bitable'
  etag TEXT,
  last_cursor TEXT,
  last_ok_at TEXT,
  last_error TEXT,
  health_status TEXT NOT NULL DEFAULT 'idle', -- 'idle' | 'ok' | 'warn' | 'blocked_robots' | 'auth_needed'
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_intel_sources_runtime_status
  ON intel_sources(runtime, status);
CREATE INDEX IF NOT EXISTS idx_intel_sources_group
  ON intel_sources(category_group, status);

-- 2. Structured intelligence items (compact metadata & insights in D1; long texts archived in intel/YYYYMM/*.md)
CREATE TABLE IF NOT EXISTS intel_items (
  id TEXT PRIMARY KEY,                    -- 'intel_YYYYMMDD_<8char>'
  url_hash TEXT NOT NULL UNIQUE,          -- SHA1 of normalized primary_url
  category TEXT NOT NULL,                 -- 'grant' | 'demand' | 'trend' | 'policy' | 'deadline'
  sub_type TEXT NOT NULL DEFAULT '',      -- 'nsfc' | 'most' | 'provincial' | 'ccf_fund' | 'chaspark' | 'lab_blog' | 'interview' | 'recruit' | 'social_post' | 'cfp'
  title_raw TEXT NOT NULL,
  title_zh TEXT NOT NULL,
  summary_zh TEXT NOT NULL,               -- 150~300 chars concise factual summary
  takeaway_zh TEXT NOT NULL DEFAULT '',   -- 1~2 sentences actionable research/grant takeaway
  primary_url TEXT NOT NULL,
  archive_md_path TEXT,                   -- Optional relative path under docs/ e.g. 'intel/202612/20261227_ccf_ant.md'
  source_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  author_or_org TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL,

  -- Grant / Industry Bounty / CFP structured fields
  funder TEXT,                            -- e.g. '国家自然科学基金委', 'CCF-蚂蚁科研基金', '华为茶思屋'
  funding_amount TEXT,                    -- e.g. '30-50万元/项'
  deadline_at TEXT,                       -- ISO date 'YYYY-MM-DD' for countdown & sorting
  eligibility TEXT,                       -- e.g. '国内高校/科研院所全职学者'
  tracking_status TEXT NOT NULL DEFAULT 'unreviewed', -- 'unreviewed' | 'interested' | 'applying' | 'submitted' | 'ignored'

  -- Cross-linking with existing AI-Papers tables
  topics_json TEXT NOT NULL DEFAULT '[]',            -- Matched interest names
  entities_json TEXT NOT NULL DEFAULT '[]',          -- Matched tracked_entities display names
  related_paper_ids_json TEXT NOT NULL DEFAULT '[]', -- Up to 5 related paper_ids from `papers` table
  sources_json TEXT NOT NULL DEFAULT '[]',           -- Clustered corroborating sources [{source_id, name, url, channel, published_at}]
  metrics_json TEXT NOT NULL DEFAULT '{}',           -- {likes, retweets, replies, views}

  score REAL NOT NULL DEFAULT 0.0,        -- 0~10 relevance & value score
  feishu_notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_intel_items_cat_pub
  ON intel_items(category, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_intel_items_deadline
  ON intel_items(category, deadline_at ASC);
CREATE INDEX IF NOT EXISTS idx_intel_items_score
  ON intel_items(score DESC, published_at DESC);

-- 3. Fast URL fingerprint lookup table (covers both primary & clustered secondary URLs)
CREATE TABLE IF NOT EXISTS intel_seen_urls (
  url_hash TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  seen_at TEXT NOT NULL
);
```

> **向后兼容**：同时将现有 `sync_state.entity_type` 支持枚举在 TypeScript 层扩展增加 `'intel_source' | 'intel_grant'`（SQLite `TEXT` 列无需 `ALTER TABLE`）。

---

## 5. REST API 接口契约

所有 `/api/intel/*` 管理与写入接口统一复用现有的 `requireBearerAuth`（`Authorization: Bearer <API_TOKEN>`）；公开快照接口 `/public/intel/snapshot` 只读免鉴权并配边缘缓存。

### 5.1 监控目标管理接口（完整 CRUD，`routes_sources.ts`）

| 方法与路径 | 功能 | 请求参数 / Body 要点 | 返回结构 |
|---|---|---|---|
| `GET /api/intel/sources` | 查询监控源列表 | Query: `runtime=cloud\|local`, `status=active\|paused`, `group=...`, `channel=...` | `{ sources: IntelSource[] }` |
| `POST /api/intel/sources` | 新增单个或批量种子监控源 | Body: `{ id?, category_group, name, adapter, runtime, channel, default_category, target, rules?, topics?, weight?, status? }`（支持单对象或 `{ sources: [...] }` 幂等导入） | `201 { source }` 或 `{ upserted: number }` |
| `PATCH /api/intel/sources/:id` | 修改配置/启停/回写游标健康度 | Body: 任意可改字段子集（`name, target, rules, weight, status, category_group, last_cursor, health_status...`） | `200 { source }` |
| `DELETE /api/intel/sources/:id` | 删除监控源 | Query: `hard=true`（物理删除）或默认软删除置 `status='deleted'`（便于多维表格双向同步感知） | `200 { deleted: true, id }` |

### 5.2 情报采集入库与管理接口（`routes_items.ts`）

| 方法与路径 | 功能 | 说明 |
|---|---|---|
| `POST /api/intel/check-hashes` | 批量 URL 去重预检 | 输入 `{ url_hashes: string[] }`（单批最多 500 个），返回 `{ existing: Record<url_hash, item_id> }`，让采集器在调 LLM 前过滤所有旧链接 |
| `POST /api/intel/ingest` | 批量幂等写入/合并情报 | 输入 `{ items: EnrichedIntelItem[], source_statuses?: SourceRunReport[] }`；支持新条目插入、同 `item_id` 多信源追加合并，并原子更新 `intel_sources` 的 `last_ok_at / consecutive_failures` |
| `GET /api/intel/items` | 分页筛选情报 | Query: `category`, `topic`, `channel`, `tracking_status`, `q`, `open_only=true`, `limit`, `offset` |
| `PATCH /api/intel/items/:id` | 更新项目跟进状态或人工修正 | 支持修改 `tracking_status`（如改成 `applying` 拟申报）、`deadline_at`、`score`、`topics` |
| `DELETE /api/intel/items/:id` | 删除噪音条目 | 移除指定 `intel_items`（保留 `intel_seen_urls` 墓碑防止下次重抓） |

### 5.3 公开态势快照接口（`routes_public.ts`）
- `GET /public/intel/snapshot`（配 CORS 允许 `SITE_BASE_URL` 访问 + `Cache-Control: public, max-age=300, stale-while-revalidate=600`）：
  - 一次性返回前端渲染所需的轻量投影视图（总大小控制在 `< 150 KB`）：
    - `generated_at`: 快照生成时间
    - `summary`: `{ open_grants_count, closing_soon_count, today_new_count, active_sources_count, healthy_sources_count }`
    - `grants`: 当前未过期（或最近 7 天刚截止）的 `grant` 列表（按 `deadline_at ASC, score DESC` 排序，最多 40 条）
    - `demands`: 最近 30 天高分国家与产业真需求/茶思屋悬赏（最多 40 条）
    - `trends`: 最近 14 天全球风向、大厂博客、公众号、Twitter 大牛与小红书精选（最多 60 条）
    - `deadlines`: 未来 120 天顶会 CFP 截稿日程（最多 30 条）
    - `topic_pulse`: 各研究方向近 14 天 `{ topic, papers_count, trends_count, grants_demands_count }` 三流共振统计
    - `related_papers_map`: 被上述情报引用的站内 `paper_id -> { title_zh, topic, published_date, site_url }` 字典
    - `source_health_by_group`: 9 大分类组的最近同步时间与健康灯汇总

---

## 6. 采集、清洗与合规执行细节

### 6.1 合规守卫模块（`pipeline/intel/compliance.py`）
所有公开网页适配器（`html_list_adapter`、`chaspark_adapter`、`search_adapter`）发起请求前必须经过 `ComplianceGuard`：
1. **协议与内网地址拦截**：仅允许 `https://` 或 `http://` 公网域名；拒绝任何私有 IP、非标准管理端口、以及黑名单路径前缀（如包含 `/login`、`/isis`、`/admin`、`/internal`、`/portal/auth` 等登录申报系统路径）。
2. **`robots.txt` 缓存校验**：每个域名首次访问时拉取并解析 `urllib.robotparser.RobotFileParser`（内存+本地缓存 24h）；若目标路径对标准爬虫 `can_fetch()` 返回 `False`，立即返回 `BlockedByRobotsError`，将该源 `health_status` 记为 `blocked_robots`，绝不强抓。
3. **域名级串行节流器（Per-Domain Rate Limiter）**：记录每个域名的上次请求时间戳，同域名两次 HTTP 请求间隔强制 `>= 3.0s`（社交适配器强制 `3.5~5.5s` 随机抖动），单次请求超时 15s，遇到 `401 / 403 / 429 / 503` 或响应正文检测到验证码特征词时**零重试直接熔断该源**。

### 6.2 各渠道采集器关键实现规范
- **`html_list_adapter.py`（公开政务通知栏 & CCF 基金）**：
  - 拉取列表页 HTML → 用 `BeautifulSoup` 按 `rules_json.item_selector` 提取 `(title, href, date_hint)` → 过滤掉标题未命中 `rules_json.must_keywords` 的无关行政通知（如财务报销、人事任免） → 规范化 URL 并调 Worker `check-hashes` → 仅对未见过的最多 `max_items_per_run`（默认 5 条）拉取详情页 → 用 `trafilatura` 提取干净正文 Markdown。
- **`twitter_adapter.py`（本机只读大牛动态）**：
  - 优先检测本机 `opencli` 可用性，执行 `opencli twitter user-posts <handle> -f yaml`；若未开 Chrome，可选回退到用户显式配置过环境变量的 `twitter-cli`；过滤纯回复/过短无信息推文。
- **`xhs_adapter.py`（本机只读小红书高价值笔记）**：
  - 严格两步走：第一步执行 `opencli xiaohongshu search "<keyword>" -f yaml`，在列表结果中按 `likes >= min_likes`（默认 30，招聘/基金类默认 10）和负面词黑名单（排除考研培训广告、代写论文营销号）粗筛；第二步仅取排名前 `max_detail_notes`（默认每词最多 5 篇）带完整 `xsec_token` 的 URL，间隔 `3.5~5.5s` 调 `opencli xiaohongshu note "<url>" -f yaml` 获取正文。
- **`wechat_rss_adapter.py`（本地公众号容器）**：
  - 提供 `docker/intel-local/docker-compose.yml`（编排 `cooderl/wewe-rss` 与 `diygod/rsshub`），统一暴露标准 RSS 地址如 `http://127.0.0.1:4000/feeds/<mp_id>.atom`，直接复用 `rss_adapter` 解析，无需任何微信客户端注入。

### 6.3 清洗、聚类与双模型 LLM 分析契约（对齐 `AI Papers Daily` 的 `ranking.py` + `writer.py`）
完全复用 `pipeline/config.py` 中的 `Settings.from_env()`（`OPENAI_API_KEY`、`OPENAI_BASE_URL`、`FAST_MODEL`、`WRITER_MODEL`）与 `openai.OpenAI` 客户端依赖注入模式：
1. **7 日同事件聚类（`cluster.py`）**：
   - 将新帖子标题与正文前 200 字提取中英文关键词/实体集合，与最近 7 天已入库的 `intel_items` 计算加权 Jaccard 相似度；若相似度 `>= 0.55`（或指向同一个外部 arXiv ID / GitHub Repo / 同一份官方指南标题），归并入已有 `item_id` 的 `sources_json`，不再重复生成新卡片。
2. **第一级：启发式粗筛 + `FAST_MODEL` 10 条批量结构化提炼（`enricher.py`，对标 `pipeline/ranking.py`）**：
   - 先用确定性关键词与 `pipeline.ranking.match_watchlist` 计算基础启发式分与命中关注学者/机构；若 `llm_client is None` 或接口异常，自动优雅回退到确定性启发式结果，绝不中断流水线。
   - 按 **每批 10 条** 调用 `llm_client.chat.completions.create(model=settings.fast_model, temperature=0.2, ...)`，输出 JSON 数组，单元素 Schema：
     ```json
     {
       "is_relevant": true,
       "category": "grant",
       "sub_type": "ccf_fund",
       "title_zh": "2027 CCF-蚂蚁科研基金「智能体安全专项」发布公开申报指南",
       "summary_zh": "...",
       "takeaway_zh": "重点征集 MCP 工具链权限隔离与长程记忆抗投毒方向，与课题组近期 Agent 安全方向高度契合。",
       "topics": ["Agent 安全", "智能体攻防"],
       "entities": ["Ant Group"],
       "funder": "CCF-蚂蚁科研基金",
       "funding_amount": "20-30万元/项",
       "deadline_at": "2027-02-15",
       "eligibility": "国内高校及科研院所全职教师/研究人员",
       "score": 9.2
     }
     ```
   - 若 `is_relevant == false` 或 `score < 4.5`，仍把 `url_hash` 记入 `intel_seen_urls`（标记为已阅过滤，避免下次重抓重算），但不写入 `intel_items` 展示表。
3. **第二级：`WRITER_MODEL` 高价值指南/长文深度拆解（`archiver.py`，对标 `pipeline/writer.py`）**：
   - 对高分公开申报指南（`category == 'grant'` 且 `score >= 8.0`）、高价值企业难题悬赏或重磅大牛深度访谈，调用 `llm_client.chat.completions.create(model=settings.writer_model, ...)`（含 `max_retries=2` 与 YAML Frontmatter 解析校验，复用 `parse_article_frontmatter`），生成独立归档长文（如拆解一份基金指南的核心资助课题、申报限制、与课题组现有方向的结合建议），按模块分目录落盘至 `intel/{grants,demands,trends}/YYYYMM/*.md`。

---

## 7. 飞书与多模块并列站点展示设计（零侵入 `AI Papers Daily`）

### 7.1 飞书多维表格新增 2 张同步表（`bitable_intel.ts`）
在现有飞书多维表格中新增两张表（环境变量选配 `BITABLE_INTEL_SOURCES_TABLE_ID` 与 `BITABLE_INTEL_GRANTS_TABLE_ID`，未配置时自动跳过，不影响原论文系统）：
1. **《情报监控源配置》**：双向同步 `intel_sources`，支持在表格中直接增删改查所有监控目标。
2. **《可申报项目与需求池》**：同步 `category IN ('grant', 'demand')` 的高分条目，其中 **`跟进状态`（未评估 / 关注中 / 拟申报 / 已提交 / 忽略）** 支持在飞书表格修改后反向同步回 D1 `tracking_status`。

### 7.2 飞书群消息与指令扩展
- **高优新项目即时提醒**：每次 `POST /api/intel/ingest` 入库时，若存在 `category == 'grant'` 且 `score >= 8.0` 的全新公开申报指南，或 `tracking_status == 'applying'` 的项目距 `deadline_at` 恰剩 7 天，自动推一张简洁飞书卡片（与每日论文卡片完全独立，互不阻塞）。
- **群 `@机器人` 新指令**：保留 `/add`、`/topics`、`/rank`、`/me` 原样不动，新增：
  - `/grants`：返回当前未截止的对口可申报项目与茶思屋悬赏 Top 10（附截止剩余天数与申报链接）。
  - `/intel`（或 `/intel Agent安全`）：返回近 3 天该方向高分科研风向、大牛发声与产业需求摘要。

### 7.3 站点顶层多模块平级导航设计（`AI Papers Daily` 作为并列模块之一）
启用 MkDocs Material 原生的 `navigation.tabs`（顶部一级模块导航栏），把各个业务模块并列排布，**且 100% 保留现有 `AI Papers Daily` 的所有文章 URL 路径（`YYYYMM/*.md`）与首页/分类阅读体验**：

```text
顶部一级并列模块栏 (navigation.tabs):
┌───────────────────┬──────────────────┬──────────────────┬──────────────────┬──────────────────┐
│ 📄 AI Papers Daily │ 🌐 情报态势总台   │ 💰 项目申报雷达   │ 🏛️ 国家与产业需求 │ 📡 全球科研风向   │
│ (现有论文模块不动) │ (/monitor/)      │ (/grants/)       │ (/demands/)      │ (/trends/)       │
└───────────────────┴──────────────────┴──────────────────┴──────────────────┴──────────────────┘
```

1. **构建解耦**：现有 `site_builder/build_mkdocs.py` 中对 `papers/YYYYMM/*.md` 的扫描与生成逻辑保持原样；独立的 `site_builder/build_intel.py` 负责生成并列模块的 `docs/monitor/`、`docs/grants/`、`docs/demands/`、`docs/trends/` 页面并返回附加的一级 `nav` Tab 节点，若 `intel` 尚未初始化或无数据，`AI Papers Daily` 单独构建依然 100% 正常通过。
2. **双层数据快照（0ms 首屏 + 动态刷新）**：页面内置构建期静态快照 `docs/assets/intel_snapshot.json`，打开后异步请求 Worker `GET /public/intel/snapshot` 无感刷新最新数据。
3. **`🌐 情报态势总台 (/monitor/)` 模块化面板布局（参考 `worldmonitor`）**：
   - **顶部全局控制台**：研究方向筛选胶囊（与 `AI Papers Daily` 共享同一套方向名）+ 渠道开关（政务/基金/茶思屋/大厂博客/公众号/Twitter/小红书）+ 9 类监控源健康状态灯。
   - **面板 A — 💰 可申报项目雷达（按截止倒计时排序）**：展示资助方、金额、截止剩余天数徽章（`<14天` 红色高亮）、申报资格、立项启示、深度拆解全文链接。
   - **面板 B — 🏛️ 国家与真实产业需求（含茶思屋悬赏 & 安全法规/事故）**：展示发榜方、痛点摘要、课题组切入建议。
   - **面板 C — 📡 全球科研风向 & 大牛/招人信号**：聚合大厂官方博客、公众号专访、Twitter 大牛动态、小红书课题组招人/顶会笔记，多信源报道自动折叠为徽章。
   - **面板 D — ⏰ 学术作战日历 & 跨模块共振榜**：展示近期顶会 CFP 截稿倒计时，以及哪些研究方向近期同时在 **「AI Papers Daily 论文 + 全球风向 + 项目申报/产业需求」** 三个模块出现信号共振。
   - **跨模块关联抽屉**：点击任一情报卡片上的「🔗 关联 AI Papers Daily 解读 (N)」，就地展开同方向近期已解读的论文列表，实现多模块平级联动。

---

## 8. 测试策略与分阶段实施路线划分

为保证代码高质量、每次变更可独立验证，实施计划将拆分为 **4 个顺序解耦阶段（Phases）**：

- **Phase 1：D1 数据底座、监控源分类 CRUD API 与飞书表格双向管理（`worker/src/intel/`）**
  - 交付 `0004_intel.sql`、`intel_sources` 完整 CRUD API、`check-hashes` / `ingest` / `/public/intel/snapshot` 接口、飞书多维表格《情报监控源配置》与《可申报项目池》同步模块，配齐 Vitest 单元测试。
- **Phase 2：合规守卫、统一清洗关联管线与公开云端源采集（`pipeline/intel/` + GitHub Actions）**
  - 交付 `config/intel_sources.yaml` 分类种子表、`compliance.py`（`robots.txt` + 域名限速 + 公开路径守卫）、`rss` / `html_list` / `chaspark` / `ccf_ddl` / `search` 适配器、7 日聚类、LLM 结构化提炼、站内论文关联器、`intel/YYYYMM/*.md` 归档与 `.github/workflows/intel-cloud.yml`，配齐 pytest 测试。
- **Phase 3：本地公众号 + Twitter 大牛 + 小红书采集接入（`docker/intel-local/` + 本地适配器）**
  - 交付 `wewe-rss + rsshub` 本地一键容器编排、`twitter_adapter.py` 与 `xhs_adapter.py`（基于 `OpenCLI` 只读限速采集与高噪粗筛）、macOS `launchd` 定时脚本与一键巡检命令。
- **Phase 4：论文阅读站 `/intel/` 多面板融合页与飞书群 `/grants` `/intel` 卡片联动（`site_builder/` + Worker 卡片）**
  - 交付 `build_intel.py`、`intel-monitor.js/css` 四面板态势页、论文双向跳转抽屉，以及飞书群新项目提醒卡片与机器人快捷指令。
