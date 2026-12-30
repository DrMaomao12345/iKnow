/* retractions.js — the expired tables, read honestly.
 *
 * The expired tables are easy to read as "the facts you deleted".
 * /api/retractions measures what they hold instead: each expired row is
 * classified against the live layer, and the archive is a short window that a
 * prune truncates.
 *
 * It opens on the archive drawn as a graph (withdrawngraph.js): the withdrawn
 * links, heavy, over the live graph, faint.
 *
 * Every number, name, date and namespace below arrives from the endpoints at
 * request time. Nothing on this page is written into the source.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, lines, heatmap, stackedBar, hero,
         legend, tableView, compact, full, pct, SERIES } from '../viz.js';
import { withdrawnGraph } from '../withdrawngraph.js';

export const meta = {
  id: 'retractions',
  nav: "撤回档案",
  group: "系统记录",
  kicker: "保留回缩",
  title: "当图撤回事实时，该行不会被删除 - 它会移动到没有主键的表，直到修剪将其删除",
  blurb: 'When the graph stops asserting a fact, it moves the row to an expired table, with the confidence and ' +
         "来源。行会留在那里，直到修剪将它们移除。此页面根据实时图表对它们进行排序 " +
         "仍然成立。",
};

/* ---------- local helpers ---------- */

const note = text => h('p', { class: 'card-note', text });

const callout = (title, body, tone) =>
  h('div', { class: 'callout' + (tone ? ' callout-' + tone : '') }, [
    h('div', { class: 'callout-icon', text: '!' }),
    h('div', {}, [h('h4', { text: title }), h('p', { text: body })]),
  ]);

/** A plain card that shows a table without the chart/table toggle. */
const tableCard = (title, noteText, table, wide) => {
  const card = h('section', { class: 'card' + (wide ? ' card-wide' : '') });
  card.appendChild(h('header', { class: 'card-head' }, [h('h3', { text: title })]));
  if (noteText) card.appendChild(note(noteText));
  card.appendChild(table);
  return card;
};

const s = n => (n === 1 ? '' : 's');
const rowWord = n => (n === 1 ? 'row' : 'rows');
const ent = n => (n === 1 ? 'entity' : 'entities');

/** Bar labels are SVG text anchored at a fixed gutter: long ones would run off
 *  the left edge. Truncate for the mark only — the table carries the full value. */
const clip = (text, n = 34) => {
  const t = String(text == null ? '' : text);
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};

