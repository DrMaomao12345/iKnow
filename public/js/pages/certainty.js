/* certainty.js — guessed or given.
 *
 * The store keeps an inferred fact and a copied one in the same table, in the
 * same nine columns, under the same predicate vocabulary. Every number on this
 * page is computed by /api/certainty
 * at request time.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, heatmap, stackedBar, hero, legend,
         tableView, full, pct, SERIES } from '../viz.js';

export const meta = {
  id: 'certainty',
  nav: "推断与记录",
  group: "系统推断",
  kicker: "信心和出处",
  title: "复制到 Mac 中的事实和它推断的事实位于同一张表中，形状相同",
  blurb: "每行都带有置信度分数和源位掩码。此页面显示分数如何传播、解码 " +
         "位掩码进入摄取源（iKnow 的解码），并列出得分最高的内容。",
};

/* ---------- local helpers ---------- */

const note = text => h('p', { class: 'card-note', text });

const callout = (title, body, tone) =>
  h('div', { class: 'callout' + (tone ? ' callout-' + tone : '') }, [
    h('div', { class: 'callout-icon', text: '!' }),
    h('div', {}, [h('h4', { text: title }), h('p', { text: body })]),
  ]);

const s = n => (n === 1 ? '' : 's');
const cap = t => (t ? t[0].toUpperCase() + t.slice(1) : t);

/** The stored value, exactly as stored. JSON turns 1.0 into 1; the store did not. */
const conf = v => {
  if (v === null || v === undefined) return '—';
  const t = String(v);
  return t.indexOf('.') === -1 && t.indexOf('e') === -1 ? t + '.0' : t;
};

/** pct() rounds sub-1% shares to zero, which reads as "none". Keep one decimal. */
const share = (n, d) => {
  if (!d) return '0%';
  const p = (n / d) * 100;
  if (p > 0 && p < 1) return p.toFixed(1) + '%';
  return Math.round(p) + '%';
};

const listOf = xs => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : (xs[0] || ''));

/* ---------- the page ---------- */

