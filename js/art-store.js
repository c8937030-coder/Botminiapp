(() => {
  'use strict';
  const DB_NAME = 'adminratingbot_badge_art';
  const STORE = 'images';
  let dbPromise;
  function openDb() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB недоступен в этом браузере.'));
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, {keyPath:'code'});
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Не удалось открыть хранилище изображений.'));
    });
    return dbPromise;
  }
  async function get(code) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(String(code));
      request.onsuccess = () => resolve(request.result ? request.result.blob : null);
      request.onerror = () => reject(request.error);
    });
  }
  async function put(code, blob) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({code:String(code), blob, updatedAt:Date.now()});
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('Не удалось сохранить изображение.'));
      tx.onabort = () => reject(tx.error || new Error('Сохранение отменено.'));
    });
  }
  async function remove(code) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(String(code));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
  window.BadgeArtStore = {get, put, remove};
})();