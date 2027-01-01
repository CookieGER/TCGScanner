// Große Karte mit dem Finger neigen. Ein Lichtreflex wandert mit, und jede Folie schimmert auf ihre Art.
// Der Glanz ist nachempfunden: Wo die Folie sitzt, verrät nur Lorcana (Tabelle foil_masks). Sonst folgt es aus Spiel, Seltenheit und Ausführung.
import { gameId } from './spiele.js?v=6';

const MAX = 20, START = 8;   // größte Neigung in Grad, Weg in Pixeln, ab dem aus dem Tippen ein Ziehen wird
// Nummern der Zweige in FRAGMENT. Pokémon: holo (Bildfeld), reverse (Rest der Karte), blank (Reverse ohne Muster ab Mega-Entwicklung),
// ex (Lichtbänder), glatt (Illustration Rare), relief (Vollbild), glitzer (Special Illustration Rare), gold.
// Lorcana: silber, lava. Magic: folie, metall. Yu-Gi-Oh!: super (nur das Bild), ultra (goldener Name), secret (Gitter, bunter Name).
const KINDS = { normal: 0, holo: 1, reverse: 2, ex: 3, relief: 4, glatt: 5, gold: 6, silber: 7, lava: 8, folie: 9, metall: 10, ultra: 11, secret: 12, glitzer: 13, blank: 14, super: 15 };
// Bildfeld (links, oben, rechts, unten) als Anteil der Karte. Bei Trainern liegt es tiefer.
const ART = { pokemon: [.076, .099, .924, .468], trainer: [.076, .143, .924, .515], yugioh: [.118, .183, .882, .707], full: [0, 0, 1, 1] };
const PLAIN = { finish: 'normal', frame: 'pokemon' };

