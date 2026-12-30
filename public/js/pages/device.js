/* device.js — the installed-app inventory, and the token scheme over it.
 *
 * The page makes one argument and proves it in the reader's own browser.
 *
 * Apple stores each installed application twice in the same file: once as a
 * plaintext reverse-DNS bundle id, and once as a 44-character base64 token that
 * reads like an anonymised handle. The token is unsalted base64(sha256(bundle
 * id)). The bundle-id vocabulary is public and finite. So the token conceals
 * nothing from anyone willing to compute a list — it defeats browsing, and it
 * does not defeat guessing.
 *
 * Rather than assert that, the centre of this page is a live demonstration:
 * the reader types an identifier, crypto.subtle hashes it here, and the result
 * is tested against the real tokens the server read out of the store. The
 * padding trap is shown rather than hidden — the naive 43-character
 * construction never equals the 44-character stored form, and the page displays
 * both comparisons side by side so the failure mode is visible.
 *
 * The capability classification is a rule set written HERE, in code, over
 * generic capability words. It contains no product name, no vendor name and no
 * value out of this store — which is why it deliberately under-matches, and why
 * the page reports its own coverage instead of implying completeness.
 *
 * Nothing on this page is written in this file. Every app, publisher, token,
 * count and date comes from /api/device at render time.
 */

import { api } from '../app.js';
import { h, figure, statTile, bars, columns, stackedBar, hero, legend,
         tableView, compact, full, pct, day, month, SERIES } from '../viz.js';

export const meta = {
  id: 'device',
  nav: "安装的应用程序",
  group: "工作原理",
  kicker: "已安装的应用程序",
  title: "这台 Mac 上的每个应用程序都以纯文本形式记录",
  blurb: "该图表按捆绑 ID 列出了此 Mac 上的应用程序。在每个令牌旁边添加一个令牌的地方，此页面会在您的浏览器中从公共 ID 重新派生它。",
};

/* ------------------------------------------------------------------ rules
 *
 * A capability classifier over bundle-id STRINGS. Every pattern below is a
 * generic capability word — no vendor, no product, nothing read off this
 * machine. That is a deliberate handicap: it means the rule set cannot have
 * been fitted to this device, and it means the counts it produces are a floor.
 * A full catalogue of bundle identifiers would classify all of it.
 */

const CLASS_RULES = [
  {
    name: 'Credential vaults & key stores',
    lead: true,
    re: /passw|passcode|passkey|keychain|keystore|vault|credential|authenticat|\botp\b|\b2fa\b|totp|lockbox/,
    stake: "密码和密钥",
  },
  {
    name: 'Messaging, mail & calling',
    re: /messag|messeng|\bchat\b|\bsms\b|\bmms\b|\bmail\b|\bcall\b|incall|conferenc|\bmeet\b|\bvoip\b|telephon|\bphone\b|\btalk\b/,
    stake: "消息和通话",
  },
  {
    name: 'Browsers & web engines',
    re: /browser|webkit|\bweb\b|\bwww\b|\bhtml\b|\bhttps?\b/,
    stake: "浏览会话和保存的登录信息",
  },
  {
    name: 'Developer & AI tooling',
    re: /termin|\bshell\b|compil|debug|\bsdk\b|devtool|develop|\bdev\b|simulat|instrument|script|\bcode\b|automat|\bgit\b|repositor|\bai\b|\bllm\b|\bgpt\b/,
    stake: "代码和开发人员凭证",
  },
  {
    name: 'Finance & payments',
    re: /\bbank|\bpay\b|payment|wallet|invest|trading|stock|crypto|\bcoins?\b|financ|\bmoney\b|budget|\btax\b|expense|invoice|billing|\bcash\b|\bcard\b|checkout|ledger/,
    stake: "金融账户",
  },
  {
    name: 'VPN, proxy & tunnels',
    re: /vpn|wireguard|tunnel|\bproxy\b|\btor\b|\brelay\b|anonym|shadowsock/,
    stake: "网络隧道",
  },
];

/* Records that are support processes rather than things a person launches.
 * Also generic words, and also measured rather than assumed. */
const SUPPORT_RE = /helper|agent|daemon|extension|launcher|instal|updater|framework|service|\bstub\b|plugin|widget|\bxpc\b|monitor|assistant|container|\bui\b/;

