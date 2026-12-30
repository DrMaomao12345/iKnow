/* home.js — the landing page: the graph first, then the specifics.
 *
 * Order of argument, deliberately:
 *
 *   1. the social graph, coloured by what the store says each node is to you —
 *      the whole file at a glance, every node a real row;
 *   2. the faces the photo library keeps, largest clusters first, each one a
 *      door into its photographs and the people it is photographed with;
 *   3. the specifics: family as the scorecard has it, the handles exactly as
 *      stored, the logged correspondents, the groups kept by name, and the
 *      events still ahead;
 *   4. every other view of the same file, with its headline number counted live.
 *
 * Nothing on this page is written down here. Every name, handle, count, tag and
 * date arrives from seven endpoints at request time, fetched in parallel. Each
 * section degrades on its own if its endpoint cannot be read, and says so in
 * one line rather than inventing a substitute.
 */

import { api } from '../app.js';
import { h, legend, keyList, full, pct, day, SERIES, showTip, hideTip } from '../viz.js';
import { forceGraph } from '../force.js';
import { openCluster, faceCrop, nodeFace } from '../facedrawer.js';
import { originsOf, predicatesOf, dashDerived, augmentNote, scorecardSwitch, edgeTip, NOT_DRAWN, SCORECARD_KIND,
         SCORECARD_COLOUR, RECORD_KINDS, RECORD_NODE_COLOUR, RECORD_LINK_COLOUR,
         RECORD_LINK_WORD, WITHDRAWN_KIND, WITHDRAWN_COLOUR, WITHDRAWN_STYLE } from '../linkorigin.js';

export const meta = {
  id: 'home',
  nav: "你的 Mac 知道什么",
  group: "从这里开始",
  kicker: "你的 Mac 对你的了解",
  title: "你的 Mac 对你的了解",
  blurb: '',
  headless: true,          // the graph card draws its own header — see app.js
};

/* ---------- this page's own caps, announced wherever one bites ---------- */

const VIEW_W = 960;
const VIEW_H = 640;
const FAMILY_CAP = 8;
const REACH_CAP = 12;
const TALK_CAP = 8;
const CHAT_CAP = 8;
const ORG_CAP = 6;
const EVENT_CAP = 6;
const LEG_CAP = 4;
const DOMAIN_CAP = 5;
const WHO_CAP = 3;
const FACE_STRIP = 14;
const PANEL_HANDLES = 6;
const PANEL_EVENTS = 6;
const LABEL_MAX = 36;
const LABEL_CHARS = 36;

/* Which layer of the graph a node or an edge belongs to — the same split the
 * social page draws, so the two pictures agree on what "employers" mean. The
 * records layer is always drawn, the scorecard layer is the switch's, and the
 * group chats are no longer drawn at all. */
const LAYER_OF_KIND = {
  employed_by: 'employment', channel_member: 'chats', shared_handles: 'chats',
  [SCORECARD_KIND]: 'scorecard', [WITHDRAWN_KIND]: 'withdrawn',
  ...Object.fromEntries(RECORD_KINDS.map(k => [k, 'records'])),
};
function layerOfNode(n) {
  if (n.withdrawn_only) return 'withdrawn';                     // only in the retraction archive
  if (n.meta && n.meta.scorecard_only) return 'scorecard';     // here only because of a score
  if (n.kind === 'record' || n.group === 'stored_only') return 'records';
  if (n.kind === 'channel') return 'chats';
  if (n.kind === 'org' || n.group === 'employee') return 'employment';
  return 'core';
}

/* What a node is to you. Fixed order: it is the legend order and the panel order.
 * The reserved red is spent on the one grouping the store holds as an entity of
 * its own, and it never appears without its legend label beside it. */
const RELATIONS = ['you', 'group', 'family', 'close', 'org', 'chat', 'event', 'record', 'other'];
const COLOUR = {
  you: 'var(--text-primary)',
  group: 'var(--status-critical)',
  family: SERIES(1),
  close: SERIES(0),
  org: SERIES(3),
  chat: SERIES(2),
  // Aqua is the group chats' on the social page; chats are never drawn here.
  event: SERIES(2),
  record: RECORD_NODE_COLOUR,
  other: 'var(--text-muted)',
};
const RELATION_WORD = {
  you: 'you',
  group: "商店作为实体持有的一组",
  family: "系列，得分",
  close: "得分接近你",
  org: 'employer',
  chat: "群聊",
  event: "事件",
  record: "另一条记录：一个地方、一个应用程序……",
  other: "已知，得分不接近",
};

/* An entity only the retraction archive holds is coloured by what it is, as the
 * live nodes are, from the class its rows gave it; that it is gone is the dotted
 * outline, the same dots as the withdrawn lines. */
const ARCHIVED_ROLE = { person: 'other', 'group of humans': 'group', organization: 'org', 'calendar event': 'event' };
const ARCHIVED_LOOK = { dash: '2 2', fillOpacity: 0.6 };
const archivedOnly = n => Boolean(n.withdrawn_only && n.state === 'gone');
const LINK_COLOUR = {
  family_circle_member: 'var(--status-critical)',
  co_attendance: 'var(--text-muted)',          // the key's "grey"; --grid is the background's own tone
  organizer_to_attendee: 'var(--text-muted)',
  inferred_closeness: SCORECARD_COLOUR,
  employed_by: SERIES(3),
  channel_member: SERIES(2),
  shared_handles: SERIES(2),
  ...RECORD_LINK_COLOUR,
  [WITHDRAWN_KIND]: WITHDRAWN_COLOUR,
};

/* ---------- small helpers ---------- */

const sty = (node, props) => { Object.assign(node.style, props); return node; };
const goTo = id => () => { location.hash = id; };
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const has = v => v !== null && v !== undefined && v !== '';
const text = v => (has(v) ? String(v) : '—');
const score = v => (has(v) ? Number(v).toFixed(3) : '—');
const clock = hh => `${String(num(hh)).padStart(2, '0')}:00`;
const plural = (n, one, many) => `${full(n)} ${num(n) === 1 ? one : many}`;

function card(title, kids, { wide } = {}) {
  const box = h('section', { class: 'card' + (wide ? ' card-wide' : '') });
  box.appendChild(h('header', { class: 'card-head' }, [h('h3', { text: title })]));
  for (const k of kids) if (k) box.appendChild(k);
  return box;
}
const note = t => h('p', { class: 'card-note', text: t });
const lead = t => h('p', { class: 'home-lead', text: t });
const sub = t => h('div', { class: 'home-sub', text: t });

/** One finding: a name, an optional tag, a value, an optional second line. */
function row({ name, tag, value, sub: subText, onclick }) {
  const line = h('div', { class: 'home-row' });
  const nm = h('span', { class: 'home-row-name' });
  if (onclick) nm.appendChild(h('button', { class: 'ghost', type: 'button', text: name, onclick }));
  else nm.appendChild(h('span', { text: name }));
  if (tag) {
    nm.appendChild(h('span', { text: ' ' }));
    nm.appendChild(h('span', { class: 'pill', text: tag }));
  }
  if (subText) nm.appendChild(h('span', { class: 'home-row-sub', text: subText }));
  line.appendChild(nm);
  if (has(value)) line.appendChild(h('span', { class: 'home-row-value', text: String(value) }));
  return line;
}

/** A key → value line for the detail panel. */
function kv(label, value) {
  const line = sty(h('div'), {
    display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '12px',
    padding: '3px 0', borderBottom: '1px solid var(--border)',
  });
  line.appendChild(h('span', { class: 'muted', text: label }));
  line.appendChild(sty(h('span', { text: text(value) }), { textAlign: 'right', overflowWrap: 'anywhere' }));
  return line;
}

