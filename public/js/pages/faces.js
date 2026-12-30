/* faces.js — the Photos face layer, told at the strength the data supports.
 *
 * The face layer is easy to over-read, so the page is organised around six
 * measurements, all computed by /api/faces at request time and none of them
 * written here:
 *
 *   1. The face-cluster reference is NOT an opaque token, though it is easy
 *      to take for a 32-byte one-way one. It is plaintext of a documented shape,
 *      and the page shows the anatomy and the resolution rate.
 *   2. The graph points at many clusters and can NAME almost none of them.
 *      The funnel counts how many clusters are actually joined to names,
 *      phones and family scores, and the page leads with that number.
 *   3. The soft-biometric columns are charted as COVERAGE, never as a profile —
 *      no code-to-label table ships in the bundle, so a demographics chart would
 *      be inventing the meaning of integers.
 *   4. The location columns are measured, not assumed: the page says whether
 *      they hold anything, and counts the assets with a latitude in range.
 *   5. Cluster size always comes from the real face join. The cached count is
 *      shown only as the size of its own error.
 *   6. Scene classification needs a two-hop path. Taking the short one does not
 *      fail — it silently answers about a different set of photographs, which
 *      is worse, so both numbers are shown side by side.
 *
 * The part that IS populated is a co-occurrence
 * network of who stands next to whom in photographs, with no names in it.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, columns, lines, meter, hero, legend,
         tableView, full, pct, day, month, SERIES } from '../viz.js';
import { forceGraph } from '../force.js';
import { openCluster, clusterFace } from '../facedrawer.js';

export const meta = {
  id: 'faces',
  nav: "人脸索引",
  group: "系统推断",
  kicker: "照片人脸簇",
  title: "您的 Mac 会保留照片库中人物的脸部索引",
  blurb: "将图中的人绑定到 Photos 中的人脸簇的引用是明文， "
       + "不是哈希，因此 iKnow 可以通过一个字符串比较将它们连接起来。此页统计有多少个 "
       + 'those faces have a name, and draws who appears in photos with whom (iKnow’s analysis).',
};

/* ---------- formatting only. No value is written in this file. ---------- */

const ACCENT = SERIES(0);
const SECOND = SERIES(1);
const MUTED = 'var(--text-muted)';

const NET_W = 1080;
const NET_H = 620;

const grid = kids => h('div', { class: 'grid' }, kids.filter(Boolean));

const note = text => h('p', { class: 'card-note', text });

const s = n => (n === 1 ? '' : 's');
const isAre = n => (n === 1 ? 'is' : 'are');
const clusterWord = n => (n === 1 ? 'cluster' : 'clusters');

/* Bar values carry their own noun so a count of one does not read "1 clusters".
 * `unit` cannot do this — it is a fixed string appended to every row. */
const counted = (one, many) => v => `${full(v)} ${v === 1 ? one : many}`;

/* A `wide` card sets grid-column: 1 / -1, which keeps the tracks it spans
 * occupied; a normal card sharing that grid is then squeezed into one narrow
 * track. So wide cards always get a grid of their own. */
const wideGrid = card => h('div', { class: 'grid' }, [card]);

/** A cluster label: a fragment of its local UUID. There are no names to show. */
const tag = c => (c.prefix || c.label || String(c.id || '')).toLowerCase();

const bytes = n => {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let v = n, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
};

const conf = v => (v === null || v === undefined ? '—' : Number(v).toFixed(3));

/** 'YYYY-MM' -> unix seconds at the first of that month, for the time axis. */
const monthTs = m => Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1) / 1000;

