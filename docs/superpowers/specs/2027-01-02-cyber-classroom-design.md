# 🛡️ 网安课堂（Cybersecurity Daily Classroom）架构设计规格

- **日期**：2027-01-02
- **状态**：已确认并落地（方案 A）
- **定位**：与 `AI Papers Daily` 及科研情报网平行的独立顶栏模块，每日按系统化课纲自动生成「图文讲义 + 纯听觉口语播客音频」，面向通勤与睡前学习场景。

## 1. 模块边界与解耦原则
- **零侵入**：绝不修改 `papers`、`interests`、`intel_*` 表或既有 URL 结构。
- **分层解耦**（单文件保持 <250 行）：
  - `config/cyber_curriculum.yaml`：4 阶段 60 讲系统进阶课纲配置表（可随时增删改排序）。
  - `cyber_class/<stage_slug>/<lesson_id>.md`：持久化课程 Markdown 归档（含 YAML frontmatter、音频代理链接、图文讲义、随堂自测）。
  - `pipeline/cyber/`：独立产课与 TTS 流水线（`models.py`、`lesson_writer.py`、`tts_engine.py`、`audio_host.py`、`client.py`、`run_daily_lesson.py`）。
  - `worker/src/cyber/` + `worker/migrations/0007_cyber_class.sql`：课纲与课程 D1 存储、CRUD API、公开目录及同源音频 `Range` 流式代理 `/media/cyber/:filename`。
  - `site_builder/build_cyber.py` + `site_builder/assets/cyber-player.js`：独立 `🛡️ 网安课堂` Tab、通勤/睡前音频播放器与标准 Podcast RSS (`docs/cyber/podcast.xml`)。
  - `.github/workflows/cyber-daily.yml`：每日 07:30 CST 自动产课、合成音频、上传 Release、提交归档并触发站点发布。

## 2. 4 阶段系统课纲结构（60 讲）
1. **Stage 1（第 1~15 讲）**：网络与密码学底座（CIA/威胁建模、TCP/IP、DNS/DoH、TLS 1.3、AES/RSA/ECC、哈希与签名、PKI/MITM、口令加盐、OAuth2/JWT/MFA 等）
2. **Stage 2（第 16~32 讲）**：Web、系统与漏洞攻防（SQLi、XSS/CSP、CSRF/SSRF、反序列化、越权、OS 权限与沙箱、栈/堆内存安全、供应链投毒、Heartbleed/Log4Shell/XZ 等经典 CVE）
3. **Stage 3（第 33~47 讲）**：现代安全架构与企业防御（零信任、WAF/IDS/SIEM/SOC、容器/K8s 安全、API 网关与 KMS、差分隐私与脱敏、应急响应与溯源、MITRE ATT&CK、等保 2.0/GDPR）
4. **Stage 4（第 48~60 讲）**：AI 与大模型安全衔接（对抗样本与投毒、Prompt Injection、RAG 投毒与隐私泄露、Agent 越权与 MCP 边界、模型窃取与成员推理、AI 红队与可验证护栏）

## 3. 双轨产课与可插拔音频托管
- **双轨生成（`lesson_writer.py`）**：单次 LLM 调用输出严格 JSON，包含：
  - `summary_zh`：120~200 字白话导读；
  - `article_markdown`：图文讲义（背景痛点 → 核心原理白话拆解 → 真实攻防/CVE 案例 → 防御要点 → 随堂 3 题折叠答案）；
  - `spoken_script`：1,400~1,800 字纯口语讲稿（5~7 分钟），无代码符号、无 Markdown 标记、带自然停顿与结尾 30 秒回顾。
- **可插拔 TTS（`tts_engine.py`）**：抽象 `TtsEngine` 接口，默认 `EdgeTtsEngine`（`zh-CN-YunyangNeural` 沉稳男声，语速 `-5%`，48kbps MP3 ≈ 2 MB/讲，带 3 次重试；失败时降级仅发图文并标 `audio_status='pending'`）。
- **零仓库膨胀音频托管（`audio_host.py`）**：默认 `GitHubReleaseAudioHost` 上传至固定 Release tag `cyber-class-audio`，并由 Cloudflare Worker `GET /media/cyber/:filename` 同源流式代理（透传 `Range`、`Accept-Ranges`、`Content-Range` 与 30 天边缘缓存，文件名严格匹配 `^[a-zA-Z0-9._-]+\.mp3$` 防路径穿越）。

## 4. 数据存储与接口合同
- `cyber_topics`：`id`, `lesson_no`, `stage`, `stage_label`, `module`, `title`, `objectives_json`, `status` (`pending|published|skipped`), `updated_at`
- `cyber_lessons`：`id`, `lesson_no`, `topic_id`, `stage`, `stage_label`, `title`, `summary_zh`, `audio_filename`, `audio_url`, `audio_duration_sec`, `audio_size_bytes`, `audio_status`, `site_url`, `published_date`, `created_at`
- 接口：
  - `GET/POST/PATCH/DELETE /api/cyber/topics`（Bearer 鉴权，课纲表格 CRUD）
  - `GET/POST /api/cyber/lessons`（Bearer 鉴权，课程发布记录）
  - `GET /public/cyber/catalog`（公开：4 阶段课纲进度 + 已发布课程清单）
  - `GET /media/cyber/:filename`（公开：国内免梯子直连音频流代理）

## 5. 通勤与睡前播放体验
- `cyber-player.js`：内置倍速（`0.8x~1.5x`）、睡前定时关闭（15/30/45 分钟/播完本讲停止）、快退 15s/快进 30s、`localStorage` 自动断点续播、自动连播下一讲、浏览器 `MediaSession API` 锁屏与耳机线控支持。
- `docs/cyber/podcast.xml`：合规 iTunes RSS 2.0，可直接导入 Apple Podcasts / 小宇宙 / Pocket Casts 订阅。