/** Every card ends on the view that holds the rest of what it showed. */
function more(label, page) {
  return h('div', { class: 'home-more' }, [
    h('button', { class: 'ghost', type: 'button', text: label + ' →', onclick: goTo(page) }),
  ]);
}

/** A section whose endpoint could not be read: the title, one line, nothing invented. */
function cannot(title, what, why, page) {
  return card(title, [
    h('div', { class: 'empty', text: `The ${what} could not be read on this device${why ? ' — ' + why : ''}.` }),
    page ? more("无论如何打开视图", page) : null,
  ]);
}

/* Every sibling view owns its own label and headline. Read those from
 * the modules themselves rather than restating them here; one that fails to load
 * degrades to its id and the row still renders with its live number. */
const metaCache = new Map();
function pageMeta(id) {
  if (!metaCache.has(id)) {
    metaCache.set(id, import(`./${id}.js`).then(m => m.meta || null).catch(() => null));
  }
  return metaCache.get(id);
}


/** Leaf kinship labels that carry the same score and are bit-identical columns
 *  are one claim wearing several names; show them as one ("father = sister"). */
function collapse(leaves, twinsOf) {
  const out = [];
  const used = new Set();
  for (const leaf of leaves) {
    if (used.has(leaf.label)) continue;
    const twins = twinsOf(leaf.label);
    const group = leaves.filter(x => !used.has(x.label) && num(x.score) === num(leaf.score)
                                     && twins.includes(x.label));
    if (!group.length) group.push(leaf);
    for (const x of group) used.add(x.label);
    out.push({ labels: group.map(x => x.label), score: num(leaf.score) });
  }
  return out;
}

/** The collapsed groups as the store holds them: "a x · b = c y". */
const scoreLine = groups => groups.map(g => `${g.labels.join(' = ')} ${score(g.score)}`).join(' · ');

/* ---------- what the graph, the panel and the cards share ---------- */

/**
 * Computed once from the payloads. "Family" keys off the leaf kinship scores
 * (mother, father, …) above zero and the stored group's membership edges —
 * never off the broad `family` head, which is above zero for almost everyone the
 * graph scored.
 *
 * No relationship word is picked for a person. The store holds a number per
 * column and applies no cut, so taking the highest column and printing its name
 * would be this page's inference, not Apple's; the scores are shown instead.
 * Columns the scorecard finds to be exact sums of others are kept too: with few
 * people scored and scores in steps of 0.125 a sum can hold by coincidence, and
 * dropping a column on that basis let a lower score stand in for a higher one.
 */
function derive(social, kinship) {
  const cut = num(social.cuts && social.cuts.closeness);
  const identical = (kinship && kinship.structure && Array.isArray(kinship.structure.identical))
    ? kinship.structure.identical : [];
  const twinsOf = label => identical.find(k => Array.isArray(k) && k.includes(label)) || [label];

  const byId = new Map(social.nodes.map(n => [String(n.id), n]));
  const groupIds = new Set(social.nodes.filter(n => n.kind === 'explicit_group').map(n => String(n.id)));
  const famLink = new Set();
  for (const l of social.links) {
    if (l.kind !== 'family_circle_member') continue;
    const s = String(l.source), t = String(l.target);
    if (groupIds.has(s) && byId.has(t) && !groupIds.has(t)) famLink.add(t);
    if (groupIds.has(t) && byId.has(s) && !groupIds.has(s)) famLink.add(s);
  }

  const kinScores = new Map();              // id -> { score, leaves }
  for (const n of social.nodes) {
    if (n.kind !== 'person') continue;      // the owner's own row carries 'myself'
    const claims = n.meta && Array.isArray(n.meta.claims) ? n.meta.claims : [];
    const leaves = claims.filter(c => c && num(c.score) > 0)
                         .sort((a, b) => num(b.score) - num(a.score));
    if (!leaves.length) continue;
    kinScores.set(String(n.id), { score: num(leaves[0].score), leaves });
  }

  const isFamily = n => kinScores.has(String(n.id)) || (n.kind === 'person' && famLink.has(String(n.id)));
  const isClose = n => {
    const c = n.meta ? n.meta.closeness : null;
    return n.kind === 'person' && has(c) && num(c) >= cut;
  };
  const relationOf = n => (n.kind === 'owner' ? 'you'
    : n.kind === 'explicit_group' ? 'group'
    : isFamily(n) ? 'family'
    : isClose(n) ? 'close'
    : n.kind === 'org' ? 'org'
    : n.kind === 'channel' ? 'chat'
    : n.kind === 'record' ? ((n.meta && n.meta.class) === 'calendar event' ? 'event' : 'record') : 'other');
  const role = new Map(social.nodes.map(n => [String(n.id), relationOf(n)]));

  return {
    cut, twinsOf, byId, groupIds, famLink, kinScores,
    roleOf: n => role.get(String(n.id)) || 'other',
    /** the people a stored group names, in the order the edges arrive */
    membersOf: g => {
      const out = [];
      for (const l of social.links) {
        if (l.kind !== 'family_circle_member') continue;
        const s = String(l.source), t = String(l.target);
        const other = s === String(g.id) ? t : t === String(g.id) ? s : null;
        if (other && byId.has(other) && !groupIds.has(other)) out.push(byId.get(other));
      }
      return out;
    },
  };
}

/* ---------- 1 · the graph ---------- */

/* The rows the graph has withdrawn (/api/retractions/graph), in this graph's
 * terms. Their node ids are the social graph's own, so a withdrawn link lands on
 * the live node it touches; an entity the live graph does not draw becomes a
 * node of its own. Only links that touch a person or an event are drawn, the
 * rule the live rows follow here; the rest (an app's row to its publisher, say)
 * stay on the retractions page and are counted, with what they said. */
const SOCIAL_CLASSES = new Set(['person', 'calendar event', 'group of humans']);

function withdrawnLayer(social, wd) {
  const out = { nodes: [], links: [], byId: new Map(), rows: 0, left: 0, leftRoles: new Map() };
  if (!social || !wd || !Array.isArray(wd.links) || !wd.links.length) return out;
  const live = new Set(social.nodes.map(n => String(n.id)));
  const archived = new Map((wd.nodes || []).map(n => [String(n.id), n]));
  const touches = id => live.has(id) || SOCIAL_CLASSES.has(((archived.get(id) || {}).meta || {}).class);
  const ends = new Set();
  for (const l of wd.links) {
    const s = String(l.source), t = String(l.target);
    if (!touches(s) && !touches(t)) {
      out.left += num(l.weight);
      for (const r of (l.meta && l.meta.roles) || []) out.leftRoles.set(r, (out.leftRoles.get(r) || 0) + num(l.weight));
      continue;
    }
    out.links.push(Object.assign({}, l, { source: s, target: t, kind: WITHDRAWN_KIND }));
    out.rows += num(l.weight);
    ends.add(s);
    ends.add(t);
  }
  for (const id of ends) {
    if (live.has(id) || !archived.has(id)) continue;
    const n = Object.assign({}, archived.get(id), { withdrawn_only: true });
    out.nodes.push(n);
    out.byId.set(id, n);
  }
  return out;
}

/* What the withdrawn links said, most rows first: "has attendee N, …". */
function rolesOf(links) {
  const by = new Map();
  for (const l of links) for (const r of (l.meta && l.meta.roles) || []) by.set(r, (by.get(r) || 0) + num(l.weight));
  return [...by.entries()].sort((a, b) => b[1] - a[1]);
}

