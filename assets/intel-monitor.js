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
    if (item.funder) badges.push('<span class="intel-badge">' + esc(item.funder) + "</span>");
    if (item.funding_amount) badges.push('<span class="intel-badge">' + esc(item.funding_amount) + "</span>");
    if (item.deadline_at) badges.push(daysLeftBadge(item.deadline_at));
    if (item.channel) badges.push('<span class="intel-badge">' + esc(item.channel) + "</span>");
    if (item.sources && item.sources.length > 1) {
      badges.push('<span class="intel-badge">' + item.sources.length + " 个信源</span>");
    }
    (item.topics || []).slice(0, 3).forEach(function (t) {
      badges.push('<span class="intel-badge">' + esc(t) + "</span>");
    });

    var archiveLink = item.archive_md_path
      ? ' · <a href="../' + esc(item.archive_md_path.replace(/\.md$/, "/")) + '">深度拆解</a>'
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

  function matchesFilter(item, topic, query) {
    if (topic && topic !== "__all__") {
      if (!(item.topics || []).includes(topic)) return false;
    }
    if (query) {
      var blob = (
        (item.title_zh || "") +
        " " +
        (item.summary_zh || "") +
        " " +
        (item.funder || "") +
        " " +
        (item.author_or_org || "")
      ).toLowerCase();
      if (blob.indexOf(query) === -1) return false;
    }
    return true;
  }

  function renderMonitorHub(root, data) {
    var state = { topic: "__all__", query: "" };
    var topicSet = new Set();
    ["grants", "demands", "trends"].forEach(function (k) {
      (data[k] || []).forEach(function (it) {
        (it.topics || []).forEach(function (t) {
          topicSet.add(t);
        });
      });
    });
    var topics = Array.from(topicSet).sort();

    function draw() {
      var s = data.summary || {};
      var grants = (data.grants || []).filter(function (i) {
        return matchesFilter(i, state.topic, state.query);
      });
      var demands = (data.demands || []).filter(function (i) {
        return matchesFilter(i, state.topic, state.query);
      });
      var trends = (data.trends || []).filter(function (i) {
        return matchesFilter(i, state.topic, state.query);
      });
      var deadlines = data.deadlines || [];
      var pulse = data.topic_pulse || [];
      var health = data.source_health_by_group || [];

      var healthHtml = health
        .map(function (h) {
          var cls = h.warn > 0 ? "intel-dot warn" : "intel-dot";
          return (
            '<span><i class="' +
            cls +
            '"></i>' +
            esc(h.category_group) +
            " (" +
            h.healthy +
            "/" +
            h.total +
            ")</span>"
          );
        })
        .join("");

      var pulseHtml = pulse.length
        ? pulse
            .map(function (p) {
              return (
                '<div class="intel-card"><strong>' +
                esc(p.topic) +
                '</strong> · 📄 论文 ' +
                p.papers_count +
                " · 📡 风向 " +
                p.trends_count +
                " · 💰 基金/需求 " +
                p.grants_demands_count +
                "</div>"
              );
            })
            .join("")
        : '<div class="intel-empty">暂无方向共振统计</div>';

      var ddlHtml = deadlines.length
        ? deadlines
            .map(function (d) {
              return renderCard(d, data.related_papers_map);
            })
            .join("")
        : '<div class="intel-empty">暂无未来 120 天顶会截稿日程</div>';

      var chipsHtml =
        '<button class="intel-chip ' +
        (state.topic === "__all__" ? "active" : "") +
        '" data-topic="__all__">全部方向</button>' +
        topics
          .map(function (t) {
            return (
              '<button class="intel-chip ' +
              (state.topic === t ? "active" : "") +
              '" data-topic="' +
              esc(t) +
              '">' +
              esc(t) +
              "</button>"
            );
          })
          .join("");

      root.innerHTML =
        '<div class="intel-bar">' +
        '<div class="intel-kpis">' +
        '<span class="intel-kpi">开放申报项目<strong>' +
        (s.open_grants_count || 0) +
        "</strong></span>" +
        '<span class="intel-kpi">14天内截止<strong>' +
        (s.closing_soon_count || 0) +
        "</strong></span>" +
        '<span class="intel-kpi">今日新增<strong>' +
        (s.today_new_count || 0) +
        "</strong></span>" +
        '<span class="intel-kpi">健康监控源<strong>' +
        (s.healthy_sources_count || 0) +
        "/" +
        (s.active_sources_count || 0) +
        "</strong></span>" +
        "</div>" +
        '<input class="intel-search" type="search" placeholder="筛选标题/资助方/学者..." value="' +
        esc(state.query) +
        '"/>' +
        (healthHtml ? '<div class="intel-health-row">' + healthHtml + "</div>" : "") +
        "</div>" +
        '<div class="intel-filters">' +
        chipsHtml +
        "</div>" +
        '<div class="intel-grid">' +
        '<section class="intel-panel"><div class="intel-panel-head"><span>💰 可申报项目雷达</span><span>' +
        grants.length +
        ' 条</span></div><div class="intel-panel-body">' +
        (grants.length
          ? grants
              .map(function (g) {
                return renderCard(g, data.related_papers_map);
              })
              .join("")
          : '<div class="intel-empty">暂无开放申报项目（可通过 /api/intel/sources 或飞书表格管理监控源）</div>') +
        "</div></section>" +
        '<section class="intel-panel"><div class="intel-panel-head"><span>🏛️ 国家与真实产业需求</span><span>' +
        demands.length +
        ' 条</span></div><div class="intel-panel-body">' +
        (demands.length
          ? demands
              .map(function (d) {
                return renderCard(d, data.related_papers_map);
              })
              .join("")
          : '<div class="intel-empty">暂无产业需求与悬赏记录</div>') +
        "</div></section>" +
        '<section class="intel-panel"><div class="intel-panel-head"><span>📡 全球科研风向 &amp; 大牛/招人</span><span>' +
        trends.length +
        ' 条</span></div><div class="intel-panel-body">' +
        (trends.length
          ? trends
              .map(function (t) {
                return renderCard(t, data.related_papers_map);
              })
              .join("")
          : '<div class="intel-empty">暂无科研风向记录</div>') +
        "</div></section>" +
        '<section class="intel-panel"><div class="intel-panel-head"><span>⏰ 顶会 CFP 倒计时 &amp; 跨模块共振</span><span>' +
        deadlines.length +
        ' 场</span></div><div class="intel-panel-body">' +
        pulseHtml +
        ddlHtml +
        "</div></section>" +
        "</div>";

      root.querySelectorAll(".intel-chip").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.topic = btn.getAttribute("data-topic") || "__all__";
          draw();
        });
      });
      var input = root.querySelector(".intel-search");
      if (input) {
        input.addEventListener("input", function (e) {
          state.query = (e.target.value || "").trim().toLowerCase();
          draw();
        });
      }
    }

    draw();
  }

  function renderSingleModule(el, data) {
    var mod = el.getAttribute("data-module");
    var items = (data && data[mod]) || [];
    if (!items.length) {
      el.innerHTML = '<div class="intel-empty">实时情报流暂无最新记录。</div>';
      return;
    }
    el.innerHTML =
      '<div class="intel-panel-body" style="padding:0">' +
      items
        .slice(0, 20)
        .map(function (it) {
          return renderCard(it, data.related_papers_map);
        })
        .join("") +
      "</div>";
  }

  function loadAndRender(el, renderer) {
    var staticUrl = el.getAttribute("data-snapshot-url");
    var liveUrl = el.getAttribute("data-live-url");
    if (staticUrl) {
      fetch(staticUrl)
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (d) {
          if (d) renderer(el, d);
        })
        .catch(function () {});
    }
    if (liveUrl) {
      fetch(liveUrl)
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (d) {
          if (d) renderer(el, d);
        })
        .catch(function () {});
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
