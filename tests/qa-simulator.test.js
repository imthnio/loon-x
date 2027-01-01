// Loon 环境模拟 QA：node tests/qa-simulator.test.js
// 第1轮 插件格式/URL矩阵  第2轮 真实GraphQL结构  第3轮 Loon运行时  第4轮 对抗/性能
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('ok -', name); }

/* ---------- 第1轮：插件格式与 URL 匹配矩阵 ---------- */
function parsePlugin(file) {
  const text = read(file);
  const meta = {};
  const sections = {};
  let cur = null;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^#!(\w+)\s*=\s*(.*)$/);
    if (m) { meta[m[1]] = m[2].trim(); continue; }
    const s = line.match(/^\[(.+)\]$/);
    if (s) { cur = s[1]; sections[cur] = []; continue; }
    if (cur) sections[cur].push(line);
  }
  return { text, meta, sections };
}

function extractRegexes(plugin, section) {
  const out = [];
  for (const line of plugin.sections[section] || []) {
    let m = line.match(/~=\s*\/(.+)\/\s+then/);           // 新版语法
    if (m) { out.push(new RegExp(m[1])); continue; }
    m = line.match(/^(?:http-response\s+)?(\^https?:\S+?)(?:\s+script-path=|\s+reject)/); // 旧版语法
    if (m) out.push(new RegExp(m[1]));
  }
  return out;
}

const main = parsePlugin('Plugins/X-NoAds.lpx');
const legacy = parsePlugin('Plugins/X-NoAds-Legacy.lpx');
const app = parsePlugin('Plugins/X-NoAds-App.lpx');
const mitmhub = parsePlugin('Plugins/X-NoAds-App-Mitmhub.lpx');

ok('R1 三个插件元数据与 source 哈希正确', () => {
  for (const [plugin, file] of [[main, 'X-NoAds.lpx'], [legacy, 'X-NoAds-Legacy.lpx'], [app, 'X-NoAds-App.lpx']]) {
    assert.ok(plugin.meta.name && plugin.meta.desc && plugin.meta.author, file + ' 元数据不全');
    assert.strictEqual(plugin.meta.icon, 'https://x.com/apple-touch-icon.png', file + ' 图标不是 X 官方图标');
    const url = 'https://raw.githubusercontent.com/imthnio/loon-x/main/Plugins/' + file;
    const hash = crypto.createHash('sha256').update(url).digest('hex');
    assert.strictEqual(plugin.meta.source, hash, file + ' #!source 与导入 URL 哈希不一致');
    for (const sec of ['Rule', 'Rewrite', 'Script', 'Mitm']) {
      assert.ok(plugin.sections[sec] && plugin.sections[sec].length, file + ' 缺 [' + sec + ']');
    }
  }
});

const scriptMain = extractRegexes(main, 'Script')[0];
const scriptLegacy = extractRegexes(legacy, 'Script')[0];
const scriptApp = extractRegexes(app, 'Script')[0];
const rewriteMain = extractRegexes(main, 'Rewrite')[0];

ok('R1 主推版 Script URL 矩阵', () => {
  const yes = [
    'https://x.com/i/api/graphql/abc123/HomeTimeline?variables=%7B%7D',
    'https://x.com/i/api/graphql/abc123/HomeLatestTimeline',
    'https://twitter.com/i/api/graphql/x/SearchTimeline?variables=1',
    'https://mobile.twitter.com/i/api/2/timeline/home.json',
    'https://x.com:443/i/api/graphql/abc123/TweetDetail',
    'https://mobile.x.com/i/api/graphql/abc123/HomeTimeline',
  ];
  const no = [
    'https://x.com/home',
    'https://api.x.com/graphql/abc123/HomeTimeline',
    'https://evilx.com/i/api/graphql/abc123/HomeTimeline',
    'https://x.com.evil.com/i/api/graphql/abc123/HomeTimeline',
    'http://x.com/i/api/graphql/abc123/HomeTimeline',
    'https://x.com/i/api/1.1/statuses/home_timeline.json',
  ];
  for (const u of yes) assert.ok(scriptMain.test(u), '应命中: ' + u);
  for (const u of no) assert.ok(!scriptMain.test(u), '不应命中: ' + u);
  for (const u of yes) assert.ok(scriptLegacy.test(u), '旧版应命中: ' + u);
});

