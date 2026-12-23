// Everything that moves, drawn over the painted backdrop on every frame. See story.ts for who is out when.
uniform sampler2D u_backdrop;
uniform vec3 u_sun,u_moon; // x, y, visibility
uniform float u_cloud;     // 0..1
uniform float u_open;      // how much is colored in, 0..1
uniform vec2 u_ptr;        // pointer
uniform float u_glow;      // light around the pointer, 0..1
uniform float u_shift;     // -1..1, how far the pointer is to the side: nearer layers shift more
uniform vec4 u_drawn[12];  // left by taps on the sky: x, y, age, seed. Stars at night, birds by day
uniform vec3 u_poke;       // last tap on the meadow: x, y, age
uniform float u_still;
uniform vec3 u_rideA,u_rideB; // bicycles: x, direction, visibility
uniform vec3 u_flock;      // sheep: center x, spacing, how far asleep
uniform vec3 u_folk;       // shepherd, child with a kite, someone watching the stars
uniform vec4 u_lamps;      // windows of the four houses
uniform vec2 u_smoke;      // chimneys of the house and of the village
uniform vec2 u_train;      // x, visibility
uniform vec3 u_balloon;    // x, y, visibility
uniform vec3 u_birds;      // x, y, visibility

float beat;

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
// Paints one part of a figure.
void fig(inout vec4 c,vec3 col,float d,float a){over(c,col,a*inside(d,.62));}
vec2 shake(vec2 p,float t){return (vec2(vn(p*.4+t),vn(p*.4+t+9.))-.5)*.7;}
vec4 layer(float i,vec2 p){return texture2D(u_backdrop,vec2(p.x/u_res.x,(i+clamp(1.-p.y/u_res.y,.002,.998))/3.));}

// A bird on the wing, seen from far off.
float wings(vec2 q,float flap){
  q.x=abs(q.x);
  vec2 bend=vec2(3.4,-2.6*flap-1.);
  return min(seg(q,vec2(0.),bend),seg(q,bend,vec2(7.,-4.6*flap+.6)))-.75;
}

