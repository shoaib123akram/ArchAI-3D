// Hosted data stays in the browser. Layout validation still runs on the server.
export const browserStorage = document.body.dataset.storage === "browser";

let databasePromise;

function database() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open("archai-studio", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("projects", { keyPath: "id", autoIncrement: true });
        request.result.createObjectStore("references");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(() => {
      databasePromise = undefined;
      throw new Error("Browser storage is unavailable. Check this site's storage permissions.");
    });
  }
  return databasePromise;
}

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function useStore(name, mode, action) {
  const db = await database();
  const transaction = db.transaction(name, mode);
  const complete = new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error("Browser storage was interrupted."));
  });
  try {
    const [value] = await Promise.all([action(transaction.objectStore(name)), complete]);
    return value;
  } catch (error) {
    if (error.name === "QuotaExceededError") throw new Error("Browser storage is full. Export and remove unused projects.");
    throw error;
  }
}

const timestamp = () => new Date().toISOString().slice(0, 23).replace("T", " ");
const summary = ({ id, project, updated_at }) => ({ id, name: project.name, updated_at });

async function findProject(store, id) {
  const row = await result(store.get(id));
  if (!row) throw new Error("Project not found.");
  return row;
}

function archive(row) {
  const { versions, project, messages, updated_at } = row;
  const id = (versions[0]?.id ?? 0) + 1;
  versions.unshift({ id, project, messages, updated_at });
}

async function generate(project) {
  const response = await fetch("/api/generate", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not generate this design.");
  return data;
}

function projectName(value) {
  const name = value.trim();
  if (!name || name.length > 80) throw new Error("Enter a project name of 1 to 80 characters.");
  return name;
}

export async function projectLibrary(path, method, data) {
  const [, , , projectId, action, revisionId] = path.split("/");
  const id = Number(projectId);
  const read = operation => useStore("projects", "readonly", operation);
  const write = operation => useStore("projects", "readwrite", operation);
  if (method === "GET" && !projectId) {
    const rows = await read(store => result(store.getAll()));
    return { projects: rows.map(summary).sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id) };
  }
  if (method === "GET") {
    const row = await read(store => findProject(store, id));
    if (action === "history") return { revisions: row.versions.map(summary) };
    return { id, ...await generate(row.project), messages: row.messages };
  }
  if (action === "history") {
    const row = await read(store => findProject(store, id));
    const version = row.versions.find(item => item.id === Number(revisionId));
    if (!version) throw new Error("Saved version not found.");
    const design = await generate(version.project);
    await write(async store => {
      const current = await findProject(store, id);
      archive(current);
      await result(store.put({ ...current, project: design.project, messages: version.messages, updated_at: timestamp() }));
    });
    return { id, ...design, messages: version.messages };
  }
  if (action === "duplicate") {
    return write(async store => {
      const row = await findProject(store, id);
      const name = projectName(data.name);
      const project = { ...row.project, name };
      const copy = await result(store.add({ project, messages: row.messages, updated_at: timestamp(), versions: [] }));
      return { id: copy, name };
    });
  }
  if (method === "PATCH") {
    const name = projectName(data.name);
    return write(async store => {
      const row = await findProject(store, id);
      if (row.project.name !== name) {
        archive(row);
        await result(store.put({ ...row, project: { ...row.project, name }, updated_at: timestamp() }));
      }
      return { id, name };
    });
  }
  if (method === "DELETE") {
    await write(store => result(store.delete(id)));
    return { id };
  }

  const { project } = await generate(data.project);
  const messages = data.messages;
  return write(async store => {
    if (method === "POST") {
      const created = await result(store.add({ project, messages, updated_at: timestamp(), versions: [] }));
      return { id: created };
    }
    const row = await findProject(store, id);
    if (JSON.stringify([row.project, row.messages]) !== JSON.stringify([project, messages])) archive(row);
    await result(store.put({ ...row, project, messages, updated_at: timestamp() }));
    return { id };
  });
}

export async function storeReference(file) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  await useStore("references", "readwrite", store => result(store.put(file, id)));
  return id;
}

export async function loadReference(id) {
  const file = await useStore("references", "readonly", store => result(store.get(id)));
  if (!file) throw new Error("The reference image is unavailable in this browser.");
  return file;
}

export function saveReferenceAnalysis(id, kind, settings) {
  return useStore("references", "readwrite", async store => {
    const key = "analysis:" + id;
    const previous = await result(store.get(key));
    await result(store.put({ ...previous, [kind]: settings }, key));
  });
}

export async function projectReferenceAnalyses(project) {
  const ids = [...new Set(Object.values(project.customizations).map(item => item.reference).filter(Boolean))];
  if (!ids.length) return {};
  return useStore("references", "readonly", async store => {
    const entries = await Promise.all(ids.map(async id => [id, await result(store.get("analysis:" + id))]));
    return Object.fromEntries(entries.filter(([, analysis]) => analysis));
  });
}
