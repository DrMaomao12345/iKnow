/* exposure.js — the control plane.
 *
 * Every other page in this app asks what the store holds. This one asks who
 * else is holding it: which derived views subscribe to the personal graph,
 * which addresses they name in other subsystems, how many copies of the same
 * facts sit on disk, and which ingestion streams arrive from other devices.
 *
 * Nothing on this page is quoted. Every count, name, path, byte and date comes
 * from /api/exposure, which measures it against the live stores on each
 * request.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, columns, heatmap, stackedBar, hero, legend,
         tableView, full, pct, day, SERIES } from '../viz.js';

export const meta = {
  id: 'exposure',
  nav: "还有谁读它",
  group: "工作原理",
  kicker: "控制平面",
  title: '"It is on my device" is not the same as "only I can see it": this graph is read by a fleet of separate views, copied into other files, and some of the views around it are fed by your other devices',
  blurb: "个人图是第一份，不是唯一一份。此页面映射了具有长期地位的派生视图 " +
         "的订阅，它们在其他子系统中命名的地址，保存着的投影表 " +
         "同样的事实，从您的其他设备到达的流，以及设置的部分 " +
         "却是空的。",
};

/* ---------- local helpers ---------- */

const note = text => h('p', { class: 'card-note', text });
const pill = (text, cls) => h('span', { class: 'pill' + (cls ? ' pill-' + cls : ''), text });
const s = n => (n === 1 ? '' : 's');
const listOf = xs => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : (xs[0] || ''));
const bytes = n => {
  if (!n) return '0 B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + ' MB';
  if (n >= 1e3) return Math.round(n / 1e3) + ' KB';
  return n + ' B';
};

/** A card that carries prose and a table but no chart — used where the honest
 *  form of a finding is a list, not a shape. */
function listCard({ title, count, note: text, table, wide }) {
  const card = h('section', { class: 'card' + (wide ? ' card-wide' : '') });
  const head = h('header', { class: 'card-head' }, [h('h3', { text: title })]);
  if (count !== undefined) head.appendChild(h('span', { class: 'muted', text: count }));
  card.appendChild(head);
  if (text) card.appendChild(note(text));
  if (table) card.appendChild(table);
  return card;
}

const GREY = 'var(--text-muted)';

/* Bar lists are capped where a full list would run off the card; every cap is
 * stated on screen, because a silent cap reads as completeness. */
const UNSET_CAP = 16;

/* ---------- the page ---------- */

