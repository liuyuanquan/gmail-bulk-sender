import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

declare global {
  // eslint-disable-next-line no-var
  var __gmailBrowser: Browser | undefined;
}

type AttachmentInput = string | { path: string; name?: string };

type SendEmailInput = {
  remoteDebuggingUrl: string;
  to: string;
  subject: string;
  body: string;
  bodyMode?: 'text' | 'html';
  attachmentPaths?: AttachmentInput[];
};

async function getConnectedBrowser(remoteDebuggingUrl: string) {
  if (global.__gmailBrowser?.isConnected()) return global.__gmailBrowser;
  global.__gmailBrowser = undefined;
  const browser = await chromium.connectOverCDP(remoteDebuggingUrl);
  global.__gmailBrowser = browser;
  return browser;
}

async function ensureGmailPage(browser: Browser) {
  const context = browser.contexts()[0] ?? (await browser.newContext());
  const existing = context.pages().find((page) => page.url().includes('mail.google.com'));
  const page = existing ?? context.pages()[0] ?? (await context.newPage());
  if (!page.url().includes('mail.google.com')) {
    await page.goto('https://mail.google.com/', { waitUntil: 'domcontentloaded' });
  }
  await page.bringToFront();
  return page;
}

async function waitForComposePage(page: Page) {
  const composeButton = page
    .locator('div[role="button"], button')
    .filter({ hasText: /Compose|写信|撰写/ })
    .first();
  await composeButton.waitFor({ state: 'visible', timeout: 30000 });
  await composeButton.click();

  const toInput = page.locator('textarea[name="to"], input[aria-label*="To"], input[aria-label*="收件人"], textarea[aria-label*="To"], textarea[aria-label*="收件人"]');
  await toInput.first().waitFor({ state: 'visible', timeout: 30000 });
  return page;
}

async function fillRecipient(page: Page, to: string) {
  const toInput = page.locator('textarea[name="to"], input[aria-label*="To"], input[aria-label*="收件人"], textarea[aria-label*="To"], textarea[aria-label*="收件人"]');
  const input = toInput.first();
  await input.fill(to);
  await input.press('Enter').catch(() => undefined);
}

function htmlToPlainText(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>(\s*)/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

async function getActiveEditor(dialog: ReturnType<Page['locator']>) {
  const editor = dialog
    .locator([
      'div[aria-label*="Message Body"][contenteditable="true"]',
      'div[aria-label*="邮件正文"][contenteditable="true"]',
      'div[g_editable="true"][contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
    ].join(', '))
    .first();
  await editor.waitFor({ state: 'visible', timeout: 30000 });
  return editor;
}

async function clearComposeDraft(page: Page) {
  const dialog = page.locator('div[role="dialog"]').last();
  if (!(await dialog.count())) return;
  const discardButton = dialog.locator('div[role="button"][aria-label*="Discard draft"], div[role="button"][aria-label*="丢弃草稿"], div[role="button"][data-tooltip*="Discard draft"], div[role="button"][data-tooltip*="丢弃草稿"]').first();
  if (await discardButton.count()) {
    await discardButton.click({ timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    return;
  }
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+D' : 'Control+Shift+D').catch(() => undefined);
  await page.waitForTimeout(1500);
}

async function pasteHtmlIntoEditor(page: Page, html: string, plainText: string) {
  const context = page.context();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://mail.google.com' }).catch(() => undefined);
  await page.evaluate(async ({ htmlValue, textValue }) => {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return;
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([htmlValue], { type: 'text/html' }),
        'text/plain': new Blob([textValue], { type: 'text/plain' }),
      }),
    ]);
  }, { htmlValue: html, textValue: plainText }).catch(() => undefined);
}

async function writeBodyWithPaste(page: Page, html: string, mode: 'text' | 'html') {
  const dialog = page.locator('div[role="dialog"]').last();
  await dialog.waitFor({ state: 'visible', timeout: 30000 });
  const editor = await getActiveEditor(dialog);
  await editor.click({ timeout: 10000 });

  if (mode === 'html') {
    const plainText = htmlToPlainText(html);
    await pasteHtmlIntoEditor(page, html, plainText);

    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(`${mod}+A`).catch(() => undefined);
    await page.keyboard.press(`${mod}+V`).catch(() => undefined);
    await page.waitForTimeout(800);

    let state = await editor.evaluate((element) => {
      const text = (element.textContent ?? '').replace(/\u200B/g, '').trim();
      const markup = element.innerHTML || '';
      return {
        filled: text.length > 0 || markup.length > 0,
        rawSourceVisible: text.includes('<div') || text.includes('<p') || text.includes('<span') || text.includes('</'),
        html: markup,
        text,
      };
    });

    if (state.rawSourceVisible || !state.filled) {
      await editor.click();
      await page.keyboard.press(`${mod}+A`).catch(() => undefined);
      await page.keyboard.insertText(plainText || htmlToPlainText(html));
      await page.waitForTimeout(400);
      state = await editor.evaluate((element) => {
        const text = (element.textContent ?? '').replace(/\u200B/g, '').trim();
        const markup = element.innerHTML || '';
        return {
          filled: text.length > 0 || markup.length > 0,
          rawSourceVisible: text.includes('<div') || text.includes('<p') || text.includes('<span') || text.includes('</'),
          html: markup,
          text,
        };
      });
    }

    if (!state.filled || state.rawSourceVisible) {
      throw new Error('Gmail 正文写入失败或被当作源码，准备清草稿重试');
    }
    return;
  }

  await editor.fill(html);
}

async function fillBody(page: Page, html: string, mode: 'text' | 'html') {
  const dialog = page.locator('div[role="dialog"]').last();
  await dialog.waitFor({ state: 'visible', timeout: 30000 });
  await writeBodyWithPaste(page, html, mode);
}

