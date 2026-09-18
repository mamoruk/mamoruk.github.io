(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.RenoCore = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';
  const LIMIT = 1e10;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const fail = message => { throw new Error(message); };
  let sequence = 0;
  function uid() {
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.randomUUID) {
      return globalThis.crypto.randomUUID();
    }
    return 'reno-' + Date.now().toString(36) + '-' + (++sequence).toString(36) + '-' + Math.random().toString(36).slice(2);
  }
  function initialState() {
    return { schemaVersion: 1, revision: 0, items: [], tasks: [], links: [],
      categories: ['局部改造', '定制柜体', '家具', '家电', '软装', '智能家居', '弱电设备', '灯具', '卫浴', '其他'], lastBackup: null };
  }
  function cents(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) fail('金额必须为有限数字');
    const scaled = Math.abs(n) * 100;
    const rounded = Math.floor(scaled + 0.5 + Number.EPSILON * scaled);
    if (!Number.isSafeInteger(rounded)) fail('金额超出精确计算范围');
    return rounded === 0 ? 0 : Math.sign(n) * rounded;
  }
  function money(n) {
    if (n === null || n === undefined || n === '') return '未填写';
    return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(cents(n) / 100);
  }
  function lineTotal(line) {
    if (line.inclusion === 'included' || line.inclusion === 'gift') return 0;
    let value;
    if (line.mode === 'projection') value = line.width * line.height / 1e6 * line.qty * line.price;
    else if (line.mode === 'quantity') value = line.measure * line.qty * line.price;
    else if (line.mode === 'total') value = line.total;
    else return fail('无效的计价模式');
    const result = cents(value) / 100;
    return line.group === 'discount' ? -Math.abs(result) || 0 : result;
  }
  function contractTotal(item) {
    if (item.actual === null || item.actual === undefined) return null;
    return (cents(item.actual) + (item.changes || []).reduce((sum, c) => sum + cents(c.amount), 0)) / 100;
  }
  function itemStats(item) {
    const contract = contractTotal(item);
    const paidCents = (item.payments || []).reduce((sum, p) => sum + (p.kind === 'refund' ? -1 : 1) * cents(p.amount), 0);
    const lines = (item.lines || []).reduce((sum, l) => sum + cents(lineTotal(l)), 0);
    const contractCents = contract === null ? null : cents(contract);
    return { contract, paid: paidCents / 100,
      balance: contract === null ? null : Math.max(contractCents - paidCents, 0) / 100,
      overpaid: contract === null ? 0 : Math.max(paidCents - contractCents, 0) / 100,
      lineTotal: lines / 100, difference: contract === null ? null : (lines - contractCents) / 100 };
  }
  function summarize(items) {
    const result = { committed: 0, planned: 0, total: 0, paid: 0, balance: 0, overpaid: 0, unpriced: 0 };
    for (const item of items) {
      if (item.status === 'cancelled') continue;
      const stats = itemStats(item);
      const amount = item.status === 'planned' ? item.planned : stats.contract;
      const paid = cents(stats.paid);
      result.paid += paid;
      if (amount === null || amount === undefined) { result.unpriced++; continue; }
      const value = cents(amount);
      result[item.status === 'planned' ? 'planned' : 'committed'] += value;
      if (item.status !== 'planned') {
        result.balance += Math.max(value - paid, 0);
        result.overpaid += Math.max(paid - value, 0);
      }
    }
    result.total = result.committed + result.planned;
    for (const key of ['committed', 'planned', 'total', 'paid', 'balance', 'overpaid']) result[key] /= 100;
    return result;
  }
  function safeUrl(url) {
    if (typeof url !== 'string' || url.length > 4096 || /[\u0000-\u0020\u007f]/.test(url)) return '';
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
    } catch (_) { return ''; }
  }
  function record(value, keys, path) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(path + ' 必须是普通对象');
    const names = Reflect.ownKeys(value);
    if (names.length !== keys.length || names.some(k => typeof k !== 'string' || !keys.includes(k)) ||
        keys.some(k => !own(value, k))) fail(path + ' 字段不匹配');
    for (const key of names) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor.enumerable || !own(descriptor, 'value')) fail(path + ' 不允许访问器');
    }
    return value;
  }
  function text(value, path, max = 2000, nonempty = false) {
    if (typeof value !== 'string' || value.length > max || (nonempty && !value.trim()) ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail(path + ' 文本无效');
    return value;
  }
  function number(value, path, nullable = false, signed = false) {
    if (nullable && value === null) return null;
    if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > LIMIT || (!signed && value < 0)) {
      fail(path + ' 数字无效');
    }
    return Object.is(value, -0) ? 0 : value;
  }
  function enumeration(value, options, path) {
    if (!options.includes(value)) fail(path + ' 枚举无效');
    return value;
  }
  function array(value, path, max = 2000) {
    if (!Array.isArray(value) || value.length > max || Reflect.ownKeys(value).length !== value.length + 1) fail(path + ' 数组无效');
    for (let i = 0; i < value.length; i++) {
      const d = Object.getOwnPropertyDescriptor(value, String(i));
      if (!d || !own(d, 'value')) fail(path + ' 数组元素无效');
    }
    return value;
  }
  function date(value, path) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(path + ' 日期无效');
    const parsed = new Date(value + 'T00:00:00.000Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail(path + ' 日期无效');
    return value;
  }
  function iso(value, path, nullable = false) {
    if (nullable && value === null) return null;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) ||
        !Number.isFinite(Date.parse(value))) fail(path + ' ISO 时间无效');
    date(value.slice(0, 10), path);
    return value;
  }
  function idText(value, path) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value) ||
        ['__proto__', 'prototype', 'constructor'].includes(value)) fail(path + ' ID 无效');
    return value;
  }
  function validateArchive(input) {
    record(input, ['schemaVersion', 'revision', 'items', 'tasks', 'links', 'categories', 'lastBackup'], 'state');
    if (input.schemaVersion !== 1 || !Number.isSafeInteger(input.revision) || input.revision < 0) fail('版本或修订号无效');
    const ids = new Set();
    const references = [];
    function id(value) {
      idText(value, 'id');
      if (ids.has(value)) fail('重复 ID: ' + value);
      if (ids.size >= 20000) fail('实体数量超限');
      ids.add(value);
      return value;
    }
    function link(value) {
      record(value, ['id', 'title', 'url'], 'link');
      const url = safeUrl(value.url);
      if (!url) fail('链接 URL 无效');
      return { id: id(value.id), title: text(value.title, 'link.title', 200), url };
    }
    function links(value) {
      // 同时支持全局链接 ID 引用和具有独立 ID 的内嵌链接。
      return array(value, 'links', 100).map(l => {
        if (typeof l !== 'string') return link(l);
        references.push(idText(l, 'link.id'));
        return l;
      });
    }
    function payment(p) {
      record(p, ['id', 'date', 'kind', 'amount', 'note'], 'payment');
      return { id: id(p.id), date: date(p.date, 'payment.date'),
        kind: enumeration(p.kind, ['payment', 'refund'], 'payment.kind'),
        amount: number(p.amount, 'payment.amount'), note: text(p.note, 'payment.note') };
    }
    function line(l) {
      record(l, ['id', 'name', 'group', 'width', 'height', 'depth', 'qty', 'mode', 'unit', 'measure', 'price', 'total', 'inclusion', 'note'], 'line');
      const out = { id: id(l.id), name: text(l.name, 'line.name', 200),
        group: enumeration(l.group, ['cabinet', 'hardware', 'extra', 'discount'], 'line.group') };
      for (const key of ['width', 'height', 'depth', 'qty', 'measure', 'price', 'total']) out[key] = number(l[key], 'line.' + key);
      out.mode = enumeration(l.mode, ['projection', 'quantity', 'total'], 'line.mode');
      out.unit = text(l.unit, 'line.unit', 40);
      out.inclusion = enumeration(l.inclusion, ['extra', 'included', 'gift'], 'line.inclusion');
      out.note = text(l.note, 'line.note');
      number(lineTotal(out), 'line 计算金额', false, true);
      return out;
    }
    function candidate(c) {
      record(c, ['id', 'name', 'price', 'params', 'pros', 'cons', 'url'], 'candidate');
      if (typeof c.url !== 'string' || (c.url !== '' && !safeUrl(c.url))) fail('候选 URL 无效');
      return { id: id(c.id), name: text(c.name, 'candidate.name', 200), price: number(c.price, 'candidate.price', true),
        params: text(c.params, 'candidate.params'), pros: text(c.pros, 'candidate.pros'), cons: text(c.cons, 'candidate.cons'), url: c.url === '' ? '' : safeUrl(c.url) };
    }
    function change(c) {
      record(c, ['id', 'date', 'amount', 'note'], 'change');
      return { id: id(c.id), date: date(c.date, 'change.date'), amount: number(c.amount, 'change.amount', false, true), note: text(c.note, 'change.note') };
    }
    const categories = array(input.categories, 'categories', 100).map(c => text(c, 'category', 80, true));
    if (new Set(categories).size !== categories.length) fail('重复类别');
    const out = { schemaVersion: 1, revision: input.revision, items: [], tasks: [], links: [], categories, lastBackup: iso(input.lastBackup, 'lastBackup', true) };
    out.links = array(input.links, 'state.links', 5000).map(link);
    out.items = array(input.items, 'items', 5000).map(i => {
      record(i, ['id', 'name', 'category', 'kind', 'status', 'install', 'planned', 'actual', 'notes', 'links', 'payments', 'lines', 'candidates', 'changes', 'updatedAt'], 'item');
      const result = { id: id(i.id), name: text(i.name, 'item.name', 200, true), category: text(i.category, 'item.category', 80, true),
        kind: enumeration(i.kind, ['item', 'project'], 'item.kind'),
        status: enumeration(i.status, ['planned', 'ordered', 'arrived', 'done', 'cancelled'], 'item.status'),
        install: enumeration(i.install, ['none', 'pending', 'scheduled', 'installed', 'accepted'], 'item.install'),
        planned: number(i.planned, 'item.planned', true), actual: number(i.actual, 'item.actual', true),
        notes: text(i.notes, 'item.notes', 10000), links: links(i.links), payments: array(i.payments, 'payments').map(payment),
        lines: array(i.lines, 'lines').map(line), candidates: array(i.candidates, 'candidates', 100).map(candidate),
        changes: array(i.changes, 'changes').map(change), updatedAt: iso(i.updatedAt, 'item.updatedAt') };
      if (!categories.includes(result.category)) fail('物品类别不存在');
      const contract = contractTotal(result);
      if (contract !== null) number(contract, '合同总额');
      const stats = itemStats(result);
      for (const k of ['paid', 'lineTotal']) number(stats[k], 'item.' + k, false, true);
      return result;
    });
    out.tasks = array(input.tasks, 'tasks', 5000).map(t => {
      record(t, ['id', 'title', 'status', 'stage', 'due', 'parentId', 'itemId', 'notes', 'links', 'updatedAt'], 'task');
      return { id: id(t.id), title: text(t.title, 'task.title', 200, true),
        status: enumeration(t.status, ['todo', 'doing', 'waiting', 'done', 'cancelled'], 'task.status'), stage: text(t.stage, 'task.stage', 80),
        due: t.due === '' || t.due === ' ' ? t.due : date(t.due, 'task.due'),
        parentId: t.parentId === null ? null : idText(t.parentId, 'parentId'), itemId: t.itemId === null ? null : idText(t.itemId, 'itemId'),
        notes: text(t.notes, 'task.notes', 10000), links: links(t.links), updatedAt: iso(t.updatedAt, 'task.updatedAt') };
    });
    const linkIds = new Set(out.links.map(l => l.id));
    if (references.some(ref => !linkIds.has(ref))) fail('链接引用不存在');
    const itemIds = new Set(out.items.map(i => i.id));
    const tasks = new Map(out.tasks.map(t => [t.id, t]));
    const visited = new Set();
    for (const t of out.tasks) {
      if (t.itemId !== null && !itemIds.has(t.itemId)) fail('关联物品不存在');
      if (t.parentId !== null && !tasks.has(t.parentId)) fail('父任务不存在');
    }
    for (const t of out.tasks) {
      const path = new Set();
      let next = t;
      while (next && !visited.has(next.id)) {
        if (path.has(next.id)) fail('任务父子关系成环');
        path.add(next.id);
        next = next.parentId === null ? null : tasks.get(next.parentId);
      }
      for (const key of path) visited.add(key);
    }
    return out;
  }
  function createArchive(state) {
    return { app: 'renovation-notebook', version: 1, exportedAt: new Date().toISOString(), data: validateArchive(state) };
  }
  function parseArchive(textValue) {
    if (typeof textValue !== 'string' || textValue.length > 20000000) fail('归档文本无效或超限');
    const wrapper = JSON.parse(textValue);
    record(wrapper, ['app', 'version', 'exportedAt', 'data'], 'archive');
    if (wrapper.app !== 'renovation-notebook' || wrapper.version !== 1) fail('归档格式或版本不支持');
    iso(wrapper.exportedAt, 'exportedAt');
    return validateArchive(wrapper.data);
  }
  function normalized(value) {
    if (Array.isArray(value)) return value.map(normalized);
    if (!value || typeof value !== 'object') return value;
    const result = {};
    for (const key of Object.keys(value).sort()) if (key !== 'updatedAt') result[key] = normalized(value[key]);
    return result;
  }
  const equal = (a, b) => JSON.stringify(normalized(a)) === JSON.stringify(normalized(b));
  function combine(current, incoming, choices) {
    const result = { ...current, revision: current.revision + 1, categories: [...new Set([...current.categories, ...incoming.categories])] };
    for (const type of ['items', 'tasks', 'links']) {
      const entries = new Map(current[type].map(entity => [entity.id, entity]));
      for (const entity of incoming[type]) {
        const key = type + ':' + entity.id;
        if (!entries.has(entity.id) || (!equal(entries.get(entity.id), entity) && own(choices, key) && choices[key] === 'incoming')) entries.set(entity.id, entity);
      }
      result[type] = [...entries.values()];
    }
    return validateArchive(result);
  }
  function mergePreview(current, incoming) {
    current = validateArchive(current);
    incoming = validateArchive(incoming);
    // 默认合并也必须通过引用、全局 ID 和成环检查。
    combine(current, incoming, {});
    const preview = { added: { items: [], tasks: [], links: [], categories: incoming.categories.filter(c => !current.categories.includes(c)) }, conflicts: [], duplicates: 0 };
    for (const type of ['items', 'tasks', 'links']) {
      const existing = new Map(current[type].map(entity => [entity.id, entity]));
      for (const entity of incoming[type]) {
        const previous = existing.get(entity.id);
        if (!previous) preview.added[type].push(entity);
        else if (equal(previous, entity)) preview.duplicates++;
        else preview.conflicts.push({ type, id: entity.id, name: entity.name || entity.title, current: previous, incoming: entity });
      }
    }
    return preview;
  }
  function mergeApply(current, incoming, choices = {}) {
    if (!choices || typeof choices !== 'object' || Array.isArray(choices) || ![Object.prototype, null].includes(Object.getPrototypeOf(choices))) fail('合并选择无效');
    for (const key of Reflect.ownKeys(choices)) {
      const descriptor = Object.getOwnPropertyDescriptor(choices, key);
      if (typeof key !== 'string' || !/^(items|tasks|links):[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(key) || !own(descriptor, 'value')) fail('合并选择字段无效');
    }
    return combine(validateArchive(current), validateArchive(incoming), choices);
  }
  return { initialState, uid, money, cents, lineTotal, contractTotal, itemStats, summarize,
    safeUrl, validateArchive, createArchive, parseArchive, mergePreview, mergeApply };
});
