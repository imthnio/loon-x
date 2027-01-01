// Node 测试：node tests/x-noads.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const code = fs.readFileSync(path.join(__dirname, '..', 'Scripts', 'x-noads.js'), 'utf8');

function run(body) {
  let result = null;
  let calls = 0;
  const sandbox = {
    $request: { url: 'https://x.com/i/api/graphql/abc/HomeTimeline' },
    $response: { body: typeof body === 'string' ? body : JSON.stringify(body) },
    $done: (payload) => { calls++; result = payload; },
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  assert.strictEqual(calls, 1, '$done 必须且只能调用一次');
  return result;
}

function entriesOf(payload) {
  const obj = JSON.parse(payload.body);
  return obj.data.home.home_timeline_urt.instructions[0].entries;
}

function timeline(entries) {
  return { data: { home: { home_timeline_urt: { instructions: [
    { type: 'TimelineAddEntries', entries },
  ] } } } };
}

const normalTweet = {
  entryId: 'tweet-111',
  content: { __typename: 'TimelineTimelineItem', itemContent: {
    __typename: 'TimelineTweet',
    tweet_results: { result: { rest_id: '111', legacy: { full_text: 'this promoted thing is great' } } },
  } },
};
const promotedTweet = {
  entryId: 'promoted-tweet-222',
  content: { __typename: 'TimelineTimelineItem', itemContent: {
    __typename: 'TimelineTweet',
    promotedMetadata: { advertiser_results: { result: { rest_id: '9' } } },
    tweet_results: { result: { rest_id: '222' } },
  } },
};
const promotedByMetadataOnly = {
  entryId: 'tweet-333',
  content: { itemContent: { promotedMetadata: { click_tracking_info: {} },
    tweet_results: { result: { rest_id: '333' } } } },
};
const whoToFollow = {
  entryId: 'who-to-follow-1',
  content: { __typename: 'TimelineTimelineModule', items: [
    { entryId: 'who-to-follow-user-1', item: { itemContent: { __typename: 'TimelineUser' } } },
  ] },
};
const adCarousel = {
  entryId: 'promoted-carousel-1',
  content: { __typename: 'TimelineTimelineModule', items: [
    { entryId: 'promoted-carousel-item-1', item: { itemContent: { promotedMetadata: { a: 1 } } } },
  ] },
};
const mixedModule = {
  entryId: 'home-conversation-444',
  content: { __typename: 'TimelineTimelineModule', items: [
    { entryId: 'home-conversation-444-tweet-1', item: { itemContent: { __typename: 'TimelineTweet' } } },
    { entryId: 'promoted-tweet-555', item: { itemContent: { promotedMetadata: { a: 1 } } } },
  ] },
};
const originallyEmptyModule = {
  entryId: 'empty-module-1',
  content: { __typename: 'TimelineTimelineModule', items: [] },
};

// 1. 混合时间线：删推广、留正常（含正文 promoted）、留推荐关注、删广告轮播、模块内删广告子项
let out = run(timeline([normalTweet, promotedTweet, promotedByMetadataOnly, whoToFollow, adCarousel, mixedModule, originallyEmptyModule]));
assert.ok(out.body, '删了广告应返回新 body');
let ids = entriesOf(out).map((e) => e.entryId);
assert.deepStrictEqual(ids, ['tweet-111', 'who-to-follow-1', 'home-conversation-444', 'empty-module-1']);
let mixed = entriesOf(out).find((e) => e.entryId === 'home-conversation-444');
assert.strictEqual(mixed.content.items.length, 1, '模块内广告子项应被删、正常子项保留');
console.log('ok 1 混合时间线过滤');

// 2. 无广告快速路径：原样放行
out = run(timeline([normalTweet]));
// normalTweet 正文含 promoted，会走解析路径，但不应删除、不应改 body
assert.strictEqual(Object.keys(out).length, 0);
out = run({ data: { ok: true } });
assert.strictEqual(Object.keys(out).length, 0);
console.log('ok 2 无广告原样放行');

// 3. 非法 JSON / 空 body 不抛错
assert.strictEqual(Object.keys(run('not json promoted')).length, 0);
assert.strictEqual(Object.keys(run('')).length, 0);
console.log('ok 3 异常输入兜底');

// 4. 推广趋势
out = run({ data: { timeline: { instructions: [{ entries: [
  { entryId: 'promoted-trend-1', content: { itemContent: { __typename: 'TimelineTrend', promotedMetadata: { a: 1 } } } },
  { entryId: 'trend-2', content: { itemContent: { __typename: 'TimelineTrend', name: '#news' } } },
] }] } } });
let trendIds = JSON.parse(out.body).data.timeline.instructions[0].entries.map((e) => e.entryId);
assert.deepStrictEqual(trendIds, ['trend-2']);
console.log('ok 4 推广趋势过滤');

console.log('全部测试通过');
