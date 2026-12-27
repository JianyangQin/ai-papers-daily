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
    if (item.region && item.region !== "global") {
      badges.push('<span class="intel-badge ok">📍 ' + esc(item.region) + "</span>");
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

  function matchesFilter(item, state) {
    if (state.region && state.region !== "__all__") {
      if ((item.region || "全球") !== state.region) return false;
    }
    if (state.scope && state.scope !== "__all__") {
      if ((item.scope || "core") !== state.scope) return false;
    }
    if (state.topic && state.topic !== "__all__") {
      if (!(item.topics || []).includes(state.topic)) return false;
    }
    if (state.query) {
      var blob = (
        (item.title_zh || "") +
        " " +
        (item.summary_zh || "") +
        " " +
        (item.takeaway_zh || "") +
        " " +
        (item.funder || "") +
        " " +
        (item.region || "")
      ).toLowerCase();
      if (blob.indexOf(state.query) === -1) return false;
    }
    return true;
  }

  function renderMonitorHub(root, data) {
    var state = { region: "__all__", scope: "__all__", topic: "__all__", query: "" };
    var regions = data.regions && data.regions.length ? data.regions : ["国家级", "广东省", "深圳市", "全球"];
    var topicSet = new Set();
    ["grants", "talents", "demands", "trends"].forEach(function (k) {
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
        return matchesFilter(i, state);
      });
      var talents = (data.talents || []).filter(function (i) {
        return matchesFilter(i, state);
      });
      var demands = (data.demands || []).filter(function (i) {
        return matchesFilter(i, state);
      });
      var trends = (data.trends || []).filter(function (i) {
        return matchesFilter(i, state);
      });
      var deadlines = data.deadlines || [];

      var regionChips =
        '<strong style="font-size:0.74rem">📍 地区：</strong>' +
        '<button class="intel-chip ' +
        (state.region === "__all__" ? "active" : "") +
        '" data-region="__all__">全部地区</button>' +
        regions
          .map(function (r) {
            return (
              '<button class="intel-chip ' +
              (state.region === r ? "active" : "") +
              '" data-region="' +
              esc(r) +
              '">' +
              esc(r) +
              "</button>"
            );
          })
          .join("");

      var scopeChips =
        '<strong style="font-size:0.74rem;margin-left:0.6rem">🧭 视野：</strong>' +
        [
          ["__all__", "🌐 全域大视野"],
          ["frontier", "🚀 外部跨界新风向"],
          ["core", "🎯 匹配核心方向"],
        ]
          .map(function (pair) {
            return (
              '<button class="intel-chip ' +
              (state.scope === pair[0] ? "active" : "") +
              '" data-scope="' +
              pair[0] +
              '">' +
              pair[1] +
              "</button>"
            );
          })
          .join("");

      var topicChips = topics.length
        ? '<div class="intel-filters"><strong style="font-size:0.74rem">🏷️ 主题：</strong>' +
          '<button class="intel-chip ' +
          (state.topic === "__all__" ? "active" : "") +
          '" data-topic="__all__">全部</button>' +
          topics
            .slice(0, 18)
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
            .join("") +
          "</div>"
        : "";

      root.innerHTML =
        '<div class="intel-bar">' +
        '<div class="intel-kpis">' +
        '<span class="intel-kpi">💰 项目指南<strong>' +
        (s.open_grants_count || 0) +
        "</strong></span>" +
        '<span class="intel-kpi">🏅 人才帽子<strong>' +
        (s.open_talents_count || 0) +
        "</strong></span>" +
        '<span class="intel-kpi">💼 在招岗位<strong><a href="../jobs/">' +
        (s.total_job_openings || 0) +
        "</a></strong></span>" +
        '<span class="intel-kpi">健康源<strong>' +
        (s.healthy_sources_count || 0) +
        "/" +
        (s.active_sources_count || 0) +
        "</strong></span>" +
        "</div>" +
        '<input class="intel-search" type="search" placeholder="搜索项目/人才/地区/关键词..." value="' +
        esc(state.query) +
        '"/>' +
        "</div>" +
        '<div class="intel-filters">' +
        regionChips +
        scopeChips +
        "</div>" +
        topicChips +
        '<div class="intel-grid">' +
        '<section class="intel-panel"><div class="intel-panel-head"><span>💰 国家与省市项目申报（支持地区筛选）</span><span>' +
        grants.length +
        ' 条</span></div><div class="intel-panel-body">' +
        (grants.length
          ? grants
              .map(function (g) {
                return renderCard(g, data.related_papers_map);
              })
              .join("")
          : '<div class="intel-empty">当前筛选条件下暂无开放科研项目指南</div>') +
        "</div></section>" +
        '<section class="intel-panel"><div class="intel-panel-head"><span>🏅 国家与省市人才帽子雷达（海外优青/博新/珠江/孔雀）</span><span>' +
        talents.length +
        ' 条</span></div><div class="intel-panel-body">' +
        (talents.length
          ? talents
              .map(function (t) {
                return renderCard(t, data.related_papers_map);
              })
              .join("")
          : '<div class="intel-empty">当前筛选条件下暂无人才计划通知（可在飞书表格新增目标省市人社/人才局公开栏）</div>') +
        "</div></section>" +
        '<section class="intel-panel"><div class="intel-panel-head"><span>📡 全球科研与跨界前沿风向（中文提炼）</span><span>' +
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
        '<section class="intel-panel"><div class="intel-panel-head"><span>🏛️ 国家与产业真需求 &amp; 顶会倒计时</span><span>' +
        (demands.length + deadlines.length) +
        ' 条</span></div><div class="intel-panel-body">' +
        demands
          .map(function (d) {
            return renderCard(d, data.related_papers_map);
          })
          .join("") +
        deadlines
          .slice(0, 10)
          .map(function (d) {
            return renderCard(d, data.related_papers_map);
          })
          .join("") +
        "</div></section>" +
        "</div>";

      root.querySelectorAll("[data-region]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.region = btn.getAttribute("data-region") || "__all__";
          draw();
        });
      });
      root.querySelectorAll("[data-scope]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.scope = btn.getAttribute("data-scope") || "__all__";
          draw();
        });
      });
      root.querySelectorAll("[data-topic]").forEach(function (btn) {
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
    var items =
      mod === "grants"
        ? (data.grants || []).concat(data.talents || [])
        : (data && data[mod]) || [];
    if (!items.length) {
      el.innerHTML = '<div class="intel-empty">实时情报流暂无最新记录。</div>';
      return;
    }
    el.innerHTML =
      '<div class="intel-panel-body" style="padding:0">' +
      items
        .slice(0, 25)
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