function graphCard(social, F, why, wd) {
  const box = h('section', { class: 'card card-wide home-hero' });
  const head = h('div', { class: 'home-hero-head' });
  head.appendChild(h('div', { class: 'view-kicker', text: meta.kicker }));

  if (!social) {
    head.appendChild(h('h1', { class: 'home-title', text: meta.title }));
    box.appendChild(head);
    box.appendChild(h('div', { class: 'empty', text:
      `无法在此设备${why ? ' — ' + why : ''}上读取社交层。` }));
    box.appendChild(more("打开社交图", 'social'));
    return box;
  }

  const c = social.counts || {};
  const W = withdrawnLayer(social, wd);
  const peopleInGraph = social.nodes.filter(n => (n.kind === 'person' || n.kind === 'owner')
                                                 && !(n.meta && n.meta.scorecard_only)).length;
  head.appendChild(h('h1', { class: 'home-title', text:
    `${plural(peopleInGraph, 'person', 'people')}, ${plural(c.records, "事件及其他记录", "事件及其他记录")}, `
    + `${plural(c.orgs, 'employer', 'employers')} and `
    + ` ${plural(c.explicit_groups, 'stored group', "存储组")}— 因为这台 Mac 上的商店将它们链接起来` }));
  head.appendChild(note("刚刚直播。颜色是每个节点对您的意义：存储的组为红色， "
    + "的家庭和亲密程度由 iKnow 的亲属记分卡规则决定。 Size 是商店名称中有多少行 "
    + "吧。点击某个节点，可以读取该节点的记录；拖动至固定，双击取消固定；捏合或 ⌘ 滚动进行缩放， "
    + "或使用其角落的按钮。"));
  box.appendChild(head);

  /* -- the key, with live counts; a hidden layer says so rather than vanishing -- */
  const layers = new Set(['core', 'employment', 'records', 'scorecard', 'withdrawn']);
  const scorecardOn = () => layers.has('scorecard');
  const withdrawnOn = () => layers.has('withdrawn');
  /* Family and closeness are the scorecard's: with it off, those people are plain.
   * An entity drawn only from the archive takes the colour of its class. */
  const roleOf = n => {
    if (n.withdrawn_only) return ARCHIVED_ROLE[(n.meta || {}).class] || 'record';
    const r = F.roleOf(n);
    return !scorecardOn() && (r === 'family' || r === 'close') ? 'other' : r;
  };
  const allNodes = () => social.nodes.concat(W.nodes);
  const hiddenRelation = r => r === 'org' && !layers.has('employment');
  // Counted over what can be drawn, a hidden employer layer included so it can say so.
  const roleCount = r => allNodes().filter(n => layerOfNode(n) !== 'chats'
    && (layerOfNode(n) !== 'scorecard' || scorecardOn())
    && (layerOfNode(n) !== 'withdrawn' || withdrawnOn()) && roleOf(n) === r).length;
  const legendRows = () => RELATIONS
    .filter(r => roleCount(r))
    .map(r => ({
      label: `${RELATION_WORD[r]} · ${full(roleCount(r))}${hiddenRelation(r) ? ' · hidden' : ''}`,
      color: COLOUR[r],
    }));
  const makeLegend = () => {
    const el = legend(legendRows(), 'rect') || h('div', { class: 'viz-legend' });
    const gone = withdrawnOn() ? W.nodes.filter(archivedOnly).length : 0;
    if (gone) {
      el.appendChild(h('span', { class: 'viz-legend-item' }, [
        h('span', { class: 'viz-key viz-key-ring' }),
        h('span', { text: `虚线轮廓·仅在撤回存档中·${full(gone)} ` }),
      ]));
    }
    return el;
  };
  let legendEl = makeLegend();
  box.appendChild(legendEl);

  /* The two scorecard colours are iKnow's rules, not labels the store holds:
   * the store keeps a number per column and applies no cut. Said under the key
   * whenever either colour is on screen, with the cut the request ran with. */
  const rulesNote = () => {
    if (!scorecardOn() || !(roleCount('family') || roleCount('close'))) return h('div');
    return h('p', { class: 'card-note' }, [
      h('span', { class: 'pill pill-ours', text: "iKnow的分析",
                  title: "页面加载时由 iKnow 根据商店的行计算得出；商店里什么都没有" }),
      document.createTextNode(" “家庭”和“亲密”是iKnow的规则，不是商店持有的标签， "
        + "和记分卡不应用其自身的削减。家庭：某一列中任何高于零的分数 "
        + "命名特定的亲属（母亲、父亲……）或存储组的成员身份。关闭： "
        + `家人和朋友得分为${full(num(social.cuts && social.cuts.closeness))}或以上。`),
    ]);
  };
  let rulesEl = rulesNote();
  box.appendChild(rulesEl);

  /* -- which lines the store holds, and which are drawn from its other records -- */
  const origins = originsOf(social);
  const kindsPresent = new Set(social.links.map(l => l.kind));
  // A stored line is named by its rows' predicate first, then in plain words.
  const predicates = predicatesOf(social);
  const byPredicate = (k, gloss) => (predicates.get(k) ? `${predicates.get(k)} — ${gloss}` : gloss);
  const aug = augmentNote(social, origins);
  box.appendChild(aug.el);
  box.appendChild(scorecardSwitch(scorecardOn(), on => {
    if (on) layers.add('scorecard'); else layers.delete('scorecard');
    redraw();
    if (!selected) showDetail(null);      // the key names the lines on screen
  }).el);

  /* -- the retraction archive: the rows the graph withdrew, over the live graph -- */
  const wdNote = h('p', { class: 'card-note' });
  function syncWdNote() {
    wdNote.textContent = '';
    if (!W.links.length) return;
    const gone = W.nodes.filter(archivedOnly).length;
    const said = rolesOf(W.links).map(([r, n]) => `${r} ${full(n)}`).join(', ');
    const left = W.left
      ? `  ${plural(W.left, "多撤排链接", "更多撤行链接")}实体 无人员或事件 `
        + `touches (${[...W.leftRoles.entries()].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${full(n)}`).join(', ')}); `
        + "撤回档案绘制了这些。"
      : '';
    wdNote.appendChild(h('strong', { text: "以及图撤回的内容。" }));
    wdNote.appendChild(document.createTextNode(withdrawnOn()
      ? ` 紫色虚线是${plural(W.rows, 'row', 'rows')}该图不再成立，从其读取 `
        + `撤回存档（graph.db 的过期层）：${said}。`
        + (gone ? ` ${plural(gone, 'entity they reach has', "实体有")} no row left in the live `
                  + 'graph: ' + (gone === 1 ? "是" : "他们是") + " 绘制为虚线轮廓，颜色为 "
                  + 'what ' + (gone === 1 ? "是" : "各为") + '.' : '')
        + left
      : ` 撤回档案中的${plural(W.rows, 'row', 'rows')}，以及只有它们到达的实体， `
        + "已关闭。"));
  }
  if (W.links.length) {
    const key = h('span', { class: 'viz-key viz-key-line viz-key-dot' });
    key.style.setProperty('--key-colour', WITHDRAWN_COLOUR);
    const btn = h('button', {
      class: 'pill', type: 'button',
      title: "图已撤回的行，保留在 graph.db 的过期层中",
      onclick: () => {
        if (withdrawnOn()) layers.delete('withdrawn'); else layers.add('withdrawn');
        syncBtn();
        redraw();
        if (!selected) showDetail(null);
      },
    }, [key, h('span', { text: `撤回行·撤回存档·${full(W.rows)} ` })]);
    const syncBtn = () => {
      btn.setAttribute('aria-pressed', String(withdrawnOn()));
      btn.style.opacity = withdrawnOn() ? '1' : '0.45';
    };
    syncBtn();
    box.appendChild(wdNote);
    box.appendChild(h('div', { class: 'viz-legend' }, [btn]));
    syncWdNote();
  }

  /* -- layers: people and their records are always drawn; employers can be taken off -- */
  const toggles = h('div', { class: 'viz-legend' });
  toggles.appendChild(h('span', { class: 'muted', text: "也画出：" }));
  const pills = new Map();
  for (const L of [{ key: 'employment', label: `employers · ${full(c.orgs)}` }]) {
    const btn = h('button', {
      class: 'pill', type: 'button', text: L.label,
      onclick: () => {
        if (layers.has(L.key)) layers.delete(L.key); else layers.add(L.key);
        syncPills();
        redraw();
      },
    });
    pills.set(L.key, btn);
    toggles.appendChild(btn);
  }
  function syncPills() {
    for (const [k, btn] of pills) {
      const on = layers.has(k);
      btn.setAttribute('aria-pressed', String(on));
      btn.style.opacity = on ? '1' : '0.45';
    }
  }
  syncPills();
  box.appendChild(toggles);

  /* -- graph + panel -- */
  const split = h('div', { class: 'home-hero-split' });
  const holder = h('div', { class: 'home-hero-graph' });
  const panel = h('aside', { class: 'home-hero-panel', 'aria-live': 'polite' });
  split.appendChild(holder);
  split.appendChild(panel);
  box.appendChild(split);

  /* Shallow copies, so the cached payload is never mutated. The label is the
   * stored name alone: the scores sit in the panel, not in a word beside it. */
  const drawNodes = () => allNodes().filter(n => layers.has(layerOfNode(n))).map(n => {
    const name = n.label || '(unnamed)';
    return Object.assign({}, n, { label: name, name, role: roleOf(n) });
  });
  // The links the layers allow, the scorecard's kept in even when it is off so
  // the note can say how many the switch hides; never the kinds no row stands behind.
  const layerLinks = () => social.links.filter(l => !NOT_DRAWN.has(l.kind)
    && (layers.has(LAYER_OF_KIND[l.kind] || 'core') || LAYER_OF_KIND[l.kind] === 'scorecard'));
  const drawLinks = () => layerLinks().filter(l => layers.has(LAYER_OF_KIND[l.kind] || 'core'))
    .concat(withdrawnOn() ? W.links : []);
  const nameOf = id => (F.byId.get(id) || W.byId.get(id) || {}).label || '(unnamed)';
  const scoreOnly = social.nodes.filter(n => n.meta && n.meta.scorecard_only);
  const noteCounts = () => ({
    scorecard: scorecardOn(),
    records: drawNodes().filter(n => n.kind === 'record').length,
    scoreOnly: scoreOnly.length,
    notInGraph: scoreOnly.filter(n => n.meta.graph_rows === 0).length,
  });

  live = forceGraph(holder, {
    nodes: drawNodes(),
    links: drawLinks(),
    width: VIEW_W,
    height: VIEW_H,
    expand: split,
    colorFor: n => COLOUR[n.role] || COLOUR.other,
    linkColorFor: l => LINK_COLOUR[l.kind] || null,
    linkStyleFor: l => (l.kind === WITHDRAWN_KIND ? WITHDRAWN_STYLE : dashDerived(origins)(l)),
    nodeStyleFor: n => (archivedOnly(n) ? ARCHIVED_LOOK : null),
    onLinkHover: (l, ev, also) => {
      if (!l) { hideTip(); return; }
      const t = edgeTip(l, { nameOf, origins,
                            cut: social.cuts && social.cuts.closeness,
                            colourOf: x => LINK_COLOUR[x.kind] || 'var(--grid)',
                            graphRowsOf: id => { const m = (F.byId.get(id) || {}).meta || {};
                                                 return m.scorecard_only ? m.graph_rows : undefined; } }, also);
      showTip(ev, t.title, t.rows);
    },
    labelFor: n => (n.withdrawn_only
      ? (n.meta && n.meta.class === 'person' && n.meta.named ? true : undefined)
      : (n.role === 'other' || n.role === 'chat' || n.role === 'record' || n.role === 'event') ? undefined : true),
    faceFor: nodeFace,
    labelMax: LABEL_MAX,
    labelChars: LABEL_CHARS,
    onSelect: node => showDetail(node),
  });
  aug.update(layerLinks(), noteCounts());

  function redraw() {
    if (!live) return;
    live.update({ nodes: drawNodes(), links: drawLinks() });
    aug.update(layerLinks(), noteCounts());
    syncWdNote();
    const fresh = makeLegend();
    legendEl.replaceWith(fresh);
    legendEl = fresh;
    const rules = rulesNote();
    rulesEl.replaceWith(rules);
    rulesEl = rules;
  }

  /* -- the detail panel: what the store holds on the selected node -- */
  let selected = null;

  function showDetail(node) {
    selected = node;
    panel.textContent = '';
    if (!node) {
      panel.appendChild(h('div', { class: 'card-note', text: "如何阅读此内容" }));
      panel.appendChild(note("单击一个节点，或按 Tab 切换到一个节点并按 Enter 键。这里的每个名字都是一行 "
        + "商店；没有什么总结是没有记录在案的。"));
      panel.appendChild(keyList([
        ["节点尺寸", "商店中的行命名它"],
        ["节点颜色", "对你来说意味着什么——看钥匙；家庭和亲密是iKnow记分卡上的规则"],
        ["红线", byPredicate('family_circle_member', "存储组的成员资格")],
        ["黄线", byPredicate('employed_by', "就业声明")],
        ["水族节点", "与某人关联的事件"],
        ["光节点", "一个人链接到的另一条记录：一个地方、一个应用程序……"],
        ...Object.keys(RECORD_LINK_WORD).filter(k => kindsPresent.has(k))
          .map(k => [RECORD_LINK_WORD[k][0], byPredicate(k, RECORD_LINK_WORD[k][1])]),
        ...(scorecardOn() ? [['blue dashed line', 'from outside the graph: a family-and-friends score of '
                              + ` ${full(num(social.cuts && social.cuts.closeness))}或以上`]] : []),
        ...(withdrawnOn() && W.links.length
          ? [["紫色虚线", "一行图撤回，保留在其撤回存档中"],
             ["虚线轮廓", "实时图表中没有剩余行的实体，按其本身颜色"]] : []),
        ["褪色节点", "绘制的图层中没有链接"],
      ]));
      panel.appendChild(note("键盘：Tab 按大小顺序遍历节点，Enter 选择，Escape 清除， "
        + "箭头平移、+ 和 − 缩放、0 重新调整、f 填充窗口。"));
      return;
    }

    const m = node.meta || {};
    const id = String(node.id);
    const role = node.role || F.roleOf(node);
    panel.appendChild(h('div', { class: 'card-note', text: "选定节点" }));
    panel.appendChild(h('h3', { text: node.name || node.label || '(unnamed)' }));
    if (node.withdrawn_only) { archivedDetail(node, m, id); return; }

    const tags = h('div', { class: 'viz-legend' });
    const roleWord = {
      you: "你·这台 Mac 的主人", group: "商店作为实体持有的一组",
      family: "系列，得分", close: "得分接近你", org: 'organisation',
      chat: "群聊", other: 'person',
    }[role] || 'person';
    tags.appendChild(h('span', { class: 'pill' + (role === 'group' ? ' pill-critical' : ''),
                                 text: (role === 'record' || role === 'event') ? (m.class || role) : roleWord }));
    const t = F.kinScores.get(id);
    if (t) {
      for (const g of collapse(t.leaves, F.twinsOf)) {
        tags.appendChild(h('span', { class: 'pill', text: `${g.labels.join(' = ')} · ${score(g.score)}` }));
      }
    }
    if (F.famLink.has(id)) tags.appendChild(h('span', { class: 'pill', text: "以存储组命名" }));
    if (role !== 'you' && node.kind === 'person' && has(m.closeness)) {
      tags.appendChild(h('span', { class: 'pill', text: `紧密度${score(m.closeness)} ` }));
    }
    if (m.retracted) tags.appendChild(h('span', { class: 'pill pill-critical', text: "实体收回" }));
    if (m.name_withdrawn) tags.appendChild(h('span', { class: 'pill', text: "名称仅存在于撤回存档中" }));
    panel.appendChild(tags);

    if (node.kind === 'channel') {
      panel.appendChild(kv("消息行", full(m.message_rows)));
      panel.appendChild(kv("传入/传出", `${full(m.incoming)} / ${full(m.outgoing)}`));
      panel.appendChild(kv("明显的手柄", full(m.handles)));
      panel.appendChild(kv('apps', full(m.apps)));
      panel.appendChild(kv("第一/最后", `${day(m.first_contact)} → ${day(m.last_contact)}`));
    } else if (node.kind === 'explicit_group') {
      panel.appendChild(kv('class', m.class || '—'));
      panel.appendChild(kv('members', full(m.members)));
      const members = F.membersOf(node).map(p => p.label || '(unnamed)');
      if (members.length) panel.appendChild(kv('named', members.join(', ')));
      panel.appendChild(kv('confidence', score(m.confidence)));
      panel.appendChild(kv('asserted', day(m.asserted)));
      panel.appendChild(kv('ingest sources', (m.sources || []).join(', ') || '—'));
    } else if (node.kind === 'org') {
      panel.appendChild(kv('class', m.class || '—'));
      panel.appendChild(kv("人", full(m.employees_here)));
    } else if (node.kind === 'record') {
      panel.appendChild(kv('class', m.class || '—'));
      panel.appendChild(kv("向人们存储行", full(m.rows)));
    } else {
      panel.appendChild(kv("活动受邀·已出席", full(m.attended)));
      panel.appendChild(kv("活动组织 · 有组织者", full(m.organized)));
      panel.appendChild(kv("事件发送·日历事件发送器", full(m.invited)));
      panel.appendChild(kv("电话/电子邮件", `${full(m.phones)} / ${full(m.emails)}`));
      panel.appendChild(kv('graph facts', full(m.facts)));
      panel.appendChild(kv("交互", full(m.interactions)));
      if (m.interactions) {
        panel.appendChild(kv("传入/传出", `${full(m.incoming)} / ${full(m.outgoing)}`));
        panel.appendChild(kv("第一次/最后一次接触", `${day(m.first_contact)} → ${day(m.last_contact)}`));
      }
      if (Array.isArray(m.namespaces) && m.namespaces.length) {
        panel.appendChild(kv("解析为", m.namespaces.join(', ')));
      }
      if (m.retracted) {
        panel.appendChild(note(`活动实体消失了 -${full(m.expired_rows)}行在 `
          + `撤回存档，撤回${day(m.retracted_at)}，并保留紧密度分数。`));
      }
    }

    const wdRows = withdrawnRowsAt(id);
    if (wdRows) panel.appendChild(kv("撤回链接它的行", full(wdRows)));

    const btns = h('div', { class: 'viz-legend' });
    sty(btns, { marginTop: '10px' });
    btns.appendChild(h('button', { class: 'ghost', type: 'button', text: "在社交图谱中打开 →",
                                   onclick: goTo('social') }));
    if (t) {
      btns.appendChild(h('button', { class: 'ghost', type: 'button', text: "打开记分卡 →",
                                     onclick: goTo('kinship') }));
    }
    panel.appendChild(btns);

    panel.appendChild(h('div', { class: 'card-note', text: "正在阅读其余的记录……" }));
    loadDetail(node);
  }

  /* How many withdrawn rows end on this node, among the links drawn. */
  function withdrawnRowsAt(id) {
    if (!withdrawnOn()) return 0;
    return W.links.reduce((s, l) => s + ((l.source === id || l.target === id) ? num(l.weight) : 0), 0);
  }

  /* An entity drawn only because a withdrawn row reaches it: what the archive
   * holds on it, from /api/retractions/graph. Nothing live to load. */
  function archivedDetail(node, m, id) {
    const tags = h('div', { class: 'viz-legend' });
    tags.appendChild(h('span', { class: node.state === 'gone' ? 'pill pill-critical' : 'pill',
      text: node.state === 'gone' ? "实时图表中没有剩余行" : "现场直播，不在本图上" }));
    if (m.class) tags.appendChild(h('span', { class: 'pill', text: m.class }));
    panel.appendChild(tags);
    if (m.named === 'archive') panel.appendChild(kv('named', 'by its withdrawn rows'));
    panel.appendChild(kv("行", full(m.archived_rows)));
    panel.appendChild(kv("行仍在实时图表中", full(m.live_rows)));
    panel.appendChild(kv("撤回链接它的行", full(withdrawnRowsAt(id))));
    if (m.retracted_at) panel.appendChild(kv('withdrawn', day(m.retracted_at)));
    if (num(m.participants)) panel.appendChild(kv('participants', full(m.participants)));
    if (m.month) panel.appendChild(kv('month', m.month));
    const attrs = Array.isArray(m.attributes) ? m.attributes : [];
    if (attrs.length) {
      panel.appendChild(h('div', { class: 'card-note', text: "档案中还保存着什么" }));
      for (const a of attrs.slice(0, PANEL_EVENTS)) panel.appendChild(kv(a.label, `${full(a.rows)} rows`));
      if (attrs.length > PANEL_EVENTS) {
        panel.appendChild(note(`showing ${full(PANEL_EVENTS)} of ${full(attrs.length)} kinds of row`));
      }
    }
    const btns = h('div', { class: 'viz-legend' });
    sty(btns, { marginTop: '10px' });
    btns.appendChild(h('button', { class: 'ghost', type: 'button', text: 'open the retraction archive →',
                                   onclick: goTo('retractions') }));
    panel.appendChild(btns);
  }

  async function loadDetail(node) {
    let detail;
    try {
      detail = await api('social/node', { id: node.id });
    } catch (err) {
      detail = { error: String((err && err.message) || err) };
    }
    if (selected !== node) return;
    const tail = panel.lastChild;
    if (tail) tail.remove();
    if (detail.error) { panel.appendChild(note(detail.error)); return; }
    if (detail.channel) {
      const apps = Array.isArray(detail.apps) ? detail.apps : [];
      if (apps.length) {
        panel.appendChild(h('div', { class: 'card-note', text: "应用程序" }));
        for (const a of apps) {
          panel.appendChild(kv(a.app || a.domain || '—', `${full(a.n)} · ${day(a.first_ts)} → ${day(a.last_ts)}`));
        }
      }
      return;
    }
    const handles = Array.isArray(detail.handles) ? detail.handles : [];
    if (handles.length) {
      panel.appendChild(h('div', { class: 'card-note', text: `可达 ·${full(handles.length)} ` }));
      for (const hd of handles.slice(0, PANEL_HANDLES)) panel.appendChild(kv(hd.label || hd.kind || '—', hd.value));
      if (handles.length > PANEL_HANDLES) {
        panel.appendChild(note(`showing ${full(PANEL_HANDLES)} of ${full(handles.length)}`));
      }
    }
    const events = Array.isArray(detail.events) ? detail.events : [];
    if (events.length) {
      panel.appendChild(h('div', { class: 'card-note', text: `日历记录·${full(events.length)}行` }));
      for (const e of events.slice(0, PANEL_EVENTS)) {
        panel.appendChild(kv(`${e.day || '—'} · ${e.role || ''}`.trim(), e.title || '(untitled)'));
      }
      if (events.length > PANEL_EVENTS) {
        panel.appendChild(note(`showing the ${full(PANEL_EVENTS)} most recent of ${full(events.length)}`));
      }
    }
    const facts = Array.isArray(detail.facts) ? detail.facts : [];
    if (facts.length) {
      panel.appendChild(note(` ${plural(facts.length, 'statement', 'statements')}— 社交 `
        + "图列出了它们。"));
    }
  }

  showDetail(null);
  return box;
}

/* ---------- 2 · the faces ---------- */

function facesCard(t, why) {
  const title = "它保留的面孔";
  if (!t) return cannot(title, "照片库", why, 'faces');
  if (t.available === false) {
    return card(title, [
      h('div', { class: 'empty', text: `无法在此设备上读取照片库 -${t.reason || "未给出原因"}。` }),
      t.fix ? note(`To make it work: ${t.fix}.`) : null,
      more('Open the face index', 'faces'),
    ], { wide: true });
  }
  const kids = [];
  kids.push(lead(` ${plural(t.with_faces, "人脸簇", "人脸簇")}，结束 `
    + ` ${plural(t.assets_with_face, 'photograph', 'photographs')}—${full(t.named)}在照片中带有名字， `
    + ` ${full(t.referenced)}与图中的一个人绑定。`));
  const T = t.thumbs || {};
  if (T.available === false) {
    kids.push(h('div', { class: 'callout callout-warning' }, [
      h('div', { class: 'callout-icon', text: '!' }),
      h('div', {}, [h('h4', { text: 'Previews cannot be shown' }),
                    h('p', { text: `${T.why}. To make it work: ${T.fix}.` })]),
    ]));
  }
  const strip = h('div', { class: 'home-face-strip' });
  for (const c of t.clusters || []) {
    const name = c.name || c.graph_name || null;
    const btn = h('button', {
      class: 'home-face' + (c.referenced || c.graph_bound ? ' home-face-referenced' : ''),
      type: 'button',
      title: `${name || 'cluster ' + c.prefix} · ${plural(c.faces, 'face', 'faces')} in `
           + `${plural(c.assets, 'photograph', 'photographs')} — open`,
      onclick: () => openCluster(c.id),
    });
    btn.appendChild(faceCrop(c.key_face, 88));
    btn.appendChild(h('span', { class: 'home-face-name', text: name || `cluster ${c.prefix}` }));
    btn.appendChild(h('span', { class: 'home-face-sub',
      text: ` ${full(c.assets)}照片${c.assets === 1 ? '' : 's'}${c.is_owner ? ' · you' : ''} ` }));
    strip.appendChild(btn);
  }
  if (!(t.clusters || []).length) {
    kids.push(h('div', { class: 'empty', text: "照片库中没有人脸簇包含人脸。" }));
  } else {
    kids.push(strip);
    kids.push(note(`The ${full(t.shown)} largest of ${full(t.with_faces)}, by faces. A ring marks a cluster the `
      + 'graph binds to a person. A name is what Photos calls them, or what the graph calls the person '
      + "；代码表示 iKnow 在“照片”或图表的名称字段中未找到该名称。 "
      + "单击一张脸可查看其照片以及与谁一起出现。"));
  }
  kids.push(more('Open the face index', 'faces'));
  return card(title, kids, { wide: true });
}

/* ---------- 3 · the specifics ---------- */

function familyCard(kin, social, F, why) {
  const title = "系列，如记分卡所示";
  if (!kin && !social) return cannot(title, "亲属记分卡", why, 'kinship');
  const kids = [];

  if (kin) {
    kids.push(note(` ${plural(kin.total, 'person', 'people')}得分 `
      + `${plural((kin.column_order || []).length, "关系栏", "关系栏")}. `
      + "分数是设备的；根据其附带的功能列表，某些输入是您声明的关系。"));
    const identical = (kin.structure && Array.isArray(kin.structure.identical)) ? kin.structure.identical : [];
    const twinsOf = label => identical.find(k => Array.isArray(k) && k.includes(label)) || [label];
    const people = (Array.isArray(kin.claim_people) ? kin.claim_people : []).map(p => {
      const leaves = (Array.isArray(p.labels) ? p.labels : [])
        .filter(l => l && num(l.score) > 0)
        .sort((a, b) => num(b.score) - num(a.score));
      return { p, leaves, best: leaves.length ? num(leaves[0].score) : 0 };
    }).filter(x => x.leaves.length).sort((a, b) => b.best - a.best);

    if (!people.length) {
      kids.push(h('div', { class: 'empty', text: "在此设备上没有人具有高于零的特定关系分数。" }));
    }
    // Every non-zero column, highest first, with bit-identical columns folded
    // into one group. No column is promoted to a badge: the store holds a
    // number per column and no cut, so naming the top one would be this page's
    // call. Columns that happen to be exact sums of others stay in the line.
    for (const x of people.slice(0, FAMILY_CAP)) {
      const flags = [x.p.reachable ? "可触及手柄" : null, x.p.face ? "人脸簇" : null].filter(Boolean);
      kids.push(row({
        name: x.p.name || `unnamed · ${String(x.p.id).slice(-4)}`,
        sub: [scoreLine(collapse(x.leaves, twinsOf)), ...flags].join(' · ') || null,
      }));
    }
    if (people.length > FAMILY_CAP) {
      kids.push(note(`Showing ${full(FAMILY_CAP)} of ${full(people.length)} people with a score above zero `
        + "在具体关系栏。"));
    }

    const conv = kin.convergence || {};
    const rows = Array.isArray(conv.rows) ? conv.rows : [];
    const checks = Array.isArray(conv.checks) ? conv.checks : [];
    if (rows.length && checks.length) {
      kids.push(sub(`iKnow的${full(checks.length)}检查每个人有多少通过`));
      kids.push(h('p', { class: 'card-note' }, [
        h('span', { class: 'pill pill-ours', text: "iKnow的分析",
                    title: "页面加载时由 iKnow 根据商店的行计算得出；商店里什么都没有" }),
        document.createTextNode(" iKnow 支票的未加权计数；商店以这种方式对任何人进行排名。")]));
      const top = rows[0];
      const agreed = checks.filter(ck => top.checks && top.checks[ck.key]).map(ck => ck.label);
      kids.push(row({
        name: top.name || `unnamed · ${String(top.id).slice(-4)}`,
        value: `${full(top.n)} of ${full(checks.length)}`,
        sub: agreed.join(' · ') || null,
      }));
      for (const r of rows.slice(1, 4)) {
        kids.push(row({ name: r.name || `unnamed · ${String(r.id).slice(-4)}`,
                        value: `${full(r.n)} of ${full(checks.length)}` }));
      }
    }
  } else {
    kids.push(note(`亲属记分卡无法读取${why ? ' — ' + why : ''}；接下来是 `
      + "单独从图表中读取。"));
    const scored = social.nodes.filter(n => F.kinScores.has(String(n.id)));
    for (const n of scored.slice(0, FAMILY_CAP)) {
      const t = F.kinScores.get(String(n.id));
      kids.push(row({ name: n.label || '(unnamed)', sub: scoreLine(collapse(t.leaves, F.twinsOf)) }));
    }
  }

  if (social) {
    const groups = social.nodes.filter(n => n.kind === 'explicit_group');
    if (groups.length) {
      kids.push(sub("商店声称的组"));
      for (const g of groups) {
        const gm = g.meta || {};
        const members = F.membersOf(g).map(p => p.label || '(unnamed)');
        const srcs = Array.isArray(gm.sources) ? gm.sources : [];
        kids.push(row({
          name: g.label || gm.class || 'group',
          tag: plural(gm.members, 'member', 'members'),
          value: has(gm.confidence) ? `confidence ${score(gm.confidence)}` : null,
          sub: (members.length ? members.join(', ') + ' · ' : '')
             + (srcs.length ? `由${srcs.join(' + ')}断言 ` : "未解码摄取源"),
        }));
      }
    }
  }

  kids.push(more("打开亲属记分卡", 'kinship'));
  return card(title, kids);
}

function reachCard(idn, F, why) {
  const title = "可访问，与存储的完全相同";
  if (!idn || !idn.handles) return cannot(title, "连接表", why, 'identity');
  const H = idn.handles;
  const rows = Array.isArray(H.rows) ? H.rows : [];
  const fan = idn.fanout || {};
  const kids = [];
  kids.push(lead(`${plural(H.handles, 'handle', 'handles')} for ${plural(H.people, 'person', 'people')} — `
    + `${plural(H.phone, "电话号码", "电话号码")}, ${plural(H.mail, "邮件地址", "邮件地址")}, `
    + 'plaintext.'));
  kids.push(note(` ${full(fan.named)}${plural(fan.people, "人实体", "个人实体")}搭载 `
    + `名称；${full(fan.with_handle)}携带手柄。号码可拨打，地址可按存储的方式邮寄。`));
  if (!rows.length) {
    kids.push(h('div', { class: 'empty', text: "​​ 此设备上的联系信息声明不包含电话或邮件值。" }));
  }
  /* you first, then the family, then whoever the graph scores close, then the named */
  const rank = r => {
    const id = String(r.id);
    if (r.is_owner) return 0;
    if (F && (F.kinScores.has(id) || F.famLink.has(id))) return 1;
    if (F && F.roleOf({ id }) === 'close') return 2;
    return r.name ? 3 : 4;
  };
  const ordered = rows.map((r, i) => ({ r, i, k: rank(r) }))
                      .sort((a, b) => a.k - b.k || a.i - b.i)
                      .map(x => x.r);
  for (const r of ordered.slice(0, REACH_CAP)) {
    kids.push(row({
      name: (r.name || "未命名实体") + (r.is_owner ? ' · you' : ''),
      tag: r.label || r.kind,
      value: r.value,
    }));
  }
  if (rows.length > REACH_CAP) {
    kids.push(note(`Showing ${full(REACH_CAP)} of ${full(rows.length)} — the join table lists every one, `
      + "与其中每个解析。"));
  }
  kids.push(more("打开联接表", 'identity'));
  return card(title, kids);
}

function talkCard(c, why) {
  const title = "你和谁说话";
  if (!c) return cannot(title, "交互日志", why, 'comms');
  if (c.present === false) return cannot(title, "交互日志", c.store ? ` ${c.store}不存在` : null, 'comms');
  const t = c.totals || {};
  const P = c.people || {};
  const kids = [];
  kids.push(lead(`${plural(t.interactions, 'interaction', 'interactions')} over ${plural(t.days, 'day', 'days')}, `
    + `${plural(P.all, 'correspondent', 'correspondents')} (${full(P.named)} named), `
    + ` ${plural(t.apps, 'app', 'apps')}— 没有一个字的文字。`));
  const top = Array.isArray(P.top) ? P.top : [];
  if (!top.length) kids.push(h('div', { class: 'empty', text: "此设备上无法与人进行交互。" }));
  for (const r of top.slice(0, TALK_CAP)) {
    kids.push(row({
      name: r.label || r.name || 'unnamed',
      value: full(r.n),
      sub: ` ${full(r.incoming)}输入 ·${full(r.outgoing)}输出`
         + (r.calls ? ` · ${plural(r.calls, 'call', 'calls')}` : '')
         + (r.last_ts ? ` · last ${day(r.last_ts)}` : ''),
    }));
  }
  if (top.length > TALK_CAP) {
    kids.push(note(`Showing ${full(TALK_CAP)} of the ${full(top.length)} the endpoint ranks, out of `
      + `${full(P.all)} correspondents.`));
  }
  const q = c.rhythm && c.rhythm.quiet;
  const tz = c.rhythm && c.rhythm.tz;
  if (q && num(q.length) > 0) {
    kids.push(sub("日志安静的时间（iKnow 的启发式）"));
    kids.push(note(`Quietest stretch ${clock(q.start)}–${clock(q.end)}${tz && tz.name ? ' ' + tz.name : ''}: `
      + `${full(q.interactions)} of the log's ${full(t.interactions)} interactions, `
      + `${pct(q.interactions, t.interactions)}, fall in those ${plural(q.length, 'hour', 'hours')}.`));
  }
  kids.push(more("打开您与谁交谈", 'comms'));
  return card(title, kids);
}