const SPECIAL = [
  ['ex', /^(Doppelselten|Double rare|ASS-KLASSE|ACE SPEC Rare|Shiny rare)$/i],
  ['relief', /^(Ultra Selten|Ultra Rare|ultraselten, Schillernd|Shiny Ultra Rare|Schwarz-Weiß Selten|Black White Rare)$/i],
  ['glatt', /^(Selten, Illustration|Illustration rare)$/i],
  ['glitzer', /^(Selten, besondere Illustration|Special illustration rare|Mega Attack Rare)$/i],
  ['gold', /^(Hyperselten|Hyper rare|Mega Hyper Selten|Mega Hyper Rare)$/i],
];
// Yu-Gi-Oh!: Die Ausführung ist die Seltenheit. Was hier fehlt, etwa Ghost Rare, sieht zu eigen aus und bekommt nur den Lichtreflex.
function yugioh(finish) {
  const full = /^(starlight|quarter-century-secret|grand-master|overframe-ultra|platinum-secret|10000-secret)-rare$/.test(finish);
  const kind = /secret-rare$|^starlight-rare$/.test(finish) ? 'secret' : /^(ultra-|overframe-ultra-rare|gold-rare|premium-gold-rare|ultimate-rare|collector-s-rare|grand-master-rare)/.test(finish) ? 'ultra' : /^super-/.test(finish) ? 'super' : null;
  return kind ? { finish: kind, frame: full ? 'full' : 'yugioh' } : PLAIN;
}
// Welcher Glanz zu einer Karte passt. variant: finish und foil der Ausführung. category steht nur in card_texts.
// mask: Adresse des Folienbilds bei Lorcana, ohne sie bleibt es beim Lichtreflex.
export function foilOf({ card_id, set_id, rarity = '' }, { finish, foil } = {}, category = '', mask = null) {
  const id = card_id || set_id, game = gameId(id);
  if (game === 'magic') return finish === 'foil' ? { finish: foil === 'Etched' ? 'metall' : 'folie', frame: 'full' } : PLAIN;
  if (game === 'yugioh') return yugioh(finish || '');
  if (game === 'lorcana') return finish === 'foil' && mask ? { finish: rarity === 'Verzaubert' ? 'lava' : 'silber', frame: 'full', mask } : PLAIN;
  // Ältere Serien haben andere Rahmen, und ihre Seltenheit sagt zu wenig über die Folie.
  if (!/^(ja:)?(sv|me?)[\d.]/i.test(id || '')) return PLAIN;
  const special = finish === 'holo' && SPECIAL.find(([, names]) => names.test(rarity || ''));
  if (special) return { finish: special[0], frame: 'full' };
  const frame = /^Pok/.test(category || '') ? 'pokemon' : category === 'Trainer' ? 'trainer' : null;
  if (!frame || !/^(Häufig|Ungewöhnlich|Selten|Common|Uncommon|Rare)$/.test(rarity || '') || !['holo', 'reverse'].includes(finish)) return PLAIN;
  return { finish: finish === 'reverse' && !foil && /^(ja:)?m/i.test(id) ? 'blank' : finish, frame };
}
const VERTEX = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
const FRAGMENT = `precision highp float;
varying vec2 v;uniform sampler2D image,relief;uniform vec2 t;uniform vec4 art;uniform float kind,on,over,paper;
const float TAU=6.28318;
float rnd(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 rainbow(float h){return .5+.5*cos(TAU*(h+vec3(0.,.33,.67)));}
// 1 innerhalb des Rechtecks (links, oben, rechts, unten), mit weicher Kante.
float box(vec4 r){vec2 e=smoothstep(r.xy-.002,r.xy+.002,v)*(1.-smoothstep(r.zw-.002,r.zw+.002,v));return e.x*e.y;}
float glints(vec2 p,float n,float speed){
  vec2 c=floor(p*n),f=fract(p*n)-.5;float a=rnd(c),b=rnd(c+7.1);
  float flash=pow(.5+.5*cos(TAU*(a+t.x*speed*(b-.5)+t.y*speed*(a-.5))),30.);
  return flash*step(.45,b)*smoothstep(.42,.05,length(f));
}
// Weiches Rauschen für geschwungene Formen.
float soft(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(rnd(i),rnd(i+vec2(1.,0.)),f.x),mix(rnd(i+vec2(0.,1.)),rnd(i+1.),f.x),f.y);}
// Geprägte Rillen wie Höhenlinien: Sie laufen um das Motiv herum und folgen seinen Umrissen (relief ist das weichgezeichnete Bild).
float height(vec2 q){
  const vec2 s=vec2(.012,.009);
  float h=texture2D(relief,q).r*2.+texture2D(relief,q+s).r+texture2D(relief,q-s).r+texture2D(relief,q+vec2(s.x,-s.y)).r+texture2D(relief,q+vec2(-s.x,s.y)).r;
  return h/6.*.2+length((q-vec2(.5,.42))*vec2(1.,1.375))+.05*soft(q*4.);
}
// x: Rille, y: wie stark das Licht sie gerade trifft, z: Richtung für die Farbe.
vec3 ridges(){
  const float e=.004;float h=height(v);vec2 g=vec2(height(v+vec2(e,0.))-h,(height(v+vec2(0.,e))-h)/1.375)/e;
  float steep=length(g),a=atan(g.y,g.x+1e-5),line=mix(.5,.5+.5*sin(TAU*h*85.),smoothstep(2.6,1.6,steep));
  return vec3(line,pow(.5+.5*cos(a*2.-t.x*4.5-t.y*3.5+h*5.),3.),a/TAU*2.+h*1.2);
}
bool is(float k){return abs(kind-k)<.5;}
// Folie der besonderen Karten: Farbe in rgb, Deckung in a.
vec4 special(vec2 p,float light,float picture){
  float d=p.x*.85+p.y*.5,turn=t.x*.9+t.y*.7,beam=.5+.5*cos(TAU*(d*1.5-turn*1.3));
  if(is(3.))return vec4(rainbow(d*1.1+turn*.9)*(.15+.95*beam*beam*beam)+glints(p,60.,5.)*.8,.9);
  // Glatte Folie: Der Regenbogen wandert waagerecht über die ganze Karte.
  if(is(5.)){float w=p.x*1.15+p.y*.18-t.x*1.5-t.y*.6,b=.5+.5*cos(TAU*w);return vec4(mix(vec3(1.),rainbow(w*1.25+.1),.85)*(.2+1.35*b*b),1.);}
  if(is(4.)||is(6.)||is(13.)){
    vec3 r=ridges();float lit=(.22+.3*beam+1.5*r.y)*(.3+.9*r.x);
    if(is(6.))return vec4((mix(vec3(1.,.78,.3),rainbow(r.z+turn),.3)*lit+glints(p,80.,6.)*vec3(1.4,1.1,.6))*1.05,1.);
    vec3 s=rainbow(r.z+turn*1.1)*lit;
    return vec4(is(13.)?s*1.1+glints(p,95.,6.)*1.3+glints(p+5.1,48.,5.)*1.2:s*.95,1.);
  }
  if(is(7.))return vec4(mix(vec3(.9,.95,1.),rainbow(d*1.2+turn*1.1),.6)*(.3+1.2*beam*beam),1.);
  if(is(8.)){
    float h=soft(p*5.+vec2(turn,-turn)*.35)+.5*soft(p*11.-turn*.4),ring=.5+.5*cos(TAU*(h*2.2-turn*1.2));
    return vec4(rainbow(h*1.3+turn)*(.25+1.1*ring*ring),1.);
  }
  if(is(9.))return vec4(mix(vec3(1.),rainbow(d*.9+turn*.9),.9)*(.2+1.2*beam*beam),1.);
  if(is(10.)){float g=rnd(floor(p*260.));return vec4(mix(vec3(1.,.93,.8),rainbow(d+turn),.25)*(.1+.7*beam*beam+pow(.5+.5*cos(TAU*(g+turn*1.5)),8.)*1.5),1.);}
  if(is(11.)||is(15.))return vec4(rainbow(d+turn*.9)*(.15+.95*beam*beam*beam),picture*.9);
  vec2 q=vec2(p.x+p.y,p.x-p.y)*62.;float cross=max(smoothstep(.62,1.,cos(TAU*q.x)*cos(TAU*q.y)),pow(.5+.5*cos(TAU*(floor(q.x)*.37+floor(q.y)*.61+turn*2.5)),7.)*.9);
  return vec4(rainbow(d*1.4+turn*1.2)*(.15+.5*beam+cross),picture*.95);
}
void main(){
  vec3 c=over>.5?vec3(0.):texture2D(image,v).rgb;float light=dot(c,vec3(.299,.587,.114)),far=min(length(t),1.);
  vec2 p=v*vec2(1.,1.375);
  float picture=box(art),body=box(vec4(.037,.026,.963,.958));
  if(over>.5){
    // Ohne Zugriff auf das Bild entsteht nur der Glanz auf Schwarz. Der Browser legt ihn mit „color-dodge“ darüber (style.css).
    if(kind>2.5){vec4 s=special(p,1.,picture);c=clamp(s.rgb,0.,1.3)*s.a*mix(.3,.85,smoothstep(0.,.5,far))*on;}
    vec2 r=(v-(.5-t*.55))*vec2(1.,1.25);c+=exp(-dot(r,r)*7.)*on*far*(kind>.5?0.:.34);
    gl_FragColor=vec4(min(c,.9),1.);return;
  }
  if(kind>2.5&&!is(14.)){
    vec4 s=special(p,light,picture);float strong=is(4.)||is(5.)||is(6.)||is(13.)?1.:0.;
    vec3 k=clamp(s.rgb,0.,1.6)*s.a*on*mix(mix(.25,.36,strong),mix(.8,1.,strong),smoothstep(0.,.5,far))*mix(.4+.6*light,.5+.5*light,strong);
    c=mix(c/(1.-min(k*.6,.85)),1.-(1.-c)*(1.-min(k*.7,1.)),.35);
    if(is(11.)||is(12.)){
      // Der Kartenname glänzt golden (Ultra Rare) oder in Regenbogenfarben (Secret Rare).
      float n=box(vec4(.055,.04,.81,.108))*smoothstep(.16,.32,abs(light-paper))*on,g=.55+.45*cos(TAU*(p.x*1.6-t.x*1.4-t.y));
      c=mix(c,kind<11.5?mix(vec3(.3,.17,.0),vec3(1.,.93,.62),g*g):rainbow(p.x*2.+t.x*1.5+t.y)*.6+.3*g,n);
    }
  }else if(kind>.5){
    float d=p.x*.85+p.y*.5,turn=t.x*.9+t.y*.7;vec3 foil;float mask;
    if(kind<1.5){
      mask=picture;
      float beam=pow(.5+.5*cos(TAU*(d*1.9-turn*1.25)),2.5);
      foil=rainbow(d*1.3+turn*.9)*(.2+1.1*beam)+glints(p,70.,5.)*1.5+glints(p+3.3,38.,4.)*1.1;
    }else{
      mask=body*(1.-picture);
      vec2 q=vec2(p.x+p.y,p.x-p.y)*22.,s=fract(q)-.5;float a=rnd(floor(q));
      if(is(14.)){float w=p.x*1.15+p.y*.18-t.x*1.5-t.y*.6,b=.5+.5*cos(TAU*w);foil=mix(vec3(.85,.9,1.),rainbow(w*1.25),.7)*(.15+.95*b*b);}else{
      float facet=.5+.5*cos(TAU*(a*.55+d*1.1-turn*1.3)),edge=smoothstep(.5,.4,max(abs(s.x),abs(s.y)));
      foil=mix(vec3(.85,.9,1.),rainbow(d*.9+a*.18+turn*.8),.62)*(.12+.88*pow(facet,3.))*(.45+.55*edge)+glints(p,80.,5.)*.7;}
    }
    vec3 k=clamp(foil,0.,1.6)*mask*on*mix(.22,.8,smoothstep(0.,.55,far))*(kind<1.5?.5+.5*light:.3+.7*light);
    c=mix(c/(1.-min(k*.62,.85)),1.-(1.-c)*(1.-min(k*.7,1.)),.4);
  }
  vec2 r=(v-(.5-t*.55))*vec2(1.,1.25);
  c+=(1.-c)*exp(-dot(r,r)*7.)*on*far*(kind>.5?.24:.3);
  c*=1.+dot(t,.5-v)*.22*on;
  gl_FragColor=vec4(clamp(c,0.,1.),1.);
}`;

