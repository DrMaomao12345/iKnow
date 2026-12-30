/* overview.js — the store itself: what the file holds, and how far its joins reach.
 *
 * Order of argument, deliberately:
 *
 *   1. how much is in the file at all, and what it models, by entity type;
 *   2. two real rows expanded into every namespace they reach — the claim, made
 *      concrete rather than asserted;
 *   3. every namespace the store points into, and what each one was measured to
 *      resolve to;
 *   4. the correction: the join is real, and on this device it is also sparse.
 *
 * Nothing on this page is written down here. Every name, count, token and date
 * arrives from /api/overview, which counts it at the moment you load the page.
 */

import { api } from '../app.js';
import { h, figure, bars, stackedBar, hero, legend, tableView,
         full, pct, SERIES } from '../viz.js';

export const meta = {
  id: 'overview',
  nav: "数据库",
  group: "工作原理",
  kicker: "文件本身",
  title: "一个文件保存连接：联系人记录、句柄、人脸簇、家庭圈子、 "
       + "日历和安装的应用程序，解析为单个实体",
  blurb: "商店有哪些型号，按实体类型划分；两个真实的行扩展到它们的每个命名空间 "
       + "伸展范围，具有已存储的刻面和附加的信心；文件的每个命名空间 "
       + "指向此 Mac 上的源商店进行测试；以及身份加入的程度 "
       + "实际上达到了这个设备。所有内容均在您打开文件的那一刻开始计算 "
       + "此页。",
};

/* ---------- small helpers ---------- */

