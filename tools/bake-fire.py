"""
Offline fluid simulation for the stage pyro. Solves a turbulent gas jet in 3D and renders each
moment from the side, giving the sprite sheets in src/assets. Only needed to re-bake them.

  pip install numba numpy pillow
  python3 tools/bake-fire.py sim jet1 OUT      # one of: jet1 jet2 ball co2
  python3 tools/bake-fire.py pack OUT src/assets
"""
import sys
import time
import numpy as np
from numba import njit, prange

NX, NY, NZ = 96, 256, 96
H = 0.04

CASES = {
    #          fps, frames, seconds of gas, speed m/s, nozzle radius, buoyancy, burn/s, swell, confinement, seed
    'jet1': dict(fps=32, frames=32, gas=0.30, v=58.0, r=0.150, buoy=46, burn=4.4, swell=9.0, conf=0.36, seed=1),
    'jet2': dict(fps=32, frames=32, gas=0.42, v=50.0, r=0.165, buoy=46, burn=4.6, swell=8.0, conf=0.38, seed=5),
    'ball': dict(fps=32, frames=32, gas=0.17, v=26.0, r=0.36, buoy=52, burn=2.5, swell=11.0, conf=0.36, seed=9),
    'co2': dict(fps=26, frames=48, gas=0.62, v=58.0, r=0.125, buoy=-2.2, burn=0.0, swell=0.0, conf=0.34, seed=3),
}


@njit(parallel=True, fastmath=True, cache=False)
def advect(out, f, u, v, w, dt, back):
    s = dt / H * back
    for i in prange(NX):
        for j in range(NY):
            for k in range(NZ):
                # Midpoint back-trace.
                x = i - 0.5 * s * u[i, j, k]
                y = j - 0.5 * s * v[i, j, k]
                z = k - 0.5 * s * w[i, j, k]
                x = min(max(x, 0.0), NX - 1.001); y = min(max(y, 0.0), NY - 1.001); z = min(max(z, 0.0), NZ - 1.001)
                a, b, c = int(x), int(y), int(z)
                fx, fy, fz = x - a, y - b, z - c
                um = tri(u, a, b, c, fx, fy, fz); vm = tri(v, a, b, c, fx, fy, fz); wm = tri(w, a, b, c, fx, fy, fz)
                x = i - s * um; y = j - s * vm; z = k - s * wm
                x = min(max(x, 0.0), NX - 1.001); y = min(max(y, 0.0), NY - 1.001); z = min(max(z, 0.0), NZ - 1.001)
                a, b, c = int(x), int(y), int(z)
                out[i, j, k] = tri(f, a, b, c, x - a, y - b, z - c)


@njit(inline='always', fastmath=True)
def tri(f, a, b, c, x, y, z):
    return (((f[a, b, c] * (1 - x) + f[a + 1, b, c] * x) * (1 - y) + (f[a, b + 1, c] * (1 - x) + f[a + 1, b + 1, c] * x) * y) * (1 - z)
            + ((f[a, b, c + 1] * (1 - x) + f[a + 1, b, c + 1] * x) * (1 - y) + (f[a, b + 1, c + 1] * (1 - x) + f[a + 1, b + 1, c + 1] * x) * y) * z)


@njit(parallel=True, fastmath=True)
def correct(out, f, fwd, back, keep):
    """MacCormack correction, limited so it never invents new extremes."""
    for i in prange(1, NX - 1):
        for j in range(1, NY - 1):
            for k in range(1, NZ - 1):
                v = fwd[i, j, k] + 0.5 * keep * (f[i, j, k] - back[i, j, k])
                lo = 1e9; hi = -1e9
                for a in (-1, 0, 1):
                    for b in (-1, 0, 1):
                        q = fwd[i + a, j + b, k]; lo = min(lo, q); hi = max(hi, q)
                        q = fwd[i, j + a, k + b]; lo = min(lo, q); hi = max(hi, q)
                out[i, j, k] = min(max(v, lo), hi)


@njit(parallel=True, fastmath=True)
def confine(u, v, w, eps, dt):
    ox = np.zeros_like(u); oy = np.zeros_like(u); oz = np.zeros_like(u); m = np.zeros_like(u)
    s = 0.5 / H
    for i in prange(1, NX - 1):
        for j in range(1, NY - 1):
            for k in range(1, NZ - 1):
                a = (w[i, j + 1, k] - w[i, j - 1, k] - v[i, j, k + 1] + v[i, j, k - 1]) * s
                b = (u[i, j, k + 1] - u[i, j, k - 1] - w[i + 1, j, k] + w[i - 1, j, k]) * s
                c = (v[i + 1, j, k] - v[i - 1, j, k] - u[i, j + 1, k] + u[i, j - 1, k]) * s
                ox[i, j, k] = a; oy[i, j, k] = b; oz[i, j, k] = c
                m[i, j, k] = np.sqrt(a * a + b * b + c * c)
    for i in prange(2, NX - 2):
        for j in range(2, NY - 2):
            for k in range(2, NZ - 2):
                gx = m[i + 1, j, k] - m[i - 1, j, k]; gy = m[i, j + 1, k] - m[i, j - 1, k]; gz = m[i, j, k + 1] - m[i, j, k - 1]
                l = np.sqrt(gx * gx + gy * gy + gz * gz) + 1e-3
                gx /= l; gy /= l; gz /= l
                e = eps * H * dt
                # Two flavours of swirl at once keep both the curls and the fine breakup.
                u[i, j, k] += e * (gy * oz[i, j, k] - gz * oy[i, j, k])
                v[i, j, k] += e * (gz * ox[i, j, k] - gx * oz[i, j, k])
                w[i, j, k] += e * (gx * oy[i, j, k] - gy * ox[i, j, k])


