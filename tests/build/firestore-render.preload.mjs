// Se carga en el servidor compilado solo desde `firestore-render.test.mjs`, para forzar situaciones que dependen del tiempo.
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import path from "node:path";

const load = createRequire(import.meta.url);

// Cada consulta del reloj avanza `PRUEBA_SALTO_MS`: lo leído está siempre vencido, así que la vigencia cae entre el `proxy`
// y la página en todas las peticiones.
const jump = Number(process.env.PRUEBA_SALTO_MS || 0);
if (jump > 0) {
  const real = performance.now.bind(performance);
  let offset = 0;
  performance.now = () => real() + (offset += jump);
}

// Dentro de la página, lo leído sin `fresh` «no conserva» ninguna versión: la página tiene que pedir una lectura fresca.
if (process.env.PRUEBA_FORZAR_FRESCA === "1") {
  // Next la define al arrancar; este archivo se carga antes.
  globalThis.AsyncLocalStorage ??= AsyncLocalStorage;
  const { workAsyncStorage } = load(path.join(process.cwd(), "node_modules/next/dist/server/app-render/work-async-storage.external.js"));
  const inPage = () => String(workAsyncStorage.getStore()?.route ?? "").includes("sitio-interno");
  let reported = false;
  const stale = (store) => ({
    ...store,
    at: (id, version) => {
      if (!inPage()) return store.at(id, version);
      if (!reported) console.log("PRUEBA: lectura fresca pedida desde la página");
      reported = true;
      return null;
    },
  });
  const wrap = (source) => {
    const cache = new WeakMap();
    return {
      ...source,
      current: async (options) => {
        const store = await source.current(options);
        if (options?.fresh) return store;
        if (!cache.has(store)) cache.set(store, stale(store));
        return cache.get(store);
      },
    };
  };
  class Sources extends Map {
    set(env, source) {
      return super.set(env, source.then(wrap));
    }
  }
  globalThis[Symbol.for("novusitios.almacen.firestore")] = new Sources();
}
