import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * Songs that are only for a private copy of the game. They live in private/, which git ignores, and are built in
 * only on request: PACK=1 npx vite build --outDir dist-private
 */
const HOME = 'private/out';
const TYPES = { mp3: 'audio/mpeg', json: 'application/json', jpg: 'image/jpeg' };
export const songs = process.env.PACK ? JSON.parse(readFileSync(`${HOME}/pack.json`, 'utf8')) : [];

export const privateSongs = () => {
  let out = '';
  return {
    name: 'private-songs',
    configResolved(c) {
      // The test server calls closeBundle too when it stops: nothing to copy then.
      out = c.command === 'build' ? c.build.outDir : '';
      if (songs.length && basename(out) === 'dist') throw new Error('dist is the public version: build private songs with --outDir dist-private');
    },
    /** A private copy can have a picture of its own, for the place where it is listed. */
    transformIndexHtml: (html) => (songs.length && out && existsSync(join(HOME, 'thumb.jpg')) ? html.replace('</title>', '</title>\n<link rel="artifact-thumbnail" href="thumb.jpg">') : html),
    configureServer(server) {
      if (!songs.length) return;
      server.middlewares.use((req, res, next) => {
        const m = /^\/(music\/[\w-]+\.(mp3|json|jpg))(?:\?|$)/.exec(req.url ?? '');
        const file = m && join(HOME, m[1]);
        if (!file || !existsSync(file)) return next();
        res.setHeader('content-type', TYPES[m[2]]);
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      if (!songs.length || !out) return;
      mkdirSync(join(out, 'music'), { recursive: true });
      if (existsSync(join(HOME, 'thumb.jpg'))) copyFileSync(join(HOME, 'thumb.jpg'), join(out, 'thumb.jpg'));
      for (const f of readdirSync(join(HOME, 'music'))) copyFileSync(join(HOME, 'music', f), join(out, 'music', f));
    },
  };
};
