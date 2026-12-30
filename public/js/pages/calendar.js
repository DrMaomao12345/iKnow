/* calendar.js — the forward-looking layer.
 *
 * Every other page in this app describes something that already happened. This
 * one describes appointments the owner had not kept yet when the copy was made:
 * a date, an hour, a room, a list of people, a dial-in bridge. That is what
 * makes the calendar layer different in kind from the rest of the graph, and it
 * is what the page leads with.
 *
 * Four things this page is careful about, because the store punishes each one:
 *
 *   1. the layer is TWO populations fed by two ingests that share no event at
 *      all — one carries the people, the other carries the prose. Every panel
 *      says which side it is standing on, and the emptiness of the overlap is
 *      measured rather than asserted;
 *   2. "descriptions are N% of all text" is not a fact until the denominator is
 *      named, so three denominators are drawn and the share is given under each;
 *   3. the `tel:` values here are conference bridges, not anybody's phone, and
 *      the page proves it against every phone handle in the bundle rather than
 *      simply saying so;
 *   4. no description text is rendered anywhere. This prose was mostly typed by
 *      other people about meetings their attendees never agreed to have stored
 *      here; the page measures it and leaves it closed.
 *
 * Nothing on this page is written in this file. Dates, names, titles, domains,
 * venues, counts and shares all arrive from /api/calendar at render time.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, columns, lines, stackedBar, hero, legend,
         tableView, compact, full, SERIES } from '../viz.js';

export const meta = {
  id: 'calendar',
  nav: "日历",
  group: "系统记录",
  kicker: "前瞻层",
  title: "您的图表保存您的会议，包括即将举行的会议：时间、地点以及受邀人员",
  blurb: "对于每次会议，它都会保存时间、地点、受邀人员和拨入号码。许多会议都有其他人参与，他们可能不知道这些内容已被保存。",
};

/* ---------- presentation helpers (no values, only shapes) ---------- */

const callout = (title, body, tone) =>
  h('div', { class: 'callout' + (tone ? ' callout-' + tone : '') }, [
    h('div', { class: 'callout-icon', text: '!' }),
    h('div', {}, [h('h4', { text: title }), h('p', { text: body })]),
  ]);

const grid = kids => h('div', { class: 'grid' }, kids.filter(Boolean));
const tight = kids => h('div', { class: 'grid-tight' }, kids.filter(Boolean));

/** 'YYYY-MM-DD' -> '11 Sep', formatted by the browser, never by a table here. */
const dayLabel = iso => {
  const d = new Date(iso + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) ? iso
    : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
};

const trim = v => v.toFixed(1).replace(/\.0$/, '');

/** Minutes -> a duration a human reads without doing arithmetic. */
const dur = m => {
  if (m === null || m === undefined) return '—';
  if (m < 60) return `${m} min`;
  const hrs = m / 60;
  if (hrs < 24) return `${trim(hrs)} h`;
  const days = hrs / 24;
  return `${trim(days)} d`;
};

