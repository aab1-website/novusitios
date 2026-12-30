import { Firestore } from "@google-cloud/firestore";
import { isDatabaseId } from "./bases.ts";

export type ClientOptions = { databaseId: string; env: "local" | "staging" | "production"; projectId?: string };

/** Cliente de una base. El emulador solo se admite en local: en otro ambiente la variable lanza. */
export function createClient({ databaseId, env, projectId }: ClientOptions): Firestore {
  if (!isDatabaseId(databaseId)) throw new Error("Identificador de base inválido");
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (emulator && env !== "local") throw new Error("FIRESTORE_EMULATOR_HOST solo se admite en el ambiente local");
  return new Firestore({ databaseId, preferRest: !emulator, ...(projectId === undefined ? {} : { projectId }) });
}