void drawSky(inout vec4 c,vec2 p,float safe){
  float W=u_res.x,H=u_res.y,show=1.-safe;
  if(u_night>.01){
    // Stars
    float cell=58.;vec2 id=floor(p/cell),f=(fract(p/cell)-.5)*cell;
    float r=h21(id+3.),r2=h21(id+19.),r3=h21(id+41.);
    vec2 ctr=(vec2(r2,r3)-.5)*28.,wp=id*cell+cell*.5+ctr;
    if(r>.56&&wp.y<H*.56&&distance(wp,u_moon.xy)>58.&&headerMask(wp)<.35){
      float tw=.5+.5*sin(u_time*(1.4+2.2*r2)+r*40.),near=u_glow*exp(-dot(wp-u_ptr,wp-u_ptr)/6000.);
      float d=star(rot(.25*sin(u_time*.8+r*20.))*(f-ctr),mix(4.8,9.4,r3)*(1.+.22*tw+.4*near),r2);
      over(c,mix(vec3(1.,.80,.36),vec3(1.,.93,.66),step(.5,r2)),inside(d,.8)*u_night*(.55+.45*tw+near)*(.7+.3*lay(.72,p)));
    }
    vec2 i2=floor(p/23.),f2=(fract(p/23.)-.5)*23.;float q=h21(i2+77.);
    if(q>.66){
      vec2 c2=(vec2(h21(i2+5.),h21(i2+91.))-.5)*13.;
      over(c,vec3(.93,.94,1.),inside(length(f2-c2)-mix(.6,1.5,h21(i2+31.)),.6)*step(p.y,H*.60)*u_night*show*(.45+.55*sin(u_time*(1.+3.*q)+q*50.)));
    }
    // Shooting stars
    float cyc=floor(u_time/6.),k=(u_time-cyc*6.-2.)/.9;
    if(k>0.&&k<1.6&&u_still<.5){
      vec2 a=vec2(W*(.10+.65*h11(cyc+4.)),H*(.22+.14*h11(cyc+9.))),v=vec2(150.,54.)*u_scale;
      float d=seg(p,a+v*clamp(k-.5,0.,1.),a+v*clamp(k,0.,1.)+.01)+(vn(p*.3)-.5)*1.2;
      over(c,vec3(1.,.95,.74),inside(d-1.3,.9)*show*u_night);
    }
  }
  if(u_moon.z>.01){
    vec2 m=p-u_moon.xy;float d=length(m);
    if(d<130.){
      float ring=wax(vec2(m.x/max(d,1.)*30.,d-u_time*3.*(1.-u_still)),0.,11.,21.);
      over(c,vec3(.72,.76,.98),lay(ring*1.05,p)*exp(-max(d-24.,0.)/34.)*u_moon.z*.62*show);
      float cres=inside(max(d-25.+(vn(p*.16+beat*.4)-.5)*2.6,-(length(m-vec2(12.,-7.))-22.+(vn(p*.2+4.)-.5)*2.)),1.1)*u_moon.z;
      over(c,vec3(.99,.84,.44),cres);
      over(c,vec3(1.,.95,.72),cres*lay(wax(p,1.,5.,5.)*.95,p));
    }
  }
  if(u_sun.z>.01){
    vec2 s=p-u_sun.xy;float d=length(s);
    if(d<140.){
      float n=atan(s.y,s.x)/6.28318*12.+u_time*.12*(1.-u_still);
      over(c,vec3(1.,.86,.55),exp(-max(d-24.,0.)/40.)*.5*u_sun.z*show);
      float len=46.+6.*sin(u_time*1.7+floor(n+.5)*2.4)*(1.-u_still);
      over(c,vec3(.98,.60,.24),inside(abs(fract(n)-.5)*-d*.52+d*.26-2.3,1.)*step(32.,d)*inside(d-len,1.5)*lay(.75,p)*u_sun.z*show);
      float disc=inside(d-24.+(vn(p*.15+beat*.4)-.5)*3.,1.2)*u_sun.z;
      over(c,vec3(.98,.66,.26),disc);
      over(c,vec3(1.,.82,.42),disc*lay(wax(p,.8,6.,9.)*.95,p));
    }
  }
  over(c,mix(vec3(1.,.93,.7),vec3(.62,.70,1.),u_night),u_glow*exp(-dot(p-u_ptr,p-u_ptr)/9000.)*.30*lay(.66,p)*show);

  // Clouds, in two depths
  if(u_cloud>.01&&p.y>H*.12&&p.y<H*.58){
    for(int i=0;i<6;i++){
      float fi=float(i),far=mod(fi,2.),s=mix(1.5,.95,far)*(.85+.4*h11(fi+8.))*u_scale;
      vec2 at=vec2(mod(W*(.08+.17*fi)+u_time*mix(9.,4.5,far)+u_shift*mix(12.,5.,far)+100.,W+200.)-100.,H*(.27+.20*h11(fi+2.)));
      vec2 q=(p-at)/s;
      if(abs(q.x)<34.&&abs(q.y)<20.){
        float d=length(q*vec2(1.,1.25))-13.;
        d=min(d,length((q-vec2(16.,4.))*vec2(1.,1.2))-10.);d=min(d,length((q+vec2(17.,-4.))*vec2(1.,1.2))-9.);
        d=max(d,q.y-10.)*s+(vn(p*.12+fi-at*.1)-.5)*5.;
        over(c,mix(vec3(1.,.99,.97),u_low,.12+.18*far),inside(d,1.5)*u_cloud*(.34+.62*lay(wax(p-at,.12,7.,fi)*1.05,p-at))*show);
      }
    }
  }
  // Hot-air balloon
  if(u_balloon.z>.01){
    vec2 q=(p-u_balloon.xy)/u_scale;q=rot(.05*sin(u_time*.7))*q;
    if(abs(q.x)<26.&&abs(q.y)<44.){
      float env=max(length(q)-18.,abs(q.x)+q.y*.62-17.6);
      float a=u_balloon.z*show,strip=floor(q.x/sqrt(max(1.-q.y*q.y/420.,.08))/7.2+.5);
      vec3 col=mod(strip,2.)<.5?vec3(.90,.36,.30):vec3(.99,.86,.58);
      fig(c,vec3(.45,.33,.26),min(seg(q,vec2(-6.,15.),vec2(-3.4,27.)),seg(q,vec2(6.,15.),vec2(3.4,27.)))-.5,a);
      fig(c,col*(.86+.14*lay(.62,p)),env,a);
      fig(c,vec3(.66,.44,.27),box(q-vec2(0.,29.),vec2(4.2,3.2)),a);
      fig(c,vec3(.98,.82,.69),length(q-vec2(-.6,23.6))-1.8,a);
      over(c,vec3(1.,.72,.30),a*exp(-length(q-vec2(0.,18.))/3.)*(.5+.5*sin(u_time*9.))*.8);
    }
  }
  // Birds
  if(u_birds.z>.5){
    for(int i=0;i<5;i++){
      float fi=float(i),row=ceil(fi*.5),side=mod(fi,2.)<.5?1.:-1.;
      vec2 q=(p-u_birds.xy-vec2(-15.*row,9.*row*side+4.*sin(u_time*1.3+fi))*u_scale)/u_scale;
      if(dot(q,q)<120.){
        float flap=sin(u_time*8.5+fi*1.3)*(.35+.65*smoothstep(-.2,.4,sin(u_time*.9+fi)));
        fig(c,mix(vec3(.25,.27,.36),u_mid,.15),wings(q,flap),show);
      }
    }
  }
  // Left by taps: a star at night, birds that take off by day
  for(int i=0;i<12;i++){
    vec4 d=u_drawn[i];
    if(d.z<=0.)continue;
    vec2 q=p-d.xy;
    if(u_night>.5){
      if(dot(q,q)>1700.)continue;
      vec3 col=mix(mix(vec3(1.,.78,.32),vec3(1.,.55,.50),step(.40,d.w)),vec3(.45,.74,.80),step(.72,d.w));
      float grow=min(d.z*3.2,1.);grow=1.-(1.-grow)*(1.-grow);
      over(c,mix(col,vec3(1.,.9,.6),.25),inside(star(q,mix(11.,17.,d.w)*grow*(1.+.08*sin(u_time*3.+d.w*9.)),d.w),.9)*(.62+.38*lay(.72,p)));
      over(c,vec3(1.,.9,.6),exp(-abs(length(q)-30.*min(d.z*1.8,1.))/2.)*max(0.,1.-d.z*1.6)*.7*lay(.7,p));
    }else if(u_still<.5&&d.z<7.){
      // Three take off together, each a little apart, and climb out of sight
      float side=d.w<.5?-1.:1.,a=min(d.z*5.,1.)*(1.-smoothstep(5.,7.,d.z))*show;
      for(int k=0;k<3;k++){
        float n=float(k),t=max(d.z-n*.16,0.),go=t*t/(t+.7);
        vec2 b=q-vec2(side*(26.+7.*n)*go+(n-1.)*13.*min(t*2.,1.),-(23.-5.*n)*go-n*5.+2.5*sin(t*2.6+n*2.))*u_scale;
        b/=u_scale*mix(1.,.72,min(t/6.,1.));
        if(dot(b,b)>120.)continue;
        float flap=sin(t*mix(17.,9.,min(t*.6,1.))+n*1.7);
        fig(c,mix(vec3(.25,.27,.36),u_mid,.15),wings(b,flap),a);
      }
    }
  }
}

