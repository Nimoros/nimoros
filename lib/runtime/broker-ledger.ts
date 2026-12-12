import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { LocalState } from "../installed/local-state";
import type { Capability } from "./broker-config";

export interface RuntimeGrant {
  id: string; skillId: string; digest: string; configHash: string; index: number; createdAt: string;
  operation: "external_api"; method: "GET" | "HEAD"; origin: string; resource: string; credential: string | null;
}

export function ensureLedger(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS runtime_grant_contexts(
      skill_id TEXT PRIMARY KEY, signature TEXT NOT NULL, generation TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS runtime_grants(
      id TEXT PRIMARY KEY, skill_id TEXT NOT NULL, generation TEXT NOT NULL, idx INTEGER NOT NULL,
      summary TEXT NOT NULL, UNIQUE(skill_id,generation,idx)
    );
  `);
}

export function activeGeneration(db: DatabaseSync, skillId: string, signature: string) {
  const row = db.prepare("SELECT signature,generation FROM runtime_grant_contexts WHERE skill_id=?").get(skillId);
  if (row?.signature === signature) return String(row.generation);
  const generation = randomUUID();
  db.prepare("DELETE FROM runtime_grants WHERE skill_id=?").run(skillId);
  db.prepare("INSERT INTO runtime_grant_contexts(skill_id,signature,generation) VALUES(?,?,?) ON CONFLICT(skill_id) DO UPDATE SET signature=excluded.signature,generation=excluded.generation").run(skillId,signature,generation);
  return generation;
}

export function persistentGrant(db:DatabaseSync, skillId:string, generation:string, index:number) {
  return db.prepare("SELECT id FROM runtime_grants WHERE skill_id=? AND generation=? AND idx=?").get(skillId,generation,index)?.id as string | undefined;
}

export function addGrant(db:DatabaseSync,skillId:string,generation:string,digest:string,configHash:string,index:number, cap:Capability) {
  const url = new URL(cap.url);
  const grant: RuntimeGrant = { id:randomUUID(), skillId,digest,configHash,index,createdAt:new Date().toISOString(),operation:cap.operation,
    method:cap.method,origin:url.origin,resource:url.pathname,credential:cap.credential || null };
  db.prepare("INSERT INTO runtime_grants(id,skill_id,generation,idx,summary) VALUES(?,?,?,?,?) ON CONFLICT(skill_id,generation,idx) DO NOTHING")
    .run(grant.id,skillId,generation,index,JSON.stringify(grant));
  return persistentGrant(db,skillId,generation,index)!;
}

export function listRuntimeGrants(stateDirectory:string): RuntimeGrant[] {
  const state = new LocalState(stateDirectory, []);
  try {
    ensureLedger(state.database);
    return state.database.prepare("SELECT summary FROM runtime_grants ORDER BY skill_id,idx").all().map(row=>JSON.parse(String(row.summary)) as RuntimeGrant);
  } finally { state.database.close(); }
}

export function revokeRuntimeGrant(stateDirectory:string,id:string) {
  const state = new LocalState(stateDirectory, []);
  try { ensureLedger(state.database); return Number(state.database.prepare("DELETE FROM runtime_grants WHERE id=?").run(id).changes) > 0; }
  finally { state.database.close(); }
}
