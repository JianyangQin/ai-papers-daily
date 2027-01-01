(function () {
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function daysLeftBadge(deadlineAt) {
    if (!deadlineAt) return "";
    var diff = Math.ceil((Date.parse(deadlineAt) - Date.now()) / 86400000);
    if (isNaN(diff)) return '<span class="intel-badge">' + esc(deadlineAt) + "</span>";
    if (diff < 0) return '<span class="intel-badge">已截止 ' + esc(deadlineAt) + "</span>";
    var cls = diff <= 14 ? "intel-badge urgent" : "intel-badge ok";
    return '<span class="' + cls + '">剩 ' + diff + " 天 · " + esc(deadlineAt) + "</span>";
  }

  function renderRelatedPapers(ids, papersMap) {
    if (!ids || !ids.length || !papersMap) return "";
    var links = ids
      .map(function (pid) {
        var p = papersMap[pid];
        if (!p) return "";
        return (
          '<li><a href="' +
          esc(p.site_url) +
          '">[' +
          esc(p.topic) +
          "] " +
          esc(p.title_zh) +
          "</a> (" +
          esc(p.published_date) +
          ")</li>"
        );
      })
      .filter(Boolean);
    if (!links.length) return "";
    return (
      '<details class="intel-papers-details"><summary>🔗 关联 AI Papers Daily 解读 (' +
      links.length +
      ")</summary><ul>" +
      links.join("") +
      "</ul></details>"
    );
  }

  function renderCard(item, papersMap) {
    var badges = [];
    if (item.category === "policy") {
      badges.push('<span class="intel-badge ok">📜 国家政策/战略</span>');
    } else if (item.category === "demand") {
      badges.push('<span class="intel-badge ok">🏭 企业产品/产业落地</span>');
    } else if (item.category === "talent") {
      badges.push('<span class="intel-badge ok">🏅 人才帽子</span>');
    } else if (item.category === "grant") {
      badges.push('<span class="intel-badge">💰 项目申报</span>');
    }
    if (item.region && item.region !== "global") {
      badges.push('<span class="intel-badge">📍 ' + esc(item.region) + "</span>");
    }
    if (item.scope === "frontier") {
      badges.push('<span class="intel-badge">🚀 跨界新风向</span>');
    }
    if (item.funder) badges.push('<span class="intel-badge">' + esc(item.funder) + "</span>");
    if (item.funding_amount) badges.push('<span class="intel-badge">' + esc(item.funding_amount) + "</span>");
    if (item.deadline_at) badges.push(daysLeftBadge(item.deadline_at));
    if (item.sources && item.sources.length > 1) {
      badges.push('<span class="intel-badge">' + item.sources.length + " 个信源</span>");
    }
    (item.topics || []).slice(0, 3).forEach(function (t) {
      badges.push('<span class="intel-badge">' + esc(t) + "</span>");
    });

    var archiveLink = item.archive_md_path
      ? ' · <a href="../' + esc(item.archive_md_path.replace(/\.md$/, "/")) + '">中文深度拆解</a>'
      : "";

    return (
      '<div class="intel-card">' +
      '<div class="intel-card-title"><a href="' +
      esc(item.primary_url) +
      '" target="_blank" rel="noopener">' +
      esc(item.title_zh || item.title_raw) +
      "</a>" +
      archiveLink +
      "</div>" +
      '<div class="intel-meta">' +
      badges.join("") +
      "</div>" +
      '<div class="intel-summary">' +
      esc(item.summary_zh) +
      "</div>" +
      (item.takeaway_zh
        ? '<div class="intel-takeaway">💡 ' + esc(item.takeaway_zh) + "</div>"
        : "") +
      renderRelatedPapers(item.related_paper_ids, papersMap) +
      "</div>"
    );
  }

  /* ==================== 四象限机会雷达图 (SVG) ==================== */
  function renderQuadrantRadarSvg(points) {
    if (!points || !points.length) {
      return '<div class="intel-empty">等待首次跨源研判完成后生成四象限机会雷达图...</div>';
    }
    var W = 560, H = 340, padL = 46, padR = 24, padT = 24, padB = 38;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;
    var midX = padL + plotW / 2;
    var midY = padT + plotH / 2;

    var dots = points
      .map(function (pt, idx) {
        var ind = Math.max(5, Math.min(95, Number(pt.industry_score || 50)));
        var aca = Math.max(5, Math.min(95, Number(pt.academic_score || 50)));
        var cx = padL + (ind / 100) * plotW;
        var cy = padT + ((100 - aca) / 100) * plotH;
        var r = Math.max(7, Math.min(18, 6 + Math.sqrt((pt.jobs || 0) / 12 + (pt.papers || 0) * 2)));
        var fill =
          aca >= 50 && ind >= 50
            ? "#ef4444"
            : ind >= 50
              ? "#10b981"
              : aca >= 50
                ? "#6366f1"
                : "#94a3b8";
        var labelY = idx % 2 === 0 ? cy - r - 5 : cy + r + 12;
        return (
          '<g><circle cx="' +
          cx.toFixed(1) +
          '" cy="' +
          cy.toFixed(1) +
          '" r="' +
          r.toFixed(1) +
          '" fill="' +
          fill +
          '" fill-opacity="0.78" stroke="#fff" stroke-width="1.5"><title>' +
          esc(pt.topic + " | " + pt.quadrant + " | " + (pt.note_zh || "")) +
          "</title></circle>" +
          '<text x="' +
          cx.toFixed(1) +
          '" y="' +
          labelY.toFixed(1) +
          '" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">' +
          esc(pt.topic.slice(0, 11)) +
          "</text></g>"
        );
      })
      .join("");

    return (
      '<svg viewBox="0 0 ' +
      W +
      " " +
      H +
      '" style="width:100%;height:auto;display:block">' +
      '<rect x="' + padL + '" y="' + padT + '" width="' + plotW / 2 + '" height="' + plotH / 2 + '" fill="rgba(99,102,241,0.06)"/>' +
      '<rect x="' + midX + '" y="' + padT + '" width="' + plotW / 2 + '" height="' + plotH / 2 + '" fill="rgba(239,68,68,0.08)"/>' +
      '<rect x="' + padL + '" y="' + midY + '" width="' + plotW / 2 + '" height="' + plotH / 2 + '" fill="rgba(148,163,184,0.06)"/>' +
      '<rect x="' + midX + '" y="' + midY + '" width="' + plotW / 2 + '" height="' + plotH / 2 + '" fill="rgba(16,185,129,0.08)"/>' +
      '<line x1="' + midX + '" y1="' + padT + '" x2="' + midX + '" y2="' + (H - padB) + '" stroke="rgba(128,128,160,0.45)" stroke-dasharray="4 3"/>' +
      '<line x1="' + padL + '" y1="' + midY + '" x2="' + (W - padR) + '" y2="' + midY + '" stroke="rgba(128,128,160,0.45)" stroke-dasharray="4 3"/>' +
      '<rect x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="none" stroke="rgba(128,128,160,0.35)"/>' +
      '<text x="' + (padL + 8) + '" y="' + (padT + 15) + '" font-size="10.5" fill="#6366f1" font-weight="700">🔬 学术前沿探索</text>' +
      '<text x="' + (W - padR - 8) + '" y="' + (padT + 15) + '" text-anchor="end" font-size="10.5" fill="#dc2626" font-weight="700">🔥 产学共振主赛道</text>' +
      '<text x="' + (padL + 8) + '" y="' + (H - padB - 7) + '" font-size="10.5" fill="#64748b">👀 早期观察区</text>' +
      '<text x="' + (W - padR - 8) + '" y="' + (H - padB - 7) + '" text-anchor="end" font-size="10.5" fill="#059669" font-weight="700">🌊 产业蓝海/缺口</text>' +
      '<text x="' + midX + '" y="' + (H - 10) + '" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.8">产业与资本牵引力（大厂在招岗位 + 政府/企业基金）→</text>' +
      '<text x="14" y="' + midY + '" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.8" transform="rotate(-90 14 ' + midY + ')">学术与前沿热度 →</text>' +
      dots +
      "</svg>"
    );
  }

  /* ==================== 四流共振矩阵热力表 ==================== */
  function heatCell(val, maxVal, colorRgb) {
    var ratio = maxVal > 0 ? Math.min(1, val / maxVal) : 0;
    var alpha = val > 0 ? (0.14 + ratio * 0.55).toFixed(2) : "0.03";
    return (
      '<td style="text-align:center;padding:0.35rem;border-radius:4px;background:rgba(' +
      colorRgb +
      "," +
      alpha +
      ');font-weight:' +
      (val > 0 ? "700" : "400") +
      '">' +
      val +
      "</td>"
    );
  }

  function renderConvergenceMatrix(points) {
    if (!points || !points.length) return '<div class="intel-empty">暂无多流共振矩阵</div>';
    var maxP = Math.max.apply(null, points.map(function (x) { return x.papers || 1; }));
    var maxT = Math.max.apply(null, points.map(function (x) { return x.trends || 1; }));
    var maxG = Math.max.apply(null, points.map(function (x) { return x.grants || 1; }));
    var maxJ = Math.max.apply(null, points.map(function (x) { return x.jobs || 1; }));

    var rows = points
      .map(function (pt) {
        return (
          "<tr>" +
          "<td><strong>" + esc(pt.topic) + '</strong><div style="font-size:0.68rem;opacity:0.75">' + esc(pt.note_zh || "") + "</div></td>" +
          heatCell(pt.papers || 0, maxP, "99,102,241") +
          heatCell(pt.trends || 0, maxT, "14,165,233") +
          heatCell(pt.grants || 0, maxG, "245,158,11") +
          heatCell(pt.jobs || 0, maxJ, "16,185,129") +
          '<td><span class="intel-badge">' + esc(pt.quadrant || "-") + "</span></td>" +
          "</tr>"
        );
      })
      .join("");

    return (
      '<div style="overflow-x:auto"><table style="width:100%;font-size:0.75rem;border-collapse:separate;border-spacing:4px">' +
      "<thead><tr><th align='left'>赛道与定性</th><th>📄 论文</th><th>📡 风向</th><th>💰 基金</th><th>💼 招人</th><th align='left'>象限结论</th></tr></thead>" +
      "<tbody>" +
      rows +
      "</tbody></table></div>"
    );
  }

  /* ==================== 情报态势总台：真正的跨源综合研判与决策中心 ==================== */
  function renderMonitorHub(root, data) {
    var s = data.summary || {};
    var syn = data.synthesis;
    var trends = data.trends || [];
    var coreCnt = trends.filter(function (t) { return t.scope !== "frontier"; }).length;
    var frontierCnt = trends.filter(function (t) { return t.scope === "frontier"; }).length;
    var totalTrends = coreCnt + frontierCnt || 1;
    var frontierPct = Math.round((frontierCnt / totalTrends) * 100);

    var radarPoints = (syn && syn.radar_points && syn.radar_points.length)
      ? syn.radar_points
      : (data.topic_pulse || []).slice(0, 8).map(function (tp) {
          return {
            topic: tp.topic,
            academic_score: Math.min(95, tp.papers_count * 12 + tp.trends_count * 10 + 15),
            industry_score: Math.min(95, tp.grants_demands_count * 20 + 20),
            papers: tp.papers_count,
            trends: tp.trends_count,
            grants: tp.grants_demands_count,
            jobs: 0,
            quadrant: tp.grants_demands_count > 0 ? "🔥 产学共振主赛道" : "🔬 学术前沿探索",
            note_zh: "等待大模型综合研判生成",
          };
        });

    var recKindMeta = {
      research: { icon: "🔬", label: "论文与科研选题建议" },
      grant: { icon: "💰", label: "项目与人才申报建议" },
      career: { icon: "💼", label: "招聘风向与能力补齐" },
    };

    var recsHtml =
      syn && syn.recommendations && syn.recommendations.length
        ? syn.recommendations
            .map(function (r) {
              var m = recKindMeta[r.kind] || recKindMeta.research;
              var priCls = r.priority === "high" ? "intel-badge urgent" : "intel-badge ok";
              return (
                '<div class="intel-card">' +
                '<div class="intel-meta"><span class="intel-badge">' +
                m.icon +
                " " +
                m.label +
                '</span><span class="' +
                priCls +
                '">' +
                (r.priority === "high" ? "高优先级" : "建议跟进") +
                "</span></div>" +
                '<div class="intel-card-title">' +
                esc(r.title) +
                "</div>" +
                '<div class="intel-summary">' +
                esc(r.rationale_zh) +
                "</div></div>"
              );
            })
            .join("")
        : '<div class="intel-empty">运行一次云端综合研判后，这里将自动生成针对性的选题、申报与招聘风向行动建议。</div>';

    var convHtml =
      syn && syn.convergences && syn.convergences.length
        ? syn.convergences
            .map(function (c) {
              var stBadges = (c.streams || [])
                .map(function (st) {
                  return '<span class="intel-badge ok">' + esc(st) + "</span>";
                })
                .join("");
              return (
                '<div class="intel-card">' +
                '<div class="intel-card-title">🔥 ' +
                esc(c.title) +
                "</div>" +
                '<div class="intel-meta">' +
                stBadges +
                "</div>" +
                '<div class="intel-summary"><strong>交叉证据：</strong>' +
                esc(c.evidence) +
                "</div>" +
                '<div class="intel-takeaway">🧭 ' +
                esc(c.analysis_zh) +
                "</div></div>"
              );
            })
            .join("")
        : '<div class="intel-empty">等待跨源共振信号研判...</div>';

    var blindHtml =
      syn && syn.blindspots && syn.blindspots.length
        ? syn.blindspots
            .map(function (b) {
              return (
                '<div class="intel-card">' +
                '<div class="intel-card-title">🌊 盲区/蓝海：' +
                esc(b.domain) +
                "</div>" +
                '<div class="intel-summary"><strong>外部信号：</strong>' +
                esc(b.signal_zh) +
                "</div>" +
                '<div class="intel-summary"><strong>当前缺口：</strong>' +
                esc(b.gap_zh) +
                "</div>" +
                '<div class="intel-takeaway">🚀 破局建议：' +
                esc(b.action_zh) +
                "</div></div>"
              );
            })
            .join("")
        : '<div class="intel-empty">暂无盲区预警（系统将持续对比外部大厂招聘与你当前关注的论文方向）。</div>';

    // Upcoming 90-day timeline combining Grants + Talents + Conference Deadlines
    var timelineItems = []
      .concat(
        (data.grants || []).filter(function (x) { return x.deadline_at; }),
        (data.talents || []).filter(function (x) { return x.deadline_at; }),
        (data.deadlines || []).filter(function (x) { return x.deadline_at; })
      )
      .sort(function (a, b) {
        return String(a.deadline_at).localeCompare(String(b.deadline_at));
      })
      .slice(0, 12);

    var timelineHtml = timelineItems.length
      ? timelineItems
          .map(function (it) {
            var tag = it.category === "deadline" ? "⏰ 顶会" : it.category === "talent" ? "🏅 人才" : "💰 基金";
            return (
              '<div class="intel-card" style="padding:0.45rem 0.65rem">' +
              daysLeftBadge(it.deadline_at) +
              ' <span class="intel-badge">' +
              tag +
              '</span> <a href="' +
              esc(it.primary_url) +
              '" target="_blank" rel="noopener"><strong>' +
              esc(it.title_zh) +
              "</strong></a></div>"
            );
          })
          .join("")
      : '<div class="intel-empty">未来 90 天暂无带明确截止日期的申报/顶会事件。</div>';

    root.innerHTML =
      '<div class="intel-bar">' +
      '<div class="intel-kpis">' +
      '<span class="intel-kpi">💼 全球AI在招<strong><a href="../jobs/">' + (s.total_job_openings || 0) + "</a></strong></span>" +
      '<span class="intel-kpi">💰 开放项目/人才<strong><a href="../grants/">' + ((s.open_grants_count || 0) + (s.open_talents_count || 0)) + "</a></strong></span>" +
      '<span class="intel-kpi">📡 跨界新风向占比<strong>' + frontierPct + "%</strong></span>" +
      '<span class="intel-kpi">✅ 监控源健康<strong>' + (s.healthy_sources_count || 0) + "/" + (s.active_sources_count || 0) + "</strong></span>" +
      "</div>" +
      '<div style="font-size:0.75rem;display:flex;gap:0.6rem;flex-wrap:wrap">' +
      '<a href="../grants/">项目与人才明细 ↗</a> · <a href="../trends/">全球风向明细 ↗</a> · <a href="../jobs/">大厂招聘图表 ↗</a>' +
      "</div></div>" +
      // Executive AI Strategic Brief
      '<section class="intel-card" style="margin-bottom:1rem;border-left:4px solid var(--md-primary-fg-color);padding:0.9rem 1.1rem">' +
      '<div style="font-size:0.74rem;opacity:0.75;margin-bottom:0.25rem">🧠 AI 跨源战略综合研判 · ' +
      esc((syn && syn.report_date) || (data.generated_at || "").slice(0, 10)) +
      "（融合论文 × 大厂招聘 × 国家/省市资金 × 全球前沿风向）</div>" +
      '<h2 style="margin:0.1rem 0 0.45rem 0;font-size:1.12rem">' +
      esc((syn && syn.headline_zh) || "正在汇总跨模块情报并生成综合战略研判...") +
      "</h2>" +
      '<p style="margin:0;font-size:0.84rem;line-height:1.65">' +
      esc((syn && syn.executive_summary_zh) || "系统将在云端采集完成后自动融合 5 大模块数据，输出跨源共振分析与可执行建议。") +
      "</p></section>" +
      // Row 1: Visual Charts (4-Quadrant Opportunity Radar + 4-Stream Heatmap Matrix)
      '<div class="intel-grid" style="margin-bottom:1rem">' +
      '<section class="intel-panel"><div class="intel-panel-head"><span>🧭 科研机会四象限雷达图（学术热度 × 产业/资金牵引力）</span><span>悬停看详情</span></div><div class="intel-panel-body">' +
      renderQuadrantRadarSvg(radarPoints) +
      "</div></section>" +
      '<section class="intel-panel"><div class="intel-panel-head"><span>🔗 四流信号共振热力矩阵（论文 · 风向 · 基金 · 招人）</span><span>' +
      radarPoints.length +
      ' 赛道</span></div><div class="intel-panel-body">' +
      renderConvergenceMatrix(radarPoints) +
      "</div></section>" +
      "</div>" +
      // Row 2: Actionable Recommendations & Cross-Stream Insights
      '<div class="intel-grid" style="margin-bottom:1rem">' +
      '<section class="intel-panel"><div class="intel-panel-head"><span>🎯 可执行行动建议（选题 · 申报 · 能力补齐）</span><span>AI 研判</span></div><div class="intel-panel-body">' +
      recsHtml +
      "</div></section>" +
      '<section class="intel-panel"><div class="intel-panel-head"><span>🔥 跨源强共振信号 &amp; 🌊 蓝海盲区破茧预警</span><span>防信息茧房</span></div><div class="intel-panel-body">' +
      convHtml +
      blindHtml +
      "</div></section>" +
      "</div>" +
      // Row 3: Unified 90-Day Action Timeline
      '<section class="intel-panel" style="max-height:420px"><div class="intel-panel-head"><span>🗓️ 未来 90 天科研作战时间轴（基金/人才申报 × 顶会 CFP 合并排期）</span><span>' +
      timelineItems.length +
      ' 项</span></div><div class="intel-panel-body">' +
      timelineHtml +
      "</div></section>";
  }

  /* ==================== 各专属 Tab 的交互筛选与明细渲染 ==================== */
  function renderSingleModule(el, data) {
    var mod = el.getAttribute("data-module");
    var state = { region: "__all__", scope: "__all__", cat: "__all__", query: "" };
    var regions = data.regions && data.regions.length ? data.regions : ["国家级", "广东省", "深圳市", "全球"];

    function getRaw() {
      if (mod === "grants") return (data.grants || []).concat(data.talents || []);
      return (data && data[mod]) || [];
    }

    function draw() {
      var list = getRaw().filter(function (it) {
        if (state.cat !== "__all__" && it.category !== state.cat) return false;
        if (state.region !== "__all__" && (it.region || "全球") !== state.region) return false;
        if (state.scope !== "__all__" && (it.scope || "core") !== state.scope) return false;
        if (state.query) {
          var b = ((it.title_zh || "") + " " + (it.summary_zh || "") + " " + (it.funder || "")).toLowerCase();
          if (b.indexOf(state.query) === -1) return false;
        }
        return true;
      });

      var catChips = "";
      if (mod === "demands") {
        catChips = [
          ["__all__", "🏛️ 全部需求"],
          ["policy", "📜 国家政策与战略"],
          ["demand", "🏭 企业产品与产业落地"],
        ]
          .map(function (p) {
            return '<button class="intel-chip ' + (state.cat === p[0] ? "active" : "") + '" data-c="' + p[0] + '">' + p[1] + "</button>";
          })
          .join("");
      } else if (mod === "grants") {
        catChips = [
          ["__all__", "📋 全部申报"],
          ["grant", "💰 项目与产学研基金"],
          ["talent", "🏅 国家与省市人才帽子"],
        ]
          .map(function (p) {
            return '<button class="intel-chip ' + (state.cat === p[0] ? "active" : "") + '" data-c="' + p[0] + '">' + p[1] + "</button>";
          })
          .join("");
      }

      var filterBar =
        '<div class="intel-filters">' +
        catChips +
        '<button class="intel-chip ' + (state.region === "__all__" ? "active" : "") + '" data-r="__all__">全部地区</button>' +
        regions.map(function (r) {
          return '<button class="intel-chip ' + (state.region === r ? "active" : "") + '" data-r="' + esc(r) + '">📍 ' + esc(r) + "</button>";
        }).join("") +
        (mod === "trends"
          ? [
              ["__all__", "🌐 全域视野"],
              ["frontier", "🚀 外部跨界新风向"],
              ["core", "🎯 匹配核心方向"],
            ].map(function (p) {
              return '<button class="intel-chip ' + (state.scope === p[0] ? "active" : "") + '" data-s="' + p[0] + '">' + p[1] + "</button>";
            }).join("")
          : "") +
        '<input class="intel-search" type="search" placeholder="筛选关键词..." value="' + esc(state.query) + '"/>' +
        "</div>";

      el.innerHTML =
        filterBar +
        '<div class="intel-panel-body" style="padding:0">' +
        (list.length
          ? list.slice(0, 60).map(function (it) { return renderCard(it, data.related_papers_map); }).join("")
          : '<div class="intel-empty">当前筛选条件下暂无记录。</div>') +
        "</div>";

      el.querySelectorAll("[data-c]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.cat = btn.getAttribute("data-c") || "__all__";
          draw();
        });
      });
      el.querySelectorAll("[data-r]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.region = btn.getAttribute("data-r") || "__all__";
          draw();
        });
      });
      el.querySelectorAll("[data-s]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.scope = btn.getAttribute("data-s") || "__all__";
          draw();
        });
      });
      var inp = el.querySelector(".intel-search");
      if (inp) {
        inp.addEventListener("input", function (e) {
          state.query = (e.target.value || "").trim().toLowerCase();
          draw();
        });
      }
    }

    draw();
  }

  function loadAndRender(el, renderer) {
    var staticUrl = el.getAttribute("data-snapshot-url");
    var liveUrl = el.getAttribute("data-live-url");
    if (staticUrl) {
      fetch(staticUrl).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d) renderer(el, d); }).catch(function () {});
    }
    if (liveUrl) {
      fetch(liveUrl).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d) renderer(el, d); }).catch(function () {});
    }
  }

  function boot() {
    var hub = document.getElementById("intel-monitor-root");
    if (hub) loadAndRender(hub, renderMonitorHub);
    document.querySelectorAll(".intel-module-live").forEach(function (el) {
      loadAndRender(el, renderSingleModule);
    });
  }

  if (typeof document$ !== "undefined") {
    document$.subscribe(boot);
  } else {
    document.addEventListener("DOMContentLoaded", boot);
  }
})();
