import {
  expect,
  request as playwrightRequest,
  test,
  type Page,
} from '@playwright/test';
import {
  API_URL,
  approveIfPending,
  call,
  login,
  seedBOTChat,
  seedPhaseA,
  uiLogin,
  waitForSearch,
  type SeedData,
} from './phase-a-helpers';

test.describe.configure({ mode: 'serial' });

async function searchAndExpect(
  page: Page,
  keyword: string,
  title: string,
  present: boolean,
) {
  await page.goto('/search');
  await page
    .getByPlaceholder('输入关键词，检索你有权限的文档')
    .fill(keyword);
  await page.getByRole('button', { name: /搜\s*索/ }).click();
  if (present) {
    await expect(
      page.locator('.kh-hit', { hasText: title }).first(),
    ).toBeVisible();
  } else {
    await expect(page.locator('.kh-hit', { hasText: title })).toHaveCount(0);
  }
}

test.describe('阶段 A BOT：库级可见性与反馈闭环', () => {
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

    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    await pageB.goto('/login');
    await pageB.getByPlaceholder('用户名').fill('bot-b');
    await pageB.getByPlaceholder('密码').fill('123456');
    await pageB.getByRole('button', { name: /登\s*录/ }).click();
    await expect(pageB).toHaveURL(/\/dashboard/);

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

  test('BOT-3 库可见性变更后检索立即生效，无需重建', async ({
    page,
    browser,
  }) => {
    const keyword = 'BOT-TEAM-A-SECRET';
    const title = 'BOT 团队A文档';
    await uiLogin(page, 'bot-a');
    await searchAndExpect(page, keyword, title, true);

    const ctx = await playwrightRequest.newContext({ baseURL: API_URL });
    try {
      const admin = await login(ctx, 'admin');
      await call(ctx, 'PATCH', `/libraries/${seed.libA}`, admin, {
        teamIds: [seed.teamB],
      });
      await searchAndExpect(page, keyword, title, false);

      const contextB = await browser.newContext();
      const pageB = await contextB.newPage();
      await uiLogin(pageB, 'bot-b');
      await searchAndExpect(pageB, keyword, title, true);
      await contextB.close();
    } finally {
      const admin = await login(ctx, 'admin');
      await call(ctx, 'PATCH', `/libraries/${seed.libA}`, admin, {
        teamIds: [seed.teamA],
      });
      await ctx.dispose();
    }
  });

  test('BOT-4 文档迁到别的库后搜索权限跟随', async ({ page, browser }) => {
    const stamp = Date.now();
    const title = `BOT 迁移文档 ${stamp}`;
    const keyword = `BOT-MOVE-${stamp}`;

    const ctx = await playwrightRequest.newContext({ baseURL: API_URL });
    try {
      const admin = await login(ctx, 'admin');
      const reviewer = await login(ctx, 'reviewer');
      const created = await call(ctx, 'POST', '/documents', admin, {
        title,
        content: `# ${title}\n\n${keyword} 迁移库后权限要跟着变。`,
        libraryId: seed.libA,
        status: 0,
      });
      const docId = String(created.id);
      await call(ctx, 'POST', `/documents/${docId}/reviews/submit`, admin, {});
      await approveIfPending(ctx, reviewer, docId);
      await waitForSearch(ctx, admin, keyword, title);

      const aToken = await login(ctx, 'bot-a');
      const bToken = await login(ctx, 'bot-b');
      const searchAs = async (token: string) => {
        const result = await call(ctx, 'POST', '/search', token, { keyword });
        return result.items?.some(
          (item: { title: string }) => item.title === title,
        );
      };
      expect(await searchAs(aToken)).toBe(true);
      expect(await searchAs(bToken)).toBe(false);

      await call(ctx, 'PATCH', `/documents/${docId}`, admin, {
        libraryId: seed.libB,
      });
      for (let attempt = 0; attempt < 30; attempt += 1) {
        if (await searchAs(bToken)) break;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      expect(await searchAs(bToken)).toBe(true);
      expect(await searchAs(aToken)).toBe(false);
    } finally {
      await ctx.dispose();
    }

    await uiLogin(page, 'bot-b');
    await searchAndExpect(page, keyword, title, true);

    const contextA = await browser.newContext();
    const pageA = await contextA.newPage();
    await uiLogin(pageA, 'bot-a');
    await searchAndExpect(pageA, keyword, title, false);
    await contextA.close();
  });

  test('BOT-5 普通用户看不到图谱入口，管理员可访问', async ({
    page,
    browser,
  }) => {
    await uiLogin(page, 'bot-a');
    await expect(page.getByText('知识图谱', { exact: true })).toHaveCount(0);
    await page.goto('/graph');
    await expect(page).toHaveURL(/\/dashboard/);

    const ctx = await playwrightRequest.newContext({ baseURL: API_URL });
    try {
      const aToken = await login(ctx, 'bot-a');
      const adminToken = await login(ctx, 'admin');
      const denied = await ctx.get('/graph/overview', {
        headers: { Authorization: `Bearer ${aToken}` },
      });
      expect(denied.status()).toBe(403);

      const allowed = await ctx.get('/graph/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(allowed.status()).toBe(200);
    } finally {
      await ctx.dispose();
    }

    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await uiLogin(adminPage, 'admin');
    await adminPage.goto('/graph');
    await expect(
      adminPage.getByPlaceholder('输入关键词检索你有权限的图谱…'),
    ).toBeVisible();
    await adminContext.close();
  });

  test('BOT-6 点踩原因保留、取消与点赞', async ({ page }) => {
    const chat = seedBOTChat(seed.docPublic, 'BOT 公开文档');
    await uiLogin(page, 'bot-a');
    await page.goto(`/chat?session=${chat.sessionId}`);
    await expect(
      page.getByText('BOT 主链路回答：上线灰度由李明负责'),
    ).toBeVisible();

    await page.getByLabel('点踩').last().click();
    await page
      .getByPlaceholder('可选，例如：引用不完整、答非所问')
      .fill('BOT-6 原因');
    await page
      .locator('.kh-feedback-pop')
      .getByRole('button', { name: /提\s*交/ })
      .click();
    await expect(page.locator('.kh-feedback-state')).toContainText(
      '已点踩：BOT-6 原因',
    );

    await page.reload();
    await expect(page.locator('.kh-feedback-state')).toContainText(
      '已点踩：BOT-6 原因',
    );

    // 再点一次点踩 = 取消评价
    await page.getByLabel('点踩').last().click();
    await expect(page.locator('.kh-feedback-state')).toHaveCount(0);

    await page.getByLabel('点赞').last().click();
    await expect(page.locator('.kh-feedback-state')).toContainText('已点赞');
  });
});