function groupsCard(social, F, why) {
  const title = "按名称保留的组";
  if (!social) return cannot(title, "社交层", why, 'social');
  const c = social.counts || {};
  const kids = [];
  kids.push(lead(`${plural(c.explicit_groups, "集团实体", "集团实体")}, `
    + `${plural(c.orgs, 'employer', 'employers')} and ${plural(c.channels, "群聊", 'group chats')} `
    + 'named in the store.'));

  const groups = social.nodes.filter(n => n.kind === 'explicit_group');
  if (groups.length) {
    kids.push(sub("作为组实体存储"));
    for (const g of groups) {
      const gm = g.meta || {};
      const members = F.membersOf(g).map(p => p.label || '(unnamed)');
      kids.push(row({
        name: g.label || gm.class || 'group',
        tag: plural(gm.members, 'member', 'members'),
        value: (Array.isArray(gm.sources) && gm.sources.length) ? gm.sources.join(' + ') : null,
        sub: members.join(', ') || null,
      }));
    }
  }

  const chans = social.nodes.filter(n => n.kind === 'channel')
                            .sort((a, b) => num(b.weight) - num(a.weight));
  if (chans.length) {
    kids.push(sub(`群聊·${full(c.channels)} `));
    for (const n of chans.slice(0, CHAT_CAP)) {
      const m = n.meta || {};
      kids.push(row({
        name: n.label || '(unnamed)',
        value: `${full(m.message_rows)} rows`,
        sub: m.last_contact ? `last ${day(m.last_contact)}` : null,
      }));
    }
    if (chans.length > CHAT_CAP) {
      kids.push(note(`Showing ${full(CHAT_CAP)} of ${full(chans.length)} — the social graph lists them all.`));
    }
  }

  const orgs = social.nodes.filter(n => n.kind === 'org')
                           .sort((a, b) => num(b.meta && b.meta.employees_here) - num(a.meta && a.meta.employees_here));
  if (orgs.length) {
    kids.push(sub(`Employers · ${full(c.orgs)}`));
    for (const n of orgs.slice(0, ORG_CAP)) {
      kids.push(row({ name: n.label || '(unnamed)',
                      value: plural(n.meta && n.meta.employees_here, 'person', 'people') }));
    }
    if (orgs.length > ORG_CAP) kids.push(note(`Showing ${full(ORG_CAP)} of ${full(orgs.length)}.`));
  }

  if (num(c.derived_circles) > 0) {
    kids.push(h('p', { class: 'card-note' }, [
      h('span', { class: 'pill pill-ours', text: "iKnow的分析",
                  title: "页面加载时由 iKnow 根据商店的行计算得出；商店里什么都没有" }),
      document.createTextNode(` iKnow 将${plural(c.circled_people, 'person', 'people')}聚类为 `
        + ` ${plural(c.derived_circles, 'meeting circle', "会议圈")}来自他们受邀参加的活动 `
        + `一起（${full(social.cuts && social.cuts.jaccard)}的 Jaccard 切割）；商店没有这样的圈子。`)]));
  }
  kids.push(more("打开社交图", 'social'));
  return card(title, kids);
}

