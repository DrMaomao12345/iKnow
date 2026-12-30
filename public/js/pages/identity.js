import { chartLabel } from '../chart-labels.js';
/* identity.js — the join table, and how sparse it actually is.
 *
 * Every number on this page is computed by /api/identity at request time from
 * the live stores.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, heatmap, stackedBar, hero, meter, legend,
         tableView, full, pct, day, SERIES } from '../viz.js';

export const meta = {
  id: 'identity',
  nav: "身份关联",
  group: "系统记录",
  kicker: "身份识别",
  title: "图谱如何把不同来源的记录关联起来？",
  blurb: "图谱主要通过「同一对象」谓词，把人物关联到通讯录、照片、联系方式或应用中的记录。",
};

/* ---------- small local helpers ---------- */

const pill = (text, cls) => h('span', { class: 'pill' + (cls ? ' pill-' + cls : ''), text });

const note = text => h('p', { class: 'card-note', text });

/** English plurals, so counted prose reads correctly whatever the data says. */
const s = n => (n === 1 ? '' : 's');
const entities = n => (n === 1 ? 'entity' : 'entities');
const peopleOf = n => `${full(n)} ${n === 1 ? 'person' : 'people'}`;

const callout = (title, body, tone) =>
  h('div', { class: 'callout' + (tone ? ' callout-' + tone : '') }, [
    h('div', { class: 'callout-icon', text: '!' }),
    h('div', {}, [h('h4', { text: title }), h('p', { text: body })]),
  ]);

/** A handle is a real phone number or mail address. Masked unless asked for. */
function mask(value, kind) {
  if (!value) return '—';
  if (kind === 'mail') {
    const at = value.lastIndexOf('@');
    if (at < 1) return value.slice(0, 1) + '…';
    return value.slice(0, 1) + '…' + value.slice(at);
  }
  const keep = value.slice(-2);
  return value.slice(0, 1) + '…'.repeat(3) + keep;
}

/* ---------- the person drawer ---------- */

let drawerEl = null;

function closeDrawer() {
  if (drawerEl) { drawerEl.remove(); drawerEl = null; }
}

function drawerShell() {
  closeDrawer();
  const back = h('div');
  Object.assign(back.style, {
    position: 'fixed', inset: '0', background: 'rgba(0,0,0,0.35)', zIndex: '80',
  });
  back.addEventListener('click', ev => { if (ev.target === back) closeDrawer(); });

  const panel = h('aside', { role: 'dialog', 'aria-label': "实体细节" });
  Object.assign(panel.style, {
    position: 'absolute', top: '0', right: '0', height: '100%',
    width: 'min(560px, 94vw)', overflowY: 'auto', padding: '20px 22px 48px',
    background: 'var(--surface-1)', borderLeft: '1px solid var(--border-strong)',
  });

  const close = h('button', { class: 'ghost', type: 'button', text: "关闭", onclick: closeDrawer });
  Object.assign(close.style, { float: 'right' });
  panel.appendChild(close);

  const body = h('div');
  panel.appendChild(body);
  back.appendChild(panel);
  document.body.appendChild(back);
  drawerEl = back;

  const onKey = ev => { if (ev.key === 'Escape') { closeDrawer(); removeEventListener('keydown', onKey); } };
  addEventListener('keydown', onKey);
  return body;
}

function factCard(f) {
  const box = h('div', { class: 'card' });
  box.style.padding = '12px 14px';
  box.style.marginBottom = '8px';
  const head = h('div', { class: 'card-head' });
  head.appendChild(h('h3', { text: chartLabel(f.statement_class_label || f.label) }));
  head.appendChild(h('span', { class: 'muted mono', text: f.predicate }));
  box.appendChild(head);

  if (f.statement_class_label) box.appendChild(note(f.label));

  if (!f.facets.length) {
    box.appendChild(h('div', { class: 'mono', text: f.object_label || f.entity_name || f.object || '—' }));
  } else {
    const rows = f.facets.map(x => [
      x.label || x.facet,
      x.object_label || x.name || x.object || '—',
      x.decoded && x.decoded.kind !== 'literal' ? x.decoded.kind : '',
    ]);
    box.appendChild(tableView(['facet', 'value', 'kind'], rows));
  }

  const foot = h('div', { class: 'muted' });
  foot.style.marginTop = '6px';
  foot.appendChild(h('span', { text: `置信度${full(f.confidence)} ` }));
  if (f.sources.length) foot.appendChild(h('span', { text: ' · ' + f.sources.join(', ') }));
  if (f.timestamp) foot.appendChild(h('span', { text: ' · written ' + day(f.timestamp) }));
  box.appendChild(foot);
  return box;
}

