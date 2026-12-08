const IS_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let convertFileSrc;
let basePath = '';
let worldsPath = '';

const _ready = IS_TAURI
  ? import('@tauri-apps/api/core').then(async (core) => {
      convertFileSrc = core.convertFileSrc;
      const paths = await core.invoke('get_paths');
      basePath = paths.baseDir;
      worldsPath = paths.worldsDir;
    })
  : Promise.resolve();

export function assetsReady() { return _ready; }

export function assetUrl(pathOrUrl) {
  if (!IS_TAURI || !convertFileSrc) return pathOrUrl;
  if (!pathOrUrl) return pathOrUrl;

  // Character sprites live in _base/characters/, not _base/tileset/characters/ (the web server maps these too).
  if (/^\/tileset\/characters\/(sprites|trainer)\//.test(pathOrUrl)) {
    return convertFileSrc(basePath + pathOrUrl.replace('/tileset/characters/', '/characters/'));
  }
  if (pathOrUrl.startsWith('/tileset/') || pathOrUrl.startsWith('/assets/') || pathOrUrl.startsWith('/pokemon/') || pathOrUrl.startsWith('/characters/')) {
    return convertFileSrc(basePath + pathOrUrl);
  }
  if (pathOrUrl.startsWith('/worlds-assets/')) {
    const rest = pathOrUrl.replace('/worlds-assets/', '');
    return convertFileSrc(worldsPath + '/' + rest);
  }
  if (pathOrUrl.startsWith('/')) {
    return convertFileSrc(pathOrUrl);
  }
  return pathOrUrl;
}

export { IS_TAURI };
