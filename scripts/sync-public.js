#!/usr/bin/env node
/**
 * SYNC PUBLIC - Sincronizza i file statici e Bordero nella cartella public/
 * Compatibile con Windows, Linux, macOS (Node.js nativo)
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { filterDeferredPaths, LOCAL_ONLY_CSV_PATHS } = require('./deploy-policy');
const { buildPublicDisplay } = require('./build-public-display');

const repoRoot = path.resolve(__dirname, '..');
const borderoSrc = path.join(repoRoot, 'Bordero');
const publicBordero = path.join(repoRoot, 'public', 'Bordero');

function getDeferredPaths() {
  // Deploy esplicitamente autorizzato dall'utente: pubblica anche le modifiche
  // locali non ancora committate o non allineate al branch remoto.
  if (process.env.DEPLOY_INCLUDE_LOCAL_CHANGES === 'true') return new Set();

  const deferred = new Set();
  const readPaths = (args) => {
    const output = execFileSync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return output.split(/\r?\n/).filter(Boolean).map((item) => item.replace(/\\/g, '/'));
  };

  try {
    for (const item of readPaths(['diff', '--name-only', 'HEAD', '--'])) deferred.add(item);
    for (const item of readPaths(['ls-files', '--others', '--exclude-standard'])) deferred.add(item);

    let compareRef = process.env.DEPLOY_COMPARE_REF || '';
    if (!compareRef) {
      try {
        compareRef = execFileSync('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], {
          cwd: repoRoot,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
      } catch {
        // GitHub checks out a commit in detached HEAD mode; the workflow supplies its ref.
        if (process.env.GITHUB_ACTIONS !== 'true') deferred.add('*');
      }
    }
    if (compareRef) {
      for (const item of readPaths(['diff', '--name-only', 'HEAD', compareRef, '--'])) deferred.add(item);
    }
  } catch (error) {
    if (process.env.GITHUB_ACTIONS === 'true') {
      throw new Error(
        `Impossibile determinare i file da sincronizzare per Firebase Hosting: ${error.message}`,
        { cause: error },
      );
    }
    // Locally, if Git state cannot be inspected, keep the existing public copies intact.
    deferred.add('*');
  }

  return filterDeferredPaths(deferred);
}

function copyDirRecursive(srcDir, dstDir, repoRelativeDir, deferredPaths) {
  if (!fs.existsSync(srcDir)) return;
  if (!fs.existsSync(dstDir)) {
    fs.mkdirSync(dstDir, { recursive: true });
  }

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    const repoRelativePath = `${repoRelativeDir}/${entry.name}`.replace(/\\/g, '/');

    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath, repoRelativePath, deferredPaths);
    } else if (entry.isFile()) {
      if (deferredPaths.has('*') || deferredPaths.has(repoRelativePath)) continue;
      if (repoRelativePath === 'Bordero/data/music-archive-local-config.json'
          || repoRelativePath === 'Bordero/data/video-clip-local-config.json'
          || repoRelativePath === 'Bordero/data/music-archive-index.csv') continue;
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function removeStaleFiles(srcDir, dstDir, repoRelativeDir, deferredPaths) {
  if (!fs.existsSync(dstDir)) return;
  for (const entry of fs.readdirSync(dstDir, { withFileTypes: true })) {
    const dstPath = path.join(dstDir, entry.name);
    const srcPath = path.join(srcDir, entry.name);
    const repoRelativePath = `${repoRelativeDir}/${entry.name}`.replace(/\\/g, '/');
    if (entry.isDirectory()) {
      removeStaleFiles(srcPath, dstPath, repoRelativePath, deferredPaths);
      if (!fs.existsSync(srcPath) && !deferredPaths.has('*')
          && !deferredPaths.has(repoRelativePath)
          && fs.readdirSync(dstPath).length === 0) {
        fs.rmdirSync(dstPath);
      }
    } else if (entry.isFile() && !fs.existsSync(srcPath)
        && !deferredPaths.has('*') && !deferredPaths.has(repoRelativePath)) {
      fs.rmSync(dstPath);
    }
  }
}

function syncPublic() {
  const deferredPaths = getDeferredPaths();
  if (deferredPaths.size > 0) {
    console.log(`File locali o non allineati rinviati: ${deferredPaths.size}`);
  }
  console.log('🔄 Sincronizzazione file Bordero in public/ per Firebase Hosting...');

  // Keep the deployed entry points in sync as well as the Bordero subfolders.
  // These were previously omitted, leaving older HTML pages live after deploy.
  for (const [source, destination] of [
    [path.join(repoRoot, 'index.html'), path.join(repoRoot, 'public', 'index.html')],
    [path.join(borderoSrc, 'index.html'), path.join(publicBordero, 'index.html')],
  ]) {
    const repoRelativePath = path.relative(repoRoot, source).replace(/\\/g, '/');
    if (fs.existsSync(source) && !deferredPaths.has('*') && !deferredPaths.has(repoRelativePath)) {
      fs.copyFileSync(source, destination);
      console.log(`  ✓ Copiato ${repoRelativePath} -> ${path.relative(repoRoot, destination).replace(/\\/g, '/')}`);
    }
  }

  // Publish selected USERFORM pages and their shared assets, plus PDF aliases.
  for (const [sourceRelative, destinationRelative] of [
    ['USERFORM/pages/SCRIPT-PDF.html', 'public/USERFORM/pages/SCRIPT-PDF.html'],
    ['USERFORM/pages/REGISTRO-COREOGRAFIE.html', 'public/USERFORM/pages/REGISTRO-COREOGRAFIE.html'],
    ['USERFORM/pages/COUNTDOWN.html', 'public/USERFORM/pages/COUNTDOWN.html'],
    ['USERFORM/pages/COUNTDOWN_DISPLAY.html', 'public/USERFORM/pages/COUNTDOWN_DISPLAY.html'],
    ['USERFORM/pages/REPORT.html', 'public/USERFORM/pages/REPORT.html'],
    ['USERFORM/assets/css/userform.css', 'public/USERFORM/assets/css/userform.css'],
    ['USERFORM/css/countdown.css', 'public/USERFORM/css/countdown.css'],
    ['USERFORM/js/countdown-core.js', 'public/USERFORM/js/countdown-core.js'],
    ['USERFORM/js/countdown-app.js', 'public/USERFORM/js/countdown-app.js'],
    ['USERFORM/js/report-actions.js', 'public/USERFORM/js/report-actions.js'],
    ['USERFORM/js/userform-registry.js', 'public/USERFORM/js/userform-registry.js'],
    ['USERFORM/js/userform-page.js', 'public/USERFORM/js/userform-page.js'],
    ['countdown-overlay.js', 'public/countdown-overlay.js'],
    ['pdf/pages/script-pdf-gestione.html', 'public/pdf/pages/script-pdf-gestione.html'],
    ['pdf/viewers/ScriptPDF1.html', 'public/ScriptPDF1.html'],
    ['Prova/ScriptPDF1.html', 'public/Prova/ScriptPDF1.html'],
    ['pdf/assets/scriptpdf-workbench.css', 'public/pdf/assets/scriptpdf-workbench.css'],
    ['pdf/assets/scriptpdf-workbench.js', 'public/pdf/assets/scriptpdf-workbench.js'],
  ]) {
    if (deferredPaths.has('*') || deferredPaths.has(sourceRelative) || deferredPaths.has(destinationRelative)) continue;
    const source = path.join(repoRoot, sourceRelative);
    const destination = path.join(repoRoot, destinationRelative);
    if (!fs.existsSync(source)) continue;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
    console.log(`  ✓ Copiato ${sourceRelative} -> ${destinationRelative}`);
  }

  // 1. Sotto-cartelle Bordero
  const subfolders = ['pages', 'js', 'assets', 'data'];
  for (const folder of subfolders) {
    const src = path.join(borderoSrc, folder);
    const dst = path.join(publicBordero, folder);
    copyDirRecursive(src, dst, `Bordero/${folder}`, deferredPaths);
    removeStaleFiles(src, dst, `Bordero/${folder}`, deferredPaths);
    console.log(`  ✓ Copiato Bordero/${folder} -> public/Bordero/${folder}`);
  }

  // 2. File CSV radice
  const rootCsvs = ['NextCoreo.csv', 'display.csv', 'servizio.csv'];
  for (const csv of rootCsvs) {
    const src = path.join(repoRoot, csv);
    const dst = path.join(repoRoot, 'public', csv);
    if (fs.existsSync(src) && !deferredPaths.has(csv) && !deferredPaths.has('*')) {
      fs.copyFileSync(src, dst);
      console.log(`  ✓ Copiato ${csv} -> public/${csv}`);
    }
  }

  // These per-machine settings must never be published by Firebase Hosting.
  for (const file of ['music-archive-local-config.json', 'video-clip-local-config.json']) {
    fs.rmSync(path.join(publicBordero, 'data', file), { force: true });
  }
  // The archive index contains absolute paths from the machine that generated it.
  fs.rmSync(path.join(publicBordero, 'data', 'music-archive-index.csv'), { force: true });
  for (const file of LOCAL_ONLY_CSV_PATHS) {
    fs.rmSync(path.join(repoRoot, 'public', file), { force: true });
  }

  console.log('✅ Sincronizzazione public/ completata con successo!');
  buildPublicDisplay();
}

if (require.main === module) {
  syncPublic();
}

module.exports = { syncPublic };
