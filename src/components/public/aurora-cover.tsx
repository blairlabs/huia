import { useEffect, useRef, useState } from "react";
import { nextAuroraDrawTime } from "@/components/public/aurora-frame-pacing";
import { oklchToSrgb, rgbToOklch } from "@/lib/color";
import { cn } from "@/lib/utils";
import { coverHeights } from "@/components/public/public-cover-styles";

type Rgb = [number, number, number];

const auroraCoverBackgroundClassName =
  "bg-linear-to-br from-[color-mix(in_oklab,var(--primary)_45%,var(--background))] to-[color-mix(in_oklab,var(--primary)_15%,var(--background))]";

const auroraWashBackgroundClassName =
  "bg-linear-to-br from-[color-mix(in_oklab,var(--primary)_14%,var(--background))] to-[color-mix(in_oklab,var(--primary)_6%,var(--background))]";

const RESOLUTION_SCALE = 0.35;
const WASH_RESOLUTION_SCALE = 0.2;
const REDUCED_MOTION_TIME = 12;

const prismTones = {
  light: { lightness: [0.86, 0.92], chroma: 1.4, hueShift: 31 },
  dark: { lightness: [0.3, 0.34], chroma: 1, hueShift: 17 },
} as const;

const vertexSource = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

const fragmentSource = `precision mediump float;
uniform vec2 r;uniform float t;uniform float unit;uniform vec3 accent;uniform vec3 base;uniform float wash;uniform vec3 tintA;uniform vec3 tintB;
float dither(vec2 p){p=mod(p,64.);return fract(52.982919*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 hueShift(vec3 c,float a){const vec3 k=vec3(.57735);float ca=cos(a);return c*ca+cross(k,c)*sin(a)+k*dot(k,c)*(1.-ca);}
void main(){
  vec2 css=vec2(gl_FragCoord.x,r.y-gl_FragCoord.y)/unit;
  vec2 p=vec2(css.x-r.x/unit*.5,160.-css.y)/320.*2.2;
  vec2 haze=p;
  float s=t*.12;
  for(int i=1;i<8;i++){
    float k=float(i);
    p+=vec2(sin(p.y*.9*k+s+k*1.3),cos(p.x*.8*k-s*.8+k*.7))*(.55/k);
    if(i==3)haze=p;
    if(wash>=1.&&i>=3)break;
  }
  vec3 col=base;
  if(wash<1.){
    float a=.5+.5*sin(p.x+p.y);
    float b=.5+.5*sin(p.x*.7-p.y*1.1+1.7);
    vec3 deep=mix(base,accent,.25)*.7;
    vec3 light=mix(accent,vec3(1.),.5);
    vec3 alt=hueShift(accent,.55);
    col=mix(deep,accent,smoothstep(.1,.9,a));
    col=mix(col,alt,smoothstep(.55,1.,b)*.65);
    col=mix(col,light,smoothstep(.75,1.,a*b)*.7);
  }
  if(wash>0.){
    vec2 view=r/unit;
    vec2 v=css/view;
    float d=v.x*.8+v.y*.45;
    float edge=1.+.03*sin(v.y*1.3+s*.5);
    float w=8./view.x;
    float band=max(.55*smoothstep(edge,edge+w,d),smoothstep(edge+.07,edge+.07+w,d));
    band*=.8+.2*smoothstep(edge,edge+.2,d);
    float h=.5+.5*sin(haze.x*.7-haze.y*1.1+1.7);
    float m=max(band,smoothstep(.3,1.,h)*.3);
    col=mix(col,mix(base,mix(tintA,tintB,h*.6),m),wash);
  }
  col+=(dither(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor=vec4(col,1.);
}`;

function readCssColor(el: Element, property: string): Rgb {
  const value = getComputedStyle(el).getPropertyValue(property).trim();
  const ctx = document.createElement("canvas").getContext("2d");

  if (!ctx || !value) return [0, 0, 0];

  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;

  return [r / 255, g / 255, b / 255];
}

