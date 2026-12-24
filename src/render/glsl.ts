import { NS } from './shared';

/** Small helpers used all over. */
export const G_COMMON = /* glsl */ `
#define PI 3.14159265359
#define TAU 6.28318530718
#define sat(x) clamp(x, 0.0, 1.0)
float hash11(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q, q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
vec3 hash31(float p){ vec3 q = fract(vec3(p)*vec3(.1031,.1030,.0973)); q += dot(q, q.yzx+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
vec4 hash41(float p){ vec4 q = fract(vec4(p)*vec4(.1031,.1030,.0973,.1099)); q += dot(q, q.wzxy+33.33); return fract((q.xxyz+q.yzzw)*q.zywx); }
float luma(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
mat2 rot2(float a){ float s = sin(a), c = cos(a); return mat2(c,-s,s,c); }
`;

/** Depth buffer to metres along the view axis. */
export const G_DEPTH = /* glsl */ `
uniform highp sampler2D tDepth;
uniform vec2 uNearFar;
float linDepth(float z){ float n = uNearFar.x, f = uNearFar.y; return n*f/(f - z*(f-n)); }
`;

/** Patchy, wind-blown haze. */
export const G_HAZE = /* glsl */ `
uniform highp sampler3D uNoise3;
uniform vec3 uWind;
uniform float uHaze;
uniform vec4 uAir;
float hazeNoise(vec3 p){
  p *= uAir.x;
  float a = texture(uNoise3, p*vec3(.0135,.019,.0135) + uWind).r;
  float b = texture(uNoise3, p*vec3(.049,.062,.049) + uWind*2.6 + .37).r;
  return a*.62 + b*.38;
}
float hazeAt(vec3 p){
  float n = hazeNoise(p);
  float d = smoothstep(.26, .74, n);
  return uHaze * (.22 + 1.45*d*d) * exp(-max(p.y-uAir.y, 0.)*uAir.z);
}
float phaseHG(float c, float g){ float k = 1.+g*g-2.*g*c; return (1.-g*g)/(k*sqrt(k)); }
/** Forward scattering: beams aimed at you glow far brighter than beams aimed away. */
float hazePhase(float c){ return .42 + .36*phaseHG(c,.62) + .06*phaseHG(c,-.35); }
`;

/** Everything that lights a solid surface. */
export const G_LIGHT = /* glsl */ `
#define NS ${NS}
uniform sampler2D uLightMap;
uniform vec4 uLmRect;
uniform sampler2D uScreenAvg;
uniform vec4 uSrcPos[NS];
uniform vec3 uSrcCol[NS];
uniform vec3 uAmbient;
vec3 srcCol(int i){ return i < 5 ? texelFetch(uScreenAvg, ivec2(min(i,3),0), 0).rgb*uSrcCol[i] : uSrcCol[i]; }
vec3 fromSources(vec3 P, vec3 N, float wrap){
  vec3 sum = vec3(0.);
  for(int i=0;i<NS;i++){
    vec3 d = uSrcPos[i].xyz - P; float r2 = uSrcPos[i].w*uSrcPos[i].w; float d2 = dot(d,d);
    vec3 L = d*inversesqrt(d2 + 1e-4);
    float nl = max((dot(N,L)+wrap)/(1.+wrap), 0.);
    if(i < 5) nl *= smoothstep(-.15, .45, -L.z);
    sum += srcCol(i)*(nl*r2/(d2 + r2));
  }
  return sum;
}
vec3 specSources(vec3 P, vec3 N, vec3 V, float gloss){
  vec3 sum = vec3(0.);
  for(int i=0;i<NS;i++){
    vec3 d = uSrcPos[i].xyz - P; float r2 = uSrcPos[i].w*uSrcPos[i].w; float d2 = dot(d,d);
    vec3 H = normalize(d*inversesqrt(d2 + 1e-4) + V);
    float s = pow(max(dot(N,H),0.), gloss)*(gloss*.06+.2);
    if(i < 5) s *= smoothstep(-.15, .45, -normalize(d).z);
    sum += srcCol(i)*(s*r2/(d2 + r2));
  }
  return sum;
}
vec3 fromAbove(vec3 P){ return textureLod(uLightMap, (P.xz - uLmRect.xy)*uLmRect.zw, 0.).rgb; }
`;

/** Beams landing on the walls and ceiling of a closed room. The atlas holds one tile per face. */
export const G_WALLS = /* glsl */ `
uniform sampler2D uWallMap; uniform vec4 uRoomA; uniform vec4 uRoomB;
vec3 fromWalls(vec3 P, vec3 N){
  if(uRoomA.w < .5) return vec3(0.);
  vec3 q = clamp((P - uRoomA.xyz)*uRoomB.xyz, .002, .998); vec3 a = abs(N); vec2 t;
  if(a.y > .75){ if(N.y > 0.) return vec3(0.); t = vec2(q.x, .5 + q.z*.5); }
  else if(a.x > a.z) t = vec2((N.x > 0. ? 0. : .5) + q.z*.5, q.y*.25);
  else t = vec2((N.z > 0. ? 0. : .5) + q.x*.5, .25 + q.y*.25);
  return textureLod(uWallMap, t, 0.).rgb;
}
`;

export const V_FULLSCREEN = /* glsl */ `
out vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
`;
