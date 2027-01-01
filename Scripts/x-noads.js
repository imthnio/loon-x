/**
 * X (Twitter) 去广告响应脚本 for Loon
 * 用途：过滤 X GraphQL / timeline 响应，删除 promoted 推广条目
 *       （推广推文、推广账号、推广趋势、推广轮播等），并清理删空的模块空壳。
 * 作者：imthnio
 * 版本：1.0.1
 * 日期：2027-01-02
 *
 * 说明：只按结构化字段判定广告（entryId / promotedMetadata），
 *       普通推文正文里出现 promoted 单词不会被误删。
 *       解析失败或无广告时原样放行，绝不改坏响应。
 */
(function () {
  'use strict';

  var finished = false;
  function finish(payload) {
    if (finished) return;
    finished = true;
    try { $done(payload); } catch (e) { /* 忽略 */ }
  }

  try {
    var body = (typeof $response !== 'undefined' && $response) ? $response.body : null;
    if (typeof body !== 'string' || body.length === 0) { finish({}); return; }

    // 快速路径：不含 promoted 直接放行，不解析 JSON
    if (!/promoted/i.test(body)) { finish({}); return; }

    var root;
    try { root = JSON.parse(body); } catch (e) { finish({}); return; }
    if (root === null || typeof root !== 'object') { finish({}); return; }

    var removed = 0;
    var DELETED = {};

    function isArray(v) {
      return Object.prototype.toString.call(v) === '[object Array]';
    }

    // promotedMetadata / promoted_metadata 字段存在且非 null 即广告标记
    // （空对象也算；正常条目要么没有该字段，要么为 null）
    function hasPromotedMeta(o) {
      if (!o || typeof o !== 'object') return false;
      if (Object.prototype.hasOwnProperty.call(o, 'promotedMetadata') &&
          o.promotedMetadata !== null && typeof o.promotedMetadata !== 'undefined') return true;
      if (Object.prototype.hasOwnProperty.call(o, 'promoted_metadata') &&
          o.promoted_metadata !== null && typeof o.promoted_metadata !== 'undefined') return true;
      return false;
    }

    // itemContent.tweet_results.result / user_results.result 自带广告标记
    function resultHasMeta(itemContent) {
      if (!itemContent || typeof itemContent !== 'object') return false;
      var tr = itemContent.tweet_results, ur = itemContent.user_results;
      return hasPromotedMeta(tr && tr.result) || hasPromotedMeta(ur && ur.result);
    }

    // 推广趋势：trend_metadata.domain_context === 'Promoted'
    function isPromotedTrend(itemContent) {
      if (!itemContent || typeof itemContent !== 'object') return false;
      var tm = itemContent.trend_metadata;
      return !!(tm && typeof tm.domain_context === 'string' &&
                tm.domain_context.toLowerCase() === 'promoted');
    }

    function entryIdOf(o) {
      if (typeof o.entryId === 'string') return o.entryId;
      if (typeof o.entry_id === 'string') return o.entry_id;
      return null;
    }

    // entryId 是结构化字段：promoted-tweet-1 / promotedUser-1 / PromotedTweet 等。
    // 不用 i 标志，避免 promotedfan 这类用户名片段被误杀。
    var PROMOTED_ID = /(^|[-_])(promoted|Promoted|PROMOTED)([-_]|$|[A-Z])/;

    function isAdEntry(o) {
      if (o === null || typeof o !== 'object' || isArray(o)) return false;

      var id = entryIdOf(o);
      if (id && PROMOTED_ID.test(id) &&
          !/^(non|un|not)[-_]/i.test(id)) return true;

      // content.itemContent 的广告标记（含推广趋势 domain_context）
      var c = o.content;
      if (c && typeof c === 'object' && !isArray(c)) {
        if (hasPromotedMeta(c.itemContent) || resultHasMeta(c.itemContent)) return true;
        if (isPromotedTrend(c.itemContent)) return true;
        // content.content.itemContent（部分模块嵌套）
        var cc = c.content;
        if (cc && typeof cc === 'object' &&
            (hasPromotedMeta(cc.itemContent) || resultHasMeta(cc.itemContent) || isPromotedTrend(cc.itemContent))) return true;
      }

      // item.itemContent（模块子项）
      var it = o.item;
      if (it && typeof it === 'object' && !isArray(it) &&
          (hasPromotedMeta(it.itemContent) || resultHasMeta(it.itemContent) || isPromotedTrend(it.itemContent))) return true;

      // itemContent 自带广告标记
      if (hasPromotedMeta(o.itemContent) || resultHasMeta(o.itemContent) || isPromotedTrend(o.itemContent)) return true;

      // 自带广告标记的时间线条目
      if (hasPromotedMeta(o) &&
          (id || (typeof o.__typename === 'string' && o.__typename.indexOf('Timeline') === 0))) {
        return true;
      }

      return false;
    }

    function shallowCopy(o) {
      var copy = {};
      for (var k in o) {
        if (Object.prototype.hasOwnProperty.call(o, k)) copy[k] = o[k];
      }
      return copy;
    }

    // 原本有子项、删完变空的模块才算空壳；原本就空的正常结构不动
    function becameEmptyModule(original, result) {
      // 只清理模块型/指令型容器，避免误删带 items 的普通结构
      var typeName = original.__typename || (original.content && original.content.__typename) || '';
      var isModule = typeName.indexOf('Module') !== -1 || !!entryIdOf(original);
      var isInstruction = typeof original.type === 'string' &&
                          original.type.indexOf('Timeline') === 0;
      if (!isModule && !isInstruction) return false;
      var keys = isInstruction ? ['items', 'moduleItems', 'entries'] : ['items', 'moduleItems'];
      var pairs = [
        [original, result],
        [original.content, result.content],
        [original.content && original.content.content,
         result.content && result.content.content]
      ];
      for (var i = 0; i < pairs.length; i++) {
        for (var j = 0; j < keys.length; j++) {
          var o = pairs[i][0], r = pairs[i][1], k = keys[j];
          if (o && isArray(o[k]) && o[k].length > 0 &&
              (!r || !isArray(r[k]) || r[k].length === 0)) return true;
        }
      }
      return false;
    }

    function clean(node, isRoot, depth) {
      if (node === null || typeof node !== 'object') return node;
      // 真实 GraphQL 深度远小于此；超深结构原样保留，避免爆栈改坏响应
      if (depth > 200) return node;

      if (isArray(node)) {
        var out = null, i, child, r;
        for (i = 0; i < node.length; i++) {
          child = node[i];
          r = clean(child, false, depth + 1);
          if (r === DELETED) {
            removed++;
            if (out === null) out = node.slice(0, i);
            continue;
          }
          if (out !== null) out.push(r);
          else if (r !== child) { out = node.slice(0, i); out.push(r); }
        }
        return out === null ? node : out;
      }

      if (!isRoot && isAdEntry(node)) return DELETED;

      var outObj = null, key, val, res;
      for (key in node) {
        if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
        val = node[key];
        res = clean(val, false, depth + 1);
        if (res === DELETED) {
          if (!isRoot && (key === 'entry' || key === 'item' || key === 'content') &&
              (entryIdOf(node) || (typeof node.type === 'string' &&
               node.type.indexOf('Timeline') === 0))) {
            return DELETED;
          }
          if (outObj === null) outObj = shallowCopy(node);
          delete outObj[key];
          removed++;
        } else if (res !== val) {
          if (outObj === null) outObj = shallowCopy(node);
          outObj[key] = res;
        }
      }

      var result = outObj === null ? node : outObj;
      if (!isRoot && becameEmptyModule(node, result)) return DELETED;
      return result;
    }

    var cleaned = clean(root, true, 0);
    if (cleaned === DELETED || removed === 0) { finish({}); return; }
    finish({ body: JSON.stringify(cleaned) });
  } catch (err) {
    finish({});
  }
})();