void drawTrain(inout vec4 c,vec2 p){
  float H=u_res.y;vec2 q=(p-vec2(u_train.x,H*.748))/u_scale;
  if(u_train.y<.5||q.y>1.||q.y<-34.||abs(q.x)>110.)return;
  float open=inside(p.y-landY(p.x)+1.,1.),dim=mix(1.,.55,u_night);
  if(q.x>-78.&&q.x<14.&&q.y>-15.){
    float n=floor((q.x+78.)/15.),x=mod(q.x+78.,15.)-7.5;
    bool engine=q.x>-3.;
    if(engine){
      x=q.x-5.;
      fig(c,vec3(.24,.28,.40)*dim,min(box(vec2(x,q.y+4.6),vec2(7.,3.)),min(box(vec2(x+4.4,q.y+8.),vec2(2.8,3.4)),box(vec2(x-4.6,q.y+9.),vec2(1.2,2.)))),open);
      over(c,vec3(1.,.88,.52),open*u_night*exp(-length(vec2(max(x-7.,0.)*.4,q.y+4.6))/3.)*step(6.,x));
    }else{
      vec3 car=mod(n,2.)<.5?vec3(.82,.40,.32):vec3(.90,.72,.42);
      fig(c,car*dim,box(vec2(x,q.y+5.),vec2(6.6,3.4)),open);
      float win=box(vec2(mod(x+6.,4.)-2.,q.y+5.8),vec2(1.1,1.3));
      over(c,mix(vec3(.72,.84,.90),vec3(1.,.88,.50),u_night),open*inside(win,.4)*step(abs(x),5.8));
    }
    fig(c,vec3(.18,.17,.22)*dim,length(vec2(mod(q.x,5.)-2.5,q.y+1.2))-1.3,open);
  }
  for(int i=0;i<5;i++){
    float age=fract(u_time*.45+float(i)*.2);
    vec2 at=vec2(9.6-age*42.,-12.-age*12.);
    over(c,mix(vec3(1.,.98,.96),vec3(.62,.66,.86),u_night),open*inside(length(q-at)-1.8-age*4.4+(vn(p*.35)-.5)*2.,.8)*(1.-age)*.75);
  }
}

