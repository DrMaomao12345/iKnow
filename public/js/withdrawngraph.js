/* withdrawngraph.js — the retraction archive, drawn over the live graph.
 *
 * One card, for the top of the retractions page. The backdrop is the live graph
 * from /api/social, close to what the landing page draws: people, stored groups and employers,
 * returns them, in one faint grey. Over it, heavy, the links
 * /api/retractions/graph reads out of the expired layers. A link there is a
 * withdrawn row whose object was another entity (an event's attendee,
 * organiser or sender), or one that bound an entity to a calendar record an
 * event entity also carries. Endpoints that have no row left in the live graph
 * are red; the live ones a withdrawn link touches are drawn in full ink and
 * labelled.
 *
 * Most of what the archive holds is not a link: titles, times, descriptions.
 * The card says how much, and lists it on the node it sat on. Every name,
 * count and date arrives from the two payloads the caller hands in.
 *
 *   const g = withdrawnGraph(wd, social, socialWhy);   // social may be null
 *   root.appendChild(g.card);
 *   g.destroy();                                        // when the page goes
 */

import { h, legend, keyList, full } from './viz.js';
import { forceGraph } from './force.js';
import { RECORD_KINDS } from './linkorigin.js';

/* ---------- this card's own constants ---------- */

const VIEW_W = 960;
const VIEW_H = 640;
const LABEL_MAX = 48;
const LABEL_CHARS = 30;
const PANEL_LINKS = 12;
const PANEL_ATTRS = 8;

/* The backdrop is drawn to be looked through: one grey, low opacity, no labels. */
const BACK_NODE = 0.28;
const BACK_LINK = 0.2;
const WITHDRAWN_W = 2.5;

/* What a node is on this card, in legend order. */
const ROLES = ['gone', 'touched', 'back'];
const COLOUR = {
  gone: 'var(--status-critical)',
  touched: 'var(--text-primary)',
  back: 'var(--text-muted)',
};
const ROLE_WORD = {
  gone: "从实时图表中消失",
  touched: "直播，在撤回链接的末尾",
  back: "现场图的其余部分",
};
const LINK_COLOUR = {
  gone: 'var(--status-critical)',
  cut: 'var(--status-serious)',
  back: 'var(--text-muted)',
};

/* The landing page's layers; group chats stay out, as they do there by default. */
// The events and other records the social graph adds under "stored links only"
// are never part of this backdrop: the withdrawn rows bring their own events.
const layerOfNode = n => ((n.kind === 'record' || n.group === 'stored_only') ? 'records'
  : n.kind === 'channel' ? 'chats'
  : (n.kind === 'org' || n.group === 'employee') ? 'employment' : 'core');
const LAYER_OF_KIND = {
  employed_by: 'employment', channel_member: 'chats', shared_handles: 'chats',
  ...Object.fromEntries(RECORD_KINDS.map(k => [k, 'records'])),
};
const DRAWN = new Set(['core', 'employment']);

