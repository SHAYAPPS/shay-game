import type { VisualFamily } from '../show/types';

/**
 * Everything the LED walls can show, as small fragment programs. Coordinates: the main wall is
 * |q.x| < 1.8, |q.y| < 1 and the side columns continue out to |q.x| = 4.2, so one picture spans
 * the whole stage.
 */
export const VISUAL_COMMON = /* glsl */ `
precision highp float;
#define PI 3.14159265
#define TAU 6.2831853
#define sat(x) clamp(x,0.,1.)
in vec2 vUv; out vec4 o;
uniform float uT, uB, uK, uSn, uHh, uL, uM, uHi, uE, uP, uS, uAlpha, uLevel;
uniform int uFx;
uniform vec3 cA, cB, cC, cW;
uniform float uSpec[16];
uniform sampler2D uArt; uniform float uHasArt;
float h1(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<5;i++){ s += a*ns(p); p = mat2(1.6,1.2,-1.2,1.6)*p + 3.1; a *= .5; } return s; }
mat2 rot(float a){ float s = sin(a), c = cos(a); return mat2(c,-s,s,c); }
vec3 pal(float t){ t = fract(t)*3.; return t < 1. ? mix(cA,cB,smoothstep(0.,1.,t)) : t < 2. ? mix(cB,cC,smoothstep(0.,1.,t-1.)) : mix(cC,cA,smoothstep(0.,1.,t-2.)); }
float spec(float x){ x = sat(x)*14.99; int i = int(x); return mix(uSpec[i], uSpec[i+1], fract(x)); }
float bump(float x, float w){ return exp(-x*x/(w*w)); }
/** Time that surges a little on every beat. */
float surge(){ float b = floor(uB); float f = fract(uB); return b + 1.-pow(1.-f, 2.5); }
`;

