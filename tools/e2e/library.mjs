// Adding music: tags, covers, folders, playlists, order, removing, and what survives a reload.
import { fixture, ok, open, same, tmp } from './harness.mjs';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const one = fixture.song('one.mp3', { len: 34, art: true, codec: ['-id3v2_version', '3'], tags: { title: 'Señal de Prueba', artist: 'Tëst Artist', album: 'First' } });
const two = fixture.song('two.flac', { from: 'breaker', art: true, codec: ['-c:a', 'flac'], tags: { title: 'שיר בדיקה', artist: 'Flac Person' } });
const three = fixture.song('three.ogg', { from: 'neon-avenue', codec: ['-c:a', 'libvorbis'], tags: { title: 'Ogg Song', artist: 'Vorbis' } });
const four = fixture.song('four.opus', { from: 'hold-the-light', codec: ['-c:a', 'libopus'], tags: { title: 'Opus Song' } });
const five = fixture.song('zero.m4a', { from: 'neon-avenue', art: true, codec: ['-c:a', 'aac'], tags: { title: 'AAC Song', artist: 'Apple' } });
fixture.song('Road Trip/02 track.mp3', { at: 20, codec: ['-id3v2_version', '4'], tags: { title: 'In A Folder', artist: 'Folder Artist' } });
fixture.song('Road Trip/The Wavs - Untagged Song (Official Audio).wav', { from: 'breaker', at: 0, len: 25 });
mkdirSync(join(tmp, 'Road Trip'), { recursive: true });
copyFileSync(fixture.cover(), join(tmp, 'Road Trip', 'cover.jpg'));
const list = fixture.text('friday.m3u8', '#EXTM3U\n#EXTINF:30,x\nmusic\\three.ogg\nC:/x/two.flac\nnot%20here.mp3\n');
const noise = fixture.noise('broken.mp3');

const { page, app, until, ready, finish } = await open();
const titles = () => app(() => [...document.querySelectorAll('#songs .song b')].map((e) => e.textContent));
const lists = () => app(() => window.headliner.library.lists.map((l) => [l.name, l.tracks.length]));

// From the start screen, adding songs starts the show with them.
await page.setInputFiles('#song-files', [one, two, three, four, five]);
await until('songs are added', () => window.headliner.library.lists.some((l) => l.tracks.length === 5));
await until('the first added song is played', () => window.headliner.phase === 'playing' && window.headliner.track.title === 'Opus Song');
const t = await app(() => [...window.headliner.library.tracks.values()].filter((q) => !q.id.startsWith('demo')).map((q) => [q.title, q.artist, q.album, !!q.art, !!q.colours, Math.round(q.duration)]).sort((a, b) => a[0].localeCompare(b[0])));
const by = (n) => t.find((q) => q[0] === n);
ok('MP3 tags and cover', by('Señal de Prueba')?.slice(1, 5).join() === 'Tëst Artist,First,true,true', by('Señal de Prueba'));
ok('FLAC tags and cover, right-to-left title', by('שיר בדיקה')?.slice(1, 5).join() === 'Flac Person,,true,true', by('שיר בדיקה'));
ok('Ogg tags', by('Ogg Song')?.[1] === 'Vorbis', by('Ogg Song'));
ok('Opus tags, no invented artist', by('Opus Song')?.[1] === '', by('Opus Song'));
ok('M4A tags and cover', by('AAC Song')?.slice(1, 4).join() === 'Apple,,true', by('AAC Song'));
ok('lengths are measured', by('Señal de Prueba')?.[5] === 34 && by('Ogg Song')?.[5] === 30);
same('in the order of the file names', await titles(), ['Opus Song', 'Señal de Prueba', 'Ogg Song', 'שיר בדיקה', 'AAC Song']);

// The same file again is not a new song.
await page.setInputFiles('#song-files', [one]);
await page.waitForTimeout(700);
same('adding a song twice keeps one', (await titles()).length, 5);

// A folder becomes a playlist.
await page.setInputFiles('#song-folder', join(tmp, 'Road Trip'));
await until('the folder is a playlist', () => window.headliner.library.lists.some((l) => l.name === 'Road Trip' && l.tracks.length === 2));
await until('and it is shown', () => document.querySelector('#which-list').selectedOptions[0].textContent === 'Road Trip' && document.querySelectorAll('#songs .song').length === 2);
same('names come from tags or the file name', (await titles()).sort(), ['In A Folder', 'Untagged Song']);
ok('the cover beside the songs is used', await app(() => [...window.headliner.library.tracks.values()].find((q) => q.title === 'Untagged Song').art instanceof Blob));
same('artist from the file name', await app(() => [...window.headliner.library.tracks.values()].find((q) => q.title === 'Untagged Song').artist), 'The Wavs');

