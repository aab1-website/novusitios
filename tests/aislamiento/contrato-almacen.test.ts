import { describe } from "vitest";
import { createMemoryStore } from "@/lib/tenancy/almacen-memoria";
import { storeContract } from "./contrato-almacen";
import { fakeCloud } from "./dobles-firestore";

describe("contrato del almacén: memoria", () => {
  storeContract(async (records) => createMemoryStore(records, "staging"));
});

describe("contrato del almacén: Firestore (doble en memoria)", () => {
  storeContract(async (records) => {
    const cloud = fakeCloud();
    for (const record of records) cloud.publish(record);
    return cloud.source().current();
  });
});