@njit(parallel=True, fastmath=True)
def react(T, F, v, S, dt, burn, buoy, cold):
    for i in prange(NX):
        for j in range(NY):
            for k in range(NZ):
                f = F[i, j, k]; t = T[i, j, k]
                if cold:
                    v[i, j, k] += dt * buoy * t
                    T[i, j, k] = t * (1 - dt * 0.75) - dt * 0.015 if t > 0.004 else 0.0
                    S[i, j, k] = 0.0
                    continue
                b = min(f, dt * burn * (f ** 0.55)) if f > 0.0005 else 0.0
                F[i, j, k] = f - b
                t = t + b * 3.4
                # Hot gas radiates its heat away; thin wisps die first.
                t -= dt * (1.05 * t * t * t * 2.2 + 0.95 * t + 0.10)
                t = min(max(t, 0.0), 1.35)
                T[i, j, k] = t
                S[i, j, k] = b / dt
                v[i, j, k] += dt * buoy * t


@njit(parallel=True, fastmath=True)
def divergence(d, u, v, w, S, swell):
    s = 0.5 / H
    for i in prange(NX):
        for j in range(NY):
            for k in range(NZ):
                if i < 1 or j < 1 or k < 1 or i > NX - 2 or j > NY - 2 or k > NZ - 2:
                    d[i, j, k] = 0.0
                else:
                    d[i, j, k] = (u[i + 1, j, k] - u[i - 1, j, k] + v[i, j + 1, k] - v[i, j - 1, k] + w[i, j, k + 1] - w[i, j, k - 1]) * s - swell * S[i, j, k]


@njit(parallel=True, fastmath=True)
def subtract(p, u, v, w):
    s = 0.5 / H
    for i in prange(1, NX - 1):
        for j in range(1, NY - 1):
            for k in range(1, NZ - 1):
                u[i, j, k] -= (p[i + 1, j, k] - p[i - 1, j, k]) * s
                v[i, j, k] -= (p[i, j + 1, k] - p[i, j - 1, k]) * s
                w[i, j, k] -= (p[i, j, k + 1] - p[i, j, k - 1]) * s


@njit(parallel=True, fastmath=True)
def edges(u, v, w, T, F):
    for i in prange(NX):
        for j in range(NY):
            for k in range(NZ):
                d = min(i, NX - 1 - i, k, NZ - 1 - k, NY - 1 - j)
                if d < 6:
                    q = 0.80 + 0.2 * d / 6
                    u[i, j, k] *= q; v[i, j, k] *= q; w[i, j, k] *= q; T[i, j, k] *= q; F[i, j, k] *= q


@njit(parallel=True, fastmath=True)
def shoot(T, cold):
    """Look through the volume from the side. Dense fire hides what is behind it, so its surface shows."""
    out = np.zeros((NX, NY), np.float32)
    for i in prange(NX):
        for j in range(NY):
            tr = 1.0; s = 0.0
            for k in range(NZ):
                t = T[i, j, k]
                if t < 0.02:
                    continue
                if cold:
                    a = 1 - np.exp(-t * H * 5.2)
                    # Lit a little more from the near side and above for shape.
                    n = t - T[i, min(j + 3, NY - 1), k]
                    s += tr * a * (0.72 + 0.28 * min(max(n * 3.0, -1.0), 1.0))
                    tr *= 1 - a
                else:
                    e = max(t - 0.12, 0.0)
                    a = 1 - np.exp(-e * H * 13.0)
                    s += tr * a * (e ** 2.1) * 1.75
                    tr *= 1 - a * 0.85
            out[i, j] = s
    return out


