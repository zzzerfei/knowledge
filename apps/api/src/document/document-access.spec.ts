import type { AuthUser } from "../auth/auth-user.interface";
import { RoleCode } from "../common/constants/roles";
import {
  accessFromUser,
  canReadDocument,
  canWriteDocument,
  ES_CHUNK_VISIBILITY_FIELDS,
  ES_DOC_VISIBILITY_FIELDS,
  esVisibilityFilter,
  neo4jAccessParams,
  neo4jDocumentAccessWhere,
  wrapEsQuery,
} from "./document-access";
import { DocumentStatus } from "./document-status";

function user(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    userId: "u1",
    username: "u1",
    roles: [RoleCode.USER],
    permissions: [],
    teamIds: [],
    ...overrides,
  };
}

function doc(overrides: Record<string, unknown> = {}) {
  return {
    authorId: "u1",
    teamId: null as string | null,
    isPublic: false,
    status: DocumentStatus.Published,
    ...overrides,
  };
}

describe("accessFromUser", () => {
  it("普通用户只带自己的 id 和团队", () => {
    expect(accessFromUser(user({ teamIds: ["t1"] }))).toEqual({
      unrestricted: false,
      userId: "u1",
      teamIds: ["t1"],
    });
  });

  it("管理员和审核员不受限", () => {
    expect(
      accessFromUser(user({ roles: [RoleCode.ADMIN] })).unrestricted,
    ).toBe(true);
    expect(
      accessFromUser(user({ roles: [RoleCode.REVIEWER] })).unrestricted,
    ).toBe(true);
  });

  it("没有 teamIds 时回退空数组", () => {
    expect(accessFromUser(user({ teamIds: undefined as never })).teamIds).toEqual(
      [],
    );
  });
});

describe("canReadDocument", () => {
  it("管理员/审核员不受限", () => {
    const scope = accessFromUser(user({ roles: [RoleCode.ADMIN] }));
    expect(
      canReadDocument(
        doc({ authorId: "other", status: DocumentStatus.Draft }),
        scope,
      ),
    ).toBe(true);
  });

  it("作者可以读自己的草稿", () => {
    expect(
      canReadDocument(
        doc({ status: DocumentStatus.Draft }),
        accessFromUser(user()),
      ),
    ).toBe(true);
  });

  it("非作者不能读未发布文档", () => {
    expect(
      canReadDocument(
        doc({ authorId: "other", status: DocumentStatus.Draft }),
        accessFromUser(user()),
      ),
    ).toBe(false);
  });

  it("已发布公开文档所有人可读", () => {
    expect(
      canReadDocument(
        doc({ authorId: "other", isPublic: true }),
        accessFromUser(user()),
      ),
    ).toBe(true);
  });

  it("已发布团队文档：同团队可读", () => {
    expect(
      canReadDocument(
        doc({ authorId: "other", teamId: "t1" }),
        accessFromUser(user({ teamIds: ["t1", "t2"] })),
      ),
    ).toBe(true);
  });

  it("已发布团队文档：非同团队不可读", () => {
    expect(
      canReadDocument(
        doc({ authorId: "other", teamId: "t9" }),
        accessFromUser(user({ teamIds: ["t1"] })),
      ),
    ).toBe(false);
  });

  it("已发布但既不公开也不在团队：不可读", () => {
    expect(
      canReadDocument(
        doc({ authorId: "other" }),
        accessFromUser(user()),
      ),
    ).toBe(false);
  });
});

describe("canWriteDocument", () => {
  it("管理员可写", () => {
    expect(
      canWriteDocument(
        doc({ authorId: "other" }),
        user({ roles: [RoleCode.ADMIN] }),
      ),
    ).toBe(true);
  });

  it("作者可写", () => {
    expect(canWriteDocument(doc(), user())).toBe(true);
  });

  it("非作者不可写", () => {
    expect(
      canWriteDocument(doc({ authorId: "other" }), user()),
    ).toBe(false);
  });
});

describe("esVisibilityFilter", () => {
  it("不受限用户返回 null", () => {
    const scope = accessFromUser(user({ roles: [RoleCode.ADMIN] }));
    expect(esVisibilityFilter(scope, ES_CHUNK_VISIBILITY_FIELDS)).toBeNull();
  });

  it("普通用户：公开 ∪ 自己写 ∪ 所在团队", () => {
    const scope = accessFromUser(user({ teamIds: ["t1", "t2"] }));
    expect(esVisibilityFilter(scope, ES_CHUNK_VISIBILITY_FIELDS)).toEqual({
      bool: {
        should: [
          { term: { is_public: true } },
          { term: { author_id: "u1" } },
          { terms: { team_id: ["t1", "t2"] } },
        ],
        minimum_should_match: 1,
      },
    });
  });

  it("没有团队时只有两条 should", () => {
    const filter = esVisibilityFilter(
      accessFromUser(user()),
      ES_CHUNK_VISIBILITY_FIELDS,
    ) as { bool: { should: unknown[] } };
    expect(filter.bool.should).toHaveLength(2);
  });

  it("文档索引使用 camelCase 字段", () => {
    const filter = esVisibilityFilter(
      accessFromUser(user()),
      ES_DOC_VISIBILITY_FIELDS,
    ) as { bool: { should: Array<Record<string, unknown>> } };
    expect(filter.bool.should[0]).toEqual({ term: { isPublic: true } });
    expect(filter.bool.should[1]).toEqual({ term: { authorId: "u1" } });
  });
});

describe("wrapEsQuery", () => {
  it("没有 filter 时原样返回", () => {
    const query = { match: { content: "差旅" } };
    expect(wrapEsQuery(query, null)).toBe(query);
  });

  it("有 filter 时放进 bool.filter，查询放 bool.must", () => {
    const query = { match: { content: "差旅" } };
    const filter = { term: { is_public: true } };
    expect(wrapEsQuery(query, filter)).toEqual({
      bool: { must: [query], filter: [filter] },
    });
  });
});

describe("neo4j access", () => {
  it("没有 scope 时视为不受限", () => {
    expect(neo4jAccessParams()).toEqual({
      unrestricted: true,
      accessUserId: "",
      accessTeamIds: [],
    });
  });

  it("普通 scope 原样映射", () => {
    const scope = accessFromUser(user({ teamIds: ["t1"] }));
    expect(neo4jAccessParams(scope)).toEqual({
      unrestricted: false,
      accessUserId: "u1",
      accessTeamIds: ["t1"],
    });
  });

  it("Cypher 条件包含作者/公开/团队", () => {
    const where = neo4jDocumentAccessWhere("doc");
    expect(where).toContain("$unrestricted");
    expect(where).toContain("doc.authorId = $accessUserId");
    expect(where).toContain("doc.isPublic = true");
    expect(where).toContain("doc.teamId IN $accessTeamIds");
  });
});
