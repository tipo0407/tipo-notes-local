// A vector seascape for the annual cover. Draw only on demand so ordinary
// notes incur no canvas allocation, image decoding or network requests.
Object.defineProperty(window, 'tipoSunset', { configurable:true, get() {
  let seed = 7231
  const unit = () => ((seed = Math.imul(1664525,seed) + 1013904223 >>> 0) / 4294967296)
  const paths = ['','','','']
  const mark = (color,x,y,width) => { paths[color] += 'M'+Math.round(x)+' '+Math.round(y)+'h'+Math.max(1,Math.round(width)) }
  for (let row=0; row<48; row++) {
    const t = row / 48
    const y = 109 + 117*t + 173*t*t
    const edge = 737 + 8 * (unit()-.5)
    const shine = (64-44*t) * (.43 + .65*unit())
    for (let x = -40; x<1100;) {
      const width = (16+unit()*100)*(1+t)
      const left = Math.max(x,edge+shine)
      const right = Math.min(x+width,edge-shine)
      const tone = unit() < .15 ? 0 : unit() < .5 ? 1 : 2
      if (right>x) mark(tone,x,y+unit()*2,right-x)
      if (x+width>left) mark(tone,left,y+unit()*2,x+width-left)
      x += width+3+unit()*17
    }
    if (unit() > t*.53) mark(3,edge-shine*unit(),y,shine*(.32+unit()*.68))
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="400" viewBox="0 0 1060 400">'+
    '<path fill="#f5f1e6" d="M0 0h1060v400H0z"/><circle cx="737" cy="76" r="74" fill="#d76946"/>'+
    '<path fill="#f5f1e6" d="M0 105h1060v295H0z"/><path stroke="#164d50" stroke-width="2" d="M0 105h1060"/>'+
    paths.map((p,i)=>'<path stroke="'+['#225f60','#73a09b','#aec3b6','#d76946'][i]+'" stroke-width="'+[1.5,1.3,1,2.2][i]+'" d="'+p+'"/>').join('')+'</svg>'
  const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  Object.defineProperty(window,'tipoSunset',{value:src})
  return src
}})

