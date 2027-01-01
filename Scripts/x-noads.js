/**
 * X (Twitter) 去广告响应脚本 for Loon
 * 用途：过滤 X GraphQL / timeline 响应，删除 promoted 推广条目
 *       （推广推文、推广账号、推广趋势、推广轮播等），并清理删空的模块空壳。
 * 作者：imthnio
 * 版本：1.0.0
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
    if (body.indexOf('promoted') === -1 &&
        body.indexOf('Promoted') === -1 &&
        body.indexOf('PROMOTED') === -1) { finish({}); return; }

    var root;
    try { root = JSON.parse(body); } catch (e) { finish({}); return; }
    if (root === null || typeof root !== 'object') { finish({}); return; }

    var removed = 0;
    var DELETED = {};

    function isArray(v) {
      return Object.prototype.toString.call(v) === '[object Array]';
    }

    function isNonEmpty(v) {
      if (v === null || typeof v === 'undefined') return false;
      if (isArray(v)) return v.length > 0;
      if (typeof v === 'object') {
        for (var k in v) {
          if (Object.prototype.hasOwnProperty.call(v, k)) return true;
        }
        return false;
      }
      if (typeof v === 'string') return v.length > 0;
      return true;
    }

    function entryIdOf(o) {
      if (typeof o.entryId === 'string') return o.entryId;
      if (typeof o.entry_id === 'string') return o.entry_id;
      return null;
    }

    // entryId 是结构化字段，可以放心用正则：promoted-tweet-1 / promotedUser-1 等
    var PROMOTED_ID = /(^|[-_])promoted([-_]|$|[A-Z])/i;

    function isAdEntry(o) {
      if (o === null || typeof o !== 'object' || isArray(o)) return false;

      var id = entryIdOf(o);
      if (id && PROMOTED_ID.test(id)) return true;

      // content.itemContent.promotedMetadata
      var c = o.content;
      if (c && typeof c === 'object' && !isArray(c)) {
        if (c.itemContent && isNonEmpty(c.itemContent.promotedMetadata)) return true;
        // content.content.itemContent.promotedMetadata（部分模块嵌套）
        var cc = c.content;
        if (cc && typeof cc === 'object' && cc.itemContent &&
            isNonEmpty(cc.itemContent.promotedMetadata)) return true;
      }

      // item.itemContent.promotedMetadata（模块子项）
      var it = o.item;
      if (it && typeof it === 'object' && !isArray(it) &&
          it.itemContent && isNonEmpty(it.itemContent.promotedMetadata)) return true;

      // itemContent.promotedMetadata
      if (o.itemContent && isNonEmpty(o.itemContent.promotedMetadata)) return true;

      // 自带 promotedMetadata 的时间线条目
      if (isNonEmpty(o.promotedMetadata) &&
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
      if (isArray(original.items) && original.items.length > 0 &&
          isArray(result.items) && result.items.length === 0) return true;
      var oc = original.content, rc = result.content;
      if (oc && rc && isArray(oc.items) && oc.items.length > 0 &&
          isArray(rc.items) && rc.items.length === 0) return true;
      return false;
    }

    function clean(node, isRoot) {
      if (node === null || typeof node !== 'object') return node;

      if (isArray(node)) {
        var out = null, i, child, r;
        for (i = 0; i < node.length; i++) {
          child = node[i];
          r = clean(child, false);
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
        res = clean(val, false);
        if (res === DELETED) {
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

    var cleaned = clean(root, true);
    if (cleaned === DELETED || removed === 0) { finish({}); return; }
    finish({ body: JSON.stringify(cleaned) });
  } catch (err) {
    finish({});
  }
})();
