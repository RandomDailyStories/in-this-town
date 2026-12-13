// What differs between a Windows PC and the cloud (GitHub Actions, Linux): which ffmpeg and
// Chrome to run, where the voice models are cached, and which font files the captions use.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The cloud sets FFMPEG_PATH to the system ffmpeg, which has the rubberband filter for the voice pitch.
export const FFMPEG = process.env.FFMPEG_PATH || ffmpegStatic;

export const CHROME = process.env.CHROME_PATH
  || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');

// Keep the Kokoro and Whisper models outside node_modules, so the cloud can cache them between runs.
export async function useModelCache() {
  if (!process.env.HF_CACHE_DIR) return;
  const { env } = await import('@huggingface/transformers');
  env.cacheDir = process.env.HF_CACHE_DIR;
}

// Windows uses its own fonts; everywhere else the open-licence look-alikes that
// ci/get-fonts.sh downloads into fonts/ (USE_OPEN_FONTS=1 forces those on Windows too).
const windows = process.platform === 'win32' && !process.env.USE_OPEN_FONTS;
export const FONT_FILES = {
  'CapFont.ttf': windows ? 'C:/Windows/Fonts/ariblk.ttf' : path.join(ROOT, 'fonts', 'ArchivoBlack-Regular.ttf'),
  'CapSans.ttf': windows ? 'C:/Windows/Fonts/seguibl.ttf' : path.join(ROOT, 'fonts', 'Lato-Black.ttf'),
  'Hand.ttf': windows ? 'C:/Windows/Fonts/Inkfree.ttf' : path.join(ROOT, 'fonts', 'PatrickHand-Regular.ttf'),
};
