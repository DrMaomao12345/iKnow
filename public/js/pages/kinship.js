/* kinship.js — the inferred relationship scorecard.
 *
 * One store on this machine holds a row per person and a score column per
 * relationship: mother, father, partner, child, sibling. The scores are the
 * device's; a pair of classifiers wrote a number into every cell.
 *
 * The page is built around four things that are easy to get wrong, each of
 * which is measured at render time rather than assumed:
 *
 *   1. columns that are zero on every row are drawn as unused columns, never
 *      as a score of zero;
 *   2. whether the broad heads are rollups of other columns is tested on
 *      screen, decomposition by decomposition;
 *   3. a column that is a bit-for-bit copy of another is shown as one, and
 *      iKnow's own checks across other tables sit beside it, marked as iKnow's;
 *   4. the device owner is dropped from every ranking.
 *
 * No value on this page is written in this file. Column names, people, scores,
 * counts, thresholds and even the abbreviations on the heatmap axis are all
 * derived at runtime from /api/kinship.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, heatmap, hero, meter, tableView,
         compact, full, pct } from '../viz.js';

export const meta = {
  id: 'kinship',
  nav: "亲属记分卡",
  group: "系统推断",
  kicker: "推断关系",
  title: "您的 Mac 对它认识的人进行评分，了解每个人成为家人的可能性，并将分数写下来",
  blurb: 'One table on this machine holds a score per relationship column for each person the device chose to score. By the model\'s shipped feature list, its inputs include things you declared (a relation or a shared address on a Contacts card, a favourite, an emergency contact, Family Sharing) and how often you message, call and appear in photos with each person. Nobody typed the scores themselves.',
};

/* ---------- presentation helpers (no values, only formatting) ---------- */

const score = v => (v === null || v === undefined
  ? '—'
  : Number(v).toFixed(3).replace(/0+$/, '').replace(/\.$/, ''));

/** camelCase column names -> short, unique axis labels. Derived, not written. */
function abbreviate(names) {
  const out = new Map();
  const taken = new Set();
  for (const n of names) {
    const words = String(n).split(/(?=[A-Z])/).filter(Boolean);
    const base = words.length > 1
      ? words.map(w => w[0]).join('').toUpperCase()
      : String(n).slice(0, 4);
    let label = base, i = 2;
    while (taken.has(label)) label = base + i++;
    taken.add(label);
    out.set(n, label);
  }
  return out;
}

const yes = b => (b ? 'yes' : '—');
const grid = kids => h('div', { class: 'grid' }, kids.filter(Boolean));
// † marks a name the live graph no longer holds; it survives only in the retraction
// archive (vocab.withdrawn_names). Every figure that shows one says so in its note.
const dagger = (name, withdrawn) => (name && withdrawn ? name + ' †' : name);
const person = p => dagger(p.name, p.name_withdrawn) || 'unnamed ' + p.id.slice(-4);
const daggerNote = rows => (rows.some(r => r.name_withdrawn || (r.archived || []).length)
  ? ' † marks what the live graph no longer holds, a name or a check: it is read from the withdrawn '
    + "行，在同一实体 id 下记分卡分数，对于没有 "
    + "活排左。"
  : '');
// How many candidates pass every check, counted rather than stated.
const allPassLine = cv => {
  const n = cv.rows.filter(r => r.n === cv.checks.length).length;
  return n === 0 ? "没有一行可以承载所有这些。"
    : n === 1 ? "​​ 一排可容纳所有这些。" : ` ${n}行包含所有这些。`;
};
// A check's cell: yes, with † when only the retraction archive still says so.
const yesFrom = (v, row, key) => yes(v) + (v && (row.archived || []).includes(key) ? ' †' : '');

/* ---------- the page ---------- */

