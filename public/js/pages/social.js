/* social.js — the social graph: who the store links to whom, and how.
 *
 * Four layers, drawn as one picture: a stored group entity with its membership
 * facets, calendar co-attendance, the per-person closeness scorecard, and a
 * year of group-chat metadata. The calendar overlap is clustered into circles
 * at a cut the reader can move; the group chats are clustered the same way on
 * shared participants. The catalogue also carries fixed buckets — the owner
 * anchor, the employers and their employees, and the residue the rule could not
 * place — and those are counted apart from the circles, so the table never
 * claims more structure than the data holds.
 *
 * The component inspector is the second half of the page. Open a circle and the
 * rule that formed it is on screen in words, with the parameters it ran with,
 * its members, its cohesion, and the measured pairwise overlap it fired on — or,
 * for the stored group, the actual statements with their confidence and ingest
 * sources. The cut controls and the sensitivity sweep show how the circle count
 * moves with the threshold.
 *
 * Nothing on this page is hardcoded from the store. Every name, count, cut and
 * threshold on screen arrives in a payload at request time.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, columns, lines, hero, meter, legend, keyList, tableView,
         full, pct, day, SERIES, showTip, hideTip } from '../viz.js';
import { forceGraph } from '../force.js';
import { nodeFace } from '../facedrawer.js';
import { originsOf, predicatesOf, dashDerived, augmentNote, scorecardSwitch, edgeTip, NOT_DRAWN, SCORECARD_KIND,
         SCORECARD_COLOUR, RECORD_KINDS, RECORD_NODE_COLOUR,
         RECORD_LINK_COLOUR } from '../linkorigin.js';

export const meta = {
  id: 'social',
  nav: "社交图谱",
  group: "系统记录",
  kicker: "谁知道谁",
  title: "您的 Mac 与谁链接：商店保存的图表以及 iKnow 在其中找到的圆圈",
  blurb: "该商店拥有一个与其成员、受邀参加每个日历活动的人组成的团体实体， "
       + 'a family-and-friends score per person in its kinship scorecard, and a log of message '
       + "元数据。该图按原样绘制了商店的行，其中 "
       + "记分卡位于顶部。所有标记 iKnow 分析的内容都是该应用程序自己对这些行所做的工作， "
       + "无处存储：它将共享邀请聚集到会议圈中，将群聊聚集到 "
       + 'chat clusters, at cuts you can move, and opens any circle to its members and the evidence '
       + 'behind it.',
};

/* ---------- static UI copy and API bounds. No row values live here. ---------- */

const VIEW_W = 1080;
const VIEW_H = 660;

/* The accepted parameter ranges of /api/social. The endpoint reports its own
 * ranges in `cuts.ranges` and its own defaults in `cuts.defaults`, and those win
 * wherever they arrive; these are the contract's bounds, used only as a fallback
 * so the sliders still have ends if the endpoint stops saying. The value actually
 * APPLIED is never assumed — it comes back in `cuts` and resets the control. */
const FALLBACK_RANGE = { jaccard: [0.05, 0.95], channel_share: [1, 10] };
const FALLBACK_STEP = { jaccard: 0.05, channel_share: 1 };

/* This page's own caps, on top of whatever the endpoint already capped. Both are
 * announced on screen whenever either one bites. */
const MEMBER_CAP = 80;
const PAIR_CAP = 200;
const TRIPLE_CAP = 200;
const SHARED_CAP = 60;
const EXAMPLE_CAP = 3;
const COMPONENT_CAP = 80;

/* Fixed slot order for edge kinds, counted DOWN from the top of the palette so
 * that in the default view the link scale and the node-cluster scale (counted
 * up from slot 0) do not meet. Both are the same eight-slot categorical scale,
 * used in fixed order and never cycled. */
const KIND_ORDER = ['family_circle_member', 'co_attendance', 'organizer_to_attendee',
                    'inferred_closeness', 'employed_by', 'channel_member', 'shared_handles',
                    'stored_person_link', ...RECORD_KINDS];
/* The first seven own those slots; the kinds after them carry the colours
 * linkorigin.js gives them, so adding a kind never repaints an existing one. */
const KIND_SLOTS = 7;

const KIND_LABEL = {
  family_circle_member: "家庭圈会员资格",
  co_attendance: "受邀参加同场会议",
  organizer_to_attendee: "组织了一次他们应邀参加的会议",
  inferred_closeness: "得分最接近你",
  employed_by: "受雇者",
  channel_member: "在这个群里",
  shared_handles: "共享参与者的聊天",
  stored_person_link: "存储的个人对个人的声明",
  event_attendee: "被列为活动参加者",
  event_organizer: "被列为活动组织者",
  event_sender: "发送了在应用程序中找到的事件",
  record_link: "其他存储的记录链接",
};

const BUCKET_LABEL = {
  explicit: "存储组",
  owner: 'You',
  solo: "在会议中，不在圈子里",
  unplaced: "已知，但未放置在圆圈中",
  solo_chat: "聊天不与其他聊天重叠",
  employer: "组织，而不是个人",
  employee: "仅通过雇主联系",
};

/* The catalogue keys that are fixed buckets rather than an output of the
 * clustering rule. These are protocol keys of /api/social, not row values.
 * `explicit` is in the list too — but it is the one key the store can back with
 * a group entity of its own, so kindOf() lets the payload's nodes overrule this
 * set rather than the other way round. */
const FIXED_BUCKETS = new Set(Object.keys(BUCKET_LABEL));

const LAYERS = [
  { key: 'core', label: "人员、会议、存储组", fixed: true },
  { key: 'employment', label: "雇主" },
];

const LAYER_OF_KIND = {
  employed_by: 'employment',
  channel_member: 'chats',
  shared_handles: 'chats',
  [SCORECARD_KIND]: 'scorecard',
  ...Object.fromEntries(RECORD_KINDS.map(k => [k, 'records'])),
};

/* evidence.kind, as the component endpoint reports it. */
const EVIDENCE_LABEL = {
  calendar: "测量的日历重叠 - 每对实际共享的会议",
  channels: "测量的聊天重叠 - 参与者处理每对聊天共享",
  employer: "存储的就业报表，从图表中读出",
  group: "商店作为组键入的组实体上的组成员资格方面",
  none: "没有积极的证据——这是规则放置它不能放置的东西的地方",
};

const ISOLATE_MODES = [
  { key: 'highlight', label: "突出显示到位",
    hint: "每个节点都停留在屏幕上；该组件保持其颜色，其他所有内容均呈灰色" },
  { key: 'only', label: "仅显示该组件",
    hint: "该图是根据该组件的节点及其之间的链接重建的" },
  { key: 'none', label: "显示一切",
    hint: "取消隔离并将每个节点放回去 - 组件在下面保持打开状态" },
];

/* ---------- small helpers ---------- */

const sty = (node, props) => { for (const k in props) node.style[k] = props[k]; return node; };
const grid = (...kids) => h('div', { class: 'grid' }, kids.filter(Boolean));
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const score = v => (v === null || v === undefined || v === '' ? '—' : Number(v).toFixed(3));

/** "1 meeting circle" / "3 meeting circles" — every count on this page is
 *  computed, and the cuts are adjustable, so any count can be 1 on some setting.
 *  A hardcoded plural beside a live number is a small lie waiting for a slider. */
const plural = (n, one, many) => `${full(n)} ${num(n) === 1 ? one : many}`;
const near = (a, b) => Math.abs(num(a) - num(b)) < 1e-9;

let uid = 0;
const nextId = prefix => `${prefix}-${++uid}`;

/** Values arrive from a personal store and may be anything. Never assume. */
function textOf(v) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return full(v);
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'object') {
    for (const k of ['label', 'title', 'name', 'handle', 'day', 'text', 'value', 'id']) {
      if (v[k] !== undefined && v[k] !== null && typeof v[k] !== 'object') return textOf(v[k]);
    }
    try { return JSON.stringify(v).slice(0, 90); } catch { return '—'; }
  }
  return String(v);
}

/** An evidence row: its own words, plus the day behind it when it has one. */
function evidenceText(v) {
  const head = textOf(v);
  if (v && typeof v === 'object' && v.day && String(v.day) !== head) return `${head} · ${v.day}`;
  return head;
}

/** A table cell for a field whose shape the contract leaves open. */
function cellOf(v) {
  if (Array.isArray(v)) {
    if (!v.length) return '—';
    const head = v.slice(0, EXAMPLE_CAP).map(evidenceText).join(' · ');
    return v.length > EXAMPLE_CAP ? `${head} · +${full(v.length - EXAMPLE_CAP)} more` : head;
  }
  return evidenceText(v);
}

function layerOfNode(n) {
  if (n.meta && n.meta.scorecard_only) return 'scorecard';     // here only because of a score
  if (n.kind === 'record' || n.group === 'stored_only') return 'records';
  if (n.kind === 'channel') return 'chats';
  if (n.kind === 'org' || n.group === 'employee') return 'employment';
  return 'core';
}

/* The mark on everything this page computes itself — clusters, cuts, sweeps,
 * pairings: iKnow's work over the store's rows, stored nowhere. */
const oursPill = () => h('span', {
  class: 'pill pill-ours', text: "iKnow的分析",
  title: "页面加载时由 iKnow 根据商店的行计算得出；商店里什么都没有",
});
/** Mark a card built by figure() as iKnow's analysis. */
function ours(card) {
  const head = card.querySelector('.card-head');
  if (head) head.insertBefore(oursPill(), head.querySelector('button'));
  return card;
}

function callout({ title, body, tone }) {
  return h('div', { class: 'callout' + (tone ? ' callout-' + tone : '') }, [
    h('div', { class: 'callout-icon', text: '!' }),
    h('div', {}, [h('h4', { text: title }), h('p', { text: body })]),
  ]);
}

function swatch(colour) {
  const key = h('span', { class: 'viz-key viz-key-rect' });
  key.style.background = colour;
  sty(key, { marginRight: '6px', verticalAlign: 'middle' });
  return key;
}

function subhead(text) {
  const el = h('div', { class: 'card-note', text });
  sty(el, { fontWeight: '620', color: 'var(--text-primary)', marginTop: '14px' });
  return el;
}

function kvRow(label, value) {
  const line = h('div');
  sty(line, { display: 'flex', justifyContent: 'space-between', gap: '10px',
              fontSize: '12px', padding: '3px 0', borderBottom: '1px solid var(--border)' });
  line.appendChild(h('span', { class: 'muted', text: label }));
  line.appendChild(h('span', { text: value }));
  return line;
}

