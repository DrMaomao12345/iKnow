/* comms.js — the interaction log's communication metadata, and not one message body.
 *
 * Every number on this page is computed from Artifacts__siri__remembers__view.db
 * at request time. Nothing here is written down: not a name, not a count, not a
 * date, not a clock hour.
 */

import { api } from '../app.js';
import {
  h, figure, statTile, bars, columns, lines, heatmap, stackedBar,
  hero, meter, legend, tableView, compact, full, day, month, SERIES,
} from '../viz.js';

export const meta = {
  id: 'comms',
  nav: "你和谁说话",
  group: "系统记录",
  kicker: "通信元数据",
  title: "它会记录您与谁交谈、何时以及在哪个应用程序上交谈 - 但不记录所说内容",
  blurb: "该文件中未存储任何消息文本。仅凭数量、方向和时机就可以对你的人进行排名 "
       + "与大多数人交谈，显示您安静的时间（这可能用于推断您何时睡觉），并显示 "
       + "您与每个人一起使用的应用程序。",
};

/* ---------- small local helpers (formatting only, never data) ---------- */

const hourLabel = n => String(n).padStart(2, '0');
const clock = n => hourLabel(n) + ':00';

/** Short weekday name for a 0=Sunday index, from the browser's own calendar. */
const dowLabel = i =>
  new Date(Date.UTC(2017, 0, 1 + i))            // 2017-01-01 was a Sunday
    .toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });

const shortMonth = ts =>
  new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });

const fixed = (n, d = 1) => (n === null || n === undefined ? '—' : Number(n).toFixed(d));
const share = (n, d) => (!d ? '0%' : (100 * n / d).toFixed(n / d < 0.01 ? 2 : 0) + '%');
const mins = n => compact(Math.round(n)) + ' min';

const para = (cls, text) => h('p', { class: cls, text });

function callout({ title, body, tone }) {
  return h('div', { class: 'callout' + (tone ? ' callout-' + tone : '') }, [
    h('div', { class: 'callout-icon', text: '!' }),
    h('div', {}, [h('h4', { text: title }), h('p', { text: body })]),
  ]);
}

function sectionRule(text) {
  return h('div', { class: 'rule' }, [h('span', { class: 'muted', text })]);
}

/* ---------------------------------------------------------------- render */

