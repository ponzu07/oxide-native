'use strict';

const {FOCUS} = require('oxide-native/src/protocol');
const {photoKeys, photoSource} = require('./photos');
const {shareUrl} = require('./transfer');

function clock() {
  const d = new Date();
  const today = [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map(n => String(n).padStart(2, '0'))
    .join('-');
  return {today, now: Math.floor(d.getTime() / 1000)};
}

function checkStoredWallet(wallet) {
  if (!Array.isArray(wallet?.cards) || !Array.isArray(wallet?.groups)) throw new Error();
  const ids = new Set();
  const groups = new Set(wallet.groups);
  if (groups.size !== wallet.groups.length) throw new Error();
  photoKeys(wallet.cards);
  for (const card of wallet.cards) {
    if (!Number.isSafeInteger(card.id) || card.id < 1 || card.id > 2147483647 || ids.has(card.id))
      throw new Error();
    if (!card.groups.every(name => groups.has(name))) throw new Error();
    ids.add(card.id);
  }
}

function createController(
  engine,
  {storage, render, perform, barcodePng, error, dismiss, capabilities, displaySettings, refresh, reloadError = error, defer = fn => fn()},
) {
  let state;
  let saved;
  let source;
  let locked = false;
  let busy = false;
  let waiting;
  let closed = false;
  let pendingInput = false;
  let picture;
  let key;
  let preview;
  const pending = new Map();

  function readImage(key) {
    return pending.get(key) ?? storage.readImage(key);
  }

  // 小さい表示と拡大表示で、選んだ面の写真だけを共有する。
  function draftPhoto(digest) {
    if (!digest || preview?.digest !== digest) {
      preview = {digest, source: photoSource(readImage(digest))};
    }
    return preview.source;
  }

  // 入力とフォーカス移動で変わった下書きや案内を、次の操作の直前にまとめて取り出す。
  function syncInput() {
    if (pendingInput) state = JSON.parse(engine.store());
    pendingInput = false;
  }

  function load(next, sharedUri) {
    const changes = engine.load(JSON.stringify({...next, ...clock(), ...capabilities, ...displaySettings()}));
    if (!changes.length) throw new Error('カードデータを読み込めません。');
    return commit(changes, sharedUri);
  }

  function start(previous) {
    saved = undefined;
    state = undefined;
    try {
      const raw = storage.read() ?? null;
      const wallet = raw == null ? {cards: [], groups: []} : JSON.parse(raw);
      checkStoredWallet(wallet);
      let order = 0;
      try {
        const preference = storage.readOrder?.();
        if (Number.isInteger(preference) && preference >= 0 && preference <= 3) order = preference;
      } catch {
        // 並べ替えの設定が壊れていてもカードは開く。
      }
      locked = false;
      source = raw;
      // ほかの画面でカードを変更していたら、古い編集内容を重ねない。
      if (previous && previous.source === raw) {
        for (const [key, bytes] of previous.images) pending.set(key, bytes);
        load({...previous.state, wallet, order});
      } else {
        load({wallet, order});
      }
    } catch {
      locked = true;
      saved = undefined;
      load({
        page: 'Recovery',
        wallet: {cards: [], groups: []},
        notice: 'カードを読み込めません。データ保護のため保存を停止しています。',
      });
    }
  }

  // 切り替え中は保存や写真選択を行わず、同じ下書きを描画できたときだけ操作先を変える。
  function replace(next, accept) {
    if (closed) return;
    if (busy) {
      waiting = () => replace(next, accept);
      return;
    }
    if (next !== engine && (!engine.memory || engine.memory !== next.memory)) {
      try {
        syncInput();
        const frame = next.load(JSON.stringify(state)).slice();
        if (!frame.length) throw new Error('画面を復元できません。');
        const restored = JSON.parse(next.store());
        for (const name of Object.keys(state)) {
          if (JSON.stringify(restored[name]) !== JSON.stringify(state[name]))
            throw new Error('編集内容を引き継げません。');
        }
        refresh(() => render(frame, picture, restored.dark));
        engine = next;
        state = restored;
      } catch {
        reloadError('変更を反映できませんでした。元の画面で編集を続けられます。');
        return;
      }
    }
    accept?.();
  }

  function reply(response, effect = state.effect) {
    if (closed) return;
    busy = false;
    try {
      // 画像の本体をRustの画面状態やJSONに含めない。
      const {images, ...reply} = response;
      if (images) {
        for (const [key, bytes] of images) pending.set(key, bytes);
      }
      load({...state, effect, reply});
    } catch {
      load({...state, reply: {type: 'Notice', text: 'データの形式を確認してください。'}});
    }
  }

  function commit(changes, sharedUri) {
    // storeでWASMメモリが拡張される場合に備えて表示命令を退避する。
    const frame = changes.slice();
    const next = JSON.parse(engine.store());
    if (locked && next.effect === 'retry') {
      start();
      return;
    }
    if (state && state.order !== next.order) {
      try {
        storage.writeOrder(next.order);
      } catch {
        error('並べ替えの設定を保存できませんでした。');
      }
    }
    const json = JSON.stringify(next.wallet);
    // 写真だけが消えた場合、同じ画像を選び直してもカードの内容は変わらない。
    const savedCard = state?.effect === 'validate' && next.page === 'Detail';
    const restoreImages = pending.size > 0 && (next.imported || savedCard);
    if (saved !== json || restoreImages) {
      if (saved !== undefined) {
        try {
          if (locked) throw new Error();
          storage.write(json, next.wallet, pending);
          source = json;
        } catch {
          // 最終使用日時の更新に失敗しても、保存済みのカードは提示できる。
          if (state.effect === 'open' && next.page === 'Detail') {
            load({...next, wallet: JSON.parse(saved), notice: '最終使用日時を更新できませんでした。'});
            return;
          }
          // 書き込みに失敗した変更を表示し続けない。
          error('変更を保存できませんでした。端末の空き容量と保存データを確認してください。');
          load({...state, effect: '', wallet: JSON.parse(saved)});
          return;
        }
      }
      saved = json;
    }
    if (state?.page !== next.page || state?.options !== next.options) dismiss();
    state = next;
    if ((state.page !== 'Photos' && state.page !== 'PhotoDraft') ||
        preview?.digest !== state.draft.photos?.[state.side]) preview = undefined;
    if (pending.size) {
      const used = photoKeys([state.draft, ...(state.incoming?.cards ?? [])]);
      for (const key of pending.keys()) if (!used.has(key)) pending.delete(key);
    }
    if (state.page === 'ShareCode') {
      const card = state.wallet.cards.find(c => c.id === state.current);
      try {
        const link = shareUrl(card, state);
        if (link !== key) {
          picture = {...barcodePng({barcodetype: 'QR_CODE', cardid: link}), share: true};
          key = link;
        }
      } catch {
        load({
          ...state,
          page: 'Share',
          notice: 'QRコードに収まりません。メモを外すか、リンクで送ってください。',
        });
        return;
      }
    } else if (state.page === 'Present') {
      const card = state.wallet.cards.find(c => c.id === state.current);
      const nextKey = JSON.stringify([
        card.id,
        card.cardid,
        card.barcodeid,
        card.barcodetype,
        card.barcodeencoding,
      ]);
      if (key !== nextKey) {
        try {
          picture = barcodePng(card);
          key = nextKey;
        } catch (e) {
          load({...state, page: 'Detail', notice: e.message});
          return;
        }
      }
    } else if (state.page === 'Photo' || state.page === 'PhotoDraft') {
      const draft = state.page === 'PhotoDraft';
      const card = draft ? state.draft : state.wallet.cards.find(c => c.id === state.current);
      const digest = card.photos?.[state.side];
      if (!digest || key !== digest) {
        try {
          const source = draft ? draftPhoto(digest) : photoSource(readImage(digest));
          picture = {...source, photo: true};
          key = digest;
        } catch {
          load({...state, page: draft ? 'Photos' : 'Detail', notice: '写真を読み込めませんでした。'});
          return;
        }
      }
    } else {
      key = picture = undefined;
    }
    render(frame, picture, state.dark);
    if (!state.effect) {
      const resume = waiting;
      waiting = undefined;
      resume?.();
      return;
    }
    if (state.effect === 'merge') {
      busy = true;
      defer(() => reply({type: 'Merge'}));
      return;
    }
    // 最終使用日時は起動時刻ではなく、カードを開いた時刻を使う。
    if (state.effect === 'open') {
      reply({type: 'Opened'});
      return;
    }
    if (state.effect === 'validate') {
      try {
        const draft = state.draft;
        const previous = state.wallet.cards.find(c => c.id === draft.id);
        const changed =
          !previous ||
          draft.barcodetype !== previous.barcodetype ||
          draft.barcodeencoding !== previous.barcodeencoding ||
          (draft.barcodeid || draft.cardid) !== (previous.barcodeid || previous.cardid);
        if (draft.barcodetype && changed) barcodePng(draft);
      } catch (e) {
        reply({type: 'Notice', text: e.message});
        return;
      }
      reply({type: 'Validated'});
      return;
    }
    const effect = state.effect;
    busy = true;
    dismiss();
    const run = () =>
      Promise.resolve()
        .then(() => !closed && perform(effect, state, readImage, sharedUri, storage.imageSizes))
        .then(
          result => reply(result, effect),
          e => reply({type: 'Notice', text: e.message || '操作を完了できませんでした。'}),
        );
    if (effect === 'saveBackup' || effect === 'export') return defer(run);
    return run();
  }

  return {
    start,
    preview(name) {
      if (closed || state.page !== 'Photos' || name !== state.draft.photos?.[state.side]) return;
      try {
        return draftPhoto(name);
      } catch {
        // 元の写真が消えていても、別の写真への差し替えと削除はできる。
        return undefined;
      }
    },
    offer(response) {
      if (!response || closed || locked) return;
      if (busy || state.incoming || state.page === 'Candidates') {
        error('操作が終わってからもう一度共有してください。');
        return;
      }
      syncInput();
      if (response.type === 'File') {
        // 編集中のカードへ別アプリからの読み取り結果を上書きしない。
        if (!['Home', 'Transfer', 'Detail'].includes(state.page)) {
          error('カード一覧に戻ってからもう一度ファイルを共有してください。');
          return;
        }
        return load({...state, effect: response.kind, notice: ''}, response.uri);
      }
      reply(response);
    },
    dispatch(id, phase, value, y) {
      if (busy || closed) return;
      if (phase === 4) {
        pendingInput = true;
        render(engine.change(id, value), picture, state.dark);
        return;
      }
      // タップの確定とキーボードからの送信は同じ下書きを使う。
      const submit = phase === 2 || phase === 5;
      if (submit) syncInput();
      const changes = engine.event(id, phase, value, y);
      // 欄を離れたときの警告は画面だけに反映し、保存前の全カードを取り出さない。
      if (phase === FOCUS) {
        pendingInput = true;
        render(changes, picture, state.dark);
      }
      if (submit) commit(changes);
    },
    back() {
      if (busy || closed) return true;
      if (locked) return false;
      syncInput();
      if (state.page === 'Home' && !state.query && !state.group && !state.starred && !state.archived)
        return false;
      reply({type: 'Back'});
      return true;
    },
    refresh() {
      if (closed || !state || busy) return;
      const {dark, wide, large_text, search_only} = displaySettings();
      if (state.today !== clock().today || state.dark !== dark || state.wide !== wide ||
          state.large_text !== large_text || state.search_only !== search_only) {
        syncInput();
        load(state);
      }
    },
    replace,
    close() {
      if (closed) return;
      closed = true;
      waiting = undefined;
      try {
        if (locked || !state || state.incoming) return;
        if (!['Home', 'Editor', 'Format', 'Photos', 'PhotoDraft', 'Discard', 'Balance', 'GroupEdit'].includes(state.page)) return;
        syncInput();
        // 画面を作り直すときは、写真の選択や読み取りをもう一度実行しない。
        return {source, state: {...state, effect: '', reply: null}, images: new Map(pending)};
      } finally {
        preview = undefined;
        pending.clear();
        storage.close?.();
      }
    },
  };
}

exports.createController = createController;