function aheadCard(cal, why) {
  const title = "赛事仍在日程中";
  if (!cal) return cannot(title, "日历层", why, 'calendar');
  const ev = cal.events || {};
  if (!cal.capture || !num(ev.date_facets)) {
    return cannot(title, "日历层", "商店中没有日期事件", 'calendar');
  }
  const fwd = cal.forward || {};
  const rows = Array.isArray(fwd.rows) ? fwd.rows : [];
  const kids = [];
  if (!rows.length) {
    kids.push(h('div', { class: 'empty', text: "最后一次写入后，存储中没有事件启动。" }));
  } else {
    kids.push(lead(`${plural(fwd.event_dates, "即将推出的日期", 'upcoming dates')} over `
      + `${plural(fwd.days, 'day', 'days')}, after the graph's last write; `
      + ` ${full(fwd.owner_invited)}将您列为受邀者。 `
      + `${plural(fwd.people, 'person', 'people')} invited, `
      + ` ${full(fwd.with_links)}带拨入或视频链接。`));
    for (const r of rows.slice(0, EVENT_CAP)) {
      const who = Array.isArray(r.who) ? r.who : [];
      const when = `${r.weekday || ''} ${r.date || ''}${r.time ? ' ' + r.time : ''}`.trim();
      kids.push(row({
        name: r.title || '(untitled)',
        value: when,
        sub: who.length
          ? `with ${who.slice(0, WHO_CAP).join(', ')}${who.length > WHO_CAP ? ` +${full(who.length - WHO_CAP)}` : ''}`
          : (num(r.attendees) ? `${full(r.attendees)} invited` : null),
      }));
    }
    if (rows.length > EVENT_CAP) {
      kids.push(note(`显示${full(EVENT_CAP)}或${full(rows.length)}即将到来的日期，最早的第一个。`));
    }
  }

  const legs = (cal.travel && Array.isArray(cal.travel.legs)) ? cal.travel.legs : [];
  if (legs.length) {
    kids.push(sub(`Travel · ${full(legs.length)}`));
    for (const l of legs.slice(0, LEG_CAP)) {
      const fromTo = `${l.from || '?'}${l.from_code ? ` (${l.from_code})` : ''} → `
                   + `${l.to || '?'}${l.to_code ? ` (${l.to_code})` : ''}`;
      kids.push(row({
        name: [l.carrier, l.number].filter(Boolean).join(' ') || l.title || 'reservation',
        value: l.when || null,
        sub: fromTo,
      }));
    }
    if (legs.length > LEG_CAP) kids.push(note(`Showing ${full(LEG_CAP)} of ${full(legs.length)} legs.`));
  }

  const doms = Array.isArray(cal.domains)
    ? cal.domains.slice().sort((a, b) => num(b.people) - num(a.people)) : [];
  if (doms.length) {
    kids.push(sub(`邀请函上的邮件域 ·${full(doms.length)} `));
    for (const dmn of doms.slice(0, DOMAIN_CAP)) {
      kids.push(row({ name: dmn.domain,
                      value: `${plural(dmn.people, 'person', 'people')} · ${plural(dmn.events, 'event', 'events')}` }));
    }
    kids.push(note("公司域名可以命名雇主，而无需命名个人。"));
  }

  kids.push(more("打开日历", 'calendar'));
  return card(title, kids);
}

