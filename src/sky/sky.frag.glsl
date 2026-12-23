// Crayon sky drawn behind the header of the index pages. Coordinates are CSS px from the top left; output is premultiplied.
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
vec2 frag(){return vec2(gl_FragCoord.x,u_res.y*u_dpr-gl_FragCoord.y)/u_dpr;}

// Paper grain. Wax catches on the raised parts first.
float tooth(vec2 p){return vn(p*.74)*.50+vn(p*.33+17.)*.30+vn(p*1.5+5.)*.20;}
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
uniform vec3 u_sun,u_moon;     // x, y, visibility
uniform float u_night,u_cloud; // 0..1
uniform float u_open;          // how much is colored in, 0..1
uniform vec2 u_ptr;            // pointer
uniform float u_glow;          // light around the pointer, 0..1
uniform vec4 u_safe;           // header text box x0,y0,x1,y1: kept smooth so it stays readable
uniform vec4 u_drawn[12];      // stars drawn by the reader: x, y, age, seed
uniform float u_still;

float star(vec2 p,float r,float seed){
  float n=(vn(p*.22+seed*9.+floor(u_time*5.)*.37*(1.-u_still))-.5)*r*.20;
  p=rot(seed*6.28)*p;
  float a=atan(p.x,-p.y),k=.62832;
  a=mod(a+k,2.*k)-k;
  vec2 q=length(p)*vec2(cos(a),abs(sin(a)));
  vec2 tip=vec2(r,0.),pit=r*.47*vec2(cos(k),sin(k)),e=pit-tip;
  vec2 nrm=normalize(vec2(e.y,-e.x));
  return dot(q-tip,nrm)*sign(nrm.x)+n;
}
float box(vec2 p,vec2 b){vec2 d=abs(p)-b;return max(d.x,d.y);}
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}
float inside(float d,float soft){return 1.-smoothstep(-soft,soft,d);}
float hillY(float x,float k){
  float t=x/max(u_res.x,560.);
  return k<.5?u_res.y*.80-u_res.y*.085*sin(t*5.2+.5)-u_res.y*.02*sin(t*13.)
             :u_res.y*.885-u_res.y*.05*sin(t*6.1+3.4)-u_res.y*.015*sin(t*17.+1.);
}
float cloud(vec2 p,float s){
  p/=s;
  float d=length(p*vec2(1.,1.25))-13.;
  d=min(d,length((p-vec2(16.,4.))*vec2(1.,1.2))-10.);
  d=min(d,length((p+vec2(17.,-4.))*vec2(1.,1.2))-9.);
  d=max(d,p.y-10.);
  return d*s;
}
void main(){
  vec2 p=frag();vec4 c=vec4(0.);
  float W=u_res.x,H=u_res.y,beat=floor(u_time*5.)*(1.-u_still);
  vec2 safeC=.5*(u_safe.xy+u_safe.zw),safeR=.5*(u_safe.zw-u_safe.xy);
  float safe=1.-smoothstep(0.,1.,length(max(abs(p-safeC)-safeR,0.)/vec2(90.,34.)));

  // Order in which the zigzag coloring-in reaches each point
  float rows=9.,rowH=H/rows,ry=p.y+ (vn(vec2(p.x*.02,3.))-.5)*16.+p.x*.02;
  float row=floor(ry/rowH),dir=mod(row,2.),gx=mix(p.x,W-p.x,dir)/W;
  float order=(row+gx+(vn(p*vec2(.03,.22))-.5)*.22)/rows;
  float open=u_open>=1.?1.:smoothstep(0.,.02,u_open*1.12-order);

  // Ragged lower edge
  float sx=p.x+(p.y-H)*.55;
  float edge=H-6.-vn(vec2(p.x*.014,1.))*16.-vn(vec2(sx/7.,2.))*9.-(tooth(p*.8)-.5)*16.;
  float body=1.-smoothstep(-5.,3.,p.y-edge);
  open*=body;

  // Sky
  vec2 mp=p-u_moon.xy;float md=length(mp);
  float bandJit=(vn(vec2((rot(.16)*p).y/11.,p.x*.004)+3.)-.5)*.34*(1.-safe*.8);
  float g=clamp(p.y/(H*.84)+bandJit,0.,1.);
  vec3 sky=g<.55?mix(u_top,u_mid,smoothstep(.12,.55,g)):mix(u_mid,u_low,smoothstep(.55,1.,g));
  float base=lay(wax(p,.16,13.,1.)*.80+.20,p);
  base=mix(base,1.,safe*.92);
  float wash=mix(.86,1.,safe);                  // undercoat between strokes
  over(c,sky*.93,open*wash);
  over(c,sky,open*base);
  // Lighter and darker strokes on top
  float s2=lay(wax(p,-.10,19.,7.)*.90,p);
  vec3 lite=mix(sky,mix(vec3(1.),vec3(.56,.66,1.),u_night),mix(.38,.36,u_night));
  over(c,lite,open*s2*(1.-safe*.75)*.62);
  float s3=lay(wax(p+31.,.34,24.,13.)*.72,p);
  over(c,sky*mix(.86,.66,u_night),open*s3*(1.-safe*.6)*.5);

  // Moon, with strokes circling it
  if(u_moon.z>.01){
    float an=atan(mp.y,mp.x),ring=wax(vec2(cos(an)*30.,md+3.*sin(an*2.)),0.,10.,21.);
    float halo=exp(-max(md-20.,0.)/30.)*u_moon.z;
    over(c,vec3(.72,.76,.98),open*lay(ring*1.05,p)*halo*.62*(1.-safe));
    float disc=md-21.+(vn(p*.16+beat*.4)-.5)*2.6;
    float bite=length(mp-vec2(10.,-6.))-18.5+(vn(p*.2+4.)-.5)*2.;
    float cres=inside(max(disc,-bite),1.1);
    over(c,vec3(.99,.84,.44),open*cres*u_moon.z);
    over(c,vec3(1.,.95,.72),open*cres*lay(wax(p,1.,5.,5.)*.95,p)*u_moon.z);
  }
  // Sun
  if(u_sun.z>.01){
    vec2 sp=p-u_sun.xy;float sd=length(sp),an=atan(sp.y,sp.x);
    float disc=inside(sd-20.+(vn(p*.15+beat*.4)-.5)*3.,1.2);
    float ray=abs(fract(an/6.28318*11.+.02*sin(beat))-.5)*sd*.57;
    ray=inside(ray-1.9,1.)*step(27.,sd)*inside(sd-37.-4.*h11(floor(an/6.28318*11.+.5)),1.5);
    over(c,vec3(1.,.86,.55),open*exp(-max(sd-20.,0.)/34.)*.5*u_sun.z*(1.-safe));
    over(c,vec3(.98,.60,.24),open*ray*lay(.75,p)*u_sun.z*(1.-safe));
    over(c,vec3(.98,.66,.26),open*disc*u_sun.z);
    over(c,vec3(1.,.82,.42),open*disc*lay(wax(p,.8,6.,9.)*.95,p)*u_sun.z);
  }
  // Clouds
  if(u_cloud>.01){
    float dr=u_time*1.4;
    for(int i=0;i<4;i++){
      float fi=float(i);
      vec2 cp=vec2(mod(W*(.12+.27*fi)+dr*(1.+.3*fi),W+120.)-60.,H*(.36+.13*h11(fi+2.)));
      float cd=cloud(p-cp,.95+.35*h11(fi+8.))+(vn(p*.12+fi)-.5)*5.;
      float a=inside(cd,1.5);
      over(c,mix(vec3(1.,.99,.97),u_low,.22),open*a*u_cloud*(.30+.62*lay(wax(p,.12,7.,fi)*1.05,p))*(1.-safe));
    }
  }
  // Stars
  float glow=u_glow*exp(-dot(p-u_ptr,p-u_ptr)/9000.);
  over(c,mix(vec3(1.,.93,.7),vec3(.62,.70,1.),u_night),open*glow*.34*lay(wax(p,.6,8.,2.)*.95,p)*(1.-safe));
  if(u_night>.01){
    float cell=54.;vec2 id=floor(p/cell),f=(fract(p/cell)-.5)*cell;
    float r=h21(id+3.),r2=h21(id+19.),r3=h21(id+41.);
    vec2 ctr=(vec2(r2,r3)-.5)*26.,wp=id*cell+cell*.5+ctr;
    float free=step(wp.y,H*.66)*step(46.,distance(wp,u_moon.xy))
      *(1.-step(max(abs(wp.x-safeC.x)-safeR.x,abs(wp.y-safeC.y)-safeR.y),14.));
    float tw=.5+.5*sin(beat*.9+r*40.);
    float near=u_glow*exp(-dot(wp-u_ptr,wp-u_ptr)/6000.);
    float big=step(.60,r)*free;
    float rad=mix(4.6,8.8,r3)*(1.+.10*tw+.35*near);
    float sd=star(f-ctr,rad,r2);
    float a=inside(sd,.8)*big*u_night;
    vec3 sc=mix(vec3(1.,.80,.36),vec3(1.,.93,.66),step(.5,r2));
    over(c,sc,open*a*(.62+.38*lay(wax(p,.9,4.,r*7.)*1.2+.1,p))*(.78+.22*tw+near));
    // Small dotted stars
    vec2 id2=floor(p/23.),f2=(fract(p/23.)-.5)*23.;
    float q=h21(id2+77.),q2=h21(id2+5.),q3=h21(id2+91.);vec2 c2=(vec2(q2,q3)-.5)*13.;
    vec2 w2=id2*23.+11.5+c2;
    float d2=length(f2-c2+(vn(p*.5+beat)-.5)*.8)-mix(.7,1.7,q3);
    over(c,vec3(.93,.94,1.),open*inside(d2,.6)*step(.70,q)*step(w2.y,H*.72)*u_night*(1.-safe)*(.55+.45*sin(beat*.7+q*50.)));
    // Shooting star
    float cyc=floor(u_time/11.),k=(u_time-cyc*11.-4.)/1.1;
    if(k>0.&&k<1.6&&u_still<.5){
      vec2 a0=vec2(W*(.18+.5*h11(cyc+4.)),H*(.30+.12*h11(cyc+9.))),v=vec2(120.,44.);
      float hd=clamp(k,0.,1.),tl=clamp(k-.55,0.,1.);
      float d=seg(p,a0+v*tl,a0+v*hd)+(vn(p*.3)-.5)*1.4;
      over(c,vec3(1.,.95,.74),open*inside(d-1.3,.9)*lay(.8,p)*(1.-safe)*u_night);
    }
  }
  // Stars drawn by the reader
  for(int i=0;i<12;i++){
    vec4 d=u_drawn[i];
    if(d.z<=0.)continue;
    vec2 q=p-d.xy;if(dot(q,q)>1600.)continue;
    float grow=min(d.z*3.2,1.);grow=1.-(1.-grow)*(1.-grow);
    float rr=mix(10.,15.,d.w)*grow,sd=star(q,rr,d.w);
    vec3 col=mix(mix(vec3(1.,.78,.32),vec3(1.,.62,.55),step(.66,d.w)),vec3(.66,.90,.92),step(.85,d.w));
    float strokeA=lay(wax(p,.7+d.w,4.5,d.w*9.)*1.1+.12,p);
    over(c,col,open*inside(sd,.9)*(.6+.4*strokeA));
    over(c,vec3(1.,.9,.6),open*exp(-abs(length(q)-26.*min(d.z*1.8,1.))/2.)*max(0.,1.-d.z*1.6)*.7*lay(.7,p));
  }
  // Hills, trees, house
  float ya=hillY(p.x,0.)+(vn(p*vec2(.09,.2))-.5)*4.,yb=hillY(p.x,1.)+(vn(p*vec2(.1,.2)+9.)-.5)*4.;
  float ma=inside(ya-p.y,1.2);
  over(c,u_hillA*.93,open*ma*.95);
  over(c,mix(u_hillA,u_low,.24),open*ma*lay(wax(p,-.5,8.,31.)*.92,p)*.8);
  float hx=W<700.?W*.20:W*.5-300.,hy=hillY(hx,0.);
  // Trees
  for(int i=0;i<3;i++){
    float fi=float(i),tx=hx+mix(44.,118.,h11(fi*3.+1.))+fi*9.;
    if(abs(p.x-tx)<14.){
      vec2 t=p-vec2(tx,hillY(tx,0.)+2.);float hh=20.+9.*h11(fi+3.);
      float d=max(abs(t.x)-(t.y+hh)*.30,t.y)+(vn(p*.3+fi)-.5)*3.;d=max(d,-t.y-hh);
      over(c,u_hillB*.80,open*inside(d,1.)*(.55+.45*lay(wax(p,1.4,4.,fi+3.)*1.1,p)));
    }
  }
  // House
  vec2 q=p-vec2(hx,hy-6.);q+=(vec2(vn(p*.2),vn(p*.2+9.))-.5)*1.8;
  if(abs(q.x)<30.&&abs(q.y)<44.){
    float dim=mix(1.,.62,u_night);
    float chim=box(q-vec2(8.,-22.),vec2(2.6,6.));
    over(c,vec3(.55,.32,.30)*dim,open*inside(chim,.9));
    float wall=box(q-vec2(0.,-3.),vec2(13.,9.5));
    over(c,vec3(.93,.80,.62)*dim,open*inside(wall,.9)*(.72+.28*lay(wax(p,1.5,4.,3.)*1.1,p)));
    float roof=max(abs(q.x)-(q.y+26.)*1.25,q.y+11.5);
    over(c,vec3(.80,.36,.29)*dim,open*inside(roof,.9)*(.70+.30*lay(wax(p,.2,3.6,8.)*1.1,p)));
    float win=box(q-vec2(-4.5,-4.),vec2(3.4,3.4));
    float flick=.9+.1*sin(beat*1.3);
    over(c,mix(vec3(.55,.72,.84),vec3(1.,.86,.42)*flick,u_night),open*inside(win,.7));
    over(c,vec3(.50,.30,.26)*dim,open*inside(box(q-vec2(5.5,-.5),vec2(2.7,7.)),.7));
  }
  float wd=length(q-vec2(-4.5,-4.));
  over(c,vec3(1.,.80,.40),open*u_night*exp(-wd/9.)*.34);
  float mb=inside(yb-p.y,1.2);
  over(c,u_hillB*.95,open*mb*.84);
  over(c,mix(u_hillB,u_low,.20),open*mb*lay(wax(p,.42,9.,43.)*.92,p)*.8);
  over(c,u_hillB*.72,open*mb*lay(wax(p+9.,-.9,14.,51.)*.66,p)*.55);

  // Bare paper where the wax missed, more so lower down
  float bare=(1.-safe)*(1.-lay(.86-.34*smoothstep(.72,1.,p.y/H),p));
  c*=1.-bare*.55;
  c.rgb*=mix(1.,mix(.70,.94,u_night),u_dark);              // dim the day sky in dark mode
  gl_FragColor=c;
}