void bicycle(inout vec4 c,vec2 p,vec3 ride,vec3 coat,vec3 iron){
  vec2 b=p-vec2(ride.x,pathY(ride.x)+1.);
  if(ride.z<.5||dot(b,b)>1700.*u_scale)return;
  float dim=mix(1.,.62,u_night),turn=ride.x*ride.y*.17/u_scale;
  b=rot(atan(pathY(ride.x+4.)-pathY(ride.x-4.),8.))*b;b.x*=ride.y;b=b/(.84*u_scale)+shake(p,beat);
  b.y+=.5*abs(sin(turn*2.));
  vec2 back=vec2(-7.4,-5.),front=vec2(7.4,-5.),pedal=2.6*vec2(cos(turn),sin(turn))+vec2(-.4,-5.),other=2.6*vec2(-cos(turn),-sin(turn))+vec2(-.4,-5.);
  vec2 hip=vec2(-3.4,-13.2);
  vec3 jeans=vec3(.24,.32,.50)*dim,dark=vec3(.23,.20,.27);
  fig(c,jeans*.75,min(seg(b,hip,(hip+other)*.5+vec2(2.6,-.6)),seg(b,(hip+other)*.5+vec2(2.6,-.6),other))-1.1,1.);
  for(int i=0;i<2;i++){
    vec2 w=b-(i==0?back:front);
    fig(c,dark,abs(length(w)-4.5)-.62,1.);
    vec2 s=rot(turn*1.4)*w;over(c,dark,inside(min(abs(s.x),abs(s.y))-.2,.45)*step(length(w),4.4)*.6);
  }
  float frame=min(min(seg(b,back,vec2(-2.8,-10.6)),seg(b,vec2(-2.8,-10.6),vec2(5.4,-11.2))),min(seg(b,vec2(-.4,-5.),vec2(5.4,-11.2)),seg(b,vec2(4.8,-13.4),front)));
  fig(c,iron*dim,min(frame,seg(b,back,vec2(-.4,-5.)))-.72,1.);
  fig(c,jeans,min(seg(b,hip,(hip+pedal)*.5+vec2(2.6,-.6)),seg(b,(hip+pedal)*.5+vec2(2.6,-.6),pedal))-1.15,1.);
  fig(c,coat*dim,min(seg(b,hip,vec2(-.2,-20.))-2.2,seg(b,vec2(.2,-18.6),vec2(5.,-13.8))-.95),1.);
  fig(c,iron*dim,seg(b,vec2(-1.,-21.2),vec2(-8.,-21.8+1.8*sin(u_time*9.+b.x*.6)))-.85,1.); // scarf
  fig(c,vec3(.98,.82,.69)*dim,length(b-vec2(1.,-24.4))-2.7,1.);
  fig(c,vec3(.33,.22,.19)*dim,max(length(b-vec2(.6,-25.))-3.,b.y+24.9),1.);
  vec2 beam=b-vec2(8.,-11.);
  over(c,vec3(1.,.88,.52),u_night*step(0.,beam.x)*exp(-beam.x/13.)*inside(abs(beam.y-beam.x*.25)-1.-beam.x*.30,1.5)*.7);
}

void drawTree(inout vec4 c,vec2 p,float x,float seed){
  vec2 t=(p-vec2(x,landY(x)+2.))/u_scale;
  if(abs(t.x)>15.||t.y>3.||t.y<-36.)return;
  float hh=22.+11.*h11(seed+3.);
  t.x-=t.y*t.y*.0035*sin(u_time*1.5+x*.02)*(1.-u_still)+t.y*.02*sin(u_time*3.1+seed)*(1.-u_still);
  if(h11(seed+7.)>.45){
    float d=max(abs(t.x)-(t.y+hh)*.30,t.y)+(vn(p*.3+seed)-.5)*3.;
    over(c,u_hillB*.80,inside(max(d,-t.y-hh),1.)*(.6+.4*lay(wax(p,1.4,4.,seed)*1.1,p)));
  }else{
    fig(c,vec3(.42,.30,.24)*mix(1.,.6,u_night),box(t-vec2(0.,-5.),vec2(1.2,6.)),1.);
    float d=min(length(t-vec2(0.,-hh*.62))-8.4,min(length(t-vec2(-5.4,-hh*.44))-5.6,length(t-vec2(5.4,-hh*.46))-5.4))+(vn(p*.3+seed)-.5)*3.;
    over(c,mix(u_hillB,u_hillA,.35)*.86,inside(d,1.)*(.62+.38*lay(wax(p,.8,4.,seed)*1.1,p)));
  }
}

