import { useEffect, useRef, useState } from "react";
import { nextAuroraDrawTime } from "@/components/public/aurora-frame-pacing";
import { rgbToOklch } from "@/lib/color";
import { cn } from "@/lib/utils";
import { coverHeights } from "@/components/public/public-cover-styles";

type Rgb = [number, number, number];

const auroraCoverBackgroundClassName =
  "bg-linear-to-br from-[color-mix(in_oklab,var(--primary)_45%,var(--background))] to-[color-mix(in_oklab,var(--primary)_15%,var(--background))]";

const auroraWashBackgroundClassName =
  "bg-linear-to-br from-[color-mix(in_oklab,var(--primary)_14%,var(--background))] to-[color-mix(in_oklab,var(--primary)_6%,var(--background))]";

const RESOLUTION_SCALE = 0.35;
const WASH_RESOLUTION_SCALE = 0.2;
const WASH_FADE_MS = 600;
const REDUCED_MOTION_TIME = 12;

const washTones = {
  light: { lightness: [0.86, 0.96], huePull: 0.8, maxChroma: 1.1 },
  dark: { lightness: [0.14, 0.28], huePull: 0.65, maxChroma: 0.75 },
} as const;

const vertexSource = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

const fragmentSource = `precision mediump float;
uniform vec2 r;uniform float t;uniform float unit;uniform vec3 accent;uniform vec3 base;uniform float wash;uniform vec4 washTone;uniform vec2 washHue;
vec3 toLinear(vec3 c){c=clamp(c,0.,1.);return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 toSrgb(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
vec3 toLab(vec3 c){c=toLinear(c);
  vec3 q=pow(vec3(dot(c,vec3(.41222147,.53633254,.05144599)),dot(c,vec3(.21190350,.68069955,.10739696)),dot(c,vec3(.08830246,.28171884,.62997870))),vec3(1./3.));
  return vec3(dot(q,vec3(.21045426,.79361778,-.00407205)),dot(q,vec3(1.97799850,-2.42859221,.45059371)),dot(q,vec3(.02590404,.78277177,-.80867577)));}
vec3 fromLab(vec3 l){vec3 q=vec3(l.x+.39633778*l.y+.21580376*l.z,l.x-.10556135*l.y-.06385417*l.z,l.x-.08948418*l.y-1.29148555*l.z);q=q*q*q;
  return vec3(dot(q,vec3(4.07674166,-3.30771159,.23096993)),dot(q,vec3(-1.26843800,2.60975740,-.34131940)),dot(q,vec3(-.00419609,-.70341861,1.70761470)));}
bool inGamut(vec3 c){return min(c.r,min(c.g,c.b))>=0.&&max(c.r,max(c.g,c.b))<=1.;}
vec3 washed(vec3 col){
  vec3 c=toLab(col);
  c.x=mix(washTone.x,washTone.y,c.x);
  float chroma=length(c.yz);
  vec2 hue=mix(c.yz/max(chroma,1e-4),washHue,washTone.z);
  if(length(hue)>1e-3)c.yz=normalize(hue)*chroma;
  float lo=0.,hi=washTone.w;
  if(inGamut(fromLab(vec3(c.x,c.yz*hi))))lo=hi;
  else for(int i=0;i<8;i++){float m=(lo+hi)*.5;if(inGamut(fromLab(vec3(c.x,c.yz*m))))lo=m;else hi=m;}
  return toSrgb(fromLab(vec3(c.x,c.yz*lo)));
}
float noise(vec2 p){p=mod(p,64.);return fract(52.982919*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 hueShift(vec3 c,float a){const vec3 k=vec3(.57735);float ca=cos(a);return c*ca+cross(k,c)*sin(a)+k*dot(k,c)*(1.-ca);}
void main(){
  vec2 css=vec2(gl_FragCoord.x,r.y-gl_FragCoord.y)/unit;
  vec2 p=vec2(css.x-r.x/unit*.5,160.-css.y)/320.*2.2;
  float s=t*.12;
  for(int i=1;i<8;i++){
    float k=float(i);
    p+=vec2(sin(p.y*.9*k+s+k*1.3),cos(p.x*.8*k-s*.8+k*.7))*(.55/k);
  }
  float a=.5+.5*sin(p.x+p.y);
  float b=.5+.5*sin(p.x*.7-p.y*1.1+1.7);
  vec3 deep=mix(mix(base,accent,.25)*.7,mix(base,accent,.2),wash);
  vec3 light=mix(accent,vec3(1.),.5);
  vec3 alt=hueShift(accent,.55);
  vec3 col=mix(deep,accent,smoothstep(.1,.9,a));
  col=mix(col,alt,smoothstep(.55,1.,b)*.65);
  col=mix(col,light,smoothstep(.75,1.,a*b)*.7);
  if(wash>0.)col=mix(col,washed(col),wash);
  col+=(noise(gl_FragCoord.xy+(wash>.5?0.:floor(fract(t)*64.)*5.588238))-.5)*.035;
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
    washTone: gl.getUniformLocation(program, "washTone"),
    washHue: gl.getUniformLocation(program, "washHue"),
  };

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let onScreen = true;
  let lost = false;
  let drawn = false;
  let wash = canvas.dataset.wash !== undefined;
  let washFrom = wash ? 1 : 0;
  let washStart = Number.NEGATIVE_INFINITY;
  let lastDraw = 0;
  let appliedSize = "";
  let resizePending = true;

  function washAmount(now: number) {
    const target = wash ? 1 : 0;

    if (motion.matches) return target;

    const progress = Math.min(Math.max((now - washStart) / WASH_FADE_MS, 0), 1);

    return washFrom + (target - washFrom) * (1 - (1 - progress) ** 4);
  }

  function syncColors() {
    const accent = readCssColor(canvas, "--primary");
    const base = readCssColor(canvas, "--background");
    const accentTone = rgbToOklch(accent);
    const tone = rgbToOklch(base).l > 0.5 ? washTones.light : washTones.dark;
    const hueRadians = (accentTone.h * Math.PI) / 180;
    const huePull = accentTone.c > 0.02 ? tone.huePull : 0;

    const nextWash = canvas.dataset.wash !== undefined;

    if (nextWash !== wash) {
      const now = performance.now();
      washFrom = washAmount(now);
      washStart = now;
      wash = nextWash;
    }

    gl?.uniform3fv(uniforms.accent, accent);
    gl?.uniform3fv(uniforms.base, base);
    gl?.uniform4f(uniforms.washTone, tone.lightness[0], tone.lightness[1], huePull, tone.maxChroma);
    gl?.uniform2f(uniforms.washHue, Math.cos(hueRadians), Math.sin(hueRadians));
  }

  function resize() {
    resizePending = false;

    const scale =
      Math.min(window.devicePixelRatio, 2) * (wash ? WASH_RESOLUTION_SCALE : RESOLUTION_SCALE);

    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));

    const size = `${width}x${height}`;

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
    const fading = now - washStart < WASH_FADE_MS;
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