/** Second-resolution UTC stamp. The retraction column is a write time. */
const stamp = ts => (ts ? new Date(ts * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : '—');
const dayOf = ts => (ts ? new Date(ts * 1000).toISOString().slice(0, 10) : '—');

/** Fixed slot order for the four fates: churn first, real loss last. */
const FATE_COLOUR = {
  reasserted: 'var(--text-muted)',   // not a retraction at all: greyed, deliberately
  superseded: SERIES(1),
  withdrawn: SERIES(2),
  vanished: SERIES(0),               // the one that matters gets slot 1
};

/** The graph card, or one line saying why it cannot be drawn. */
function graphSection(wdGot, socialGot) {
  if (wdGot.status !== 'fulfilled' || wdGot.value.available === false) {
    const why = wdGot.status === 'fulfilled' ? "图形存储不存在"
      : String((wdGot.reason && wdGot.reason.message) || wdGot.reason);
    return tableCard("撤回的链接，绘制", null,
      h('div', { class: 'empty', text: `They could not be read on this device — ${why}.` }), true);
  }
  const social = socialGot.status === 'fulfilled' && socialGot.value.available !== false
    ? socialGot.value : null;
  const socialWhy = socialGot.status === 'fulfilled'
    ? (social ? null : "图形存储不存在")
    : String((socialGot.reason && socialGot.reason.message) || socialGot.reason);
  graph = withdrawnGraph(wdGot.value, social, socialWhy);
  return graph.card;
}

/* ---------- the page ---------- */

let graph = null;          // the graph card, destroyed on navigation
let gen = 0;               // render generation; a newer render or unmount() wins

export function unmount() {
  gen++;
  if (graph) {
    graph.destroy();
    graph = null;
  }
}

export async function render(root) {
  const mine = ++gen;
  const [got, wdGot, socialGot] = await Promise.allSettled(
    [api('retractions'), api('retractions/graph'), api('social')]);
  if (mine !== gen) return;                      // the reader has already moved on
  if (got.status !== 'fulfilled') throw got.reason;
  const d = got.value;
  const { window: win, layers, fate, predicates, entities, entity_fate,
          calendar, dated_entities, carried, sameas, core } = d;

  /* ---- 0. the archive, drawn over the live graph ---- */

  root.appendChild(h('div', { class: 'grid' }, [graphSection(wdGot, socialGot)]));

  const layerOf = k => (layers.find(l => l.layer === k) || {}).label || k;
  /** Three predicates appear in both layers; a chart axis must not repeat a label. */
  const predName = p => (predicates.filter(q => q.label === p.label).length > 1
    ? `${p.label} (${layerOf(p.layer)})` : p.label);

  /* ---- 1. the honest headline ---- */

  root.appendChild(hero({
    value: core.row_count,
    label: `of the ${full(win.rows)} retained retraction ${rowWord(win.rows)} describe something that is gone from the live graph`,
    detail: `另一个${full(fate.churn)}与实时行共享一个主题和一个字段； ` +
            ` ${full(fate.totals.reasserted)}中的那些也具有相同的值。这些看起来像是重写而不是 ` +
            `拆除。实时图表中消失的内容位于${full(core.entities)}${ent(core.entities)}上， ` +
            `${core.classes.map(c => `${full(c.entities)} typed ${c.label}`).join(', ')}.`,
  }));

  const tiles = h('div', { class: 'grid' });
  for (const c of fate.classes) {
    const n = fate.totals[c.key] || 0;
    tiles.appendChild(statTile({
      label: c.label,
      value: n,
      sub: n === 0 ? `不是一排 —${c.note} ` : ` ${pct(n, win.rows)}存档·${c.note} `,
    }));
  }
  root.appendChild(tiles);

  root.appendChild(callout(
    "如何对每个过期行进行排序",
    `过期的行不一定是任何人删除的事实。每一项都根据实时图表进行检查： ` +
    ` ${full(fate.totals.reasserted)}有一个活动行具有相同的主题、字段和值； ` +
    ` ${full(fate.totals.superseded)}属于仍然有该字段的实体，具有不同的值； ` +
    ` ${full(fate.totals.withdrawn)}属于仍然存在但不再拥有该字段的实体；和 ` +
    ` ${full(fate.totals.vanished)}属于实时图表中没有剩余行的对象 ` +
    `（总计${pct(fate.totals.vanished, win.rows)}）。`,
    'warning'));

  /* ---- 2. the window ---- */

  const burstTable = tableView(
    ["写于", 'rows', "实体触及", 'layers'],
    win.bursts.map(b => [stamp(b.unix), full(b.rows), full(b.entities),
                         b.layers.map(layerOf).join(', ')]));

  root.appendChild(tableCard(
    'The archive is a window, not a history',
    ` ${win.prune_key}读取${stamp(win.prune)}。现存最早的撤回是这样写的 ` +
    ` ${full(win.gap_hours)}几个小时后，在${stamp(win.first)}——在修剪被丢弃之前，所有东西都被收回了，并且 ` +
    `此页面上没有任何内容可以说明这一点。整个档案跨越${full(win.span_hours)}小时并准确抵达 ` +
    ` ${full(win.burst_seconds)}不同的第二个${s(win.burst_seconds)}写入：${full(win.rows)}的每一行都携带 ` +
    `有自己的亚秒时间戳（${full(win.distinct_row_timestamps)}不同的值），但它们崩溃为 ` +
    ` ${full(win.burst_seconds)}力矩${s(win.burst_seconds)}。时间戳列记录了图表何时撤回事实， ` +
    `不是当事实不再真实时，所以这里没有绘制撤回时间表。 ` +
    `对于规模：实时稳定层是在${dayOf(win.built)}上从头开始构建的，并且从那时起一直在积累。`,
    burstTable));

  /* ---- 3. churn vs loss, in one bar ---- */

  const segs = fate.classes
    .filter(c => (fate.totals[c.key] || 0) > 0)
    .map(c => ({ label: c.label, value: fate.totals[c.key], color: FATE_COLOUR[c.key] }));

  root.appendChild(figure({
    title: "“过期”原来是什么意思",
    wide: true,
    note: `所有${full(win.rows)}保留的行，根据它们从中撤回的活动层进行分类。 ` +
          fate.classes.map(c => `${c.label}: ${c.note}`).join(' · ') + '.',
    legend: legend(segs.map(x => ({ label: x.label, color: x.color })), 'rect'),
    chart: stackedBar(segs),
    table: tableView(
      ['layer', 'fate', 'rows', "层数", 'entities', "是什么意思"],
      fate.rows.map(r => {
        const layer = layers.find(l => l.layer === r.layer) || { rows: 0 };
        return [layerOf(r.layer), r.label, full(r.rows), pct(r.rows, layer.rows),
                full(r.entities), r.note];
      })),
  }));

  /* ---- 4. by layer and predicate ---- */

  root.appendChild(figure({
    title: "按层和谓词保留撤回",
    wide: true,
    note: layers.map(l =>
      ` ${l.table}持有${full(l.rows)}${rowWord(l.rows)}超过${full(l.entities)}${ent(l.entities)}  ` +
      `和${full(l.predicates)}谓词${s(l.predicates)}（${full(l.statements)}具体化语句${s(l.statements)}， ` +
      ` ${full(l.attributes)}普通属性${s(l.attributes)}），对抗${full(l.live_rows)}直播${rowWord(l.live_rows)} `)
      .join('; ') + '. ' +
      (layers.every(l => !l.has_primary_key)
        ? "过期的表都没有声明主键——只有索引。这就是这里退出的结构性证明 " +
          "是一个追加：没有要覆盖的行，也没有要违反的唯一性。"
        : "至少有一个过期表声明了主键。") +
      " 条形图显示档案中的每个谓词；该表添加了每个人的命运分配。",
    chart: bars(predicates.map(p => ({
      label: clip(predName(p), 30),
      value: p.rows,
      meta: `${layerOf(p.layer)} · ${p.predicate} · ${full(p.entities)} ${ent(p.entities)}`,
    })), { labelW: 190, rowH: 26 }),
    table: tableView(
      ['layer', 'predicate', 'id', 'rows', 'entities', 'statements', 'facets',
       ...fate.classes.map(c => c.label), 'confidence'],
      predicates.map(p => [
        layerOf(p.layer), p.label, p.predicate, full(p.rows), full(p.entities),
        full(p.statements), p.facet_labels.join(', ') || '—',
        ...fate.classes.map(c => full(p[c.key])),
        p.conf_min === p.conf_max ? full(p.conf_min) : `${full(p.conf_min)} – ${full(p.conf_max)}`,
      ])),
  }));

  /* ---- 5. which predicates actually lost something ---- */

  const fateCols = fate.classes.filter(c => predicates.some(p => p[c.key] > 0)).map(c => c.label);
  // Read the split out of the data rather than asserting it in prose.
  const byRows = (a, b) => b.rows - a.rows;
  const pureChurn = predicates.filter(p => p.vanished === 0).sort(byRows);
  const pureLoss = predicates.filter(p => p.vanished === p.rows).sort(byRows);
  const mixed = predicates.filter(p => p.vanished > 0 && p.vanished < p.rows).sort(byRows);
  const heatRows = predicates.map(p => clip(predName(p), 32));
  const cells = [];
  predicates.forEach((p, i) => {
    for (const c of fate.classes) {
      if (fateCols.includes(c.label)) cells.push({ row: heatRows[i], col: c.label, value: p[c.key] });
    }
  });

  root.appendChild(figure({
    title: "损耗集中的地方",
    wide: true,
    note: `相同的${full(predicates.length)}谓词，按每行发生的情况划分。连续着色：较暗 ` +
          `is more rows. ${full(pureLoss.length)} of the ${full(predicates.length)} predicates ` +
          `是纯粹的损失 - 其中每个过期的行都属于没有活动行的主题 - ` +
          ` ${full(mixed.length)}将流失与损失混合在一起，而${full(pureChurn.length)}则完全没有损失。 ` +
          (pureLoss.length
            ? `最大纯损耗：${pureLoss[0].label}、${full(pureLoss[0].rows)}、${rowWord(pureLoss[0].rows)}上 ` +
              `${full(pureLoss[0].entities)} ${ent(pureLoss[0].entities)}. ` : '') +
          (mixed.length
            ? `最大混合：${mixed[0].label}、${full(mixed[0].rows)}其中${rowWord(mixed[0].rows)} ` +
              ` ${full(mixed[0].vanished)}与他们的实体一起去。` : ''),
    chart: heatmap(cells, heatRows, fateCols, { labelW: 200, cellH: 20, unit: "行" }),
    table: tableView(
      ['predicate', 'layer', ...fateCols, 'total'],
      predicates.map((p, i) => [
        p.label, layerOf(p.layer),
        ...fate.classes.filter(c => fateCols.includes(c.label)).map(c => full(p[c.key])),
        full(p.rows),
      ])),
  }));

  /* ---- 6. the real timeline: when the retracted entries were scheduled ---- */

  if (calendar.length > 1) {
    const months = calendar.map(m => m.month);
    const pts = key => calendar.map((m, i) => ({ x: i, y: m[key] }));
    const series = [
      { label: "已编辑 — 该条目仍然存在", color: 'var(--text-muted)', points: pts('edited') },
      { label: "消失了 — 该条目不再存在", color: SERIES(0), points: pts('gone') },
    ];
    root.appendChild(figure({
      title: "实际安排撤回的日历条目的时间",
      wide: true,
      note: `撤回时间戳作为时间线毫无用处——它们是${full(win.burst_seconds)}写入的秒数。 ` +
            `这是每个收回条目携带的另一个日期：它自己的开始时间，从序列化日期对象中读出 ` +
            `on the withdrawn row. ${full(dated_entities)} of the ${full(entities.length)} entities in the archive carry one, ` +
            `，它们跨越${months[0]}到${months[months.length - 1]}—${full(months.length)}日历月份，已撤回 ` +
            `中的${full(win.burst_seconds)}写为${s(win.burst_seconds)}。系列是实体的命运，而不是行的命运： ` +
            `编辑过的条目被搅动，消失的条目被删除。`,
      legend: legend(series.map(x => ({ label: x.label, color: x.color })), 'line'),
      chart: lines(series, { xFmt: x => months[Math.max(0, Math.min(months.length - 1, Math.round(x)))], yFmt: compact }),
      table: tableView(
        ["月入职已定", "条目已编辑", "条目消失了", 'total'],
        calendar.map(m => [m.month, full(m.edited), full(m.gone), full(m.edited + m.gone)])),
    }));
  }

  /* ---- 7. did the entity survive? ---- */

  const survivedColour = 'var(--text-muted)';
  const goneColour = SERIES(0);
  const fateBars = [];
  for (const f of entity_fate) {
    fateBars.push({ label: clip(`${f.label} · edited`, 30), value: f.survived, color: survivedColour,
                    meta: ` ${full(f.survived_rows)}缩回${rowWord(f.survived_rows)} ` });
    fateBars.push({ label: clip(`${f.label} · gone`, 30), value: f.vanished, color: goneColour,
                    meta: ` ${full(f.vanished_rows)}缩回${rowWord(f.vanished_rows)} ` });
  }

  root.appendChild(figure({
    title: "该实体在自己的撤回中幸存下来了吗？",
    note: "被撤回所触及的实体，取决于是否留下任何东西。 " +
      entity_fate.map(f =>
        `${full(f.entities)} ${f.label}: ${full(f.survived)} still live, ${full(f.vanished)} gone`).join(' · ') + '. ' +
      `消失的人占${full(core.row_count)}${rowWord(core.row_count)}不再出现在 ` +
      `实时图。其中一些信息可能仍在其他商店中，例如日历。`,
    legend: legend([
      { label: "实体仍然存在", color: survivedColour },
      { label: 'entity gone from the live graph', color: goneColour },
    ], 'rect'),
    chart: bars(fateBars, { labelW: 210, rowH: 32 }),
    table: tableView(
      ['layer', "实体", 'still live', 'gone', "行", "消失实体上的行"],
      entity_fate.map(f => [f.label, full(f.entities), full(f.survived), full(f.vanished),
                            full(f.survived_rows), full(f.vanished_rows)])),
  }));

  /* ---- 8. what each row still carries ---- */

  const confSummary = carried.confidence_values.map(v => full(v)).join(' and ');
  root.appendChild(figure({
    title: carried.zero_confidence_rows === 0 && carried.empty_provenance_rows === 0
      ? "每一个过期的行都保留其信心和来源"
      : 'What the expired rows still carry',
    note: `${full(carried.zero_confidence_rows)} of ${full(win.rows)} ${rowWord(win.rows)} had their confidence cleared on ` +
          `撤回，${full(carried.empty_provenance_rows)}失去来源； ` +
          ` ${full(carried.source_records)}不同的源记录仍然在这些行上命名。 ` +
          `The kept score takes only ${full(carried.confidence_values.length)} values here ` +
          `(${confSummary}), and ${full(carried.mixed_confidence_sources)} of the ${full(carried.sources.length)} ingest ` +
          `来源包含${carried.sources.length === 1 ? 'ies' : 'y'}不止一个。活层携带 ` +
          ` ${full(carried.live_confidence_values)}不同值，其中最高的 ` +
          `${carried.live_confidence_max.toFixed(2)}. ` +
          `当过期行与活动行匹配时，两个置信度不同 ` +
          `${full(carried.confidence_drift_rows)} ${rowWord(carried.confidence_drift_rows)}.`,
    chart: bars(carried.sources.map(x => ({
      label: x.label, value: x.rows,
      meta: `${full(x.entities)} ${ent(x.entities)} · confidence ` +
            carried.cells.filter(c => c.row === x.label).map(c => c.col).join(', '),
    })), { labelW: 190 }),
    table: tableView(
      ["摄取源", "源位掩码", 'rows', 'entities', "置信值"],
      carried.sources.map(x => [
        x.label, String(x.mask), full(x.rows), full(x.entities),
        carried.cells.filter(c => c.row === x.label).map(c => `${c.col} (${full(c.value)})`).join(', '),
      ])),
  }));

  /* ---- 9. the retracted identity links ---- */

  const retractedNs = sameas.namespaces.map(n => n.ns);
  const missingNs = sameas.live_namespaces.filter(n => !retractedNs.includes(n.ns));

  root.appendChild(figure({
    title: `缩回的“${sameas.label}”链接`,
    wide: true,
    note: `${full(sameas.rows)} withdrawn ${rowWord(sameas.rows)} on ${sameas.predicate} "${sameas.label}", the ` +
          `谓词。它们涵盖了${full(sameas.tokens)}不同的 ` +
          `记录${s(sameas.tokens)}穿过${full(sameas.entities)}${ent(sameas.entities)}。 ` +
          `按命名空间：${sameas.namespaces.map(n => `${n.ns}: ${full(n.rows)}`).join(', ')}； ` +
          ` ${full(sameas.to_entity)}指向该图中的另一个实体` +
          (missingNs.length
            ? `, and none at ${missingNs.map(n => n.ns).join(', ')}, all of which the live layers do use for this same predicate.`
            : '.') +
          ` Each bar is one record; its height is the number of entities the graph unbound from it in the same write.`,
    chart: bars(sameas.bindings.map(b => ({
      label: clip(b.record || b.token),
      value: b.unbound,
      color: b.vanished === b.unbound ? SERIES(0) : 'var(--text-muted)',
      meta: `${b.ns} · ${full(b.vanished)} of ${full(b.unbound)} gone entirely`,
    })), { labelW: 230, rowH: 26 }),
    legend: legend([
      { label: "每个未绑定的实体都从实时图表中消失", color: SERIES(0) },
      { label: "至少有一个未绑定实体幸存", color: 'var(--text-muted)' },
    ], 'rect'),
    table: tableView(
      ["记录指向的链接", 'namespace', "叫什么名字", "实体未绑定",
       "那些，消失了", "实体种", "仍与任何直播绑定"],
      sameas.bindings.map(b => [
        b.record || b.token, b.ns, b.ns_note, full(b.unbound), full(b.vanished),
        b.classes.join(', ') || '—', full(b.live_bindings),
      ])),
  }));

  root.appendChild(tableCard(
    "“与”点相同的地方，活着和缩回",
    `活动层在${full(sameas.live_namespaces.length)}命名空间中使用此谓词 — 联系人卡片、面部 ` +
    `集群、安装的应用程序、日历记录。收回套使用${full(sameas.namespaces.length)}； ` +
    `表对它们进行了比较。`,
    tableView(
      ['namespace', "它的名字是什么", "活排", "缩回行", "撤回记录"],
      sameas.live_namespaces.map(n => {
        const r = sameas.namespaces.find(x => x.ns === n.ns);
        return [n.ns, n.note, full(n.rows), full(r ? r.rows : 0), full(r ? r.tokens : 0)];
      })),
    true));

  /* ---- 10. the core ---- */

  const gone = core.rows;
  root.appendChild(tableCard(
    "已经消失的实体，以及关于它们的所有内容仍然可读",
    ` ${full(core.entities)}${ent(core.entities)}在任何活动层中都没有剩余行： ` +
    `${core.classes.map(c => `${full(c.entities)} typed ${c.label}`).join(', ')}. ` +
    `它们之间持有${full(core.row_count)}${rowWord(core.row_count)}，其中${full(core.named)}带有名称或 ` +
    `标题，${full(core.attendee_links)}命名参与者，${full(core.descriptions)}保留自由文本， ` +
    ` ${full(core.urls)}持有会议链接，${full(core.dial_ins)}持有拨入号码及其密码。 ` +
    `参与者将决议链接到${full(core.people)}不同的人，其中${full(core.named_people)}仍然是 ` +
    `实时图中的命名实体。该表中的每一行都已列出 - 没有任何上限。`,
    tableView(
      ['layer', 'kind', "姓名或头衔", 'scheduled', "缩回行", 'predicates',
       'participants', 'descriptions', 'links', 'dial-ins', "邮件手柄"],
      gone.map(e => [
        layerOf(e.layer), e.class_label || 'untyped', e.name || "撤回行上无名称",
        e.month || '—', full(e.rows), full(e.predicates), full(e.attendees),
        full(e.descriptions), full(e.urls), full(e.dial_ins), full(e.mail),
      ])),
    true));

  root.appendChild(callout(
    "本页不会声明什么",
    `撤回事实会向过期表添加一行，并且两个过期表都没有主键。那不 ` +
    `表示所有已删除的内容仍然在此文件中：${full(win.gap_hours)}在最旧的行留下之前几个小时，a ` +
    `修剪丢弃了之前的所有内容，而剩下的${pct(fate.churn, win.rows)}共享一个主题和一个 ` +
    `场上有活排。图表撤回的内容及其置信度和来源将被保留，直到下一次修剪。 ` +
    `现在包括不再出现在实时图表中的${full(core.entities)}实体。`,
    'warning'));

  root.appendChild(h('p', { class: 'card-note', text:
    `Every figure on this page is computed from ${layers.map(l => l.table).join(' and ')} at request time and checked ` +
    `对阵${layers.map(l => l.live_table).join(' and ')}。` }));
}
