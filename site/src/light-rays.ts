// Copyright (c) 2025 Spell UI. Adapted from the light rays shader.
// SPDX-License-Identifier: MIT. Full notice: site/SPELL-UI-LICENSE.txt

const RAY_INTENSITY = 13;
const RAY_COUNT = 32;
const RAY_REACH = 16;
const RAY_POSITION = 50;
const RAY_SPEED = 10;
const RAY_Y_POSITION_1 = -0.4;
const RAY_Y_POSITION_2 = -0.5;

const VERTEX_SHADER = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_resolution;
uniform vec3 u_color;
uniform float u_time;
uniform float u_intensity;
uniform float u_rays;
uniform float u_reach;
uniform vec2 u_rayPos1;
uniform vec2 u_rayPos2;

float rayStrength(vec2 raySource, vec2 rayRefDirection, vec2 coord, float seedA, float seedB, float speed) {
    vec2 sourceToCoord = coord - raySource;
    float cosAngle = dot(normalize(sourceToCoord), rayRefDirection);
    float diagonal = length(u_resolution);

    return clamp(
        (.45 + 0.15 * sin(cosAngle * seedA + u_time * speed)) +
        (0.3 + 0.2 * cos(-cosAngle * seedB + u_time * speed)),
        u_reach, 1.0) *
        clamp((diagonal - length(sourceToCoord)) / diagonal, u_reach, 1.0);
}

void main() {
    vec2 coord = vec2(gl_FragCoord.x, u_resolution.y - gl_FragCoord.y);
    float speed = u_rays * 10.0;

    vec2 rayPos1 = u_rayPos1;
    vec2 rayRefDir1 = normalize(vec2(1.0, -0.116));
    float raySeedA1 = 36.2214 * speed;
    float raySeedB1 = 21.11349 * speed;
    float raySpeed1 = 1.5 * speed;

    vec2 rayPos2 = u_rayPos2;
    vec2 rayRefDir2 = normalize(vec2(1.0, 0.241));
    float raySeedA2 = 22.39910 * speed;
    float raySeedB2 = 18.0234 * speed;
    float raySpeed2 = 1.1 * speed;

    float strength1 = rayStrength(rayPos1, rayRefDir1, coord, raySeedA1, raySeedB1, raySpeed1);
    float strength2 = rayStrength(rayPos2, rayRefDir2, coord, raySeedA2, raySeedB2, raySpeed2);

    float brightness = 1.0 * u_reach - (coord.y / u_resolution.y);
    float attenuation = clamp(brightness + (0.5 + u_intensity), 0.0, 1.0);

    float alpha = (strength1 + strength2 * (1.0 - strength1)) * attenuation;
    gl_FragColor = vec4(u_color * alpha, alpha);
}
`;

function mapRange(
  value: number,
  fromLow: number,
  fromHigh: number,
  toLow: number,
  toHigh: number,
): number {
  const percentage = (value - fromLow) / (fromHigh - fromLow);
  return toLow + percentage * (toHigh - toLow);
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

export function mountLightRays(canvas: HTMLCanvasElement): void {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
  });
  if (!gl) {
    canvas.remove();
    return;
  }

  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) {
    canvas.remove();
    return;
  }

  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    canvas.remove();
    return;
  }

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);

  const swatch = document.createElement("canvas");
  swatch.width = 1;
  swatch.height = 1;
  const paint = swatch.getContext("2d");
  if (!paint) return;
  paint.fillStyle = getComputedStyle(canvas).color;
  paint.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = paint.getImageData(0, 0, 1, 1).data;
  gl.uniform3f(gl.getUniformLocation(program, "u_color"), red / 255, green / 255, blue / 255);

  const resolution = gl.getUniformLocation(program, "u_resolution");
  const time = gl.getUniformLocation(program, "u_time");
  const intensity = gl.getUniformLocation(program, "u_intensity");
  const rays = gl.getUniformLocation(program, "u_rays");
  const reach = gl.getUniformLocation(program, "u_reach");
  const rayPos1 = gl.getUniformLocation(program, "u_rayPos1");
  const rayPos2 = gl.getUniformLocation(program, "u_rayPos2");

  gl.uniform1f(intensity, mapRange(RAY_INTENSITY, 0, 100, 0, 0.5));
  gl.uniform1f(rays, mapRange(RAY_COUNT, 0, 100, 0, 0.3));
  gl.uniform1f(reach, mapRange(RAY_REACH, 0, 100, 0, 0.5));

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let elapsed = 0;
  let last = 0;

  const resize = () => {
    const ratio = window.devicePixelRatio;
    const width = Math.max(1, Math.floor(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.floor(canvas.clientHeight * ratio));
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(resolution, width, height);
    gl.uniform2f(rayPos1, (RAY_POSITION / 100) * width, RAY_Y_POSITION_1 * height);
    gl.uniform2f(rayPos2, (RAY_POSITION / 100 + 0.02) * width, RAY_Y_POSITION_2 * height);
  };

  const draw = (now: number) => {
    resize();
    const delta = last === 0 ? 0 : now - last;
    last = now;
    if (!motion.matches && !document.hidden) elapsed += (delta * RAY_SPEED) / 1000 / 10;
    gl.uniform1f(time, elapsed);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!motion.matches && !document.hidden) frame = requestAnimationFrame(draw);
  };

  const start = () => {
    cancelAnimationFrame(frame);
    last = 0;
    frame = requestAnimationFrame(draw);
  };

  const onMotion = () => start();
  const onVisibility = () => {
    if (!document.hidden) start();
  };

  start();
  motion.addEventListener("change", onMotion);
  document.addEventListener("visibilitychange", onVisibility);
  const observer = new ResizeObserver(() => start());
  observer.observe(canvas);
}
