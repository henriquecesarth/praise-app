import { expect, test } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';
import { clickMoreAction } from './chord-screens';
import { measureChordOverlap, OVERLAP_CONTENT } from './chord-overlap';

// Chords over a lyric never overlap in the PDF sheet (the box html2pdf turns into the PDF), a word is never split, and
// nothing is drawn past the right edge of the sheet: in every key of the transposition, at the normal and the largest
// size, with long chords. Same rule as the reader: the following chord moves right with a minimum space, the lyric stays.
const CHORD = {
  id: 'pdf-overlap',
  title: 'Cifra com acordes longos',
  original_key: 'G',
  created_at: '2026-12-29',
  updated_at: '2026-12-29',
  content: OVERLAP_CONTENT,
};

for (const [label, increases] of [['normal size', 0], ['largest size', 11]] as const) {
  test(`PDF sheet (${label}): chords never overlap, words are never split, in every key`, async ({ page }, info) => {
    test.setTimeout(600_000);
    await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
    await installMockApi(page);
    await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [CHORD] }) }));
    await page.goto('/cifras');
    await page.getByText(CHORD.title).first().click();
    await expect(page.getByTestId('dedicated-chord-reader')).toBeVisible();

    const failures: string[] = [];
    for (let semitones = 0; semitones < 12; semitones++) {
      if (semitones > 0) await page.getByRole('button', { name: 'Transpor um semitom acima' }).click();
      await clickMoreAction(page, 'Exportar PDF');
      await page.waitForFunction(() => typeof (window as unknown as { html2pdf?: unknown }).html2pdf === 'function');
      if (semitones === 0) {
        for (let i = 0; i < increases; i++) await page.getByRole('button', { name: 'Aumentar tamanho da letra no PDF' }).click();
      }
      await page.getByRole('button', { name: 'Gerar e visualizar PDF' }).click();
      await expect(page.getByRole('button', { name: 'Baixar PDF' })).toBeEnabled({ timeout: 90_000 });
      const { chords, problems } = await measureChordOverlap(page, '#printable-sheet-pdf', true);
      expect(chords, 'the sheet has chords').toBeGreaterThan(20);
      failures.push(...problems.map(problem => `+${semitones}: ${problem}`));
      const dir = process.env.PDF_SHOT_DIR;
      if (dir && (semitones === 0 || semitones === 5)) {
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByRole('button', { name: 'Baixar PDF' }).click()]);
        await download.saveAs(`${dir}/overlap-${label.replace(' ', '-')}-tom${semitones}.pdf`);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('pdf-preview-dialog')).toBeHidden();
    }
    expect(failures, failures.slice(0, 12).join('\n')).toEqual([]);
  });
}