/** Sparse month rows -> a dense run, so empty months read as empty. */
function denseMonths(rows) {
  if (!rows.length) return [];
  const by = new Map(rows.map(r => [r.month, r]));
  const out = [];
  const [y0, m0] = [Number(rows[0].month.slice(0, 4)), Number(rows[0].month.slice(5, 7))];
  const last = rows[rows.length - 1].month;
  let y = y0, m = m0;
  for (let guard = 0; guard < 1200; guard += 1) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(by.get(key) || { month: key, assets: 0, videos: 0, people: 0, assets_with_face: 0 });
    if (key === last) break;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/* ================================================================== page */

export async function render(root) {
  const [d, net] = await Promise.all([api('faces'), api('faces/network')]);

  const f = d.funnel;
  const cl = d.clusters;
  const an = d.anatomy;

  /* The graph half of this page works without the photo library; nothing else
   * does. Say so and stop, rather than drawing empty charts. */
  if (!cl || !cl.person_rows) {
    root.appendChild(hero({
      value: f.total,
      label: "人脸簇参考，指向不在这里的照片库",
      detail: "参考文献、它们的形状和它们的分辨率机制仍然可读。 "
            + "他们指向的所有内容都存在于照片库中，而该捆绑包中没有 "
            + "具有簇大小、共现网络、生物识别列和 "
            + "记忆全部不可用，不是空的。",
    }));
    root.appendChild(sectionIdentifier(d, an));
    root.appendChild(h('div', { class: 'grid' }, [
      h('div', { class: 'card' }, [
        h('div', { class: 'card-head' }, [h('h3', { text: "照片库不在此捆绑包中" })]),
        note("此点以下的每个面板都直接读取照片库：簇大小、 "
           + "人脸共现图、软生物特征列、位置列、 "
           + "月卷、回忆和场景分类器。它们都无法计算 "
           + "单从图表来看，本页不会画什么图表。"),
      ]),
    ]));
    return;
  }

  /* ---------------- lead ---------------- */

  root.appendChild(hero({
    value: `${full(f.named_anywhere)} of ${full(f.total)}`,
    label: "面簇的图形点可以在本机上的任何位置命名",
    detail: `${full(f.total)}的每一个参考都解析到照片库中 — `
          + `标识符为明文，匹配率为${pct(f.resolved_in_photos, f.total)}。 `
          + `该图无法说出他们中的任何一个：${full(f.named_in_graph)}携带一个 `
          + `name in the graph, ${full(f.named_in_photos)} ${isAre(f.named_in_photos)} named inside `
          + `Photos` + (f.named_anywhere === f.named_in_graph && f.named_anywhere === f.named_in_photos
              ? `, and the two sets are the same ${clusterWord(f.named_anywhere)}.`
              : `; ${full(f.named_anywhere)} ${clusterWord(f.named_anywhere)} carry a name in either.`),
  }));

  root.appendChild(h('div', { class: 'grid grid-tight' }, [
    statTile({
      label: 'face clusters referenced by the graph',
      value: f.total,
      sub: `out of ${full(cl.person_rows)} clusters Photos holds, `
         + ` ${full(cl.with_faces)}其中至少有一张面`,
    }),
    statTile({
      label: "带有可拨手柄的",
      value: f.steps.find(x => x.key === 'handle').n,
      sub: `和${full(f.steps.find(x => x.key === 'card').n)}带有联系人卡参考`,
    }),
    statTile({
      label: 'faces detected and stored',
      value: cl.face_rows,
      sub: ` ${full(cl.faces_clustered)}分配到一个集群， `
         + ` ${full(cl.faceprints.n)}带有存储的脸部指纹 (${bytes(cl.faceprints.bytes)})`,
    }),
    statTile({
      label: "人在共同亮相网络",
      value: net.nodes.length,
      sub: `联动${full(net.links.length)}共现边缘${s(net.links.length)}过 `
         + ` ${full(net.assets_with_two)}持有不止一张脸的照片`
         + (d.messaging ? ` ·消息存储及${full(d.messaging.handles)}操作` : ''),
    }),
  ]));

  /* ---------------- 1. the identifier is plaintext ---------------- */

  root.appendChild(sectionIdentifier(d, an));

  /* ---------------- 2. what it can and cannot name ---------------- */

  root.appendChild(sectionFunnel(d, f, cl));

  /* ---------------- 3. the co-appearance network ---------------- */

  root.appendChild(sectionNetwork(d, net));

  /* ---------------- 4. cluster sizes, from the real join ---------------- */

  root.appendChild(sectionClusters(d, cl));

  /* ---------------- 5. the stale cache ---------------- */

  root.appendChild(sectionCache(cl));

  /* ---------------- 6. soft biometrics, as coverage ---------------- */

  if (d.biometrics) root.appendChild(sectionBiometrics(d.biometrics));

  /* ---------------- 7. the location column that holds nothing ------------- */

  if (d.geography) root.appendChild(sectionGeography(d.geography));

  /* ---------------- 8. volume over time ---------------- */

  root.appendChild(sectionTimeline(d.timeline));

  /* ---------------- 9. the narratives it wrote by itself ---------------- */

  if (d.memories) root.appendChild(sectionMemories(d.memories));

  /* ---------------- 10. the scene classifier and its two hops ------------- */

  if (d.scenes) root.appendChild(sectionScenes(d.scenes));
}

/* ================================================================ sections */

function sectionIdentifier(d, an) {
  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: 'The face reference is plaintext, not a hash' }));

  const car = d.carriers.filter(c => c.present);
  const carrierRows = car.map(c => ({
    label: c.table,
    value: c.resolved,
    meta: `of ${c.identifiers} identifier${s(c.identifiers)} carried — ${c.blurb}`,
    color: c.resolved === c.identifiers ? ACCENT : MUTED,
  }));

  const shape = an ? an.masked_shapes[0] : null;

  box.appendChild(grid([
    figure({
      title: "每个带有该标识符的商店，以及是否解析",
      note: an
        ? `现已测量：所有${full(an.values)}均不同 `
        + `identifiers are ${an.lengths.join(' / ')} characters drawn from a `
        + `${full(an.charset_size)}-character alphabet — "${an.charset}" — where base64 needs `
        + `${full(an.base64_alphabet_size)}. Decoding one as base64 yields `
        + ` ${an.b64_decoded_bytes.join(' / ')}字节，而不是${full(an.sha256_bytes)}SHA-256 `
        + `会给出，因为解码器会默默地丢弃不在其范围内的字符 `
        + `字母表。这就是它传递哈希值的原因：32 字节哈希值的未填充的 base64 是 `
        + `也是这个长度。以纯文本形式与照片库中的本人进行比较 `
        + `标识符，这里的每个存储都解析为${pct(d.resolution.resolved, d.resolution.identifiers)}。`
        : "该图中不存在人脸簇参考。",
      chart: carrierRows.length
        ? bars(carrierRows, { width: 760, labelW: 190, rowH: 34, unit: " 已解决" })
        : h('div', { class: 'empty', text: "此捆绑包中没有商店带有面部参考" }),
      table: tableView(
        ['store', 'table', "行承载它", "独特标识符", "存储表格", "在照片中解析"],
        d.carriers.map(c => [c.store, c.table, full(c.rows), full(c.identifiers),
                             full(c.forms), c.present ? full(c.resolved) : "商店缺席"])),
    }),
    figure({
      title: "值由什么组成",
      note: an
        ? `下面的形状是将每个十六进制数字替换为 x 的实际值，因此 `
        + `结构可见，无标识符。 ` + (an.masked_shapes.length === 1
          ? `所有${full(an.values)}均采用这一形状：a `
          : `最常见的形状是 `)
        + `${an.head_len.join('/')}-character identifier, ${full(an.heads_distinct)} of them `
        + `不同，后跟${full(an.scope_len)}字符库范围标记` + (an.scopes_distinct === 1
          ? ` 每个值都相同。哈希不会有恒定的尾部，并且它不会 `
            + `由十六进制构建。`
          : `, ${full(an.scopes_distinct)} distinct markers across the whole set.`)
        : '',
      chart: an ? anatomyCard(an) : h('div', { class: 'empty', text: "没什么可描述的" }),
      table: an ? tableView(['property', 'measured'], [
        ["独特标识符", full(an.values)],
        ['length in characters', an.lengths.join(' / ')],
        ["字母表", an.charset],
        ["字母大小", ` ${full(an.charset_size)}（base64 使用${full(an.base64_alphabet_size)}）`],
        ["标识符部分", ` ${an.head_len.join('/')}字符，${full(an.heads_distinct)}不同`],
        ["常数范围后缀", `${full(an.scope_len)} chars, ${full(an.scopes_distinct)} distinct value`],
        ['bytes from a base64 decode', an.b64_decoded_bytes.join(' / ')],
        ["字节", full(an.sha256_bytes)],
      ]) : null,
    }),
  ]));

  /* how the reference is stored: the reified statement and its facets */
  const st = d.statement;
  const facetRows = st.facets.map(x => ({
    label: x.label || x.facet,
    value: x.distinct_objects,
    meta: `distinct value${s(x.distinct_objects)} across ${full(x.n)} row${s(x.n)}`,
    color: x.distinct_objects > 1 ? ACCENT : MUTED,
  }));

  const layerRows = d.layers.filter(l => l.rows > 0);
  const retracted = d.layers.filter(l => l.retracted && l.rows > 0).length;

  box.appendChild(grid([
    figure({
      title: `绑定的写法：“${d.namespace.statement_label}”`,
      note: `面链接不是一个简单的属性 - 它是一个具体化的声明，每个面一行， `
          + `都共享一个声明id。这些方面通过每个方面有多少个不同的值来显示 `
          + `成立，这就是区分识别集群的方面与两个方面的区别 `
          + `标签声明。这里的每一个方面都由 `
          + `${(st.facets[0] && st.facets[0].sources.join(', ')) || "未命名来源"} at a `
          + `${conf(st.facets[0] && st.facets[0].confidence_lo)}的置信度，每个都相同 `
          + `行 - 所以信心在这里没有任何区别。相同的标识符也被写入两次 `
          + `更多关于同一主题的内容，位于“${d.namespace.predicate_label}”和下 `
          + `"${d.namespace.identifier_label}". `
          + (layerRows.length === 1
              ? `All of it sits in the ${layerRows[0].layer} layer, and none of it in a retracted one.`
              : ` ${full(retracted)}是回缩层。`),
      chart: bars(facetRows, { width: 760, labelW: 170, rowH: 32, unit: " 独特" }),
      table: tableView(['facet', 'label', 'rows', "独特的价值观", 'subjects', 'confidence', "摄取源"],
        st.facets.map(x => [x.facet, x.label || '—', full(x.n), full(x.distinct_objects),
                            full(x.subjects), conf(x.confidence_lo),
                            x.sources.join(', ') || '—'])),
    }),
    figure({
      title: "为什么机器说每个环节都做了",
      note: `每个绑定都带有明确的原因。 `
          + (st.reasons.length
              ? ` ${full(st.reasons[0].n)}的${full(st.reasons.reduce((t, r) => t + r.n, 0))}读取 `
              + `"${st.reasons[0].reason}". `
              : '')
          + (d.statement.rejections === null
              ? ''
              : `记录一个人拒绝这些猜测之一的投影成立 `
              + ` ${full(d.statement.rejections)}排${s(d.statement.rejections)}，所以 `
              + (d.statement.rejections === 0
                  ? "这些断言中的任何一个都没有受到质疑。"
                  : "少数受到挑战。")),
      chart: bars(st.reasons.map(r => ({
        label: r.reason, value: r.n, meta: 'binding' + s(r.n),
      })), { width: 760, labelW: 230, rowH: 32, emphasis: 0,
             valueFmt: counted('binding', 'bindings') }),
      table: tableView(["说明原因", 'bindings'],
        st.reasons.map(r => [r.reason, full(r.n)])),
    }),
  ]));

  return box;
}

