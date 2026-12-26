# Fit the Wall: a camera game for 1 or 2 players

Walls come towards you with a body-shaped hole in them. Copy the shape with your body before the wall hits you. The camera sees you, your own room is the background, and every wall comes faster than the last one.

## [Play it in your browser](https://mmegaaaa.github.io/fit-the-wall/)

Works on computers and phones. Allow the camera, step back and raise both hands.

## Run it on your own computer

You need Python 3, a camera and internet (the body tracking and the 3D library load online).

1. Click **Code**, then **Download ZIP**, and unzip it.
2. Open Terminal in the unzipped folder and run:

```
bash "Play Fit the Wall.command"
```

The game opens at `http://localhost:8777`. On Windows, run `python -m http.server 8777` in the folder and open that address yourself.

## Run it on a phone from your computer

```
bash "Play on Phone.command"
```

Scan the code with a phone on the same Wi-Fi. The phone shows a certificate warning the first time, because your computer made the certificate itself. The browser link above has no warning.

## How to play

- Stand 2 to 3 metres back with light on your front, then hold both hands up to start.
- No room to step back? Keep both hands up for 3 seconds to play with your upper body only.
- **1 player:** 3 hearts. A coin round comes after every 5 walls, and 6 coins give a lost heart back.
- **2 players:** 12 walls, most points wins. Coin rounds come after walls 4 and 8.
- Keys: P pause, M sound, F full screen.

Your video stays on your device.

## Files

- `poses.js`: the shapes and how a fit is judged
- `tracker.js`: camera and body tracking (MediaPipe)
- `game.js`: walls, coins, scores and screens (Three.js)
- `sound.js`: sounds and voice, all made in code
- `phone-server.py`, `phone.html`: play on a phone over Wi-Fi

For testing, add to the address: `?sim=1` pretend players, `?phone=1` phone layout, `?sim=1&size=720x960` upright phone camera, `?video=file.mp4` a video as the camera, `?model=lite` lighter tracking, `?slow=1.5` slower walls.
