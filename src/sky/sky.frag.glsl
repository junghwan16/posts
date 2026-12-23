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
// The day's story, see story.ts
uniform float u_house;         // x of the house
uniform vec3 u_ride;           // bicycle: x, direction, visibility
uniform vec3 u_flock;          // sheep: center x, spacing, how far asleep
uniform vec2 u_folk;           // shepherd, someone watching the stars
uniform vec2 u_home;           // lamp, chimney smoke
uniform vec3 u_poke;           // last tap on the hill: x, y, age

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
float pathY(float x){
  float away=smoothstep(u_house,u_house+110.,x);
  return hillY(x,0.)+mix(3.,13.,away)+2.5*sin(x*.045)*away;
}
// Paints one part of a figure and remembers where, so the paper grain leaves figures whole.
void fig(inout vec4 c,inout float ink,vec3 col,float d,float a){
  a*=inside(d,.62);over(c,col,a);ink=max(ink,a);
}
void main(){
  vec2 p=frag();vec4 c=vec4(0.);float ink=0.;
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
  float hx=u_house,hy=hillY(hx,0.),dim=mix(1.,.62,u_night);
  // Path from the house over the hill
  float road=inside(abs(p.y-pathY(p.x)-(vn(p*.12)-.5)*2.)-mix(2.,3.4,smoothstep(hx,W,p.x)),1.)*smoothstep(hx+1.,hx+5.,p.x)*step(p.x,W*.9);
  over(c,mix(vec3(.93,.83,.63),u_low,.18)*mix(1.,.52,u_night),open*road*(.45+.5*lay(wax(p,.1,4.,17.)*1.1,p)));

  // Someone on a bicycle
  vec2 b=p-vec2(u_ride.x,pathY(u_ride.x)+1.);
  if(u_ride.z>.5&&dot(b,b)<1600.){
    float lean=atan(pathY(u_ride.x+4.)-pathY(u_ride.x-4.),8.);
    b=rot(lean)*b;b.x*=u_ride.y;b=b/.84+(vec2(vn(p*.4+beat),vn(p*.4+beat+9.))-.5)*.7;
    float turn=u_ride.x*u_ride.y*.17;
    vec2 back=vec2(-7.4,-5.),front=vec2(7.4,-5.),pedal=2.5*vec2(cos(turn),sin(turn))+vec2(-.4,-5.);
    vec3 iron=vec3(.23,.20,.27)*mix(1.,.8,u_night);
    fig(c,ink,iron,abs(length(b-back)-4.5)-.62,open);
    fig(c,ink,iron,abs(length(b-front)-4.5)-.62,open);
    vec2 hip=vec2(-3.4,-13.2),knee=(hip+pedal)*.5+vec2(2.6,-.6);
    float frame=min(min(seg(b,back,vec2(-2.8,-10.6)),seg(b,vec2(-2.8,-10.6),vec2(5.4,-11.2))),min(seg(b,vec2(-.4,-5.),vec2(5.4,-11.2)),seg(b,vec2(4.8,-13.4),front)));
    fig(c,ink,vec3(.84,.27,.22)*dim,min(frame,seg(b,back,vec2(-.4,-5.)))-.72,open);
    fig(c,ink,vec3(.24,.32,.50)*dim,min(seg(b,hip,knee),seg(b,knee,pedal))-1.15,open);
    fig(c,ink,vec3(.96,.74,.28)*dim,min(seg(b,hip,vec2(-.2,-20.))-2.2,seg(b,vec2(.2,-18.6),vec2(5.,-13.8))-.95),open);
    fig(c,ink,vec3(.86,.35,.38)*dim,seg(b,vec2(-1.,-21.2),vec2(-7.5,-21.6+1.3*sin(u_time*7.+b.x*.5)))-.85,open); // scarf
    fig(c,ink,vec3(.98,.82,.69)*dim,length(b-vec2(1.,-24.4))-2.7,open);
    fig(c,ink,vec3(.33,.22,.19)*dim,max(length(b-vec2(.6,-25.))-3.,b.y+24.9),open);
    vec2 beam=b-vec2(8.,-11.);
    over(c,vec3(1.,.88,.52),open*u_night*step(0.,beam.x)*exp(-beam.x/11.)*inside(abs(beam.y-beam.x*.25)-1.-beam.x*.30,1.5)*.7);
  }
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
    float chim=box(q-vec2(8.,-22.),vec2(2.6,6.));
    over(c,vec3(.55,.32,.30)*dim,open*inside(chim,.9));
    float wall=box(q-vec2(0.,-3.),vec2(13.,9.5));
    over(c,vec3(.93,.80,.62)*dim,open*inside(wall,.9)*(.72+.28*lay(wax(p,1.5,4.,3.)*1.1,p)));
    float roof=max(abs(q.x)-(q.y+26.)*1.25,q.y+11.5);
    over(c,vec3(.80,.36,.29)*dim,open*inside(roof,.9)*(.70+.30*lay(wax(p,.2,3.6,8.)*1.1,p)));
    float win=box(q-vec2(-4.5,-4.),vec2(3.4,3.4));
    float flick=.9+.1*sin(beat*1.3);
    over(c,mix(vec3(.55,.72,.84)*mix(1.,.42,u_night),vec3(1.,.86,.42)*flick,u_home.x),open*inside(win,.7));
    over(c,vec3(.50,.30,.26)*dim,open*inside(box(q-vec2(5.5,-.5),vec2(2.7,7.)),.7));
  }
  float wd=length(q-vec2(-4.5,-4.));
  over(c,vec3(1.,.80,.40),open*u_home.x*u_night*exp(-wd/9.)*.34);
  // Smoke from the chimney
  for(int i=0;i<5;i++){
    float age=fract(u_time*.075+float(i)*.2);
    vec2 at=vec2(hx+8.+age*20.+3.*sin(age*7.+float(i)),hy-35.-age*36.);
    float puff=length(p-at)-2.-age*5.5+(vn(p*.35+float(i))-.5)*3.;
    over(c,mix(vec3(.97,.95,.93),vec3(.62,.66,.86),u_night),open*u_home.y*inside(puff,1.)*(1.-age)*smoothstep(0.,.12,age)*(.35+.5*lay(.62,p)));
  }

  // Someone sitting on the hill to watch the stars
  vec2 sit=p-vec2(hx-30.,hillY(hx-30.,0.)+2.);
  if(u_folk.y>.5&&abs(sit.x)<26.&&abs(sit.y)<26.){
    sit+=(vec2(vn(p*.4),vn(p*.4+9.))-.5)*.8;
    vec3 coat=vec3(.80,.42,.40)*.86;
    fig(c,ink,vec3(.45,.53,.76),min(seg(sit,vec2(0.,-1.6),vec2(5.4,-4.4)),seg(sit,vec2(5.4,-4.4),vec2(8.,-.6)))-1.2,open);
    fig(c,ink,coat,seg(sit,vec2(0.,-2.4),vec2(-1.6,-8.4))-2.6,open);
    fig(c,ink,coat*.86,seg(sit,vec2(-1.8,-7.6),vec2(-5.6,-1.4))-.95,open);
    fig(c,ink,vec3(.86,.70,.60),length(sit-vec2(-2.4,-13.4))-2.6,open);
    fig(c,ink,vec3(.30,.21,.22),max(length(sit-vec2(-2.7,-13.8))-2.9,(sit.x+2.3)*.8+(sit.y+13.6)*.6),open);
    // The dog, curled up alongside
    vec2 z=sit-vec2(-14.,-1.6);
    fig(c,ink,vec3(.60,.42,.28)*.8,min(length(z*vec2(.72,1.))-2.9+.25*sin(u_time*1.6),length(z-vec2(3.6,.4))-1.7),open);
  }
  // Sheep
  float asleep=u_flock.z,gap=u_flock.y;
  for(int i=0;i<6;i++){
    float fi=float(i),k=h11(fi*2.3+5.),k2=h11(fi*5.1+2.);
    float stroll=sin(u_time*(.10+.05*k)+fi*2.4)*(1.-asleep);
    float x=u_flock.x+(fi-2.5)*gap+(k-.5)*8.+stroll*9.;
    float y=hillY(x,0.)+24.+mod(fi*7.,16.)+k2*3.;
    float near=1.-smoothstep(24.,52.,length(vec2(x,y)-u_poke.xy));
    y-=abs(sin(u_poke.z*6.2832))*7.*near*step(u_poke.z,1.)*(1.-asleep);
    vec2 s=p-vec2(x,y);
    if(dot(s,s)>340.)continue;
    float face=cos(u_time*(.10+.05*k)+fi*2.4)>0.?1.:-1.;if(asleep>.5)face=k>.5?1.:-1.;
    s.x*=face;s=s/(.82+.16*k2)+(vec2(vn(p*.4+beat*.3),vn(p*.4+beat*.3+9.))-.5)*.6;
    float graze=smoothstep(-.2,.3,sin(u_time*(.35+.2*k2)+fi*1.9))*(1.-asleep);
    float step_=sin(u_time*5.+fi)*.9*abs(cos(u_time*(.10+.05*k)+fi*2.4))*(1.-graze);
    vec3 dark=vec3(.27,.23,.27)*mix(1.,.8,u_night),wool=mix(vec3(1.,.98,.93),vec3(.66,.70,.88),u_night);
    if(asleep<.5){
      float legs=min(min(seg(s,vec2(-3.6,-4.),vec2(-3.8+step_,0.)),seg(s,vec2(-2.,-4.),vec2(-1.8-step_,0.))),min(seg(s,vec2(2.,-4.),vec2(1.9+step_,0.)),seg(s,vec2(3.6,-4.),vec2(3.8-step_,0.))));
      fig(c,ink,dark,legs-.62,open);
    }
    vec2 w=s-vec2(0.,mix(-6.2,-3.6,asleep));
    float puffs=length(w*vec2(.66,1.))-3.5-.75*abs(sin(atan(w.y,w.x*.66)*3.5+fi));
    fig(c,ink,wool,puffs,open);
    over(c,wool*vec3(.82,.84,.90),open*inside(puffs+.4,.6)*smoothstep(-.4,2.6,w.y)*.75);
    vec2 nose=mix(vec2(6.2,-8.),vec2(7.,-1.9),graze);nose=mix(nose,vec2(5.8,-3.),asleep);
    fig(c,ink,dark,length((s-nose)*vec2(.86,1.))-1.9,open);
    fig(c,ink,dark,seg(s,nose+vec2(-1.2,-1.2),nose+vec2(-2.8,-1.))-.55,open);
  }

  // The shepherd and the dog
  if(u_folk.x>.5){
    float x=u_flock.x-gap*3.1-4.+4.*sin(u_time*.13),y=hillY(x,0.)+30.;
    vec2 m=p-vec2(x,y);
    if(abs(m.x)<16.&&abs(m.y)<32.){
      m=m/.95+(vec2(vn(p*.4+beat*.3),vn(p*.4+beat*.3+9.))-.5)*.7;
      fig(c,ink,vec3(.55,.38,.25)*dim,min(seg(m,vec2(6.6,0.),vec2(6.2,-17.)),abs(length(m-vec2(4.6,-17.4))-1.7)+step(-17.2,m.y)*3.)-.55,open);
      fig(c,ink,vec3(.30,.27,.33)*dim,min(seg(m,vec2(-1.3,-4.),vec2(-1.5,0.)),seg(m,vec2(1.3,-4.),vec2(1.5,0.)))-.9,open);
      float coat=max(abs(m.x)-1.9-(m.y+13.)*.22,max(m.y+3.2,-m.y-13.4));
      fig(c,ink,vec3(.30,.50,.62)*dim,min(coat,seg(m,vec2(1.2,-11.6),vec2(6.2,-9.6))-.95),open);
      fig(c,ink,vec3(.98,.82,.69)*dim,length(m-vec2(.2,-15.8))-2.5,open);
      fig(c,ink,vec3(.92,.74,.36)*dim,min(seg(m,vec2(-4.4,-17.2),vec2(4.6,-17.2))-.75,box(m-vec2(.1,-18.7),vec2(2.3,1.5))),open);
    }
    float run=sin(u_time*.31),dx=u_flock.x+run*gap*3.3,dy=hillY(dx,0.)+37.+2.*cos(u_time*.31);
    vec2 d=p-vec2(dx,dy);
    if(abs(d.x)<14.&&abs(d.y)<16.){
      d.x*=cos(u_time*.31)>0.?1.:-1.;d=d/.92;
      float trot=sin(u_time*11.)*1.5*smoothstep(.15,.5,abs(cos(u_time*.31)));
      vec3 fur=vec3(.62,.41,.25)*dim;
      float legs=min(min(seg(d,vec2(-3.2,-3.6),vec2(-3.4+trot,0.)),seg(d,vec2(-2.2,-3.6),vec2(-2.2-trot,0.))),min(seg(d,vec2(2.4,-3.6),vec2(2.4-trot,0.)),seg(d,vec2(3.2,-3.6),vec2(3.4+trot,0.))));
      fig(c,ink,fur*.8,legs-.6,open);
      fig(c,ink,fur,min(seg(d,vec2(-3.,-4.6),vec2(3.,-4.8))-1.6,min(length(d-vec2(5.2,-7.))-1.75,seg(d,vec2(5.4,-6.7),vec2(7.4,-6.4))-.7)),open);
      fig(c,ink,fur*.7,min(seg(d,vec2(4.4,-8.),vec2(3.6,-6.4)),seg(d,vec2(-4.2,-5.2),vec2(-6.4,-8.+sin(u_time*9.))))-.7,open);
    }
  }

  float mb=inside(yb-p.y,1.2);
  ink*=1.-mb;
  over(c,u_hillB*.95,open*mb*.84);
  over(c,mix(u_hillB,u_low,.20),open*mb*lay(wax(p,.42,9.,43.)*.92,p)*.8);
  over(c,u_hillB*.72,open*mb*lay(wax(p+9.,-.9,14.,51.)*.66,p)*.55);

  // Bare paper where the wax missed, more so lower down
  float bare=(1.-safe)*(1.-ink)*(1.-lay(.86-.34*smoothstep(.72,1.,p.y/H),p));
  c*=1.-bare*.55;
  c.rgb*=mix(1.,mix(.70,.94,u_night),u_dark);              // dim the day sky in dark mode
  gl_FragColor=c;
}