/** A bundle id, split into lowercase words: dots, dashes and camelCase humps
 *  are all word boundaries. The rules above match against this, not the raw
 *  string, so `\bweb\b` means the word and not the letters. */
function words(bundle) {
  const spaced = String(bundle)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return ' ' + spaced.replace(/[^A-Za-z0-9]+/g, ' ').trim().toLowerCase() + ' ';
}

/** The vendor half of a reverse-DNS id: the first two labels, after dropping a
 *  leading developer-team prefix when one is present. A string rule, not a
 *  lookup table. */
function vendorOf(bundle) {
  let parts = String(bundle).split('.');
  if (parts.length > 1 && parts[0].length === 10 && /^[0-9A-Z]+$/.test(parts[0])) parts = parts.slice(1);
  return parts.length > 1 ? parts.slice(0, 2).join('.') : parts[0];
}

/* ------------------------------------------------------------------ crypto */

const strip = s => String(s).replace(/=+$/, '');

/** The construction under test, run in this tab. localhost is a secure context,
 *  so crypto.subtle is available; if it is not, the page says so rather than
 *  quietly falling back to a claim. */
async function digest(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const octets = new Uint8Array(buf);
  let binary = '';
  for (const b of octets) binary += String.fromCharCode(b);
  return {
    bytes: octets.length,
    hex: [...octets].map(b => b.toString(16).padStart(2, '0')).join(''),
    b64: btoa(binary),
  };
}

/* ------------------------------------------------------------------ bits */

const callout = (title, body, tone) =>
  h('div', { class: 'callout' + (tone ? ' callout-' + tone : '') }, [
    h('div', { class: 'callout-icon', text: '!' }),
    h('div', {}, [h('h4', { text: title }), h('p', { text: body })]),
  ]);

const note = text => h('p', { class: 'card-note', text });

function card(title, kids, wide) {
  const box = h('section', { class: 'card' + (wide ? ' card-wide' : '') });
  box.appendChild(h('header', { class: 'card-head' }, [h('h3', { text: title })]));
  for (const kid of kids) if (kid) box.appendChild(kid);
  return box;
}

/** One labelled line in the demo's read-out. */
function readout(label, valueNode) {
  const row = h('div');
  row.style.display = 'grid';
  row.style.gridTemplateColumns = 'minmax(150px, 190px) 1fr';
  row.style.gap = '10px';
  row.style.padding = '5px 0';
  row.style.borderTop = '1px solid var(--grid)';
  row.style.alignItems = 'baseline';
  const key = h('span', { class: 'muted', text: label });
  key.style.fontSize = '11.5px';
  row.appendChild(key);
  row.appendChild(valueNode);
  return row;
}

function monoValue(text, tone) {
  const node = h('span', { class: 'mono', text });
  node.style.overflowWrap = 'anywhere';
  if (tone) node.style.color = `var(--status-${tone})`;
  return node;
}

function verdict(ok, text) {
  const node = h('span', { text: (ok ? '✓  ' : '✗  ') + text });
  node.style.fontSize = '12.5px';
  node.style.color = ok ? 'var(--status-good)' : 'var(--status-critical)';
  return node;
}