function anatomyCard(an) {
  const wrap = h('div');
  wrap.style.padding = '18px 4px 8px';
  const line = h('div', { class: 'mono', text: an.masked_shapes[0].shape });
  Object.assign(line.style, {
    fontSize: '17px', letterSpacing: '0.04em', wordBreak: 'break-all',
    color: 'var(--text-primary)', lineHeight: '1.7',
  });
  wrap.appendChild(line);

  const key = h('div', { class: 'muted' });
  key.style.marginTop = '10px';
  key.style.fontSize = '12px';
  key.appendChild(h('span', { text: `x = 一位十六进制数字 · 其他一切都是文字 · ` }));
  key.appendChild(h('span', { text: ` ${full(an.masked_shapes[0].n)}的${full(an.values)}值采用此形状` }));
  wrap.appendChild(key);

  const tail = h('div');
  tail.style.marginTop = '14px';
  tail.appendChild(h('span', { class: 'pill', text: `标识符 ·${an.head_len.join('/')}字符` }));
  tail.appendChild(h('span', { text: ' ' }));
  tail.appendChild(h('span', {
    class: 'pill',
    text: `常数范围·${an.scope}·${full(an.scopes_distinct)}不同`,
  }));
  wrap.appendChild(tail);
  return wrap;
}

function sectionFunnel(d, f, cl) {
  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: 'How many of the faces it can name' }));

  const steps = f.steps;
  const chain = steps.map(x => ({
    label: x.label,
    value: x.n,
    meta: `of ${full(f.total)} referenced ${clusterWord(f.total)}`,
    color: x.n >= f.total ? ACCENT : (x.n > f.total / 10 ? SECOND : MUTED),
  }));

  box.appendChild(wideGrid(
    figure({
      wide: true,
      title: "图形还可以附加到脸上什么",
      note: `每个可以连接到面部簇的物体一根条，计算 `
          + `与相同的分母：${full(f.total)}对图引用进行聚类。 `
          + `问题是这些簇是否与姓名、电话和家庭相连 `
          + `得分。紧密度得分为 true `
          + `${full((steps.find(x => x.key === 'score') || { n: 0 }).n)}. The name is true of `
          + `${full(f.named_in_graph)}. The phone number is true of `
          + `${full(steps.find(x => x.key === 'handle').n)}. Colour marks how far each bar falls short of the `
          + `分母没有其他含义。`,
      legend: legend([
        { label: "对于每个引用的簇都是正确的", color: ACCENT },
        { label: "少数派属实", color: SECOND },
        { label: "几乎没有", color: MUTED },
      ]),
      chart: bars(chain, { width: 1120, labelW: 300, rowH: 36,
                           valueFmt: counted('cluster', 'clusters') }),
      table: tableView(["可以附什么图", 'clusters', "参考份额"],
        steps.map(x => [x.label, full(x.n), pct(x.n, f.total)])),
    })));

  const kinds = Object.keys(d.statement.extra).map(k => d.statement.extra[k]);

  box.appendChild(grid([
    figure({
      title: "触发哪个名称谓词（如果有）",
      note: `该图具有三个可以保存显示名称的谓词。跨越 `
          + ` ${full(f.total)}扎脸的人，这是每个人出现的频率。 `
          + `Inside the photo library itself the picture is the same: `
          + `${full(cl.named_in_photos)} of ${full(cl.person_rows)} clusters carry a typed-in name, `
          + `和${full(cl.with_contact_dict)}携带可桥接到联系人的字典 `
          + `card. The naming machinery is built, wired and idle.`,
      chart: bars(f.per_name_predicate.map(p => ({
        label: `${p.label} (${p.predicate})`,
        value: p.subjects,
        meta: `of ${full(f.total)} face-bound people`,
      })), { width: 760, labelW: 190, rowH: 32, valueFmt: counted('person', 'people') }),
      table: tableView(['predicate', 'label', "绑脸人背着它"],
        f.per_name_predicate.map(p => [p.predicate, p.label, full(p.subjects)])),
    }),
    figure({
      title: "它对他们说了些什么",
      note: ` ${full(kinds.length)}谓词${s(kinds.length)}对${full(f.total)}进行分类  `
          + `面装人；该图表显示值${kinds.length === 1 ? 'it holds' : 'they hold'}。`,
      chart: bars(kinds.flatMap(k => k.values.map(v => ({
        label: `${k.label}: ${v.value}`,
        value: v.n,
        meta: `of ${full(f.total)} face-bound people`,
      }))), { width: 760, labelW: 240, rowH: 30, valueFmt: counted('person', 'people') }),
      table: tableView(['predicate', "规定值", 'people'],
        kinds.flatMap(k => k.values.map(v => [k.label, v.value, full(v.n)]))),
    }),
  ]));
  return box;
}