function cssDurationMs(value: string) {
  const amount = Number.parseFloat(value);

  if (!Number.isFinite(amount)) return 0;

  return value.trim().endsWith("ms") ? amount : amount * 1000;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);

  if (!shader) return null;

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;

  gl.deleteShader(shader);

  return null;
}

function createRenderer(
  canvas: HTMLCanvasElement,
  start: number,
  onReady: (ready: boolean) => void,
) {
  const gl = canvas.getContext("webgl", { antialias: false });

  if (!gl) return null;

  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  const buffer = gl.createBuffer();

  function release() {
    gl?.deleteBuffer(buffer);
    gl?.deleteProgram(program);
    gl?.deleteShader(vertex);
    gl?.deleteShader(fragment);
  }

  if (!vertex || !fragment || !program || !buffer) {
    release();

    return null;
  }

  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    release();

    return null;
  }

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniforms = {
    resolution: gl.getUniformLocation(program, "r"),
    unit: gl.getUniformLocation(program, "unit"),
    time: gl.getUniformLocation(program, "t"),
    accent: gl.getUniformLocation(program, "accent"),
    base: gl.getUniformLocation(program, "base"),
    wash: gl.getUniformLocation(program, "wash"),
    tintA: gl.getUniformLocation(program, "tintA"),
    tintB: gl.getUniformLocation(program, "tintB"),
  };

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let onScreen = true;
  let lost = false;
  let drawn = false;
  let wash = canvas.dataset.wash !== undefined;
  let washFrom = wash ? 1 : 0;
  let washStart = Number.NEGATIVE_INFINITY;
  let washFadeMs = 0;
  let washExitSettled = true;
  let lastDraw = 0;
  let appliedSize = "";
  let resizePending = true;

  function washAmount(now: number) {
    const target = wash ? 1 : 0;

    if (motion.matches || washFadeMs === 0) return target;

    const half = washFadeMs / 2;
    const elapsed = wash ? now - washStart : now - washStart - half;
    const progress = Math.min(Math.max(elapsed / half, 0), 1);

    return washFrom + (target - washFrom) * progress * progress * (3 - 2 * progress);
  }

  function syncColors() {
    const accent = readCssColor(canvas, "--primary");
    const base = readCssColor(canvas, "--background");
    const accentTone = rgbToOklch(accent);
    const tone = rgbToOklch(base).l > 0.5 ? prismTones.light : prismTones.dark;

    const tint = (lightness: number, hueShift: number) =>
      oklchToSrgb({ l: lightness, c: accentTone.c * tone.chroma, h: accentTone.h + hueShift });

    gl?.uniform3fv(uniforms.accent, accent);
    gl?.uniform3fv(uniforms.base, base);
    gl?.uniform3fv(uniforms.tintA, tint(tone.lightness[0], 0));
    gl?.uniform3fv(uniforms.tintB, tint(tone.lightness[1], tone.hueShift));
  }

  function syncWash() {
    const nextWash = canvas.dataset.wash !== undefined;

    washFadeMs = cssDurationMs(getComputedStyle(canvas).getPropertyValue("--wash-fade"));

    if (nextWash === wash) return;

    const now = performance.now();
    washFrom = washAmount(now);
    washStart = now;
    wash = nextWash;
    washExitSettled = wash;
  }

  function usesWashResolution(now: number) {
    return wash || (!motion.matches && now - washStart < washFadeMs);
  }

  function resize() {
    resizePending = false;

    const resolution = usesWashResolution(performance.now())
      ? WASH_RESOLUTION_SCALE
      : RESOLUTION_SCALE;

    const scale = Math.min(window.devicePixelRatio, 2) * resolution;

    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));

    const size = `${width}x${height}@${scale}`;

    if (size === appliedSize) return;

    appliedSize = size;
    canvas.width = width;
    canvas.height = height;
    gl?.viewport(0, 0, width, height);
    gl?.uniform2f(uniforms.resolution, canvas.width, canvas.height);
    gl?.uniform1f(uniforms.unit, scale);
  }

  function draw(now: number) {
    if (!gl || lost) return;

    if (resizePending) resize();

    const seconds = motion.matches ? 0 : (now - start) / 1000;
    gl.uniform1f(uniforms.time, REDUCED_MOTION_TIME + seconds);
    gl.uniform1f(uniforms.wash, washAmount(now));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!drawn) {
      drawn = true;
      onReady(true);
    }
  }

  function loop(now: number) {
    if (!washExitSettled && !usesWashResolution(now)) {
      washExitSettled = true;
      resizePending = true;
    }

    const fading = now - washStart < washFadeMs;
    const next = nextAuroraDrawTime(lastDraw, now, wash && !resizePending && !fading);

    if (next !== null) {
      lastDraw = next;
      draw(now);
    }

    frame = requestAnimationFrame(loop);
  }

  function schedule() {
    cancelAnimationFrame(frame);

    if (lost) return;

    if (motion.matches) {
      frame = requestAnimationFrame(draw);

      return;
    }

    if (onScreen && document.visibilityState === "visible") frame = requestAnimationFrame(loop);
  }

  function redraw() {
    syncWash();
    syncColors();
    resizePending = true;
    schedule();
  }

  function handleContextLost() {
    lost = true;
    drawn = false;
    cancelAnimationFrame(frame);
    onReady(false);
  }

  syncWash();
  syncColors();

  const resizeObserver = new ResizeObserver(() => {
    resizePending = true;
    schedule();
  });

  resizeObserver.observe(canvas);

  const visibilityObserver = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    schedule();
  });

  visibilityObserver.observe(canvas);

  const colorObserver = new MutationObserver(redraw);
  colorObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  colorObserver.observe(canvas, {
    attributes: true,
    attributeFilter: ["data-accent", "data-wash"],
  });

  motion.addEventListener("change", schedule);
  document.addEventListener("visibilitychange", schedule);
  canvas.addEventListener("webglcontextlost", handleContextLost);

  function dispose() {
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    visibilityObserver.disconnect();
    colorObserver.disconnect();
    motion.removeEventListener("change", schedule);
    document.removeEventListener("visibilitychange", schedule);
    canvas.removeEventListener("webglcontextlost", handleContextLost);

    if (!lost) release();
  }

  return dispose;
}

