(() => {
  'use strict';

  const APP_VERSION = '1.0.0';
  const STORAGE_KEY = 'kaimonohyo_data_v1';
  const PREF_KEY = 'kaimonohyo_pref_v1';
  const OTHER_CAT_ID = 'cat_other';

  // -----------------------------
  // 初期データ構造
  // -----------------------------
  function createDefaultData() {
    return {
      version: 1,
      categories: [
        { id: 'cat_food', name: '食品', order: 1, system: false },
        { id: 'cat_daily', name: '日用品', order: 2, system: false },
        { id: OTHER_CAT_ID, name: 'その他', order: 999, system: true }
      ],
      stores: [],
      items: [],
      prices: {}
    };
  }

  function createDefaultPrefs() {
    return {
      sortBy: 'kana',
      gpsRadius: 300
    };
  }

  let data = loadData();
  let prefs = loadPrefs();
  let activeCategory = 'all';
  let activeTab = 'list';

  // モーダル編集中の一時状態
  let priceModalState = {
    itemId: null,
    selectedStoreId: null,
    taxBasePrice: null,
    taxRate: null // 8 or 10 or null
  };
  let itemModalState = {
    itemId: null,
    selectedCategoryId: 'cat_food',
    yomiManual: false,
    composingBuffer: '',
    autoYomi: ''
  };
  let storeModalState = {
    storeId: null,
    lat: null,
    lng: null
  };
  let categoryModalState = {
    categoryId: null
  };
  let waitingSW = null;

  // -----------------------------
  // 保存・読み込み
  // -----------------------------
  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultData();
      const parsed = JSON.parse(raw);
      return normalizeData(parsed);
    } catch (e) {
      console.error('データ読み込み失敗:', e);
      return createDefaultData();
    }
  }

  function normalizeData(obj) {
    if (!obj || typeof obj !== 'object') return createDefaultData();
    const categories = Array.isArray(obj.categories) ? obj.categories.filter(c => c && c.id && c.name) : [];
    if (!categories.some(c => c.id === OTHER_CAT_ID)) {
      categories.push({ id: OTHER_CAT_ID, name: 'その他', order: 999, system: true });
    }
    const stores = Array.isArray(obj.stores) ? obj.stores.filter(s => s && s.id && s.name).map((s, idx) => ({
      id: String(s.id),
      name: String(s.name),
      lat: (typeof s.lat === 'number' && Number.isFinite(s.lat)) ? s.lat : null,
      lng: (typeof s.lng === 'number' && Number.isFinite(s.lng)) ? s.lng : null,
      order: typeof s.order === 'number' ? s.order : idx + 1
    })) : [];

    const validCatIds = new Set(categories.map(c => c.id));
    const items = Array.isArray(obj.items) ? obj.items.filter(it => it && it.id && it.name).map(it => ({
      id: String(it.id),
      name: String(it.name),
      yomi: typeof it.yomi === 'string' ? it.yomi : '',
      categoryId: validCatIds.has(it.categoryId) ? it.categoryId : OTHER_CAT_ID,
      memo: typeof it.memo === 'string' ? it.memo : '',
      createdAt: it.createdAt || new Date().toISOString()
    })) : [];

    const validItemIds = new Set(items.map(it => it.id));
    const validStoreIds = new Set(stores.map(s => s.id));
    const prices = {};
    if (obj.prices && typeof obj.prices === 'object') {
      for (const [itemId, storeMap] of Object.entries(obj.prices)) {
        if (!validItemIds.has(itemId) || !storeMap || typeof storeMap !== 'object') continue;
        prices[itemId] = {};
        for (const [storeId, rec] of Object.entries(storeMap)) {
          if (!validStoreIds.has(storeId) || !rec) continue;
          const p = Number(rec.price);
          if (Number.isFinite(p) && p > 0) {
            prices[itemId][storeId] = {
              price: Math.floor(p),
              updatedAt: rec.updatedAt || new Date().toISOString()
            };
          }
        }
      }
    }

    return { version: 1, categories, stores, items, prices };
  }

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      alert('データの保存に失敗しました。iPhoneの空き容量を確認してください。');
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREF_KEY);
      if (!raw) return createDefaultPrefs();
      const parsed = JSON.parse(raw);
      return {
        sortBy: ['kana', 'updated', 'created'].includes(parsed.sortBy) ? parsed.sortBy : 'kana',
        gpsRadius: [200, 300, 500].includes(Number(parsed.gpsRadius)) ? Number(parsed.gpsRadius) : 300
      };
    } catch {
      return createDefaultPrefs();
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch { /* ignore */ }
  }

  function genId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  // -----------------------------
  // ユーティリティ
  // -----------------------------
  function katakanaToHiragana(str) {
    return str.replace(/[\u30a1-\u30f6]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60)
    );
  }

  function normalizeNumberInput(str) {
    return str
      .replace(/[０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
      .replace(/[^0-9]/g, '');
  }

  function formatDateShort(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const m = d.getMonth() + 1;
    const day = d.getDate();
    if (d.getFullYear() !== now.getFullYear()) {
      return `${d.getFullYear()}/${m}/${day}`;
    }
    return `${m}/${day}`;
  }

  function calcDistanceMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 2400);
  }

  function getCategoryName(catId) {
    const c = data.categories.find(x => x.id === catId);
    return c ? c.name : 'その他';
  }

  function getItemLatestUpdated(itemId) {
    const map = data.prices[itemId];
    if (!map) return 0;
    let latest = 0;
    for (const rec of Object.values(map)) {
      const t = new Date(rec.updatedAt).getTime();
      if (t > latest) latest = t;
    }
    return latest;
  }

  // -----------------------------
  // 描画：メイン一覧
  // -----------------------------
  function renderCategoryTabs() {
    const container = document.getElementById('category-tabs');
    const sortedCats = [...data.categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (activeCategory !== 'all' && !sortedCats.some(c => c.id === activeCategory)) {
      activeCategory = 'all';
    }

    const tabs = [{ id: 'all', name: 'すべて' }, ...sortedCats];
    container.innerHTML = tabs.map(cat => `
      <button type="button"
        class="cat-tab ${activeCategory === cat.id ? 'active' : ''}"
        data-cat-id="${escapeHtml(cat.id)}"
        role="tab"
        aria-selected="${activeCategory === cat.id ? 'true' : 'false'}">
        ${escapeHtml(cat.name)}
      </button>
    `).join('');

    container.querySelectorAll('.cat-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.catId;
        renderCategoryTabs();
        renderItemList();
      });
    });
  }

  function renderItemList() {
    const listEl = document.getElementById('item-list');
    const emptyEl = document.getElementById('empty-state');
    const countEl = document.getElementById('item-count');
    const sortSelect = document.getElementById('sort-select');
    sortSelect.value = prefs.sortBy;

    let filtered = data.items.filter(it => activeCategory === 'all' || it.categoryId === activeCategory);

    // 並び替え
    filtered.sort((a, b) => {
      if (prefs.sortBy === 'updated') {
        const diff = getItemLatestUpdated(b.id) - getItemLatestUpdated(a.id);
        if (diff !== 0) return diff;
      } else if (prefs.sortBy === 'created') {
        const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        if (diff !== 0) return diff;
      }
      const keyA = katakanaToHiragana((a.yomi || a.name).trim());
      const keyB = katakanaToHiragana((b.yomi || b.name).trim());
      return keyA.localeCompare(keyB, 'ja');
    });

    countEl.textContent = `${filtered.length}件`;

    if (filtered.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      const titleEl = document.getElementById('empty-title');
      const descEl = document.getElementById('empty-desc');
      if (data.items.length === 0) {
        titleEl.textContent = 'まだ商品が登録されていません';
        descEl.textContent = '下の「商品を追加」ボタンから登録するか、「設定」から初期データを読み込んでください。';
      } else {
        titleEl.textContent = 'このカテゴリには商品がありません';
        descEl.textContent = '別のカテゴリを選ぶか、新しく商品を追加してください。';
      }
      return;
    }

    emptyEl.classList.add('hidden');
    const storeMapById = new Map(data.stores.map(s => [s.id, s]));

    listEl.innerHTML = filtered.map(item => {
      const priceMap = data.prices[item.id] || {};
      const entries = Object.entries(priceMap)
        .filter(([storeId]) => storeMapById.has(storeId))
        .map(([storeId, rec]) => ({
          storeId,
          storeName: storeMapById.get(storeId).name,
          price: rec.price,
          updatedAt: rec.updatedAt
        }))
        .sort((a, b) => {
          if (a.price !== b.price) return a.price - b.price;
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        });

      const minPrice = entries.length > 0 ? entries[0].price : null;

      const pricesHtml = entries.length > 0
        ? `<div class="price-rows">
            ${entries.map(en => {
              const isCheapest = en.price === minPrice;
              return `
                <button type="button"
                  class="price-row ${isCheapest ? 'cheapest' : ''}"
                  data-action="edit-price"
                  data-item-id="${escapeHtml(item.id)}"
                  data-store-id="${escapeHtml(en.storeId)}">
                  <div class="price-row-left">
                    ${isCheapest ? '<span class="badge-cheapest">最安</span>' : ''}
                    <span class="price-store-name">${escapeHtml(en.storeName)}</span>
                  </div>
                  <div class="price-row-right">
                    <span class="price-value">${en.price.toLocaleString('ja-JP')}円</span>
                    <span class="price-date">${escapeHtml(formatDateShort(en.updatedAt))}</span>
                  </div>
                </button>
              `;
            }).join('')}
          </div>`
        : `<div class="no-price-msg">まだ価格が登録されていません</div>`;

      return `
        <article class="item-card">
          <div class="card-top">
            <div class="card-title-wrap">
              <h3 class="card-name">${escapeHtml(item.name)}</h3>
              <div class="card-meta">
                <span class="cat-badge">${escapeHtml(getCategoryName(item.categoryId))}</span>
                ${item.memo ? `<span class="card-memo">${escapeHtml(item.memo)}</span>` : ''}
              </div>
            </div>
            <button type="button" class="btn-card-edit" data-action="edit-item" data-item-id="${escapeHtml(item.id)}">編集</button>
          </div>
          ${pricesHtml}
          <button type="button" class="btn-card-add-price" data-action="add-price" data-item-id="${escapeHtml(item.id)}">＋ 価格を入れる</button>
        </article>
      `;
    }).join('');

    listEl.querySelectorAll('[data-action="add-price"]').forEach(btn => {
      btn.addEventListener('click', () => openPriceModal(btn.dataset.itemId, null));
    });
    listEl.querySelectorAll('[data-action="edit-price"]').forEach(btn => {
      btn.addEventListener('click', () => openPriceModal(btn.dataset.itemId, btn.dataset.storeId));
    });
    listEl.querySelectorAll('[data-action="edit-item"]').forEach(btn => {
      btn.addEventListener('click', () => openItemModal(btn.dataset.itemId));
    });
  }

  // -----------------------------
  // 描画：管理画面・設定画面
  // -----------------------------
  function renderManageView() {
    const storeListEl = document.getElementById('manage-store-list');
    if (data.stores.length === 0) {
      storeListEl.innerHTML = '<div class="no-price-msg">まだお店が登録されていません</div>';
    } else {
      storeListEl.innerHTML = data.stores.map(st => {
        const hasGps = st.lat !== null && st.lng !== null;
        return `
          <div class="manage-row">
            <div class="manage-row-info">
              <div class="manage-row-title">${escapeHtml(st.name)}</div>
              <div class="manage-row-sub">
                ${hasGps ? '<span class="gps-tag-ok">📍 GPS位置登録ずみ</span>' : '位置未登録（手動選択のみ）'}
              </div>
            </div>
            <button type="button" class="btn-card-edit" data-edit-store="${escapeHtml(st.id)}">編集</button>
          </div>
        `;
      }).join('');
      storeListEl.querySelectorAll('[data-edit-store]').forEach(btn => {
        btn.addEventListener('click', () => openStoreModal(btn.dataset.editStore));
      });
    }

    const catListEl = document.getElementById('manage-category-list');
    const sortedCats = [...data.categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    catListEl.innerHTML = sortedCats.map(cat => {
      const count = data.items.filter(it => it.categoryId === cat.id).length;
      return `
        <div class="manage-row">
          <div class="manage-row-info">
            <div class="manage-row-title">${escapeHtml(cat.name)}</div>
            <div class="manage-row-sub">登録商品：${count}件${cat.id === OTHER_CAT_ID ? '（削除不可）' : ''}</div>
          </div>
          <button type="button" class="btn-card-edit" data-edit-cat="${escapeHtml(cat.id)}">編集</button>
        </div>
      `;
    }).join('');
    catListEl.querySelectorAll('[data-edit-cat]').forEach(btn => {
      btn.addEventListener('click', () => openCategoryModal(btn.dataset.editCat));
    });
  }

  function renderSettingsView() {
    document.getElementById('app-version-label').textContent = APP_VERSION;
    document.querySelectorAll('#gps-radius-group .btn-choice').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.radius) === prefs.gpsRadius);
    });
  }

  function renderAll() {
    renderCategoryTabs();
    renderItemList();
    renderManageView();
    renderSettingsView();
  }

  // -----------------------------
  // タブ切り替え・モーダル制御
  // -----------------------------
  function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(`view-${tabName}`).classList.add('active');
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    const titles = { list: '買い物表', manage: 'お店・分類の管理', settings: '設定' };
    document.getElementById('header-title').textContent = titles[tabName] || '買い物表';
    document.getElementById('btn-header-add-item').classList.toggle('hidden', tabName !== 'list');
    window.scrollTo({ top: 0 });
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    if (document.querySelectorAll('.modal:not(.hidden)').length === 0) {
      document.body.style.overflow = '';
    }
  }

  // -----------------------------
  // モーダル1：価格入力（GPS自動選択＋税込計算）
  // -----------------------------
  function openPriceModal(itemId, presetStoreId) {
    const item = data.items.find(it => it.id === itemId);
    if (!item) return;

    priceModalState = {
      itemId,
      selectedStoreId: presetStoreId || null,
      taxBasePrice: null,
      taxRate: null
    };

    document.getElementById('price-item-name').textContent = item.name;
    const memoEl = document.getElementById('price-item-memo');
    memoEl.textContent = item.memo || '';
    memoEl.classList.toggle('hidden', !item.memo);

    document.getElementById('price-form-error').classList.add('hidden');
    document.getElementById('input-price-value').value = '';
    resetTaxUi();

    renderPriceStoreButtons();
    syncPriceInputWithSelectedStore();
    openModal('modal-price');

    if (presetStoreId) {
      setGpsStatus('タップしたお店の価格を編集中です', false);
    } else if (data.stores.length === 0) {
      setGpsStatus('先にお店を登録してください', true);
    } else {
      detectNearestStore();
    }
  }

  function setGpsStatus(text, isWarn) {
    const el = document.getElementById('gps-status-text');
    el.textContent = text;
    el.classList.toggle('warn', Boolean(isWarn));
  }

  function detectNearestStore() {
    const storesWithGps = data.stores.filter(s => s.lat !== null && s.lng !== null);
    if (storesWithGps.length === 0) {
      setGpsStatus('位置登録ずみのお店がありません（手動で選んでください）', true);
      return;
    }
    if (!('geolocation' in navigator)) {
      setGpsStatus('この端末ではGPSを使えません（手動で選んでください）', true);
      return;
    }

    setGpsStatus('現在地から近いお店を探しています…', false);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // モーダルが既に閉じていたら無視
        if (document.getElementById('modal-price').classList.contains('hidden')) return;
        const { latitude, longitude } = pos.coords;
        let nearest = null;
        let minDist = Infinity;
        for (const st of storesWithGps) {
          const dist = calcDistanceMeters(latitude, longitude, st.lat, st.lng);
          if (dist < minDist) {
            minDist = dist;
            nearest = st;
          }
        }
        if (nearest && minDist <= prefs.gpsRadius) {
          priceModalState.selectedStoreId = nearest.id;
          setGpsStatus(`📍 自動選択：${nearest.name}（約${Math.round(minDist)}m）`, false);
          renderPriceStoreButtons();
          syncPriceInputWithSelectedStore();
        } else {
          // 範囲外は未選択（解釈A）
          const distText = nearest ? `一番近いお店まで約${Math.round(minDist)}m` : '';
          setGpsStatus(`近くに登録店がありません（${distText}）。手動で選んでください`, true);
        }
      },
      (err) => {
        if (document.getElementById('modal-price').classList.contains('hidden')) return;
        if (err.code === err.PERMISSION_DENIED) {
          setGpsStatus('位置情報が許可されていません（手動で選んでください）', true);
        } else {
          setGpsStatus('現在地を取得できませんでした（手動で選んでください）', true);
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }

  function renderPriceStoreButtons() {
    const container = document.getElementById('price-store-buttons');
    const guide = document.getElementById('price-no-store-guide');
    if (data.stores.length === 0) {
      container.innerHTML = '';
      guide.classList.remove('hidden');
      return;
    }
    guide.classList.add('hidden');
    container.innerHTML = data.stores.map(st => `
      <button type="button"
        class="choice-pill ${priceModalState.selectedStoreId === st.id ? 'active' : ''}"
        data-store-id="${escapeHtml(st.id)}">
        ${escapeHtml(st.name)}
      </button>
    `).join('');

    container.querySelectorAll('.choice-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        priceModalState.selectedStoreId = btn.dataset.storeId;
        renderPriceStoreButtons();
        syncPriceInputWithSelectedStore();
      });
    });
  }

  function syncPriceInputWithSelectedStore() {
    const hintEl = document.getElementById('current-store-price-hint');
    const delBtn = document.getElementById('btn-delete-price');
    const inputEl = document.getElementById('input-price-value');

    const { itemId, selectedStoreId } = priceModalState;
    const existing = (selectedStoreId && data.prices[itemId]) ? data.prices[itemId][selectedStoreId] : null;

    if (existing) {
      hintEl.textContent = `現在の登録価格：${existing.price.toLocaleString('ja-JP')}円（${formatDateShort(existing.updatedAt)}）`;
      hintEl.classList.remove('hidden');
      delBtn.classList.remove('hidden');
      if (!inputEl.value) {
        inputEl.value = String(existing.price);
      }
    } else {
      hintEl.classList.add('hidden');
      delBtn.classList.add('hidden');
    }
  }

  function resetTaxUi() {
    priceModalState.taxBasePrice = null;
    priceModalState.taxRate = null;
    document.getElementById('btn-tax-8').classList.remove('active');
    document.getElementById('btn-tax-10').classList.remove('active');
    document.getElementById('tax-applied-banner').classList.add('hidden');
  }

  function applyTax(rate) {
    const inputEl = document.getElementById('input-price-value');
    const errEl = document.getElementById('price-form-error');
    errEl.classList.add('hidden');

    // 二重加算防止：既に税適用中なら元の税抜価格から再計算
    let base = priceModalState.taxBasePrice;
    if (base === null) {
      const cleaned = normalizeNumberInput(inputEl.value);
      const num = Number(cleaned);
      if (!cleaned || !Number.isFinite(num) || num <= 0) {
        errEl.textContent = '先に税抜の数字を入力してからボタンを押してください。';
        errEl.classList.remove('hidden');
        return;
      }
      base = num;
      priceModalState.taxBasePrice = base;
    }

    const factor = rate === 8 ? 1.08 : 1.10;
    const included = Math.floor(base * factor);
    priceModalState.taxRate = rate;
    inputEl.value = String(included);

    document.getElementById('btn-tax-8').classList.toggle('active', rate === 8);
    document.getElementById('btn-tax-10').classList.toggle('active', rate === 10);
    document.getElementById('tax-applied-text').textContent =
      `税抜 ${base.toLocaleString('ja-JP')}円 → 税込 ${included.toLocaleString('ja-JP')}円（＋${rate}%済）`;
    document.getElementById('tax-applied-banner').classList.remove('hidden');
  }

  function undoTax() {
    if (priceModalState.taxBasePrice !== null) {
      document.getElementById('input-price-value').value = String(priceModalState.taxBasePrice);
    }
    resetTaxUi();
  }

  function savePriceFromModal() {
    const errEl = document.getElementById('price-form-error');
    errEl.classList.add('hidden');

    const { itemId, selectedStoreId } = priceModalState;
    if (!selectedStoreId) {
      errEl.textContent = 'お店を選んでください。';
      errEl.classList.remove('hidden');
      return;
    }

    const cleaned = normalizeNumberInput(document.getElementById('input-price-value').value);
    const num = Number(cleaned);
    if (!cleaned || !Number.isFinite(num) || num <= 0) {
      errEl.textContent = '1円以上の正しい数字を入力してください。';
      errEl.classList.remove('hidden');
      return;
    }

    if (!data.prices[itemId]) data.prices[itemId] = {};
    data.prices[itemId][selectedStoreId] = {
      price: Math.floor(num),
      updatedAt: new Date().toISOString()
    };

    saveData();
    closeModal('modal-price');
    renderAll();
    showToast('価格を保存しました');
  }

  function deletePriceFromModal() {
    const { itemId, selectedStoreId } = priceModalState;
    if (!itemId || !selectedStoreId) return;
    const st = data.stores.find(s => s.id === selectedStoreId);
    const ok = confirm(`「${st ? st.name : 'このお店'}」の価格記録を消しますか？`);
    if (!ok) return;

    if (data.prices[itemId]) {
      delete data.prices[itemId][selectedStoreId];
    }
    saveData();
    closeModal('modal-price');
    renderAll();
    showToast('価格を消しました');
  }

  // -----------------------------
  // モーダル2：商品追加・編集（よみがな自動取得）
  // -----------------------------
  function openItemModal(itemId) {
    const isEdit = Boolean(itemId);
    const existing = isEdit ? data.items.find(it => it.id === itemId) : null;

    const defaultCat = activeCategory !== 'all'
      ? activeCategory
      : (data.categories[0]?.id || OTHER_CAT_ID);

    itemModalState = {
      itemId: existing ? existing.id : null,
      selectedCategoryId: existing ? existing.categoryId : defaultCat,
      yomiManual: Boolean(existing && existing.yomi),
      composingBuffer: '',
      autoYomi: existing ? existing.yomi : ''
    };

    document.getElementById('modal-item-title').textContent = existing ? '商品を編集' : '商品を追加';
    document.getElementById('input-item-name').value = existing ? existing.name : '';
    document.getElementById('input-item-yomi').value = existing ? existing.yomi : '';
    document.getElementById('input-item-memo').value = existing ? existing.memo : '';
    document.getElementById('item-form-error').classList.add('hidden');
    document.getElementById('btn-delete-item').classList.toggle('hidden', !existing);

    renderItemCategoryButtons();
    openModal('modal-item');
  }

  function renderItemCategoryButtons() {
    const container = document.getElementById('item-category-buttons');
    const sortedCats = [...data.categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    container.innerHTML = sortedCats.map(cat => `
      <button type="button"
        class="choice-pill ${itemModalState.selectedCategoryId === cat.id ? 'active' : ''}"
        data-cat-id="${escapeHtml(cat.id)}">
        ${escapeHtml(cat.name)}
      </button>
    `).join('');

    container.querySelectorAll('.choice-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        itemModalState.selectedCategoryId = btn.dataset.catId;
        renderItemCategoryButtons();
      });
    });
  }

  function setupYomiAutoCapture() {
    const nameEl = document.getElementById('input-item-name');
    const yomiEl = document.getElementById('input-item-yomi');
    let lastHiragana = '';

    yomiEl.addEventListener('input', () => {
      itemModalState.yomiManual = yomiEl.value.trim().length > 0;
    });

    nameEl.addEventListener('compositionstart', () => {
      lastHiragana = '';
    });

    nameEl.addEventListener('compositionupdate', (e) => {
      if (itemModalState.yomiManual) return;
      const text = e.data || '';
      const hira = katakanaToHiragana(text);
      // ひらがな・長音・英数字のみで構成されている間を変換前読みとして記憶
      if (/^[ぁ-ゖー0-9a-zA-Z\s]+$/.test(hira)) {
        lastHiragana = hira;
      }
    });

    nameEl.addEventListener('compositionend', (e) => {
      if (itemModalState.yomiManual) return;
      const committed = e.data || '';
      const piece = lastHiragana || katakanaToHiragana(committed);
      if (piece) {
        itemModalState.autoYomi += piece;
        yomiEl.value = itemModalState.autoYomi;
      }
      lastHiragana = '';
    });

    nameEl.addEventListener('input', (e) => {
      if (itemModalState.yomiManual) return;
      if (nameEl.value.trim() === '') {
        itemModalState.autoYomi = '';
        yomiEl.value = '';
        return;
      }
      // 変換を伴わない直接入力（ひらがな・カタカナ・英数）
      if (!e.isComposing && e.inputType === 'insertText' && e.data) {
        const hira = katakanaToHiragana(e.data);
        if (/^[ぁ-ゖー0-9a-zA-Z\s]+$/.test(hira)) {
          itemModalState.autoYomi += hira;
          yomiEl.value = itemModalState.autoYomi;
        }
      }
      // もし全文がひらがな・カタカナだけならそのまま同期
      const fullHira = katakanaToHiragana(nameEl.value);
      if (/^[ぁ-ゖー0-9a-zA-Z\s]+$/.test(fullHira)) {
        itemModalState.autoYomi = fullHira;
        yomiEl.value = fullHira;
      }
    });
  }

  function saveItemFromModal() {
    const errEl = document.getElementById('item-form-error');
    errEl.classList.add('hidden');

    const name = document.getElementById('input-item-name').value.trim();
    const yomi = katakanaToHiragana(document.getElementById('input-item-yomi').value.trim());
    const memo = document.getElementById('input-item-memo').value.trim();

    if (!name) {
      errEl.textContent = '商品名を入力してください。';
      errEl.classList.remove('hidden');
      return;
    }

    if (itemModalState.itemId) {
      const target = data.items.find(it => it.id === itemModalState.itemId);
      if (target) {
        target.name = name;
        target.yomi = yomi;
        target.categoryId = itemModalState.selectedCategoryId;
        target.memo = memo;
      }
      showToast('商品を更新しました');
    } else {
      data.items.push({
        id: genId('it'),
        name,
        yomi,
        categoryId: itemModalState.selectedCategoryId,
        memo,
        createdAt: new Date().toISOString()
      });
      showToast('商品を追加しました');
    }

    saveData();
    closeModal('modal-item');
    renderAll();
  }

  function deleteItemFromModal() {
    const target = data.items.find(it => it.id === itemModalState.itemId);
    if (!target) return;
    if (!confirm(`「${target.name}」と、この商品の価格データをすべて削除しますか？`)) return;

    data.items = data.items.filter(it => it.id !== target.id);
    delete data.prices[target.id];
    saveData();
    closeModal('modal-item');
    renderAll();
    showToast('商品を削除しました');
  }

  // -----------------------------
  // モーダル3：お店追加・編集（GPS位置登録）
  // -----------------------------
  function openStoreModal(storeId) {
    const existing = storeId ? data.stores.find(s => s.id === storeId) : null;
    storeModalState = {
      storeId: existing ? existing.id : null,
      lat: existing ? existing.lat : null,
      lng: existing ? existing.lng : null
    };

    document.getElementById('modal-store-title').textContent = existing ? 'お店を編集' : 'お店を追加';
    document.getElementById('input-store-name').value = existing ? existing.name : '';
    document.getElementById('input-store-lat').value = existing && existing.lat !== null ? String(existing.lat) : '';
    document.getElementById('input-store-lng').value = existing && existing.lng !== null ? String(existing.lng) : '';
    document.getElementById('store-form-error').classList.add('hidden');
    document.getElementById('btn-delete-store').classList.toggle('hidden', !existing);
    updateStoreGpsDisplay();
    openModal('modal-store');
  }

  function updateStoreGpsDisplay() {
    const disp = document.getElementById('store-gps-display');
    const clearBtn = document.getElementById('btn-clear-store-gps');
    if (storeModalState.lat !== null && storeModalState.lng !== null) {
      disp.textContent = `📍 位置情報を登録ずみ（${storeModalState.lat.toFixed(5)}, ${storeModalState.lng.toFixed(5)}）`;
      clearBtn.classList.remove('hidden');
    } else {
      disp.textContent = '位置情報：未登録（手動選択のみ）';
      clearBtn.classList.add('hidden');
    }
  }

  function captureStoreGps() {
    const disp = document.getElementById('store-gps-display');
    if (!('geolocation' in navigator)) {
      disp.textContent = 'この端末では位置情報を取得できません';
      return;
    }
    disp.textContent = '現在地を取得しています…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        storeModalState.lat = pos.coords.latitude;
        storeModalState.lng = pos.coords.longitude;
        document.getElementById('input-store-lat').value = storeModalState.lat.toFixed(6);
        document.getElementById('input-store-lng').value = storeModalState.lng.toFixed(6);
        updateStoreGpsDisplay();
        showToast('現在地を取得しました');
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          disp.textContent = '位置情報が許可されていません（iPhoneの設定を確認してください）';
        } else {
          disp.textContent = '位置情報を取得できませんでした。もう一度お試しください';
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  function saveStoreFromModal() {
    const errEl = document.getElementById('store-form-error');
    errEl.classList.add('hidden');

    const name = document.getElementById('input-store-name').value.trim();
    if (!name) {
      errEl.textContent = 'お店の名前を入力してください。';
      errEl.classList.remove('hidden');
      return;
    }

    const latRaw = document.getElementById('input-store-lat').value.trim();
    const lngRaw = document.getElementById('input-store-lng').value.trim();
    let lat = null;
    let lng = null;

    if (latRaw !== '' || lngRaw !== '') {
      const parsedLat = Number(latRaw);
      const parsedLng = Number(lngRaw);
      if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng) ||
          parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180) {
        errEl.textContent = '緯度・経度の数値が正しくありません。';
        errEl.classList.remove('hidden');
        return;
      }
      lat = parsedLat;
      lng = parsedLng;
    }

    if (storeModalState.storeId) {
      const target = data.stores.find(s => s.id === storeModalState.storeId);
      if (target) {
        target.name = name;
        target.lat = lat;
        target.lng = lng;
      }
      showToast('お店を更新しました');
    } else {
      data.stores.push({
        id: genId('st'),
        name,
        lat,
        lng,
        order: data.stores.length + 1
      });
      showToast('お店を追加しました');
    }

    saveData();
    closeModal('modal-store');
    renderAll();

    // 価格モーダルが開いている状態からお店追加していたら反映
    if (!document.getElementById('modal-price').classList.contains('hidden')) {
      renderPriceStoreButtons();
    }
  }

  function deleteStoreFromModal() {
    const target = data.stores.find(s => s.id === storeModalState.storeId);
    if (!target) return;
    if (!confirm(`「${target.name}」と、このお店で登録された価格をすべて削除しますか？`)) return;

    data.stores = data.stores.filter(s => s.id !== target.id);
    for (const itemId of Object.keys(data.prices)) {
      delete data.prices[itemId][target.id];
    }
    saveData();
    closeModal('modal-store');
    renderAll();
    showToast('お店を削除しました');
  }

  // -----------------------------
  // モーダル4：カテゴリ追加・編集
  // -----------------------------
  function openCategoryModal(categoryId) {
    const existing = categoryId ? data.categories.find(c => c.id === categoryId) : null;
    categoryModalState = { categoryId: existing ? existing.id : null };

    document.getElementById('modal-category-title').textContent = existing ? 'カテゴリを編集' : 'カテゴリを追加';
    document.getElementById('input-category-name').value = existing ? existing.name : '';
    document.getElementById('category-form-error').classList.add('hidden');
    const canDelete = Boolean(existing && existing.id !== OTHER_CAT_ID);
    document.getElementById('btn-delete-category').classList.toggle('hidden', !canDelete);
    openModal('modal-category');
  }

  function saveCategoryFromModal() {
    const errEl = document.getElementById('category-form-error');
    errEl.classList.add('hidden');

    const name = document.getElementById('input-category-name').value.trim();
    if (!name) {
      errEl.textContent = 'カテゴリ名を入力してください。';
      errEl.classList.remove('hidden');
      return;
    }

    if (categoryModalState.categoryId) {
      const target = data.categories.find(c => c.id === categoryModalState.categoryId);
      if (target) target.name = name;
      showToast('カテゴリを更新しました');
    } else {
      const maxOrder = Math.max(0, ...data.categories.filter(c => c.id !== OTHER_CAT_ID).map(c => c.order || 0));
      data.categories.push({
        id: genId('cat'),
        name,
        order: maxOrder + 1,
        system: false
      });
      showToast('カテゴリを追加しました');
    }

    saveData();
    closeModal('modal-category');
    renderAll();
  }

  function deleteCategoryFromModal() {
    const target = data.categories.find(c => c.id === categoryModalState.categoryId);
    if (!target || target.id === OTHER_CAT_ID) return;
    if (!confirm(`「${target.name}」を削除しますか？\nこのカテゴリに入っていた商品は「その他」に移動します。`)) return;

    data.items.forEach(it => {
      if (it.categoryId === target.id) it.categoryId = OTHER_CAT_ID;
    });
    data.categories = data.categories.filter(c => c.id !== target.id);
    saveData();
    closeModal('modal-category');
    renderAll();
    showToast('カテゴリを削除しました');
  }

  // -----------------------------
  // バックアップ・復元
  // -----------------------------
  function exportToFile() {
    const payload = JSON.stringify(data, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaimonohyo-backup-${ymd}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    showToast('バックアップファイルを保存しました');
  }

  async function exportToClipboard() {
    const payload = JSON.stringify(data);
    try {
      await navigator.clipboard.writeText(payload);
      showToast('バックアップ文字をコピーしました');
    } catch {
      const ta = document.getElementById('textarea-import-json');
      ta.value = payload;
      ta.closest('details').open = true;
      ta.select();
      alert('自動コピーできない環境のため、下の枠に表示しました。全選択してコピーしてください。');
    }
  }

  function importJsonString(rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.items) && !Array.isArray(parsed.stores))) {
        alert('買い物表のデータ形式ではないようです。ファイルを確認してください。');
        return;
      }
      const itemCount = Array.isArray(parsed.items) ? parsed.items.length : 0;
      const storeCount = Array.isArray(parsed.stores) ? parsed.stores.length : 0;
      const ok = confirm(`お店 ${storeCount}件・商品 ${itemCount}件 のデータを読み込みます。\n現在のデータは上書きされますがよろしいですか？`);
      if (!ok) return;

      data = normalizeData(parsed);
      saveData();
      activeCategory = 'all';
      renderAll();
      switchTab('list');
      showToast('データを読み込みました');
    } catch {
      alert('データの読み込みに失敗しました。文字が途中で切れていないか確認してください。');
    }
  }

  // -----------------------------
  // PWA Service Worker 登録・更新管理
  // -----------------------------
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      if (reg.waiting) {
        waitingSW = reg.waiting;
        document.getElementById('update-banner').classList.remove('hidden');
      }
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            waitingSW = newWorker;
            document.getElementById('update-banner').classList.remove('hidden');
          }
        });
      });
    }).catch((err) => {
      console.warn('SW登録スキップ:', err);
    });

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });
  }

  // -----------------------------
  // イベント初期化
  // -----------------------------
  function initEvents() {
    // 下部ナビ
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // 並び替え
    document.getElementById('sort-select').addEventListener('change', (e) => {
      prefs.sortBy = e.target.value;
      savePrefs();
      renderItemList();
    });

    // 追加ボタン類
    document.getElementById('btn-header-add-item').addEventListener('click', () => openItemModal(null));
    document.getElementById('btn-empty-add-item').addEventListener('click', () => openItemModal(null));
    document.getElementById('btn-manage-add-item').addEventListener('click', () => openItemModal(null));
    document.getElementById('btn-empty-go-settings').addEventListener('click', () => switchTab('settings'));
    document.getElementById('btn-open-add-store').addEventListener('click', () => openStoreModal(null));
    document.getElementById('btn-goto-add-store-from-price').addEventListener('click', () => openStoreModal(null));
    document.getElementById('btn-open-add-category').addEventListener('click', () => openCategoryModal(null));

    // モーダル閉じる
    document.querySelectorAll('[data-close]').forEach(el => {
      el.addEventListener('click', () => closeModal(el.dataset.close));
    });

    // 価格モーダル
    document.getElementById('btn-retry-gps').addEventListener('click', detectNearestStore);
    document.getElementById('input-price-value').addEventListener('input', (e) => {
      const cleaned = normalizeNumberInput(e.target.value);
      if (e.target.value !== cleaned) e.target.value = cleaned;
      resetTaxUi();
    });
    document.getElementById('btn-tax-8').addEventListener('click', () => applyTax(8));
    document.getElementById('btn-tax-10').addEventListener('click', () => applyTax(10));
    document.getElementById('btn-tax-undo').addEventListener('click', undoTax);
    document.getElementById('btn-save-price').addEventListener('click', savePriceFromModal);
    document.getElementById('btn-delete-price').addEventListener('click', deletePriceFromModal);

    // 商品モーダル
    setupYomiAutoCapture();
    document.getElementById('btn-save-item').addEventListener('click', saveItemFromModal);
    document.getElementById('btn-delete-item').addEventListener('click', deleteItemFromModal);

    // お店モーダル
    document.getElementById('btn-capture-store-gps').addEventListener('click', captureStoreGps);
    document.getElementById('btn-clear-store-gps').addEventListener('click', () => {
      storeModalState.lat = null;
      storeModalState.lng = null;
      document.getElementById('input-store-lat').value = '';
      document.getElementById('input-store-lng').value = '';
      updateStoreGpsDisplay();
    });
    document.getElementById('btn-save-store').addEventListener('click', saveStoreFromModal);
    document.getElementById('btn-delete-store').addEventListener('click', deleteStoreFromModal);

    // カテゴリモーダル
    document.getElementById('btn-save-category').addEventListener('click', saveCategoryFromModal);
    document.getElementById('btn-delete-category').addEventListener('click', deleteCategoryFromModal);

    // 設定：GPS距離
    document.querySelectorAll('#gps-radius-group .btn-choice').forEach(btn => {
      btn.addEventListener('click', () => {
        prefs.gpsRadius = Number(btn.dataset.radius);
        savePrefs();
        renderSettingsView();
        showToast(`GPS自動選択の範囲を ${prefs.gpsRadius}m にしました`);
      });
    });

    // 設定：バックアップ・復元
    document.getElementById('btn-export-file').addEventListener('click', exportToFile);
    document.getElementById('btn-export-copy').addEventListener('click', exportToClipboard);
    document.getElementById('input-import-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        importJsonString(String(reader.result || ''));
        e.target.value = '';
      };
      reader.readAsText(file, 'utf-8');
    });
    document.getElementById('btn-import-text').addEventListener('click', () => {
      const raw = document.getElementById('textarea-import-json').value.trim();
      if (!raw) {
        alert('枠にデータを貼り付けてください。');
        return;
      }
      importJsonString(raw);
      document.getElementById('textarea-import-json').value = '';
    });

    // 設定：更新確認・初期化
    document.getElementById('btn-apply-update').addEventListener('click', () => {
      if (waitingSW) {
        waitingSW.postMessage({ type: 'SKIP_WAITING' });
      } else {
        window.location.reload();
      }
    });

    document.getElementById('btn-check-update').addEventListener('click', async () => {
      if (!('serviceWorker' in navigator)) {
        showToast('更新確認はこの環境では使えません');
        return;
      }
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) {
          showToast('オフライン機能の準備中です');
          return;
        }
        await reg.update();
        if (reg.waiting) {
          waitingSW = reg.waiting;
          document.getElementById('update-banner').classList.remove('hidden');
          showToast('新しいバージョンが見つかりました');
        } else {
          showToast('すでに最新バージョンです');
        }
      } catch {
        showToast('通信できる場所で確認してください');
      }
    });

    document.getElementById('btn-reset-all').addEventListener('click', () => {
      if (!confirm('すべての商品・お店・価格データを消して初期状態に戻しますか？')) return;
      if (!confirm('本当によろしいですか？バックアップを取っていない場合、元に戻せません。')) return;
      data = createDefaultData();
      saveData();
      activeCategory = 'all';
      renderAll();
      switchTab('list');
      showToast('データを初期化しました');
    });
  }

  initEvents();
  renderAll();
  registerServiceWorker();
})();