function sectionNetwork(d, net) {
  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: "填满的部分：谁和谁一起出现" }));

  const tiers = d.network_tiers;
  let floor = tiers.find(t => t.min_shared === 2) ? 2 : tiers[0].min_shared;

  const byId = new Map(net.nodes.map(n => [n.id, n]));
  const EDGE_ROWS = 60;      // the network table's own cap, stated on screen
  const EDGE_BARS = 24;      // the strongest-pairs cap, stated on screen
  const PARTNER_ROWS = 12;   // the selection panel's cap, stated on screen

  const holder = h('div');
  const panel = h('div');
  Object.assign(panel.style, { minHeight: '48px', marginTop: '10px' });

  const visibleLinks = () => net.links.filter(l => l.weight >= floor);
  const visibleNodes = () => {
    const keep = new Set();
    for (const l of visibleLinks()) { keep.add(l.source); keep.add(l.target); }
    return net.nodes.filter(n => keep.has(n.id));
  };

  /* force.js hands the RAW node to colorFor and to onSelect, not its internal copy. */
  const colorFor = n => (n && n.referenced ? ACCENT : MUTED);

  const card = figure({
    wide: true,
    title: "人脸共现图",
    note: `当两个人出现在同一张照片中时，就会产生联系。这张图片里什么都没有 `
        + `来自联系人、消息或日历：它完全由 `
        + ` ${full(d.clusters.faces_clustered)}簇面超 `
        + ` ${full(net.assets_with_two)}照片包含不止一张。节点大小为 `
        + `该簇中的面数；边缘权重是共享照片的数量。 `
        + `标签是每个集群本地标识符的片段，因为没有名称可供参考 `
        + `展示。图表本身指向的簇被突出显示；其余的都是人 `
        + `照片库知道，但图中从未提及。拖动以放置节点， `
        + `捏合或 ⌘ 滚动进行缩放；单击一个节点，集群将打开，其中包含其照片和身份 `
        + `出现。每个节点可以佩戴自己的脸；即每张照片预览 `
        + `节点从库中读取，因此在您请求之前它会关闭。表视图 `
        + `lists the ${EDGE_ROWS} heaviest edges of ${full(net.links.length)}.`,
    legend: legend([
      { label: 'referenced by the graph', color: ACCENT },
      { label: "只有照片库才知道", color: MUTED },
    ]),
    chart: holder,
    table: tableView(['cluster a', 'cluster b', "分享照片"],
      net.links.slice(0, EDGE_ROWS).map(l => {
        const a = byId.get(l.source), b = byId.get(l.target);
        return [a ? tag(a) : String(l.source), b ? tag(b) : String(l.target), full(l.weight)];
      })),
  });

  /* threshold control — every option labelled with what it actually shows */
  const controls = h('div', { class: 'viz-legend' });
  controls.style.marginBottom = '8px';
  const buttons = [];
  for (const t of tiers) {
    const btn = h('button', {
      class: 'ghost', type: 'button',
      text: ` ${t.min_shared}+ 共享 —${full(t.nodes)}人、${full(t.edges)}链接`,
      onclick: () => {
        floor = t.min_shared;
        for (const b of buttons) b.classList.toggle('on', b === btn);
        graph.update({ nodes: visibleNodes(), links: visibleLinks() });
        faceBtn.textContent = faceLabel();
        panel.textContent = '';
      },
    });
    if (t.min_shared === floor) btn.classList.add('on');
    buttons.push(btn);
    controls.appendChild(btn);
  }

  /* Faces on the nodes: one preview fetched per visible node, so this starts
   * off and says what turning it on will cost. force.js asks faceFor again on
   * every update, so flipping it is a redraw rather than a rebuild. */
  let faces = false;
  /* Counted over what the current threshold actually draws, not over the whole
   * payload: the label is a promise about this picture, so it is re-counted
   * whenever the threshold moves the picture underneath it. */
  const faceLabel = () => {
    const vis = visibleNodes();
    const n = vis.filter(x => x.key_face && x.key_face.thumb).length;
    return `photographs on the nodes — ${full(n)} of ${full(vis.length)} drawn here have one`;
  };
  const faceBtn = h('button', {
    class: 'ghost', type: 'button', 'aria-pressed': 'false',
    text: faceLabel(),
    onclick: () => {
      faces = !faces;
      faceBtn.classList.toggle('on', faces);
      faceBtn.setAttribute('aria-pressed', String(faces));
      graph.update({ nodes: visibleNodes(), links: visibleLinks() });
    },
  });
  controls.appendChild(faceBtn);
  card.insertBefore(controls, holder);

  const graph = forceGraph(holder, {
    nodes: visibleNodes(),
    links: visibleLinks(),
    width: NET_W, height: NET_H,
    colorFor,
    faceFor: n => (faces ? clusterFace(n) : null),
    /* force.js draws links in --grid, which is a hairline against this ground.
     * One neutral colour for every edge: the edges carry no category here. */
    linkColorFor: () => MUTED,
    onSelect: node => {
      panel.textContent = '';
      if (!node) return;
      const n = node;
      const partners = visibleLinks()
        .filter(l => l.source === n.id || l.target === n.id)
        .sort((a, b) => b.weight - a.weight);
      panel.appendChild(note(
        `Cluster ${tag(n)} — ${full(n.faces)} face${s(n.faces)} across ${full(n.assets)} `
      + `照片${s(n.assets)}、${partners.length}共同亮相链接${s(partners.length)}于 `
      + `这个阈值`
      + (partners.length > PARTNER_ROWS ? `, the ${PARTNER_ROWS} heaviest listed below` : '')
      + `. ${n.referenced ? "该图指向该簇。" : "图中从未提到过这个簇。"}`
      + `${n.named ? ' It carries a name inside Photos.' : ''}`));
      panel.appendChild(h('button', {
        class: 'ghost', type: 'button', text: `疏散星团${tag(n)}→ 它的照片以及它与谁一起出现`,
        onclick: () => openCluster(n.id),
      }));
      panel.appendChild(tableView(["出现", "分享照片"],
        partners.slice(0, PARTNER_ROWS).map(l => {
          const other = byId.get(l.source === n.id ? l.target : l.source);
          return [other ? tag(other) : '—', full(l.weight)];
        })));
      /* a click on a node is a request to see the person: open the drawer at once;
       * the panel above stays behind it for when the drawer is closed */
      openCluster(n.id);
    },
  });
  card.appendChild(panel);
  box.appendChild(wideGrid(card));

  /* the honest comparison with the other social network in the bundle */
  const top = net.links.slice(0, EDGE_BARS).map(l => {
    const a = byId.get(l.source), b = byId.get(l.target);
    return {
      label: `${a ? tag(a) : l.source} · ${b ? tag(b) : l.target}`,
      value: l.weight,
      meta: "分享照片",
      color: (a && a.referenced) || (b && b.referenced) ? ACCENT : MUTED,
    };
  });

  box.appendChild(grid([
    figure({
      title: "最强对",
      legend: legend([
        { label: "至少有一端被图表引用", color: ACCENT },
        { label: "两端均未参考", color: MUTED },
      ]),
      note: `${top.length}${full(net.links.length)}边缘最重，由多少张照片组成 `
          + `成对共用。重缘是一家人，是情侣，是同事 `
          + `拍在旁边——推断没有名字，没有手柄，也没有日历条目。 `
          + `突出显示至少一端是图形引用的簇的地方。`,
      chart: bars(top, { width: 760, labelW: 150, rowH: 26,
                         valueFmt: counted('photograph', 'photographs') }),
      table: tableView(['pair', "分享照片"], top.map(t => [t.label, full(t.value)])),
    }),
    d.messaging ? figure({
      title: "同一捆绑包中的两个社交网络",
      note: `两者都是单独从元数据重建的。消息商店覆盖${full(d.messaging.handles)}人 `
          + ` ${full(d.messaging.messages)}消息。照片库位置 `
          + ` ${full(net.nodes.length)}与别人同框的人。不同 `
          + `分母 — 句柄是地址，簇是面 — 因此显示了米 `
          + `针对同一轴而不是组合成一张图表。`,
      chart: h('div', {}, [
        meter({
          value: net.nodes.length,
          max: Math.max(net.nodes.length, d.messaging.handles),
          label: ` ${full(net.nodes.length)}人出现在与其他人的照片中`,
        }),
        meter({
          value: d.messaging.handles,
          max: Math.max(net.nodes.length, d.messaging.handles),
          label: `${full(d.messaging.handles)} handles exchanged at least one message`,
        }),
        meter({
          value: d.funnel.total,
          max: Math.max(net.nodes.length, d.messaging.handles),
          label: ` ${full(d.funnel.total)}由图表本身引用`,
        }),
      ]),
      table: tableView(['network', "人达到", "构建自"], [
        ["合照亮相", full(net.nodes.length), "集群面孔共享照片"],
        ['messaging', full(d.messaging.handles), "处理至少一条消息"],
        ['graph face references', full(d.funnel.total), "跨商店参考"],
      ]),
    }) : null,
  ]));

  return box;
}

