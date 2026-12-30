// Exercise the actual GDScript adapter in a temporary, game-free project.
import { spawnSync } from 'node:child_process';
import { workshopFeatures } from '../tools/build.mjs';
import { cp, copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { godot: { type: 'string' }, core: { type: 'string' } } });
if (!values.godot) throw new Error('Expected --godot <executable>');

const core = values.core
  ? resolve(values.core)
  : fileURLToPath(new URL('../stagehand/', import.meta.url));
const { buildStagehand } = await import(pathToFileURL(join(core, 'tools/restrict.mjs')));

for (const restricted of [false, true]) {
  const project = await mkdtemp(join(tmpdir(), 'sts2-stagehand-registration-'));
  try {
    await writeFile(
      join(project, 'project.godot'),
      `config_version=5\n[application]\nconfig/name="Stagehand Registration Fixture"\nconfig/use_custom_user_dir=true\nconfig/custom_user_dir_name="stagehand-tests/${basename(project)}"\n`,
    );
    await copyFile(new URL('../mod/sts2.gd', import.meta.url), join(project, 'sts2.gd'));
    await copyFile(new URL('./registration.gd', import.meta.url), join(project, 'registration.gd'));
    const output = join(project, 'stagehand');
    if (restricted) await buildStagehand({ output, features: workshopFeatures });
    else
      await cp(join(core, 'addons/stagehand'), output, {
        recursive: true,
      });
    const child = spawnSync(
      values.godot,
      ['--headless', '--path', project, '--script', 'registration.gd'],
      { encoding: 'utf8', timeout: 30_000 },
    );
    if (child.error) throw child.error;

    process.stdout.write(child.stdout);
    process.stderr.write(child.stderr);
    if (
      child.status !== 0 ||
      !child.stdout.includes('StS registration:') ||
      child.stderr.includes('ERROR:')
    )
      throw new Error('Registration failed');
  } finally {
    await rm(project, { recursive: true, force: true });
    const data =
      process.platform === 'darwin'
        ? join(homedir(), 'Library/Application Support')
        : process.platform === 'win32'
          ? process.env.APPDATA
          : (process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share'));
    if (data)
      await rm(join(data, 'stagehand-tests', basename(project)), { recursive: true, force: true });
  }
}