async function openPerson(id) {
  const body = drawerShell();
  body.appendChild(h('div', { class: 'loading', text: "正在读取数据库…" }));
  let d;
  try {
    d = await api('person', { id });
  } catch (err) {
    body.textContent = '';
    body.appendChild(h('div', { class: 'error', text: String(err.message || err) }));
    return;
  }
  body.textContent = '';

  if (!d.found) {
    body.appendChild(h('div', { class: 'empty', text: d.reason || "这里什么都没有" }));
    return;
  }

  body.appendChild(h('div', { class: 'view-kicker', text: chartLabel(d.class_label || 'entity') }));
  body.appendChild(h('h2', { text: d.name || "该实体没有名字" }));
  const tags = h('div');
  tags.style.margin = '6px 0 14px';
  if (d.is_owner) tags.appendChild(pill("设备所有者"));
  tags.appendChild(pill(`${d.fact_count} facts`));
  tags.appendChild(pill(` ${d.referrers.length}入站参考号${d.referrers.length === 1 ? '' : 's'} `));
  if (d.expired_facts) tags.appendChild(pill(` ${d.expired_facts}撤回事实`, 'warning'));
  body.appendChild(tags);
  body.appendChild(h('div', { class: 'mono muted', text: '实体 ' + d.id }));

  /* namespaces it resolves into */
  body.appendChild(h('h3', { text: "解析为" }));
  if (!d.namespaces.length) {
    body.appendChild(h('div', { class: 'empty', text: "无外部命名空间 - 该实体仅存在于图形内部" }));
  } else {
    body.appendChild(tableView(
      ['namespace', "它的名字是什么", "决心", 'via'],
      d.namespaces.map(n => [
        n.ns,
        n.note,
        n.resolves ? n.resolves.store : "无法从此数据副本中解析",
        n.resolves ? n.resolves.how : '—',
      ]),
    ));
  }

  /* aliases */
  body.appendChild(h('h3', { text: "图表存储的名称变体" }));
  if (!d.aliases.length) {
    body.appendChild(h('div', { class: 'empty', text: "无别名声明" }));
  } else {
    body.appendChild(tableView(
      ['alias', 'provenance', 'confidence'],
      d.aliases.map(a => [a.alias || '—', a.provenance || '—', full(a.confidence)]),
    ));
  }

  /* inbound edges */
  body.appendChild(h('h3', { text: "指的是什么" }));
  if (!d.referrer_summary.length) {
    body.appendChild(h('div', { class: 'empty', text: "活动层中没有任何内容引用该实体" }));
  } else {
    body.appendChild(tableView(
      ['edge', 'layer', 'count'],
      d.referrer_summary.map(r => [r.label, r.layer, full(r.edges)]),
    ));
    if (d.expired_references) {
      body.appendChild(note(` ${d.expired_references}进一步的参考位于撤回记录层中。`));
    }
  }

  /* the facts */
  body.appendChild(h('h3', { text: "该实体所承载的每一个事实" }));
  for (const f of d.facts) body.appendChild(factCard(f));
}

const openable = (text, id) =>
  h('button', { class: 'ghost', type: 'button', text, onclick: () => openPerson(id) });

/* ---------- the page ---------- */