export async function render(root) {
  const d = await api('exposure');
  const { catalogue, consumers, targets, streams, biome, freshness,
          outputs, projections, cache, stores, side_store: side, unset, context } = d;

  /* ================= 1. the lead ================= */

  const liveSubs = (consumers.by_type.find(t => t.source_type === 'knowledgeGraph') || {}).live || 0;

  root.appendChild(hero({
    value: consumers.kg_views,
    label: "派生视图在个人图表上拥有长期订阅",
    detail:
      ` ${full(consumers.kg_views)}的${full(catalogue.views)}的观点本平台已实例化阅读个人 ` +
      `直接绘制图表，${full(liveSubs)}的“实时”时间表会在事实发生变化时触发。 ` +
      ` ${full(consumers.primary_readers)}视图读取一些主要来源 - 图表、传送的世界知识或 ` +
      `摄取流 —${full(consumers.derived_only)}更多仅由其他视图的输出提供，并且 ` +
      ` ${full(consumers.no_listeners)}声明根本不认购。 ` +
      `Each subscription lists the entity classes and fields it watches; some name none and watch everything.`,
  }));

  const tiles = h('div', { class: 'grid' });
  tiles.appendChild(statTile({
    label: "视图",
    value: catalogue.views,
    sub: ` ${full(catalogue.shipped)}查看配置船；${full(catalogue.shipped_unused)}他们中从来没有 ` +
         `已实例化，${full(catalogue.compiled_in.length)}实时视图捆绑包中没有配置文件`,
  }));
  tiles.appendChild(statTile({
    label: 'standing subscriptions',
    value: consumers.listeners,
    sub: `${full(consumers.by_type.reduce((n, t) => n + (t.live || 0), 0))} of them fire live; ` +
         `${full(freshness.totals.states)} subscription states are tracked`,
  }));
  tiles.appendChild(statTile({
    label: "数据库",
    value: outputs.local,
    sub: ` ${bytes(outputs.local_bytes)}的派生副本，跨越 ` +
         `${full(outputs.distinct_tables)} distinct table name${s(outputs.distinct_tables)}`,
  }));
  tiles.appendChild(statTile({
    label: "目标地址",
    value: targets.databases.length,
    sub: `按${full(targets.rows.length)}视图命名； iKnow 读取的商店中没有他们的文件`,
  }));
  tiles.appendChild(statTile({
    label: "视图将增量发布到流结构上",
    value: streams.length,
    sub: "其他系统进程可以在这些更改发生时订阅这些更改",
  }));
  const crossViews = [...new Set(biome.listeners.filter(l => l.cross_device_only > 0)
    .flatMap(l => String(l.view_names || '').split(',')).filter(Boolean))];
  tiles.appendChild(statTile({
    label: "其他设备提供意见",
    value: biome.devices,
    sub: ` ${full(biome.cross_streams)}摄取流${s(biome.cross_streams)}从其他硬件轮询 ` +
         `所有者登录${full(biome.platforms.length)}声明的平台系列` +
         (crossViews.length ? `, and read by ${crossViews.join(', ')}` : ''),
  }));
  root.appendChild(tiles);

  /* ================= 2. who subscribes, and on what schedule ================= */

  const mtypes = [...new Set(consumers.matrix.map(r => r.source_type))];
  const mscheds = [...new Set(consumers.matrix.map(r => r.schedule))];
  root.appendChild(figure({
    title: 'Every subscription in the platform, by what it reads and how often',
    wide: true,
    note:
      `${full(consumers.listeners)} listener configurations across ${full(catalogue.views)} views. ` +
      `"knowledgeGraph" is the personal graph itself; "biome" is the live event fabric the device publishes onto; ` +
      `"view" means one derived view feeding another, which is how a fact reaches a consumer that never touched the ` +
      `图。 “无”的时间表并不意味着禁用 - 它意味着“当上游告诉我重新计算时”。 ` +
      `平台共注册${full(consumers.source_rows)}个不同来源。`,
    chart: heatmap(
      consumers.matrix.map(r => ({ row: r.source_type, col: r.schedule, value: r.listeners })),
      mtypes, mscheds, { labelW: 160, unit: "听众" }),
    table: tableView(
      ['reads', 'schedule', 'listeners', 'views'],
      consumers.matrix.map(r => [r.source_type, r.schedule, full(r.listeners), full(r.views)])),
  }));

  /* ================= 3. what the subscribers asked for ================= */

  const watched = consumers.predicates.filter(p => p.triples > 0);
  const WATCH_CAP = 18;
  const watchShown = watched.slice(0, WATCH_CAP);
  root.appendChild(figure({
    title: "订阅者实际要求了解的内容",
    note:
      `${full(consumers.kg_views)}个人图订阅者不会阅读整个商店：每个人都声明 ` +
      `实体类和它想要的谓词路径。汇集起来，他们命名为${full(consumers.predicates.length)}不同 ` +
      `谓词。条形图显示实时图表当前为每个三元组保留了多少个 - ` +
      (watched.length > WATCH_CAP ? `the ${full(WATCH_CAP)} largest of the ${full(watched.length)} that carry any data at all. ` : '') +
      `这里的谓词是关于一个人的声明：名称、地址方面、句柄、照片簇绑定。 ` +
      `将鼠标悬停在一个栏上以显示订阅它的消费者。`,
    chart: bars(watchShown.map(p => ({
      label: p.label,
      value: p.triples,
      meta: `${p.predicate} · ${p.n_views} subscribing view${s(p.n_views)}`,
    })), { labelW: 200 }),
    table: tableView(
      ['predicate', 'id', "三倍", "订阅视图", "哪些意见"],
      consumers.predicates.map(p => [p.label, p.predicate, full(p.triples), full(p.n_views), p.views.join(', ')])),
  }));

  const dark = consumers.predicates.filter(p => p.triples === 0);
  const darkArchived = dark.filter(p => p.archived > 0).length;
  if (dark.length) {
    root.appendChild(figure({
      title: 'Subscribed fields with no rows in the live graph',
      note:
        `${full(dark.length)} of the ${full(consumers.predicates.length)} subscribed fields have no rows in the live ` +
        `graph` +
        (darkArchived ? `; ${full(darkArchived)} of those still have rows in the retraction archive. ` : '. ') +
        `订阅已注册；事实并不存在。条形显示每个视图的订阅量。`,
      chart: bars(dark.map(p => ({
        label: p.label,
        value: p.n_views,
        color: GREY,
        meta: ` ${p.predicate}· 持有 0 个三元组`,
      })), { labelW: 230, unit: " 浏览次数" }),
      table: tableView(
        ['predicate', 'id', "活排", "行", "观看次数 订阅", "哪些意见"],
        dark.map(p => [p.label, p.predicate, full(p.triples), full(p.archived), full(p.n_views), p.views.join(', ')])),
    }));
  }

  const subs = consumers.watch.listeners;
  const unfiltered = subs.filter(l => l.unfiltered).length;
  root.appendChild(listCard({
    title: "每个个人图订阅者及其要求的切片",
    count: `${full(subs.length)} subscriptions`,
    wide: true,
    note:
      `个人图表上每个常设订阅一行。 “Stores”表示它关注的是哪些层——人 ` +
      `图表、日历图表或两者。没有命名类和谓词的订阅并不是最窄的 ` +
      `consumer but the widest: it sees everything. ` +
      (unfiltered
        ? ` ${full(unfiltered)}声明${unfiltered === 1 ? 's' : ''}根本没有滤波器。`
        : "其中每一项都声明至少一个过滤器。"),
    table: tableView(
      ['view', 'schedule', "层层观看", "实体类", "谓词路径", "仅限来源"],
      subs.map(l => [
        l.view, l.schedule, (l.stores || []).join(', ') || '—',
        l.classes.map(c => `${c.label} (${c.id})`).join(', ') || 'any',
        l.n_paths ? `${full(l.n_paths)}` : 'any',
        (l.sources || []).join(', ') || '—'])),
  }));

  root.appendChild(listCard({
    title: "具体化谓词路径那些订阅名称",
    count: `${full(consumers.watch.paths.length)} paths`,
    wide: true,
    note:
      `斜杠分隔的路径进入具体化语句：谓词、它打开的语句类以及 ` +
      `刻面位于其内部。从左到右阅读，这些正是消费者想要的字段 - 在这里根据 ` +
      `附带了本体，因此它们读作英语而不是标识符。`,
    table: tableView(
      ['path', "读作", "订阅视图"],
      consumers.watch.paths.map(p => [
        p.path,
        p.segments.map(seg => seg.label).join(' › '),
        p.views.join(', ')])),
  }));

  root.appendChild(h('hr', { class: 'rule' }));

  /* ================= 4. the consumer list ================= */

  root.appendChild(figure({
    title: "命名另一个子系统中目标的视图",
    note:
      ` ${full(targets.rows.length)}视图声明一个目标 - 另一个子系统中的“Database.View”地址。 ` +
      `按数据库分组，即${full(targets.databases.length)}地址，iKnow 商店中没有文件 ` +
      `读取。目标的含义没有记录：对于某些视图，这是它们在另一个视图上构建索引的地方 ` +
      `子系统的流，因此目标不会显示数据离开图形。`,
    chart: bars(targets.databases.map(t => ({
      label: t.database, value: t.n_views, meta: "视图命名它",
    })), { labelW: 260, unit: " 浏览次数" }),
    table: tableView(
      ['view', "目标地址", "神器型", 'generation', "也在直播中"],
      targets.rows.map(r => [r.name, r.target, r.artifactType, r.generationType,
                             r.writeToStream ? 'yes' : 'no'])),
  }));

  const streamRows = streams.map(r => ({
    label: r.name,
    value: r.rows_now || 0,
    color: r.local_file ? SERIES(0) : GREY,
    meta: r.local_file ? (r.whole_file ? 'rows across its whole artifact file' : "行")
                       : "在 iKnow 读取的商店中没有它的文件",
  }));
  root.appendChild(figure({
    title: 'The views that publish deltas onto the stream fabric',
    wide: true,
    note:
      `${full(streams.length)} of the ${full(catalogue.views)} views set writeToStream, which by its name sends their ` +
      `更改为其他进程可以读取的流。条形图显示每个人在本地拥有多少；灰色条的名称 ` +
      `这个地址 iKnow 没有文件，因此这里无法测量它们的体积。发布者并不是订阅者的证明——没有订阅过程 ` +
      `在这些存储中的任何位置都可以识别 - 但扇出是在这里声明的，而不是推断的。`,
    legend: legend([
      { label: "写入 iKnow 读取的文件", color: SERIES(0) },
      { label: "商店中没有文件 iKnow 读取", color: GREY },
    ], 'rect'),
    chart: bars(streamRows, { labelW: 230 }),
    table: tableView(
      ['view', "神器型", "写入", 'table', "现在行"],
      streams.map(r => [r.name, r.artifactType, r.artifactPath, r.artifactTable || '—',
                        r.local_file ? full(r.rows_now) : '—'])),
  }));

  /* ================= 5. the device boundary ================= */

  const crossListeners = biome.listeners.filter(l => l.cross_device_only > 0);
  const pollSchedules = [...new Set(crossListeners.map(l => l.schedule))];

  root.appendChild(figure({
    title: "Biome 摄取 - 以及从其他硬件到达的流",
    wide: true,
    note:
      `${full(biome.streams.length)} distinct ingestion streams feed this platform. ` +
      ` ${full(biome.cross_streams)}注册两次：一次在本地注册，一次为每个配对设备注册一次，其中 ` +
      `设备标识作为源标识符的后缀携带。计算这些后缀给出 ` +
      `${full(biome.devices)} distinct device${s(biome.devices)} paired with this Mac whose activity reaches the views ` +
      `。该图本身没有记录来源设备。 ` +
      `跨设备订阅声明 exceptLocal` +
      (pollSchedules.length ? ` 并按${pollSchedules.join(' / ')}时间表进行轮询` : '') +
      `, across ${full(biome.platforms.length)} platform families. The device identifiers are counted here and never ` +
      `渲染：他们命名了所有者的其他硬件。`,
    legend: legend([
      { label: "也来自配对设备", color: SERIES(0) },
      { label: "只在本地读取", color: GREY },
    ], 'rect'),
    chart: bars(biome.streams.map(r => ({
      label: r.stream,
      value: r.rows_total,
      color: r.cross_device ? SERIES(0) : GREY,
      meta: r.cross_device
        ? ` ${r.local_rows}本地 +${r.remote_rows}来自${r.devices}其他设备${s(r.devices)} `
        : "仅限本地注册",
    })), { labelW: 260, unit: " 注册" }),
    table: tableView(
      ['stream', 'local registrations', "看到的", "设备", "最后搬家"],
      biome.streams.map(r => [r.stream, full(r.local_rows), full(r.remote_rows),
                              r.devices ? full(r.devices) : '—', day(r.last_modified)])),
  }));

  const platformPills = h('div');
  platformPills.style.margin = '2px 0 12px';
  for (const p of biome.platforms) platformPills.appendChild(pill(p));
  const crossCard = listCard({
    title: "跨设备订阅，完整",
    count: `${full(crossListeners.length)} listener${s(crossListeners.length)}`,
    note:
      `每一行都是一个订阅，故意跳过本机自己的事件并从中读取相同的流 ` +
      `every other device the owner is signed in on. The platform families named in those subscriptions are the ` +
      `硬件类：`,
    table: tableView(
      ['stream', 'schedule', 'views', "声明的平台系列"],
      crossListeners.map(l => [l.stream, l.schedule, l.view_names, full(l.device_types)])),
    wide: true,
  });
  crossCard.insertBefore(platformPills, crossCard.lastChild);
  root.appendChild(crossCard);

  root.appendChild(h('hr', { class: 'rule' }));

  /* ================= 6. the physical map ================= */

  const kv = outputs.collisions[0];
  root.appendChild(figure({
    title: "物理输出映射：每个视图写入哪个表，写入哪个文件",
    wide: true,
    note:
      ` ${full(outputs.pairs)}（视图，表）对跨越${full(outputs.views_with_tables)}视图和 ` +
      `${full(outputs.distinct_paths)} declared output paths. ${full(outputs.local)} of those paths resolve to a file ` +
      `；${full(outputs.external)}是未捕获的子系统中的地址。 ` +
      `${full(outputs.views_without_tables)} views declare no table at all — they write through a custom writer ` +
      `。表名不唯一： ` +
      (kv ? ` ${full(kv.views)}不同的视图都写一个名为“${kv.table_name}”的表，所以单独一个表名 ` +
            `无法识别任何内容 - 文件路径是关键。 ` : '') +
      `Bars 统计写入每个路径的视图。`,
    legend: legend([
      { label: "此捆绑包中的一个文件", color: SERIES(0) },
      { label: "之外的地址", color: GREY },
    ], 'rect'),
    chart: bars(outputs.files.map(f => ({
      label: f.path,
      value: f.n_views,
      color: f.external ? GREY : SERIES(0),
      meta: f.external ? 'no local file' : `${bytes(f.bytes)} on disk · ${full(f.rows_file)} rows`,
    })), { labelW: 300, unit: " 浏览次数" }),
    table: tableView(
      ['view', "表", 'output path', "文件"],
      outputs.rows.map(r => [r.view_name, r.table_name, r.path, r.file || "不在本捆绑包中"])),
  }));

  /* ================= 7. the copies ================= */

  const copySegments = [
    { label: "图表本身", value: projections.live_total, color: SERIES(0) },
    { label: "图自己的全文索引", value: projections.graph_fts_rows, color: SERIES(1) },
    { label: 'projected copies in artifact files', value: projections.total, color: SERIES(2) },
    { label: "全文索引", value: projections.fts_rows, color: SERIES(3) },
  ];
  const copyTotal = copySegments.reduce((n, c) => n + c.value, 0);

  root.appendChild(figure({
    title: "同样的事实被写了多少次",
    wide: true,
    note:
      `The live graph holds ${full(projections.live_total)} triples — ${full(projections.stable)} in the person layer ` +
      `和${full(projections.event)}。它还保留其对象字符串的全文索引。 ` +
      ` ${full(projections.count)}投影台中神器 ` +
      `stores then hold ${full(projections.total)} rows of the same shape — ` +
      `${projections.ratio ? projections.ratio.toFixed(2) : '—'}× the live graph — and ` +
      ` ${full(projections.with_fts)}在同一对象文本上携带进一步的全文索引， ` +
      `${full(projections.fts_rows)} rows of it. Each copy is refreshed by its own view on its own schedule.`,
    legend: legend(copySegments.map(c => ({ label: c.label, color: c.color })), 'rect'),
    chart: stackedBar(copySegments),
    table: tableView(
      ['where', 'rows', "份额"],
      copySegments.map(c => [c.label, full(c.value), pct(c.value, copyTotal)])),
  }));

  root.appendChild(figure({
    title: "投影一一",
    wide: true,
    note:
      `其中每一个都是一个表，其中包含图形自己的五个具体化列，保存在单独的文件中，由 ` +
      `单独视图。${full(projections.with_fts)}在同一文本上携带自己的 *_object_fts 索引，并且是 ` +
      `彩色绘制。 ` +
      (projections.empty.length
        ? `另有${full(projections.empty.length)}投影台${s(projections.empty.length)}存在${projections.empty.length === 1 ? 's' : ''}  ` +
          `具有相同的架构，并且在此设备上不保留任何内容。`
        : ''),
    legend: legend([
      { label: "自带全文索引", color: SERIES(0) },
      { label: "无全文索引", color: GREY },
    ], 'rect'),
    chart: bars(projections.rows.map(r => ({
      label: r.table,
      value: r.rows,
      color: r.fts.length ? SERIES(0) : GREY,
      meta: `${r.subjects} subject${s(r.subjects)} · ${r.file}`,
    })), { labelW: 250 }),
    table: tableView(
      ["投影台", 'file', 'rows', 'subjects', "全文索引", "索引行"],
      projections.rows.concat(projections.empty).map(r => [
        r.table, r.file, full(r.rows), full(r.subjects),
        r.fts.length ? r.fts.join(', ') : '—', r.fts_rows ? full(r.fts_rows) : '—'])),
  }));

  root.appendChild(h('hr', { class: 'rule' }));

  /* ================= 8. freshness ================= */

  const fired = freshness.totals.fired;
  const never = freshness.totals.never;
  const alwaysRow = freshness.by_type.find(t => t.source_type === 'alwaysUpdate');
  const alwaysNever = alwaysRow ? alwaysRow.never : 0;

  root.appendChild(figure({
    title: 'When each subscription last saw its source move',
    note:
      `${full(fired)} of the ${full(freshness.totals.states)} tracked subscriptions carry a real timestamp, spanning ` +
      `${day((freshness.by_type.reduce((m, t) => (t.oldest && (!m || t.oldest < m) ? t.oldest : m), null)))} to ` +
      `${day(freshness.capture)}. This is the last time the *source* changed, not the last time the view ran — the ` +
      `平台还存储了一个runByTimestamp，但那是未来的SLA截止日期 ` +
      `（${full(freshness.sla.pending)}订阅携带1个，最远到达${day(freshness.sla.furthest)}）， ` +
      `因此这里永远不会将其绘制为运行时间。轴上不存在没有变动的月份，而不是 ` +
      `drawn as zero.`,
    chart: columns(freshness.months.map(m => ({ label: m.month, value: m.listeners, sub: 'subscriptions' })),
                   { labelEvery: 1 }),
    table: tableView(['month', "订阅"],
                     freshness.months.map(m => [m.month, full(m.listeners)])),
  }));

  if (freshness.never.length) root.appendChild(figure({
    title: "以及从未发射过的东西",
    note:
      ` ${full(never)}订阅的源时间戳恰好为零。零在这里并不为空：它呈现为 ` +
      `2001 年 1 月 1 日（如果您允许的话），并且未过滤它的新鲜度图表报告了二十年的陈旧性 ` +
      `从未发生过。其中${full(never)}、${full(alwaysNever)}位于“alwaysUpdate”伪源上，其中 ` +
      `时间戳在设计上是没有意义的；其余的${full(never - alwaysNever)}均来自真实来源，并且 ` +
      `have genuinely never seen them move. Bars show the ${full(freshness.never.length)} views affected, by how many ` +
      `很冷。`,
    chart: bars(freshness.never.map(r => ({
      label: r.view_name, value: r.listeners, color: GREY, meta: r.source_types,
    })), { labelW: 250, unit: " 冷" }),
    table: tableView(['view', "订阅从未触发", "的源类型"],
                     freshness.never.map(r => [r.view_name, full(r.listeners), r.source_types])),
  }));

  const recentCross = freshness.recent.filter(r => r.from_paired_device).length;
  root.appendChild(listCard({
    title: "截至此快照的最新动态",
    count: ` ${full(freshness.recent.length)}${full(fired)}的最新版本 `,
    wide: true,
    note:
      `Capped at ${full(freshness.recent.length)} rows, most recent first. ` +
      (recentCross
        ? ` ${full(recentCross)}是对来自配对设备的流的订阅；该设备 ` +
          `标识符已从下面的流名称中删除 - 它计入此页面，从未打印。 `
        : '') +
      `A knowledgeGraph row with no named source is a subscription to the whole store rather than to one stream.`,
    table: tableView(
      ['view', 'reads', 'source', "最后搬家", 'from a paired device'],
      freshness.recent.map(r => [r.view_name, r.source_type, r.source_ref, day(r.ts),
                                 r.from_paired_device ? 'yes' : '—'])),
  }));

  root.appendChild(h('hr', { class: 'rule' }));

  /* ================= 9. the negatives ================= */

  root.appendChild(h('h2', { text: "底片，是发现而不是差距" }));
  root.appendChild(note(
    "控制平面可以揭示其空闲位置和繁忙位置。下面的每个面板都说明了测量的内容， " +
    "产生负数的搜索，以及如果不是负数的话它会是什么样子。"));

  /* --- 9a. the off-device cache --- */

  const cacheTiles = h('div', { class: 'grid' });
  for (const t of cache.occupancy) {
    cacheTiles.appendChild(statTile({
      label: t.table,
      value: t.rows,
      sub: t.rows
        ? ` ${full(t.distinct_predicates)}不同谓词已缓存`
        : `行，跨${t.columns.length}声明的列 — 其中之一是生存时间`,
    }));
  }
  cacheTiles.appendChild(statTile({
    label: 'the service flag tied to it',
    value: cache.service_flag ? 'enabled' : 'not found',
    sub: cache.service_flag
      ? ` ${cache.service_flag}位于平台的启用功能标志列表中`
      : "无启用标志与世界知识消费者匹配",
    tone: 'warning',
  }));
  root.appendChild(cacheTiles);

  const cacheZone = cache.zones.find(z => z.zone === 'off-device cache');
  const cacheRows = cache.occupancy.reduce((n, t) => n + (t.rows || 0), 0);
  const cacheEmpty = cacheRows === 0;
  root.appendChild(figure({
    title: "设备外查询缓存：测量的占用率及其背后的存储取证",
    wide: true,
    note:
      `globalKnowledge.db 保存了 Apple 随设备附带的世界知识，并且通过 iKnow 的读取，它还包含一个缓存 ` +
      `从其他地方获取的答案：iKnow 按形状挑选缓存表，因为它们的行带有 ` +
      `time-to-live. ` +
      (cacheEmpty
        ? `他们现在没有任何行。 ` +
          (cacheZone
            ? `dbstat reports ${full(cacheZone.objects)} b-trees behind them, ${bytes(cacheZone.bytes)} and ` +
              ` ${full(cacheZone.cells)}单元格，iKnow 在这些单元格中没有发现任何数据。 `
            : '') +
          `​​ 所以 iKnow 目前没有找到缓存的答案。这并不表明该设备没有留下任何东西： ` +
          `生存时间修剪器会留下相同的图片。`
        : `他们现在持有${full(cacheRows)}排${s(cacheRows)}。`),
    legend: legend(cache.zones.map((z, i) => ({
      label: z.zone, color: z.zone === 'off-device cache' ? SERIES(0) : GREY,
    })), 'rect'),
    chart: bars(cache.zones.map(z => ({
      label: z.zone,
      value: z.bytes,
      color: z.zone === 'off-device cache' ? SERIES(0) : GREY,
      meta: ` ${full(z.objects)}b 树 ·${full(z.cells)}单元`,
    })), { labelW: 210, valueFmt: bytes }),
    table: tableView(
      ['b-tree', 'zone', 'bytes', 'cells', "4 KiB 块"],
      cache.forensics.filter(f => f.zone === 'off-device cache')
        .map(f => [f.name, f.zone, bytes(f.bytes), full(f.cells), full(f.page_count)])),
  }));

  if (cache.forensics_error) {
    root.appendChild(note(`存储取证在此版本上不可用：${cache.forensics_error} `));
  }

  root.appendChild(listCard({
    title: "设备从 Apple 撰写的知识中读取的内容",
    count: `${full(cache.gk_listeners.length)} subscriptions`,
    note:
      `同一文件的世界知识面不为空：${full(cache.assets.length)}已加载发货资产， ` +
      `and ${full(cache.gk_listeners.length)} views subscribe to them by name. These are Apple's own reference data ` +
      `：假期、媒体实体和先前机密表。`,
    table: tableView(
      ['asset', 'version', 'triples', 'entities', "订阅者"],
      cache.assets.map(a => [a.name, full(a.version), full(a.triples), full(a.entities),
                             cache.gk_listeners.filter(l => l.asset === a.name).map(l => l.view_name).join(', ') || '—'])),
  }));

  /* --- 9b. the empty stores --- */

  if (stores.empty.length) root.appendChild(figure({
    title: 'Stores that exist, carry a full schema, and hold nothing',
    wide: true,
    note:
      `${full(stores.empty.length)} of the ${full(stores.stores.length)} stores in this bundle hold zero data rows — ` +
      ` ${full(stores.artifacts_empty)}的${full(stores.artifacts)}伪影投影其中。他们仍然 ` +
      `占用${bytes(stores.empty_bytes)}的架构、索引和迁移。将其解读为“没有捕获数据 ` +
      `这里”，而不是“没有发生这样的活动”。 ` +
      `另外，${full(stores.rebuild.length)}完全重建的暂存副本需要另一个 ` +
      ` ${bytes(stores.rebuild_bytes)}并在它们之间放置${full(stores.rebuild_rows)}行。`,
    chart: bars(stores.empty.map(r => ({
      label: r.store.replace(/^Artifacts__/, '').replace(/\.db$/, ''),
      value: r.bytes,
      color: GREY,
      meta: `${r.tables} table${s(r.tables)}, all empty`,
    })), { labelW: 300, valueFmt: bytes }),
    table: tableView(
      ['store', 'tables', 'rows', 'on disk'],
      stores.empty.map(r => [r.store, full(r.tables), full(r.rows), bytes(r.bytes)])),
  }));

  /* --- 9c. fields that exist and are unset --- */

  const flags = unset.filter(u => u.shape === 'flag, never set');
  const texts = unset.filter(u => u.shape === 'text, empty on every row');
  if (unset.length) root.appendChild(figure({
    title: "每行中存在且未设置的字段",
    wide: true,
    note:
      `扫描每个已填充的工件表：${full(unset.length)}列在每个列上仅携带一个值 ` +
      `row, and that value is off — zero, empty, or null. ` +
      (flags.length
        ? ` ${full(flags.length)}被声明为 BOOLEAN，在这里永远不会为 true，其中 ` +
          `${listOf(flags.slice(0, 3).map(u => `${u.table}.${u.column}`))}. `
        : '') +
      (texts.length
        ? ` ${full(texts.length)}为每行空的文本列，其中 ` +
          `${listOf(texts.slice(0, 3).map(u => `${u.table}.${u.column}`))}. `
        : '') +
      `条形的大小取决于空列覆盖的行数` +
      (unset.length > UNSET_CAP ? `, capped at the ${full(UNSET_CAP)} widest; the table below holds all ${full(unset.length)}.` : '.'),
    chart: bars(unset.slice(0, UNSET_CAP).map(u => ({
      label: `${u.table}.${u.column}`,
      value: u.rows,
      color: u.shape === 'flag, never set' ? SERIES(0) : GREY,
      meta: `${u.shape} · declared ${u.declared}`,
    })), { labelW: 300 }),
    legend: legend([
      { label: "是一个已声明的旗帜，从来不是真的", color: SERIES(0) },
      { label: "每行为空、null 或零", color: GREY },
    ], 'rect'),
    table: tableView(
      ['store', 'table', 'column', "声明为", 'shape', "行覆盖"],
      unset.map(u => [u.store, u.table, u.column, u.declared, u.shape, full(u.rows)])),
  }));

  /* --- 9d. the context machinery --- */

  const citedFeatures = context.rows.reduce((n, r) => n + r.model_features.length, 0);
  if (context.rows.length) root.appendChild(listCard({
    title: "已建造、已订阅但尚未投入使用的机械",
    count: ` ${full(context.rows.length)}空输出表${s(context.rows.length)} `,
    wide: true,
    note:
      `这些表位于保存数据的存储中，每个表都由一个命名的实例化视图写入 ` +
      `订阅——每个订阅都没有任何内容。 ` +
      (citedFeatures
        ? `相关排名者自己对店铺名称的解释${full(citedFeatures)}  ` +
          `功能${s(citedFeatures)}以这些表提供的上下文为条件；桌子空了，那些 ` +
          `的功能在这款 Mac 上没有什么可看的。 `
        : '') +
      `${full(context.orphans.length)}此处未列出的其他空表根本不属于任何视图；他们坐在 ` +
      `${full(context.orphan_stores.length)} stores — ` +
      context.orphan_stores.map(o => `${o.store} (${o.tables})`).join(', ') + '.',
    table: tableView(
      ["空桌", "由视图编写", "其订阅", "，其中从未发射过", "相关性模型特征命名"],
      context.rows.map(r => [r.table, r.view || '—', full(r.listeners), full(r.listeners_never),
                             r.model_features.join(', ') || '—'])),
  }));

  if (context.supply.length) {
    const fed = context.supply.filter(c => c.rows);
    const starved = context.supply.filter(c => c.table && !c.rows);
    const timeOnly = context.supply.filter(c => !c.table);
    root.appendChild(listCard({
      title: "编写排名器所依据的每个上下文，以及是否有任何内容提供它",
      count: ` ${full(context.supply.length)}上下文 ·${full(context.features.length)}型号特点`,
      wide: true,
      note:
        `从商店本身持有的相关性推论中得出：每个解释都命名了移动的功能 ` +
        `the score, and a feature name carries the context it was conditioned on. ` +
        ` ${full(timeOnly.length)}不需要表——它们是从当前时间读取的。 ` +
        `其余的，${full(fed.length)}${fed.length === 1 ? 'has' : 'have'}是一个包含行的表， ` +
        `${full(starved.length)} ${starved.length === 1 ? 'has' : 'have'} a table that is empty.`,
      table: tableView(
        ['context', "表", "所持行数", "的特点"],
        context.supply.map(c => [
          c.context,
          c.table || "none — 读取当前时间",
          c.table ? full(c.rows) : '—',
          c.features.join(', ')])),
    }));
  }

  /* --- 9e. the side store --- */

  if (side.keys) {
    const photoShape = side.shapes.find(x => /Photos/.test(x.shape));
    root.appendChild(figure({
      title: "侧面存储：SQL 无法读取的键值包，由连接到其他存储的标识符作为键控",
      wide: true,
      note:
        `The platform keeps ${full(side.keys)} entries across ${full(side.domains.length)} domains in a key-value ` +
        `存储的值是二进制属性列表 - 在所有${full(side.opaque_domains)}域上都是不透明的，所以没有 ` +
        `query can filter or aggregate on what they hold. The keys, though, are plain text, and ` +
        ` ${full(side.joinable)}是标识符而不是标签： ` +
        (photoShape ? ` ${full(photoShape.keys)}是照片库本地标识符， ` : '') +
        `和其余的将图的一个 id 空间映射到另一个。这里按形状分类并计数；没有一个 ` +
        `密钥被打印，因为打印它们会重新发布连接。条形的大小由每个域的键决定。`,
      legend: legend(side.shapes.map((x, i) => ({ label: x.shape, color: SERIES(i) })), 'rect'),
      chart: bars(side.domains.map(dn => {
        const i = side.shapes.findIndex(x => x.shape === dn.shape);
        return {
          label: dn.domain,
          value: dn.keys,
          color: SERIES(i < 0 ? 0 : i),
          meta: ` ${dn.shape}·${bytes(dn.value_bytes)}不透明值`,
        };
      }), { labelW: 320, unit: " 按键" }),
      table: tableView(
        ['domain', 'keys', "的按键是什么", "密钥长度", 'values', "字节值"],
        side.domains.map(dn => [
          dn.domain, full(dn.keys), dn.shape,
          dn.min_key === dn.max_key ? full(dn.min_key) : `${full(dn.min_key)}–${full(dn.max_key)}`,
          dn.opaque_values ? "二进制属性列表" : 'plain',
          bytes(dn.value_bytes)])),
    }));
  }

  if (catalogue.control_keys.length) {
    root.appendChild(listCard({
      title: "看起来像机器标识符的平台密钥",
      count: ` ${full(catalogue.control_keys.length)}控制键`,
      wide: true,
      note:
        `查看注册表携带${full(catalogue.control_keys.length)}平台级密钥` +
        `${s(catalogue.control_keys.length)} beside the view configurations. By their names they look like identifiers ` +
        `及其配对设备，因此仅显示其长度。`,
      table: tableView(["控制键", 'bytes'], catalogue.control_keys.map(k => [k.key, full(k.bytes)])),
    }));
  }

  root.appendChild(h('hr', { class: 'rule' }));

  /* ================= 10. what the control plane says about itself ================= */

  root.appendChild(figure({
    title: "什么船，什么打开，什么是黑暗的",
    wide: true,
    note:
      ` ${full(catalogue.shipped)}视图配置在本体包中提供；${full(catalogue.views)}是 ` +
      `在这里实例化。${full(catalogue.instantiated_with_config)}实时视图有一个配置文件， ` +
      ` ${full(catalogue.shipped_unused)}附带的配置从未实例化，并且 ` +
      ` ${full(catalogue.compiled_in.length)}实时视图捆绑包中没有配置文件，因此它们的配置 ` +
      `来自其他地方。 ` +
      ` ${full(catalogue.flags_enabled.length)}功能标志在此器件上启用，而仅 ` +
      ` ${full(catalogue.flags_referenced.length)}由实例化视图引用。 ` +
      `在健康方面，${full(catalogue.state.tables_created)}视图已创建其表并 ` +
      ` ${full(catalogue.state.bookmarks)}带有简历书签。 ` +
      ` ${full(catalogue.state.error_not_null)}视图有非 NULL 错误消息并且 ` +
      ` ${full(catalogue.state.error_non_empty)}有一个非空的` +
      (catalogue.state.error_non_empty === 0 && catalogue.state.error_not_null > 0
        ? `: every stored error is the empty string, so a plain IS NOT NULL check would count ` +
          ` ${full(catalogue.state.error_not_null)}未失败的失败视图。`
        : `.`),
    chart: bars(catalogue.flags.map(f => ({
      label: f.key || '(no flag — always on)',
      value: f.views,
      color: f.key && catalogue.flags_enabled.includes(f.key) ? SERIES(0) : GREY,
      meta: ` ${f.to_stream}发布到流`,
    })), { labelW: 260, unit: " 浏览次数" }),
    legend: legend([
      { label: "由此处启用的标志进行门控", color: SERIES(0) },
      { label: "未门控，或由未启用的标志进行门控", color: GREY },
    ], 'rect'),
    table: tableView(
      ["功能标志", "看到它的大门", 'of which publish to a stream', 'enabled on this device'],
      catalogue.flags.map(f => [f.key || '(none)', full(f.views), full(f.to_stream),
                                f.key ? (catalogue.flags_enabled.includes(f.key) ? 'yes' : 'no') : 'n/a'])),
  }));

  root.appendChild(listCard({
    title: "主视图目录",
    count: `${full(catalogue.views)} views`,
    wide: true,
    note:
      `每个实例化视图，它生成什么，在哪里写入，它的目标是谁，它监听多少个源以及 ` +
      `是否已经实现。这是一张表中的整个控制平面 - 这台机器上的事物列表 ` +
      `对所有者的数据有意见。`,
    table: tableView(
      ['view', 'generates', "神器型", "写入", 'table', 'target', 'listeners', 'schedules', "进行串流", 'materialised'],
      catalogue.rows.map(r => [
        r.name, r.generationType, r.artifactType, r.artifactPath, r.artifactTable || '—',
        r.target || '—', full(r.listeners), r.schedules || '—',
        r.writeToStream ? 'yes' : '—', r.tablesCreated ? 'yes' : 'no'])),
  }));
}
