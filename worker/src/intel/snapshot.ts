import type { PaperRow } from "../types.js";
import { listLatestJobSnapshots } from "./repo_jobs.js";
import { getLatestSynthesisReport } from "./repo_synthesis.js";
import {
  type IntelItemRow,
  type IntelSnapshotDTO,
  type IntelSourceRow,
  serializeIntelItem,
} from "./types.js";

export async function buildIntelSnapshot(db: D1Database): Promise<IntelSnapshotDTO> {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const minus7d = new Date(now.getTime() - 7 * 86400_000).toISOString().slice(0, 10);
  const plus14d = new Date(now.getTime() + 14 * 86400_000).toISOString().slice(0, 10);
  const plus120d = new Date(now.getTime() + 120 * 86400_000).toISOString().slice(0, 10);
  const minus14dIso = new Date(now.getTime() - 14 * 86400_000).toISOString();
  const minus30dIso = new Date(now.getTime() - 30 * 86400_000).toISOString();
  const todayStartIso = `${todayStr}T00:00:00`;

  const [
    grantsRes,
    talentsRes,
    demandsRes,
    trendsRes,
    deadlinesRes,
    sourcesRes,
    papers14dRes,
    todayCntRow,
    jobsRadar,
    latestSynthesis,
  ] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM intel_items
         WHERE category = 'grant' AND (deadline_at IS NULL OR deadline_at >= ?)
         ORDER BY CASE WHEN deadline_at IS NULL THEN 1 ELSE 0 END ASC, deadline_at ASC, score DESC
         LIMIT 50`
      )
      .bind(minus7d)
      .all<IntelItemRow>(),
    db
      .prepare(
        `SELECT * FROM intel_items
         WHERE category = 'talent' AND (deadline_at IS NULL OR deadline_at >= ?)
         ORDER BY CASE WHEN deadline_at IS NULL THEN 1 ELSE 0 END ASC, deadline_at ASC, score DESC
         LIMIT 40`
      )
      .bind(minus7d)
      .all<IntelItemRow>(),
    db
      .prepare(
        `SELECT * FROM intel_items
         WHERE category IN ('demand', 'policy') AND published_at >= ?
         ORDER BY published_at DESC, score DESC
         LIMIT 60`
      )
      .bind(minus30dIso)
      .all<IntelItemRow>(),
    db
      .prepare(
        `SELECT * FROM intel_items
         WHERE category = 'trend' AND published_at >= ?
         ORDER BY published_at DESC, score DESC
         LIMIT 60`
      )
      .bind(minus14dIso)
      .all<IntelItemRow>(),
    db
      .prepare(
        `SELECT * FROM intel_items
         WHERE category = 'deadline' AND deadline_at >= ? AND deadline_at <= ?
         ORDER BY deadline_at ASC
         LIMIT 30`
      )
      .bind(todayStr, plus120d)
      .all<IntelItemRow>(),
    db.prepare("SELECT * FROM intel_sources WHERE status = 'active'").all<IntelSourceRow>(),
    db
      .prepare("SELECT topic FROM papers WHERE published_date >= ?")
      .bind(minus14dIso.slice(0, 10))
      .all<{ topic: string }>(),
    db
      .prepare("SELECT COUNT(*) AS cnt FROM intel_items WHERE created_at >= ?")
      .bind(todayStartIso)
      .first<{ cnt: number }>(),
    listLatestJobSnapshots(db),
    getLatestSynthesisReport(db),
  ]);

  const grants = grantsRes.results.map(serializeIntelItem);
  const talents = talentsRes.results.map(serializeIntelItem);
  const demands = demandsRes.results.map(serializeIntelItem);
  const trends = trendsRes.results.map(serializeIntelItem);
  const deadlines = deadlinesRes.results.map(serializeIntelItem);

  const openGrants = grants.filter((g) => !g.deadline_at || g.deadline_at >= todayStr);
  const openTalents = talents.filter((t) => !t.deadline_at || t.deadline_at >= todayStr);
  const closingSoon = [...openGrants, ...openTalents].filter(
    (g) => Boolean(g.deadline_at) && g.deadline_at! <= plus14d
  );
  const totalJobOpenings = jobsRadar.reduce((sum, j) => sum + j.total_openings, 0);

  const regionSet = new Set<string>(["国家级", "广东省", "深圳市"]);
  for (const s of sourcesRes.results) {
    if (s.region && s.region !== "global") regionSet.add(s.region);
  }
  for (const it of [...grants, ...talents, ...demands]) {
    if (it.region && it.region !== "global") regionSet.add(it.region);
  }

  // Build source health summary grouped by category_group
  const groupMap = new Map<
    string,
    { total: number; healthy: number; warn: number; last_ok_at: string | null }
  >();
  let healthySources = 0;
  for (const s of sourcesRes.results) {
    const g = groupMap.get(s.category_group) ?? {
      total: 0,
      healthy: 0,
      warn: 0,
      last_ok_at: null,
    };
    g.total += 1;
    if (s.health_status === "ok" || s.health_status === "idle") {
      g.healthy += 1;
      healthySources += 1;
    } else {
      g.warn += 1;
    }
    if (s.last_ok_at && (!g.last_ok_at || s.last_ok_at > g.last_ok_at)) {
      g.last_ok_at = s.last_ok_at;
    }
    groupMap.set(s.category_group, g);
  }

  // Topic pulse (3-stream convergence: papers + trends + grants/demands)
  const pulseMap = new Map<
    string,
    { papers_count: number; trends_count: number; grants_demands_count: number }
  >();
  const ensureTopic = (topic: string) => {
    const cur = pulseMap.get(topic) ?? {
      papers_count: 0,
      trends_count: 0,
      grants_demands_count: 0,
    };
    pulseMap.set(topic, cur);
    return cur;
  };
  for (const p of papers14dRes.results) {
    if (p.topic) ensureTopic(p.topic).papers_count += 1;
  }
  for (const t of trends) {
    for (const topic of t.topics) ensureTopic(topic).trends_count += 1;
  }
  for (const gd of [...grants, ...demands]) {
    for (const topic of gd.topics) ensureTopic(topic).grants_demands_count += 1;
  }
  const topicPulse = [...pulseMap.entries()]
    .map(([topic, counts]) => ({ topic, ...counts }))
    .sort(
      (a, b) =>
        b.grants_demands_count * 3 +
        b.trends_count * 2 +
        b.papers_count -
        (a.grants_demands_count * 3 + a.trends_count * 2 + a.papers_count)
    )
    .slice(0, 15);

  // Hydrate referenced AI Papers Daily articles
  const paperIds = new Set<string>();
  for (const it of [...grants, ...demands, ...trends]) {
    for (const pid of it.related_paper_ids) paperIds.add(pid);
  }
  const relatedPapersMap: IntelSnapshotDTO["related_papers_map"] = {};
  const idList = [...paperIds].slice(0, 100);
  if (idList.length > 0) {
    const ph = idList.map(() => "?").join(",");
    const { results: paperRows } = await db
      .prepare(
        `SELECT paper_id, title_zh, topic, published_date, site_url FROM papers WHERE paper_id IN (${ph})`
      )
      .bind(...idList)
      .all<Pick<PaperRow, "paper_id" | "title_zh" | "topic" | "published_date" | "site_url">>();
    for (const pr of paperRows) {
      relatedPapersMap[pr.paper_id] = {
        title_zh: pr.title_zh,
        topic: pr.topic,
        published_date: pr.published_date,
        site_url: pr.site_url,
      };
    }
  }

  return {
    generated_at: now.toISOString(),
    summary: {
      open_grants_count: openGrants.length,
      open_talents_count: openTalents.length,
      closing_soon_count: closingSoon.length,
      today_new_count: Number(todayCntRow?.cnt ?? 0),
      active_sources_count: sourcesRes.results.length,
      healthy_sources_count: healthySources,
      total_job_openings: totalJobOpenings,
    },
    regions: [...regionSet],
    grants,
    talents,
    demands,
    trends,
    deadlines,
    jobs_radar: jobsRadar,
    synthesis: latestSynthesis,
    topic_pulse: topicPulse,
    related_papers_map: relatedPapersMap,
    source_health_by_group: [...groupMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([category_group, v]) => ({ category_group, ...v })),
  };
}