function sectionClusters(d, cl) {
  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: "每个人脸簇有多大，被观看了多长时间" }));

  const rows = cl.top.map(c => ({
    label: tag(c),
    value: c.faces,
    meta: `面${s(c.faces)}对面${full(c.assets)}照片${s(c.assets)} `
        + (c.first ? ` · ${day(c.first)} to ${day(c.last)}` : ''),
    color: c.referenced ? ACCENT : MUTED,
    onclick: () => openCluster(c.id),
  }));

  const spanStart = cl.top.reduce((m, c) => (c.first && (!m || c.first < m) ? c.first : m), null);
  const spanEnd = cl.top.reduce((m, c) => (c.last && (!m || c.last > m) ? c.last : m), null);

  box.appendChild(wideGrid(
    figure({
      wide: true,
      title: `${cl.cap}最大簇`,
      note: `Showing the ${Math.min(cl.cap, cl.with_faces)} largest of ${full(cl.with_faces)} `
          + `簇至少包含一个面；该表列出了相同的上限集。尺寸是 `
          + `从面部行本身进行计数，而不是从库保留的缓存计数中进行计数 `
          + `alongside — that cache can disagree, and the next panel measures by how much. `
          + ` ${full(cl.referenced)}由图表引用，并且是 `
          + `突出显示；该图未引用其余部分。这里最大的集群跨越 `
          + (spanStart ? `${day(spanStart)} to ${day(spanEnd)}` : "未知时期")
          + `, so a cluster builds up over time. Click a bar to open the `
          + `cluster: what Photos calls the person, what the graph binds it to, the photographs `
          + `it appears in, and who it appears with.`,
      legend: legend([
        { label: 'referenced by the graph', color: ACCENT },
        { label: "照片库", color: MUTED },
      ]),
      chart: bars(rows, { width: 1120, labelW: 110, rowH: 26,
                          valueFmt: counted('face', 'faces') }),
      table: tableView(
        ['cluster', 'faces', 'photographs', "第一次见到", "最后出现", 'referenced', "照片中未命名"],
        cl.top.map(c => [tag(c), full(c.faces), full(c.assets),
                         c.first ? day(c.first) : '—', c.last ? day(c.last) : '—',
                         c.referenced ? 'yes' : '—', c.named ? 'yes' : '—'])),
    })));

  const confirmed = cl.verified_referenced.filter(v => v.code > 0)
    .reduce((t, v) => t + v.n, 0);

  box.appendChild(grid([
    figure({
      title: "图表实际查看了多少库",
      note: `该图不会随机引用簇：它采用大的簇。其 `
          + ` ${full(cl.referenced)}参考号覆盖${full(cl.referenced_faces)} `
          + ` ${full(cl.faces_clustered)}簇状面 — `
          + ` ${pct(cl.referenced_faces, cl.faces_clustered)}的人脸数据来自 `
          + `${pct(cl.referenced, cl.with_faces)} of the clusters. `
          + `${full(cl.empty)} of the ${full(cl.person_rows)} cluster rows hold no face at all and `
          + `不包括在本页的所有计数中。`,
      chart: h('div', {}, [
        meter({
          value: cl.referenced, max: cl.with_faces,
          label: `${full(cl.referenced)} of ${full(cl.with_faces)} non-empty clusters are referenced`,
        }),
        meter({
          value: cl.referenced_faces, max: cl.faces_clustered,
          label: `${full(cl.referenced_faces)} of ${full(cl.faces_clustered)} clustered faces are inside them`,
        }),
        meter({
          value: cl.faces_clustered, max: cl.face_rows,
          label: `${full(cl.faces_clustered)} of ${full(cl.face_rows)} detected faces reached a cluster at all`,
        }),
        meter({
          value: cl.faceprints.n, max: cl.face_rows,
          label: `${full(cl.faceprints.n)} of ${full(cl.face_rows)} faces carry a stored faceprint `
               + `(${bytes(cl.faceprints.bytes)} of biometric template)`,
        }),
      ]),
      table: tableView(['measure', 'count', 'denominator', 'share'], [
        ["簇", full(cl.referenced), full(cl.with_faces), pct(cl.referenced, cl.with_faces)],
        ["面位于参考簇内", full(cl.referenced_faces), full(cl.faces_clustered), pct(cl.referenced_faces, cl.faces_clustered)],
        ["面分配给任何集群", full(cl.faces_clustered), full(cl.face_rows), pct(cl.faces_clustered, cl.face_rows)],
        ["具有存储的面部印记的面部", full(cl.faceprints.n), full(cl.face_rows), pct(cl.faceprints.n, cl.face_rows)],
        ["簇行无面", full(cl.empty), full(cl.person_rows), pct(cl.empty, cl.person_rows)],
      ]),
    }),
    figure({
      title: "图表引用的集群上的确认代码",
      legend: legend([
        { label: "非零确认码", color: ACCENT },
        { label: "码零", color: MUTED },
      ]),
      note: `Photos 在每个簇上保留一个数字确认码。没有标签表 `
          + `代码在此捆绑包中提供，非零代码可能意味着有人确认了该集群 `
          + `或图表所做的。在图表引用的${full(cl.referenced)}集群中， `
          + ` ${full(confirmed)}携带非零代码。`,
      chart: bars(cl.verified_referenced.map(v => ({
        label: `confirmation code ${full(v.code)}`,
        value: v.n,
        meta: `of ${full(cl.referenced)} referenced clusters`,
        color: v.code ? ACCENT : MUTED,
      })), { width: 760, labelW: 190, rowH: 30, valueFmt: counted('cluster', 'clusters') }),
      table: tableView(["确认码", "参考簇", "在图书馆范围内集群"],
        cl.verified_codes.map(v => [full(v.code),
          full((cl.verified_referenced.find(x => x.code === v.code) || { n: 0 }).n),
          full(v.n)])),
    }),
  ]));
  return box;
}

