import { cp, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.join(projectRoot, 'dist');

await mkdir(distRoot, { recursive: true });

for (const file of ['index.html', 'reset-password.html', 'manifest.webmanifest', 'sw.js']) {
  await copyFile(path.join(projectRoot, file), path.join(distRoot, file));
}

for (const directory of ['css', 'assets']) {
  await cp(path.join(projectRoot, directory), path.join(distRoot, directory), { recursive: true });
}

const sourceJs = path.join(projectRoot, 'js');
const distJs = path.join(distRoot, 'js');
await cp(sourceJs, distJs, {
  recursive: true,
  filter: source => path.basename(source) !== 'supabase-config.js',
});

let copiedSupabaseConfig = false;
try {
  await copyFile(path.join(sourceJs, 'supabase-config.js'), path.join(distJs, 'supabase-config.js'));
  copiedSupabaseConfig = true;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

console.log(`Web app synchronized to dist/. Supabase config ${copiedSupabaseConfig ? 'was copied from js/' : 'was preserved from dist/'}.`);