const clip = (s, n) => {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

const share = (part, whole) => (whole ? (part / whole) * 100 : 0);
const share1 = (part, whole) => share(part, whole).toFixed(1) + '%';

/** Top-N with an explicit "other" row. One measure, one colour; the tail greys. */
function topWithOther(rows, n, valueOf, labelOf) {
  const head = rows.slice(0, n).map((r, i) => ({ label: labelOf(r, i), value: valueOf(r) }));
  const rest = rows.slice(n);
  if (rest.length) {
    head.push({
      label: `other (${rest.length})`,
      value: rest.reduce((s, r) => s + valueOf(r), 0),
      color: 'var(--text-muted)',
    });
  }
  return head;
}

/* ---------- the page ---------- */

export async function render(root) {
  const d = await api('calendar');

  // Rule five: an absent or empty store is a finding, not a stack trace.
  if (!d.capture || !d.events || !d.events.date_facets) {
    root.appendChild(h('div', { class: 'empty',
      text: "该设备的图表不包含日历层：没有事件带有开始时间，因此有 "
          + 'is nothing forward-looking here to measure.' }));
    return;
  }

  const pops = d.populations || [];
  const popColour = new Map(pops.map((p, i) => [p.label, SERIES(i)]));
  // A DOM node has one parent: every card that needs this legend gets its own.
  const popLegend = () => legend(pops.map(p => ({ label: p.label, color: popColour.get(p.label) })));

  const text = d.text;
  const desc = text.description || {};
  const den = new Map((text.denominators || []).map(x => [x.key, x.chars]));
  const denAll = den.get('all') || 0;
  const denRefs = den.get('minus_refs') || 0;
  const denLit = den.get('literals') || 0;

  const auth = d.authorship.split;
  const att = d.attendance;
  const src = d.source_store || {};
  const cap = d.cap;

  /* ---------- 1. the lead: what had not happened yet ---------- */

  root.appendChild(hero({
    value: d.forward.event_dates,
    label: "约会在拍摄时尚未发生",
    detail: ` ${d.forward.events}${d.forward.days}天内的不同事件，耗尽 `
          + `${d.forward.last}, naming ${d.forward.people} people besides the owner. The line is the `
          + `存储自己的最后写入，${d.capture.iso}UTC；最近的事件日期位于 `
          + ` ${d.forward.nearest_margin_hours}h，因此时区协调不会在其中移动任何内容。`,
  }));

  root.appendChild(tight([
    statTile({
      label: "会散文人物",
      value: desc.chars,
      sub: `${desc.rows_} descriptions · ${share1(desc.chars, denLit)} of the graph's readable text, `
         + `${share1(desc.chars, denAll)} of every object it stores`,
    }),
    statTile({
      label: "活动携带参加方式",
      value: d.links.events,
      sub: ` ${d.links.rows}总共链接 ·${d.links.dial_in_distinct}不同的拨入桥 `
         + `across ${d.links.prefixes.length} country codes`,
    }),
    statTile({
      label: "人的名字",
      value: att.people.length,
      sub: ` ${att.statements}关于${att.events_with_attendees}事件的邀请声明， `
         + `owner excluded from the count; ${att.organisers.length} people ever organise one`,
    }),
    statTile({
      label: "活动",
      value: d.travel.reservation_events,
      sub: ` ${d.travel.types.length}种，其中${d.travel.legs.length}飞行腿带载体， `
         + `号码和两个机场`,
      tone: 'warning',
    }),
  ]));

  /* ---------- 2. the forward timetable ---------- */

  const fwd = d.forward.rows;
  root.appendChild(figure({
    wide: true,
    title: "一切仍在前方，一小时又一小时",
    note: `每个计划的事件一行，因此每周会议每周出现一次。 `
        + `Bar length is the number of people on the invitation; `
        + `${fwd.filter(r => !r.attendees).length} of the ${fwd.length} carry no attendee list at all and `
        + `画的没什么。${d.forward.with_links}带有加入链接或拨入。时间均为当地时间 `
        + `挂钟店内记录；该层中的每个日期方面都具有相同的时区 `
        + `(${(d.events.timezones[0] || {}).tz || "无记录"}). `
        + `将鼠标悬停在标题栏上，或打开表格以查看与会者列表。`,
    chart: bars(fwd.map(r => ({
      label: `${r.weekday} ${dayLabel(r.date)} · ${r.time || "全天"}`,
      value: r.attendees,
      meta: clip(r.title, 60),
    })), { width: 1100, labelW: 190, rowH: 26, unit: " 人" }),
    table: tableView(
      ['date', 'day', 'time', 'runs for', 'attendees', 'expected in the room', "加盟链接", 'title', 'from'],
      fwd.map(r => [r.date, r.weekday, r.time || "全天", dur(r.minutes), r.attendees,
                    r.who.join(', ') || '—', r.conference_links, r.title, r.population])),
  }));

  /* ---------- 3. the clock ---------- */

  const hours = d.clock.hours;
  const peakHour = hours.reduce((a, b) => (b.event_dates > a.event_dates ? b : a), hours[0]);
  const wds = d.clock.weekdays;
  const peakDay = wds.reduce((a, b) => (b.event_dates > a.event_dates ? b : a), wds[0]);
  const durRows = d.clock.durations;

  root.appendChild(grid([
    figure({
      title: "值得信赖的时间",
      note: `层中所有${d.events.date_facets - d.events.all_day}定时出现，超过 `
          + ` ${d.events.span.first}至${d.events.span.last}。${d.events.all_day}全天条目是 `
          + `被排除而不是在午夜时提交。最忙的时间是 `
          + `${String(peakHour.hour).padStart(2, '0')}:00 with ${peakHour.event_dates}.`,
      chart: columns(hours.map(r => ({
        label: String(r.hour).padStart(2, '0'), value: r.event_dates, sub: 'occurrences',
      })), { labelEvery: 3 }),
      table: tableView(['hour', 'occurrences'],
        hours.map(r => [String(r.hour).padStart(2, '0') + ':00', r.event_dates])),
    }),
    figure({
      title: "那些日子",
      note: `${peakDay.label} carries ${peakDay.event_dates} of ${d.events.date_facets} occurrences. `
          + `周末举行 `
          + `${wds.filter(r => r.index >= 5).reduce((s, r) => s + r.event_dates, 0)}.`,
      chart: columns(wds.map(r => ({ label: r.label, value: r.event_dates, sub: 'occurrences' }))),
      table: tableView(['weekday', 'occurrences'], wds.map(r => [r.label, r.event_dates])),
    }),
    figure({
      title: "他们抱你多久",
      note: `中值${dur(d.clock.duration_median)}，最短${dur(d.clock.duration_min)}， `
          + `最长${dur(d.clock.duration_max)}。顶部${Math.min(8, durRows.length)}长度 `
          + ` ${durRows.length}不同；其余的折叠成一排。`,
      chart: bars(topWithOther(durRows, 8, r => r.event_dates, r => dur(r.minutes)),
        { labelW: 90, rowH: 26 }),
      table: tableView(['length', 'occurrences'], durRows.map(r => [dur(r.minutes), r.event_dates])),
    }),
  ]));

  /* ---------- 4. two calendars in one layer ---------- */

  const overlap = d.population_overlap.reduce((s, o) => s + o.shared_events, 0);
  const splitRow = (label, valueOf, fmt) => {
    const row = h('div', { class: 'chart-row' });
    row.appendChild(h('div', { class: 'card-note chart-label', text: label }));
    row.appendChild(stackedBar(pops.map(p => ({
      label: `${p.label} — ${fmt(valueOf(p))}`, value: valueOf(p), color: popColour.get(p.label),
    }))));
    return row;
  };

  // Only say the two ingests split attendees from text when the counts show it.
  const withAtt = pops.filter(p => p.attendance_statements > 0);
  const withText = pops.filter(p => p.description_chars > 0);
  const splitByKind = pops.length === 2 && overlap === 0 && withAtt.length === 1 && withText.length === 1
    && withAtt[0] !== withText[0];
  root.appendChild(figure({
    wide: true,
    title: pops.length > 1
      ? `这不是一个日历：${pops.length}将写入写入其中`
      : "一次摄取写入这一层",
    note: (pops.length > 1
        ? ` ${pops.length}将写入摄取到该层中，并且它们共享${overlap}事件${overlap === 1 ? '' : 's'}， `
          + `通过交叉主题集来测量。`
        : `一次摄取写入这一层。`)
      + (splitByKind
        ? ` One承载每位与会者和组织者，无描述文字；另一个承载着所有 `
          + `描述文本且没有与会者。所以这家店里的会议没有两者兼而有之。`
        : ''),
    legend: popLegend(),
    chart: h('div', {}, [
      splitRow('events', p => p.events, compact),
      splitRow("邀请函", p => p.attendance_statements, compact),
      splitRow("描述特点", p => p.description_chars, compact),
      splitRow("活动带有加入链接", p => p.with_conference, compact),
    ]),
    table: tableView(
      ['population', 'events', 'triples', "与与会者", "带发送器", "附说明",
       "描述字符", "带有连接链接"],
      pops.map(p => [p.label, p.events, p.triples, p.with_attendees, p.with_sender,
                     p.with_description, p.description_chars, p.with_conference])),
  }));

  /* ---------- 5. the text, and its denominator ---------- */

  const topText = text.per_predicate;
  const descIdx = topText.findIndex(r => r.chars === desc.chars && r.rows_ === desc.rows_);

  root.appendChild(figure({
    wide: true,
    title: "哪些字段包含最多文本",
    note: `两个图形层中每个字段的字符数，顶部${topText.length} `
        + `${text.predicate_count}. Descriptions hold free text. Most of the characters under the identifier `
        + `和相同字段是标记和 ID，而不是单词。该页面从不显示描述文字， `
        + `只有它的尺寸。`,
    chart: bars(topText.map(r => ({
      label: clip(r.label, 22), value: r.chars, meta: `${r.rows_} rows · longest ${r.longest} chars`,
    })), { emphasis: descIdx, labelW: 160, width: 900 }),
    table: tableView(['predicate', 'label', 'rows', 'characters', 'longest'],
      topText.map(r => [r.predicate, r.label, full(r.rows_), full(r.chars), full(r.longest)])),
  }));

  const denRows = [
    { label: 'of every object stored', chars: denAll },
    { label: "除了参考文献和日期之外的所有内容", chars: denRefs },
    { label: "仅可读文本", chars: denLit },
  ];

  root.appendChild(figure({
    title: "份额完全取决于分母",
    note: `相同的${full(desc.chars)}角色，分为三种方式：针对两者中的每个对象 `
        + `层（${full(denAll)}），减去实体引用和序列化日期 `
        + `(${full(denRefs)})，并且仅针对可读文本 - 参考文献、本体代码、不透明 `
        + `代币和日期全部删除 (${full(denLit)})。份额随分母移动，因此 `
        + `figure for it means nothing without one; the most cautious reading is the smallest bar.`,
    chart: bars(denRows.map(r => ({
      label: r.label, value: Number(share(desc.chars, r.chars).toFixed(1)),
      meta: `${full(desc.chars)} of ${full(r.chars)} characters`,
    })), { labelW: 240, unit: '%', valueFmt: v => v.toFixed(1) }),
    table: tableView(['denominator', 'characters', "说明分享"],
      denRows.map(r => [r.label, full(r.chars), share1(desc.chars, r.chars)])),
  }));

  const buckets = text.buckets;
  root.appendChild(figure({
    title: "会议描述运行多长时间",
    note: ` ${desc.rows_}${buckets.length}桶中的描述 `
        + ` ${buckets[0] ? buckets[0].step : 0}字符。中位数${full(text.median)}, 平均值 `
        + `${full(Math.round(desc.mean))}, shortest ${full(desc.shortest)}, longest `
        + ` ${full(desc.longest)}— 足够长，可以作为议程、拨入块和一组笔记。`,
    chart: columns(buckets.map(b => ({
      label: compact(b.floor), value: b.events, sub: `${b.floor}–${b.floor + b.step - 1} chars`,
    }))),
    table: tableView(['length (characters)', 'descriptions'],
      buckets.map(b => [`${full(b.floor)}–${full(b.floor + b.step - 1)}`, b.events])),
  }));

  const authSegs = [
    { key: 'other', label: "店主送的", color: SERIES(0) },
    { key: 'owner', label: 'sent by the owner', color: SERIES(1) },
    { key: 'unattributed', label: "未记录发件人", color: 'var(--text-muted)' },
  ].filter(s => auth[s.key].events > 0);

  root.appendChild(figure({
    wide: true,
    title: "邀请函是谁发出的",
    note: `iKnow can see who sent each invitation, not who wrote its text. `
        + `${auth.other.events} of the ${desc.rows_} events with a description were sent by someone other `
        + `比你（${d.authorship.distinct_senders}不同的发送者），用${full(auth.other.chars)}  `
        + `字符；您发送了${auth.owner.events}和${full(auth.owner.chars)}。所以 `
        + ` ${share1(auth.other.chars, desc.chars)}的描述文字来自于其他人的邀请。`,
    legend: legend(authSegs.map(s => ({ label: s.label, color: s.color }))),
    chart: stackedBar(authSegs.map(s => ({
      label: `${s.label} — ${compact(auth[s.key].chars)} chars`,
      value: auth[s.key].chars, color: s.color,
    }))),
    table: tableView(['author', 'events', 'characters', "字符共享"],
      authSegs.map(s => [s.label, auth[s.key].events, full(auth[s.key].chars),
                         share1(auth[s.key].chars, desc.chars)])),
  }));

  /* ---------- 6. monthly load ---------- */

  const months = d.months;
  const mLabels = months.map(m => m.month);
  const series = pops.map(p => ({
    label: p.label,
    color: popColour.get(p.label),
    points: months.map((m, i) => ({ x: i, y: m.by_population[p.label] || 0 })),
  }));

  root.appendChild(figure({
    wide: true,
    title: "逐月，哪个摄入是清醒的",
    note: ` ${months.length}月份的真实会议日期，${mLabels[0]}到${mLabels[mLabels.length - 1]}， `
        + `取自开始时间对象，而不是写入三元组时。两人 `
        + `可以相距很远，在写时间戳上分桶会绘制一个不存在的日历。`,
    legend: popLegend(),
    chart: lines(series, { width: 900, height: 220, xFmt: x => mLabels[Math.round(x)] || '' }),
    table: tableView(['month', 'occurrences', ...pops.map(p => p.label)],
      months.map(m => [m.month, m.event_dates, ...pops.map(p => m.by_population[p.label] || 0)])),
  }));

  /* ---------- 7. who is in the room ---------- */

  root.appendChild(figure({
    title: "会议规模",
    note: `Only ${att.events_with_attendees} of the layer's ${att.events_total} events carry an attendee `
        + `列表全部；其余${att.solo_events}记录无参与者。最大记录 `
        + `邀请函：${att.sizes.length ? att.sizes[att.sizes.length - 1].attendees : 0}人。`,
    chart: columns(att.sizes.map(s => ({
      label: String(s.attendees), value: s.events, sub: 'events',
    }))),
    table: tableView(["人的邀请函", 'events'],
      att.sizes.map(s => [s.attendees, s.events])),
  }));

  const leaders = att.people.slice(0, cap);
  root.appendChild(figure({
    title: "分享你一周的人",
    note: `按受邀赛事排名。您现在的位置是${att.owner ? att.owner.attended : 0} `
        + `${att.events_with_attendees}, so you are left out of the ranking. Showing the top ${leaders.length} of `
        + `${att.people.length}; the table lists them all. People without a name in the graph appear as `
        + `邀请函上的地址。`,
    chart: bars(leaders.map(r => ({
      label: clip(r.label, 26), value: r.attended,
      meta: ` ${r.organised}组织 ·${r.co_attendees}共同受邀者`,
    })), { labelW: 190, rowH: 26 }),
    table: tableView(['person', "活动受邀参加", 'organised', "邀请函已发送", "不同的共同受邀者"],
      att.people.map(r => [r.label, r.attended, r.organised, r.sent, r.co_attendees])),
  }));

  root.appendChild(figure({
    title: "和设定时间的人",
    note: ` ${att.organisers.length}人组织了${att.organiser_events}事件，记录了 `
        + `organiser.`,
    chart: bars(att.organisers.map(r => ({
      label: clip(r.label, 26) + (r.is_owner ? ' (owner)' : ''), value: r.events,
    })), { labelW: 190, rowH: 26 }),
    table: tableView(['organiser', 'events', "是所有者"],
      att.organisers.map(r => [r.label, r.events, r.is_owner ? 'yes' : '—'])),
  }));

  const doms = d.domains;
  const domTop = topWithOther(doms, 8, r => r.events, r => clip(r.domain, 26));
  root.appendChild(figure({
    title: "隶属关系，未透露任何人姓名",
    note: `这些邀请中每个人的邮件域，按事件排名，所有者除外。 `
        + ` ​​${doms.length}不同的域；顶部 `
        + ` ${Math.min(8, doms.length)}被拉出来，其余的折成一根。公司域名可以 `
        + `指定雇主，但不指定人员姓名。${doms.filter(r => r.never_in_the_room).length}这些 `
        + `域名绝不会以受邀者或组织者的身份出现；这些可能是向您发送邮件的系统而不是人。`,
    chart: bars(domTop, { labelW: 200, rowH: 26 }),
    table: tableView(['domain', 'people', 'events', "作为与会者", "作为组织者", "作为发送者", "曾经在房间里"],
      doms.map(r => [r.domain, r.people, r.events, r.attendees, r.organisers, r.senders,
                     r.never_in_the_room ? '—' : 'yes'])),
  }));

  /* ---------- 8. where ---------- */

  const ven = d.venues;
  const venKinds = [
    { key: 'place', label: "命名一个地方" },
    { key: 'url', label: "是裸连接链接" },
    { key: 'url_inside', label: "里面埋了一个链接" },
  ].filter(k => ven.kinds[k.key] > 0);
  const physical = ven.ranked.filter(r => r.kind === 'place').slice(0, cap);

  root.appendChild(figure({
    wide: true,
    title: ven.kinds.url + ven.kinds.url_inside > ven.kinds.place
      ? "这里的大多数位置都是链接，而不是地点"
      : "位置字段包含什么内容",
    note: ` ${ven.distinct_labels}${ven.events}事件中的不同位置。 `
        + ` ${ven.kinds.url + ven.kinds.url_inside}包含一个链接。${ven.kinds.place}没有链接，iKnow `
        + `将这些视为地点；下图对它们进行了排名。该图还包含${ven.places.length}  `
        + `place entities for these events, and ${ven.named_place_entities} of the ${ven.place_entities} `
        + `在全图中的位置都有一个名字。`,
    legend: legend(venKinds.map((k, i) => ({ label: k.label, color: SERIES(i) }))),
    chart: h('div', {}, [
      stackedBar(venKinds.map((k, i) => ({
        label: `${k.label} — ${ven.kinds[k.key]}`, value: ven.kinds[k.key], color: SERIES(i),
      }))),
      h('p', { class: 'card-note',
               text: `${ven.kinds.place}命名地点的标签，按事件排名 `
                   + `(showing ${physical.length}):` }),
      bars(physical.map(r => ({ label: clip(r.label, 34), value: r.events })),
        { labelW: 230, rowH: 26 }),
    ]),
    table: tableView(["位置标签", 'events', 'kind', 'characters'],
      ven.ranked.map(r => [r.kind === 'place' ? r.label : clip(r.label, 48), r.events,
                           (venKinds.find(k => k.key === r.kind) || {}).label || r.kind, r.chars])),
  }));

  /* ---------- 9. join links and dial-ins ---------- */

  const lk = d.links;
  const cross = lk.cross_check;
  const pools = cross.reduce((s, p) => s + p.size, 0);
  const hits = cross.reduce((s, p) => s + p.matches, 0);

  root.appendChild(figure({
    wide: true,
    title: hits === 0 && lk.dial_in_distinct > 0
      ? "进入会议的方式 — 其中一个看起来像电话号码，但实际上不是"
      : "进入会议的方式",
    note: ` ${lk.rows}通过${lk.events}事件加入链接。拨入号码由 `
        + `虚拟会议场（${lk.carriers.map(c => c.predicate).join(', ')}）。检查而不是声称： `
        + ` ${lk.dial_in_distinct}不同的拨入号码逐位比较 `
        + ` ${full(pools)}从消息存储中提取的电话句柄，图表自己的联系人句柄 `
        + `和捆绑包中的每个地址簿，并匹配${hits}。 `
        + (hits === 0 ? `没有一个与这里的人的号码匹配。` : `那些${hits}匹配一个人的号码。`),
    legend: legend(lk.schemes.map((s, i) => ({ label: s.scheme, color: SERIES(i) }))),
    chart: h('div', {}, [
      stackedBar(lk.schemes.map((s, i) => ({
        label: ` ${s.scheme}—${s.rows}链接，${s.distinct}不同`,
        value: s.rows, color: SERIES(i),
      }))),
      h('p', { class: 'card-note',
               text: `按国家/地区代码拨入桥 — 会议供应商以及大致位置 `
                   + `会议主办：` }),
      bars(lk.prefixes.map(p => ({ label: p.prefix, value: p.numbers })),
        { labelW: 80, rowH: 26, unit: " 号码" }),
    ]),
    table: tableView(["对照", "泳池手柄", "拨入号码匹配"],
      cross.map(p => [p.pool.replace(/_/g, ' '), full(p.size), p.matches])),
  }));

  /* ---------- 10. travel ---------- */

  const tv = d.travel;
  root.appendChild(figure({
    wide: true,
    title: "具有预订类型的活动",
    note: ` ${tv.reservation_events}事件具有跨${tv.types.length}类型的预订类型。 `
        + `该图表不记录哪个应用程序或服务找到了它们。 `
        + `它们的描述较短：${full(tv.reservation_median_chars)}字符的中位数， `
        + `对阵${full(tv.meeting_median_chars)}进行会议。  该层的${tv.legs.length} `
        + ` ${d.events.entities}实体的类型为 `
        + `${(d.events.classes.find(c => c.class_code !== d.events.event_class) || {}).label || 'travel'} `
        + `而不是作为事件；该表列出了它们的承运商、航班号以及图表中包含它们的机场。`,
    chart: bars(tv.types.map(r => ({ label: r.type, value: r.events })),
      { labelW: 180, rowH: 26, unit: " 事件" }),
    table: tableView(['flight', 'carrier', 'number', 'from', 'to', 'departs', "描述字符"],
      tv.legs.map(r => [r.title, r.carrier, r.number,
                        `${r.from || '—'}${r.from_code ? ' (' + r.from_code + ')' : ''}`,
                        `${r.to || '—'}${r.to_code ? ' (' + r.to_code + ')' : ''}`,
                        r.when, r.description_chars])),
  }));

  /* ---------- 11. the store underneath ---------- */

  if (src.present) {
    const ek = src.ek_join || {};
    const graphEvents = d.events.entities;
    const graphChars = desc.chars;

    root.appendChild(figure({
      wide: true,
      title: "此 Mac 上的日历数据库，位于图表旁边",
      note: `此计算机上的日历数据库保存正在运行的${full(src.events)}事件定义 `
          + ` ${src.first_event}至${src.last_event}，其中${full(src.description_chars)}字符为 `
          + `description over ${full(src.with_description)} of them, ${full(src.participants)} participant `
          + `rows and ${full(src.identities)} identities across ${src.domains} mail domains. The graph's `
          + `EventKit references match it ${ek.resolved} of ${ek.tokens} times, with `
          + ` ${ek.ambiguous}含糊不清。 iKnow 在该数据库中找不到图表的其他总体。 `
          + `源存储保存的捕获线的前向 `
          + ` ${full(src.forward_occurrences)}的出现次数扩大到${src.last_occurrence}， `
          + `与图中已知的${d.forward.event_dates}的对比。这里没有任何东西是子集 `
          + `声称：两者分开绘制是因为它们是两个不同的语料库，并且有重叠 `
          + `对一个群体。`,
      chart: h('div', {}, [
        h('p', { class: 'card-note chart-label', text: 'calendar events' }),
        bars([
          { label: "日历数据库中的", value: graphEvents },
          { label: 'in the calendar database', value: src.events },
        ], { labelW: 200, rowH: 26, unit: " 事件" }),
        h('p', { class: 'card-note chart-label', text: "描述特点" }),
        bars([
          { label: "日历数据库中的", value: graphChars },
          { label: 'in the calendar database', value: src.description_chars },
        ], { labelW: 200, rowH: 26 }),
      ]),
      table: tableView(['measure', "图形日历层", "日历数据库"], [
        ['events', full(graphEvents), full(src.events)],
        ["描述特点", full(graphChars), full(src.description_chars)],
        ['events with a description', full(desc.rows_), full(src.with_description)],
        ["活动", full(d.links.events), full(src.with_conference)],
        ["捕获线前方", full(d.forward.event_dates),
         ` ${full(src.forward_events)}定义 ·${full(src.forward_occurrences)}出现`],
        ["第一/最后", `${d.events.span.first} … ${d.events.span.last}`,
         `${src.first_event} … ${src.last_event}`],
      ]),
    }));
  } else {
    root.appendChild(figure({
      title: "图表背后的日历数据库",
      chart: h('div', { class: 'empty',
        text: "该捆绑包中不存在源日历存储，因此上面的图形层无法 "
            + "是根据它所建立的日历来测量的。" }),
    }));
  }

  root.appendChild(callout(
    "本页故意不显示的内容",
    `此页面显示计数、长度和份额，而不是文本本身。 `
    + ` ${auth.other.events}这些${desc.rows_}描述来自除您之外的其他人，并且 `
    + `中提到的人可能不知道他们的议程、拨入或笔记保存在这台 Mac 上。`,
    'warning',
  ));
}