/* ---------- small helpers ---------- */

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const has = v => v !== null && v !== undefined && v !== '';
const plural = (n, one, many) => `${full(n)} ${num(n) === 1 ? one : many}`;
const note = t => h('p', { class: 'card-note', text: t });
const goTo = id => () => { location.hash = id; };
/** Minute-resolution UTC stamp. The archive's timestamp is when the row was withdrawn. */
const stamp = ts => (ts ? new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—');

function kv(label, value) {
  const line = h('div');
  Object.assign(line.style, {
    display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '12px',
    padding: '3px 0', borderBottom: '1px solid var(--border)',
  });
  line.appendChild(h('span', { class: 'muted', text: label }));
  const v = h('span', { text: has(value) ? String(value) : '—' });
  Object.assign(v.style, { textAlign: 'right', overflowWrap: 'anywhere' });
  line.appendChild(v);
  return line;
}

/* ---------- the two payloads, as one drawing ---------- */

function merge(social, wd) {
  const over = new Map(wd.nodes.map(n => [String(n.id), n]));
  const roleOf = w => (!w ? 'back' : w.state === 'gone' ? 'gone' : 'touched');

  const nodes = [];
  const seen = new Set();
  const socialNodes = social ? social.nodes.filter(n => layerOfNode(n) !== 'records') : [];
  const socialById = new Map(socialNodes.map(n => [String(n.id), n]));
  for (const n of socialNodes) {
    const id = String(n.id);
    if (!DRAWN.has(layerOfNode(n)) && !over.has(id)) continue;
    const w = over.get(id) || null;
    nodes.push(Object.assign({}, n, { role: roleOf(w), withdrawn: w, onSocial: true }));
    seen.add(id);
  }
  for (const w of wd.nodes) {
    const id = String(w.id);
    if (seen.has(id)) continue;
    const s = socialById.get(id);
    nodes.push(Object.assign({}, s || w, { role: roleOf(w), withdrawn: w, onSocial: !!s }));
    seen.add(id);
  }

  // The backdrop first and the withdrawn links last: links paint in order.
  const back = (social ? social.links : [])
    .filter(l => DRAWN.has(LAYER_OF_KIND[l.kind] || 'core'))
    .filter(l => seen.has(String(l.source)) && seen.has(String(l.target)))
    .map(l => Object.assign({}, l, { tier: 'back' }));
  const front = wd.links.map(l => Object.assign({}, l, { tier: l.state === 'cut' ? 'cut' : 'gone' }));

  const counts = {};
  for (const n of nodes) counts[n.role] = (counts[n.role] || 0) + 1;
  return { nodes, back, front, counts, byId: new Map(nodes.map(n => [String(n.id), n])) };
}

/* ---------- the card ---------- */

export function withdrawnGraph(wd, social, socialWhy) {
  const c = wd.counts || {};
  const box = h('section', { class: 'card card-wide' });
  const title = h('h3');
  box.appendChild(h('header', { class: 'card-head' }, [title]));
  let live = null;
  const handle = {
    card: box,
    destroy() {
      if (live) {
        try { live.destroy(); } catch { /* already gone */ }
        live = null;
      }
    },
  };

  if (!wd.links.length) {
    title.textContent = "无撤回行是链接";
    box.appendChild(h('div', { class: 'empty', text:
      `存档包含${plural(c.rows, "撤排", "撤回行")}并且它们都不是链接 `
      + "位于实时图形不再包含的两个实体之间，因此没有任何内容可以在其上绘制。" }));
    return handle;
  }

  const M = merge(social, wd);
  const edgeRows = num(c.link_rows) + num(c.binding_rows);

  title.textContent = social
    ? ` ${plural(c.links, 'link', 'links')}图退了，超过了${full(M.back.length)}直播的`
    : `${plural(c.links, 'link', 'links')} the graph withdrew`;
  box.appendChild(note(
    `${full(edgeRows)} of the archive's ${full(c.rows)} rows were links, merged here into ${full(c.links)} lines, `
    + `one per pair of entities, and ${full(c.facet_rows)} more qualified those links. ${full(c.gone_nodes)} of the `
    + ` ${full(c.nodes)}实体在实时图表中的任何位置都没有留下任何行。另一个 `
    + `${full(c.attribute_rows)} rows were attributes (titles, times, descriptions, handles) and are listed on the `
    + "节点。单击一个节点即可读取它。"));
  if (!social) {
    box.appendChild(note(`无法读取实时图表${socialWhy ? ' — ' + socialWhy : ''}，因此 `
      + "撤回链接是自己画的。"));
  }

  const nodeKey = legend(ROLES.filter(r => M.counts[r]).map(r => ({
    label: `${ROLE_WORD[r]} · ${full(M.counts[r])}`, color: COLOUR[r],
  })), 'rect');
  if (nodeKey) box.appendChild(nodeKey);
  const linkKey = legend([
    { n: c.gone_links, label: "因实体消失而被撤回", color: LINK_COLOUR.gone },
    { n: c.cut_links, label: "在两个活动实体之间撤回，虚线", color: LINK_COLOUR.cut },
    { n: M.back.length, label: "现场", color: LINK_COLOUR.back },
  ].filter(x => num(x.n)).map(x => ({ label: `${x.label} · ${full(x.n)}`, color: x.color })), 'line');
  if (linkKey) box.appendChild(linkKey);

  const split = h('div', { class: 'home-hero-split' });
  const holder = h('div', { class: 'home-hero-graph' });
  const panel = h('aside', { class: 'home-hero-panel', 'aria-live': 'polite' });
  split.appendChild(holder);
  split.appendChild(panel);
  box.appendChild(split);

  live = forceGraph(holder, {
    nodes: M.nodes,
    links: M.back.concat(M.front),
    width: VIEW_W,
    height: VIEW_H,
    expand: split,
    colorFor: n => COLOUR[n.role] || COLOUR.back,
    linkColorFor: l => LINK_COLOUR[l.tier] || null,
    linkStyleFor: l => (l.tier === 'back'
      ? { opacity: BACK_LINK }
      : { width: WITHDRAWN_W, opacity: 0.95, dash: l.tier === 'cut' ? '6 4' : null }),
    nodeOpacityFor: n => (n.role === 'back' ? BACK_NODE : 1),
    labelFor: n => n.role !== 'back',
    labelMax: LABEL_MAX,
    labelChars: LABEL_CHARS,
    onSelect: node => show(node),
  });

  /* -- the panel: the ledger when nothing is selected, the node when one is -- */

  const linksOf = id => M.front.filter(l => String(l.source) === id || String(l.target) === id);

  function show(node) {
    panel.textContent = '';
    if (!node) {
      panel.appendChild(h('div', { class: 'card-note', text: "如何阅读此内容" }));
      panel.appendChild(keyList([
        ['grey', "实时图"],
        ["红色节点", "实时图表中没有剩余行的实体"],
        ["暗节点", "已撤回链接末尾的活动实体"],
        ["红线", "与消失的实体一起撤回"],
        ["橙色虚线", "在仍然存在的两个实体之间撤回"],
        ["节点尺寸", "商店中的行命名它"],
      ]));

      panel.appendChild(h('div', { class: 'card-note', text: `存档内容 ·${full(c.rows)}行` }));
      panel.appendChild(kv("到另一个实体的链接", full(c.link_rows)));
      panel.appendChild(kv("这些链接之一的一个方面", full(c.facet_rows)));
      panel.appendChild(kv("与日历记录的绑定", full(c.binding_rows)));
      panel.appendChild(kv("一个实体的属性", full(c.attribute_rows)));
      panel.appendChild(kv("重新断言相同，未绘制", full(c.reasserted_rows)));
      if (num(c.still_linked_rows)) panel.appendChild(kv("链接仍然存在于另一行下", full(c.still_linked_rows)));
      if (num(c.unresolved_rows)) panel.appendChild(kv("绑定到没有实体携带的记录", full(c.unresolved_rows)));
      panel.appendChild(note("键盘：Tab 按大小顺序遍历节点，Enter 选择，Escape 清除， "
        + "箭头平移、+ 和 − 缩放、0 重新调整、f 填充窗口。"));
      return;
    }

    const id = String(node.id);
    const w = node.withdrawn;
    const m = (w && w.meta) || {};
    panel.appendChild(h('div', { class: 'card-note', text: "选定节点" }));
    panel.appendChild(h('h3', { text: node.label || '(unnamed)' }));

    const tags = h('div', { class: 'viz-legend' });
    tags.appendChild(h('span', {
      class: 'pill' + (node.role === 'gone' ? ' pill-critical' : ''),
      text: node.role === 'back' ? 'live · no withdrawn row touches it' : ROLE_WORD[node.role],
    }));
    const cls = m.class || (node.meta && node.meta.class) || (node.kind === 'owner' ? 'you' : node.kind);
    if (cls) tags.appendChild(h('span', { class: 'pill', text: cls }));
    panel.appendChild(tags);

    if (w) {
      panel.appendChild(kv('rows left in the live graph', full(m.live_rows)));
      panel.appendChild(kv("行", full(m.archived_rows)));
      if (m.archived_rows) panel.appendChild(kv("撤回于", stamp(m.retracted_at)));
      if (w.kind === 'event') {
        panel.appendChild(kv('scheduled', m.month || '—'));
        panel.appendChild(kv("参与者命名", full(m.participants)));
        if (m.descriptions) panel.appendChild(kv('descriptions', full(m.descriptions)));
        if (m.urls) panel.appendChild(kv("会议链接", full(m.urls)));
        if (m.dial_ins) panel.appendChild(kv("拨入号码", full(m.dial_ins)));
      }
      if (m.named === 'archive') {
        panel.appendChild(note("上面的名字是从撤回的行中读取的；实时图表不再包含它。"));
      }

      const attrs = Array.isArray(m.attributes) ? m.attributes : [];
      if (attrs.length) {
        panel.appendChild(h('div', { class: 'card-note', text:
          `从此节点撤回，不是链接·${full(m.attribute_rows)}行` }));
        for (const a of attrs.slice(0, PANEL_ATTRS)) panel.appendChild(kv(a.label, full(a.rows)));
        if (attrs.length > PANEL_ATTRS) panel.appendChild(note(`showing ${full(PANEL_ATTRS)} of ${full(attrs.length)}`));
      }

      const mine = linksOf(id);
      panel.appendChild(h('div', { class: 'card-note', text: `撤回链接·${full(mine.length)} ` }));
      for (const l of mine.slice(0, PANEL_LINKS)) {
        const other = M.byId.get(String(l.source) === id ? String(l.target) : String(l.source));
        panel.appendChild(kv(
          `${other ? other.label || '(unnamed)' : '—'}${l.state === 'cut' ? " ·既住" : ''}`,
          (l.meta.roles || []).join(', ')));
      }
      if (mine.length > PANEL_LINKS) panel.appendChild(note(`showing ${full(PANEL_LINKS)} of ${full(mine.length)}`));
    } else {
      panel.appendChild(note("登陆图的活节点。没有撤回的行命名它；它画在这里 "
        + "的位置。"));
    }

    if (node.onSocial) {
      const btns = h('div', { class: 'viz-legend' });
      btns.style.marginTop = '10px';
      btns.appendChild(h('button', { class: 'ghost', type: 'button', text: "在社交图谱中打开 →",
                                     onclick: goTo('social') }));
      panel.appendChild(btns);
    }
  }

  show(null);
  return handle;
}