/* ---------- 4 · every other view ---------- */

async function indexCard(o, why) {
  const title = "同一文件的所有其他视图";
  if (!o || !Array.isArray(o.index)) return cannot(title, "商店概要", why, 'overview');
  const metas = {};
  await Promise.all(o.index.map(async r => { metas[r.page] = await pageMeta(r.page); }));

  const box = h('section', { class: 'card card-wide' }, [
    h('header', { class: 'card-head' }, [
      h('h3', { text: ` ${full(o.index.length)}同一文件的更多浏览次数` })]),
    note("这里的每一个数字都是刚才从商店里算出来的，和它指向的视图一样 "
       + "算自己的。"),
  ]);
  for (const r of o.index) {
    const m = metas[r.page];
    const btn = h('button', { type: 'button', class: 'nav-index', onclick: goTo(r.page) });
    btn.appendChild(h('span', { class: 'nav-index-value', text: full(r.value) }));
    const txt = h('span', { class: 'nav-index-text' });
    txt.appendChild(h('span', { class: 'nav-index-caption', text: r.caption }));
    txt.appendChild(h('span', { class: 'nav-index-title', text: (m && m.title) || `${r.page}页面` }));
    btn.appendChild(txt);
    const right = h('span', { class: 'nav-index-right' });
    right.appendChild(h('span', { class: 'muted', text: (m && m.nav) || r.page }));
    btn.appendChild(right);
    box.appendChild(btn);
  }
  return box;
}

