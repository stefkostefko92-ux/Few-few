// Low-discrepancy sample points for the photo accumulation (sub-pixel camera jitter and positions
// across the key light's softbox), so few frames already cover the pixel and the light evenly.

function radicalInverse(i, base) {
  let f = 1;
  let r = 0;
  let n = i;
  while (n > 0) {
    f /= base;
    r += f * (n % base);
    n = Math.floor(n / base);
  }
  return r;
}

// i ≥ 1; returns a point in [0, 1)².
export const halton = (i, bx = 2, by = 3) => [radicalInverse(i, bx), radicalInverse(i, by)];

// R2 sequence (plastic number): both of its axes stay evenly spread at any length, so a cast shadow
// built from few light positions fades without the stripes an uneven sequence leaves in it.
export const r2 = (i) => [(0.5 + i * 0.7548776662466927) % 1, (0.5 + i * 0.5698402909980532) % 1];
