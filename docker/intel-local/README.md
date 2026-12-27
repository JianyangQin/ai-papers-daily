# 本地社交与微信公众号采集通道（Local Collector）

本目录用于在本机（Mac / 个人主机，住宅网络环境）运行 **微信公众号（`wewe-rss` + `RSSHub`）**、**Twitter/X** 与 **小红书** 的低频只读采集，再统一推送到 Cloudflare Worker D1。

## 1. 启动微信公众号 RSS 容器（仅监听 127.0.0.1）

```bash
cd docker/intel-local
docker compose up -d
```

- 打开 `http://127.0.0.1:4000` 登录微信读书订阅你关注的公众号（如：机器之心、量子位、新智元、晚点 LatePost、国家自然科学基金委员会官微、各高校 AI 研究院官微）。
- 聚合 Feed 地址：`http://127.0.0.1:4000/feeds/all.atom`（已预置在 `config/intel_sources.yaml` 的 `wechat-all-feed`）。

## 2. Twitter/X 与小红书（复用本机 Chrome OpenCLI 会话）

- 保持 Chrome 打开且已自行登录 `x.com` 与 `xiaohongshu.com`，并启用 OpenCLI 浏览器扩展。
- 采集器强制只读、单条间隔 `3.5~5.5s`、单轮严格限额，遇到验证或登录态失效会自动停止并记录 `auth_needed` 状态，不进行任何暴力重试。

## 3. 手动演练与定时任务（macOS launchd）

```bash
# 无副作用本地试跑
uv run python -m pipeline.intel.run_intel --runtime local --dry-run

# 正式同步至 Cloudflare D1
uv run python -m pipeline.intel.run_intel --runtime local
```

如需每日 09:30 & 20:30 自动同步，复制 `launchd.plist.example` 至 `~/Library/LaunchAgents/com.ai-papers.intel-local.plist` 并执行：

```bash
launchctl load -w ~/Library/LaunchAgents/com.ai-papers.intel-local.plist
```