export async function render(root) {
  const d = await api('comms');

  if (!d.present) {
    root.appendChild(h('div', { class: 'empty' }, [
      h('p', { text: "交互存储不是此捆绑包的一部分，因此此页面上的任何内容都无法计算。" }),
      h('p', { class: 'mono muted', text: d.store }),
    ]));
    return;
  }

  const t = d.totals;
  const people = d.people;
  const caps = d.caps;
  const tz = d.rhythm.tz;
  const quiet = d.rhythm.quiet;
  const IN = d.direction.incoming_value;
  const OUT = d.direction.outgoing_value;
  const inRow = d.direction.rows.find(r => r.value === IN) || { n: 0 };
  const outRow = d.direction.rows.find(r => r.value === OUT) || { n: 0 };

  /* Which device donated a row, and through which stream, are columns later
   * migrations of the store add; an older macOS's copy lacks them, and the
   * server sends null for a count it could not take rather than a zero. */
  const devices = t.devices;
  const otherDevices = n => ` ${compact(n)}其他器件${n === 1 ? '' : 's'} `;
  const streamsKnown = d.donation.streams !== null && d.donation.streams !== undefined;

  /* ---------- the one number ---------- */

  root.appendChild(hero({
    value: t.interactions,
    label: "交互记录在滚动窗口上，文件中任何位置都没有消息文本",
    detail: ` ${compact(t.days)}天·${day(t.first_ts)}至${day(t.last_ts)}· `
          + ` ${compact(people.all)}交易对手 ·${compact(d.groups.total)}集团渠道 · `
          + ` ${compact(t.apps)}应用程序 ·${compact(t.links)}实体链接`,
  }));

  /* ---------- the tiles ---------- */

  const tiles = h('div', { class: 'grid-tight' });
  tiles.appendChild(statTile({
    label: 'counterparties with a display name',
    value: people.named,
    sub: `of ${compact(people.all)} people the log names at all`,
  }));
  tiles.appendChild(statTile({
    label: 'interactions donated by Siri',
    value: d.donation.siri,
    sub: `of ${compact(d.donation.total)} — ${share(d.donation.siri, d.donation.total)} of a store named for Siri`,
    tone: 'warning',
  }));
  tiles.appendChild(statTile({
    label: "流量",
    value: share(d.vendor.third_party, t.interactions),
    sub: ` ${compact(d.vendor.third_party)}跨${compact(d.vendor.third_party_apps)}第三方应用程序的交互`,
  }));
  tiles.appendChild(statTile({
    label: "对话可重构",
    value: d.threads.distinct,
    sub: `distinct thread keys over ${compact(d.threads.interactions)} interactions`,
  }));
  tiles.appendChild(statTile({
    label: "通话时间",
    value: mins(d.calls.totals.minutes),
    sub: ` ${compact(d.calls.totals.connected)}连接的${compact(d.calls.totals.calls)}呼叫`,
  }));
  tiles.appendChild(statTile({
    label: "设备捐赠到此文件",
    value: devices === null || devices === undefined ? "未记录" : devices,
    sub: [
      streamsKnown ? ` ${compact(d.donation.streams)}捐赠流` : null,
      devices === null || devices === undefined ? "这个 macOS 商店的副本没有设备栏"
        : devices === 0 ? "无行命名远程设备"
        : ` ${devices === 1 ? "另一台设备的" : 'other devices’'}日志，在此 Mac 上可读`,
    ].filter(Boolean).join(' · '),
  }));
  if (quiet) {
    tiles.appendChild(statTile({
      label: `交通（${clock(quiet.start)}–${clock(quiet.end)}）`,
      value: share(quiet.interactions, d.rhythm.total),
      sub: `${compact(quiet.interactions)} of ${compact(d.rhythm.total)} message and call events, ${tz.name}`,
    }));
  }
  tiles.appendChild(statTile({
    label: "集团频道承载流量",
    value: d.groups.total,
    sub: `附加到${compact(d.groups.traffic)}交互（日志的${share(d.groups.traffic, t.interactions)}）`,
  }));
  root.appendChild(tiles);

  /* ================================================================== */
  root.appendChild(sectionRule("一排可容纳什么"));

  const keyRows = t.field_keys || [];
  const colList = (t.interaction_columns || []).join(' · ');
  root.appendChild(figure({
    title: "所说的内容没有专栏",
    note:
      `交互行上的每一列：${colList}。 `
    + `唯一的每次交互有效负载是“字段”blob，并枚举其键 `
    + `在整个语料库中找到了${keyRows.length}— `
    + ` ${compact(t.fields_empty)}行根本不携带任何内容。 `
    + `The store does hold ${compact(t.message_entities)} Message entities, and `
    + ` ${compact(t.message_entities_named)}带有显示名称。`,
    chart: bars(keyRows.map(r => ({
      label: r.key,
      value: r.n,
      meta: `行携带此键 ·${full(r.distinct_values)}不同值 · `
          + `最长${compact(r.max_len)}字符`,
    })), { labelW: 200 }),
    table: tableView(
      ["字段键", "行承载它", "独特的价值观", "最长值（字符）"],
      keyRows.map(r => [r.key, full(r.n), full(r.distinct_values), full(r.max_len)])),
  }));

  root.appendChild(figure({
    title: "日志将每个交互解析为什么",
    note: "交易对手以键入实体的形式到达，其中大多数带有已解析的显示名称。 "
        + 'A message body is never one of those types.',
    chart: bars(d.entity_types.map(r => ({
      label: r.type,
      value: r.n,
      meta: `${full(r.named)} of ${full(r.n)} carry a display name`,
    })), { labelW: 150 }),
    table: tableView(["实体型", 'entities', "带显示名称"],
      d.entity_types.map(r => [r.type, full(r.n), full(r.named)])),
  }));

  /* ================================================================== */
  root.appendChild(sectionRule("通过测量读取三列，而不是通过枚举读取"));

  /* --- correction 1: direction --- */
  // INInteractionDirection numbers outgoing 1 and incoming 2. Nothing shows the
  // column uses that enum, so it is only a comparison and the sender test decides.
  const enumOrder = IN === 2 && (OUT === 1 || OUT == null) ? 'same'
    : IN === 1 && (OUT === 2 || OUT == null) ? 'reverse' : 'other';
  const dirSegments = d.direction.rows.map((r, i) => ({
    label: r.measured === 'neither'
      ? "两者都不是（非通信意图）"
      : `${r.measured} (direction = ${r.value})`,
    value: r.n,
    color: SERIES(i),
  }));
  root.appendChild(figure({
    title: IN == null
      ? "这里没有方向值携带发送者，因此无法区分传入的内容"
      : `方向${IN}传入这里` + (
        enumOrder === 'same' ? ', as INInteractionDirection numbers it'
        : enumOrder === 'reverse' ? " — INInteractionDirection 编号的反转"
        : ', which is not INInteractionDirection’s numbering'),
    note:
      `测量的，不是假设的：交互只能携带“发送者”参数（如果传入）。 `
    + `Direction ${IN} carries one on ${compact(inRow.with_sender)} of its ${compact(inRow.n)} rows, pointing at `
    + ` ${compact(d.direction.distinct_senders)}鲜明的人；方向${OUT}进行一上 `
    + ` ${compact(outRow.with_sender)}行并改为在${compact(outRow.with_recipient)}上命名收件人。 `
    + `所以方向${IN}是 INCOMING，方向${OUT}是 OUTGOING`
    + (enumOrder === 'same'
      ? `, as INInteractionDirection numbers them. `
      : `. INInteractionDirection numbers them differently, but nothing shows this column uses that `
        + `枚举，所以它只是一个比较。 `)
    + `此页面上的每个图表均根据测量结果进行标记。`,
    chart: stackedBar(dirSegments),
    legend: legend(dirSegments.map(s => ({ label: s.label, color: s.color }))),
    table: tableView(
      ["方向值", 'rows', "排承载发送器", "行命名收件人", "测量含义", "INInteractionDirection 会说"],
      d.direction.rows.map(r => [
        full(r.value), full(r.n), full(r.with_sender), full(r.with_recipient),
        r.measured, r.enum_says])),
  }));

  if (d.direction.neither_types.length) {
    root.appendChild(figure({
      title: "第三方值根本不是通信",
      note: `${compact(d.direction.neither_types.reduce((s, r) => s + r.n, 0))}行于 `
          + `方向${d.direction.neither.join(', ')}是设备意图，而不是消息 - 它们被排除在外 `
          + `来自这里的每个节奏和互惠图表。它们也是商店中唯一的部分 `
          + `揭示了所有者要求设备执行的操作，而不是他们与谁交谈。`,
      chart: bars(d.direction.neither_types.map(r => ({ label: r.type, value: r.n, meta: "行" })),
        { labelW: 210 }),
      table: tableView(["意向型", 'rows'],
        d.direction.neither_types.map(r => [r.type, full(r.n)])),
    }));
  }

  /* --- correction 2: handlingStatus --- */
  const statusRows = d.handling.rows;
  const connected = statusRows.find(r => r.measured === 'connected');
  const connectedAt = statusRows.indexOf(connected);
  root.appendChild(figure({
    title: !connected
      ? "这里没有呼叫携带时长，因此无法识别连接状态"
      : `呼叫状态${connected.status}携带分钟数`
        + (connected.enum_says === 'success' ? ''
          : ` — INIntentHandlingStatus 将其读作“${connected.enum_says}”`),
    note: connected
      ? `按呼叫状态的行实际携带的通话时间对呼叫状态进行排名 `
      + `${connected.status} on top: ${compact(connected.with_duration)} of its ${compact(connected.n)} rows have a `
      + `非零持续时间，持有${mins(connected.minutes)}。`
      + (connected.enum_says === 'success' ? ''
        : ` 读为 INIntentHandlingStatus，连接的呼叫将归档为“${connected.enum_says}”； `
        + `没有任何内容表明商店使用该枚举，因此分钟决定。`)
      : "该快照中没有呼叫行包含持续时间，因此无法识别连接状态。",
    chart: bars(statusRows.map(r => ({
      label: `${r.domain} · status ${r.status}`,
      value: r.n,
      meta: `${full(r.with_duration)} rows with a duration · ${fixed(r.minutes)} minutes held`,
    })), { labelW: 170, emphasis: connectedAt }),
    table: tableView(
      ['domain', 'status', 'rows', "行", 'minutes held', "行", "测量含义", "INIntentHandlingStatus 会说"],
      d.handling.rows.map(r => [
        r.domain, full(r.status), full(r.n), full(r.with_duration), fixed(r.minutes),
        full(r.with_message_entity), r.measured, r.enum_says])),
  }));

  /* --- correction 3: contentHash --- */
  root.appendChild(figure({
    title: "contentHash 在这里充当线程密钥，而不是消息哈希",
    note:
      ` ${compact(d.threads.interactions)}交互仅携带${compact(d.threads.distinct)}不同的哈希值。 `
    + ` ${compact(d.threads.recurring)}这些值重复出现，最繁忙的一个覆盖 `
    + ` ${compact(d.threads.busiest)}自行交互，因此它不能是每条消息的摘要。 `
    + `Only ${compact(d.threads.multi_combo)} of the ${compact(d.threads.distinct)} values span more than one `
    + `（应用程序、域、方向、参与者集）组合，因此这里它充当对话密钥。 `
    + `将哈希值计算为消息会低估语料库 `
    + `${share(d.threads.interactions - d.threads.distinct, d.threads.interactions)}.`,
    chart: bars(d.threads.buckets.map(r => ({
      label: r.bucket,
      value: r.interactions,
      meta: ` ${full(r.threads)}线程承载${full(r.interactions)}交互`,
    })), { labelW: 150 }),
    table: tableView(['thread size', 'threads', "交互"],
      d.threads.buckets.map(r => [r.bucket, full(r.threads), full(r.interactions)])),
  }));

  root.appendChild(figure({
    title: `The busiest conversations, by thread key alone (top ${caps.threads} of ${compact(d.threads.distinct)})`,
    note: "完全由线程密钥、应用程序和时间戳构建 - 不需要参与者列表 "
        + "查看对话的形式、对话持续了多长时间以及对话所有者是主导还是跟随。 "
        + "密钥本身是一个带符号的 64 位整数，并且显示为截断的。",
    chart: bars(d.threads.top.map(r => ({
      label: `${r.bundle} · ${r.domain || 'other'}`,
      value: r.n,
      meta: ` ${full(r.incoming)}输入 ·${full(r.outgoing)}输出 ·${day(r.first_ts)}至${day(r.last_ts)} `,
    })), { labelW: 220 }),
    table: tableView(
      ['thread key', 'app', 'domain', 'interactions', 'incoming', 'outgoing', 'first', 'last'],
      d.threads.top.map(r => [
        r.thread.slice(0, 8) + '…', r.bundle, r.domain || '—', full(r.n),
        full(r.incoming), full(r.outgoing), day(r.first_ts), day(r.last_ts)])),
  }));

  /* --- the Siri finding --- */
  root.appendChild(figure({
    title: ` ${share(d.donation.siri, d.donation.total)}被标记为由 Siri 捐赠`,
    note:
      `Only ${compact(d.donation.siri)} of ${compact(d.donation.total)} interactions are flagged as donated by Siri `
    + `(${share(d.donation.siri, d.donation.total)})，它们是 `
    + ` ${d.donation.types.map(x => x.type).join(', ')}行而不是消息或呼叫。 `
    + `其他一切都由应用程序本身移交 `
    + ` ${compact(d.donation.streams)}捐款流。该文件以助手命名；语料库所属 `
    + `给使者。`,
    chart: stackedBar([
      { label: 'donated by an app', value: d.donation.total - d.donation.siri, color: SERIES(0) },
      { label: 'donated by Siri', value: d.donation.siri, color: SERIES(1) },
    ]),
    legend: legend([
      { label: 'donated by an app', color: SERIES(0) },
      { label: 'donated by Siri', color: SERIES(1) },
    ]),
    table: tableView(['source', 'interactions', "语料库份额"], [
      ['donated by an app', full(d.donation.total - d.donation.siri),
        share(d.donation.total - d.donation.siri, d.donation.total)],
      ['donated by Siri', full(d.donation.siri), share(d.donation.siri, d.donation.total)],
    ]),
  }));

  /* ================================================================== */
  root.appendChild(sectionRule("当年的造型"));

  const step = d.step;
  root.appendChild(figure({
    wide: true,
    title: "每月的时间线，以及中间的步骤",
    note: step
      ? `系列中最大的环比涨幅落在${step.month}： `
      + ` ${compact(step.prev)}在${step.prev_month}中的相互作用变成${compact(step.value)}，上升 `
      + `${compact(step.delta)} (×${fixed(step.ratio)}). `
      + `下一张图表显示了哪些应用程序在之前和之后进行了捐赠。`
      : "该系列太短，无法识别步骤。",
    chart: columns(d.monthly.map(r => ({
      label: shortMonth(r.ts),
      value: r.n,
      sub: ` ${r.month}·${full(r.incoming)}输入 ·${full(r.outgoing)}输出 ·${full(r.apps)}应用程序`,
    })), { width: 880, height: 230 }),
    table: tableView(['month', 'interactions', 'incoming', 'outgoing', 'apps'],
      d.monthly.map(r => [r.month, full(r.n), full(r.incoming), full(r.outgoing), full(r.apps)])),
  }));

  if (step) {
    const onsetNames = step.onset_apps.map(a => a.bundle).join(', ');
    const estAt = step.split.find(r => r.month === step.month) || { established: 0 };
    const estBefore = step.split.find(r => r.month === step.prev_month) || { established: 0 };
    const estRatio = estBefore.established ? estAt.established / estBefore.established : null;
    root.appendChild(figure({
      wide: true,
      title: "这一步看起来像是捕获开始，而不是生活事件",
      note:
        ` ${compact(step.onset_apps.length)}应用程序在${step.month}:${onsetNames}之前根本没有记录。 `
      + `They account for ${compact(step.onset_in_month)} of that month’s ${compact(step.value)} interactions `
      + `（${share(step.onset_in_month, step.value)}）。在同一边界上已经捐赠的应用程序 `
      + `从${compact(estBefore.established)}交互变为${compact(estAt.established)}交互`
      + (estRatio ? ` （×${fixed(estRatio)}，针对整个系列的×${fixed(step.ratio)}）` : '')
      + `. A step like this is easy to read as something that changed in the owner’s life. `
      + `测量后，改变的是哪些应用程序在捐赠：日志变宽了，并且 `
      + `前几个月是低估期而不是平静期。`,
      chart: lines([
        {
          label: 'apps already donating before the step',
          color: SERIES(0),
          points: step.split.map(r => ({ x: r.ts, y: r.established })),
        },
        {
          label: 'apps whose record begins at the step',
          color: SERIES(1),
          points: step.split.map(r => ({ x: r.ts, y: r.onset })),
        },
      ], { width: 880, height: 230, xFmt: month }),
      legend: legend([
        { label: 'apps already donating before the step', color: SERIES(0) },
        { label: 'apps whose record begins at the step', color: SERIES(1) },
      ], 'line'),
      table: tableView(['month', "从该步骤启动的应用程序中的", 'from apps that start at the step'],
        step.split.map(r => [r.month, full(r.established), full(r.onset)])),
    }));
  }

  root.appendChild(figure({
    wide: true,
    title: "交互来自哪些应用程序",
    note:
      ` ${compact(d.vendor.third_party)}${compact(t.interactions)}相互作用 `
    + `(${share(d.vendor.third_party, t.interactions)}) 发生在捆绑 ID 不是 Apple 的应用程序中。 `
    + `每个应用程序的第一次和最后一次出现都在表中。`,
    chart: bars(d.apps.map(r => ({
      label: r.bundle,
      value: r.n,
      color: r.apple ? SERIES(1) : SERIES(0),
      meta: ` ${full(r.incoming)}输入 ·${full(r.outgoing)}输出 ·${day(r.first_ts)}至${day(r.last_ts)} `,
    })), { labelW: 210, width: 880 }),
    legend: legend([
      { label: "第三方应用程序", color: SERIES(0) },
      { label: "苹果应用程序", color: SERIES(1) },
    ]),
    table: tableView(["应用程序包", 'interactions', 'incoming', 'outgoing', 'vendor', "第一次见到", "最后出现"],
      d.apps.map(r => [r.bundle, full(r.n), full(r.incoming), full(r.outgoing),
        r.apple ? 'Apple' : "第三方", day(r.first_ts), day(r.last_ts)])),
  }));

  /* ================================================================== */
  root.appendChild(sectionRule("日常节奏"));

  const dows = Array.from({ length: 7 }, (_, i) => dowLabel(i));
  const hours = Array.from({ length: 24 }, (_, i) => hourLabel(i));
  const heatCells = d.rhythm.cells.map(c => ({
    row: dowLabel(c.dow), col: hourLabel(c.hour), value: c.n,
  }));
  root.appendChild(figure({
    wide: true,
    title: "工作日与一天中的小时 — 日志何时繁忙，何时安静",
    note:
      ` ${compact(d.rhythm.total)}消息和呼叫事件，放置在${dows.length}×${hours.length}网格上； `
    + ` ​​${compact(d.rhythm.populated)}和${compact(d.rhythm.possible)}单元被占用。 `
    + `小时是主机的本地时钟（${tz.name}、${tz.offset}），根据时间戳解析，因此夏令时 `
    + `是经过处理而不是涂抹的。非沟通意图被排除在外。`,
    chart: heatmap(heatCells, dows, hours, { width: 880, cellH: 26, labelW: 60, unit: "相互作用" }),
    table: tableView(['weekday', 'hour', 'interactions', 'incoming', 'outgoing'],
      d.rhythm.cells.map(c => [dowLabel(c.dow), clock(c.hour), full(c.n), full(c.incoming), full(c.outgoing)])),
  }));

  root.appendChild(figure({
    wide: true,
    title: "日志安静的时间，根据 iKnow 的启发式",
    note: quiet
      ? `小时数少于${Math.round(caps.quiet_fraction * 100)}均匀传播的百分比形成一个完整的 `
      + `运行${compact(quiet.length)}小时，${clock(quiet.start)}到${clock(quiet.end)}${tz.name}。 `
      + ` ${compact(quiet.interactions)}的${compact(d.rhythm.total)}事件落在里面 `
      + `（${share(quiet.interactions, d.rhythm.total)}）。该窗口源自 iKnow 的分布， `
      + `不是由商店提供。日志没有说明为什么这些时间很安静，但可能会使用这样的运行 `
      + `来推断您何时睡觉。`
      : "在这张快照中，没有连续的安静跑步与一天中的其他时间分开。",
    chart: columns(d.rhythm.hourly.map(r => ({
      label: hourLabel(r.hour),
      value: r.n,
      sub: quiet && quiet.hours.includes(r.hour) ? "静窗内" : "安静的窗外",
    })), { width: 880, height: 200, labelEvery: 2 }),
    table: tableView(['hour (' + tz.name + ')', 'interactions', "静窗内"],
      d.rhythm.hourly.map(r => [clock(r.hour), full(r.n),
        quiet && quiet.hours.includes(r.hour) ? 'yes' : 'no'])),
  }));

  /* ================================================================== */
  root.appendChild(sectionRule("人民"));

  const volNote =
    `身份按显示名称分组，因此出现在多个身份下的一个人会被计算在内 `
    + `once; ${compact(people.all)} groups remain, ${compact(people.named)} of them named. `
    + (people.owner_rows_removed
        ? ` ${compact(people.owner_rows_removed)}行已从排名中删除。 `
        : "该商店中没有交易对手解析为图所有者，因此无需删除任何自行。 ");

  root.appendChild(figure({
    wide: true,
    title: `Ranked correspondents (top ${caps.contacts} of ${compact(people.all)})`,
    note: volNote,
    chart: bars(people.top.map(r => ({
      label: r.label,
      value: r.n,
      meta: ` ${full(r.incoming)}输入 ·${full(r.outgoing)}输出 ·${full(r.apps)}应用程序 · `
          + `${day(r.first_ts)} to ${day(r.last_ts)}`,
    })), { labelW: 210, width: 880 }),
    table: tableView(
      ['counterparty', 'interactions', 'incoming', 'outgoing', 'apps', 'calls', "谈话记录", 'identities', 'first', 'last'],
      people.top.map(r => [r.label, full(r.n), full(r.incoming), full(r.outgoing), full(r.apps),
        full(r.calls), fixed(r.minutes), full(r.identities), day(r.first_ts), day(r.last_ts)])),
  }));

  const chases = people.reciprocity.filter(r => r.out_share > 0.5).length;
  root.appendChild(figure({
    wide: true,
    title: `Who chases whom (top ${caps.reciprocity} of ${compact(people.real)} with real history)`,
    note:
      `所有者发送的每个交换的份额，已排序。一半是平衡点，两种颜色分开 `
    + `列出了它：上面是所有者驱动的关系，下面是不请自来的关系 - `
    + `广播频道和机器人位于底部。 `
    + ` ${compact(chases)}的${compact(people.reciprocity.length)}所示为倾斜出站。 `
    + `仅具有至少${compact(people.real_threshold)}交互作用（中位交易量）的交易对手 `
    + `符合条件，因此单个杂散 ping 不可能看起来像是单方面的关系。`,
    chart: bars(people.reciprocity.map(r => ({
      label: r.label,
      value: Math.round(100 * r.out_share),
      color: r.out_share > 0.5 ? SERIES(0) : SERIES(1),
      meta: `${full(r.outgoing)} sent · ${full(r.incoming)} received of ${full(r.n)}`,
    })), { labelW: 210, width: 880, unit: '%', valueFmt: v => String(v) }),
    legend: legend([
      { label: "所有者发送的多于他们收到的", color: SERIES(0) },
      { label: "对方发送更多", color: SERIES(1) },
    ]),
    table: tableView(['counterparty', 'interactions', 'sent', 'received', "分享 楼主发的"],
      people.reciprocity.map(r => [r.label, full(r.n), full(r.outgoing), full(r.incoming),
        share(r.outgoing, r.n)])),
  }));

  if (quiet && people.offhours.length) {
    root.appendChild(figure({
      wide: true,
      title: `静窗内联系谁 `
           + `（${compact(people.offhours.length)}的${compact(people.real)}具有真实历史`
           + `${people.offhours.length >= caps.offhours ? `, capped at ${caps.offhours}` : ''})`,
      note:
        `之间仅联系过${compact(people.offhours.length)}交易对手 `
      + ` ${clock(quiet.start)}和${clock(quiet.end)}${tz.name}— 这就是上榜的原因 `
      + `有趣。条形是该关系在语料库本身的时间内所占的比例 `
      + `marks as quiet. Off-hours contact is a proxy for intimacy or urgency that no stated relationship `
      + `字段，并且此处可见，没有任何内容。 `
      + `资格与${compact(people.real_threshold)}互动的中位数下限相同。`,
      chart: bars(people.offhours.map(r => ({
        label: r.label,
        value: Math.round(100 * r.quiet_share),
        meta: ` ${full(r.quiet_n)}${full(r.n)}静窗内互动`,
      })), { labelW: 210, width: 880, unit: '%', valueFmt: v => String(v) }),
      table: tableView(['counterparty', 'interactions', "静窗内", 'share'],
        people.offhours.map(r => [r.label, full(r.n), full(r.quiet_n), share(r.quiet_n, r.n)])),
    }));
  }

  root.appendChild(figure({
    wide: true,
    title: `Gone quiet (top ${caps.dormant} of ${compact(people.real)} with real history)`,
    note:
      `自上次记录联系以来的天数，根据语料库中的最后一个时间戳进行测量 `
    + `（${day(t.last_ts)}）而不是今天，所以这些数字不会漂移。 `
    + `日志覆盖的窗口有限：交易对手可能因为关系结束而看起来处于休眠状态，或者只是因为 `
    + `因为他们的历史已经过时了。图表无法区分它们。`,
    chart: bars(people.dormant.map(r => ({
      label: r.label,
      value: r.days_silent,
      meta: ` ${full(r.n)}交互，最后在${day(r.last_ts)}上 `,
    })), { labelW: 210, width: 880, unit: ' d', valueFmt: v => String(v) }),
    table: tableView(['counterparty', "终生交互", "最后联系", "天无声"],
      people.dormant.map(r => [r.label, full(r.n), day(r.last_ts), full(r.days_silent)])),
  }));

  /* ================================================================== */
  root.appendChild(sectionRule('Voice'));

  const ct = d.calls.totals;
  const callGrid = h('div', { class: 'grid' });
  callGrid.appendChild(figure({
    title: "每月通话次数",
    note: ` ${compact(ct.calls)}在窗口中呼叫，${compact(ct.placed)}已放置，${compact(ct.received)}已接收。 `
        + `Direction 这里使用的是测量的含义，而不是枚举。`,
    chart: columns(d.calls.monthly.map(r => ({
      label: shortMonth(r.ts),
      value: r.calls,
      sub: ` ${r.month}·${full(r.placed)}已放置 ·${full(r.received)}已收到`,
    })), { height: 200 }),
    table: tableView(['month', 'calls', 'placed', 'received', 'connected', 'minutes'],
      d.calls.monthly.map(r => [r.month, full(r.calls), full(r.placed), full(r.received),
        full(r.connected), fixed(r.minutes)])),
  }));
  callGrid.appendChild(figure({
    title: 'Talk time per month',
    note: ` ${mins(ct.minutes)}，单次通话最长${fixed(ct.longest)}分钟， `
        + `表示接通呼叫${fixed(ct.avg_connected)}分钟。未连接的尝试的持续时间为零，并且 `
        + `被排除在平均值之外，否则就会崩溃。`,
    chart: columns(d.calls.monthly.map(r => ({
      label: shortMonth(r.ts),
      value: r.minutes,
      sub: ` ${r.month}·${full(r.connected)}已接通通话`,
    })), { height: 200 }),
    table: tableView(['month', 'minutes', "已接通通话", 'calls'],
      d.calls.monthly.map(r => [r.month, fixed(r.minutes), full(r.connected), full(r.calls)])),
  }));
  root.appendChild(callGrid);

  root.appendChild(figure({
    title: 'Connection rate',
    note: `${compact(ct.connected)} of ${compact(ct.calls)} calls carry a non-zero duration `
        + `（${share(ct.connected, ct.calls)}）。其余的从未得到答复 - 并且未接听的电话是 `
        + `still a recorded attempt, with a counterparty, a timestamp and a direction attached.`,
    chart: meter({ value: ct.connected, max: ct.calls, label: "呼叫" }),
    table: tableView(['measure', 'value'], [
      ['calls', full(ct.calls)],
      ['connected', full(ct.connected)],
      ["从未连接过", full(ct.calls - ct.connected)],
      ["总分钟数", fixed(ct.minutes)],
      ["表示已接通呼叫（分钟）", fixed(ct.avg_connected)],
      ["最长通话（分钟）", fixed(ct.longest)],
    ]),
  }));

  const topVoice = d.calls.partners[0];

  root.appendChild(figure({
    wide: true,
    title: `语音联系人，按分钟排序（${compact(d.calls.partners.length)}人）`,
    note:
      `比消息排名短得多的列表：只有${compact(d.calls.partners.length)} `
    + ` ${compact(people.all)}日志中的交易对手曾经有过交谈。 `
    + (topVoice
        ? `顶线保持${share(topVoice.minutes, ct.minutes)}的所有通话时间 `
        + `${compact(topVoice.calls)} calls. `
        : '')
    + ` ${compact(d.calls.multiparty)}呼叫多个参与者并计入每个参与者， `
    + `因此这些行的总和略高于它们后面的${compact(d.calls.attributed)}调用。`,
    chart: bars(d.calls.partners.map(r => ({
      label: r.label,
      value: r.minutes,
      meta: ` ${full(r.calls)}呼叫 ·${full(r.calls_in)}已接听 ·${full(r.calls_out)}已放置`,
    })), { labelW: 210, width: 880, emphasis: 0, unit: " 最小值", valueFmt: v => compact(Math.round(v)) }),
    table: tableView(['counterparty', 'calls', 'received', 'placed', "谈话记录", "所有互动"],
      d.calls.partners.map(r => [r.label, full(r.calls), full(r.calls_in), full(r.calls_out),
        fixed(r.minutes), full(r.n)])),
  }));

  /* ================================================================== */
  root.appendChild(sectionRule("组通道"));

  root.appendChild(figure({
    wide: true,
    title: `Group channels by traffic (top ${caps.groups} of ${compact(d.groups.total)})`,
    note:
      ` ${compact(d.groups.traffic)}交互命名群组通道 `
    + `（日志的${share(d.groups.traffic, t.interactions)}）。`,
    chart: bars(d.groups.top.map(r => ({
      label: r.name,
      value: r.n,
      meta: ` ${full(r.incoming)}输入 ·${full(r.outgoing)}输出 ·${full(r.apps)}应用程序 · `
          + `${day(r.first_ts)} to ${day(r.last_ts)}`,
    })), { labelW: 230, width: 880 }),
    table: tableView(['channel', 'interactions', 'incoming', 'outgoing', 'apps', 'first', 'last'],
      d.groups.top.map(r => [r.name, full(r.n), full(r.incoming), full(r.outgoing), full(r.apps),
        day(r.first_ts), day(r.last_ts)])),
  }));

  /* ---------- the callout ---------- */

  root.appendChild(callout({
    title: "缺乏内容并不是听起来的保护",
    body:
      `将此日志过滤到一个应用程序和一个交易对手是一个两列查询 `
    + ` ${compact(t.interactions)}行，它返回一个指定的人和所有者对应的事实 `
    + `私下地、反复地、在特定的私人信使上，有日期和节奏。对于任何人 `
    + `的存在 `
    + `对应关系是秘密，这份文件一字不漏地完整披露了它。`,
  }));

  /* ---------- what the page cannot show ---------- */

  root.appendChild(figure({
    title: "本页故意不声明的内容",
    note: "公布研究结果之外的限制才是使研究结果可信的原因。",
    chart: h('div', {}, [
      para('card-note',
        (devices === null || devices === undefined
          ? `这个 macOS 的商店副本没有 RemoteDeviceId 列，因此无法说出捐赠的是哪个设备 `
          + `其${compact(t.interactions)}中的任何行`
          : devices === 0
          ? `${compact(t.interactions)}行均未命名远程设备`
          : t.device_rows === t.interactions
          ? `Every one of the ${compact(t.interactions)} rows was donated by ${otherDevices(devices)}`
          : `${compact(t.device_rows)} of the ${compact(t.interactions)} rows name one of `
          + `${otherDevices(devices)}, and the rest name none`)
      + (streamsKnown ? ` 跨${compact(d.donation.streams)}流` : '')
      + `, and only ${compact(t.apps)} app bundles ever appear. Anything the `
      + `所有者在另一台设备上或在从不捐赠的应用程序中所做的事情根本不存在：这是全部 `
      + `what the file saw, not the whole of their communication.`),
      para('card-note',
        `${compact(people.all - people.named)} of ${compact(people.all)} counterparty groups carry no display name `
      + `并在此处显示为不透明身份；它们仍然可以根据数量和时间进行完全排名。`),
      para('card-note',
        `窗口是滚动的，而不是历史的：${day(t.first_ts)}到${day(t.last_ts)}。结束的关系 `
      + `在开业之前没有留下任何痕迹，所以这家店里的沉默并不代表生活中的沉默。`),
      para('card-note',
        `时间在主机所在区域（${tz.name}、${tz.offset}）中解析。在另一个区域的机器上读取， `
      + `此页面上的每个时钟语句都会随之移动 - 底层时间戳则不会。`),
    ]),
  }));
}