const V: Record<string, string> = {
  // ------------------------------------------------------------------ calm
  silk: `
    vec2 p = q*.55 + uS; float t = uT*.05;
    vec2 w = vec2(fbm(p+vec2(t,0.)), fbm(p+vec2(5.2,-t)));
    float f = fbm(p*1.3 + w*2.4 + vec2(-t*.6,t));
    float l = pow(sat(f*1.5-.12), 2.2);
    vec3 c = pal(f*.9 + w.x*.5 + uS)*l*1.1;
    c += cW*pow(sat(1.-abs(f-.52)*11.), 3.)*.22;
    return c*(.7+.5*uL);`,
  aurora: `
    vec3 c = vec3(0.);
    for(int i=0;i<4;i++){
      float k = float(i); float x = q.x*(.55+k*.13) + k*2.7 + uS;
      float w = ns(vec2(x*1.1 + uT*.05*(k+1.), uT*.07+k*9.))*1.5 - .55 + ns(vec2(x*3.1-uT*.08,k*3.))*.28;
      float d = q.y + .75 - w*.75;
      float ray = .55+.45*ns(vec2(x*16.+w*4., uT*.3+k*5.));
      float g = d > 0. ? exp(-d*1.45) : exp(d*13.);
      c += mix(cA, k > 1.5 ? cC : cB, sat(d*.8+.15*k))*g*ray*.55;
    }
    float s = step(.9965, h2(floor(q*75.)))*(.5+.5*sin(uT*2.+h2(floor(q*75.))*90.));
    return c*(.75+.4*uL) + cW*s*.5*sat(q.y+.7);`,
  ocean: `
    float hz = -.12; vec3 c = mix(cA*.05, cA*.22+cB*.05, sat(1.-abs(q.y-hz)*.9));
    vec2 m = q - vec2(0.,.38); float r = length(m);
    float moon = smoothstep(.36,.345,r); float craters = .72+.28*fbm(m*7.+3.);
    if(q.y > hz){ c += cW*moon*craters*.95 + cB*exp(-max(r-.35,0.)*3.2)*.34*(1.+uK*.5); c += cW*step(.997,h2(floor(q*70.)))*.5; }
    else {
      float d = 1./(hz-q.y+.035); float t = uT*.55;
      float w = ns(vec2(q.x*d*.55, d*1.1+t))*.6 + ns(vec2(q.x*d*1.7-t*.4, d*2.8+t*1.7))*.4;
      float gl = smoothstep(.55,.92, w + .30*exp(-abs(q.x)*(2.6-1.2*sat(-q.y+hz))) );
      c = cA*.05 + mix(cB,cW,.6)*gl*exp(-abs(q.x)*.55)*.95 + cA*pow(w,3.)*.18;
    }
    return c;`,
  nebula: `
    vec2 p = q*.6*rot(.2) + vec2(uT*.018, uS);
    float a = fbm(p*1.7 + fbm(p*2.3-uT*.03)*1.6), b = fbm(p*2.6 - a*1.8 + 7.);
    vec3 c = cA*pow(a,2.6)*1.7 + cB*pow(b,3.2)*1.9 + cC*pow(sat(a*b*2.4),4.)*.9;
    for(int i=0;i<3;i++){ float k = float(i); vec2 g = q*(9.+k*8.) + uT*vec2(.05,.02)*(k+1.); vec2 id = floor(g); vec2 r = h22(id+k*31.); float d = length(fract(g)-.2-.6*r); c += mix(cW,cB,r.y)*exp(-d*d*220.)*step(.62,r.x)*(.55+.45*sin(uT*1.6+r.y*40.)); }
    return c;`,
  dust: `
    vec3 c = mix(cA,cB,sat(q.y*.5+.5))*.07*(1.+uL);
    for(int i=0;i<5;i++){
      float k = float(i); float s = 1.3+k*.75; vec2 g = q*s + vec2(sin(uT*.1+k)*.4, -uT*(.05+.03*k)) + k*13.7 + uS;
      vec2 id = floor(g); vec2 r = h22(id); vec2 f = fract(g) - (.25+.5*r);
      float rad = .07+.17*r.x; float d = length(f);
      float b = smoothstep(rad, rad*.86, d)*(.35+.65*smoothstep(rad*.45,rad,d));
      c += pal(r.y+.1*k)*b*(.12+.5*pow(.5+.5*sin(uT*.8+r.x*30.),2.))*(.75+.6*uK*r.y);
    }
    return c;`,
  // ------------------------------------------------------------------ flow
  contours: `
    vec2 p = q*.75 + uS; float f = fbm(p + vec2(uT*.035, -uT*.02) + .35*fbm(p*1.7-uT*.03));
    float n = f*17. - uT*.35; float a = abs(fract(n)-.5); float w = fwidth(n);
    float l = smoothstep(.06+w, .02, a); float big = smoothstep(.10+w,.03,abs(fract(n/4.)-.5)*4.);
    vec3 c = pal(f*1.6)*(l*.75 + big*.7) + pal(f*1.6)*pow(f,4.)*.6;
    float ping = bump(fract(f*2. - uB*.25)-.5, .09); return c*(.65+1.1*ping) ;`,
  ribbons: `
    vec3 c = vec3(0.);
    for(int i=0;i<14;i++){
      float k = float(i)/14.; float x = q.x*.7;
      float y = sin(x*1.4 + uT*.5 + k*2.6 + uS)*.42 + sin(x*2.9 - uT*.36 + k*4.3)*.17*(1.+uM) ;
      y *= .55+.9*k; float d = abs(q.y - y);
      float w = .006 + .011*abs(sin(x*2.+k*6.+uT*.7));
      c += pal(k*.8+x*.08+uT*.02)*(w/(d+w*.6))*(.10+.10*uK);
    }
    return c*c*1.6+c*.32;`,
  smoke: `
    vec2 p = q*vec2(.8,1.) + vec2(0., -uT*.10) + uS; float t = uT*.06;
    vec2 w = vec2(fbm(p*1.4+t), fbm(p*1.4-t+4.)); float f = fbm(p*1.6+w*2.9);
    float edge = sat(1.-abs(q.x)/4.4);
    vec3 c = mix(cA,cB,sat(w.x*1.5-.2))*pow(sat(f*1.35-.1),2.6)*1.5;
    c += cW*pow(sat(f-.52)*2.6,2.)*.55*(.4+uK);
    return c*edge;`,
  // ------------------------------------------------------------------ groove
  equaliser: `
    float n = 13.; float x = abs(q.x)/4.2*n*1.75; float id = floor(x); float v = spec(id/(n*1.75-1.)*1.15);
    float h = v*1.75; vec2 g = vec2(fract(x)-.5, fract((q.y+1.28)*9.)-.5);
    float cell = step(abs(g.x),.38)*step(abs(g.y),.32); float y = (floor((q.y+1.28)*9.)+.5)/9.;
    float lit = step(y, h+.06);
    float peak = step(abs(y-h-.17),.06);
    return cell*(pal(y*.33+.02*id)*lit*(.55+.5*y) + cW*peak*.8*step(.05,v)) + cA*.03;`,
  rings: `
    float r = length(q*vec2(1.,1.06)); vec3 c = vec3(0.);
    float s = r*2.1 - uB*.5; float f = fract(s); float id = floor(s);
    float band = smoothstep(.0,.06,f)*smoothstep(.62,.42,f);
    c = pal(id*.21)*band*exp(-r*.32)*(.45+.55*uK);
    float d = fract(uB); float hit = bump(r-d*3.6, .07+.10*d)*(1.-d);
    c += cW*hit*1.1; c += cB*bump(r,.33+.22*uK)*(.35+uK*.9);
    return c;`,
  stripes: `
    float a = floor(uB*.25)*PI*.25 + .3*sin(uS); vec2 p = rot(a)*q; 
    float w = sin(p.x*1.6+surge()*.7)*.18*(1.+uL) + p.x*(1.6+.4*sin(floor(uB*.25)*2.)) - surge()*.5;
    float f = fract(w*1.4); float e = fwidth(w*1.4)+.02; float s = smoothstep(0.,e,f)-smoothstep(.5,.5+e,f);
    float alt = mod(floor(w*1.4),2.);
    return mix(cA,cB,alt)*s*(.42+.5*uK) + cW*s*uSn*.3;`,
  truchet: `
    float z = 1.55; vec2 g = q*z + vec2(surge()*.12, uS); vec2 id = floor(g), f = fract(g)-.5;
    float r = h2(id+floor(uB*.5+h2(id)*2.)*7.); float turn = smoothstep(0.,.35,fract(uB*.5+h2(id)*2.));
    f = rot((floor(r*4.) + turn)*PI*.5)*f;
    float d = min(abs(length(f-.5)-.5), abs(length(f+.5)-.5)); float e = fwidth(d)+.004;
    float l = smoothstep(.135+e,.135,d); float in2 = smoothstep(.05+e,.05,d);
    vec3 c = mix(cA,cB,h2(id))*l*(.35+.5*uK) + cW*in2*.65*(.4+.6*step(.6,h2(id+floor(uB)*3.)));
    return c;`,
  halftone: `
    float z = 9.; vec2 p = rot(.52)*q; vec2 g = p*z; vec2 id = floor(g)+.5; vec2 f = fract(g)-.5;
    vec2 w = rot(-.52)*(id/z); float v = .5+.5*sin(length(w-vec2(sin(uT*.3)*1.4,cos(uT*.4)*.5))*3.4 - uB*PI*.5);
    v = v*.75 + .35*fbm(w*1.1+uT*.12); v *= .72+.45*uK;
    float r = sqrt(sat(v))*.62; float d = length(f); float s = smoothstep(r, r-.09, d);
    return pal(w.x*.12+w.y*.2+uT*.02)*s*.85;`,
  plane: `
    float y = abs(q.y)+.02; float z = .55/y; float x = q.x*z*.75; float t = surge()*.5;
    vec2 g = vec2(x, z*1.25+t); float ch = mod(floor(g.x)+floor(g.y),2.);
    vec2 f = abs(fract(g)-.5); float line = smoothstep(.44,.5,max(f.x,f.y));
    float fog = exp(-z*.16);
    vec3 c = mix(cA,cB,step(0.,q.y))*(ch*(.28+.55*uK) + line*.7)*fog;
    return c + cW*exp(-abs(q.y)*(26.-14.*uK))*.75;`,
  bricks: `
    vec2 g = vec2(q.x*1.67, q.y*3.); g.x += step(1.,mod(g.y,2.))*.5; vec2 id = floor(g), f = fract(g);
    float r = h2(id+uS); float on = step(.45, fract(r*7.+floor(uB)*.381)); float dec = 1.-fract(uB)*.75;
    float bx = step(.03,f.x)*step(f.x,.97)*step(.06,f.y)*step(f.y,.94);
    float glow = pow(1.-abs(f.y-.5)*1.4,2.);
    return pal(r*.8+floor(uB*.25)*.13)*bx*glow*(.07+on*dec*.95);`,
  // ------------------------------------------------------------------ peaks
  tunnel: `
    vec2 p = q; p += .12*vec2(sin(uT*.7),cos(uT*.9)); float r = length(p); float a = atan(p.y,p.x);
    float z = .55/r + surge()*.7; float n = 12.; float sa = a/TAU*n + z*.12*sin(floor(uB*.125)*3.); 
    vec2 id = vec2(floor(sa),floor(z*2.)); vec2 f = vec2(fract(sa),fract(z*2.));
    float gap = step(.05,f.x)*step(f.x,.95)*step(.08,f.y)*step(f.y,.92);
    float on = step(.52, h2(id+floor(uB*2.)*.37)); float ring = step(.80, fract(id.y*.25+uB*.0));
    vec3 c = pal(id.y*.11+uS)*gap*(on*.75+ring*.85+.05)*smoothstep(.05,.55,r)*(.6+.6*uK);
    return c + cW*bump(r,.17+.14*uK)*(.6+uK);`,
  kaleido: `
    float r = length(q); float a = atan(q.y,q.x) + uT*.10; float n = 5. + mod(uS,3.)*2.; float s = PI/n;
    a = abs(mod(a, 2.*s) - s); vec2 p = r*vec2(cos(a),sin(a)); p = rot(uT*.13)*p*1.25 + vec2(uT*.09, .3*sin(uT*.2));
    float f = fbm(p*1.6 + fbm(p*2.2-uT*.2)*1.7); float g = abs(fract(f*5.-uB*.25)-.5);
    vec3 c = pal(f*1.7+uT*.03)*pow(sat(f*1.5),2.)*1.1 + cW*smoothstep(.09,.0,g)*.55*(.3+uK);
    return c*(.55+.7*uK)*smoothstep(4.4,2.,r);`,
  burst: `
    float r = length(q); float a = atan(q.y,q.x); float st = floor(uB*2.);
    float n = 18.; float k = a/TAU*n + sin(st*1.7)*2. + uT*.2; float id = floor(k); float f = abs(fract(k)-.5);
    float on = step(.42, h2(vec2(id,st))); float w = .36+.12*uK; float ray = smoothstep(w, w-.06/max(r,.3), f)*on;
    float dec = exp(-fract(uB*2.)*1.6);
    vec3 c = mix(cA,cB,h1(id+st))*ray*(.25+.95*dec)*smoothstep(.12,.7,r);
    c += cW*bump(r,.26+.3*uK)*(.7+uK); float d = fract(uB); c += cC*bump(r-d*4.,.12)*(1.-d)*.9;
    return c;`,
  blocks: `
    float st = floor(uB*2.); float cut = h1(st*3.1+uS); vec2 g = q*vec2(.8333,1.)*(cut > .66 ? 1. : cut > .33 ? 2. : 4.);
    vec2 id = floor(g+vec2(.5,0.)); float r = h2(id+st*1.7+uS); float dec = exp(-fract(uB*2.)*1.8);
    float on = step(.58, r); vec2 f = fract(g+vec2(.5,0.)); float b = step(.02,f.x)*step(f.x,.98)*step(.02,f.y)*step(f.y,.98);
    float scan = .8+.2*step(.5,fract(q.y*22.));
    vec3 c = mix(mix(cA,cB,step(.79,r)), cW, step(.93,r))*on*b*dec*scan;
    return c + cA*.035;`,
  terrain: `
    float hz = .18; vec3 c = mix(cA*.45, vec3(0.), sat((q.y-hz)*1.5))*step(hz,q.y)*(.4+.4*uK);
    float t = surge()*.45;
    for(int i=17;i>=0;i--){
      float k = float(i); float z = (k+1.-fract(t))*.42+.25; float zi = k+floor(t);
      float x = q.x*z*1.15; float side = smoothstep(.25,1.8,abs(x));
      float h = (ns(vec2(x*1.3,zi*.7))*.95+ns(vec2(x*3.7,zi*1.9))*.25)*side*(1.+.5*spec(sat(abs(x)*.22)));
      float y = hz - (.62-h*.62)/z; float d = abs(q.y-y); float w = .007+.004/z;
      float fog = exp(-z*.36);
      c = mix(c, vec3(0.), step(q.y,y)*.93);
      c += mix(cB,cW,.25+.6*h)*(w/(d+w*.5))*.34*fog*(1.+uK*.8);
    }
    return c;`,
  squares: `
    vec3 c = vec3(0.); float t = surge()*.25;
    for(int i=0;i<9;i++){
      float k = fract((float(i)+fract(t))/9.); float s = exp2((k)*5.2-3.2); float id = float(i)-floor(t);
      vec2 p = rot(k*1.6*sin(floor(uB*.125)*2.1+uS)+uT*.05)*q; float d = max(abs(p.x)*.62,abs(p.y)) - s; 
      float w = .015+.05*s; float l = smoothstep(w,w*.55,abs(d)); float al = smoothstep(0.,.12,k)*smoothstep(1.,.78,k);
      c += pal(id*.17)*l*al*(.5+.6*uK*step(.5,fract(id*.5)));
    }
    return c;`,
  eye: `
    float r = length(q*vec2(1.,1.02)); float a = atan(q.y,q.x); float pu = .24+.10*uK+.03*sin(uT*.8);
    float fib = fbm(vec2(a*7.+sin(r*5.)*.35, r*2.2-uT*.1)); float f2 = ns(vec2(a*34., r*3.));
    float iris = smoothstep(pu,pu+.05,r)*smoothstep(.93,.80,r);
    vec3 c = mix(cB,cA,sat((r-pu)*1.7))*iris*(.18+1.25*pow(fib,1.7)+.35*f2*f2)*(.8+.5*uL);
    c += cC*bump(r-pu-.05,.05)*.9; c += cW*bump(length(q-vec2(-.30,.34)),.085)*1.3;
    c *= 1.-smoothstep(pu+.02,pu,r); 
    float lash = pow(.5+.5*sin(a*40.+uT),12.)*smoothstep(.95,1.25,r)*exp(-(r-.95)*1.35); c += cA*lash*(.25+.9*uK);
    float blink = smoothstep(.0,.05, 1.05 - abs(q.y)/max(.02, 1.-exp(-mod(uB,16.)*3.)*1.1)); return c*blink;`,
  bolt: `
    vec3 c = cA*.04; float st = floor(uB*2.); float dec = exp(-fract(uB*2.)*2.6);
    for(int i=0;i<4;i++){
      float k = float(i); float x0 = (h1(st*2.3+k*7.)-.5)*(k < 2. ? 3. : 7.); float x = x0; float am = .55; float fy = q.y*1.3+st*3.+k*17.;
      for(int j=0;j<5;j++){ x += (ns(vec2(fy,k*3.+float(j)))-.5)*am; fy *= 2.1; am *= .55; }
      float d = abs(q.x-x); c += (mix(cB,cW,.5)*(.012/(d+.004)) + cA*exp(-d*3.)*.5)*dec*step(.25,h1(st+k*5.));
    }
    float cl = fbm(q*.9+vec2(uT*.05,0.)); return c*(.5+cl) + cB*pow(cl,3.)*dec*.8;`,
  chrome: `
    float f = 0.; vec2 g = vec2(0.);
    for(int i=0;i<9;i++){ float k = float(i); vec2 m = vec2(sin(uT*(.31+.05*k)+k*2.1+uS)*2.7, cos(uT*(.43+.04*k)+k*1.3)*.72); vec2 d = q-m; float r = .10+.05*sin(k*4.)+.07*uK; float v = r/dot(d,d); f += v; g -= 2.*d*v/dot(d,d); }
    float s = smoothstep(.95,1.05,f); vec3 n = normalize(vec3(-g*.35/max(f,1.),1.));
    float e = n.y*.5+.5; vec3 env = mix(cA*.12, cB, smoothstep(.35,.95,e)) + cW*smoothstep(.86,.98,e+.10*sin(n.x*9.+uT)) + cC*pow(sat(-n.y),2.)*1.1;
    vec3 c = env*s + cA*exp(-abs(f-1.)*5.)*.7*(1.-s); return c*(.75+.4*uK);`,
  lattice: `
    vec3 c = vec3(0.); float t = uT*.12; 
    for(int i=0;i<3;i++){
      float k = float(i); vec2 p = rot(k*PI/3. + t*(k-1.)*.4)*q*(1.7+.25*sin(t+k)); float x = p.x + surge()*.18*(k-1.);
      float d = abs(fract(x)-.5); float w = fwidth(x); c += (k < .5 ? cA : k < 1.5 ? cB : cC)*smoothstep(.40-w,.47+w,d)*(.5+.6*uK);
    }
    float m = max(c.r,max(c.g,c.b)); return c*.75 + cW*pow(sat(m-.55),2.)*1.6*uK;`,
  // ------------------------------------------------------------------ tension
  warp: `
    float r = length(q), a = atan(q.y,q.x); vec3 c = vec3(0.); float sp = mix(.4,2.6,uP*uP);
    for(int i=0;i<3;i++){
      float k = float(i); float n = 70.+k*40.; float id = floor(a/TAU*n+k*.3); float r0 = h1(id+k*77.+uS);
      float z = fract(r0*9.-uT*sp*(.4+.6*h1(id*1.7+k))); float d = r - (1.-z)*(1.-z)*4.8-.05; float len = .05+.9*uP*(.3+r);
      float f = abs(fract(a/TAU*n+k*.3)-.5); c += mix(cB,cW,h1(id+3.))*smoothstep(.42,.0,f)*smoothstep(len,0.,d)*step(0.,d)*smoothstep(.05,.7,r);
    }
    return c*(.35+.8*uP) + mix(cA,cW,uP)*bump(r,.10+.5*uP*uP)*(.3+uP);`,
  iris: `
    float r = max(abs(q.x)*.62,abs(q.y)); float rate = uP < .5 ? 1. : uP < .75 ? 2. : 4.; float t = uB*rate;
    float s = r*mix(1.6,4.,uP) + t*.5; float f = fract(s); float l = smoothstep(0.,.08,f)*smoothstep(.5,.3,f);
    float fl = 1.-fract(t); vec3 c = mix(cA,cW,uP*uP)*l*(.2+.8*fl*uP+.25)*smoothstep(0.,.5,r+uP*.5);
    return c;`,
  riser: `
    float n = 21.; float id = floor(q.x/4.2*n+.5); float x = abs(fract(q.x/4.2*n+.5)-.5); float h = uP*2.5-1.25 + .16*(ns(vec2(id*.7,uB*1.5))-.5)*2. - abs(id)*.012;
    float rate = uP < .5 ? 1. : uP < .8 ? 2. : 4.; float fl = .55+.45*step(.5,fract(uB*rate + mod(id,2.)*.5));
    float b = step(x,.36)*step(q.y,h); float top = step(x,.36)*smoothstep(.06,.0,abs(q.y-h));
    return mix(cA,cC,sat(q.y*.5+.5))*b*fl*(.22+.6*uP) + cW*top*(.7+.5*uP) ;`,
  // ------------------------------------------------------------------ organic, retro, finale
  glints: `
    vec3 c = mix(cA,cB,.5+.5*sin(q.x*.6+uT*.1))*.05;
    for(int i=0;i<3;i++){ float k = float(i); vec2 g = rot(.35+k*.5)*q*(2.1+k*1.4) + vec2(uT*(.16+.05*k),uT*.05*k); vec2 id = floor(g), f = fract(g)-.5; float r = h2(id+k*19.);
      float d = max(abs(f.x),abs(f.y)*1.15); float tw = pow(.5+.5*sin(uT*(1.+r*2.)+r*50.),6.); c += mix(cW,pal(r),.55)*smoothstep(.16,.07,d)*step(.55,r)*(.10+tw*.95); }
    return c;`,
  sun: `
    float hz = -.32; vec3 c = mix(cA*.30, vec3(0.), sat((q.y-hz)*.85));
    vec2 p = q-vec2(0.,.22); float r = length(p); float cut = step(0., sin((p.y+.1)*34.*(1.-.35*p.y))+ 1.5*p.y+.55);
    vec3 s = mix(cB,cC,sat(p.y*.9+.5)); 
    if(q.y > hz){ c += s*smoothstep(.62,.605,r)*cut*(.85+.25*uK) + cB*exp(-max(r-.6,0.)*3.)*.34*(1.+uK); c += cW*step(.9972,h2(floor(q*64.)))*.6*sat(q.y);
      float m = ns(vec2(q.x*1.7,4.))*.34*smoothstep(.7,2.2,abs(q.x)); c = mix(c, cA*.03, step(q.y,hz+m)); c += cA*smoothstep(.02,.0,abs(q.y-hz-m))*.8*step(.02,m); }
    else { float z = .34/(hz-q.y+.02); vec2 g = vec2(q.x*z*1.4, z*1.5+surge()*.5); vec2 f = abs(fract(g)-.5); vec2 w = fwidth(g); float l = max(smoothstep(.5-w.x*1.6-.02,.5,f.x), smoothstep(.5-w.y*1.6-.02,.5,f.y)); c = cA*l*exp(-z*.13)*(.8+.6*uK) + cB*exp(-(hz-q.y)*9.)*.4; }
    return c;`,
  rays: `
    float a = atan(q.y+1.5,q.x); float r = length(q+vec2(0.,1.5)); float n = 22.; float k = a/PI*n + uT*.25; float f = abs(fract(k)-.5); 
    float l = smoothstep(.27,.23,f); vec3 c = mix(cA,cB,mod(floor(k),2.))*l*(.30+.35*uK)*(1.25-.25*r) ;
    c += cW*bump(r-1.2-fract(uB*.5)*3.,.14)*.35*(1.-fract(uB*.5)); return c + cC*exp(-r*1.1)*.7;`,
  triangles: `
    vec3 c = vec3(0.); float t = surge()*.22;
    for(int i=0;i<8;i++){ float k = fract((float(i)+fract(t))/8.); float s = exp2(k*4.6-2.7); float id = float(i)-floor(t); vec2 p = q; p.y += .18*s; p = rot(sin(uT*.2+uS)*.25*k)*p;
      float d = max(abs(p.x)*.866+p.y*.5, -p.y) - s*.5; float w = .02*s+.006; float al = smoothstep(0.,.15,k)*smoothstep(1.,.75,k); c += pal(id*.125)*(w/(abs(d)+w*.6))*al*(.35+.45*uK); }
    return c;`,
  gold: `
    vec3 c = mix(cA,cB,sat(q.y*.5+.5))*.10; float r = length(q+vec2(0.,.2)); float a = atan(q.y+.2,q.x); c += cA*pow(.5+.5*sin(a*14.+uT*.4),3.)*exp(-r*.75)*.55*(.8+.6*uK);
    for(int i=0;i<5;i++){ float k = float(i); float s = 5.+k*3.5; vec2 g = q*s + vec2(sin(uT*.7+k+q.y*2.)*.35, uT*(1.2+.5*k)) + k*9.; vec2 id = floor(g); vec2 h = h22(id); vec2 f = fract(g)-.2-.6*h; float tw = pow(abs(sin(uT*(3.+h.x*5.)+h.y*20.)),7.);
      c += mix(cW,cB,h.x*.6)*exp(-dot(f,f)*(70.+k*14.))*step(.42,h.y)*(.25+1.4*tw); }
    return c;`,
  shells: `
    vec3 c = cA*.03*(1.-q.y);
    for(int i=0;i<6;i++){ float k = float(i); float t = uB*.25+k*.1667; float id = floor(t); float f = fract(t); vec2 p0 = vec2((h1(id*3.1+k*7.)-.5)*6., (h1(id*1.7+k*3.)-.5)*1.1+.2); vec2 p = q-p0; p.y += f*f*.35; float r = length(p); float R = (1.-exp(-f*4.5))*(.75+.5*h1(id+k)); float a = atan(p.y,p.x); float n = 26.; float ka = a/TAU*n; float fa = abs(fract(ka)-.5)*r*TAU/n; float jr = R*(.72+.28*h1(floor(ka)+id*5.));
      float tail = smoothstep(jr-.42*jr,jr,r)*step(r,jr+.015); float s = exp(-fa*fa*5200.)*tail + exp(-pow(length(vec2(fa,r-jr)),2.)*2600.)*2.; c += mix(pal(h1(id+k*2.)),cW,.25)*s*pow(1.-f,1.4)*1.5; c += cW*bump(r,.10)*exp(-f*22.); }
    return c;`,
  // ------------------------------------------------------------------ from the song itself
  artwork: `
    if(uHasArt < .5){ float f = fbm(q*.7+uT*.05); return pal(f)*pow(f,2.)*.9; }
    vec2 p = q; float t = floor(uB*.25); float z = 1.+.04*uK; vec3 bg = textureLod(uArt, (q/vec2(8.4,2.6)*vec2(1.,.5)+.5), 5.5).rgb*.5;
    float k = floor((q.x+1.)/2.); vec2 f = vec2(fract((q.x+1.)*.5), (q.y+1.)*.5); vec2 g = (f-.5)/z+.5; if(mod(abs(k),2.) > .5) g.x = 1.-g.x;
    float sl = floor(g.y*14.); g.x += (h1(sl+floor(uB*4.))-.5)*.12*uSn; vec3 c = textureLod(uArt, g, 0.).rgb;
    float in1 = step(0.,g.x)*step(g.x,1.)*step(0.,g.y)*step(g.y,1.); return mix(bg, c*c*1.1, in1*(abs(k) < .5 ? 1. : .45));`,
};