ok('R1 App 实验版 Script URL 矩阵', () => {
  assert.ok(scriptApp.test('https://api.x.com/graphql/abc/HomeTimeline'));
  assert.ok(scriptApp.test('https://api.twitter.com/2/timeline/home.json'));
  assert.ok(scriptApp.test('https://x.com/i/api/graphql/abc/HomeTimeline'));
  assert.ok(!scriptApp.test('https://api.evil.com/graphql/abc/HomeTimeline'));
});

ok('R1 Rewrite 广告上报拦截矩阵', () => {
  assert.ok(rewriteMain.test('https://x.com/i/api/1.1/promoted_content/log.json'));
  assert.ok(rewriteMain.test('https://x.com/i/api/1.1/promoted_content?x=1'));
  assert.ok(!rewriteMain.test('https://x.com/i/api/1.1/promoted_content_evil/log'));
  assert.ok(!rewriteMain.test('https://x.com/i/api/graphql/abc/HomeTimeline'));
});

ok('R1 mitmhub 分流版：规则指向 mitmhub 节点且 Loon 不做 MitM', () => {
  const url = 'https://raw.githubusercontent.com/imthnio/loon-x/main/Plugins/X-NoAds-App-Mitmhub.lpx';
  assert.strictEqual(mitmhub.meta.source,
    crypto.createHash('sha256').update(url).digest('hex'));
  const rules = mitmhub.sections.Rule.join('\n');
  for (const d of ['api.x.com', 'api.twitter.com', 'x.com', 'twitter.com']) {
    assert.ok(rules.includes('DOMAIN,' + d + ',mitmhub'), '缺分流规则 ' + d);
  }
  assert.strictEqual(mitmhub.meta.icon, 'https://x.com/apple-touch-icon.png');
  assert.ok(!mitmhub.sections.Mitm, 'mitmhub 版不应含 [Mitm] 段，避免双重解密');
  assert.ok(!mitmhub.sections.Script, 'mitmhub 版不应含 [Script] 段，过滤在 mitmhub 侧');
  const quicAt = rules.indexOf('PROTOCOL,QUIC');
  const nodeAt = rules.indexOf(',mitmhub');
  assert.ok(quicAt !== -1 && quicAt < nodeAt, 'QUIC 拒绝必须排在节点规则之前');
});

ok('R1 MitM hostname 覆盖 Script 命中的主机', () => {
  const hosts = main.sections.Mitm.join(' ').replace('hostname =', '').split(',').map((s) => s.trim());
  for (const h of ['x.com', 'twitter.com', 'mobile.twitter.com', 'mobile.x.com']) {
    assert.ok(hosts.includes(h), 'Mitm 缺 ' + h);
  }
  assert.ok(!hosts.includes('api.x.com'), '主推版不应 MitM api.x.com');
});

/* ---------- Loon 运行时模拟 ---------- */
const code = read('Scripts/x-noads.js');
function runLoon(body, url) {
  let calls = 0, result = null;
  // 只给 Loon 真实存在的全局量，不给 Node 的 require/process/Buffer
  const sandbox = {
    $request: { url: url || 'https://x.com/i/api/graphql/abc/HomeTimeline', method: 'GET', headers: {} },
    $response: { status: 200, headers: { 'Content-Type': 'application/json' }, body },
    $done: (p) => { calls++; result = p; },
    console: { log() {}, warn() {}, error() {} },
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: 10000 });
  assert.strictEqual(calls, 1, '$done 调用次数应为 1，实际 ' + calls);
  return result;
}
const runJson = (obj, url) => runLoon(JSON.stringify(obj), url);

/* ---------- 第2轮：真实 GraphQL 结构样本 ---------- */
function entry(id, itemContent, typename) {
  return { entryId: id, sortIndex: '1', content: {
    __typename: typename || 'TimelineTimelineItem', entryType: 'TimelineTimelineItem',
    itemContent } };
}
const tweet = (id, text, extra) => entry('tweet-' + id, Object.assign({
  __typename: 'TimelineTweet', tweet_results: { result: {
    __typename: 'Tweet', rest_id: String(id),
    core: { user_results: { result: { legacy: { screen_name: 'someone' } } } },
    legacy: { full_text: text || 'hello', id_str: String(id) } } },
}, extra || {}));
const promotedTweet = (id) => entry('promoted-tweet-' + id, {
  __typename: 'TimelineTweet',
  promotedMetadata: { advertiser_results: { result: { rest_id: '99' } },
    click_tracking_info: { url_params: [{ key: 'promoted_id', value: 'x' }] } },
  tweet_results: { result: { __typename: 'Tweet', rest_id: String(id), legacy: { full_text: 'buy now' } } },
});

