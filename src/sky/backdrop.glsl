// The parts that only change with the hour, painted into three layers of one texture and reused for many frames.
uniform float u_layer;     // 0 sky, 1 mountains and meadow, 2 front slope

void paintSky(inout vec4 c,vec2 p){
  float H=u_res.y,safe=headerMask(p);
  float jit=(vn(vec2((rot(.16)*p).y/13.,p.x*.004)+3.)-.5)*.34*(1.-safe*.8);
  float g=clamp(p.y/(H*.70)+jit,0.,1.);
  vec3 sky=g<.55?mix(u_top,u_mid,smoothstep(.12,.55,g)):mix(u_mid,u_low,smoothstep(.55,1.,g));
  over(c,sky*.93,mix(.86,1.,safe));                       // undercoat between strokes
  over(c,sky,mix(lay(wax(p,.16,15.,1.)*.80+.20,p),1.,safe*.92));
  vec3 lite=mix(sky,mix(vec3(1.),vec3(.56,.66,1.),u_night),mix(.38,.36,u_night));
  over(c,lite,lay(wax(p,-.10,22.,7.)*.90,p)*(1.-safe*.75)*.62);
  over(c,sky*mix(.86,.66,u_night),lay(wax(p+31.,.34,28.,13.)*.72,p)*(1.-safe*.6)*.5);
}

void paintHouse(inout vec4 c,vec2 p,int i){
  vec2 h=houseAt(i),q=inHouse(p,h);
  if(abs(q.x)>24.||abs(q.y)>42.)return;
  q+=(vec2(vn(p*.2),vn(p*.2+9.))-.5)*1.6;
  float dim=mix(1.,.62,u_night);
  vec3 roof=i==0?vec3(.80,.36,.29):i==1?vec3(.33,.52,.62):i==2?vec3(.86,.58,.27):vec3(.62,.38,.52);
  over(c,vec3(.55,.32,.30)*dim,inside(box(q-vec2(8.,-22.),vec2(2.6,6.)),.8));
  over(c,mix(vec3(.93,.80,.62),vec3(.97,.93,.86),mod(float(i),2.))*dim,inside(box(q-vec2(0.,-3.),vec2(13.,9.5)),.8)*(.72+.28*lay(wax(p,1.5,4.,3.)*1.1,p)));
  over(c,roof*dim,inside(max(abs(q.x)-(q.y+26.)*1.25,q.y+11.5),.8)*(.70+.30*lay(wax(p,.2,3.6,8.)*1.1,p)));
  over(c,vec3(.50,.30,.26)*dim,inside(box(q-vec2(5.5,-.5),vec2(2.7,7.)),.7));
}

void paintLand(inout vec4 c,vec2 p){
  float W=u_res.x,H=u_res.y,t=p.x/W;
  // Mountains
  float my=H*(.655-.045*sin(t*8.+.8)-.030*sin(t*19.+2.)-.012*sin(t*43.))+(vn(p*.1)-.5)*5.;
  vec3 rock=mix(mix(u_hillA,u_mid,.55),u_low,.25)*mix(1.,.86,u_night);
  float m=inside(my-p.y,1.2);
  over(c,rock,m*.96);
  over(c,mix(rock,u_low,.45),m*lay(wax(p,.75,10.,61.)*.86,p)*.7);
  over(c,rock*.82,m*lay(wax(p,-.7,13.,67.)*.66,p)*.45);
  // Plain the train crosses
  float f=inside(H*.748-p.y,1.);
  over(c,mix(u_hillA,u_low,.34)*.95,f);
  over(c,mix(u_hillB,u_low,.10)*.80,inside(abs(p.y-H*.750)-.9,.7)*.8);
  // Meadow
  float ly=landY(p.x)+(vn(p*vec2(.09,.2))-.5)*4.,l=inside(ly-p.y,1.2);
  over(c,u_hillA*.93,l*.97);
  over(c,mix(u_hillA,u_low,.24),l*lay(wax(p,-.5,10.,31.)*.92,p)*.8);
  over(c,mix(u_hillA,u_hillB,.55),l*lay(wax(p+7.,.25,17.,37.)*.70,p)*.40);
  // Path from the house to the village
  float mid=sin(clamp((p.x-u_place.x)/(u_place.y-u_place.x),0.,1.)*3.14159);
  float road=inside(abs(p.y-pathY(p.x)-(vn(p*.12)-.5)*2.)-mix(1.8,4.2,mid)*u_scale,1.)
    *smoothstep(u_place.x+1.,u_place.x+6.,p.x)*(1.-smoothstep(u_place.y-6.,u_place.y,p.x));
  over(c,mix(vec3(.93,.83,.63),u_low,.18)*mix(1.,.52,u_night),l*road*(.45+.5*lay(wax(p,.1,5.,17.)*1.1,p)));
  // Windmill, without its sails
  vec2 w=(p-vec2(millX(),landY(millX())+2.))/u_scale;
  if(abs(w.x)<14.&&abs(w.y)<48.){
    float dim=mix(1.,.62,u_night);w+=(vec2(vn(p*.2),vn(p*.2+9.))-.5)*1.2;
    float tower=max(abs(w.x)-4.6-(w.y+34.)*.10,max(w.y,-w.y-34.));
    over(c,vec3(.95,.90,.80)*dim,inside(tower,.8)*(.76+.24*lay(wax(p,1.5,4.,5.)*1.1,p)));
    over(c,vec3(.74,.34,.30)*dim,inside(max(abs(w.x)-(w.y+43.)*.62,w.y+33.),.8));
    over(c,vec3(.50,.30,.26)*dim,inside(box(w-vec2(0.,-4.),vec2(2.,4.)),.7));
  }
  for(int i=0;i<4;i++)paintHouse(c,p,i);
}

void paintSlope(inout vec4 c,vec2 p){
  float m=inside(nearY(p.x)+(vn(p*vec2(.1,.2)+9.)-.5)*4.-p.y,1.2);
  over(c,u_hillB*.95,m*.90);
  over(c,mix(u_hillB,u_low,.20),m*lay(wax(p,.42,11.,43.)*.92,p)*.8);
  over(c,u_hillB*.72,m*lay(wax(p+9.,-.9,17.,51.)*.66,p)*.55);
}

void main(){
  vec2 p=vec2(gl_FragCoord.x/u_dpr,u_res.y-(gl_FragCoord.y/u_dpr-u_layer*u_res.y));
  vec4 c=vec4(0.);
  if(u_layer<.5)paintSky(c,p);else if(u_layer<1.5)paintLand(c,p);else paintSlope(c,p);
  // Bare paper where the wax missed, more so lower down
  c*=1.-.55*(1.-headerMask(p))*(1.-lay(.86-.30*smoothstep(.74,1.,p.y/u_res.y),p));
  gl_FragColor=c;
}
