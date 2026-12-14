import type { Decision } from "./approval.ts";
import type { Brief } from "./contract.ts";
export type Workspace = {
  doc: Brief;
  approved: string[];
  history?: Decision[];
};
export async function workspace(
  action: "get" | "save" | "clear",
  value?: Workspace,
): Promise<Workspace | undefined> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const req = indexedDB.open("proofship-demo-v1", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("briefs");
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        "briefs",
        action === "get" ? "readonly" : "readwrite",
      );
      const store = tx.objectStore("briefs");
      const op =
        action === "get"
          ? store.get("local")
          : action === "save"
            ? store.put(value, "local")
            : store.delete("local");
      tx.oncomplete = () => resolve(action === "get" ? op.result : value);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