ok('R2 HomeTimeline 全结构过滤且正常条目逐字段保留', () => {
  const normal = tweet(1, 'I promoted my own post lol');
  const input = { data: { home: { home_timeline_urt: { instructions: [
    { type: 'TimelineClearCache' },
    { type: 'TimelineAddEntries', entries: [
      normal, promotedTweet(2),
      entry('who-to-follow-1', undefined, 'TimelineTimelineModule'),
      { entryId: 'cursor-bottom-1', content: { __typename: 'TimelineTimelineCursor', value: 'abc', cursorType: 'Bottom' } },
    ] },
    { type: 'TimelinePinEntry', entry: promotedTweet(3) },
  ] } } } };
  input.data.home.home_timeline_urt.instructions[1].entries[2].content.items = [
    { entryId: 'who-to-follow-user-7', item: { itemContent: { __typename: 'TimelineUser',
      user_results: { result: { rest_id: '7' } } } } },
    { entryId: 'promoted-user-8', item: { itemContent: { __typename: 'TimelineUser',
      promotedMetadata: { a: 1 }, user_results: { result: { rest_id: '8' } } } } },
  ];
  const out = runJson(input);
  const ins = out.body ? JSON.parse(out.body).data.home.home_timeline_urt.instructions : null;
  assert.ok(ins, '应返回改写后的 body');
  const ids = ins[1].entries.map((e) => e.entryId);
  assert.deepStrictEqual(ids, ['tweet-1', 'who-to-follow-1', 'cursor-bottom-1']);
  assert.deepStrictEqual(ins[1].entries[0], normal, '正常推文不应被改动');
  assert.strictEqual(ins[1].entries[1].content.items.length, 1, '推荐关注模块只删推广账号');
  assert.strictEqual(ins.length, 2, '置顶推广指令应整条删除，不留空壳');
});

ok('R2 SearchTimeline / TweetDetail / 趋势 / promoted_metadata 蛇形字段', () => {
  const input = { data: { search_by_raw_query: { search_timeline: { timeline: { instructions: [
    { type: 'TimelineAddEntries', entries: [
      tweet(10),
      entry('promoted-trend-1', { __typename: 'TimelineTrend', name: '#ad',
        trend_metadata: { domain_context: 'Promoted' } }),
      entry('trend-2', { __typename: 'TimelineTrend', name: '#news',
        trend_metadata: { domain_context: 'Trending in Japan' } }),
      entry('tweet-11', { __typename: 'TimelineTweet', promoted_metadata: { a: 1 },
        tweet_results: { result: { rest_id: '11' } } }),
      entry('tweet-12', { __typename: 'TimelineTweet', promotedMetadata: null,
        tweet_results: { result: { rest_id: '12', legacy: { full_text: 'normal' } } } }),
      entry('tweet-13', { __typename: 'TimelineTweet', promotedMetadata: {},
        tweet_results: { result: { rest_id: '13' } } }),
    ] },
  ] } } } } };
  const out = JSON.parse(runJson(input).body);
  const ids = out.data.search_by_raw_query.search_timeline.timeline.instructions[0].entries.map((e) => e.entryId);
  assert.deepStrictEqual(ids, ['tweet-10', 'trend-2', 'tweet-12']);
});

/* ---------- 第3轮：Loon 运行时异常模拟 ---------- */
ok('R3 异常输入全部原样放行且 $done 只调一次', () => {
  for (const body of ['', 'not json', '{"a":', 'null', '123', '"promoted"', '[]',
                      '{"data":null}', '\x00\x01binary promoted', undefined, null, 123, {}]) {
    const out = runLoon(body);
    assert.strictEqual(Object.keys(out).length, 0, '异常输入应放行: ' + String(body));
  }
});

