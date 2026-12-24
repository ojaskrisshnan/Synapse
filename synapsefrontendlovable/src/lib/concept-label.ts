import { conceptById } from "@/demo/concepts";

/**
 * Best guess at a name from the ID alone: demo concepts by lookup, server IDs like "c-binary-trees-a1b2c3"
 * by their slug. The slug is shortened and has no symbols, so prefer useConceptNames() in components.
 */
export function conceptLabel(id: string): string {
  return (
    conceptById[id]?.name ??
    (id
      .replace(/-[a-f0-9]{4,8}$/, "")
      .replace(/^c(-|$)/, "")
      .replace(/-/g, " ")
      .replace(/\b\w/g, (l) => l.toUpperCase()) ||
      "Concept")
  );
}
