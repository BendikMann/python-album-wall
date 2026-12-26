import * as THREE from "three";

/**
 * Room light. One shadow-casting lamp lights the whole wall evenly, and this shader patch shapes it
 * into pools under each lamp, sun through a window, or neon. It costs the same however long the wall is.
 * Things held in front of the viewer (z above about 0.8) are lit fully and are never dimmed.
 */
export const room = {
  uMode: { value: 0 },
  uDim: { value: 1 },
  uTime: { value: 0 },
  uLamp: { value: new THREE.Vector3(2.84, 0, 2) }, // spacing, first x, height
  uNeon: { value: new THREE.Color(0, 0, 0) },
  uSigns: { value: new THREE.Vector4(1.42, 0, 0, 0) }, // spacing, first x, last x, unused
  uSignRows: { value: new THREE.Vector4(-99, -99, -99, -99) },
};

const glsl = /* glsl */ `
varying vec3 vRoom;
uniform float uMode, uDim, uTime;
uniform vec3 uLamp, uNeon;
uniform vec4 uSigns, uSignRows;
float rNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  #define H(q) fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453)
  return mix(mix(H(i),H(i+vec2(1,0)),f.x),mix(H(i+vec2(0,1)),H(i+vec2(1,1)),f.x),f.y); }
vec3 roomLight(vec3 lit, vec3 surface, vec3 p){
  vec3 l;
  if (uMode < .5 || uMode > 1.5) {
    float near = (p.x - uLamp.y) / uLamp.x, c = floor(near + .5), g = 0.;
    float dy = uLamp.z - p.y;
    for (float i=-1.; i<=1.; i++) {
      float dx = (near - c - i) * uLamp.x, w = .34 + max(dy,0.) * (uMode < .5 ? .42 : .3);
      g += exp(-dx*dx/(w*w)) * smoothstep(-.16,.34,dy) * exp(-max(dy,0.)*(uMode < .5 ? .2 : .34) - max(dy-uLamp.z-1.5,0.)*1.1);
    }
    g = min(g, 1.25);
    if (uMode < .5) l = lit * mix(vec3(.27,.2,.15), vec3(1.66,1.5,1.27), g);
    else {
      l = lit * mix(vec3(.36,.38,.46), vec3(1.7,1.52,1.28), g);
      float sx = clamp(floor((p.x-uSigns.y)/uSigns.x+.5), 0., uSigns.z) * uSigns.x + uSigns.y;
      for (int r=0; r<4; r++) { vec2 d = vec2((p.x-sx)*.8, p.y-uSignRows[r]); l += (surface*.6+.05) * uNeon * exp(-dot(d,d)*6. - p.z*7.) * 1.5; }
    }
  } else {
    // Sun through tall panes, with leaves moving outside.
    float u = p.x + p.y*.5 + p.z*.8, k = mod(u - uLamp.y, uLamp.x) - uLamp.x*.5;
    float pane = 0.;
    for (float i=-1.; i<=1.; i++) pane += smoothstep(.41,.36,abs(k - i*.86));
    float v = p.y - uLamp.z + p.x*.06; float bar = mod(v, 1.12);
    pane *= smoothstep(.0,.05,bar)*smoothstep(1.06,1.01,bar);
    vec2 q = vec2(u*2.6 + sin(uTime*.35)*.16, p.y*3. + cos(uTime*.27)*.12);
    float leaf = smoothstep(.36,.62, rNoise(q)*.62 + rNoise(q*2.3+3.)*.38);
    pane *= mix(.3, 1., mix(1., leaf, smoothstep(-1.1,1.6,p.y + sin(u*.7)*.8)));
    l = lit * mix(vec3(.6,.66,.76), vec3(1.42,1.22,.95), clamp(pane,0.,1.));
  }
  return mix(l * uDim, lit * 1.12, smoothstep(.55,1.15,p.z));
}`;

export function lit<T extends THREE.Material>(material: T): T {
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
      .replace("#include <common>", `#include <common>\n${glsl}`)
      .replace("#include <opaque_fragment>",
        "outgoingLight = roomLight(outgoingLight, diffuseColor.rgb, vRoom);\n#include <opaque_fragment>");
  };
  material.customProgramCacheKey = () => "room";
  return material;
}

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
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(scene, 0.02).texture;
  generator.dispose();
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); }
  });
  return texture;
}
