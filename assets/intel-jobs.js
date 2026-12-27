(function () {
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderBarSvg(items, maxVal, color) {
    if (!items.length) return '<div class="intel-empty">暂无统计数据</div>';
    var rows = items
      .map(function (it) {
        var pct = maxVal > 0 ? Math.max(4, Math.round((it.value / maxVal) * 100)) : 0;
        return (
          '<div style="margin-bottom:0.55rem">' +
          '<div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:0.18rem">' +
          "<span><strong>" +
          esc(it.label) +
          "</strong>" +
          (it.sub ? ' <span style="opacity:0.7">(' + esc(it.sub) + ")</span>" : "") +
          "</span>" +
          "<span><strong>" +
          it.value +
          "</strong> 岗</span></div>" +
          '<div style="height:10px;border-radius:999px;background:rgba(128,128,160,0.18);overflow:hidden">' +
          '<div style="width:' +
          pct +
          "%;height:100%;border-radius:999px;background:" +
          color +
          '"></div></div></div>'
        );
      })
      .join("");
    return rows;
  }

  function renderJobsDashboard(root, data) {
    var radar = (data && data.jobs_radar) || [];
    if (!radar.length) {
      root.innerHTML =
        '<div class="intel-empty">暂无招聘数据快照（云端采集运行后将自动展示 OpenAI / Anthropic / Perplexity / Scale AI / Cohere / Figure AI / HuggingFace 及本机 BOSS 直聘岗位图表）。</div>';
      return;
    }

    var totalAll = 0;
    var totalTech = 0;
    var roleTotals = {};
    radar.forEach(function (org) {
      totalAll += org.total_openings || 0;
      totalTech += org.ai_research_openings || 0;
      var rb = org.role_breakdown || {};
      Object.keys(rb).forEach(function (k) {
        roleTotals[k] = (roleTotals[k] || 0) + rb[k];
      });
    });

    var orgBars = radar.map(function (org) {
      return {
        label: org.org_name,
        sub: org.region + " · AI核心 " + (org.ai_research_openings || 0) + "岗",
        value: org.total_openings || 0,
      };
    });
    var maxOrg = Math.max.apply(
      null,
      orgBars.map(function (b) {
        return b.value;
      })
    );

    var roleBars = Object.keys(roleTotals)
      .map(function (k) {
        return { label: k, value: roleTotals[k] };
      })
      .sort(function (a, b) {
        return b.value - a.value;
      });
    var maxRole = Math.max.apply(
      null,
      roleBars.map(function (b) {
        return b.value;
      })
    );

    var orgCards = radar
      .map(function (org) {
        var jobsRows = (org.top_jobs || [])
          .map(function (j) {
            return (
              "<tr>" +
              '<td><a href="' +
              esc(j.url) +
              '" target="_blank" rel="noopener"><strong>' +
              esc(j.title) +
              "</strong></a></td>" +
              '<td><span class="intel-badge">' +
              esc(j.role_type) +
              "</span></td>" +
              "<td>" +
              esc(j.location || "-") +
              "</td>" +
              "<td>" +
              esc(j.summary_zh || j.department || "-") +
              "</td>" +
              "</tr>"
            );
          })
          .join("");

        return (
          '<section class="intel-card" style="margin-bottom:1rem">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.4rem">' +
          '<h3 style="margin:0;font-size:1rem">' +
          esc(org.org_name) +
          ' <span class="intel-badge ok">📍 ' +
          esc(org.region) +
          '</span> <span class="intel-badge">总在招 ' +
          org.total_openings +
          ' 岗</span> <span class="intel-badge">AI核心 ' +
          org.ai_research_openings +
          " 岗</span></h3>" +
          '<a href="' +
          esc(org.source_url) +
          '" target="_blank" rel="noopener" style="font-size:0.78rem">查看全部官方岗位 ↗</a>' +
          "</div>" +
          (org.trend_summary_zh
            ? '<div class="intel-takeaway" style="margin-bottom:0.6rem">🧭 <strong>招聘风向解读：</strong>' +
              esc(org.trend_summary_zh) +
              "</div>"
            : "") +
          (jobsRows
            ? '<div style="overflow-x:auto"><table style="width:100%;font-size:0.76rem;border-collapse:collapse">' +
              "<thead><tr><th align='left'>热门代表岗位（点击直达）</th><th align='left'>方向分类</th><th align='left'>地点</th><th align='left'>中文岗位说明</th></tr></thead>" +
              "<tbody>" +
              jobsRows +
              "</tbody></table></div>"
            : "") +
          "</section>"
        );
      })
      .join("");

    root.innerHTML =
      '<div class="intel-bar">' +
      '<div class="intel-kpis">' +
      '<span class="intel-kpi">监控机构数<strong>' +
      radar.length +
      "</strong></span>" +
      '<span class="intel-kpi">公开在招总岗位<strong>' +
      totalAll +
      "</strong></span>" +
      '<span class="intel-kpi">AI 核心研发/安全/Agent岗<strong>' +
      totalTech +
      "</strong></span>" +
      "</div>" +
      '<span style="font-size:0.74rem;opacity:0.75">快照时间：' +
      esc((data.generated_at || "").slice(0, 16).replace("T", " ")) +
      " UTC</span>" +
      "</div>" +
      '<div class="intel-grid" style="margin-bottom:1.2rem">' +
      '<section class="intel-panel"><div class="intel-panel-head"><span>📊 各大厂 / 平台当前在招岗位数排行</span><span>' +
      radar.length +
      ' 家</span></div><div class="intel-panel-body">' +
      renderBarSvg(orgBars, maxOrg, "linear-gradient(90deg,#6366f1,#8b5cf6)") +
      "</div></section>" +
      '<section class="intel-panel"><div class="intel-panel-head"><span>🔥 热门 AI 岗位方向分布（全行业聚合）</span><span>' +
      totalAll +
      ' 岗</span></div><div class="intel-panel-body">' +
      renderBarSvg(roleBars, maxRole, "linear-gradient(90deg,#059669,#10b981)") +
      "</div></section>" +
      "</div>" +
      "<h2>🏢 各机构招聘需求拆解与精选热门岗位链接</h2>" +
      orgCards;
  }

  function bootJobs() {
    var root = document.getElementById("intel-jobs-root");
    if (!root) return;
    var staticUrl = root.getAttribute("data-snapshot-url");
    var liveUrl = root.getAttribute("data-live-url");
    if (staticUrl) {
      fetch(staticUrl)
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (d) {
          if (d) renderJobsDashboard(root, d);
        })
        .catch(function () {});
    }
    if (liveUrl) {
      fetch(liveUrl)
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (d) {
          if (d) renderJobsDashboard(root, d);
        })
        .catch(function () {});
    }
  }

  if (typeof document$ !== "undefined") {
    document$.subscribe(bootJobs);
  } else {
    document.addEventListener("DOMContentLoaded", bootJobs);
  }
})();