function sectionCache(cl) {
  const c = cl.cache;
  const rows = c.worst.map(x => ({
    label: tag(x),
    value: Math.abs(x.faces - x.cached),
    meta: `缓存显示为${full(x.cached)}，面行显示为${full(x.faces)} `,
    color: x.referenced ? ACCENT : MUTED,
  }));

  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: c.disagree
    ? "缓存的人脸计数与人脸不一致，因此这里没有使用它"
    : "缓存的人脸计数与此处的人脸匹配" }));
  box.appendChild(grid([
    figure({
      title: "缓存计数和实际计数，差异最大的地方",
      legend: legend([
        { label: 'referenced by the graph', color: ACCENT },
        { label: "照片库", color: MUTED },
      ]),
      note: `照片库保留每个簇行的面部计数。与真实情况不符 `
          + `number of linked faces on ${full(c.disagree)} of ${full(cl.person_rows)} cluster rows, `
          + `and on ${full(c.disagree_referenced)} of the ${full(cl.referenced)} the graph `
          + `参考文献。整个库的缓存总数为${full(c.cached_total)} `
          + `，其中${full(c.real_total)}实际链接` + (c.real_total > c.cached_total
              ? ` — 它低估了${full(c.real_total - c.cached_total)}。 `
              : c.real_total < c.cached_total ? ` — 超出了${full(c.cached_total - c.real_total)}。 ` : `. `)
          + `显示${Math.min(c.cap, c.disagree)}  `
          + `最大分歧；条形是错误的大小，而不是簇的大小。 `
          + `此页面上的所有其他数字都是根据连接计算的。`,
      chart: bars(rows, { width: 760, labelW: 110, rowH: 28,
                          valueFmt: counted("面朝外", "面朝外") }),
      table: tableView(['cluster', "缓存计数", "真实联动面", 'error', 'referenced'],
        c.worst.map(x => [tag(x), full(x.cached), full(x.faces),
                          full(x.faces - x.cached), x.referenced ? 'yes' : '—'])),
    }),
    figure({
      title: "分歧有多广泛",
      note: `Reading the cached column instead of counting the join would misstate `
          + `${pct(c.disagree, cl.person_rows)} of the cluster rows in this library: `
          + `${full(c.disagree_under)} too low and ${full(c.disagree_over)} too high.`,
      chart: meter({
        value: c.disagree, max: cl.person_rows,
        label: `${full(c.disagree)} of ${full(cl.person_rows)} cluster rows carry a count that differs`,
        tone: 'seq',
      }),
      table: tableView(['measure', 'value'], [
        ["集群行的缓存计数不同", full(c.disagree)],
        ["库中的簇行", full(cl.person_rows)],
        ["总共面临缓存索赔", full(c.cached_total)],
        ["面实际链接总数", full(c.real_total)],
        ['shortfall', full(c.real_total - c.cached_total)],
      ]),
    }),
  ]));
  return box;
}

function sectionBiometrics(b) {
  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: "软生物识别模式，绘制为覆盖范围，而不是概要文件" }));

  const present = b.per_face.filter(x => x.present);
  const never = present.filter(x => x.computed === 0);
  const live = present.filter(x => x.computed > 0);

  const rows = present.map(x => ({
    label: x.label,
    value: x.computed,
    meta: x.computed === 0
      ? "从未在该库中的任何面上进行计算"
      : `of ${full(x.total)} faces · ${full(x.distinct)} distinct code${s(x.distinct)} in use`,
    color: x.computed === 0 ? MUTED : ACCENT,
  }));

  box.appendChild(wideGrid(
    figure({
      wide: true,
      title: "面部分析器被要求对每张脸做出什么决定",
      note: `Photos 在每个检测到的数据上声明${full(present.length)}软生物识别属性 `
          + `脸部 — 表观年龄、表观性别、表观种族、肤色、头发、面部 `
          + `头发、眼镜、头饰、目光、表情、姿势。酒吧是有多少 `
          + ` ${full(b.face_rows)}存储的面带有计算值；零是这个模式的 `
          + `"not computed" sentinel, so a bar at zero means the column was never filled in at all. `
          + (b.block
              ? (b.block.any + b.block.none === b.face_rows
                ? `${full(live.length)}活动柱完全一起移动： `
                  + ` ${full(b.block.any)}面孔都具有价值，并且 `
                  + ` ${full(b.block.none)}没有任何值，这看起来像是每个面一次分析。 `
                : ` ${full(b.block.any)}面在所有${full(live.length)}活动列上都有一个值， `
                  + ` ${full(b.block.none)}没有，其余有一些。 `)
              : '')
          + `此页未列出值，其原因是可测量的而不是 `
          + `squeamish: `
          + (b.label_table
              ? `the only label table in this store holds ${full(b.label_table.rows)} code rows and `
              + ` ${full(b.label_table.aliased)}带有人类可读的别名， `
              : "此捆绑包中的任何地方都没有标签表， ")
          + `so every one of these codes is an integer whose meaning is not written down here. A `
          + `人口统计数据将是这个页面发明的数字 `
          + `的意思。能力就是值得一看的东西，能力就是架构。`,
      legend: legend([
        { label: "在库的一部分上计算", color: ACCENT },
        { label: "从未在任何面上进行计算", color: MUTED },
      ]),
      chart: bars(rows, { width: 1120, labelW: 190, rowH: 28,
                          valueFmt: counted('face', 'faces') }),
      table: tableView(['attribute', 'column', "面带有计算值", "面总", "存储不同的代码"],
        b.per_face.map(x => [x.label, x.column,
                             x.present ? full(x.computed) : "柱缺失",
                             full(x.total), x.present ? full(x.distinct) : '—'])),
    })));

  box.appendChild(grid([
    figure({
      title: "每个面值到达集群的频率",
      note: `脸上的价值是一回事；集群上的一个值（即人）是另一个。 `
          + `Across ${full(b.person_rows)} clusters, the fullest cluster-level column carries a value on `
          + ` ${full(Math.max(0, ...b.per_person.map(p => p.computed)))}，来自 `
          + `${full(b.block ? b.block.any : 0)} analysed faces. Whether the step that fills them has run `
          + `is not something iKnow can tell from here.`
          + (b.flags.length
              ? ` ${full(b.flags.length)}正品布尔型${s(b.flags.length)}${b.flags.length === 1 ? 'is' : 'are'}  `
              + `不属于此部分，与${b.flags.length === 1 ? 'is' : 'are'}分开计算：零表示“否”，而不是“未知”。`
              : ''),
      chart: h('div', {}, b.per_person.map(p => meter({
        value: p.computed, max: p.total,
        label: `${p.label} — ${full(p.computed)} of ${full(p.total)} clusters carry a value`,
      })).concat(b.flags.map(fl => meter({
        value: fl.yes, max: fl.total,
        label: `${fl.label} — ${full(fl.yes)} of ${full(fl.total)} faces (a real boolean, not a sentinel)`,
      })))),
      table: tableView(['measure', 'level', 'positive', 'denominator'],
        b.per_person.map(p => [p.label, 'cluster', full(p.computed), full(p.total)])
          .concat(b.flags.map(fl => [fl.label, 'face', full(fl.yes), full(fl.total)]))),
    }),
  ]));
  return box;
}

