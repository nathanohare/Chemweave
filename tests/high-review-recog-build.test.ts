// Fix from the outside review (high): the web build keeps the text reader's model under the name
// Tesseract fetches it by (Make Editable reading the text of a scheme). Run without a page: the
// build settings load Vite, whose esbuild doesn't start in jsdom.

import { describe, expect, it } from 'vitest';
import { assetFileName } from '../vite.config';
import { modelFolder } from '../src/recognise/text-reader';

describe('the text reader\'s model in the web build', () => {
  it('keeps its plain name, which Tesseract fetches it by', () => {
    const pattern = assetFileName({ names: ['eng.traineddata.gz'] });
    expect(pattern).not.toContain('[hash]');
    const built = pattern.replace('[name]', 'eng.traineddata').replace('[extname]', '.gz');
    expect(modelFolder(`https://example.org/app/${built}`)).toBe('https://example.org/app');
    // the app's other files keep the stamp of their contents on the web
    expect(assetFileName({ names: ['app.css'] })).toContain('[hash]');
  });
});