void drawHomes(inout vec4 c,vec2 p){
  for(int i=0;i<4;i++){
    vec2 h=houseAt(i),q=inHouse(p,h);
    if(abs(q.x)>46.||q.y>26.||q.y<-82.)continue;
    float lamp=i==0?u_lamps.x:i==1?u_lamps.y:i==2?u_lamps.z:u_lamps.w;
    vec2 w=q-vec2(-4.5,-4.);
    over(c,mix(vec3(.55,.72,.84)*mix(1.,.42,u_night),vec3(1.,.86,.42)*(.92+.08*sin(u_time*6.+float(i)*3.)),lamp),inside(box(w,vec2(3.4,3.4)),.7));
    // Someone passes by the window now and then
    over(c,vec3(.45,.27,.20),lamp*u_night*inside(min(length(w-vec2(6.*sin(u_time*.5+float(i)*2.),-.4))-1.2,box(w-vec2(6.*sin(u_time*.5+float(i)*2.),2.4),vec2(1.5,1.6))),.5)*inside(box(w,vec2(3.2,3.2)),.3)*.8);
    over(c,vec3(1.,.80,.40),lamp*u_night*exp(-length(w)/10.)*.36);
    float smoke=i==0?u_smoke.x:i==2?u_smoke.y:0.;
    if(smoke>.01&&q.y<-24.){
      for(int k=0;k<5;k++){
        float age=fract(u_time*.13+float(k)*.2+float(i)*.07);
        vec2 at=vec2(8.+age*22.+4.*sin(age*6.+u_time*.8),-29.-age*44.);
        float puff=length(q-at)-1.8-age*6.4+(vn(p*.3+float(k))-.5)*3.;
        over(c,mix(vec3(.97,.95,.93),vec3(.62,.66,.86),u_night),smoke*inside(puff,1.)*(1.-age)*smoothstep(0.,.12,age)*.62);
      }
    }
  }
  // Sails of the windmill
  vec2 m=(p-vec2(millX(),landY(millX())-32.*u_scale))/u_scale;
  if(dot(m,m)<760.){
    float dim=mix(1.,.62,u_night);vec2 s=rot(u_time*.9*(1.-u_still)+.4)*m;
    if(abs(s.y)>abs(s.x))s=vec2(s.y,-s.x);
    s*=sign(s.x);
    fig(c,vec3(.46,.32,.26)*dim,seg(s,vec2(0.),vec2(25.,0.))-.65,1.);
    float sail=box(s-vec2(15.5,2.9),vec2(9.,2.5));
    over(c,vec3(.99,.95,.86)*dim,inside(sail,.6)*.94);
    over(c,vec3(.80,.40,.34)*dim,inside(sail,.6)*step(.72,fract(s.x*.22))*.8);
    fig(c,vec3(.46,.32,.26)*dim,length(m)-1.8,1.);
  }
}

void drawSheep(inout vec4 c,vec2 p){
  float asleep=u_flock.z,gap=u_flock.y;
  for(int i=0;i<8;i++){
    float fi=float(i),k=h11(fi*2.3+5.),k2=h11(fi*5.1+2.),pace=.22+.12*k;
    float x=u_flock.x+(fi-3.5)*gap+(k-.5)*10.+sin(u_time*pace+fi*2.4)*20.*u_scale*(1.-asleep);
    if(abs(p.x-x)>18.*u_scale)continue;
    float y=landY(x)+u_res.y*.100+mod(fi*7.,17.)/17.*u_res.y*.052;
    float near=1.-smoothstep(40.,90.,length(vec2(x,y)-u_poke.xy));
    y-=abs(sin(u_poke.z*6.2832))*12.*near*step(u_poke.z,1.5)*(1.-asleep)*u_scale;
    vec2 s=p-vec2(x,y);
    if(dot(s,s)>420.*u_scale*u_scale)continue;
    float go=cos(u_time*pace+fi*2.4),face=go>0.?1.:-1.;if(asleep>.5)face=k>.5?1.:-1.;
    s.x*=face;s=s/((.88+.18*k2)*u_scale)+shake(p,beat*.3);
    float graze=smoothstep(.0,.3,sin(u_time*(.5+.3*k2)+fi*1.9))*(1.-asleep)*(1.-near*step(u_poke.z,1.5));
    float walk=sin(u_time*9.+fi)*1.5*abs(go)*(1.-graze);
    s.y+=.4*abs(walk);
    vec3 dark=vec3(.27,.23,.27)*mix(1.,.8,u_night),wool=mix(vec3(1.,.98,.93),vec3(.66,.70,.88),u_night);
    if(asleep<.5){
      float legs=min(min(seg(s,vec2(-3.6,-4.),vec2(-3.8+walk,0.)),seg(s,vec2(-2.,-4.),vec2(-1.8-walk,0.))),min(seg(s,vec2(2.,-4.),vec2(1.9+walk,0.)),seg(s,vec2(3.6,-4.),vec2(3.8-walk,0.))));
      fig(c,dark,legs-.62,1.);
    }
    vec2 w=s-vec2(0.,mix(-6.2,-3.6-.35*sin(u_time*1.4+fi),asleep));
    float puffs=length(w*vec2(.66,1.))-3.5-.75*abs(sin(atan(w.y,w.x*.66)*3.5+fi));
    fig(c,wool,puffs,1.);
    over(c,wool*vec3(.82,.84,.90),inside(puffs+.4,.6)*smoothstep(-.4,2.6,w.y)*.75);
    vec2 nose=mix(mix(vec2(6.2,-8.),vec2(7.,-1.9+.4*sin(u_time*7.+fi)),graze),vec2(5.8,-3.),asleep);
    fig(c,dark,length((s-nose)*vec2(.86,1.))-1.9,1.);
    fig(c,dark,seg(s,nose+vec2(-1.2,-1.2),nose+vec2(-2.8,-1.))-.55,1.);
  }
}