/** A plain read-only table, for evidence that is a table and not a chart. */
function plainTable(cols, rows) {
  const wrap = h('div', { class: 'viz-table-wrap' });
  const table = h('table', { class: 'viz-table' });
  const thead = h('thead');
  thead.appendChild(h('tr', {}, cols.map(c => h('th', { text: c }))));
  table.appendChild(thead);
  const tbody = h('tbody');
  for (const r of rows) {
    tbody.appendChild(h('tr', {}, r.map(v => h('td', { text: v === null || v === undefined ? '—' : String(v) }))));
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

/* ---------- render ---------- */

export async function render(root) {
  const first = await api('social');

  if (!first.available) {
    root.appendChild(h('div', { class: 'empty' },
      [h('span', { text: "该设备上不存在图形存储，因此无法读取社交层。" })]));
    return;
  }

  /* The defaults are whatever the endpoint applied on the untouched request —
   * read at runtime, never typed in. */
  const DEFAULTS = {
    jaccard: num(first.cuts && first.cuts.jaccard),
    channel_share: num(first.cuts && first.cuts.channel_share),
  };

  /* State that must survive a re-cluster. */
  const ui = {
    layers: new Set(['core']),
    offKinds: new Set(),
    scorecard: true,         // the one addition from outside the graph, on until switched off
    sortKey: 'weight', sortDir: -1,
    compKey: 'members', compDir: -1,
    openKey: null,
    lostKey: null,               // a component that vanished when the cut moved
    mode: ISOLATE_MODES[0].key,
    requested: null,             // the cuts we last asked for, before clamping
    fetchError: null,
  };

  const detailCache = new Map();

  /* Whether a layer is drawn. The records are always drawn, the scorecard is the
   * switch's, and the group chats no longer are (their lines had no row behind them). */
  const layerOn = key => (key === 'records' ? true
    : key === 'scorecard' ? ui.scorecard
    : key === 'chats' ? false : ui.layers.has(key));

  let d = first;
  let graph = null;
  let openComp = null;           // the last /api/social/component payload
  let isoSet = new Set();        // node ids of the open component
  let reqToken = 0;
  let compToken = 0;
  let busyEl = null;
  let cutInputs = [];

  build();

  /* ---------------- re-cluster ---------------- */

  function rebuild() {
    const y = typeof scrollY === 'number' ? scrollY : 0;
    if (graph) { try { graph.destroy(); } catch { /* already gone */ } graph = null; }
    root.textContent = '';
    build();
    if (typeof scrollTo === 'function') scrollTo(0, y);
  }

  async function requestCuts(patch) {
    const req = {
      jaccard: patch.jaccard !== undefined ? patch.jaccard : num(d.cuts && d.cuts.jaccard),
      channel_share: patch.channel_share !== undefined ? patch.channel_share
                                                       : num(d.cuts && d.cuts.channel_share),
    };
    const mine = ++reqToken;
    ui.requested = req;
    ui.fetchError = null;
    setBusy(true);
    let next;
    try {
      next = await api('social', req);
    } catch (err) {
      if (mine !== reqToken) return;
      ui.fetchError = String((err && err.message) || err);
      setBusy(false);
      return;
    }
    if (mine !== reqToken) return;
    if (!next || !next.available) {
      ui.fetchError = "端点已应答，但报告该次通话中没有社交层";
      setBusy(false);
      return;
    }
    d = next;
    openComp = null;
    rebuild();
  }

  function setBusy(on) {
    for (const inp of cutInputs) inp.disabled = on;
    if (!busyEl) return;
    if (on) {
      busyEl.textContent = "在新的切割处重新聚类整个图......";
      busyEl.className = 'card-note';
    } else if (ui.fetchError) {
      busyEl.textContent = `重新集群失败 -${ui.fetchError}。下图仍然是最后一次有效的剪辑。`;
      busyEl.className = 'card-note';
    }
  }

  /* ---------------- the page ---------------- */

  function build() {
    const c = d.counts || {};
    const cuts = d.cuts || {};
    let inspectorCard = null;

    /* cluster display names, numbered at runtime in catalogue order */
    const names = new Map();
    let circleN = 0, chatN = 0;
    for (const cl of d.clusters) {
      if (cl.key.startsWith('circle:')) names.set(cl.key, `会议圈${++circleN} `);
      else if (cl.key.startsWith('chat:')) names.set(cl.key, `聊天集群${++chatN} `);
      else names.set(cl.key, BUCKET_LABEL[cl.key] || cl.key);
    }
    const clusterName = k => names.get(k) || k;
    const clusterOf = k => d.clusters.find(x => x.key === k) || null;

    /* an open component may not survive a move of the cut — that is the point */
    if (ui.openKey && !clusterOf(ui.openKey)) { ui.lostKey = ui.openKey; ui.openKey = null; }

    const slotColour = new Map();
    for (const cl of d.clusters) {
      if (cl.slot !== null && cl.slot !== undefined) slotColour.set(cl.key, SERIES(cl.slot));
    }
    const clusterColour = k => (k === 'explicit' ? 'var(--status-critical)'
      : slotColour.get(k) || 'var(--text-muted)');

    const nodeById = new Map(d.nodes.map(n => [String(n.id), n]));

    /* What kind of catalogue row each one is. `is_component` is the endpoint's
     * own answer wherever it sends one — it says false for the residue. A stored
     * group is one this payload's own nodes prove: an entity the store types as a
     * group IS the group. A meeting circle or a chat cluster is an output of the
     * clustering rule; everything else is a fixed bucket. */
    const groupEntityKeys = new Set(d.nodes
      .filter(n => n.kind === 'explicit_group' && n.group !== null && n.group !== undefined)
      .map(n => String(n.group)));
    const kindOf = cl => {
      if (!cl) return 'bucket';
      if (cl.is_component === false) return 'bucket';
      const key = String(cl.key);
      if (groupEntityKeys.has(key)) return 'stored group';
      if (FIXED_BUCKETS.has(key)) return 'bucket';
      if (key.startsWith('circle:')) return 'meeting circle';
      if (key.startsWith('chat:')) return 'chat cluster';
      return 'bucket';
    };

    /* Whether the owner is one of the members the stored group's facets name —
     * read off the payload's own links, never assumed. */
    const groupNodes = d.nodes.filter(n => n.kind === 'explicit_group');
    const ownerId = (d.owner === null || d.owner === undefined) ? null : String(d.owner);
    const groupNodeIds = new Set(groupNodes.map(gn => String(gn.id)));
    const ownerIsNamedMember = ownerId !== null && d.links.some(l => {
      const a = String(l.source), b = String(l.target);
      return (groupNodeIds.has(a) && b === ownerId) || (groupNodeIds.has(b) && a === ownerId);
    });

    const colorFor = n => {
      if (ui.openKey && ui.mode === 'highlight' && !isoSet.has(String(n.id))) return 'var(--axis)';
      if (n.kind === 'owner') return 'var(--text-primary)';
      if (n.kind === 'explicit_group') return 'var(--status-critical)';
      if (n.kind === 'record') return RECORD_NODE_COLOUR;
      return slotColour.get(n.group) || 'var(--text-muted)';
    };

    const kindMeta = k => d.link_kinds.find(x => x.kind === k) || {};
    const presentKinds = KIND_ORDER.filter(k => kindMeta(k).count > 0 && !NOT_DRAWN.has(k));
    const kindColour = new Map(
      KIND_ORDER.map((k, i) => [k, k === SCORECARD_KIND ? SCORECARD_COLOUR
                                  : i < KIND_SLOTS ? SERIES(KIND_SLOTS - 1 - i) : RECORD_LINK_COLOUR[k]]));
    const origins = originsOf(d);
    const predicates = predicatesOf(d);
    /* A kind the filters and layers allow, the scorecard's whatever its switch says
     * (so the note can count what the switch hides), and never a kind no row stands
     * behind; then the ones the scorecard switch holds off. */
    const kindAllowed = k => !ui.offKinds.has(k) && !NOT_DRAWN.has(k)
      && (layerOn(LAYER_OF_KIND[k] || 'core') || LAYER_OF_KIND[k] === 'scorecard');
    const kindHeld = k => LAYER_OF_KIND[k] === 'scorecard' && !ui.scorecard;
    const activeKindSet = () => new Set(presentKinds.filter(k => kindAllowed(k) && !kindHeld(k)));
    const scoreOnly = d.nodes.filter(n => n.meta && n.meta.scorecard_only);
    const linkColorFor = l => {
      if (ui.openKey && ui.mode === 'highlight'
          && !(isoSet.has(String(l.source)) && isoSet.has(String(l.target)))) return 'var(--grid)';
      return kindColour.get(l.kind) || 'var(--grid)';
    };

    /* ---------------- 1. the lead number ---------------- */

    root.appendChild(hero({
      value: c.people,
      label: c.people === 1 ? 'person on the graph' : "人",
      detail: `正如商店所保留的那样，链接到${plural(c.records, "事件及其他记录", "事件及其他记录")}， `
            + `${plural(c.explicit_groups, 'stored group', "存储组")} and `
            + `${plural(c.orgs, 'employer', 'employers')}`
            + (c.scorecard_only_people ? `; ${full(c.scorecard_only_people)} of them are here only for a kinship-scorecard score. ` : '. ')
            + `iKnow的分析：${plural(c.derived_circles, 'meeting circle', "会议圈")}和 `
            + `${plural(c.chat_clusters, 'chat cluster', "聊天集群")}, clustered from overlap at `
            + "下面的削减 - 打开任何一个和规则，它的参数和它触发的证据 "
            + "出现在屏幕上。",
    }));

    root.appendChild(h('div', { class: 'grid grid-tight' }, [
      statTile({
        label: "链接绘制",
        // every row-backed kind and the scorecard; the person-to-person joins are not drawn
        value: d.links.filter(l => !NOT_DRAWN.has(l.kind)).length,
        sub: `${plural(presentKinds.length, 'kind', 'kinds')} `
           + "链接，包括 "
           + ` ${full(c.explicit_members)}团体成员方面`
           + (ownerIsNamedMember ? ', one of them you' : ''),
      }),
      statTile({
        label: "会议圈子·iKnow分析",
        value: c.derived_circles,
        sub: `，${full(cuts.jaccard)}的 Jaccard 切割； `
           + ` ${plural(c.chat_clusters, 'chat cluster', "聊天集群")}at${full(cuts.channel_share)}共享参与者`,
      }),
      statTile({
        label: "图上的人",
        value: c.people,
        sub: ` ${full(c.calendar_people)}通过日历到达`,
      }),
      statTile({
        label: "People iKnow 在会议圈中的位置",
        value: c.circled_people,
        sub: ` ${full(num(c.unplaced_people) + num(c.solo_people))}在任何圆之外 — 打开检查器`,
        tone: 'warning',
        onclick: () => { if (inspectorCard) inspectorCard.scrollIntoView({ block: 'start' }); },
      }),
      statTile({
        label: 'Group chats the interaction log names',
        value: c.channels,
        sub: `；${full(c.channels_with_resolved_person)}包含 iKnow 可以匹配的人`,
      }),
      statTile({
        label: 'People on the kinship scorecard',
        value: c.scored_people,
        sub: `；${full(c.above_closeness_cut)}等于或高于 iKnow 对${full(cuts.closeness)}的削减 `,
      }),
    ]));

    /* ---------------- 2. the clustering cuts, live ---------------- */

    const controls = h('section', { class: 'card card-wide' });
    controls.appendChild(h('header', { class: 'card-head' }, [
      h('h3', { text: "聚类切割 — 移动它们，下面的每个圆圈都会被重新绘制" }), oursPill(),
    ]));
    controls.appendChild(h('p', {
      class: 'card-note',
      text: "两个阈值，无处存储：两个人必须有共同的会议份额 "
          + "加入一个圈子，两个群聊的参与人数必须共享 "
          + 'to be clustered together. Move either and only the circles are recomputed; the '
          + "语句不会改变。",
    }));

    const cutRow = h('div');
    sty(cutRow, { display: 'flex', flexWrap: 'wrap', gap: '18px 26px', alignItems: 'flex-end',
                  margin: '4px 0 10px' });
    cutInputs = [];

    const ranges = (cuts.ranges && typeof cuts.ranges === 'object') ? cuts.ranges : {};
    const defaults = (cuts.defaults && typeof cuts.defaults === 'object') ? cuts.defaults : DEFAULTS;
    const swept = (cuts.swept && typeof cuts.swept === 'object') ? cuts.swept : {};
    const rangeOf = k => (Array.isArray(ranges[k]) && ranges[k].length === 2 ? ranges[k] : FALLBACK_RANGE[k]);
    /* the step is the spacing of the endpoint's own sweep, so the slider can only
     * stop where the sensitivity chart has a measured point */
    const stepOf = k => {
      const list = Array.isArray(swept[k]) ? swept[k].map(num).sort((a, b) => a - b) : [];
      if (list.length > 1) {
        const gap = Math.round(Math.min(...list.slice(1).map((v, i) => v - list[i])) * 1e6) / 1e6;
        if (gap > 0) return gap;
      }
      return FALLBACK_STEP[k];
    };
    const jr = rangeOf('jaccard'), sr = rangeOf('channel_share');

    const jac = cutControl({
      label: "会议圈切·两人会议集杰卡重叠",
      hint: "两人参加或超过此部分的会议，要么被邀请参加，要么被邀请参加 "
          + "加入某人，因为单联动只需要一根链条"
          + ` ·端点接受${full(jr[0])}到${full(jr[1])} `,
      min: jr[0], max: jr[1], step: stepOf('jaccard'),
      value: num(cuts.jaccard), fmt: v => v.toFixed(2),
      onchange: v => requestCuts({ jaccard: Math.round(v * 1e6) / 1e6 }),
    });
    const shr = cutControl({
      label: "聊天群切·参与者处理两个群聊共享",
      hint: "两个聊天在这么多共享参与者或以上加入同一集群"
          + ` ·端点接受${full(sr[0])}到${full(sr[1])} `,
      min: sr[0], max: sr[1], step: stepOf('channel_share'),
      value: num(cuts.channel_share), fmt: v => String(Math.round(v)),
      onchange: v => requestCuts({ channel_share: Math.round(v) }),
    });
    cutRow.appendChild(jac.box);
    cutRow.appendChild(shr.box);

    const resetBox = h('div');
    sty(resetBox, { display: 'flex', flexDirection: 'column', gap: '6px' });
    const atDefault = near(cuts.jaccard, defaults.jaccard) && near(cuts.channel_share, defaults.channel_share);
    const reset = h('button', {
      class: 'ghost', type: 'button',
      text: `恢复默认值 ·${full(defaults.jaccard)}/${full(defaults.channel_share)} `,
      onclick: () => requestCuts({ jaccard: num(defaults.jaccard), channel_share: num(defaults.channel_share) }),
    });
    reset.disabled = atDefault;
    resetBox.appendChild(reset);
    cutRow.appendChild(resetBox);
    controls.appendChild(cutRow);

    /* What the endpoint says it did with the request — its words, not a guess
     * made here by comparing numbers. */
    busyEl = h('p', { class: 'card-note' });
    const how = (cuts.how && typeof cuts.how === 'object') ? cuts.how : {};
    const asked = (cuts.requested && typeof cuts.requested === 'object') ? cuts.requested : {};
    const adjusted = (Array.isArray(cuts.adjusted) ? cuts.adjusted : [])
      .filter(k => asked[k] !== null && asked[k] !== undefined);
    const applied = `端点申请：Jaccard${full(cuts.jaccard)}， `
                  + ` ${full(cuts.channel_share)}共享参与者，亲密度${full(cuts.closeness)}。 `
                  + `最多${full(cuts.slots)}个圆圈可以携带颜色；除此之外的任何内容都是灰色的。`;
    busyEl.textContent = ui.fetchError
      ? `重新集群失败 -${ui.fetchError}。下图仍然是最后一次有效的剪辑。`
      : adjusted.length
        ? `端点未按要求使用每个值。 `
          + adjusted.map(k => `${k}: asked for ${textOf(asked[k])}, ${textOf(how[k])}, applied `
                            + `${full(cuts[k])}`).join('; ')
          + '. Everything below is the applied cut, never the requested one.'
        : applied;
    controls.appendChild(busyEl);
    root.appendChild(grid(controls));

    /* ---------------- 3. how the rule responds to its own cut ---------------- */

    const sweep = Array.isArray(d.sensitivity) ? d.sensitivity.filter(r => r && r.jaccard !== undefined) : [];
    const sweepC = Array.isArray(d.sensitivity_channels)
      ? d.sensitivity_channels.filter(r => r && r.share !== undefined) : [];

    if (!sweep.length && !sweepC.length) {
      const missing = h('section', { class: 'card card-wide' });
      missing.appendChild(h('header', { class: 'card-head' }, [
        h('h3', { text: "聚类如何响应切割" }), oursPill(),
      ]));
      missing.appendChild(h('div', { class: 'empty' }, [h('span', {
        text: "该端点不报告灵敏度扫描，因此该面板无法显示如何 "
            + "圈数随着切割而移动。它不是从一点画一条曲线，而是 "
            + "没有显示任何内容 - 移动上面的控件并观察计数变化。",
      })]));
      root.appendChild(grid(missing));
    } else {
      const figs = [];
      const isApplied = (r, k, v) => (r.applied === undefined ? near(r[k], v) : Boolean(r.applied));
      if (sweep.length) {
        const atCut = sweep.find(r => isApplied(r, 'jaccard', cuts.jaccard));
        const circles = sweep.map(r => num(r.circles));
        const lo = Math.min(...circles), hi = Math.max(...circles);
        const sweepRows = sweep.map(r => [
          full(r.jaccard), full(r.circles), full(r.placed), full(r.unplaced), full(r.largest),
          isApplied(r, 'jaccard', cuts.jaccard) ? "现已申请" : '',
        ]);
        const sweepCols = ["杰卡剪", 'circles', "人放置", "人无名",
                           "最大圆", "切割应用"];

        figs.push(ours(figure({
          title: "同一商店每次切割产生不同数量的圆",
          note: `在这次扫描过程中，图中没有任何变化——只有阈值发生变化， `
              + `和圆圈数从${full(lo)}到${full(hi)}。 `
              + (atCut
                  ? `在${full(cuts.jaccard)}现在应用规则发现${full(atCut.circles)}  `
                    + `绕圈，让${full(atCut.unplaced)}人员无名。`
                  : `现在应用的切割${full(cuts.jaccard)}不是扫描步骤之一， `
                    + `因此请阅读其两侧的曲线。`),
          chart: lines([{ label: "绕规则发现", points: sweep.map(r => ({ x: num(r.jaccard), y: num(r.circles) })) }],
            { xFmt: v => v.toFixed(2), yFmt: full }),
          table: tableView(sweepCols, sweepRows),
        })));

        figs.push(ours(figure({
          title: "里面还有一群不同的人",
          note: "三个人数，在一个轴上，因为它们都是人数：如何 "
              + "有多少条规则在某个圈子里，有多少被遗漏，有多少最终结束 "
              + "在单个最大圆中。提高切口会缩小圆圈并增大 "
              + "未放置桩；降低它最终会使每个人都崩溃成一团。",
          legend: legend([
            { label: "人围成一圈", color: SERIES(0) },
            { label: 'people the rule cannot place', color: SERIES(1) },
            { label: "人", color: SERIES(2) },
          ], 'line'),
          chart: lines([
            { label: "已放置", color: SERIES(0), points: sweep.map(r => ({ x: num(r.jaccard), y: num(r.placed) })) },
            { label: "未放置", color: SERIES(1), points: sweep.map(r => ({ x: num(r.jaccard), y: num(r.unplaced) })) },
            { label: "最大圆", color: SERIES(2), points: sweep.map(r => ({ x: num(r.jaccard), y: num(r.largest) })) },
          ], { xFmt: v => v.toFixed(2), yFmt: full }),
          table: tableView(sweepCols, sweepRows),
        })));
      }

      if (sweepC.length) {
        const idx = sweepC.findIndex(r => isApplied(r, 'share', cuts.channel_share));
        const cl = sweepC.map(r => num(r.clusters));
        figs.push(ours(figure({
          title: "聊天剪辑对群聊做了同样的事情",
          note: `当两个聊天共享这么多参与者句柄时，它们被称为相关聊天。 `
              + `在整个扫描过程中，簇计数从${full(Math.min(...cl))}到 `
              + `${full(Math.max(...cl))}; the highlighted bar is the ${full(cuts.channel_share)} `
              + `现已申请。其他一切都是灰色的——一个故事，一种颜色。`,
          chart: bars(sweepC.map(r => ({
            label: ` ${full(r.share)}共用`, value: num(r.clusters),
            meta: "聊天集群",
          })), { emphasis: idx >= 0 ? idx : null, labelW: 120 }),
          table: tableView(["共享参与者", "聊天集群", "聊天已放置", "最大星团", "切割应用"],
            sweepC.map(r => [full(r.share), full(r.clusters), full(r.placed), full(r.largest),
                             isApplied(r, 'share', cuts.channel_share) ? "现已申请" : ''])),
        })));
      }
      root.appendChild(grid(...figs));
    }

    /* ---------------- 4. the component inspector ---------------- */

    inspectorCard = h('section', { class: 'card card-wide' });
    inspectorCard.appendChild(h('header', { class: 'card-head' }, [
      h('h3', { text: "打开一个圆圈：谁在其中，是什么让他们在那里" }), oursPill(),
    ]));

    const listed = d.clusters.filter(x => num(x.members) > 0);
    const empties = d.clusters.length - listed.length;
    const comps = listed.filter(x => kindOf(x) !== 'bucket');
    const filed = listed.filter(x => kindOf(x) === 'bucket');
    const storedN = comps.filter(x => kindOf(x) === 'stored group').length;
    const circleRows = comps.filter(x => kindOf(x) === 'meeting circle').length;
    const chatRows = comps.filter(x => kindOf(x) === 'chat cluster').length;
    const filedNodes = filed.reduce((t, x) => t + num(x.members), 0);

    inspectorCard.appendChild(h('p', {
      class: 'card-note',
      text: ` ${full(comps.length)}这些行是圆圈 — `
          + `${plural(storedN, 'stored group', "存储组")}, `
          + `${plural(circleRows, 'meeting circle', "会议圈")} and `
          + `${plural(chatRows, 'chat cluster', "聊天集群")}. The other `
          + ` ${full(filed.length)}行，其间包含${full(filedNodes)}节点，是目录 `
          + `桶：所有者、雇主及其雇员，聊天不与其他聊天重叠， `
          + `和人无圈持有。列出它们是因为节点不在 `
          + `圆圈也是证据，并且它们是分开计算的，因此表格不会要求更多 `
          + `结构比数据保存。 `
          + `单击任意行将其打开：用文字表示的规则、运行时使用的参数、 `
          + `其成员和证据 — 测量聚集圆的成对重叠， `
          + `实际声明及其存储组的置信度和摄取来源。 `
          + (empties ? ` ${full(empties)}目录条目此处没有任何内容，因此未列出。 ` : '')
          + "按任意列排序；您排序的标题带有箭头。",
    }));

    if (ui.lostKey) {
      inspectorCard.appendChild(callout({
        tone: 'warning',
        title: "您打开的圆圈在本次剪切中不存在",
        body: `"${clusterName(ui.lostKey)}" was a circle of the previous cut and is not a `
            + "圈这一款。没有添加或删除任何记录来实现这一点——只是 "
            + "门槛动了。",
      }));
      ui.lostKey = null;
    }

    const COMP_COLS = [
      { key: 'name', label: "组件", num: false, get: x => clusterName(x.key) },
      { key: 'kind', label: "类", num: false, get: x => kindOf(x) },
      { key: 'members', label: "成员", num: true, get: x => num(x.members) },
      { key: 'layer', label: "读取", num: false, get: x => String(x.layer || '—') },
      { key: 'rule', label: "将它们放在那里的规则", num: false, get: x => ruleLine(x) },
    ];

    function ruleLine(cl) {
      const kind = kindOf(cl);
      if (kind === 'bucket') {
        return cl.note ? String(cl.note) : "目录存储桶 - 商店中没有任何内容将这些组合在一起";
      }
      if (cl.note) return String(cl.note);
      if (kind === 'stored group') return "商店中的一个团体实体，及其会员方面";
      if (kind === 'meeting circle') {
        return `共享会议单联动，在 Jaccard 加入 ≥${full(cuts.jaccard)}— `
             + "连接链就足够了，所以并不是里面的每一对都清除了它";
      }
      if (kind === 'chat cluster') {
        return `单联动群聊分享≥${full(cuts.channel_share)}参与者手柄 — `
             + "连接链就足够了，所以并不是里面的每一对都清除了它";
      }
      return "根据测量的重叠进行聚类";
    }

    const compWrap = h('div', { class: 'viz-table-wrap' });
    sty(compWrap, { maxHeight: '360px', overflowY: 'auto' });
    const compTable = h('table', { class: 'viz-table' });
    const compHead = h('thead');
    const compBody = h('tbody');
    compTable.appendChild(compHead);
    compTable.appendChild(compBody);
    compWrap.appendChild(compTable);
    inspectorCard.appendChild(compWrap);

    const capNote = h('p', { class: 'card-note' });
    inspectorCard.appendChild(capNote);

    const detailBox = h('div');
    sty(detailBox, { marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--border)' });
    inspectorCard.appendChild(detailBox);

    function drawComponents() {
      compHead.textContent = '';
      const tr = h('tr');
      for (const col of COMP_COLS) {
        tr.appendChild(h('th', {
          text: col.label + (ui.compKey === col.key ? (ui.compDir < 0 ? ' ↓' : ' ↑') : ''),
          title: "排序依据 " + col.label,
          onclick: () => {
            if (ui.compKey === col.key) ui.compDir = -ui.compDir;
            else { ui.compKey = col.key; ui.compDir = col.num ? -1 : 1; }
            drawComponents();
          },
        }));
      }
      compHead.appendChild(tr);

      const col = COMP_COLS.find(x => x.key === ui.compKey) || COMP_COLS[2];
      const inSort = (a, b) => {
        const va = col.get(a), vb = col.get(b);
        if (col.num) return (num(va) - num(vb)) * ui.compDir;
        return String(va).localeCompare(String(vb)) * ui.compDir;
      };
      /* the components sort as a block and the filing as a block: a residue row
       * sorted up among the components is how the two get read as one thing */
      const rows = comps.slice().sort(inSort).concat(filed.slice().sort(inSort));
      const shown = rows.slice(0, COMPONENT_CAP);

      compBody.textContent = '';
      let dividerDone = false;
      for (const cl of shown) {
        if (kindOf(cl) === 'bucket' && !dividerDone) {
          dividerDone = true;
          const sep = h('tr');
          const cell = h('td', {
            text: "这条线以下：目录桶，而不是圆圈 - 所有者、雇主和 "
                + "他们的员工，聊天没有其他聊天重叠，而且没有圈子容纳的人。 "
                + "他们不在上面的统计中。",
          });
          cell.setAttribute('colspan', String(COMP_COLS.length));
          sty(cell, { background: 'var(--wash)', color: 'var(--text-secondary)', fontSize: '11.5px' });
          sep.appendChild(cell);
          compBody.appendChild(sep);
        }
        const tr2 = h('tr');
        if (cl.key === ui.openKey) {
          sty(tr2, { background: 'var(--wash)' });
          tr2.setAttribute('aria-selected', 'true');
        }
        tr2.setAttribute('title', "打开该组件");
        sty(tr2, { cursor: 'pointer' });
        tr2.addEventListener('click', () => openComponent(cl.key));

        const nameCell = h('td');
        nameCell.appendChild(swatch(clusterColour(cl.key)));
        nameCell.appendChild(h('button', {
          class: 'ghost', type: 'button', text: clusterName(cl.key),
          title: "打开该组件",
          onclick: ev => { ev.stopPropagation(); openComponent(cl.key); },
        }));
        tr2.appendChild(nameCell);

        tr2.appendChild(h('td', { text: kindOf(cl) }));

        tr2.appendChild(h('td', { text: full(num(cl.members)) }));
        tr2.appendChild(h('td', { text: String(cl.layer || '—') }));
        tr2.appendChild(h('td', { text: ruleLine(cl) }));
        compBody.appendChild(tr2);
      }

      capNote.textContent = rows.length > shown.length
        ? `Showing ${full(shown.length)} of ${full(rows.length)} catalogue rows — the list is capped `
          + `位于${full(COMPONENT_CAP)}行。`
        : `列出包含成员的所有${full(rows.length)}目录行 —${full(comps.length)}  `
          + `元件和${full(filed.length)}则不是；没有什么是上限的。`;
    }
    drawComponents();
    root.appendChild(grid(inspectorCard));

    /* ---------------- 5. the graph ---------------- */

    const visibleNodes = () => {
      let ns = d.nodes.filter(n => layerOn(layerOfNode(n)));
      if (ui.openKey && ui.mode === 'only') ns = ns.filter(n => isoSet.has(String(n.id)));
      return ns;
    };
    const visibleLinks = (withScorecard = false) => {
      let ls = d.links.filter(l => !NOT_DRAWN.has(l.kind) && (layerOn(LAYER_OF_KIND[l.kind] || 'core')
        || (withScorecard && LAYER_OF_KIND[l.kind] === 'scorecard')));
      if (ui.openKey && ui.mode === 'only') {
        ls = ls.filter(l => isoSet.has(String(l.source)) && isoSet.has(String(l.target)));
      }
      return ls;
    };

    const card = h('section', { class: 'card card-wide' });
    card.appendChild(h('header', { class: 'card-head' }, [
      h('h3', { text: "社交图谱" }),
    ]));
    card.appendChild(h('p', {
      class: 'card-note',
      text: 'Every solid edge is a row of the store, coloured by its predicate; hover one to read it. '
          + "节点颜色是iKnow的分析：它的聚类放置节点的会议圈，其中 "
          + "本店不持有。节点大小计算命名节点的行数：其图形事实 "
          + "和参考文献，及其在日志中的交互。拖动到固定位置，双击 "
          + "取消固定，点击查看。在上面的检查器中打开一个圆圈将其隔离在这里。",
    }));

    /* -- node-colour legend -- */
    /* One entry per colour, never one entry per row. Everything the endpoint gave no
     * colour slot is painted the same grey, and six identical swatches under six
     * different labels is a legend that explains nothing — they fold into one row
     * that says how many rows and how many nodes are hiding in it. */
    const nodeLegendRows = [];
    const greyNames = [];
    let greyNodes = 0;
    for (const cl of d.clusters) {
      if (!cl.members) continue;
      if (cl.layer === 'channels') continue;      // group chats are no longer drawn
      if (clusterColour(cl.key) === 'var(--text-muted)') {
        greyNames.push(clusterName(cl.key));
        greyNodes += num(cl.members);
        continue;
      }
      nodeLegendRows.push({ label: `${clusterName(cl.key)} · ${full(cl.members)}`, color: clusterColour(cl.key) });
    }
    if (greyNames.length) {
      nodeLegendRows.push({
        label: `无彩色槽·${full(greyNames.length)}行，${full(greyNodes)}节点，全灰色`,
        color: 'var(--text-muted)',
      });
    }
    card.appendChild(h('div', {
      class: 'card-note',
      text: "节点颜色 — iKnow 将其放置在哪个会议圈中（iKnow 的分析）。红色标记 "
          + "集团是该店拥有的一个实体；是预留的报警颜色，是 "
          + "出现在任何地方都带有标记。灰色最多只意味着“没有颜色槽” "
          + ` ${full(cuts.slots)}圈子拿一张。`,
    }));
    card.appendChild(legend(nodeLegendRows, 'rect') || h('div'));

    /* -- the graph as the store keeps it, and the one thing added from outside it -- */
    const aug = augmentNote(d, origins);
    const refreshNote = () => aug.update(visibleLinks(true).filter(l => kindAllowed(l.kind)), {
      scorecard: ui.scorecard,
      records: visibleNodes().filter(n => n.kind === 'record').length,
      scoreOnly: scoreOnly.length,
      notInGraph: scoreOnly.filter(n => n.meta.graph_rows === 0).length,
    });
    card.appendChild(aug.el);
    card.appendChild(scorecardSwitch(ui.scorecard, on => {
      ui.scorecard = on;
      syncKindButtons();
      redrawGraph();
    }).el);

    /* -- edge-kind legend, doubling as the filter -- */
    card.appendChild(h('div', { class: 'card-note', text: "边缘颜色 — 哪种链接（点击筛选）" }));
    const kindRow = h('div', { class: 'viz-legend' });
    const kindButtons = new Map();
    for (const k of presentKinds) {
      const km = kindMeta(k);
      const drawn = km.origin === 'derived';
      // A stored kind goes by the predicate of its rows; a drawn one has none to go by.
      const pred = predicates.get(k);
      const btn = h('button', {
        class: 'pill', type: 'button', 'aria-pressed': 'true',
        title: drawn ? `由${km.store}加入；没有谓词，因为没有存储行站在它后面`
                     : `${KIND_LABEL[k] || k}; read from ${km.store}`,
        onclick: () => {
          if (ui.offKinds.has(k)) ui.offKinds.delete(k); else ui.offKinds.add(k);
          syncKindButtons();
          graph.setLinkFilter(activeKindSet());
          refreshNote();
        },
      });
      const key = h('span', { class: `viz-key viz-key-line${drawn ? ' viz-key-dash' : ''}` });
      if (drawn) key.style.setProperty('--key-colour', kindColour.get(k));
      else key.style.background = kindColour.get(k);
      btn.appendChild(key);
      btn.appendChild(h('span', {
        text: `${(!drawn && pred) || KIND_LABEL[k] || k} · ${full(km.count || 0)}`,
      }));
      kindButtons.set(k, btn);
      kindRow.appendChild(btn);
    }
    function syncKindButtons() {
      for (const [k, btn] of kindButtons) {
        // The scorecard's kind is held off by its switch, whatever its own pill says.
        const held = kindHeld(k);
        const on = !ui.offKinds.has(k) && !held;
        btn.disabled = held;
        btn.setAttribute('aria-pressed', String(on));
        btn.style.opacity = on ? '1' : '0.4';
      }
    }
    syncKindButtons();
    card.appendChild(kindRow);

    /* -- layer toggles -- */
    const layerRow = h('div', { class: 'viz-legend' });
    const layerButtons = new Map();
    for (const L of LAYERS) {
      const count = d.nodes.filter(n => layerOfNode(n) === L.key).length;
      const btn = h('button', {
        class: 'pill', type: 'button',
        text: `${L.label} · ${full(count)}`,
        onclick: () => {
          if (L.fixed) return;
          if (ui.layers.has(L.key)) ui.layers.delete(L.key); else ui.layers.add(L.key);
          syncLayerButtons();
          redrawGraph();
        },
      });
      if (L.fixed) btn.disabled = true;
      layerButtons.set(L.key, btn);
      layerRow.appendChild(btn);
    }
    function syncLayerButtons() {
      for (const [k, btn] of layerButtons) {
        const on = ui.layers.has(k);
        btn.setAttribute('aria-pressed', String(on));
        btn.style.opacity = on ? '1' : '0.4';
      }
    }
    syncLayerButtons();
    card.appendChild(h('div', { class: 'card-note', text: "层数" }));
    card.appendChild(layerRow);

    /* -- isolate controls: they scope the graph, so they sit above it -- */
    card.appendChild(h('div', { class: 'card-note', text: "隔离 — 图片所示" }));
    const isoRow = h('div', { class: 'viz-legend' });
    const isoButtons = new Map();
    for (const M of ISOLATE_MODES) {
      const btn = h('button', {
        class: 'pill', type: 'button', title: M.hint,
        text: M.label,
        onclick: () => {
          ui.mode = M.key;
          refreshIso();
          syncIso();
          renderDetail();
          redrawGraph();
          if (graph) graph.focus(null);
        },
      });
      isoButtons.set(M.key, btn);
      isoRow.appendChild(btn);
    }
    card.appendChild(isoRow);
    const isoBanner = h('p', { class: 'card-note' });
    card.appendChild(isoBanner);

    function syncIso() {
      const open = Boolean(ui.openKey);
      for (const [k, btn] of isoButtons) {
        const active = open ? ui.mode === k : k === 'none';
        btn.setAttribute('aria-pressed', String(active));
        btn.style.opacity = active ? '1' : '0.45';
        btn.style.borderColor = active ? 'var(--border-strong)' : '';
        btn.disabled = !open && k !== 'none';
      }
      const total = d.nodes.filter(n => layerOn(layerOfNode(n))).length;
      const hit = d.nodes.filter(n => layerOn(layerOfNode(n)) && isoSet.has(String(n.id))).length;
      isoBanner.textContent = !open
        ? `显示层允许的一切 -${full(total)}节点。打开上面的一个组件来隔离它。`
        : ui.mode === 'only'
          ? `SHOWING ONLY “${clusterName(ui.openKey)}” — ${full(hit)} of ${full(total)} nodes, and only `
            + "两端都在其内部的连杆。单击“显示所有内容”即可恢复其余内容。"
          : ui.mode === 'highlight'
            ? `HIGHLIGHTING “${clusterName(ui.openKey)}” in place — ${full(hit)} of ${full(total)} nodes keep `
              + "他们的颜色，其余的都是灰色的，但仍然被绘制。单击“显示所有内容”即可将其清除。"
            : `显示一切 —${full(total)}节点。 “${clusterName(ui.openKey)}”下面仍然开放， `
              + "这里不再是孤立的了。";
    }

    /* -- graph + detail panel -- */
    const split = h('div');
    sty(split, { display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'flex-start', marginTop: '10px' });
    const holder = h('div');
    sty(holder, { flex: '1 1 560px', minWidth: '0' });
    const panel = h('aside');
    sty(panel, { flex: '0 1 310px', minWidth: '250px' });
    split.appendChild(holder);
    split.appendChild(panel);
    card.appendChild(split);
    card.appendChild(h('p', {
      class: 'card-note',
      text: `iKnow的分析，对于节点颜色：两个人至少在以下情况下是JOINED `
          + ` ${full(cuts.jaccard)}的活动要么被邀请参加，要么是他们都被邀请参加的活动 - 但是 `
          + `a circle is one connected component of those joins, not a clique, so two people share a `
          + `会圈出。单人 `
          + `联动装置只需要一条链条，因此圆内的一对可以共享小于切割的部分，或者 `
          + `什么都没有。在上方开一个圆圈并配对表格标记 `
          + `准确记录哪些行被发射以及哪些行被带入。记分卡线绘制在 `
          + ` ${full(cuts.closeness)}以上；两个聊天被称为相关的${full(cuts.channel_share)}共享 `
          + `参与者。最多${full(cuts.slots)}的圆圈带有一种颜色——超出这个颜色的都是灰色的。`,
    }));
    root.appendChild(grid(card));

    refreshIso();

    graph = forceGraph(holder, {
      nodes: visibleNodes(),
      links: visibleLinks(),
      width: VIEW_W,
      height: VIEW_H,
      expand: split,
      colorFor,
      linkColorFor,
      linkStyleFor: dashDerived(origins),
      onLinkHover: (l, ev, also) => {
        if (!l) { hideTip(); return; }
        const t = edgeTip(l, { nameOf: id => (nodeById.get(id) || {}).label || '(unnamed)', origins,
                              cut: cuts.closeness, colourOf: x => kindColour.get(x.kind) || 'var(--grid)',
                              graphRowsOf: id => { const m = (nodeById.get(id) || {}).meta || {};
                                                   return m.scorecard_only ? m.graph_rows : undefined; } }, also);
        showTip(ev, t.title, t.rows);
      },
      faceFor: nodeFace,
      onSelect: node => showDetail(node),
    });
    graph.setLinkFilter(activeKindSet());
    refreshNote();

    function redrawGraph() {
      if (!graph) return;
      graph.update({ nodes: visibleNodes(), links: visibleLinks() });
      graph.setLinkFilter(activeKindSet());
      refreshNote();
    }

    function refreshIso() {
      const s = new Set();
      if (ui.openKey) {
        for (const n of d.nodes) if (String(n.group) === String(ui.openKey)) s.add(String(n.id));
        if (openComp && Array.isArray(openComp.members)) {
          for (const m of openComp.members) {
            if (m && m.id !== null && m.id !== undefined) s.add(String(m.id));
          }
        }
      }
      isoSet = s;
    }

    /* ---------------- 6. opening one component ---------------- */

    function closeComponent() {
      ui.openKey = null;
      openComp = null;
      refreshIso();
      syncIso();
      drawComponents();
      renderDetail();
      redrawGraph();
      if (graph) graph.focus(null);
    }

    async function openComponent(key) {
      const mine = ++compToken;
      ui.openKey = key;
      if (ui.mode === 'none') ui.mode = ISOLATE_MODES[0].key;
      openComp = null;
      refreshIso();
      /* turn on whatever layer the component lives in, or "only" shows nothing */
      let layersChanged = false;
      for (const n of d.nodes) {
        if (!isoSet.has(String(n.id))) continue;
        const L = layerOfNode(n);
        if (!ui.layers.has(L)) { ui.layers.add(L); layersChanged = true; }
      }
      syncIso();
      drawComponents();
      renderDetail({ loading: true });
      if (layersChanged) syncLayerButtons();
      redrawGraph();
      if (graph) graph.focus(null);

      let payload;
      try {
        payload = await api('social/component', {
          key,
          jaccard: num(cuts.jaccard),
          channel_share: num(cuts.channel_share),
        });
      } catch (err) {
        if (mine !== compToken) return;
        renderDetail({ error: String((err && err.message) || err) });
        return;
      }
      if (mine !== compToken || ui.openKey !== key) return;
      openComp = payload;
      refreshIso();
      syncIso();
      renderDetail();
      redrawGraph();
    }

    function renderDetail(status) {
      detailBox.textContent = '';
      if (!ui.openKey) {
        detailBox.appendChild(h('p', {
          class: 'card-note',
          text: "无圆开放。选择上面的一行——最大的会议圈是最好的第一个。",
        }));
        return;
      }
      const cl = clusterOf(ui.openKey) || {};
      const reported = openComp || {};
      const layer = reported.layer || cl.layer;
      const kind = kindOf(Object.assign({ key: ui.openKey }, cl, {
        is_component: reported.is_component !== undefined ? reported.is_component : cl.is_component,
      }));
      const head = h('div');
      sty(head, { display: 'flex', flexWrap: 'wrap', gap: '8px 12px', alignItems: 'center' });
      head.appendChild(swatch(clusterColour(ui.openKey)));
      head.appendChild(h('h3', { text: clusterName(ui.openKey) }));
      head.appendChild(h('span', { class: 'pill', text: kind }));
      head.appendChild(h('span', { class: 'pill', text: ` ${full(num(cl.members))}成员` }));
      head.appendChild(h('span', { class: 'pill', text: `读取${String(layer || '—')} ` }));
      if (reported.name && String(reported.name) !== clusterName(ui.openKey)) {
        head.appendChild(h('span', {
          class: 'pill', title: "端点为该组件指定的名称",
          text: `端点称之为：${textOf(reported.name)} `,
        }));
      }
      head.appendChild(h('span', { class: 'pill mono', title: "目录键", text: String(ui.openKey) }));
      const spacer = h('span');
      sty(spacer, { flex: '1 1 auto' });
      head.appendChild(spacer);
      head.appendChild(h('button', {
        class: 'ghost', type: 'button', text: "看图↓",
        onclick: () => holder.scrollIntoView({ block: 'center' }),
      }));
      head.appendChild(h('button', { class: 'ghost', type: 'button', text: "关闭", onclick: closeComponent }));
      detailBox.appendChild(head);

      detailBox.appendChild(h('p', {
        class: 'card-note',
        text: `下图中：${ui.mode === 'only'
          ? "只画了这个元件"
          : ui.mode === 'highlight'
            ? "该组件保持其颜色，其他所有内容均保持灰色"
            : "没有什么是孤立的——每个节点都被绘制，包括这个"}。`,
      }));

      if (status && status.loading) {
        detailBox.appendChild(h('div', { class: 'loading', text: "阅读该组件背后的证据......" }));
        return;
      }
      if (status && status.error) {
        detailBox.appendChild(h('div', { class: 'error' }, [
          h('strong', { text: "无法读取该组件的证据。 " }),
          h('span', { text: status.error }),
        ]));
        detailBox.appendChild(h('p', {
          class: 'card-note',
          text: "组件在下图中仍然是隔离的 - 只有规则、成员 "
              + "及其背后的证据缺失，因此这里没有任何内容被猜测 "
              + "他们的位置。",
        }));
        return;
      }
      if (!openComp) {
        detailBox.appendChild(h('div', { class: 'loading', text: "阅读该组件背后的证据......" }));
        return;
      }
      if (openComp.available === false) {
        detailBox.appendChild(h('div', { class: 'empty' }, [h('span', {
          text: "在现在应用的切割处，端点不保留该组​​件的记录。",
        })]));
        return;
      }
      renderComponent(openComp, cl);
    }

    function renderComponent(comp, cl) {
      /* `origin` is the endpoint's own word for whether the rows under this
       * component were measured at request time or read out of the store; it
       * decides only which fallback note is shown when a block comes back empty. */
      const origin = comp.origin || cl.origin;
      const derived = origin !== 'stored';
      const kind = kindOf(Object.assign({}, cl, {
        is_component: comp.is_component !== undefined ? comp.is_component : cl.is_component,
      }));

      /* -- the rule -- */
      detailBox.appendChild(subhead("将这些放在一起的规则"));
      const ruleBox = h('div');
      sty(ruleBox, { border: '1px solid var(--border)', borderRadius: 'var(--r-sm)',
                     padding: '10px 12px', margin: '4px 0 2px' });
      ruleBox.appendChild(h('p', {
        class: 'card-note',
        text: (comp.rule && comp.rule.text) ? String(comp.rule.text) : ruleLine(cl),
      }));
      const params = (comp.rule && comp.rule.params && typeof comp.rule.params === 'object')
        ? comp.rule.params : null;
      const pkeys = params ? Object.keys(params) : [];
      if (pkeys.length) {
        ruleBox.appendChild(h('div', { class: 'card-note', text: "运行时的参数" }));
        for (const k of pkeys) ruleBox.appendChild(kvRow(k, cellOf(params[k])));
      }
      ruleBox.appendChild(h('p', {
        class: 'card-note',
        text: kind === 'stored group'
          ? "此组没有剪辑。本店将其作为实体持有，以下声明 "
            + "就是这么断言的。"
          : kind !== 'bucket'
            ? "按上述切口设置。移动一个，这个圆圈就会变大、缩小或消失——不会 "
              + "记录在商店的动作。"
            : derived
              ? "一个目录桶，而不是一个圆圈：它是规则放置它不能放置的东西的地方 "
                + "位置，因此移动剪辑可以让人们在没有任何记录的情况下进出它 "
                + "在店里换。"
              : "一个目录桶，不是一个圆圈：它下面的语句是直接存储的， "
                + "，商店里没有任何东西可以这样分组。",
      }));
      detailBox.appendChild(ruleBox);

      /* -- members -- */
      const members = Array.isArray(comp.members) ? comp.members : [];
      detailBox.appendChild(subhead(`Members · ${full(members.length)}`));
      if (!members.length) {
        detailBox.appendChild(h('p', { class: 'card-note', text: "端点未列出该组件的成员。" }));
      } else {
        const chips = h('div', { class: 'viz-legend' });
        for (const m of members.slice(0, MEMBER_CAP)) {
          const id = String(m.id);
          const node = nodeById.get(id) || null;
          const bits = [textOf(m.label), textOf(m.kind), `${full(num(m.weight))} rows`];
          if (m.role) bits.push(textOf(m.role));
          if (Array.isArray(m.namespaces) && m.namespaces.length) {
            bits.push(m.namespaces.map(textOf).join(', '));
          }
          const btn = h('button', {
            class: 'pill', type: 'button',
            title: node ? "将该节点置于图中居中并打开其记录"
                        : "该成员未在当前图形视图中绘制",
            text: bits.join(' · '),
            onclick: () => {
              if (!node) return;
              if (!ui.layers.has(layerOfNode(node))) {
                ui.layers.add(layerOfNode(node));
                syncLayerButtons();
                redrawGraph();
              }
              graph.focus(node.id);
              showDetail(node);
              holder.scrollIntoView({ block: 'center' });
            },
          });
          if (!node) btn.style.opacity = '0.55';
          chips.appendChild(btn);
        }
        detailBox.appendChild(chips);
        if (members.length > MEMBER_CAP) {
          detailBox.appendChild(h('p', {
            class: 'card-note',
            text: `Showing ${full(MEMBER_CAP)} of ${full(members.length)} members — this page caps the list here.`,
          }));
        }
        detailBox.appendChild(h('p', {
          class: 'card-note',
          text: "每个名称都会在图表旁边的面板中打开存储在该节点上保存的记录。",
        }));
      }

      /* -- cohesion -- */
      const coh = comp.cohesion;
      if (coh && typeof coh === 'object') {
        detailBox.appendChild(subhead('How solid it is'));
        const dens = num(coh.density);
        detailBox.appendChild(meter({
          value: Math.max(0, Math.min(1, dens)), max: 1,
          label: `${pct(num(coh.internal_edges), num(coh.possible_pairs))} of the pairs inside this `
               + "组件实际上已经清除了障碍——单连杆只需要一根链条，不需要一个团",
        }));
        detailBox.appendChild(kvRow("配对顺利晋级", full(coh.internal_edges)));
        detailBox.appendChild(kvRow("对可能有", full(coh.possible_pairs)));
        detailBox.appendChild(kvRow('density', score(coh.density)));
        detailBox.appendChild(kvRow("里面最弱的重叠", score(coh.min_jaccard)));
        detailBox.appendChild(kvRow("表示内部重叠", score(coh.mean_jaccard)));
        if (coh.cut !== undefined && coh.cut !== null) {
          detailBox.appendChild(kvRow("测量的切口", full(coh.cut)));
        }
        if (coh.note) {
          detailBox.appendChild(h('p', { class: 'card-note', text: String(coh.note) }));
        }
        const wp = coh.weakest_pair;
        if (wp) {
          const detail = (wp.shared !== undefined && wp.union !== undefined)
            ? ` —${cellOf(wp.shared)}与${cellOf(wp.union)}相同，双方都有` : '';
          detailBox.appendChild(callout({
            tone: 'warning',
            title: "该组件挂起的线程",
            body: ` ${textOf(wp.a_label)}和${textOf(wp.b_label)}仅重叠 `
                + ` ${score(wp.jaccard)}${detail}— 其中最薄弱的连接。 `
                + (wp.note ? `端点自己的注释：${textOf(wp.note)}。 ` : '')
                + "只要一个连接链存在，单链接就能使一组保持在一起，因此 "
                + "移动超过该数字足以将该组件分成两部分。什么都没有 "
                + "关于里面的人的信息会随着它的变化而改变。",
          }));
        }
      } else if (derived) {
        detailBox.appendChild(subhead('How solid it is'));
        detailBox.appendChild(h('p', {
          class: 'card-note',
          text: "端点报告没有该组件的内聚力测量，因此未显示任何内容。 "
              + "从一对中得出的密度将是一种装饰，而不是测量。",
        }));
      }

      /* -- evidence -- */
      const ev = comp.evidence && typeof comp.evidence === 'object' ? comp.evidence : {};
      const evKind = String(ev.kind || 'none');
      const limits = (ev.limits && typeof ev.limits === 'object') ? ev.limits : {};
      detailBox.appendChild(subhead("证据"));
      detailBox.appendChild(h('p', {
        class: 'card-note',
        text: EVIDENCE_LABEL[evKind] || `端点报告的“${evKind}”类型的证据。`,
      }));
      if (ev.note) detailBox.appendChild(h('p', { class: 'card-note', text: String(ev.note) }));

      const summary = (ev.summary && typeof ev.summary === 'object') ? ev.summary : null;
      if (summary) {
        const skeys = Object.keys(summary);
        if (skeys.length) {
          detailBox.appendChild(h('div', { class: 'card-note', text: "测量的内容（以数字表示）" }));
          for (const k of skeys) detailBox.appendChild(kvRow(k.replace(/_/g, ' '), cellOf(summary[k])));
        }
      }

      const shared = Array.isArray(ev.shared) ? ev.shared : [];
      const sharedTotal = ev.shared_total === undefined ? shared.length : num(ev.shared_total);
      if (shared.length) {
        detailBox.appendChild(h('div', {
          class: 'card-note',
          text: `该组件每个成员的共同点 ·${full(sharedTotal)} `
              + (ev.shared_kind ? ` · ${textOf(ev.shared_kind)}` : ''),
        }));
        const chips = h('div', { class: 'viz-legend' });
        for (const sh of shared.slice(0, SHARED_CAP)) {
          chips.appendChild(h('span', { class: 'pill', text: evidenceText(sh) }));
        }
        detailBox.appendChild(chips);
        const shownShared = Math.min(shared.length, SHARED_CAP);
        if (shownShared < sharedTotal) {
          detailBox.appendChild(h('p', {
            class: 'card-note',
            text: `Showing ${full(shownShared)} of ${full(sharedTotal)}`
                + (limits.shared !== undefined && shared.length < sharedTotal
                    ? ` — 端点最多发送${full(limits.shared)}个`
                    : ' — capped here')
                + '. A capped list is not a complete one.',
          }));
        }
      }

      const pairs = Array.isArray(ev.pairs) ? ev.pairs : [];
      const pairsTotal = ev.pairs_total === undefined ? pairs.length : num(ev.pairs_total);
      if (pairs.length) {
        const ordered = pairs.slice().sort((a, b) => num(a.jaccard) - num(b.jaccard));
        const shownPairs = ordered.slice(0, PAIR_CAP);
        const knowsFired = pairs.some(x => x.fired !== undefined);
        const firedN = ev.pairs_fired !== undefined ? num(ev.pairs_fired)
          : (knowsFired ? pairs.filter(x => x.fired).length : null);
        const sentFired = knowsFired ? pairs.filter(x => x.fired).length : null;
        const partial = pairs.length < pairsTotal;
        // Three cases, not two. Chaining is only part of the story when some
        // pairs fired and some did not; a component where EVERY pair cleared the
        // cut has no "rest" to have been carried in, and saying otherwise
        // invents a weakness this particular circle does not have.
        const allFired = firedN !== null && pairsTotal > 0 && firedN >= pairsTotal;
        const carried = firedN !== null && firedN > 0 && !allFired;
        detailBox.appendChild(h('p', {
          class: 'card-note',
          text: `${full(pairs.length)} of the ${full(pairsTotal)} pairs the rule measured here are on `
              + "表中，最弱的测量重叠位于第一个。 "
              + (partial
                  ? "端点选择发送哪些，因此屏幕上最弱的行不必是 "
                    + "是该组中最弱的对 - 上面的内聚块报告了该数字 "
                    + "超过所有这些。 "
                  : "这是规则必须处理的每一对。 ")
              + "这里的每个数字都是在请求时计算的；这些都不是商店持有的分数。 "
              + (firedN === null ? ''
                  : allFired
                    ? `${full(pairsTotal)}中的每一个都清除了削减，所以这里没有任何依靠 `
                      + "一条链：每个成员在门槛上方直接与其他成员相遇。 "
                      + "这是本页上圆可以具有的最强形状，但它不是 "
                      + "是普通的一款。"
                  : carried
                    ? ` ${full(firedN)}之${full(pairsTotal)}清关`
                      + (partial && sentFired !== null ? ` （这张桌子上有${full(sentFired)}）` : '')
                      + '; the rest are in this component only because single linkage carried them in '
                      + "成对链上就做到了。"
                    : "他们中没有一个人能够晋级——这正是规则留下每个人的原因 "
                      + "这些是独立存在的，而不是加入到任何东西中。什么都没有 "
                      + "在这里进行，因为没有发射：这些是未遂事件，并且 "
                      + "降低上面的削减是吸引他们进来的原因。"),
        }));
        const cols = ['one', "其他", "的共同点", "两侧", 'overlap'];
        if (knowsFired) cols.push("晋级了吗？");
        cols.push('examples');
        const scroll = h('div');
        sty(scroll, { maxHeight: '340px', overflowY: 'auto' });
        scroll.appendChild(plainTable(cols, shownPairs.map(pr => {
          const r = [
            textOf(pr.a_label !== undefined ? pr.a_label : pr.a),
            textOf(pr.b_label !== undefined ? pr.b_label : pr.b),
            cellOf(pr.shared), cellOf(pr.union), score(pr.jaccard),
          ];
          if (knowsFired) {
            r.push(pr.fired ? "是的——它发射了"
              : carried ? "no — 由链条携带"
                        : "不——这里没有发射任何东西，所以没有任何东西把它带进来");
          }
          r.push(cellOf(pr.examples));
          return r;
        })));
        detailBox.appendChild(scroll);
        const capBits = [];
        if (shownPairs.length < pairs.length) {
          capBits.push(`本页显示的是${full(shownPairs.length)}最弱的 `
                     + ` ${full(pairs.length)}已发送的行`);
        }
        if (pairs.length < pairsTotal) {
          capBits.push(`the endpoint sent ${full(pairs.length)} of ${full(pairsTotal)} pairs`
                     + (limits.pairs !== undefined ? `, capping at ${full(limits.pairs)}` : ''));
        }
        if (limits.examples !== undefined) {
          capBits.push(`每行最多携带${full(limits.examples)}具体示例`);
        }
        if (capBits.length) {
          detailBox.appendChild(h('p', {
            class: 'card-note', text: `Capped: ${capBits.join('; ')}.`,
          }));
        }
      } else if (derived) {
        detailBox.appendChild(h('p', {
          class: 'card-note',
          text: "端点报告该组件没有成对重叠。规则可以在哪里 "
              + "没有放置节点，没有对可显示 - 缺席就是发现。",
        }));
      }

      /* -- the statements, for a stored component -- */
      const triples = Array.isArray(comp.triples) ? comp.triples : [];
      if (triples.length) {
        detailBox.appendChild(subhead(kind === 'bucket'
          ? `下面的陈述 ·${full(triples.length)} `
          : `The statements that assert it · ${full(triples.length)}`));
        const confs = triples.map(t => Number(t.confidence)).filter(Number.isFinite);
        const lo = confs.length ? Math.min(...confs) : null;
        const hi = confs.length ? Math.max(...confs) : null;
        const srcs = [];
        for (const t of triples) {
          for (const src of (Array.isArray(t.sources) ? t.sources : [])) {
            const txt = textOf(src);
            if (txt !== '—' && !srcs.includes(txt)) srcs.push(txt);
          }
        }
        detailBox.appendChild(h('p', {
          class: 'card-note',
          text: (kind === 'bucket'
                  ? `${full(triples.length)} statements in the store sit under this row. `
                  : ` ​​${full(triples.length)}语句断言该组。 `)
              + (confs.length
                  ? (near(lo, hi)
                      ? `每一张都带着自信${score(lo)}。 `
                      : `他们的信心从${score(lo)}到${score(hi)}。 `)
                  : '')
              + (srcs.length
                  ? `在其上解码的摄取源：${srcs.join(', ')}。`
                  : "上没有解码任何摄取源。"),
        }));
        const tscroll = h('div');
        sty(tscroll, { maxHeight: '340px', overflowY: 'auto' });
        tscroll.appendChild(plainTable(
          ['subject', 'predicate', 'object', 'confidence', 'ingest sources', 'asserted'],
          triples.slice(0, TRIPLE_CAP).map(t => [
            textOf(t.subject_label), textOf(t.predicate), cellOf(t.object),
            score(t.confidence), cellOf(t.sources),
            t.asserted ? day(t.asserted) : '—',
          ])));
        detailBox.appendChild(tscroll);
        if (triples.length > TRIPLE_CAP) {
          detailBox.appendChild(h('p', {
            class: 'card-note',
            text: `Showing ${full(TRIPLE_CAP)} of ${full(triples.length)} statements — capped here.`,
          }));
        }
      } else if (!derived) {
        detailBox.appendChild(subhead("断言它的语句"));
        detailBox.appendChild(h('p', {
          class: 'card-note',
          text: `该行下的语句报告为已存储，但端点返回 `
              + "没有一个。没有它们，就没有任何东西可以向读者展示，所以什么也没有显示。",
        }));
      }
    }

    syncIso();
    renderDetail();
    if (ui.openKey) openComponent(ui.openKey);

    /* ---------------- 7. the node detail panel ---------------- */

    function panelShell(title, kids) {
      panel.textContent = '';
      panel.appendChild(h('div', { class: 'card-note', text: title }));
      for (const k of kids) if (k) panel.appendChild(k);
    }

    const row = kvRow;

    let selectedNode = null;

    function showDetail(node) {
      selectedNode = node;
      if (!node) {
        panelShell("如何阅读此内容", [
          h('p', { class: 'card-note',
            text: "单击一个节点 - 或下面列表中的名称 - 查看商店的实际内容 "
                + "对此持保留态度。这里没有总结任何未记录在案的内容。" }),
          keyList([
            ["节点尺寸", "商店中的行命名它"],
            ["节点颜色", "它降落的圆圈"],
            ["红色节点", "商店作为实体持有的团体"],
            ["灰色节点", "在您隔离的组件之外"],
            ["边色", "它所在行的谓词 — 参见上面的药丸"],
            ['dashed edge', "：亲属记分卡得分等于或高于削减"],
            ["褪色节点", "没有链接能够通过当前过滤器"],
          ]),
          h('p', { class: 'card-note',
            text: "键盘：Tab 按大小顺序遍历节点，Enter 选择，Escape 清除， "
                + "箭头平移、+ 和 − 缩放、0 重新调整、f 填充窗口。" }),
        ]);
        return;
      }
      const m = node.meta || {};
      const kids = [];
      kids.push(h('h3', { text: node.label || '' }));
      const tags = h('div', { class: 'viz-legend' });
      tags.appendChild(h('span', {
        class: 'pill' + (node.kind === 'explicit_group' ? ' pill-critical' : ''),
        text: node.kind === 'explicit_group' ? "存储组·图中的一个实体"
            : node.kind === 'owner' ? "你·nm_isCurrentUser 锚点"
            : node.kind === 'org' ? 'organisation'
            : node.kind === 'channel' ? "群聊"
            : node.kind === 'record' ? (m.class || 'record')
            : m.scorecard_only ? (m.graph_rows === 0 ? "人 · 仅在记分卡中，图表中没有行"
                                                     : "人·这里只求记分卡分数")
            : 'person',
      }));
      if (layerOfNode(node) !== 'records') {   // the switch's nodes are in no component
        tags.appendChild(h('button', {
          class: 'pill', type: 'button', text: clusterName(node.group),
          title: 'open the meeting circle iKnow placed this node in (iKnow’s analysis)',
          onclick: () => { openComponent(node.group); if (inspectorCard) inspectorCard.scrollIntoView({ block: 'start' }); },
        }));
      }
      if (m.retracted) tags.appendChild(h('span', { class: 'pill pill-critical', text: "实体收回" }));
      kids.push(tags);

      if (node.kind === 'channel') {
        kids.push(row("消息行", full(m.message_rows)));
        kids.push(row("传入/传出", `${full(m.incoming)} / ${full(m.outgoing)}`));
        kids.push(row("明显的手柄", full(m.handles)));
        kids.push(row('apps', full(m.apps)));
        kids.push(row("第一/最后", `${day(m.first_contact)} → ${day(m.last_contact)}`));
      } else if (node.kind === 'explicit_group') {
        kids.push(row('class', m.class || '—'));
        kids.push(row('members', full(m.members)));
        kids.push(row('confidence', score(m.confidence)));
        kids.push(row('asserted', day(m.asserted)));
        kids.push(row('ingest sources', (m.sources || []).join(', ') || '—'));
        kids.push(row('named in the store', m.named ? 'yes' : 'no'));
        kids.push(row("共享圈代币", full(m.circle_tokens)));
      } else if (node.kind === 'org') {
        kids.push(row('class', m.class || '—'));
        kids.push(row("人附在这里", full(m.employees_here)));
      } else if (node.kind === 'record') {
        kids.push(row('class', m.class || '—'));
        kids.push(row("向人们存储行", full(m.rows)));
      } else {
        kids.push(row("怎么命名的", m.label_source || '—'));
        kids.push(row("活动受邀·已出席", full(m.attended)));
        kids.push(row("活动组织 · 有组织者", full(m.organized)));
        kids.push(row("事件发送·日历事件发送器", full(m.invited)));
        kids.push(row("电话/电子邮件", `${full(m.phones)} / ${full(m.emails)}`));
        kids.push(row('graph facts', full(m.facts)));
        kids.push(row("交互", full(m.interactions)));
        if (m.interactions) {
          kids.push(row("传入/传出", `${full(m.incoming)} / ${full(m.outgoing)}`));
          kids.push(row("第一次/最后一次接触", `${day(m.first_contact)} → ${day(m.last_contact)}`));
        }
        kids.push(row("家人朋友·记分卡", score(m.closeness)));
        if (m.claims && m.claims.length) {
          kids.push(h('div', { class: 'card-note', text: "记分卡声称的内容" }));
          for (const cl2 of m.claims) kids.push(row(cl2.label, score(cl2.score)));
        }
        if (m.namespaces && m.namespaces.length) {
          kids.push(row("解析为", m.namespaces.join(', ')));
        }
        if (m.retracted) {
          kids.push(h('p', { class: 'card-note',
            text: `活动实体消失了 -${full(m.expired_rows)}行在撤回中仍然存在 `
                + `存档，撤回${day(m.retracted_at)}，并保留紧密度分数。` }));
        }
      }
      kids.push(h('div', { class: 'card-note', text: "正在加载剩余的记录..." }));
      panelShell("选定节点", kids);
      loadDetail(node);
    }

    async function loadDetail(node) {
      let detail = detailCache.get(node.id);
      if (!detail) {
        try {
          detail = await api('social/node', { id: node.id });
        } catch (err) {
          detail = { error: String(err.message || err) };
        }
        detailCache.set(node.id, detail);
      }
      if (selectedNode !== node) return;
      const tail = panel.lastChild;
      if (tail) tail.remove();
      if (detail.error) {
        panel.appendChild(h('p', { class: 'card-note', text: detail.error }));
        return;
      }
      if (detail.channel) {
        panel.appendChild(h('div', { class: 'card-note', text: "应用程序" }));
        for (const a of detail.apps || []) {
          panel.appendChild(row(a.app || a.domain || '—', `${full(a.n)} · ${day(a.first_ts)}→${day(a.last_ts)}`));
        }
        return;
      }
      if ((detail.handles || []).length) {
        panel.appendChild(h('div', { class: 'card-note', text: "可到达" }));
        for (const hd of detail.handles) {
          panel.appendChild(row(hd.label || hd.kind, hd.value));
        }
      }
      if ((detail.events || []).length) {
        panel.appendChild(h('div', { class: 'card-note',
          text: `日历记录·${full(detail.events.length)}行` }));
        for (const e of detail.events.slice(0, 8)) {
          panel.appendChild(row(`${e.day || '—'} · ${e.role}`, e.title || '(untitled)'));
        }
        if (detail.events.length > 8) {
          panel.appendChild(h('p', { class: 'card-note',
            text: `显示${full(detail.events.length)}的最新 8 个 ` }));
        }
      }
      if ((detail.facts || []).length) {
        panel.appendChild(h('div', { class: 'card-note',
          text: `图形报表·${full(detail.facts.length)} ` }));
        for (const f of detail.facts.slice(0, 10)) {
          panel.appendChild(row(f.predicate, f.kind === 'entity' ? "实体参考"
            : String(f.value ?? '').slice(0, 60)));
        }
        if (detail.facts.length > 10) {
          panel.appendChild(h('p', { class: 'card-note',
            text: `显示 10 条${full(detail.facts.length)}语句` }));
        }
      }
    }

    showDetail(null);

    /* ---------------- 8. the circles, as a list ---------------- */

    {
      const bySize = (a, b) => num(b.members) - num(a.members);
      const drawn = comps.slice().sort(bySize).concat(filed.slice().sort(bySize));
      root.appendChild(grid(ours(figure({
        title: "圈子，以及没有圈子容纳的人",
        note: `${full(cuts.jaccard)}会议重叠、群聊共享单联动 `
            + ` ${full(cuts.channel_share)}参与者手柄。第一个${full(comps.length)}柱是 `
            + `圆圈；它们下面的${full(filed.length)}是目录存储桶 - 所有者、 `
            + `雇主和他们的雇员，聊天没有其他聊天重叠，而且人没有圈子 `
            + `成立。一个人的圆圈不是一个圆圈，所以这些人被报告为无名之辈，而不是 `
            + `than dressed up as a group. One series, one colour: the row label is the identity here, `
            + `吧。单击任意栏可在上面的检查器中打开该行。`,
        chart: bars(drawn.map(x => ({
          label: clusterName(x.key),
          value: x.members,
          meta: "节点",
          onclick: () => {
            openComponent(x.key);
            if (inspectorCard) inspectorCard.scrollIntoView({ block: 'start' });
          },
        })), { labelW: 240 }),
        table: tableView(['row', 'nodes', 'kind', 'layer', "会议所有成员共享"],
          drawn.map(x => [
            clusterName(x.key), full(x.members), kindOf(x), x.layer,
            x.shared_events === null || x.shared_events === undefined ? '—' : full(x.shared_events),
          ])),
      }))));
    }

    /* ---------------- 9. what the edge weight really means ---------------- */

    const co = d.co_attendance_weights || [];
    const coPairs = co.reduce((s, r) => s + r.pairs, 0);
    root.appendChild(grid(
      ours(figure({
        title: "会议重叠是密度，而不是亲密程度",
        note: `iKnow 每两个受邀参加同一活动的人配对 —${full(coPairs)}配对超过 `
            + ` ${full(c.attendee_events)}日历活动与参加者。两人为会议提供食物 `
            + "圆圈 和 未在图中绘制，因为商店中没有一行连接两个受邀者。 "
            + "定期会议是商店中的一项活动，因此无论召开多少次，它都算一次 "
            + "重复；许多共同的活动意味着许多共同的邀请，而不是友谊。",
        chart: columns(co.map(r => ({ label: String(r.weight), value: r.pairs })),
          { labelEvery: 2 }),
        table: tableView(["会议的共同点", 'pairs'],
          co.map(r => [full(r.weight), full(r.pairs)])),
      })),
      figure({
        title: "亲属关系记分卡上的家人和朋友的分数",
        note: ` ${full(c.scored_people)}人在亲属关系中携带家人和朋友分数 `
            + "记分卡，商店的一个单独的表，在图之外。这些乐队是 iKnow 的。 "
            + `几乎所有的人都坐在一排，只有${full(c.above_closeness_cut)}  `
            + `达到了 iKnow 对${full(cuts.closeness)}的剪辑——这就是顶级的原因 `
            + "列出的是入围名单而不是排名。",
        chart: (() => {
          const rows = (d.closeness_bands || []).map(b => ({ label: b.band, value: b.people }));
          let top = 0;
          rows.forEach((r, i) => { if (r.value > rows[top].value) top = i; });
          return bars(rows, { emphasis: top, labelW: 110 });
        })(),
        table: tableView(['band', 'people'],
          (d.closeness_bands || []).map(b => [b.band, full(b.people)])),
      }),
    ));

    /* ---------------- 10. the layers barely touch ---------------- */

    root.appendChild(grid(
      ours(figure({
        title: "日历和消息日志到达同一个人的距离有多远",
        note: "两个人群：通过图表中的日历事件接触到的人群，以及 "
            + "人的交互日志，一个单独的商店，解析为通过其 "
            + "手柄索引。 “In Both”是 iKnow 通过图 id 将两者连接起来；商店没有保留 "
            + 'such count.',
        chart: bars([
          { label: "人", value: c.calendar_people },
          { label: "已解析日志量的人", value: c.volume_resolved },
          { label: "两者都有", value: c.volume_on_calendar_people },
          { label: "群聊命名可解决的人", value: c.channels_with_resolved_person },
          { label: 'group chats in total', value: c.channels },
        ], { emphasis: 2, labelW: 230 }),
        table: tableView(['population', 'people'], [
          ['reached via the calendar', full(c.calendar_people)],
          ["解析日志量", full(c.volume_resolved)],
          ["两者都有", full(c.volume_on_calendar_people)],
          ["可见不同的聊天手柄", full(c.channel_handles)],
          ['chats with a resolvable person', full(c.channels_with_resolved_person)],
          ["聊天记录", full(c.channels)],
        ]),
      })),
      (() => {
        const chans = d.nodes.filter(n => n.kind === 'channel')
          .sort((a, b) => b.weight - a.weight);
        const cap = Math.min(20, chans.length);
        return figure({
          title: "店里保留的群聊名字",
          note: ` ${full(chans.length)}频道中的交互日志，单独存储在外部 `
              + `图；他们没有被卷入其中。显示最繁忙的${full(cap)} `
              + `${full(chans.length)}; the table holds them all.`,
          chart: bars(chans.slice(0, cap).map(n => ({
            label: n.label || '(unnamed)', value: n.weight,
          })), { labelW: 210 }),
          table: tableView(['channel', "消息行", 'in', 'out', 'handles', 'last'],
            chans.map(n => [n.label || '(unnamed)', full(n.meta.message_rows), full(n.meta.incoming),
                            full(n.meta.outgoing), full(n.meta.handles), day(n.meta.last_contact)])),
        });
      })(),
    ));

    /* ---------------- 11. the fallback list ---------------- */

    const roster = h('section', { class: 'card card-wide' });
    roster.appendChild(h('header', { class: 'card-head' }, [
      h('h3', { text: "每个节点都是一个列表——图并不是唯一的方式" }),
    ]));
    roster.appendChild(h('p', {
      class: 'card-note',
      text: `所有${full(d.nodes.length)}节点，可排序，每个节点都放置有 iKnow 会议圈。 `
          + "选择上图中该节点居中的行并填充详细信息面板。 "
          + "图片后面没有隐藏任何内容。",
    }));

    const COLS = [
      { key: 'label', label: "名称", get: n => n.label || '', num: false },
      { key: 'kind', label: "类", get: n => n.kind, num: false },
      { key: 'group', label: "圆（iKnow）", get: n => clusterName(n.group), num: false },
      { key: 'weight', label: "行命名它", get: n => num(n.weight), num: true },
      { key: 'attended', label: "活动受邀参加", get: n => num(n.meta.attended), num: true },
      { key: 'interactions', label: "日志消息", get: n => num(n.meta.interactions ?? n.meta.message_rows), num: true },
      { key: 'closeness', label: 'family-and-friends', get: n => n.meta.closeness ?? null, num: true },
    ];

    const wrap = h('div', { class: 'viz-table-wrap' });
    const table = h('table', { class: 'viz-table' });
    const thead = h('thead');
    const tbody = h('tbody');

    function drawRoster() {
      thead.textContent = '';
      const tr = h('tr');
      for (const col of COLS) {
        tr.appendChild(h('th', {
          text: col.label + (ui.sortKey === col.key ? (ui.sortDir < 0 ? ' ↓' : ' ↑') : ''),
          onclick: () => {
            if (ui.sortKey === col.key) ui.sortDir = -ui.sortDir;
            else { ui.sortKey = col.key; ui.sortDir = col.num ? -1 : 1; }
            drawRoster();
          },
        }));
      }
      thead.appendChild(tr);

      const col = COLS.find(x => x.key === ui.sortKey) || COLS[0];
      const rows = d.nodes.slice().sort((a, b) => {
        const va = col.get(a), vb = col.get(b);
        if (col.num) return (num(va) - num(vb)) * ui.sortDir;
        return String(va).localeCompare(String(vb)) * ui.sortDir;
      });

      tbody.textContent = '';
      for (const n of rows) {
        const tr2 = h('tr');
        const reveal = () => {
          if (!ui.layers.has(layerOfNode(n))) {
            ui.layers.add(layerOfNode(n));
            syncLayerButtons();
            redrawGraph();
          }
          graph.focus(n.id);
          showDetail(n);
          holder.scrollIntoView({ block: 'center' });
        };
        for (const cdef of COLS) {
          const v = cdef.get(n);
          const text = cdef.key === 'closeness' ? score(v)
                     : cdef.num ? full(num(v)) : String(v);
          if (cdef.key === 'label') {
            // the row's handle is a real button: reachable by keyboard, and it
            // carries the pointer affordance from the shared .ghost style
            tr2.appendChild(h('td', {}, [
              h('button', { class: 'ghost', type: 'button', text, onclick: reveal,
                            title: "将该节点置于上图中的中心" }),
            ]));
          } else {
            tr2.appendChild(h('td', { text }));
          }
        }
        tbody.appendChild(tr2);
      }
    }
    table.appendChild(thead);
    table.appendChild(tbody);
    wrap.appendChild(table);
    roster.appendChild(wrap);
    drawRoster();
    root.appendChild(grid(roster));

    /* ---------------- 12. the stakes ---------------- */

    if (c.retracted_close_people) {
      root.appendChild(callout({
        title: "实时图表不再包含的人的分数",
        body: ` ${full(c.retracted_close_people)}本页上面画的人的亲密度 `
            + `cut 在图表中根本没有留下任何活动实体 - 图表仅将其事实保留在其内部 `
            + `撤回存档，而记分卡上仍保留其紧密度分数。 `
            + "分数超过了记录。",
      }));
    }

    root.appendChild(h('p', {
      class: 'card-note',
      text: `与与会者一起阅读${full(c.attendee_events)}日历活动， `
          + ` ${full(c.scored_people)}得分人员和${full(c.channels)}命名通道，在 `
          + `${full(cuts.jaccard)}和${full(cuts.channel_share)}共享聊天的 Jaccard 剪切 `
          + "参与者。该页面上的所有内容都是在页面加载时计算的；它不存储任何内容。",
    }));
  }

  /* ---------- one slider, labelled and read out ---------- */

  function cutControl({ label, hint, min, max, step, value, fmt, onchange }) {
    const id = nextId('cut');
    const box = h('div');
    sty(box, { display: 'flex', flexDirection: 'column', gap: '5px', flex: '1 1 280px', minWidth: '240px' });
    box.appendChild(h('label', { class: 'card-note', for: id, text: label }));
    const row = h('div');
    sty(row, { display: 'flex', alignItems: 'center', gap: '10px' });
    const input = h('input', { type: 'range', id, min, max, step, value: String(value) });
    sty(input, { flex: '1 1 auto', minWidth: '0' });
    const out = h('span', { class: 'mono', text: fmt(num(value)) });
    sty(out, { minWidth: '44px', textAlign: 'right', fontVariantNumeric: 'tabular-nums',
               color: 'var(--text-primary)' });
    input.addEventListener('input', () => { out.textContent = fmt(Number(input.value)); });
    input.addEventListener('change', () => onchange(Number(input.value)));
    row.appendChild(input);
    row.appendChild(out);
    box.appendChild(row);
    box.appendChild(h('div', { class: 'card-note', text: hint }));
    cutInputs.push(input);
    return { box, input, out };
  }
}
