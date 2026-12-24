import { createHash } from "node:crypto";
import path from "node:path";
export const root = path.resolve(import.meta.dirname, "..");
export const sha256 = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