void drawFolk(inout vec4 c,vec2 p){
  float W=u_res.x,H=u_res.y,dim=mix(1.,.62,u_night),gap=u_flock.y;
  vec3 skin=vec3(.98,.82,.69)*dim;
  if(u_folk.x>.5){
    // Shepherd, waving now and then
    float x=u_flock.x-gap*4.6+9.*sin(u_time*.25);
    vec2 m=(p-vec2(x,landY(x)+H*.105))/(.95*u_scale);
    if(abs(m.x)<17.&&abs(m.y)<34.){
      m+=shake(p,beat*.3);
      float wave=smoothstep(.5,.8,sin(u_time*.6)),walk=1.3*sin(u_time*5.)*abs(cos(u_time*.25));
      fig(c,vec3(.55,.38,.25)*dim,min(seg(m,vec2(6.6,0.),vec2(6.2,-17.)),abs(length(m-vec2(4.6,-17.4))-1.7)+step(-17.2,m.y)*3.)-.55,1.);
      fig(c,vec3(.30,.27,.33)*dim,min(seg(m,vec2(-1.3,-4.),vec2(-1.5+walk,0.)),seg(m,vec2(1.3,-4.),vec2(1.5-walk,0.)))-.9,1.);
      vec2 hand=mix(vec2(-4.6,-6.4),vec2(-6.6,-18.+1.6*sin(u_time*10.)),wave);
      float coat=max(abs(m.x)-1.9-(m.y+13.)*.22,max(m.y+3.2,-m.y-13.4));
      fig(c,vec3(.30,.50,.62)*dim,min(coat,min(seg(m,vec2(1.2,-11.6),vec2(6.2,-9.6)),seg(m,vec2(-1.2,-11.6),hand))-.95),1.);
      fig(c,skin,length(m-vec2(.2,-15.8))-2.5,1.);
      fig(c,vec3(.92,.74,.36)*dim,min(seg(m,vec2(-4.4,-17.2),vec2(4.6,-17.2))-.75,box(m-vec2(.1,-18.7),vec2(2.3,1.5))),1.);
    }
    // Dog, running round the flock
    float run=u_time*.62,dx=u_flock.x+sin(run)*gap*4.6;
    vec2 d=p-vec2(dx,landY(dx)+H*(.135+.026*cos(run)));
    if(abs(d.x)<16.*u_scale&&abs(d.y)<18.*u_scale){
      d.x*=cos(run)>0.?1.:-1.;d/=.96*u_scale;
      float trot=sin(u_time*16.)*2.2*smoothstep(.1,.4,abs(cos(run)));d.y+=.5*abs(trot);
      vec3 fur=vec3(.62,.41,.25)*dim;
      float legs=min(min(seg(d,vec2(-3.2,-3.6),vec2(-3.4+trot,0.)),seg(d,vec2(-2.2,-3.6),vec2(-2.2-trot,0.))),min(seg(d,vec2(2.4,-3.6),vec2(2.4-trot,0.)),seg(d,vec2(3.2,-3.6),vec2(3.4+trot,0.))));
      fig(c,fur*.8,legs-.6,1.);
      fig(c,fur,min(seg(d,vec2(-3.,-4.6),vec2(3.,-4.8))-1.6,min(length(d-vec2(5.2,-7.))-1.75,seg(d,vec2(5.4,-6.7),vec2(7.4,-6.4))-.7)),1.);
      fig(c,fur*.7,min(seg(d,vec2(4.4,-8.),vec2(3.6,-6.4)),seg(d,vec2(-4.2,-5.2),vec2(-6.4,-8.+1.6*sin(u_time*13.))))-.7,1.);
    }
  }
  if(u_folk.y>.5){
    // Child running with a kite
    float r=u_time*.5,x=mix(u_place.x,u_place.y,.56)+sin(r)*W*.055,dir=cos(r)>0.?1.:-1.,y=landY(x)+H*.106;
    vec2 k=vec2(x-dir*18.*u_scale*abs(cos(r))+W*.03+12.*sin(u_time*.9),y-H*(.36+.03*sin(u_time*1.3)));
    vec2 hand=vec2(x+dir*4.*u_scale,y-13.*u_scale);
    if(p.y<y+3.&&p.y>k.y-30.&&abs(p.x-x)<W*.05+70.){
      vec2 v=k-hand;float t=clamp(dot(p-hand,v)/dot(v,v),0.,1.);
      vec2 on=hand+v*t+normalize(vec2(-v.y,v.x))*9.*sin(t*3.14159);
      over(c,mix(vec3(.30,.30,.36),u_mid,.2),inside(length(p-on)-.4,.6)*.75);
      vec2 q=rot(.35+.28*sin(u_time*2.1))*(p-k)/u_scale;
      float dia=abs(q.x)*1.25+abs(q.y+1.5)*.86-9.;
      fig(c,q.x*(q.y+1.5)>0.?vec3(.95,.45,.38):vec3(.98,.80,.36),dia,1.);
      vec2 z=q-vec2(1.6*sin(q.y*.4-u_time*6.),0.);
      fig(c,vec3(.33,.55,.68),max(abs(z.x)-.5-1.6*step(.62,fract(q.y*.16)),max(8.-q.y,q.y-27.)),1.);
    }
    vec2 m=(p-vec2(x,y))/(.80*u_scale);m.x*=dir;
    if(abs(m.x)<13.&&abs(m.y)<26.){
      float step_=sin(u_time*12.)*3.*abs(cos(r));m.y+=.7*abs(step_)*.5;
      fig(c,vec3(.30,.36,.52),min(seg(m,vec2(-.6,-5.),vec2(-.8+step_,0.)),seg(m,vec2(.8,-5.),vec2(.8-step_,0.)))-1.,1.);
      fig(c,vec3(.93,.52,.56),min(seg(m,vec2(0.,-5.6),vec2(.4,-10.4))-2.3,seg(m,vec2(.6,-10.),vec2(5.,-13.6))-.9),1.);
      fig(c,skin,length(m-vec2(.8,-14.8))-2.7,1.);
      fig(c,vec3(.36,.23,.18),min(max(length(m-vec2(.4,-15.4))-3.,m.y+15.2),seg(m,vec2(-1.8,-15.4),vec2(-4.6,-14.6+1.4*sin(u_time*12.)))-.9),1.);
    }
  }
  if(u_folk.z>.5){
    // Someone on the hill watching the stars, with the dog asleep alongside
    float x=u_place.x-31.*u_scale;
    vec2 s=(p-vec2(x,landY(x)+2.))/u_scale;
    if(abs(s.x)<26.&&abs(s.y)<26.){
      s+=shake(p,0.);
      float up=smoothstep(.55,.8,sin(u_time*.45));         // points at the sky
      vec3 coat=vec3(.80,.42,.40)*.86;
      fig(c,vec3(.45,.53,.76),min(seg(s,vec2(0.,-1.6),vec2(5.4,-4.4)),seg(s,vec2(5.4,-4.4),vec2(8.,-.6)))-1.2,1.);
      fig(c,coat,seg(s,vec2(0.,-2.4),vec2(-1.6,-8.4))-2.6,1.);
      fig(c,coat*.86,min(seg(s,vec2(-1.8,-7.6),vec2(-5.6,-1.4)),seg(s,vec2(-.8,-7.8),mix(vec2(4.2,-4.4),vec2(5.6,-15.),up)))-.95,1.);
      fig(c,vec3(.86,.70,.60),length(s-vec2(-2.4,-13.4))-2.6,1.);
      fig(c,vec3(.30,.21,.22),max(length(s-vec2(-2.7,-13.8))-2.9,(s.x+2.3)*.8+(s.y+13.6)*.6),1.);
      vec2 z=s-vec2(-14.,-1.6);
      fig(c,vec3(.60,.42,.28)*.8,min(min(length(z*vec2(.72,1.))-2.9+.35*sin(u_time*1.6),length(z-vec2(3.6,.4))-1.7),seg(z,vec2(-3.6,.4),vec2(-6.,-1.4+1.2*sin(u_time*3.)*up))-.6),1.);
    }
  }
}

