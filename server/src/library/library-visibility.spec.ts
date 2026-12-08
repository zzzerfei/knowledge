import type { AuthUser } from '../auth/auth-user.interface';
import { RoleCode } from '../common/constants/roles';
import {
  accessScopeFromUser,
  canReadDocumentByLibrary,
  canReadLibrary,
  libraryVisibilityFilter,
  type LibraryAccessScope,
  type LibraryVisibilityRecord,
} from './library-visibility';

function user(patch: Partial<AuthUser> = {}): AuthUser {
  return {
    userId: 'u1',
    username: 'alice',
    roles: [RoleCode.USER],
    permissions: [],
    teamIds: [],
    ...patch,
  };
}

function library(
  patch: Partial<LibraryVisibilityRecord> = {},
): LibraryVisibilityRecord {
  return {
    id: 'l1',
    isPublic: false,
    ownerId: null,
    teamIds: [],
    ...patch,
  };
}

function scope(patch: Partial<LibraryAccessScope> = {}): LibraryAccessScope {
  return {
    unrestricted: false,
    ids: [],
    userId: 'u1',
    ...patch,
  };
}

describe('accessScopeFromUser', () => {
  it('正常用户带 userId 和团队', () => {
    expect(accessScopeFromUser(user({ teamIds: ['t1', 't2'] }))).toEqual({
      unrestricted: false,
      userId: 'u1',
      teamIds: ['t1', 't2'],
    });
  });

  it('管理员和审核员不受限', () => {
    expect(
      accessScopeFromUser(user({ roles: [RoleCode.ADMIN] })).unrestricted,
    ).toBe(true);
    expect(
      accessScopeFromUser(user({ roles: [RoleCode.REVIEWER] })).unrestricted,
    ).toBe(true);
  });

  it('匿名用户没有任何可读范围', () => {
    expect(accessScopeFromUser(undefined)).toEqual({
      unrestricted: false,
      userId: '',
      teamIds: [],
    });
    expect(accessScopeFromUser(user({ teamIds: undefined as never }))).toEqual({
      unrestricted: false,
      userId: 'u1',
      teamIds: [],
    });
  });
});

describe('canReadLibrary', () => {
  it('公开库所有登录用户可读', () => {
    expect(canReadLibrary(library({ isPublic: true }), accessScopeFromUser(user()))).toBe(true);
  });

  it('负责人可读自己的私有库', () => {
    expect(
      canReadLibrary(library({ ownerId: 'u1' }), accessScopeFromUser(user())),
    ).toBe(true);
  });

  it('关联团队的用户可读多团队库', () => {
    expect(
      canReadLibrary(
        library({ teamIds: ['t1', 't2'] }),
        accessScopeFromUser(user({ teamIds: ['t2'] })),
      ),
    ).toBe(true);
  });

  it('不在关联团队的用户不可读', () => {
    expect(
      canReadLibrary(
        library({ teamIds: ['t1'] }),
        accessScopeFromUser(user({ teamIds: ['t9'] })),
      ),
    ).toBe(false);
  });

  it('管理员 / 审核员不受限', () => {
    const admin = accessScopeFromUser(user({ roles: [RoleCode.ADMIN] }));
    expect(canReadLibrary(library({ teamIds: ['t1'] }), admin)).toBe(true);
  });
});

describe('canReadDocumentByLibrary', () => {
  it('作者可读自己的文档，即使库不可读', () => {
    expect(
      canReadDocumentByLibrary(
        { authorId: 'u1', libraryId: 'l1' },
        scope({ ids: [] }),
      ),
    ).toBe(true);
  });

  it('可读库里的文档可读', () => {
    expect(
      canReadDocumentByLibrary(
        { authorId: 'u2', libraryId: 'l1' },
        scope({ ids: ['l1'] }),
      ),
    ).toBe(true);
  });

  it('既不是作者也不在可读库里则不可读', () => {
    expect(
      canReadDocumentByLibrary(
        { authorId: 'u2', libraryId: 'l2' },
        scope({ ids: ['l1'] }),
      ),
    ).toBe(false);
  });

  it('管理员 / 审核员不受限', () => {
    expect(
      canReadDocumentByLibrary(
        { authorId: 'u2', libraryId: 'l2' },
        scope({ unrestricted: true }),
      ),
    ).toBe(true);
  });
});

describe('libraryVisibilityFilter', () => {
  it('不受限时不加过滤', () => {
    expect(
      libraryVisibilityFilter(scope({ unrestricted: true })),
    ).toBeNull();
  });

  it('可读库 + 作者例外生成 bool.should', () => {
    expect(
      libraryVisibilityFilter(scope({ ids: ['l1', 'l2'] }), {
        libraryField: 'library_id',
        authorField: 'author_id',
      }),
    ).toEqual({
      bool: {
        should: [
          { terms: { library_id: ['l1', 'l2'] } },
          { term: { author_id: 'u1' } },
        ],
        minimum_should_match: 1,
      },
    });
  });

  it('文档索引用 camelCase 字段', () => {
    expect(
      libraryVisibilityFilter(scope({ ids: ['l1'] }), {
        libraryField: 'libraryId',
        authorField: 'authorId',
        userId: 'u9',
      }),
    ).toEqual({
      bool: {
        should: [
          { terms: { libraryId: ['l1'] } },
          { term: { authorId: 'u9' } },
        ],
        minimum_should_match: 1,
      },
    });
  });

  it('没有可读库也没有作者身份时匹配不到任何文档', () => {
    expect(
      libraryVisibilityFilter(scope({ ids: [], userId: undefined })),
    ).toEqual({ terms: { library_id: [] } });
  });
});
