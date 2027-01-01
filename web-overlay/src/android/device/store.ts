/** A small place on the phone that survives restarts (IndexedDB, in the app's private storage). */
let opened: Promise<IDBDatabase> | null = null;
const open = () =>
  (opened ??= new Promise((done, fail) => {
    const r = indexedDB.open("tended", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kept");
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  }));

export async function read(keys: string[]): Promise<unknown[]> {
  const db = await open();
  const store = db.transaction("kept").objectStore("kept");
  return Promise.all(
    keys.map(
      (k) =>
        new Promise((done, fail) => {
          const r = store.get(k);
          r.onsuccess = () => done(r.result);
          r.onerror = () => fail(r.error);
        }),
    ),
  );
}
/** Writes everything or nothing. `undefined` removes a key. */
export async function write(values: Record<string, unknown>): Promise<void> {
  const db = await open();
  const tx = db.transaction("kept", "readwrite", { durability: "strict" });
  const store = tx.objectStore("kept");
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) store.delete(k);
    else store.put(v, k);
  }
  await new Promise<void>((done, fail) => {
    tx.oncomplete = () => done();
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
/** Removes everything whose key starts with this. */
export async function forget(prefix: string): Promise<void> {
  const db = await open();
  const tx = db.transaction("kept", "readwrite");
  tx.objectStore("kept").delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
  await new Promise<void>((done, fail) => {
    tx.oncomplete = () => done();
    tx.onerror = () => fail(tx.error);
  });
}
