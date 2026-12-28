// Author: gre
// License: MIT
// Description: A soft-edged circle opens from the center to reveal the incoming image
// Tags: circle, iris, wipe
// @param Softness of the circle's edge
uniform float smoothness; // = 0.3
// @param Open the circle; false closes it instead
uniform bool opening; // = true
// @param Point the circle opens from, or closes to: (0, 0) is the bottom left, (1, 1) the top right
uniform vec2 center; // = vec2(0.5, 0.5)

vec4 transition (vec2 uv) {
  float x = opening ? progress : 1.-progress;
  // Distance in radii of the circle that reaches the farthest corner
  // Carbon Stealth, 28.12.2026 (оригинал: gl-transitions @ 938f483816ad): мери се в пиксели (ratio), за да е кръг при всяко съотношение
  vec2 k = vec2(ratio, 1.0);
  float d = distance(center * k, uv * k) / length(max(center, 1.0 - center) * k);
  float m = smoothstep(-smoothness, 0.0, d - x*(1.+smoothness));
  return mix(getFromColor(uv), getToColor(uv), opening ? 1.-m : m);
}
