import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, request as playwrightRequest, test } from '@playwright/test';
import {
  API_URL,
  call,
  login,
  seedBOTFeedback,
  seedPhaseA,
  uiLogin,
  type SeedData,
} from './phase-a-helpers';

test.describe.configure({ mode: 'serial' });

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

  test('BOT-9 管理员重建库索引：别名切换后搜索生效', async ({ page }) => {
    await uiLogin(page, 'admin');
    await page.goto('/libraries');

    const card = page.locator('.ant-card', { hasText: 'BOT 公开库' });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: /重建索引/ }).click();
    await expect(page.getByText(/已开始重建/)).toBeVisible();

    // 异步重建：轮询库状态，直到 done（别名只在全部文档成功后切换）
    const token = await page.evaluate(() =>
      localStorage.getItem('kh_access_token'),
    );

    // 重建期间检索读旧别名，不应中断
    const duringRebuild = await page.request.post(`${API_URL}/search`, {
      headers: { Authorization: `Bearer ${token ?? ''}` },
      data: { keyword: 'BOT-PUBLIC-SECRET' },
    });
    expect(duringRebuild.ok()).toBe(true);
    expect(
      (await duringRebuild.json()).items?.some(
        (item: { title: string }) => item.title === 'BOT 公开文档',
      ),
    ).toBe(true);

    await expect
      .poll(
        async () => {
          const res = await page.request.get(`${API_URL}/libraries`, {
            headers: { Authorization: `Bearer ${token ?? ''}` },
          });
          const items = (await res.json()) as Array<{
            id: string;
            rebuildStatus: string;
          }>;
          return items.find((item) => item.id === seed.libPublic)
            ?.rebuildStatus;
        },
        { timeout: 180_000, intervals: [1000, 2000, 3000] },
      )
      .toBe('done');

    await page.reload();
    await expect(
      page
        .locator('.ant-card', { hasText: 'BOT 公开库' })
        .getByText('已重建'),
    ).toBeVisible();

    // 系统状态展示别名当前版本与可回滚版本
    await page.goto('/admin/observability');
    const chunkAlias = page.getByTestId('alias-chunk');
    const documentAlias = page.getByTestId('alias-document');
    await expect(chunkAlias).toContainText('kh_chunk_v');
    await expect(chunkAlias).toContainText('可回滚至');
    await expect(documentAlias).toContainText('kh_document_v');
    await expect(documentAlias).toContainText('可回滚至');

    // 切别名后，搜索读的是新版本索引
    await page.goto('/search');
    await page
      .getByPlaceholder('输入关键词，检索你有权限的文档')
      .fill('BOT-PUBLIC-SECRET');
    await page.getByRole('button', { name: /搜\s*索/ }).click();
    await expect(
      page.locator('.kh-hit', { hasText: 'BOT 公开文档' }).first(),
    ).toBeVisible();
  });

  test('BOT-7 管理员处理点踩反馈并提升为评测用例', async ({
    page,
    browser,
  }) => {
    const feedback = seedBOTFeedback(seed.docA);

    // AC-7：员工刷新会话后，按钮状态和点踩原因仍在
    const userContext = await browser.newContext();
    const userPage = await userContext.newPage();
    await uiLogin(userPage, 'bot-a');
    await userPage.goto(`/chat?session=${feedback.sessionId}`);
    await expect(userPage.getByText(/已点踩：/)).toBeVisible();
    await userContext.close();

    await uiLogin(page, 'admin');
    await page.goto('/admin/feedback');

    // 筛选低分，定位带 trace_id 的种子反馈
    await page.getByTestId('feedback-rating-filter').click();
    await page
      .locator('.ant-select-dropdown:visible .ant-select-item-option')
      .filter({ hasText: '点踩' })
      .click();

    const row = page.locator('tr', {
      hasText: 'BOT 反馈：回答缺少团队文档引用',
    });
    await expect(row).toBeVisible();
    await row.getByText('查看', { exact: true }).click();

    const drawer = page.getByRole('dialog', { name: '反馈详情' });
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByText('BOT 反馈：上线灰度谁负责？'),
    ).toBeVisible();
    await expect(drawer.getByText('BOT 反馈回答：上线灰度由李明负责')).toBeVisible();
    await expect(drawer.getByText('B***A')).toBeVisible();

    // trace：批次 3 接完整观测页；本批先验证 trace_id、问题、回答、引用都在
    await drawer.getByRole('button', { name: '查看 trace' }).click();
    await expect(
      page.getByRole('dialog', { name: 'trace' }).getByText(feedback.traceId),
    ).toBeVisible();
    await page.keyboard.press('Escape');

    // 标记已处理并写备注
    await drawer.getByTestId('feedback-triage-status').click();
    await page
      .locator('.ant-select-dropdown:visible .ant-select-item-option')
      .filter({ hasText: '已处理' })
      .click();
    await drawer
      .getByTestId('feedback-admin-note')
      .locator('textarea')
      .fill('已补充团队文档引用');
    await drawer.getByRole('button', { name: '保存处理' }).click();
    await expect(drawer.getByText('已处理', { exact: true }).first()).toBeVisible();

    // 提升为评测用例
    await drawer.getByTestId('feedback-gold-docs').click();
    await page
      .locator('.ant-select-dropdown:visible .ant-select-item-option')
      .filter({ hasText: 'BOT 团队A文档' })
      .click();
    await drawer
      .getByTestId('feedback-key-points')
      .locator('input')
      .fill('李明');
    await drawer.getByRole('button', { name: '提升为评测用例' }).click();
    await expect(drawer.getByText(/已提升：/)).toBeVisible();

    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: '评测用例' }).click();
    await expect(
      page
        .getByRole('tabpanel', { name: '评测用例' })
        .getByText('BOT 反馈：上线灰度谁负责？'),
    ).toBeVisible();

    // 刷新后状态和备注仍在
    await page.reload();
    await page.getByTestId('feedback-rating-filter').click();
    await page
      .locator('.ant-select-dropdown:visible .ant-select-item-option')
      .filter({ hasText: '点踩' })
      .click();
    const refreshedRow = page.locator('tr', {
      hasText: 'BOT 反馈：回答缺少团队文档引用',
    });
    await expect(refreshedRow).toBeVisible();
    await expect(refreshedRow.getByText('已处理', { exact: true })).toBeVisible();
    await refreshedRow.getByText('查看', { exact: true }).click();
    await expect(
      page
        .getByRole('dialog', { name: '反馈详情' })
        .getByText('已补充团队文档引用'),
    ).toBeVisible();

    // 普通用户不能访问管理端
    const ctx = await playwrightRequest.newContext({ baseURL: API_URL });
    try {
      const token = await login(ctx, 'bot-a');
      const res = await ctx.get('/admin/feedback', {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status()).toBe(403);
    } finally {
      await ctx.dispose();
    }
  });

  test('BOT-8 重复提升不产生重复用例，重复导出批次稳定', async ({
    page,
  }) => {
    const feedback = seedBOTFeedback(seed.docPublic);
    const expectation = {
      answerable: true,
      goldDocTitles: ['BOT 公开文档'],
      keyPoints: ['BOT-PUBLIC-SECRET'],
      mustNotContain: [],
    };

    // API 层重复提升：返回同一条用例
    const ctx = await playwrightRequest.newContext({ baseURL: API_URL });
    try {
      const admin = await login(ctx, 'admin');
      const first = await call(
        ctx,
        'POST',
        `/admin/feedback/${feedback.feedbackId}/promote`,
        admin,
        expectation,
      );
      const second = await call(
        ctx,
        'POST',
        `/admin/feedback/${feedback.feedbackId}/promote`,
        admin,
        expectation,
      );
      expect(second.id).toBe(first.id);

      const cases = await call(
        ctx,
        'GET',
        '/admin/eval-cases?page=1&pageSize=100',
        admin,
      );
      expect(
        cases.items.filter(
          (item: { feedbackId: string }) =>
            item.feedbackId === feedback.feedbackId,
        ),
      ).toHaveLength(1);
    } finally {
      await ctx.dispose();
    }

    // 页面评测用例列表能看到这条用例
    await uiLogin(page, 'admin');
    await page.goto('/admin/feedback');
    await page.getByRole('tab', { name: '评测用例' }).click();
    await expect(
      page
        .getByRole('tabpanel', { name: '评测用例' })
        .getByText('BOT 反馈：上线灰度谁负责？'),
    ).toBeVisible();

    const output = path.join(os.tmpdir(), `kh-bot8-eval-${Date.now()}.json`);
    const exportCases = () =>
      execFileSync('pnpm', ['--dir', 'apps/api', 'eval:cases:export'], {
        cwd: process.cwd(),
        env: { ...process.env, EVAL_FEEDBACK_CASES_OUT: output },
        encoding: 'utf8',
        timeout: 120_000,
      });

    exportCases();
    const firstRaw = readFileSync(output);
    const firstPayload = JSON.parse(firstRaw.toString('utf8')) as {
      version: string;
      cases: Array<{ metadata: { id: string } }>;
    };
    expect(firstPayload.version).toMatch(/^\d{4}-\d{2}-\d{2}-\d+$/);
    expect(firstPayload.cases.some((item) => item.metadata.id ===
      `feedback-${feedback.feedbackId}`)).toBe(true);
    const ids = firstPayload.cases.map((item) => item.metadata.id);
    expect(new Set(ids).size).toBe(ids.length);

    // 没有新用例时再次导出不重写文件，批次保持稳定
    const firstHash = createHash('sha256').update(firstRaw).digest('hex');
    exportCases();
    const secondHash = createHash('sha256')
      .update(readFileSync(output))
      .digest('hex');
    expect(secondHash).toBe(firstHash);
  });
});
