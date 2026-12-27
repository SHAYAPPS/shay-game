# Headliner

A concert game that runs in the browser. Go on tour: play the lights, the lasers and the fire by hand, on the beat, and work your way up from a small cellar club to a sold-out stadium. Or make your own show for any song: plan the lights on a timeline, or start them by hand. Or lean back and watch. Headliner learns every song you add, then plays a whole show to it: light beams, lasers, pyro, stage screens, dancers, a singing crowd of 53,309 and a camera crew.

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

Open the address it prints. **Go on tour** starts the game, **Free show** plays a show to watch and to change as you like. Four demo songs are included, so there is something to play right away.

`npm run build` writes a finished copy to `dist/`. It is plain files, so any web host can serve it.

It needs a browser with WebGL 2. A computer with a real graphics card looks best. The picture quality adjusts itself to keep the show smooth.

## Go on tour

![Playing the lights by hand in an arena](docs/play.jpg)

You start in a cellar with room for 180 people. Fourteen dates later, if the crowd likes you, 53,309 of them fill the stadium in your home town.

| Key | On your desk |
| --- | --- |
| F | Beams |
| J | Strobes |
| K | Lasers, once you own some |
| D | Pyro, once you own some |
| Space | The big moments, and Showtime |

On a phone or tablet you tap the buttons.

- **Hit the beat.** The notes come from the song itself: its drums, its melody, its builds and drops. Hold the long ones. Every hit moves the real lights, and 50 in a row makes everything count four times.
- **Win the crowd.** The better you play, the louder it gets. When the crowd boils over, press Space for **Showtime** and double points.
- **Earn stars, fans and money.** Each song ends with up to five stars. Good nights bring new fans, and fans open bigger rooms: clubs, theatres, festivals, arenas, stadiums.
- **Load the truck.** Money buys 22 pieces of gear, from a mirror ball to fire, sky beams and a drone show. You see all of it on stage.
- **Put your set together.** Every song in the game can go in, also your own. Most crowds hope for something: a fast one, a slow one, a real drop, a song to sing along to.
- **Mix like a DJ.** The songs of one show run into each other. They blend on the beat when their speeds fit, and change with one hard cut when they don't. The set list says which it will be.

Easy, Normal and Hard can be changed before every show. To play a single song for points, choose **Game** in the free show.

| | |
| --- | --- |
| ![The tour poster and tonight's set at a festival](docs/tour.jpg) | ![The newspaper on the morning after a show](docs/review.jpg) |

## Make your own show

Put a song on in the free show and decide for yourself what happens on stage. There are two ways, and they go together.

### Plan it

![A song on the timeline, with its lights, colours, lasers and fire](docs/plan.jpg)

Choose **Plan**. The song lies in front of you with rows for lights, colours, lasers and flashes, fire and confetti, and the screens.

- **Drag an effect onto the song.** Everything on the shelf is ready-made: 28 looks for the whole rig, 18 sets of colours or your own three, lasers, strobes, flames, fireworks, confetti, pictures and your own words for the big screens. It snaps to the bars and beats of the song. The stage above shows it at once, also while the music is paused.
- **Take advice.** Headliner has listened to the song, so it recommends something for every part. Take all of it and change what you like, or pick single pieces.
- **Drop a whole moment.** A big drop, a build-up, phones up, a grand finale: 16 scenes with several effects that belong together, in time with the song.

Your show is saved by itself and plays whenever the song comes on. The automatic show is still there if you want it back.

### Play it by hand

![The light desk with pads for lights, colours, lasers and fire](docs/hand.jpg)

Choose **By hand** and nothing happens until you press it. Every look, laser, flash and flame has a pad and a key, and every set of colours a pad. Tap a look or a laser for on and off, or hold it for as long as you like. Hold a flame and it goes off on every beat. If you prefer, the show runs underneath and you only add to it.

What you play is written down on the way. Keep it, and it becomes a plan you can go on polishing.

## Play your own music

- **Songs.** Drop audio files or a whole folder anywhere on the page, or use **Set list** and **Add songs**. MP3, M4A, FLAC, WAV, OGG and Opus work in most browsers.
- **Playlists.** Make as many as you like in the set list and drag songs into order. You can also drop an M3U playlist together with its songs.
- **Live sound.** In the set list, choose **Microphone** or **Browser tab**. The show follows whatever it hears, with no song file.

Songs, playlists, your tour and everything learned about them stay in your browser. Nothing is uploaded.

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

The free show also plays in a club, a theatre, at a festival and in an arena. Pick the venue in the settings.

## Keys

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| ← → | Back or forward 5 seconds |
| P, N | Previous or next song |
| ↑ ↓ | Volume |
| M | Mute |
| 1 to 0 | Strobe, blinders, lasers, white, dark, and effects on top of the show |
| E, K | Plan the lights, play them by hand |
| C | Next camera |
| L, comma | Set list, settings |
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
| `src/game` | The tour, the notes to play, scoring and gear |
| `src/audio` | Playback, mixing one song into the next, crowd sound, live listening, and the song analysis in `analysis/` |
| `src/show` | The light looks, the palettes, the show designer, the clips of somebody's own show, and the runner that plays the plan |
| `src/venue` | The five venues, stage, light rig, crowd and performers |
| `src/fx` | Beams, lasers, fire, sparks, confetti, fireworks |
| `src/screens` | Stage screen visuals, text and the live camera feed |
| `src/camera` | The automatic camera director |
| `src/render` | The picture pipeline: haze, bloom, exposure |
| `src/ui`, `src/app`, `src/library` | Controls, the timeline and the light desk, the screens of the tour, settings, and the library of songs, playlists and own shows |
| `tools` | Tests, and the programs that made the demo songs, crowd sound and fire |

### Tests

The song analysis is checked against music with known answers. The rules of planning and the ready-made moments have tests of their own:

```bash
node tools/test-analysis.ts
```

```bash
node tools/test-own.mjs
```

```bash
node tools/test-moments.mjs
```

The browser tests need [Playwright](https://playwright.dev) and [ffmpeg](https://ffmpeg.org). Give them the address the app is running at. There are eleven: `library`, `playback`, `controls`, `live`, `tour`, `mix`, `kept`, `studio`, `plan`, `hand` and `together`.

```bash
node tools/e2e/playback.mjs http://localhost:5173/
```

### Songs with a hand-made show

`node tools/pack.ts` learns the demo songs beforehand and writes the result beside the recordings, so their shows start at once.

The same tool makes a private copy with songs that may not be shared. List them in `private/songs.ts`, with notes on where the drops are and what should happen when, then:

```bash
node tools/pack.ts private path/to/recordings
```

```bash
PACK=1 npx vite build --outDir dist-private
```

Git ignores both folders, and a normal build never contains those songs.

## Credits

The four demo songs, the crowd and the pyro sounds were made for this project by the code in `tools/compose`. The fire comes from a fluid simulation in `tools/bake-fire.py`. The 3D engine is [three.js](https://threejs.org) (MIT licence) and the typeface is Sofia Sans (SIL Open Font License).
