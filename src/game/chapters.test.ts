import { chapterName } from './chapters';
import { DEFINED_CHAPTERS } from './progression';

describe('chapterName', () => {
  // A chapter without a name shows the name of the chapter before it.
  it('gives each defined chapter its own name', () => {
    const names = Array.from({ length: DEFINED_CHAPTERS }, (_, chapter) => chapterName(chapter));
    expect(new Set(names).size).toBe(DEFINED_CHAPTERS);
  });
});
