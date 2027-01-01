// Große Karte mit dem Finger neigen. Ein Lichtreflex wandert mit, bei Holo schimmert das Bildfeld, bei Reverse der Rest der Karte.
// Der Glanz ist nachempfunden: In den Kartenbildern steht nicht, wo die Folie sitzt. Die Felder gelten für gewöhnliche
// Pokémon-Karten ab Karmesin und Purpur, alle anderen bekommen nur den Lichtreflex (foilOf).
const MAX = 20, START = 8;   // größte Neigung in Grad, Weg in Pixeln, ab dem aus dem Tippen ein Ziehen wird
const KINDS = { normal: 0, holo: 1, reverse: 2 };
// Bildfeld (links, oben, rechts, unten) als Anteil der Karte. Bei Trainern liegt es tiefer.
const ART = { pokemon: [.076, .099, .924, .468], trainer: [.076, .143, .924, .515] };
const PLAIN = { finish: 'normal', frame: 'pokemon' };

// Welcher Glanz zu einer Karte passt. category steht nur in card_texts.
export function foilOf({ card_id, rarity }, finish, category) {
  const frame = /^Pok/.test(category || '') ? 'pokemon' : category === 'Trainer' ? 'trainer' : null;
  return frame && /^(ja:)?(sv|me?)[\d.]/i.test(card_id) && /^(Häufig|Ungewöhnlich|Selten|Common|Uncommon|Rare)$/.test(rarity || '') ? { finish, frame } : PLAIN;
}
const VERTEX = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
const FRAGMENT = `precision highp float;
varying vec2 v;uniform sampler2D image;uniform vec2 t;uniform vec4 art;uniform float kind,on;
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
void main(){
  vec3 c=texture2D(image,v).rgb;float light=dot(c,vec3(.299,.587,.114)),far=min(length(t),1.);
  vec2 p=v*vec2(1.,1.375);
  float picture=box(art),body=box(vec4(.037,.026,.963,.958));
  if(kind>.5){
    float d=p.x*.85+p.y*.5,turn=t.x*.9+t.y*.7;vec3 foil;float mask;
    if(kind<1.5){
      mask=picture;
      float beam=pow(.5+.5*cos(TAU*(d*1.9-turn*1.25)),2.5);
      foil=rainbow(d*1.3+turn*.9)*(.2+1.1*beam)+glints(p,70.,5.)*1.5+glints(p+3.3,38.,4.)*1.1;
    }else{
      mask=body*(1.-picture);
      vec2 q=vec2(p.x+p.y,p.x-p.y)*22.,s=fract(q)-.5;float a=rnd(floor(q));
      float facet=.5+.5*cos(TAU*(a*.55+d*1.1-turn*1.3)),edge=smoothstep(.5,.4,max(abs(s.x),abs(s.y)));
      foil=mix(vec3(.85,.9,1.),rainbow(d*.9+a*.18+turn*.8),.62)*(.12+.88*pow(facet,3.))*(.45+.55*edge)+glints(p,80.,5.)*.7;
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
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, n] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, n);
  const at = Object.fromEntries(['t', 'art', 'kind', 'on'].map(n => [n, gl.getUniformLocation(program, n)]));
  canvas.addEventListener('webglcontextlost', () => { canvas.remove(); pen = null; });
  return { canvas, gl, at };
}
async function load(flat, address) {
  const { gl } = pen, put = source => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
  try { put(flat); } catch {
    // Bilder von fremden Adressen sperrt der Browser zum Zeichnen. Mit ausdrücklicher Erlaubnis des Servers geht es.
    const i = new Image(); i.crossOrigin = 'anonymous'; i.src = address; await i.decode(); put(i);
  }
}

// area: Fläche, auf der der Finger zieht. card: Kasten der Karte, darin flat, das unbewegte Bild. address: Adresse des Bildes.
// foil: { finish, frame } aus foilOf.
// Liefert { dragged(): war die letzte Berührung ein Ziehen?, rest(): zurück in die Ruhelage, stop() }.
export function tilt(area, card, flat, address, { finish, frame } = PLAIN) {
  const plate = document.createElement('div'); plate.className = 'plate'; flat.replaceWith(plate); plate.append(flat);
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, off = new AbortController(), signal = off.signal;
  let x = 0, y = 0, vx = 0, vy = 0, goal = [0, 0], on = 0, glow = 0, finger = null, dragged = false, tick = 0, last = 0, sway = 0, ready = false, over = false;

  function draw() {
    plate.style.transform = `rotateX(${(-y * MAX).toFixed(2)}deg) rotateY(${(x * MAX).toFixed(2)}deg)`;
    if (!ready || !pen) return;
    const { gl, at } = pen; gl.uniform2f(at.t, x, y); gl.uniform1f(at.kind, KINDS[finish] ?? 0); gl.uniform4fv(at.art, ART[frame]); gl.uniform1f(at.on, on); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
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
        await load(flat, address); if (over) return;
        const sharp = Math.min(devicePixelRatio || 1, 2.5), { canvas, gl } = pen; canvas.width = Math.round(card.clientWidth * sharp); canvas.height = Math.round(card.clientHeight * sharp);
        gl.viewport(0, 0, canvas.width, canvas.height); ready = true; draw(); plate.append(canvas); glow = 1;
      } catch { /* Ohne Zeichenrechte bleibt das Neigen ohne Glanz. */ } finally {
        if (!over) { if (!calm && !finger && !dragged) sway = performance.now(); wake(); }
      }
    },
    rest() { finger = null; sway = 0; goal = [0, 0]; glow = 0; wake(); },
    stop() { over = true; cancelAnimationFrame(tick); off.abort(); pen?.canvas.remove(); },
  };
}