function field(placeholder) {
  const input = h('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder });
  Object.assign(input.style, {
    flex: '1 1 320px', minWidth: '0', padding: '7px 10px',
    border: '1px solid var(--border-strong)', borderRadius: 'var(--r-sm)',
    background: 'var(--surface-2)', color: 'var(--text-primary)',
    font: 'inherit', fontFamily: 'var(--mono)', fontSize: '12px',
  });
  return input;
}

const button = (label, onclick) => h('button', { class: 'ghost', type: 'button', text: label, onclick });

/* ------------------------------------------------------------------ page */

export async function render(root) {
  const d = await api('device');
  const apps = d.apps || [];
  const c = d.counts || {};
  // 'graph', or 'biome' when the graph holds no application records and the
  // inventory is read from the App.InstalledApp set macOS 27 keeps instead.
  const inv = d.inventory || { source: 'graph', withdrawn_apps: 0 };
  const fromSet = inv.source === 'biome';
  const withdrawnApps = inv.withdrawn_apps
    ? `它撤回了${full(inv.withdrawn_apps)}，其撤回档案仍然保留`
    : '';

  if (!apps.length) {
    root.appendChild(h('div', { class: 'empty', text:
      "该商店在此设备上没有应用记录"
      + (withdrawnApps ? ` —${withdrawnApps}— 也无法读取 App.InstalledApp 集。` : '.') }));
    return;
  }

  /* ---------- classification, computed here from the strings ---------- */

  const classified = apps.map(a => {
    const w = words(a.bundle);
    return {
      app: a,
      hits: CLASS_RULES.filter(r => r.re.test(w)).map(r => r.name),
      support: SUPPORT_RE.test(w),
      vendor: vendorOf(a.bundle),
    };
  });
  const byApp = new Map(classified.map(r => [r.app.id, r]));
  const byClass = new Map(CLASS_RULES.map(r => [r.name, []]));
  for (const row of classified) for (const name of row.hits) byClass.get(name).push(row.app);
  const matched = classified.filter(r => r.hits.length).length;
  const supportCount = classified.filter(r => r.support).length;

  const vendors = new Map();
  for (const row of classified) vendors.set(row.vendor, (vendors.get(row.vendor) || 0) + 1);
  const vendorRows = [...vendors.entries()].sort((a, b) => b[1] - a[1]);
  const topVendor = vendorRows[0];

  /* ---------- the namespace measurements ---------- */

  const nsRows = d.namespaces || [];
  const appNs = nsRows.find(n => n.ns === 'lsBundleRecord');
  const invertible = nsRows.filter(n => n.inverted > 0);
  const invertedTotal = nsRows.reduce((s, n) => s + n.inverted, 0);
  const notDigest = nsRows.filter(n => n.distinct && n.decodes_to_digest === 0);
  // Only the namespaces whose values really do decode to a 32-byte digest can
  // be "cracked" at all; the others are a different animal and are excluded
  // from the denominator rather than padding it.
  const digestDistinct = nsRows.reduce((s, n) => s + n.decodes_to_digest, 0);

  /* ---------- lead ---------- */

  root.appendChild(hero(fromSet ? {
    value: apps.length,
    label: "这台 Mac 按名称以纯文本形式保留的应用程序位于一组生物群系中",
    detail: `该图在此 Mac${withdrawnApps ? ` — ${withdrawnApps}` : ''}上不保存任何应用程序记录。 `
          + `此清单是从 App.InstalledApp 读取的，这是 macOS 保留的 Biome 集：每个应用程序的捆绑包 `
          + `id、显示名称和版本。它不存储令牌、发布者和首次看到日期，因此面板 `
          + `that measured those have nothing to read.`,
  } : {
    value: apps.length,
    label: 'applications this Mac writes down by name, in plain text, in one file',
    detail: ` ${full(c.apps_with_token)}还显示为 Base64 令牌，读取为匿名 `
          + `handle — and for ${full(appNs ? appNs.rows_with_preimage_on_subject : 0)} of `
          + ` ${full(appNs ? appNs.rows : 0)}，散列到令牌的字符串存储在 `
          + `完全相同的主题。`,
  }));

  const liveTile = statTile({
    label: "代币在此浏览器中复制",
    value: '—',
    sub: 'press verify in the panel below',
    tone: 'warning',
  });

  root.appendChild(h('div', { class: 'grid grid-tight' }, [
    statTile({
      label: "参考文献",
      value: c.token_rows,
      sub: ` ${full(c.token_distinct)}跨${full(c.token_namespaces)}命名空间的不同值`,
    }),
    ...(digestDistinct ? [statTile({
      label: 'tokens re-derived from this file alone',
      value: invertedTotal,
      sub: `${pct(invertedTotal, digestDistinct)} of the ${full(digestDistinct)} that really are 32-byte digests, `
         + `仅使用文件已保存的${compact(c.wordlist)}字符串`,
    }), liveTile] : []),
    statTile({
      label: 'records a capability word matched',
      value: matched,
      sub: ` ${pct(matched, apps.length)}— 下面的规则没有命名产品，所以这是一个楼层`,
      tone: 'warning',
    }),
  ]));

  /* ---------- 1. the live token demo ---------- */

  root.appendChild(h('hr', { class: 'rule' }));

  const demo = h('div');
  const input = field('type any identifier');
  input.setAttribute('aria-label', "标识符");
  const out = h('div');
  out.style.marginTop = '12px';
  const bulk = h('div');
  bulk.style.marginTop = '12px';
  bulk.style.fontSize = '12.5px';
  bulk.style.color = 'var(--text-secondary)';

  const tokens = d.tokens || [];
  const tokenIndex = new Map();
  for (const t of tokens) tokenIndex.set(strip(t.t), t);
  const appById = new Map(apps.map(a => [a.id, a]));

  let seedAt = 0;
  let runAt = 0;

  async function run() {
    const value = input.value;
    const mine = ++runAt;
    out.textContent = '';
    if (!value) return;

    let dg;
    try {
      dg = await digest(value);
    } catch (err) {
      out.appendChild(h('p', { class: 'card-note', text: 'This browser refused to expose crypto.subtle, so the hash cannot be computed here. Nothing else on the page depends on it.' }));
      return;
    }
    if (mine !== runAt) return;              // a newer keystroke already won

    const bare = strip(dg.b64);
    const hit = tokenIndex.get(bare);
    const stored = hit ? hit.t : null;

    out.appendChild(readout('you typed', monoValue(value)));
    out.appendChild(readout(`sha-256（${dg.bytes}字节）`, monoValue(dg.hex)));
    out.appendChild(readout(`base64，因为大多数代码都会发出它（${bare.length}字符）`, monoValue(bare)));
    out.appendChild(readout(`正如这家商店所写的（${dg.b64.length}字符）`, monoValue(dg.b64)));

    if (stored) {
      out.appendChild(readout("与存储值严格相等",
        verdict(bare === stored, bare === stored
          ? 'equal'
          : "不等于 - 存储的形式保留其 base64 填充，计算的形式删除它")));
      out.appendChild(readout("剥离两侧衬垫后",
        verdict(true, "相同 - 该令牌是您刚刚输入的内容的哈希值")));

      const parts = [` ${full(hit.rows)}店内参考${hit.rows === 1 ? '' : 's'}`,
                     `namespace ${hit.ns}`,
                     `${full(hit.subjects)} subject${hit.subjects === 1 ? '' : 's'}`];
      out.appendChild(readout("它所指的是什么", h('span', { text: parts.join(' · '), })));

      const app = hit.app ? appById.get(hit.app) : null;
      if (app) {
        const bits = [app.name, app.publisher ? `由${app.publisher}发布 ` : null,
                      app.first_seen ? `首先断言${day(app.first_seen)} ` : null]
          .filter(Boolean).join(' · ');
        out.appendChild(readout("和商店说", h('span', { text: bits })));
      }
    } else {
      out.appendChild(readout("对抗商店中的每个代币",
        verdict(false, `不匹配 —${full(tokens.length)}存储的标记都不是该字符串的哈希值`)));
      out.appendChild(readout("证明", h('span', {
        class: 'muted',
        text: "与该计划无关。失败仅意味着这个特定的猜测是错误的；确实掉落的代币会在第一次尝试时掉落。",
      })));
    }
  }

  input.addEventListener('input', () => { run().catch(() => {}); });

  const controls = h('div');
  controls.style.display = 'flex';
  controls.style.flexWrap = 'wrap';
  controls.style.gap = '8px';
  controls.style.alignItems = 'center';
  controls.appendChild(input);
  controls.appendChild(button("从库存中取一件", () => {
    const withToken = apps.filter(a => a.token);
    if (!withToken.length) return;
    input.value = withToken[seedAt++ % withToken.length].bundle;
    run();
  }));

  controls.appendChild(button("验证每个存储的令牌", async () => {
    bulk.textContent = 'hashing…';
    const t0 = performance.now();
    const withToken = apps.filter(a => a.token);
    const computed = new Set();
    let ok = 0;
    try {
      for (const a of withToken) {
        const dg = await digest(a.bundle);
        computed.add(strip(dg.b64));
        if (strip(dg.b64) === strip(a.token)) ok += 1;
      }
    } catch (err) {
      bulk.textContent = "该浏览器拒绝公开 crypto.subtle，因此无法在此处重新计算令牌。 "
        + 'The measurements above came from the server and still stand.';
      return;
    }
    const ms = Math.round(performance.now() - t0);

    // The same vocabulary, tried against every other namespace in the store.
    const others = tokens.filter(t => t.ns !== 'lsBundleRecord');
    const cracked = others.filter(t => computed.has(strip(t.t))).length;

    bulk.textContent =
      `${full(ok)} of ${full(withToken.length)} stored app tokens were reproduced in this tab, in ${full(ms)} ms, `
      + `只对打印在其旁边的捆绑包 ID 进行散列处理。 `
      + `The same ${full(computed.size)} hashes match ${full(cracked)} of the ${full(others.length)} tokens in the `
      + `其他名称空间 - 这些名称空间隐藏在未发布的标识符词汇后面，而不是散列后面。`;
    liveTile.querySelector('.stat-value').textContent = `${compact(ok)} / ${compact(withToken.length)}`;
    liveTile.querySelector('.stat-sub').textContent = `在${full(ms)}毫秒内使用 crypto.subtle 实时重新计算`;
    liveTile.classList.remove('stat-warning');
    liveTile.classList.add('stat-critical');
  }));

  demo.appendChild(note(
    "结构是无盐的 base64（sha256（标识符）），没有密钥，也没有盐，因此可以通过以下方式重现 "
    + "任何人。输入标识符 — 捆绑 ID、电话号码、电子邮件地址、任何字符串。您的浏览器 "
    + "在本地对其进行哈希处理，并将结果与服务器从存储中读取的每个令牌进行比较。没有什么是 "
    + "发送到任何地方，并且没有原像随令牌列表一起传输：只有当您自己的令牌时，令牌才会在这里命名 "
    + "输入产生了它。",
  ));
  demo.appendChild(controls);
  demo.appendChild(out);
  demo.appendChild(bulk);

  if (tokens.length) {
    root.appendChild(card("哈希一些东西。看看这台机器是否已经知道了。", [demo], true));
  } else {
    root.appendChild(note(`${full(c.token_distinct)}令牌均未引用此 Mac 上保存的图表 `
      + `解码为 32 字节摘要，因此此处输入的哈希值无法匹配，并且未显示演示。`));
  }

  if (appNs) root.appendChild(callout(
    "假名并非匿名",
    'Hashing defeats browsing: you cannot read a token. It does not defeat guessing, and guessing is all that is '
    + "。捆绑包标识符是公开的、有限的并由 "
    + "自己供应商，因此该词汇表上的“匿名”应用程序列表不是匿名的 - 它是一个索引 "
    + "任何人都可以构建一次并针对每个商店的每个副本重复使用。",
    'warning',
  ));

  /* ---------- 2. the namespace experiment ---------- */

  const appNsIndex = nsRows.findIndex(n => n.ns === 'lsBundleRecord');
  const nsChart = bars(nsRows.map(n => ({
    label: n.ns,
    value: n.distinct,
    meta: "独特代币",
  })), { labelW: 130, emphasis: appNsIndex < 0 ? null : appNsIndex });

  root.appendChild(figure({
    title: "这些参考资料中哪些实际上隐藏了任何内容",
    note: `服务器根据该文件已包含的每个字符串构建了一个单词列表 —${compact(c.wordlist)}  `
        + `文字和实体 ID — 对每一个进行哈希处理，并根据每个标记查找结果。 `
        + (invertible.length
            ? `${invertible.map(n => `${n.ns}: ${n.inverted} of ${n.distinct} re-derived`).join('; ')}. The rest were not re-derived`
            : "都没有重新衍生")
        + ` to this word list, which is a bounded negative and not a guarantee: their inputs simply are not strings `
        + `this file contains.`,
    chart: nsChart,
    table: tableView(
      ['namespace', 'kind', 'rows', 'distinct', 'length', "解码为 32 字节摘要", "从此文件重新派生", "原像存储在同一物体上"],
      nsRows.map(n => [
        n.ns, n.kind, full(n.rows), full(n.distinct), n.lengths.join('/'),
        `${full(n.decodes_to_digest)} of ${full(n.distinct)}`,
        `${full(n.inverted)} of ${full(n.distinct)}`,
        `${full(n.rows_with_preimage_on_subject)} of ${full(n.rows)}`,
      ]),
    ),
    wide: true,
  }));

  if (notDigest.length) {
    root.appendChild(callout(
      notDigest.length === 1 ? "这些命名空间之一不是哈希" : ` ${full(notDigest.length)}这些命名空间不是哈希值`,
      notDigest.map(n => `${n.ns} holds ${full(n.distinct)} values of ${n.lengths.join('/')} characters over an `
        + `alphabet of only ${n.alphabet_size} distinct characters, and not one of them decodes to a 32-byte digest`)
        .join('; ')
      + '. A 64-character base64 alphabet does not produce that. Those values are structured plaintext wearing the '
      + "形状，这就是为什么它们通过字符串比较而不是通过散列来解析 - 以及为什么阅读 "
      + "名称空间作为“不透明”低估了它所放弃的内容。",
      'warning',
    ));
  }

  if ((d.alias_tokens || []).length) {
    const aliases = d.alias_tokens;
    const resolved = aliases.filter(a => a.resolves_to_app).length;
    const aliasTable = tableView(
      ['subject', 'class', "带有团队标识符", "其代币是以下哈希值"],
      aliases.map(a => [
        a.name || 'unnamed',
        (a.classes || []).join(', ') || '—',
        a.has_team_identifier ? 'yes' : 'no',
        a.resolves_to_name || "该文件中没有任何内容",
      ]),
    );
    root.appendChild(card('The token rows that are not apps', [
      note(`${full(aliases.length)} of the ${full(appNs ? appNs.rows : 0)} app-namespace rows sit on a subject that `
         + `没有自己的捆绑包 ID。  其中${full(resolved)}散列属于其中之一的包 ID `
         + `发布者自己的应用程序 - 因此发布者实体通过其发布的产品摘要进行寻址。 `
         + `每个主题的“每个标记散列其自己的行”检查将这些评分为既不匹配也不不匹配，并且 `
         + `悄悄地把它们扔掉了。`),
      aliasTable,
    ], true));
  }

  /* ---------- 3. capability classes ---------- */

  root.appendChild(h('hr', { class: 'rule' }));

  const classRows = CLASS_RULES.map(r => ({
    rule: r,
    items: byClass.get(r.name),
  }));

  const detail = h('div');
  detail.style.marginTop = '10px';
  detail.style.fontSize = '12px';

  function showClass(row) {
    detail.textContent = '';
    if (!row.items.length) {
      detail.appendChild(h('p', { class: 'card-note', text: `此库存中没有记录与${row.rule.name}匹配。这是测量，而不是编辑。` }));
      return;
    }
    detail.appendChild(h('p', { class: 'card-note', text: `${row.rule.name} — ${row.rule.stake}. ${full(row.items.length)} record${row.items.length === 1 ? '' : 's'}:` }));
    const wrap = h('div');
    wrap.style.display = 'flex';
    wrap.style.flexWrap = 'wrap';
    wrap.style.gap = '6px';
    for (const a of row.items) wrap.appendChild(h('span', { class: 'pill mono', text: a.bundle }));
    detail.appendChild(wrap);
  }

  const leadIndex = Math.max(0, CLASS_RULES.findIndex(r => r.lead));

  const classFigure = figure({
    title: "仅琴弦说明这台机器能做什么",
    note: `每个捆绑包 id 都被分割成单词，并根据本页中编写的${CLASS_RULES.length}规则进行测试 `
        + `源码。这些规则仅包含通用功能词——没有供应商，没有产品，没有任何内容从中获取 `
        + `store — so they match ${full(matched)} of ${full(apps.length)} records (${pct(matched, apps.length)}) and `
        + `怀念所有有品牌的东西，而不是描述的东西。单击一个栏可查看其后面的记录；模式 `
        + `本身在表中。`,
    chart: bars(classRows.map((row, i) => ({
      label: row.rule.name,
      value: row.items.length,
      meta: "记录匹配",
      onclick: () => showClass(row),
    })), { labelW: 210, emphasis: leadIndex }),
    table: tableView(
      ["能力等级", "记录匹配", "这种应用程序包含什么", 'pattern'],
      classRows.map(row => [row.rule.name, full(row.items.length), row.rule.stake, row.rule.re.source]),
    ),
    wide: true,
  });

  classFigure.appendChild(detail);
  root.appendChild(classFigure);
  if (classRows[leadIndex]) showClass(classRows[leadIndex]);

  /* ---------- 4. vendors and publishers ---------- */

  const VENDOR_CAP = 12;
  const shownVendors = vendorRows.slice(0, VENDOR_CAP);
  const tail = vendorRows.slice(VENDOR_CAP).reduce((s, v) => s + v[1], 0);

  root.appendChild(figure({
    title: "软件是谁写的，读出标识符",
    note: `捆绑包 ID 的反向 DNS 前缀命名其供应商，无需任何查找。 `
        + ` ${full(vendorRows.length)}不同的供应商前缀出现在库存中；最大的运载量 `
        + `${full(topVendor[1])} records (${pct(topVendor[1], apps.length)}). `
        + `顶部${full(shownVendors.length)}所示；表中有所有${full(vendorRows.length)}。`,
    chart: bars(shownVendors.map(([v, n]) => ({ label: v, value: n, meta: "记录" })), { labelW: 180 }),
    table: tableView(["供应商前缀", 'records', 'share'],
      vendorRows.map(([v, n]) => [v, full(n), pct(n, apps.length)])
        .concat(tail ? [["（未绘制）", full(tail), pct(tail, apps.length)]] : [])),
    wide: true,
  }));

  const pubs = d.publishers || [];
  const unlinked = apps.length - (c.apps_with_publisher || 0);
  if (fromSet) {
    root.appendChild(card("每个申请由谁发布", [note(
      "App.InstalledApp 没有记录发布者，并且图的“发布者”边与其应用程序一致 "
      + 'records' + (inv.withdrawn_apps ? ' into the retraction archive' : '') + ', so the live stores no longer say '
      + "。上面的供应商前缀，读出包 ID，就是剩下的了。")]));
  } else root.appendChild(figure({
    title: 'The publisher edge the graph drew for itself',
    note: `${full(c.apps_with_publisher)} of ${full(apps.length)} applications carry a "published by" edge to an `
        + `组织实体；${full(unlinked)}没有。 `
        + (d.publisher_duplicate_names
            ? ` ${full(d.publisher_duplicate_entities)}的${full(pubs.length)}发布者实体共享一个显示 `
              + `与另一个名称相同，因此以该名称为键的汇总会默默地合并图形中分开的实体。`
            : `没有两个发布者实体共享显示名称。`),
    chart: bars(pubs.map(p => ({ label: p.name || 'unnamed', value: p.apps, meta: "应用" })), { labelW: 180 }),
    table: tableView(
      ["出版商实体", 'class', 'applications', "带有团队标识符"],
      pubs.map(p => [p.name || 'unnamed', (p.classes || []).join(', ') || '—', full(p.apps),
                     p.has_team_identifier ? 'yes' : 'no']),
    ),
    wide: true,
  }));

  /* ---------- 5. the inventory itself ---------- */

  const segs = [
    { label: "支持进程（助手、代理、守护进程、扩展……）", value: supportCount, color: SERIES(1) },
    { label: "其他一切", value: apps.length - supportCount, color: SERIES(0) },
  ];

  const supportNote = `通用后缀规则将记录的${full(supportCount)}标记为支持进程，而不是 `
    + `比一个人启动的东西要多，因此从该表中获取的没有该过滤器的“已安装应用程序”的计数是 `
    + `inflated.`;
  root.appendChild(figure(fromSet ? {
    title: "完整库存，如套装所示",
    note: `App.InstalledApp 中的每个实时项目：明文包 ID、显示名称和版本字符串。 `
        + ` ${full(c.apps_with_name)}或${full(apps.length)}带有显示名称。 `
        + (inv.skipped ? ` ${full(inv.skipped)}项目${inv.skipped === 1 ? '' : 's'}未解码且 `
                         + ` ${inv.skipped === 1 ? 'is' : 'are'}未显示。 ` : '')
        + supportNote,
    chart: stackedBar(segs),
    legend: legend(segs.map(s => ({ label: s.label, color: s.color }))),
    table: tableView(["捆绑包 ID", 'name', 'version', "能力等级"],
      apps.map(a => {
        const row = byApp.get(a.id);
        return [a.bundle, a.name || '—', a.version || '—',
                row && row.hits.length ? row.hits.join(', ') : '—'];
      })),
    wide: true,
  } : {
    title: "全部库存，商店持有",
    note: `每个应用程序记录，带有纯文本包 ID、解析的显示名称、发布者 `
        + `edge and the stored token. ${full(c.apps_with_name)} of ${full(apps.length)} carry a display name and `
        + ` ${full(c.apps_with_app_identifier)}还带有团队认证的应用程序标识符。 `
        + supportNote,
    chart: stackedBar(segs),
    legend: legend(segs.map(s => ({ label: s.label, color: s.color }))),
    table: tableView(
      ["捆绑包 ID", 'name', 'publisher', "能力等级", "首次断言", "存储代币"],
      apps.map(a => {
        const row = byApp.get(a.id);
        return [
          a.bundle,
          a.name || '—',
          a.publisher || '—',
          row && row.hits.length ? row.hits.join(', ') : '—',
          a.first_seen ? day(a.first_seen) : '—',
          a.token || '—',
        ];
      }),
    ),
    wide: true,
  }));

  /* ---------- 6. when it learned ---------- */

  const byMonth = new Map();
  for (const a of apps) {
    if (!a.first_seen) continue;
    const key = month(a.first_seen);
    byMonth.set(key, (byMonth.get(key) || 0) + 1);
  }
  const monthRows = [...byMonth.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));

  if (monthRows.length) {
    const sweep = monthRows.reduce((best, r) => (r[1] > best[1] ? r : best), monthRows[0]);
    const after = monthRows.filter(r => r[0] > sweep[0]).reduce((s, r) => s + r[1], 0);
    root.appendChild(figure({
      title: "当图表写下每个应用时",
      note: `捆绑包 ID 事实上的时间戳是图表断言它的时间，而不是安装应用程序的时间。的 `
          + `busiest month carries ${full(sweep[1])} of ${full(apps.length)} records (${pct(sweep[1], apps.length)}), `
          + `看起来像是一次批量写入，而不是${full(sweep[1])}安装。${full(after)}记录为 `
          + `随后断言。`,
      chart: columns(monthRows.map(([m, n]) => ({ label: m, value: n, sub: 'records' })), { labelEvery: 2 }),
      table: tableView(['month', "记录首次被确认"], monthRows.map(([m, n]) => [m, full(n)])),
      wide: true,
    }));
  }

  /* ---------- 7. the logs disagree with the inventory ---------- */

  const logs = d.interaction_bundles || [];
  if (logs.length) {
    const perBundle = new Map();
    for (const l of logs) {
      const got = perBundle.get(l.bundle)
        || { bundle: l.bundle, n: 0, installed: l.installed, logs: [] };
      got.n += l.n;
      got.logs.push(l.log);
      perBundle.set(l.bundle, got);
    }
    const rows = [...perBundle.values()].sort((a, b) => b.n - a.n);
    const tables = new Set(logs.map(l => l.log));
    const here = rows.filter(l => l.installed);
    const elsewhere = rows.filter(l => !l.installed);
    const items = [
      { label: "也在这款 Mac 的库存中", color: SERIES(0) },
      { label: 'not in this Mac’s inventory', color: SERIES(1) },
    ];
    root.appendChild(figure({
      title: "应用程序 ID（针对此 Mac 的库存）",
      note: `扫描两个工件存储以查找命名应用程序的列，结果是${full(tables.size)}  `
          + `日志和${full(rows.length)}不同的包 ID。  其中${full(here.length)}就在这台 Mac 中 `
          + `inventory and ${full(elsewhere.length)} are not. An id missing from the inventory is not by itself an `
          + `应用程序；库存可能不会列出系统组件。如果日志具有诸如以下的列 `
          + `isLocal or remoteDeviceId, their meaning is not documented, so iKnow does not use them to place an app `
          + `on a device.`,
      chart: bars(rows.map(l => ({
        label: l.bundle,
        value: l.n,
        meta: "日志行数",
        color: l.installed ? SERIES(0) : SERIES(1),
      })), { labelW: 230 }),
      legend: legend(items),
      table: tableView(["捆绑包 ID", "日志出现在", 'rows', "在这台 Mac 的库存中"],
        rows.map(l => [l.bundle, [...new Set(l.logs)].join(', '), full(l.n), l.installed ? 'yes' : 'no'])),
      wide: true,
    }));
  }
}