const sty = (node, props) => { Object.assign(node.style, props); return node; };
const goTo = id => () => { location.hash = id; };
const clip = (value, n) => {
  const s = String(value ?? '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};
const plural = (n, one, many) => `${full(n)} ${n === 1 ? one : many}`;
/* full() renders 1.0 as "1", which reads like a count rather than a certainty. */
const conf = v => (v === 1 ? '1.0' : full(v));

/* A store that holds nothing is a legitimate state, and saying so is more
 * useful than a chart of zero. */
function nothingHere(title, what) {
  return h('section', { class: 'card' }, [
    h('header', { class: 'card-head' }, [h('h3', { text: title })]),
    h('div', { class: 'empty', text: what }),
  ]);
}

/* ---------- 1 · what is in the file ---------- */

function whatIsInIt(d) {
  const census = d.store.census;
  const lead = census.slice(0, 3).map(c => `${c.label} (${full(c.entities)})`).join(', ');
  const tail = census.slice(3);
  const rest = tail.reduce((s, c) => s + c.entities, 0);
  const others = d.triples - d.store.owner_rows;
  const detail = census.length
    ? ` ${plural(d.store.owner_rows, 'row', 'rows')}全部${d.store.owner_rows === 1 ? 'says' : 'say'}中哪一个是你。 `
      + `另一个${full(others)}是它所持有的关于每个人和其他一切的东西 `
      + `models — ${lead}`
      + (tail.length ? `, and ${full(rest)} more entities across `
                     + `${plural(tail.length, "进一步型", "其他类型")}` : '')
      + ` — 以及它们之间的链接。`
    : "该商店在此设备上没有任何内容。";

  const card = h('section', { class: 'card' }, [
    hero({
      value: full(d.triples),
      label: "这台 Mac 声称的有关其所有者及其周围人的事实",
      detail,
    }),
  ]);

  card.appendChild(sty(h('hr', { class: 'rule' }), { margin: '18px 0 14px' }));

  const facts = [
    [`${full(d.store.stable)} + ${full(d.store.event)}`,
     'rows in the person layer and the calendar layer'],
    [full(d.store.statements),
     "是重新组装成整个语句的方面"],
    [full(d.store.entities), "实体至少携带一个事实"],
  ];
  const list = sty(h('div'), { display: 'grid', gap: '9px' });
  for (const [value, label] of facts) {
    const row = sty(h('div'), { display: 'flex', gap: '10px', alignItems: 'baseline' });
    row.appendChild(sty(h('span', { text: value }), {
      flex: 'none', minWidth: '92px', fontWeight: '620',
      fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)',
    }));
    row.appendChild(h('span', { class: 'muted', text: label }));
    list.appendChild(row);
  }
  card.appendChild(list);

  const dates = [
    d.store.built && `从零开始构建${d.store.built} `,
    d.store.last_write && `最后写的是${d.store.last_write} `,
    d.store.pruned && `撤回归档修剪${d.store.pruned} `,
  ].filter(Boolean).join(' · ');
  card.appendChild(sty(h('p', { class: 'card-note', text: dates }), { margin: '14px 0 0' }));
  return card;
}

function censusFigure(d) {
  const census = d.store.census;
  if (!census.length) {
    return nothingHere("图模型是什么，按实体类型",
                       "该设备上没有实体携带类型。");
  }
  const total = census.reduce((s, c) => s + c.entities, 0);
  const top = census[0];
  const people = census.find(c => c.label === 'person') || { entities: 0 };
  return figure({
    title: "图模型是什么，按实体类型",
    note: `个人知识图谱中最大的群体是${top.label}： `
        + ` ${full(top.entities)}的${full(total)}实体，${pct(top.entities, total)}的一切 `
        + `它有一个事实。人家是${pct(people.entities, total)}。`,
    chart: bars(census.map(c => ({ label: c.label, value: c.entities, meta: 'entities' })),
                { labelW: 160, rowH: 28 }),
    table: tableView(["实体型", 'class', 'entities', 'share'],
                     census.map(c => [c.label, c.code, full(c.entities), pct(c.entities, total)])),
  });
}

/* ---------- 2 · one row, every namespace ---------- */

function namespaceBlock(group, d) {
  const box = sty(h('div'), {
    border: '1px solid var(--border)', borderRadius: 'var(--r-sm)',
    padding: '10px 12px', background: 'var(--surface-2)',
  });

  const head = sty(h('div'), { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' });
  head.appendChild(sty(h('span', { class: 'mono', text: group.ns + ':' }), {
    color: 'var(--text-primary)', fontWeight: '620',
  }));
  head.appendChild(h('span', { class: 'pill', text: group.kind }));
  box.appendChild(head);
  box.appendChild(sty(h('div', { class: 'muted', text: group.desc }),
                      { fontSize: '11.5px', marginTop: '3px' }));

  for (const r of group.rows) {
    const row = sty(h('div'), { marginTop: '9px' });
    const line = sty(h('div'), { display: 'flex', gap: '8px', alignItems: 'baseline' });
    line.appendChild(sty(h('span', { text: r.facet_label || r.label }), {
      flex: 'none', minWidth: '104px', fontSize: '11.5px', color: 'var(--text-muted)',
    }));
    line.appendChild(sty(h('span', { class: 'mono', text: clip(r.value, 44), title: String(r.value) }), {
      color: 'var(--text-primary)', overflowWrap: 'anywhere',
    }));
    row.appendChild(line);

    const face = d.join.photos[r.value];
    const detail = [
      `confidence ${conf(r.confidence)}`,
      r.sources.length ? `由${r.sources.join(' + ')}断言 ` : null,
      face ? `${plural(face.faces, 'face', 'faces')} in the photo library${face.named ? ', named there too' : ''}` : null,
    ].filter(Boolean).join(' · ');
    row.appendChild(sty(h('div', { class: 'muted', text: detail }), {
      fontSize: '11px', marginLeft: '112px',
    }));
    box.appendChild(row);
  }

  if (group.resolution) {
    box.appendChild(sty(h('div', { text: '→ ' + group.resolution }), {
      marginTop: '9px', fontSize: '11px', color: 'var(--text-secondary)',
    }));
  }
  return box;
}

function entityCard(card, d) {
  const ROLES = { owner: "这台 Mac 的所有者", widest: "排得最远的人" };
  const box = sty(h('div'), {
    border: '1px solid var(--border-strong)', borderRadius: 'var(--r-md)', padding: '14px 15px',
  });

  box.appendChild(sty(h('div', { class: 'muted', text: ROLES[card.role] || card.role }), {
    fontSize: '11px', letterSpacing: '0.06em', textTransform: 'uppercase',
  }));
  box.appendChild(sty(h('div', { text: card.name || "商店里没有任何名字" }), {
    marginTop: '4px', fontSize: '18px', fontWeight: '620', letterSpacing: '-0.02em',
    color: card.name ? 'var(--text-primary)' : 'var(--text-muted)',
  }));

  const meta = [
    card.class_label,
    `${plural(card.facts, 'fact', 'facts')}`,
    `${plural(card.statements, 'statement', 'statements')}`,
    `${plural(card.namespaces.length, 'namespace', 'namespaces')}`,
    card.name_variants > 1 ? ` ${full(card.name_variants)}名称形式` : null,
  ].filter(Boolean).join(' · ');
  box.appendChild(sty(h('div', { class: 'muted', text: meta }), { fontSize: '11.5px', marginTop: '4px' }));
  box.appendChild(sty(h('div', { class: 'mono muted', text: card.id }), { marginTop: '2px' }));

  const stack = sty(h('div'), { display: 'grid', gap: '8px', marginTop: '12px' });
  for (const group of card.namespaces) stack.appendChild(namespaceBlock(group, d));
  box.appendChild(stack);

  if (card.backlinks.length) {
    const back = sty(h('div'), { marginTop: '12px' });
    back.appendChild(sty(h('div', { class: 'muted', text: "并在同一文件的其他地方指出" }),
                         { fontSize: '11px', letterSpacing: '0.04em', textTransform: 'uppercase' }));
    for (const b of card.backlinks) {
      const line = sty(h('div'), { display: 'flex', gap: '8px', alignItems: 'baseline', marginTop: '5px' });
      line.appendChild(sty(h('span', { text: b.label }), {
        flex: 'none', minWidth: '160px', fontSize: '12px', color: 'var(--text-secondary)',
      }));
      const where = b.layer === 'event_graph'
        ? ['calendar event', 'calendar events'] : ['entity', 'entities'];
      line.appendChild(h('span', { class: 'muted', text: plural(b.subjects, where[0], where[1]) }));
      back.appendChild(line);
    }
    box.appendChild(back);
  }
  return box;
}

function joinFigure(d) {
  if (!d.join.cards.length) {
    return nothingHere("一行，每个命名空间",
                       "该商店中没有人员实体，因此没有可展开的行。");
  }
  const wrap = h('div');
  const grid = sty(h('div'), {
    display: 'grid', gap: '14px', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
  });
  for (const card of d.join.cards) grid.appendChild(entityCard(card, d));
  wrap.appendChild(grid);

  for (const s of d.join.shared) {
    wrap.appendChild(sty(h('div', {}, [
      h('span', { text: "两行带有相同的 " }),
      h('span', { class: 'mono', text: s.ns + ':' }),
      h('span', { text: ' token — ' }),
      h('span', { class: 'mono', text: clip(s.value.split(':').slice(1).join(':'), 28), title: s.value }),
      h('span', { text: '. iKnow does not resolve that token. Entities that share it are in the same '
                      + "家庭分享圈，iKnow阅读。" }),
    ]), {
      marginTop: '14px', padding: '10px 12px', fontSize: '12.5px',
      color: 'var(--text-secondary)', background: 'var(--wash)',
      borderRadius: 'var(--r-sm)', overflowWrap: 'anywhere',
    }));
  }

  const rows = [];
  for (const card of d.join.cards) {
    for (const group of card.namespaces) {
      for (const r of group.rows) {
        rows.push([card.name || card.id, group.ns, r.label, r.facet_label || '—',
                   r.value, conf(r.confidence), r.sources.join(' + ') || '—']);
      }
    }
  }

  const probes = Object.entries(d.join.calendar_probe)
    .map(([, p]) => p.values).reduce((a, b) => Math.max(a, b), 0);

  return figure({
    wide: true,
    title: "一行，每个命名空间",
    note: "这些是扩展后的真实语句行。每个块实际上是一个实体的名称空间 "
        + "解析为，存储的面和机器连接的信心。 "
        + "在可以测试分辨率的地方，它刚刚针对地址簿进行了测试， "
        + `Mac${probes ? ` — 最后一个通过搜索其短文本值的所有${full(probes)}` : ''}上的照片库、chat.db 和日历存储。`,
    chart: wrap,
    table: tableView(['entity', 'namespace', 'statement', 'facet', 'value', 'confidence', "断言者"], rows),
  });
}

/* ---------- 3 · the namespace ledger ---------- */

function ledgerFigure(d) {
  const sorted = d.ledger.slice().sort((a, b) => b.occurrences - a.occurrences);
  const chart = bars(sorted.map(l => ({
    label: l.ns, value: l.occurrences, meta: `出现 ·${full(l.distinct)}不同`,
  })), { labelW: 150, rowH: 26 });

  const table = tableView(
    ['namespace', "指向", 'occurrences', 'distinct', 'on the owner row', 'on the widest row', "的解决方案"],
    d.ledger.map(l => [l.ns, l.kind, full(l.occurrences), full(l.distinct),
                       l.on_owner ? 'yes' : '—', l.on_peer ? 'yes' : '—', l.note]));

  return figure({
    wide: true,
    title: "该存储指向的每个命名空间",
    note: `命名空间由白名单头识别，而不是通过冒号分割： `
        + ` ${full(d.decoys)}活动对象包含冒号并且根本不是引用 - 日历 `
        + `描述、序列化日期、自由文本位置。${'handle'}行是例外：它是 `
        + `不是命名空间，而是裸露在联系信息声明中的电话和邮件值， `
        + `算在这里，因为它们是文件中最直接可用的东西。打开表格 `
        + `每一项都测得解析到的。`,
    chart,
    table,
  });
}

/* ---------- 4 · the correction ---------- */

function islandsFigure(d) {
  const buckets = d.islands.buckets;
  if (!buckets.length) {
    return nothingHere("身份连接实际达到多远",
                       "本店模特无人，所以没有加盟来衡量。");
  }
  const total = d.islands.people;
  const segments = buckets.map((b, i) => ({ label: b.label, value: b.people, color: SERIES(i) }));

  return figure({
    wide: true,
    title: "身份连接实际达到多远",
    note: `商店中的每一个${full(total)}个人实体，由多少个外部 `
        + `命名空间将其自己的行解析为。联系人和照片面部簇重叠 `
        + `exactly ${plural(d.islands.contacts_and_photos, 'person', 'people')}.`,
    legend: legend(segments, 'rect'),
    chart: stackedBar(segments, { height: 38 }),
    table: tableView(["有多少个命名空间", 'people', "所有人的份额"],
                     buckets.map(b => [b.label, full(b.people), pct(b.people, total)])),
  });
}

function correction(d) {
  const i = d.islands;
  if (!i.people) return null;
  return h('div', { class: 'callout' }, [
    h('div', { class: 'callout-icon', text: 'i' }),
    h('div', {}, [
      h('h4', { text: "有多少人登陆多个商店" }),
      h('p', { text:
        `每个人实体所携带的引用： `
        + i.buckets.filter(b => / only$/.test(b.label))
                  .map(b => ` ${full(b.people)}至${b.label.replace(/ only$/, '')}单独`).join(', ')
        + `, ${full(i.none)} to nothing outside this file, and `
        + `${plural(i.multi, 'person', 'people')} of ${full(i.people)} into two or more. `
        + `${full(i.multi_in_circle)} of those ${full(i.multi)} are members of the Family Sharing circle.` }),
    ]),
  ]);
}

/* ---------- render ---------- */

export async function render(root) {
  const d = await api('overview');

  const top = h('div', { class: 'grid' });
  top.appendChild(whatIsInIt(d));
  top.appendChild(censusFigure(d));
  root.appendChild(top);

  root.appendChild(h('hr', { class: 'rule' }));
  root.appendChild(joinFigure(d));

  root.appendChild(ledgerFigure(d));

  root.appendChild(h('hr', { class: 'rule' }));
  root.appendChild(islandsFigure(d));
  const fix = correction(d);
  if (fix) root.appendChild(fix);
}