function sectionGeography(g) {
  const box = h('div');
  const dead = g.columns.filter(c => c.distinct <= 1);
  const allDead = g.columns.length > 0 && dead.length === g.columns.length;
  const zones = g.timezones;
  box.appendChild(h('h2', { class: 'rule',
    text: allDead ? "位置列在这里没有任何内容" : "照片拍摄地" }));

  box.appendChild(grid([
    figure({
      title: allDead || !g.with_latitude
        ? 'No photo locations in this library'
        : `${full(g.with_latitude)} of ${full(g.assets)} photographs carry a latitude in the valid range`,
      note: allDead
        ? `${full(g.columns.length)}坐标列${s(g.columns.length)}iKnow 检查的每一个都保存在 `
          + `最一张值跨越了${full(g.assets)}的照片，所以没有什么可图的。`
        : `计为纬度介于 -90 到 90 之间的行。iKnow 会对它们进行计数，但不会绘制它们。`,
      chart: h('div', {}, g.columns.map(c => meter({
        value: c.distinct, max: g.assets,
        label: ` ${c.column}—${full(c.distinct)}不同值${s(c.distinct)} `
             + `${full(g.assets)} assets`
             + (c.distinct === 1 && c.lo !== null ? ` （每行读取${full(c.lo)}）` : '')
             + (c.nulls === g.assets ? " · 每行都为 null" : ''),
      }))),
      table: tableView(['column', "独特的价值观", 'minimum', 'maximum', 'nulls'],
        g.columns.map(c => [c.column, full(c.distinct),
                            c.lo === null ? '—' : full(c.lo),
                            c.hi === null ? '—' : full(c.hi), full(c.nulls)])),
    }),
    zones.length ? figure({
      title: "每张照片记录的时区",
      note: `${full(zones.length)} distinct zone${s(zones.length)} across ${full(g.timezone_rows)} `
          + `照片。区域是粗糙的，但它可以暗示旅行。`,
      chart: bars(zones.map(z => ({
        label: z.zone, value: z.n, meta: `照片${s(z.n)} `,
      })), { width: 760, labelW: 160, rowH: 26, emphasis: 0,
             valueFmt: counted('photograph', 'photographs') }),
      table: tableView(["时区", 'photographs', 'share'],
        zones.map(z => [z.zone, full(z.n), pct(z.n, g.timezone_rows)])),
    }) : null,
  ]));
  return box;
}

function sectionTimeline(timeline) {
  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: "图书馆已积累了多少此类内容，以及积累了多长时间" }));

  if (!timeline.length) {
    box.appendChild(h('div', { class: 'grid' }, [h('div', { class: 'card' }, [
      h('div', { class: 'card-head' }, [h('h3', { text: "该库中没有带日期的照片" })]),
      note("不是平静的一年 - 商店中没有资产带有创建日期，因此没有时间 "
         + "轴绘制。"),
    ])]));
    return box;
  }

  const dense = denseMonths(timeline);
  const populated = timeline.length;
  const totals = timeline.reduce((t, r) => ({
    assets: t.assets + r.assets, videos: t.videos + r.videos,
  }), { assets: 0, videos: 0 });
  const peak = timeline.reduce((m, r) => (r.assets > m.assets ? r : m), timeline[0] || { assets: 0 });
  const peakPeople = timeline.reduce((m, r) => (r.people > m.people ? r : m), timeline[0] || { people: 0 });

  box.appendChild(wideGrid(
    figure({
      wide: true,
      title: "每月照片和视频",
      note: ` ${full(totals.assets)}未销毁的资产，其中${full(totals.videos)}视频，跨越 `
          + ` ${full(populated)}月${s(populated)}可以容纳任何东西 — 绘制满 `
          + `${full(dense.length)}-month span so the empty months read as empty rather than being `
          + `closed up. The busiest month holds ${full(peak.assets)} assets. Volume and the number `
          + `在不同尺度上是不同的度量，所以它们是两个 `
          + `图表，不是一张有两个轴的图表。`,
      chart: columns(dense.map(r => ({
        label: r.month, value: r.assets,
        sub: r.videos ? `${full(r.videos)} video${s(r.videos)}` : '',
      })), { width: 1120, labelEvery: 12, color: ACCENT }),
      table: tableView(['month', 'assets', 'videos', 'assets containing a face', "不同的簇"],
        timeline.map(r => [r.month, full(r.assets), full(r.videos),
                           full(r.assets_with_face), full(r.people)])),
    })));

  box.appendChild(wideGrid(
    figure({
      wide: true,
      title: "每月见过的不同人",
      note: `给定月份内出现多少个单独的人脸簇。这里的高峰是一次聚会： `
          + `最忙的一个月把${full(peakPeople.people)}不同的人放在前面 `
          + `相机。这是识别主人何时与人群在一起的系列，它 `
          + `无需照片、无需姓名、无需地点即可阅读。`,
      chart: lines([{
        label: "不同的人脸簇",
        color: ACCENT,
        points: dense.map(r => ({ x: monthTs(r.month), y: r.people })),
      }], { width: 1120, height: 230, xFmt: month, area: true }),
      table: tableView(['month', "不同的簇", 'assets containing a face'],
        timeline.map(r => [r.month, full(r.people), full(r.assets_with_face)])),
    })));
  return box;
}