export async function render(root) {
  const d = await api('kinship');

  const cols = d.column_order;
  const short = abbreviate(cols);
  const headCut = d.cuts.find(c => c.column === d.head) || { ge_half: 0, nonzero: 0, max: 0 };
  const cap = 30;

  /* ---------- lead ---------- */

  root.appendChild(hero({
    value: d.total,
    label: "人在这一表中携带关系分数",
    detail: ` ${cols.length}得分栏各·${d.ranked}其中排名在此页面， `
          + `，设备所有者自己的行从每次订购中排除`,
  }));

  root.appendChild(h('div', { class: 'grid grid-tight' }, [
    statTile({
      label: `等于或高于 iKnow 对${d.head}的 0.5 削减 `,
      value: headCut.ge_half,
      sub: `${pct(headCut.ge_half, d.ranked)} of ${d.ranked} ranked people`,
    }),
    statTile({
      label: "立柱",
      value: d.empty_columns.length,
      sub: d.empty_columns.join(' · ') + " — 每行为零",
      tone: 'warning',
    }),
    statTile({
      label: "具体关系主张",
      value: d.claims.length,
      sub: `超过${d.claim_people.length}人，在${d.claim_columns.length}命名栏`,
    }),
    statTile({
      label: "全表不同值",
      value: d.quantisation.distinct,
      sub: `填充${compact(d.quantisation.nonzero_cells)}的非零单元格 `
         + `${compact(d.quantisation.cells)}`,
    }),
  ]));

  /* ---------- 1. the matrix ---------- */

  const shown = d.matrix.slice(0, cap);
  const rowLabel = r => dagger(r.label, r.name_withdrawn);
  const cells = [];
  shown.forEach(r => cols.forEach((c, j) => {
    cells.push({ row: rowLabel(r), col: short.get(c), value: r.scores[j] });
  }));

  /* The axis is abbreviated to fit 17 columns into the band, so every header
   * expands on hover and on keyboard focus: the full column name as the
   * heading, then what that column actually did across the table. All of it is
   * measured at request time — the header explains itself rather than sending
   * the reader back to the paragraph above the chart. */
  const expand = new Map();
  for (const [fullName, abbr] of short) expand.set(abbr, fullName);
  const stats = new Map(d.columns.map(c => [c.name, c]));

  const colInfo = abbr => {
    const name = expand.get(abbr) || abbr;
    const s = stats.get(name);
    const rows = [];
    if (!s) return { title: name, rows };
    if (s.empty) {
      rows.push({ label: `从未使用过 — 所有${full(d.total)}行上为零`, value: '0' });
      return { title: name, rows };
    }
    rows.push({ label: `人得分高于零，${full(d.total)} `, value: full(s.nonzero) });
    rows.push({ label: "本栏最高分", value: score(s.max) });
    rows.push({ label: "等于或高于 iKnow 的 0.5 切割", value: full(s.ge_half) });
    rows.push({ label: "不同的非零值", value: full(s.distinct_nonzero) });
    return { title: name, rows };
  };

  root.appendChild(grid([figure({
    wide: true,
    title: "每个人，每个专栏",
    note: `按${d.head}排序，最宽的头。显示顶部${shown.length} `
        + ` ${d.ranked}对人员进行排名 - 表格视图列出了所有人员。轴标签是 `
        + `abbreviated: ${cols.map(c => `${short.get(c)} = ${c}`).join(', ')}. `
        + ` ${d.empty_columns.length}${cols.length}立柱 `
        + `(${d.empty_columns.join(', ')}) 从上到下呈扁平灰色，因为它们是 `
        + `表格每一行都为零——没有人得分低，列从来没有 `
        + `used at all. ${d.coverage.named} of ${d.coverage.scored} people resolve to a name in `
        + `实时图`
        + (d.coverage.named_withdrawn
            ? ` 和${d.coverage.named_withdrawn}的名称仅在撤回存档中保留`
            : '')
        + `; the rest are scored anonymously and still ranked.${daggerNote(d.matrix)}`,
    chart: heatmap(cells, shown.map(rowLabel), cols.map(c => short.get(c)),
      { width: 1100, cellH: 20, labelW: 170, unit: 'score', colInfo }),
    table: tableView(['person', ...cols],
      d.matrix.map(r => [rowLabel(r), ...r.scores.map(score)])),
  })]));

  /* ---------- 2. the cut ---------- */

  const meters = h('div', {});
  for (const c of d.cuts.filter(x => x.nonzero > 0).sort((a, b) => b.ge_half - a.ge_half)) {
    meters.appendChild(meter({
      value: c.ge_half,
      max: d.ranked,
      label: `${c.column} — ${c.ge_half} of ${d.ranked} people reach 0.5 `
           + `（本栏最高分：${score(c.max)}）`,
    }));
  }

  const specific = d.cuts.filter(c => d.claim_columns.includes(c.column) && c.nonzero > 0);
  const reaching = specific.filter(c => c.ge_half > 0).length;
  const specificLine = !specific.length ? ''
    : reaching === 0
      ? `None of the ${specific.length} columns that name a specific relationship reaches 0.5 here.`
      : `${reaching} of the ${specific.length} columns that name a specific relationship reach 0.5 here.`;
  root.appendChild(grid([
    figure({
      title: `在${d.head}上达到或高于 iKnow 0.5 折扣的人 `,
      note: `被得分的人所属的频段。 0.5 的切割是 iKnow 的；商店不适用任何折扣 `
          + `自己的。位于其或上方的条带突出显示，其余部分呈灰色。排名将你排除在外。`,
      chart: bars(d.bands.map(b => ({
        label: b.band,
        value: b.n,
        meta: "人",
        color: b.above_cut ? 'var(--series-1)' : 'var(--text-muted)',
      })), { labelW: 130, rowH: 32, unit: " 人" }),
      table: tableView(['band', 'people', "份额排名"],
        d.bands.map(b => [b.band, b.n, pct(b.n, d.ranked)])),
    }),
    figure({
      title: "iKnow 的 0.5 削减落在每一个曾经发射过的列上",
      note: `每根活柱一米，全部针对相同的分母：${d.ranked}排名 `
          + `people. ${specificLine}`,
      chart: meters,
      table: tableView(['column', "零以上人", "人0.5以上", "最高分"],
        d.cuts.map(c => [c.column, c.nonzero, c.ge_half, score(c.max)])),
    }),
  ]));

  /* ---------- 3. the named claims ---------- */

  const multi = d.claim_people.filter(p => p.n_labels > 1).length;

  root.appendChild(grid([figure({
    wide: true,
    title: "关系列将一个人的得分高于零",
    note: `列中命名特定关系的每个非零单元格：${d.claims.length}  `
        + `声称超过${d.claim_people.length}人。酒吧不是信心——而是如何 `
        + `许多关系列对该人的评分都高于零。${multi}的 `
        + ` ${d.claim_people.length}不止一个。 `
        + (d.rollup_labels.length
            ? `${d.rollup_labels.join(', ')} equal${d.rollup_labels.length === 1 ? 's' : ''} the sum `
              + `。这是在这台 Mac 上测量的算术，而不是 `
              + `关于商店如何计算它们的声明：很少有人得分，很少有人得分 `
              + `分值不同，巧合即可相加。 `
              + ` ${d.rollup_labels.length === 1 ? "是" : "他们是"}在表中标记为 `
              + `从未掉落。 `
            : '')
        + `所有者自己的行被排除。${daggerNote(d.claim_people)} `,
    chart: bars(d.claim_people.map(p => ({
      label: person(p),
      value: p.n_labels,
      meta: "此人的关系列大于零",
    })), { labelW: 210, rowH: 30, unit: " 标签", valueFmt: v => String(v) }),
    table: tableView(['relationship', 'person', 'score', "其他列的精确总和",
                      "相同的列", "可触及手柄", "照片人脸集群"],
      d.claims.map(c => [c.label, dagger(c.name, c.name_withdrawn) || 'unnamed', score(c.score), yes(c.rollup),
                         c.twins.join(', ') || '—', yesFrom(c.reachable, c, 'reachable'),
                         yesFrom(c.face, c, 'face')])),
  })]));

  /* ---------- 4. the convergence ---------- */

  const cv = d.convergence;
  const checkKeys = cv.checks.map(c => c.key);
  const twinLine = cv.twin && cv.twin.length
    ? `其值逐行相同，与 `
      + ` ${cv.twin.join(' and ')}列${cv.twin.length > 1 ? 's' : ''}跨所有${d.total}行。 `
    : '';

  root.appendChild(grid([figure({
    wide: true,
    title: cv.focus
      ? `${cv.focus}列，位于 iKnow 支票旁边`
      : "具体列，在 iKnow 的检查旁边",
    note: (cv.focus
        ? `${cv.focus}栏目在${score(cv.focus_max)}处达到顶峰，人员为${cv.focus_nonzero} `
          + `处于该值。${twinLine} `
        : '')
      + `iKnow 的检查是单独的测试。每个条形都计算有多少个 `
      + ` ${cv.checks.length}检查该人是否通过： `
      + `${cv.checks.map(c => c.label).join('; ')}. The group the store holds as an entity has `
      + ` ${cv.group_size}成员，Family-Sharing 圈子为${cv.circle_tokens}共享 `
      + `token${cv.circle_tokens === 1 ? '' : 's'}, `
      + `和联系人排名是从${cv.volume_people}的人中抽取的，其手柄解析 `
      + `into the communication log. ${allPassLine(cv)}${daggerNote(cv.rows)}`,
    chart: bars(cv.rows.map(r => ({
      label: person(r),
      value: r.n,
      meta: `of ${cv.checks.length} iKnow checks`
          + (r.n_archived ? `, ${r.n_archived} of them only in the retraction archive` : ''),
    })), { labelW: 210, rowH: 32, emphasis: 0, unit: " 检查", valueFmt: v => String(v) }),
    table: tableView(
      ['person', cv.focus ? `${cv.focus} score` : "索赔分数", d.head, 'interactions',
       ...cv.checks.map(c => c.label)],
      cv.rows.map(r => [dagger(r.name, r.name_withdrawn) || 'unnamed', score(r.score), score(r.head),
                        compact(r.interactions), ...checkKeys.map(k => yesFrom(r.checks[k], r, k))])),
  })]));

  /* ---------- 5. independence, copied columns, unused columns ---------- */

  const hypMeters = h('div', {});
  for (const hy of d.structure.hypotheses) {
    hypMeters.appendChild(meter({
      value: hy.violations,
      max: hy.total,
      label: `${hy.lhs} = ${hy.terms.join(' + ')} — fails on ${hy.violations} of ${hy.total} rows`
           + (hy.lhs_below_sum
               ? `, and on ${hy.lhs_below_sum} of them the head comes out BELOW its own parts`
               : ''),
    }));
  }

  root.appendChild(grid([
    figure({
      title: "旁边的列的宽头总和是多少？",
      note: `如果宽头是特定列的汇总，则每个列将等于它们的总和。 `
          + `每个分解都针对每一行进行测试；仪表显示故障的频率。 `
          + (d.structure.hypotheses.some(hy => hy.lhs_below_sum > 0)
              ? `在某些行中，头部低于其包含的部分，这是任何求和都无法做到的。 `
              : '')
          + `当分解失败时，在其零件中添加一个头会重复计算。确切的总和 `
          + `持有是通过搜索最多三个活动列的每个组合来找到的；他们是 `
          + `列于下面板。`,
      chart: hypMeters,
      table: tableView(["测试分解", "行已测试", "失败的行",
                        "行的头部低于总和"],
        d.structure.hypotheses.map(hy =>
          [`${hy.lhs} = ${hy.terms.join(' + ')}`, hy.total, hy.violations, hy.lhs_below_sum])),
    }),
    figure({
      title: "每列实际容纳的内容",
      note: `所有${d.total}行中每列的数量。 `
          + (d.empty_columns.length
              ? ` ${d.empty_columns.join(', ')}没有画条：这台 Mac 上没有人有分数； `
                + `列存在于架构中。 `
              : '')
          + `其值向量逐行相同的列： `
          + (d.structure.identical.length
              ? d.structure.identical.map(k => k.join(' = ')).join('; ')
              : 'none') + `.`,
      chart: bars(d.columns.map(c => ({
        label: c.name,
        value: c.nonzero,
        meta: c.empty ? "从未在此设备上使用过" : "人得分在零以上",
      })), {
        labelW: 150, rowH: 26,
        valueFmt: v => (v === 0 ? "没用过" : compact(v) + ' people'),
      }),
      table: tableView(['column', "零以上人", "等于或高于 0.5", 'highest',
                        "不同的非零值", "等同于", "的精确总和"],
        d.columns.map(c => {
          const klass = d.structure.identical.find(k => k.includes(c.name)) || [];
          const ident = d.structure.identities.filter(i => i.target === c.name);
          return [c.name, c.nonzero, c.ge_half, score(c.max), c.distinct_nonzero,
                  klass.filter(x => x !== c.name).join(', ') || '—',
                  ident.map(i => i.terms.join(' + ')).join('  |  ') || '—'];
        })),
    }),
  ]));

  /* ---------- 6. quantisation ---------- */

  const ladder = d.quantisation.ladder.slice(0, 12);
  const covered = ladder.reduce((s, r) => s + r.n, 0);

  root.appendChild(grid([figure({
    title: `分数取${d.quantisation.distinct}不同的非零值`,
    note: `表中的每个非零单元格，按其精确值分组。顶部${ladder.length}  `
        + `values account for ${covered} of the ${d.quantisation.nonzero_cells} non-zero cells `
        + `（${pct(covered, d.quantisation.nonzero_cells)}）；整个表仅使用 `
        + ` ${d.quantisation.distinct}不同的非零值 `
        + ` ${compact(d.quantisation.cells)}电池。高条是许多人重复的一个价值观， `
        + `可能是分类器在没有什么可继续进行的情况下给出的结果。不应读取此处的值 `
        + `表示概率，较低的概率不表示拒绝。显示的是 `
        + `顶部${ladder.length}；该表列出了每个值。`,
    chart: bars(ladder.map(r => ({ label: score(r.value), value: r.n, meta: "细胞在此值" })),
      { labelW: 110, rowH: 26, unit: " 细胞" }),
    table: tableView(['value', 'cells', "非零单元格份额"],
      d.quantisation.ladder.map(r => [score(r.value), r.n, pct(r.n, d.quantisation.nonzero_cells)])),
  })]));

  /* ---------- 7. the evidence ledger ---------- */

  if (d.evidence.length) {
    const gaps = d.evidence
      .filter(e => e.evaluated > e.true)
      .sort((a, b) => (b.evaluated - b.true) - (a.evaluated - a.true));
    const widest = gaps[0];
    const evRows = d.evidence.reduce((n, e) => n + e.evaluated, 0);
    const evTrue = d.evidence.reduce((n, e) => n + e.true, 0);
    const fixedRatio = x => (x >= 10 ? String(Math.round(x)) : x.toFixed(1));

    root.appendChild(grid([
      figure({
        title: "标记者实际查看了哪些观察事实",
        note: `特征存储为每个标记者提出的问题保留一行，并且 `
            + `answer is a binary property-list blob, decoded here at request time. A row means the `
            + `问题被问到了——仅此而已。 `
            + ` ${d.coverage.evaluated}的${d.coverage.scored}得分人经历了这个 `
            + `全部通过，整个问题集的长度为${d.evidence.length}项： `
            + `${d.evidence.map(e => e.fact).join(', ')}. The shipped model takes other inputs too, so `
            + `this list is not the whole basis for a score.`,
        chart: bars(d.evidence.map(e => ({
          label: e.fact, value: e.evaluated, meta: "人",
        })), { labelW: 190, rowH: 28, unit: " 人" }),
        table: tableView(["观察到的事实", "人评价", "回归真", "假回来了",
                          "答案值"],
          d.evidence.map(e => [e.fact, e.evaluated, e.true, e.false,
                               e.values.map(v => `${v.value} × ${v.n}`).join(', ')])),
      }),
      figure({
        title: "有多少个答案是肯定的",
        note: `相同的分类账只计算返回正确的答案。 `
            + (widest
                ? `差距最宽的是${widest.fact}，问了${widest.evaluated}的人和 `
                  + `适用于${widest.true}。 `
                : '')
            + (evTrue > 0
                ? `计算行而不是答案将计算${fixedRatio(evRows / evTrue)}倍的事实。 `
                : `没有一个答案是正确的。 `)
            + `答案是类别而不是是/否的事实带有 `
            + `opaque knowledge-base identifier; they count as answered here and their values are `
            + `in the table above.`,
        chart: bars(d.evidence.filter(e => e.true > 0).sort((a, b) => b.true - a.true).map(e => ({
          label: e.fact, value: e.true, meta: "人事实如此",
        })), { labelW: 190, rowH: 28, unit: " 人" }),
        table: tableView(["观察到的事实", 'evaluated', 'true', "真实分享"],
          d.evidence.map(e => [e.fact, e.evaluated, e.true, pct(e.true, e.evaluated)])),
      }),
    ]));
  } else {
    root.appendChild(grid([figure({
      title: "标记者实际查看了哪些观察事实",
      note: "功能存储在此设备上没有任何内容，因此分数背后的证据 "
          + "在这里无法重建。分数本身仍然无法解释。",
      chart: h('div', { class: 'empty', text: "此快照中没有捕获任何证据行" }),
    })]));
  }

  /* ---------- 8. how deep it goes ---------- */

  const prof = d.coverage.profiled || { people: 0, features: 0 };

  root.appendChild(grid([figure({
    title: "建模实际有多深",
    note: `同一台机器上的三个人口。每个人都会得到一个分数。子集得到 `
        + `离散事实传递。一小群人获得完整的行为概况—— `
        + `${prof.features} features per person. `
        + ` ${d.coverage.expired_only}指向不再存在的实体 `
        + `实时图：分数还在，实体不在。`,
    chart: bars([
      { label: "带有关系分数", value: d.coverage.scored, meta: "人" },
      { label: "解析为实时图形实体", value: d.coverage.in_graph, meta: "人" },
      { label: "解析为实时图表中的名称", value: d.coverage.named, meta: "人" },
      ...(d.coverage.named_withdrawn
        ? [{ label: "仅在撤回档案中命名", value: d.coverage.named_withdrawn, meta: "人" }]
        : []),
      { label: "通过事实通行证", value: d.coverage.evaluated, meta: "人" },
      { label: "具有完整的行为特征", value: prof.people, meta: "人" },
    ], { labelW: 230, rowH: 30, unit: " 人" }),
    table: tableView(['population', 'people', "得分份额"], [
      ["带有关系分数", d.coverage.scored, pct(d.coverage.scored, d.coverage.scored)],
      ["解析为实时图形实体", d.coverage.in_graph, pct(d.coverage.in_graph, d.coverage.scored)],
      ["仅存在于撤回的事实中", d.coverage.expired_only, pct(d.coverage.expired_only, d.coverage.scored)],
      ["解析为实时图表中的名称", d.coverage.named, pct(d.coverage.named, d.coverage.scored)],
      ...(d.coverage.named_withdrawn
        ? [["仅在撤回档案中命名", d.coverage.named_withdrawn,
            pct(d.coverage.named_withdrawn, d.coverage.scored)]]
        : []),
      ["经历了离散事实传递", d.coverage.evaluated, pct(d.coverage.evaluated, d.coverage.scored)],
      [`具有所有${prof.features}行为特征`, prof.people, pct(prof.people, d.coverage.scored)],
    ]),
  })]));
}