/* ---------- render ---------- */

let live = null;           // the landing graph, destroyed on navigation
let gen = 0;               // render generation; a newer render or unmount() wins

export function unmount() {
  gen++;
  if (live) {
    try { live.destroy(); } catch { /* already gone */ }
    live = null;
  }
}

export async function render(root) {
  const mine = ++gen;
  const want = ['social', 'kinship', 'identity', 'comms', 'calendar', 'overview', 'faces/top',
                'retractions/graph'];
  const got = await Promise.allSettled(want.map(p => api(p)));
  if (mine !== gen) return;                      // the reader has already moved on

  const d = {}, why = {};
  want.forEach((p, i) => {
    if (got[i].status === 'fulfilled') d[p] = got[i].value;
    else why[p] = String((got[i].reason && got[i].reason.message) || got[i].reason);
  });

  const social = (d.social && d.social.available !== false) ? d.social : null;
  const F = social ? derive(social, d.kinship || null) : null;
  const socialWhy = d.social && !social ? "图形存储不存在" : why.social;

  root.appendChild(graphCard(social, F, socialWhy, d['retractions/graph'] || null));
  root.appendChild(facesCard(d['faces/top'] || null, why['faces/top']));
  root.appendChild(h('div', { class: 'grid' }, [
    familyCard(d.kinship || null, social, F, why.kinship),
    reachCard(d.identity || null, F, why.identity),
    talkCard(d.comms || null, why.comms),
    groupsCard(social, F, socialWhy),
    aheadCard(d.calendar || null, why.calendar),
  ]));
  root.appendChild(h('hr', { class: 'rule' }));
  root.appendChild(await indexCard(d.overview || null, why.overview));
}