// Blades of grass and flowers bending in the wind along the front slope.
void drawGrass(inout vec4 c,vec2 p){
  float ny=nearY(p.x);
  if(abs(p.y-ny)>24.*u_scale)return;
  for(int i=-1;i<2;i++){
    float id=floor(p.x/8.)+float(i),k=h11(id+3.),x=(id+.2+.6*k)*8.,y=nearY(x)+1.+5.*h11(id+9.);
    float hh=(7.+9.*h11(id+21.))*u_scale,gust=sin(u_time*1.6-x*.012)*.6+sin(u_time*3.3+id)*.25;
    vec2 q=p-vec2(x,y),tip=vec2(hh*.42*gust*(1.-u_still)+hh*.12,-hh);
    float t=clamp(-q.y/hh,0.,1.);
    over(c,mix(u_hillB*.86,u_hillA,.30*t+.2*k),inside(abs(q.x-tip.x*t*t)-1.3*(1.-t)-.25,.6)*step(-hh,q.y)*step(q.y,3.));
    if(k>.80){
      vec3 f=k>.93?vec3(.98,.84,.42):k>.86?vec3(.95,.55,.50):vec3(.97,.95,.96);
      fig(c,f*mix(1.,.62,u_night),length(q-tip)-2.*u_scale,1.);
    }
  }
}

