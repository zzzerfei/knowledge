import {
  dedupeDocIds,
  firstGoldRank,
  ndcgAtK,
  percentile,
  recallAtK,
  reciprocalRankAtK,
} from "./retrieval-metrics";

describe("dedupeDocIds", () => {
  const hits = [
    { documentId: "a", documentTitle: "A" },
    { documentId: "a", documentTitle: "A" },
    { documentId: "b", documentTitle: "B" },
    { documentId: "a", documentTitle: "A" },
    { documentId: "c", documentTitle: "C" },
  ];

  it("按 documentId 去重并保留首次出现顺序", () => {
    expect(dedupeDocIds(hits, 10)).toEqual(["a", "b", "c"]);
  });

  it("depth 会截断结果", () => {
    expect(dedupeDocIds(hits, 2)).toEqual(["a", "b"]);
  });

  it("空输入返回空数组", () => {
    expect(dedupeDocIds([], 10)).toEqual([]);
  });
});

describe("firstGoldRank", () => {
  it("返回 1 起的位次", () => {
    expect(firstGoldRank(["a", "b", "c"], new Set(["b"]), 3)).toBe(2);
  });

  it("K 之外的命中不算", () => {
    expect(firstGoldRank(["a", "b", "c"], new Set(["c"]), 2)).toBeNull();
  });

  it("未命中也返回 null", () => {
    expect(firstGoldRank(["a", "b"], new Set(["z"]), 5)).toBeNull();
  });
});

describe("recallAtK", () => {
  it("Top-K 命中返回 1", () => {
    expect(recallAtK(["a", "b", "c"], new Set(["c"]), 3)).toBe(1);
  });

  it("Top-K 未命中返回 0", () => {
    expect(recallAtK(["a", "b", "c"], new Set(["c"]), 2)).toBe(0);
  });
});

describe("reciprocalRankAtK", () => {
  it("rank 1 返回 1", () => {
    expect(reciprocalRankAtK(["a", "b"], new Set(["a"]), 5)).toBe(1);
  });

  it("rank 3 返回 1/3", () => {
    expect(reciprocalRankAtK(["a", "b", "c"], new Set(["c"]), 5)).toBeCloseTo(
      1 / 3,
      5,
    );
  });

  it("未命中返回 0", () => {
    expect(reciprocalRankAtK(["a", "b"], new Set(["z"]), 5)).toBe(0);
  });
});

describe("ndcgAtK", () => {
  it("金标在 rank 1 返回 1", () => {
    expect(ndcgAtK(["a", "b", "c"], new Set(["a"]), 3)).toBe(1);
  });

  it("金标在 rank 2 返回 1/log2(3)", () => {
    expect(ndcgAtK(["b", "a", "c"], new Set(["a"]), 3)).toBeCloseTo(
      1 / Math.log2(3),
      5,
    );
  });

  it("金标在 rank 3 返回 0.5", () => {
    expect(ndcgAtK(["b", "c", "a"], new Set(["a"]), 3)).toBeCloseTo(0.5, 5);
  });

  it("两个金标按 IDCG 归一化", () => {
    const dcg = 1 + 1 / Math.log2(4);
    const idcg = 1 + 1 / Math.log2(3);
    expect(ndcgAtK(["a", "x", "b"], new Set(["a", "b"]), 3)).toBeCloseTo(
      dcg / idcg,
      5,
    );
  });

  it("K 截断后未命中返回 0", () => {
    expect(ndcgAtK(["a", "b", "c"], new Set(["c"]), 2)).toBe(0);
  });

  it("空金标返回 0", () => {
    expect(ndcgAtK(["a", "b"], new Set(), 5)).toBe(0);
  });
});

describe("percentile", () => {
  it("线性插值 p50", () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBeCloseTo(2.5, 5);
  });

  it("线性插值 p95", () => {
    expect(percentile([1, 2, 3, 4], 0.95)).toBeCloseTo(3.85, 5);
  });

  it("空数组返回 0", () => {
    expect(percentile([], 0.95)).toBe(0);
  });

  it("单元素返回自身", () => {
    expect(percentile([5], 0.95)).toBe(5);
  });

  it("不修改输入数组", () => {
    const input = [3, 1, 2];
    percentile(input, 0.5);
    expect(input).toEqual([3, 1, 2]);
  });
});
