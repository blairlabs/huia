import { useEffect, useRef, useState } from "react";
import { nextAuroraDrawTime } from "@/components/public/aurora-frame-pacing";
import { silkVeilPalette } from "@/components/public/aurora-palette";
import type { NormalizedRgb } from "@/components/public/aurora-palette";
import { tallestCoverRem } from "@/components/public/public-cover-styles";
import { cn } from "@/lib/utils";

const RESOLUTION_SCALE = 0.35;
const REDUCED_MOTION_TIME = 12;
const COVER_REFERENCE_PX = 320;
const PATTERN_SCALE = (2.2 / COVER_REFERENCE_PX).toFixed(6);

const vertexSource = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

const fragmentSource = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 r;uniform vec2 view;uniform float t;uniform float unit;uniform vec3 accent;uniform vec3 base;uniform float prism;uniform vec3 tintA;uniform vec3 tintB;uniform vec3 tintC;uniform float strength;
float dither(vec2 p){p=mod(p,64.);return fract(52.982919*fract(dot(p,vec2(.06711056,.00583715))));}
float gauss(float x,float w){float d=x/w;return exp(-(d*d));}
vec3 hueShift(vec3 c,float a){const vec3 k=vec3(.57735);float ca=cos(a);return c*ca+cross(k,c)*sin(a)+k*dot(k,c)*(1.-ca);}
void main(){
  vec2 css=vec2(gl_FragCoord.x,r.y-gl_FragCoord.y)/unit;
  vec3 col=base;
  if(prism<1.){
    vec2 p=vec2(css.x-r.x/unit*.5,${(COVER_REFERENCE_PX / 2).toFixed(1)}-css.y)*${PATTERN_SCALE};
    float s=t*.12;
    for(int i=1;i<8;i++){
      float k=float(i);
      p+=vec2(sin(p.y*.9*k+s+k*1.3),cos(p.x*.8*k-s*.8+k*.7))*(.55/k);
    }
    float a=.5+.5*sin(p.x+p.y);
    float b=.5+.5*sin(p.x*.7-p.y*1.1+1.7);
    vec3 deep=mix(base,accent,.25)*.7;
    vec3 light=mix(accent,vec3(1.),.5);
    vec3 alt=hueShift(accent,.55);
    col=mix(deep,accent,smoothstep(.1,.9,a));
    col=mix(col,alt,smoothstep(.55,1.,b)*.65);
    col=mix(col,light,smoothstep(.75,1.,a*b)*.7);
  }
  if(prism>0.){
    vec2 safeView=max(view,vec2(1.));
    vec2 uv=css/safeView;
    float aspect=safeView.x/safeView.y;
    vec2 q=(uv-.5)*vec2(min(aspect,1.65),1.);
    float sv=t*.22;
    float fold=uv.x*.52+uv.y*.74;
    float bend=.07*sin(q.x*1.85-q.y*1.25+sv)+.038*cos(q.y*2.1+q.x*1.05-sv*.7);
    float veilA=gauss(fold+bend-.18,.20);
    float veilB=gauss(fold-bend*.75-1.12,.24);
    float ridge=gauss(fold+bend*1.12-.36,.10)*.34;
    float quietCenter=1.-.42*gauss(length(q-vec2(.04,.02)),.44);
    vec3 silk=mix(tintA,tintB,clamp(.5+.45*sin(q.x*1.5+q.y*1.15-sv*.45),0.,1.));
    silk=mix(silk,tintC,veilB*.65);
    float field=clamp((veilA*.85+veilB*.76+ridge)*quietCenter,0.,1.);
    col=mix(col,mix(base,silk,field*strength),prism);
  }
  col+=(dither(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor=vec4(col,1.);
}`;

function readCssColor(el: Element, property: string): NormalizedRgb {
  const value = getComputedStyle(el).getPropertyValue(property).trim();
  const ctx = document.createElement("canvas").getContext("2d");

  if (!ctx || !value) return [0, 0, 0];

  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const pixel = new DataView(ctx.getImageData(0, 0, 1, 1).data.buffer);

  return [pixel.getUint8(0) / 255, pixel.getUint8(1) / 255, pixel.getUint8(2) / 255];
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
  band: HTMLElement,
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
    view: gl.getUniformLocation(program, "view"),
    unit: gl.getUniformLocation(program, "unit"),
    time: gl.getUniformLocation(program, "t"),
    accent: gl.getUniformLocation(program, "accent"),
    base: gl.getUniformLocation(program, "base"),
    prism: gl.getUniformLocation(program, "prism"),
    tintA: gl.getUniformLocation(program, "tintA"),
    tintB: gl.getUniformLocation(program, "tintB"),
    tintC: gl.getUniformLocation(program, "tintC"),
    strength: gl.getUniformLocation(program, "strength"),
  };

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let onScreen = true;
  let lost = false;
  let drawn = false;
  let prism = canvas.dataset.prism !== undefined;
  let prismFrom = prism ? 1 : 0;
  let prismStart = Number.NEGATIVE_INFINITY;
  let prismFadeMs = 0;
  let prismExitSettled = true;
  let lastDraw = 0;
  let appliedSize = "";
  let appliedLayout = "";
  let coverRows = 0;
  let resizePending = true;

  function prismAmount(now: number) {
    const target = prism ? 1 : 0;

    if (motion.matches || prismFadeMs === 0) return target;

    const half = prismFadeMs / 2;
    const elapsed = prism ? now - prismStart : now - prismStart - half;
    const progress = Math.min(Math.max(elapsed / half, 0), 1);

    return prismFrom + (target - prismFrom) * progress * progress * (3 - 2 * progress);
  }

  function syncColors() {
    const accent = readCssColor(canvas, "--primary");
    const base = readCssColor(canvas, "--background");
    const palette = silkVeilPalette(accent, base);

    gl?.uniform3fv(uniforms.accent, accent);
    gl?.uniform3fv(uniforms.base, base);
    gl?.uniform3fv(uniforms.tintA, palette.tintA);
    gl?.uniform3fv(uniforms.tintB, palette.tintB);
    gl?.uniform3fv(uniforms.tintC, palette.tintC);
    gl?.uniform1f(uniforms.strength, palette.strength);
  }

  function syncPrism() {
    const nextPrism = canvas.dataset.prism !== undefined;

    prismFadeMs = cssDurationMs(getComputedStyle(canvas).getPropertyValue("--prism-fade"));

    if (nextPrism !== prism) {
      const now = performance.now();
      prismFrom = prismAmount(now);
      prismStart = now;
      prism = nextPrism;
      prismExitSettled = prism;
    }

    if (motion.matches) prismStart = Number.NEGATIVE_INFINITY;
  }

  function isFading(now: number) {
    return !motion.matches && now - prismStart < prismFadeMs;
  }

  function resize() {
    resizePending = false;

    const scale = Math.min(window.devicePixelRatio, 2) * RESOLUTION_SCALE;

    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));

    const size = `${width}x${height}@${scale}`;

    const viewHeight = Math.min(
      canvas.clientHeight,
      canvas.parentElement?.clientHeight ?? canvas.clientHeight,
    );

    coverRows = Math.ceil(band.getBoundingClientRect().height * scale);
    gl?.uniform2f(uniforms.view, canvas.clientWidth, viewHeight);

    const layout = `${canvas.clientWidth}x${viewHeight}:${coverRows}`;
    const layoutChanged = layout !== appliedLayout;
    appliedLayout = layout;

    if (size === appliedSize) return layoutChanged;

    appliedSize = size;
    canvas.width = width;
    canvas.height = height;
    gl?.viewport(0, 0, width, height);
    gl?.uniform2f(uniforms.resolution, canvas.width, canvas.height);
    gl?.uniform1f(uniforms.unit, scale);

    return true;
  }

  function draw(now: number) {
    if (!gl || lost) return;

    if (resizePending) resize();

    const seconds = motion.matches ? 0 : (now - start) / 1000;
    gl.uniform1f(uniforms.time, REDUCED_MOTION_TIME + seconds);
    const amount = prismAmount(now);
    gl.uniform1f(uniforms.prism, amount);

    if (amount === 0) {
      const rows = Math.min(canvas.height, coverRows);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, canvas.height - rows, canvas.width, rows);
    } else {
      gl.disable(gl.SCISSOR_TEST);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!drawn) {
      drawn = true;
      onReady(true);
    }
  }

  function loop(now: number) {
    const fading = isFading(now);
    const steady = drawn && !resizePending && !fading && prismExitSettled;
    const next = nextAuroraDrawTime(lastDraw, now, steady);

    if (next !== null) {
      lastDraw = next;
      draw(now);

      if (!fading) prismExitSettled = true;
    }

    if (prism || onScreen || !prismExitSettled) frame = requestAnimationFrame(loop);
  }

  function schedule() {
    cancelAnimationFrame(frame);

    if (lost) return;

    if (motion.matches) {
      frame = requestAnimationFrame(draw);

      return;
    }

    if ((prism || onScreen || !prismExitSettled) && document.visibilityState === "visible") {
      frame = requestAnimationFrame(loop);
    }
  }

  function redraw() {
    syncPrism();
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

  syncPrism();
  syncColors();

  const resizeObserver = new ResizeObserver(() => {
    if (!(prism || onScreen) || document.visibilityState !== "visible") {
      resizePending = true;
      schedule();

      return;
    }

    if (!resize()) return;

    const now = performance.now();
    lastDraw = now;
    draw(now);
    schedule();
  });

  resizeObserver.observe(canvas);
  resizeObserver.observe(band);

  if (canvas.parentElement) resizeObserver.observe(canvas.parentElement);

  const visibilityObserver = new IntersectionObserver(
    (entries) => {
      onScreen = entries.at(-1)?.isIntersecting ?? onScreen;
      schedule();
    },
    { rootMargin: "100px" },
  );

  visibilityObserver.observe(band);

  const colorObserver = new MutationObserver(redraw);
  colorObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  colorObserver.observe(canvas, {
    attributes: true,
    attributeFilter: ["data-accent", "data-prism"],
  });

  motion.addEventListener("change", redraw);
  document.addEventListener("visibilitychange", schedule);
  canvas.addEventListener("webglcontextlost", handleContextLost);

  function dispose() {
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    visibilityObserver.disconnect();
    colorObserver.disconnect();
    motion.removeEventListener("change", redraw);
    document.removeEventListener("visibilitychange", schedule);
    canvas.removeEventListener("webglcontextlost", handleContextLost);

    if (!lost) release();
  }

  return dispose;
}

/**
 * Decorative WebGL cover backdrop that renders an animated top aurora band in default mode or a
 * full-viewport silk veil when `prism` is true, adapting to `--primary` / `--background` and
 * reduced-motion preferences.
 */
export function AuroraCover({
  accentColor,
  prism = false,
  className,
}: {
  accentColor?: string | null;
  prism?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const band = bandRef.current;

    if (!canvas || !band) return;

    const start = performance.now();
    let dispose = createRenderer(canvas, band, start, setReady);

    const restore = () => {
      dispose?.();
      dispose = createRenderer(canvas, band, start, setReady);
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
      data-prism={prism ? "" : undefined}
      className={cn("aurora-cover w-full overflow-hidden", className)}
    >
      <canvas
        ref={canvasRef}
        data-accent={accentColor ?? undefined}
        data-prism={prism ? "" : undefined}
        data-ready={ready ? "" : undefined}
        style={{ minHeight: `${tallestCoverRem}rem` }}
        className="h-lvh w-full opacity-0 data-ready:opacity-100"
      />
      <div
        ref={bandRef}
        style={{ height: `${tallestCoverRem}rem` }}
        className="absolute inset-x-0 top-0"
      />
    </div>
  );
}
