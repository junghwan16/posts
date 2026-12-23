// Shared by backdrop.glsl and scene.glsl. Coordinates are CSS px from the top left; colors are premultiplied.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 u_res;      // canvas size, CSS px
uniform float u_dpr;     // canvas pixels per CSS px
uniform float u_time;    // seconds
uniform float u_dark;    // 1 in dark mode

float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}

// Paper grain. Wax catches on the raised parts first. Each size of grain is turned its own way, or its square cells show.
float tooth(vec2 p){
  return vn(mat2(0.8139,-0.5810,0.5810,0.8139)*p*.52)*.34+vn(mat2(0.2963,-0.9551,0.9551,0.2963)*p*1.08+17.)*.36+vn(mat2(-0.4611,-0.8874,0.8874,-0.4611)*p*2.1+5.)*.30;
}
// Pressure of parallel strokes: ang is their angle, w their width in px.
float wax(vec2 p,float ang,float w,float seed){
  vec2 q=rot(ang)*p;
  q.y+=(vn(vec2(q.x*.011,q.y*.018)+seed)-.5)*w*2.4;
  float y=q.y/w,id=floor(y),f=abs(fract(y)-.5),r=h11(id*1.7+seed*3.1+40.);
  float body=1.-smoothstep(.20,.62,f);
  float along=vn(vec2(q.x*.017+r*60.,id*3.1+seed));
  float streak=vn(vec2(q.x*.045+r*9.,q.y*1.5));
  return body*(.38+.5*along)+streak*.34;
}
// How much wax sticks, given the pressure and the grain.
float lay(float press,vec2 p){return smoothstep(-.13,.15,press-tooth(p));}
void over(inout vec4 c,vec3 col,float a){a=clamp(a,0.,1.);c=vec4(col*a+c.rgb*(1.-a),a+c.a*(1.-a));}

uniform vec3 u_top,u_mid,u_low,u_hillA,u_hillB;
uniform float u_night;     // 0..1
uniform vec4 u_safe;       // header text box x0,y0,x1,y1: kept smooth so it stays readable
uniform float u_scale;     // size of houses and figures
uniform vec2 u_place;      // x of the house on the left hill and of the village on the right one
uniform float u_spread;    // distance between the houses of the village

float box(vec2 p,vec2 b){vec2 d=abs(p)-b;return max(d.x,d.y);}
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}
float inside(float d,float soft){return 1.-smoothstep(-soft,soft,d);}
float bump(float t,float c,float w){t=(t-c)/w;return exp(-t*t);}

// Crest of the meadow with its two hills, and of the slope in front of it.
float landY(float x){
  float t=x/u_res.x;
  return u_res.y*(.775-.135*bump(t,u_place.x/u_res.x,.21)-.120*bump(t,u_place.y/u_res.x+.04,.19)-.008*sin(t*19.));
}
float nearY(float x){float t=x/u_res.x;return u_res.y*(.905-.030*sin(t*6.+3.6)-.010*sin(t*17.+1.));}
float pathY(float x){
  float t=clamp((x-u_place.x)/(u_place.y-u_place.x),0.,1.),mid=sin(t*3.14159);
  return landY(x)+3.*u_scale+u_res.y*.078*mid+3.5*sin(x*.031)*mid;
}
float headerMask(vec2 p){
  vec2 c=.5*(u_safe.xy+u_safe.zw),r=.5*(u_safe.zw-u_safe.xy);
  return 1.-smoothstep(0.,1.,length(max(abs(p-c)-r,0.)/vec2(90.,34.)));
}
// House i: 0 stands alone on the left, 1 to 3 make up the village. Returns x and size.
vec2 houseAt(int i){
  if(i==0)return vec2(u_place.x,1.);
  if(i==1)return vec2(u_place.y-58.*u_spread,.80);
  if(i==2)return vec2(u_place.y,.92);
  return vec2(u_place.y+47.*u_spread,.76);
}
vec2 inHouse(vec2 p,vec2 h){return (p-vec2(h.x,landY(h.x)-4.*u_scale*h.y))/(u_scale*h.y);}
float millX(){return u_place.y+104.*u_spread;}