export async function render(root) {
  const d = await api('identity');
  const { census, funnel, fanout, contacts, photos, calendar, handles, rollup, apps, reach } = d;

  /* ---- 1. the headline correction ---- */

  root.appendChild(hero({
    value: fanout.multi,
    label: `of ${full(fanout.people)} person entities carry references into two or more identity namespaces`,
    detail: ` ${pct(fanout.multi, fanout.people)}。${full(fanout.single)}恰好降落在一个 ` +
            `目录和${full(fanout.event_only)}根本不在任何人目录中 - 它们仅携带事件引用， ` +
            `命名会议而不是人类。`,
  }));

  const glossOf = ns => (census.rows.find(r => r.ns === ns) || {}).note || '';
  const singles = fanout.combos.filter(c => c.degree <= 1);
  const split = h('div', { class: 'grid' });
  for (const c of singles) {
    split.appendChild(statTile({
      label: c.event_only ? "会议座位，仅此而已" : `${c.key} only`,
      value: c.people,
      sub: c.event_only
        ? "通过事件参考进行识别，任何地方都没有人员记录"
        : ` ${pct(c.people, fanout.people)}人实体`,
    }));
  }
  split.appendChild(statTile({
    label: "两个或多个命名空间",
    value: fanout.multi,
    sub: "引用两个或多个命名空间的人员实体",
  }));
  root.appendChild(split);

  root.appendChild(callout(
    "图表将一个人跨数据库融合的程度有多远",
    `一个实体可以携带联系人 ID、电话和邮件句柄、 ` +
    `Photos 面对集群、日历座位和已安装的应用程序并排。 ` +
    `类似的实体存在 -${full(fanout.multi)}或${full(fanout.people)}存在。另一个${full(fanout.people - fanout.multi)}  ` +
    `恰好携带其中一个，或者只携带一个会议席位。此页面以登陆多家数据库的产品开头。`,
    'warning'));

  // stackedBar tops out at six segments: keep the five largest single-namespace
  // buckets, fold any remainder into one, and always show the multi bucket.
  const keep = singles.slice(0, 5);
  const folded = singles.slice(5).reduce((n, c) => n + c.people, 0);
  const segs = keep.map((c, i) => ({
    label: c.event_only ? "事件仅供参考" : c.key + ' only',
    value: c.people, color: SERIES(i),
  }));
  if (folded) segs.push({ label: "其他单一命名空间", value: folded, color: SERIES(segs.length) });
  segs.push({ label: "两个以上", value: fanout.multi, color: SERIES(segs.length) });
  root.appendChild(figure({
    title: "每个人实体实际着陆的地方",
    note: ` ${full(fanout.people)}人员实体，按它们解析到的人员命名命名空间集进行分组。 ` +
          `接触参考和面簇在${peopleOf((fanout.overlap.find(o => o.a === 'cnContact' && o.b === 'phPerson') || { people: 0 }).people)}上重叠。 ` +
          `​​ 事件范围的引用（日历或邮件建议席位）单独计数，因为它们命名的是会议，而不是人员。 ` +
          `命名空间：${fanout.namespaces.map(n => `${n} is ${glossOf(n)}`).join('; ')}。`,
    legend: legend(segs.map(s => ({ label: s.label, color: s.color })), 'rect'),
    chart: stackedBar(segs),
    table: tableView(
      ["命名空间组合", 'people', 'share', "命名空间"],
      fanout.combos.map(c => [c.key, full(c.people), pct(c.people, fanout.people), c.degree]),
    ),
  }));

  /* ---- 2. the few fully-resolved people ---- */

  const multi = fanout.rows.filter(r => r.degree >= 2);
  const multiCard = h('section', { class: 'card card-wide' });
  multiCard.appendChild(h('header', { class: 'card-head' }, [
    h('h3', { text: "加入的人实际上融合了" }),
    h('span', { class: 'muted', text: `${full(multi.length)} of ${full(fanout.people)}` }),
  ]));
  multiCard.appendChild(note(
    "这些实体是联系人卡片、人脸簇、家庭圈子或意图记录在一个节点上相遇的实体。 " +
    "打开一个即可查看其全部情况。"));
  const list = h('div', { class: 'grid' });
  for (const r of multi) {
    const card = h('div', { class: 'stat stat-click' });
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    const go = () => openPerson(r.id);
    card.addEventListener('click', go);
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    card.appendChild(h('div', { class: 'stat-label', text: r.is_owner ? "设备所有者" : "人实体" }));
    card.appendChild(h('div', { class: 'stat-value', text: r.name || 'unnamed' }));
    const tagRow = h('div');
    tagRow.style.margin = '6px 0';
    for (const ns of r.namespaces) tagRow.appendChild(pill(ns));
    for (const ns of r.event_namespaces) tagRow.appendChild(pill(ns));
    card.appendChild(tagRow);
    card.appendChild(h('div', { class: 'stat-sub',
      text: ` ${full(r.degree)}身份命名空间 ·${full(r.handles)}句柄 ·${full(r.events)}事件受邀参加` }));
    list.appendChild(card);
  }
  multiCard.appendChild(list);
  root.appendChild(multiCard);

  /* ---- 3. the census ---- */

  const ext = census.rows.filter(r => r.external);
  const int = census.rows.filter(r => !r.external);
  root.appendChild(figure({
    title: "图表可以连接到什么",
    wide: true,
    note: ` ${full(census.namespaced)}跨所有四个层中的${full(census.objects)}对象的命名空间引用。 ` +
          `命名空间由值开头的允许列表决定，而不是通过冒号分割： ` +
          ` ${full(census.colon_but_literal)}对象包含冒号并且不是引用 - 日历散文、序列化日期、 ` +
          `标识符字符串。条形显示出现次数；该表添加了不同的引用以及携带它们的实体。`,
    chart: bars(census.rows.map(r => ({
      label: r.ns, value: r.occurrences, meta: `${r.kind} · ${full(r.distinct_refs)} distinct`,
      color: r.external ? 'var(--series-1)' : 'var(--text-muted)',
    })), { labelW: 140 }),
    legend: legend([
      { label: "指向另一家数据库", color: 'var(--series-1)' },
      { label: "留在图内（边、URI、枚举）", color: 'var(--text-muted)' },
    ], 'rect'),
    table: tableView(
      ['namespace', "它的名字是什么", 'occurrences', "独特参考", 'entities', 'live', 'retracted'],
      census.rows.map(r => [r.ns, r.note, full(r.occurrences), full(r.distinct_refs),
                            full(r.entities), full(r.live), full(r.expired)]),
    ),
  }));

  const layerNames = census.layers.map(l => l.layer);
  const cells = [];
  for (const r of census.rows) {
    for (const [layer, n] of Object.entries(r.layers)) cells.push({ row: r.ns, col: layer, value: n });
  }
  root.appendChild(figure({
    title: "每个命名空间位于哪一层",
    note: `接触和面簇参考仅存在于稳定层中；日历参考文献已收回 ` +
          `也是分层的，因此一些连接表面描述了图已经撤回的事实。`,
    chart: heatmap(cells, census.rows.map(r => r.ns), layerNames, { labelW: 140, unit: "出现次数" }),
    table: tableView(['namespace', ...layerNames],
      census.rows.map(r => [r.ns, ...layerNames.map(l => full(r.layers[l] || 0))])),
  }));

  /* ---- 4. one predicate ---- */

  const funnelRows = funnel.rows.slice();
  root.appendChild(figure({
    title: funnel.exceptions.length
      ? `几乎每个跨存储引用都流经一个谓词，${full(funnel.exceptions.length)}例外${funnel.exceptions.length === 1 ? '' : 's'} `
      : "每个跨存储引用都流经一个谓词",
    note: `${full(funnel.main_occurrences)} of ${full(funnel.occurrences)} references into other stores are carried by ` +
          `${funnel.main_predicate} "${funnel.main_label}". ` +
          (funnel.exceptions.length
            ? `测量异常：${funnel.exceptions.map(e => ` ${full(e.occurrences)}${e.ns}${e.predicate}“${e.label}”上的参考`).join(', ')}。 `
            : "没有发现异常。 ") +
          `${funnel.single_predicate_namespaces} of ${funnel.namespaces} namespaces use one predicate and nothing else. ` +
          (funnel.exceptions.length ? '' : `一个 WHERE 子句就是整个连接表面。 `) +
          `（内部${full(funnel.internal_occurrences)}引用 — 实体到实体的边、URI 和关联枚举 — ` +
          `分布在${funnel.internal_predicates}谓词中，这使得单谓词结果有意义。）`,
    chart: bars(ext.map(r => ({
      label: r.ns, value: r.occurrences,
      meta: (funnel.rows.filter(x => x.ns === r.ns).map(x => x.predicate).join(', ')),
    })), { labelW: 140 }),
    table: tableView(
      ['namespace', 'predicate', 'label', 'facet', 'occurrences'],
      funnelRows.map(r => [r.ns, r.predicate, r.label, r.facet_label || r.facet || '—', full(r.occurrences)]),
    ),
  }));

  /* ---- 5. contacts ---- */

  const cSeg = [];
  for (const f of contacts.forms) {
    for (const p of f.paths) {
      cSeg.push({ label: `${f.form} → ${p.path}`, value: p.values, color: SERIES(cSeg.length) });
    }
  }
  const unresolvedRows = contacts.rows.filter(r => !r.resolved);
  const unresolvedEntities = new Set(unresolvedRows.flatMap(r => r.entities)).size;
  const unresolved = contacts.values - contacts.matched;
  if (unresolved > 0) cSeg.push({ label: "未解决", value: unresolved, color: 'var(--text-muted)' });

  root.appendChild(figure({
    title: "联系人参考，与真实地址簿匹配",
    wide: true,
    note: ` ${full(contacts.matched)}或${full(contacts.values)}不同的触点参考 (${pct(contacts.matched, contacts.values)}) ` +
          `解析为此数据副本中提供的地址簿文件中的一张卡片，涵盖 ` +
          ` ${full(contacts.entities_matched)}${full(contacts.entities)}图实体。 ` +
          (contacts.forms.length > 1
            ? `它们采用${full(contacts.forms.length)}值形式 (${contacts.forms.map(f => f.form).join(', ')})， ` +
              `每个都有自己的连接路径：后缀形式匹配记录自己的唯一 id，裸形式匹配链接 id ` +
              `将地址簿文件中的卡片统一起来。 `
            : contacts.forms.length === 1 ? `它们都采用一种值形式 (${contacts.forms[0].form})。 ` : '') +
          `后缀是存储密钥的一部分，因此 iKnow 连接完整值。 ` +
          (unresolvedRows.length
            ? `未解决：${full(unresolvedRows.length)}或${full(contacts.values)}，所有这些都是 ` +
              ` ${[...new Set(unresolvedRows.map(r => r.form))].join(' / ')}形式，由${full(unresolvedEntities)}携带  ` +
              ` ${entities(unresolvedEntities)}— 图表指向 iKnow 在地址簿中未找到的卡片。`
            : "每个参考都解析。"),
    legend: legend(cSeg.map(s => ({ label: s.label, color: s.color })), 'rect'),
    chart: stackedBar(cSeg),
    table: tableView(
      ["值表", "不同值的数量", 'resolved', 'rate', "加入路径"],
      contacts.forms.map(f => [f.form, full(f.values), full(f.matched), pct(f.matched, f.values),
                               f.paths.map(p => `${p.path} (${full(p.values)})`).join(', ') || '—']),
    ),
  }));

  root.appendChild(figure({
    title: "引用位于哪个地址簿文件中",
    note: ` ${full(contacts.card_files.length)}地址簿文件包含在此数据副本中，并且 ` +
          ` ${full(contacts.card_files.filter(b => b.person_cards).length)}其中持有真人卡。每场比赛都落入 ` +
          `那些；其他人则没有贡献。原始记录计数由同步存根主导，并且没有说明有多少 ` +
          `人一档。`,
    chart: bars(contacts.card_files.map(b => ({
      label: b.file.split('-')[0], value: b.matches, meta: ` ${full(b.person_cards)}人卡`,
    })), { labelW: 110 }),
    table: tableView(["地址簿文件", 'records', "人卡", "匹配参考"],
      contacts.card_files.map(b => [b.file, full(b.records), full(b.person_cards), full(b.matches)])),
  }));

  /* ---- 6. the two corrections ---- */

  const corr = h('div', { class: 'grid' });

  const ph = h('section', { class: 'card' });
  ph.appendChild(h('header', { class: 'card-head' }, [
    h('h3', { text: "人脸簇引用是纯文本，而不是摘要" }),
  ]));
  ph.appendChild(note(
    `此处测量：所有${full(photos.values)}值共用一个 ` +
    `长度，其中${full(photos.uuid_shaped)}以普通 UUID 开头，其余部分是常量库范围后缀。 ` +
    ` ${photos.decodes_as_32_byte_hash === 0 ? 'None' : full(photos.decodes_as_32_byte_hash)}在严格的 base64 下解码为 32 字节值 — ` +
    `它们是具有固定形状的明文标识符，而不是摘要。 ` +
    `${full(photos.resolved)} of ${full(photos.values)} match a person row in the Photos library on this machine ` +
    `（总共存在${full(photos.photos_person_rows)}簇）。`));
  ph.appendChild(meter({ value: photos.resolved, max: photos.values, label: "面部参考" }));
  ph.appendChild(tableView(
    ['measurement', 'value'],
    [["独特参考", full(photos.values)],
     ["实体携带一台", full(photos.entities)],
     ["UUID形前缀", `${full(photos.uuid_shaped)} of ${full(photos.values)}`],
     ["不同值长度", photos.lengths.map(l => `${l.length} chars ×${full(l.values)}`).join(', ')],
     ["常数后缀", photos.suffixes.map(s => `${s.suffix} ×${full(s.values)}`).join(', ')],
     ["解码为 32 字节哈希", full(photos.decodes_as_32_byte_hash)],
     ["在照片中解析", `${full(photos.resolved)} of ${full(photos.values)}`],
     ["同级明文面", full(photos.sibling_plaintext_facet)]],
  ));
  corr.appendChild(ph);

  const ek = calendar.namespaces.find(n => n.ns === 'ekEvent');
  const sg = calendar.namespaces.find(n => n.ns === 'sgEvent');
  const ev = h('section', { class: 'card' });
  ev.appendChild(h('header', { class: 'card-head' }, [
    h('h3', { text: "日历代币，从日历数据库重新派生" }),
  ]));
  ev.appendChild(note(calendar.preimages === 0
    ? `日历数据库不存在于该数据副本中，因此构建 ` +
      `无法在这里进行测试 - 该小组报告缺席而不是匹配率。`
    : `哈希数据库合格 ` +
    `复合 — 日历存储的持久 ID、冒号、项目的唯一标识符 — 以及对摘要进行 Base64 编码 ` +
    `reproduces ${ek ? full(ek.resolved) : '0'} of ${ek ? full(ek.tokens) : '0'} tokens against the ` +
    ` ${full(calendar.preimages)}日历项目。 ` +
    `应用于邮件建议命名空间的相同构造重现了${sg ? full(sg.resolved) : '0'} ` +
    ` ${sg ? full(sg.tokens) : '0'}- 该数据库确实不在这个数据副本中，这是一个有限的负面因素而不是失败。`));
  if (ek) ev.appendChild(meter({ value: ek.resolved, max: ek.tokens, label: "日历代币" }));
  ev.appendChild(tableView(
    ['namespace', "独特代币", 'resolved', 'live', 'retracted'],
    calendar.namespaces.map(n => [n.ns, full(n.tokens), `${full(n.resolved)} (${pct(n.resolved, n.tokens)})`,
                                  full(n.resolved_live), full(n.resolved_expired)]),
  ));
  corr.appendChild(ev);

  const ap = h('section', { class: 'card' });
  ap.appendChild(h('header', { class: 'card-head' }, [
    h('h3', { text: "代币方案，在数据库内经过验证" }),
  ]));
  ap.appendChild(note(
    `应用程序命名空间是受控实验，因为${full(apps.with_plaintext)}软件实体携带不透明 ` +
    `令牌和明文捆绑 ID 并排。重新散列明文可重现令牌 ` +
    ` ${full(apps.reproduced)}超出了${full(apps.with_plaintext)}的时间——无盐，没有秘密，每个标识符一次猜测。 ` +
    `这就是上面的日历测试所依赖的，这就是为什么“不透明令牌”不是隐私属性：它击败了 ` +
    `浏览，不猜测。${full(apps.entities - apps.with_plaintext)}实体携带一个令牌，旁边没有明文； ` +
    `这些可以通过相同的方式从捆绑 ID 的公共列表中恢复。`));
  ap.appendChild(meter({ value: apps.reproduced, max: apps.with_plaintext, label: "应用程序令牌从其明文复制" }));
  ap.appendChild(tableView(
    ['measurement', 'value'],
    [["实体", full(apps.entities)],
     ["也携带明文id", full(apps.with_plaintext)],
     ["独特代币", full(apps.distinct_tokens)],
     ["不同的明文 ID", full(apps.distinct_bundles)],
     ["通过重新散列再现", `${full(apps.reproduced)} of ${full(apps.with_plaintext)}`],
     ["填充物保留/剥离", `${full(apps.padding_kept)} / ${full(apps.padding_stripped)}`]],
  ));
  corr.appendChild(ap);
  root.appendChild(corr);

  root.appendChild(callout(
    "为什么可解决很重要",
    `命名空间是否不透明或可解析是整个问题：它决定是否 ` +
    `该文件的副本是哈希列表或照片库和日历的工作索引。面板 ` +
    `给出了每个的测量速率。`));

  /* ---- 7. the handle reverse index ---- */

  root.appendChild(figure({
    title: "触点通信标识符带有 Apple 存储的标签",
    note: ` ${full(handles.phone)}电话方面和${full(handles.mail)}邮件方面悬挂具体的联系信息 ` +
          `声明。用苹果哨兵语法包装的标签在这里被解开；显示自由文本和本地化标签 ` +
          `逐字记录，因为用户键入了它们。`,
    chart: bars(handles.labels.map(l => ({
      label: l.label, value: l.facets, meta: l.sentinel ? "苹果哨兵标签" : "自由文本/本地化",
    })), { labelW: 130 }),
    table: tableView(['label', 'origin', 'facets'],
      handles.labels.map(l => [l.label, l.sentinel ? "苹果哨兵" : "自由文本", full(l.facets)])),
  }));

  const CAP = 60;
  const idx = h('section', { class: 'card card-wide' });
  const idxHead = h('header', { class: 'card-head' });
  idxHead.appendChild(h('h3', { text: "通信标识符→人：反向索引" }));
  let revealed = false;
  const rowsBox = h('div');
  const paint = () => {
    rowsBox.textContent = '';
    rowsBox.appendChild(tableView(
      ['handle', 'kind', 'label', "决心", "也登陆", "断言者", ''],
      handles.rows.slice(0, CAP).map(r => [
        revealed ? r.value : mask(r.value, r.kind),
        r.kind,
        r.label || '—',
        (r.name || "未命名实体") + (r.is_owner ? " （车主）" : ''),
        r.namespaces.join(', ') || "没有别的",
        r.sources.join(', ') || '—',
        '',
      ]),
    ));
    // the last column becomes an open-drawer button per row
    const body = rowsBox.querySelector('tbody');
    handles.rows.slice(0, CAP).forEach((r, i) => {
      const cell = body.children[i].lastElementChild;
      cell.textContent = '';
      cell.appendChild(openable('open', r.id));
    });
  };
  const revealBtn = h('button', {
    class: 'ghost', type: 'button', text: "显露通信标识符",
    onclick: () => { revealed = !revealed; revealBtn.textContent = revealed ? "面罩通信标识符" : "显露通信标识符"; paint(); },
  });
  idxHead.appendChild(revealBtn);
  idx.appendChild(idxHead);
  idx.appendChild(note(
    ` ${full(handles.handles)}不同的句柄解析为${full(handles.people)}个人实体， ` +
    ` ${full(handles.named_people)}带有一个名字。${full(handles.shared_handles)}处理多个解析 ` +
    `实体——同一个人存储了两次。句柄会被遮盖，直到您询问为止；显示第一个${full(Math.min(CAP, handles.rows.length))}  ` +
    `of ${full(handles.rows.length)} rows.`));
  idx.appendChild(rowsBox);
  paint();
  root.appendChild(idx);

  const hp = d.handle_predicate;
  if (hp.rows_) {
    root.appendChild(callout(
      "名为句柄存储的谓词，不包含句柄",
      `nm_handleIdentifier carries ${full(hp.rows_)} rows across ${full(hp.entities)} entities and exactly ` +
      ` ${full(hp.distinct_values)}不同值${s(hp.distinct_values)}— ` +
      `${hp.values.map(v => `"${v.value}"`).join(', ')}. It is a field-name marker, not a phone book. ` +
      `可触及的通信标识符是上面的${full(handles.phone + handles.mail)}面；任何引用谓词的东西 ` +
      `行计数作为可拨值的计数是错误的。`,
      'warning'));
  }

  if (reach.available) {
    root.appendChild(figure({
      title: "通信标识符停止处",
      note: `相同的句柄，针对本机上的对话存储 chat.db 进行了外部测试。 ` +
            `${full(reach.chat_reached)} of ${full(reach.chat_handles)} conversation handles can be matched back to a person the ` +
            `看图就知道了。${full(reach.phone_exact)}电话值与对话句柄完全匹配；放宽比较 ` +
            `后九位达到${full(reach.phone_by_tail)}，与${full(reach.mail_exact)}邮件地址匹配。 ` +
            `连接键是精确的，因此计数仅取决于哪个处理两个存储共享。`,
      chart: meter({ value: reach.chat_reached, max: reach.chat_handles,
                     label: "chat.db 句柄可从图中到达" }),
      table: tableView(['measurement', 'value'],
        [["图手机值", full(reach.phone_values)],
         ["图邮件值", full(reach.mail_values)],
         ["句柄", full(reach.chat_handles)],
         ["手机匹配，准确", full(reach.phone_exact)],
         ["电话匹配，最后九位数字", full(reach.phone_by_tail)],
         ["邮件匹配，准确", full(reach.mail_exact)]]),
    }));
  } else {
    root.appendChild(figure({
      title: "通信标识符停止处",
      note: "chat.db 不存在于该数据副本中，因此无法在此处测量向外句柄连接。",
      chart: h('div', { class: 'empty', text: "此设备上没有对话存储" }),
    }));
  }

  /* ---- 8. contact-information rollup ---- */

  root.appendChild(figure({
    title: "图表中每人拥有多少个可达通信标识符",
    note: `${full(rollup.people)} of ${full(fanout.people)} person entities carry contact information at all ` +
          `(${pct(rollup.people, fanout.people)})，跨${full(rollup.phone_facets)}电话和 ` +
          ` ${full(rollup.mail_facets)}邮件方面。 ` +
          ` ${full((rollup.histogram.find(b => b.handles === 1) || { people: 0 }).people)}可以通过一种方式到达。`,
    chart: bars(rollup.histogram.map(b => ({
      label: ` ${b.handles}通信标识符${s(b.handles)} `, value: b.people, meta: "个人实体",
    })), { labelW: 110 }),
    table: tableView(["通信标识符固定", 'people', "具有联系信息的人员比例"],
      rollup.histogram.map(b => [b.handles, full(b.people), pct(b.people, rollup.people)])),
  }));

  const ROLL_CAP = 25;
  const rollCard = h('section', { class: 'card card-wide' });
  rollCard.appendChild(h('header', { class: 'card-head' }, [
    h('h3', { text: "联系信息汇总，最先联系到的" }),
    h('span', { class: 'muted', text: `top ${full(Math.min(ROLL_CAP, rollup.rows.length))} of ${full(rollup.rows.length)}` }),
  ]));
  rollCard.appendChild(note(
    "每人一行实体，带有任何联系信息，并带有打开的 Apple 标签和身份 " +
    "命名空间。仅计数 — 打开一行以查看其保存的值。"));
  const rollTable = tableView(
    ['person', 'phones', 'mails', 'statements', 'labels', "身份命名空间", ''],
    rollup.rows.slice(0, ROLL_CAP).map(r => [
      r.name || "未命名实体", full(r.phone), full(r.mail), full(r.statements),
      r.labels.join(', ') || '—', r.namespaces.join(', ') || 'none', '',
    ]),
  );
  rollCard.appendChild(rollTable);
  rollup.rows.slice(0, ROLL_CAP).forEach((r, i) => {
    const cell = rollTable.querySelector('tbody').children[i].lastElementChild;
    cell.textContent = '';
    cell.appendChild(openable('open', r.id));
  });
  root.appendChild(rollCard);

  /* ---- 9. the attendee footnote ---- */

  root.appendChild(figure({
    title: "日历受邀者如何决定其他数据库",
    note: ` ${full(fanout.attending)}个人实体被邀请参加至少一项活动。 ` +
          ` ${full(fanout.attendees_with_identity_ns)}其中还有 ` +
          ` ${fanout.attendees_with_identity_ns === 1 ? 'resolves' : 'resolve'}到另一家数据库的一个人记录； ` +
          `其余部分通过会议邀请上的电子邮件句柄被图表所知，仅此而已。 ` +
          `每个命名空间表显示了它们的着陆位置。`,
    chart: meter({ value: fanout.attendees_with_identity_ns, max: fanout.attending,
                   label: "日历与会者也解析到其他地方的个人记录" }),
    table: tableView(['namespace', "与会者也在那里解决", "该命名空间中的所有人"],
      fanout.attendee_resolution.map(r => [
        r.ns, full(r.people),
        full((fanout.namespace_totals.find(t => t.ns === r.ns) || { people: 0 }).people)])),
  }));

  root.appendChild(figure({
    title: "两个身份命名空间在一个人身上相遇的频率",
    note: "共享至少一个实体的每一对人员命名命名空间，以及它们共享多少个实体。 " +
          "这是此快照中的整个跨目录关联。",
    chart: bars(fanout.overlap.map(o => ({ label: `${o.a} ∩ ${o.b}`, value: o.people, meta: "人在两者" })),
                { labelW: 200 }),
    table: tableView(["命名空间对", "人在两者"],
      fanout.overlap.map(o => [`${o.a} ∩ ${o.b}`, full(o.people)])),
  }));
}