export async function render(root) {
  const d = await api('certainty');
  const { layers, live, hist, bands, certain_by_pred, uncertain_by_pred,
          subject_classes, split, sources, conf_source, duplicates, dossier } = d;

  const byTable = Object.fromEntries(layers.map(l => [l.table, l]));
  if (!live.rows) {
    root.appendChild(h('div', { class: 'empty',
      text: "​​ 此页面读取的三元组存储不存在于该捆绑包中，因此没有可测量的置信度列。" }));
    return;
  }
  const liveLayers = layers.filter(l => l.live);
  const archived = layers.filter(l => !l.live);
  const archivedRows = archived.reduce((n, l) => n + l.rows, 0);
  const archivedCertain = archived.reduce((n, l) => n + l.certain, 0);
  const bandShort = Object.fromEntries(bands.spec.map(b => [b.key, b.short]));

  /* ---- 1. the lead ---- */

  const noneCertain = liveLayers.filter(l => l.rows > 0 && l.certain === 0);
  const detail = [
    ` ${full(live.certain)}现场事实${s(live.certain)}(${share(live.certain, live.rows)}) 获得最高分 ` +
    `商店使用；其余的位于其下方，在同一列中。较低的分数本身并不意味着推断出事实。`,
  ];
  if (noneCertain.length) {
    detail.push(cap(`${listOf(noneCertain.map(l => l.note))} — ${full(noneCertain.reduce((n, l) => n + l.rows, 0))} of ` +
                `those rows — ${noneCertain.length === 1 ? 'contains' : 'contain'} no certain fact at all.`));
  }
  root.appendChild(hero({
    value: live.uncertain,
    label: `of ${full(live.rows)} live facts are stored below a confidence of 1.0`,
    detail: detail.join(' '),
  }));

  const tiles = h('div', { class: 'grid' });
  tiles.appendChild(statTile({
    label: 'at a confidence of 1.0',
    value: live.certain,
    sub: `${share(live.certain, live.rows)} of the live store`,
  }));
  tiles.appendChild(statTile({
    label: 'below 1.0',
    value: live.uncertain,
    sub: `${share(live.uncertain, live.rows)} of the live store`,
  }));
  tiles.appendChild(statTile({
    label: "独特的置信值",
    value: live.values,
    sub: `the whole scale the store actually uses, across ${full(live.rows)} rows`,
  }));
  tiles.appendChild(statTile({
    label: 'predicates found on both sides of the line',
    value: split.rows.length,
    sub: `of ${full(split.predicates)} in ${byTable.stable_graph.note} — with rows at the top score and rows below it`,
    tone: 'warning',
  }));
  tiles.appendChild(statTile({
    label: "摄取数据中看到的位",
    value: sources.bits.filter(b => (b.live_rows || 0) > 0).length,
    sub: sources.phase_idle.length
      ? ` ${full(sources.phase_idle.length)}更多摄取${s(sources.phase_idle.length)}跑了，什么也没写`
      : "每个注册的摄取都有贡献",
  }));
  root.appendChild(tiles);

  /* ---- 2. the histogram, at true resolution ---- */

  const stable = byTable.stable_graph;
  const sh = hist.stable_graph || [];
  const bulk = sh.filter(r => r.rows / (stable.rows || 1) >= 0.01);
  const tail = sh.filter(r => r.rows / (stable.rows || 1) < 0.01);
  const bulkRows = bulk.reduce((n, r) => n + r.rows, 0);
  const tailRows = tail.reduce((n, r) => n + r.rows, 0);

  root.appendChild(figure({
    title: `${stable.note}中的每个置信值，以其存储的分辨率`,
    wide: true,
    note: ` ${full(stable.distinct_values)}${full(stable.rows)}行中的不同值。这张图表上没有任何内容 ` +
          `桶状：一格是一个精确存储的数字。${full(bulk.length)}值${s(bulk.length)}进位 ` +
          ` ${full(bulkRows)}行 (${share(bulkRows, stable.rows)}) 和剩余的${full(tail.length)}进位 ` +
          ` ${full(tailRows)}，这就是为什么这张图表大部分都是细线。总结了四点 ` +
          `同一列将隐藏比例实际使用的不同值的数量。`,
    chart: bars(sh.map(r => ({
      label: conf(r.confidence),
      value: r.rows,
      meta: ` ${full(r.entities)}实体${r.entities === 1 ? 'y' : 'ies'}·${full(r.predicates)}谓词${s(r.predicates)} `,
    })), { labelW: 200, rowH: 26 }),
    table: tableView(
      ['confidence', 'rows', "层数", "普通属性", "具体化陈述", 'predicates', 'entities'],
      sh.map(r => [conf(r.confidence), full(r.rows), share(r.rows, stable.rows), full(r.attributes),
                   full(r.statements), full(r.predicates), full(r.entities)]),
    ),
  }));

  /* ---- 3. the tail, at its own scale, with the measured correction ---- */

  if (tail.length) {
    const threes = tail.filter(r => r.rows === 3);
    const others = tail.filter(r => r.rows !== 3);
    const tailNote =
      `相同的行，按自己的比例。削减是明示的而不是肉眼可见的：每项储值都包含在 ` +
      `1%的层。商店没有说明这些值是如何产生的。 ` +
      `如果每个值都来自写为三个方面的一个语句，则它将以三个为一组到达。 ` +
      `Measured here, ${full(threes.length)} of ${full(tail.length)} value${s(tail.length)} do exactly that` +
      (others.length
        ? `, and ${full(others.length)} do not — ${listOf(others.map(r => `${conf(r.confidence)} carries ${full(r.rows)}`))}.`
        : `, with no exception.`);
    root.appendChild(figure({
      title: "细尾，有自己的规模",
      note: tailNote,
      chart: bars(tail.map(r => ({
        label: conf(r.confidence),
        value: r.rows,
        meta: ` ${full(r.attributes)}普通属性${s(r.attributes)}·${full(r.statements)}声明${s(r.statements)} `,
      })), { labelW: 200, rowH: 26 }),
      table: tableView(
        ['confidence', 'rows', "普通属性", "具体化陈述", 'entities'],
        tail.map(r => [conf(r.confidence), full(r.rows), full(r.attributes), full(r.statements), full(r.entities)]),
      ),
    }));
  }

  /* ---- 4. the split, layer by layer ---- */

  const segs = bands.bands.map((b, i) => ({ label: b.label, value: b.live, color: SERIES(i) }));
  root.appendChild(figure({
    title: "确定与不确定，跨越直播店",
    note: `这四组是波段，而不是存储的值 - 上图是精确的分布。 ` +
          cap(`${liveLayers.map(l => ` ${l.note}持有${full(l.rows)}行${s(l.rows)}超过${full(l.distinct_values)}  ` +
            `独特值${s(l.distinct_values)} `).join('; ')}. `) +
          (archivedRows
            ? `${full(archivedRows)}缩回的行不包含在这些总数中；每个人仍然带着分数 ` +
              `已于当天撤回该事实，而${archivedCertain === 0 ? "没有一个是确定的" :
               ` ${full(archivedCertain)}其中确定`}。`
            : ''),
    legend: legend(segs.map(x => ({ label: x.label, color: x.color })), 'rect'),
    chart: stackedBar(segs),
    table: tableView(
      ['layer', "它容纳了什么", 'rows', 'at 1.0', 'below 1.0', "独特的价值观", 'lowest', 'highest'],
      layers.map(l => [l.label, l.note, full(l.rows), full(l.certain), full(l.uncertain),
                       full(l.distinct_values), conf(l.min), conf(l.max)]),
    ),
  }));

  root.appendChild(h('hr', { class: 'rule' }));

  /* ---- 5. the dossier: what sorting by confidence gives you ---- */

  root.appendChild(figure({
    title: "按置信度对商店进行排序，这就是列表顶部的内容",
    wide: true,
    note: ` ${full(dossier.rows)}排${s(dossier.rows)}坐店内最高分（${conf(dossier.threshold)}）， ` +
          `传播到${full(dossier.entities)}实体${dossier.entities === 1 ? 'y' : 'ies'}— ` +
          ` ${full(dossier.people)}他们中的人，${full(dossier.named)}他们中带着名字， ` +
          ` ${full(dossier.reachable)}其中携带联系方式` +
          (dossier.owner_marked ? `, and one of them flagged as the device owner` : '') + `. ` +
          `置信度列上的一个 ORDER BY 会生成此列表；没有任何其他内容被过滤或推断。`,
    chart: bars(certain_by_pred.map(r => ({
      label: r.label,
      value: r.rows,
      meta: ` ${full(r.entities)}实体${r.entities === 1 ? 'y' : 'ies'} `,
    })), { labelW: 210 }),
    table: tableView(
      ['predicate', "它的主张是什么", 'rows', 'entities', "左右划人", 'people'],
      certain_by_pred.map(r => [r.predicate, r.label, full(r.rows), full(r.entities),
                                full(r.person_rows), full(r.person_entities)]),
    ),
  }));

  /* ---- 6. what it is unsure about ---- */

  const CAP = 20;
  const shown = uncertain_by_pred.slice(0, CAP);
  const capped = uncertain_by_pred.length > CAP;
  const biggestClass = subject_classes.slice().sort((a, b) => b.rows - a.rows)[0];
  const classRows = subject_classes.reduce((n, c) => n + c.rows, 0);

  root.appendChild(figure({
    title: "您的 Mac 不确定的内容，按其声称的内容排名",
    wide: true,
    note: ` ${full(stable.uncertain)}排${s(stable.uncertain)}中${stable.note}坐下面最高分，超过 ` +
          `${full(uncertain_by_pred.length)} predicate${s(uncertain_by_pred.length)}. ` +
          (capped ? `图表显示最大的是${CAP}；该表列出了所有${full(uncertain_by_pred.length)}。 ` : '') +
          (biggestClass
            ? `Read this one carefully before being alarmed by it: the subjects carrying these rows are ` +
              `${subject_classes.map(c => `${full(c.rows)} on ${c.label}`).join(', ')}, so the single biggest block of ` +
              `不确定性位于${biggestClass.label}（其中的${share(biggestClass.rows, classRows)}）， ` +
              `不上人。 “关于一个人的行”列是最重要的，它是较小的数字。`
            : ''),
    chart: bars(shown.map(r => ({
      label: r.label,
      value: r.rows,
      meta: ` ${full(r.person_rows)}上一个人 ·${conf(r.min_conf)}至${conf(r.max_conf)} `,
    })), { labelW: 210 }),
    table: tableView(
      ['predicate', "它的主张是什么", 'rows', 'entities', "左右划人", 'people', 'lowest', 'highest', "独特的价值观"],
      uncertain_by_pred.map(r => [r.predicate, r.label, full(r.rows), full(r.entities), full(r.person_rows),
                                  full(r.person_entities), conf(r.min_conf), conf(r.max_conf), full(r.distinct_values)]),
    ),
  }));

  /* ---- 7. the same predicate on both sides ---- */

  if (split.rows.length) {
    // heatmap() indexes by row label, so the labels must be unique: two
    // predicates sharing one ontology label would silently merge.
    const seen = new Map();
    for (const r of split.rows) seen.set(r.label, (seen.get(r.label) || 0) + 1);
    const labelOf = Object.fromEntries(split.rows.map(r =>
      [r.predicate, seen.get(r.label) > 1 ? `${r.label} (${r.predicate})` : r.label]));
    const rowNames = split.rows.map(r => labelOf[r.predicate]);
    const colNames = bands.spec.map(b => b.short);
    const cells = split.cells.map(c => ({ row: labelOf[c.predicate], col: bandShort[c.band], value: c.share }));
    root.appendChild(figure({
      title: 'Predicates with rows on both sides of the line',
      wide: true,
      note: `${full(split.rows.length)} predicate${s(split.rows.length)} in ${stable.note} appear at the top score AND ` +
            `below it, on different rows (the table's key keeps any one claim to a single row). ` +
            `${full(split.one_side_only)} of the layer's ${full(split.predicates)} predicates stay on one side. ` +
            `单元格显示每个谓词的行在每个带中所占的份额；该表给出了计数。唯有信心 ` +
            `没有说明给定的“相同”或“名称”行是否被复制或得出结论。`,
      chart: heatmap(cells, rowNames, colNames, { labelW: 200, cellH: 26, unit: "% of this predicate's rows" }),
      table: tableView(
        ['predicate', "它的主张是什么", 'at 1.0', 'below 1.0', 'entities', "独特的价值观"],
        split.rows.map(r => [r.predicate, r.label, full(r.certain), full(r.uncertain),
                             full(r.entities), full(r.distinct_values)]),
      ),
    }));
  }

  root.appendChild(h('hr', { class: 'rule' }));

  /* ---- 8. the provenance decode ---- */

  const dup = duplicates;

  const undercount = sources.bits.reduce((n, b) => n + b.undercount, 0);
  const multiBitRows = sources.values.filter(v => v.bits > 1).reduce((n, v) => n + v.rows, 0);
  const worstBit = sources.bits.slice().sort((a, b) => b.undercount - a.undercount)[0];

  root.appendChild(figure({
    title: "每个事实来自哪里，从位掩码中解码",
    wide: true,
    note: `编写此存储的${sources.bits.length}摄取源${s(sources.bits.length)}，从 ` +
          `\`sources\` column. That column is a bitmask, not an id: ${full(sources.multi_bit_values)} of the ` +
          ` ${full(sources.values.length)}观察到的不同值设置了多个位，因为多个摄取已断言 ` +
          `the same fact. ${full(multiBitRows)} live rows are like that, and a GROUP BY on the raw column files every one ` +
          `的组合编号根本没有命名任何摄取 - 因此它们从每次摄取总数中消失 ` +
          `一次，${full(undercount)}属性丢失` +
          (worstBit ? `, ${full(worstBit.undercount)} of them from ${worstBit.name} alone` : '') + `. ` +
          `测试位下方的条形图相反，因此由多个摄取断言的事实在每个位置下计数一次，并且 ` +
          `条形图故意对${full(live.rows)}实时行进行求和。 ` +
          (sources.unnamed_bits.length
            ? ` ${full(sources.unnamed_bits.length)}使用中的位${s(sources.unnamed_bits.length)}不能命名。 `
            : `使用中的任何位都未命名，并且${full(sources.zero_mask_rows)}行根本不设置任何位。 `) +
          `此解码是派生的，未记录 - 此捆绑包中没有附带的 Apple 资源命名这些位。`,
    chart: bars(sources.bits.map(b => ({
      label: b.name,
      value: b.live_rows,
      meta: ` ${full(b.entities)}实体${b.entities === 1 ? 'y' : 'ies'}· 位${b.bit} `,
    })), { labelW: 200 }),
    table: tableView(
      ["摄取源", 'bit', 'mask', "摄取 ID", ...layers.map(l => l.label),
       'entities', "原始 GROUP BY 会说", "会错过的行"],
      sources.bits.map(b => [b.name, b.bit, b.mask, b.phase_source, ...layers.map(l => full(b[l.table])),
                             full(b.entities), full(b.naive_rows), full(b.undercount)]),
    ),
  }));

  const proof = dup.proof || [];
  const exclusive = proof.filter(p => p.exclusive);
  const agreeing = proof.filter(p => p.agrees);
  if (proof.length) {
    root.appendChild(figure({
      title: "解码，在本机上重新导出而不是信任",
      wide: true,
      note: `此捆绑包中没有提供任何资源来命名这些位，因此必须获得上面的映射。两个独立的 ` +
            `tests, both run against this store just now. First: on every row that sets exactly one bit, look at which ` +
            `provenance namespace the row cites — if a bit is one ingest, it should always be the same one. ` +
            `${full(exclusive.length)} of ${full(proof.length)} bits cite exactly one namespace and nothing else. ` +
            `第二：计算存储中任何位置携带该名称空间的每一行，并将其与具有该名称空间的每一行进行比较 ` +
            `bit set — ${full(agreeing.length)} of ${full(proof.length)} match exactly.`,
      chart: bars(proof.map(p => ({
        label: p.name,
        value: p.single_bit_rows,
        meta: `cites ${p.namespace || 'nothing'} · ${full(p.namespaces)} namespace${s(p.namespaces)} seen`,
      })), { labelW: 200 }),
      table: tableView(
        ["摄取源", 'bit', 'provenance namespace it cites', "命名空间",
         'single-bit rows', "行", "行与该位", "计数一致"],
        proof.map(p => [p.name, p.bit, p.namespace || '—', full(p.namespaces), full(p.single_bit_rows),
                        full(p.namespace_rows), full(p.bit_rows), p.agrees ? 'yes' : 'no']),
      ),
    }));
  }

  if (sources.phase_idle.length) {
    root.appendChild(figure({
      title: "运行但未贡献任何内容的摄取",
      note: ` ${full(sources.phase_total)}摄取源${s(sources.phase_total)}已在构建状态中注册 ` +
            `表和${full(sources.bits.filter(b => (b.live_rows || 0) > 0).length)}位出现在数据中。另一个 ` +
            ` ${full(sources.phase_idle.length)}在该设备上完成，没有三元组。 ` +
            (sources.phase_statuses.length === 1
              ? `每个注册的摄取都会报告相同的终端状态（${String(sources.phase_statuses[0])}），因此此快照无法告诉您其他状态 `
              : `注册的摄取报告${full(sources.phase_statuses.length)}终端状态（${sources.phase_statuses.map(String).join(', ')}）；此快照无法告诉您每个状态 `) +
            `值的含义。`,
      chart: tableView(
        ["摄取 ID", "隐含位掩码", 'reported status', ...liveLayers.map(l => l.note)],
        sources.phase_idle.map(r => [r.source, r.mask, r.status,
                                     ...liveLayers.map(l => full(l.table === 'stable_graph' ? r.stable_rows : r.event_rows))]),
      ),
    }));
  }

  /* ---- 9. confidence is a property of the ingest ---- */

  const srcCells = conf_source.cells.map(c => ({ row: c.source, col: bandShort[c.band], value: c.share }));
  const oneValue = sources.bits.filter(b => b.distinct_confidences === 1);
  const concentrated = sources.bits.filter(b => b.modal_rows / (b.live_rows || 1) >= 0.95);

  root.appendChild(figure({
    title: `${full(concentrated.length)} of ${full(sources.bits.length)} ingests put at least 95% of their rows on a single confidence value`,
    wide: true,
    note: `每行一次摄取；每个单元格是该摄取的实时输出落在该频段的份额。 ` +
          ` ${full(concentrated.length)}的${full(sources.bits.length)}摄取量至少占 95% ` +
          `将它们的行放在单个值上 ` +
          `(${concentrated.map(b => `${b.name} at ${conf(b.modal_confidence)}`).join(', ')})` +
          (oneValue.length ? ` —${listOf(oneValue.map(b => b.name))}永远不会达到${oneValue.length === 1 ? 'es' : ''} ` +
            `完全是第二个值` : '') +
          `. Taking each confidence value and guessing the ingest that wrote most of its rows places ` +
          ` ${full(conf_source.rule_hits)}${full(conf_source.rule_rows)}活排 ` +
          `(${share(conf_source.rule_hits, conf_source.rule_rows)}) correctly` +
          (conf_source.deterministic_layers.length
            ? `, and in ${full(conf_source.deterministic_layers.length)} of the ${full(layers.length)} layers — ` +
              ` ${listOf(conf_source.deterministic_layers.map(l => l.note || l.label))}— 映射是准确的： ` +
              ` ${full(conf_source.deterministic_layers.reduce((n, l) => n + l.rows, 0))}没有置信值的行 ` +
              `曾经由两个摄取共享。`
            : `.`) +
          ` 因此，这个数字可以很好地代表事实进入图表的位置，但不能很好地代表事实的真实可能性。`,
    chart: heatmap(srcCells, conf_source.sources, bands.spec.map(b => b.short),
                   { labelW: 200, cellH: 26, unit: "% of this ingest's live rows" }),
    table: tableView(
      ["置信值", "活排", "摄取其中大部分", "行与该摄取", 'share'],
      conf_source.dominant.map(r => [conf(r.confidence), full(r.rows), r.source || '—',
                                     full(r.source_rows), share(r.source_rows, r.rows)]),
    ),
  }));

  /* ---- 10. the record-level provenance census ---- */

  const literal = Object.values(dup.literal_attributed).reduce((n, v) => n + v, 0);
  const biggestCell = dup.refs_per_cell.slice().sort((a, b) => b.refs - a.refs)[0];

  root.appendChild(figure({
    title: dup.totals.empty === 0
      ? "在位掩码下方，每行命名它所来自的记录"
      : `Below the bitmask, ${full(dup.totals.rows - dup.totals.empty)} of ${full(dup.totals.rows)} rows name the record they came out of`,
    wide: true,
    note: `\`sourceDuplicates\` is the finer-grained provenance column. It is present on all ` +
          ` ${full(dup.totals.rows)}行，其中${full(dup.totals.empty)}为空。每个单元格容纳一个或多个 ` +
          `跨${full(dup.provenance_namespaces)}命名空间${s(dup.provenance_namespaces)}的类型命名空间引用， ` +
          `由 ASCII 记录分隔符 (0x1E) 连接，而不是逗号、分号或竖线：在错误的字符上进行分割并 ` +
          `您将这家商店最宽的单元格（其中的${full(dup.totals.max_chars)}个字符）作为单个参考。 ` +
          ` ${full(dup.totals.multi)}行名称多个来源 ` +
          `记录，最宽单元单独保持 ` +
          `${full(biggestCell ? biggestCell.refs : 0)} references.`,
    chart: bars(dup.rows.map(r => ({
      label: r.ns,
      value: r.rows,
      meta: ` ${full(r.records)}不同源记录${s(r.records)}·${r.kind} `,
    })), { labelW: 170 }),
    table: tableView(
      ['namespace', "它的名字是什么", 'rows', 'distinct source records', 'entities', 'in multi-record cells',
       ...layers.map(l => l.label)],
      dup.rows.map(r => [r.ns, r.note, full(r.rows), full(r.records), full(r.entities), full(r.multi_rows),
                         ...layers.map(l => full(r.layers[l.table] || 0))]),
    ),
  }));

  root.appendChild(figure({
    title: "一个事实允许引用多少条源记录",
    note: `每个单元格的引用分布。更右边的行引用同一行的更多源记录。`,
    chart: bars(dup.refs_per_cell.slice().sort((a, b) => a.refs - b.refs).map(r => ({
      label: ` ${full(r.refs)}记录${s(r.refs)} `,
      value: r.rows,
    })), { labelW: 130, rowH: 24 }),
    table: tableView(
      ["引用的源记录", 'rows'],
      dup.refs_per_cell.slice().sort((a, b) => a.refs - b.refs).map(r => [full(r.refs), full(r.rows)]),
    ),
  }));

  root.appendChild(callout(
    '`sourceDuplicates` adds attribution, not join targets',
    `\`sourceDuplicates\` looks like a second join surface into Contacts, one that could reference contact records ` +
    `没有出现在其他地方。在所有${full(dup.totals.rows)}行和所有 ` +
    ` ${full(dup.provenance_namespaces)}来源命名空间，这里不是：${full(dup.only_in_provenance)}  ` +
    `引用存在于来源列中，但在任一方向上都不存在于对象列中。的 ` +
    `列没有添加新的连接目标。它添加的是归因：${full(literal)}活行，其值为普通 ` +
    `文字 — 名称、日期、句柄、描述 — 仍然命名它们所提取的确切源记录，因此 ` +
    `读卡器可以将其中任何一个读回到名片、照片组或日历条目，而无需值本身 ` +
    `包含参考。`,
    'warning'));

  /* ---- 11. the missing column ---- */

  root.appendChild(callout(
    "排无什么",
    `整行是${listOf(dossier.derivation_columns)}—${full(dossier.derivation_columns.length)}列，而不是 ` +
    `其中之一记录了推导过程。摄取事实的“来源”名称，这是最接近的东西 ` +
    `答案可用，但摄取并不是出处：从照片到达的人脸簇已经是一台机器 ` +
    `结论，来自联系人的姓名可能完全是由其他人输入的。行上没有列 ` +
    `记录是否有人确认。`));
}
