/** Press RUN on the row named `name` in MAIN, and go through the confirmation as a person would (the measures are ticked by the app). */
export async function runRowNamed(page, name) {
    const row = page.locator('#narrow-list li[data-row]').filter({ hasText: name }).first();
    if ((await row.count()) === 0) return `「${name}」の行が無い`;
    const run = row.getByRole('button', { name: /^(run|start)$/i }).first();
    if ((await run.count()) === 0) return `「${name}」の行に RUN が無い`;
    await run.click();
    const dialog = page.locator('[role=dialog]').first();
    try {
        await dialog.waitFor({ timeout: 3000 });
    } catch {
        return '確認が出ない';
    }
    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
    await page.locator('[data-test="gate-run"]').click();
    await page.waitForTimeout(1200);
    return true;
}
