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

  // apps/companion/account/ticket.mjs
  function store(key, record) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("magua-local-unlock", 1);
      open.onblocked = open.onerror = () => reject(Error("\u8BF7\u68C0\u67E5\u672C\u673A\u5B58\u50A8\u6743\u9650"));
      open.onupgradeneeded = () => open.result.createObjectStore("tickets");
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction("tickets", record === void 0 ? "readonly" : "readwrite");
          const bag = tx.objectStore("tickets");
          const request = record === void 0 ? bag.get(key) : record === null ? bag.delete(key) : bag.put(record, key);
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
    for (const [key, [title, max]] of Object.entries(fields)) {
      const text = data[key] ?? "";
      if (typeof text !== "string" || text.length > max || text.includes("\0")) throw Error(title + " \u9700\u8981\u662F " + max + " \u5B57\u4EE5\u5185\u7684\u6587\u5B57");
      if (text.trim()) result[key] = text.trim();
    }
    return result;
  }

  // apps/companion/friends/stickers.mjs
  var labels = ["\u6536\u5230\u5566", "\u62B1\u62B1", "\u7B49\u4F60\u5440", "\u7B11\u51FA\u58F0", "\u60F3\u4E00\u60F3", "\u665A\u5B89"];
  var stickers = labels.map((x) => "[\u8868\u60C5\xB7" + x + "]");

  // apps/companion/friends/growth.mjs
  function privateSettings(room, entry) {
    if (room.members.length !== 1) return;
    const known = new Set(room.messages.map((m) => m[2]));
    if (entry.learning !== void 0) {
      if (entry.learning !== "begin" && !known.has(entry.learning)) throw Error("\u81EA\u52A8\u8BB0\u5FC6\u7684\u8D77\u70B9\u5DF2\u53D8\u5316");
      room.learning = entry.learning;
    }
    if (entry.forgotten !== void 0) {
      if (!Array.isArray(entry.forgotten) || entry.forgotten.length > known.size || entry.forgotten.some((id) => !known.has(id))) throw Error("\u5FD8\u8BB0\u7684\u6D88\u606F\u4E0D\u5C5E\u4E8E\u8FD9\u6BB5\u5BF9\u8BDD");
      room.forgotten = [...new Set(entry.forgotten)];
      room.pins = (room.pins || []).filter((id) => !room.forgotten.includes(id));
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
      const [author, text, key] = item;
      expect((author === "self" || members.has(author)) && !seen.has(key));
      seen.add(id(key));
      return [author, str(text, 12e3), key];
    });
    return { mode: "friend", title: group ? "\u7FA4\u804A" : people[0].book, name: str(raw.name, 40), people, messages };
  }

  // apps/companion/friends/library.mjs
  var today = (now = Date.now()) => Math.floor((now + 8 * 36e5) / 864e5);
  function empty() {
    return { people: {}, rooms: {}, sources: {}, drafts: {}, pics: {} };
  }
  function newRoom(name, members) {
    return { name, members, bg: "mist", time: "", messages: [], changed: Date.now(), evidence: {} };
  }
  function snapshot(state, id) {
    const r = state.rooms[id];
    return conversation({ mode: "friend", name: r.name, messages: r.messages, people: r.members.map((key) => ({ ...state.people[key], id: key })) });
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
      const key = stable ? item.id : makeId();
      mapping.set(item.id, key);
      catalog[key] = { image: item.image, name: item.name, star: item.star };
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
      const [mid, key] = pair;
      const to = mapping.get(key);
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
        let key2 = mapping.get(person.id);
        if (key2) {
          const local = state.people[key2];
          check(group && local.book === person.book && local.name === person.name);
        } else {
          key2 = stable ? person.id : makeId();
          mapping.set(person.id, key2);
          if (group) {
            state.people[key2] = { name: person.name, book: person.book, guest: true, chapter: 0, max: 0, rate: 0, day: today(), art: "lan" };
          } else {
            const p = { ...person, id: key2, art: "pei" };
            if (entry.limit !== void 0) {
              check(Number.isInteger(entry.limit) && entry.limit >= p.chapter && entry.limit <= p.max);
              p.limit = entry.limit;
            }
            state.people[key2] = p;
            if (entry.photo) state.pics[key2] = picture(entry.photo);
          }
        }
        members.push(key2);
      }
      const key = group ? stable ? entry.rid : makeId() : members[0];
      if (stable) check(typeof key === "string" && /^[a-f0-9]{32}$/.test(key) && !state.rooms[key] && key === entry.rid && (!group || !state.people[key]));
      const r = newRoom(doc.name, members);
      if (!group && entry.card) r.card = privateCard(entry.card);
      if (typeof entry.time === "string" && /^\d\d:\d\d$/.test(entry.time)) r.time = entry.time;
      if (backgrounds.has(entry.bg)) r.bg = entry.bg;
      if (Number.isSafeInteger(entry.changed) && entry.changed > 0) r.changed = Math.min(entry.changed, Date.now());
      r.messages = doc.messages.map(([who, line, id]) => [who === "self" ? "self" : mapping.get(who), line, id]);
      if (!group) for (const [key2, limit] of [["remark", 32], ["memo", 1200]]) {
        if (entry[key2] === void 0) continue;
        check(typeof entry[key2] === "string" && entry[key2].length <= limit);
        if (entry[key2]) r[key2] = entry[key2];
      }
      if (!group && Array.isArray(entry.pins)) r.pins = r.messages.filter((m) => entry.pins.includes(m[2])).map((m) => m[2]).slice(-12);
      privateSettings(r, entry);
      matchMedia(r, entry.media, media.mapping, media.catalog);
      state.rooms[key] = r;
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
  function restore(db, value, makeId) {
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
    return { ...db, friends: state };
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
  function combineRoom(left, right, base, changed, both) {
    const key = (field) => left.rid + ":" + field;
    const meta = (r) => JSON.stringify({ ...r.value, messages: [], limit: r.limit });
    if (meta(left) !== meta(right)) return null;
    const prefix = (x2, y2) => x2.length <= y2.length && x2.every((m, j) => JSON.stringify(m) === JSON.stringify(y2[j]));
    const x = left.value.messages, y = right.value.messages;
    if (!prefix(x, y) && !prefix(y, x)) return null;
    const result = { ...x.length < y.length ? right : left };
    for (const field of roomFields) {
      if (JSON.stringify(left[field]) === JSON.stringify(right[field])) continue;
      if (!base[key("bg")] || both(key(field))) return null;
      result[field] = changed(key(field)) ? right[field] : left[field];
    }
    return result;
  }
  function merge(local, remote, base, a, b, makeId) {
    let conflict = false;
    const changed = (id) => a[id] !== b[id] && b[id] !== base[id];
    const both = (id) => changed(id) && a[id] !== base[id];
    if (local.mode === "novel") {
      if (changed("resume") && !both("resume")) local.resume = remote.resume;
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
            const key = (field) => unit.id + ":" + field;
            if (fields2.every((field) => base[key(field)] && !both(key(field)))) {
              const copy = { ...here.units[i] };
              for (const field of fields2) if (changed(key(field))) copy[field] = unit[field];
              copy.revision = Math.max(unit.revision, copy.revision);
              if (local.resume?.unit === unit.id && unit.text !== here.units[i].text) local.resume = null;
              here.units[i] = copy;
              continue;
            }
            conflict = true;
            here.units.push({ ...unit, id: makeId(), name: unit.name + " \xB7 \u53E6\u4E00\u53F0\u8BBE\u5907\u7684\u7248\u672C" });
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
        const key = "sticker:" + item.id, here = images.get(item.id);
        if (here && (here.image !== item.image || here.name !== item.name)) throw Error("\u8868\u60C5\u7F16\u53F7\u51B2\u7A81\uFF0C\u8BF7\u4FDD\u7559\u672C\u673A\u8BB0\u5F55");
        if (!here || changed(key)) images.set(item.id, item);
      }
      if (images.size) local.album = [...images.values()];
      if (changed("profile") && !both("profile")) local.owner = remote.owner;
      else if (both("profile")) {
        if (base.profile && !profileFields.some((field) => base["profile:" + field])) conflict = true;
        else for (const field of profileFields) {
          const key = "profile:" + field;
          if (both(key)) conflict = true;
          else if (changed(key)) local.owner[field] = remote.owner[field];
        }
      }
      for (const r of remote.rooms) {
        const i = local.rooms.findIndex((t) => t.rid === r.rid);
        if (i < 0) local.rooms.push(r);
        else if (both(r.rid)) {
          const original = local.rooms[i];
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
  async function login(url, name, password, register = false, { offline = false, remember = false, cache: cache2 = localTicket } = {}) {
    const post = async (fields2) => {
      const response = await fetch(url, {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields2),
        signal: AbortSignal.timeout(2e4)
      });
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
    if (!/^[a-f0-9-]{36}$/.test(uid) || typeof salt !== "string" || salt.length !== 43) throw Error("\u65E0\u6CD5\u9A8C\u8BC1\u670D\u52A1");
    const material = await crypto.subtle.importKey("raw", bytes(password), "PBKDF2", false, ["deriveKey"]);
    password = "";
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes("magua-shelf-1:" + salt), iterations: 6e5 }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    async function seal(mode, rev, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: pack(mode, rev, uid) }, key, bytes(JSON.stringify(value)));
      return encode(iv) + encode(new Uint8Array(cipher));
    }
    async function unseal(mode, rev, value) {
      const data = Uint8Array.from(atob(value), (x) => x.charCodeAt(0));
      const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: pack(mode, rev, uid) }, key, data.slice(12));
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
    return { uid, id: name, offline, cacheWarning, async revokeOthers() {
      await post({ action: "revokeOthers", token });
    }, async logout() {
      const removal = cache2 ? cache2(accountKey, null) : Promise.resolve();
      const revoked = post({ action: "logout", token }).catch(() => null);
      await removal;
      return revoked;
    }, async sync(db, makeId) {
      const mode = db.mode;
      const local = project(db), base = db.online || { rev: 0, hashes: {} };
      const hashes = await fingerprints(local);
      const dirty = JSON.stringify(hashes) !== JSON.stringify(base.hashes);
      const body = { action: "sync", token, mode, base: base.rev };
      if (dirty) body.data = await seal(mode, base.rev + 1, local);
      const reply = await post(body);
      if (!reply.data) {
        if (reply.rev !== base.rev + (dirty ? 1 : 0)) throw Error("\u670D\u52A1\u8FD4\u56DE\u7248\u672C\u9519\u8BEF");
        if (!dirty) return null;
        const next2 = restore(db, local, makeId);
        next2.online = { rev: reply.rev, hashes };
        return { next: next2, conflict: false, updated: false };
      }
      if (!Number.isSafeInteger(reply.rev) || reply.rev <= base.rev) throw Error("\u7248\u672C\u5F02\u5E38\uFF0C\u539F\u7A3F\u5DF2\u4FDD\u7559");
      const cloud = await unseal(mode, reply.rev, reply.data);
      const remote = project(restore(db, cloud, makeId));
      const other = await fingerprints(remote);
      const merged = merge(local, remote, base.hashes, hashes, other, makeId);
      const next = restore(db, merged.value, makeId);
      next.online = { rev: reply.rev, hashes: other };
      const retry = JSON.stringify(await fingerprints(project(next))) !== JSON.stringify(other);
      return { next, updated: true, conflict: merged.conflict, retry };
    } };
  }

  // apps/mobile/ios/lab/client.mjs
  var lab = window.webkit?.messageHandlers?.maguaLab;
  if (!lab) throw Error("\u8BF7\u4F7F\u7528\u72EC\u7ACB\u8054\u6D4B\u6A21\u62DF\u5668");
  var endpoint = "magua-lab/account/v1";
  async function cache(key, value) {
    const op = value === void 0 ? "readTicket" : value === null ? "deleteTicket" : "writeTicket";
    const response = await lab.postMessage({ op, key, ...value ? { body: JSON.stringify(value) } : {} });
    return response ? JSON.parse(response) : null;
  }
  window.MaguaAvailability = () => availability(endpoint);
  window.MaguaAccount = (name, password, create, flags) => login(endpoint, name, password, create, { ...flags, cache });
})();
