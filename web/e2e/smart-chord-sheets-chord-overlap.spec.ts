import { expect, test } from '@playwright/test';
import { installMockApi, mockSong, seedAuthenticatedSession } from './mock-api';
import { openAa } from './chord-screens';
import { measureChordOverlap, OVERLAP_CONTENT } from './chord-overlap';

// The same rule on the other two sheets: the reading sheet (reader, also what is printed from it) and the rehearsal sheet
// (song page). Two chords never touch, a word is never split, in every key, at the normal and the largest size.
const CHORD = { id: 'sheet-overlap', title: 'Cifra com acordes longos', original_key: 'G', created_at: '2026-12-29', updated_at: '2026-12-29', content: OVERLAP_CONTENT };
const SONG = { ...mockSong, id: 'song-1', title: 'Graça Infinita', artist: 'Equipe Local', original_key: 'G' };
const SONG_CHORD = { ...CHORD, id: 'sc-ensaio', user_id: 'user-1', artist_id: 'artist-1', song_id: 'song-1' };

for (const [label, increases] of [['normal size', 0], ['largest size', 11]] as const) {
  test(`reading sheet (${label}): chords never overlap and words are never split, in every key`, async ({ page }, info) => {
    test.setTimeout(300_000);
    await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
    await installMockApi(page);
    await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [CHORD] }) }));
    await page.goto('/cifras');
    await page.getByText(CHORD.title).first().click();
    await expect(page.getByTestId('dedicated-chord-reader')).toBeVisible();
    if (increases > 0) {
      await openAa(page);
      for (let i = 0; i < increases; i++) await page.getByRole('button', { name: 'Aumentar tamanho da fonte' }).click();
      await page.keyboard.press('Escape');
    }
    const failures: string[] = [];
    for (let semitones = 0; semitones < 12; semitones++) {
      if (semitones > 0) await page.getByRole('button', { name: 'Transpor um semitom acima' }).click();
      await page.waitForTimeout(150);
      const { chords, problems } = await measureChordOverlap(page, '[data-testid="dedicated-chord-reader"]', false);
      expect(chords, 'the sheet has chords').toBeGreaterThan(20);
      failures.push(...problems.map(problem => `+${semitones}: ${problem}`));
    }
    expect(failures, failures.slice(0, 12).join('\n')).toEqual([]);
  });
}

test('rehearsal sheet (song page): chords never overlap and words are never split, in every key', async ({ page }, info) => {
  test.setTimeout(300_000);
  await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await installMockApi(page);
  await page.route('**/api/v1/**/songs/song-1', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: SONG }) }));
  await page.route('**/api/v1/**/songs*', route => {
    if (route.request().url().includes('/my-smart-chords') || route.request().url().endsWith('/songs/song-1')) return route.fallback();
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [SONG], total: 1 }) });
  });
  await page.route(/\/(my-smart-chords|smart-chords)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [SONG_CHORD] }) }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/repertorio/song-1');
  await expect(page.getByTestId('song-detail-chord-sheet')).toBeVisible();
  const failures: string[] = [];
  for (let semitones = 0; semitones < 12; semitones++) {
    if (semitones > 0) await page.getByRole('button', { name: '+1 Semitom' }).click();
    await page.waitForTimeout(150);
    const { chords, problems } = await measureChordOverlap(page, '[data-testid="song-detail-chord-sheet"]', false);
    expect(chords, 'the sheet has chords').toBeGreaterThan(20);
    failures.push(...problems.map(problem => `+${semitones}: ${problem}`));
  }
  expect(failures, failures.slice(0, 12).join('\n')).toEqual([]);
});
