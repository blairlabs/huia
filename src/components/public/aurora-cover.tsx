import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { coverHeights } from "@/components/public/public-cover-styles";

type Rgb = [number, number, number];

const auroraCoverBackgroundClassName =
  "aurora-cover-mask bg-linear-to-br from-[color-mix(in_oklab,var(--primary)_45%,var(--background))] to-[color-mix(in_oklab,var(--primary)_15%,var(--background))]";

const RESOLUTION_SCALE = 0.35;
const REDUCED_MOTION_TIME = 12;

const vertexSource = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

const fragmentSource = `precision mediump float;
uniform vec2 r;uniform float t;uniform vec3 accent;uniform vec3 base;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 hueShift(vec3 c,float a){const vec3 k=vec3(.57735);float ca=cos(a);return c*ca+cross(k,c)*sin(a)+k*dot(k,c)*(1.-ca);}
void main(){
  vec2 uv=gl_FragCoord.xy/r;
  vec2 p=(uv-.5)*vec2(r.x/r.y,1.)*2.2;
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
  vec3 col=mix(deep,accent,smoothstep(.1,.9,a));
  col=mix(col,alt,smoothstep(.55,1.,b)*.65);
  col=mix(col,light,smoothstep(.75,1.,a*b)*.7);
  col+=(hash(gl_FragCoord.xy+fract(t))-.5)*.035;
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
    time: gl.getUniformLocation(program, "t"),
    accent: gl.getUniformLocation(program, "accent"),
    base: gl.getUniformLocation(program, "base"),
  };

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let onScreen = true;
  let lost = false;
  let drawn = false;

  function syncColors() {
    gl?.uniform3fv(uniforms.accent, readCssColor(canvas, "--primary"));
    gl?.uniform3fv(uniforms.base, readCssColor(canvas, "--background"));
  }

  function resize() {
    const scale = Math.min(window.devicePixelRatio, 2) * RESOLUTION_SCALE;
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
    gl?.viewport(0, 0, canvas.width, canvas.height);
    gl?.uniform2f(uniforms.resolution, canvas.width, canvas.height);
  }

  function draw(now: number) {
    if (!gl || lost) return;

    const seconds = motion.matches ? 0 : (now - start) / 1000;
    gl.uniform1f(uniforms.time, REDUCED_MOTION_TIME + seconds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!drawn) {
      drawn = true;
      onReady(true);
    }
  }

  function loop(now: number) {
    draw(now);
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
    schedule();
  }

  function handleContextLost() {
    lost = true;
    drawn = false;
    cancelAnimationFrame(frame);
    onReady(false);
  }

  syncColors();
  resize();

  const resizeObserver = new ResizeObserver(() => {
    resize();
    schedule();
  });

  resizeObserver.observe(canvas);

  const visibilityObserver = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    schedule();
  });

  visibilityObserver.observe(canvas);

  const themeObserver = new MutationObserver(redraw);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  motion.addEventListener("change", schedule);
  document.addEventListener("visibilitychange", schedule);
  canvas.addEventListener("webglcontextlost", handleContextLost);

  function dispose() {
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    visibilityObserver.disconnect();
    themeObserver.disconnect();
    motion.removeEventListener("change", schedule);
    document.removeEventListener("visibilitychange", schedule);
    canvas.removeEventListener("webglcontextlost", handleContextLost);

    if (!lost) release();
  }

  return { redraw, dispose };
}

export function AuroraCover({
  accentColor,
  className,
}: {
  accentColor?: string | null;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<ReturnType<typeof createRenderer>>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    const start = performance.now();
    let renderer = createRenderer(canvas, start, setReady);
    rendererRef.current = renderer;

    const restore = () => {
      renderer?.dispose();
      renderer = createRenderer(canvas, start, setReady);
      rendererRef.current = renderer;
    };

    const allowRestore = (event: Event) => event.preventDefault();

    canvas.addEventListener("webglcontextlost", allowRestore);
    canvas.addEventListener("webglcontextrestored", restore);

    return () => {
      canvas.removeEventListener("webglcontextlost", allowRestore);
      canvas.removeEventListener("webglcontextrestored", restore);
      renderer?.dispose();
      rendererRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.redraw();
    // eslint-disable-next-line react/exhaustive-effect-dependencies -- accentColor changes the --primary the shader reads from CSS, so the redraw must re-run when it changes.
  }, [accentColor]);

  return (
    <div
      aria-hidden
      className={cn(
        auroraCoverBackgroundClassName,
        "w-full overflow-hidden transition-[height] duration-500 ease-out motion-reduce:transition-none",
        className,
      )}
    >
      <canvas
        ref={canvasRef}
        data-ready={ready ? "" : undefined}
        className={cn(
          "w-full opacity-0 transition-opacity duration-500 ease-out data-ready:opacity-100",
          coverHeights.tall,
        )}
      />
    </div>
  );
}
