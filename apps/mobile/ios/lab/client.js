"use strict";
(() => {
  // apps/mobile/ios/lab/transport.mjs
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

  // apps/companion/friends/recovery.mjs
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

  // apps/companion/friends/persona.mjs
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

  // apps/companion/friends/stickers.mjs
  var labels = ["\u6536\u5230\u5566", "\u62B1\u62B1", "\u7B49\u4F60\u5440", "\u7B11\u51FA\u58F0", "\u60F3\u4E00\u60F3", "\u665A\u5B89"];
  var stickers = labels.map((x) => "[\u8868\u60C5\xB7" + x + "]");

  // apps/companion/friends/growth.mjs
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
    const retired = line.match(/^(?:以后)?(?:别|不要|不用)再?叫我([\p{L}·]{1,12}?)了?$/u);
    if (retired && !/吗|呢|吧|什么|试试|也行|可以/u.test(retired[1])) return ["\u79F0\u547C", "name", "retire", retired[1]];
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

  // apps/companion/friend-record.mjs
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

  // apps/companion/friends/library.mjs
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

  // apps/companion/friends/album.mjs
  var jpeg = /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/;
  var valid = (id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
  function imageOK(uri) {
    return typeof uri === "string" && uri.length <= 14e4 && jpeg.test(uri);
  }
  function albumEntries(album) {
    const all = Object.entries(album || {});
    if (all.length > 80) throw Error("\u6536\u85CF\u548C\u5386\u53F2\u56FE\u7247\u5DF2\u8FBE 80 \u5F20");
    return all.map(([id, item]) => {
      if (!valid(id) || !imageOK(item?.image) || typeof item.name !== "string" || !item.name.trim() || item.name.length > 16 || /[\u0000-\u001f\[\]<>]/u.test(item.name) || typeof item.star !== "boolean") throw Error("\u81EA\u5236\u8868\u60C5\u8D44\u6599\u65E0\u6548");
      return { id, image: item.image, name: item.name, star: item.star };
    });
  }
  function importAlbum(entries, makeId, stable) {
    const catalog2 = {}, mapping = /* @__PURE__ */ new Map();
    if (entries === void 0) return { catalog: catalog2, mapping };
    if (!Array.isArray(entries) || entries.length > 80) throw Error("\u81EA\u5236\u8868\u60C5\u6570\u91CF\u5F02\u5E38");
    for (const item of entries) {
      if (!valid(item?.id) || mapping.has(item.id)) throw Error("\u81EA\u5236\u8868\u60C5\u7F16\u53F7\u5F02\u5E38");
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

  // apps/companion/friends/backup.mjs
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
          const local = state.people[key3];
          check(group && local.book === person.book && local.name === person.name);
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

  // apps/companion/account/projection.mjs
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
      const local = db.phonePosition, prior = db.resume;
      if (local) {
        const find = (books) => books.find((b) => b.units.some((u) => u.id === local.unit))?.units.find((u) => u.id === local.unit);
        const before = find(db.records), after = find(records);
        const replaced = !before || !after || after.revision !== local.revision || before.text !== after.text;
        const moved = resume && (!prior || ["book", "unit", "revision", "cursor"].some((k) => prior[k] !== resume[k]));
        if (resume?.unit === local.unit && (moved || replaced))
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
  function preserveWithdrawals(local, previous) {
    const prior = new Map(previous.rooms.map((entry) => [entry.rid, entry]));
    let changed = false;
    for (const entry of local.rooms) {
      const other = prior.get(entry.rid);
      if (!other?.forgotten?.length) continue;
      const count = entry.forgotten?.length || 0;
      const pinned = entry.pins?.length || 0;
      reconcileForgotten(entry, other);
      if ((entry.forgotten?.length || 0) > count || (entry.pins?.length || 0) < pinned) changed = true;
    }
    return changed;
  }
  function combineRoom(left, right, base, changed, both) {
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
      result[field] = changed(key2(field)) ? right[field] : left[field];
    }
    return result;
  }
  function merge(local, remote, base, a, b, makeId) {
    let conflict = false;
    const changed = (id) => a[id] !== b[id] && b[id] !== base[id];
    const both = (id) => changed(id) && a[id] !== base[id];
    if (local.mode === "novel") {
      const fromRemote = changed("resume") && !both("resume");
      if (fromRemote) local.resume = remote.resume;
      for (const book of remote.books) {
        const here = local.books.find((t) => t.id === book.id);
        if (!here) {
          local.books.push(book);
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
              for (const field of fields2) if (changed(key2(field))) copy[field] = unit[field];
              copy.revision = Math.max(unit.revision, copy.revision);
              if (local.resume?.unit === unit.id && unit.text !== here.units[i].text) local.resume = null;
              here.units[i] = copy;
              continue;
            }
            conflict = true;
            const fork = makeId();
            here.units.push({ ...unit, id: fork, name: unit.name + " \xB7 \u53E6\u4E00\u53F0\u8BBE\u5907\u7684\u7248\u672C" });
            if (local.resume?.book === book.id && local.resume.unit === unit.id) {
              if (fromRemote) local.resume = { ...local.resume, unit: fork };
              else if (a.resume === b.resume && here.units[i].text !== unit.text) local.resume = null;
            }
          } else if (changed(unit.id)) here.units[i] = unit;
        }
        if (changed(book.id) && !both(book.id)) {
          here.current = book.current;
          here.title = book.title;
        } else if (both(book.id) && base[book.id + ":title"]) {
          if (both(book.id + ":title")) throw Error("\u4E24\u53F0\u8BBE\u5907\u6539\u4E86\u4E66\u540D\uFF0C\u8BF7\u5148\u7EDF\u4E00\u4E66\u540D");
          if (changed(book.id + ":title")) here.title = book.title;
          if (changed(book.id + ":current") && !both(book.id + ":current")) here.current = book.current;
        }
      }
    } else {
      const images = new Map((local.album || []).map((item) => [item.id, item]));
      for (const item of remote.album || []) {
        const key2 = "sticker:" + item.id, here = images.get(item.id);
        if (here && (here.image !== item.image || here.name !== item.name)) throw Error("\u8868\u60C5\u7F16\u53F7\u51B2\u7A81\uFF0C\u8BF7\u4FDD\u7559\u672C\u673A\u8BB0\u5F55");
        if (!here || changed(key2)) images.set(item.id, item);
      }
      if (images.size) local.album = [...images.values()];
      if (changed("profile") && !both("profile")) local.owner = remote.owner;
      else if (both("profile")) {
        if (base.profile && !profileFields.some((field) => base["profile:" + field])) conflict = true;
        else for (const field of profileFields) {
          const key2 = "profile:" + field;
          if (both(key2)) conflict = true;
          else if (changed(key2)) local.owner[field] = remote.owner[field];
        }
      }
      for (const r of remote.rooms) {
        const i = local.rooms.findIndex((t) => t.rid === r.rid);
        if (i < 0) {
          local.rooms.push(r);
          continue;
        }
        const original = local.rooms[i];
        reconcileForgotten(original, r);
        if (both(r.rid)) {
          const combined = combineRoom(original, r, base, changed, both);
          if (combined) {
            local.rooms[i] = combined;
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
          local.rooms.push({ ...r, remark, rid: id, value });
        } else if (changed(r.rid)) local.rooms[i] = r;
      }
    }
    return { value: local, conflict };
  }

  // apps/companion/account/transfer.mjs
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
  async function fetchTransfer(reply, keys, { post, token, store: store2 }, series) {
    const stamp = await digest([reply.rev, reply.data, keys]);
    const parts = /* @__PURE__ */ Object.create(null), wanted = new Set(keys);
    let offset = 0, total = 0, page = 0;
    try {
      do {
        check2(page < maxPages);
        const number = (series?.count ?? 0) + page;
        check2(number < 192);
        const slot2 = (series ? "r" : "p") + number;
        const entry = await cached(store2, slot2);
        const hit = entry?.stamp === stamp;
        const part = hit ? entry.part : await post({ action: "novelRead", mode: "novel", base: reply.rev, token, keys, offset });
        check2(part?.rev === reply.rev && part.offset === offset && Number.isSafeInteger(part.total) && part.total > offset && part.total <= maxPages * block && (!total || total === part.total) && Array.isArray(part.rows) && part.rows.length <= keys.length);
        total = part.total;
        let width = 0;
        for (const row of part.rows) {
          check2(Array.isArray(row) && row.length === 2 && wanted.has(row[0]) && typeof row[1] === "string");
          const [key2, value] = row;
          width += value.length;
          check2(width <= block);
          parts[key2] = (parts[key2] || "") + value;
        }
        check2(width === Math.min(block, total - offset));
        if (!hit) await cached(store2, slot2, { stamp, part });
        offset += width;
        page++;
      } while (offset < total);
      for (const key2 of keys) check2(typeof parts[key2] === "string" && await digest(parts[key2]) === key2);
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

  // apps/companion/account/chapters.mjs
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
    let storage = 0;
    for (const book of value.books) {
      size += Math.max(0, book.units.length - 1);
      for (const unit of book.units) {
        const n = unit.text === null ? reuse?.[unit.id]?.bytes : bytes(JSON.stringify(unit)).length;
        requireValue(Number.isSafeInteger(n) && n > 0);
        size += n;
        storage += 4 * Math.ceil((n + 28) / 3);
        if (pages && (n > 3 * limit || storage > 128 * 1024 * 1024))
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
          for (const part of unit.spans) {
            requireValue(typeof part?.hash === "string" && hashPattern.test(part.hash) && typeof part.key === "string" && hashPattern.test(part.key) && !refs.has(part.key) && part.key !== unit.key && Number.isSafeInteger(part.rev) && part.rev >= 1 && part.rev <= unit.rev && Number.isSafeInteger(part.length) && part.length >= 1 && part.length <= 131073 && Number.isSafeInteger(part.size) && part.size > 0 && part.size <= 2 * 1024 * 1024);
            length += part.length;
            refs.add(part.key);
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
  async function reuseSpans(ref, local) {
    const reused = /* @__PURE__ */ new Map();
    if (!ref.spans || typeof local !== "string") return reused;
    const candidate = await splitText(local, ref.spans, digest);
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
  async function packChapters(local, hashes, prior, context) {
    const { rev, seal, unseal } = context;
    let before;
    if (rev > 1) {
      requireValue(prior?.rev === rev - 1);
      if (prior.novelSync === 1) {
        const old = byId(context.legacy.books), now = byId(local.books);
        for (const [id, ref] of old) requireValue(now.get(id)?.book === ref.book);
      } else before = await readHead(prior, unseal);
    }
    const stamp = await signature(local.books, hashes);
    const current = local.books.map((b) => b.current);
    const view = { mode: "novel", signature: stamp, current, resume: local.resume };
    if (context.pages) view.bytes = context.bytes;
    if (before?.signature === stamp) {
      withPosition(local.books, view);
      const data2 = await seal(head, rev, { ...view, since: before.since, catalog: before.catalog });
      return { data: data2, parts: [] };
    }
    const previous = before ? byId((await readIndex(prior, before, context)).books) : /* @__PURE__ */ new Map();
    const paged = context.paged;
    const legacyIdentity = () => [...context.delta ? [1] : [], hashes, local.books.map((b) => [b.id, b.units.map((u) => u.id)])];
    const writer = paged ? await chapterWriter(
      context,
      context.delta ? ["pieces-v2", stamp] : legacyIdentity(),
      context.delta ? legacyIdentity : void 0
    ) : null;
    let unitCount = 0;
    const ids = /* @__PURE__ */ new Set(), books = [], parts = [];
    for (const book of local.books) {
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
      for (const part of ref.spans) {
        let value = reused?.get(part.key);
        if (value === void 0) {
          const body = await take(part);
          requireValue(typeof body === "string" && body.length === part.size && await digest(body) === part.key);
          value = await unseal(blockSlot(book.id, ref.id), part.rev, body);
          requireValue(typeof value === "string" && value.length === part.length && await digest(value) === part.hash);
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
  async function unpackChapters(reply, local, hashes, { post, token, unseal, store: store2, large, pages, reuse, maxBytes }) {
    const info = await readHead(reply, unseal);
    if (maxBytes && info.bytes > maxBytes)
      throw Object.assign(Error("\u6B64\u4E66\u67B6\u8D85\u51FA\u8BBE\u5907\u7A7A\u95F4\uFF0C\u53EF\u6309\u7AE0\u9605\u8BFB"), { code: "NOVEL_DEVICE_LIMIT" });
    if (await signature(local.books, hashes) === info.signature) {
      const same2 = withPosition(local.books, info);
      checkNovelSize(same2, large, pages, reuse);
      return same2;
    }
    const index = await readIndex(reply, info, { post, token, unseal });
    if (reuse) {
      const cloud = byId(index.books);
      const need = Object.keys(reuse).filter((id) => cloud.get(id)?.unit.hash !== hashes[id] || cloud.get(id)?.book !== reuse[id].book);
      if (need.length) throw Object.assign(Error("\u7AE0\u8282\u6709\u66F4\u65B0"), { code: "NOVEL_LOAD", need });
    }
    const candidates = byId(local.books);
    const missing = [], reused = /* @__PURE__ */ new Map();
    for (const b of index.books) for (const u of b.units) {
      const local2 = candidates.get(u.id);
      if (local2?.book === b.id && hashes[u.id] === u.hash) continue;
      const available = await reuseSpans(u, local2?.book === b.id ? local2.unit.text : null);
      if (u.spans) reused.set(u.id, available);
      for (const part of payloads(u)) if (!available.has(part.key)) missing.push(part);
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
          const take = async (part) => {
            if (batches && !Object.hasOwn(parts, part.key)) parts = (await batches.next()).value;
            const cipher = parts?.[part.key];
            requireValue(typeof cipher === "string");
            delete parts[part.key];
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

  // apps/companion/account/sync.mjs
  var roleplaySync = 2;
  var differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  function checkWithdrawals(previous, hashes) {
    const keys = Object.keys(previous);
    if (!keys.length) return true;
    return keys.some((key2) => {
      if (key2.endsWith(":forgotten")) return previous[key2] !== hashes[key2];
      return /^[a-f0-9]{32}$/.test(key2) && !previous[key2 + ":bg"];
    });
  }
  function continues(local, remote, base, hashes, other) {
    if (local.mode === "novel") {
      const units = new Map(local.books.flatMap((book) => book.units.map((u) => [u.id, u])));
      for (const book of remote.books) for (const prior of book.units) {
        const here = units.get(prior.id);
        if (!here) return false;
        if (here.text !== prior.text && other[prior.id + ":text"] !== base[prior.id + ":text"] && (here.revision <= prior.revision || hashes[prior.id + ":text"] === base[prior.id + ":text"])) return false;
      }
      return true;
    }
    const rooms = new Map(local.rooms.map((room) => [room.rid, room.value.messages]));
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
    const local = project(source), base = db.online || { rev: 0, hashes: {} };
    const split = mode === "novel" && chapters;
    const reuse = mode === "novel" && pages ? db.reuse : void 0;
    const usage = {};
    const expand = mode === "novel" && checkNovelSize(local, split && large, split && pages, reuse, usage);
    const hashes = await fingerprints(local, reuse);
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
      const probe = await post({ ...body, inspect: true });
      if (!Number.isSafeInteger(probe.rev) || probe.rev < base.rev) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
      if (probe.rev === base.rev) {
        priorIndex = probe;
        if (reuse && probe.novelSync !== 2) return { need: Object.keys(reuse) };
        if (probe.rev > 0 && probe.novelSync === 1) {
          const previous = await unseal(mode, probe.rev, probe.data);
          legacy = project(restore(db, previous, makeId, false));
          const prior2 = await fingerprints(legacy);
          if (Object.keys(prior2).some((k) => prior2[k] !== base.hashes[k]))
            throw Error("\u65E7\u4E66\u67B6\u7248\u672C\u4E0E\u672C\u673A\u8BB0\u5F55\u4E0D\u7B26\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
        }
      } else {
        if (!probe.data) throw Error("\u7AE0\u8282\u6E05\u5355\u7F3A\u5931\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
        reply = probe;
      }
    }
    if (chat && dirty && base.rev > 0 && checkWithdrawals(base.hashes, hashes)) {
      const prior2 = await post({ action, token, mode, base: 0 });
      if (!Number.isSafeInteger(prior2.rev) || prior2.rev < base.rev || !prior2.data) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
      if (prior2.rev === base.rev) {
        const saved = await unseal(mode, prior2.rev, prior2.data);
        const previous = project(restore(db, saved, makeId, false));
        if (preserveWithdrawals(local, previous)) {
          const next2 = restore(db, local, makeId);
          const retry2 = differs(await fingerprints(project(next2)), base.hashes);
          return { next: next2, updated: true, conflict: false, retry: retry2 };
        }
      } else reply = prior2;
    }
    if (!reply && !split && dirty && (tags.length || prior?.inbound === 1)) {
      const probe = await post(body);
      if (probe.data) reply = probe;
      else if (probe.rev !== base.rev) throw Error("\u670D\u52A1\u8FD4\u56DE\u7248\u672C\u9519\u8BEF");
    }
    if (!reply) {
      if (dirty) {
        if (split) {
          const delta = pages && priorIndex?.delta === 1;
          const paged = expand === "paged" || priorIndex?.paged === 1 || delta && local.books.some((b) => b.units.some((u) => u.text?.length >= 262144));
          const context = { post, token, seal, unseal, legacy, origin, store: store2, rev: base.rev + 1, paged, pages, delta, reuse, bytes: usage.bytes };
          const pack2 = () => packChapters(local, hashes, priorIndex, context);
          Object.assign(body, large && !paged ? await prepareTransfer(context, hashes, priorIndex, expand, pack2) : await pack2());
        } else body.data = await seal(mode, base.rev + 1, local);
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
      const next2 = restore(db, local, makeId, true, reuse);
      next2.online = { rev: reply.rev, hashes };
      return { next: next2, conflict: false, updated: repaired };
    }
    if (!Number.isSafeInteger(reply.rev) || reply.rev <= base.rev) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
    if (reuse && reply.novelSync !== 2) return { need: Object.keys(reuse) };
    const cloud = split && reply.novelSync === 2 ? await unpackChapters(reply, local, hashes, { post, token, unseal, large, pages, store: store2, reuse, maxBytes: journal?.maxBytes }) : await unseal(mode, reply.rev, reply.data);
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
    if ((ours || moved) && continues(local, remote, base.hashes, hashes, other)) {
      if (ours) ancestor = other;
      else {
        ancestor = { ...base.hashes };
        for (const book of remote.books) for (const unit of book.units) {
          for (const key2 of [unit.id, unit.id + ":name", unit.id + ":text", unit.id + ":notes"]) ancestor[key2] = other[key2];
        }
      }
    }
    const merged = merge(local, remote, ancestor, hashes, other, makeId);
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

  // apps/companion/account/ticket.mjs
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

  // apps/companion/account/client.mjs
  var pack = (mode, rev, uid) => bytes(JSON.stringify(["magua-1", uid, mode, rev]));
  async function availability(url) {
    const response = await fetch(url, {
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
  async function login(url, name, password, register = false, { offline = false, remember = false, expectedUid, confirmRegistration, cache: cache2 = localTicket } = {}) {
    let expired = false, large = false, pages = false;
    let ownCipher;
    const discardShortcut = async () => {
      if (!cache2) return;
      if (cache2 !== localTicket) return cache2(accountKey, null);
      return ownCipher ? cache2(accountKey, null, ownCipher) : false;
    };
    const attempts = /* @__PURE__ */ new Map();
    const reauth = () => Object.assign(Error("\u8D26\u53F7\u767B\u5F55\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55"), { code: "ACCOUNT_REAUTH_REQUIRED" });
    const interrupted = () => Object.assign(Error("\u540C\u6B65\u8FDE\u63A5\u4E2D\u65AD\uFF0C\u672C\u673A\u5185\u5BB9\u5DF2\u4FDD\u7559"), { code: "SYNC_INTERRUPTED" });
    function readOnly(fields2) {
      if (!fields2.token || !Number.isSafeInteger(fields2.base) || fields2.base < 0) return false;
      if (fields2.mode === "roleplay") return fields2.action === "syncRoleplay" && Object.keys(fields2).every((k) => ["action", "token", "mode", "base"].includes(k));
      if (fields2.mode !== "novel") return false;
      const keys = ["token", "action", "mode", "base", "large", "pages", "delta"];
      switch (fields2.action) {
        case "syncNovel":
          if (fields2.inspect !== void 0 && fields2.inspect !== true) return false;
          keys.push("inspect");
          break;
        case "novelHave":
          break;
        case "novelRead":
        case "novelParts":
          if (!Array.isArray(fields2.keys) || !fields2.keys.length || !fields2.keys.every((k) => typeof k === "string" && k.length > 0)) return false;
          keys.push("keys");
          if (fields2.action === "novelRead") keys.push("offset");
          break;
        default:
          return false;
      }
      return Object.keys(fields2).every((k) => keys.includes(k));
    }
    const post = async (fields2, canRead) => {
      if (expired && fields2.token) throw reauth();
      const recoverable = fields2.token && (fields2.mode === "novel" || fields2.mode === "roleplay");
      const lost = (error) => {
        if (recoverable && (error instanceof TypeError || error?.name === "TimeoutError")) throw interrupted();
        throw error;
      };
      const body = JSON.stringify(fields2);
      const signingIn = fields2.action === "login";
      const signal = AbortSignal.timeout(signingIn ? 3e4 : 2e4);
      const loginFailure = (error) => {
        if (signingIn && error?.name === "TimeoutError")
          throw Object.assign(Error("\u767B\u5F55\u8D85\u65F6\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u65B0\u767B\u5F55"), { name: "TimeoutError", code: "LOGIN_TIMEOUT" });
      };
      const send = () => fetch(url, {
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
        if (retried && transient(error)) throw Object.assign(interrupted(), { code: "READ_UNCONFIRMED" });
        if (!read || !transient(error) || signal.aborted || expired || !canRead()) return lost(error);
        retried = true;
        await new Promise((done) => setTimeout(done, 220));
        if (expired || !canRead()) throw Object.assign(Error("\u540C\u6B65\u5DF2\u6682\u505C"), { code: "ACCOUNT_CHANGED" });
        if (signal.aborted) throw interrupted();
        try {
          return await send();
        } catch (next) {
          if (transient(next)) throw Object.assign(interrupted(), { code: "READ_UNCONFIRMED" });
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
          expired = true;
          attempts.clear();
          if (cache2 && cache2 === localTicket) await discardShortcut().catch(() => {
            cacheWarning = true;
          });
          throw reauth();
        }
        if (expired && fields2.token) throw reauth();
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
        if (recoverable && [408, 502, 503, 504].includes(response2.status) && !response2.headers?.has("Retry-After")) throw interrupted();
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
    if (offline && !cache2) throw Error("\u6B64\u8BBE\u5907\u672A\u63D0\u4F9B\u79BB\u7EBF\u89E3\u9501\u5B58\u50A8");
    const accountKey = await digest([url, name]);
    const record = offline ? await cache2(accountKey) : await post({ action: register ? "register" : "login", name, password });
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
    if (!offline && cache2) {
      try {
        const cipher = remember ? await seal("ticket:" + accountKey, 1, { token, expires: Date.now() + 7 * 864e5, ...chapters ? { novelSync: 2 } : {}, ...large ? { novelLarge: 1 } : {}, ...pages ? { novelPages: 1 } : {} }) : null;
        await cache2(accountKey, remember ? { uid, salt, cipher } : null);
        ownCipher = cipher;
      } catch {
        cacheWarning = true;
      }
    }
    async function exchange(db, makeId, journal) {
      if (expired) throw reauth();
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
        return expired;
      },
      async revokeOthers() {
        await post({ action: "revokeOthers", token });
      },
      async logout({ preserveTransfer = false } = {}) {
        const removal = discardShortcut();
        const revoked = offline ? null : post({ action: "logout", token }).catch(() => null);
        expired = true;
        attempts.clear();
        const removed = await removal;
        if (large && !preserveTransfer && removed !== false) await clearTransfer(localBlocks);
        return revoked;
      },
      async sync(db, makeId, journal) {
        try {
          return await exchange(db, makeId, journal);
        } catch (error) {
          if (db.mode !== "novel") throw error;
          if (!chapters && error?.code === "NOVEL_UPGRADE_REQUIRED") {
            chapters = true;
            try {
              return await exchange(db, makeId, journal);
            } catch (retry) {
              error = retry;
            }
          }
          if (!pages && ["NOVEL_PAGES_REQUIRED", "NOVEL_DELTA_REQUIRED"].includes(error?.code)) {
            large = true;
            pages = true;
            return exchange(db, makeId, journal);
          }
          if (large || error?.code !== "NOVEL_LARGE_REQUIRED") throw error;
          large = true;
          return exchange(db, makeId, journal);
        }
      }
    };
  }

  // apps/mobile/ios/lab/client.mjs
  var lab = window.webkit?.messageHandlers?.maguaLab;
  if (!lab) throw Error("\u8BF7\u4F7F\u7528\u72EC\u7ACB\u8054\u6D4B\u6A21\u62DF\u5668");
  var endpoint = "magua-lab/account/v1";
  async function cache(key2, value) {
    const op = value === void 0 ? "readTicket" : value === null ? "deleteTicket" : "writeTicket";
    const response = await lab.postMessage({ op, key: key2, ...value ? { body: JSON.stringify(value) } : {} });
    return response ? JSON.parse(response) : null;
  }
  window.MaguaAvailability = () => availability(endpoint);
  window.MaguaAccount = async (name, password, create, flags) => {
    if (window.maguaIPhoneChatVersion !== roleplaySync) {
      const field = document.getElementById("loginPassword");
      if (field) field.value = "";
      throw Error("\u9875\u9762\u4E0E\u540C\u6B65\u7EC4\u4EF6\u7248\u672C\u4E0D\u4E00\u81F4\u3002\u8BF7\u66F4\u65B0\u9EBB\u74DC\uFF0C\u672C\u673A\u8D44\u6599\u5DF2\u4FDD\u7559\u3002");
    }
    return login(endpoint, name, password, create, { ...flags, cache });
  };
})();