// An M3U file becomes a playlist of songs that are already here.
await page.setInputFiles('#song-files', [list]);
await until('M3U playlists are matched to songs', () => window.headliner.library.lists.some((l) => l.name === 'friday' && l.tracks.length === 2));
await until('in the order of the M3U', () => [...document.querySelectorAll('#songs .song b')].map((e) => e.textContent).join() === 'Ogg Song,שיר בדיקה');

// New playlist, add, rename.
await page.click('#list-more');
await page.click('.menu button:has-text("New playlist")');
await page.fill('dialog input', 'Late set');
await page.click('dialog button:has-text("Create")');
await until('a new playlist is shown', () => document.querySelector('#which-list').selectedOptions[0].textContent === 'Late set' && document.querySelector('#songs').hidden);
await page.selectOption('#which-list', { label: 'My songs' });
await page.click('#songs li:nth-child(1) .ic:last-child');
await page.click('.menu button:has-text("Add to Late set")');
await page.click('#songs li:nth-child(4) .ic:last-child');
await page.click('.menu button:has-text("Add to Late set")');
await page.selectOption('#which-list', { label: 'Late set' });
same('songs can be put in it', await titles(), ['Opus Song', 'שיר בדיקה']);
await page.click('#list-more');
await page.click('.menu button:has-text("Rename")');
await page.fill('dialog input', 'Closing set');
await page.keyboard.press('Enter');
await until('it can be renamed', () => document.querySelector('#which-list').selectedOptions[0].textContent === 'Closing set');

// Order: by keyboard, then by dragging.
await page.selectOption('#which-list', { label: 'My songs' });
const before = await titles();
await page.focus('#songs li:nth-child(1) .grip');
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowDown');
same('arrow keys move a song', await titles(), [before[1], before[2], before[0], before[3], before[4]]);
await page.locator('#songs li:nth-child(5) .grip').scrollIntoViewIfNeeded();
const g = await page.locator('#songs li:nth-child(5) .grip').boundingBox();
const box = await page.locator('#songs').boundingBox();
await page.mouse.move(g.x + 10, g.y + 20);
await page.mouse.down();
await page.mouse.move(g.x + 10, g.y - 60, { steps: 4 });
await page.mouse.move(g.x + 10, box.y + 8, { steps: 6 });
await page.waitForFunction(() => document.getElementById('songs').scrollTop === 0);
await page.waitForTimeout(120);
await page.mouse.up();
same('dragging moves a song', await titles(), [before[4], before[1], before[2], before[0], before[3]]);

// Remove with undo.
await page.click('#songs li:nth-child(2) .ic:last-child');
await page.click('.menu button:has-text("Remove")');
await page.waitForTimeout(150);
same('a song can be removed', (await titles()).length, 4);
await page.click('.toast button:has-text("Undo")');
await page.waitForTimeout(150);
same('and brought back where it was', await titles(), [before[4], before[1], before[2], before[0], before[3]]);

// Delete a playlist.
await page.selectOption('#which-list', { label: 'Closing set' });
await page.click('#list-more');
await page.click('.menu button:has-text("Delete playlist")');
await page.waitForTimeout(200);
same('a playlist can be deleted', (await lists()).map((l) => l[0]), ['House band', 'My songs', 'Road Trip', 'friday']);

// Files that are not music.
await page.setInputFiles('#song-files', [noise]);
await page.waitForTimeout(900);
await app(() => void window.headliner.play([...window.headliner.library.tracks.values()].find((q) => q.file === 'broken.mp3').id, 'mine'));
await until('a broken file is explained and skipped', () => [...document.querySelectorAll('.toast')].some((e) => /cannot open “broken”/.test(e.textContent)));

// Everything is still there after a reload.
const order = await app(() => window.headliner.library.list('mine').tracks);
await page.waitForTimeout(500);
await page.reload();
await ready();
same('playlists survive a reload', (await lists()).map((l) => l[0]), ['House band', 'My songs', 'Road Trip', 'friday']);
same('so does the order', await app(() => window.headliner.library.list('mine').tracks), order);
ok('so does what was learned', await app(() => [...window.headliner.library.tracks.values()].filter((q) => q.learned).length > 0));
await app(() => void window.headliner.play([...window.headliner.library.tracks.values()].find((q) => q.title === 'Ogg Song').id, 'mine'));
await page.click('#begin').catch(() => {});
await until('stored songs still play', () => window.headliner.phase === 'playing' && window.headliner.position > 0.3);
await finish([/decode|EncodingError|Unable to decode/i]);
