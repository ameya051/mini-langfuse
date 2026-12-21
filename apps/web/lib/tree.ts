import type { ObservationRecord } from "@mini-langfuse/shared/api";

export type TreeNode = {
  obs: ObservationRecord;
  children: TreeNode[];
  depth: number;
};

/**
 * Builds the observation tree from the flat list the API returns (already ordered by start
 * time). A node whose parent is missing becomes a root, and nodes caught in a parent cycle
 * are attached as roots too, so every observation is shown exactly once.
 */
export function buildTree(observations: ObservationRecord[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>();
  for (const obs of observations) nodes.set(obs.id, { obs, children: [], depth: 0 });

  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parentId = node.obs.parentObservationId;
    const parent = parentId && parentId !== node.obs.id ? nodes.get(parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  const seen = new Set<string>();
  const assignDepth = (node: TreeNode, depth: number) => {
    seen.add(node.obs.id);
    node.depth = depth;
    for (const child of node.children) assignDepth(child, depth + 1);
  };
  roots.forEach((r) => assignDepth(r, 0));

  // Anything unreached sits in a cycle: break it by promoting one node per cycle to root.
  for (const node of nodes.values()) {
    if (seen.has(node.obs.id)) continue;
    for (const other of nodes.values()) {
      other.children = other.children.filter((c) => c !== node);
    }
    roots.push(node);
    assignDepth(node, 0);
  }

  return roots;
}

/** Depth-first rows to render, skipping the children of collapsed nodes. */
export function visibleRows(roots: TreeNode[], collapsed: ReadonlySet<string>): TreeNode[] {
  const rows: TreeNode[] = [];
  const walk = (node: TreeNode) => {
    rows.push(node);
    if (!collapsed.has(node.obs.id)) node.children.forEach(walk);
  };
  roots.forEach(walk);
  return rows;
}

/** Cost of a node plus all its descendants (null when none of them has a cost). */
export function subtreeCost(node: TreeNode): number | null {
  let total: number | null = node.obs.costUsd;
  for (const child of node.children) {
    const c = subtreeCost(child);
    if (c !== null) total = (total ?? 0) + c;
  }
  return total;
}
