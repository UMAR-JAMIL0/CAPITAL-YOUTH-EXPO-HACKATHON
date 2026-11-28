import { describe, expect, it } from "vitest";
import { layoutNetworkGraph, type NetworkGraphData } from "../components/investigation/NetworkGraph.tsx";

const graph: NetworkGraphData = {
  nodes: [
    { id: "author-1", username: "author", displayName: "Post author", role: "author", automationScore: null, automationLabel: null },
    { id: "account-1", username: "account1", displayName: "Account One", role: "retweeter", automationScore: 82, automationLabel: "high_likelihood" },
    { id: "account-2", username: "account2", displayName: "Account Two", role: "retweeter", automationScore: null, automationLabel: null },
  ],
  edges: [
    { id: "amplifies:author-1:account-1", source: "author-1", target: "account-1", relation: "amplifies", score: 0, signals: ["Returned as a retweeter"] },
    { id: "similarity:account-1:account-2", source: "account-1", target: "account-2", relation: "similar_content", score: 68, signals: ["Near-duplicate wording"] },
    { id: "orphan-edge", source: "missing", target: "account-2", relation: "shared_url", score: 42, signals: [] },
  ],
  clusters: [
    { id: "cluster-1", members: ["account-1", "account-2", "missing"], score: 68, density: 0.5, summary: "Shared wording sample", signals: ["Near-duplicate wording"] },
  ],
};

describe("layoutNetworkGraph", () => {
  it("places the real author as the focal account and keeps real graph relationships", () => {
    const layout = layoutNetworkGraph(graph);
    const author = layout.nodes.find((node) => node.id === "author-1");

    expect(author).toMatchObject({ x: 515, y: 205, isAnchor: true });
    expect(layout.nodes.map((node) => node.id)).toEqual(["author-1", "account-1", "account-2"]);
    expect(layout.edges.map((edge) => edge.id)).toEqual([
      "amplifies:author-1:account-1",
      "similarity:account-1:account-2",
    ]);
    expect(layout.edges[0]?.sourceNode.id).toBe("author-1");
    expect(layout.edges[0]?.targetNode.id).toBe("account-1");
  });

  it("returns an empty layout when no accounts were collected", () => {
    expect(layoutNetworkGraph({ nodes: [], edges: [], clusters: [] })).toEqual({ nodes: [], edges: [], clusters: [] });
  });
});
