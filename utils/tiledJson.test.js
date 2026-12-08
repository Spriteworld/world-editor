import { readFileSync, existsSync, readdirSync } from 'fs';
import { resolve } from 'path';
import { fileLayout, formatMapJson } from './tiledJson.js';

const WORLDS = resolve(__dirname, '../worlds');

describe('formatMapJson', () => {
  it('writes Tiled\'s layout', () => {
    const map = {
      width: 2, height: 2,
      layers: [{ type: 'tilelayer', data: [1, 2, 3, 4], name: 'floor' }],
      tilesets: [],
      props: { b: {}, a: 0.15 },
    };
    expect(formatMapJson(map)).toBe([
      '{ "height":2,',
      ' "layers":[',
      '        {',
      '         "data":[1, 2,',
      '            3, 4],',
      '         "name":"floor",',
      '         "type":"tilelayer"',
      '        }],',
      ' "props":',
      '    {',
      '     "a":0.15,',
      '     "b":',
      '        {',
      '',
      '        }',
      '    },',
      ' "tilesets":[],',
      ' "width":2',
      '}',
    ].join('\n'));
  });

  it('separates array items with ", " and starts every width-th item on a new line', () => {
    const map = { width: 2, objects: [{ id: 1 }, { id: 2 }, { id: 3 }] };
    expect(formatMapJson(map)).toBe([
      '{ "objects":[',
      '        {',
      '         "id":1',
      '        }, ',
      '        {',
      '         "id":2',
      '        },',
      '    ',
      '        {',
      '         "id":3',
      '        }],',
      ' "width":2',
      '}',
    ].join('\n'));
  });

  it('sorts keys as Tiled does, integer keys included', () => {
    expect(formatMapJson({ b: 1, 10: 'x', 2: 'y', a: { Z: 1, _: 2, a: 3 } })).toBe(
      '{ "10":"x",\n "2":"y",\n "a":\n    {\n     "Z":1,\n     "_":2,\n     "a":3\n    },\n "b":1\n}');
  });

  it('escapes slashes, control characters and non-ASCII', () => {
    expect(formatMapJson({ s: 'a/b "POKéMON…"\n\t\\' })).toBe('{ "s":"a\\/b \\"POK\\u00e9MON\\u2026\\"\\n\\t\\\\"\n}');
  });

  it('keeps the file\'s line endings', () => {
    expect(fileLayout('{ "a":1\r\n}')).toEqual({ eol: '\r\n', finalNewline: false });
    expect(fileLayout('{ "a":1\n}\n')).toEqual({ eol: '\n', finalNewline: true });
    expect(formatMapJson({ a: 1, b: {} }, { eol: '\r\n', finalNewline: true })).toBe(
      '{ "a":1,\r\n "b":\r\n    {\r\n\r\n    }\r\n}\r\n');
  });

  // A master Tiled saved, saved again unchanged, must not change a byte.
  const masters = existsSync(WORLDS)
    ? readdirSync(WORLDS).flatMap(w => {
      const dir = resolve(WORLDS, w, 'master/maps');
      return existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')).map(f => resolve(dir, f)) : [];
    }).filter(f => readFileSync(f, 'utf8').startsWith('{ "compressionlevel":'))
    : [];
  it.each(masters)('saves %s back byte for byte', file => {
    const text = readFileSync(file, 'utf8');
    expect(formatMapJson(JSON.parse(text), fileLayout(text)) === text).toBe(true);
  });
});