ok('R3 脚本不依赖 Node 全局量、无可选链等新语法', () => {
  assert.ok(!/\brequire\s*\(|process\.|Buffer\.|module\.exports/.test(code), '脚本不应引用 Node API');
  assert.ok(!/\?\.|\?\?/.test(code), '脚本不应使用可选链/空值合并');
  assert.ok(!/\$httpClient|\$persistentStore|\$notification/.test(code), '脚本不应发请求/读存储');
});

/* ---------- 第4轮：对抗与性能 ---------- */
ok('R4 误杀对抗：用户名/正文含 promoted 的正常条目保留', () => {
  const input = { entries: [
    entry('who-to-follow-promotedfan', { __typename: 'TimelineUser' }),
    tweet(20, 'promoted promoted PROMOTED'),
    entry('tweet-21', { __typename: 'TimelineTweet',
      tweet_results: { result: { rest_id: '21', legacy: { full_text: 'x' },
        core: { user_results: { result: { legacy: { screen_name: 'promoted' } } } } } } }),
  ] };
  const out = runJson(input);
  assert.strictEqual(Object.keys(out).length, 0, '无真广告时不应改写 body');
});

ok('R4 深层嵌套不爆栈', () => {
  // 真实环境 body 是字符串，用字符串拼接构造深层 JSON，避免测试自身 stringify 爆栈
  let deep = '{"entryId":"promoted-tweet-1","content":{"itemContent":{"promotedMetadata":{"a":1}}}}';
  for (let i = 0; i < 5000; i++) deep = '{"level":' + i + ',"child":' + deep + '}';
  const out = runLoon('{"data":' + deep + '}');
  assert.ok(out !== null, '深层嵌套应有结果（改写或放行）');
});

ok('R4 大响应性能（约 5MB 时间线）', () => {
  const entries = [];
  for (let i = 0; i < 2000; i++) {
    entries.push(tweet(i, 'x'.repeat(2000)));
    if (i % 10 === 0) entries.push(promotedTweet(90000 + i));
  }
  const body = JSON.stringify({ data: { entries } });
  const t0 = Date.now();
  const out = runLoon(body);
  const ms = Date.now() - t0;
  const kept = JSON.parse(out.body).data.entries.length;
  assert.strictEqual(kept, 2000);
  assert.ok(ms < 5000, '处理 5MB 应在 5s 内，实际 ' + ms + 'ms');
  console.log('   5MB 响应处理耗时 ' + ms + 'ms，body ' + (body.length / 1048576).toFixed(1) + 'MB');
});

ok('R4 空模块规则：原本空的保留、删空的清理（含 content.content.items）', () => {
  const input = { entries: [
    { entryId: 'empty-1', content: { __typename: 'TimelineTimelineModule', items: [] } },
    { entryId: 'mod-2', content: { __typename: 'TimelineTimelineModule', content: { items: [
      { entryId: 'promoted-tweet-9', item: { itemContent: { promotedMetadata: { a: 1 } } } },
    ] } } },
    tweet(30),
  ] };
  const ids = JSON.parse(runJson(input).body).entries.map((e) => e.entryId);
  assert.deepStrictEqual(ids, ['empty-1', 'tweet-30']);
});

ok('R5 大肥鱼复审回归：result层标记/moduleItems/non-promoted/普通items容器', () => {
  const input = { instructions: [
    { type: 'TimelineAddToModule', moduleItems: [
      { entryId: 'promoted-tweet-1', item: { itemContent: { promotedMetadata: { a: 1 } } } },
    ] },
    { type: 'TimelineAddEntries', entries: [
      entry('tweet-40', { __typename: 'TimelineTweet',
        tweet_results: { result: { rest_id: '40', promotedMetadata: { a: 1 } } } }),
      entry('non-promoted-41', { __typename: 'TimelineTweet',
        tweet_results: { result: { rest_id: '41', legacy: { full_text: 'keep' } } } }),
      tweet(42),
    ] },
  ], plain: { header: 'keep', items: [
    { entryId: 'promoted-tweet-2', content: { itemContent: { promotedMetadata: { a: 1 } } } },
  ] } };
  const out = JSON.parse(runJson(input).body);
  assert.strictEqual(out.instructions.length, 1, '删空的 AddToModule 指令应清理');
  assert.deepStrictEqual(out.instructions[0].entries.map((e) => e.entryId),
    ['non-promoted-41', 'tweet-42']);
  assert.strictEqual(out.plain.header, 'keep', '普通 items 容器删空后不应整块删除');
  assert.strictEqual(out.plain.items.length, 0);
});

console.log('\nQA 模拟全部通过，共 ' + passed + ' 项');