async function waitForAttachmentsUploaded(page: Page, attachmentPaths: AttachmentInput[]) {
  if (attachmentPaths.length === 0) return;

  const fileNames = attachmentPaths.map((item) => typeof item === 'string' ? item.split(/[\\/]/).pop() : item.name || item.path.split(/[\\/]/).pop()).filter(Boolean) as string[];
  const dialog = page.locator('div[role="dialog"]').last();
  const startedAt = Date.now();
  const timeoutMs = Math.max(90000, attachmentPaths.length * 45000);

  // 等待 Gmail 把附件真正挂到草稿上，再允许发送。
  await page.waitForTimeout(1200);

  while (Date.now() - startedAt < timeoutMs) {
    const state = await dialog.evaluate((element, names) => {
      const root = element as HTMLElement;
      const text = root.innerText || root.textContent || '';
      const lowerText = text.toLowerCase();
      const progressCount = root.querySelectorAll('[role="progressbar"]').length;
      const hasUploadingText = /uploading|attaching|scanning|正在上传|上传中|正在附加|正在扫描/.test(lowerText);
      const hasFailedText = /failed|失败|virus|blocked|无法上传|upload error/.test(lowerText);
      const matchedNames = names.filter((name) => text.includes(name));
      const sendButton = root.querySelector('div[aria-label*="Send"][role="button"], div[aria-label*="发送"][role="button"]') as HTMLElement | null;
      const sendDisabled = sendButton?.getAttribute('aria-disabled') === 'true' || sendButton?.className.includes('T-I-Js-Gs');

      return {
        text: text.slice(0, 1000),
        progressCount,
        hasUploadingText,
        hasFailedText,
        matchedCount: matchedNames.length,
        sendDisabled,
      };
    }, fileNames);

    if (state.hasFailedText) {
      throw new Error('Gmail 附件上传失败或被拦截，请检查附件格式/大小');
    }

    const allNamesVisible = state.matchedCount >= fileNames.length;
    const noUploadProgress = state.progressCount === 0 && !state.hasUploadingText;
    // 文件名出现、没有进度条/上传提示、Send 可用，就认为附件已上传完成。不要把 Gmail 已完成附件块的 class 当成进度。
    if (allNamesVisible && noUploadProgress && !state.sendDisabled) {
      await page.waitForTimeout(1000);
      return;
    }

    await page.waitForTimeout(800);
  }

  throw new Error(`等待 Gmail 附件上传完成超时，请检查附件是否过大或网络是否正常（附件数：${attachmentPaths.length}）`);
}

async function waitUntilMessageSent(page: Page) {
  const sentToast = page.locator('text=/Message sent|邮件已发送|已发送/').first();
  await Promise.race([
    sentToast.waitFor({ state: 'visible', timeout: 15000 }),
    page.waitForTimeout(15000).then(() => {
      throw new Error('点击发送后未检测到 Gmail 已发送提示，请检查 Gmail 页面是否有收件人/附件/权限错误提示');
    }),
  ]);
}

export async function sendGmailMessage(input: SendEmailInput) {
  const browser = await getConnectedBrowser(input.remoteDebuggingUrl);
  const page = await ensureGmailPage(browser);
  await waitForComposePage(page);

  await fillRecipient(page, input.to);

  const dialog = page.locator('div[role="dialog"]').last();
  await dialog.waitFor({ state: 'visible', timeout: 30000 });
  const subjectInput = dialog.locator('input[name="subjectbox"], input[placeholder="Subject"], input[aria-label*="Subject"], input[aria-label*="主题"]');
  await subjectInput.first().waitFor({ state: 'visible', timeout: 30000 });
  await subjectInput.first().fill(input.subject);

  try {
    await fillBody(page, input.body, input.bodyMode === 'html' ? 'html' : 'text');
  } catch (error) {
    await clearComposeDraft(page);
    await waitForComposePage(page);
    await fillRecipient(page, input.to);
    const retryDialog = page.locator('div[role="dialog"]').last();
    await retryDialog.waitFor({ state: 'visible', timeout: 30000 });
    const retrySubjectInput = retryDialog.locator('input[name="subjectbox"], input[placeholder="Subject"], input[aria-label*="Subject"], input[aria-label*="主题"]');
    await retrySubjectInput.first().waitFor({ state: 'visible', timeout: 30000 });
    await retrySubjectInput.first().fill(input.subject);
    await fillBody(page, input.body, input.bodyMode === 'html' ? 'html' : 'text');
  }

  const activeDialog = page.locator('div[role="dialog"]').last();

  if (input.attachmentPaths?.length) {
    const fileInput = activeDialog.locator('input[type="file"][name="Filedata"], input[type="file"]').first();
    const files = await Promise.all(input.attachmentPaths.map(async (item) => {
      const filePath = typeof item === 'string' ? item : item.path;
      const fileName = typeof item === 'string' ? path.basename(item) : item.name || path.basename(item.path) || 'attachment';
      return {
        name: fileName,
        mimeType: 'application/octet-stream',
        buffer: await readFile(filePath),
      };
    }));
    await fileInput.setInputFiles(files);
    await waitForAttachmentsUploaded(page, input.attachmentPaths);
  }

  const sendButton = activeDialog.locator('div[aria-label*="Send"][role="button"], div[aria-label*="发送"][role="button"], div[role="button"]:has-text("Send"), div[role="button"]:has-text("发送")').first();
  await sendButton.waitFor({ state: 'visible', timeout: 30000 });
  await sendButton.click({ timeout: 10000 }).catch(async () => {
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
  });

  await waitUntilMessageSent(page);
  return { ok: true };
}