def sim(name, outdir):
    c = CASES[name]
    cold = name == 'co2'
    rng = np.random.default_rng(c['seed'])
    f32 = np.float32
    z = lambda: np.zeros((NX, NY, NZ), f32)
    u, v, w, T, F, S = z(), z(), z(), z(), z(), z()
    a, b, d = z(), z(), z()
    # Pressure solve in Fourier space, using the same central differences as the divergence.
    kx = np.sin(2 * np.pi * np.fft.fftfreq(NX))[:, None, None]
    ky = np.sin(2 * np.pi * np.fft.fftfreq(NY))[None, :, None]
    kz = np.sin(2 * np.pi * np.fft.rfftfreq(NZ))[None, None, :]
    k2 = (kx * kx + ky * ky + kz * kz) / (H * H)
    inv = np.where(k2 > 1e-3, -1.0 / np.maximum(k2, 1e-3), 0).astype(f32)
    sub = 5
    dt = 1.0 / (c['fps'] * sub)
    gx, gz = np.meshgrid((np.arange(NX) - NX / 2 + 0.5) * H, (np.arange(NZ) - NZ / 2 + 0.5) * H, indexing='ij')
    frames = []
    t = 0.0
    t0 = time.time()
    ph = rng.uniform(0, 6.28, 12)
    for fr in range(c['frames']):
        for _ in range(sub):
            on = min(1.0, t / 0.02) * (1.0 if t < c['gas'] else max(0.0, 1 - (t - c['gas']) / 0.05))
            if on > 0:
                # The nozzle wobbles, which is what breaks the column up.
                ox = 0.035 * np.sin(t * 71 + ph[0]) + 0.025 * np.sin(t * 143 + ph[1])
                oz = 0.035 * np.sin(t * 83 + ph[2]) + 0.025 * np.sin(t * 131 + ph[3])
                r = np.sqrt((gx - ox) ** 2 + (gz - oz) ** 2)
                m = np.clip((c['r'] - r) / (0.6 * H) + 0.5, 0, 1).astype(f32) * on
                for j in range(2, 7):
                    n = rng.normal(0, 1, (NX, NZ)).astype(f32)
                    v[:, j] = v[:, j] * (1 - m) + m * (c['v'] * (1 + 0.10 * n))
                    u[:, j] = u[:, j] * (1 - m) + m * (c['v'] * (0.10 * rng.normal(0, 1, (NX, NZ)).astype(f32) + 1.2 * ox))
                    w[:, j] = w[:, j] * (1 - m) + m * (c['v'] * (0.10 * rng.normal(0, 1, (NX, NZ)).astype(f32) + 1.2 * oz))
                    if cold:
                        T[:, j] = np.maximum(T[:, j], m)
                    else:
                        F[:, j] = np.maximum(F[:, j], m)
                        T[:, j] = np.maximum(T[:, j], m * 0.62)
            react(T, F, v, S, dt, c['burn'], c['buoy'], cold)
            confine(u, v, w, c['conf'] * 60, dt)
            divergence(d, u, v, w, S, c['swell'] * 0.1)
            p = np.fft.irfftn(np.fft.rfftn(d) * inv, s=d.shape, axes=(0, 1, 2)).astype(f32)
            subtract(p, u, v, w)
            v[:, 0:2] = np.maximum(v[:, 0:2], 0)
            nu, nv, nw = z(), z(), z()
            advect(nu, u, u, v, w, dt, 1.0); advect(nv, v, u, v, w, dt, 1.0); advect(nw, w, u, v, w, dt, 1.0)
            for f in ([T] if cold else [T, F]):
                advect(a, f, u, v, w, dt, 1.0)
                advect(b, a, u, v, w, dt, -1.0)
                g = a.copy()
                correct(g, f, a, b, 1.0)
                f[:] = np.maximum(g, 0)
            u, v, w = nu, nv, nw
            edges(u, v, w, T, F)
            t += dt
        frames.append(shoot(T, cold))
        if fr % 8 == 7:
            print(name, fr + 1, f'{time.time() - t0:.0f}s', 'max', float(T.max()), 'top m', float(np.max(np.where(T.max((0, 2)) > 0.2)[0], initial=0) * H), flush=True)
    np.save(f'{outdir}/{name}.npy', np.stack(frames))


def pack(src, dst):
    from PIL import Image
    def tile(names, cols, gain, name, q):
        fr = np.concatenate([np.load(f'{src}/{n}.npy') for n in names])
        rows = (len(fr) + cols - 1) // cols
        img = np.zeros((rows * NY, cols * NX), np.uint8)
        for i, f in enumerate(fr):
            r, c = divmod(i, cols)
            f = np.concatenate([f[:, 8:], np.zeros((NX, 8), f.dtype)], 1)
            e = np.sqrt(np.clip(f * gain, 0, 1))
            # Fade the frame edges so sprites never show a hard border.
            ex = np.clip(np.minimum(np.arange(NX), NX - 1 - np.arange(NX)) / 7, 0, 1)[:, None]
            ey = np.clip((NY - 1 - np.arange(NY)) / 14, 0, 1)[None, :]
            img[r * NY:(r + 1) * NY, c * NX:(c + 1) * NX] = np.flipud((e * ex * ey * 255).astype(np.uint8).T)
        Image.fromarray(img, 'L').save(f'{dst}/{name}', quality=q, method=6)
        print(name, img.shape)
    tile(['jet1', 'jet2', 'ball'], 16, 0.62, 'fire.webp', 72)
    tile(['co2'], 16, 1.0, 'co2.webp', 66)


if __name__ == '__main__':
    if sys.argv[1] == 'sim':
        sim(sys.argv[2], sys.argv[3])
    else:
        pack(sys.argv[2], sys.argv[3])