// Eine einzige Zeichenfläche für alle Karten, weil Browser nur wenige davon erlauben.
let pen = null;
function makePen() {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s);
  }
  gl.bindAttribLocation(program, 0, 'a'); gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  // Zwei Bilder: 1 ist das weichgezeichnete für die Rillen, 0 die Karte.
  for (const unit of [1, 0]) {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, n] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, n);
  }
  const at = Object.fromEntries(['t', 'art', 'kind', 'on', 'over', 'paper', 'relief'].map(n => [n, gl.getUniformLocation(program, n)]));
  gl.uniform1i(at.relief, 1);
  canvas.addEventListener('webglcontextlost', () => { canvas.remove(); pen = null; });
  return { canvas, gl, at };
}
const WIDE = 96, HIGH = 132;
// Weichgezeichnete Helligkeit der Karte für die Rillen und die Helligkeit der Namensleiste (Yu-Gi-Oh!).
function study(source) {
  const { gl, at } = pen, small = document.createElement('canvas'); small.width = WIDE; small.height = HIGH;
  const c = small.getContext('2d', { willReadFrequently: true }); c.drawImage(source, 0, 0, WIDE, HIGH);
  const d = c.getImageData(0, 0, WIDE, HIGH), name = [];
  let a = Float32Array.from({ length: WIDE * HIGH }, (_, i) => d.data[i * 4] * .299 + d.data[i * 4 + 1] * .587 + d.data[i * 4 + 2] * .114);
  for (let y = 6; y < 14; y++) for (let x = 6; x < 77; x++) name.push(a[y * WIDE + x]);
  gl.uniform1f(at.paper, name.sort((p, q) => p - q)[name.length * .6 | 0] / 255);
  for (let pass = 0; pass < 3; pass++) for (const [step, count] of [[1, WIDE], [WIDE, HIGH]]) {
    const b = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const k = step === 1 ? i % WIDE : i / WIDE | 0; let sum = 0;
      for (let o = -3; o <= 3; o++) sum += a[i + (Math.min(count - 1, Math.max(0, k + o)) - k) * step];
      b[i] = sum / 7;
    }
    a = b;
  }
  for (let i = 0; i < a.length; i++) d.data[i * 4] = a[i];
  gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, d); gl.activeTexture(gl.TEXTURE0);
}
async function load(flat, address) {
  const { gl } = pen, put = source => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
  try { put(flat); study(flat); } catch {
    // Bilder von fremden Adressen sperrt der Browser zum Zeichnen. Mit ausdrücklicher Erlaubnis des Servers geht es.
    const i = new Image(); i.crossOrigin = 'anonymous'; i.src = address; await i.decode(); put(i); study(i);
  }
}

