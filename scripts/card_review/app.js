(() => {
  'use strict';

  const PENDING_KEY = 'cardReview.pending.v2';
  const UI_KEY = 'cardReview.ui.v2';
  const PAGE_SIZES = [6, 12, 24, 48];
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
  const MAX_INLINE_IMAGE_CHARS = 900000;
  const HISTORY_LIMIT = 60;
  const MISSING_VALUES = ['any', 'image', 'name', 'both', 'all'];
  const STATUS_VALUES = ['all', 'image-zh', 'image-en', 'image-unknown', 'review-unconfirmed', 'review-confirmed', 'review-draft'];
  const DEFAULT_FILTERS = () => ({ missing: 'any', status: 'all', type: 'all', set: 'all', q: '' });

  const TYPE_LABELS = {
    gem: '宝石',
    relic: '遗物',
    spell: '法术',
    treasure: '宝藏',
    mage_form: '法师形态',
    breach_upgrade: '裂隙升级',
    power: '能力',
    minion: '爪牙',
    attack: '攻击',
    strike: '打击',
    corruption: '腐化',
    basic: '基础牌',
    starter: '起始牌',
    upgrade: '升级牌',
    trinket: '饰物',
    curse: '诅咒',
  };
  const TYPE_ORDER = ['gem', 'relic', 'spell', 'treasure', 'power', 'attack', 'minion', 'strike', 'corruption', 'breach_upgrade', 'mage_form'];

  const SET_LABELS = {
    wave1: '第 1 波 · 基础版',
    wave1_depths: '第 1 波 · 地底深处',
    wave1_nameless: '第 1 波 · 不可名状',
    wave9: '第 9 波 · 裂隙之外',
    base: '基础版',
    basic_nemesis: '基础天罚牌',
    wave1_crooked_mask: '第 1 波 · 扭曲假面',
    wave1_crooked_mask_corruption: '第 1 波 · 扭曲假面（腐化）',
    wave1_blight_lord: '第 1 波 · 破灭之王',
    wave1_horde_crone: '第 1 波 · 部落女巫',
    wave1_carapace_queen: '第 1 波 · 甲壳女王',
    rageborne: '狂怒之裔',
    wayward_one: '任性之物',
    wave9_oracle_of_filth: '第 9 波 · 污秽神谕',
    wave9_crooked_mask: '第 9 波 · 扭曲假面',
    wave9_crooked_mask_corruption: '第 9 波 · 扭曲假面（腐化）',
    wave9_the_timeless: '第 9 波 · 永恒者',
    wave9_twice_dead_prophet: '第 9 波 · 两度亡者先知',
    wave9_the_terror_in_brass: '第 9 波 · 黄铜恐魔',
  };
  const SET_ORDER = Object.keys(SET_LABELS);

  const OWNER_LABELS = {
    adelheim: '阿德尔海姆',
    brama: '布拉玛',
    jian: '简',
    kadir: '卡迪尔',
    lash: '拉什',
    mist: '米斯特',
    phaedraxa: '菲德拉莎',
    xaxos: '克萨索斯',
    nook: '努克',
    indira: '英迪拉',
    dezmodia: '德兹莫迪娅',
    remnant: '残余者',
    stake: '斯泰克',
    wolf: '沃尔夫',
    inco: '因科',
    qu: '屈',
    tressa: '特蕾莎',
    yan_magda: '扬·玛格达',
    nym: '尼姆',
    reeve: '瑞芙',
    zhana: '泽哈娜',
    malastar: '马拉斯塔',
    rageborne: '狂怒之裔',
    prince_of_gluttons: '暴食王子',
    crooked_mask: '扭曲假面',
    crooked_mask_core: '扭曲假面',
    oracle_of_filth: '污秽神谕',
    twice_dead_prophet: '两度亡者先知',
    the_timeless: '永恒者',
    the_terror_in_brass: '黄铜恐魔',
    carapace_queen: '甲壳女王',
    horde_crone: '部落女巫',
    blight_lord: '破灭之王',
    wayward_one: '任性之物',
  };

  const el = {
    helpBtn: document.getElementById('help-btn'),
    exportBtn: document.getElementById('export-btn'),
    exportLabel: document.getElementById('export-label'),
    statTodo: document.getElementById('stat-todo'),
    statDone: document.getElementById('stat-done'),
    statDoneSub: document.getElementById('stat-done-sub'),
    statNames: document.getElementById('stat-names'),
    statImages: document.getElementById('stat-images'),
    statAll: document.getElementById('stat-all'),
    progressLabel: document.getElementById('progress-label'),
    progressBar: document.getElementById('progress-bar'),
    progressTrack: document.getElementById('progress-track'),
    fMissing: document.getElementById('f-missing'),
    fStatus: document.getElementById('f-status'),
    fType: document.getElementById('f-type'),
    fSet: document.getElementById('f-set'),
    fSearch: document.getElementById('f-search'),
    fReset: document.getElementById('f-reset'),
    bannerRoot: document.getElementById('banner-root'),
    listSummary: document.getElementById('list-summary'),
    list: document.getElementById('list'),
    pager: document.getElementById('pager'),
    lightbox: document.getElementById('lightbox'),
    modalRoot: document.getElementById('modal-root'),
    toastRoot: document.getElementById('toast-root'),
  };

  const store = {
    cards: [],
    byId: new Map(),
    filters: DEFAULT_FILTERS(),
    page: 1,
    pageSize: 12,
    filteredIds: [],
    loading: true,
    loadError: null,
    loadToken: 0,
    activeId: null,
    exportBusy: false,
    lightbox: null,
    modal: null,
    dropTargetId: null,
  };

  const runtime = new Map();
  let searchTimer = null;
  let lastStatusOptionsHtml = '';

  /* ---------------- utilities ---------------- */

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function fmtTime(date) {
    if (!(date instanceof Date)) return '';
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function typeLabel(value) {
    return TYPE_LABELS[value] || value || '';
  }

  function setLabel(value) {
    return SET_LABELS[value] || value || '未分组';
  }

  function ownerLabel(value) {
    return OWNER_LABELS[value] || value || '';
  }

  function typeOrder(value) {
    const idx = TYPE_ORDER.indexOf(value);
    return idx === -1 ? 99 : idx;
  }

  function setOrder(value) {
    const idx = SET_ORDER.indexOf(value);
    return idx === -1 ? 99 : idx;
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(reader.error || new Error('read failed'));
      reader.readAsDataURL(file);
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(reader.error || new Error('read failed'));
      reader.readAsDataURL(blob);
    });
  }

  function imageUrl(cs, kind) {
    return `/image/${encodeURIComponent(cs.id)}/${kind}?v=${cs.imgRev}`;
  }

  function normalizeImageFile(file) {
    if (!file) return file;
    const type = (file.type || '').toLowerCase();
    if (type) return file;
    const match = /\.([a-z0-9]+)$/i.exec(file.name || '');
    const ext = match ? match[1].toLowerCase() : '';
    const map = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
    if (map[ext]) {
      try {
        return new File([file], file.name || `image.${ext}`, { type: map[ext] });
      } catch (err) {
        return file;
      }
    }
    return file;
  }

  function translateServerError(message) {
    const raw = String(message || '未知错误');
    const rules = [
      [/failed to fetch|networkerror|load failed|fetch failed/i, '无法连接本地校对服务，请确认服务仍在运行'],
      [/image is too large|request body is too large/i, '图片过大（单张上限 8 MB）'],
      [/imageData must be|imageData format|imageData is not|imageData is empty|image dimensions/i, '图片格式无效，仅支持 PNG / JPEG / WEBP'],
      [/cannot confirm a draft with no content/i, '草稿内容为空，无法确认'],
      [/missing X-Review|cross-origin|Origin header|Host must be loopback|invalid Host/i, '请求来源校验失败，请通过本机校对服务地址访问'],
      [/name is too long/i, '译名过长（最多 300 字）'],
      [/note is too long/i, '备注过长（最多 20000 字）'],
      [/Content-Type must be application\/json/i, '保存请求格式错误'],
      [/unknown card id/i, '卡牌不存在（可能目录已更新）'],
    ];
    for (const [pattern, zh] of rules) {
      if (pattern.test(raw)) return zh;
    }
    return raw;
  }

  function friendlyError(err) {
    return translateServerError(err && err.message ? err.message : err);
  }

  /* ---------------- card normalization ---------------- */

  function isRealChineseName(zh, en) {
    const value = String(zh || '').trim();
    if (!value) return false;
    if (en && value.toLowerCase() === String(en).trim().toLowerCase()) return false;
    if (!/[\u3400-\u9fff]/.test(value) && /[A-Za-z]/.test(value)) return false;
    return true;
  }

  function normalizeDraft(raw) {
    if (!raw || typeof raw !== 'object') {
      return { name: '', note: '', image: false, confirmed: false };
    }
    return {
      name: typeof raw.name === 'string' ? raw.name : '',
      note: typeof raw.note === 'string' ? raw.note : '',
      image: raw.image === true,
      confirmed: raw.confirmed === true,
    };
  }

  function normalizeCard(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) return null;
    const en = typeof raw.en === 'string' ? raw.en : '';
    const zhRaw = typeof raw.zh === 'string' ? raw.zh : '';
    const zh = isRealChineseName(zhRaw, en) ? zhRaw.trim() : '';
    const statusRaw = typeof raw.imageStatus === 'string' ? raw.imageStatus.trim().toLowerCase() : '';
    const hasZhImage = raw.hasZhImage === true || statusRaw === 'zh';
    const imageStatus = statusRaw || 'unknown';
    let statusGroup = 'unknown';
    if (hasZhImage) statusGroup = 'zh';
    else if (statusRaw === 'en' || statusRaw === 'english') statusGroup = 'en';
    const draft = normalizeDraft(raw.draft);
    const tier = typeof raw.tier === 'number' || typeof raw.tier === 'string' ? raw.tier : null;
    const owner = typeof raw.owner === 'string' ? raw.owner : '';
    const card = {
      id,
      en,
      zh,
      zhRaw,
      type: typeof raw.type === 'string' ? raw.type : '',
      set: typeof raw.set === 'string' ? raw.set : '',
      tier,
      owner,
      hasZhImage,
      imageStatus,
      statusGroup,
      hasEnglish: raw.hasEnglish === true,
      draft,
      missingName: !zh,
      missingImage: !hasZhImage,
    };
    card.needReview = card.missingName || card.missingImage;
    card.typeLabel = typeLabel(card.type);
    card.setLabel = setLabel(card.set);
    card.ownerLabel = ownerLabel(owner);
    return card;
  }

  function imageStatusInfo(card) {
    if (card.hasZhImage) return { label: '中文图就位', tone: 'ok' };
    if (card.statusGroup === 'en') return { label: '缺中文图 · 仅英文图', tone: 'warn' };
    if (card.imageStatus === 'missing') return { label: '缺中文图', tone: 'warn' };
    return { label: '缺中文图 · 图源未知', tone: 'warn' };
  }

  /* ---------------- runtime state ---------------- */

  function createRuntime(card) {
    const draft = card.draft;
    const draftName = draft.name || '';
    const initialName = draftName.trim() ? draftName : (card.zh || '');
    const initialNote = draft.note || '';
    const initialConfirmed = draft.confirmed === true;
    return {
      id: card.id,
      card,
      l: {
        name: initialName,
        note: initialNote,
        confirmed: initialConfirmed,
        clueOnly: !!draft.image && !initialConfirmed,
        pendingImage: undefined,
      },
      saved: {
        name: initialName,
        note: initialNote,
        confirmed: initialConfirmed,
      },
      serverDraft: { ...draft },
      draftDataUrl: draft.image ? undefined : null,
      draftFetch: null,
      preferCurrent: false,
      imgRev: 0,
      timer: null,
      saving: false,
      saveAgain: false,
      inflight: null,
      error: null,
      lastSavedAt: null,
      history: [],
      future: [],
      editSession: null,
      composing: false,
      restored: false,
      historyBusy: false,
    };
  }

  function cardEl(id) {
    if (!id) return null;
    const cards = el.list.querySelectorAll('.card');
    for (const node of cards) {
      if (node.dataset.id === id) return node;
    }
    return null;
  }

  function visibleDraftExists(cs) {
    if (cs.l.pendingImage !== undefined) return cs.l.pendingImage !== null;
    return cs.serverDraft.image === true;
  }

  function visibleDraftData(cs) {
    if (cs.l.pendingImage !== undefined) return cs.l.pendingImage;
    if (cs.serverDraft.image) return typeof cs.draftDataUrl === 'string' ? cs.draftDataUrl : undefined;
    return null;
  }

  function effectiveName(cs) {
    return cs.l.name.trim() || cs.card.zh || '';
  }

  function effectiveImageReady(cs) {
    if (visibleDraftExists(cs)) return !cs.l.clueOnly;
    return cs.card.hasZhImage === true;
  }

  function confirmAssessment(cs) {
    const name = effectiveName(cs);
    const draftVisible = visibleDraftExists(cs);
    const clueBlocks = draftVisible && cs.l.clueOnly === true;
    const imageReady = clueBlocks ? false : (draftVisible ? true : cs.card.hasZhImage === true);
    const reasons = [];
    if (clueBlocks) reasons.push('线索截图不可作为正式卡图');
    else if (!draftVisible && (!name || name === cs.card.zh)) reasons.push('新译名或正式卡图');
    return { ok: reasons.length === 0, reasons, name, imageReady, clueBlocks };
  }

  function hasAnyDraft(cs) {
    const d = cs.serverDraft;
    return !!(d.name || d.note || d.image || d.confirmed || isDirty(cs));
  }

  function isDirty(cs) {
    return (
      cs.l.name !== cs.saved.name ||
      cs.l.note !== cs.saved.note ||
      cs.l.confirmed !== cs.saved.confirmed ||
      cs.l.pendingImage !== undefined
    );
  }

  function saveState(cs) {
    if (cs.saving) return { state: 'saving', text: '保存中…', title: '正在写入本机草稿' };
    if (cs.error) return { state: 'error', text: '保存失败', title: cs.error };
    if (isDirty(cs)) return { state: 'dirty', text: cs.timer ? '待保存…' : '未保存', title: '修改将自动保存' };
    if (cs.lastSavedAt) return { state: 'saved', text: `已保存 ${fmtTime(cs.lastSavedAt)}`, title: '草稿已写入本机' };
    return { state: 'saved', text: '已同步', title: '与本地草稿一致' };
  }

  /* ---------------- local persistence ---------------- */

  function readJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (err) {
      return fallback;
    }
  }

  function collectPending() {
    const out = {};
    for (const cs of runtime.values()) {
      const dirty = isDirty(cs);
      const hasClueDraft = cs.l.clueOnly === true && visibleDraftExists(cs);
      if (!dirty && !hasClueDraft) continue;
      const entry = {};
      if (hasClueDraft) entry.clueOnly = true;
      if (dirty) {
        entry.dirty = true;
        entry.name = cs.l.name;
        entry.note = cs.l.note;
        entry.confirmed = cs.l.confirmed === true && !hasClueDraft;
        entry.clueOnly = cs.l.clueOnly === true;
        if (cs.l.pendingImage === null) {
          entry.imageCleared = true;
        } else if (typeof cs.l.pendingImage === 'string') {
          entry.imageData = cs.l.pendingImage;
        }
      }
      out[cs.id] = entry;
    }
    return out;
  }

  function persistPending() {
    if (!runtime.size) return;
    const map = collectPending();
    for (const key of Object.keys(map)) {
      if (typeof map[key].imageData === 'string' && map[key].imageData.length > MAX_INLINE_IMAGE_CHARS) {
        delete map[key].imageData;
      }
    }
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify(map));
      return;
    } catch (err) {
      // localStorage quota exhausted: keep text edits, drop inline images.
    }
    for (const key of Object.keys(map)) {
      if (map[key].imageData) delete map[key].imageData;
    }
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify(map));
    } catch (err) {
      // ignore storage failures; in-memory state and beforeunload guard still apply
    }
  }

  function restoreLocalState() {
    const map = readJsonStorage(PENDING_KEY, {});
    let restoredCount = 0;
    for (const [id, entry] of Object.entries(map)) {
      const cs = runtime.get(id);
      if (!cs || !entry || typeof entry !== 'object') continue;
      if (entry.dirty === true) {
        let changed = false;
        if (typeof entry.name === 'string' && entry.name !== cs.l.name) {
          cs.l.name = entry.name;
          changed = true;
        }
        if (typeof entry.note === 'string' && entry.note !== cs.l.note) {
          cs.l.note = entry.note;
          changed = true;
        }
        if (typeof entry.confirmed === 'boolean' && entry.confirmed !== cs.l.confirmed) {
          cs.l.confirmed = entry.confirmed;
          changed = true;
        }
        if (typeof entry.clueOnly === 'boolean' && entry.clueOnly !== cs.l.clueOnly) {
          cs.l.clueOnly = entry.clueOnly;
        }
        if (typeof entry.imageCleared === 'boolean' && entry.imageCleared) {
          if (cs.l.pendingImage !== null) {
            cs.l.pendingImage = null;
            cs.draftDataUrl = null;
            cs.imgRev++;
            changed = true;
          }
        } else if (typeof entry.imageData === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(entry.imageData)) {
          if (cs.l.pendingImage !== entry.imageData) {
            cs.l.pendingImage = entry.imageData;
            cs.draftDataUrl = entry.imageData;
            cs.imgRev++;
            changed = true;
          }
        }
        if (changed || isDirty(cs)) {
          if (entry.clueOnly === true && visibleDraftExists(cs)) cs.l.clueOnly = true;
          if (cs.l.clueOnly) cs.l.confirmed = false;
          cs.restored = true;
          restoredCount++;
        }
      }
      if (cs.serverDraft.image && entry.clueOnly === true && !cs.serverDraft.confirmed && !cs.l.confirmed) {
        cs.l.clueOnly = true;
        if (!cs.restored) cs.l.confirmed = false;
      }
    }
    return restoredCount;
  }

  function loadUiState() {
    const raw = readJsonStorage(UI_KEY, null);
    if (!raw) return;
    const f = raw.filters && typeof raw.filters === 'object' ? raw.filters : {};
    const filters = DEFAULT_FILTERS();
    if (MISSING_VALUES.includes(f.missing)) filters.missing = f.missing;
    if (STATUS_VALUES.includes(f.status)) filters.status = f.status;
    if (typeof f.type === 'string') filters.type = f.type;
    if (typeof f.set === 'string') filters.set = f.set;
    store.filters = filters;
    if (PAGE_SIZES.includes(raw.pageSize)) store.pageSize = raw.pageSize;
    if (Number.isInteger(raw.page) && raw.page >= 1) store.page = raw.page;
  }

  function saveUiState() {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({
        filters: { ...store.filters, q: '' },
        pageSize: store.pageSize,
        page: store.page,
      }));
    } catch (err) {
      // ignore
    }
  }

  /* ---------------- filtering / stats ---------------- */

  function matchesFilters(cs, f) {
    const c = cs.card;
    if (f.missing === 'any' && !c.needReview) return false;
    if (f.missing === 'image' && !c.missingImage) return false;
    if (f.missing === 'name' && !c.missingName) return false;
    if (f.missing === 'both' && !(c.missingImage && c.missingName)) return false;
    if (f.status !== 'all') {
      if (f.status === 'image-zh' && c.statusGroup !== 'zh') return false;
      if (f.status === 'image-en' && c.statusGroup !== 'en') return false;
      if (f.status === 'image-unknown' && c.statusGroup !== 'unknown') return false;
      if (f.status === 'review-confirmed' && !cs.l.confirmed) return false;
      if (f.status === 'review-unconfirmed' && cs.l.confirmed) return false;
      if (f.status === 'review-draft' && !hasAnyDraft(cs)) return false;
    }
    if (f.type !== 'all' && c.type !== f.type) return false;
    if (f.set !== 'all' && c.set !== f.set) return false;
    if (f.q) {
      const tokens = f.q.toLowerCase().split(/\s+/).filter(Boolean);
      const haystack = [
        c.id, c.en, c.zh, cs.l.name, c.type, c.typeLabel, c.set, c.setLabel,
        c.owner, c.ownerLabel, c.tier == null ? '' : String(c.tier),
        cs.l.note || '', cs.serverDraft.note || '',
      ].join(' ').toLowerCase();
      for (const token of tokens) {
        if (!haystack.includes(token)) return false;
      }
    }
    return true;
  }

  function computeFilteredIds() {
    const f = store.filters;
    const ids = [];
    for (const card of store.cards) {
      const cs = runtime.get(card.id);
      if (cs && matchesFilters(cs, f)) ids.push(card.id);
    }
    return ids;
  }

  function isEditingInList() {
    const active = document.activeElement;
    if (!active || !el.list.contains(active)) return false;
    return active.tagName === 'INPUT' || active.tagName === 'TEXTAREA';
  }

  function refreshFilteredForStateChange() {
    const f = store.filters;
    if (f.status.indexOf('review-') !== 0 && !f.q) return;
    const nextIds = computeFilteredIds();
    const prevIds = store.filteredIds;
    if (nextIds.length === prevIds.length && nextIds.every((id, index) => id === prevIds[index])) return;
    store.filteredIds = nextIds;
    const pages = Math.max(1, Math.ceil(nextIds.length / store.pageSize));
    const nextPage = clamp(store.page, 1, pages);
    if (nextPage !== store.page) {
      store.page = nextPage;
      saveUiState();
    }
    renderList();
    renderPager();
    updateListSummary();
  }

  function updateStats() {
    if (store.loading) {
      el.statTodo.textContent = '…';
      el.statDone.textContent = '…';
      el.statDoneSub.textContent = '逐张确认后计入';
      el.statNames.textContent = '…';
      el.statImages.textContent = '…';
      el.statAll.textContent = '…';
      el.progressLabel.textContent = '读取中…';
      el.progressBar.style.width = '0%';
      el.progressTrack.setAttribute('aria-valuenow', '0');
      return;
    }
    if (store.loadError) {
      el.statTodo.textContent = '–';
      el.statDone.textContent = '–';
      el.statDoneSub.textContent = '读取失败';
      el.statNames.textContent = '–';
      el.statImages.textContent = '–';
      el.statAll.textContent = '–';
      el.progressLabel.textContent = '–';
      el.progressBar.style.width = '0%';
      el.progressTrack.setAttribute('aria-valuenow', '0');
      return;
    }
    let needCount = 0;
    let confirmed = 0;
    let namesReady = 0;
    let imagesReady = 0;
    for (const card of store.cards) {
      if (!card.needReview) continue;
      needCount++;
      const cs = runtime.get(card.id);
      if (!cs) continue;
      if (cs.l.confirmed) confirmed++;
      if (effectiveName(cs)) namesReady++;
      if (effectiveImageReady(cs)) imagesReady++;
    }
    const pct = needCount ? Math.round((confirmed / needCount) * 100) : 0;
    el.statTodo.textContent = String(needCount);
    el.statDone.textContent = String(confirmed);
    el.statDoneSub.textContent = needCount ? `共 ${needCount} 张需校对` : '暂无缺项';
    el.statNames.textContent = `${namesReady} / ${needCount}`;
    el.statImages.textContent = `${imagesReady} / ${needCount}`;
    el.statAll.textContent = String(store.cards.length);
    el.progressLabel.textContent = `${confirmed} / ${needCount}（${pct}%）`;
    el.progressBar.style.width = pct + '%';
    el.progressTrack.setAttribute('aria-valuenow', String(pct));
    refreshStatusFilterOptions();
  }

  /* ---------------- rendering ---------------- */

  function opt(value, label, count) {
    return `<option value="${esc(value)}">${esc(label)}（${count}）</option>`;
  }

  function statusFilterOptionsHtml(cards) {
    const allRt = [...runtime.values()];
    const statusCounts = {
      'image-zh': cards.filter(c => c.statusGroup === 'zh').length,
      'image-en': cards.filter(c => c.statusGroup === 'en').length,
      'image-unknown': cards.filter(c => c.statusGroup === 'unknown').length,
      'review-unconfirmed': allRt.filter(cs => !cs.l.confirmed).length,
      'review-confirmed': allRt.filter(cs => cs.l.confirmed).length,
      'review-draft': allRt.filter(cs => hasAnyDraft(cs)).length,
    };
    return [
      opt('all', '全部状态', cards.length),
      `<optgroup label="图片状态">`,
      opt('image-zh', '中文图就位', statusCounts['image-zh']),
      opt('image-en', '仅英文图', statusCounts['image-en']),
      opt('image-unknown', '图源未知 / 缺图', statusCounts['image-unknown']),
      `</optgroup>`,
      `<optgroup label="校对状态">`,
      opt('review-unconfirmed', '未确认', statusCounts['review-unconfirmed']),
      opt('review-confirmed', '已确认', statusCounts['review-confirmed']),
      opt('review-draft', '有草稿内容', statusCounts['review-draft']),
      `</optgroup>`,
    ].join('');
  }

  function refreshStatusFilterOptions() {
    if (store.loading || store.loadError) return;
    const html = statusFilterOptionsHtml(store.cards);
    if (html === lastStatusOptionsHtml) return;
    lastStatusOptionsHtml = html;
    el.fStatus.innerHTML = html;
    if (STATUS_VALUES.includes(store.filters.status)) el.fStatus.value = store.filters.status;
  }

  function renderFilterSelects() {
    const cards = store.cards;
    const counts = { any: 0, image: 0, name: 0, both: 0, all: cards.length };
    for (const c of cards) {
      if (c.needReview) counts.any++;
      if (c.missingImage) counts.image++;
      if (c.missingName) counts.name++;
      if (c.missingImage && c.missingName) counts.both++;
    }
    el.fMissing.innerHTML = [
      opt('any', '缺中文图或译名（默认）', counts.any),
      opt('image', '缺中文卡图', counts.image),
      opt('name', '缺中文译名', counts.name),
      opt('both', '图与译名皆缺', counts.both),
      opt('all', '全部卡牌', counts.all),
    ].join('');

    const statusHtml = statusFilterOptionsHtml(cards);
    lastStatusOptionsHtml = statusHtml;
    el.fStatus.innerHTML = statusHtml;

    const typeCounts = new Map();
    for (const c of cards) typeCounts.set(c.type, (typeCounts.get(c.type) || 0) + 1);
    const typeKeys = [...typeCounts.keys()].sort((a, b) => typeOrder(a) - typeOrder(b) || a.localeCompare(b));
    el.fType.innerHTML = [
      opt('all', '全部类型', cards.length),
      ...typeKeys.map(k => opt(k, k ? (TYPE_LABELS[k] ? `${TYPE_LABELS[k]} · ${k}` : k) : '未分类', typeCounts.get(k))),
    ].join('');

    const setCounts = new Map();
    for (const c of cards) setCounts.set(c.set, (setCounts.get(c.set) || 0) + 1);
    const setKeys = [...setCounts.keys()].sort((a, b) => setOrder(a) - setOrder(b) || a.localeCompare(b));
    el.fSet.innerHTML = [
      opt('all', '全部扩展', cards.length),
      ...setKeys.map(k => opt(k, k ? setLabel(k) : '未分组', setCounts.get(k))),
    ].join('');

    const f = store.filters;
    if (!MISSING_VALUES.includes(f.missing)) f.missing = 'any';
    if (!STATUS_VALUES.includes(f.status)) f.status = 'all';
    if (f.type !== 'all' && !typeCounts.has(f.type)) f.type = 'all';
    if (f.set !== 'all' && !setCounts.has(f.set)) f.set = 'all';
    el.fMissing.value = f.missing;
    el.fStatus.value = f.status;
    el.fType.value = f.type;
    el.fSet.value = f.set;
  }

  function syncFilterInputs() {
    el.fMissing.value = store.filters.missing;
    el.fStatus.value = store.filters.status;
    el.fType.value = store.filters.type;
    el.fSet.value = store.filters.set;
    el.fSearch.value = store.filters.q || '';
  }

  function skeletonHtml() {
    const item = `
      <div class="skeleton-card" aria-hidden="true">
        <div class="sk-line"></div>
        <div class="sk-compare"><div class="sk-pane"></div><div class="sk-pane"></div></div>
        <div class="sk-editor"></div>
      </div>`;
    return item + item;
  }

  function errorStateHtml(message) {
    return `
      <div class="state-panel is-error" role="alert">
        <div class="state-icon" aria-hidden="true">!</div>
        <h3>无法读取卡牌目录</h3>
        <p>${esc(message)}</p>
        <button type="button" class="btn btn-gold" data-action="reload">重新载入</button>
      </div>`;
  }

  function emptyStateHtml() {
    if (!store.cards.length) {
      return `
        <div class="state-panel">
          <div class="state-icon" aria-hidden="true">空</div>
          <h3>目录里没有卡牌</h3>
          <p>服务返回了空的卡牌列表，请确认卡牌目录与引擎数据是否完整。</p>
          <button type="button" class="btn btn-gold" data-action="reload">重新载入</button>
        </div>`;
    }
    return `
      <div class="state-panel">
        <div class="state-icon" aria-hidden="true">✓</div>
        <h3>当前筛选下没有卡牌</h3>
        <p>可以调整搜索词或筛选条件；默认只列出缺中文卡图或缺中文译名的卡牌。</p>
        <button type="button" class="btn btn-gold" data-action="reset-filters">显示默认缺项</button>
      </div>`;
  }

  function renderList() {
    if (store.loading) {
      el.list.setAttribute('aria-busy', 'true');
      el.list.innerHTML = skeletonHtml();
      return;
    }
    if (store.loadError) {
      el.list.setAttribute('aria-busy', 'false');
      el.list.innerHTML = errorStateHtml(store.loadError);
      return;
    }
    el.list.setAttribute('aria-busy', 'false');
    const total = store.filteredIds.length;
    if (!total) {
      el.list.innerHTML = emptyStateHtml();
      return;
    }
    const start = (store.page - 1) * store.pageSize;
    const ids = store.filteredIds.slice(start, start + store.pageSize);
    const visible = new Set(ids);
    if (store.activeId && !visible.has(store.activeId)) store.activeId = null;
    el.list.innerHTML = ids.map(id => cardHtml(runtime.get(id))).join('');
    for (const id of ids) {
      const cs = runtime.get(id);
      if (cs && cs.serverDraft.image && cs.draftDataUrl === undefined && !cs.draftFetch) {
        ensureDraftData(cs).catch(() => {});
      }
    }
  }

  function badgesHtml(cs) {
    const c = cs.card;
    const chips = [];
    if (c.missingName) {
      chips.push(effectiveName(cs)
        ? `<span class="chip chip-info">${cs.l.confirmed ? '译名已填' : '译名已填 · 待确认'}</span>`
        : `<span class="chip chip-warn">缺译名</span>`);
    }
    if (visibleDraftExists(cs)) {
      chips.push(cs.l.clueOnly
        ? `<span class="chip chip-clue">线索截图 · 不可确认</span>`
        : `<span class="chip chip-info">草稿卡图</span>`);
    }
    const info = imageStatusInfo(c);
    chips.push(`<span class="chip chip-${info.tone}">${esc(info.label)}</span>`);
    if (cs.l.confirmed) chips.push(`<span class="chip chip-confirmed">✓ 已确认</span>`);
    if (cs.restored) chips.push(`<span class="chip chip-info">已恢复本地修改</span>`);
    return chips.join('');
  }

  function zhDisplay(cs) {
    const hasCurrent = cs.card.hasZhImage === true;
    const draftVisible = visibleDraftExists(cs);
    if (draftVisible && cs.preferCurrent && hasCurrent) {
      return { kind: 'current', src: imageUrl(cs, 'current') };
    }
    if (draftVisible) {
      let src;
      if (typeof cs.l.pendingImage === 'string') src = cs.l.pendingImage;
      else if (typeof cs.draftDataUrl === 'string') src = cs.draftDataUrl;
      else src = imageUrl(cs, 'draft');
      return { kind: 'draft', src, isClue: cs.l.clueOnly === true };
    }
    if (hasCurrent) return { kind: 'current', src: imageUrl(cs, 'current') };
    return { kind: 'none', src: null };
  }

  function zhPaneInner(cs) {
    const disp = zhDisplay(cs);
    const draftVisible = visibleDraftExists(cs);
    const hasCurrent = cs.card.hasZhImage === true;
    let badge = '';
    if (disp.kind === 'draft') {
      badge = disp.isClue
        ? `<span class="pane-badge is-clue">线索截图 · 仅线索</span>`
        : `<span class="pane-badge">草稿图</span>`;
    } else if (disp.kind === 'current') {
      badge = hasCurrent && draftVisible
        ? `<span class="pane-badge is-muted">原中文图</span>`
        : `<span class="pane-badge">当前中文图</span>`;
    }
    const tools = [];
    if (draftVisible && hasCurrent) {
      tools.push(cs.preferCurrent
        ? `<button type="button" class="mini-btn" data-action="toggle-current">改看草稿图</button>`
        : `<button type="button" class="mini-btn" data-action="toggle-current">改看当前图</button>`);
    }
    if (draftVisible && cs.l.clueOnly) {
      tools.push(`<button type="button" class="mini-btn mini-btn-gold" data-action="promote" title="确认这张截图可作为正式中文卡图">转为正式卡图</button>`);
    }
    if (disp.src) {
      tools.push(`<button type="button" class="mini-btn" data-action="zoom" data-kind="zh">放大</button>`);
    }
    let body;
    if (disp.src) {
      body = `<button type="button" class="img-button" data-action="zoom" data-kind="zh" aria-label="放大查看中文卡面"><img class="card-img" data-role="zh-img" src="${esc(disp.src)}" alt="中文卡面 ${esc(cs.id)}" loading="lazy" draggable="false"></button>`;
    } else {
      const sub = cs.card.statusGroup === 'en'
        ? '当前仅有英文原图，中文卡面缺失。可拖入图片、选择文件，或点击卡片后按 Ctrl+V 粘贴截图线索。'
        : '暂无中文卡面。可拖入图片、选择文件，或点击卡片后按 Ctrl+V 粘贴截图线索。';
      body = `<div class="img-empty"><span class="empty-mark" aria-hidden="true">中</span><strong>暂无中文卡面</strong><small>${sub}</small></div>`;
    }
    return `
      <figcaption>
        <span class="pane-label">中文卡面</span>
        ${badge}
        <span class="pane-tools">${tools.join('')}</span>
      </figcaption>
      <div class="pane-body" data-role="zh-body">${body}</div>
      <div class="drop-overlay" aria-hidden="true"><span>松开以放入中文卡图<small>作为正式草稿图保存</small></span></div>`;
  }

  function enPaneInner(cs) {
    const c = cs.card;
    const tools = c.hasEnglish
      ? `<span class="pane-tools"><button type="button" class="mini-btn" data-action="zoom" data-kind="en">放大</button></span>`
      : `<span class="pane-tools"><span class="pane-badge is-muted">无图</span></span>`;
    const body = c.hasEnglish
      ? `<button type="button" class="img-button" data-action="zoom" data-kind="en" aria-label="放大查看英文卡面"><img class="card-img" data-role="en-img" src="${esc(imageUrl(cs, 'english'))}" alt="英文卡面 ${esc(c.en || cs.id)}" loading="lazy" draggable="false"></button>`
      : `<div class="img-empty"><span class="empty-mark" aria-hidden="true">EN</span><strong>暂无英文卡面</strong><small>无法进行中英卡面对照。</small></div>`;
    return `
      <figcaption>
        <span class="pane-label">英文原卡面</span>
        ${tools}
      </figcaption>
      <div class="pane-body">${body}</div>`;
  }

  function saveStatusHtml(cs) {
    const st = saveState(cs);
    return `<span class="save-status" data-role="save-status" data-state="${st.state}" title="${esc(st.title || st.text)}">${esc(st.text)}</span>`;
  }

  function confirmHintHtml(cs) {
    if (cs.l.confirmed) {
      return `<span class="confirm-hint is-confirmed" data-role="confirm-hint">已确认；修改译名或卡图会自动撤回</span>`;
    }
    const a = confirmAssessment(cs);
    if (a.ok) {
      return `<span class="confirm-hint is-ready" data-role="confirm-hint">${a.imageReady && a.name ? '译名与卡图齐备，可确认' : a.name ? '可先确认译名，卡图暂缺' : '可先确认卡图，译名暂缺'}</span>`;
    }
    return `<span class="confirm-hint is-blocked" data-role="confirm-hint">还缺：${esc(a.reasons.join('、'))}</span>`;
  }

  function cardHtml(cs) {
    const c = cs.card;
    const title = cs.l.name.trim();
    const tags = [];
    if (c.typeLabel) tags.push(`<span class="tag tag-type" title="类型：${esc(c.type)}">${esc(c.typeLabel)}</span>`);
    if (c.setLabel) tags.push(`<span class="tag tag-set" title="扩展：${esc(c.set)}">${esc(c.setLabel)}</span>`);
    if (c.tier !== null && c.tier !== undefined && c.tier !== '') tags.push(`<span class="tag tag-tier">阶段 ${esc(String(c.tier))}</span>`);
    if (c.owner) tags.push(`<span class="tag tag-owner" title="归属：${esc(c.owner)}">${esc(c.ownerLabel)}</span>`);
    const existingBadge = c.zh && title && title !== c.zh
      ? `<span class="zh-existing" title="原始中文译名">现有：${esc(c.zh)}</span>`
      : '';
    const assessment = confirmAssessment(cs);
    const confirmClasses = cs.l.confirmed ? ' is-confirmed' : (assessment.ok ? '' : ' is-blocked');
    const confirmTitle = cs.l.confirmed ? '再次点击撤销确认' : (assessment.ok ? '确认本张的译名与卡图' : `暂不能确认：还缺 ${assessment.reasons.join('、')}`);
    const placeholder = c.zh ? '如需修改现有译名，请在此输入…' : '填写中文译名（未核实请留空）';
    const existingHint = c.zh
      ? `<span class="hint">现有译名：<b>${esc(c.zh)}</b></span>`
      : `<span class="hint hint-missing">现有译名缺失，请核实后填写</span>`;
    return `
      <article class="card${cs.l.confirmed ? ' is-confirmed' : ''}${cs.l.clueOnly && visibleDraftExists(cs) ? ' has-clue' : ''}${store.activeId === cs.id ? ' is-active' : ''}" data-id="${esc(c.id)}" tabindex="0" aria-label="卡牌 ${esc(c.id)}">
        <header class="card-top">
          <div class="card-ident">
            <code class="id-chip" title="卡牌 ID">${esc(c.id)}</code>
            <h2 class="card-zh-title${title ? '' : ' is-empty'}" data-role="zh-title">${title ? esc(title) : '（未填中文译名）'}</h2>
            ${c.en ? `<span class="card-en" title="英文名">${esc(c.en)}</span>` : ''}
            ${existingBadge}
          </div>
          <div class="card-meta">${tags.join('')}</div>
          <div class="card-badges" data-role="badges">${badgesHtml(cs)}</div>
        </header>
        <div class="compare">
          <figure class="pane pane-zh" data-role="pane-zh">${zhPaneInner(cs)}</figure>
          <figure class="pane pane-en" data-role="pane-en">${enPaneInner(cs)}</figure>
        </div>
        <div class="editor">
          <div class="editor-grid">
            <div class="field">
              <div class="field-head">
                <label for="name-${esc(c.id)}">中文译名</label>
                ${existingHint}
              </div>
              <input id="name-${esc(c.id)}" class="input name-input" data-role="name" type="text" maxlength="300" autocomplete="off" spellcheck="false" value="${esc(cs.l.name)}" placeholder="${esc(placeholder)}">
            </div>
            <div class="field">
              <div class="field-head">
                <label for="note-${esc(c.id)}">文件夹线索 / 截图备注</label>
                <span class="hint">记录素材路径、截图来源或待核对事项（不参与回填）</span>
              </div>
              <textarea id="note-${esc(c.id)}" class="input note-input" data-role="note" rows="2" maxlength="20000" placeholder="例：TTS Mods/Images/Wave1/… 或 截自规则书 P12，待核对">${esc(cs.l.note)}</textarea>
            </div>
          </div>
          <div class="editor-actions">
            <div class="action-group">
              <button type="button" class="btn btn-sm" data-action="pick-file">选择图片</button>
              <button type="button" class="btn btn-sm" data-action="paste" title="点击后按 Ctrl+V 粘贴截图，或授权读取剪贴板">粘贴截图</button>
              <button type="button" class="btn btn-sm btn-quiet" data-action="clear-image" data-role="clear-image"${visibleDraftExists(cs) ? '' : ' hidden'}>清除草稿图</button>
              <input type="file" data-role="file" accept="image/png,image/jpeg,image/webp" hidden>
            </div>
            <div class="action-group">
              <button type="button" class="btn btn-sm btn-quiet" data-action="undo" data-role="undo" title="撤销 (Ctrl+Z)"${cs.history.length ? '' : ' disabled'}>↶ 撤销</button>
              <button type="button" class="btn btn-sm btn-quiet" data-action="redo" data-role="redo" title="重做 (Ctrl+Shift+Z)"${cs.future.length ? '' : ' disabled'}>↷ 重做</button>
            </div>
            <div class="save-area">
              ${saveStatusHtml(cs)}
              <button type="button" class="btn btn-sm btn-retry" data-action="retry" data-role="retry"${cs.error ? '' : ' hidden'}>重试</button>
            </div>
            <div class="confirm-area">
              ${confirmHintHtml(cs)}
              <button type="button" class="btn btn-confirm${confirmClasses}" data-action="confirm" data-role="confirm-btn" aria-pressed="${cs.l.confirmed ? 'true' : 'false'}" title="${esc(confirmTitle)}">${cs.l.confirmed ? '✓ 已确认' : '确认本张'}</button>
            </div>
          </div>
        </div>
      </article>`;
  }

  function pageButtonsHtml(current, total) {
    if (total <= 1) return '';
    const pages = new Set([1, total, current - 1, current, current + 1]);
    if (current <= 3) { pages.add(2); pages.add(3); pages.add(4); }
    if (current >= total - 2) { pages.add(total - 1); pages.add(total - 2); pages.add(total - 3); }
    const sorted = [...pages].filter(p => p >= 1 && p <= total).sort((a, b) => a - b);
    const out = [];
    let prev = 0;
    for (const p of sorted) {
      if (prev && p - prev > 1) out.push(`<span class="pager-gap">…</span>`);
      out.push(`<button type="button" class="pager-num${p === current ? ' is-current' : ''}" data-action="goto-page" data-page="${p}"${p === current ? ' aria-current="page"' : ''} aria-label="第 ${p} 页">${p}</button>`);
      prev = p;
    }
    return out.join('');
  }

  function renderPager() {
    if (store.loading || store.loadError || !store.cards.length) {
      el.pager.innerHTML = '';
      return;
    }
    const total = store.filteredIds.length;
    const pages = Math.max(1, Math.ceil(total / store.pageSize));
    const start = total ? (store.page - 1) * store.pageSize + 1 : 0;
    const end = Math.min(total, store.page * store.pageSize);
    el.pager.innerHTML = `
      <div class="pager-info">共 <b>${total}</b> 张结果 · 第 ${store.page} / ${pages} 页${total ? ` · 显示 ${start}–${end}` : ''}</div>
      <div class="pager-nav">
        <button type="button" class="pager-btn" data-action="prev-page"${store.page <= 1 ? ' disabled' : ''}>‹ 上一页</button>
        <div class="pager-pages">${pageButtonsHtml(store.page, pages)}</div>
        <button type="button" class="pager-btn" data-action="next-page"${store.page >= pages ? ' disabled' : ''}>下一页 ›</button>
      </div>
      <label class="pager-size">每页
        <span class="select-wrap"><select id="page-size" aria-label="每页显示数量">${PAGE_SIZES.map(n => `<option value="${n}"${n === store.pageSize ? ' selected' : ''}>${n}</option>`).join('')}</select></span>
        张
      </label>`;
  }

  function updateListSummary() {
    if (store.loading) {
      el.listSummary.innerHTML = `<span>正在读取卡牌目录与草稿…</span>`;
      return;
    }
    if (store.loadError) {
      el.listSummary.innerHTML = `<span class="dim">卡牌目录读取失败</span>`;
      return;
    }
    const total = store.filteredIds.length;
    const all = store.cards.length;
    const target = store.activeId
      ? `<code>${esc(store.activeId)}</code>`
      : `<span class="dim">未选中 · 点击卡牌后 Ctrl+V</span>`;
    el.listSummary.innerHTML = `<span>筛选结果 <b>${total}</b> 张 <span class="dim">/ 全部 ${all} 张</span></span><span class="paste-target">粘贴目标：${target}<span class="dim"> · Alt+←/→ 翻页</span></span>`;
  }

  function renderBanners() {
    const html = [];
    const failed = [...runtime.values()].filter(cs => cs.error);
    if (failed.length) {
      html.push(`
        <div class="banner banner-error" role="alert">
          <span class="banner-icon" aria-hidden="true">!</span>
          <div class="banner-text"><strong>${failed.length} 张卡牌保存失败</strong><span>本地修改仍保留，不会丢失；请检查本地服务后重试。</span></div>
          <button type="button" class="btn btn-sm" data-banner-action="retry-all">全部重试</button>
        </div>`);
    }
    const restored = [...runtime.values()].filter(cs => cs.restored && isDirty(cs));
    if (restored.length) {
      html.push(`
        <div class="banner banner-info" role="status">
          <span class="banner-icon" aria-hidden="true">↺</span>
          <div class="banner-text"><strong>已恢复 ${restored.length} 张上次未保存的本地修改</strong><span>正在自动重新保存；保存成功后此提示消失。</span></div>
          <button type="button" class="btn btn-sm btn-quiet" data-banner-action="dismiss-restored">知道了</button>
        </div>`);
    }
    el.bannerRoot.innerHTML = html.join('');
  }

  function renderFilteredList(options) {
    const opts = options || {};
    store.filteredIds = computeFilteredIds();
    const total = store.filteredIds.length;
    const pages = Math.max(1, Math.ceil(total / store.pageSize));
    store.page = clamp(store.page, 1, pages);
    renderList();
    renderPager();
    updateListSummary();
    if (opts.scroll) {
      el.list.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  }

  function renderAll() {
    if (store.loading || store.loadError) {
      renderList();
      renderPager();
      updateListSummary();
      updateStats();
      renderBanners();
      return;
    }
    renderFilterSelects();
    syncFilterInputs();
    renderFilteredList({ scroll: false });
    updateStats();
    renderBanners();
  }

  function setActive(id) {
    if (store.activeId === id) return;
    store.activeId = id;
    for (const node of el.list.querySelectorAll('.card')) {
      node.classList.toggle('is-active', node.dataset.id === id);
    }
    updateListSummary();
  }

  function updateCardChrome(id) {
    const cs = runtime.get(id);
    if (!cs) return;
    if (!isDirty(cs) && !cs.saving) {
      // keep restored marker until saved; clean non-restored cards drop it
      if (!cs.error) cs.restored = cs.restored && isDirty(cs);
    }
    const elCard = cardEl(id);
    if (!elCard) return;
    const draftVisible = visibleDraftExists(cs);
    elCard.classList.toggle('is-confirmed', cs.l.confirmed);
    elCard.classList.toggle('has-clue', draftVisible && cs.l.clueOnly);
    elCard.classList.toggle('is-active', store.activeId === id);
    const titleEl = elCard.querySelector('[data-role="zh-title"]');
    if (titleEl) {
      const title = cs.l.name.trim();
      titleEl.textContent = title || '（未填中文译名）';
      titleEl.classList.toggle('is-empty', !title);
    }
    const badgesEl = elCard.querySelector('[data-role="badges"]');
    if (badgesEl) badgesEl.innerHTML = badgesHtml(cs);
    const st = saveState(cs);
    const statusEl = elCard.querySelector('[data-role="save-status"]');
    if (statusEl) {
      statusEl.dataset.state = st.state;
      statusEl.textContent = st.text;
      statusEl.title = st.title || st.text;
    }
    const retryBtn = elCard.querySelector('[data-role="retry"]');
    if (retryBtn) retryBtn.hidden = !cs.error;
    const undoBtn = elCard.querySelector('[data-role="undo"]');
    if (undoBtn) undoBtn.disabled = cs.history.length === 0;
    const redoBtn = elCard.querySelector('[data-role="redo"]');
    if (redoBtn) redoBtn.disabled = cs.future.length === 0;
    const clearBtn = elCard.querySelector('[data-role="clear-image"]');
    if (clearBtn) clearBtn.hidden = !draftVisible;
    const hintEl = elCard.querySelector('[data-role="confirm-hint"]');
    if (hintEl) hintEl.outerHTML = confirmHintHtml(cs);
    const confirmBtn = elCard.querySelector('[data-role="confirm-btn"]');
    if (confirmBtn) {
      const assessment = confirmAssessment(cs);
      confirmBtn.classList.toggle('is-confirmed', cs.l.confirmed);
      confirmBtn.classList.toggle('is-blocked', !cs.l.confirmed && !assessment.ok);
      confirmBtn.textContent = cs.l.confirmed ? '✓ 已确认' : '确认本张';
      confirmBtn.setAttribute('aria-pressed', cs.l.confirmed ? 'true' : 'false');
      confirmBtn.title = cs.l.confirmed
        ? '再次点击撤销确认'
        : (assessment.ok ? '确认本张的译名与卡图' : `暂不能确认：还缺 ${assessment.reasons.join('、')}`);
    }
  }

  function updateZhPane(cs) {
    const elCard = cardEl(cs.id);
    if (!elCard) return;
    const pane = elCard.querySelector('.pane-zh');
    if (pane) pane.innerHTML = zhPaneInner(cs);
  }

  function updateVisibleChrome() {
    for (const node of el.list.querySelectorAll('.card')) {
      updateCardChrome(node.dataset.id);
    }
  }

  /* ---------------- loading ---------------- */

  async function loadCards() {
    const token = ++store.loadToken;
    store.loading = true;
    store.loadError = null;
    renderList();
    renderPager();
    updateListSummary();
    updateStats();
    el.bannerRoot.innerHTML = '';
    try {
      const res = await fetch('/api/cards', { cache: 'no-store', headers: { Accept: 'application/json' } });
      let data = null;
      try {
        data = await res.json();
      } catch (err) {
        data = null;
      }
      if (!res.ok) {
        throw new Error((data && data.error) || `HTTP ${res.status}`);
      }
      if (!data || !Array.isArray(data.cards)) {
        throw new Error('接口返回格式不正确（缺少 cards 数组）');
      }
      if (token !== store.loadToken) return;
      initData(data.cards);
    } catch (err) {
      if (token !== store.loadToken) return;
      store.loading = false;
      store.loadError = err && /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(String(err.message || ''))
        ? '无法连接本地校对服务，请确认已通过 Card Review.bat 或 server.py 启动并打开本页。'
        : friendlyError(err);
      renderAll();
    }
  }

  function initData(rawCards) {
    runtime.clear();
    store.cards = [];
    store.byId = new Map();
    for (const raw of rawCards) {
      const card = normalizeCard(raw);
      if (!card || store.byId.has(card.id)) continue;
      store.byId.set(card.id, card);
      store.cards.push(card);
      runtime.set(card.id, createRuntime(card));
    }
    store.loading = false;
    store.loadError = null;
    const restored = restoreLocalState();
    renderFilterSelects();
    syncFilterInputs();
    renderFilteredList({ scroll: false });
    updateStats();
    renderBanners();
    persistPending();
    if (restored) {
      for (const cs of runtime.values()) {
        if (cs.restored && isDirty(cs)) runSave(cs.id);
      }
    }
  }

  /* ---------------- save pipeline ---------------- */

  function scheduleSave(id, delay) {
    const cs = runtime.get(id);
    if (!cs) return;
    clearTimeout(cs.timer);
    cs.timer = setTimeout(() => {
      cs.timer = null;
      runSave(id);
    }, typeof delay === 'number' ? delay : 650);
    persistPending();
    updateCardChrome(id);
  }

  function runSave(id) {
    const cs = runtime.get(id);
    if (!cs) return Promise.resolve();
    clearTimeout(cs.timer);
    cs.timer = null;
    if (cs.saving) {
      cs.saveAgain = true;
      return cs.inflight || Promise.resolve();
    }
    if (!isDirty(cs)) {
      updateCardChrome(id);
      return Promise.resolve();
    }
    cs.saving = true;
    cs.saveAgain = false;
    cs.error = null;
    updateCardChrome(id);
    renderBanners();

    const snapshot = {
      name: cs.l.name,
      note: cs.l.note,
      confirmed: cs.l.confirmed,
    };
    const imageSent = cs.l.pendingImage;
    const payload = {
      id: cs.id,
      name: snapshot.name,
      note: snapshot.note,
      confirmed: snapshot.confirmed,
    };
    if (imageSent !== undefined) payload.imageData = imageSent;

    cs.inflight = (async () => {
      try {
        const res = await fetch('/api/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Review': '1' },
          body: JSON.stringify(payload),
        });
        let data = null;
        try {
          data = await res.json();
        } catch (err) {
          data = null;
        }
        if (!res.ok || !data || data.error || data.ok !== true) {
          const raw = (data && data.error) || `HTTP ${res.status}`;
          throw new Error(raw);
        }
        cs.serverDraft = normalizeDraft(data.draft);
        cs.saved = { name: snapshot.name, note: snapshot.note, confirmed: snapshot.confirmed };
        if (imageSent !== undefined) {
          if (cs.l.pendingImage === imageSent) {
            cs.l.pendingImage = undefined;
            cs.draftDataUrl = typeof imageSent === 'string' ? imageSent : null;
          }
          cs.imgRev++;
        }
        cs.lastSavedAt = new Date();
        cs.error = null;
        if (!isDirty(cs)) cs.restored = false;
      } catch (err) {
        cs.error = friendlyError(err);
      } finally {
        cs.saving = false;
        cs.inflight = null;
        persistPending();
        updateCardChrome(id);
        updateStats();
        renderBanners();
        if (!isEditingInList()) refreshFilteredForStateChange();
        if (!cs.error && (cs.saveAgain || isDirty(cs))) {
          cs.saveAgain = false;
          runSave(id);
        } else {
          cs.saveAgain = false;
        }
      }
    })();
    return cs.inflight;
  }

  async function flushAll() {
    if (!runtime.size) return;
    for (const cs of runtime.values()) {
      if (cs.timer) {
        clearTimeout(cs.timer);
        cs.timer = null;
      }
    }
    const attempted = new Set();
    for (let pass = 0; pass < 8; pass++) {
      const pending = [];
      for (const cs of runtime.values()) {
        if (cs.saving) {
          pending.push(cs);
        } else if (!attempted.has(cs.id) && (cs.saveAgain || isDirty(cs))) {
          pending.push(cs);
        }
      }
      if (!pending.length) break;
      await Promise.all(pending.map(cs => {
        if (cs.saving) {
          attempted.add(cs.id);
          return cs.inflight || Promise.resolve();
        }
        attempted.add(cs.id);
        return runSave(cs.id);
      }));
    }
    updateVisibleChrome();
    updateStats();
    renderBanners();
  }

  /* ---------------- history / undo ---------------- */

  function pushHistoryRaw(cs, draftImage) {
    cs.history.push({
      name: cs.l.name,
      note: cs.l.note,
      confirmed: cs.l.confirmed,
      clueOnly: cs.l.clueOnly,
      draftImage: draftImage,
    });
    if (cs.history.length > HISTORY_LIMIT) cs.history.shift();
    cs.future = [];
  }

  function pushHistory(cs) {
    pushHistoryRaw(cs, undefined);
  }

  async function ensureDraftData(cs) {
    if (cs.l.pendingImage !== undefined) return cs.l.pendingImage;
    if (!cs.serverDraft.image) return null;
    if (typeof cs.draftDataUrl === 'string') return cs.draftDataUrl;
    if (cs.draftFetch) return cs.draftFetch;
    cs.draftFetch = (async () => {
      try {
        const res = await fetch(imageUrl(cs, 'draft'), { cache: 'no-store' });
        if (!res.ok) return null;
        const blob = await res.blob();
        const dataUrl = await blobToDataUrl(blob);
        if (cs.l.pendingImage === undefined && cs.serverDraft.image && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(dataUrl)) {
          cs.draftDataUrl = dataUrl;
        }
        return dataUrl;
      } catch (err) {
        return null;
      } finally {
        cs.draftFetch = null;
      }
    })();
    return cs.draftFetch;
  }

  async function stepHistory(cs, isRedo) {
    if (cs.historyBusy) return;
    const stack = isRedo ? cs.future : cs.history;
    const other = isRedo ? cs.history : cs.future;
    if (!stack.length) return;
    cs.historyBusy = true;
    cs.editSession = null;
    try {
      const snap = stack.pop();
      let inverseDraft;
      if (snap.draftImage !== undefined) {
        inverseDraft = await ensureDraftData(cs);
      }
      const inverse = {
        name: cs.l.name,
        note: cs.l.note,
        confirmed: cs.l.confirmed,
        clueOnly: cs.l.clueOnly,
        draftImage: snap.draftImage !== undefined ? inverseDraft : undefined,
      };
      other.push(inverse);
      if (other.length > HISTORY_LIMIT) other.shift();
      applySnapshot(cs, snap);
    } finally {
      cs.historyBusy = false;
    }
  }

  function applySnapshot(cs, snap) {
    cs.l.name = snap.name;
    cs.l.note = snap.note;
    cs.l.confirmed = snap.confirmed;
    cs.l.clueOnly = snap.clueOnly;
    if (snap.draftImage !== undefined) {
      cs.preferCurrent = false;
      if (snap.draftImage === null) {
        if (cs.serverDraft.image || cs.l.pendingImage !== undefined) cs.l.pendingImage = null;
        else cs.l.pendingImage = undefined;
        cs.draftDataUrl = null;
      } else {
        cs.l.pendingImage = snap.draftImage;
        cs.draftDataUrl = snap.draftImage;
      }
      cs.imgRev++;
    }
    const elCard = cardEl(cs.id);
    if (elCard) {
      const nameInput = elCard.querySelector('[data-role="name"]');
      if (nameInput) nameInput.value = cs.l.name;
      const noteInput = elCard.querySelector('[data-role="note"]');
      if (noteInput) noteInput.value = cs.l.note;
    }
    updateZhPane(cs);
    updateCardChrome(cs.id);
    updateStats();
    persistPending();
    refreshFilteredForStateChange();
    if (isDirty(cs)) {
      runSave(cs.id);
    } else {
      renderBanners();
    }
  }

  function undo(cs) {
    return stepHistory(cs, false);
  }

  function redo(cs) {
    return stepHistory(cs, true);
  }

  /* ---------------- editing ---------------- */

  function startEditSessionIfNeeded(cs, field) {
    if (cs.editSession && cs.editSession.field === field) return;
    cs.editSession = {
      field,
      active: false,
      snapshot: {
        name: cs.l.name,
        note: cs.l.note,
        confirmed: cs.l.confirmed,
        clueOnly: cs.l.clueOnly,
        draftImage: undefined,
      },
    };
  }

  function handleListInput(e) {
    const target = e.target;
    if (!target || !target.dataset) return;
    const role = target.dataset.role;
    if (role !== 'name' && role !== 'note') return;
    const cardNode = target.closest('.card');
    if (!cardNode) return;
    const cs = runtime.get(cardNode.dataset.id);
    if (!cs) return;
    startEditSessionIfNeeded(cs, role);
    if (!cs.editSession.active) {
      const snap = cs.editSession.snapshot;
      cs.history.push(snap);
      if (cs.history.length > HISTORY_LIMIT) cs.history.shift();
      cs.future = [];
      cs.editSession.active = true;
    }
    const value = target.value;
    if (role === 'name') {
      if (cs.l.name === value) return;
      cs.l.name = value;
      if (cs.l.confirmed) cs.l.confirmed = false;
    } else {
      if (cs.l.note === value) return;
      cs.l.note = value;
    }
    updateCardChrome(cs.id);
    updateStats();
    if (cs.composing) {
      persistPending();
      return;
    }
    scheduleSave(cs.id, role === 'name' ? 650 : 800);
  }

  function handleCompositionStart(e) {
    const target = e.target;
    if (!target || !target.dataset) return;
    const role = target.dataset.role;
    if (role !== 'name' && role !== 'note') return;
    const cardNode = target.closest('.card');
    if (!cardNode) return;
    const cs = runtime.get(cardNode.dataset.id);
    if (cs) cs.composing = true;
  }

  function handleCompositionEnd(e) {
    const target = e.target;
    if (!target || !target.dataset) return;
    const role = target.dataset.role;
    if (role !== 'name' && role !== 'note') return;
    const cardNode = target.closest('.card');
    if (!cardNode) return;
    const cs = runtime.get(cardNode.dataset.id);
    if (!cs) return;
    cs.composing = false;
    if (role === 'name') {
      if (cs.l.name !== target.value) {
        cs.l.name = target.value;
        if (cs.l.confirmed) cs.l.confirmed = false;
      }
    } else if (cs.l.note !== target.value) {
      cs.l.note = target.value;
    }
    updateCardChrome(cs.id);
    updateStats();
    scheduleSave(cs.id, 450);
  }

  function handleListFocusIn(e) {
    const target = e.target;
    const cardNode = target && target.closest ? target.closest('.card') : null;
    if (!cardNode) return;
    const id = cardNode.dataset.id;
    setActive(id);
    const cs = runtime.get(id);
    if (!cs) return;
    const role = target.dataset ? target.dataset.role : '';
    if (role === 'name' || role === 'note') startEditSessionIfNeeded(cs, role);
  }

  function handleListFocusOut(e) {
    const target = e.target;
    const cardNode = target && target.closest ? target.closest('.card') : null;
    if (!cardNode) return;
    const cs = runtime.get(cardNode.dataset.id);
    if (!cs) return;
    const next = e.relatedTarget;
    if (next && cardNode.contains(next) && next.dataset && (next.dataset.role === 'name' || next.dataset.role === 'note')) {
      return;
    }
    cs.editSession = null;
    if (!next || (!el.list.contains(next) && !el.pager.contains(next))) {
      refreshFilteredForStateChange();
    }
  }

  function showConfirmBlocked(cs, assessment) {
    let msg;
    if (assessment.clueBlocks && !effectiveName(cs)) {
      msg = '暂不能确认：还缺中文译名；线索截图仅作线索，不可作为正式卡图';
    } else if (assessment.clueBlocks) {
      msg = '暂不能确认：线索截图仅作线索，不可作为正式卡图。请先点「转为正式卡图」或清除草稿图';
    } else {
      msg = `暂不能确认：还缺${assessment.reasons.join('、')}`;
    }
    showToast(msg, 'warn', 4200);
    const cardNode = cardEl(cs.id);
    const hint = cardNode && cardNode.querySelector('[data-role="confirm-hint"]');
    if (hint) {
      hint.classList.remove('shake');
      void hint.offsetWidth;
      hint.classList.add('shake');
    }
  }

  function toggleConfirm(cs) {
    if (!cs) return;
    if (cs.l.confirmed) {
      pushHistory(cs);
      cs.l.confirmed = false;
      updateCardChrome(cs.id);
      updateStats();
      persistPending();
      refreshFilteredForStateChange();
      runSave(cs.id);
      showToast('已撤销确认', 'info', 1800);
      return;
    }
    const assessment = confirmAssessment(cs);
    if (!assessment.ok) {
      showConfirmBlocked(cs, assessment);
      return;
    }
    pushHistory(cs);
    cs.l.confirmed = true;
    updateCardChrome(cs.id);
    updateStats();
    persistPending();
    refreshFilteredForStateChange();
    runSave(cs.id);
    showToast(`已确认：${assessment.name || cs.id}`, 'success', 1900);
  }

  function manualRetry(cs) {
    if (!cs) return;
    runSave(cs.id);
  }

  /* ---------------- image handling ---------------- */

  function validateImageFile(file) {
    if (!file) return '未读取到图片文件';
    const type = (file.type || '').toLowerCase();
    if (type !== 'image/png' && type !== 'image/jpeg' && type !== 'image/jpg' && type !== 'image/webp') {
      return '仅支持 PNG / JPEG / WEBP 图片';
    }
    if (file.size > MAX_IMAGE_BYTES) return '图片超过 8 MB 上限，请压缩或裁剪后再试';
    return '';
  }

  async function handleImageFile(cs, rawFile, source) {
    if (!cs) return;
    if (cs.imageBusy) {
      showToast('正在处理上一张图片，请稍候', 'info', 1800);
      return;
    }
    const file = normalizeImageFile(rawFile);
    const err = validateImageFile(file);
    if (err) {
      showToast(err, 'error', 4200);
      return;
    }
    cs.imageBusy = true;
    try {
      const dataUrl = await fileToDataUrl(file);
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(dataUrl)) {
        showToast('图片读取失败：格式无效', 'error', 3800);
        return;
      }
      await setDraftImage(cs, dataUrl, source);
    } catch (err2) {
      showToast('图片读取失败，请重试', 'error', 3600);
    } finally {
      cs.imageBusy = false;
    }
  }

  async function setDraftImage(cs, dataUrl, source) {
    const clue = source === 'paste';
    const prevDraft = await ensureDraftData(cs);
    pushHistoryRaw(cs, prevDraft === undefined ? null : prevDraft);
    const hadConfirmed = cs.l.confirmed;
    cs.l.pendingImage = dataUrl;
    cs.draftDataUrl = dataUrl;
    cs.l.clueOnly = clue;
    cs.l.confirmed = false;
    cs.preferCurrent = false;
    cs.restored = false;
    cs.editSession = null;
    cs.imgRev++;
    updateZhPane(cs);
    updateCardChrome(cs.id);
    updateStats();
    persistPending();
    refreshFilteredForStateChange();
    runSave(cs.id);
    if (clue) {
      showToast(hadConfirmed
        ? '已粘贴截图并标为线索，原确认已撤回；仅线索不可确认'
        : '已粘贴截图为线索（仅作线索，不可直接确认）', 'info', 3800);
    } else if (hadConfirmed) {
      showToast('已替换草稿卡图，原确认已撤回，请重新确认', 'info', 3200);
    }
  }

  async function clearDraftImage(cs) {
    if (!visibleDraftExists(cs)) return;
    if (cs.imageBusy) {
      showToast('正在处理图片，请稍候再试', 'info', 1800);
      return;
    }
    cs.imageBusy = true;
    try {
      await clearDraftImageInner(cs);
    } finally {
      cs.imageBusy = false;
    }
  }

  async function clearDraftImageInner(cs) {
    const prevDraft = await ensureDraftData(cs);
    pushHistoryRaw(cs, prevDraft === undefined ? null : prevDraft);
    const hadConfirmed = cs.l.confirmed;
    cs.l.pendingImage = null;
    cs.draftDataUrl = null;
    cs.l.clueOnly = false;
    cs.l.confirmed = false;
    cs.preferCurrent = false;
    cs.restored = false;
    cs.editSession = null;
    cs.imgRev++;
    updateZhPane(cs);
    updateCardChrome(cs.id);
    updateStats();
    persistPending();
    refreshFilteredForStateChange();
    runSave(cs.id);
    showToast(hadConfirmed ? '已清除草稿图，原确认已撤回' : '已清除草稿图', 'info', 2200);
  }

  function promoteClue(cs) {
    if (!visibleDraftExists(cs) || !cs.l.clueOnly) return;
    pushHistory(cs);
    cs.l.clueOnly = false;
    cs.editSession = null;
    updateZhPane(cs);
    updateCardChrome(cs.id);
    updateStats();
    persistPending();
    refreshFilteredForStateChange();
    if (isDirty(cs)) scheduleSave(cs.id, 80);
    showToast('已转为正式卡图，可点击「确认本张」', 'success', 2600);
  }

  async function pasteFromButton(cs) {
    setActive(cs.id);
    const cardNode = cardEl(cs.id);
    if (cardNode) cardNode.focus({ preventScroll: false });
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        throw new Error('unsupported');
      }
      const items = await navigator.clipboard.read();
      let blob = null;
      for (const item of items) {
        const type = item.types.find(t => /^image\/(png|jpeg|webp|jpg)$/i.test(t));
        if (type) {
          blob = await item.getType(type);
          break;
        }
      }
      if (!blob) {
        showToast('剪贴板里没有可用的图片，请先复制截图或按 Ctrl+V', 'warn', 3400);
        return;
      }
      const ext = blob.type === 'image/png' ? 'png' : (blob.type === 'image/webp' ? 'webp' : 'jpg');
      const file = new File([blob], `clipboard.${ext}`, { type: blob.type });
      await handleImageFile(cs, file, 'paste');
    } catch (err) {
      showToast('无法直接读取剪贴板：已选中本卡，请按 Ctrl+V 粘贴截图', 'info', 3800);
      if (cardNode) cardNode.focus({ preventScroll: false });
    }
  }

  function extractClipboardImage(clipboardData) {
    if (!clipboardData) return null;
    const items = clipboardData.items ? Array.from(clipboardData.items) : [];
    for (const item of items) {
      if (item.kind === 'file' && /^image\//i.test(item.type || '')) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
    const files = clipboardData.files ? Array.from(clipboardData.files) : [];
    for (const file of files) {
      if (file && /^image\//i.test(file.type || '')) return file;
    }
    return null;
  }

  function handlePasteEvent(e) {
    if (store.lightbox || store.modal) return;
    const file = extractClipboardImage(e.clipboardData);
    if (!file) return;
    const targetCard = e.target && e.target.closest ? e.target.closest('.card') : null;
    let cardNode = targetCard && el.list.contains(targetCard) ? targetCard : null;
    if (!cardNode && store.activeId) cardNode = cardEl(store.activeId);
    if (!cardNode) {
      e.preventDefault();
      showToast('请先点击要编辑的卡牌，再粘贴截图', 'warn', 3200);
      return;
    }
    e.preventDefault();
    const cs = runtime.get(cardNode.dataset.id);
    if (!cs) return;
    setActive(cs.id);
    handleImageFile(cs, normalizeImageFile(file), 'paste');
  }

  function hasDraggedFiles(e) {
    return !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
  }

  function cardFromEvent(e) {
    let node = e.target;
    if (node && node.nodeType !== 1) node = node.parentElement;
    const cardNode = node && node.closest ? node.closest('.card') : null;
    return cardNode && el.list.contains(cardNode) ? cardNode : null;
  }

  function setDropTarget(id) {
    if (store.dropTargetId && store.dropTargetId !== id) {
      const prev = cardEl(store.dropTargetId);
      if (prev) prev.classList.remove('is-dragover');
    }
    store.dropTargetId = id;
    if (id) {
      const node = cardEl(id);
      if (node) node.classList.add('is-dragover');
    }
  }

  function clearDropTargets() {
    store.dropTargetId = null;
    for (const node of el.list.querySelectorAll('.card.is-dragover')) node.classList.remove('is-dragover');
  }

  function handleListClick(e) {
    const actionEl = e.target.closest('[data-action]');
    const cardNode = e.target.closest('.card');
    if (!cardNode) {
      if (actionEl) {
        const a = actionEl.dataset.action;
        if (a === 'reload') loadCards();
        else if (a === 'reset-filters') resetFilters();
      }
      return;
    }
    const id = cardNode.dataset.id;
    const cs = runtime.get(id);
    if (!cs) return;
    if (!actionEl) {
      if (!e.target.closest('button, input, textarea, select, a, label')) setActive(id);
      return;
    }
    setActive(id);
    const action = actionEl.dataset.action;
    if (action === 'pick-file') {
      const fileInput = cardNode.querySelector('[data-role="file"]');
      if (fileInput) fileInput.click();
    } else if (action === 'paste') {
      pasteFromButton(cs);
    } else if (action === 'clear-image') {
      clearDraftImage(cs);
    } else if (action === 'undo') {
      undo(cs);
    } else if (action === 'redo') {
      redo(cs);
    } else if (action === 'retry') {
      manualRetry(cs);
    } else if (action === 'confirm') {
      toggleConfirm(cs);
    } else if (action === 'zoom') {
      openLightbox(cs, actionEl.dataset.kind === 'en' ? 'en' : 'zh');
    } else if (action === 'toggle-current') {
      cs.preferCurrent = !cs.preferCurrent;
      updateZhPane(cs);
      updateCardChrome(cs.id);
    } else if (action === 'promote') {
      promoteClue(cs);
    }
  }

  function handleListChange(e) {
    const target = e.target;
    if (!target || !target.dataset) return;
    if (target.dataset.role === 'file') {
      const cardNode = target.closest('.card');
      if (!cardNode) return;
      const cs = runtime.get(cardNode.dataset.id);
      const files = target.files ? Array.from(target.files) : [];
      target.value = '';
      if (cs && files.length) handleImageFile(cs, files[0], 'file');
    }
  }

  function handleImageLoadError(e) {
    const target = e.target;
    if (!(target instanceof HTMLImageElement)) return;
    const paneBody = target.closest('.pane-body');
    if (!paneBody) return;
    const isEn = !!target.closest('.pane-en');
    const isDraft = target.dataset.role === 'zh-img' && target.src.startsWith('data:');
    let label = isEn ? '英文卡面加载失败' : (isDraft ? '草稿卡面加载失败' : '中文卡面加载失败');
    if (!isEn && !isDraft) {
      const cardNode = target.closest('.card');
      const cs = cardNode ? runtime.get(cardNode.dataset.id) : null;
      if (cs && !cs.card.hasZhImage) label = '中文卡面加载失败';
    }
    paneBody.innerHTML = `<div class="img-empty is-error"><span class="empty-mark" aria-hidden="true">!</span><strong>${label}</strong><small>请检查本地服务或稍后刷新重试；不会以英文图代替中文卡面。</small></div>`;
  }

  /* ---------------- lightbox ---------------- */

  function lightboxTabs(cs) {
    const tabs = [];
    if (visibleDraftExists(cs)) {
      let src;
      if (typeof cs.l.pendingImage === 'string') src = cs.l.pendingImage;
      else if (typeof cs.draftDataUrl === 'string') src = cs.draftDataUrl;
      else src = imageUrl(cs, 'draft');
      tabs.push({
        key: 'draft',
        label: cs.l.clueOnly ? '线索截图' : '草稿图',
        hint: cs.l.clueOnly ? '仅线索' : '',
        src,
      });
    }
    if (cs.card.hasZhImage) tabs.push({ key: 'current', label: '当前中文图', src: imageUrl(cs, 'current') });
    if (cs.card.hasEnglish) tabs.push({ key: 'english', label: '英文原图', src: imageUrl(cs, 'english') });
    return tabs;
  }

  function openLightbox(cs, prefer) {
    const tabs = lightboxTabs(cs);
    if (!tabs.length) return;
    let key = null;
    if (prefer === 'en' || prefer === 'english') key = 'english';
    else if (prefer === 'zh') {
      const disp = zhDisplay(cs);
      key = disp.kind === 'draft' ? 'draft' : 'current';
    } else {
      key = prefer;
    }
    if (!tabs.some(t => t.key === key)) key = tabs[0].key;
    store.lightbox = {
      cs,
      tabs,
      activeKey: key,
      zoom: 1,
      tx: 0,
      ty: 0,
      dragging: false,
      dragStart: null,
      openedFrom: document.activeElement,
    };
    renderLightbox();
    el.lightbox.hidden = false;
    document.body.classList.add('no-scroll');
    const closeBtn = el.lightbox.querySelector('.lb-close');
    if (closeBtn) closeBtn.focus();
  }

  function renderLightbox() {
    const lb = store.lightbox;
    if (!lb) return;
    const cs = lb.cs;
    const c = cs.card;
    const tab = lb.tabs.find(t => t.key === lb.activeKey) || lb.tabs[0];
    const titleName = cs.l.name.trim() || c.zh || '（未填译名）';
    const tabsHtml = lb.tabs.map(t => {
      const active = t.key === tab.key;
      return `<button type="button" class="lb-tab${active ? ' is-active' : ''}" data-lb-tab="${esc(t.key)}" role="tab" aria-selected="${active}">${esc(t.label)}${t.hint ? `<span class="tab-clue">${esc(t.hint)}</span>` : ''}</button>`;
    }).join('');
    const tabLabel = tab.key === 'english' ? '英文原图' : (tab.key === 'current' ? '当前中文图' : (cs.l.clueOnly ? '线索截图' : '草稿图'));
    el.lightbox.innerHTML = `
      <div class="lb-panel" role="dialog" aria-modal="true" aria-label="卡面放大查看">
        <header class="lb-head">
          <div class="lb-title">
            <code class="id-chip">${esc(c.id)}</code>
            <strong>${esc(titleName)}</strong>
            ${c.en ? `<span class="lb-en">${esc(c.en)}</span>` : ''}
          </div>
          <div class="lb-tabs" role="tablist" aria-label="切换卡图">${tabsHtml}</div>
          <div class="lb-tools">
            <button type="button" data-lb-action="zoom-out" title="缩小 (-)" aria-label="缩小">−</button>
            <span class="lb-zoom" data-role="lb-zoom">100%</span>
            <button type="button" data-lb-action="zoom-in" title="放大 (+)" aria-label="放大">＋</button>
            <button type="button" data-lb-action="fit" title="适应窗口 (0)">适应</button>
            <button type="button" data-lb-action="actual" title="原始尺寸 (1)">1:1</button>
            <button type="button" class="lb-close" data-lb-action="close" title="关闭 (Esc)" aria-label="关闭放大查看">✕</button>
          </div>
        </header>
        <div class="lb-stage" data-role="lb-stage">
          <img class="lb-img" data-role="lb-img" src="${esc(tab.src)}" alt="${esc(tabLabel)} · ${esc(c.id)}" draggable="false">
          <div class="lb-error" data-role="lb-error" hidden>图片加载失败</div>
        </div>
        <footer class="lb-foot">
          <span>滚轮缩放 · 拖动平移 · 双击切换 1:1 / 适应</span>
          <span>${lb.tabs.length > 1 ? '点击上方标签或按 ← / → 切换卡图 · ' : ''}Esc 关闭</span>
        </footer>
      </div>`;
    const img = el.lightbox.querySelector('[data-role="lb-img"]');
    if (img) {
      img.addEventListener('load', () => {
        if (store.lightbox) lbApplyTransform();
      }, { once: true });
      img.addEventListener('error', () => {
        img.hidden = true;
        const errEl = el.lightbox.querySelector('[data-role="lb-error"]');
        if (errEl) errEl.hidden = false;
      }, { once: true });
    }
    lbApplyTransform();
  }

  function lbApplyTransform() {
    const lb = store.lightbox;
    if (!lb) return;
    const img = el.lightbox.querySelector('[data-role="lb-img"]');
    if (img) img.style.transform = `translate(${lb.tx}px, ${lb.ty}px) scale(${lb.zoom})`;
    const zoomEl = el.lightbox.querySelector('[data-role="lb-zoom"]');
    if (zoomEl) zoomEl.textContent = Math.round(lb.zoom * 100) + '%';
  }

  function lbResetView() {
    const lb = store.lightbox;
    if (!lb) return;
    lb.zoom = 1;
    lb.tx = 0;
    lb.ty = 0;
    lbApplyTransform();
  }

  function lbZoomBy(factor) {
    const lb = store.lightbox;
    if (!lb) return;
    lb.zoom = clamp(lb.zoom * factor, 0.4, 8);
    if (Math.abs(lb.zoom - 1) < 0.002) {
      lb.tx = 0;
      lb.ty = 0;
    }
    lbApplyTransform();
  }

  function lbActual() {
    const lb = store.lightbox;
    if (!lb) return;
    const img = el.lightbox.querySelector('[data-role="lb-img"]');
    if (!img || !img.naturalWidth || !img.clientWidth) return;
    lb.zoom = clamp(img.naturalWidth / img.clientWidth, 0.4, 8);
    lb.tx = 0;
    lb.ty = 0;
    lbApplyTransform();
  }

  function lbSetTab(key) {
    const lb = store.lightbox;
    if (!lb || !lb.tabs.some(t => t.key === key)) return;
    lb.activeKey = key;
    lb.zoom = 1;
    lb.tx = 0;
    lb.ty = 0;
    lb.dragging = false;
    lb.dragStart = null;
    renderLightbox();
    const btn = el.lightbox.querySelector(`[data-lb-tab="${key}"]`);
    if (btn) btn.focus();
  }

  function lbCycleTab(dir) {
    const lb = store.lightbox;
    if (!lb || lb.tabs.length < 2) return;
    const idx = lb.tabs.findIndex(t => t.key === lb.activeKey);
    const next = lb.tabs[(idx + dir + lb.tabs.length) % lb.tabs.length];
    lbSetTab(next.key);
  }

  function closeLightbox() {
    const lb = store.lightbox;
    if (!lb) return;
    const prevFocus = lb.openedFrom;
    store.lightbox = null;
    el.lightbox.hidden = true;
    el.lightbox.innerHTML = '';
    if (!store.modal) document.body.classList.remove('no-scroll');
    if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
      try { prevFocus.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
  }

  function handleLightboxClick(e) {
    const lb = store.lightbox;
    if (!lb) return;
    const tabBtn = e.target.closest('[data-lb-tab]');
    if (tabBtn) {
      lbSetTab(tabBtn.dataset.lbTab);
      return;
    }
    const act = e.target.closest('[data-lb-action]');
    if (!act) return;
    const action = act.dataset.lbAction;
    if (action === 'close') closeLightbox();
    else if (action === 'zoom-in') lbZoomBy(1.25);
    else if (action === 'zoom-out') lbZoomBy(0.8);
    else if (action === 'fit') lbResetView();
    else if (action === 'actual') lbActual();
  }

  function handleLightboxWheel(e) {
    if (!store.lightbox) return;
    const stage = e.target.closest ? e.target.closest('.lb-stage') : null;
    if (!stage) return;
    e.preventDefault();
    lbZoomBy(Math.exp(-e.deltaY * 0.0014));
  }

  function handleLightboxPointerDown(e) {
    const lb = store.lightbox;
    if (!lb) return;
    if (e.button !== undefined && e.button !== 0) return;
    const stage = e.target.closest ? e.target.closest('.lb-stage') : null;
    if (!stage) return;
    lb.dragging = true;
    lb.dragStart = { x: e.clientX, y: e.clientY, tx: lb.tx, ty: lb.ty };
    stage.classList.add('is-dragging');
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }

  function handleLightboxPointerMove(e) {
    const lb = store.lightbox;
    if (!lb || !lb.dragging || !lb.dragStart) return;
    lb.tx = lb.dragStart.tx + (e.clientX - lb.dragStart.x);
    lb.ty = lb.dragStart.ty + (e.clientY - lb.dragStart.y);
    lbApplyTransform();
  }

  function handleLightboxPointerUp() {
    const lb = store.lightbox;
    if (!lb || !lb.dragging) return;
    lb.dragging = false;
    lb.dragStart = null;
    const stage = el.lightbox.querySelector('.lb-stage');
    if (stage) stage.classList.remove('is-dragging');
  }

  function handleLightboxDblClick(e) {
    const lb = store.lightbox;
    if (!lb) return;
    const stage = e.target.closest ? e.target.closest('.lb-stage') : null;
    if (!stage) return;
    if (lb.zoom > 1.02) lbResetView();
    else lbActual();
  }

  /* ---------------- toast / modal / help ---------------- */

  function showToast(message, type, duration) {
    const kind = type || 'info';
    const ms = typeof duration === 'number' ? duration : 3000;
    const node = document.createElement('div');
    node.className = `toast toast-${kind}`;
    node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    node.textContent = message;
    el.toastRoot.appendChild(node);
    while (el.toastRoot.children.length > 4) el.toastRoot.firstElementChild.remove();
    requestAnimationFrame(() => node.classList.add('is-show'));
    setTimeout(() => {
      node.classList.remove('is-show');
      setTimeout(() => node.remove(), 260);
    }, ms);
  }

  function openModal(html, options) {
    const opts = options || {};
    store.modal = { onClose: opts.onClose || null, prevFocus: document.activeElement };
    el.modalRoot.innerHTML = `<div class="modal-backdrop" data-modal-action="backdrop"></div><div class="modal-panel${opts.className ? ' ' + opts.className : ''}" role="dialog" aria-modal="true">${html}</div>`;
    el.modalRoot.hidden = false;
    document.body.classList.add('no-scroll');
    const focusTarget = el.modalRoot.querySelector('[data-modal-autofocus]') || el.modalRoot.querySelector('.modal-close') || el.modalRoot.querySelector('button');
    if (focusTarget) focusTarget.focus();
  }

  function closeModal(result) {
    const st = store.modal;
    if (!st) return;
    store.modal = null;
    el.modalRoot.hidden = true;
    el.modalRoot.innerHTML = '';
    if (!store.lightbox) document.body.classList.remove('no-scroll');
    const prev = st.prevFocus;
    if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
      try { prev.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
    if (typeof st.onClose === 'function') st.onClose(result);
  }

  function confirmDialog(options) {
    const opts = options || {};
    return new Promise(resolve => {
      openModal(`
        <div class="modal-head">
          <h2>${esc(opts.title || '请确认')}</h2>
          <button type="button" class="modal-close" data-modal-action="close" aria-label="关闭">✕</button>
        </div>
        <div class="modal-body"><p class="modal-message">${esc(opts.message || '')}</p></div>
        <div class="modal-actions">
          <button type="button" class="btn" data-modal-action="cancel">${esc(opts.cancelText || '取消')}</button>
          <button type="button" class="btn ${opts.danger ? 'btn-danger' : 'btn-gold'}" data-modal-action="confirm" data-modal-autofocus>${esc(opts.confirmText || '确定')}</button>
        </div>`, {
        className: 'modal-sm',
        onClose: result => resolve(result === true),
      });
    });
  }

  function showHelp() {
    openModal(`
      <div class="modal-head">
        <h2>操作说明</h2>
        <button type="button" class="modal-close" data-modal-action="close" aria-label="关闭">✕</button>
      </div>
      <div class="modal-body help-body">
        <p class="help-lead">本页用于逐张校对缺少中文卡图或中文译名的卡牌，并保存本机校对草稿。真实回填由独立命令执行，本页不会直接改写游戏数据。</p>
        <section>
          <h3>默认列表与筛选</h3>
          <p>默认只显示「缺中文卡图或中文译名」的卡牌；缺失的译名保持空白，不会把英文名当作中文名展示。顶部可按缺项、状态、类型、扩展筛选，或按 ID、英文名、中文名、归属、备注搜索。</p>
        </section>
        <section>
          <h3>中英对照与放大</h3>
          <p>每张卡左侧为中文卡面（新上传草稿优先显示），右侧为英文原卡面；缺失的一侧会显示占位提示。点击任一卡面可放大：滚轮缩放、拖动平移、双击切换 1:1 / 适应；放大视图中可切换草稿图、当前中文图和英文原图。</p>
        </section>
        <section>
          <h3>填写译名与备注</h3>
          <p>译名框已带出现有中文译名，缺失时留空。请只填写核实过的中文译名。「文件夹线索 / 截图备注」仅记录素材路径、截图来源或待核对事项，不参与回填。</p>
        </section>
        <section>
          <h3>补图与线索截图</h3>
          <ul>
            <li>点击「选择图片」，或把 PNG / JPEG / WEBP 图片拖入卡片，作为正式草稿图。</li>
            <li>点击卡片后按 <kbd>Ctrl</kbd>+<kbd>V</kbd>（或点「粘贴截图」）粘贴剪贴板截图。</li>
            <li>粘贴的截图默认标为「线索截图」：仅作线索保存，不计为正式卡图，也不能确认。确需作为正式卡图时，先点击中文卡面上的「转为正式卡图」。</li>
            <li>单张图片不超过 8 MB；尺寸与比例需适合替换原卡图。</li>
          </ul>
        </section>
        <section>
          <h3>自动保存、撤销与确认</h3>
          <ul>
            <li>修改自动保存（防抖提交，逐卡串行）；切页或筛选前会立即提交，响应按卡牌匹配，不会乱序覆盖。</li>
            <li>保存失败时修改仍保留在本地并显示重试；刷新页面也会尝试恢复未保存的修改。</li>
            <li>「确认本张」需逐张点击；确认后再修改译名、卡图或线索标记会自动撤回确认。支持撤销 / 重做。</li>
            <li>只有「已确认」的草稿会被真实回填命令采用；未确认草稿仅作保存。</li>
          </ul>
        </section>
        <section>
          <h3>快捷键</h3>
          <div class="kbd-grid">
            <div class="kbd-row"><span>撤销 / 重做</span><span><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd></span></div>
            <div class="kbd-row"><span>立即保存当前卡</span><span><kbd>Ctrl</kbd>+<kbd>S</kbd></span></div>
            <div class="kbd-row"><span>上一页 / 下一页</span><span><kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>Alt</kbd>+<kbd>→</kbd></span></div>
            <div class="kbd-row"><span>粘贴截图为线索</span><span><kbd>Ctrl</kbd>+<kbd>V</kbd></span></div>
            <div class="kbd-row"><span>放大视图缩放</span><span><kbd>+</kbd> / <kbd>-</kbd> / 滚轮</span></div>
            <div class="kbd-row"><span>适应 / 1:1 / 关闭</span><span><kbd>0</kbd> / <kbd>1</kbd> / <kbd>Esc</kbd></span></div>
          </div>
        </section>
        <section>
          <h3>导出与回填</h3>
          <p>顶部「导出 ZIP」打包全部草稿 JSON 与草稿图片；若仍有保存失败的修改会先提示。真实回填由独立命令处理（仅采用已确认草稿）。</p>
        </section>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-gold" data-modal-action="close" data-modal-autofocus>开始校对</button>
      </div>`);
  }

  /* ---------------- export ---------------- */

  function filenameFromDisposition(header) {
    if (!header) return '';
    const star = /filename\*\s*=\s*[^']*''([^;]+)/i.exec(header);
    if (star) {
      try { return decodeURIComponent(star[1].trim().replace(/^"|"$/g, '')); } catch (err) { /* ignore */ }
    }
    const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
    return plain ? plain[1].trim() : '';
  }

  async function handleExport() {
    if (store.exportBusy || store.loading || store.loadError) return;
    store.exportBusy = true;
    el.exportBtn.disabled = true;
    el.exportLabel.textContent = '正在打包…';
    try {
      await flushAll();
      const failed = [...runtime.values()].filter(cs => cs.error || isDirty(cs));
      if (failed.length) {
        const proceed = await confirmDialog({
          title: '仍有未保存的修改',
          message: `有 ${failed.length} 张卡牌的修改尚未保存成功，导出的 ZIP 可能不包含这些修改。可以返回处理，或仍然导出当前已保存的草稿。`,
          confirmText: '仍然导出',
          cancelText: '返回处理',
        });
        if (!proceed) return;
      }
      const res = await fetch('/api/export', { cache: 'no-store' });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const data = await res.json();
          if (data && data.error) msg = data.error;
        } catch (err) { /* ignore */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const filename = filenameFromDisposition(res.headers.get('Content-Disposition')) || 'card-review-export.zip';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      const draftCount = [...runtime.values()].filter(cs => hasAnyDraft(cs)).length;
      const confirmedCount = [...runtime.values()].filter(cs => cs.l.confirmed).length;
      showToast(`已导出 ${filename}（${draftCount} 张有草稿，其中 ${confirmedCount} 张已确认）`, 'success', 4400);
    } catch (err) {
      showToast(`导出失败：${friendlyError(err)}`, 'error', 5200);
    } finally {
      store.exportBusy = false;
      el.exportBtn.disabled = false;
      el.exportLabel.textContent = '导出 ZIP';
    }
  }

  /* ---------------- navigation / filters ---------------- */

  function applyFilterChange(key, value) {
    store.filters[key] = value;
    store.page = 1;
    saveUiState();
    flushAll();
    renderFilteredList({ scroll: true });
    updateStats();
  }

  function resetFilters() {
    store.filters = DEFAULT_FILTERS();
    store.page = 1;
    syncFilterInputs();
    saveUiState();
    flushAll();
    renderFilteredList({ scroll: true });
    updateStats();
  }

  function goPage(page) {
    const pages = Math.max(1, Math.ceil(store.filteredIds.length / store.pageSize));
    const next = clamp(page, 1, pages);
    if (next === store.page) return;
    store.page = next;
    saveUiState();
    flushAll();
    renderFilteredList({ scroll: true });
  }

  /* ---------------- global keyboard ---------------- */

  function handleKeydown(e) {
    if (e.isComposing) return;
    if (store.lightbox) {
      if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); return; }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); lbZoomBy(1.25); return; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); lbZoomBy(0.8); return; }
      if (e.key === '0') { e.preventDefault(); lbResetView(); return; }
      if (e.key === '1') { e.preventDefault(); lbActual(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); lbCycleTab(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); lbCycleTab(1); return; }
      return;
    }
    if (store.modal) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal(false);
      }
      return;
    }
    const target = e.target;
    const inCard = target && target.closest ? target.closest('.card') : null;
    const inToolbar = target && target.closest ? target.closest('.toolbar') : null;
    const cardId = inCard ? inCard.dataset.id : store.activeId;
    const cs = cardId ? runtime.get(cardId) : null;
    const ctrl = e.ctrlKey || e.metaKey;

    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      if (inToolbar) return;
      e.preventDefault();
      goPage(store.page + (e.key === 'ArrowRight' ? 1 : -1));
      return;
    }
    if (ctrl && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      if (inToolbar && !inCard) return;
      if (!cs) return;
      e.preventDefault();
      if (e.shiftKey) redo(cs);
      else undo(cs);
      return;
    }
    if (ctrl && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
      if (inToolbar && !inCard) return;
      if (!cs) return;
      e.preventDefault();
      redo(cs);
      return;
    }
    if (ctrl && !e.altKey && (e.key === 's' || e.key === 'S')) {
      if (!cs) return;
      e.preventDefault();
      clearTimeout(cs.timer);
      cs.timer = null;
      runSave(cs.id);
      showToast('已提交保存', 'info', 1400);
    }
  }

  /* ---------------- bindings ---------------- */

  function bindEvents() {
    el.helpBtn.addEventListener('click', showHelp);
    el.exportBtn.addEventListener('click', handleExport);

    el.fMissing.addEventListener('change', () => applyFilterChange('missing', el.fMissing.value));
    el.fStatus.addEventListener('change', () => applyFilterChange('status', el.fStatus.value));
    el.fType.addEventListener('change', () => applyFilterChange('type', el.fType.value));
    el.fSet.addEventListener('change', () => applyFilterChange('set', el.fSet.value));
    el.fReset.addEventListener('click', resetFilters);

    el.fSearch.addEventListener('input', () => {
      store.filters.q = el.fSearch.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        store.page = 1;
        renderFilteredList({ scroll: false });
        saveUiState();
      }, 160);
    });
    el.fSearch.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        clearTimeout(searchTimer);
        store.filters.q = el.fSearch.value;
        store.page = 1;
        renderFilteredList({ scroll: false });
        saveUiState();
      }
    });

    el.pager.addEventListener('click', e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'prev-page') goPage(store.page - 1);
      else if (action === 'next-page') goPage(store.page + 1);
      else if (action === 'goto-page') goPage(Number(btn.dataset.page));
    });
    el.pager.addEventListener('change', e => {
      const target = e.target;
      if (!target || target.id !== 'page-size') return;
      const n = Number(target.value);
      if (!PAGE_SIZES.includes(n)) return;
      const firstIndex = (store.page - 1) * store.pageSize;
      store.pageSize = n;
      store.page = Math.floor(firstIndex / n) + 1;
      saveUiState();
      flushAll();
      renderFilteredList({ scroll: true });
    });

    el.bannerRoot.addEventListener('click', e => {
      const btn = e.target.closest('[data-banner-action]');
      if (!btn) return;
      const action = btn.dataset.bannerAction;
      if (action === 'retry-all') {
        for (const cs of runtime.values()) {
          if (cs.error || isDirty(cs)) runSave(cs.id);
        }
      } else if (action === 'dismiss-restored') {
        for (const cs of runtime.values()) cs.restored = false;
        updateVisibleChrome();
        renderBanners();
      }
    });

    el.list.addEventListener('click', handleListClick);
    el.list.addEventListener('input', handleListInput);
    el.list.addEventListener('change', handleListChange);
    el.list.addEventListener('focusin', handleListFocusIn);
    el.list.addEventListener('focusout', handleListFocusOut);
    el.list.addEventListener('compositionstart', handleCompositionStart);
    el.list.addEventListener('compositionend', handleCompositionEnd);
    el.list.addEventListener('error', handleImageLoadError, true);

    el.list.addEventListener('dragenter', e => {
      if (!hasDraggedFiles(e)) return;
      const cardNode = cardFromEvent(e);
      if (!cardNode) return;
      e.preventDefault();
      setDropTarget(cardNode.dataset.id);
    });
    el.list.addEventListener('dragover', e => {
      if (!hasDraggedFiles(e)) return;
      const cardNode = cardFromEvent(e);
      if (!cardNode) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setDropTarget(cardNode.dataset.id);
    });
    el.list.addEventListener('dragleave', e => {
      if (!hasDraggedFiles(e)) return;
      const cardNode = cardFromEvent(e);
      if (!cardNode) return;
      if (e.relatedTarget && cardNode.contains(e.relatedTarget)) return;
      cardNode.classList.remove('is-dragover');
      if (store.dropTargetId === cardNode.dataset.id) store.dropTargetId = null;
    });
    el.list.addEventListener('drop', e => {
      if (!hasDraggedFiles(e)) return;
      const cardNode = cardFromEvent(e);
      if (!cardNode) return;
      e.preventDefault();
      clearDropTargets();
      const cs = runtime.get(cardNode.dataset.id);
      if (!cs) return;
      setActive(cs.id);
      const files = e.dataTransfer ? Array.from(e.dataTransfer.files || []) : [];
      const file = files.find(f => /^image\//i.test(f.type || '') || /\.(png|jpe?g|webp)$/i.test(f.name || ''));
      if (!file) {
        showToast('拖入的文件里没有可用的图片（仅支持 PNG / JPEG / WEBP）', 'warn', 3600);
        return;
      }
      handleImageFile(cs, normalizeImageFile(file), 'drop');
    });
    document.addEventListener('dragend', clearDropTargets);
    window.addEventListener('dragover', e => {
      if (hasDraggedFiles(e)) e.preventDefault();
    });
    window.addEventListener('drop', e => {
      if (hasDraggedFiles(e)) e.preventDefault();
      clearDropTargets();
    });

    document.addEventListener('paste', handlePasteEvent);

    el.lightbox.addEventListener('click', handleLightboxClick);
    el.lightbox.addEventListener('wheel', handleLightboxWheel, { passive: false });
    el.lightbox.addEventListener('pointerdown', handleLightboxPointerDown);
    el.lightbox.addEventListener('pointermove', handleLightboxPointerMove);
    el.lightbox.addEventListener('pointerup', handleLightboxPointerUp);
    el.lightbox.addEventListener('pointercancel', handleLightboxPointerUp);
    el.lightbox.addEventListener('dblclick', handleLightboxDblClick);

    el.modalRoot.addEventListener('click', e => {
      const act = e.target.closest('[data-modal-action]');
      if (!act) return;
      const action = act.dataset.modalAction;
      if (action === 'close' || action === 'cancel' || action === 'backdrop') closeModal(false);
      else if (action === 'confirm') closeModal(true);
    });

    document.addEventListener('keydown', handleKeydown);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAll();
    });
    window.addEventListener('pagehide', () => {
      flushAll();
    });
    window.addEventListener('beforeunload', e => {
      let pending = false;
      for (const cs of runtime.values()) {
        if (cs.saving || cs.error || isDirty(cs)) { pending = true; break; }
      }
      if (pending) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  function init() {
    bindEvents();
    loadUiState();
    el.fSearch.value = '';
    loadCards();
  }

  init();
})();