export function AuroraCover({
  accentColor,
  wash = false,
  className,
}: {
  accentColor?: string | null;
  wash?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    const start = performance.now();
    let dispose = createRenderer(canvas, start, setReady);

    const restore = () => {
      dispose?.();
      dispose = createRenderer(canvas, start, setReady);
    };

    const allowRestore = (event: Event) => event.preventDefault();

    canvas.addEventListener("webglcontextlost", allowRestore);
    canvas.addEventListener("webglcontextrestored", restore);

    return () => {
      canvas.removeEventListener("webglcontextlost", allowRestore);
      canvas.removeEventListener("webglcontextrestored", restore);
      dispose?.();
      setReady(false);
    };
  }, []);

  return (
    <div
      aria-hidden
      data-wash={wash ? "" : undefined}
      className={cn(
        wash ? auroraWashBackgroundClassName : auroraCoverBackgroundClassName,
        "aurora-cover w-full overflow-hidden",
        className,
      )}
    >
      <canvas
        ref={canvasRef}
        data-accent={accentColor ?? undefined}
        data-wash={wash ? "" : undefined}
        data-ready={ready ? "" : undefined}
        className={cn(
          "w-full opacity-0 data-ready:opacity-100",
          wash ? "h-lvh" : cn(coverHeights.tall, "h-(--cover-height)"),
        )}
      />
    </div>
  );
}
