"use strict";
(() => {
  var __create = Object.create;
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getProtoOf = Object.getPrototypeOf;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __esm = (fn, res, err) => function __init() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key2 of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key2) && key2 !== except)
          __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
    }
    return to;
  };
  var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
    // If the importer is in node compatibility mode or this is not an ESM
    // file that has been converted to a CommonJS file using a Babel-
    // compatible transform (i.e. "__esModule" has not been set), then set
    // "default" to the CommonJS "module.exports" for node compatibility.
    isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
    mod
  ));

  // ../transport.mjs
  function oneLogin(signal, send) {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      const finish = (settle) => (value) => {
        signal.removeEventListener("abort", cancel);
        if (!signal.aborted) settle(value);
      };
      try {
        Promise.resolve(send()).then(finish(resolve), finish(reject));
      } catch (error) {
        finish(reject)(error);
      }
    });
  }
  function isLogin(body) {
    if (typeof body !== "string" || body.length > 2048) return false;
    try {
      return JSON.parse(body)?.action === "login";
    } catch {
      return false;
    }
  }
  async function fetch(url, request) {
    if (url !== "magua-lab/account/v1" || request.method !== "POST" || request.redirect !== "error") {
      throw Error("\u6A21\u62DF\u5668\u8D26\u53F7\u8BF7\u6C42\u683C\u5F0F\u9519\u8BEF");
    }
    request.signal.throwIfAborted();
    const send = () => window.webkit.messageHandlers.maguaLab.postMessage({ op: "post", body: request.body });
    let reply;
    try {
      reply = isLogin(request.body) ? await oneLogin(request.signal, send) : await send();
      if (window.maguaLoseChatAck === true && reply.status === 200 && window.webkit.messageHandlers.magua31) {
        const fields2 = JSON.parse(request.body);
        if (fields2.action === "syncRoleplay" && fields2.data) {
          window.maguaLoseChatAck = "withheld";
          throw Error("\u8054\u6D4B\u670D\u52A1\u4E0D\u53EF\u7528");
        }
      }
      if (window.maguaHoldOnePeerRead === true && reply.status === 200 && isShelfRead(request.body)) {
        window.maguaHoldOnePeerRead = "withheld";
        throw Error("\u8054\u6D4B\u670D\u52A1\u4E0D\u53EF\u7528");
      }
    } catch (error) {
      request.signal.throwIfAborted();
      if ((error?.message ?? error) === "MAGUA_LAB_LOGIN_TIMEOUT" && isLogin(request.body)) {
        throw new DOMException("\u767B\u5F55\u8D85\u65F6", "TimeoutError");
      }
      if ((error?.message ?? error) !== "\u8054\u6D4B\u670D\u52A1\u4E0D\u53EF\u7528") throw error;
      if (window.webkit.messageHandlers.magua31) throw new TypeError("\u8054\u6D4B\u670D\u52A1\u4E0D\u53EF\u7528");
      if (!isShelfRead(request.body)) throw error;
      await new Promise((done) => setTimeout(done, 220));
      request.signal.throwIfAborted();
      reply = await send();
    }
    request.signal.throwIfAborted();
    return new Response(reply.body, { status: reply.status, headers: { "Content-Type": "application/json" } });
  }
  function isShelfRead(body) {
    if (typeof body !== "string" || body.length > 65536) return false;
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return false;
    }
    if (data?.mode !== "novel" || !Number.isSafeInteger(data.base) || data.base < 0 || !data.token) return false;
    const fields2 = ["action", "token", "mode", "base", "large", "pages", "delta"];
    switch (data.action) {
      // Older, whole-shelf peers probe the current revision without data.
      // Allow only that exact read envelope, never a write or a chat request.
      case "sync":
        return typeof data.token === "string" && Object.keys(data).length === 4 && Object.keys(data).every((k) => ["action", "token", "mode", "base"].includes(k));
      case "syncNovel":
        fields2.push("inspect");
        break;
      case "novelHave":
        break;
      case "novelRead":
        fields2.push("keys", "offset");
        break;
      case "novelParts":
        fields2.push("keys");
        break;
      default:
        return false;
    }
    return Object.keys(data).every((key2) => fields2.includes(key2));
  }
  var init_transport = __esm({
    "../transport.mjs"() {
      "use strict";
      init_home39();
    }
  });

  // home39.mjs
  async function fetch2(url, request) {
    if (probe?.wakes && !probe.ok && request.body.length < 65536) {
      const fields2 = JSON.parse(request.body);
      if (fields2.action === "syncRoleplay") {
        if ("data" in fields2) throw Error("unexpected foreground chat write");
        probe.reads++;
        if (probe.wakes === 1) throw new TypeError("\u8054\u6D4B\u670D\u52A1\u4E0D\u53EF\u7528");
      }
    }
    if (probe?.blocked) {
      probe.drops++;
      throw new TypeError("\u8054\u6D4B\u670D\u52A1\u4E0D\u53EF\u7528");
    }
    if (slow && request.body.length <= 2048 && JSON.parse(request.body).action === "login") {
      if (++slow.attempts === 1) {
        const signal = request.signal;
        try {
          return await oneLogin(signal, async () => {
            const result = await fetch(url, request);
            if (!result.ok || signal.aborted) throw Error("expected a successful response");
            slow.arrived = true;
            await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
            slow.late = true;
            return result;
          });
        } catch (error) {
          slow.expired = signal.aborted && error?.name === "TimeoutError";
          throw error;
        }
      }
      if (!slow.expired || !slow.late || slow.attempts !== 2) throw Error("unexpected login");
    }
    return fetch(url, request);
  }
  var slow, probe;
  var init_home39 = __esm({
    "home39.mjs"() {
      "use strict";
      init_transport();
      window.startLoginCheck = () => {
        if (slow) throw Error("already active");
        slow = { attempts: 0, expired: false, arrived: false, late: false };
        return "armed";
      };
      window.finishLoginCheck = () => slow?.attempts === 2 && slow.expired && slow.arrived && slow.late ? "recovered" : "missing";
      window.startHomeCheck = () => {
        if (probe) throw Error("already active");
        const dispatch = window.writing36;
        probe = { blocked: false, closed: false, drops: 0, resumes: 0, wakes: 0, reads: 0, ok: false };
        window.writing36 = async (message) => {
          const [op, arg] = message;
          if (op === "resumePending" && arg === null && probe.closed) {
            probe.blocked = false;
            probe.resumes++;
          }
          if (op === "lifecycle" && arg && probe.sleep) {
            probe.sleep = false;
            probe.wakes++;
          }
          const result = await dispatch(message);
          if (result.ok && op === "refresh" && arg === "manual" && ["current", "updated"].includes(result.status.results.roleplay)) probe.reviewed = true;
          if (result.ok && probe.reviewed && op === "lifecycle" && !arg) probe.sleep = true;
          if (result.ok && op === "lifecycle" && arg && probe.wakes === 2 && probe.reads === 3 && ["updated", "current"].includes(result.status.results.roleplay)) probe.ok = true;
          if (result.ok && !probe.resumes) {
            if (op === "save") probe.blocked = true;
            if (op === "close" && probe.blocked) probe.closed = true;
          }
          return result;
        };
        return "armed";
      };
      window.finishHomeCheck = () => probe?.drops >= 2 && probe.closed && probe.resumes === 1 ? "recovered" : "missing";
      window.finishWakeCheck = () => probe?.ok ? "recovered" : "missing";
    }
  });

  // ../../../web/book.js
  var require_book = __commonJS({
    "../../../web/book.js"(exports, module) {
      "use strict";
      init_home39();
      var Book2 = (() => {
        const modes7 = ["novel", "fanfic", "roleplay", "creative"];
        const id = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) => x.toString(16).padStart(8, "0")).join("");
        const unit = (name, text = "") => ({ id: id(), name, text, revision: 1, history: [], proposal: null, messages: [], input: "", notes: "" });
        const record = (mode, title, source = "") => {
          const first = unit(
            { novel: "\u7B2C\u4E00\u7AE0", fanfic: "\u5206\u652F 1", roleplay: "\u521D\u9047", creative: "SKILL.md" }[mode],
            mode === "creative" ? "# " + title + "\n\n## \u4F7F\u7528\u573A\u666F\n\n## \u6B65\u9AA4\n\n## \u8F93\u51FA\u683C\u5F0F\n" : ""
          );
          return { id: id(), title, source, units: [first], current: first.id };
        };
        function open(mode, raw) {
          if (!modes7.includes(mode)) throw Error("\u65E0\u6CD5\u8BC6\u522B\u5DE5\u4F5C\u533A");
          if (raw === null) return { format: 1, mode, generation: 0, records: [] };
          const data = JSON.parse(raw);
          if (data.format !== 1 || data.mode !== mode || !Number.isSafeInteger(data.generation) || data.generation < 1 || !Array.isArray(data.records)) throw Error("\u8D44\u6599\u7248\u672C\u6216\u5DE5\u4F5C\u533A\u4E0D\u7B26\uFF0C\u539F\u6587\u4EF6\u5DF2\u4FDD\u7559");
          const ids = /* @__PURE__ */ new Set();
          for (const project2 of data.records) {
            if (!Array.isArray(project2.units) || !project2.units.some((u) => u.id === project2.current) || typeof project2.title !== "string" || typeof project2.source !== "string") throw Error("\u8D44\u6599\u4E0D\u5B8C\u6574");
            for (const item of [project2, ...project2.units]) {
              if (ids.has(item.id) || !/^[a-f0-9]{32}$/.test(item.id)) throw Error("\u8D44\u6599\u6807\u8BC6\u51B2\u7A81");
              ids.add(item.id);
            }
            for (const u of project2.units) {
              if (typeof u.text !== "string" || typeof u.name !== "string" || typeof u.input !== "string" || typeof u.notes !== "string" || !Number.isSafeInteger(u.revision) || u.revision < 1 || !Array.isArray(u.history) || !Array.isArray(u.messages)) throw Error("\u5185\u5BB9\u4E0D\u5B8C\u6574");
            }
          }
          return data;
        }
        const baseline = (mode, project2, u) => ({ mode, project: project2.id, unit: u.id, revision: u.revision, before: u.text });
        function eligible(mode, project2, u) {
          const p = u.proposal;
          return !!p && typeof p.text === "string" && !!p.text.trim() && Object.entries(baseline(mode, project2, u)).every(([key2, value]) => p[key2] === value);
        }
        function change(u, text, checkpoint = false) {
          if (u.text === text) return;
          if (checkpoint && revisionText(u.history[0]) !== u.text) u.history = [u.text, ...u.history].slice(0, 10);
          u.text = text;
          u.revision++;
        }
        function accept(mode, project2, u, append) {
          if (!eligible(mode, project2, u)) throw Error("\u539F\u7A3F\u5DF2\u7ECF\u6539\u53D8\uFF0C\u5019\u9009\u53EA\u4F9B\u5BF9\u7167");
          change(u, append && u.text ? u.text + "\n" + u.proposal.text : u.proposal.text, true);
          u.proposal = null;
        }
        const MiB2 = 1048576;
        const encoded = (value) => new TextEncoder().encode(value);
        const sha256 = async (bytes3) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes3));
        const hex = (bytes3) => Array.from(bytes3, (n) => n.toString(16).padStart(2, "0")).join("");
        const failPage = () => {
          throw Object.assign(Error("\u7AE0\u8282\u6821\u9A8C\u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u8986\u76D6\u3002\u8BF7\u4FDD\u7559\u672C\u673A\u8D44\u6599"), { code: "PAGE_INVALID" });
        };
        function expandAndroidHistory(u) {
          if (u?.history?.format !== "android-undo-1") return;
          const edits = u.history.edits;
          if (!Array.isArray(edits) || edits.length > 10 || typeof u.text !== "string") failPage();
          let base = u.text, bytes3 = encoded(JSON.stringify(base)).length;
          u.history = edits.map((step) => {
            base = applyEdit(base, step);
            bytes3 += encoded(JSON.stringify(base)).length;
            if (bytes3 > 160 * MiB2) tooBig();
            return base;
          });
        }
        function editSlice(old, next) {
          let start = 0, tail = 0;
          const n = Math.min(old.length, next.length);
          if (n >= 8192) {
            if (next.startsWith(old)) return [old.length, 0, next.slice(old.length)];
            if (old.startsWith(next)) return [next.length, 0, ""];
            while (start + 8192 <= n && next.startsWith(old.slice(start, start + 8192), start)) start += 8192;
          }
          while (start < n && old.charCodeAt(start) === next.charCodeAt(start)) start++;
          while (tail + 8192 <= n - start && next.endsWith(old.slice(old.length - tail - 8192, old.length - tail), next.length - tail)) tail += 8192;
          while (tail < n - start && old.charCodeAt(old.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)) tail++;
          const inserted = next.slice(start, next.length - tail);
          return [start, tail, inserted];
        }
        function compactPage(u) {
          if (!u.history.length || u.history.length > 10 || !u.history.every((h) => typeof h === "string") || u.history.reduce((n, h) => n + h.length, 0) < 262144) return u;
          let base = u.text, shared = 0;
          const edits = u.history.map((h) => {
            const step = editSlice(base, h);
            shared += step[0] + step[1];
            base = h;
            return step;
          });
          return shared < 4096 ? u : { ...u, history: { format: "android-undo-1", edits } };
        }
        function applyEdit(text, step, limit2 = 40 * MiB2) {
          if (!Array.isArray(step) || step.length !== 3) failPage();
          const [start, tail, value] = step;
          if (!Number.isSafeInteger(start) || !Number.isSafeInteger(tail) || start < 0 || tail < 0 || start + tail > text.length || typeof value !== "string" || start + tail + value.length > limit2) failPage();
          return text.slice(0, start) + value + text.slice(text.length - tail);
        }
        function sparseEdits(old, start, tail, value) {
          const edits = [];
          function split(at, source, add, depth) {
            const [left, right, insert] = editSlice(source, add);
            const remove = source.length - left - right;
            if (!remove && !insert.length) return;
            at += left;
            if (depth < 6 && Math.min(remove, insert.length) > 512) {
              for (const fraction of [0.5, 0.25, 0.75]) {
                const mid = Math.floor(insert.length * fraction);
                const anchor = insert.slice(mid, mid + 64);
                const center = Math.min(mid, remove - 64);
                const low = Math.max(0, center - 32768);
                const high = Math.min(remove, center + 32768 + 64);
                let match = center;
                if (!old.startsWith(anchor, at + center)) {
                  const window2 = old.slice(at + low, at + high);
                  const l = window2.lastIndexOf(anchor, center - low);
                  const r = window2.indexOf(anchor, center - low);
                  if (l < 0 && r < 0) continue;
                  match = low + (l < 0 || r >= 0 && r - (center - low) < center - low - l ? r : l);
                }
                split(at, old.slice(at, at + match), insert.slice(0, mid), depth + 1);
                split(at + match + 64, old.slice(at + match + 64, at + remove), insert.slice(mid + 64), depth + 1);
                return;
              }
            }
            edits.push([at, remove, insert]);
          }
          split(start, old.slice(start, old.length - tail), value, 0);
          return edits;
        }
        function applySparse(text, edits) {
          if (!Array.isArray(edits) || !edits.length || edits.length > 64) failPage();
          let at = 0, next = "";
          for (const edit of edits) {
            if (!Array.isArray(edit) || edit.length !== 3) failPage();
            const [start, remove, add] = edit;
            if (!Number.isSafeInteger(start) || start < at || !Number.isSafeInteger(remove) || remove < 0 || start + remove > text.length || typeof add !== "string") failPage();
            next += text.slice(at, start) + add;
            at = start + remove;
          }
          if (next.length + text.length - at > 41 * MiB2) failPage();
          return next + text.slice(at);
        }
        const supportsPieces = () => typeof window !== "undefined" && (window.maguaLocalPieces === 1 || window.MaguaNative?.localPieces?.() === 1);
        const tooBig = () => {
          throw Object.assign(Error("\u7AE0\u8282\u6216\u5386\u53F2\u8D85\u51FA\u672C\u673A\u9650\u5236"), { code: "TOO_LARGE" });
        };
        function checkPieces(p) {
          if (!Array.isArray(p.parts) || p.parts.length > 4096 || !Array.isArray(p.layout) || !p.layout.length || !Number.isSafeInteger(p.stored) || p.stored < 1 || !Number.isSafeInteger(p.expanded) || p.expanded > 160 * MiB2) failPage();
          let physical = p.stored, total = 0;
          const keys2 = /* @__PURE__ */ new Set(), used = /* @__PURE__ */ new Set();
          for (const part2 of p.parts) {
            if (!Array.isArray(part2) || part2.length !== 3) failPage();
            const [key2, size, length] = part2;
            if (!/^[a-f0-9]{64}$/.test(key2) || keys2.has(key2) || !Number.isSafeInteger(size) || size < 3 || !Number.isSafeInteger(length) || length < 1 || length > 131073 || size < length + 2) failPage();
            keys2.add(key2);
            physical += size;
          }
          for (const [index, list] of p.layout.entries()) {
            if (!Array.isArray(list)) failPage();
            let length = 0;
            for (const i of list) {
              if (!Number.isSafeInteger(i) || !p.parts[i]) failPage();
              used.add(i);
              length += p.parts[i][2];
              total += p.parts[i][1] - 2;
            }
            if (index === 0 && length !== p.length) failPage();
          }
          if (total > p.expanded || physical !== p.size || keys2.size !== used.size) failPage();
        }
        function checkRow(u) {
          const p = u.page;
          if (p?.parts !== void 0) checkPieces(p);
          const limit2 = p?.parts ? p.expanded : p?.size;
          if (u.text !== null || !p || !/^[a-f0-9]{64}$/.test(p.key) || !/^[A-Za-z0-9+/]{43}=$/.test(p.hash) || !Number.isSafeInteger(p.length) || p.length < 0 || p.length > limit2 || !Number.isSafeInteger(p.bytes) || p.bytes < 1 || p.bytes > limit2 || !Number.isSafeInteger(p.size) || p.size > 40 * MiB2 || typeof u.name !== "string" || typeof u.notes !== "string" || !Number.isSafeInteger(u.revision) || u.revision < 1) failPage();
          return u;
        }
        function quotedBytes(text) {
          let bytes3 = 2;
          for (let i = 0; i < text.length; ) {
            let end = Math.min(i + 65536, text.length);
            if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1]) && /[\udc00-\udfff]/.test(text[end])) end++;
            bytes3 += encoded(JSON.stringify(text.slice(i, end))).length - 2;
            i = end;
          }
          return bytes3;
        }
        function unitBytes(u) {
          if (typeof u.text !== "string" || !Array.isArray(u.history) || !u.history.every((h) => revisionText(h) !== void 0))
            return encoded(JSON.stringify(u)).length;
          let size = encoded(JSON.stringify({ ...u, text: "", history: [] })).length + quotedBytes(u.text) - 2;
          for (const h of u.history) {
            size += quotedBytes(revisionText(h));
            if (typeof h !== "string") size += encoded(JSON.stringify({ text: "", revision: h.revision })).length - 2;
          }
          return size + Math.max(0, u.history.length - 1);
        }
        function fitsPages(db) {
          let size = 0;
          const compact = !supportsPieces() && typeof window !== "undefined" && window.MaguaNative?.chapterStorage?.() === 1;
          const records = db.records.map((b) => ({ ...b, units: b.units.map((u) => {
            if (u.text === null) {
              size += checkRow(u).page.expanded ?? u.page.size;
              return u;
            }
            const raw = unitBytes(compact ? compactPage(u) : u);
            size += raw;
            if (raw > 40 * MiB2 && !supportsPieces()) size = Infinity;
            const { id: id2, name, notes, revision, sync } = u;
            return { id: id2, name, text: null, notes, revision, sync, page: { key: "0".repeat(64), size: raw, length: u.text.length, bytes: raw, hash: "0".repeat(44) } };
          }) }));
          const header = encoded(JSON.stringify({ ...db, format: 2, records, reuse: void 0 })).length;
          return header <= 40 * MiB2 && header + size <= 160 * MiB2;
        }
        const unmigrated = /* @__PURE__ */ new WeakMap();
        function pageIndex(raw) {
          if (!raw) return open("novel", raw);
          const db = JSON.parse(raw);
          if (db.format !== 2 && db.format !== 3) {
            const original = open("novel", raw);
            for (const b of original.records) for (const u of b.units) {
              unmigrated.set(u, { text: u.text, revision: u.revision, book: b.id, base: original.generation });
            }
            return original;
          }
          if (db.mode !== "novel" || !Number.isSafeInteger(db.generation) || db.generation < 1 || !Array.isArray(db.records)) failPage();
          const ids = /* @__PURE__ */ new Set();
          for (const b of db.records) {
            if (!Array.isArray(b.units) || !b.units.some((u) => u.id === b.current) || typeof b.title !== "string" || typeof b.source !== "string") failPage();
            for (const item of [b, ...b.units]) {
              if (!/^[a-f0-9]{32}$/.test(item.id) || ids.has(item.id)) failPage();
              ids.add(item.id);
            }
            b.units.forEach(checkRow);
            if (db.format === 2 && b.units.some((u) => u.page.parts)) failPage();
          }
          db.format = 1;
          return db;
        }
        async function preparePage(unit2, raw = JSON.stringify(unit2)) {
          const bytes3 = encoded(raw);
          if (bytes3.length > 40 * MiB2) throw Object.assign(Error("\u7AE0\u8282\u53CA\u5386\u53F2\u8D85\u51FA\u672C\u673A\u9650\u5236"), { code: "TOO_LARGE" });
          const key2 = hex(await sha256(bytes3));
          const { id: id2, name, text, notes, revision, sync } = unit2;
          if (typeof text !== "string") failPage();
          const body = encoded(JSON.stringify({ id: id2, name, text, notes, revision }));
          const hash = btoa(String.fromCharCode(...await sha256(body)));
          return { raw, row: { id: id2, name, text: null, notes, revision, sync, page: { key: key2, size: bytes3.length, length: text.length, bytes: body.length, hash } } };
        }
        async function splitText2(text, prior, hashOf, stable) {
          const width = 131072;
          const left = [], right = [];
          let start = 0, end = text.length;
          const match = async (ref, at) => {
            const value = text.slice(at, at + ref.length);
            const unchanged = stable && (at === ref.offset && at + ref.length <= stable.start || at === ref.offset + stable.delta && at >= text.length - stable.tail);
            if (!unchanged && await hashOf(value) !== ref.hash) return;
            return { hash: ref.hash, length: ref.length, value };
          };
          if (prior && prior.length < 1024) {
            let i = 0, j = prior.length;
            while (i < j && prior[i].length <= end - start) {
              const item = await match(prior[i], start);
              if (!item) break;
              left.push(item);
              start += item.length;
              i++;
            }
            while (j > i && prior[j - 1].length <= end - start) {
              const item = await match(prior[j - 1], end - prior[j - 1].length);
              if (!item) break;
              right.push(item);
              end -= item.length;
              j--;
            }
          }
          if (start < end && left.length && left.at(-1).length < width / 2) start -= left.pop().length;
          if (start < end && right.length && right.at(-1).length < width / 2) end += right.pop().length;
          while (start < end) {
            let next = Math.min(start + width, end);
            if (next < end && /[\ud800-\udbff]/.test(text[next - 1])) next++;
            const value = text.slice(start, next);
            left.push({ value, length: value.length, hash: await hashOf(value) });
            start = next;
          }
          return left.concat(right.reverse());
        }
        const pieceHash = async (value) => hex(await sha256(encoded(JSON.stringify(value))));
        function revisionText(item) {
          if (typeof item === "string") return item;
          if (item && !Array.isArray(item) && typeof item.text === "string" && Number.isSafeInteger(item.revision) && item.revision > 0 && Object.keys(item).length === 2 && Object.hasOwn(item, "text") && Object.hasOwn(item, "revision")) return item.text;
          return void 0;
        }
        function copyRevision(item) {
          return typeof item === "string" || revisionText(item) === void 0 ? item : { ...item };
        }
        function sameRevision(a, b) {
          return typeof a === "string" ? a === b : revisionText(a) !== void 0 && revisionText(a) === revisionText(b) && a.revision === b.revision;
        }
        function historyVersions(tuple) {
          const old = tuple[0]?.history;
          if (!Array.isArray(old)) failPage();
          if (tuple.length === 3 && !old.length) return;
          const extra = tuple[3];
          if (tuple.length === 4 && (old.length || extra?.format !== "mixed-1" || Object.keys(extra).length !== 2)) failPage();
          const versions = tuple.length === 3 ? old : extra.revisions;
          if (!Array.isArray(versions) || versions.length !== tuple[2].length - 1 || !versions.some((x) => x !== null) || versions.some((x) => x !== null && (!Number.isSafeInteger(x) || x < 1))) failPage();
          return versions;
        }
        async function preparePieces(unit2, prior, reuse, stable) {
          const { id: id2, name, text, notes, revision, sync } = unit2;
          const history = unit2.history.map(revisionText);
          const revisions = unit2.history.some((item) => typeof item !== "string") ? unit2.history.map((item) => typeof item === "string" ? null : item.revision) : [];
          const known = new Set((prior?.parts || []).map((p) => p[0]));
          const pieces = [], layout = [], writes = [], used = /* @__PURE__ */ new Map();
          let expanded = encoded(JSON.stringify({ ...unit2, text: "", history: [] })).length;
          let offset = 0;
          let reference = prior?.layout?.[0].map((i) => {
            const [hash2, , length] = prior.parts[i], part2 = { hash: hash2, length, offset };
            offset += length;
            return part2;
          });
          for (const [i, value] of [text, ...history].entries()) {
            if (typeof value !== "string") failPage();
            const spans = i && reuse[i - 1] >= 0 ? prior.layout[reuse[i - 1]].map((j) => ({
              hash: prior.parts[j][0],
              length: prior.parts[j][2],
              size: prior.parts[j][1]
            })) : await splitText2(value, reference, pieceHash, i === 0 ? stable : void 0);
            const list = [];
            if (i) {
              expanded += i === 1 ? 2 : 3;
              const rev = revisions[i - 1];
              if (rev != null) expanded += encoded(JSON.stringify({ text: "", revision: rev })).length - 2;
            }
            for (const span of spans) {
              let n = used.get(span.hash);
              if (n === void 0) {
                const raw2 = JSON.stringify(span.value);
                n = pieces.length;
                used.set(span.hash, n);
                pieces.push([span.hash, span.size ?? encoded(raw2).length, span.length]);
                if (!known.has(span.hash)) writes.push([span.hash, raw2]);
              }
              expanded += pieces[n][1] - 2;
              list.push(n);
            }
            layout.push(list);
            if (expanded > 160 * MiB2) tooBig();
            reference = spans;
          }
          const tuple = [{ ...unit2, text: null, history: [] }, pieces, layout];
          if (revisions.length) tuple.push({ format: "mixed-1", revisions });
          const raw = JSON.stringify(tuple);
          const bytes3 = encoded(raw);
          const size = pieces.reduce((sum, p) => sum + p[1], bytes3.length);
          if (size > 40 * MiB2) tooBig();
          const body = encoded(JSON.stringify({ id: id2, name, text, notes, revision }));
          const hash = btoa(String.fromCharCode(...await sha256(body)));
          const page = {
            key: hex(await sha256(bytes3)),
            size,
            length: text.length,
            bytes: body.length,
            hash,
            stored: bytes3.length,
            expanded,
            parts: pieces,
            layout
          };
          return { raw, row: { id: id2, name, text: null, notes, revision, sync, page }, writes };
        }
        const prepare = (job) => job.pieces ? preparePieces(job.unit, job.prior, job.reuse, job.stable) : preparePage(job.compact ? compactPage(job.unit) : job.unit);
        if (typeof DedicatedWorkerGlobalScope !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
          self.onmessage = async (e) => {
            try {
              self.postMessage(await prepare(e.data));
            } catch (err) {
              self.postMessage({ error: err.code || "PAGE_INVALID" });
            }
          };
        }
        function backgroundPage(job) {
          return new Promise((resolve, reject) => {
            setTimeout(() => {
              let worker, timer, finished = false;
              function finish(result) {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                worker?.terminate();
                if (!result) resolve(prepare(job));
                else if (result.error) reject(Object.assign(Error("\u7AE0\u8282\u4FDD\u5B58\u5931\u8D25"), { code: result.error }));
                else resolve(result);
              }
              try {
                worker = new Worker("book.js");
                worker.onmessage = (e) => finish(e.data);
                worker.onerror = (e) => {
                  e.preventDefault();
                  finish();
                };
                worker.onmessageerror = () => finish();
                timer = setTimeout(() => finish(), 15e3);
                worker.postMessage(job);
              } catch {
                finish();
              }
            }, 0);
          });
        }
        function pageStorage(send, vault, pieces = supportsPieces()) {
          const io = (op, text, base) => send(op, { mode: "novel", vault, text, base });
          const saved = /* @__PURE__ */ new WeakMap();
          const samples = /* @__PURE__ */ new WeakMap(), legacy = /* @__PURE__ */ new WeakMap();
          const android = typeof window !== "undefined" && window.MaguaNative?.chapterStorage?.() === 1;
          function legacyDraft(u) {
            const value = legacy.get(u);
            if (value?.damaged) return value;
            return value && value.revision === u.revision && value.original === u.text ? { text: value.text, cursor: value.cursor, revision: u.revision } : null;
          }
          function sample(u) {
            const { text, history, ...rest } = u;
            return { text, history: history.map(copyRevision), rest: JSON.stringify(rest) };
          }
          function same2(a, b) {
            return a && a.text === b.text && a.rest === b.rest && a.history.length === b.history.length && a.history.every((value, i) => sameRevision(value, b.history[i]));
          }
          const historyBlocks = /* @__PURE__ */ new WeakMap();
          function shareHistory(u, snap, page) {
            if (!page.parts || !snap.history.length || Object.isFrozen(u.history) || snap.history.length !== u.history.length || !snap.history.every((h, i) => sameRevision(h, u.history[i]))) return;
            const previous = historyBlocks.get(u);
            const leaves = /* @__PURE__ */ new Map();
            for (const [i, item] of snap.history.entries()) {
              const h = revisionText(item);
              let text = "", offset = 0;
              for (const j of page.layout[i + 1]) {
                const [key2, , length] = page.parts[j];
                let part2 = leaves.get(key2) ?? previous?.get(key2);
                if (part2 === void 0) part2 = JSON.parse(JSON.stringify(h.slice(offset, offset + length)));
                leaves.set(key2, part2);
                text += part2;
                offset += length;
              }
              if (typeof item === "string") u.history[i] = snap.history[i] = text;
              else {
                snap.history[i] = { ...item, text };
                u.history[i] = { ...item, text };
              }
            }
            historyBlocks.set(u, leaves);
          }
          function projectionBuffer(page, { id: id2, name, notes, revision }) {
            if (page.length < 262144 || page.bytes > 40 * MiB2) return;
            const head2 = encoded(JSON.stringify({ id: id2, name, text: "" }).slice(0, -2));
            const tail = encoded('",' + JSON.stringify({ notes, revision }).slice(1));
            let offset = head2.length;
            const positions = /* @__PURE__ */ new Map();
            for (const i of page.layout[0]) {
              if (!positions.has(i)) positions.set(i, []);
              positions.get(i).push(offset);
              offset += page.parts[i][1] - 2;
            }
            if (offset + tail.length !== page.bytes) return;
            const bytes3 = new Uint8Array(page.bytes);
            bytes3.set(head2);
            bytes3.set(tail, offset);
            return { bytes: bytes3, positions };
          }
          async function read(row) {
            if (row.text !== null) return row;
            const { page } = checkRow(row);
            const raw = await io("pageRead", page.key);
            if (typeof raw !== "string") failPage();
            const bytes3 = encoded(raw);
            if (bytes3.length !== (page.parts ? page.stored : page.size) || hex(await sha256(bytes3)) !== page.key) failPage();
            let u = JSON.parse(raw);
            if (page.parts) {
              if (!Array.isArray(u) || ![3, 4].includes(u.length) || JSON.stringify(u[1]) !== JSON.stringify(page.parts) || JSON.stringify(u[2]) !== JSON.stringify(page.layout)) failPage();
              const revisions = historyVersions(u);
              let projectionParts = projectionBuffer(page, u[0]);
              const values = [];
              const readPiece = async (index) => {
                const [key2, size, length] = page.parts[index];
                const data = await io("pageRead", key2);
                if (typeof data !== "string") failPage();
                const body = encoded(data);
                if (body.length !== size || hex(await sha256(body)) !== key2) failPage();
                const value = JSON.parse(data);
                if (typeof value !== "string" || value.length !== length) failPage();
                const targets = projectionParts?.positions.get(index);
                if (targets) {
                  if (/^[\udc00-\udfff]|[\ud800-\udbff]$/.test(value) || JSON.stringify(value) !== data) projectionParts = void 0;
                  else for (const offset of targets) projectionParts.bytes.set(body.subarray(1, -1), offset);
                }
                return value;
              };
              const modern = pieces && typeof window !== "undefined" && window.maguaLocalPieces === 1;
              const width = android || modern ? 3 : 1;
              for (let i = 0; i < page.parts.length; i += width) {
                if (width === 1) values.push(await readPiece(i));
                else {
                  const group = await Promise.allSettled(page.parts.slice(i, i + width).map((_, j) => readPiece(i + j)));
                  for (const part2 of group) {
                    if (part2.status === "rejected") throw part2.reason;
                    values.push(part2.value);
                  }
                }
              }
              const [text, ...history] = page.layout.map((list) => {
                let value = "";
                for (const i of list) value += values[i];
                return value;
              });
              if (revisions) for (const [i, revision] of revisions.entries()) {
                if (revision !== null) history[i] = { text: history[i], revision };
              }
              u = { ...u[0], text, history };
              if (history.length) historyBlocks.set(u, new Map(page.parts.map(([key2], i) => [key2, values[i]])));
              const projection = projectionParts?.bytes ?? encoded(JSON.stringify({ id: u.id, name: u.name, text, notes: u.notes, revision: u.revision }));
              if (projection.length !== page.bytes || btoa(String.fromCharCode(...await sha256(projection))) !== page.hash) failPage();
            }
            expandAndroidHistory(u);
            if (u.id !== row.id || u.revision !== row.revision || u.notes !== row.notes || u.name !== row.name || typeof u.text !== "string" || u.text.length !== page.length || typeof u.input !== "string" || !Array.isArray(u.history) || !Array.isArray(u.messages)) failPage();
            saved.set(u, row);
            samples.set(u, sample(u));
            return u;
          }
          const opening = /* @__PURE__ */ new WeakMap();
          async function load(book, row) {
            if (row.text !== null) return row;
            const i = book.units.indexOf(row);
            if (i < 0) failPage();
            const pending = opening.get(row);
            if (pending?.book === book) return pending.job;
            const job = loadRow(book, row, i);
            opening.set(row, { book, job });
            try {
              return await job;
            } finally {
              if (opening.get(row)?.job === job) opening.delete(row);
            }
          }
          async function loadRow(book, row, i) {
            const u = await read(row);
            if (android && !row.page.parts) {
              try {
                const payload = await io("pageRescueRead", row.page.key);
                if (payload) {
                  const item = JSON.parse(payload);
                  if (item.id !== row.id || item.key !== row.page.key || item.version !== 1) failPage();
                  const text = applyEdit(u.text, item.edit, 80 * MiB2);
                  if (!Number.isSafeInteger(item.cursor) || item.cursor < 0 || item.cursor > text.length) failPage();
                  if (text !== u.text) legacy.set(u, { text, cursor: item.cursor, revision: u.revision, original: u.text });
                }
              } catch {
                legacy.set(u, { damaged: true });
              }
            }
            if (i < 0 || book.units[i] !== row) failPage();
            book.units[i] = u;
            return u;
          }
          const ranges = /* @__PURE__ */ new WeakMap();
          function edited(u, old, parts) {
            if (!pieces || !parts) return;
            const before = samples.get(u) ?? unmigrated.get(u);
            if (!before) return;
            const prev = ranges.get(u), start = parts.start, tail = parts.remaining;
            if (before.text === old || prev && prev.base === before.text && prev.next === old && prev.start === start && prev.tail === tail) {
              const raw = parts.source;
              if (typeof raw === "string" && start + tail + raw.length === u.text.length) {
                ranges.set(u, { base: before.text, next: u.text, start, tail, raw });
                return;
              }
            }
            ranges.delete(u);
          }
          async function originalKey(before) {
            if (!before.key) before.key = pieceHash([before.book, before.revision, before.text]);
            return before.key;
          }
          let writingDraft = Promise.resolve(), recent, committing;
          async function journal(u, base, cursor) {
            const next = u.text, range = ranges.get(u);
            const before = samples.get(u) ?? unmigrated.get(u);
            const row = saved.get(u);
            if (!before || !row && before.base !== base) return false;
            const flight = committing;
            const task = async () => {
              async function put(old, key3, generation, original) {
                if (recent?.unit === u && recent.key === key3 && recent.base === generation && recent.text === next) return true;
                if (old === next) {
                  if (recent?.unit === u && recent.key === key3 && recent.base === generation) {
                    await io("pageDraftPut", "", generation);
                    recent = void 0;
                  }
                  return false;
                }
                let edit;
                if (range && range.base === old && range.next === next) {
                  const [left, right, add] = editSlice(old.slice(range.start, old.length - range.tail), range.raw);
                  edit = [range.start + left, range.tail + right, add];
                } else edit = editSlice(old, next);
                const [start, tail, inserted] = edit;
                const meta = { base: generation, unit: u.id, key: key3, cursor, ...original ? { original: true } : {} };
                const write = async (body) => {
                  const draft = JSON.stringify([hex(await sha256(encoded(body))), body]);
                  await io("pageDraftPut", draft, generation);
                };
                const legacy2 = inserted.length <= MiB2 ? JSON.stringify({ ...meta, start, tail, inserted }) : null;
                const size = legacy2 ? encoded(legacy2).length : Infinity;
                let failure3;
                if (size <= MiB2) {
                  try {
                    await write(legacy2);
                  } catch (error) {
                    if (error?.code !== "LOW_SPACE" || size < 1024) throw error;
                    failure3 = error;
                  }
                }
                if (size > MiB2 || failure3) {
                  if (inserted.length - (old.length - start - tail) > MiB2) return false;
                  const edits = sparseEdits(old, start, tail, inserted);
                  if (!edits.length || edits.reduce((n, e) => n + e[2].length, 0) > MiB2) return false;
                  const body = JSON.stringify({ ...meta, format: "ranges-1", edits });
                  const bytes3 = encoded(body).length;
                  if (bytes3 > MiB2 || bytes3 >= size) {
                    if (failure3) throw failure3;
                    return false;
                  }
                  await write(body);
                }
                recent = { unit: u, key: key3, base: generation, text: next };
                return true;
              }
              const key2 = row?.page.key ?? await originalKey(before);
              try {
                return await put(before.text, key2, base, !row);
              } catch (error) {
                if (!flight || flight.u !== u || flight.base !== base || await io("load") !== flight.header) throw error;
                return put(flight.text, flight.key, base + 1, false);
              }
            };
            const work = writingDraft.then(task);
            writingDraft = work.catch(() => false);
            return work;
          }
          function canProtect(u) {
            return pieces && !!u && (saved.has(u) || unmigrated.has(u));
          }
          async function backup2(u, base, cursor) {
            if (pieces) return journal(u, base, cursor);
            if (!android || legacy.get(u)?.damaged) return false;
            const before = samples.get(u), row = saved.get(u);
            if (!before || !row || before.text === u.text) return false;
            const key2 = row.page.key, edit = editSlice(before.text, u.text);
            const body = JSON.stringify({ version: 1, id: row.id, key: key2, edit, cursor });
            await io("pageRescuePut", key2 + "\n" + body, base);
            return true;
          }
          async function recovery(db, inspect = false) {
            if (!pieces) return null;
            const raw = await io("pageDraftGet", "");
            if (!raw) return null;
            const [key2, body] = JSON.parse(raw);
            if (typeof body !== "string" || key2 !== hex(await sha256(encoded(body)))) failPage();
            const info = JSON.parse(body);
            if (info.base < db.generation) return null;
            if (info.base !== db.generation) failPage();
            if (inspect) return true;
            const book = db.records.find((b) => b.units.some((u2) => u2.id === info.unit));
            const row = book?.units.find((u2) => u2.id === info.unit);
            if (!row) failPage();
            if (info.original) {
              const original = unmigrated.get(row);
              if (!original || original.base !== db.generation || await originalKey(original) !== info.key) failPage();
            } else if (row.page?.key !== info.key) failPage();
            const u = await read(row);
            const { start, tail, inserted, cursor } = info;
            const many = info.format === "ranges-1";
            if (info.format !== void 0 && !many) failPage();
            if (many && (start !== void 0 || tail !== void 0 || inserted !== void 0 || encoded(body).length > MiB2)) failPage();
            const text = many ? applySparse(u.text, info.edits) : applyEdit(u.text, [start, tail, inserted], 41 * MiB2);
            const at = many ? info.edits[0][0] : start;
            const fallback = many ? at + info.edits[0][2].length : at + inserted.length;
            return {
              book,
              row,
              u,
              text,
              at,
              cursor: Number.isSafeInteger(cursor) && cursor >= 0 && cursor <= text.length ? cursor : fallback,
              dismiss: () => io("pageDraftPut", "", info.base)
            };
          }
          async function review(db) {
            try {
              return await recovery(db);
            } catch {
              const raw = await io("pageDraftGet", "");
              if (!raw) failPage();
              return { damaged: true, raw, dismiss: async () => {
                if (await io("pageDraftGet", "") !== raw) failPage();
                return io("pageDraftPut", "", db.generation);
              } };
            }
          }
          function stableEnds(u, old, next) {
            const range = ranges.get(u);
            if (!range || range.base !== old || range.next !== next) return;
            const { start, tail } = range;
            if (!Number.isSafeInteger(start) || !Number.isSafeInteger(tail) || start < 0 || tail < 0 || start + tail > Math.min(old.length, next.length)) return;
            if (!next.startsWith(old.slice(0, start)) || !next.endsWith(old.slice(old.length - tail))) return;
            return { start, tail, delta: next.length - old.length };
          }
          async function save(db, base, editing, coalesce = false) {
            if (db.mode !== "novel" || db.format !== 1) failPage();
            const jobs = [];
            const index = { ...db, format: 2, generation: base + 1, records: db.records.map((b) => {
              const units = b.units.map((u, i) => {
                if (u.text === null) return checkRow(u);
                const snap = sample(u);
                if (same2(samples.get(u), snap)) return saved.get(u);
                const strings = snap.history.every((h) => typeof h === "string");
                const valid3 = strings || pieces && snap.history.every((h) => revisionText(h) !== void 0);
                const large = valid3 && snap.history.reduce((n, h) => n + revisionText(h).length, snap.text.length) >= 262144;
                const offload = typeof window !== "undefined" && typeof window.MaguaNative?.saveShelf === "function" && typeof Worker === "function" && large;
                const split = pieces && valid3 && (large || strings && saved.get(u)?.page.parts !== void 0);
                const copy = offload || split ? Object.assign(
                  JSON.parse(JSON.stringify({ ...u, text: null, history: null })),
                  { text: snap.text, history: snap.history }
                ) : null;
                const prior = saved.get(u)?.page;
                const sampleBefore = samples.get(u);
                const known = prior?.parts && sampleBefore ? [sampleBefore.text, ...sampleBefore.history.map(revisionText)] : [];
                const reuse = split ? snap.history.map((value) => known.indexOf(revisionText(value))) : [];
                if (split) copy.history = snap.history.map((h, n) => reuse[n] < 0 ? h : typeof h === "string" ? "" : { ...h, text: "" });
                const stable = split && prior?.parts && sampleBefore ? stableEnds(u, sampleBefore.text, snap.text) : void 0;
                jobs.push({
                  u,
                  units: () => units,
                  i,
                  snap,
                  offload,
                  job: copy ? { unit: copy, pieces: split, prior, reuse, stable, compact: android && !pieces } : null,
                  raw: copy ? null : JSON.stringify(android && !pieces ? compactPage(u) : u)
                });
                return null;
              });
              return { ...b, units };
            }) };
            delete index.reuse;
            const head2 = JSON.stringify({ ...index, records: void 0 });
            const active = pieces && editing && jobs.find((job) => job.u === editing && (job.job?.pieces || unmigrated.has(editing) || coalesce));
            const protectedDraft = active && await journal(editing, base, db.resume?.cursor).catch(() => false);
            const changed5 = () => coalesce && active && editing.text !== active.snap.text && canProtect(editing);
            try {
              if (changed5() && await backup2(editing, base, db.resume?.cursor).catch(() => false)) return false;
              for (const job of jobs) {
                const { u, i } = job;
                const { row, raw, writes } = job.job ? job.offload ? await backgroundPage(job.job) : await prepare(job.job) : await preparePage(JSON.parse(job.raw), job.raw);
                checkRow(row);
                if (changed5() && await backup2(editing, base, db.resume?.cursor).catch(() => false)) return false;
                for (const [key2, part2] of writes || []) await io("pagePut", key2 + "\n" + part2, base);
                if (saved.get(u)?.page.key !== row.page.key) await io("pagePut", row.page.key + "\n" + raw, base);
                job.units()[i] = row;
              }
              const header = JSON.parse(head2);
              if (index.records.some((b) => b.units.some((u) => u.page.parts))) {
                if (!pieces) failPage();
                header.format = 3;
              }
              const text = JSON.stringify({ ...header, records: index.records });
              pageIndex(text);
              const headerSize = encoded(text).length;
              let expanded = headerSize, size = headerSize;
              for (const b of index.records) for (const { page } of b.units) {
                expanded += page.expanded ?? page.size;
                size += page.size;
              }
              if (Math.max(size, expanded) > 160 * MiB2 || headerSize > 40 * MiB2) tooBig();
              if (changed5() && await backup2(editing, base, db.resume?.cursor).catch(() => false)) return false;
              if (active) committing = { u: editing, base, text: active.snap.text, key: active.units()[active.i].page.key, header: text };
              try {
                await io("pageCommit", text, base);
              } catch (error) {
                if (!pieces || await io("load").catch(() => null) !== text) throw error;
              }
              if (recent?.base === base) recent = void 0;
              for (const { u, units, i, snap } of jobs) {
                unmigrated.delete(u);
                ranges.delete(u);
                shareHistory(u, snap, units()[i].page);
                saved.set(u, units()[i]);
                samples.set(u, snap);
              }
            } catch (error) {
              if (protectedDraft) throw Object.assign(Error("\u6574\u7AE0\u4FDD\u5B58\u5931\u8D25\uFF0C\u5DF2\u4FDD\u7559\u672C\u6B21\u6B63\u6587\u6539\u52A8\u3002\u91CD\u5F00\u540E\u53EF\u67E5\u770B\u6062\u590D\u7A3F\u3002"), { code: "PAGE_DRAFT", cause: error });
              throw error;
            } finally {
              committing = void 0;
            }
          }
          function release(db, current) {
            for (const book of db.records) for (const [i, u] of book.units.entries()) {
              if (u !== current && saved.has(u)) book.units[i] = saved.get(u);
            }
          }
          function copyShelf(db) {
            const records = db.records.map((book) => ({ ...book, units: book.units.map((u) => u.text === null ? u : { ...u, text: null, history: void 0 }) }));
            const copy = JSON.parse(JSON.stringify({ ...db, records }));
            for (const [b, book] of db.records.entries()) for (const [i, u] of book.units.entries()) {
              if (u.text === null) continue;
              const unit2 = copy.records[b].units[i];
              unit2.text = u.text;
              unit2.history = u.history.map(copyRevision);
            }
            return copy;
          }
          async function snapshot2(db, sparse = false, required = /* @__PURE__ */ new Set()) {
            const copy = copyShelf(db), reuse = {};
            delete copy.reuse;
            for (const book of copy.records) for (const [i, row] of book.units.entries()) {
              if (row.text !== null) continue;
              const { id: id2, page } = checkRow(row), hashes = copy.online?.hashes;
              const text = hashes?.[id2 + ":text"];
              if (sparse && !required.has(id2) && hashes?.[id2] === page.hash && text) {
                reuse[id2] = { book: book.id, length: page.length, bytes: page.bytes, hash: page.hash, text };
              } else book.units[i] = await read(row);
            }
            if (Object.keys(reuse).length) copy.reuse = reuse;
            return copy;
          }
          return { read, load, save, release, copyShelf, snapshot: snapshot2, recovery, review, backup: backup2, legacyDraft, canProtect, edited };
        }
        function localPages() {
          return typeof window !== "undefined" && !!globalThis.crypto?.subtle && (window.maguaLocalPages === 1 || window.MaguaNative?.localPages?.() === 1);
        }
        function shelfLimit(mode) {
          if (mode === "novel" && localPages()) return 160 * MiB2;
          if (mode === "novel" && typeof window !== "undefined" && (window.maguaNovelStorage === 40 || window.MaguaNative?.novelStorage?.() === 40)) return 40 * 1024 * 1024;
          return 8 * 1024 * 1024;
        }
        function previewImport(mode, file, shelf) {
          if (!file || typeof file.text !== "string" || !file.text.trim()) throw Error("\u6587\u4EF6\u4E3A\u7A7A");
          let records;
          if (file.name.toLowerCase().endsWith(".json")) {
            let source;
            try {
              source = open(mode, file.text);
            } catch {
              throw Error("\u53EA\u63A5\u53D7\u672C\u533A\u5BFC\u51FA\u7684\u624B\u673A\u5FEB\u7167\uFF0C\u4E0D\u80FD\u8DE8\u533A\u6216\u8986\u76D6\u5BFC\u5165");
            }
            if (!source?.records.length) throw Error("\u5FEB\u7167\u91CC\u6CA1\u6709\u5185\u5BB9");
            records = source.records.map((r) => {
              const copy = record(mode, r.title + " \xB7 \u526F\u672C", r.source);
              copy.units = r.units.map((u) => {
                const next2 = unit(u.name, u.text);
                if (!u.history.every((x) => typeof x === "string" || mode === "novel" && revisionText(x) !== void 0) || !u.messages.every((x) => Array.isArray(x) && x.length === 2 && x.every((t) => typeof t === "string"))) throw Error("\u5FEB\u7167\u8BB0\u5F55\u4E0D\u5B8C\u6574");
                Object.assign(next2, { input: u.input, notes: u.notes, messages: u.messages, history: u.history.slice(0, 10).map(revisionText) });
                if (u.proposal !== null) {
                  if (typeof u.proposal?.text !== "string") throw Error("\u5019\u9009\u683C\u5F0F\u65E0\u6548");
                  next2.proposal = { text: u.proposal.text, external: true };
                }
                if (u.id === r.current) copy.current = next2.id;
                return next2;
              });
              return copy;
            });
          } else {
            if (!/\.(txt|md|markdown)$/i.test(file.name) || mode === "roleplay") throw Error("\u8BF7\u9009\u62E9\u672C\u533A\u624B\u673A\u5FEB\u7167\uFF0C\u6216\u5728\u5199\u4F5C\u533A\u5BFC\u5165 TXT\u3001Markdown");
            const name = file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "\u5BFC\u5165";
            const r = record(mode, name, mode === "fanfic" ? file.text : "");
            if (mode !== "fanfic") r.units[0].text = file.text;
            records = [r];
          }
          const next = { ...shelf, records: [...records, ...shelf.records], generation: shelf.generation + 1 };
          const fits = mode === "novel" && localPages() ? fitsPages(next) : encoded(JSON.stringify(next)).length <= shelfLimit(mode);
          if (!fits && mode === "novel" && localPages()) throw Error("\u5BFC\u5165\u540E\u5355\u7AE0\u548C\u5386\u53F2\u8D85\u8FC7 40 MiB\uFF0C\u6216\u4E66\u67B6\u8D85\u8FC7 160 MiB\uFF0C\u539F\u4EF6\u672A\u6539\u53D8");
          if (!fits) throw Error("\u5BFC\u5165\u540E\u5C06\u8D85\u51FA\u672C\u533A " + shelfLimit(mode) / 1048576 + " MiB \u7684\u6D4B\u8BD5\u4E0A\u9650\uFF0C\u539F\u4EF6\u672A\u6539\u53D8");
          return records;
        }
        function aliasReport(input, sample) {
          const aliases = [...new Set(input.split(/[、,，]/).map((s) => s.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
          if (aliases.length < 2 || aliases.length > 10 || aliases.some((a) => a.length > 30)) throw Error("\u8BF7\u7528\u9017\u53F7\u5206\u5F00 2 \u5230 10 \u4E2A\u4E0D\u540C\u7684\u79F0\u547C\uFF0C\u6BCF\u4E2A\u4E0D\u8D85\u8FC7 30 \u5B57");
          if (!sample.trim() || sample.length > 12e4) throw Error("\u8BF7\u7528 1 \u5230 120000 \u5B57\u7684\u6837\u672C");
          const counts = new Map(aliases.map((a) => [a, { n: 0, lines: /* @__PURE__ */ new Set() }]));
          sample.split(/\r?\n/).forEach((line, index) => {
            for (let pos = 0; pos < line.length; ) {
              const match = aliases.find((a) => line.startsWith(a, pos));
              if (!match) {
                pos++;
                continue;
              }
              const item = counts.get(match);
              item.n++;
              if (item.lines.size < 5) item.lines.add(index + 1);
              pos += match.length;
            }
          });
          const rows = [...counts].map(([a, v]) => a + " \xB7 " + v.n + " \u6B21" + (v.n ? "\uFF08\u7B2C " + [...v.lines].join("\u3001") + " \u884C\uFF09" : ""));
          const mixed = [...counts.values()].filter((v) => v.n).length > 1;
          return [mixed ? "\u51FA\u73B0\u591A\u79CD\u79F0\u547C\uFF0C\u8BF7\u6838\u5BF9\u662F\u5426\u7B26\u5408\u4EBA\u7269\u5173\u7CFB\u3002" : "\u672A\u53D1\u73B0\u591A\u79CD\u6307\u5B9A\u79F0\u547C\u5E76\u7528\u3002", ...rows].join("\n");
        }
        function androidShelf(db, previous, windowEdit) {
          return encodeShelf(db, previous, db.generation + 1, windowEdit);
        }
        function androidBase(db, raw) {
          const packed = encodeShelf(db, null, db.generation);
          if (packed.text === raw) return packed.literals;
        }
        function encodeShelf(db, previous, generation, windowEdit) {
          const literals = /* @__PURE__ */ new Map(), parts = [];
          let raw = "", offset = 0;
          const add = (s) => {
            raw += s;
            offset += s.length;
          };
          const object = (value, fields2) => {
            let comma = "";
            add("{");
            for (const key2 of Object.keys(value)) {
              const custom = Object.hasOwn(fields2, key2);
              const encoded2 = custom ? null : JSON.stringify(value[key2]);
              if (encoded2 === void 0) continue;
              add(comma + JSON.stringify(key2) + ":");
              comma = ",";
              if (custom) fields2[key2](value[key2]);
              else add(encoded2);
            }
            add("}");
          };
          const array = (items, item) => {
            add("[");
            for (let i = 0; i < items.length; i++) {
              if (i) add(",");
              item(items[i], i);
            }
            add("]");
          };
          const literal = (key2, text, priorKey) => {
            const start = offset;
            const reusable = typeof text === "string" && text.length >= 1024;
            const source = reusable && previous?.generation === db.generation && previous.literals;
            let old = source && source.get(key2);
            if (source && priorKey && old?.text !== text) old = source.get(priorKey);
            const edit = old && windowEdit?.key === key2 && windowEdit.parts;
            const left = edit?.start, right = edit?.remaining;
            const patch = edit && old.end - old.start === old.text.length + 2 && left + right >= 65536 && left + right <= old.text.length && left + right <= text.length && text.startsWith(old.text.slice(0, left)) && text.endsWith(old.text.slice(old.text.length - right)) && !/[\ud800-\udbff]/.test(text[left - 1] || "") && !/[\udc00-\udfff]/.test(text[text.length - right] || "");
            if (old && text === old.text) {
              parts.push(raw, [old.start, old.end]);
              raw = "";
              offset += old.end - old.start;
            } else if (patch) {
              const piece = JSON.stringify(text.slice(left, text.length - right));
              parts.push(raw, [old.start, old.end, left, right, piece]);
              raw = "";
              offset += left + right + piece.length;
            } else add(JSON.stringify(text) ?? "null");
            if (reusable) literals.set(key2, { text, start, end: offset });
          };
          const writeUnit = (u) => object(u, {
            history: (items) => array(items, (value, i) => literal(u.id + ":" + i, value, i ? u.id + ":" + (i - 1) : u.id)),
            text: (value) => literal(u.id, value)
          });
          const writeBook = (b) => object(b, { units: (items) => array(items, writeUnit) });
          object({ ...db, generation }, { records: (items) => array(items, writeBook) });
          return {
            text: parts.length ? JSON.stringify([...parts, raw]) : raw,
            from: parts.length ? previous.stamp : "",
            generation,
            literals
          };
        }
        function characterCounter() {
          let previous = "", count = 0;
          return (text) => {
            if (text === previous) return count;
            const append = previous.length > 0 && text.length > previous.length && text.startsWith(previous);
            const start = append ? previous.length : 0;
            count = (append ? count : 0) + text.length - start;
            const pair = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
            pair.lastIndex = Math.max(0, start - 1);
            while (pair.test(text)) count--;
            previous = text;
            return count;
          };
        }
        function findInChapter(text, needle, start, end, back = false) {
          if (!needle) return -1;
          if (back) {
            const at2 = start >= needle.length ? text.lastIndexOf(needle, start - needle.length) : -1;
            return at2 < 0 ? text.lastIndexOf(needle) : at2;
          }
          const at = text.indexOf(needle, end);
          return at < 0 ? text.indexOf(needle) : at;
        }
        function textPages(text, editor = false) {
          if (text.length <= 131072 && !(editor && text.includes("\r"))) {
            if (text.length <= 8192) return null;
            let at = -1;
            for (let n = 0; n < 4096; n++) if ((at = text.indexOf("\n", at + 1)) < 0) return null;
          }
          const cuts = [0];
          for (let from = 0; text.length - from > 9216; ) {
            const limit2 = from + 8192, tail = text.slice(limit2 - 1024, limit2);
            const stop = tail.lastIndexOf("\n");
            const end = stop >= 0 ? stop : Math.max(tail.lastIndexOf("\u3002"), tail.lastIndexOf("\uFF01"), tail.lastIndexOf("\uFF1F"), tail.lastIndexOf(" "));
            from = end < 0 ? limit2 : limit2 - 1024 + end + 1;
            if (/[\ud800-\udbff]/.test(text[from - 1]) || text[from - 1] === "\r" && text[from] === "\n") from++;
            cuts.push(from);
          }
          cuts.push(text.length);
          let part2 = 0, raw, shown, prefix, suffix2, points = characterCounter()(text);
          function select(index) {
            if (!Number.isInteger(index) || index < 0 || index >= cuts.length - 1) throw Error("\u8FD9\u6BB5\u5DF2\u53D8\u52A8\uFF0C\u8BF7\u91CD\u65B0\u5B9A\u4F4D");
            part2 = index;
            prefix = text.slice(0, cuts[part2]);
            suffix2 = text.slice(cuts[part2 + 1]);
            raw = text.slice(cuts[part2], cuts[part2 + 1]);
            shown = raw.replace(/\r\n?/g, "\n");
            return shown;
          }
          function offset(at) {
            if (shown.length === raw.length) return at;
            let j = 0;
            for (let i = 0; i < at; i++, j++) if (raw[j] === "\r" && raw[j + 1] === "\n") j++;
            return j;
          }
          select(0);
          return {
            get index() {
              return part2;
            },
            get size() {
              return cuts.length - 1;
            },
            get value() {
              return shown;
            },
            get source() {
              return raw;
            },
            get start() {
              return cuts[part2];
            },
            get remaining() {
              return text.length - cuts[part2 + 1];
            },
            get count() {
              return points;
            },
            select,
            locate(cursor, preferred, end = cursor) {
              if (!Number.isInteger(cursor) || cursor < 0 || end < cursor || end > text.length) throw Error("\u4F4D\u7F6E\u5DF2\u53D8\u52A8\uFF0C\u8BF7\u91CD\u65B0\u5B9A\u4F4D");
              const i = cuts.indexOf(preferred);
              const keep = i >= 0 && i < cuts.length - 1 && cursor >= preferred && (cursor <= cuts[i + 1] || cursor <= cuts[i + 2] && cursor - preferred <= 18432);
              const k = keep ? i : cursor === text.length ? cuts.length - 2 : cuts.findIndex((pos) => pos > cursor) - 1;
              while (cuts[k + 1] < end) cuts.splice(k + 1, 1);
              select(k);
              return this.local(cursor);
            },
            local(cursor) {
              return raw.slice(0, Math.max(0, cursor - cuts[part2])).replace(/\r\n/g, "\n").length;
            },
            absolute(cursor) {
              return cuts[part2] + offset(cursor);
            },
            edit(value) {
              if (value === shown) return text;
              let next = value;
              if (raw.includes("\r")) {
                let a = 0, b = 0, n = Math.min(shown.length, value.length);
                while (a < n && shown[a] === value[a]) a++;
                while (b < n - a && shown[shown.length - b - 1] === value[value.length - b - 1]) b++;
                next = raw.slice(0, offset(a)) + value.slice(a, value.length - b) + raw.slice(offset(shown.length - b));
              }
              const left = prefix[prefix.length - 1] || "", right = suffix2[0] || "";
              points += characterCounter()(left + next + right) - characterCounter()(left + raw + right);
              text = prefix + next + suffix2;
              for (let i = part2 + 1; i < cuts.length; i++) cuts[i] += next.length - raw.length;
              raw = next;
              shown = value;
              return text;
            }
          };
        }
        return { id, revisionText, findInChapter, textPages, shelfLimit, pageIndex, pageStorage, fitsPages, localPages, previewImport, modes: modes7, unit, record, open, baseline, eligible, change, accept, aliasReport, androidShelf, androidBase, characterCounter };
      })();
      if (typeof module !== "undefined") module.exports = Book2;
    }
  });

  // private36.mjs
  init_home39();
  var import_book = __toESM(require_book(), 1);

  // ../../../../companion/account/page-editor.mjs
  init_home39();

  // ../../../../companion/account/android-pages.mjs
  init_home39();

  // ../../../../companion/account/native-mobile.mjs
  init_home39();
  var modes = /* @__PURE__ */ new Set(["novel", "roleplay"]);
  var positive = (n) => Number.isSafeInteger(n) && n >= 0;
  var fault = (code) => Object.assign(Error("\u8BF7\u4FDD\u7559\u672C\u673A\u8D44\u6599\uFF0C\u91CD\u65B0\u6838\u5BF9\u8D26\u53F7\u4E0E\u5B58\u50A8\u72B6\u6001"), { code });
  var changed = () => fault("ACCOUNT_CHANGED");
  var storage = () => fault("DEVICE_STORE_UNAVAILABLE");
  var readJSON = (text) => {
    if (typeof text !== "string") throw storage();
    try {
      return JSON.parse(text);
    } catch {
      throw storage();
    }
  };
  var keys = (obj, names) => obj && Object.keys(obj).sort().join(",") === names;
  var validUID = (s) => typeof s === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(s);
  function checked(row) {
    if (!keys(row, "identity,revision,ticket") || !positive(row.revision)) throw storage();
    const { identity: who, ticket } = row;
    if (who !== null && (!keys(who, "id,origin,reauth,uid") || !validUID(who.uid) || typeof who.id !== "string" || !/^[a-z0-9_]{4,32}$/.test(who.id) || typeof who.origin !== "string" || !who.origin || typeof who.reauth !== "boolean")) throw storage();
    if (ticket !== null && (!who || who.reauth || !keys(ticket, "cipher,salt,uid") || ticket.uid !== who.uid || typeof ticket.salt !== "string" || ticket.salt.length !== 43 || typeof ticket.cipher !== "string" || ticket.cipher.length < 17 || ticket.cipher.length > 4096)) throw storage();
    return row;
  }
  function successor(prior, next) {
    checked(next);
    const a = prior.identity, b = next.identity;
    if (prior.revision + 1 !== next.revision || a && b && (a.uid !== b.uid || a.id !== b.id || a.origin !== b.origin)) throw changed();
  }
  function checkProof(text) {
    if (typeof text !== "string" || text.length < 17 || text.length > 2048 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text))
      throw storage();
    return text;
  }
  var validChange = (c, owner, mode, generation) => c?.owner === owner && c.mode === mode && c.generation === generation && c.next?.mode === mode && c.next.format === 1 && Array.isArray(c.next.records);
  function nativePageStore({ send, Book: Book2, enabled }) {
    if (typeof send !== "function" || typeof enabled !== "function" || ![Book2?.open, Book2?.pageIndex, Book2?.pageStorage].every((fn) => typeof fn === "function")) throw storage();
    let selected;
    const stamp = ({ revision, identity: i, ticket: t }) => JSON.stringify([
      revision,
      i?.uid,
      i?.id,
      i?.origin,
      i?.reauth,
      t?.uid,
      t?.salt,
      t?.cipher
    ]);
    async function read() {
      const row = checked(readJSON(await send("session", {})));
      if (!selected) selected = row;
      if (stamp(selected) !== stamp(row)) throw changed();
      return structuredClone(row);
    }
    async function replace(revision, next) {
      if (!selected || selected.revision !== revision) return false;
      const previous = selected, copy = structuredClone(next);
      successor(previous, copy);
      const ack = await send("replace", { prior: JSON.stringify(previous), text: JSON.stringify(copy) });
      if (ack === "stale" || selected !== previous) return false;
      if (ack !== "ok") throw storage();
      selected = copy;
      await read();
      return selected === copy;
    }
    const active = (owner, mode, revision) => {
      if (!modes.has(mode) || !owner || selected?.identity?.uid !== owner || selected.identity.reauth || selected.revision !== revision) throw changed();
    };
    async function select(mode) {
      const { identity, revision } = await read();
      const owner = identity?.uid;
      active(owner, mode, revision);
      if (await send("select", { owner, mode, revision: String(revision), base: "-1", text: "" }) !== "ok") throw storage();
      active(owner, mode, revision);
      await read();
      return true;
    }
    async function capture(owner, mode, revision) {
      function guard() {
        active(owner, mode, revision);
        if (enabled(mode) !== true) throw changed();
      }
      guard();
      await read();
      guard();
      const novel = mode === "novel";
      const io = async (op, { text = "", base = -1 } = {}) => {
        guard();
        const value = await send(op, { owner, mode, revision: String(revision), base: String(base), text });
        guard();
        return value;
      };
      async function checkDraft() {
        if (!novel) return;
        const draft = await io("pageDraftGet");
        if (draft !== null && draft !== "") throw fault("RECOVERY_PENDING");
      }
      await checkDraft();
      const raw = await io("load");
      if (raw !== null && (typeof raw !== "string" || !raw)) throw storage();
      const pages = novel && Book2.pageStorage(io, owner, true);
      const db = novel ? await pages.snapshot(Book2.pageIndex(raw)) : Book2.open(mode, raw);
      const generation = db.generation;
      if (db.mode !== mode || db.format !== 1 || !positive(generation) || !positive(generation + 1)) throw storage();
      await read();
      guard();
      let finished = false, busy = false;
      async function exclusive(task) {
        guard();
        if (busy || finished) throw changed();
        busy = true;
        try {
          await read();
          await checkDraft();
          const result = await task();
          await read();
          guard();
          return result;
        } finally {
          busy = false;
        }
      }
      const journal = {
        maxBytes: (novel ? 160 : 8) * 1024 * 1024,
        load: () => exclusive(async () => {
          const value = await io("proofRead");
          return value === null ? null : checkProof(value);
        }),
        save: (text) => exclusive(async () => {
          if (await io("proofWrite", { base: generation, text: checkProof(text) }) !== "ok") throw storage();
        })
      };
      async function commitNative(change) {
        if (!validChange(change, owner, mode, generation)) throw changed();
        return exclusive(async () => {
          finished = true;
          let confirmed = false, stale2 = false;
          async function publish(op, args) {
            if (op === "load") return io(op, args);
            if (op !== "pagePut" && op !== (novel ? "pageCommit" : "save")) throw storage();
            const reply = await io(op, args);
            if (reply === "stale" && op !== "pagePut") stale2 = true;
            if (reply !== "ok") throw storage();
            if (op !== "pagePut") confirmed = true;
            return reply;
          }
          try {
            if (novel) await Book2.pageStorage(publish, owner, true).save(change.next, generation);
            else await publish("save", { text: JSON.stringify({ ...change.next, generation: generation + 1 }), base: generation });
          } catch (error) {
            if (stale2) return false;
            throw error;
          }
          if (stale2) return false;
          if (!confirmed) throw storage();
          return true;
        });
      }
      return { owner, db, journal, commitNative };
    }
    return { sessions: { read, replace }, shelves: { capture }, select };
  }

  // ../../../../companion/account/native-phone.mjs
  init_home39();

  // ../../../../companion/account/account-mobile.mjs
  init_home39();

  // ../../../../companion/account/account-host.mjs
  init_home39();

  // ../../../../companion/account/account-entry.mjs
  init_home39();
  var modes2 = /* @__PURE__ */ new Set(["novel", "roleplay"]);
  var failure = (code, message) => Object.assign(new Error(message), { code });
  var stale = () => failure("ACCOUNT_CHANGED", "\u767B\u5F55\u72B6\u6001\u5DF2\u6539\u53D8\uFF0C\u8BF7\u5728\u5F53\u524D\u8D26\u53F7\u91CD\u65B0\u6253\u5F00");
  var expired = () => failure("ACCOUNT_REAUTH_REQUIRED", "\u8BF7\u91CD\u65B0\u767B\u5F55\u539F\u8D26\u53F7\uFF0C\u672C\u673A\u5185\u5BB9\u5DF2\u4FDD\u7559");
  function createAccountEntry({ availability: availability2, login: login2, endpoint, cache, previous, device, canConfirm }) {
    if (endpoint && endpoint !== "magua-lab/account/v1" && !/^http:\/\/127\.0\.0\.1:(?:[1-9]\d{0,4})\/account\/v1$/.test(endpoint)) {
      throw failure("INVALID_ENDPOINT", "\u8D26\u53F7\u670D\u52A1\u5730\u5740\u4E0D\u7B26\u5408\u672C\u7248\u914D\u7F6E");
    }
    if (previous && !(previous.uid && previous.id)) throw stale();
    let identity = previous ? { uid: previous.uid, id: previous.id } : null;
    let client = null, version = 0, phase = identity ? previous.reauth ? "reauth" : "locked" : "guest";
    let authBusy = false, probeId = 0, access = endpoint ? "unchecked" : "local-only";
    const inFlight = /* @__PURE__ */ new Map();
    let pendingInvalidation = false, retrying;
    async function invalidate() {
      pendingInvalidation = true;
      await device.invalidate({ ...identity });
      pendingInvalidation = false;
    }
    function retryInvalidation() {
      if (retrying) return retrying;
      if (!pendingInvalidation || phase !== "reauth" || authBusy) return Promise.resolve();
      authBusy = true;
      retrying = invalidate().finally(() => {
        authBusy = false;
        retrying = void 0;
      });
      return retrying;
    }
    const status = () => Object.freeze({
      phase,
      access,
      id: identity?.id ?? null,
      localAvailable: true,
      canRegister: !authBusy && !identity && access === "signup",
      cacheWarning: Boolean(client?.cacheWarning)
    });
    async function probe2() {
      if (!endpoint) return status();
      const request = ++probeId;
      let next;
      try {
        const result = await availability2(endpoint);
        next = result.signup === true ? "signup" : "login-only";
      } catch {
        next = "unreachable";
      }
      if (request === probeId) access = next;
      return status();
    }
    function activate(active, name) {
      if (!active?.uid || active.id !== name || identity && active.uid !== identity.uid) throw stale();
      version++;
      inFlight.clear();
      client = active;
      pendingInvalidation = false;
      identity = { uid: active.uid, id: active.id };
      phase = active.offline ? "offline" : "online";
      return status();
    }
    async function resume() {
      if (phase === "reauth") throw expired();
      if (!endpoint || !device?.open || !identity || phase !== "locked") throw stale();
      if (authBusy) throw failure("BUSY", "\u8BF7\u5148\u5B8C\u6210\u5F53\u524D\u8D26\u53F7\u64CD\u4F5C");
      authBusy = true;
      try {
        const ticket = await device.open({ ...identity });
        if (!ticket || ticket.uid !== identity.uid || ticket.name !== identity.id || ticket.url !== endpoint || !Number.isSafeInteger(ticket.until) || !ticket.deviceKey || !ticket.token) throw stale();
        if (ticket.until <= Date.now()) {
          phase = "reauth";
          await invalidate();
          throw expired();
        }
        const active = await login2(endpoint, identity.id, "", false, {
          resume: ticket,
          expectedUid: identity.uid,
          cache: null
        });
        return activate(active, identity.id);
      } finally {
        authBusy = false;
      }
    }
    async function enter({ id, password, action = "login", remember = false }) {
      if (!endpoint) throw failure("LOCAL_ONLY", "\u672C\u7248\u63D0\u4F9B\u672C\u673A\u6A21\u5F0F");
      if (authBusy || client && phase === "online") throw failure("BUSY", "\u8BF7\u5148\u5B8C\u6210\u5F53\u524D\u8D26\u53F7\u64CD\u4F5C");
      if (!["login", "register", "unlock"].includes(action)) throw failure("INVALID_ACTION", "\u8BF7\u9009\u62E9\u767B\u5F55\u65B9\u5F0F");
      if (typeof id !== "string") throw failure("INVALID_ACTION", "\u8BF7\u586B\u5199\u8D26\u53F7");
      const name = id.trim().toLowerCase();
      if (identity && name !== identity.id) throw failure("OTHER_ACCOUNT", "\u8BF7\u5148\u9000\u51FA\u5F53\u524D\u8D26\u53F7\u518D\u5207\u6362");
      if (action === "register" && !status().canRegister) throw failure("SIGNUP_CLOSED", "\u6682\u672A\u5F00\u653E\u6CE8\u518C\uFF0C\u5DF2\u6709\u8D26\u53F7\u4ECD\u53EF\u767B\u5F55");
      if (action === "unlock" && phase === "reauth") throw expired();
      if (action === "unlock" && phase !== "locked") throw stale();
      authBusy = true;
      try {
        const protect = device?.protect && action !== "unlock" ? async (ticket) => {
          if (!ticket.uid || ticket.name !== name || identity && ticket.uid !== identity.uid) throw stale();
          await device.protect({ ...ticket, url: endpoint, until: Date.now() + 7 * 864e5 });
        } : void 0;
        const active = await login2(endpoint, name, password, action === "register", {
          offline: action === "unlock",
          expectedUid: identity?.uid,
          remember,
          cache,
          protect,
          confirmRegistration: action === "register" && !identity ? () => authBusy && !identity && (!canConfirm || canConfirm() === true) : void 0
        });
        return activate(active, name);
      } finally {
        authBusy = false;
      }
    }
    async function sync({ owner, db, makeId, journal, apply, commitNative, canRead, inbound }) {
      if (phase === "reauth") throw expired();
      if (!client || owner !== client.uid || !modes2.has(db?.mode)) throw stale();
      if (authBusy || inFlight.has(db.mode)) throw failure("BUSY", "\u6B64\u7A7A\u95F4\u6B63\u5728\u540C\u6B65");
      if (phase === "offline") return { state: "offline" };
      const active = client, captured = version, mode = db.mode, generation = db.generation;
      const native = commitNative !== void 0;
      if (!Number.isSafeInteger(generation) || generation < 0 || (native ? typeof commitNative !== "function" || apply !== void 0 : typeof apply !== "function" || apply.constructor?.name === "AsyncFunction")) throw stale();
      const lock = Symbol(mode);
      inFlight.set(mode, lock);
      try {
        const guard = () => {
          if (captured !== version || phase !== "online" || inFlight.get(mode) !== lock) throw stale();
        };
        const wrap = (fn) => async (...args) => {
          guard();
          const result2 = await fn.apply(journal, args);
          guard();
          return result2;
        };
        const safeJournal = journal && {
          inbound,
          load: wrap(journal.load),
          save: wrap(journal.save),
          canRead: canRead && (() => captured === version && phase === "online" && inFlight.get(mode) === lock && canRead() === true),
          transfer: journal.transfer && wrap(journal.transfer),
          maxBytes: journal.maxBytes
        };
        const result = await active.sync(db, makeId, safeJournal);
        if (captured !== version || phase !== "online") throw stale();
        if (db.generation !== generation || db.mode !== mode) return { state: "local-changed" };
        if (!result) return { state: "current" };
        if (result.need) return { state: "load-chapters", need: result.need };
        if (result.next?.mode !== mode) throw stale();
        const change = { owner, mode, generation, next: result.next };
        guard();
        const receipt2 = native ? await commitNative(change) : apply(change);
        guard();
        if (!native && typeof receipt2?.then === "function") {
          Promise.resolve(receipt2).catch(() => {
          });
          throw failure("COMMIT_UNCONFIRMED", "\u672C\u673A\u4FDD\u5B58\u5C1A\u672A\u786E\u8BA4\uFF0C\u8BF7\u6838\u5BF9\u539F\u7A3F");
        }
        if (receipt2 === false) return { state: "local-changed" };
        if (receipt2 !== true) throw failure("COMMIT_UNCONFIRMED", "\u672C\u673A\u4FDD\u5B58\u5C1A\u672A\u786E\u8BA4\uFF0C\u8BF7\u6838\u5BF9\u539F\u7A3F");
        if (native && (db.generation !== generation || db.mode !== mode)) return { state: "local-changed" };
        return { state: result.conflict ? "conflict" : result.retry ? "retry" : "updated" };
      } catch (error) {
        if (captured !== version) throw stale();
        if (error?.code === "ACCOUNT_REAUTH_REQUIRED" || active.reauthRequired) {
          await requireLogin();
        }
        throw error;
      } finally {
        if (inFlight.get(mode) === lock) inFlight.delete(mode);
      }
    }
    async function requireLogin() {
      phase = "reauth";
      version++;
      inFlight.clear();
      if (device) {
        const held = authBusy;
        authBusy = true;
        try {
          await invalidate();
        } finally {
          authBusy = held;
        }
      }
      throw expired();
    }
    async function revokeOthers() {
      if (phase === "reauth") throw expired();
      if (phase !== "online" || !identity || client?.uid !== identity.uid || typeof client.revokeOthers !== "function") throw stale();
      if (authBusy || inFlight.size) throw failure("BUSY", "\u8BF7\u5148\u5B8C\u6210\u5F53\u524D\u8D26\u53F7\u64CD\u4F5C");
      const active = client, captured = version;
      authBusy = true;
      try {
        await active.revokeOthers();
        if (captured !== version || phase !== "online") throw stale();
        if (active.reauthRequired) throw expired();
        return { done: true };
      } catch (error) {
        if (captured !== version) throw stale();
        if (error?.code === "ACCOUNT_REAUTH_REQUIRED" || active.reauthRequired) await requireLogin();
        throw error;
      } finally {
        authBusy = false;
      }
    }
    async function leave() {
      if (authBusy) throw failure("BUSY", "\u8BF7\u5148\u5B8C\u6210\u5F53\u524D\u8D26\u53F7\u64CD\u4F5C");
      const old = client;
      version++;
      probeId++;
      inFlight.clear();
      authBusy = true;
      try {
        if (identity) {
          phase = "reauth";
          if (device) await device.forget({ ...identity });
        }
        if (old) await old.logout();
        client = identity = null;
        pendingInvalidation = false;
        phase = "guest";
      } finally {
        authBusy = false;
      }
      return status();
    }
    const binding = () => client && ["online", "offline"].includes(phase) ? { uid: client.uid, id: client.id } : null;
    function relock() {
      if (authBusy || !identity || !["online", "offline"].includes(phase)) throw stale();
      version++;
      inFlight.clear();
      client = null;
      phase = "locked";
    }
    return Object.freeze({ status, probe: probe2, enter, resume, leave, revokeOthers, sync, binding, retryInvalidation, relock });
  }

  // ../../../../companion/account/account-host.mjs
  var changed2 = () => Object.assign(new Error("\u8D26\u53F7\u6216\u8D44\u6599\u5E93\u5DF2\u6539\u53D8"), { code: "ACCOUNT_CHANGED" });
  var modes3 = /* @__PURE__ */ new Set(["novel", "roleplay"]);
  var events = /* @__PURE__ */ new Set(["login", "online", "foreground", "manual", "saved"]);
  function createAccountHost({ device, shelves, makeId, onSettlement, allowRevokeOthers = false, reviewChat = false, ...options }) {
    for (const fn of [device?.forget, device?.invalidate, shelves?.capture, makeId]) {
      if (typeof fn !== "function") throw new TypeError("\u7F3A\u5C11\u8D26\u53F7\u5B58\u50A8\u9002\u914D\u5668");
    }
    const entry = createAccountEntry({ ...options, device });
    const work = /* @__PURE__ */ new Map();
    const timers = /* @__PURE__ */ new Map();
    const review = /* @__PURE__ */ new Map();
    const inspected = /* @__PURE__ */ new Set();
    function inbound(mode) {
      if (mode !== "novel" && reviewChat !== true) return void 0;
      if (inspected.has(mode) || review.get(mode) === "COMMIT_UNCONFIRMED") return "resume";
      return "inspect";
    }
    function reviewState(code) {
      if (code === "COMMIT_UNCONFIRMED") return "unconfirmed";
      if (code === "RECOVERY_PENDING") return "recover";
    }
    let session = 0;
    function clearTimer(mode) {
      clearTimeout(timers.get(mode));
      timers.delete(mode);
    }
    function cancelPending(mode) {
      clearTimer(mode);
      const active = work.get(mode);
      if (active) {
        active.paused = true;
        active.resume = null;
      }
    }
    function reset() {
      session++;
      for (const mode of timers.keys()) clearTimer(mode);
      work.clear();
      review.clear();
      inspected.clear();
    }
    async function enter(input) {
      const status = await entry.enter(input);
      reset();
      return status;
    }
    async function resume() {
      const status = await entry.resume();
      reset();
      return status;
    }
    async function leave() {
      const leaving = entry.leave();
      if (!entry.binding()) reset();
      return leaving;
    }
    async function reconcile(mode, uid, epoch, batch) {
      const current = () => session === epoch && entry.binding()?.uid === uid;
      for (let pass = 0; pass < 2; pass++) {
        batch.again = false;
        if (!current()) throw changed2();
        if (batch.paused) return { state: "pending" };
        const view = await shelves.capture(uid, mode);
        if (batch.paused && current()) return { state: "pending" };
        if (!current() || view?.owner !== uid || view.db?.mode !== mode || typeof view.journal?.load !== "function" || typeof view.journal?.save !== "function") throw changed2();
        const native = view.commitNative !== void 0;
        if (native ? typeof view.commitNative !== "function" || view.apply !== void 0 : typeof view.apply !== "function" || view.apply.constructor?.name === "AsyncFunction") throw changed2();
        const commit = (native ? view.commitNative : view.apply).bind(view);
        const outcome = await entry.sync({
          owner: uid,
          db: view.db,
          makeId,
          journal: view.journal,
          inbound: inbound(mode),
          canRead: () => current() && !batch.paused,
          [native ? "commitNative" : "apply"]: (change) => {
            if (!current()) throw changed2();
            if (batch.paused) return false;
            batch.publishing = true;
            return commit(change);
          }
        });
        if (batch.paused && current()) return { state: "pending" };
        batch.publishing = false;
        if (current() && outcome.state !== "load-chapters") inspected.add(mode);
        if (shelves.checkCurrent) await shelves.checkCurrent(uid, mode);
        if (!current()) throw changed2();
        if (batch.paused) return { state: "pending" };
        if (outcome.state === "load-chapters" || outcome.state === "conflict") return outcome;
        const retry = batch.again || ["retry", "local-changed"].includes(outcome.state);
        if (!retry) return outcome;
      }
      return { state: "pending" };
    }
    function settle(mode, uid, epoch, interrupted2 = false) {
      const timer = setTimeout(async () => {
        if (timers.get(mode) !== timer) return;
        timers.delete(mode);
        if (epoch !== session || entry.binding()?.uid !== uid) return;
        let state;
        const pending = start(mode, "saved", interrupted2 ? "merge" : "stop");
        const drain = work.get(mode);
        try {
          state = (await pending).state;
        } catch (error) {
          if (error?.code === "ACCOUNT_CHANGED") return;
          if (entry.status().phase === "reauth") state = "reauth";
          else state = reviewState(review.get(mode) ?? error?.code) ?? "pending";
        }
        if (epoch === session && !drain?.paused && onSettlement) onSettlement({ mode, state });
      }, interrupted2 ? 2500 : 1200);
      timer.unref?.();
      timers.set(mode, timer);
    }
    function start(mode, reason, budget) {
      if (!modes3.has(mode) || !events.has(reason)) return Promise.reject(changed2());
      const phase = entry.status().phase;
      if (phase === "reauth" && (reason === "foreground" || reason === "manual"))
        return entry.retryInvalidation().then(() => ({ state: "reauth" }));
      if (phase !== "online") return Promise.resolve({ state: phase });
      const uid = entry.binding()?.uid;
      if (!uid) return Promise.reject(changed2());
      clearTimer(mode);
      const active = work.get(mode);
      if (active) {
        if (active.paused) {
          if (active.resume) return active.resume;
          const stamp = session;
          const resume2 = (error) => {
            if (active.resume === next && work.get(mode) === active) work.delete(mode);
            if (stamp !== session || entry.binding()?.uid !== uid) throw changed2();
            if (active.resume !== next) return { state: "pending" };
            if (error && (error.commitUnconfirmed || !["SYNC_INTERRUPTED", "READ_UNCONFIRMED", "ACCOUNT_CHANGED"].includes(error.code))) throw error;
            return start(mode, reason, budget);
          };
          const next = active.promise.then(() => resume2(), resume2);
          active.resume = next;
          return next;
        }
        if (reason === "saved" || reason === "online") active.again = true;
        return active.promise;
      }
      const held = review.get(mode);
      if (held && reason !== "manual") {
        return Promise.reject(Object.assign(new Error("\u8BF7\u5148\u6838\u5BF9\u672C\u673A\u5B58\u7A3F"), { code: held }));
      }
      const batch = { again: false }, epoch = session;
      work.set(mode, batch);
      batch.promise = Promise.resolve().then(() => reconcile(mode, uid, epoch, batch)).then((outcome) => {
        if (held && epoch === session && !batch.paused && entry.binding()?.uid === uid && ["current", "updated", "conflict"].includes(outcome.state)) review.delete(mode);
        if (!review.has(mode) && budget !== "stop" && !batch.paused && outcome.state === "pending" && epoch === session && entry.binding()?.uid === uid)
          settle(mode, uid, epoch);
        return outcome;
      }, (error) => {
        if (batch.publishing && ([
          "DEVICE_STORE_UNAVAILABLE",
          "STORAGE",
          "SYNC_INTERRUPTED",
          "READ_UNCONFIRMED",
          "TIMEOUT",
          "ETIMEDOUT"
        ].includes(error?.code) || error?.name === "TimeoutError" || typeof error?.code !== "string" || !error.code)) {
          const code = ["DEVICE_STORE_UNAVAILABLE", "STORAGE"].includes(error?.code) ? error.code : "COMMIT_UNCONFIRMED";
          error = Object.assign(new Error("\u672C\u673A\u4FDD\u5B58\u5C1A\u672A\u786E\u8BA4\uFF0C\u8BF7\u6838\u5BF9\u539F\u7A3F"), { code, commitUnconfirmed: true });
        }
        if (held === "COMMIT_UNCONFIRMED" && ["SYNC_INTERRUPTED", "READ_UNCONFIRMED"].includes(error?.code))
          error = Object.assign(new Error("\u672C\u673A\u4FDD\u5B58\u5C1A\u672A\u786E\u8BA4\uFF0C\u8BF7\u91CD\u65B0\u6838\u5BF9"), { code: error.code, commitUnconfirmed: true });
        const stop = error?.commitUnconfirmed ? "COMMIT_UNCONFIRMED" : error?.code;
        if (reviewState(stop) && epoch === session && entry.binding()?.uid === uid)
          review.set(mode, stop);
        if (!review.has(mode) && budget === "recover" && error?.code === "SYNC_INTERRUPTED" && !batch.paused && epoch === session && entry.binding()?.uid === uid && entry.status().phase === "online") {
          settle(mode, uid, epoch, true);
        }
        throw error;
      }).finally(() => {
        if (work.get(mode) === batch && !batch.resume) work.delete(mode);
      });
      return batch.promise;
    }
    const wake = (mode, reason) => start(mode, reason, "recover");
    function relock() {
      entry.relock();
      reset();
    }
    return Object.freeze({
      status: entry.status,
      probe: entry.probe,
      enter,
      resume,
      leave,
      wake,
      cancelPending,
      relock,
      ...allowRevokeOthers === true ? { revokeOthers: entry.revokeOthers, retryInvalidation: entry.retryInvalidation } : {}
    });
  }

  // ../../../../companion/account/account-mobile.mjs
  var changed3 = () => Object.assign(Error("\u8BBE\u5907\u767B\u5F55\u8BB0\u5F55\u5DF2\u6539\u53D8\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u8D26\u53F7"), { code: "ACCOUNT_CHANGED" });
  var unavailable = () => Object.assign(Error("\u8BF7\u68C0\u67E5\u8BBE\u5907\u5B89\u5168\u5B58\u50A8\u540E\u91CD\u8BD5"), { code: "DEVICE_STORE_UNAVAILABLE" });
  var valid = ({ uid, id }) => typeof uid === "string" && /^[a-f0-9-]{36}$/.test(uid) && typeof id === "string" && /^[a-z0-9_]{4,32}$/.test(id);
  async function openMobileHost({ endpoint, sessions, login: login2, availability: availability2, makeId, shelves, onSettlement, canConfirm, reviewChat = false }) {
    if (!endpoint) return createAccountHost({ makeId, shelves, device: {
      invalidate() {
        throw unavailable();
      },
      forget() {
        throw unavailable();
      }
    } });
    let row = await sessions.read();
    if (!row || !Number.isSafeInteger(row.revision) || row.revision < 0 || row.identity !== null && (!row.identity || !valid(row.identity) || row.identity.origin !== endpoint || typeof row.identity.reauth !== "boolean") || row.ticket !== null && (!row.identity || row.identity.reauth || !validTicket(row.ticket, row.identity.uid)))
      throw unavailable();
    function validTicket(ticket, uid) {
      return ticket?.uid === uid && typeof ticket.salt === "string" && ticket.salt.length === 43 && typeof ticket.cipher === "string" && ticket.cipher.length > 16 && ticket.cipher.length <= 4096 && Object.keys(ticket).sort().join(",") === "cipher,salt,uid";
    }
    async function replace(identity, ticket) {
      const expected = row.revision;
      if (!Number.isSafeInteger(expected + 1)) throw unavailable();
      const next = { revision: expected + 1, identity, ticket };
      if (await sessions.replace(expected, next) !== true) throw changed3();
      row = next;
    }
    const matched = ({ uid, id }) => row.identity?.uid === uid && row.identity.id === id;
    async function current() {
      const latest = await sessions.read();
      return latest?.revision === row.revision && latest.identity?.reauth === false && matched(latest.identity) && latest.ticket?.cipher === row.ticket?.cipher;
    }
    const device = {
      async invalidate(who) {
        if (!matched(who)) throw changed3();
        await replace({ ...row.identity, reauth: true }, null);
      },
      async forget(who) {
        if (!matched(who)) throw changed3();
        await replace(null, null);
      }
    };
    async function connect2(url, name, password, register, options) {
      const offline = options.offline;
      if (offline && (!row.ticket || row.identity?.id !== name || row.identity.reauth)) throw unavailable();
      let staged, finished = false;
      const cache = async (_key, record) => {
        if (finished) return;
        if (record === void 0 && offline) return row.ticket;
        if (offline || staged !== void 0) throw unavailable();
        staged = record;
      };
      const active = await login2(url, name, password, register, { ...options, cache });
      finished = true;
      if (!valid(active) || active.id !== name || row.identity && !matched(active)) throw changed3();
      if (offline) {
        if (!active.offline || !await current()) throw changed3();
        return active;
      }
      try {
        if (active.offline || active.cacheWarning || (options.remember ? !validTicket(staged, active.uid) : staged !== null)) throw unavailable();
        await replace({ uid: active.uid, id: name, origin: endpoint, reauth: false }, staged);
        staged = null;
        return active;
      } catch (error) {
        await active.logout({ preserveTransfer: true }).catch(() => {
        });
        throw error;
      }
    }
    return createAccountHost({
      endpoint,
      previous: row.identity,
      device,
      login: connect2,
      availability: availability2,
      onSettlement,
      reviewChat,
      makeId,
      cache: null,
      canConfirm,
      shelves: {
        async checkCurrent(uid) {
          if (row.identity?.uid !== uid || !await current()) throw changed3();
        },
        async capture(uid, mode) {
          if (row.identity?.uid !== uid || !await current()) throw changed3();
          return shelves.capture(uid, mode, row.revision);
        }
      }
    });
  }

  // ../../../../companion/account/client.mjs
  init_home39();

  // ../../../../companion/account/chapters.mjs
  init_home39();

  // ../../../../companion/account/transfer.mjs
  init_home39();

  // ../../../../companion/account/projection.mjs
  init_home39();

  // ../../../../companion/friends/recovery.mjs
  init_home39();
  var suffix = " \xB7 \u53E6\u4E00\u53F0\u8BBE\u5907";
  var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function key(person, room, copy) {
    const name = copy ? room.name : room.name.slice(0, 28) + suffix;
    return JSON.stringify([person.sourceId, person.name, person.book, name, room.messages[0][2]]);
  }
  function sharedPrefix(a, b) {
    const count = Math.min(a.messages.length, b.messages.length);
    for (let i = 0; i < count; i++) {
      const x = a.messages[i], y = b.messages[i];
      const author = x[0] === "self" ? "self" : a.members[0];
      const peer = y[0] === "self" ? "self" : b.members[0];
      if (x[0] !== author || y[0] !== peer || author === "self" !== (peer === "self") || !x[2] || x[2] !== y[2] || x[1] !== y[1]) return false;
    }
    return count > 0;
  }
  function sameSettings(state, id, other, left, right) {
    const a = state.people[id], b = state.people[other];
    const label = left.remark ? left.remark.slice(0, 23) + suffix : "";
    if ((right.remark || "") !== label || state.pics?.[id] !== state.pics?.[other]) return false;
    for (const field of ["chapter", "max", "limit", "rate", "day"]) if (a[field] !== b[field]) return false;
    for (const field of ["memo", "learning", "card", "media", "bg"]) if (!same(left[field], right[field])) return false;
    return same(left.pins || [], right.pins || []);
  }
  function recoverFriends(state, device = {}) {
    const folded = /* @__PURE__ */ new Map();
    if (!state?.rooms) return { state, folded };
    const originals = /* @__PURE__ */ new Map(), copies = [], groupMembers = /* @__PURE__ */ new Set();
    for (const [id, room] of Object.entries(state.rooms)) {
      if (room.members.length !== 1) {
        for (const member of room.members) groupMembers.add(member);
        continue;
      }
      const p = state.people[id];
      if (room.members[0] !== id || !p?.sourceId || !room.messages.length) continue;
      if (room.name.endsWith(suffix)) {
        copies.push(id);
        continue;
      }
      const k = key(p, room, false);
      originals.set(k, originals.has(k) ? null : id);
    }
    const families = /* @__PURE__ */ new Map();
    for (const other of copies) {
      const copy = state.rooms[other];
      const id = originals.get(key(state.people[other], copy, true));
      if (!id) continue;
      const source = state.rooms[id];
      if (!same(source.card, copy.card) || !sharedPrefix(source, copy)) continue;
      if (!families.has(id)) families.set(id, [id]);
      families.get(id).push(other);
    }
    let rooms = state.rooms;
    for (const [id, ids] of families) {
      const original = state.rooms[id];
      const tree = /* @__PURE__ */ new Map();
      const paths = /* @__PURE__ */ new Map();
      for (const k of ids) {
        const room = state.rooms[k], revoked = new Set(room.forgotten);
        let level = tree;
        const nodes = [];
        for (const [who, text, mid] of room.messages) {
          const key2 = JSON.stringify([mid, who === "self", text]);
          if (!level.has(key2)) level.set(key2, { next: /* @__PURE__ */ new Map(), hidden: false });
          const node = level.get(key2);
          if (revoked.has(mid)) node.hidden = true;
          nodes.push(node);
          level = node.next;
        }
        paths.set(k, nodes);
      }
      for (const k of ids) {
        const r = state.rooms[k], nodes = paths.get(k);
        const forgotten = r.messages.filter((_, i) => nodes[i].hidden).map((m) => m[2]);
        const hidden = new Set(forgotten);
        const pins = (r.pins || []).filter((mid) => !hidden.has(mid));
        if (same(forgotten, r.forgotten || []) && same(pins, r.pins || [])) continue;
        if (rooms === state.rooms) rooms = { ...rooms };
        rooms[k] = { ...r, forgotten, pins };
      }
      for (const other of ids.slice(1)) {
        const copy = rooms[other];
        if (copy.messages.length > original.messages.length || state.drafts?.[other] || device?.[other]?.draft || groupMembers.has(other)) continue;
        if (sameSettings(state, id, other, rooms[id], copy)) folded.set(other, id);
      }
    }
    return { state: rooms === state.rooms ? state : { ...state, rooms }, folded };
  }

  // ../../../../companion/friends/library.mjs
  init_home39();

  // ../../../../companion/friends/persona.mjs
  init_home39();
  var fields = {
    persona: ["\u89D2\u8272\u6027\u683C\u548C\u8BF4\u8BDD\u4E60\u60EF", 2400, "\u5E73\u65F6\u8BDD\u5C11\uFF0C\u719F\u4E86\u4F1A\u5F00\u73A9\u7B11\u3002\u559C\u6B22\u8BF4\u201C\u8D70\u554A\u201D\u3002"],
    identity: ["\u6211\u662F\u8C01", 120, "\u59D3\u540D\u3001\u6027\u522B\u3001\u4EE3\u8BCD\uFF0C\u6309\u9700\u586B\u5199"],
    relationship: ["\u6211\u4EEC\u7684\u5173\u7CFB", 80, "\u670B\u53CB\u3001\u604B\u4EBA\u3001\u592B\u59BB\uFF0C\u6216\u81EA\u5B9A\u4E49\u5173\u7CFB"],
    address: ["\u5E73\u65F6\u600E\u4E48\u79F0\u547C\u6211", 60, "\u963F\u5B81"],
    duration: ["\u8BA4\u8BC6\u6216\u5728\u4E00\u8D77\u591A\u4E45\u4E86", 80, "\u53BB\u5E74\u590F\u5929\u76F8\u8BC6"],
    shared: ["\u4E00\u8D77\u7ECF\u5386\u7684\u4E8B", 900, "\u6211\u4EEC\u7EA6\u597D\u6BCF\u5E74\u6625\u5929\u4E00\u8D77\u770B\u6D77"],
    timeline: ["\u73B0\u5728\u7684\u65F6\u95F4\u548C\u80CC\u666F", 350, "\u6545\u4E8B\u53D1\u751F\u5728\u91CD\u9022\u540E\u7684\u7B2C\u4E09\u5929"],
    limits: ["\u4E0D\u60F3\u804A\u7684\u8BDD\u9898\u548C\u8FB9\u754C", 300, "\u4E0D\u8FFD\u95EE\u4F4F\u5740\uFF0C\u522B\u66FF\u6211\u505A\u51B3\u5B9A"],
    stopWord: ["\u6682\u505C\u8BCD", 40, "\u5355\u72EC\u53D1\u8FD9\u53E5\u8BDD\u4F1A\u6682\u505C\u63A5\u8BDD"]
  };
  function privateCard(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("\u65E0\u6CD5\u8BC6\u522B\u8FD9\u4EFD\u4EBA\u8BBE");
    const result = { universe: data.universe === "au" ? "au" : "canon", dialogue: data.dialogue !== false };
    for (const [key2, [title, max]] of Object.entries(fields)) {
      const text = data[key2] ?? "";
      if (typeof text !== "string" || text.length > max || text.includes("\0")) throw Error(title + " \u9700\u8981\u662F " + max + " \u5B57\u4EE5\u5185\u7684\u6587\u5B57");
      if (text.trim()) result[key2] = text.trim();
    }
    return result;
  }

  // ../../../../companion/friends/stickers.mjs
  init_home39();
  var labels = ["\u6536\u5230\u5566", "\u62B1\u62B1", "\u7B49\u4F60\u5440", "\u7B11\u51FA\u58F0", "\u60F3\u4E00\u60F3", "\u665A\u5B89"];
  var stickers = labels.map((x) => "[\u8868\u60C5\xB7" + x + "]");

  // ../../../../companion/friends/growth.mjs
  init_home39();
  var excluded = /(?:密码|口令|密钥|验证码|电话|住址|身份证|银行卡|手机号|不要记|别记|不用记|不许记|忘记|忘掉|保密|秘密|https?:|[a-z0-9_-]{16}|\d{6}|@|病历|诊断|卡号|住在|定位|邮箱|护照|支付|登录码|令牌|API\s*key|[０-９]{6})/iu;
  function appointment(line) {
    const match = line.match(/^(我们约好|我们说好|说好|约好|我们改到|改到|改成|取消|不用)(?:了)?[，, ]?((?:下周|这周|周|星期)[一二三四五六日天]|今天|明天|后天)(?:早上|中午|下午|晚上|傍晚)?[，, ]?((?:一起)?(?:去|到|在|见|喝|看|吃|写|改|聊|打|爬|逛)[\p{L}\d《》·]{1,24}?)(?:了)?$/u);
    if (!match) return;
    const [, verb, day, activity] = match;
    return ["\u7EA6\u5B9A", "plan:" + activity.replace(/^一起/u, ""), verb === "\u53D6\u6D88" || verb === "\u4E0D\u7528" ? "cancel" : /改/u.test(verb) ? "move" : "new", day];
  }
  function fact(text) {
    if (!text || text.length > 96 || excluded.test(text) || /[？?\n“”「」]/u.test(text)) return;
    const line = text.trim().replace(/^(?:不对|更正一下|(?:我|刚才|我刚才)?说错了|我改主意了)[，,。\s]+/u, "").replace(/[。！!]+$/u, "");
    const retired2 = line.match(/^(?:以后)?(?:别|不要|不用)再?叫我([\p{L}·]{1,12}?)了?$/u);
    if (retired2 && !/吗|呢|吧|什么|试试|也行|可以/u.test(retired2[1])) return ["\u79F0\u547C", "name", "retire", retired2[1]];
    const rename = line.match(/^(?:(?:还是|改成|改回|以后还是|以后就|你就|以后都|就)叫我|(?:别|不要)再?叫我[\p{L}·]{1,12}了?[，,]\s*(?:以后|改)?叫我)([\p{L}·]{1,12}?)(?:好了|就好|吧)?$/u);
    const candidate = rename?.[1] ?? line.match(/^(?:我叫|以后叫我|请叫我|现在叫我|改叫我|以后请叫我)([\p{L}·]{1,15})$/u)?.[1];
    if (candidate && /吗|呢|什么|或者|还是|不叫|如果|试试|也行|看看|再说|开玩笑|可以|可能|也许|大概|或许|要不|要不要|怎么样|好吗/u.test(candidate)) return;
    if (rename) return ["\u79F0\u547C", "name", "rename", candidate];
    const style = line.match(/^(?:以后|下次|今后)(?:请|你)?(?:回复|回我|说话|聊的时候)?(简短点|短一点|别太长|详细一点|多说点|展开说|别老反问|别总问我问题|别一直追问|少反问|少问点|多问点|多问我几句|先听我说完|等我说完再给建议|先别急着给建议|先给我个办法|直接给我建议)(?:就好|吧)?$/u);
    if (style) return ["\u76F8\u5904\u4E60\u60EF", /问/u.test(style[1]) ? "style:ask" : /听|建议|办法/u.test(style[1]) ? "style:listen" : "style:length"];
    if (/(?:吗|么|嘛|呢|吧)$/u.test(line)) return;
    if (candidate) return ["\u79F0\u547C", "name", "rename", candidate];
    if (/^(?:以后|请|以后请|我希望你)?(?:说话简短一点|回复短一点|少问一点|多说一点|慢慢说|先听我说|别急着给建议|说话直接一点|多用表情|少用表情|不用每次都反问|别每句都反问|别总追问|可以多问我一点|让我先说完|少给建议)$/u.test(line)) {
      return ["\u76F8\u5904\u4E60\u60EF", /表情/u.test(line) ? "style:emoji" : /说话简短|回复短|多说/u.test(line) ? "style:length" : /追问|反问|多问/u.test(line) ? "style:ask" : "style:listen"];
    }
    const progress = line.match(/^(?:我)?(?:今天|刚刚|刚|终于|已经)?(?:把)?《([^《》]{1,30})》[，, ]*(?:我)?(?:今天|刚刚|刚|终于|已经|又)?(?:写|更|更新)到(?:了)?(?:第[一二三四五六七八九十百千万零〇两0-9]{1,8}章|[一二三四五六七八九十百零两0-9]{1,5}万字|[0-9]{1,4}\.[0-9]{1,2}万字)(?:了)?[呀啦]?$/u);
    if (progress) return ["\u5199\u4F5C\u8FD1\u51B5", "writing:" + progress[1]];
    const partial = line.match(/^(?:我)?(?:今天|刚刚|刚才|刚|已经)?(?:把)?《([^《》]{1,30})》(?:的)?第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:已经|刚刚|刚)?(?:写到|改到|修到)(?:了)?(?:一半|一半多|结尾|最后一段|[1-9]\d{0,4}字|第[一二三四五六七八九十百千万零〇两0-9]{1,6}段)了?$/u);
    if (partial) return ["\u5199\u4F5C\u8FD1\u51B5", "writing:" + partial[1]];
    const revision = line.match(/^(?:我)?(?:刚刚|刚才|终于|已经|今天)?(?:把)?《([^《》]{1,30})》(?:的)?第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:重新写完了|重写完了|重写好了|修订完了|改好了|定稿了|校对完了|精修完了|又改了一遍)$/u);
    if (revision) return ["\u5199\u4F5C\u8FD1\u51B5", "writing:" + revision[1]];
    const writing = line.match(/^(?:我(?:的小说|最近|已经|正在|刚刚|刚)?(?:在写|在改|写完了|写到|开始写|把)?)?《([^《》]{1,30})》(?:[，,]?(?:我|已经|刚刚|刚|又)?(?:写到第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:了)?|写到[一二三四五六七八九十百零两0-9]{1,5}万字(?:了)?|写完了|完结了|要重写了|准备重写|暂停了|先搁一搁|先放一放|又开始写了|恢复更新了|开始连载了))$/u);
    if (writing) return ["\u5199\u4F5C\u8FD1\u51B5", "writing:" + writing[1]];
    const chapter = line.match(/^(?:我)?(?:今天|刚才|刚刚|刚|已经|终于)?(?:把)?《([^《》]{1,30})》(?:的)?第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:刚|终于|已经)?(?:写完|修完|改完|更完|发出|发布)了$/u) || line.match(/^(?:我)?(?:今天|刚才|刚刚|刚|已经|终于)?(?:写完|修完|改完|更完|发布)了《([^《》]{1,30})》(?:的)?第[一二三四五六七八九十百千万零〇两0-9]{1,8}章$/u);
    if (chapter) return ["\u5199\u4F5C\u8FD1\u51B5", "writing:" + chapter[1]];
    if (/如果|假如|也许|可能|或许|大概|暂时|开玩笑|是不是|喜欢不喜欢/u.test(line)) return;
    const drink = line.match(/^我(?:现在|最近|已经|平常|平时)?(?:(?:不再|不)?喜欢喝|爱喝|不(?:再)?喝|常喝|改喝|喜欢|不喜欢|更喜欢)([\p{Script=Han}]{0,10}(?:茶|牛奶|咖啡|果汁|豆浆|汽水|可乐|酸奶|热水|温水|冰水))(?:了)?$/u);
    if (drink && !/或者|除了|和|也|还是|想|才|并|有时|不会|不想|如果|打算|试试/u.test(drink[1])) return ["\u504F\u597D", "like:" + drink[1]];
    const food = line.match(/^(?:其实)?我(?:现在|其实|最近|已经|平时)?(?:不再喜欢吃|不喜欢吃|喜欢吃|不再爱吃|不爱吃|爱吃|不再吃|不吃|讨厌吃)([\p{Script=Han}]{1,14}?)(?:了)?$/u);
    if (food && !/和|或|也|还是|但|改吃|换成|不想|因为|才|除了|有时|今天|明天|这次/u.test(food[1])) return ["\u504F\u597D", "like:" + food[1]];
    if (/^(?:其实)?我(?:现在|还是|更)?(?:不)?喜欢(?:你刚才那样(?:回我|说)|你刚才的说法|你刚才的回复|你这么回我|这样|这种说法|你这样(?:说话|回我|回复)|你刚才的回答)$/u.test(line)) return;
    const taste = line.match(/^(?:其实)?我(?:现在|其实|已经|最近)?(?:不再喜欢|不喜欢|更喜欢|喜欢|讨厌|不吃|爱吃)(.{1,32}?)了?$/u);
    if (taste && !/[，,。；;]/u.test(taste[1])) return ["\u504F\u597D", "like:" + taste[1]];
    if (/怎么样|好不好|行不行|可不可以|能不能|要不要|试试看|打算|准备|考虑|想不想|说不定|到时再说|再看看/u.test(line)) return;
    const plan = appointment(line);
    if (plan) return plan;
    if (/^(?:我们约好|我们说好|说好了|每周|每个月|我答应你).{1,64}$/u.test(line)) return ["\u7EA6\u5B9A", "plan:" + line];
    if (/^我的生日是(?:[01]?\d|[一二三四五六七八九十]{1,2})月(?:[0-3]?\d|[一二三四五六七八九十]{1,3})[日号]$/u.test(line)) return ["\u4F60\u53EE\u5631\u7684\u4E8B", "birthday"];
    if (/^(?:请记住|记住|我的生日是).{1,50}$/u.test(line)) return ["\u4F60\u53EE\u5631\u7684\u4E8B", "note:" + line];
  }
  function relationship(room, priorIds) {
    const hidden = new Set(room.forgotten);
    const info = { facts: [], hidden, turns: 0, replacedProgress: /* @__PURE__ */ new Set() };
    if (room.members.length !== 1) return info;
    function finish() {
      let skip = false, answered = false;
      for (const [author, , id] of room.messages) {
        if (author === "self") {
          skip = !answered && skip || hidden.has(id);
          answered = false;
        } else {
          if (skip) hidden.add(id);
          answered = true;
        }
      }
      return info;
    }
    if (!room.learning) return finish();
    const start = room.learning === "begin" ? -1 : room.messages.findIndex((m) => m[2] === room.learning);
    if (start < 0 && room.learning !== "begin") return finish();
    const byTopic = /* @__PURE__ */ new Map();
    let awaiting = false;
    for (let i = start + 1; i < room.messages.length; i++) {
      const [sender, text, id] = room.messages[i];
      if (sender !== "self") {
        if (sender === room.members[0] && awaiting && !hidden.has(id)) {
          info.turns++;
          awaiting = false;
        }
        continue;
      }
      if (!hidden.has(id)) awaiting = true;
      if (priorIds) {
        const first = firstPart(room, i, info);
        if (first) priorIds.set(id, first);
      }
      const entry = fact(text);
      if (!entry) continue;
      const [kind, key2, action, day] = entry;
      const previous = byTopic.get(key2);
      if (action && action !== "new" && action !== "rename" && !previous) continue;
      if (action === "retire" && previous.alias !== day) continue;
      if (action === "cancel" && previous.day !== day) continue;
      if (previous) {
        priorIds?.set(id, previous.id);
        if (kind === "\u5199\u4F5C\u8FD1\u51B5" && !hidden.has(previous.id) && !hidden.has(id)) info.replacedProgress.add(previous.id);
        hidden.add(previous.id);
      }
      byTopic.delete(key2);
      if (!hidden.has(id) && action !== "cancel" && action !== "retire") {
        const item = { id, text, kind, index: i, topic: key2.includes(":") ? key2.slice(key2.indexOf(":") + 1) : void 0 };
        if (action === "rename") item.alias = day;
        else if (action) item.day = day;
        byTopic.set(key2, item);
      }
    }
    info.facts = [...byTopic.values()];
    return finish();
  }
  function firstPart(room, i, context) {
    const line = room.messages[i], prior = room.messages[i - 1];
    if (line?.[0] !== "self" || prior?.[0] !== "self" || prior[2] === room.learning || context.hidden.has(prior[2])) return;
    if (/^(?:先听我说就好|先听我讲就行|听我说就行|我只想吐槽|先听我说就行|听我(?:把话)?说完就(?:好|行)|我只想让你听我说)[呀啊啦。！!～~\s]*$/u.test(line[1].trim()) && /^(?:这招没用|这个办法不行|这样没用|不是要你出主意|不是让你想办法)[啊呀。！!～~\s]*$/u.test(prior[1].trim())) return prior[2];
  }
  function privateSettings(room, entry) {
    if (room.members.length !== 1) return;
    const known = new Set(room.messages.map((m) => m[2]));
    if (entry.learning !== void 0) {
      if (entry.learning !== "begin" && !known.has(entry.learning)) throw Error("\u81EA\u52A8\u8BB0\u5FC6\u7684\u8D77\u70B9\u5DF2\u53D8\u5316");
      room.learning = entry.learning;
    }
    if (entry.forgotten !== void 0) {
      if (!Array.isArray(entry.forgotten) || entry.forgotten.length > known.size || entry.forgotten.some((id) => !known.has(id))) throw Error("\u5FD8\u8BB0\u7684\u6D88\u606F\u4E0D\u5C5E\u4E8E\u8FD9\u6BB5\u5BF9\u8BDD");
      const withdrawn = new Set(entry.forgotten);
      if (room.learning && withdrawn.size) {
        const prior = /* @__PURE__ */ new Map();
        relationship(room, prior);
        for (const id of withdrawn) if (prior.has(id)) withdrawn.add(prior.get(id));
      }
      room.forgotten = [...withdrawn];
      room.pins = (room.pins || []).filter((id) => !withdrawn.has(id));
    }
  }

  // ../../../../companion/friends/natural.mjs
  init_home39();

  // ../../../../companion/friend-record.mjs
  init_home39();
  function conversation(raw) {
    function expect(ok) {
      if (!ok) throw Object.assign(Error("\u804A\u5929\u526F\u672C\u4E0D\u5B8C\u6574\u6216\u8FC7\u957F"), { status: 400 });
    }
    function str(value, n) {
      expect(typeof value === "string" && value.trim() && value.length <= n && !value.includes("\0"));
      return value;
    }
    function id(value) {
      expect(typeof value === "string" && /^[a-f0-9]{32}$/.test(value));
      return value;
    }
    expect(raw?.mode === "friend" && Array.isArray(raw.people) && raw.people.length >= 1 && raw.people.length <= 12);
    const group = raw.people.length > 1;
    const people = raw.people.map((p) => {
      const person = { id: id(p?.id), name: str(p.name, 40), book: str(p.book, 100) };
      if (group) return person;
      const { chapter, max, day, rate } = p;
      expect([chapter, max, day, rate].every(Number.isSafeInteger) && chapter > 0 && chapter <= max && max <= 2e4 && day >= 0 && day <= 1e5 && rate >= 0 && rate <= 100);
      expect(typeof p.sourceId === "string" && /^[0-9a-f]{64}$/.test(p.sourceId));
      return { ...person, chapter, max, day, rate, sourceId: p.sourceId };
    });
    const members = new Set(people.map((p) => p.id));
    expect(members.size === people.length && Array.isArray(raw.messages) && raw.messages.length <= 2e3);
    const seen = /* @__PURE__ */ new Set();
    const messages = raw.messages.map((item) => {
      expect(Array.isArray(item));
      const [author, text, key2] = item;
      expect((author === "self" || members.has(author)) && !seen.has(key2));
      seen.add(id(key2));
      return [author, str(text, 12e3), key2];
    });
    return { mode: "friend", title: group ? "\u7FA4\u804A" : people[0].book, name: str(raw.name, 40), people, messages };
  }

  // ../../../../companion/friends/library.mjs
  var today = (now = Date.now()) => Math.floor((now + 8 * 36e5) / 864e5);
  function advance(person, day = today()) {
    if (day <= person.day) return false;
    person.chapter = Math.min(person.limit ?? person.max, person.chapter + (day - person.day) * person.rate);
    person.day = day;
    return true;
  }
  function empty() {
    return { people: {}, rooms: {}, sources: {}, drafts: {}, pics: {} };
  }
  function newRoom(name, members) {
    return { name, members, bg: "mist", time: "", messages: [], changed: Date.now(), evidence: {} };
  }
  function snapshot(state, id) {
    const r = state.rooms[id];
    return conversation({ mode: "friend", name: r.name, messages: r.messages, people: r.members.map((key2) => ({ ...state.people[key2], id: key2 })) });
  }

  // ../../../../companion/friends/backup.mjs
  init_home39();

  // ../../../../companion/friends/album.mjs
  init_home39();
  var jpeg = /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/;
  var valid2 = (id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
  function imageOK(uri) {
    return typeof uri === "string" && uri.length <= 14e4 && jpeg.test(uri);
  }
  function albumEntries(album) {
    const all = Object.entries(album || {});
    if (all.length > 80) throw Error("\u6536\u85CF\u548C\u5386\u53F2\u56FE\u7247\u5DF2\u8FBE 80 \u5F20");
    return all.map(([id, item]) => {
      if (!valid2(id) || !imageOK(item?.image) || typeof item.name !== "string" || !item.name.trim() || item.name.length > 16 || /[\u0000-\u001f\[\]<>]/u.test(item.name) || typeof item.star !== "boolean") throw Error("\u81EA\u5236\u8868\u60C5\u8D44\u6599\u65E0\u6548");
      return { id, image: item.image, name: item.name, star: item.star };
    });
  }
  function importAlbum(entries, makeId, stable) {
    const catalog2 = {}, mapping = /* @__PURE__ */ new Map();
    if (entries === void 0) return { catalog: catalog2, mapping };
    if (!Array.isArray(entries) || entries.length > 80) throw Error("\u81EA\u5236\u8868\u60C5\u6570\u91CF\u5F02\u5E38");
    for (const item of entries) {
      if (!valid2(item?.id) || mapping.has(item.id)) throw Error("\u81EA\u5236\u8868\u60C5\u7F16\u53F7\u5F02\u5E38");
      const key2 = stable ? item.id : makeId();
      mapping.set(item.id, key2);
      catalog2[key2] = { image: item.image, name: item.name, star: item.star };
    }
    albumEntries(catalog2);
    return { catalog: catalog2, mapping };
  }
  function matchMedia(room, refs, mapping, album) {
    if (refs === void 0) return;
    const messages = new Map(room.messages.map((m) => [m[2], m]));
    if (!Array.isArray(refs) || refs.length > messages.size) throw Error("\u8868\u60C5\u6D88\u606F\u6570\u91CF\u5F02\u5E38");
    const seen = /* @__PURE__ */ new Set();
    room.media = refs.map((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2) throw Error("\u8868\u60C5\u5F15\u7528\u65E0\u6548");
      const [mid, key2] = pair;
      const to = mapping.get(key2);
      const message = messages.get(mid);
      if (!to || seen.has(mid) || !message || message[0] !== "self" || message[1] !== caption(album[to])) throw Error("\u8868\u60C5\u4E0E\u539F\u6D88\u606F\u4E0D\u5339\u914D");
      seen.add(mid);
      return [mid, to];
    });
  }
  function caption(item) {
    return "[\u81EA\u5236\u8868\u60C5\xB7" + item.name + "]";
  }

  // ../../../../companion/friends/backup.mjs
  var format = "magua-friends-1";
  var backgrounds = /* @__PURE__ */ new Set(["mist", "plain", "night", "rose"]);
  var photo = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
  function check(ok) {
    if (!ok) throw Error("\u5907\u4EFD\u65E0\u6548\u6216\u7248\u672C\u4E0D\u517C\u5BB9\uFF0C\u672A\u66F4\u6539\u672C\u673A\u8D44\u6599");
  }
  function picture(value) {
    if (!value) return "";
    check(typeof value === "string" && value.length <= 2e6 && photo.test(value));
    return value;
  }
  function profile(name, avatar) {
    check(typeof name === "string" && name.length <= 30);
    return { name, avatar: picture(avatar) };
  }
  function backup(state) {
    const owner = profile(state.nickname || "", state.pics.self);
    const rooms = Object.entries(state.rooms).map(([id, r]) => {
      const value = snapshot(state, id);
      const result = { rid: id, value, bg: r.bg, changed: r.changed, time: r.time || "" };
      if (r.media?.length) result.media = r.media;
      if (r.members.length === 1) {
        if (r.card) result.card = privateCard(r.card);
        if (r.learning) result.learning = r.learning;
        if (r.forgotten?.length) result.forgotten = r.forgotten;
        result.photo = picture(state.pics[id]);
        result.limit = state.people[id].limit;
        result.pins = r.pins || [];
        result.remark = r.remark || "";
        result.memo = r.memo || "";
      }
      return result;
    });
    const album = albumEntries(state.album);
    const data = JSON.stringify({ format, owner, rooms, ...album.length && { album } });
    if (new TextEncoder().encode(data).length > 8388608) throw Error("\u5907\u4EFD\u8D85\u8FC7 8 MB\uFF0C\u8BF7\u5148\u51CF\u5C0F\u56FE\u7247");
    return data;
  }
  function openBackup(text, makeId, stable = false) {
    const raw = JSON.parse(text);
    check(raw?.format === format && Array.isArray(raw.rooms) && raw.rooms.length <= 1e4);
    const state = empty(), mapping = /* @__PURE__ */ new Map();
    const media = importAlbum(raw.album, makeId, stable);
    if (media.mapping.size) state.album = media.catalog;
    const owner = profile(raw.owner?.name, raw.owner?.avatar);
    state.nickname = owner.name;
    if (owner.avatar) state.pics.self = owner.avatar;
    const entries = raw.rooms.map((r) => ({ ...r, value: conversation(r.value) }));
    entries.sort((a, b) => a.value.people.length - b.value.people.length);
    for (const entry of entries) {
      const doc = entry.value;
      const group = doc.people.length > 1;
      const members = [];
      for (const person of doc.people) {
        let key3 = mapping.get(person.id);
        if (key3) {
          const local2 = state.people[key3];
          check(group && local2.book === person.book && local2.name === person.name);
        } else {
          key3 = stable ? person.id : makeId();
          mapping.set(person.id, key3);
          if (group) {
            state.people[key3] = { name: person.name, book: person.book, guest: true, chapter: 0, max: 0, rate: 0, day: today(), art: "lan" };
          } else {
            const p = { ...person, id: key3, art: "pei" };
            if (entry.limit !== void 0) {
              check(Number.isInteger(entry.limit) && entry.limit >= p.chapter && entry.limit <= p.max);
              p.limit = entry.limit;
            }
            state.people[key3] = p;
            if (entry.photo) state.pics[key3] = picture(entry.photo);
          }
        }
        members.push(key3);
      }
      const key2 = group ? stable ? entry.rid : makeId() : members[0];
      if (stable) check(typeof key2 === "string" && /^[a-f0-9]{32}$/.test(key2) && !state.rooms[key2] && key2 === entry.rid && (!group || !state.people[key2]));
      const r = newRoom(doc.name, members);
      if (!group && entry.card) r.card = privateCard(entry.card);
      if (typeof entry.time === "string" && /^\d\d:\d\d$/.test(entry.time)) r.time = entry.time;
      if (backgrounds.has(entry.bg)) r.bg = entry.bg;
      if (Number.isSafeInteger(entry.changed) && entry.changed > 0) r.changed = Math.min(entry.changed, Date.now());
      r.messages = doc.messages.map(([who, line, id]) => [who === "self" ? "self" : mapping.get(who), line, id]);
      if (!group) for (const [key3, limit2] of [["remark", 32], ["memo", 1200]]) {
        if (entry[key3] === void 0) continue;
        check(typeof entry[key3] === "string" && entry[key3].length <= limit2);
        if (entry[key3]) r[key3] = entry[key3];
      }
      if (!group && Array.isArray(entry.pins)) r.pins = r.messages.filter((m) => entry.pins.includes(m[2])).map((m) => m[2]).slice(-12);
      privateSettings(r, entry);
      matchMedia(r, entry.media, media.mapping, media.catalog);
      state.rooms[key2] = r;
    }
    return state;
  }

  // ../../../../companion/account/projection.mjs
  var bytes = (s) => new TextEncoder().encode(s);
  function encode(a) {
    let out = "";
    for (let i = 0; i < a.length; i += 16384) out += String.fromCharCode(...a.subarray(i, i + 16384));
    return btoa(out);
  }
  var digest = async (obj) => encode(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes(JSON.stringify(obj)))));
  function locator(books, mark, reuse) {
    if (!mark) return null;
    const book = books.find((b) => b.id === mark.book);
    const unit = book?.units.find((u) => u.id === mark.unit);
    const length = unit?.text === null ? reuse?.[unit.id]?.length : unit?.text?.length;
    if (!unit || unit.revision !== mark.revision || !Number.isSafeInteger(length) || !Number.isSafeInteger(mark.cursor) || mark.cursor < 0 || mark.cursor > length) return null;
    return { book: book.id, unit: unit.id, revision: unit.revision, cursor: mark.cursor };
  }
  function project(db) {
    if (db.mode === "novel") return { mode: "novel", resume: locator(db.records, db.resume, db.reuse), books: db.records.map(({ id, title, current, units }) => ({
      id,
      title,
      current,
      units: units.map(({ id: id2, name, text, notes, revision }) => ({ id: id2, name, text, notes, revision }))
    })) };
    if (db.mode !== "roleplay") throw Error("\u8BE5\u7A7A\u95F4\u4E0D\u53C2\u4E0E\u540C\u6B65");
    return { mode: "roleplay", ...JSON.parse(backup(db.friends || empty())) };
  }
  function restore(db, value, makeId, repair = true, reuse) {
    if (value.mode !== db.mode || !["roleplay", "novel"].includes(value.mode)) throw Error("\u8D44\u6599\u7A7A\u95F4\u4E0D\u7B26");
    if (db.mode === "novel") {
      let check4 = function(id) {
        if (!/^[a-f0-9]{32}$/.test(id) || ids.has(id)) throw Error("\u7AE0\u8282\u6807\u8BC6\u5F02\u5E38");
        ids.add(id);
      };
      var check3 = check4;
      const ids = /* @__PURE__ */ new Set();
      const records = value.books.map(({ id, title, current, units }) => {
        check4(id);
        if (typeof title !== "string" || !units.some((u) => u.id === current)) throw Error("\u4F5C\u54C1\u7F3A\u5C11\u7AE0\u8282");
        const old2 = db.records.find((b) => b.id === id);
        return { id, title, source: "", current, units: units.map((u) => {
          check4(u.id);
          const { name, text, revision, notes } = u;
          if (text === null && reuse?.[u.id]) {
            const previous = old2?.units.find((t) => t.id === u.id);
            if (previous?.text !== null || previous.name !== name || previous.notes !== notes || previous.revision !== revision)
              throw Error("\u7AE0\u8282\u7D22\u5F15\u5DF2\u6539\u53D8\uFF0C\u8BF7\u91CD\u65B0\u540C\u6B65");
            return previous;
          }
          if (![name, text, notes].every((s) => typeof s === "string") || !Number.isSafeInteger(revision) || revision < 1) throw Error("\u7AE0\u8282\u5185\u5BB9\u5F02\u5E38");
          const before = old2?.units.find((t) => t.id === u.id);
          const history = before && before.text !== text ? [before.text, ...before.history].slice(0, 25) : before?.history || [];
          return { id: u.id, input: "", proposal: null, messages: [], ...before, history, name, text, revision, notes };
        }) };
      });
      const resume = locator(records, value.resume, reuse);
      const next = { ...db, records, resume };
      const local2 = db.phonePosition, prior = db.resume;
      if (local2) {
        const find = (books) => books.find((b) => b.units.some((u) => u.id === local2.unit))?.units.find((u) => u.id === local2.unit);
        const before = find(db.records), after = find(records);
        const replaced = !before || !after || after.revision !== local2.revision || before.text !== after.text;
        const moved = resume && (!prior || ["book", "unit", "revision", "cursor"].some((k) => prior[k] !== resume[k]));
        if (resume?.unit === local2.unit && (moved || replaced))
          next.phonePosition = { unit: resume.unit, revision: resume.revision, cursor: resume.cursor };
        else if (replaced) delete next.phonePosition;
      }
      return next;
    }
    const state = openBackup(JSON.stringify(value), makeId, true);
    const old = db.friends || empty();
    state.sources = old.sources;
    state.drafts = old.drafts;
    for (const [id, r] of Object.entries(state.rooms)) {
      if (old.rooms[id]) r.evidence = old.rooms[id].evidence || {};
      if (old.people[id] && state.people[id]) state.people[id].art = old.people[id].art;
    }
    return { ...db, friends: repair ? recoverFriends(state).state : state };
  }
  var profileFields = ["name", "avatar"];
  var roomFields = ["bg", "memo", "pins", "remark", "photo", "media", "learning", "forgotten", "card"];
  async function fingerprints(val, reuse) {
    const entries = [];
    if (val.mode === "novel") {
      if (val.resume) entries.push(["resume", val.resume]);
      for (const b of val.books) {
        entries.push([b.id, [b.title, b.current]], [b.id + ":title", b.title], [b.id + ":current", b.current]);
        for (const u of b.units) {
          if (u.text === null && reuse?.[u.id]) {
            const ref = reuse[u.id];
            entries.push([u.id, null, ref.hash], [u.id + ":text", null, ref.text]);
            for (const field of ["name", "notes"]) entries.push([u.id + ":" + field, u[field]]);
            continue;
          }
          entries.push([u.id, u]);
          for (const field of ["name", "text", "notes"]) entries.push([u.id + ":" + field, u[field]]);
        }
      }
    } else {
      if (val.owner.name || val.owner.avatar) {
        entries.push(["profile", val.owner]);
        for (const field of profileFields) if (val.owner[field]) entries.push(["profile:" + field, val.owner[field]]);
      }
      for (const entry of val.album || []) entries.push(["sticker:" + entry.id, entry]);
      for (const r of val.rooms) {
        entries.push([r.rid, r]);
        for (const field of roomFields) if (field === "card" ? r.card : r[field]?.length) entries.push([r.rid + ":" + field, r[field]]);
      }
    }
    entries.sort(([a], [b]) => a.localeCompare(b));
    const result = {};
    for (let i = 0; i < entries.length; i += 8) {
      const group = entries.slice(i, i + 8);
      const hashes = await Promise.all(group.map(([, value, known]) => known ?? digest(value)));
      for (let j = 0; j < group.length; j++) result[group[j][0]] = hashes[j];
    }
    return result;
  }
  function alignedMetadata(left, right) {
    const day = Math.max(left.value.people[0].day, right.value.people[0].day);
    const meta = (r) => {
      const people = r.value.people.map((p) => ({ ...p }));
      if (people.length === 1) {
        const copy = { ...people[0], limit: r.limit };
        advance(copy, day);
        people[0] = { ...people[0], chapter: copy.chapter, day: copy.day };
      }
      return { ...r.value, people, messages: [], limit: r.limit };
    };
    const a = meta(left), b = meta(right);
    return JSON.stringify(a) === JSON.stringify(b) ? a.people : null;
  }
  function reconcileForgotten(left, right) {
    if (left.value.people.length !== 1 || right.value.people.length !== 1) return;
    if (left.value.people[0].sourceId !== right.value.people[0].sourceId) return;
    if (!left.forgotten?.length && !right.forgotten?.length) return;
    const a = left.value.messages, b = right.value.messages;
    const shared = /* @__PURE__ */ new Set();
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i].some((v, j) => v !== b[i][j])) break;
      shared.add(a[i][2]);
    }
    const revoked = new Set([...left.forgotten || [], ...right.forgotten || []].filter((id) => shared.has(id)));
    for (const entry of [left, right]) {
      const ids = /* @__PURE__ */ new Set([...entry.forgotten || [], ...revoked]);
      if (ids.size) entry.forgotten = entry.value.messages.filter((m) => ids.has(m[2])).map((m) => m[2]);
      entry.pins = (entry.pins || []).filter((id) => !ids.has(id));
    }
  }
  function preserveWithdrawals(local2, previous) {
    const prior = new Map(previous.rooms.map((entry) => [entry.rid, entry]));
    let changed5 = false;
    for (const entry of local2.rooms) {
      const other = prior.get(entry.rid);
      if (!other?.forgotten?.length) continue;
      const count = entry.forgotten?.length || 0;
      const pinned = entry.pins?.length || 0;
      reconcileForgotten(entry, other);
      if ((entry.forgotten?.length || 0) > count || (entry.pins?.length || 0) < pinned) changed5 = true;
    }
    return changed5;
  }
  function combineRoom(left, right, base, changed5, both) {
    const key2 = (field) => left.rid + ":" + field;
    const people = alignedMetadata(left, right);
    if (!people) return null;
    const prefix = (x2, y2) => x2.length <= y2.length && x2.every((m, j) => JSON.stringify(m) === JSON.stringify(y2[j]));
    const x = left.value.messages, y = right.value.messages;
    if (!prefix(x, y) && !prefix(y, x)) return null;
    const result = { ...x.length < y.length ? right : left };
    result.value = { ...result.value, people };
    for (const field of roomFields) {
      if (JSON.stringify(left[field]) === JSON.stringify(right[field])) continue;
      if (field === "forgotten") {
        result.forgotten = (x.length < y.length ? right : left).forgotten;
        continue;
      }
      if (!base[key2("bg")] || both(key2(field))) return null;
      result[field] = changed5(key2(field)) ? right[field] : left[field];
    }
    return result;
  }
  function merge(local2, remote, base, a, b, makeId) {
    let conflict = false;
    const changed5 = (id) => a[id] !== b[id] && b[id] !== base[id];
    const both = (id) => changed5(id) && a[id] !== base[id];
    if (local2.mode === "novel") {
      const fromRemote = changed5("resume") && !both("resume");
      if (fromRemote) local2.resume = remote.resume;
      for (const book of remote.books) {
        const here = local2.books.find((t) => t.id === book.id);
        if (!here) {
          local2.books.push(book);
          continue;
        }
        for (const unit of book.units) {
          const i = here.units.findIndex((t) => t.id === unit.id);
          if (i < 0) here.units.push(unit);
          else if (both(unit.id)) {
            const fields2 = ["text", "name", "notes"];
            const key2 = (field) => unit.id + ":" + field;
            if (fields2.every((field) => base[key2(field)] && !both(key2(field)))) {
              const copy = { ...here.units[i] };
              for (const field of fields2) if (changed5(key2(field))) copy[field] = unit[field];
              copy.revision = Math.max(unit.revision, copy.revision);
              if (local2.resume?.unit === unit.id && unit.text !== here.units[i].text) local2.resume = null;
              here.units[i] = copy;
              continue;
            }
            conflict = true;
            const fork = makeId();
            here.units.push({ ...unit, id: fork, name: unit.name + " \xB7 \u53E6\u4E00\u53F0\u8BBE\u5907\u7684\u7248\u672C" });
            if (local2.resume?.book === book.id && local2.resume.unit === unit.id) {
              if (fromRemote) local2.resume = { ...local2.resume, unit: fork };
              else if (a.resume === b.resume && here.units[i].text !== unit.text) local2.resume = null;
            }
          } else if (changed5(unit.id)) here.units[i] = unit;
        }
        if (changed5(book.id) && !both(book.id)) {
          here.current = book.current;
          here.title = book.title;
        } else if (both(book.id) && base[book.id + ":title"]) {
          if (both(book.id + ":title")) throw Error("\u4E24\u53F0\u8BBE\u5907\u6539\u4E86\u4E66\u540D\uFF0C\u8BF7\u5148\u7EDF\u4E00\u4E66\u540D");
          if (changed5(book.id + ":title")) here.title = book.title;
          if (changed5(book.id + ":current") && !both(book.id + ":current")) here.current = book.current;
        }
      }
    } else {
      const images = new Map((local2.album || []).map((item) => [item.id, item]));
      for (const item of remote.album || []) {
        const key2 = "sticker:" + item.id, here = images.get(item.id);
        if (here && (here.image !== item.image || here.name !== item.name)) throw Error("\u8868\u60C5\u7F16\u53F7\u51B2\u7A81\uFF0C\u8BF7\u4FDD\u7559\u672C\u673A\u8BB0\u5F55");
        if (!here || changed5(key2)) images.set(item.id, item);
      }
      if (images.size) local2.album = [...images.values()];
      if (changed5("profile") && !both("profile")) local2.owner = remote.owner;
      else if (both("profile")) {
        if (base.profile && !profileFields.some((field) => base["profile:" + field])) conflict = true;
        else for (const field of profileFields) {
          const key2 = "profile:" + field;
          if (both(key2)) conflict = true;
          else if (changed5(key2)) local2.owner[field] = remote.owner[field];
        }
      }
      for (const r of remote.rooms) {
        const i = local2.rooms.findIndex((t) => t.rid === r.rid);
        if (i < 0) {
          local2.rooms.push(r);
          continue;
        }
        const original = local2.rooms[i];
        reconcileForgotten(original, r);
        if (both(r.rid)) {
          const combined = combineRoom(original, r, base, changed5, both);
          if (combined) {
            local2.rooms[i] = combined;
            continue;
          }
          conflict = true;
          const id = makeId();
          const value = { ...r.value, name: r.value.name.slice(0, 28) + " \xB7 \u53E6\u4E00\u53F0\u8BBE\u5907" };
          if (value.people.length === 1) {
            value.people = [{ ...value.people[0], id }];
            value.messages = value.messages.map(([who, text, mid]) => [who === "self" ? who : id, text, mid]);
          }
          const remark = r.remark ? r.remark.slice(0, 23) + " \xB7 \u53E6\u4E00\u53F0\u8BBE\u5907" : "";
          local2.rooms.push({ ...r, remark, rid: id, value });
        } else if (changed5(r.rid)) local2.rooms[i] = r;
      }
    }
    return { value: local2, conflict };
  }

  // ../../../../companion/account/transfer.mjs
  var block = 1024 * 1024;
  var maxPages = 36;
  function check2(ok) {
    if (!ok) throw Object.assign(Error("\u957F\u7BC7\u5206\u6BB5\u4F20\u8F93\u4E0D\u5B8C\u6574\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u7A3F\u4EF6"), { code: "NOVEL_TRANSFER_INVALID" });
  }
  function indexed(key2, value) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("magua-novel-transfers", 1);
      open.onblocked = open.onerror = () => reject(Error("\u65E0\u6CD5\u6253\u5F00\u7EED\u4F20\u8BB0\u5F55"));
      open.onupgradeneeded = () => open.result.createObjectStore("blocks");
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction("blocks", value === void 0 ? "readonly" : "readwrite");
          const store2 = tx.objectStore("blocks");
          const request = value === void 0 ? store2.get(key2) : value === null ? store2.delete(key2) : store2.put(value, key2);
          tx.oncomplete = () => {
            db.close();
            resolve(request.result);
          };
          tx.onabort = tx.onerror = () => {
            db.close();
            reject(Error("\u65E0\u6CD5\u4FDD\u5B58\u7EED\u4F20\u8BB0\u5F55"));
          };
        } catch (error) {
          db.close();
          reject(error);
        }
      };
    });
  }
  function transferStore(namespace) {
    const memory = /* @__PURE__ */ new Map();
    return async (slot2, value) => {
      if (typeof indexedDB !== "undefined") return indexed(namespace + ":" + slot2, value);
      if (value === void 0) return memory.get(slot2);
      if (value === null) memory.delete(slot2);
      else memory.set(slot2, value);
    };
  }
  async function cached(store2, slot2, value) {
    try {
      return await store2?.(slot2, value);
    } catch {
      return void 0;
    }
  }
  async function clearTransfer(store2) {
    await cached(store2, "pages", null);
    await cached(store2, "up", null);
    await Promise.all(Array.from({ length: maxPages }, (_, i) => cached(store2, "p" + i, null)));
    await clearSeries(store2, 192);
  }
  async function prepareTransfer(context, hashes, prior, expand, pack2) {
    const { rev, post, token, seal, unseal, store: store2, origin } = context;
    const purpose = "novel-transfer-1:" + origin;
    const stamp = await digest([hashes, prior?.data ?? null, expand]);
    const priorCache = await cached(store2, "up");
    let raw, data, index, tag;
    if (priorCache?.proof && typeof priorCache.raw === "string") {
      try {
        const info = await unseal(purpose, rev, priorCache.proof);
        if (info.stamp === stamp && info.tag === await digest(priorCache.raw) && info.head === await digest([priorCache.data, priorCache.index])) {
          raw = priorCache.raw;
          data = priorCache.data;
          index = priorCache.index;
          tag = info.tag;
        }
      } catch {
      }
    }
    if (!raw) {
      const packed = await pack2();
      if (!packed.index) return packed;
      raw = JSON.stringify(packed.parts);
      if (raw.length <= block) return { ...packed, ...expand ? { expand: true } : {} };
      data = packed.data;
      index = packed.index;
      tag = await digest(raw);
      const proof = await seal(purpose, rev, { stamp, tag, head: await digest([data, index]) });
      await cached(store2, "up", { raw, data, index, proof });
    }
    const count = Math.ceil(raw.length / block);
    check2(count <= 38);
    const request = { action: "novelStage", mode: "novel", base: rev - 1, token, tag, count };
    const state = await post(request);
    check2(state?.rev === rev - 1 && Array.isArray(state.slots) && state.slots.length <= count && state.slots.every((n) => Number.isInteger(n) && n >= 0 && n < count));
    const have = new Set(state.slots);
    for (let slot2 = 0; slot2 < count; slot2++) {
      if (have.has(slot2)) continue;
      const chunk = raw.slice(slot2 * block, (slot2 + 1) * block);
      const ack = await post({ ...request, slot: slot2, chunk });
      check2(ack?.rev === rev - 1 && ack.slot === slot2);
    }
    return { data, index, tag, count, ...expand ? { expand: true } : {} };
  }
  async function fetchTransfer(reply, keys2, { post, token, store: store2 }, series) {
    const stamp = await digest([reply.rev, reply.data, keys2]);
    const parts = /* @__PURE__ */ Object.create(null), wanted = new Set(keys2);
    let offset = 0, total = 0, page = 0;
    try {
      do {
        check2(page < maxPages);
        const number = (series?.count ?? 0) + page;
        check2(number < 192);
        const slot2 = (series ? "r" : "p") + number;
        const entry = await cached(store2, slot2);
        const hit = entry?.stamp === stamp;
        const part2 = hit ? entry.part : await post({ action: "novelRead", mode: "novel", base: reply.rev, token, keys: keys2, offset });
        check2(part2?.rev === reply.rev && part2.offset === offset && Number.isSafeInteger(part2.total) && part2.total > offset && part2.total <= maxPages * block && (!total || total === part2.total) && Array.isArray(part2.rows) && part2.rows.length <= keys2.length);
        total = part2.total;
        let width = 0;
        for (const row of part2.rows) {
          check2(Array.isArray(row) && row.length === 2 && wanted.has(row[0]) && typeof row[1] === "string");
          const [key2, value] = row;
          width += value.length;
          check2(width <= block);
          parts[key2] = (parts[key2] || "") + value;
        }
        check2(width === Math.min(block, total - offset));
        if (!hit) await cached(store2, slot2, { stamp, part: part2 });
        offset += width;
        page++;
      } while (offset < total);
      for (const key2 of keys2) check2(typeof parts[key2] === "string" && await digest(parts[key2]) === key2);
      if (series) {
        series.count += page;
        return parts;
      }
      await confirm(reply, post, token);
    } catch (error) {
      if (error?.code === "NOVEL_TRANSFER_INVALID") await clearTransfer(store2);
      throw error;
    }
    await Promise.all(Array.from({ length: page }, (_, i) => cached(store2, "p" + i, null)));
    return parts;
  }
  async function confirm(reply, post, token) {
    const state = await post({ action: "syncNovel", mode: "novel", base: reply.rev, token });
    check2(state?.rev === reply.rev && !state.data);
  }
  async function clearSeries(store2, count) {
    for (let start = 0; start < count; start += 8) {
      await Promise.all(Array.from({ length: Math.min(8, count - start) }, (_, i) => cached(store2, "r" + (start + i), null)));
    }
  }
  async function finishSeries(reply, { post, token, store: store2 }, series) {
    await confirm(reply, post, token);
    await clearSeries(store2, series.count);
  }
  async function chapterWriter(context, hashes, previousIdentity) {
    const { rev, seal, unseal, store: store2, origin, post, token } = context;
    const purpose = "novel-batches-1:" + origin;
    const stamp = await digest(hashes);
    const saved = await cached(store2, "pages");
    const completed = /* @__PURE__ */ new Map();
    if (typeof saved === "string") {
      let proof;
      try {
        proof = await unseal(purpose, rev, saved);
      } catch {
      }
      if (Array.isArray(proof?.refs) && (proof.stamp === stamp || previousIdentity && proof.stamp === await digest(previousIdentity()))) {
        const state = await post({ action: "novelHave", mode: "novel", token, base: rev - 1 });
        check2(state?.rev === rev - 1 && Array.isArray(state.keys) && state.keys.length <= 16384);
        const have = new Set(state.keys);
        for (const [id, ref] of proof.refs) if (have.has(ref.key)) completed.set(id, ref);
      }
    }
    let batch = [], width = 0;
    async function flush() {
      if (!batch.length) return;
      const parts = batch.map(({ ref, cipher }) => [ref.key, cipher]);
      const body = { action: "novelPut", mode: "novel", token, base: rev - 1 };
      if (width > block) {
        check2(batch.length === 1);
        const { ref } = batch[0];
        const packet = await prepareTransfer(
          { ...context, origin: purpose },
          [stamp, ref.id],
          null,
          false,
          async () => ({ parts, index: "chapter", data: ref.key })
        );
        ref.key = packet.data;
        if (packet.tag) {
          body.tag = packet.tag;
          body.count = packet.count;
        } else body.parts = parts;
      } else body.parts = parts;
      const refs = [...completed, ...batch.map(({ ref }) => [ref.id, ref])];
      await cached(store2, "pages", await seal(purpose, rev, { stamp, refs }));
      const result = await post(body);
      check2(result?.rev === rev - 1);
      for (const { ref } of batch) completed.set(ref.id, ref);
      batch = [];
      width = 0;
    }
    return {
      prior: (id) => completed.get(id),
      async add(ref, cipher) {
        const n = cipher.length + 64;
        if (width + n > block) await flush();
        batch.push({ ref, cipher });
        width += n;
        if (width >= block) await flush();
      },
      flush
    };
  }

  // ../../../../companion/account/chapters.mjs
  var limit = 8 * 1024 * 1024;
  var slot = (book, id) => "novel-chapter-1:" + book + ":" + id;
  var catalog = "novel-index-1";
  var idPattern = /^[a-f0-9]{32}$/;
  var hashPattern = /^[A-Za-z0-9+/]{43}=$/;
  function requireValue(ok) {
    if (!ok) throw Object.assign(Error("\u7AE0\u8282\u540C\u6B65\u6821\u9A8C\u5931\u8D25\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u7A3F\u4EF6"), { code: "NOVEL_PART_INVALID" });
  }
  function checkNovelSize(value, large = false, pages = false, reuse, usage) {
    const header = { ...value, books: value.books.map((book) => ({ ...book, units: [] })) };
    let size = bytes(JSON.stringify(header)).length;
    let storage2 = 0;
    for (const book of value.books) {
      size += Math.max(0, book.units.length - 1);
      for (const unit of book.units) {
        const n = unit.text === null ? reuse?.[unit.id]?.bytes : bytes(JSON.stringify(unit)).length;
        requireValue(Number.isSafeInteger(n) && n > 0);
        size += n;
        storage2 += 4 * Math.ceil((n + 28) / 3);
        if (pages && (n > 3 * limit || storage2 > 128 * 1024 * 1024))
          throw Object.assign(Error("\u5355\u7AE0\u6216\u8D26\u53F7\u5B58\u50A8\u8D85\u8FC7\u9650\u5236\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u7A3F\u4EF6"), { code: "NOVEL_SHELF_LIMIT" });
      }
    }
    if (usage) usage.bytes = size;
    if (pages && size > 3 * limit) return "paged";
    if (size > (large ? 3 * limit : limit))
      throw Object.assign(Error("\u4E66\u67B6\u8D85\u8FC7\u5927\u5C0F\u9650\u5236\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u7A3F\u4EF6"), { code: "NOVEL_SHELF_LIMIT" });
    return size > limit;
  }
  function addId(ids, id) {
    requireValue(typeof id === "string" && idPattern.test(id) && !ids.has(id));
    ids.add(id);
  }
  var head = "novel-position-1";
  var signature = (books, hashes) => digest(books.map((b) => [b.id, b.title, b.units.map((u) => [u.id, hashes[u.id]])]));
  async function readHead(reply, unseal) {
    requireValue(reply.novelSync === 2 && typeof reply.data === "string" && reply.data.length <= 3e6);
    const info = await unseal(head, reply.rev, reply.data);
    requireValue(info?.mode === "novel" && hashPattern.test(info.signature) && hashPattern.test(info.catalog));
    requireValue(Number.isSafeInteger(info.since) && info.since > 0 && info.since <= reply.rev);
    requireValue(Array.isArray(info.current) && info.current.length <= 8192);
    return info;
  }
  async function retainsUpload(reply, unseal, since, catalogs) {
    if (!catalogs.length || reply.novelSync !== 2 || reply.rev <= since) return false;
    const head2 = await readHead(reply, unseal);
    return head2.since === since && catalogs.includes(head2.catalog);
  }
  function withPosition(books, info) {
    requireValue(info.current.length === books.length);
    const resumed = books.map((book, i) => {
      const current = info.current[i];
      requireValue(book.units.some((u) => u.id === current));
      return { ...book, current };
    });
    return { mode: "novel", books: resumed, resume: info.resume };
  }
  async function readIndex(reply, info, { post, token, unseal }) {
    let cipher = reply.index;
    if (!cipher) {
      const full = await post({ action: "syncNovel", mode: "novel", base: 0, token });
      requireValue(full.rev === reply.rev && full.data === reply.data);
      cipher = full.index;
    }
    requireValue(typeof cipher === "string" && cipher.length <= 3e6 && await digest(cipher) === info.catalog);
    const index = await unseal(catalog, info.since, cipher);
    requireValue(index?.mode === "novel" && Array.isArray(index.books));
    const ids = /* @__PURE__ */ new Set(), refs = /* @__PURE__ */ new Set(), hashes = /* @__PURE__ */ Object.create(null);
    for (const book of index.books) {
      addId(ids, book?.id);
      requireValue(typeof book.title === "string" && Array.isArray(book.units) && book.units.length);
      for (const unit of book.units) {
        addId(ids, unit?.id);
        requireValue(typeof unit.key === "string" && hashPattern.test(unit.key) && !refs.has(unit.key));
        requireValue(Number.isSafeInteger(unit.rev) && unit.rev >= 1 && unit.rev <= info.since);
        requireValue(typeof unit.hash === "string" && hashPattern.test(unit.hash));
        if (unit.spans !== void 0) {
          requireValue(reply.paged === 1 && Array.isArray(unit.spans) && unit.spans.length > 0 && unit.spans.length <= 1024);
          let length = 0;
          for (const part2 of unit.spans) {
            requireValue(typeof part2?.hash === "string" && hashPattern.test(part2.hash) && typeof part2.key === "string" && hashPattern.test(part2.key) && !refs.has(part2.key) && part2.key !== unit.key && Number.isSafeInteger(part2.rev) && part2.rev >= 1 && part2.rev <= unit.rev && Number.isSafeInteger(part2.length) && part2.length >= 1 && part2.length <= 131073 && Number.isSafeInteger(part2.size) && part2.size > 0 && part2.size <= 2 * 1024 * 1024);
            length += part2.length;
            refs.add(part2.key);
          }
          requireValue(length <= 3 * limit);
        }
        refs.add(unit.key);
        hashes[unit.id] = unit.hash;
        requireValue(refs.size <= 8192);
      }
    }
    requireValue(await signature(index.books, hashes) === info.signature);
    return index;
  }
  async function splitText(text, prior, hashOf) {
    const width = 131072;
    const left = [], right = [];
    let start = 0, end = text.length;
    const match = async (ref, at) => {
      const value = text.slice(at, at + ref.length);
      if (await hashOf(value) !== ref.hash) return;
      return { hash: ref.hash, length: ref.length, value };
    };
    if (prior && prior.length < 1024) {
      let i = 0, j = prior.length;
      while (i < j && prior[i].length <= end - start) {
        const item = await match(prior[i], start);
        if (!item) break;
        left.push(item);
        start += item.length;
        i++;
      }
      while (j > i && prior[j - 1].length <= end - start) {
        const item = await match(prior[j - 1], end - prior[j - 1].length);
        if (!item) break;
        right.push(item);
        end -= item.length;
        j--;
      }
    }
    if (start < end && left.length && left.at(-1).length < width / 2) start -= left.pop().length;
    if (start < end && right.length && right.at(-1).length < width / 2) end += right.pop().length;
    while (start < end) {
      let next = Math.min(start + width, end);
      if (next < end && /[\ud800-\udbff]/.test(text[next - 1])) next++;
      const value = text.slice(start, next);
      left.push({ value, length: value.length, hash: await hashOf(value) });
      start = next;
    }
    return left.concat(right.reverse());
  }
  var blockSlot = (book, id) => slot(book, id) + ":piece";
  var payloads = (ref) => [ref, ...ref.spans ?? []];
  async function sealSpans(book, unit, old, writer, { seal, rev }) {
    const pieces = await splitText(unit.text, old, digest);
    const available = /* @__PURE__ */ new Map();
    for (const ref of old ?? []) {
      if (!available.has(ref.hash)) available.set(ref.hash, []);
      available.get(ref.hash).push(ref);
    }
    const result = [];
    for (const [i, { hash, length, value }] of pieces.entries()) {
      const match = available.get(hash)?.pop();
      if (match) {
        requireValue(match.length === length);
        result.push(match);
        continue;
      }
      const id = unit.id + ":" + i;
      let ref = writer.prior(id);
      if (ref) {
        requireValue(ref.hash === hash && ref.length === length && ref.rev === rev);
      } else {
        const cipher = await seal(blockSlot(book.id, unit.id), rev, value);
        ref = { id, rev, hash, length, size: cipher.length, key: await digest(cipher) };
        await writer.add(ref, cipher);
      }
      result.push({ hash, length, key: ref.key, rev: ref.rev, size: ref.size });
    }
    return result;
  }
  async function reuseSpans(ref, local2) {
    const reused = /* @__PURE__ */ new Map();
    if (!ref.spans || typeof local2 !== "string") return reused;
    const candidate = await splitText(local2, ref.spans, digest);
    const byHash = new Map(candidate.map((p) => [p.hash, p.value]));
    for (const span of ref.spans) {
      const value = byHash.get(span.hash);
      if (value?.length === span.length) reused.set(span.key, value);
    }
    return reused;
  }
  function byId(books) {
    const found = /* @__PURE__ */ new Map();
    for (const book of books) for (const unit of book.units) found.set(unit.id, { book: book.id, unit });
    return found;
  }
  async function packChapters(local2, hashes, prior, context) {
    const { rev, seal, unseal } = context;
    let before;
    if (rev > 1) {
      requireValue(prior?.rev === rev - 1);
      if (prior.novelSync === 1) {
        const old = byId(context.legacy.books), now = byId(local2.books);
        for (const [id, ref] of old) requireValue(now.get(id)?.book === ref.book);
      } else before = await readHead(prior, unseal);
    }
    const stamp = await signature(local2.books, hashes);
    const current = local2.books.map((b) => b.current);
    const view = { mode: "novel", signature: stamp, current, resume: local2.resume };
    if (context.pages) view.bytes = context.bytes;
    if (before?.signature === stamp) {
      withPosition(local2.books, view);
      const data2 = await seal(head, rev, { ...view, since: before.since, catalog: before.catalog });
      return { data: data2, parts: [] };
    }
    const previous = before ? byId((await readIndex(prior, before, context)).books) : /* @__PURE__ */ new Map();
    const paged = context.paged;
    const legacyIdentity = () => [...context.delta ? [1] : [], hashes, local2.books.map((b) => [b.id, b.units.map((u) => u.id)])];
    const writer = paged ? await chapterWriter(
      context,
      context.delta ? ["pieces-v2", stamp] : legacyIdentity(),
      context.delta ? legacyIdentity : void 0
    ) : null;
    let unitCount = 0;
    const ids = /* @__PURE__ */ new Set(), books = [], parts = [];
    for (const book of local2.books) {
      addId(ids, book.id);
      requireValue(typeof book.title === "string" && book.units.some((u) => u.id === book.current));
      const units = [];
      for (const unit of book.units) {
        addId(ids, unit.id);
        requireValue(++unitCount <= 8192 && [unit.name, unit.notes].every((x) => typeof x === "string") && (typeof unit.text === "string" || unit.text === null && context.reuse?.[unit.id]) && Number.isSafeInteger(unit.revision) && unit.revision > 0);
        const old = previous.get(unit.id);
        const hash = hashes[unit.id];
        if (old?.book === book.id && old.unit.hash === hash) {
          units.push(old.unit);
          parts.push([old.unit.key]);
        } else {
          requireValue(typeof unit.text === "string");
          const spans = writer && context.delta && unit.text.length >= 262144 ? await sealSpans(book, unit, old?.unit.spans, writer, context) : null;
          let ref = writer?.prior(unit.id);
          if (!ref) {
            const cipher = await seal(slot(book.id, unit.id), rev, spans ? { ...unit, text: null } : unit);
            const key2 = await digest(cipher);
            ref = { id: unit.id, hash, rev, key: key2 };
            if (writer) {
              ref.size = cipher.length;
              await writer.add(ref, cipher);
            } else parts.push([key2, cipher]);
          }
          requireValue(ref.hash === hash && ref.rev === rev);
          units.push(spans ? { ...ref, spans } : ref);
        }
        if (old) requireValue(old.book === book.id);
        previous.delete(unit.id);
      }
      books.push({ id: book.id, title: book.title, units });
    }
    requireValue(!previous.size);
    if (writer) await writer.flush();
    const index = await seal(catalog, rev, { mode: "novel", books });
    const data = await seal(head, rev, { ...view, since: rev, catalog: await digest(index) });
    if (writer) {
      const refs = books.flatMap((b) => b.units);
      const parts2 = refs.flatMap((u) => payloads(u).map((p) => [p.key]));
      if (index.length > 3e6 || parts2.length > 8192)
        throw Object.assign(Error("\u5206\u5757\u76EE\u5F55\u8D85\u8FC7\u9650\u5236\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u7A3F\u4EF6"), { code: "NOVEL_SHELF_LIMIT" });
      return { data, index, parts: parts2, paged: true, ...refs.some((u) => u.spans) ? { pieces: true } : {} };
    }
    return { data, index, parts };
  }
  async function* download(reply, missing, context) {
    const series = { count: 0 };
    let batch = [], size = 0;
    for (const ref of missing) {
      const n = ref.size ?? reply.sizes?.[ref.key] ?? 36 * 1024 * 1024;
      requireValue(Number.isSafeInteger(n) && n > 0 && n <= 36 * 1024 * 1024);
      if (batch.length && size + n > 4 * 1024 * 1024) {
        yield await fetchTransfer(reply, batch, context, series);
        batch = [];
        size = 0;
      }
      batch.push(ref.key);
      size += n;
    }
    if (batch.length) yield await fetchTransfer(reply, batch, context, series);
    await finishSeries(reply, context, series);
  }
  async function decodeUnit(book, ref, take, unseal, reused) {
    const cipher = await take(ref);
    requireValue(typeof cipher === "string" && await digest(cipher) === ref.key);
    const unit = await unseal(slot(book.id, ref.id), ref.rev, cipher);
    if (ref.spans) {
      requireValue(unit?.id === ref.id && unit.text === null);
      const text = [];
      let used = 0;
      for (const part2 of ref.spans) {
        let value = reused?.get(part2.key);
        if (value === void 0) {
          const body = await take(part2);
          requireValue(typeof body === "string" && body.length === part2.size && await digest(body) === part2.key);
          value = await unseal(blockSlot(book.id, ref.id), part2.rev, body);
          requireValue(typeof value === "string" && value.length === part2.length && await digest(value) === part2.hash);
        }
        used += bytes(value).length;
        requireValue(used <= 3 * limit);
        text.push(value);
      }
      unit.text = text.join("");
    }
    requireValue(unit?.id === ref.id && await digest(unit) === ref.hash && [unit.text, unit.name, unit.notes].every((x) => typeof x === "string") && Number.isSafeInteger(unit.revision) && unit.revision > 0);
    return unit;
  }
  async function openNovel(context) {
    const { post, token, unseal } = context;
    const reply = await post({ action: "syncNovel", mode: "novel", base: 0, token });
    if (!reply.rev) return null;
    if (reply.novelSync !== 2) throw Error("\u4E66\u67B6\u5C1A\u672A\u5206\u7AE0\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
    const info = await readHead(reply, unseal);
    const index = await readIndex(reply, info, context);
    const books = withPosition(index.books, info).books;
    const lookup = byId(books);
    return { rev: reply.rev, resume: info.resume, books: books.map(({ id, title, current, units }) => ({
      id,
      title,
      current,
      chapters: units.map((u) => u.id)
    })), async read(bookId, chapterId) {
      const found = lookup.get(chapterId);
      requireValue(found?.book === bookId && found);
      const ref = found.unit;
      let parts;
      if (reply.large === 1) parts = await fetchTransfer(reply, payloads(ref).map((p) => p.key), context);
      else {
        const result = await post({ action: "novelParts", mode: "novel", base: reply.rev, token, keys: [ref.key] });
        requireValue(result.rev === reply.rev);
        parts = result.parts;
      }
      return decodeUnit({ id: bookId }, ref, (p) => parts[p.key], unseal);
    } };
  }
  async function unpackChapters(reply, local2, hashes, { post, token, unseal, store: store2, large, pages, reuse, maxBytes }) {
    const info = await readHead(reply, unseal);
    if (maxBytes && info.bytes > maxBytes)
      throw Object.assign(Error("\u6B64\u4E66\u67B6\u8D85\u51FA\u8BBE\u5907\u7A7A\u95F4\uFF0C\u53EF\u6309\u7AE0\u9605\u8BFB"), { code: "NOVEL_DEVICE_LIMIT" });
    if (await signature(local2.books, hashes) === info.signature) {
      const same2 = withPosition(local2.books, info);
      checkNovelSize(same2, large, pages, reuse);
      return same2;
    }
    const index = await readIndex(reply, info, { post, token, unseal });
    if (reuse) {
      const cloud = byId(index.books);
      const need = Object.keys(reuse).filter((id) => cloud.get(id)?.unit.hash !== hashes[id] || cloud.get(id)?.book !== reuse[id].book);
      if (need.length) throw Object.assign(Error("\u7AE0\u8282\u6709\u66F4\u65B0"), { code: "NOVEL_LOAD", need });
    }
    const candidates = byId(local2.books);
    const missing = [], reused = /* @__PURE__ */ new Map();
    for (const b of index.books) for (const u of b.units) {
      const local3 = candidates.get(u.id);
      if (local3?.book === b.id && hashes[u.id] === u.hash) continue;
      const available = await reuseSpans(u, local3?.book === b.id ? local3.unit.text : null);
      if (u.spans) reused.set(u.id, available);
      for (const part2 of payloads(u)) if (!available.has(part2.key)) missing.push(part2);
    }
    let parts = /* @__PURE__ */ Object.create(null);
    let batches;
    if (missing.length && reply.paged === 1) {
      requireValue(pages);
      batches = download(reply, missing, { post, token, store: store2 });
    } else if (missing.length && reply.large === 1) {
      requireValue(large);
      parts = await fetchTransfer(reply, missing.map((u) => u.key), { post, token, store: store2 });
    } else if (missing.length) {
      const result = await post({ action: "novelParts", mode: "novel", base: reply.rev, token, keys: missing.map((u) => u.key) });
      requireValue(result?.rev === reply.rev && result.parts && typeof result.parts === "object" && Object.keys(result.parts).length === missing.length);
      parts = result.parts;
    }
    const books = [];
    for (const book of index.books) {
      const units = [];
      for (const ref of book.units) {
        let unit;
        if (candidates.get(ref.id)?.book === book.id && hashes[ref.id] === ref.hash) {
          unit = candidates.get(ref.id).unit;
        } else {
          const take = async (part2) => {
            if (batches && !Object.hasOwn(parts, part2.key)) parts = (await batches.next()).value;
            const cipher = parts?.[part2.key];
            requireValue(typeof cipher === "string");
            delete parts[part2.key];
            return cipher;
          };
          unit = await decodeUnit(book, ref, take, unseal, reused.get(ref.id));
          reused.delete(ref.id);
        }
        units.push(unit);
      }
      books.push({ id: book.id, title: book.title, units });
    }
    if (batches) requireValue((await batches.next()).done);
    const shelf = withPosition(books, info);
    checkNovelSize(shelf, large, pages, reuse);
    return shelf;
  }

  // ../../../../companion/account/sync.mjs
  init_home39();
  var roleplaySync = 2;
  var differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  function checkWithdrawals(previous, hashes) {
    const keys2 = Object.keys(previous);
    if (!keys2.length) return true;
    return keys2.some((key2) => {
      if (key2.endsWith(":forgotten")) return previous[key2] !== hashes[key2];
      return /^[a-f0-9]{32}$/.test(key2) && !previous[key2 + ":bg"];
    });
  }
  function continues(local2, remote, base, hashes, other) {
    if (local2.mode === "novel") {
      const units = new Map(local2.books.flatMap((book) => book.units.map((u) => [u.id, u])));
      for (const book of remote.books) for (const prior of book.units) {
        const here = units.get(prior.id);
        if (!here) return false;
        if (here.text !== prior.text && other[prior.id + ":text"] !== base[prior.id + ":text"] && (here.revision <= prior.revision || hashes[prior.id + ":text"] === base[prior.id + ":text"])) return false;
      }
      return true;
    }
    const rooms = new Map(local2.rooms.map((room) => [room.rid, room.value.messages]));
    return remote.rooms.every((room) => {
      const recent = rooms.get(room.rid);
      return recent && room.value.messages.every((m, i) => !differs(m, recent[i]));
    });
  }
  var validTags = (tags) => Array.isArray(tags) && tags.length <= 5 && tags.every((t) => typeof t === "string" && /^[a-zA-Z0-9+/]{43}=$/.test(t));
  async function previousUploads(journal, purpose, base, unseal) {
    const value = await journal.load();
    if (typeof value !== "string" || !value.length || value.length > 2048) return;
    try {
      const prior = await unseal(purpose, base.rev + 1, value);
      if (prior?.baseline !== await digest(base.hashes) || !validTags(prior.tags) || !validTags(prior.catalogs ?? [])) return;
      return prior;
    } catch {
      return;
    }
  }
  async function syncShelf(db, makeId, { post, token, seal, unseal, attempts = /* @__PURE__ */ new Map(), journal, origin, chapters = false, large = false, pages = false, store: store2 }) {
    const mode = db.mode;
    const chat = mode === "roleplay";
    const friends = chat ? recoverFriends(db.friends).state : db.friends;
    const repaired = friends !== db.friends;
    const source = repaired ? { ...db, friends } : db;
    const local2 = project(source), base = db.online || { rev: 0, hashes: {} };
    const split = mode === "novel" && chapters;
    const reuse = mode === "novel" && pages ? db.reuse : void 0;
    const usage = {};
    const expand = mode === "novel" && checkNovelSize(local2, split && large, split && pages, reuse, usage);
    const hashes = await fingerprints(local2, reuse);
    const dirty = differs(hashes, base.hashes);
    const purpose = "upload-proof-v1:" + mode + ":" + origin;
    const sent = attempts.get(mode);
    const inspect = journal?.inbound === "inspect";
    const prior = journal ? dirty || inspect ? await previousUploads(journal, purpose, base, unseal) : null : sent?.base === base.rev ? sent : null;
    if (inspect && prior?.inbound === 1)
      throw Object.assign(Error("\u8BF7\u5148\u6838\u5BF9\u672C\u673A\u5B58\u7A3F"), { code: "COMMIT_UNCONFIRMED" });
    const tags = [...prior?.tags ?? []], catalogs = [...prior?.catalogs ?? []];
    let action = chat ? "syncRoleplay" : "sync";
    if (split) action = "syncNovel";
    const body = { action, token, mode, base: base.rev };
    let reply, priorIndex, legacy;
    if (split && dirty) {
      const probe2 = await post({ ...body, inspect: true });
      if (!Number.isSafeInteger(probe2.rev) || probe2.rev < base.rev) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
      if (probe2.rev === base.rev) {
        priorIndex = probe2;
        if (reuse && probe2.novelSync !== 2) return { need: Object.keys(reuse) };
        if (probe2.rev > 0 && probe2.novelSync === 1) {
          const previous = await unseal(mode, probe2.rev, probe2.data);
          legacy = project(restore(db, previous, makeId, false));
          const prior2 = await fingerprints(legacy);
          if (Object.keys(prior2).some((k) => prior2[k] !== base.hashes[k]))
            throw Error("\u65E7\u4E66\u67B6\u7248\u672C\u4E0E\u672C\u673A\u8BB0\u5F55\u4E0D\u7B26\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
        }
      } else {
        if (!probe2.data) throw Error("\u7AE0\u8282\u6E05\u5355\u7F3A\u5931\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
        reply = probe2;
      }
    }
    if (chat && dirty && base.rev > 0 && checkWithdrawals(base.hashes, hashes)) {
      const prior2 = await post({ action, token, mode, base: 0 });
      if (!Number.isSafeInteger(prior2.rev) || prior2.rev < base.rev || !prior2.data) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
      if (prior2.rev === base.rev) {
        const saved = await unseal(mode, prior2.rev, prior2.data);
        const previous = project(restore(db, saved, makeId, false));
        if (preserveWithdrawals(local2, previous)) {
          const next2 = restore(db, local2, makeId);
          const retry2 = differs(await fingerprints(project(next2)), base.hashes);
          return { next: next2, updated: true, conflict: false, retry: retry2 };
        }
      } else reply = prior2;
    }
    if (!reply && !split && dirty && (tags.length || prior?.inbound === 1)) {
      const probe2 = await post(body);
      if (probe2.data) reply = probe2;
      else if (probe2.rev !== base.rev) throw Error("\u670D\u52A1\u8FD4\u56DE\u7248\u672C\u9519\u8BEF");
    }
    if (!reply) {
      if (dirty) {
        if (split) {
          const delta = pages && priorIndex?.delta === 1;
          const paged = expand === "paged" || priorIndex?.paged === 1 || delta && local2.books.some((b) => b.units.some((u) => u.text?.length >= 262144));
          const context = { post, token, seal, unseal, legacy, origin, store: store2, rev: base.rev + 1, paged, pages, delta, reuse, bytes: usage.bytes };
          const pack2 = () => packChapters(local2, hashes, priorIndex, context);
          Object.assign(body, large && !paged ? await prepareTransfer(context, hashes, priorIndex, expand, pack2) : await pack2());
        } else body.data = await seal(mode, base.rev + 1, local2);
        tags.push(await digest(body.data));
        if (tags.length > 5) tags.shift();
        if (split && body.index) {
          catalogs.push(await digest(body.index));
          if (catalogs.length > 5) catalogs.shift();
        }
        if (journal) {
          const checkpoint = await seal(purpose, base.rev + 1, { baseline: await digest(base.hashes), tags, ...catalogs.length ? { catalogs } : {} });
          await journal.save(checkpoint);
        } else attempts.set(mode, { base: base.rev, tags, catalogs });
      }
      reply = await post(body);
    }
    if (!reply.data) {
      if (reply.rev !== base.rev + (dirty ? 1 : 0)) throw Error("\u670D\u52A1\u8FD4\u56DE\u7248\u672C\u9519\u8BEF");
      if (!dirty) return repaired ? { next: source, conflict: false, updated: true } : null;
      if (body.paged) {
        try {
          await store2?.("pages", null);
          await store2?.("up", null);
        } catch {
        }
      }
      if (large && body.tag) {
        try {
          await store2?.("up", null);
        } catch {
        }
      }
      const next2 = restore(db, local2, makeId, true, reuse);
      next2.online = { rev: reply.rev, hashes };
      return { next: next2, conflict: false, updated: repaired };
    }
    if (!Number.isSafeInteger(reply.rev) || reply.rev <= base.rev) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
    if (reuse && reply.novelSync !== 2) return { need: Object.keys(reuse) };
    const cloud = split && reply.novelSync === 2 ? await unpackChapters(reply, local2, hashes, { post, token, unseal, large, pages, store: store2, reuse, maxBytes: journal?.maxBytes }) : await unseal(mode, reply.rev, reply.data);
    const remote = project(restore(db, cloud, makeId, false, reuse));
    if (split && large) {
      try {
        await store2?.("up", null);
      } catch {
      }
    }
    const other = await fingerprints(remote, reuse);
    const ours = dirty && reply.rev === base.rev + 1 && tags.length > 0 && tags.includes(await digest(reply.data));
    const moved = dirty && split && await retainsUpload(reply, unseal, base.rev + 1, catalogs);
    let ancestor = base.hashes;
    if ((ours || moved) && continues(local2, remote, base.hashes, hashes, other)) {
      if (ours) ancestor = other;
      else {
        ancestor = { ...base.hashes };
        for (const book of remote.books) for (const unit of book.units) {
          for (const key2 of [unit.id, unit.id + ":name", unit.id + ":text", unit.id + ":notes"]) ancestor[key2] = other[key2];
        }
      }
    }
    const merged = merge(local2, remote, ancestor, hashes, other, makeId);
    if (mode === "novel") checkNovelSize(merged.value, large, pages, reuse);
    const next = restore(db, merged.value, makeId, true, reuse);
    next.online = { rev: reply.rev, hashes: other };
    const retry = differs(await fingerprints(project(next), reuse), other);
    if ((inspect || journal?.inbound === "resume") && (!(ours || moved) || merged.conflict) && (!journal.canRead || journal.canRead())) {
      const checkpoint = await seal(purpose, base.rev + 1, {
        baseline: await digest(base.hashes),
        tags,
        ...catalogs.length ? { catalogs } : {},
        inbound: 1
      });
      await journal.save(checkpoint);
    }
    return { next, updated: true, conflict: merged.conflict, retry };
  }

  // ../../../../companion/account/ticket.mjs
  init_home39();
  function store(key2, record, expectedCipher) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("magua-local-unlock", 1);
      let stopped = false;
      open.onblocked = open.onerror = () => {
        stopped = true;
        reject(Error("\u8BF7\u68C0\u67E5\u672C\u673A\u5B58\u50A8\u6743\u9650"));
      };
      open.onupgradeneeded = () => open.result.createObjectStore("tickets");
      open.onsuccess = () => {
        const db = open.result;
        if (stopped) {
          db.close();
          return;
        }
        try {
          const tx = db.transaction("tickets", record === void 0 ? "readonly" : "readwrite");
          const bag = tx.objectStore("tickets");
          const conditional = record === null && expectedCipher !== void 0;
          const request = record === void 0 || conditional ? bag.get(key2) : record === null ? bag.delete(key2) : bag.put(record, key2);
          if (conditional) request.onsuccess = () => {
            if (request.result?.cipher === expectedCipher) bag.delete(key2);
          };
          tx.oncomplete = () => {
            db.close();
            resolve(conditional ? request.result?.cipher === expectedCipher : request.result);
          };
          tx.onabort = tx.onerror = () => {
            db.close();
            reject(Error("\u672C\u673A\u89E3\u9501\u8BBE\u7F6E\u672A\u4FDD\u5B58"));
          };
        } catch (e) {
          db.close();
          reject(e);
        }
      };
    });
  }
  var localTicket = typeof indexedDB === "undefined" ? null : store;

  // ../../../../companion/account/client.mjs
  var pack = (mode, rev, uid) => bytes(JSON.stringify(["magua-1", uid, mode, rev]));
  async function availability(url) {
    const response = await fetch2(url, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "availability" }),
      signal: AbortSignal.timeout(5500)
    });
    if (!response.ok) throw Error("\u8D26\u53F7\u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528");
    const reply = await response.json();
    if (reply?.protocol !== "magua-account-v1" || typeof reply.signup !== "boolean") throw Error("\u8D26\u53F7\u670D\u52A1\u7248\u672C\u4E0D\u7B26");
    return { signup: reply.signup };
  }
  async function login(url, name, password, register = false, { offline = false, remember = false, expectedUid, confirmRegistration, cache = localTicket } = {}) {
    let expired2 = false, large = false, pages = false;
    let ownCipher;
    const discardShortcut = async () => {
      if (!cache) return;
      if (cache !== localTicket) return cache(accountKey, null);
      return ownCipher ? cache(accountKey, null, ownCipher) : false;
    };
    const attempts = /* @__PURE__ */ new Map();
    const reauth = () => Object.assign(Error("\u8D26\u53F7\u767B\u5F55\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55"), { code: "ACCOUNT_REAUTH_REQUIRED" });
    const interrupted2 = () => Object.assign(Error("\u540C\u6B65\u8FDE\u63A5\u4E2D\u65AD\uFF0C\u672C\u673A\u5185\u5BB9\u5DF2\u4FDD\u7559"), { code: "SYNC_INTERRUPTED" });
    function readOnly(fields2) {
      if (!fields2.token || !Number.isSafeInteger(fields2.base) || fields2.base < 0) return false;
      if (fields2.mode === "roleplay") return fields2.action === "syncRoleplay" && Object.keys(fields2).every((k) => ["action", "token", "mode", "base"].includes(k));
      if (fields2.mode !== "novel") return false;
      const keys2 = ["token", "action", "mode", "base", "large", "pages", "delta"];
      switch (fields2.action) {
        case "syncNovel":
          if (fields2.inspect !== void 0 && fields2.inspect !== true) return false;
          keys2.push("inspect");
          break;
        case "novelHave":
          break;
        case "novelRead":
        case "novelParts":
          if (!Array.isArray(fields2.keys) || !fields2.keys.length || !fields2.keys.every((k) => typeof k === "string" && k.length > 0)) return false;
          keys2.push("keys");
          if (fields2.action === "novelRead") keys2.push("offset");
          break;
        default:
          return false;
      }
      return Object.keys(fields2).every((k) => keys2.includes(k));
    }
    const post = async (fields2, canRead) => {
      if (expired2 && fields2.token) throw reauth();
      const recoverable = fields2.token && (fields2.mode === "novel" || fields2.mode === "roleplay");
      const lost = (error) => {
        if (recoverable && (error instanceof TypeError || error?.name === "TimeoutError")) throw interrupted2();
        throw error;
      };
      const body = JSON.stringify(fields2);
      const signingIn = fields2.action === "login";
      const signal = AbortSignal.timeout(signingIn ? 3e4 : 2e4);
      const loginFailure = (error) => {
        if (signingIn && error?.name === "TimeoutError")
          throw Object.assign(Error("\u767B\u5F55\u8D85\u65F6\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u65B0\u767B\u5F55"), { name: "TimeoutError", code: "LOGIN_TIMEOUT" });
      };
      const send = () => fetch2(url, {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body,
        signal
      });
      let response;
      const read = typeof canRead === "function" && body.length <= 65536 && readOnly(fields2);
      const transient = (e) => e instanceof TypeError || e?.name === "TimeoutError";
      let retried = false;
      const retry = async (error) => {
        if (retried && transient(error)) throw Object.assign(interrupted2(), { code: "READ_UNCONFIRMED" });
        if (!read || !transient(error) || signal.aborted || expired2 || !canRead()) return lost(error);
        retried = true;
        await new Promise((done) => setTimeout(done, 220));
        if (expired2 || !canRead()) throw Object.assign(Error("\u540C\u6B65\u5DF2\u6682\u505C"), { code: "ACCOUNT_CHANGED" });
        if (signal.aborted) throw interrupted2();
        try {
          return await send();
        } catch (next) {
          if (transient(next)) throw Object.assign(interrupted2(), { code: "READ_UNCONFIRMED" });
          throw next;
        }
      };
      try {
        response = await send();
      } catch (error) {
        loginFailure(error);
        if (fields2.action === "register" && error?.name === "TimeoutError" && confirmRegistration?.() === true) {
          return post({ action: "login", name: fields2.name, password: fields2.password });
        }
        response = await retry(error);
      }
      return decode(response);
      async function decode(response2) {
        if (fields2.token && response2.status === 401) {
          expired2 = true;
          attempts.clear();
          if (cache && cache === localTicket) await discardShortcut().catch(() => {
            cacheWarning = true;
          });
          throw reauth();
        }
        if (expired2 && fields2.token) throw reauth();
        if (fields2.mode === "novel" && response2.status === 426 && fields2.action === "syncNovel") {
          const info = await response2.json().catch(() => null);
          if (info?.code === "NOVEL_DELTA_REQUIRED") throw Object.assign(Error("\u8BF7\u66F4\u65B0\u5BA2\u6237\u7AEF\u540E\u767B\u5F55\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u7A3F\u4EF6"), { code: info.code });
          if (info?.code === "NOVEL_PAGES_REQUIRED") throw Object.assign(Error("\u8BF7\u91CD\u65B0\u767B\u5F55\u540E\u6309\u7AE0\u540C\u6B65\uFF0C\u672C\u673A\u7A3F\u4EF6\u5DF2\u4FDD\u7559"), { code: info.code });
          if (info?.code === "NOVEL_LARGE_REQUIRED") throw Object.assign(Error("\u957F\u7BC7\u4E66\u67B6\u5DF2\u6269\u5BB9"), { code: info.code });
        }
        if (fields2.mode === "novel" && response2.status === 426 && fields2.action === "sync") {
          throw Object.assign(Error("\u957F\u7BC7\u540C\u6B65\u7248\u672C\u5DF2\u66F4\u65B0\uFF0C\u672C\u673A\u7A3F\u4EF6\u5DF2\u4FDD\u7559"), { code: "NOVEL_UPGRADE_REQUIRED" });
        }
        if ((fields2.action === "syncNovel" || fields2.action === "novelParts") && [400, 426].includes(response2.status)) {
          throw Object.assign(Error("\u670D\u52A1\u6682\u4E0D\u652F\u6301\u5206\u7AE0\u540C\u6B65\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u7A3F\u4EF6"), { code: "NOVEL_PROTOCOL_UNAVAILABLE" });
        }
        if (fields2.action === "syncRoleplay" && [400, 426].includes(response2.status)) {
          throw Object.assign(Error("\u804A\u5929\u540C\u6B65\u9700\u66F4\u65B0\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u8BB0\u5F55"), { code: "ROLEPLAY_UPGRADE_REQUIRED" });
        }
        if (recoverable && [408, 502, 503, 504].includes(response2.status) && !response2.headers?.has("Retry-After")) throw interrupted2();
        if (!response2.ok) throw Error({ 401: "\u8D26\u53F7\u6216\u5BC6\u7801\u4E0D\u6B63\u786E\uFF0C\u6216\u767B\u5F55\u5DF2\u8FC7\u671F", 403: "\u6CE8\u518C\u6682\u672A\u5F00\u653E", 409: "\u8D26\u53F7\u5DF2\u5B58\u5728\u6216\u4E91\u7AEF\u7248\u672C\u4E0D\u7B26", 413: "\u4E66\u67B6\u8D85\u8FC7\u5927\u5C0F\u9650\u5236", 429: "\u8BF7\u6C42\u8FC7\u591A\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5" }[response2.status] || "\u670D\u52A1\u6682\u4E0D\u53EF\u7528");
        try {
          return await response2.json();
        } catch (error) {
          loginFailure(error);
          if (fields2.mode !== "roleplay") return lost(error);
          return decode(await retry(error));
        }
      }
    };
    name = name.trim().toLowerCase();
    if (!/^[a-z0-9_]{4,32}$/.test(name) || password.length < 12 || password.length > 128) throw Error("\u8D26\u53F7\u9700 4 \u81F3 32 \u4F4D\u82F1\u6587\u3001\u6570\u5B57\u6216\u4E0B\u5212\u7EBF\uFF0C\u5BC6\u7801\u9700 12 \u81F3 128 \u4F4D");
    if (offline && !cache) throw Error("\u6B64\u8BBE\u5907\u672A\u63D0\u4F9B\u79BB\u7EBF\u89E3\u9501\u5B58\u50A8");
    const accountKey = await digest([url, name]);
    const record = offline ? await cache(accountKey) : await post({ action: register ? "register" : "login", name, password });
    if (!record && offline) throw Error("\u8FD9\u53F0\u8BBE\u5907\u5C1A\u672A\u5F00\u542F\u79BB\u7EBF\u89E3\u9501\uFF0C\u8BF7\u8054\u7F51\u767B\u5F55\u540E\u52FE\u9009");
    const { uid, salt } = record;
    if (expectedUid !== void 0 && uid !== expectedUid) throw Error("\u8D26\u53F7\u4E0D\u7B26\uFF0C\u8BF7\u4FDD\u7559\u672C\u673A\u8D44\u6599\u5E76\u68C0\u67E5\u767B\u5F55\u8D26\u53F7");
    if (!/^[a-f0-9-]{36}$/.test(uid) || typeof salt !== "string" || salt.length !== 43) throw Error("\u65E0\u6CD5\u9A8C\u8BC1\u670D\u52A1");
    const material = await crypto.subtle.importKey("raw", bytes(password), "PBKDF2", false, ["deriveKey"]);
    password = "";
    const key2 = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes("magua-shelf-1:" + salt), iterations: 6e5 }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    async function seal(mode, rev, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: pack(mode, rev, uid) }, key2, bytes(JSON.stringify(value)));
      return encode(iv) + encode(new Uint8Array(cipher));
    }
    async function unseal(mode, rev, value) {
      const encoded = atob(value);
      const data = new Uint8Array(encoded.length);
      for (let i = 0; i < data.length; i++) data[i] = encoded.charCodeAt(i);
      const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: pack(mode, rev, uid) }, key2, data.slice(12));
      return JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(raw));
    }
    let ticket = record.token, capabilities = record;
    let cacheWarning = false;
    if (offline) {
      try {
        const opened = await unseal("ticket:" + accountKey, 1, record.cipher);
        if (!(opened.expires > Date.now())) throw Error();
        ownCipher = record.cipher;
        ticket = opened.token;
        if (opened.novelSync === 2) capabilities = opened;
      } catch {
        throw Error("\u65E0\u6CD5\u79BB\u7EBF\u89E3\u9501\uFF0C\u8BF7\u68C0\u67E5\u5BC6\u7801\u6216\u8054\u7F51\u540E\u91CD\u65B0\u767B\u5F55");
      }
    }
    if (!/^[a-zA-Z0-9_-]{43}$/.test(ticket)) throw Error("\u767B\u5F55\u72B6\u6001\u5F02\u5E38");
    const token = ticket;
    let chapters = capabilities.novelSync === 2;
    const localBlocks = transferStore(await digest([url, uid]));
    large = chapters && capabilities.novelLarge === 1;
    pages = large && capabilities.novelPages === 1;
    const transport = (fields2, canRead) => post(large && fields2.mode === "novel" ? { ...fields2, large: 1, ...pages ? { pages: 1, delta: 1 } : {} } : fields2, canRead);
    if (!offline && cache) {
      try {
        const cipher = remember ? await seal("ticket:" + accountKey, 1, { token, expires: Date.now() + 7 * 864e5, ...chapters ? { novelSync: 2 } : {}, ...large ? { novelLarge: 1 } : {}, ...pages ? { novelPages: 1 } : {} }) : null;
        await cache(accountKey, remember ? { uid, salt, cipher } : null);
        ownCipher = cipher;
      } catch {
        cacheWarning = true;
      }
    }
    async function exchange2(db, makeId, journal) {
      if (expired2) throw reauth();
      const request = (fields2) => transport(fields2, journal?.canRead);
      return syncShelf(db, makeId, { post: request, token, seal, unseal, attempts, journal, origin: url, chapters, large, pages, store: journal?.transfer ?? localBlocks });
    }
    return {
      uid,
      id: name,
      offline,
      get cacheWarning() {
        return cacheWarning;
      },
      roleplaySync,
      get novelLarge() {
        return large;
      },
      get novelPages() {
        return pages;
      },
      async openNovel() {
        if (!chapters) throw Error("\u4E66\u67B6\u5C1A\u672A\u5206\u7AE0");
        return openNovel({ post: transport, token, unseal, store: localBlocks });
      },
      get reauthRequired() {
        return expired2;
      },
      async revokeOthers() {
        await post({ action: "revokeOthers", token });
      },
      async logout({ preserveTransfer = false } = {}) {
        const removal = discardShortcut();
        const revoked = offline ? null : post({ action: "logout", token }).catch(() => null);
        expired2 = true;
        attempts.clear();
        const removed = await removal;
        if (large && !preserveTransfer && removed !== false) await clearTransfer(localBlocks);
        return revoked;
      },
      async sync(db, makeId, journal) {
        try {
          return await exchange2(db, makeId, journal);
        } catch (error) {
          if (db.mode !== "novel") throw error;
          if (!chapters && error?.code === "NOVEL_UPGRADE_REQUIRED") {
            chapters = true;
            try {
              return await exchange2(db, makeId, journal);
            } catch (retry) {
              error = retry;
            }
          }
          if (!pages && ["NOVEL_PAGES_REQUIRED", "NOVEL_DELTA_REQUIRED"].includes(error?.code)) {
            large = true;
            pages = true;
            return exchange2(db, makeId, journal);
          }
          if (large || error?.code !== "NOVEL_LARGE_REQUIRED") throw error;
          large = true;
          return exchange2(db, makeId, journal);
        }
      }
    };
  }

  // ../../../../companion/account/mobile-session-store.mjs
  init_home39();

  // ../../../../companion/account/native-phone.mjs
  var modes4 = /* @__PURE__ */ new Set(["novel", "roleplay"]);
  function fail(code = "ACCOUNT_CHANGED") {
    throw Object.assign(Error("\u8BF7\u6838\u5BF9\u5F53\u524D\u8D26\u53F7\u3001\u8D44\u6599\u4E0E\u540C\u6B65\u8303\u56F4"), { code });
  }
  function openPagePhone({ endpoint, send, Book: Book2, onSettlement, reviewChat = false }) {
    return openPhone({
      endpoint,
      makeId: Book2.id,
      onSettlement,
      reviewChat,
      build: (enabled) => nativePageStore({ send, Book: Book2, enabled })
    });
  }
  async function openPhone({ endpoint, makeId, onSettlement, build, reviewChat = false }) {
    let foreground = true, changing = false, ready = false, activation = 0, attempt = -1;
    const granted = /* @__PURE__ */ new Set();
    const active = (mode) => ready && foreground && granted.has(mode);
    const local2 = build(active);
    const host = await openMobileHost({
      endpoint,
      makeId,
      login,
      availability,
      ...local2,
      reviewChat,
      canConfirm: () => foreground && changing && attempt === activation,
      onSettlement: (event) => {
        if (active(event.mode)) onSettlement?.(event);
      }
    });
    function reset() {
      ready = false;
      for (const mode of granted) host.cancelPending(mode);
      granted.clear();
    }
    function relock() {
      reset();
      host.relock();
    }
    function status() {
      const current = host.status();
      if (!ready && ["offline", "online"].includes(current.phase)) return { ...current, phase: "locked" };
      return current;
    }
    async function exclusive(fn) {
      if (changing) fail("BUSY");
      changing = true;
      try {
        return await fn();
      } finally {
        changing = false;
      }
    }
    async function enter({ id, action, password, remember = false, spaces = [] }) {
      if (!Array.isArray(spaces) || spaces.some((m) => !modes4.has(m)) || typeof remember !== "boolean" || typeof password !== "string") fail();
      const requested = new Set(spaces);
      return exclusive(async () => {
        if (!foreground || ready && host.status().phase === "online") fail("BUSY");
        attempt = activation;
        const prior = status();
        try {
          await host.enter({ id, action, password, remember });
        } catch (error) {
          if (prior.phase === "offline" && typeof id === "string" && prior.id === id.trim().toLowerCase() && (action ?? "login") === "login" && (error instanceof TypeError || error?.name === "TimeoutError") && host.status().phase === "offline" && attempt === activation && foreground) {
            let row;
            try {
              row = await local2.sessions.read();
            } catch (readError) {
              relock();
              throw readError;
            }
            if (row.identity?.id === prior.id && !row.identity.reauth && attempt === activation && foreground)
              throw Object.assign(Error("\u8FDE\u63A5\u5931\u8D25\uFF0C\u4ECD\u53EF\u79BB\u7EBF\u7F16\u8F91\u539F\u8D44\u6599"), { code: "OFFLINE_RETAINED" });
          }
          if (prior.phase === "offline" && host.status().phase === "offline") relock();
          throw error;
        }
        reset();
        try {
          if (!foreground || attempt !== activation) fail("BUSY");
          if (local2.select) for (const mode of requested) await local2.select(mode);
          if (!foreground || attempt !== activation) fail("BUSY");
        } catch (error) {
          relock();
          throw error;
        }
        for (const mode of requested) granted.add(mode);
        ready = true;
        return status();
      });
    }
    const leave = () => exclusive(async () => {
      reset();
      return host.leave();
    });
    async function wake(mode, reason) {
      if (!modes4.has(mode)) fail();
      if (!foreground) return { state: "paused" };
      if (host.status().phase === "reauth") return host.wake(mode, reason);
      if (!active(mode)) return { state: ready ? "disabled" : status().phase };
      try {
        const { state } = await host.wake(mode, reason);
        return { state };
      } finally {
        if (host.status().phase === "reauth") reset();
      }
    }
    async function lifecycle(value, { deferSync = false } = {}) {
      foreground = value === true;
      if (!foreground) {
        activation++;
        for (const mode of granted) host.cancelPending(mode);
        return { state: "paused" };
      }
      if (host.status().phase === "reauth") return host.wake("novel", "foreground");
      if (deferSync === true || !ready || host.status().phase !== "online") return { state: status().phase };
      const states = await Promise.all([...granted].map((mode) => wake(mode, "foreground")));
      return { state: states.every((item) => item.state === "current") ? "current" : "check" };
    }
    return Object.freeze({ status, relock, probe: async () => {
      await host.probe();
      return status();
    }, enter, leave, wake, lifecycle });
  }

  // ../../../../companion/account/android-pages.mjs
  var bytes2 = new TextEncoder();
  var decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  var MiB = 1024 * 1024;
  var frameLimit = 96 * 1024;
  var part = 48 * 1024;

  // ../../../../companion/account/page-editor.mjs
  var changed4 = () => Object.assign(Error("\u8EAB\u4EFD\u3001\u7A7A\u95F4\u6216\u4E66\u7A3F\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00"), { code: "ACCOUNT_CHANGED" });
  var modes5 = /* @__PURE__ */ new Set(["novel", "roleplay"]);
  var reserved = ["online", "pendingUpload", "reuse"];
  async function bindPageEditor({ endpoint, send, Book: Book2, onSettlement, makePhone = openPagePhone, editorSend = () => send }) {
    let current, epoch = 0, active = true, changing = false;
    const sign = (row) => JSON.stringify([
      row.revision,
      row.identity?.uid,
      row.identity?.id,
      row.identity?.origin,
      row.identity?.reauth,
      row.ticket?.uid,
      row.ticket?.salt,
      row.ticket?.cipher
    ]);
    let stamp;
    async function accountIO(op, args, stillCurrent, channel = send) {
      const result = await channel(op, args, stillCurrent);
      if (op === "session") {
        const next = sign(JSON.parse(result));
        if (stamp !== void 0 && stamp !== next) throw changed4();
        stamp = next;
      } else if (op === "replace" && result === "ok") stamp = sign(JSON.parse(args.text));
      return result;
    }
    let observe;
    const phone = await makePhone({ endpoint, send: accountIO, Book: Book2, reviewChat: true, onSettlement(event) {
      if (active && !changing && current?.grant.has(event.mode)) observe?.(event.mode, event.state);
      onSettlement?.(event);
    } });
    function observeSettlement(listener) {
      if (observe || typeof listener !== "function") throw changed4();
      observe = listener;
    }
    async function transition(work) {
      if (changing) throw changed4();
      changing = true;
      current = void 0;
      const token = ++epoch;
      try {
        return await work(token);
      } finally {
        changing = false;
      }
    }
    function enter(input) {
      const spaces = input?.spaces ?? [];
      const prior = current;
      return transition(async (token) => {
        if (!Array.isArray(spaces) || spaces.some((mode) => !modes5.has(mode)) || !active) throw changed4();
        const grant = new Set(spaces);
        let status;
        try {
          status = await phone.enter({ ...input, spaces: [...grant] });
        } catch (error) {
          if (error?.code === "OFFLINE_RETAINED") {
            const row = JSON.parse(await accountIO("session", {}));
            if (!active || token !== epoch || !prior || phone.status().phase !== "offline" || row.revision !== prior.revision || row.identity?.uid !== prior.owner || row.identity.id !== prior.id || row.identity.origin !== endpoint || row.identity.reauth) throw changed4();
            current = prior;
          }
          throw error;
        }
        try {
          const row = JSON.parse(await accountIO("session", {}));
          if (!active || token !== epoch || !row.identity?.uid || row.identity.id !== status.id || row.identity.origin !== endpoint || row.identity.reauth || !["online", "offline"].includes(status.phase)) throw changed4();
          current = { owner: row.identity.uid, id: row.identity.id, revision: row.revision, grant };
          return status;
        } catch (error) {
          phone.relock?.();
          throw error;
        }
      });
    }
    const leave = () => transition(() => phone.leave());
    function lifecycle(value, { deferSync = false } = {}) {
      active = value === true;
      if (!active) epoch++;
      return phone.lifecycle(active, { deferSync: deferSync === true });
    }
    async function capture(mode, { verifyReceipt = false } = {}) {
      const start = epoch, authority = current;
      const allowed2 = (m) => {
        const status = phone.status();
        return authority && authority === current && start === epoch && active && !changing && mode === m && authority.grant.has(mode) && status.id === authority.id && ["online", "offline"].includes(status.phase);
      };
      const guard = () => {
        if (!allowed2(mode)) throw changed4();
      };
      guard();
      const channel = editorSend(() => allowed2(mode));
      const local2 = nativePageStore({ Book: Book2, enabled: allowed2, send: async (op, args) => {
        guard();
        const result = await accountIO(op, args, () => allowed2(mode), channel);
        guard();
        return result;
      } });
      await local2.sessions.read();
      const view = await local2.shelves.capture(authority.owner, mode, authority.revision);
      const generation = view.db.generation;
      const retained = Object.fromEntries(reserved.filter((k) => Object.hasOwn(view.db, k)).map((k) => [k, view.db[k]]));
      let hasPending = !!(await view.journal.load() || retained.pendingUpload);
      const receipt2 = retained.online;
      if (verifyReceipt && hasPending && Number.isSafeInteger(receipt2?.rev) && receipt2.rev > 0 && receipt2.hashes) {
        const hashes = await fingerprints(project(view.db), retained.reuse);
        hasPending = JSON.stringify(hashes) !== JSON.stringify(receipt2.hashes);
      }
      const commit = view.commitNative;
      const db = { ...view.db };
      for (const field of reserved) delete db[field];
      guard();
      let consumed = false;
      return Object.freeze({ db, hasPending, async edit(next) {
        guard();
        if (consumed || next?.mode !== mode || next.format !== 1 || next.generation !== generation || reserved.some((key2) => Object.hasOwn(next, key2))) throw changed4();
        const saved = { ...structuredClone(next), ...retained };
        Book2.open(mode, JSON.stringify({ ...saved, generation: generation + 1 }));
        consumed = true;
        const ok = await commit({ owner: authority.owner, mode, generation, next: saved });
        guard();
        return ok;
      } });
    }
    return Object.freeze({ host: Object.freeze({ ...phone, enter, leave, lifecycle }), capture, observeSettlement });
  }

  // ../../../../companion/account/writing-session.mjs
  init_home39();

  // ../../../../companion/account/device-sync.mjs
  init_home39();
  var allowed = /* @__PURE__ */ new Set(["novel", "roleplay"]);
  var outcomes = /* @__PURE__ */ new Set(["waiting", "updated", "current", "conflict", "load-chapters", "pending", "reauth", "offline", "paused", "locked", "disabled", "restart", "guest", "unconfirmed", "recover", "blocked"]);
  var fail2 = (code) => {
    throw Object.assign(Error("\u8BF7\u6838\u5BF9\u5F53\u524D\u8D26\u53F7\u548C\u540C\u6B65\u7A7A\u95F4"), { code });
  };
  function scopes(input) {
    if (!Array.isArray(input) || input.length > 2) fail2("INVALID_SCOPE");
    const list = [...new Set(input)];
    if (list.some((x) => !allowed.has(x))) fail2("INVALID_SCOPE");
    return list;
  }
  function publicState(state) {
    return outcomes.has(state) ? state : "pending";
  }
  function failure2(error) {
    if (error?.commitUnconfirmed === true) return "unconfirmed";
    switch (error?.code) {
      case "EDITOR_ACTIVE":
        return "waiting";
      case "ACCOUNT_REAUTH_REQUIRED":
        return "reauth";
      case "PARTITION_RESTART_REQUIRED":
        return "restart";
      case "ACCOUNT_CHANGED":
        return "stale";
      case "SYNC_INTERRUPTED":
      case "READ_UNCONFIRMED":
        return "pending";
      case "COMMIT_UNCONFIRMED":
        return "unconfirmed";
      case "RECOVERY_PENDING":
        return "recover";
      default:
        return "blocked";
    }
  }
  function createDeviceSync(host) {
    if (!["status", "enter", "leave", "wake", "probe"].every((k) => typeof host?.[k] === "function")) fail2("INVALID_HOST");
    const phone = typeof host.lifecycle === "function";
    if (!phone && typeof host.cancelPending !== "function") fail2("INVALID_HOST");
    let epoch = 0, foreground = true, busy = false, selected = [], identity = null;
    const jobs = /* @__PURE__ */ new Map();
    const interrupted2 = /* @__PURE__ */ new WeakSet();
    let recovery;
    function cancel() {
      epoch++;
      recovery = void 0;
      jobs.clear();
      if (!phone) for (const mode of selected) host.cancelPending(mode);
    }
    function clear() {
      cancel();
      selected = [];
      identity = null;
    }
    function status() {
      const { phase, id, access, canRegister, cacheWarning } = host.status();
      return Object.freeze({
        phase,
        access,
        canRegister: canRegister === true,
        cacheWarning: cacheWarning === true,
        spaces: identity && identity === id && ["online", "offline"].includes(phase) ? [...selected] : []
      });
    }
    function observed() {
      try {
        return host.status();
      } catch (error) {
        if (error?.code === "ACCOUNT_CHANGED") return null;
        throw error;
      }
    }
    function wake(mode, reason = "manual") {
      if (!allowed.has(mode) || !["manual", "saved", "login", "online", "foreground"].includes(reason)) fail2("INVALID_SCOPE");
      if (busy || !foreground) return Promise.resolve({ state: "paused" });
      const current = observed();
      if (!current) return Promise.resolve({ state: "stale" });
      if (!identity || current.id !== identity || !selected.includes(mode)) return Promise.resolve({ state: "disabled" });
      if (!["online", "reauth"].includes(current.phase)) return Promise.resolve({ state: publicState(current.phase) });
      const running = jobs.get(mode);
      if (running && reason !== "saved" && reason !== "online") return running;
      const token = epoch, owner = identity;
      const same2 = () => {
        if (token !== epoch || !foreground || owner !== identity) return null;
        const state = observed();
        return state?.id === owner ? state : null;
      };
      const task = Promise.resolve().then(async () => {
        if (!same2()) return { state: "stale" };
        try {
          const reply = await host.wake(mode, reason);
          const latest = same2();
          if (!latest) return { state: "stale" };
          const { phase } = latest;
          return { state: publicState(phase === "online" ? reply?.state : phase) };
        } catch (error) {
          const result = { state: same2() ? failure2(error) : "stale" };
          if (result.state === "pending") interrupted2.add(result);
          return result;
        }
      }).finally(() => {
        if (jobs.get(mode) === task) jobs.delete(mode);
      });
      jobs.set(mode, task);
      return task;
    }
    function refresh(reason = "manual") {
      if (reason === "manual" && recovery) return recovery.task;
      if (reason === "manual" || !foreground || busy) return scan(reason);
      if (recovery) {
        if (reason === "online") recovery.online = true;
        return recovery.task;
      }
      const pass = { online: false };
      recovery = pass;
      pass.task = scan(reason, pass).finally(() => {
        if (recovery === pass) recovery = void 0;
      });
      return pass.task;
    }
    async function scan(reason, pass) {
      const token = epoch;
      const retry = [];
      const results = {};
      for (const mode of selected) {
        if (token !== epoch || !foreground) break;
        const reply = await wake(mode, reason);
        const { state } = reply;
        if (interrupted2.has(reply)) retry.push(mode);
        if (token !== epoch || state === "stale") return { state: "stale", results: {} };
        results[mode] = state;
        if (["reauth", "restart"].includes(state)) break;
      }
      if (pass?.online) {
        for (const mode of retry) {
          if (!foreground || token !== epoch || observed()?.phase !== "online") break;
          if (Object.values(results).some((x) => x === "restart" || x === "reauth")) break;
          const { state } = await wake(mode, "online");
          if (token !== epoch || state === "stale") return { state: "stale", results: {} };
          results[mode] = state;
        }
      }
      if (!foreground) return { state: "paused", results };
      const final = observed();
      if (!final || identity && final.id !== identity) return { state: "stale", results: {} };
      return { state: final.phase, results };
    }
    async function connect2(list, operation) {
      if (!foreground || busy) fail2("BUSY");
      if (identity && host.status().phase === "online") fail2("BUSY");
      const previous = selected, owner = identity;
      clear();
      busy = true;
      const token = epoch;
      try {
        const result = await operation();
        const actual = host.status();
        if (result.phase !== actual.phase || result.id !== actual.id) fail2("ACCOUNT_CHANGED");
        if (!["online", "offline"].includes(actual.phase)) return { state: actual.phase, results: {} };
        if (!actual.id) fail2("ACCOUNT_CHANGED");
        identity = actual.id;
        selected = list;
        if (token !== epoch || !foreground) return { state: "paused", results: {} };
        if (actual.phase === "offline") return { state: "offline", results: {} };
      } catch (error) {
        const actual = host.status();
        if (error?.code === "OFFLINE_RETAINED" && phone && token === epoch && foreground && owner && actual.id === owner && actual.phase === "offline") {
          identity = owner;
          selected = previous;
        }
        throw error;
      } finally {
        busy = false;
      }
      return refresh("login");
    }
    async function enter({ id, password, remember = false, action = "login", spaces = [] }) {
      const list = scopes(spaces);
      return connect2(list, () => host.enter({ id, password, remember, action, spaces: [...list] }));
    }
    async function resume(spaces = []) {
      if (phone || typeof host.resume !== "function") fail2("INVALID_HOST");
      return connect2(scopes(spaces), () => host.resume());
    }
    async function leave() {
      if (busy) fail2("BUSY");
      clear();
      busy = true;
      try {
        await host.leave();
        return status();
      } finally {
        busy = false;
      }
    }
    async function lifecycle(value, { deferSync = false } = {}) {
      if (typeof value !== "boolean") fail2("INVALID_EVENT");
      foreground = value;
      if (!foreground) cancel();
      if (phone) {
        const token = epoch;
        const result = await host.lifecycle(value, { deferSync: deferSync === true });
        return { state: token === epoch ? result.state : "stale" };
      }
      if (!value) return { state: "paused" };
      if (deferSync === true) return { state: status().phase };
      return refresh("foreground");
    }
    return Object.freeze({
      status,
      probe: async () => {
        await host.probe();
        return status();
      },
      enter,
      resume,
      leave,
      wake,
      online: () => refresh("online"),
      sync: () => refresh("manual"),
      lifecycle
    });
  }

  // ../../../../companion/account/writing-session.mjs
  var modes6 = /* @__PURE__ */ new Set(["novel", "roleplay"]);
  function fail3(code) {
    throw Object.assign(Error("\u8BF7\u4FDD\u7559\u5F53\u524D\u8F93\u5165\uFF0C\u6838\u5BF9\u8D26\u53F7\u4E0E\u672C\u673A\u7248\u672C"), { code });
  }
  function interrupted(error) {
    return ["READ_UNCONFIRMED", "SYNC_INTERRUPTED", "TIMEOUT", "ETIMEDOUT"].includes(error?.code) || error?.name === "TimeoutError" || error instanceof TypeError && !error.code;
  }
  function matches(a, b, root = true) {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys2 = Object.keys(a);
    return keys2.length === Object.keys(b).length && keys2.every((key2) => Object.hasOwn(b, key2) && (root && key2 === "generation" || matches(a[key2], b[key2], false)));
  }
  function createWritingSession(editor) {
    const api = createDeviceSync(editor.host);
    if (typeof editor.capture !== "function" || typeof editor.host.lifecycle !== "function") fail3("INVALID_HOST");
    let mounted, changing = false, active = true, epoch = 0, drain;
    let saved = 0, started = 0, drainEpoch;
    let results = {}, resuming;
    editor.observeSettlement?.((mode, state) => {
      if (!active || changing || mounted || drain || resuming || results[mode] !== "pending") return;
      const info = api.status();
      if (info.phase === "online" && info.spaces.includes(mode) && ["current", "updated", "conflict", "load-chapters", "recover", "unconfirmed", "blocked"].includes(state)) results[mode] = state;
    });
    function status() {
      const { phase, spaces, canRegister } = api.status();
      return { phase, spaces, canRegister, results: { ...results } };
    }
    async function exclusive(fn) {
      if (changing || mounted || !active) fail3("BUSY");
      changing = true;
      try {
        if (resuming) await resuming;
        if (drain) await drain;
        if (!active) fail3("BUSY");
        return await fn();
      } finally {
        changing = false;
      }
    }
    let refreshing = false;
    function pendingAfterSleep() {
      const info = api.status();
      if (info.phase === "online") results = Object.fromEntries(info.spaces.map((mode) => [mode, "pending"]));
      else results = {};
    }
    async function report(operation) {
      const stamp = epoch;
      refreshing = true;
      try {
        const answer = await operation();
        if (stamp !== epoch) pendingAfterSleep();
        else results = answer.results;
        return status();
      } finally {
        refreshing = false;
      }
    }
    function enter(input) {
      return exclusive(async () => {
        try {
          return await report(() => api.enter(input));
        } catch (error) {
          const info = api.status();
          if (!info.spaces.length) results = {};
          throw error;
        }
      });
    }
    function leave() {
      return exclusive(async () => {
        results = {};
        await api.leave();
        return status();
      });
    }
    async function wake(mode, reason) {
      const at = epoch;
      if (drain && drainEpoch === at) {
        const previous = await drain;
        if (!active || epoch !== at || reason !== "saved" || started === saved) return drain ?? previous;
        if (drain) return drain;
      }
      started = saved;
      drainEpoch = at;
      const task = api.wake(mode, reason).then(({ state }) => {
        if (at === epoch && !mounted?.uncertain) {
          const success = ["updated", "current", "conflict"].includes(state);
          results[mode] = success && (mounted || started !== saved) ? "pending" : state;
        }
        return state;
      }).finally(() => {
        if (drain === task) drain = null;
      });
      drain = task;
      return task;
    }
    function resumePending() {
      if (resuming) return resuming;
      if (!active || changing || mounted || drain) return Promise.resolve(status());
      const stamp = epoch;
      const current = () => active && stamp === epoch && !mounted && api.status().phase === "online";
      const task = Promise.resolve().then(async () => {
        for (const mode of api.status().spaces) {
          if (!current() || changing) break;
          if (results[mode] !== "pending") continue;
          const { state } = await api.wake(mode, "foreground");
          if (!current() || !api.status().spaces.includes(mode)) break;
          if (state === "stale") break;
          results[mode] = state;
        }
        return status();
      }).finally(() => {
        if (resuming === task) resuming = void 0;
      });
      resuming = task;
      return task;
    }
    async function refresh(reason = "manual") {
      if (!active || changing) return status();
      if (mounted) {
        if (!mounted.busy && !mounted.uncertain && !mounted.stale && api.status().phase === "online")
          await mounted.reconcile(reason === "online" ? "online" : "manual");
        return status();
      }
      if (reason === "manual" && (resuming || drain)) {
        await (resuming ?? drain);
        return status();
      }
      if (drain) await drain;
      if (!active || changing || mounted) return status();
      return exclusive(() => report(reason === "online" ? api.online : api.sync));
    }
    async function open(mode) {
      if (!modes6.has(mode)) fail3("INVALID_SCOPE");
      return exclusive(async () => {
        const at = epoch;
        const current = api.status();
        if (current.phase === "guest") return null;
        if (!current.spaces.includes(mode)) fail3("NOT_SELECTED");
        const view = await editor.capture(mode);
        if (at !== epoch || !active) fail3("ACCOUNT_CHANGED");
        const slot2 = mounted = {
          mode,
          generation: view.db.generation,
          view,
          base: structuredClone(view.db),
          busy: false,
          uncertain: null,
          stale: false
        };
        function check3() {
          if (slot2 !== mounted || !active || !api.status().spaces.includes(mode)) fail3("ACCOUNT_CHANGED");
          if (slot2.stale) fail3("SHELF_CHANGED");
        }
        function changed5() {
          slot2.stale = true;
          results[mode] = "changed";
          fail3("SHELF_CHANGED");
        }
        function accepted(base) {
          slot2.uncertain = null;
          slot2.base = base;
          slot2.generation++;
          saved++;
          results[mode] = api.status().phase === "offline" ? "offline" : "pending";
          return true;
        }
        async function save(value) {
          check3();
          if (slot2.busy) fail3("BUSY");
          if (value?.format !== 1 || value.mode !== mode || value.generation !== slot2.generation) fail3("SHELF_CHANGED");
          const snapshot2 = structuredClone(value);
          const stamp = epoch;
          const guard = () => {
            check3();
            if (epoch !== stamp) fail3("ACCOUNT_CHANGED");
          };
          slot2.busy = true;
          try {
            const v = slot2.view ?? await editor.capture(mode);
            slot2.view = null;
            guard();
            const seen = v.db.generation;
            if (slot2.uncertain && seen === slot2.uncertain.generation + 1 && matches(v.db, slot2.uncertain)) {
              if (matches(v.db, snapshot2)) return accepted(v.db);
            } else if (seen !== slot2.base.generation && !matches(v.db, slot2.base)) changed5();
            snapshot2.generation = seen;
            results[mode] = "unconfirmed";
            slot2.uncertain = snapshot2;
            try {
              if (await v.edit(snapshot2) !== true) changed5();
            } catch (error) {
              const opaque = typeof error?.code !== "string" || !error.code;
              if (!opaque && !interrupted(error) && !["COMMIT_UNCONFIRMED", "DEVICE_STORE_UNAVAILABLE"].includes(error?.code)) throw error;
              guard();
              const proof = await editor.capture(mode);
              guard();
              if (proof.db.generation === seen + 1 && matches(proof.db, snapshot2)) {
                slot2.view = proof;
                return accepted(proof.db);
              }
              if (proof.db.generation !== seen || !matches(proof.db, slot2.base)) changed5();
              if (opaque && !interrupted(error)) fail3("COMMIT_UNCONFIRMED");
              throw error;
            }
            guard();
            return accepted({ ...snapshot2, generation: seen + 1 });
          } finally {
            slot2.busy = false;
          }
        }
        let observation, checking;
        function reconcile(reason) {
          if (checking && checking.stamp === epoch && checking.before === saved) return checking.task;
          const job = { stamp: epoch, before: saved };
          checking = job;
          job.task = settle(reason, job).finally(() => {
            if (checking === job) checking = null;
          });
          return job.task;
        }
        async function settle(reason, { stamp, before }) {
          check3();
          if (slot2.busy || slot2.uncertain) return "waiting";
          if (api.status().phase !== "online") return "offline";
          slot2.view = null;
          const idle = () => active && slot2 === mounted && stamp === epoch && before === saved && !slot2.busy && !slot2.uncertain;
          const retry = observation?.stamp === stamp && observation.before === before;
          const state = retry ? observation.state : await wake(mode, reason);
          if (!idle()) return "waiting";
          if (!["updated", "current", "conflict"].includes(state)) return state;
          results[mode] = "pending";
          observation = { stamp, before, state };
          let fresh;
          try {
            fresh = await editor.capture(mode, { verifyReceipt: true });
          } catch (error) {
            if (!idle()) return "waiting";
            if (interrupted(error)) fail3("READ_UNCONFIRMED");
            throw error;
          }
          if (!idle()) return "waiting";
          check3();
          if (api.status().phase !== "online") return "offline";
          observation = null;
          if (fresh.db.generation !== slot2.base.generation && !matches(fresh.db, slot2.base)) {
            slot2.stale = true;
            results[mode] = "changed";
            return "changed";
          }
          if (fresh.hasPending) return "pending";
          slot2.view = fresh;
          results[mode] = state;
          return state;
        }
        async function close() {
          if (mounted !== slot2) return;
          if (slot2.busy || slot2.uncertain) fail3("COMMIT_UNCONFIRMED");
          mounted = null;
          slot2.view = null;
          slot2.base = null;
          if (active && !slot2.stale && api.status().phase === "online") await wake(mode, "saved");
        }
        slot2.reconcile = reconcile;
        return Object.freeze({ db: view.db, save, checkpoint: () => reconcile("saved"), close });
      });
    }
    async function lifecycle(visible) {
      if (typeof visible !== "boolean") fail3("INVALID_EVENT");
      if (active === visible) return status();
      active = visible;
      epoch++;
      if (mounted) {
        mounted.view = null;
        const mode = mounted.mode;
        if (!mounted.uncertain && !mounted.stale && api.status().phase === "online" && ["current", "updated"].includes(results[mode])) results[mode] = "pending";
      }
      if (refreshing) pendingAfterSleep();
      await api.lifecycle(visible, { deferSync: true });
      if (visible && active && !mounted && !changing) return refresh("online");
      return status();
    }
    return Object.freeze({
      status,
      probe: () => exclusive(async () => {
        await api.probe();
        return status();
      }),
      enter,
      open,
      refresh,
      resumePending,
      leave,
      lifecycle
    });
  }

  // writing-port.mjs
  init_home39();
  function bindWritingPort(session) {
    let view, key2, active = true;
    const allowedErrors = /* @__PURE__ */ new Set([
      "ACCOUNT_CHANGED",
      "LOGIN_TIMEOUT",
      "BUSY",
      "OFFLINE_RETAINED",
      "RECOVERY_PENDING",
      "SHELF_CHANGED",
      "NOT_SELECTED",
      "READ_UNCONFIRMED",
      "COMMIT_UNCONFIRMED",
      "INVALID_SCOPE",
      "ACCOUNT_REAUTH_REQUIRED"
    ]);
    function reject() {
      throw Object.assign(Error("\u5F53\u524D\u89C6\u56FE\u5DF2\u5931\u6548"), { code: "ACCOUNT_CHANGED" });
    }
    async function handle([op, value]) {
      if (!active) reject();
      switch (op) {
        case "status":
          return session.status();
        case "probe":
          return session.probe();
        case "resumePending":
          if (value !== null || view) reject();
          return session.resumePending();
        case "refresh":
          if (value != null && !["online", "manual"].includes(value)) reject();
          return session.refresh(value);
        case "lifecycle":
          if (typeof value !== "boolean") reject();
          return session.lifecycle(value);
        case "enter": {
          const { id, password, action, spaces, remember } = value;
          if (!["login", "register", "unlock"].includes(action) || typeof remember !== "boolean" || typeof id !== "string" || id.length > 32 || typeof password !== "string" || password.length > 128 || !Array.isArray(spaces) || !spaces.length || spaces.length > 2 || Object.keys(value).some((k) => !["id", "password", "action", "spaces", "remember"].includes(k))) reject();
          return session.enter({ id, password, action, spaces, remember });
        }
        case "leave":
          return session.leave();
        case "open": {
          const next = await session.open(value);
          if (!next) return null;
          if (!active) reject();
          view = next;
          key2 = crypto.randomUUID();
          return { db: next.db, serial: key2 };
        }
        case "save":
        case "checkpoint":
        case "close": {
          if (!view || !key2 || value?.serial !== key2) reject();
          const current = view;
          if (op === "save") return current.save(value.arg);
          if (op === "checkpoint") return current.checkpoint();
          await current.close();
          if (current === view) {
            view = void 0;
            key2 = void 0;
          }
          return true;
        }
        default:
          reject();
      }
    }
    const expired2 = { ok: false, code: "ACCOUNT_CHANGED" };
    async function dispatch(message) {
      if (!active || !Array.isArray(message) || message.length !== 2) return expired2;
      try {
        const value = await handle(message);
        return active ? { ok: true, value: value ?? null, status: session.status() } : expired2;
      } catch (error) {
        if (!active) return expired2;
        return { ok: false, code: allowedErrors.has(error?.code) ? error.code : "CHECK_ACCOUNT_OR_STORAGE", status: session.status() };
      }
    }
    async function detach() {
      active = false;
      key2 = view = void 0;
      await session.lifecycle(false);
    }
    return Object.freeze({ dispatch, detach });
  }

  // private36.mjs
  var bridge = window.webkit.messageHandlers.magua31;
  var receipt;
  window.startReceiptCheck = () => {
    if (receipt) throw Error("already active");
    receipt = { staged: false, interrupted: false };
    return "armed";
  };
  window.finishReceiptCheck = () => receipt?.interrupted ? "interrupted" : "missing";
  var port;
  var retired = false;
  var denied = { ok: false, code: "ACCOUNT_CHANGED" };
  window.maguaLocalPages = window.maguaLocalPieces = 1;
  var local;
  window.startEditCheck = (mode) => {
    if (local || !["novel", "roleplay"].includes(mode)) throw Error("invalid edit probe");
    local = { mode, op: mode === "novel" ? "pageCommit" : "save", base: null, read: false, repeated: false };
    return "armed";
  };
  window.finishEditCheck = () => local?.read && !local.repeated ? "observed" : "missing";
  async function exchange(op, args) {
    if (receipt?.staged && !receipt.interrupted && op === "save" && args.mode === "roleplay") {
      receipt.interrupted = true;
      return bridge.postMessage({ op, ...args, testLoss: "chat-before-write" });
    }
    if (local && args.mode === local.mode && op === local.op) {
      if (local.base === null) {
        local.base = Number(args.base);
        return bridge.postMessage({ op, ...args, testLoss: "after-edit" });
      }
      if (!local.read || Number(args.base) === local.base) local.repeated = true;
    }
    const value = await bridge.postMessage({ op, ...args });
    if (local && local.base !== null && args.mode === local.mode && op === "load" && value && JSON.parse(value).generation === local.base + 1) local.read = true;
    if (receipt && op === "proofWrite" && args.mode === "roleplay" && value === "ok") receipt.staged = true;
    return value;
  }
  function connect() {
    if (!port) port = bindPageEditor({
      Book: import_book.default,
      endpoint: "magua-lab/account/v1",
      send: exchange
    }).then((editor) => bindWritingPort(createWritingSession(editor))).catch((error) => {
      port = void 0;
      throw error;
    });
    return port;
  }
  window.writing36 = async (request) => {
    if (retired) return denied;
    const view = await connect();
    if (retired) return denied;
    const result = await view.dispatch(request);
    return retired ? denied : result;
  };
  window.iphone31 = async (op, input) => {
    if (op !== "lifecycle" || typeof input?.active !== "boolean") return denied;
    return window.writing36(["lifecycle", input.active]);
  };
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    retired = true;
    void port?.then((view) => view.detach()).catch(() => {
    });
  }, { capture: true });
})();