/** Which visuals suit which moment. */
export const FAMILIES: Record<VisualFamily, string[]> = {
  title: ['silk', 'dust', 'nebula', 'aurora'],
  ambient: ['aurora', 'ocean', 'nebula', 'silk', 'dust'],
  flow: ['ribbons', 'silk', 'contours', 'smoke', 'chrome'],
  groove: ['equaliser', 'rings', 'stripes', 'truchet', 'halftone', 'plane', 'bricks', 'lattice', 'artwork'],
  peak: ['tunnel', 'kaleido', 'burst', 'blocks', 'terrain', 'squares', 'eye', 'bolt', 'chrome', 'plane', 'lattice'],
  build: ['warp', 'iris', 'riser'],
  organic: ['glints', 'smoke', 'dust', 'ocean'],
  retro: ['sun', 'rays', 'triangles', 'squares'],
  finale: ['gold', 'shells', 'burst', 'rays', 'tunnel'],
};

export const VISUALS = V;
export const visualSource = (name: string) => `${VISUAL_COMMON}
vec3 picture(vec2 q){ ${V[name]} }
void main(){
  vec2 q = vec2((vUv.x-.5)*8.4, (vUv.y-.5)*2.5 - .03);
  // Treatments that make one picture into several.
  if(uFx == 1) q.x = abs(q.x);
  else if(uFx == 2) q.x = mod(q.x+1.8, 3.6)-1.8;
  else if(uFx == 3){ q = abs(q); q = q.x > q.y*1.8 ? q : q; q *= 1.35; }
  else if(uFx == 4){ float s = floor(q.y*11.); q.x += (h1(s+floor(uB*4.)*3.1)-.5)*.9*smoothstep(.35,1.,uSn); }
  else if(uFx == 5){ vec2 g = vec2(26.); q = (floor(q*g)+.5)/g; }
  else if(uFx == 6) q *= 1.-.10*uK;
  vec3 c = max(picture(q), 0.);
  if(!(c.r+c.g+c.b < 1e4)) c = vec3(0.);
  o = vec4(min(c,vec3(3.))*uLevel, uAlpha);
}`;