function sectionMemories(m) {
  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: "设备在未经询问的情况下写下的关于此生的叙述" }));

  const cats = m.by_category;
  const rows = cats.map(c => ({
    label: `类别${full(c.category)}${c.subcategory ? ` · ${full(c.subcategory)}` : ''} `,
    value: c.n,
    meta: ` ${full(c.rejected)}拒绝·${full(c.plays)}玩${s(c.plays)} `
        + (c.first ? ` · ${day(c.first)} to ${day(c.last)}` : ''),
  }));

  box.appendChild(wideGrid(
    figure({
      wide: true,
      title: "自动生成的回忆（按类别）",
      note: ` ${full(m.total)}记忆，${full(m.titled)}其中带有机器编写的标题。 `
          + `类别代码是数字，因为此捆绑包中没有提供它们的标签表，因此 `
          + `页面上没有提及他们的名字。 `
          + (m.viewed_rows === 0 && m.played_rows > 0
              ? `视图计数器每行读数为零，但这些内存的${full(m.played_rows)} `
                + `的播放计数总计为非零${full(m.play_sum)}，因此观看计数器不会 `
                + `轨迹查看这里，页面没有绘制它。`
              : ` ​​${full(m.viewed_rows)}具有非零观看次数，${full(m.played_rows)}具有非零播放次数。`),
      chart: bars(rows, { width: 1120, labelW: 200, rowH: 30, emphasis: 0,
                          valueFmt: counted('memory', 'memories') }),
      table: tableView(['category', 'subcategory', 'memories', 'titled', 'rejected', 'plays', "观看次数", 'first', 'last'],
        cats.map(c => [full(c.category), full(c.subcategory), full(c.n), full(c.titled),
                       full(c.rejected), full(c.plays), full(c.views),
                       c.first ? day(c.first) : '—', c.last ? day(c.last) : '—'])),
    })));

  box.appendChild(grid([
    figure({
      title: "他们发生了什么",
      note: `信息信号是记录人类反应的信号。 `
          + `${full(m.rejected_rows)} of ${full(m.total)} Memories were rejected, `
          + ` ${full(m.played_rows)}，共享了${full(m.shared_rows)}，并且 `
          + ` ${full(m.with_view_date)}带有最后查看日期。 `
          + (m.curated
              ? `他们通过以下方式策划了${full(m.curated.assets)}不同的照片 `
              + `${full(m.curated.links)} links — the same photographs, re-cut into `
              + `${full(m.curated.memories)} stories.`
              : ''),
      chart: h('div', {}, [
        meter({ value: m.titled, max: m.total,
                label: `${full(m.titled)} of ${full(m.total)} carry a machine-written title` }),
        meter({ value: m.played_rows, max: m.total,
                label: ` ${full(m.played_rows)}至少玩过一次（${full(m.play_sum)}总共玩过一次）` }),
        meter({ value: m.rejected_rows, max: m.total,
                label: ` ${full(m.rejected_rows)}被拒绝` }),
        meter({ value: m.viewed_rows, max: m.total,
                label: ` ${full(m.viewed_rows)}的观看次数非零` }),
      ]),
      table: tableView(['signal', 'memories', "全部份额"], [
        ["带有机写标题", full(m.titled), pct(m.titled, m.total)],
        ["至少玩过一次", full(m.played_rows), pct(m.played_rows, m.total)],
        ['rejected', full(m.rejected_rows), pct(m.rejected_rows, m.total)],
        ['shared', full(m.shared_rows), pct(m.shared_rows, m.total)],
        ["带有最后查看日期", full(m.with_view_date), pct(m.with_view_date, m.total)],
        ["非零观看次数", full(m.viewed_rows), pct(m.viewed_rows, m.total)],
      ]),
    }),
  ]));
  return box;
}

function sectionScenes(sc) {
  const box = h('div');
  box.appendChild(h('h2', { class: 'rule', text: "场景分类器需要两跳，短路径在于" }));

  const rows = sc.top.map(t => ({
    label: `场景${full(t.scene)} `,
    value: t.assets,
    meta: ` ${pct(t.assets, sc.linked.assets)}机密照片·平均置信度${conf(t.conf)} `,
    color: ACCENT,
  }));
  const sentinels = sc.sentinels.map(t => ({
    label: `code ${full(t.scene)}`,
    value: t.assets,
    meta: `within ${full(sc.int32_max - t.scene)} of the 32-bit maximum — a derived class, not a scene`,
    color: SECOND,
  }));

  box.appendChild(wideGrid(
    figure({
      wide: true,
      title: `覆盖大部分库的场景类，置信度为${conf(sc.threshold)}及以上`,
      note: ` ${full(sc.classifications)}场景分类位于这个库中，意味着信心 `
          + ` ${conf(sc.mean_confidence)}— 所以未阈值的图表是噪音，这个被剪掉了 `
          + `在${conf(sc.threshold)}。分类表与照片没有直接链接： `
          + `它指向分析属性行，该行指向资产。采取短 `
          + `路径不返回任何内容，这很明显 - 它返回 `
          + ` ${full(sc.naive.rows)}相对于正确的${full(sc.naive.assets)}资产行 `
          + ` ${full(sc.linked.rows)}排在${full(sc.linked.assets)}之上，看起来似乎合理 `
          + `answer about the wrong photographs. Showing the top ${Math.min(sc.cap, sc.real_pairs)} `
          + `of ${full(sc.real_pairs)} real scene/type pairs. The codes stay numeric because no `
          + `场景分类包含在此捆绑包中。`,
      legend: legend([
        { label: "场景类", color: ACCENT },
        { label: "派生/哨兵代码，分开保存", color: SECOND },
      ]),
      chart: bars(rows.concat(sentinels), { width: 1120, labelW: 160, rowH: 26,
                                            valueFmt: counted('photograph', 'photographs') }),
      table: tableView(["场景代码", "分类型", 'photographs', 'classifications', "表示信心", 'kind'],
        sc.top.concat(sc.sentinels).map(t => [full(t.scene), full(t.kind), full(t.assets),
                                              full(t.n), conf(t.conf),
                                              t.sentinel ? "派生/哨兵" : 'scene'])),
    })));

  box.appendChild(wideGrid(
    figure({
      wide: true,
      title: "必须采取的跳跃",
      legend: legend([
        { label: "正确路径", color: ACCENT },
        { label: "短途，回答其他照片", color: SECOND },
        { label: "库本身，用于规模", color: MUTED },
      ]),
      note: (sc.attr_rows === sc.attr_assets
              ? `桥接表恰好是每张照片一行 —${full(sc.attr_rows)}行超过 `
                + ` ${full(sc.attr_assets)}资产 — 这就是为什么错误的连接看起来是正确的： `
              : `The bridge table holds ${full(sc.attr_rows)} rows over ${full(sc.attr_assets)} assets. `
                + `错误的连接看起来仍然是正确的： `)
          + `the identifiers are dense integers in the same range, so they match, just not with the `
          + `photograph you meant. ${full(sc.sentinel_pairs)} of the ${full(sc.pairs)} pairs above `
          + `阈值是挤满带符号 32 位范围顶部的代码；他们达到 `
          + ` ${full(sc.sentinel_assets)}拍摄并拥有任何天真的排名的头， `
          + `因此它们被隔离而不是被丢弃。`,
      chart: bars([
        { label: "正确的两跳连接", value: sc.linked.assets, meta: "清晰照片", color: ACCENT },
        { label: "短路径，错误答案", value: sc.naive.assets, meta: "清晰照片", color: SECOND },
        { label: 'photographs in the library', value: sc.attr_assets, meta: 'assets with an analysis row', color: MUTED },
      ], { width: 1120, labelW: 240, rowH: 32,
           valueFmt: counted('photograph', 'photographs') }),
      table: tableView(['path', "行", "清晰照片"], [
        ["分类→分析属性→资产", full(sc.linked.rows), full(sc.linked.assets)],
        ["分类→资产直接", full(sc.naive.rows), full(sc.naive.assets)],
        ["分析-库中的属性行", full(sc.attr_rows), full(sc.attr_assets)],
      ]),
    })));
  return box;
}
