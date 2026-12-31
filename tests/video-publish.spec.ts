// @ts-check
import * as path from 'path';
import { test, expect } from '@playwright/test';
import { PLATFORMS, outboxFile } from '../scripts/video-publish';

test('each platform has its own frame size and outbox name', () => {
  const shape = Object.entries(PLATFORMS).map(([name, p]) => [
    name,
    `${p.width}x${p.height}`,
    path.basename(outboxFile('clip', name as keyof typeof PLATFORMS)),
  ]);
  expect(shape).toEqual([
    ['youtube', '1080x1920', 'clip_edited.mp4'],
    ['instagram', '1080x1920', 'clip_instagram.mp4'],
    ['linkedin', '1080x1350', 'clip_linkedin.mp4'],
  ]);
});
