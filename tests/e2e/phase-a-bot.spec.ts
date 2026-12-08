import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

const API_URL = process.env.KH_API_URL ?? 'http://127.0.0.1:3000';
const WEB_URL = process.env.KH_WEB_URL ?? 'http://127.0.0.1:5175';
const PASSWORD = '123456';

type SeedData = {
  teamA: string;
  teamB: string;
  userA: string;
  userB: string;
  libPublic: string;
  libA: string;
  libB: string;
  docPublic: string;
  docA: string;
  docB: string;
};

async function call(
  ctx: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  path: string,
  token?: string,
  body?: unknown,
): Promise<any> {
  const res = await ctx.fetch(path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    data: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok()) {
    throw new Error(`${method} ${path} -> ${res.status()} ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

async function login(ctx: APIRequestContext, username: string): Promise<string> {
  let lastError: unknown;
  // server 可能刚被 Playwright 拉起，DB / 依赖还没就绪，给 30 秒
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const body = await call(ctx, 'POST', '/auth/login', undefined, {
        username,
        password: PASSWORD,
      });
      return body.accessToken as string;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw lastError;
}

async function ensureTeam(
  ctx: APIRequestContext,
  admin: string,
  name: string,
  code: string,
): Promise<string> {
  const page = await call(
    ctx,
    'GET',
    `/teams/page?keyword=${encodeURIComponent(name)}&pageSize=50`,
    admin,
  );
  const found = page.items?.find((item: { teamName: string }) => item.teamName === name);
  if (found) return String(found.id);
  const created = await call(ctx, 'POST', '/teams', admin, {
    teamName: name,
    teamCode: code,
  });
  return String(created.id);
}

async function ensureUser(
  ctx: APIRequestContext,
  admin: string,
  username: string,
  realName: string,
): Promise<string> {
  const page = await call(
    ctx,
    'GET',
    `/users/page?keyword=${encodeURIComponent(username)}&pageSize=50`,
    admin,
  );
  const found = page.items?.find(
    (item: { username: string }) => item.username === username,
  );
  if (found) return String(found.id);
  const created = await call(ctx, 'POST', '/users', admin, {
    username,
    password: PASSWORD,
    realName,
    roleCodes: ['ROLE_USER'],
  });
  return String(created.id);
}

async function addMember(
  ctx: APIRequestContext,
  admin: string,
  teamId: string,
  userId: string,
): Promise<void> {
  try {
    await call(ctx, 'POST', `/teams/${teamId}/members`, admin, [userId]);
  } catch {
    // 已加入团队时后端可能返回冲突；幂等种子忽略
  }
}

async function ensureLibrary(
  ctx: APIRequestContext,
  admin: string,
  name: string,
  teamIds: string[],
  isPublic: boolean,
): Promise<string> {
  const libraries = await call(ctx, 'GET', '/libraries', admin);
  const found = libraries.find((item: { name: string }) => item.name === name);
  if (found) {
    await call(ctx, 'PATCH', `/libraries/${found.id}`, admin, {
      teamIds,
      isPublic,
    });
    return String(found.id);
  }
  const created = await call(ctx, 'POST', '/libraries', admin, {
    name,
    teamIds,
    isPublic,
  });
  return String(created.id);
}

async function approveIfPending(
  ctx: APIRequestContext,
  admin: string,
  docId: string,
): Promise<void> {
  const tasks = await call(
    ctx,
    'GET',
    '/documents/reviews/tasks?status=pending&pageSize=50',
    admin,
  );
  const task = tasks.items?.find(
    (item: { documentId: string }) => item.documentId === docId,
  );
  if (task) {
    await call(ctx, 'POST', `/documents/reviews/tasks/${task.id}/approve`, admin, {
      reviewComment: 'BOT seed',
    });
  }
}

async function ensureDoc(
  ctx: APIRequestContext,
  admin: string,
  reviewer: string,
  title: string,
  content: string,
  libraryId: string,
): Promise<string> {
  const page = await call(
    ctx,
    'GET',
    `/documents?title=${encodeURIComponent(title)}&pageSize=5`,
    admin,
  );
  const found = page.items?.find((item: { title: string }) => item.title === title);
  if (found) {
    if (found.libraryId !== libraryId) {
      await call(ctx, 'PATCH', `/documents/${found.id}`, admin, { libraryId });
    }
    // status: 0 草稿 / 1 已发布 / 2 归档 / 3 待审核
    if (found.status === 3) {
      await approveIfPending(ctx, reviewer, found.id);
    } else if (found.status !== 1) {
      await call(ctx, 'POST', `/documents/${found.id}/reviews/submit`, admin, {});
      await approveIfPending(ctx, reviewer, found.id);
    }
    const final = await call(ctx, 'GET', `/documents/${found.id}`, admin);
    if (final.status !== 1) {
      throw new Error(`BOT 文档未发布：${title}（status=${final.status}）`);
    }
    return String(found.id);
  }

  const created = await call(ctx, 'POST', '/documents', admin, {
    title,
    content,
    libraryId,
    status: 0,
  });
  await call(ctx, 'POST', `/documents/${created.id}/reviews/submit`, admin, {});
  await approveIfPending(ctx, reviewer, created.id);
  const final = await call(ctx, 'GET', `/documents/${created.id}`, admin);
  if (final.status !== 1) {
    throw new Error(`BOT 文档未发布：${title}（status=${final.status}）`);
  }
  return String(created.id);
}

async function waitForSearch(
  ctx: APIRequestContext,
  admin: string,
  keyword: string,
  title: string,
): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const result = await call(ctx, 'POST', '/search', admin, { keyword });
    if (result.items?.some((item: { title: string }) => item.title === title)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`搜索索引未就绪：${title}（keyword=${keyword}）`);
}

async function seedPhaseA(): Promise<SeedData> {
  const ctx = await playwrightRequest.newContext({ baseURL: API_URL });
  try {
    const admin = await login(ctx, 'admin');
    const reviewer = await login(ctx, 'reviewer');
    const teamA = await ensureTeam(ctx, admin, 'BOT 团队A', 'BOT_A');
    const teamB = await ensureTeam(ctx, admin, 'BOT 团队B', 'BOT_B');
    const userA = await ensureUser(ctx, admin, 'bot-a', 'BOT 成员 A');
    const userB = await ensureUser(ctx, admin, 'bot-b', 'BOT 成员 B');
    await addMember(ctx, admin, teamA, userA);
    await addMember(ctx, admin, teamB, userB);

    const libPublic = await ensureLibrary(ctx, admin, 'BOT 公开库', [], true);
    const libA = await ensureLibrary(ctx, admin, 'BOT 团队A库', [teamA], false);
    const libB = await ensureLibrary(ctx, admin, 'BOT 团队B库', [teamB], false);

    const docPublic = await ensureDoc(
      ctx,
      admin,
      reviewer,
      'BOT 公开文档',
      '# BOT 公开文档\n\nBOT-PUBLIC-SECRET 公开给所有登录用户。',
      libPublic,
    );
    const docA = await ensureDoc(
      ctx,
      admin,
      reviewer,
      'BOT 团队A文档',
      '# BOT 团队A文档\n\nBOT-TEAM-A-SECRET 只给团队 A。',
      libA,
    );
    const docB = await ensureDoc(
      ctx,
      admin,
      reviewer,
      'BOT 团队B文档',
      '# BOT 团队B文档\n\nBOT-TEAM-B-SECRET 只给团队 B。',
      libB,
    );

    // 上一次失败可能已经发布但没有进搜索索引；触发库重建补齐 RAG + Search
    for (const libId of [libPublic, libA, libB]) {
      try {
        await call(ctx, 'POST', `/libraries/${libId}/reindex`, admin, {});
      } catch {
        // 已在重建中时忽略，后面等待搜索索引即可
      }
    }

    await waitForSearch(ctx, admin, 'BOT-PUBLIC-SECRET', 'BOT 公开文档');
    await waitForSearch(ctx, admin, 'BOT-TEAM-A-SECRET', 'BOT 团队A文档');
    await waitForSearch(ctx, admin, 'BOT-TEAM-B-SECRET', 'BOT 团队B文档');

    return {
      teamA,
      teamB,
      userA,
      userB,
      libPublic,
      libA,
      libB,
      docPublic,
      docA,
      docB,
    };
  } finally {
    await ctx.dispose();
  }
}

async function uiLogin(page: Page, username: string): Promise<void> {
  await page.goto('/login');
  await page.getByPlaceholder('用户名').fill(username);
  await page.getByPlaceholder('密码').fill(PASSWORD);
  await page.getByRole('button', { name: /登\s*录/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test.describe.configure({ mode: 'serial' });

test.describe('阶段 A BOT：库级可见性', () => {
  let seed: SeedData;

  test.beforeAll(async () => {
    seed = await seedPhaseA();
  });

  test('BOT-1 两个团队只看到各自的库和文档', async ({ page, browser }) => {
    await uiLogin(page, 'bot-a');

    await page.goto('/libraries');
    await expect(page.getByText('BOT 公开库', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('BOT 团队A库', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('BOT 团队B库', { exact: true })).toHaveCount(0);

    await page.goto('/documents');
    await expect(page.getByText('BOT 团队A文档').first()).toBeVisible();
    await expect(page.getByText('BOT 团队B文档')).toHaveCount(0);

    // 直接带 B 库 ID 筛选，也不能越过可见性
    await page.goto(`/documents?libraryId=${seed.libB}`);
    await expect(page.getByText('BOT 团队B文档')).toHaveCount(0);

    const contextB = await browser.newContext({ baseURL: WEB_URL });
    const pageB = await contextB.newPage();
    await uiLogin(pageB, 'bot-b');

    await pageB.goto('/libraries');
    await expect(pageB.getByText('BOT 团队B库', { exact: true }).first()).toBeVisible();
    await expect(pageB.getByText('BOT 团队A库', { exact: true })).toHaveCount(0);

    await pageB.goto('/documents');
    await expect(pageB.getByText('BOT 团队B文档').first()).toBeVisible();
    await expect(pageB.getByText('BOT 团队A文档')).toHaveCount(0);

    await contextB.close();
  });

  test('BOT-2 搜索只返回可读库里的文档', async ({ page }) => {
    await uiLogin(page, 'bot-a');
    await page.goto('/search');

    const searchInput = page.getByPlaceholder('输入关键词，检索你有权限的文档');
    const searchButton = page.getByRole('button', { name: /搜\s*索/ });

    await searchInput.fill('BOT-TEAM-B-SECRET');
    await searchButton.click();
    await expect(page.locator('.kh-hit', { hasText: 'BOT 团队B文档' })).toHaveCount(0);
    await expect(page.getByText('没有匹配的可见文档')).toBeVisible();

    await searchInput.fill('BOT-TEAM-A-SECRET');
    await searchButton.click();
    await expect(
      page.locator('.kh-hit', { hasText: 'BOT 团队A文档' }).first(),
    ).toBeVisible();
    await expect(page.locator('.kh-hit', { hasText: 'BOT 团队B文档' })).toHaveCount(0);
  });
});
