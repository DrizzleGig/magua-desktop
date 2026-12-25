"use strict";
(() => {
  // apps/mobile/ios/lab/transport.mjs
  async function fetch(url, request) {
    if (url !== "magua-lab/account/v1" || request.method !== "POST" || request.redirect !== "error") {
      throw Error("\u6A21\u62DF\u5668\u8D26\u53F7\u8BF7\u6C42\u683C\u5F0F\u9519\u8BEF");
    }
    request.signal.throwIfAborted();
    const reply = await window.webkit.messageHandlers.maguaLab.postMessage({ op: "post", body: request.body });
    request.signal.throwIfAborted();
    return new Response(reply.body, { status: reply.status, headers: { "Content-Type": "application/json" } });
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
    if (candidate && /吗|呢|什么|或者|还是|不叫|如果|试试|也行|看看|再说|开玩笑|可以|可能|也许/u.test(candidate)) return;
    if (rename) return ["\u79F0\u547C", "name", "rename", candidate];
    if (/(?:吗|么|嘛|呢|吧)$/u.test(line)) return;
    if (candidate) return ["\u79F0\u547C", "name", "rename", candidate];
    const style = line.match(/^(?:以后|下次|今后)(?:请|你)?(?:回复|回我|说话|聊的时候)?(简短点|短一点|别太长|详细一点|多说点|展开说|别老反问|别总问我问题|别一直追问|少反问|少问点|多问点|多问我几句|先听我说完|等我说完再给建议|先别急着给建议|先给我个办法|直接给我建议)(?:就好|吧)?$/u);
    if (style) return ["\u76F8\u5904\u4E60\u60EF", /问/u.test(style[1]) ? "style:ask" : /听|建议|办法/u.test(style[1]) ? "style:listen" : "style:length"];
    if (/^(?:以后|请|以后请|我希望你)?(?:说话简短一点|回复短一点|少问一点|多说一点|慢慢说|先听我说|别急着给建议|说话直接一点|多用表情|少用表情|不用每次都反问|别每句都反问|别总追问|可以多问我一点|让我先说完|少给建议)$/u.test(line)) {
      return ["\u76F8\u5904\u4E60\u60EF", /表情/u.test(line) ? "style:emoji" : /说话简短|回复短|多说/u.test(line) ? "style:length" : /追问|反问|多问/u.test(line) ? "style:ask" : "style:listen"];
    }
    const writing = line.match(/^(?:我(?:的小说|最近|已经|正在|刚刚|刚)?(?:在写|在改|写完了|写到|开始写)?)?《([^《》]{1,30})》(?:[，,]?(?:我|已经|刚刚|刚|又)?(?:写到第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:了)?|写到[一二三四五六七八九十百零两0-9]{1,5}万字(?:了)?|写完了|完结了|要重写了|准备重写|暂停了|开始连载了))$/u);
    if (writing) return ["\u5199\u4F5C\u8FD1\u51B5", "writing:" + writing[1]];
    if (/如果|假如|也许|可能|或许|大概|暂时|开玩笑|是不是|喜欢不喜欢/u.test(line)) return;
    const drink = line.match(/^我(?:现在|最近|已经|平常|平时)?(?:(?:不再|不)?喜欢喝|爱喝|不(?:再)?喝|常喝|改喝|喜欢|不喜欢|更喜欢)([\p{Script=Han}]{0,10}(?:茶|牛奶|咖啡|果汁|豆浆|汽水|可乐|酸奶|热水|温水|冰水))(?:了)?$/u);
    if (drink && !/或者|除了|和|也|还是|想|才|并|有时|不会|不想|如果|打算|试试/u.test(drink[1])) return ["\u504F\u597D", "like:" + drink[1]];
    const food = line.match(/^(?:其实)?我(?:现在|其实|最近|已经|平时)?(?:不再喜欢吃|不喜欢吃|喜欢吃|不再爱吃|不爱吃|爱吃|不再吃|不吃|讨厌吃)([\p{Script=Han}]{1,14}?)(?:了)?$/u);
    if (food && !/和|或|也|还是|但|改吃|换成|不想|因为|才|除了|有时|今天|明天|这次/u.test(food[1])) return ["\u504F\u597D", "like:" + food[1]];
    const taste = line.match(/^(?:其实)?我(?:现在|其实|已经|最近)?(?:不再喜欢|不喜欢|更喜欢|喜欢|讨厌|不吃|爱吃)(.{1,32}?)了?$/u);
    if (taste && !/[，,。；;]/u.test(taste[1])) return ["\u504F\u597D", "like:" + taste[1]];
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
        const item = { id, text, kind, index: i, topic: key2.split(":")[1] };
        if (action === "rename") item.alias = day;
        else if (action) item.day = day;
        byTopic.set(key2, item);
      }
    }
    info.facts = [...byTopic.values()];
    return finish();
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
    person.chapter = Math.min(person.limit || person.max, person.chapter + (day - person.day) * person.rate);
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
    const catalog = {}, mapping = /* @__PURE__ */ new Map();
    if (entries === void 0) return { catalog, mapping };
    if (!Array.isArray(entries) || entries.length > 80) throw Error("\u81EA\u5236\u8868\u60C5\u6570\u91CF\u5F02\u5E38");
    for (const item of entries) {
      if (!valid(item?.id) || mapping.has(item.id)) throw Error("\u81EA\u5236\u8868\u60C5\u7F16\u53F7\u5F02\u5E38");
      const key2 = stable ? item.id : makeId();
      mapping.set(item.id, key2);
      catalog[key2] = { image: item.image, name: item.name, star: item.star };
    }
    albumEntries(catalog);
    return { catalog, mapping };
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
      if (!group) for (const [key3, limit] of [["remark", 32], ["memo", 1200]]) {
        if (entry[key3] === void 0) continue;
        check(typeof entry[key3] === "string" && entry[key3].length <= limit);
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
  function locator(books, mark) {
    if (!mark) return null;
    const book = books.find((b) => b.id === mark.book);
    const unit = book?.units.find((u) => u.id === mark.unit);
    if (!unit || unit.revision !== mark.revision || !Number.isSafeInteger(mark.cursor) || mark.cursor < 0 || mark.cursor > unit.text.length) return null;
    return { book: book.id, unit: unit.id, revision: unit.revision, cursor: mark.cursor };
  }
  function project(db) {
    if (db.mode === "novel") return { mode: "novel", resume: locator(db.records, db.resume), books: db.records.map(({ id, title, current, units }) => ({
      id,
      title,
      current,
      units: units.map(({ id: id2, name, text, notes, revision }) => ({ id: id2, name, text, notes, revision }))
    })) };
    if (db.mode !== "roleplay") throw Error("\u8BE5\u7A7A\u95F4\u4E0D\u53C2\u4E0E\u540C\u6B65");
    return { mode: "roleplay", ...JSON.parse(backup(db.friends || empty())) };
  }
  function restore(db, value, makeId, repair = true) {
    if (value.mode !== db.mode || !["roleplay", "novel"].includes(value.mode)) throw Error("\u8D44\u6599\u7A7A\u95F4\u4E0D\u7B26");
    if (db.mode === "novel") {
      let check3 = function(id) {
        if (!/^[a-f0-9]{32}$/.test(id) || ids.has(id)) throw Error("\u7AE0\u8282\u6807\u8BC6\u5F02\u5E38");
        ids.add(id);
      };
      var check2 = check3;
      const ids = /* @__PURE__ */ new Set();
      const records = value.books.map(({ id, title, current, units }) => {
        check3(id);
        if (typeof title !== "string" || !units.some((u) => u.id === current)) throw Error("\u4F5C\u54C1\u7F3A\u5C11\u7AE0\u8282");
        const old2 = db.records.find((b) => b.id === id);
        return { id, title, source: "", current, units: units.map((u) => {
          check3(u.id);
          const { name, text, revision, notes } = u;
          if (![name, text, notes].every((s) => typeof s === "string") || !Number.isSafeInteger(revision) || revision < 1) throw Error("\u7AE0\u8282\u5185\u5BB9\u5F02\u5E38");
          const before = old2?.units.find((t) => t.id === u.id);
          const history = before && before.text !== text ? [before.text, ...before.history].slice(0, 25) : before?.history || [];
          return { id: u.id, input: "", proposal: null, messages: [], ...before, history, name, text, revision, notes };
        }) };
      });
      return { ...db, records, resume: locator(records, value.resume) };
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
  async function fingerprints(val) {
    const entries = [];
    if (val.mode === "novel") {
      if (val.resume) entries.push(["resume", val.resume]);
      for (const b of val.books) {
        entries.push([b.id, [b.title, b.current]], [b.id + ":title", b.title], [b.id + ":current", b.current]);
        for (const u of b.units) {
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
    return Object.fromEntries(await Promise.all(entries.map(async ([id, v]) => [id, await digest(v)])));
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
  async function previousTags(journal, purpose, base, unseal) {
    const value = await journal.load();
    if (typeof value !== "string" || !value.length || value.length > 2048) return [];
    try {
      const prior = await unseal(purpose, base.rev + 1, value);
      if (prior?.baseline !== await digest(base.hashes) || !Array.isArray(prior.tags) || prior.tags.length > 5 || !prior.tags.every((t) => typeof t === "string" && /^[a-zA-Z0-9+/]{43}=$/.test(t))) return [];
      return prior.tags;
    } catch {
      return [];
    }
  }
  async function syncShelf(db, makeId, { post, token, seal, unseal, attempts = /* @__PURE__ */ new Map(), journal, origin }) {
    const mode = db.mode;
    const chat = mode === "roleplay";
    const friends = chat ? recoverFriends(db.friends).state : db.friends;
    const repaired = friends !== db.friends;
    const source = repaired ? { ...db, friends } : db;
    const local = project(source), base = db.online || { rev: 0, hashes: {} };
    const hashes = await fingerprints(local);
    const dirty = differs(hashes, base.hashes);
    const purpose = "upload-proof-v1:" + mode + ":" + origin;
    const sent = attempts.get(mode);
    const tags = journal ? dirty ? await previousTags(journal, purpose, base, unseal) : [] : sent?.base === base.rev ? [...sent.tags] : [];
    const action = chat ? "syncRoleplay" : "sync";
    const body = { action, token, mode, base: base.rev };
    let reply;
    if (chat && dirty && base.rev > 0 && checkWithdrawals(base.hashes, hashes)) {
      const prior = await post({ action, token, mode, base: 0 });
      if (!Number.isSafeInteger(prior.rev) || prior.rev < base.rev || !prior.data) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
      if (prior.rev === base.rev) {
        const saved = await unseal(mode, prior.rev, prior.data);
        const previous = project(restore(db, saved, makeId, false));
        if (preserveWithdrawals(local, previous)) {
          const next2 = restore(db, local, makeId);
          const retry2 = differs(await fingerprints(project(next2)), base.hashes);
          return { next: next2, updated: true, conflict: false, retry: retry2 };
        }
      } else reply = prior;
    }
    if (!reply && dirty && tags.length) {
      const probe = await post(body);
      if (probe.data) reply = probe;
      else if (probe.rev !== base.rev) throw Error("\u670D\u52A1\u8FD4\u56DE\u7248\u672C\u9519\u8BEF");
    }
    if (!reply) {
      if (dirty) {
        body.data = await seal(mode, base.rev + 1, local);
        tags.push(await digest(body.data));
        if (tags.length > 5) tags.shift();
        if (journal) {
          const checkpoint = await seal(purpose, base.rev + 1, { baseline: await digest(base.hashes), tags });
          await journal.save(checkpoint);
        } else attempts.set(mode, { base: base.rev, tags });
      }
      reply = await post(body);
    }
    if (!reply.data) {
      if (reply.rev !== base.rev + (dirty ? 1 : 0)) throw Error("\u670D\u52A1\u8FD4\u56DE\u7248\u672C\u9519\u8BEF");
      if (!dirty) return repaired ? { next: source, conflict: false, updated: true } : null;
      const next2 = restore(db, local, makeId);
      next2.online = { rev: reply.rev, hashes };
      return { next: next2, conflict: false, updated: repaired };
    }
    if (!Number.isSafeInteger(reply.rev) || reply.rev <= base.rev) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
    const cloud = await unseal(mode, reply.rev, reply.data);
    const remote = project(restore(db, cloud, makeId, false));
    const other = await fingerprints(remote);
    const ours = dirty && reply.rev === base.rev + 1 && tags.length > 0 && tags.includes(await digest(reply.data)) && continues(local, remote, base.hashes, hashes, other);
    const merged = merge(local, remote, ours ? other : base.hashes, hashes, other, makeId);
    const next = restore(db, merged.value, makeId);
    next.online = { rev: reply.rev, hashes: other };
    const retry = differs(await fingerprints(project(next)), other);
    return { next, updated: true, conflict: merged.conflict, retry };
  }

  // apps/companion/account/ticket.mjs
  function store(key2, record) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("magua-local-unlock", 1);
      open.onblocked = open.onerror = () => reject(Error("\u8BF7\u68C0\u67E5\u672C\u673A\u5B58\u50A8\u6743\u9650"));
      open.onupgradeneeded = () => open.result.createObjectStore("tickets");
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction("tickets", record === void 0 ? "readonly" : "readwrite");
          const bag = tx.objectStore("tickets");
          const request = record === void 0 ? bag.get(key2) : record === null ? bag.delete(key2) : bag.put(record, key2);
          tx.oncomplete = () => {
            db.close();
            resolve(request.result);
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
  async function login(url, name, password, register = false, { offline = false, remember = false, expectedUid, cache: cache2 = localTicket } = {}) {
    let expired = false;
    const attempts = /* @__PURE__ */ new Map();
    const reauth = () => Object.assign(Error("\u8D26\u53F7\u767B\u5F55\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55"), { code: "ACCOUNT_REAUTH_REQUIRED" });
    const post = async (fields2) => {
      if (expired && fields2.token) throw reauth();
      const response = await fetch(url, {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields2),
        signal: AbortSignal.timeout(2e4)
      });
      if (fields2.token && response.status === 401) {
        expired = true;
        attempts.clear();
        throw reauth();
      }
      if (expired && fields2.token) throw reauth();
      if (fields2.action === "syncRoleplay" && [400, 426].includes(response.status)) {
        throw Object.assign(Error("\u804A\u5929\u540C\u6B65\u9700\u66F4\u65B0\uFF0C\u5DF2\u4FDD\u7559\u672C\u673A\u8BB0\u5F55"), { code: "ROLEPLAY_UPGRADE_REQUIRED" });
      }
      if (!response.ok) throw Error({ 401: "\u8D26\u53F7\u6216\u5BC6\u7801\u4E0D\u6B63\u786E\uFF0C\u6216\u767B\u5F55\u5DF2\u8FC7\u671F", 403: "\u6CE8\u518C\u6682\u672A\u5F00\u653E", 409: "\u8D26\u53F7\u5DF2\u5B58\u5728\u6216\u4E91\u7AEF\u7248\u672C\u4E0D\u7B26", 413: "\u4E66\u67B6\u8D85\u8FC7\u5927\u5C0F\u9650\u5236", 429: "\u8BF7\u6C42\u8FC7\u591A\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5" }[response.status] || "\u670D\u52A1\u6682\u4E0D\u53EF\u7528");
      return response.json();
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
      const data = Uint8Array.from(atob(value), (x) => x.charCodeAt(0));
      const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: pack(mode, rev, uid) }, key2, data.slice(12));
      return JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(raw));
    }
    let ticket = record.token;
    let cacheWarning = false;
    if (offline) {
      try {
        const opened = await unseal("ticket:" + accountKey, 1, record.cipher);
        if (!(opened.expires > Date.now())) throw Error();
        ticket = opened.token;
      } catch {
        throw Error("\u65E0\u6CD5\u79BB\u7EBF\u89E3\u9501\uFF0C\u8BF7\u68C0\u67E5\u5BC6\u7801\u6216\u8054\u7F51\u540E\u91CD\u65B0\u767B\u5F55");
      }
    }
    if (!/^[a-zA-Z0-9_-]{43}$/.test(ticket)) throw Error("\u767B\u5F55\u72B6\u6001\u5F02\u5E38");
    const token = ticket;
    if (!offline && cache2) {
      try {
        const cipher = remember ? await seal("ticket:" + accountKey, 1, { token, expires: Date.now() + 7 * 864e5 }) : null;
        await cache2(accountKey, remember ? { uid, salt, cipher } : null);
      } catch {
        cacheWarning = true;
      }
    }
    return { uid, id: name, offline, cacheWarning, roleplaySync, get reauthRequired() {
      return expired;
    }, async revokeOthers() {
      await post({ action: "revokeOthers", token });
    }, async logout() {
      const removal = cache2 ? cache2(accountKey, null) : Promise.resolve();
      const revoked = post({ action: "logout", token }).catch(() => null);
      await removal;
      return revoked;
    }, async sync(db, makeId, journal) {
      if (expired) throw reauth();
      return syncShelf(db, makeId, { post, token, seal, unseal, attempts, journal, origin: url });
    } };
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
