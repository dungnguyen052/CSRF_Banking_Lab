import { expect, test, type Page } from '@playwright/test';

const password = 'BankLab2026!';
const startingBalance = /10\.000\.000/;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Tên đăng nhập').fill('minh');
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByTestId('page-dashboard')).toBeVisible();
}

async function restoreSeed(page: Page) {
  const session = await page.request.get('/api/session');
  await expect(session).toBeOK();
  const { csrfToken } = await session.json();
  const reset = await page.request.post('/api/reset', {
    headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': csrfToken },
    data: {},
  });
  await expect(reset).toBeOK();
  await page.reload();
  await expect(page.getByTestId('page-dashboard')).toBeVisible();
}

function navigation(page: Page, label: string) {
  return page.getByRole('navigation').getByText(label, { exact: true });
}

async function bankingState(page: Page) {
  const [dashboard, history] = await Promise.all([
    page.request.get('/api/dashboard'),
    page.request.get('/api/transactions'),
  ]);
  await expect(dashboard).toBeOK();
  await expect(history).toBeOK();
  return { dashboard: await dashboard.json(), history: await history.json() };
}

async function submitTransfer(page: Page, amount: number, note: string) {
  await navigation(page, 'Chuyển tiền').click();
  const transfer = page.getByTestId('page-transfer');
  await transfer.getByLabel('Tài khoản nhận').selectOption('2');
  await transfer.getByLabel('Số tiền (VNĐ)').fill(String(amount));
  await transfer.getByLabel('Nội dung giao dịch').fill(note);
  await transfer.getByRole('button', { name: 'Kiểm tra giao dịch', exact: true }).click();

  const confirmed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/transfers' && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận chuyển tiền', exact: true }).click();
  const response = await confirmed;
  expect(response.status()).toBe(201);
  return response.json();
}

