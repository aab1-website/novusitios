// De dónde salen los datos. En su propio módulo: lo consultan el almacén de comercios y el de pedidos.

export type StoreKind = "memoria" | "firestore";

/** Origen de los datos según `NOVUSITIOS_STORE`; sin valor, en memoria. Un valor desconocido es un error. */
export function storeKind(): StoreKind {
  const value = process.env.NOVUSITIOS_STORE;
  if (value === undefined || value === "" || value === "memoria") return "memoria";
  if (value === "firestore") return "firestore";
  throw new Error("NOVUSITIOS_STORE debe ser memoria o firestore");
}
