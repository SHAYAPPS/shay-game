# Headliner

A stadium concert simulator that runs in the browser. Add your songs and playlists. Headliner learns each song first, then plays a whole show to it: light beams, lasers, pyro, stage screens, dancers, a singing crowd of 53,309 and a camera crew.

**[Play it in your browser](https://shayapps.github.io/shay-game/)**

![The stage during a drop, with flames, lasers and beams](docs/stage.jpg)

| | |
| --- | --- |
| ![Fireworks over the stage](docs/fireworks.jpg) | ![The crowd in falling confetti](docs/crowd.jpg) |
| ![The stadium and the city from outside](docs/skyline.jpg) | ![The show seen from the standing area](docs/floor.jpg) |

## Start it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open the address it prints and press **Start the show**. Four demo songs are included, so there is something to watch right away.

`npm run build` writes a finished copy to `dist/`. It is plain files, so any web host can serve it.

It needs a browser with WebGL 2. A computer with a real graphics card looks best. The picture quality adjusts itself to keep the show smooth.

## Play your own music

- **Songs.** Drop audio files or a whole folder anywhere on the page, or use **Set list** and **Add songs**. MP3, M4A, FLAC, WAV, OGG and Opus work in most browsers.
- **Playlists.** Make as many as you like in the set list and drag songs into order. You can also drop an M3U playlist together with its songs.
- **Live sound.** In the set list, choose **Microphone** or **Browser tab**. The show follows whatever it hears, with no song file.

Songs, playlists and everything learned about them stay in your browser. Nothing is uploaded.

Streaming apps don't hand out their audio files, so songs from there can only be followed live, with the microphone or a browser tab.

## How it learns a song

1. **It listens to the whole song before it starts.** It finds the tempo, every beat and bar, the key, how loud and busy each moment is, the sections (intro, verse, build, drop, chorus, break, outro), and where the music stops dead.
2. **It designs a show.** Each section gets a light look, colours, screen visuals and camera moves that suit it. Builds climb, the biggest pyro is saved for the biggest moments, and a section that returns looks related to the first time.
3. **It plays the show on the beat.** Kick, snare and hi-hats drive the lights on top of the plan. The crowd jumps, claps, sings and waves along.

Press **T** for a new take: the same song with a different show.

## What is in the stadium

| | |
| --- | --- |
| Moving lights | 412: 346 beams, 30 sky beams, 20 washes, 12 spots, 4 follow spots |
| Strobes and blinders | 86 and 26 |
| Lasers | Fans, sheets, tunnels, grids, scans, bursts, cages and waves |
| Pyro and effects | Flames, fireballs, sparks, CO₂, comets, waterfall, fireworks, confetti, streamers |
| Light looks | 28, in 18 colour palettes |
| Stage screens | 35 visuals, song titles, and a live camera feed on the side screens |
| Cameras | 33 moves, picked by an automatic director, or fly yourself |

## The lighting desk

![The lighting desk open over the show](docs/desk.jpg)

You can leave the show alone or play along. **Desk** has buttons for strobes, blinders, lasers, blackout and every effect, and lets you pick the colours.

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| ← → | Back or forward 5 seconds |
| P, N | Previous or next song |
| ↑ ↓ | Volume |
| M | Mute |
| 1 to 0 | Lights and effects on the desk |
| C | Next camera |
| L, K, comma | Set list, desk, settings |
| F | Full screen |
| R | Film the show to a video file |
| T | New take of this show |
| W A S D, Q E | Fly, when the camera is yours |
| Esc | Close what is open |

**Settings** has the haze, crowd noise, stadium echo, picture quality, your own name on the screens, and your own picture or video for the main screen.

> **Flashing lights.** The show has strobes and fast flashes. Turn on **Reduce flashing** in the settings if you or anyone watching is sensitive to them.

## Inside the project

| Folder | What is in it |
| --- | --- |
| `src/audio` | Playback, crowd sound, live listening, and the song analysis in `analysis/` |
| `src/show` | The light looks, the palettes, the show designer and the runner that plays the plan |
| `src/venue` | Stadium, stage, light rig, crowd and performers |
| `src/fx` | Beams, lasers, fire, sparks, confetti, fireworks |
| `src/screens` | Stage screen visuals, text and the live camera feed |
| `src/camera` | The automatic camera director |
| `src/render` | The picture pipeline: haze, bloom, exposure |
| `src/ui`, `src/app`, `src/library` | Controls, settings, and the song and playlist library |
| `tools` | Tests, and the programs that made the demo songs, crowd sound and fire |

### Tests

The song analysis is checked against music with known answers:

```bash
node tools/test-analysis.ts
```

The browser tests need [Playwright](https://playwright.dev) and [ffmpeg](https://ffmpeg.org). Give them the address the app is running at. There are four: `library`, `playback`, `controls` and `live`.

```bash
node tools/e2e/playback.mjs http://localhost:5173/
```

## Credits

The four demo songs, the crowd and the pyro sounds were made for this project by the code in `tools/compose`. The fire comes from a fluid simulation in `tools/bake-fire.py`. The 3D engine is [three.js](https://threejs.org) (MIT licence) and the typeface is Sofia Sans (SIL Open Font License).
