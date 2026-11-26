import {
  createRoom,
  editorText,
  eventually,
  expect,
  openRoom,
  replaceCode,
  test,
} from './fixtures.js';

/**
 * Two people in one room, end to end: sign-up, creating a room, joining with an invite link,
 * editing the same file, project files, running code in the sandbox, drawing, and a role change.
 */
test.describe.configure({ mode: 'serial' });

let roomId = '';

test('the owner creates a room from the dashboard', async ({ owner }) => {
  const { page } = owner;
  await page.goto('/rooms');
  await expect(page).toHaveTitle('Rooms · SyncLab');
  await page.getByRole('button', { name: 'New room' }).first().click();
  await page.getByLabel('Room name').fill('E2E pair room');
  await page.getByRole('button', { name: 'Create room' }).click();
  await page.waitForURL(/\/rooms\/[0-9a-f-]{36}$/);
  roomId = page.url().split('/').pop() ?? '';
  await expect(page).toHaveTitle('E2E pair room · SyncLab');
  await expect(page.getByTestId('open-file-path')).toHaveText('main.py');
  await expect.poll(() => editorText(page)).toContain('Hello, {name}!');
});

test('a guest joins with the invite link and both appear in the room', async ({ owner, guest }) => {
  const room = await owner.api<{ inviteCode: string }>('GET', `/api/rooms/${roomId}`);
  await guest.page.goto(`/join/${room.inviteCode}`);
  await expect(guest.page.getByText('E2E pair room')).toBeVisible();
  await guest.page.getByRole('button', { name: 'Join room' }).click();
  await guest.page.waitForURL(`**/rooms/${roomId}`);
  await openRoom(guest.page, roomId);
  // Presence: each sees the other in the avatar stack.
  await expect(owner.page.getByLabel(/Grace E2E/).first()).toBeAttached();
  await expect(guest.page.getByLabel(/Ada E2E/).first()).toBeAttached();
});

test('both edit the same file and see each other’s changes live', async ({ owner, guest }) => {
  await replaceCode(owner.page, 'print("from the owner")');
  await eventually(async () => (await editorText(guest.page)).includes('from the owner'));

  await guest.page.locator('.monaco-editor .view-lines').click();
  await guest.page.keyboard.press('ControlOrMeta+End');
  await guest.page.keyboard.insertText('\nprint("from the guest")');
  await eventually(async () => (await editorText(owner.page)).includes('from the guest'));
  expect(await editorText(owner.page)).toBe('print("from the owner")\nprint("from the guest")');
});

test('a new project file reaches the guest, and a run that imports it shows output to both', async ({
  owner,
  guest,
}) => {
  const files = owner.page.getByRole('navigation', { name: 'Project files' });
  await files.getByRole('button', { name: 'New file' }).click();
  await owner.page.getByRole('textbox', { name: 'File name' }).fill('helper.py');
  await owner.page.keyboard.press('Enter');
  await expect(owner.page.getByTestId('open-file-path')).toHaveText('helper.py');
  await replaceCode(owner.page, 'def greet(name):\n    return "hi " + name');

  await expect(guest.page.locator('button[data-file-path="helper.py"]')).toBeVisible();

  await owner.page.locator('button[data-file-path="main.py"]').click();
  await expect(owner.page.getByTestId('open-file-path')).toHaveText('main.py');
  await replaceCode(owner.page, 'from helper import greet\nprint(greet(input()))');
  const console = owner.page.getByRole('region', { name: 'Console' });
  await console.getByRole('tab', { name: 'Input' }).click();
  await console.getByRole('textbox', { name: 'Program input (stdin)' }).fill('team');
  await owner.page.getByRole('button', { name: 'Run' }).click();

  for (const page of [owner.page, guest.page]) {
    const pane = page.getByRole('region', { name: 'Console' });
    await expect(pane.getByText('hi team')).toBeVisible({ timeout: 60_000 });
    await expect(pane.getByText('Success').first()).toBeVisible();
  }
});

test('a rectangle drawn by the owner appears on the guest’s whiteboard', async ({
  owner,
  guest,
}) => {
  const snapshot = () =>
    guest.page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="whiteboard"] canvas');
      return canvas?.toDataURL() ?? '';
    });
  await expect(guest.page.getByTestId('whiteboard')).toBeVisible();
  const before = await snapshot();

  const board = owner.page.getByTestId('whiteboard');
  await board.click({ position: { x: 40, y: 200 } });
  await owner.page.keyboard.press('r');
  const box = await board.boundingBox();
  if (!box) throw new Error('no whiteboard');
  await owner.page.mouse.move(box.x + 160, box.y + 180);
  await owner.page.mouse.down();
  await owner.page.mouse.move(box.x + 300, box.y + 260, { steps: 8 });
  await owner.page.mouse.up();

  await eventually(async () => (await snapshot()) !== before);
});

test('when the owner makes the guest a viewer, the guest can no longer change anything', async ({
  owner,
  guest,
}) => {
  await owner.api('PATCH', `/api/rooms/${roomId}/members/${guest.id}`, { role: 'viewer' });
  await expect(guest.page.getByText('You are viewing this room')).toBeVisible();
  await expect(guest.page.getByRole('button', { name: 'Run' })).toHaveCount(0);
  await expect(
    guest.page.getByRole('navigation', { name: 'Project files' }).getByRole('button', {
      name: 'New file',
    }),
  ).toHaveCount(0);

  const ownerText = await editorText(owner.page);
  await guest.page.locator('.monaco-editor .view-lines').click();
  await guest.page.keyboard.insertText('# viewer was here');
  await guest.page.waitForTimeout(1500);
  expect(await editorText(owner.page)).toBe(ownerText);
  expect(await editorText(guest.page)).not.toContain('viewer was here');
});

test('in a one-file room, switching language swaps in the template and back again', async ({
  owner,
}) => {
  const room = await createRoom(owner, 'E2E language room');
  const { page } = owner;
  await openRoom(page, room.id);
  await replaceCode(page, 'print("my python")');

  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'Java', exact: true }).click();
  await expect(page.getByTestId('open-file-path')).toHaveText('Main.java');
  await expect.poll(() => editorText(page)).toContain('public class Main');

  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'Python', exact: true }).click();
  await expect(page.getByTestId('open-file-path')).toHaveText('main.py');
  await expect.poll(() => editorText(page)).toBe('print("my python")');
});
