"use client";

import { useEffect, useMemo, useRef } from "react";
import { computeUniforms } from "@/lib/avatar-fallback";
import type { Uniforms } from "@/lib/avatar-fallback";
import { cn } from "@/lib/utils";

const VERT_SRC = "attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}";

const FRAG_SRC = `precision mediump float;
uniform vec2 R;
uniform float S,H;
uniform vec4 P,Q;
uniform vec3 C1,C2;
uniform float T;
#define UV (gl_FragCoord.xy/R)

void main(){
  vec2 uv=UV;
  vec2 b1=vec2(P.x,P.y);
  vec2 b2=vec2(P.z,P.w);
  vec2 b3=vec2(Q.x,Q.y);
  vec2 c1=b1+vec2(sin(T*.7+b1.x*6.)*.08, cos(T*.9+b1.y*6.)*.08);
  vec2 c2=b2+vec2(sin(T*.6+2.1)*.1, cos(T*.8+1.3)*.07);
  vec2 c3=b3+vec2(sin(T*.5+4.2)*.07, cos(T*1.1+3.7)*.09);
  float breath=1.+sin(T*1.3)*.06;
  float d1=(1.-length(uv-c1)*1.5)*breath;
  float d2=(1.-length(uv-c2)*1.5)*(1.+sin(T*1.7+1.)*.05);
  float d3=(1.-length(uv-c3)*1.5)*(1.+sin(T*1.1+2.)*.05);
  vec3 col=vec3(0);
  col=1.-(1.-col)*(1.-C1*max(d1,0.));
  col=1.-(1.-col)*(1.-C2*max(d2,0.));
  vec3 c3col=mix(C1,C2,.5+sin(T*.4)*.15);
  col=1.-(1.-col)*(1.-c3col*max(d3,0.));
  col=clamp(col,0.,1.);
  gl_FragColor=vec4(col,1);
}`;

type SharedGl = {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
};

let shared: SharedGl | null | undefined;

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);

  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  return shader;
}

function createSharedGl(): SharedGl | null {
  const canvas = document.createElement("canvas");

  const gl = canvas.getContext("webgl", {
    antialias: false,
    depth: false,
    preserveDrawingBuffer: true,
  });

  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  const program = gl.createProgram();
  const buffer = gl.createBuffer();

  if (!vertex || !fragment || !program || !buffer) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );

  return { canvas, gl, program, buffer };
}

function sharedGl(): SharedGl | null {
  if (shared === undefined) shared = createSharedGl();

  return shared;
}

function renderToCanvas(target: HTMLCanvasElement, uniforms: Uniforms, time: number) {
  const context = sharedGl();

  if (!context) return;
  const { canvas, gl, program, buffer } = context;
  const width = target.width;
  const height = target.height;

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  gl.viewport(0, 0, width, height);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

  const position = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.uniform2f(gl.getUniformLocation(program, "R"), width, height);
  gl.uniform1f(gl.getUniformLocation(program, "S"), uniforms.S);
  gl.uniform1f(gl.getUniformLocation(program, "H"), uniforms.H);
  gl.uniform4fv(gl.getUniformLocation(program, "P"), uniforms.P);
  gl.uniform4fv(gl.getUniformLocation(program, "Q"), uniforms.Q);
  gl.uniform3fv(gl.getUniformLocation(program, "C1"), uniforms.C1);
  gl.uniform3fv(gl.getUniformLocation(program, "C2"), uniforms.C2);
  gl.uniform1f(gl.getUniformLocation(program, "T"), time);
  gl.drawArrays(gl.TRIANGLES, 0, 6);

  const target2d = target.getContext("2d");

  if (!target2d) return;
  target2d.clearRect(0, 0, width, height);
  target2d.drawImage(canvas, 0, 0);
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type FallbackAvatarProps = {
  name: string;
  size?: number;
  animated?: boolean;
  className?: string;
};

/** Deterministic WebGL gradient `<canvas>` avatar seeded by `name`, optionally animating on pointer hover when `animated` is true (default `true`) and reduced motion is not preferred. */
export function FallbackAvatar({
  name,
  size = 32,
  animated = true,
  className,
}: FallbackAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(0);
  const timeRef = useRef(0);
  const uniforms = useMemo(() => computeUniforms(name), [name]);

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(size * ratio);
    renderToCanvas(canvas, uniforms, timeRef.current);
  }, [uniforms, size]);

  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

  function startAnimation() {
    const canvas = canvasRef.current;

    if (!canvas || !animated || prefersReducedMotion()) return;
    const startedAt = performance.now() - timeRef.current * 1000;

    const step = (now: number) => {
      timeRef.current = (now - startedAt) / 1000;
      renderToCanvas(canvas, uniforms, timeRef.current);
      frameRef.current = requestAnimationFrame(step);
    };

    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(step);
  }

  function stopAnimation() {
    cancelAnimationFrame(frameRef.current);
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={cn("rounded-full", className)}
      style={{ width: size, height: size }}
      onPointerEnter={startAnimation}
      onPointerLeave={stopAnimation}
    />
  );
}
