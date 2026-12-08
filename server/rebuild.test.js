// How a master save regenerates the maps (docs/master-maps.md), as the web server runs it.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join, basename } from 'path';
import { tmpdir } from 'os';
import { execFileSync } from 'child_process';
import { runRebuild } from './worldsApi.js';

function hasPython() {
  try { execFileSync(process.env.WORLDEDITOR_PYTHON || 'python3', ['--version']); return true; } catch { return false; }
}

describe('runRebuild', () => {
  let root, worlds;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'we-project-'));
    worlds = join(root, 'worlds');
    mkdirSync(join(worlds, 'w', 'master', 'maps'), { recursive: true });
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  const pipeline = (name, script) => {
    writeFileSync(join(worlds, 'w', 'master', 'maps', 'mapbuild.json'), JSON.stringify({ name, scenePrefix: 'W' }));
    mkdirSync(join(worlds, '_mapbuild'), { recursive: true });
    writeFileSync(join(worlds, '_mapbuild', 'update_maps.py'), script);
  };

  it('reports a world without a mapbuild.json as not run, not failed', async () => {
    const r = await runRebuild(worlds, 'w', 'w.json');
    expect(r).toMatchObject({ ran: false, ok: true, code: null });
    expect(r.log).toMatch(/no map pipeline/);
  });

  it('runs nothing for a master the pipeline does not build from', async () => {
    pipeline('Wld', 'import sys\nsys.exit(1)\n');
    const r = await runRebuild(worlds, 'w', 'Wld_old.json');
    expect(r).toMatchObject({ ran: false, ok: true });
    expect(r.log).toContain('Wld.json, Wld_inside.json, Wld_dungeons.json');
  });

  it.runIf(hasPython())('runs worlds/_mapbuild/update_maps.py <world> from the project root for each pipeline master', async () => {
    pipeline('Wld', 'import os, sys\nprint(os.path.basename(os.getcwd()), *sys.argv[1:])\n');
    for (const file of ['Wld.json', 'Wld_inside.json', 'Wld_dungeons.json']) {
      const r = await runRebuild(worlds, 'w', file);
      expect(r).toMatchObject({ ran: true, ok: true, code: 0 });
      expect(r.log.trim()).toBe(`${basename(root)} w`);
    }
  });

  it.runIf(hasPython())('reports a failed run with its output', async () => {
    pipeline('Wld', 'import sys\nprint("stage")\nprint("boom", file=sys.stderr)\nsys.exit(3)\n');
    const r = await runRebuild(worlds, 'w', 'Wld_inside.json');
    expect(r).toMatchObject({ ran: true, ok: false, code: 3 });
    expect(r.log).toContain('stage');
    expect(r.log).toContain('boom');
  });
});
