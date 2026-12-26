import * as THREE from "three";

/**
 * Room light. One lamp gives the shapes and the shadows, and this shader patch turns it into the light of a room:
 * a fire in front of the wall, sun through a window, or neon and lit shelves. Nothing here loops over lamps,
 * so it costs a phone the same however long the wall is.
 */
export const room = {
  /** 0 fire, 1 sun, 2 bar */
  uMode: { value: 0 },
  uDim: { value: 1 },
  uTime: { value: 0 },
  /** How brightly the fire burns now, around 1, and half the length of the wall it lights. */
  uFire: { value: new THREE.Vector2(1, 5) },
  uSun: { value: new THREE.Vector3(4.7, 0, 2) }, // spacing, first x, height
  /** What lights the room around the wall: the fire, a window or a lamp. */
  uSpot: { value: new THREE.Vector3(0, -3, 4) },
  uSpotColor: { value: new THREE.Color(0, 0, 0) },
  uFloor: { value: new THREE.Vector2(-4, 4) }, // floor and ceiling
  /** Light that was worked out beforehand, for neon and lit shelves, over this part of the wall. */
  uGlow: { value: null as THREE.Texture | null },
  uGlowArea: { value: new THREE.Vector4(0, 0, 1, 1) }, // left, bottom, width, height
};

/** wall: the wall and what is fixed to it. sleeve: leaves the room's light when held. scenery: the rest of the room. */
export type Part = "wall" | "sleeve" | "scenery";

const glsl = (part: Part) => /* glsl */ `
varying vec3 vRoom;
uniform float uMode, uDim, uTime;
uniform vec3 uSun, uSpot, uSpotColor;
uniform vec4 uGlowArea;
uniform vec2 uFloor, uFire;
uniform sampler2D uGlow;
float rHash(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
float rNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(rHash(i),rHash(i+vec2(1,0)),f.x),mix(rHash(i+vec2(0,1)),rHash(i+vec2(1,1)),f.x),f.y); }
float sunlight(vec3 p){
  // Sun through tall panes, with leaves moving outside.
  float u = p.x + p.y*.5 + p.z*.8, k = mod(u - uSun.y, uSun.x) - uSun.x*.5;
  float pane = smoothstep(.41,.36,abs(k)) + smoothstep(.41,.36,abs(k-.86)) + smoothstep(.41,.36,abs(k+.86));
  float bar = mod(p.y - uSun.z + p.x*.06, 1.12);
  pane *= smoothstep(.0,.05,bar)*smoothstep(1.06,1.01,bar);
  vec2 q = vec2(u*2.6 + sin(uTime*.35)*.16, p.y*3. + cos(uTime*.27)*.12);
  float leaf = smoothstep(.36,.62, rNoise(q)*.62 + rNoise(q*2.3+3.)*.38);
  return clamp(pane * mix(.3, 1., mix(1., leaf, smoothstep(-1.1,1.6,p.y + sin(u*.7)*.8))), 0., 1.);
}
vec3 roomLight(vec3 lit, vec3 surface, vec3 p, vec3 n){
  vec3 l;
${part === "scenery" ? /* glsl */ `
  vec3 d = uSpot - p;
  float r2 = dot(d,d), facing = dot(n, d) / sqrt(r2 + .01);
  l = lit * (uMode < .5 ? vec3(.2,.14,.1) : uMode < 1.5 ? vec3(.72,.76,.84) : vec3(.3,.28,.34));
  l += surface * uSpotColor * ((max(facing, 0.) * .9 + .1) / (1. + r2 * .03) + .012) * uFire.x;
  if (uMode > .5 && uMode < 1.5) l += surface * vec3(1.5,1.25,.95) * sunlight(p.xzy * vec3(1.,.6,1.)) * max(n.y, 0.);
` : /* glsl */ `
  if (uMode < .5) {
    // The fireplace is out of sight, low and to one side. Its light fades with distance, comes in patches,
    // and climbs the wall as the flames do.
    float up = (p.y - uFloor.x) / (uFloor.y - uFloor.x), dx = (p.x - uSpot.x) / uFire.y;
    float g = exp(-dx*dx*.42) * mix(1.05, .34, smoothstep(.1, .95, up));
    float slow = rNoise(p.xy * vec2(.42,.55) + vec2(uTime*.11, -uTime*.23));
    float quick = rNoise(vec2(p.x*.7 + 9., p.y*.5 - uTime*1.7));
    g *= (.62 + slow*.62 + (quick-.5)*.2) * uFire.x;
    l = lit * mix(vec3(.24,.185,.16), vec3(1.42,1.1,.82), min(g, 1.15));
  } else if (uMode < 1.5) l = lit * mix(vec3(.6,.66,.76), vec3(1.42,1.22,.95), sunlight(p));
  else {
    // Glazed tiles catch the sign each at their own angle.
    vec2 at = (p.xy + n.xy * ${part === "wall" ? ".55" : ".0"} - uGlowArea.xy) / uGlowArea.zw;
    vec3 glow = texture2D(uGlow, at).rgb;
    l = lit * vec3(.3,.31,.38) + (surface * .92 + .05) * glow * glow * ${part === "wall" ? "4.6" : "3.4"} * exp(-max(p.z,0.) * .9);
  }
`}
  l *= uDim;
${part === "sleeve" ? "  l = mix(l, lit * 1.12, smoothstep(.55,1.15,p.z));" : ""}
  return l;
}`;

export function lit<T extends THREE.Material>(material: T, part: Part = "wall"): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, room);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRoom;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 roomPosition = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          roomPosition = instanceMatrix * roomPosition;
        #endif
        vRoom = (modelMatrix * roomPosition).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${glsl(part)}`)
      .replace("#include <opaque_fragment>",
        "outgoingLight = roomLight(outgoingLight, diffuseColor.rgb, vRoom, inverseTransformDirection(normal, viewMatrix));\n#include <opaque_fragment>");
  };
  material.customProgramCacheKey = () => `room-${part}`;
  return material;
}

let generator: THREE.PMREMGenerator | undefined;
/** A small invisible studio, reflected by vinyl, brass and glazed tiles. */
export function reflections(renderer: THREE.WebGLRenderer, panels: [color: string, power: number, x: number, y: number, z: number, w: number, h: number][], ambient: string) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(ambient);
  for (const [color, power, x, y, z, w, h] of panels) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    scene.add(panel);
  }
  // It is kept, with the materials, because their shaders are needed again for the next room.
  generator ??= new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(scene, 0.02).texture;
  scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  return texture;
}