test('restores the session after reload, renders Vietnamese on desktop and mobile, and signs out', async ({ page, context }, testInfo) => {
  const consoleErrors: string[] = [];
  const remoteResources: string[] = [];
  const baseOrigin = new URL(String(testInfo.project.use.baseURL)).origin;
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== baseOrigin) remoteResources.push(url.origin);
  });

  await signIn(page);
  await restoreSeed(page);
  await expect(page.getByTestId('account-balance')).toHaveText(startingBalance);
  await expect(navigation(page, 'Tổng quan')).toBeVisible();
  const cookies = await context.cookies();
  expect(cookies).toEqual(expect.arrayContaining([expect.objectContaining({ httpOnly: true, sameSite: 'Strict', secure: false })]));
  expect(await page.evaluate(() => ({ width: innerWidth, height: innerHeight, overflow: document.documentElement.scrollWidth > innerWidth })))
    .toEqual({ width: 1440, height: 900, overflow: false });
  const loadedVietnameseFont = await page.evaluate(async () => {
    await document.fonts.ready;
    const heading = document.querySelector('[data-testid="page-dashboard"] h1');
    const fontLoaded = heading && getComputedStyle(heading).fontFamily.includes('Be Vietnam Pro') &&
      document.fonts.check('16px "Be Vietnam Pro"', 'Tổng quan tài khoản');
    const vietnameseAsset = performance.getEntriesByType('resource').some((resource) => /be-vietnam-pro-vietnamese-.*\.woff2$/.test(resource.name));
    return fontLoaded && vietnameseAsset;
  });
  expect(loadedVietnameseFont).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('dashboard-1440x900.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('account-balance')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận đăng xuất', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeVisible();
  expect(remoteResources).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('confirms a legitimate transfer, then opens history, security and reset', async ({ page }) => {
  await signIn(page);
  await restoreSeed(page);
  const note = 'Giao dịch thử qua trình duyệt';
  const { transaction } = await submitTransfer(page, 250_000, note);

  await page.getByRole('dialog', { name: 'Chuyển tiền thành công' }).getByRole('button', { name: 'Xem lịch sử' }).click();
  const history = page.getByTestId('page-history');
  await history.getByLabel('Tìm giao dịch').fill(note);
  await history.getByLabel('Loại giao dịch').selectOption('in');
  await expect(history.getByText(note, { exact: true })).toHaveCount(0);
  await history.getByLabel('Loại giao dịch').selectOption('out');
  await expect(history.getByText(note, { exact: true }).first()).toBeVisible();
  await history.getByRole('button', { name: `Xem giao dịch ${transaction.id}`, exact: true }).click();
  const transferDetails = page.getByRole('dialog', { name: 'Chi tiết giao dịch' });
  await expect(transferDetails.getByText(note, { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await navigation(page, 'Tổng quan').click();
  await expect(page.getByTestId('account-balance')).toHaveText(/9\.750\.000/);

  await navigation(page, 'Nhật ký bảo mật').click();
  const transferLog = page.getByTestId('page-logs').getByRole('row').filter({ hasText: '/api/transfers' }).first();
  await transferLog.getByRole('button', { name: /^Xem yêu cầu / }).click();
  const requestDetails = page.getByRole('dialog', { name: 'Chi tiết yêu cầu HTTP' });
  await expect(requestDetails).toContainText('/api/transfers');
  await expect(requestDetails).toContainText('201');
  await page.keyboard.press('Escape');
  await navigation(page, 'Trung tâm bảo mật').click();
  await expect(page.getByTestId('page-security')).toBeVisible();
  await page.getByRole('button', { name: 'Khôi phục dữ liệu demo', exact: true }).click();
  const resetResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/reset' && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
  expect((await resetResponse).status()).toBe(200);
  await navigation(page, 'Tổng quan').click();
  await expect(page.getByTestId('account-balance')).toHaveText(startingBalance);
  await navigation(page, 'Lịch sử giao dịch').click();
  await expect(page.getByTestId('page-history').getByText(note, { exact: true })).toHaveCount(0);
});

test('keeps both teaching scenarios separate from banking data and HTTP mutations', async ({ page }, testInfo) => {
  await signIn(page);
  await restoreSeed(page);
  const before = await bankingState(page);
  await navigation(page, 'Phòng thực hành').click();

  const lab = page.getByTestId('page-lab');
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (!['GET', 'HEAD'].includes(request.method())) mutations.push(new URL(request.url()).pathname);
  });
  await lab.getByText('Thiếu phòng vệ', { exact: true }).click();
  await lab.getByRole('button', { name: 'Chạy mô phỏng', exact: true }).click();
  const result = lab.getByTestId('simulation-result');
  await expect(result).toContainText('Giao dịch ngoài ý muốn được chấp nhận');
  await expect(lab.getByText(/9\.500\.000/).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('phong-thuc-hanh-1440x900.png') });

  await lab.getByRole('button', { name: 'Đặt lại mô phỏng', exact: true }).click();
  await lab.getByText('Có phòng vệ', { exact: true }).click();
  await lab.getByRole('button', { name: 'Chạy mô phỏng', exact: true }).click();
  await expect(result).toContainText('Yêu cầu bị từ chối');
  expect(await bankingState(page)).toEqual(before);
  expect(mutations).toEqual([]);
});

test('verifies a real diagnostic rejection, its log and untouched banking records', async ({ page }, testInfo) => {
  await signIn(page);
  await restoreSeed(page);
  const before = await bankingState(page);
  await navigation(page, 'Trung tâm bảo mật').click();

  const checkResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/security/check' && response.request().method() === 'POST');
  await page.getByTestId('page-security').getByRole('button', { name: 'Kiểm tra phòng vệ', exact: true }).click();
  const rejected = await checkResponse;
  expect(rejected.status()).toBe(403);
  const { error, requestId } = await rejected.json();
  expect(error.code).toBe('CSRF_TOKEN_MISSING');
  const check = page.getByTestId('defense-check');
  await expect(check).toContainText('HTTP 403');
  await expect(check).toContainText('Số dư và lịch sử giữ nguyên.');
  expect(await bankingState(page)).toEqual(before);

  await navigation(page, 'Nhật ký bảo mật').click();
  const logs = page.getByTestId('page-logs');
  await logs.getByLabel('Kết quả yêu cầu').selectOption('rejected');
  await logs.getByRole('button', { name: `Xem yêu cầu ${requestId}`, exact: true }).click();
  const details = page.getByRole('dialog', { name: 'Chi tiết yêu cầu HTTP' });
  await expect(details).toContainText('/api/security/check');
  await expect(details).toContainText('HTTP 403');
  await expect(details).toContainText('Thiếu token');
  await page.screenshot({ path: testInfo.outputPath('http-inspector-403-1440x900.png') });
  await page.keyboard.press('Escape');
  await submitTransfer(page, 1000, 'Giao dịch hợp lệ sau kiểm tra phòng vệ');
  await expect(page.getByRole('dialog', { name: 'Chuyển tiền thành công' })).toBeVisible();
  const after = await bankingState(page);
  expect(after.dashboard.account.balance).toBe(before.dashboard.account.balance - 1000);
  expect(after.history.transactions).toHaveLength(before.history.transactions.length + 1);
});
