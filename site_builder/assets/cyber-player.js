(function () {
  var SPEED_KEY = "cyber_player_rate";
  var AUTO_NEXT_KEY = "cyber_player_autonext";
  var POS_PREFIX = "cyber_pos_";

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  function resolvePlaylistUrl() {
    var path = window.location.pathname;
    var idx = path.indexOf("/cyber/");
    if (idx !== -1) {
      return path.slice(0, idx) + "/assets/cyber_playlist.json";
    }
    return "../assets/cyber_playlist.json";
  }

  function enhanceCard(card) {
    if (card.getAttribute("data-cyber-ready") === "1") return;
    card.setAttribute("data-cyber-ready", "1");

    var lessonId = card.getAttribute("data-lesson-id") || "lesson";
    var title = card.getAttribute("data-title") || "网安课堂";
    var stage = card.getAttribute("data-stage") || "网安课堂";
    var audioUrl = card.getAttribute("data-audio-url") || "";
    if (!audioUrl) return;

    var savedRate = Number(localStorage.getItem(SPEED_KEY) || "1") || 1;
    var autoNext = localStorage.getItem(AUTO_NEXT_KEY) !== "0";
    var savedPos = Number(localStorage.getItem(POS_PREFIX + lessonId) || "0") || 0;

    card.innerHTML =
      '<div class="cyber-player-head">' +
      '  <div class="cyber-player-title">🎧 ' + title + "</div>" +
      '  <div class="cyber-player-status">沉稳名师精讲 · 支持锁屏与睡前定时关闭</div>' +
      "</div>" +
      '<audio class="cyber-audio" controls preload="metadata" style="width:100%" src="' + audioUrl + '"></audio>' +
      '<div class="cyber-player-controls">' +
      '  <button type="button" class="cyber-btn primary" data-act="toggle">▶️ 播放</button>' +
      '  <button type="button" class="cyber-btn" data-act="rew">⏪ -15s</button>' +
      '  <button type="button" class="cyber-btn" data-act="fwd">⏩ +30s</button>' +
      '  <select class="cyber-select" data-act="rate" title="播放倍速">' +
      '    <option value="0.8">0.8x 睡前慢速</option>' +
      '    <option value="1">1.0x 原速</option>' +
      '    <option value="1.25">1.25x 通勤</option>' +
      '    <option value="1.5">1.5x 高效</option>' +
      "  </select>" +
      '  <select class="cyber-select" data-act="sleep" title="睡前定时关闭">' +
      '    <option value="0">🌙 定时关闭：关</option>' +
      '    <option value="900">🌙 15 分钟后停止</option>' +
      '    <option value="1800">🌙 30 分钟后停止</option>' +
      '    <option value="2700">🌙 45 分钟后停止</option>' +
      '    <option value="-1">🌙 播完本讲后停止</option>' +
      "  </select>" +
      '  <label style="font-size:0.75rem;display:inline-flex;align-items:center;gap:0.25rem;cursor:pointer">' +
      '    <input type="checkbox" data-act="autonext" ' + (autoNext ? "checked" : "") + "/> 播完连播下一讲" +
      "  </label>" +
      '  <span class="cyber-sleep-badge" data-role="sleep-badge"></span>' +
      "</div>";

    var audio = card.querySelector(".cyber-audio");
    var btnToggle = card.querySelector('[data-act="toggle"]');
    var btnRew = card.querySelector('[data-act="rew"]');
    var btnFwd = card.querySelector('[data-act="fwd"]');
    var selRate = card.querySelector('[data-act="rate"]');
    var selSleep = card.querySelector('[data-act="sleep"]');
    var chkAuto = card.querySelector('[data-act="autonext"]');
    var sleepBadge = card.querySelector('[data-role="sleep-badge"]');

    selRate.value = String(savedRate);
    audio.playbackRate = savedRate;

    var sleepStopAt = 0;
    var stopAfterTrack = false;
    var sleepInterval = null;

    function clearSleepTimer() {
      sleepStopAt = 0;
      stopAfterTrack = false;
      if (sleepInterval) {
        clearInterval(sleepInterval);
        sleepInterval = null;
      }
      sleepBadge.textContent = "";
      audio.volume = 1;
    }

    function fadeOutAndPause() {
      var step = 0;
      var fade = setInterval(function () {
        step += 1;
        audio.volume = Math.max(0, 1 - step * 0.15);
        if (step >= 7) {
          clearInterval(fade);
          audio.pause();
          audio.volume = 1;
          clearSleepTimer();
          selSleep.value = "0";
        }
      }, 400);
    }

    audio.addEventListener("loadedmetadata", function () {
      if (savedPos > 3 && audio.duration && savedPos < audio.duration - 5) {
        audio.currentTime = savedPos;
      }
    });

    audio.addEventListener("play", function () {
      btnToggle.textContent = "⏸️ 暂停";
      if ("mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: title,
          artist: "网安课堂 · 名师精讲",
          album: stage,
        });
        try {
          navigator.mediaSession.setActionHandler("play", function () { audio.play(); });
          navigator.mediaSession.setActionHandler("pause", function () { audio.pause(); });
          navigator.mediaSession.setActionHandler("seekbackward", function () {
            audio.currentTime = Math.max(0, audio.currentTime - 15);
          });
          navigator.mediaSession.setActionHandler("seekforward", function () {
            audio.currentTime = Math.min(audio.duration || audio.currentTime + 30, audio.currentTime + 30);
          });
        } catch (e) {}
      }
    });

    audio.addEventListener("pause", function () {
      btnToggle.textContent = "▶️ 播放";
    });

    audio.addEventListener("timeupdate", function () {
      if (audio.currentTime > 2) {
        try {
          localStorage.setItem(POS_PREFIX + lessonId, String(Math.floor(audio.currentTime)));
        } catch (e) {}
      }
    });

    audio.addEventListener("ended", function () {
      try {
        localStorage.removeItem(POS_PREFIX + lessonId);
      } catch (e) {}
      if (stopAfterTrack) {
        clearSleepTimer();
        selSleep.value = "0";
        return;
      }
      if (!chkAuto.checked) return;

      fetch(resolvePlaylistUrl())
        .then(function (r) { return r.ok ? r.json() : []; })
        .then(function (list) {
          if (!Array.isArray(list) || !list.length) return;
          var idx = list.findIndex(function (x) { return x.id === lessonId; });
          if (idx !== -1 && idx + 1 < list.length) {
            var next = list[idx + 1];
            var base = window.location.pathname.split("/cyber/")[0] || "";
            window.location.href = base + "/" + next.page_url + "?autoplay=1";
          }
        })
        .catch(function () {});
    });

    btnToggle.addEventListener("click", function () {
      if (audio.paused) audio.play();
      else audio.pause();
    });
    btnRew.addEventListener("click", function () {
      audio.currentTime = Math.max(0, audio.currentTime - 15);
    });
    btnFwd.addEventListener("click", function () {
      audio.currentTime = Math.min(audio.duration || audio.currentTime + 30, audio.currentTime + 30);
    });
    selRate.addEventListener("change", function () {
      var rate = Number(selRate.value) || 1;
      audio.playbackRate = rate;
      try { localStorage.setItem(SPEED_KEY, String(rate)); } catch (e) {}
    });
    chkAuto.addEventListener("change", function () {
      try { localStorage.setItem(AUTO_NEXT_KEY, chkAuto.checked ? "1" : "0"); } catch (e) {}
    });
    selSleep.addEventListener("change", function () {
      clearSleepTimer();
      var secs = Number(selSleep.value) || 0;
      if (secs === -1) {
        stopAfterTrack = true;
        sleepBadge.textContent = "🌙 本讲播完自动停止";
      } else if (secs > 0) {
        sleepStopAt = Date.now() + secs * 1000;
        sleepBadge.textContent = "🌙 剩余 " + fmtTime(secs);
        sleepInterval = setInterval(function () {
          var rem = Math.ceil((sleepStopAt - Date.now()) / 1000);
          if (rem <= 0) {
            fadeOutAndPause();
          } else {
            sleepBadge.textContent = "🌙 剩余 " + fmtTime(rem);
          }
        }, 1000);
      }
    });

    if (window.location.search.indexOf("autoplay=1") !== -1) {
      audio.play().catch(function () {});
    }
  }

  function wireCopyButtons() {
    document.querySelectorAll(".cyber-copy-rss").forEach(function (btn) {
      if (btn.getAttribute("data-wired") === "1") return;
      btn.setAttribute("data-wired", "1");
      btn.addEventListener("click", function () {
        var url = btn.getAttribute("data-rss") || "";
        if (!url) return;
        navigator.clipboard.writeText(url).then(function () {
          var old = btn.textContent;
          btn.textContent = "✅ 已复制";
          setTimeout(function () { btn.textContent = old; }, 1800);
        }).catch(function () {});
      });
    });
  }

  function boot() {
    document.querySelectorAll(".cyber-player-card").forEach(enhanceCard);
    wireCopyButtons();
  }

  if (typeof document$ !== "undefined") {
    document$.subscribe(boot);
  } else {
    document.addEventListener("DOMContentLoaded", boot);
  }
})();
