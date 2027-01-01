import { availableBuilds } from './data';

describe('availableBuilds', () => {
  it('lists each distinct set of levels once, with the committed one flagged', () => {
    const builds = availableBuilds();
    const distinct = new Set(builds.map((b) => JSON.stringify(b.levels)));
    expect(distinct.size).toBe(builds.length);
    expect(builds.filter((b) => b.committed)).toHaveLength(1);
  });

  it('gives each build its own id, because the pickers find a build by id', () => {
    const ids = availableBuilds().map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