void main(){
  vec2 p=vec2(gl_FragCoord.x,u_res.y*u_dpr-gl_FragCoord.y)/u_dpr;
  float W=u_res.x,H=u_res.y,safe=headerMask(p);
  beat=floor(u_time*8.)*(1.-u_still);
  vec4 c=layer(0.,p);
  if(p.y<H*.76)drawSky(c,p,safe);
  vec4 land=layer(1.,p);c=land+c*(1.-land.a);
  if(p.y>H*.36){
    drawTrain(c,p);
    drawHomes(c,p);
    for(int i=0;i<7;i++){
      float fi=float(i);
      float x=fi<3.?u_place.x+(46.+30.*fi+8.*h11(fi+4.))*u_scale*mix(.8,1.,step(700.,W)):fi<5.?u_place.x-(62.+34.*(fi-3.))*u_scale:mix(u_place.x,u_place.y,.70)+(fi-5.)*22.*u_scale;
      drawTree(c,p,x,fi);
    }
    bicycle(c,p,u_rideA,vec3(.96,.74,.28),vec3(.84,.27,.22));
    bicycle(c,p,u_rideB,vec3(.42,.66,.62),vec3(.30,.42,.66));
    drawFolk(c,p);
    drawSheep(c,p);
    vec2 n=p+vec2(u_shift*9.,0.);
    vec4 slope=layer(2.,n);c=slope+c*(1.-slope.a);
    drawGrass(c,n);
    if(u_night>.2){
      // Fireflies
      for(int i=0;i<14;i++){
        float fi=float(i),a=h11(fi+1.),b=h11(fi+30.);
        vec2 at=vec2(W*a+26.*sin(u_time*(.4+.3*b)+fi*3.),H*(.78+.14*b)+12.*sin(u_time*(.7+.4*a)+fi*5.));
        float d=length(p-at);
        if(d<20.)over(c,vec3(.94,1.,.55),u_night*pow(max(0.,sin(u_time*(1.1+a)+fi*2.)),2.)*(inside(d-1.2,.8)+exp(-d/4.5)*.5));
      }
    }
  }

  // Order in which the zigzag coloring-in reaches each point
  float open=1.;
  if(u_open<1.){
    float rows=9.,ry=p.y+(vn(vec2(p.x*.02,3.))-.5)*16.+p.x*.02,row=floor(ry/(H/rows));
    float order=(row+mix(p.x,W-p.x,mod(row,2.))/W+(vn(p*vec2(.03,.22))-.5)*.22)/rows;
    open=smoothstep(0.,.02,u_open*1.12-order);
  }
  // Ragged lower edge
  if(p.y>H-50.){
    float edge=H-6.-vn(vec2(p.x*.014,1.))*16.-vn(vec2((p.x+(p.y-H)*.55)/7.,2.))*9.-(tooth(p*.8)-.5)*16.;
    open*=1.-smoothstep(-5.,3.,p.y-edge);
  }
  c*=open;
  c.rgb*=mix(1.,mix(.70,.94,u_night),u_dark);              // dim the day in dark mode
  gl_FragColor=c;
}