// area: Fläche, auf der der Finger zieht. card: Kasten der Karte, darin flat, das unbewegte Bild. address: Adresse des Bildes.
// foil: { finish, frame, mask } aus foilOf, auch als Versprechen.
// Liefert { dragged(): war die letzte Berührung ein Ziehen?, rest(): zurück in die Ruhelage, stop() }.
export function tilt(area, card, flat, address, foil = PLAIN) {
  const plate = document.createElement('div'); plate.className = 'plate'; flat.replaceWith(plate); plate.append(flat);
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, off = new AbortController(), signal = off.signal;
  let x = 0, y = 0, vx = 0, vy = 0, goal = [0, 0], on = 0, glow = 0, finger = null, dragged = false, tick = 0, last = 0, sway = 0, ready = false, over = false, blind = false, finish = 'normal', frame = 'pokemon';

  function draw() {
    plate.style.transform = `rotateX(${(-y * MAX).toFixed(2)}deg) rotateY(${(x * MAX).toFixed(2)}deg)`;
    if (!ready || !pen) return;
    const { gl, at } = pen; gl.uniform2f(at.t, x, y); gl.uniform1f(at.kind, KINDS[finish] ?? 0); gl.uniform4fv(at.art, ART[frame] || ART.pokemon); gl.uniform1f(at.over, blind ? 1 : 0); gl.uniform1f(at.on, on); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function step(now) {
    const time = Math.min(.05, last ? (now - last) / 1000 : .016); last = now;
    if (sway) { const s = (now - sway) / 1500; if (s >= 1) { sway = 0; goal = [0, 0]; } else if (s > 0) goal = [Math.sin(s * Math.PI * 2) * .42 * (1 - s * .4), Math.sin(s * Math.PI) * -.16]; }
    const [k, c] = finger?.pulling ? [420, 38] : [150, 17];
    for (let n = 0; n < 4; n++) { const d = time / 4; vx += ((goal[0] - x) * k - vx * c) * d; vy += ((goal[1] - y) * k - vy * c) * d; x += vx * d; y += vy * d; }
    on += Math.sign(glow - on) * Math.min(Math.abs(glow - on), time * 4);
    const still = !sway && Math.abs(goal[0] - x) + Math.abs(goal[1] - y) < .001 && Math.abs(vx) + Math.abs(vy) < .005 && on === glow;
    if (still) [x, y] = goal;
    draw(); tick = still ? 0 : requestAnimationFrame(step);
  }
  const wake = () => { if (!tick && !over) { last = 0; tick = requestAnimationFrame(step); } };
  const release = e => { if (e.pointerId !== finger?.id) return; finger = null; goal = [0, 0]; wake(); };
  // Sanft begrenzt, damit die Karte am Anschlag nicht hart stehen bleibt.
  const soft = (way, size) => Math.tanh(way / (size * .38));

  area.addEventListener('pointerdown', e => { if (!e.isPrimary || e.button) return; finger = { id: e.pointerId, x: e.clientX, y: e.clientY, pulling: false }; dragged = false; }, { signal });
  area.addEventListener('pointermove', e => {
    if (e.pointerId !== finger?.id) return;
    const dx = e.clientX - finger.x, dy = e.clientY - finger.y;
    if (!finger.pulling) { if (Math.hypot(dx, dy) < START) return; finger.pulling = dragged = true; sway = 0; area.setPointerCapture(e.pointerId); }
    goal = [soft(dx, card.clientWidth), soft(dy, card.clientWidth)]; wake();
  }, { signal });
  for (const n of ['pointerup', 'pointercancel']) area.addEventListener(n, release, { signal });

  return {
    dragged: () => dragged,
    // Nach dem Vergrößern: Glanz einblenden und die Karte einmal leicht wiegen, damit man sieht, dass sie sich neigen lässt.
    async begin() {
      try {
        pen ??= makePen(); if (!pen) return;
        // Lorcana nennt zu jeder Karte ein Bild, auf dem die Folie weiß ist. Lesen lässt es sich nicht, darüberlegen schon.
        let cut = null, mask; ({ finish, frame, mask } = await foil || PLAIN); if (over) return;
        if (mask) { cut = new Image(); cut.src = mask; await cut.decode(); blind = true; }
        else try { await load(flat, address); } catch { blind = true; finish = 'normal'; }
        if (over) return;
        const sharp = Math.min(devicePixelRatio || 1, 2.5), { canvas, gl } = pen; canvas.width = Math.round(card.clientWidth * sharp); canvas.height = Math.round(card.clientHeight * sharp);
        gl.viewport(0, 0, canvas.width, canvas.height); ready = true; glow = 1; draw();
        if (blind) { const sheen = document.createElement('div'); sheen.className = 'sheen'; sheen.append(canvas, ...(cut ? [cut] : [])); plate.append(sheen); } else plate.append(canvas);
      } catch { /* Ohne Zeichenrechte bleibt das Neigen ohne Glanz. */ } finally {
        if (!over) { if (!calm && !finger && !dragged) sway = performance.now(); wake(); }
      }
    },
    rest() { finger = null; sway = 0; goal = [0, 0]; glow = 0; wake(); },
    stop() { over = true; cancelAnimationFrame(tick); off.abort(); pen?.canvas.remove(); },
  };
}
