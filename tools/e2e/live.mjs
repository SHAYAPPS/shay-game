// Following live sound: a recording is played into the microphone.
import { fixture, ok, open } from './harness.mjs';
const wav = fixture.song('mic.wav', { from: 'afterglow', at: 45, len: 60, codec: ['-ac', '1', '-ar', '48000'] });
const { page, app, until, start, finish } = await open({ args: [`--use-file-for-fake-audio-capture=${wav}`] });
await start();
await page.click('#word-songs');
await page.waitForTimeout(300);
await page.click('#live-mic');
await until('the microphone is live', () => window.headliner.source === 'mic' && document.getElementById('now-title').textContent === 'Listening to the room');
await until('music is heard', () => window.headliner.sig.playing, null, 15000);
await until('the tempo is found', () => window.headliner.ear.confidence > 0.35 && Math.abs(window.headliner.ear.bpm - 128) < 1.5, null, 30000);
ok('the lights have cues', await app(() => window.headliner.world.runner.cue !== null));
await until('the drop is felt', () => window.headliner.ear.moment === 'peak', null, 45000);
await page.mouse.move(500, 300);
await page.click('#play');
await until('stop lets go of the microphone', () => window.headliner.source === 'songs' && window.headliner.phase === 'idle' && window.headliner.ear === null);
await finish();
